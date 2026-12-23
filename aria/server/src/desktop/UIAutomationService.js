// server/src/desktop/UIAutomationService.js
// Queries interactive UI elements (Buttons, Edits, Links, Menus, Tabs) on Windows via UI Automation.

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { winSdkClient } from '../native/WinSdkClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_TREE_SCRIPT = path.join(__dirname, 'scripts', 'ui_tree.ps1');
const BROWSER_TABS_SCRIPT = path.join(__dirname, 'scripts', 'browser_tabs.ps1');

export class UIAutomationService {
    async _runPsScript(scriptPath, marker, env = {}, timeoutMs = 10_000) {
        const script = fs.readFileSync(scriptPath, 'utf-8');
        const stdout = await new Promise((resolve, reject) => {
            const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
                windowsHide: true,
                env: { ...process.env, ...env },
            });
            let out = '';
            let err = '';
            const timer = setTimeout(() => {
                child.kill();
                reject(new Error(`UI Automation script timed out (${path.basename(scriptPath)})`));
            }, timeoutMs);
            child.stdout.on('data', d => { out += d.toString('utf-8'); });
            child.stderr.on('data', d => { err += d.toString('utf-8'); });
            child.on('error', e => { clearTimeout(timer); reject(e); });
            child.on('close', code => {
                clearTimeout(timer);
                if (code !== 0 && !out.trim()) reject(new Error(err.trim() || `Exit ${code}`));
                else resolve(out);
            });
            child.stdin.write(script + '\n');
            child.stdin.end();
        });

        const line = stdout.split(/\r?\n/).find(l => l.trim().startsWith(marker));
        if (!line) throw new Error(`Missing ${marker} marker from UIAutomation`);
        const jsonStr = Buffer.from(line.trim().slice(marker.length), 'base64').toString('utf-8');
        return JSON.parse(jsonStr);
    }

    async getActiveWindowElements() {
        if (process.platform !== 'win32') {
            return { ok: false, elements: [], error: 'UI Automation only supported on Windows.' };
        }
        const t0 = Date.now();
        if (winSdkClient.isAvailable()) {
            try {
                const sdkTree = await winSdkClient.getUiTree(3500);
                if (
                    sdkTree
                    && typeof sdkTree.windowTitle === 'string'
                    && sdkTree.windowHandle
                    && Array.isArray(sdkTree.elements)
                    && sdkTree.elements.length > 0
                ) {
                    return { ok: true, ...sdkTree, via: 'AriaWinSdk', durationMs: Date.now() - t0 };
                }
            } catch {
                // Fall back to PowerShell ui_tree.ps1
            }
        }
        try {
            const parsed = await this._runPsScript(UI_TREE_SCRIPT, 'ARIA_UIA_B64:');
            return { ...parsed, durationMs: Date.now() - t0 };
        } catch (err) {
            return { ok: false, elements: [], error: err.message, durationMs: Date.now() - t0 };
        }
    }

    async getBrowserTabs(browser = '') {
        if (process.platform !== 'win32') {
            return { ok: false, tabs: [], tabCount: 0, error: 'Browser tab inspection only supported on Windows.' };
        }
        const t0 = Date.now();
        if (winSdkClient.isAvailable()) {
            try {
                const sdkTabs = await winSdkClient.listTabs(browser, 5000);
                if (sdkTabs?.ok && Array.isArray(sdkTabs.tabs)) {
                    return { ...sdkTabs, tabCount: sdkTabs.tabs.length, via: 'AriaWinSdk', durationMs: Date.now() - t0 };
                }
            } catch {
                // Fall back to PowerShell browser_tabs.ps1
            }
        }
        try {
            const parsed = await this._runPsScript(BROWSER_TABS_SCRIPT, 'ARIA_TABS_B64:', {
                ARIA_TAB_MODE: 'list',
                ARIA_TAB_BROWSER: browser || '',
            });
            const tabs = Array.isArray(parsed.tabs) ? parsed.tabs : [];
            return { ...parsed, tabs, tabCount: tabs.length, durationMs: Date.now() - t0 };
        } catch (err) {
            return { ok: false, tabs: [], tabCount: 0, error: err.message, durationMs: Date.now() - t0 };
        }
    }

    async switchBrowserTab(query, browser = '', { background = false } = {}) {
        if (process.platform !== 'win32') {
            return { ok: false, error: 'Browser tab switching only supported on Windows.' };
        }
        const t0 = Date.now();
        if (winSdkClient.isAvailable()) {
            try {
                const sdkSwitch = await winSdkClient.switchTab(query || '', browser || '', background, 5000);
                if (sdkSwitch?.ok) {
                    return { ...sdkSwitch, via: 'AriaWinSdk', durationMs: Date.now() - t0 };
                }
            } catch {
                // Fall back to PowerShell browser_tabs.ps1
            }
        }
        try {
            const parsed = await this._runPsScript(BROWSER_TABS_SCRIPT, 'ARIA_TABS_B64:', {
                ARIA_TAB_MODE: 'switch',
                ARIA_TAB_QUERY: query || '',
                ARIA_TAB_BROWSER: browser || '',
                ARIA_TAB_BACKGROUND: background ? '1' : '0',
            });
            return { ...parsed, durationMs: Date.now() - t0 };
        } catch (err) {
            return { ok: false, error: err.message, durationMs: Date.now() - t0 };
        }
    }

    findElement(elements, query) {
        if (!Array.isArray(elements) || !query) return null;
        if (typeof query === 'object') {
            const automationId = String(query.automationId || '').trim().toLowerCase();
            const name = String(query.name || query.target || '').trim().toLowerCase();
            const controlType = String(query.controlType || '').trim().toLowerCase();
            if (automationId) {
                const automationMatch = elements.find(e => String(e.automationId || '').toLowerCase() === automationId);
                if (automationMatch) return automationMatch;
            }
            if (name) {
                const exactName = elements.find(e =>
                    String(e.name || '').toLowerCase() === name
                    && (!controlType || String(e.controlType || '').toLowerCase() === controlType)
                );
                if (exactName) return exactName;
                const partialName = elements.find(e =>
                    String(e.name || '').toLowerCase().includes(name)
                    && (!controlType || String(e.controlType || '').toLowerCase() === controlType)
                );
                if (partialName) return partialName;
            }
            return null;
        }
        const q = String(query).toLowerCase().trim();
        return elements.find(e => (e.name || '').toLowerCase() === q)
            || elements.find(e => (e.name || '').toLowerCase().includes(q))
            || null;
    }
}

export default UIAutomationService;
