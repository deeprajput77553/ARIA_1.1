// server/src/voice/TTSService.js
// Manages a persistent Python edge-tts worker for natural human-sounding neural female speech.

import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import Logger from '../utils/Logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TTS_WORKER_SCRIPT = path.join(__dirname, 'scripts', 'tts_worker.py');

export class TTSService {
    constructor() {
        this._worker = null;
        this._ready = false;
        this._loadingPromise = null;
        this._defaultVoice = process.env.ARIA_TTS_VOICE || 'en-US-AvaNeural';
        this._pending = new Map();
        this._stdoutBuf = '';
        this._lastError = null;
    }

    getStatus() {
        return {
            ready: this._ready,
            running: !!this._worker,
            voice: this._defaultVoice,
            lastError: this._lastError,
        };
    }

    async ensureStarted() {
        if (this._worker && this._ready) return;
        if (this._loadingPromise) return this._loadingPromise;

        this._loadingPromise = new Promise((resolve, reject) => {
            const child = spawn('python', ['-u', TTS_WORKER_SCRIPT], {
                windowsHide: true,
                env: {
                    ...process.env,
                    ARIA_TTS_VOICE: this._defaultVoice,
                },
            });

            this._worker = child;
            this._stdoutBuf = '';
            let settled = false;

            const startupTimer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    this._loadingPromise = null;
                    reject(new Error('TTS worker startup timed out'));
                }
            }, 15_000);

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
                            Logger.success(`[TTS] edge-tts neural voice ready (${msg.voice})`);
                            if (!settled) { settled = true; this._loadingPromise = null; resolve(); }
                        } else {
                            this._ready = false;
                            this._lastError = msg.error || 'edge-tts failed';
                            if (!settled) { settled = true; this._loadingPromise = null; reject(new Error(this._lastError)); }
                        }
                        continue;
                    }

                    if (msg.id && this._pending.has(msg.id)) {
                        const entry = this._pending.get(msg.id);
                        this._pending.delete(msg.id);
                        clearTimeout(entry.timer);
                        if (msg.ok) entry.resolve(msg);
                        else entry.reject(new Error(msg.error || 'TTS synthesis failed'));
                    }
                }
            });

            child.stderr.on('data', (chunk) => {
                const txt = chunk.toString('utf-8').trim();
                if (txt) Logger.debug(`[TTS stderr] ${txt.slice(0, 200)}`);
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
                    entry.reject(new Error(`TTS worker exited (code ${code})`));
                    this._pending.delete(id);
                }
                if (!settled) {
                    settled = true;
                    this._loadingPromise = null;
                    reject(new Error(`TTS worker exited during startup (code ${code})`));
                }
            });
        });

        return this._loadingPromise;
    }

    shutdown() {
        if (this._worker) {
            try {
                this._worker.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n');
                this._worker.kill();
            } catch {}
            this._worker = null;
            this._ready = false;
            this._loadingPromise = null;
            for (const [id, entry] of this._pending.entries()) {
                clearTimeout(entry.timer);
                entry.reject(new Error('TTS worker stopped for sleep mode'));
                this._pending.delete(id);
            }
        }
    }

    async synthesize(text, { voice = null, rate = 1.0, pitch = 1.0 } = {}) {
        const normalized = String(text || '')
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .map(line => line.trim())
            .filter(Boolean)
            .map(line => (/[.!?,:;…]$/.test(line) ? line : `${line}.`))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!normalized) throw new Error('Empty text for TTS');

        await this.ensureStarted();
        const id = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._pending.delete(id);
                reject(new Error('TTS synthesis timed out after 20s'));
            }, 20_000);

            this._pending.set(id, { resolve, reject, timer });
            this._worker.stdin.write(JSON.stringify({
                id,
                text: normalized,
                voice: voice || this._defaultVoice,
                rate,
                pitch,
            }) + '\n');
        });
    }
}

export const ttsService = new TTSService();
export default TTSService;
