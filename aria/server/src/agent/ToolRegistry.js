// src/agent/ToolRegistry.js
// Unified first-class tool registry powering Aria's ReAct AgentLoop.
// Exposes typed JSON Schema definitions (compatible with OpenAI/NVIDIA/Ollama tool calling),
// validates parameters, emits live EventBus signals, and bridges existing PluginManager plugins.

import fs from 'fs';
import path from 'path';
import Logger from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { pluginManager } from '../plugins/PluginManager.js';
import { triggerManager } from '../core/TriggerManager.js';
import { desktopController } from '../desktop/index.js';
import { formatTabListReport } from '../desktop/TabReport.js';
import { collectWindowsNotifications, formatNotificationDigest } from '../plugins/ReadNotifications.js';
import { buildNotificationSpokenSummary } from '../utils/SpokenSummary.js';

const TYPE_MAP = {
    string: 'string',
    number: 'number',
    integer: 'integer',
    boolean: 'boolean',
    array: 'array',
    object: 'object',
};

function pluginSchemaToJsonSchema(schema = {}) {
    const properties = {};
    const required = [];
    for (const [key, rules] of Object.entries(schema || {})) {
        const type = TYPE_MAP[String(rules?.type || 'string').toLowerCase()] || 'string';
        properties[key] = {
            type,
            description: String(rules?.description || key),
        };
        if (rules?.required) required.push(key);
    }
    return { type: 'object', properties, required };
}

function validateArgs(parameters = {}, args = {}) {
    const safeArgs = args && typeof args === 'object' ? args : {};
    const required = Array.isArray(parameters.required) ? parameters.required : [];
    for (const key of required) {
        if (safeArgs[key] === undefined || safeArgs[key] === null || safeArgs[key] === '') {
            return { valid: false, error: `Missing required parameter "${key}".` };
        }
    }
    return { valid: true, args: safeArgs };
}

export class ToolRegistry {
    constructor() {
        this._tools = new Map();
    }

    register(tool) {
        if (!tool || !tool.name || typeof tool.execute !== 'function') {
            Logger.warn(`[ToolRegistry] Skipped invalid tool: ${tool?.name || '(unnamed)'}`);
            return;
        }
        this._tools.set(tool.name, {
            name: String(tool.name),
            description: String(tool.description || ''),
            parameters: tool.parameters || { type: 'object', properties: {}, required: [] },
            riskLevel: tool.riskLevel || 'read',
            execute: tool.execute,
        });
    }

    has(name) { return this._tools.has(name); }
    get(name) { return this._tools.get(name) || null; }
    list()    { return [...this._tools.values()]; }
    names()   { return [...this._tools.keys()]; }

    /** Native OpenAI / NVIDIA NIM / Ollama tool definitions array. */
    toOpenAITools() {
        return this.list().map((t) => ({
            type: 'function',
            function: {
                name: t.name,
                description: t.description,
                parameters: t.parameters,
            },
        }));
    }

    /** Compact text catalog for fallback JSON-only models that reject native `tools`. */
    toPromptCatalog() {
        return this.list().map((t) => {
            const props = Object.entries(t.parameters?.properties || {})
                .map(([k, v]) => `${k}${t.parameters.required?.includes(k) ? '*' : ''}: ${v.type}`)
                .join(', ');
            return `- ${t.name}(${props}) — ${t.description}`;
        }).join('\n');
    }

    async execute(name, rawArgs = {}, runtime = {}) {
        const tool = this._tools.get(name);
        if (!tool) {
            return { ok: false, error: `Unknown tool "${name}".`, output: `Error: Unknown tool "${name}".` };
        }

        const { valid, error, args } = validateArgs(tool.parameters, rawArgs);
        if (!valid) {
            return { ok: false, error, output: `Validation error for ${name}: ${error}` };
        }

        const ctx = runtime.ctx || null;
        bus.emit(AGENT_EVENTS.TOOL_CALLED, { tool: name, args });
        Logger.toolCall('AgentLoop', `${name}(${JSON.stringify(args).slice(0, 180)})`);

        try {
            const result = await tool.execute(args, runtime);
            const normalized = typeof result === 'string'
                ? { ok: true, output: result }
                : { ok: result?.ok !== false, output: String(result?.output ?? result?.result ?? ''), data: result?.data };

            ctx?.recordToolCall?.(name, args, normalized.output);
            bus.emit(AGENT_EVENTS.TOOL_RESULT, {
                tool: name,
                ok: normalized.ok,
                preview: normalized.output.slice(0, 220),
            });
            return normalized;
        } catch (err) {
            const message = err?.message || String(err);
            ctx?.recordToolCall?.(name, args, `ERROR: ${message}`);
            bus.emit(AGENT_EVENTS.TOOL_ERROR, { tool: name, error: message });
            Logger.warn(`[ToolRegistry] Tool "${name}" failed: ${message}`);
            return { ok: false, error: message, output: `Tool "${name}" failed: ${message}` };
        }
    }
}

/**
 * Registers all built-in Aria tools (tabs, notifications, speech, triggers,
 * desktop automation, workspace, terminal) plus any PluginManager plugins.
 */
export function createDefaultToolRegistry(executionLayer, { includePlugins = true } = {}) {
    const registry = new ToolRegistry();

    registry.register({
        name: 'list_browser_tabs',
        description: 'Lists currently open browser tabs across Brave, Chrome, Edge, and Firefox.',
        parameters: {
            type: 'object',
            properties: {
                browser: { type: 'string', description: 'Optional browser filter: brave, chrome, edge, or firefox' },
                excludeActive: { type: 'boolean', description: 'If true, only return non-active/background tabs' },
            },
            required: [],
        },
        riskLevel: 'read',
        async execute({ browser = '', excludeActive = false }) {
            const tabRes = await desktopController.uiAutomation.getBrowserTabs(browser);
            if (!tabRes.ok || !Array.isArray(tabRes.tabs) || tabRes.tabs.length === 0) {
                return {
                    ok: Boolean(tabRes.ok),
                    output: tabRes.error || 'No open browser tabs were detected.',
                    data: { tabs: [], count: 0 },
                };
            }
            const tabs = excludeActive
                ? tabRes.tabs.filter((t) => !(t.isSelected ?? t.active))
                : tabRes.tabs;
            const list = tabs.length ? tabs : tabRes.tabs;
            return {
                ok: true,
                output: formatTabListReport(list),
                data: { count: list.length, total: tabRes.tabs.length },
            };
        },
    });

    registry.register({
        name: 'read_notifications',
        description: 'Reads recent external Windows Action Center notifications (WhatsApp, Slack, Brave, etc.).',
        parameters: {
            type: 'object',
            properties: {
                app: { type: 'string', description: 'Optional app filter (e.g. whatsapp, slack, brave)' },
                limit: { type: 'integer', description: 'Maximum notifications to return (1-20, default 10)' },
            },
            required: [],
        },
        riskLevel: 'read',
        async execute({ app = '', limit = 10 }) {
            const { items, sdkStatus } = await collectWindowsNotifications({ app, limit });
            if (!items.length) {
                return {
                    ok: Boolean(sdkStatus?.available !== false),
                    output: sdkStatus?.reason || 'No recent external Windows notifications were found.',
                    data: { count: 0 },
                };
            }
            const digest = formatNotificationDigest(items, { maxToastLen: 148 });
            return {
                ok: true,
                output: digest.chatSummary,
                data: {
                    count: items.length,
                    toastText: digest.toastText,
                    spokenSummary: buildNotificationSpokenSummary(items),
                },
            };
        },
    });

    registry.register({
        name: 'send_notification',
        description: 'Sends a Windows desktop toast notification immediately or after a delay.',
        parameters: {
            type: 'object',
            properties: {
                message: { type: 'string', description: 'Short notification body (under 160 chars recommended)' },
                delaySeconds: { type: 'number', description: 'Optional delay in seconds before showing notification' },
            },
            required: ['message'],
        },
        riskLevel: 'safe_write',
        async execute({ message, delaySeconds = 0 }) {
            const clean = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 200);
            if (!clean) return { ok: false, output: 'Notification message cannot be empty.' };
            const delay = Number(delaySeconds || 0);
            if (Number.isFinite(delay) && delay > 0) {
                const trigger = triggerManager.scheduleTimeTrigger({
                    delayMs: delay * 1000,
                    actionType: 'notification',
                    message: clean,
                    label: `Notify in ${delay}s: ${clean}`,
                });
                return { ok: true, output: `Scheduled Windows notification in ${delay}s (${trigger.id}): "${clean}"` };
            }
            const out = await executionLayer.dispatchWindowsNotification(clean);
            return { ok: /^Sent a Windows notification/i.test(out), output: out };
        },
    });

    registry.register({
        name: 'speak',
        description: 'Sets the exact short, natural sentence Aria should speak aloud with the final answer.',
        parameters: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'Concise natural spoken sentence (no markdown, URLs, or long lists)' },
            },
            required: ['text'],
        },
        riskLevel: 'read',
        async execute({ text }, { ctx }) {
            const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 320);
            if (!clean) return { ok: false, output: 'Spoken text cannot be empty.' };
            if (ctx) ctx.spokenText = clean;
            return { ok: true, output: `Speech text set: "${clean}"` };
        },
    });

    registry.register({
        name: 'schedule_trigger',
        description: 'Schedules a time-based, recurring, or condition-based trigger that wakes Aria automatically.',
        parameters: {
            type: 'object',
            properties: {
                kind: { type: 'string', description: 'time | interval | condition' },
                delaySeconds: { type: 'number', description: 'Delay in seconds for time triggers' },
                intervalSeconds: { type: 'number', description: 'Repeat interval in seconds for interval triggers' },
                conditionType: { type: 'string', description: 'window_open | process_running | file_exists | notification_received' },
                conditionTarget: { type: 'string', description: 'Target window, process, file path, app filter, or "*"' },
                actionType: { type: 'string', description: 'notification | prompt' },
                message: { type: 'string', description: 'Notification message (supports {app}, {title}, {body})' },
                prompt: { type: 'string', description: 'Autonomous prompt to run when trigger fires' },
            },
            required: ['kind'],
        },
        riskLevel: 'safe_write',
        async execute(params) {
            const kind = String(params.kind || 'time').toLowerCase();
            if (kind === 'condition') {
                if (!params.conditionType || !params.conditionTarget) {
                    return { ok: false, output: 'conditionType and conditionTarget are required for condition triggers.' };
                }
                const trigger = triggerManager.scheduleConditionTrigger({
                    condition: { type: params.conditionType, target: params.conditionTarget },
                    actionType: params.actionType === 'notification' && params.message ? 'notification' : 'prompt',
                    message: params.message || '',
                    prompt: params.prompt || params.message || '',
                });
                return { ok: true, output: `Armed condition trigger ${trigger.id}: ${trigger.label}` };
            }
            const delaySec = Number(params.delaySeconds || params.intervalSeconds || 0);
            const intervalSec = Number(params.intervalSeconds || 0);
            if (!Number.isFinite(delaySec) || delaySec <= 0) {
                return { ok: false, output: 'A positive delaySeconds or intervalSeconds is required.' };
            }
            const repeat = kind === 'interval' || intervalSec > 0;
            const trigger = triggerManager.scheduleTimeTrigger({
                delayMs: delaySec * 1000,
                intervalMs: repeat ? (intervalSec || delaySec) * 1000 : 0,
                repeat,
                actionType: params.actionType === 'notification' && params.message ? 'notification' : 'prompt',
                message: params.message || '',
                prompt: params.prompt || params.message || '',
            });
            return { ok: true, output: `Scheduled ${repeat ? 'recurring ' : ''}trigger ${trigger.id}: ${trigger.label}` };
        },
    });

    registry.register({
        name: 'list_triggers',
        description: 'Lists currently armed timers and condition triggers.',
        parameters: { type: 'object', properties: {}, required: [] },
        riskLevel: 'read',
        async execute() {
            const triggers = triggerManager.listTriggers().filter((t) => t.status === 'active');
            if (!triggers.length) return { ok: true, output: 'No active triggers are currently armed.' };
            return {
                ok: true,
                output: triggers.map((t) => `- ${t.id} (${t.kind}): ${t.label}`).join('\n'),
            };
        },
    });

    registry.register({
        name: 'cancel_trigger',
        description: 'Cancels an armed trigger by ID.',
        parameters: {
            type: 'object',
            properties: { triggerId: { type: 'string', description: 'Trigger ID (e.g. trg_abc12345)' } },
            required: ['triggerId'],
        },
        riskLevel: 'safe_write',
        async execute({ triggerId }) {
            const ok = triggerManager.cancelTrigger(triggerId);
            return { ok, output: ok ? `Cancelled trigger ${triggerId}.` : `Trigger ${triggerId} not found.` };
        },
    });

    registry.register({
        name: 'desktop_task',
        description: 'Runs Aria DesktopPipeline to operate Windows apps, browsers, tabs, clicks, typing, scrolling, or lock screen sequentially.',
        parameters: {
            type: 'object',
            properties: {
                goal: { type: 'string', description: 'Clear desktop goal (e.g. "open Brave, switch to Spotify tab and press play")' },
            },
            required: ['goal'],
        },
        riskLevel: 'safe_write',
        async execute({ goal }, { ctx }) {
            if (!desktopController.enabled) {
                return { ok: false, output: 'Desktop Control is currently OFF. Ask the user to enable Control first.' };
            }
            const subCtx = {
                ...ctx,
                rawInput: goal,
                enrichedPrompt: goal,
                routeDecision: { ...(ctx?.routeDecision || {}), mode: 'desktop', extraPrompt: goal },
                recordToolCall: ctx?.recordToolCall?.bind(ctx),
            };
            const out = await executionLayer._handleDesktop(subCtx);
            return { ok: !/failed|stopped|unable/i.test(String(out)), output: String(out || 'Desktop task finished.') };
        },
    });

    registry.register({
        name: 'list_workspace_files',
        description: 'Lists files in the Aria workspace directory.',
        parameters: { type: 'object', properties: {}, required: [] },
        riskLevel: 'read',
        async execute(_args, { ctx }) {
            const dir = ctx?.workspaceDir || process.cwd();
            if (!fs.existsSync(dir)) return { ok: false, output: `Workspace directory does not exist: ${dir}` };
            const entries = fs.readdirSync(dir, { withFileTypes: true })
                .filter((e) => e.name !== 'node_modules' && e.name !== '.git')
                .slice(0, 60)
                .map((e) => `${e.isDirectory() ? '[dir] ' : ''}${e.name}`);
            return { ok: true, output: entries.length ? entries.join('\n') : '(workspace is empty)' };
        },
    });

    registry.register({
        name: 'read_workspace_file',
        description: 'Reads a text file inside the Aria workspace directory.',
        parameters: {
            type: 'object',
            properties: {
                filePath: { type: 'string', description: 'Relative path inside workspace' },
            },
            required: ['filePath'],
        },
        riskLevel: 'read',
        async execute({ filePath }, { ctx }) {
            const base = path.resolve(ctx?.workspaceDir || process.cwd());
            const resolved = path.resolve(base, String(filePath || ''));
            if (!resolved.startsWith(base)) {
                return { ok: false, output: 'Access denied: path is outside workspace.' };
            }
            if (!fs.existsSync(resolved)) {
                return { ok: false, output: `File not found: ${filePath}` };
            }
            const content = fs.readFileSync(resolved, 'utf8');
            return { ok: true, output: content.slice(0, 6000) };
        },
    });

    if (includePlugins) {
        for (const plugin of pluginManager.getAll()) {
            if (registry.has(plugin.name)) continue;
            registry.register({
                name: plugin.name,
                description: plugin.description,
                parameters: pluginSchemaToJsonSchema(plugin.schema),
                riskLevel: 'safe_write',
                async execute(args, { ctx }) {
                    const out = await pluginManager.execute(plugin.name, args, ctx?.workspaceDir || process.cwd());
                    return { ok: !String(out).startsWith('x '), output: String(out) };
                },
            });
        }
    }

    return registry;
}

export default ToolRegistry;
