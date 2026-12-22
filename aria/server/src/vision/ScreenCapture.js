// server/src/vision/ScreenCapture.js
// Captures full screen, specific monitor, or region on Windows using .NET System.Drawing.
// Stores temporary captures on disk (never base64 inside memory.json) and produces
// resized JPEG base64 payloads for cloud Vision / OCR APIs.

import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CAPTURE_SCRIPT = path.join(__dirname, 'scripts', 'capture_screen.py');
const CAPTURE_TTL_MS = 24 * 60 * 60_000;
const CAPTURE_FILE_PATTERN = /^(capture_\d+_[a-f0-9]+)(?:_vlm)?\.(?:png|jpg)$/i;

export function pruneCaptureFiles(dir, { maxCaptures = 10, maxAgeMs = Infinity, now = Date.now() } = {}) {
    if (!fs.existsSync(dir)) return 0;
    const captures = new Map();
    for (const name of fs.readdirSync(dir)) {
        const match = CAPTURE_FILE_PATTERN.exec(name);
        if (!match) continue;
        const filePath = path.join(dir, name);
        let mtimeMs;
        try {
            mtimeMs = fs.statSync(filePath).mtimeMs;
        } catch {
            continue;
        }
        const capture = captures.get(match[1]) || { files: [], mtimeMs };
        capture.files.push(filePath);
        capture.mtimeMs = Math.max(capture.mtimeMs, mtimeMs);
        captures.set(match[1], capture);
    }

    let removed = 0;
    const remaining = [];
    for (const capture of captures.values()) {
        if (Number.isFinite(maxAgeMs) && now - capture.mtimeMs > maxAgeMs) {
            for (const filePath of capture.files) {
                try {
                    fs.unlinkSync(filePath);
                    removed += 1;
                } catch {}
            }
        } else {
            remaining.push(capture);
        }
    }

    remaining.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const keepCount = Math.max(0, Math.floor(maxCaptures));
    for (const capture of remaining.slice(keepCount)) {
        for (const filePath of capture.files) {
            try {
                fs.unlinkSync(filePath);
                removed += 1;
            } catch {}
        }
    }
    return removed;
}

export class ScreenCapture {
    constructor({ tempDir = null, maxHistory = 10 } = {}) {
        this._tempDir = tempDir || path.join(os.tmpdir(), 'aria-vision-captures');
        this._maxHistory = maxHistory;
        this._tempTtlMs = CAPTURE_TTL_MS;
        this._history = []; // [{ id, filePath, filename, timestamp, width, height, monitorIndex, region, hash, sizeBytes }]
        pruneCaptureFiles(this._tempDir, { maxCaptures: this._maxHistory, maxAgeMs: this._tempTtlMs });
    }

    getTempDir(workspaceDir, persistCaptures = false) {
        const dir = persistCaptures
            ? path.join(workspaceDir, '.aria_vision_captures')
            : this._tempDir;
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        return dir;
    }

    async listMonitors() {
        if (process.platform !== 'win32') return [];
        const ps = `
Add-Type -AssemblyName System.Windows.Forms
$i = 0
$list = @()
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
    $list += @{
        index = $i
        deviceName = $s.DeviceName
        primary = [bool]$s.Primary
        x = [int]$s.Bounds.X
        y = [int]$s.Bounds.Y
        width = [int]$s.Bounds.Width
        height = [int]$s.Bounds.Height
    }
    $i++
}
ConvertTo-Json -InputObject @($list) -Compress
`;
        const encoded = Buffer.from(ps, 'utf16le').toString('base64');
        const { stdout } = await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
            { timeout: 8000, windowsHide: true }
        );
        const parsed = JSON.parse(stdout.trim() || '[]');
        return Array.isArray(parsed) ? parsed : [parsed];
    }

    async capture(workspaceDir, options = {}) {
        if (process.platform !== 'win32') {
            throw new Error('ScreenCapture currently supports Windows only.');
        }

        const persistCaptures = options.persistCaptures === true;
        const maxCaptures = Number.isInteger(options.maxCaptures)
            ? Math.max(1, options.maxCaptures)
            : this._maxHistory;
        const dir = this.getTempDir(workspaceDir, persistCaptures);
        pruneCaptureFiles(dir, {
            maxCaptures,
            maxAgeMs: persistCaptures ? Infinity : this._tempTtlMs,
        });
        const legacyTempDir = path.join(workspaceDir, '.aria_vision_tmp');
        if (legacyTempDir !== dir) {
            pruneCaptureFiles(legacyTempDir, { maxCaptures, maxAgeMs: this._tempTtlMs });
        }
        const id = `capture_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const filename = `${id}.png`;
        const filePath = path.join(dir, filename);
        const jpegPath = path.join(dir, `${id}_vlm.jpg`);

        const monitorIndex = Number.isInteger(options.monitorIndex) ? options.monitorIndex : -1;
        let region = options.region && typeof options.region === 'object' ? options.region : null;
        if (!region && options.activeWindowBounds && options.activeWindowBounds.width > 50 && options.activeWindowBounds.height > 50) {
            region = options.activeWindowBounds;
        }
        if (!region && monitorIndex >= 0) {
            try {
                const monitors = await this.listMonitors();
                const mon = monitors.find(m => m.index === monitorIndex);
                if (mon) {
                    region = { x: mon.x, y: mon.y, width: mon.width, height: mon.height };
                }
            } catch {}
        }

        const maxWidth = Number(options.maxVlmWidth) || 1280;
        const jpegQuality = Number(options.jpegQuality) || 80;

        const env = {
            ...process.env,
            ARIA_OUT_PNG: filePath,
            ARIA_OUT_JPG: jpegPath,
            ARIA_MON_IDX: String(monitorIndex),
            ARIA_HAS_REGION: region ? '1' : '0',
            ARIA_RX: String(Math.round(region?.x ?? 0)),
            ARIA_RY: String(Math.round(region?.y ?? 0)),
            ARIA_RW: String(Math.round(region?.width ?? 1)),
            ARIA_RH: String(Math.round(region?.height ?? 1)),
            ARIA_MAX_W: String(maxWidth),
            ARIA_JPG_Q: String(jpegQuality),
        };

        const { stdout } = await execFileAsync(
            'python',
            [CAPTURE_SCRIPT],
            { timeout: 12000, windowsHide: true, env, signal: options.signal || undefined }
        );

        const meta = JSON.parse(stdout.trim());
        const pngBuf = fs.readFileSync(filePath);
        const hash = crypto.createHash('sha256').update(pngBuf).digest('hex').slice(0, 24);

        const record = {
            id,
            filename,
            filePath,
            vlmPath: jpegPath,
            vlmFilename: `${id}_vlm.jpg`,
            timestamp: Date.now(),
            width: meta.width,
            height: meta.height,
            vlmWidth: meta.vlmWidth,
            vlmHeight: meta.vlmHeight,
            x: meta.x,
            y: meta.y,
            monitorIndex,
            region,
            persistent: persistCaptures,
            sizeBytes: pngBuf.length,
            vlmSizeBytes: fs.existsSync(jpegPath) ? fs.statSync(jpegPath).size : 0,
            hash,
            signature: Array.isArray(meta.signature) ? meta.signature : null,
            previewUrl: `/vision-temp/${encodeURIComponent(filename)}`,
        };

        this._history.push(record);
        this._enforceRetention(dir, maxCaptures, persistCaptures);
        return record;
    }

    _enforceRetention(dir = this._tempDir, maxCaptures = this._maxHistory, persistCaptures = false) {
        while (this._history.length > maxCaptures) {
            const oldest = this._history.shift();
            if (!oldest) continue;
            try { if (fs.existsSync(oldest.filePath)) fs.unlinkSync(oldest.filePath); } catch {}
            try { if (oldest.vlmPath && fs.existsSync(oldest.vlmPath)) fs.unlinkSync(oldest.vlmPath); } catch {}
        }
        pruneCaptureFiles(dir, {
            maxCaptures,
            maxAgeMs: persistCaptures ? Infinity : this._tempTtlMs,
        });
    }

    getHistory() {
        return this._history.map(({ filePath, vlmPath, signature, ...safeMeta }) => safeMeta);
    }

    getLatest() {
        return this._history.length ? this._history[this._history.length - 1] : null;
    }

    clearTempFiles({ workspaceDir = process.cwd() } = {}) {
        while (this._history.length) {
            const item = this._history.shift();
            try { if (fs.existsSync(item.filePath)) fs.unlinkSync(item.filePath); } catch {}
            try { if (item.vlmPath && fs.existsSync(item.vlmPath)) fs.unlinkSync(item.vlmPath); } catch {}
        }
        const dirs = new Set([
            this._tempDir,
            path.join(workspaceDir, '.aria_vision_captures'),
            path.join(workspaceDir, '.aria_vision_tmp'),
        ]);
        for (const dir of dirs) pruneCaptureFiles(dir, { maxCaptures: 0 });
    }
}

export default ScreenCapture;
