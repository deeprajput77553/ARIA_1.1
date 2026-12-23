// Persistent C# / .NET 8 Windows SDK client (AriaWinSdk.exe) over stdin/stdout JSON-RPC.
// Replaces per-call PowerShell + Add-Type spawns when available on Windows.

import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveSdkExecutable() {
    const candidates = [
        process.env.ARIA_WIN_SDK_PATH,
        path.resolve(__dirname, '../../../native/AriaWinSdk/bin/Release/net8.0-windows10.0.19041.0/AriaWinSdk.exe'),
        path.resolve(__dirname, '../../../native/AriaWinSdk/bin/Debug/net8.0-windows10.0.19041.0/AriaWinSdk.exe'),
        path.resolve(__dirname, '../../../native/AriaWinSdk/bin/Release/net8.0-windows/AriaWinSdk.exe'),
        path.resolve(__dirname, '../../../native/AriaWinSdk/bin/Debug/net8.0-windows/AriaWinSdk.exe'),
    ].filter(Boolean);

    return candidates.find((p) => fs.existsSync(p)) || null;
}

export class WinSdkClient {
    constructor() {
        this._proc = null;
        this._rl = null;
        this._reqId = 0;
        this._pending = new Map();
        this._sdkPath = resolveSdkExecutable();
    }

    isAvailable() {
        if (process.platform !== 'win32') return false;
        if (!this._sdkPath || !fs.existsSync(this._sdkPath)) {
            this._sdkPath = resolveSdkExecutable();
        }
        return Boolean(this._sdkPath);
    }

    _ensureStarted() {
        if (this._proc && !this._proc.killed) return true;
        if (!this.isAvailable()) return false;

        try {
            const child = spawn(this._sdkPath, [], {
                stdio: ['pipe', 'pipe', 'ignore'],
                windowsHide: true,
            });

            this._proc = child;
            this._rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });

            this._rl.on('line', (line) => {
                if (!line.trim()) return;
                try {
                    const msg = JSON.parse(line);
                    const pending = this._pending.get(String(msg.id));
                    if (!pending) return;
                    this._pending.delete(String(msg.id));
                    clearTimeout(pending.timer);
                    if (msg.ok) pending.resolve(msg.result);
                    else pending.reject(new Error(msg.error || 'AriaWinSdk error'));
                } catch {
                    // Ignore malformed line
                }
            });

            const cleanup = (reason) => {
                if (this._proc === child) {
                    this._proc = null;
                    this._rl?.close();
                    this._rl = null;
                }
                for (const [, p] of this._pending) {
                    clearTimeout(p.timer);
                    p.reject(new Error(reason));
                }
                this._pending.clear();
            };

            child.on('exit', (code) => cleanup(`AriaWinSdk exited (${code})`));
            child.on('error', (err) => cleanup(err.message));
            return true;
        } catch {
            return false;
        }
    }

    request(cmd, params = {}, timeoutMs = 4000) {
        return new Promise((resolve, reject) => {
            if (!this._ensureStarted()) {
                return reject(new Error('AriaWinSdk.exe unavailable'));
            }
            const id = String(++this._reqId);
            const timer = setTimeout(() => {
                this._pending.delete(id);
                reject(new Error(`AriaWinSdk timeout on "${cmd}"`));
            }, timeoutMs);

            this._pending.set(id, { resolve, reject, timer });
            this._proc.stdin.write(JSON.stringify({ id, cmd, ...params }) + '\n');
        });
    }

    close() {
        const proc = this._proc;
        this._proc = null;
        this._rl?.close();
        this._rl = null;
        for (const [, p] of this._pending) {
            clearTimeout(p.timer);
            p.reject(new Error('AriaWinSdk client closed'));
        }
        this._pending.clear();
        if (proc && !proc.killed) {
            try { proc.kill(); } catch {}
        }
    }

    async getActiveWindow(timeoutMs = 2500) {
        return this.request('get_active_window', {}, timeoutMs);
    }

    async getUiTree(timeoutMs = 4000) {
        return this.request('get_ui_tree', {}, timeoutMs);
    }

    async lockScreen(timeoutMs = 2500) {
        return this.request('lock_screen', {}, timeoutMs);
    }

    async showNotification(title = 'Aria', message = '', timeoutMs = 4000) {
        return this.request('show_notification', { title, message }, timeoutMs);
    }

    async getNotifications(limit = 15, timeoutMs = 4000) {
        return this.request('get_notifications', { limit }, timeoutMs);
    }

    async listTabs(browser = '', timeoutMs = 5000) {
        return this.request('list_tabs', { browser }, timeoutMs);
    }

    async switchTab(query, browser = '', background = false, timeoutMs = 5000) {
        return this.request('switch_tab', { query, browser, background }, timeoutMs);
    }

    async executeActions(actions = [], { allowElevated = false, timeoutMs = 15_000 } = {}) {
        return this.request('input_action', { actions, allowElevated }, timeoutMs);
    }
}

export const winSdkClient = new WinSdkClient();
