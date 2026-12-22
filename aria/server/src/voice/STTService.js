// server/src/voice/STTService.js
// Manages a persistent Python faster-whisper worker for fast, offline Speech-to-Text
// that works across Brave, Chrome, Firefox, and Edge without cloud speech APIs.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import Logger from '../utils/Logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER_SCRIPT = path.join(__dirname, 'scripts', 'whisper_worker.py');

const MIME_TO_EXT = {
    'audio/webm': '.webm',
    'audio/ogg': '.ogg',
    'audio/mp4': '.m4a',
    'audio/mpeg': '.mp3',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav',
};

export class STTService {
    constructor() {
        this._worker = null;
        this._ready = false;
        this._loadingPromise = null;
        this._modelInfo = {
            model: process.env.WHISPER_MODEL || 'small.en',
            device: process.env.WHISPER_DEVICE || 'cpu',
            computeType: process.env.WHISPER_COMPUTE_TYPE || 'int8',
        };
        this._pending = new Map(); // id -> { resolve, reject, timer }
        this._stdoutBuf = '';
        this._lastError = null;
        this._consecutiveTimeouts = 0;
    }

    getStatus() {
        return {
            ready: this._ready,
            running: !!this._worker,
            ...this._modelInfo,
            lastError: this._lastError,
        };
    }

    async ensureStarted() {
        if (this._worker && this._ready) return;
        if (this._loadingPromise) return this._loadingPromise;

        this._loadingPromise = new Promise((resolve, reject) => {
            Logger.info(`[STT] Starting faster-whisper worker (${this._modelInfo.model})...`);
            const child = spawn('python', ['-u', WORKER_SCRIPT], {
                windowsHide: true,
                env: {
                    ...process.env,
                    WHISPER_MODEL: this._modelInfo.model,
                    WHISPER_DEVICE: this._modelInfo.device,
                    WHISPER_COMPUTE_TYPE: this._modelInfo.computeType,
                },
            });

            this._worker = child;
            this._stdoutBuf = '';
            let settled = false;

            const startupTimer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    this._loadingPromise = null;
                    reject(new Error('Whisper worker startup timed out (first model download may still be running).'));
                }
            }, 120_000);

            child.stdout.on('data', (chunk) => {
                this._stdoutBuf += chunk.toString('utf-8');
                const lines = this._stdoutBuf.split(/\r?\n/);
                this._stdoutBuf = lines.pop() || '';

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed) continue;
                    let msg;
                    try { msg = JSON.parse(trimmed); } catch { continue; }

                    if (msg.type === 'ready') {
                        clearTimeout(startupTimer);
                        if (msg.ok) {
                            this._ready = true;
                            this._lastError = null;
                            Logger.success(`[STT] faster-whisper ready (${msg.model}, ${msg.device}/${msg.computeType}) in ${msg.loadMs}ms`);
                            if (!settled) { settled = true; this._loadingPromise = null; resolve(); }
                        } else {
                            this._ready = false;
                            this._lastError = msg.error || 'Failed to load Whisper model';
                            Logger.error(`[STT] Worker failed to load: ${this._lastError}`);
                            if (!settled) { settled = true; this._loadingPromise = null; reject(new Error(this._lastError)); }
                        }
                        continue;
                    }

                    if (msg.id && this._pending.has(msg.id)) {
                        const entry = this._pending.get(msg.id);
                        this._pending.delete(msg.id);
                        clearTimeout(entry.timer);
                        this._consecutiveTimeouts = 0;
                        if (msg.ok) entry.resolve(msg);
                        else entry.reject(new Error(msg.error || 'Transcription failed'));
                    }
                }
            });

            child.stderr.on('data', (chunk) => {
                const txt = chunk.toString('utf-8').trim();
                if (txt) Logger.debug(`[STT stderr] ${txt.slice(0, 200)}`);
            });

            child.on('error', (err) => {
                clearTimeout(startupTimer);
                this._lastError = err.message;
                this._worker = null;
                this._ready = false;
                if (!settled) { settled = true; this._loadingPromise = null; reject(err); }
            });

            child.on('close', (code) => {
                clearTimeout(startupTimer);
                this._worker = null;
                this._ready = false;
                for (const [id, entry] of this._pending.entries()) {
                    clearTimeout(entry.timer);
                    entry.reject(new Error(`Whisper worker exited (code ${code})`));
                    this._pending.delete(id);
                }
                if (!settled) {
                    settled = true;
                    this._loadingPromise = null;
                    reject(new Error(`Whisper worker exited during startup (code ${code})`));
                }
            });
        });

        return this._loadingPromise;
    }

    _extFromMime(mimeType = '') {
        const base = String(mimeType).split(';')[0].trim().toLowerCase();
        return MIME_TO_EXT[base] || '.webm';
    }

    async transcribeBase64(audioBase64, { mimeType = 'audio/webm', workspaceDir = process.cwd(), language = null } = {}) {
        if (!audioBase64 || typeof audioBase64 !== 'string') {
            throw new Error('Missing audio base64 payload.');
        }

        // Strip data URI prefix if present
        const cleaned = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
        const buf = Buffer.from(cleaned, 'base64');
        if (buf.length < 2000) {
            return { ok: true, text: '', skipped: true, reason: 'Audio clip too short' };
        }

        const tempDir = path.join(workspaceDir, '.aria_stt_tmp');
        if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
        const ext = this._extFromMime(mimeType);
        // Ignore truncated/headerless WebM fragments (EBML magic bytes: 1A 45 DF A3)
        if (ext === '.webm' && (buf.length < 4 || buf[0] !== 0x1a || buf[1] !== 0x45 || buf[2] !== 0xdf || buf[3] !== 0xa3)) {
            Logger.warn(`[STT] Skipped invalid WebM (${buf.length} bytes, header=${buf.subarray(0, 4).toString('hex')})`);
            return { ok: true, text: '', skipped: true, reason: 'Skipped incomplete WebM fragment' };
        }
        const tempPath = path.join(tempDir, `stt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`);

        fs.writeFileSync(tempPath, buf);
        try {
            return await this.transcribeFile(tempPath, { language });
        } finally {
            try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch {}
        }
    }

    async transcribeFile(filePath, { language = null } = {}) {
        await this.ensureStarted();
        const id = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._pending.delete(id);
                this._consecutiveTimeouts += 1;
                if (this._consecutiveTimeouts >= 2) {
                    Logger.warn('[STT] Multiple consecutive timeouts — restarting Whisper worker to clear backlog.');
                    this._consecutiveTimeouts = 0;
                    this.shutdown();
                }
                reject(new Error('Transcription timed out after 30s'));
            }, 30_000);

            this._pending.set(id, { resolve, reject, timer });
            this._worker.stdin.write(JSON.stringify({ id, path: filePath, language }) + '\n');
        });
    }

    shutdown() {
        if (this._worker) {
            try {
                this._worker.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n');
                this._worker.kill();
            } catch {}
            this._worker = null;
            this._ready = false;
        }
    }
}

export const sttService = new STTService();
export default STTService;
