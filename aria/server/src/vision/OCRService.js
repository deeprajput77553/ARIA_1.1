// server/src/vision/OCRService.js
// Extracts screen text and bounding boxes using Windows Native OCR (Windows.Media.Ocr.OcrEngine)
// as the primary fast/offline engine, with optional NVIDIA PaddleOCR cloud fallback.

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { getNvidiaApiKey } from '../layers/OutputLayer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WIN_OCR_SCRIPT_PATH = path.join(__dirname, 'scripts', 'ocr_win.ps1');

export class OCRService {
    constructor() {
        this.nvidiaOcrUrl = process.env.NVIDIA_OCR_URL || 'https://ai.api.nvidia.com/v1/cv/baidu/paddleocr';
    }

    async extractText(captureRecord, {
        preferCloud = false,
        allowCloud = true,
        allowLocal = true,
        workspaceDir = process.cwd(),
        signal = null,
    } = {}) {
        if (!captureRecord?.filePath || !fs.existsSync(captureRecord.filePath)) {
            throw new Error('Screenshot file missing for OCR.');
        }

        if (preferCloud && allowCloud) {
            const cloud = await this._runNvidiaOcr(captureRecord, workspaceDir, signal).catch(() => null);
            if (cloud) return cloud;
        }

        if (allowLocal && process.platform === 'win32') {
            const local = await this._runWindowsOcr(captureRecord.filePath, signal);
            if (local && local.ok) return local;
        }

        if (!preferCloud && allowCloud) {
            const cloud = await this._runNvidiaOcr(captureRecord, workspaceDir, signal).catch(() => null);
            if (cloud) return cloud;
        }

        return {
            ok: false,
            provider: 'none',
            text: '',
            lines: [],
            elements: [],
            error: signal?.aborted ? 'OCR aborted.' : 'No OCR engine available.',
        };
    }

    async _runWindowsOcr(filePath, signal = null) {
        if (signal?.aborted) {
            return { ok: false, provider: 'windows-ocr', error: 'Aborted', text: '', lines: [], elements: [] };
        }
        const t0 = Date.now();
        try {
            const script = fs.readFileSync(WIN_OCR_SCRIPT_PATH, 'utf-8');
            const stdout = await new Promise((resolve, reject) => {
                const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
                    windowsHide: true,
                    env: { ...process.env, ARIA_OCR_PATH: filePath },
                });
                let out = '';
                let err = '';
                let onAbort = null;
                const cleanup = () => {
                    clearTimeout(timer);
                    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
                };
                const timer = setTimeout(() => {
                    child.kill();
                    cleanup();
                    reject(new Error('Windows OCR timed out after 15s'));
                }, 15000);
                if (signal) {
                    onAbort = () => {
                        try { child.kill(); } catch {}
                        cleanup();
                        reject(new Error('Aborted'));
                    };
                    signal.addEventListener('abort', onAbort, { once: true });
                }
                child.stdout.on('data', d => { out += d.toString('utf-8'); });
                child.stderr.on('data', d => { err += d.toString('utf-8'); });
                child.on('error', e => { cleanup(); reject(e); });
                child.on('close', code => {
                    cleanup();
                    if (code !== 0 && !out.trim()) reject(new Error(err.trim() || `Exit code ${code}`));
                    else resolve(out);
                });
                child.stdin.write(script + '\n');
                child.stdin.end();
            });
            const raw = stdout.trim();
            if (!raw) throw new Error('Empty Windows OCR output');
            const b64Line = raw.split(/\r?\n/).find(l => l.trim().startsWith('ARIA_OCR_B64:'));
            const jsonStr = b64Line
                ? Buffer.from(b64Line.trim().slice('ARIA_OCR_B64:'.length), 'base64').toString('utf-8')
                : (raw.split(/\r?\n/).reverse().find(l => l.trim().startsWith('{')) || raw);
            const parsed = JSON.parse(jsonStr);
            return {
                ...parsed,
                elementCount: Array.isArray(parsed.elements) ? parsed.elements.length : 0,
                durationMs: Date.now() - t0,
            };
        } catch (err) {
            return { ok: false, provider: 'windows-ocr', error: err.message, text: '', lines: [], elements: [] };
        }
    }

    async _runNvidiaOcr(captureRecord, workspaceDir, signal = null) {
        const key = getNvidiaApiKey(workspaceDir);
        if (!key || signal?.aborted) return null;

        const imgPath = captureRecord.vlmPath && fs.existsSync(captureRecord.vlmPath)
            ? captureRecord.vlmPath
            : captureRecord.filePath;
        const buf = fs.readFileSync(imgPath);
        // NVIDIA /v1/cv inline base64 payload limit is ~180KB
        if (buf.length > 175_000) return null;

        const mime = imgPath.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
        const b64 = buf.toString('base64');
        const t0 = Date.now();

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const onAbort = signal ? () => controller.abort() : null;
        if (signal && onAbort) signal.addEventListener('abort', onAbort, { once: true });

        let res;
        try {
            res = await fetch(this.nvidiaOcrUrl, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${key}`,
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    input: [{ type: 'image_url', url: `data:${mime};base64,${b64}` }],
                }),
                signal: controller.signal,
            });
        } finally {
            clearTimeout(timer);
            if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        }

        if (!res.ok) return null;
        const data = await res.json();
        const items = data.data || [];
        const lines = [];
        const elements = [];

        for (const item of items) {
            const textDetections = item.text_detections || [];
            for (const det of textDetections) {
                const txt = det.text_prediction?.text || det.text || '';
                if (!txt) continue;
                lines.push(txt);
                const pts = det.bounding_policy?.points || [];
                const xs = pts.map(p => p.x);
                const ys = pts.map(p => p.y);
                elements.push({
                    text: txt,
                    x: xs.length ? Math.round(Math.min(...xs)) : 0,
                    y: ys.length ? Math.round(Math.min(...ys)) : 0,
                    width: xs.length ? Math.round(Math.max(...xs) - Math.min(...xs)) : 0,
                    height: ys.length ? Math.round(Math.max(...ys) - Math.min(...ys)) : 0,
                });
            }
        }

        return {
            ok: true,
            provider: 'nvidia-paddleocr',
            text: lines.join('\n'),
            lines,
            elements,
            elementCount: elements.length,
            durationMs: Date.now() - t0,
        };
    }

    search(ocrResult, query) {
        if (!ocrResult?.elements?.length || !query) return [];
        const q = query.toLowerCase();
        return ocrResult.elements.filter(el => (el.text || '').toLowerCase().includes(q));
    }
}

export default OCRService;
