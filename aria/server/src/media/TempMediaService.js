// server/src/media/TempMediaService.js
// Extracts/caches video files into a dedicated OS temp folder scoped by sessionId.
// Files are deleted immediately when the user switches tabs, closes the page,
// clears the console, disconnects, or when the safety TTL expires.

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.join(os.tmpdir(), 'aria-media-cache');
const MAX_BYTES = 180 * 1024 * 1024; // 180 MB cap per temp video
const MAX_AGE_MS = 15 * 60_000;      // 15-min safety TTL sweep
const DIRECT_VIDEO_EXT = /\.(mp4|webm|mov|m4v|mkv|ogv)(?:[?#]|$)/i;
const HLS_EXT = /\.m3u8(?:[?#]|$)/i;

function sanitizeId(raw = '') {
    return String(raw).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';
}

function sanitizeFilename(title = 'video', ext = '.mp4') {
    const clean = String(title || 'video')
        .replace(/[^a-zA-Z0-9 _.-]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 60) || 'video';
    return clean.endsWith(ext) ? clean : `${clean}${ext}`;
}

function isSafeHttpUrl(rawUrl) {
    try {
        const u = new URL(rawUrl);
        if (!['http:', 'https:'].includes(u.protocol)) return false;
        const host = u.hostname.toLowerCase();
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) return false;
        if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
        return true;
    } catch {
        return false;
    }
}

function runCommand(cmd, args, timeoutMs = 90_000) {
    return new Promise((resolve, reject) => {
        const proc = spawn(cmd, args, { windowsHide: true });
        let stderr = '';
        let stdout = '';
        const timer = setTimeout(() => {
            try { proc.kill('SIGKILL'); } catch {}
            reject(new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);

        proc.stdout?.on('data', d => { stdout += d.toString(); });
        proc.stderr?.on('data', d => {
            stderr += d.toString();
            if (stderr.length > 8000) stderr = stderr.slice(-4000);
        });
        proc.on('error', err => {
            clearTimeout(timer);
            reject(err);
        });
        proc.on('close', code => {
            clearTimeout(timer);
            if (code === 0) resolve({ stdout, stderr });
            else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-300).trim()}`));
        });
    });
}

class TempMediaService {
    constructor() {
        this.items = new Map(); // id -> { id, sessionId, filePath, filename, mimeType, size, createdAt, title, sourceUrl }
        this._ytDlpCmd = undefined;
        this._ffmpegPath = undefined;
        this.resetRoot();
        this._sweepTimer = setInterval(() => this.sweepExpired(), 60_000);
        this._sweepTimer.unref?.();
    }

    resetRoot() {
        try {
            fs.rmSync(ROOT_DIR, { recursive: true, force: true });
        } catch {}
        try {
            fs.mkdirSync(ROOT_DIR, { recursive: true });
        } catch {}
        this.items.clear();
    }

    getRootDir() {
        return ROOT_DIR;
    }

    async detectCapabilities() {
        if (this._ytDlpCmd === undefined) {
            try {
                await execFileAsync('yt-dlp', ['--version'], { timeout: 3000, windowsHide: true });
                this._ytDlpCmd = { bin: 'yt-dlp', prefixArgs: [] };
            } catch {
                try {
                    await execFileAsync('python', ['-m', 'yt_dlp', '--version'], { timeout: 3000, windowsHide: true });
                    this._ytDlpCmd = { bin: 'python', prefixArgs: ['-m', 'yt_dlp'] };
                } catch {
                    this._ytDlpCmd = null;
                }
            }
        }
        if (this._ffmpegPath === undefined) {
            try {
                await execFileAsync('ffmpeg', ['-version'], { timeout: 3000, windowsHide: true });
                this._ffmpegPath = 'ffmpeg';
            } catch {
                this._ffmpegPath = null;
            }
        }
        return {
            ytDlpAvailable: Boolean(this._ytDlpCmd),
            ffmpegAvailable: Boolean(this._ffmpegPath),
        };
    }

    _mimeForExt(ext) {
        switch (ext.toLowerCase()) {
            case '.webm': return 'video/webm';
            case '.mov': return 'video/quicktime';
            case '.ogv': return 'video/ogg';
            case '.mkv': return 'video/x-matroska';
            case '.m4v':
            case '.mp4':
            default:
                return 'video/mp4';
        }
    }

    _sessionDir(sessionId) {
        const cleanSession = sanitizeId(sessionId);
        const dir = path.join(ROOT_DIR, cleanSession);
        fs.mkdirSync(dir, { recursive: true });
        return { cleanSession, dir };
    }

    async _downloadDirectVideo(url, destPath, timeoutMs = 45_000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    'Accept': 'video/*,*/*;q=0.8',
                },
                signal: controller.signal,
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!ct.startsWith('video/') && !ct.includes('octet-stream') && !DIRECT_VIDEO_EXT.test(url)) {
                return { isDirectVideo: false, contentType: ct };
            }
            const declaredLen = Number(res.headers.get('content-length') || 0);
            if (declaredLen > MAX_BYTES) {
                throw new Error(`Video exceeds ${Math.round(MAX_BYTES / 1048576)} MB temp limit.`);
            }

            const out = fs.createWriteStream(destPath);
            let total = 0;
            try {
                for await (const chunk of res.body) {
                    total += chunk.length;
                    if (total > MAX_BYTES) {
                        out.destroy();
                        try { fs.unlinkSync(destPath); } catch {}
                        throw new Error(`Video exceeds ${Math.round(MAX_BYTES / 1048576)} MB temp limit.`);
                    }
                    out.write(chunk);
                }
                await new Promise((resolve, reject) => {
                    out.end(resolve);
                    out.on('error', reject);
                });
            } catch (err) {
                out.destroy();
                try { fs.unlinkSync(destPath); } catch {}
                throw err;
            }
            return { isDirectVideo: true, contentType: ct || 'video/mp4', size: total };
        } finally {
            clearTimeout(timer);
        }
    }

    async extractVideo(url, { sessionId = 'default', title = 'video' } = {}) {
        if (!url || !isSafeHttpUrl(url)) {
            return { success: false, reason: 'invalid_url', error: 'Invalid or blocked video URL.' };
        }

        const caps = await this.detectCapabilities();
        const { cleanSession, dir } = this._sessionDir(sessionId);
        const id = crypto.randomBytes(8).toString('hex');

        // 1) HLS stream via ffmpeg
        if (HLS_EXT.test(url)) {
            if (!caps.ffmpegAvailable) {
                return { success: false, reason: 'ffmpeg_missing', error: 'ffmpeg is required to extract HLS (.m3u8) streams.' };
            }
            const filePath = path.join(dir, `${id}.mp4`);
            await runCommand(this._ffmpegPath, [
                '-y', '-i', url, '-t', '180', '-c', 'copy', '-bsf:a', 'aac_adtstoasc',
                '-movflags', '+faststart', filePath,
            ], 90_000);
            return this._registerFile({ id, sessionId: cleanSession, filePath, ext: '.mp4', title, sourceUrl: url, method: 'ffmpeg-hls' });
        }

        // 2) Direct video URL check
        if (DIRECT_VIDEO_EXT.test(url)) {
            const match = url.match(DIRECT_VIDEO_EXT);
            const ext = match ? `.${match[1].toLowerCase()}` : '.mp4';
            const filePath = path.join(dir, `${id}${ext}`);
            const dl = await this._downloadDirectVideo(url, filePath);
            if (dl.isDirectVideo && fs.existsSync(filePath)) {
                return this._registerFile({ id, sessionId: cleanSession, filePath, ext, title, sourceUrl: url, method: 'direct-http' });
            }
        }

        // 3) yt-dlp extraction for YouTube / web video pages
        if (caps.ytDlpAvailable) {
            const outTemplate = path.join(dir, `${id}.%(ext)s`);
            const args = [
                ...this._ytDlpCmd.prefixArgs,
                '--no-playlist',
                '--no-warnings',
                '--max-filesize', '180M',
                '-f', 'best[ext=mp4][height<=720]/bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[height<=720]/best',
                '--merge-output-format', 'mp4',
                '-o', outTemplate,
                url,
            ];
            await runCommand(this._ytDlpCmd.bin, args, 120_000);
            const files = fs.readdirSync(dir).filter(f => f.startsWith(`${id}.`));
            if (files.length === 0) {
                return { success: false, reason: 'extract_empty', error: 'Extractor finished but produced no video file.' };
            }
            const filePath = path.join(dir, files[0]);
            const ext = path.extname(filePath) || '.mp4';
            return this._registerFile({ id, sessionId: cleanSession, filePath, ext, title, sourceUrl: url, method: 'yt-dlp' });
        }

        // 4) Try direct HTTP fetch in case the URL serves video/* without an extension
        const fallbackPath = path.join(dir, `${id}.mp4`);
        try {
            const dl = await this._downloadDirectVideo(url, fallbackPath, 10_000);
            if (dl.isDirectVideo && fs.existsSync(fallbackPath)) {
                return this._registerFile({ id, sessionId: cleanSession, filePath: fallbackPath, ext: '.mp4', title, sourceUrl: url, method: 'direct-http' });
            }
        } catch {}
        try { if (fs.existsSync(fallbackPath)) fs.unlinkSync(fallbackPath); } catch {}

        return {
            success: false,
            reason: 'yt_dlp_missing',
            capabilities: caps,
            error: 'This URL is a web video page (not a direct .mp4/.webm stream), and yt-dlp is not installed yet.',
            hint: 'Run "pip install yt-dlp" to enable in-app temp video extraction & download for YouTube/web video pages. Direct .mp4/.webm/.m3u8 links work right now.',
        };
    }

    _registerFile({ id, sessionId, filePath, ext, title, sourceUrl, method }) {
        const stats = fs.statSync(filePath);
        const filename = sanitizeFilename(title, ext);
        const mimeType = this._mimeForExt(ext);
        const entry = {
            id,
            sessionId,
            filePath,
            filename,
            mimeType,
            size: stats.size,
            createdAt: Date.now(),
            title: String(title || 'video'),
            sourceUrl,
            method,
        };
        this.items.set(id, entry);
        return {
            success: true,
            id,
            sessionId,
            filename,
            mimeType,
            size: stats.size,
            method,
            streamUrl: `/api/media/temp/${sessionId}/${id}`,
            downloadUrl: `/api/media/temp/${sessionId}/${id}?download=1`,
            title: entry.title,
        };
    }

    getItem(sessionId, id) {
        const cleanSession = sanitizeId(sessionId);
        const cleanId = sanitizeId(id);
        const entry = this.items.get(cleanId);
        if (!entry || entry.sessionId !== cleanSession) return null;
        if (!fs.existsSync(entry.filePath)) {
            this.items.delete(cleanId);
            return null;
        }
        return entry;
    }

    deleteItem(id) {
        const cleanId = sanitizeId(id);
        const entry = this.items.get(cleanId);
        if (!entry) return false;
        try { fs.unlinkSync(entry.filePath); } catch {}
        this.items.delete(cleanId);
        return true;
    }

    cleanupSession(sessionId) {
        const cleanSession = sanitizeId(sessionId);
        let removed = 0;
        for (const [id, entry] of Array.from(this.items.entries())) {
            if (entry.sessionId === cleanSession) {
                try { fs.unlinkSync(entry.filePath); } catch {}
                this.items.delete(id);
                removed += 1;
            }
        }
        const dir = path.join(ROOT_DIR, cleanSession);
        try {
            if (fs.existsSync(dir)) {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        } catch {}
        return removed;
    }

    sweepExpired() {
        const now = Date.now();
        for (const [id, entry] of Array.from(this.items.entries())) {
            if (now - entry.createdAt >= MAX_AGE_MS || !fs.existsSync(entry.filePath)) {
                try { fs.unlinkSync(entry.filePath); } catch {}
                this.items.delete(id);
            }
        }
    }

    shutdown() {
        clearInterval(this._sweepTimer);
        this.resetRoot();
    }
}

export const tempMediaService = new TempMediaService();
export default tempMediaService;
