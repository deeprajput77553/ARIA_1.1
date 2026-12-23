// server/src/desktop/DesktopController.js
// Executes controlled, DPI-aware mouse, keyboard, and safe app-launch actions on Windows.
// Enforces explicit consent, sensitive-window safety checks, and dangerous-hotkey confirmation.

import path from 'path';
import crypto from 'crypto';
import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
const execFileAsync = promisify(execFile);
import { fileURLToPath } from 'url';
import Logger from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { visualContextManager } from '../vision/index.js';
import { UIAutomationService } from './UIAutomationService.js';
import { winSdkClient } from '../native/WinSdkClient.js';
import { toScreenOcrElements } from '../vision/VisionCoordinates.js';
import {
    findUniqueOcrTarget,
    resolveClickTarget,
    windowIdentityMatches,
} from './DesktopTargetResolver.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INPUT_SCRIPT = path.join(__dirname, 'scripts', 'desktop_input.py');

const DANGEROUS_HOTKEYS = new Set(['alt+f4', 'ctrl+w', 'ctrl+shift+delete', 'win+l']);

export class DesktopController {
    constructor() {
        this.enabled = false;              // Explicitly opt-in (OFF by default)
        this.requireConfirmation = true;   // Safe default: ask user before running actions
        this.pendingTtlMs = 5 * 60_000;
        this.uiAutomation = new UIAutomationService();
        this._pending = new Map();         // actionId -> { id, prompt, steps, createdAt, activeWindow }
        this._history = [];
    }

    getStatus() {
        this._expirePendingActions();
        return {
            enabled: this.enabled,
            requireConfirmation: this.requireConfirmation,
            pendingCount: this._pending.size,
            pending: [...this._pending.values()],
            recentCount: this._history.length,
        };
    }

    enable({ requireConfirmation } = {}) {
        this.enabled = true;
        if (typeof requireConfirmation === 'boolean') this.requireConfirmation = requireConfirmation;
        Logger.success(`[Desktop] Desktop Control enabled (confirm=${this.requireConfirmation}).`);
        bus.emit(AGENT_EVENTS.DESKTOP_STATUS, this.getStatus());
        return this.getStatus();
    }

    disable() {
        this.enabled = false;
        this._pending.clear();
        Logger.info('[Desktop] Desktop Control disabled.');
        bus.emit(AGENT_EVENTS.DESKTOP_STATUS, this.getStatus());
        return this.getStatus();
    }

    setPolicy({ requireConfirmation } = {}) {
        if (typeof requireConfirmation === 'boolean') this.requireConfirmation = requireConfirmation;
        bus.emit(AGENT_EVENTS.DESKTOP_STATUS, this.getStatus());
        return this.getStatus();
    }

    isHighRisk(steps = []) {
        return steps.some(s => {
            if (s.action === 'lock_screen') return true;
            if (s.action === 'hotkey' && Array.isArray(s.keys)) {
                const combo = s.keys.map(k => String(k).toLowerCase()).join('+');
                if (DANGEROUS_HOTKEYS.has(combo)) return true;
            }
            if (s.action === 'close_window' || s.action === 'close_tab') return true;
            if (s.action === 'window_action' && String(s.mode || '').toLowerCase() === 'close') return true;
            if (s.action === 'type_text' && /password|token|secret/i.test(String(s.text || ''))) return true;
            return false;
        });
    }

    queueForConfirmation({ prompt, steps, activeWindow, summary, workspaceDir }) {
        const id = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const now = Date.now();
        const item = {
            id,
            prompt,
            summary: summary || 'Execute desktop action plan',
            steps,
            activeWindow,
            workspaceDir,
            highRisk: this.isHighRisk(steps),
            createdAt: now,
            expiresAt: now + this.pendingTtlMs,
            riskLevel: this.isHighRisk(steps) ? 'high' : 'standard',
        };
        this._pending.set(id, item);
        bus.emit(AGENT_EVENTS.DESKTOP_PENDING, item);
        return item;
    }

    async approve(actionId) {
        const item = this._pending.get(actionId);
        if (!item) throw new Error(`Pending desktop action "${actionId}" not found or expired.`);
        if (item.expiresAt && Date.now() >= item.expiresAt) {
            this._pending.delete(actionId);
            throw new Error(`Pending desktop action "${actionId}" expired.`);
        }
        this._pending.delete(actionId);
        bus.emit(AGENT_EVENTS.DESKTOP_STATUS, this.getStatus());
        return await this.executeSteps(item.steps, {
            prompt: item.prompt,
            actionId,
            workspaceDir: item.workspaceDir,
        });
    }

    reject(actionId) {
        const item = this._pending.get(actionId);
        if (item) this._pending.delete(actionId);
        bus.emit(AGENT_EVENTS.DESKTOP_REJECTED, { id: actionId });
        bus.emit(AGENT_EVENTS.DESKTOP_STATUS, this.getStatus());
        return { rejected: true, id: actionId };
    }

    _expirePendingActions() {
        const now = Date.now();
        for (const [id, item] of this._pending.entries()) {
            if (item.expiresAt && now >= item.expiresAt) {
                this._pending.delete(id);
                bus.emit(AGENT_EVENTS.DESKTOP_REJECTED, { id, reason: 'expired' });
            }
        }
    }

    async _groundLiveTargets(steps, activeWindow, workspaceDir) {
        const clickActions = ['click', 'click_element', 'double_click', 'right_click'];
        const clickIndexes = steps.flatMap((step, index) => clickActions.includes(step.action) ? [index] : []);
        if (clickIndexes.length === 0) return steps.map(step => ({ ...step }));
        if (clickIndexes.length > 1) {
            throw new Error('Only one click is allowed per observation. Re-observe before the next click.');
        }
        if (clickIndexes.length === 1 && clickIndexes[0] !== 0) {
            throw new Error('A click after another action requires a fresh observation. Split the actions into separate steps.');
        }

        const uia = await this.uiAutomation.getActiveWindowElements();
        if (!uia.ok || !windowIdentityMatches(
            { handle: activeWindow?.handle, pid: activeWindow?.pid },
            { handle: uia.windowHandle, pid: uia.processId }
        )) {
            throw new Error('The active window changed or could not be identified. Re-observe before clicking.');
        }
        if (!uia.windowHandle || !uia.processId) {
            throw new Error('The active window identity is incomplete. Re-observe before clicking.');
        }

        const result = steps.map(step => {
            if (!clickActions.includes(step.action)) return { ...step };
            if (step.groundedWindow && !windowIdentityMatches(step.groundedWindow, activeWindow)) {
                throw new Error('The active window changed since the click target was observed. Re-observe before clicking.');
            }
            const resolved = resolveClickTarget(step, uia.elements, this.uiAutomation);
            return resolved ? {
                ...resolved,
                groundedWindow: { handle: uia.windowHandle, pid: uia.processId },
            } : null;
        });

        const unresolvedOcr = result.findIndex((step, index) => {
            const original = steps[index];
            const target = original.target && typeof original.target === 'object'
                ? (original.target.name || original.target.target)
                : original.target;
            return clickActions.includes(original.action) && !step
                && typeof target === 'string' && target.trim().length > 0;
        });
        if (unresolvedOcr >= 0) {
            const step = steps[unresolvedOcr];
            const permissions = visualContextManager.permissions;
            if (!permissions.enabled || permissions.paused || !permissions.allowLocalOcr) {
                throw new Error('Fresh OCR verification requires enabled Screen Awareness and local OCR permission.');
            }

            const capture = await visualContextManager.captureOnly(workspaceDir, {
                explicit: false,
                activeWindowOnly: true,
                forceRefreshWindow: true,
            });
            if (!windowIdentityMatches(
                { handle: activeWindow?.handle, pid: activeWindow?.pid },
                { handle: capture.activeWindow?.handle, pid: capture.activeWindow?.pid }
            )) {
                throw new Error('The active window changed during OCR verification. Re-observe before clicking.');
            }

            const ocr = await visualContextManager.ocrService.extractText(capture.record, {
                allowLocal: true,
                allowCloud: false,
                workspaceDir,
            });
            if (!ocr.ok || ocr.provider !== 'windows-ocr') {
                throw new Error(`Fresh local OCR could not verify the click target: ${ocr.error || 'OCR unavailable'}`);
            }
            const elements = toScreenOcrElements(ocr.elements, capture.record);
            const targetName = typeof step.target === 'object'
                ? (step.target.name || step.target.target || '')
                : step.target;
            const freshTarget = findUniqueOcrTarget(elements, targetName);
            if (!freshTarget) {
                throw new Error(`Fresh OCR could not uniquely locate "${targetName || 'the requested target'}".`);
            }
            result[unresolvedOcr] = {
                ...step,
                ...freshTarget,
                x: freshTarget.x,
                y: freshTarget.y,
                groundedBy: 'fresh-local-ocr',
                groundedWindow: { handle: capture.activeWindow.handle, pid: capture.activeWindow.pid },
            };
        }

        return result.filter(Boolean);
    }

    async executeSteps(steps, meta = {}) {
        if (!this.enabled) {
            throw new Error('Desktop Control is OFF. Enable Control first.');
        }
        if (!Array.isArray(steps) || steps.length === 0) {
            throw new Error('No desktop steps to execute.');
        }

        const originalSteps = steps;
        const clickActions = ['click', 'click_element', 'double_click', 'right_click'];
        const clickIndex = steps.findIndex(step => clickActions.includes(step.action));
        const preClickWaitResults = [];
        if (clickIndex > 0) {
            const beforeClick = steps.slice(0, clickIndex);
            if (beforeClick.some(step => step.action !== 'wait')) {
                throw new Error('A click after another action requires a fresh observation. Split the actions into separate steps.');
            }
            for (const wait of beforeClick) {
                const ms = Math.min(5000, Math.max(50, Number(wait.ms) || 400));
                await new Promise(resolve => setTimeout(resolve, ms));
                preClickWaitResults.push({ ok: true, action: 'wait', ms });
            }
            steps = steps.slice(clickIndex);
        }

        // Safety check against sensitive active windows before sending mouse/keys
        const activeWindow = await visualContextManager.detectActiveWindow({ forceRefresh: true });
        const sens = visualContextManager.permissions.checkWindowSensitive(activeWindow);
        if (sens.sensitive) {
            throw new Error(`Blocked desktop input on sensitive window: ${sens.reason}`);
        }

        const groundedSteps = await this._groundLiveTargets(steps, activeWindow, meta.workspaceDir || process.cwd());
        if (groundedSteps.length === 0) {
            throw new Error('No desktop targets could be grounded against the live UI.');
        }
        if (groundedSteps.length !== steps.length) {
            throw new Error('A desktop click target moved or is no longer visible. Re-observe and retry.');
        }
        steps = groundedSteps.map(step => {
            if (step.action === 'scroll' && (step.x == null || step.y == null) && activeWindow?.bounds?.width > 100 && activeWindow?.bounds?.height > 100) {
                return {
                    ...step,
                    x: Math.round(activeWindow.bounds.x + activeWindow.bounds.width / 2),
                    y: Math.round(activeWindow.bounds.y + Math.min(activeWindow.bounds.height - 60, Math.max(180, Math.round(activeWindow.bounds.height * 0.55)))),
                };
            }
            return step;
        });

        bus.emit(AGENT_EVENTS.DESKTOP_EXECUTING, { actionId: meta.actionId || null, steps });
        Logger.stage('Desktop', `Executing ${steps.length} GUI action(s)...`);

        const isSingleLock = steps.length === 1 && (
            steps[0].action === 'lock_screen' ||
            (steps[0].action === 'hotkey' && Array.isArray(steps[0].keys) && steps[0].keys.map(k => String(k).toLowerCase()).join('+') === 'win+l')
        );

        const WIN_SDK_INPUT_ACTIONS = new Set([
            'click', 'double_click', 'right_click', 'move_mouse',
            'type_text', 'hotkey', 'scroll', 'wait', 'lock_screen', 'open_url',
        ]);
        const allSupportedBySdk = steps.every((s) => WIN_SDK_INPUT_ACTIONS.has(s.action));

        let result = null;
        if (isSingleLock && winSdkClient.isAvailable()) {
            try {
                const sdkRes = await winSdkClient.lockScreen(2500);
                result = { ok: true, results: [{ action: 'lock_screen', ok: Boolean(sdkRes?.locked ?? true), via: 'AriaWinSdk' }] };
            } catch {
                result = null;
            }
        } else if (allSupportedBySdk && winSdkClient.isAvailable()) {
            try {
                const sdkRes = await winSdkClient.executeActions(steps, {
                    allowElevated: Boolean(meta.allowElevated),
                    timeoutMs: 15_000,
                });
                if (sdkRes?.requiresElevation) {
                    throw new Error(sdkRes.error || 'Target window is elevated (Administrator). Enable Ask First elevation to control it.');
                }
                if (sdkRes?.ok && Array.isArray(sdkRes.results)) {
                    result = { ok: true, results: sdkRes.results, via: 'AriaWinSdk' };
                }
            } catch (sdkErr) {
                if (/Administrator|UIPI|elevated/i.test(sdkErr.message)) {
                    throw sdkErr;
                }
                result = null;
            }
        }

        if (!result) {
            result = await new Promise((resolve, reject) => {
                const child = spawn('python', [INPUT_SCRIPT], {
                    windowsHide: true,
                    env: {
                        ...process.env,
                        ARIA_DESKTOP_ACTIONS: JSON.stringify(steps),
                    },
                });
                let out = '';
                let err = '';
                const timer = setTimeout(() => {
                    child.kill();
                    reject(new Error('Desktop input execution timed out'));
                }, 25_000);
                child.stdout.on('data', d => { out += d.toString('utf-8'); });
                child.stderr.on('data', d => { err += d.toString('utf-8'); });
                child.on('error', e => { clearTimeout(timer); reject(e); });
                child.on('close', code => {
                    clearTimeout(timer);
                    try {
                        const parsed = JSON.parse(out.trim().split(/\r?\n/).pop() || '{}');
                        if (parsed.ok) resolve(parsed);
                        else reject(new Error(parsed.error || err.trim() || `Exit ${code}`));
                    } catch {
                        reject(new Error(err.trim() || out.trim() || `Desktop script failed (exit ${code})`));
                    }
                });
            });
        }

        const record = {
            id: meta.actionId || `exec_${Date.now()}`,
            prompt: meta.prompt || '',
            steps: [...originalSteps.slice(0, preClickWaitResults.length), ...steps],
            results: [...preClickWaitResults, ...result.results],
            groundedSteps: groundedSteps.length,
            riskLevel: this.isHighRisk(steps) ? 'high' : 'standard',
            verification: await this._verifyAfterExecution([...originalSteps.slice(0, preClickWaitResults.length), ...steps], activeWindow),
            ts: Date.now(),
        };
        this._history.push(record);
        if (this._history.length > 20) this._history.shift();
        bus.emit(AGENT_EVENTS.DESKTOP_DONE, record);
        Logger.success(`[Desktop] Completed ${steps.length} GUI action(s).`);
        return record;
    }

    async readPageClipboardText(workspaceDir = process.cwd()) {
        await this.executeSteps([
            { action: 'hotkey', keys: ['ctrl', 'a'] },
            { action: 'wait', ms: 120 },
            { action: 'hotkey', keys: ['ctrl', 'c'] },
            { action: 'wait', ms: 180 },
            { action: 'hotkey', keys: ['ctrl', 'home'] },
            { action: 'wait', ms: 120 },
        ], { prompt: 'Select and copy full page text', workspaceDir });

        const { stdout } = await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-Command', 'Get-Clipboard -Raw'],
            { timeout: 3000, windowsHide: true }
        );
        return String(stdout || '').trim();
    }

    async _verifyAfterExecution(steps, beforeWindow) {
        try {
            const afterWindow = await visualContextManager.detectActiveWindow({ forceRefresh: true });
            const uia = await this.uiAutomation.getActiveWindowElements();
            const elements = Array.isArray(uia.elements) ? uia.elements : [];
            const targetResults = steps
                .filter(step => ['click', 'click_element', 'double_click', 'right_click'].includes(step.action))
                .map(step => {
                    const target = step.target && typeof step.target === 'object'
                        ? step.target
                        : { name: step.target || '' };
                    const hit = this.uiAutomation.findElement(elements, target);
                    return {
                        name: target.name || target.automationId || 'unnamed',
                        groundedBy: step.groundedBy || 'unknown',
                        presentAfter: Boolean(hit),
                    };
                });
            return {
                ok: true,
                windowChanged:
                    String(beforeWindow?.title || '') !== String(afterWindow?.title || '')
                    || String(beforeWindow?.application || '') !== String(afterWindow?.application || ''),
                beforeWindow: beforeWindow?.title || null,
                afterWindow: afterWindow?.title || null,
                targets: targetResults,
            };
        } catch (err) {
            return { ok: false, error: err.message, targets: [] };
        }
    }
}

export const desktopController = new DesktopController();
export default DesktopController;
