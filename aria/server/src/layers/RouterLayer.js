// src/layers/RouterLayer.js
// Stage 3 — LLM Router with confidence scoring and multi-intent detection

import Logger            from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { routerModel, extractJson } from './OutputLayer.js';
import { pluginManager } from '../plugins/PluginManager.js';

function makeRoute(mode, complexity, intent, extraPrompt, confidence = 0.75, featureName = null, featureParams = {}) {
    return { mode, complexity, intent, extraPrompt, confidence, featureName, featureParams, subTasks: [] };
}

// ── Router response normalizer ─────────────────────────────────────────────
function normalizeRouterResponse(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const normalized = {};

    normalized.intent      = raw.message_summary || raw.message || raw.reason || raw.intent || raw.summary || 'interaction';
    normalized.confidence  = typeof raw.confidence === 'number' ? Math.max(0, Math.min(1, raw.confidence)) : 0.7;

    let comp = (raw.complexity || raw.level || 'low').toString().toLowerCase();
    normalized.complexity  = comp.includes('high') ? 'high' : 'low';

    let target = (raw.target_model || raw.mode || raw.model || raw.target || 'reactive').toString().toLowerCase();
    if (target.includes('desktop') && /tab|query|list/.test(target)) normalized.mode = 'desktop_tabs';
    else if (target.includes('trigger') || target.includes('schedule')) normalized.mode = 'trigger';
    else if (target.includes('notification'))                           normalized.mode = 'notification';
    else if (target.includes('desktop') || target.includes('gui'))      normalized.mode = 'desktop';
    else if (target.includes('complex') || target.includes('high'))          normalized.mode = 'complex';
    else if (target.includes('document') || target.includes('docx') || target.includes('pdf')) normalized.mode = 'document';
    else if (target.includes('terminal') || target.includes('shell'))   normalized.mode = 'terminal';
    else if (target.includes('feature') || target.includes('plugin'))   normalized.mode = 'feature';
    else if (target.includes('subagent'))                                normalized.mode = 'subagent';
    else if (target.includes('agent'))                                   normalized.mode = 'agent';
    else                                                                 normalized.mode = 'reactive';

    normalized.extraPrompt  = raw.extra_prompt || raw.extraPrompt || raw['extra prompt'] || raw.prompt || '';

    const fm = raw.feature_metadata || {};
    normalized.featureName   = fm.name  || raw.feature_name  || null;
    normalized.featureParams = fm.params || raw.feature_params || {};

    if (normalized.mode === 'complex' || normalized.mode === 'document') normalized.complexity = 'high';

    // Multi-intent: if router returns sub_tasks array
    normalized.subTasks = Array.isArray(raw.sub_tasks) ? raw.sub_tasks : [];
    
    // Automatically switch to subagent orchestration ONLY for non-tool parallel tasks.
    // Multi-step desktop/GUI sequences stay in DesktopPipeline; mixed multi-tool tasks go to AgentLoop!
    if (
        normalized.subTasks.length > 1
        && normalized.mode !== 'terminal'
        && normalized.mode !== 'feature'
        && normalized.mode !== 'desktop'
        && normalized.mode !== 'desktop_tabs'
        && normalized.mode !== 'notification'
        && normalized.mode !== 'document'
        && normalized.mode !== 'agent'
    ) {
        const combined = normalized.subTasks.map((t) => (typeof t === 'string' ? t : JSON.stringify(t))).join(' ');
        const usesTools = /\b(tab|tabs|notifi\w*|toast|trigger|remind|schedule|brave|chrome|edge|firefox|spotify|whatsapp|slack|open|launch|click|type|scroll|switch|file|workspace|speak|say)\b/i.test(combined);
        normalized.mode = usesTools ? 'agent' : 'subagent';
    }

    return normalized;
}

function validateRoute(r) {
    if (!r || typeof r !== 'object') return false;
    return (
        ['reactive','complex','terminal','feature','subagent','agent','document','desktop','desktop_tabs','notification','trigger'].includes(r.mode) &&
        ['low','high'].includes(r.complexity) &&
        typeof r.intent === 'string' &&
        (r.mode !== 'feature' || (typeof r.featureName === 'string' && r.featureName.trim() && r.featureName !== 'null'))
    );
}

function extractNotificationAppFilter(text = '') {
    const apps = ['whatsapp', 'slack', 'teams', 'discord', 'telegram', 'outlook', 'gmail', 'mail', 'chrome', 'brave'];
    const lower = String(text).toLowerCase();
    return apps.find((app) => new RegExp(`\\b${app}\\b`, 'i').test(lower)) || '';
}

function deriveFallbackRoute(prompt = '') {
    const text = String(prompt || '').trim();
    const mentionsNotif = /\bnotifi?(?:c(?:a|ac)|ac)?tion?s?\b|\bnotifs?\b/i.test(text);
    const mentionsTabs = /\b(?:browser\s+)?tabs?\b/i.test(text);
    const asksDesktop = /\b(open|launch|focus|switch\s+to|lock\s+(?:my\s+)?(?:screen|laptop|pc)|play\s+(?:the\s+)?song|continue\s+play)/i.test(text)
        && !/\b(how\s+(?:do|to|does)|what\s+is|can\s+you\s+explain|why\s+does)\b/i.test(text);
    const asksSendNotif = /\b(send|show|display|trigger|pop|notify)\b/i.test(text);

    if (mentionsTabs && mentionsNotif && asksSendNotif) {
        return makeRoute('agent', 'high', 'tabs_and_notification_agent', '', 0.85);
    }
    if (mentionsNotif && asksDesktop && /\b(read|check|list|get|summar\w*|send|notify)\b/i.test(text)) {
        return makeRoute('agent', 'high', 'notification_and_desktop_agent', '', 0.85);
    }
    if (mentionsNotif) {
        const asksToSend = asksSendNotif;
        const asksSummary = /\b(summary|summarize|recent|latest|unread)\b/i.test(text);
        const asksToRead = /\b(read|check|list|get|show|what(?:'s| are)|any)\b/i.test(text);
        if (asksToSend && asksSummary) {
            return makeRoute('notification', 'low', 'notification_summary_request', '', 0.85, null, {
                message: 'Summary of your notifications',
            });
        }
        if (asksToRead && /\b(my|recent|latest|new|all|windows|app|whatsapp|slack|teams|discord|telegram)\b/i.test(text)) {
            return makeRoute('feature', 'low', 'read_notifications', '', 0.85, 'read_notifications', {
                app: extractNotificationAppFilter(text),
                limit: 10,
            });
        }
    }
    if (asksDesktop) {
        return makeRoute('desktop', 'low', 'desktop_action_fallback', '', 0.8);
    }
    return makeRoute('reactive', 'low', 'fallback',
        `Answer helpfully. User said: "${text}"`, 0.5);
}

// ── Main LLM Router ─────────────────────────────────────────────────────────
export class RouterLayer {
    get name() { return 'RouterLayer'; }

    constructor({ model = routerModel } = {}) {
        this.model = model;
    }

    async process(ctx) {
        Logger.stage('RouterLayer', 'Routing prompt...');

        const trimmed = String(ctx.enrichedPrompt || '').trim();
        if (/^(hi+|hey+|hello+|yo|thanks?|thank you|bye+|good\s+(morning|night|evening|afternoon))[!.?]*$/i.test(trimmed)) {
            const fastRoute = makeRoute('reactive', 'low', 'greetings', '', 1.0);
            ctx.routeDecision = fastRoute;
            this._log(fastRoute);
            bus.emit(AGENT_EVENTS.ROUTE_DECIDED, { route: fastRoute });
            return;
        }

        const pluginDesc  = pluginManager.getRouterDescription();
        const pluginNames = pluginManager.getNames().join(', ');

        let sys = `You are a metadata-driven JSON routing orchestrator for Aria, a local AI agent.
Output ONLY a single valid JSON object matching the schema below. No extra text, no markdown.

JSON SCHEMA:
{
  "message_summary": "brief_intent_label",
  "complexity": "low" | "high",
  "target_model": "reactive" | "complex" | "terminal" | "feature" | "agent" | "document" | "desktop" | "desktop_tabs" | "notification" | "trigger",
  "extra_prompt": "extracted topic or instruction",
  "confidence": 0.0-1.0,
  "feature_metadata": { "name": null | "${pluginNames}", "params": {} },
  "sub_tasks": []
}

PLUGINS:
${pluginDesc}

CLASSIFICATION RULES:
1. target_model:
   - "reactive" → greetings, general questions, chatting, status checks, and questions about whether Aria can perform an action. A capability question is not authorization to operate the desktop.
   - "desktop" → perform a requested desktop action: open/launch apps or websites, switch/focus windows or tabs, click/type/scroll on screen, or inspect and interact with a visible web form or practice quiz. Select this only when the user explicitly asks Aria to operate the desktop, not when they only ask whether it can.
   - "desktop_tabs" → inspect and report currently open browser tabs without changing the desktop. Select this only when the user asks for information about their open tabs.
   - "notification" → SEND/SHOW a new Windows desktop notification toast. Put only the exact notification body in feature_metadata.params.message. If the user asks to send it after a delay (e.g. "after 10 sec", "in 5 minutes"), also set feature_metadata.params.delay_seconds (number of seconds). Do NOT select this when the user asks to CHECK, READ, SEE, LIST, or SUMMARIZE existing notifications!
   - "trigger" → schedule a time-based, recurring, or condition-based trigger that wakes Aria and runs an action or notification (e.g. "wake up in 2 minutes and check my tabs", "when chrome opens, notify me", "when I get a WhatsApp notification, tell me", "every 5 minutes remind me to drink water"). Set feature_metadata.params: { kind: "time"|"interval"|"condition", delay_seconds?: number, interval_seconds?: number, condition_type?: "window_open"|"process_running"|"file_exists"|"notification_received", condition_target?: string, action_type: "notification"|"prompt", message?: string, prompt?: string }.
   - "agent" → unified tool-calling loop for mixed or multi-tool requests combining two or more capabilities (e.g. "check my other tabs and send me a notification", "read my WhatsApp notifications and schedule a reminder", "list workspace files and notify me"). Do NOT use for simple single-capability requests.
   - "feature" → user requests a standalone tool/plugin (e.g. "generate a picture", "search wikipedia", "check/read my notifications"). Set feature_metadata.name.
   - "document" → create/generate reports, manuals, docx/pdf files.
   - "complex" → write scripts, write code files, build projects.
   - "terminal" → run shell/CLI commands directly (e.g. npm/git/python/dir).
2. complexity:
   - "low" → greetings, single commands, opening apps/websites, basic questions, quick feature runs.
   - "high" → writing files, document compiling, multiple tasks.
3. sub_tasks:
   - ONLY specify non-empty sub_tasks for MULTIPLE independent text/research/code tasks. For sequential desktop/browser workflows (e.g. "open brave, play spotify, switch to whatsapp"), keep target_model as "desktop" and sub_tasks as [] so DesktopPipeline runs them sequentially with real GUI tools.

EXAMPLES:

User: "hi"
JSON:
{
  "message_summary": "greetings",
  "complexity": "low",
  "target_model": "reactive",
  "extra_prompt": "",
  "confidence": 1.0,
  "feature_metadata": { "name": null, "params": {} },
  "sub_tasks": []
}

User: "whats my name"
JSON:
{
  "message_summary": "name_query",
  "complexity": "low",
  "target_model": "reactive",
  "extra_prompt": "",
  "confidence": 1.0,
  "feature_metadata": { "name": null, "params": {} },
  "sub_tasks": []
}

User: "can u generate a image of a neural network"
JSON:
{
  "message_summary": "image_generation",
  "complexity": "low",
  "target_model": "feature",
  "extra_prompt": "",
  "confidence": 1.0,
  "feature_metadata": { "name": "generate_image", "params": { "prompt": "neural network diagram" } },
  "sub_tasks": []
}

User: "show a Windows notification saying the meeting starts now"
JSON:
{
  "message_summary": "windows_notification",
  "complexity": "low",
  "target_model": "notification",
  "extra_prompt": "",
  "confidence": 1.0,
  "feature_metadata": { "name": null, "params": { "message": "The meeting starts now" } },
  "sub_tasks": []
}

User: "can u check my notifications"
JSON:
{
  "message_summary": "read_notifications",
  "complexity": "low",
  "target_model": "feature",
  "extra_prompt": "",
  "confidence": 1.0,
  "feature_metadata": { "name": "read_notifications", "params": { "app": "", "limit": 10 } },
  "sub_tasks": []
}

User: "which browser tabs are open?"
JSON:
{
  "message_summary": "open_tab_query",
  "complexity": "low",
  "target_model": "desktop_tabs",
  "extra_prompt": "",
  "confidence": 1.0,
  "feature_metadata": { "name": null, "params": {} },
  "sub_tasks": []
}

User: "check my other tabs and send me a notification with the summary"
JSON:
{
  "message_summary": "tabs_and_notification",
  "complexity": "high",
  "target_model": "agent",
  "extra_prompt": "",
  "confidence": 0.95,
  "feature_metadata": { "name": null, "params": {} },
  "sub_tasks": []
}

User: "read my WhatsApp notifications and schedule a reminder in 10 minutes"
JSON:
{
  "message_summary": "notifications_and_reminder",
  "complexity": "high",
  "target_model": "agent",
  "extra_prompt": "",
  "confidence": 0.95,
  "feature_metadata": { "name": null, "params": {} },
  "sub_tasks": []
}

User: "create a docx file on AI"
JSON:
{
  "message_summary": "document_generation",
  "complexity": "high",
  "target_model": "document",
  "extra_prompt": "AI",
  "confidence": 1.0,
  "feature_metadata": { "name": null, "params": {} },
  "sub_tasks": []
}
`;

        if (ctx.history && ctx.history.length > 0) {
            const recent = ctx.history.slice(-4).map(m => `${m.role}: ${m.content}`).join('\n');
            sys += `\n\n=== RECENT CONVERSATION HISTORY ===\n${recent}\n\nUse this history context to understand what the user is referring to (e.g. follow-up requests like "something else", "make it blue", or pronouns like "it", "that", "those").`;
        }

        const msgs  = [{ role: 'system', content: sys }, { role: 'user', content: ctx.enrichedPrompt }];

        let raw    = await this.model(msgs, true, ctx.signal);
        let parsed = normalizeRouterResponse(extractJson(raw));

        // Only retry if the model returned non-empty text with invalid schema.
        // If raw is null, executeModelWithFallback already exhausted every candidate.
        if (raw && !validateRoute(parsed) && !ctx.signal?.aborted) {
            Logger.warn('[RouterLayer] Invalid schema, retrying...');
            raw    = await this.model(msgs, true, ctx.signal);
            parsed = normalizeRouterResponse(extractJson(raw));
        }

        if (!validateRoute(parsed)) {
            Logger.warn('[RouterLayer] Fallback route resolution');
            parsed = deriveFallbackRoute(ctx.enrichedPrompt);
        }

        // Low confidence — add clarification hint
        if (parsed.confidence < 0.6 && !parsed.extraPrompt.includes('clarify')) {
            Logger.warn(`[RouterLayer] Low confidence (${parsed.confidence.toFixed(2)}) — adding clarification hint`);
            bus.emit(AGENT_EVENTS.LOW_CONFIDENCE, { confidence: parsed.confidence, intent: parsed.intent });
        }

        ctx.routeDecision = parsed;
        this._log(parsed);
        bus.emit(AGENT_EVENTS.ROUTE_DECIDED, { route: parsed });
    }

    _log(r) {
        Logger.stage('RouterLayer',
            `→ \x1b[1m${r.mode.toUpperCase()}\x1b[0m | ${r.complexity.toUpperCase()} | intent: ${r.intent} | confidence: ${(r.confidence || 0).toFixed(2)}`
        );
        if (r.extraPrompt) Logger.debug(`[Router extraPrompt] "${r.extraPrompt}"`);
    }
}

export default RouterLayer;
