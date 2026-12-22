// src/layers/ReflectionLayer.js
// Stage 5 — Profile extraction, trace logging, memory persistence

import fs   from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import Logger            from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { routerModel, extractJson } from './OutputLayer.js';
import { contextManager } from './ContextManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.join(__dirname, '..', '..');

const getFilePath = (fileName) => {
    const serverPath = path.join(SERVER_DIR, fileName);
    if (fs.existsSync(serverPath)) return serverPath;
    const cwdPath = path.join(process.cwd(), fileName);
    if (fs.existsSync(cwdPath)) return cwdPath;
    return serverPath;
};

// ── Trace file ──────────────────────────────────────────────────────────────
const TRACE_FILE = getFilePath('execution_trace.json');

function loadTraces() {
    if (fs.existsSync(TRACE_FILE)) {
        try { return JSON.parse(fs.readFileSync(TRACE_FILE, 'utf-8')); }
        catch { return []; }
    }
    return [];
}

function writeTrace(record) {
    try {
        const traces = loadTraces();
        traces.push(record);
        if (traces.length > 50) traces.shift();
        fs.writeFileSync(TRACE_FILE, JSON.stringify(traces, null, 2), 'utf-8');
        Logger.debug('[ReflectionLayer] Trace written to execution_trace.json');
    } catch (err) {
        Logger.error(`[ReflectionLayer] Trace write failed: ${err.message}`);
    }
}

export class ReflectionLayer {
    get name() { return 'ReflectionLayer'; }

    async process(ctx) {
        Logger.stage('ReflectionLayer', 'Profile extraction + trace logging...');

        // 1. Write execution trace
        if (ctx.finalOutput) {
            writeTrace(ctx.toTraceRecord());
        }

        // 2. Save conversation messages to memory
        if (ctx.enrichedPrompt && !ctx.isBuiltinCommand) {
            contextManager.saveMessage('user', ctx.enrichedPrompt);
        }
        if (ctx.finalOutput) {
            contextManager.saveMessage('assistant', ctx.finalOutput);
        }

        // 3. Extract user profile facts asynchronously only when prompt likely contains personal facts
        if (
            ctx.finalOutput &&
            ctx.enrichedPrompt &&
            !ctx.isBuiltinCommand &&
            /\b(my name|i am|i'm|call me|i use|i prefer|i like|remember|favorite|favourite|my os|my email|i work|i live)\b/i.test(ctx.enrichedPrompt)
        ) {
            this._extractProfile(ctx.enrichedPrompt, ctx.finalOutput, ctx.userProfile).catch(() => {});
        }

        ctx.reflectionResult = { success: true, feedback: '', attempts: ctx.verificationAttempts };
    }

    // ── AI Profile Extractor ─────────────────────────────────────────────────
    async _extractProfile(userPrompt, assistantResponse, currentProfile) {
        const isPlaceholder = (val) => {
            if (!val || typeof val !== 'string') return true;
            const low = val.trim().toLowerCase();
            return !low || ['string', 'unknown', 'n/a', 'none', 'null', 'user', 'assistant'].includes(low);
        };

        const sys = `Extract ONLY real new user profile facts stated by the user in this turn.
Return ONLY valid JSON with only fields that have real concrete values (omit or keep empty if unknown):
{
  "user_name": "",
  "operating_system": "",
  "preferred_programming_languages": [],
  "known_facts": []
}
RULES:
1. NEVER output placeholder words like "string", "unknown", or "n/a".
2. Only set "user_name" if the user explicitly stated their name (e.g. "My name is Alex"). Otherwise keep "".
3. Only add short plain-text strings to "known_facts" (never objects or tool outputs).
4. Do NOT extract questions asked by the user.`;

        const msgs = [
            { role: 'system', content: sys },
            { role: 'user',   content: `User: "${userPrompt}"\nAssistant: "${assistantResponse.slice(0, 400)}"` }
        ];

        const raw    = await routerModel(msgs, true);
        if (!raw) return;
        const parsed = extractJson(raw);

        if (parsed && typeof parsed === 'object') {
            let changed = false;
            const updated = {
                ...currentProfile,
                preferences: { ...(currentProfile.preferences || {}) },
                agent_models: { ...(currentProfile.agent_models || {}) },
            };

            if (!isPlaceholder(parsed.user_name) && parsed.user_name.trim() !== currentProfile.user_name) {
                updated.user_name = parsed.user_name.trim();
                changed = true;
            }
            if (!isPlaceholder(parsed.operating_system) && parsed.operating_system.trim() !== currentProfile.operating_system) {
                updated.operating_system = parsed.operating_system.trim();
                changed = true;
            }
            if (Array.isArray(parsed.preferred_programming_languages) && parsed.preferred_programming_languages.length > 0) {
                const validLangs = parsed.preferred_programming_languages
                    .filter(l => typeof l === 'string' && !isPlaceholder(l))
                    .map(l => l.trim().toLowerCase());
                const mergedLangs = [...new Set([...(currentProfile.preferred_programming_languages || []), ...validLangs])];
                if (mergedLangs.length !== (currentProfile.preferred_programming_languages || []).length) {
                    updated.preferred_programming_languages = mergedLangs;
                    changed = true;
                }
            }

            // Only store clean plain-text facts (filter out garbage objects/placeholders)
            const cleanExisting = (currentProfile.known_facts || [])
                .map(f => (typeof f === 'string' ? f.trim() : (typeof f?.text === 'string' ? f.text.trim() : null)))
                .filter(f => f && !isPlaceholder(f));
            const factSet = new Set(cleanExisting);
            for (const fact of (parsed.known_facts || [])) {
                const txt = typeof fact === 'string' ? fact.trim() : (typeof fact?.text === 'string' ? fact.text.trim() : '');
                if (txt && !isPlaceholder(txt) && txt.length >= 4 && txt.length <= 240 && !factSet.has(txt)) {
                    factSet.add(txt);
                    changed = true;
                }
            }
            updated.known_facts = [...factSet];

            if (changed) {
                contextManager.saveProfile(updated);
            }
        }
    }
}

export default ReflectionLayer;
