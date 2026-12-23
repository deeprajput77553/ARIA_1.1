import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import { promisify } from 'util';
import crypto from 'crypto';
import Logger from '../utils/Logger.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STORE_PATH = path.resolve(__dirname, '..', '..', '.aria-triggers.json');

/**
 * Manages time-based (one-shot / interval) and condition-based triggers
 * that can wake the Aria server from low-power sleep and execute notifications
 * or pipeline prompts automatically, with optional disk persistence.
 */
export class TriggerManager {
    constructor({ storePath = DEFAULT_STORE_PATH, persist = true } = {}) {
        this.triggers = new Map();
        this.storePath = storePath;
        this.persist = persist;
        this._wakeFn = null;
        this._notifyFn = null;
        this._runPromptFn = null;
        this._broadcastFn = null;
        this._conditionPollTimer = null;
        this._polling = false;
    }

    configure({ wakeFn = null, notifyFn = null, runPromptFn = null, broadcastFn = null } = {}) {
        if (wakeFn) this._wakeFn = wakeFn;
        if (notifyFn) this._notifyFn = notifyFn;
        if (runPromptFn) this._runPromptFn = runPromptFn;
        if (broadcastFn) this._broadcastFn = broadcastFn;
    }

    hasActiveTriggers() {
        for (const t of this.triggers.values()) {
            if (t.status === 'active') return true;
        }
        return false;
    }

    hasImminentTriggers(windowMs = 20_000) {
        const now = Date.now();
        for (const t of this.triggers.values()) {
            if (t.status !== 'active') continue;
            if (t.kind === 'condition' && (t.condition?.type === 'window_open' || t.condition?.type === 'notification_received')) return true;
            if (t.nextFireAt && (t.nextFireAt - now) <= windowMs) return true;
        }
        return false;
    }

    async handleIncomingNotification(entry = {}) {
        const haystack = [entry.appName, entry.sourceName, entry.title, entry.body]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
        const active = Array.from(this.triggers.values()).filter(
            (t) => t.status === 'active' && t.kind === 'condition' && t.condition?.type === 'notification_received'
        );
        let fired = 0;
        for (const trigger of active) {
            const target = String(trigger.condition?.target || '*').trim().toLowerCase();
            const matches = !target || target === '*' || target === 'any' || haystack.includes(target);
            if (!matches) continue;
            fired += 1;
            const expandedPrompt = String(trigger.prompt || '')
                .replace(/\{app\}/gi, entry.sourceName || entry.appName || 'an app')
                .replace(/\{title\}/gi, entry.title || '')
                .replace(/\{body\}/gi, entry.body || '');
            const expandedMessage = String(trigger.message || '')
                .replace(/\{app\}/gi, entry.sourceName || entry.appName || 'an app')
                .replace(/\{title\}/gi, entry.title || '')
                .replace(/\{body\}/gi, entry.body || '');
            const triggerSnapshot = { ...trigger, prompt: expandedPrompt, message: expandedMessage };
            trigger.fireCount += 1;
            this._saveToDisk();
            Logger.success(`[Trigger] Notification trigger ${trigger.id} fired for ${entry.sourceName || entry.appName}`);
            this._broadcastState('trigger:fired', { triggerId: trigger.id, notification: entry });
            await this._fireTrigger(triggerSnapshot);
        }
        return fired;
    }

    listTriggers() {
        return Array.from(this.triggers.values()).map(t => ({
            id: t.id,
            kind: t.kind,
            label: t.label,
            actionType: t.actionType,
            message: t.message || null,
            prompt: t.prompt || null,
            delayMs: t.delayMs || null,
            intervalMs: t.intervalMs || null,
            condition: t.condition || null,
            status: t.status,
            createdAt: t.createdAt,
            nextFireAt: t.nextFireAt || null,
            fireCount: t.fireCount,
        }));
    }

    _saveToDisk() {
        if (!this.persist || !this.storePath) return;
        try {
            const active = this.listTriggers().filter(t => t.status === 'active');
            fs.writeFileSync(this.storePath, JSON.stringify({ updatedAt: Date.now(), triggers: active }, null, 2), 'utf8');
        } catch (err) {
            Logger.warn(`[Trigger] Failed to persist triggers: ${err.message}`);
        }
    }

    restorePersistedTriggers() {
        if (!this.persist || !this.storePath || !fs.existsSync(this.storePath)) return 0;
        try {
            const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
            const saved = Array.isArray(raw?.triggers) ? raw.triggers : [];
            const now = Date.now();
            let restored = 0;

            for (const item of saved) {
                if (!item || item.status !== 'active' || this.triggers.has(item.id)) continue;
                if (item.kind === 'condition' && item.condition?.type && item.condition?.target) {
                    this.scheduleConditionTrigger({
                        id: item.id,
                        label: item.label,
                        condition: item.condition,
                        actionType: item.actionType || 'prompt',
                        message: item.message || '',
                        prompt: item.prompt || '',
                        pollIntervalMs: item.intervalMs || 3000,
                        createdAt: item.createdAt || now,
                        fireCount: item.fireCount || 0,
                    });
                    restored += 1;
                } else {
                    const remainingMs = item.nextFireAt ? Math.max(250, item.nextFireAt - now) : (item.delayMs || 1000);
                    this.scheduleTimeTrigger({
                        id: item.id,
                        label: item.label,
                        delayMs: remainingMs,
                        intervalMs: item.intervalMs || 0,
                        repeat: item.kind === 'interval',
                        actionType: item.actionType || 'notification',
                        message: item.message || '',
                        prompt: item.prompt || '',
                        createdAt: item.createdAt || now,
                        fireCount: item.fireCount || 0,
                    });
                    restored += 1;
                }
            }
            if (restored > 0) {
                Logger.info(`[Trigger] Restored ${restored} persisted trigger(s) from disk.`);
            }
            return restored;
        } catch (err) {
            Logger.warn(`[Trigger] Failed to restore persisted triggers: ${err.message}`);
            return 0;
        }
    }

    _broadcastState(eventType = 'trigger:updated', extra = {}) {
        if (!this._broadcastFn) return;
        try {
            this._broadcastFn({
                type: eventType,
                payload: {
                    triggers: this.listTriggers(),
                    ...extra,
                },
            });
        } catch { /* ignore ws broadcast errors */ }
    }

    /**
     * Schedule a one-shot delayed trigger or recurring interval trigger.
     */
    scheduleTimeTrigger({
        id: forcedId = null,
        label = '',
        delayMs = 0,
        intervalMs = 0,
        actionType = 'notification',
        message = '',
        prompt = '',
        repeat = false,
        createdAt = null,
        fireCount = 0,
    }) {
        const id = forcedId || `trg_${crypto.randomUUID().slice(0, 8)}`;
        const safeDelay = Math.max(250, Number(delayMs) || Number(intervalMs) || 1000);
        const safeInterval = repeat ? Math.max(1000, Number(intervalMs) || safeDelay) : 0;
        const now = Date.now();

        const trigger = {
            id,
            kind: repeat ? 'interval' : 'time',
            label: label || (actionType === 'notification' ? `Notify: ${message}` : `Run: ${prompt}`),
            actionType,
            message,
            prompt,
            delayMs: safeDelay,
            intervalMs: safeInterval,
            condition: null,
            status: 'active',
            createdAt: createdAt || now,
            nextFireAt: now + safeDelay,
            fireCount,
            _timer: null,
        };

        const fire = async () => {
            if (trigger.status !== 'active') return;
            await this._fireTrigger(trigger);
            if (repeat && trigger.status === 'active') {
                trigger.nextFireAt = Date.now() + safeInterval;
                trigger._timer = setTimeout(fire, safeInterval);
                if (typeof trigger._timer.unref === 'function') trigger._timer.unref();
                this._saveToDisk();
                this._broadcastState('trigger:updated');
            } else {
                trigger.status = 'completed';
                trigger.nextFireAt = null;
                this._saveToDisk();
                this._broadcastState('trigger:updated');
            }
        };

        trigger._timer = setTimeout(fire, safeDelay);
        if (typeof trigger._timer.unref === 'function') trigger._timer.unref();
        this.triggers.set(id, trigger);
        this._saveToDisk();

        Logger.info(`[Trigger] Scheduled ${trigger.kind} trigger ${id} in ${(safeDelay / 1000).toFixed(1)}s: "${trigger.label}"`);
        this._broadcastState('trigger:created', { triggerId: id });
        return trigger;
    }

    /**
     * Schedule a condition-based trigger that polls until satisfied,
     * then wakes the pipeline and runs the action.
     * Supported condition.type: 'window_open' | 'process_running' | 'file_exists'
     */
    scheduleConditionTrigger({
        id: forcedId = null,
        label = '',
        condition,
        actionType = 'prompt',
        message = '',
        prompt = '',
        pollIntervalMs = 3000,
        createdAt = null,
        fireCount = 0,
    }) {
        if (!condition || !condition.type || !condition.target) {
            throw new Error('Condition trigger requires condition.type and condition.target');
        }
        const id = forcedId || `trg_${crypto.randomUUID().slice(0, 8)}`;
        const now = Date.now();
        const trigger = {
            id,
            kind: 'condition',
            label: label || `When ${condition.type}(${condition.target})`,
            actionType,
            message,
            prompt,
            delayMs: null,
            intervalMs: Math.max(1500, Number(pollIntervalMs) || 3000),
            condition: { type: String(condition.type), target: String(condition.target) },
            status: 'active',
            createdAt: createdAt || now,
            nextFireAt: null,
            fireCount,
            _wasMatched: false,
            _timer: null,
        };

        this.triggers.set(id, trigger);
        this._saveToDisk();
        this._ensureConditionPolling();

        Logger.info(`[Trigger] Armed condition trigger ${id}: ${trigger.condition.type}("${trigger.condition.target}")`);
        this._broadcastState('trigger:created', { triggerId: id });
        return trigger;
    }

    cancelTrigger(id) {
        const trigger = this.triggers.get(id);
        if (!trigger) return false;
        trigger.status = 'cancelled';
        if (trigger._timer) {
            clearTimeout(trigger._timer);
            trigger._timer = null;
        }
        this._saveToDisk();
        this._maybeStopConditionPolling();
        Logger.info(`[Trigger] Cancelled trigger ${id}`);
        this._broadcastState('trigger:cancelled', { triggerId: id });
        return true;
    }

    clearAll() {
        for (const t of this.triggers.values()) {
            if (t._timer) clearTimeout(t._timer);
            t.status = 'cancelled';
        }
        this.triggers.clear();
        this._saveToDisk();
        this._maybeStopConditionPolling();
        this._broadcastState('trigger:updated');
    }

    _ensureConditionPolling() {
        if (this._conditionPollTimer) return;
        this._conditionPollTimer = setInterval(() => {
            this._pollConditions().catch(err => Logger.warn(`[Trigger] Poll error: ${err.message}`));
        }, 2500);
        if (typeof this._conditionPollTimer.unref === 'function') this._conditionPollTimer.unref();
    }

    _maybeStopConditionPolling() {
        const hasCondition = Array.from(this.triggers.values()).some(t => t.status === 'active' && t.kind === 'condition');
        if (!hasCondition && this._conditionPollTimer) {
            clearInterval(this._conditionPollTimer);
            this._conditionPollTimer = null;
        }
    }

    async _pollConditions() {
        if (this._polling) return;
        const active = Array.from(this.triggers.values()).filter(t => t.status === 'active' && t.kind === 'condition');
        if (active.length === 0) {
            this._maybeStopConditionPolling();
            return;
        }

        this._polling = true;
        try {
            const needWindows = active.some(t => t.condition.type === 'window_open' || t.condition.type === 'process_running');
            let openWindowsText = '';
            if (needWindows) {
                openWindowsText = await this._getOpenWindowsSnapshot();
            }

            for (const trigger of active) {
                if (trigger.status !== 'active') continue;
                const matched = await this._evaluateCondition(trigger.condition, openWindowsText);
                if (matched && !trigger._wasMatched) {
                    trigger._wasMatched = true;
                    await this._fireTrigger(trigger);
                    trigger.status = 'completed';
                    this._saveToDisk();
                    this._broadcastState('trigger:updated');
                } else if (!matched) {
                    trigger._wasMatched = false;
                }
            }
        } finally {
            this._polling = false;
            this._maybeStopConditionPolling();
        }
    }

    async _getOpenWindowsSnapshot() {
        try {
            const { stdout } = await execFileAsync(
                'powershell.exe',
                ['-NoProfile', '-Command', "Get-Process | Where-Object { $_.MainWindowTitle -ne '' -or $_.ProcessName } | ForEach-Object { \"$($_.ProcessName)|$($_.MainWindowTitle)\" }"],
                { timeout: 2500, windowsHide: true }
            );
            return String(stdout || '').toLowerCase();
        } catch {
            return '';
        }
    }

    async _evaluateCondition(condition, openWindowsText) {
        const target = String(condition.target || '').toLowerCase().trim();
        if (!target) return false;
        switch (condition.type) {
            case 'file_exists':
                return fs.existsSync(condition.target);
            case 'window_open':
            case 'process_running':
                return openWindowsText.includes(target);
            default:
                return false;
        }
    }

    async _fireTrigger(trigger) {
        trigger.fireCount += 1;
        Logger.success(`[Trigger] Firing ${trigger.kind} trigger ${trigger.id}: "${trigger.label}"`);

        if (this._wakeFn) {
            try {
                await this._wakeFn(`trigger:${trigger.id}`);
            } catch (err) {
                Logger.warn(`[Trigger] Wake warning: ${err.message}`);
            }
        }

        this._broadcastState('trigger:fired', {
            triggerId: trigger.id,
            label: trigger.label,
            actionType: trigger.actionType,
            message: trigger.message || null,
            prompt: trigger.prompt || null,
        });

        try {
            if (trigger.actionType === 'notification' && this._notifyFn && trigger.message) {
                await this._notifyFn(trigger.message);
            } else if (trigger.actionType === 'prompt' && this._runPromptFn && trigger.prompt) {
                await this._runPromptFn(trigger.prompt, trigger);
            }
        } catch (err) {
            Logger.error(`[Trigger] Action failed for ${trigger.id}: ${err.message}`);
        }
    }
}

export const triggerManager = new TriggerManager();
export default triggerManager;
