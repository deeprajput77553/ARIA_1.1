// aria.js — Aria Local Workflow AI — Structured Pipeline Entry Point
// Replaces the monolithic ollama_agent.js with a clean 6-stage pipeline.

import fs       from 'fs';
import path     from 'path';
import http     from 'http';
import readline from 'readline';
import crypto   from 'crypto';
import { fileURLToPath } from 'url';

// ── Core ──────────────────────────────────────────────────────────────────
import { Pipeline }        from './src/core/Pipeline.js';
import { AgentContext }    from './src/core/AgentContext.js';
import { bus, AGENT_EVENTS } from './src/core/EventBus.js';
import { triggerManager }  from './src/core/TriggerManager.js';
import Logger, { setWsBroadcast } from './src/utils/Logger.js';

// ── Pipeline Stages ───────────────────────────────────────────────────────
import { InputParser }     from './src/layers/InputParser.js';
import { contextManager }  from './src/layers/ContextManager.js';
import { RouterLayer }     from './src/layers/RouterLayer.js';
import { ExecutionLayer }  from './src/layers/ExecutionLayer.js';
import { ReflectionLayer } from './src/layers/ReflectionLayer.js';
import { OutputLayer, refreshInstalledModels, getModelCatalogStatus, modelScoreManager, routerModel, extractJson, getProviderSettings, saveProviderSettings } from './src/layers/OutputLayer.js';
import { runTerminal }     from './src/layers/ExecutionLayer.js';
import { tempMediaService } from './src/media/TempMediaService.js';

// ── Visual Perception (Tier 5) ────────────────────────────────────────────
import { visualContextManager } from './src/vision/index.js';

// ── Local Speech-to-Text (faster-whisper) & Neural TTS (edge-tts) ───────────
import { sttService, ttsService } from './src/voice/index.js';

// ── Desktop Control (P2 Visual Action Grounding) ──────────────────────────
import { desktopController } from './src/desktop/index.js';

// ── Plugins ───────────────────────────────────────────────────────────────
import { pluginManager }   from './src/plugins/PluginManager.js';
import WebSearch   from './src/plugins/WebSearch.js';
import Timer       from './src/plugins/Timer.js';
import Installer   from './src/plugins/Installer.js';
import OllamaPull  from './src/plugins/OllamaPull.js';
import RunCommand  from './src/plugins/RunCommand.js';
import FileReader  from './src/plugins/FileReader.js';
import GenerateImage from './src/plugins/GenerateImage.js';
import ReadNotifications from './src/plugins/ReadNotifications.js';
import { addExternalNotificationWithStatus, getExternalNotifications } from './src/plugins/NotificationFeedStore.js';
import { formatIncomingNotificationSpeech } from './src/utils/SpokenSummary.js';

// ── Register Plugins ──────────────────────────────────────────────────────
pluginManager.register(WebSearch);
pluginManager.register(Timer);
pluginManager.register(Installer);
pluginManager.register(OllamaPull);
pluginManager.register(RunCommand);
pluginManager.register(FileReader);
pluginManager.register(GenerateImage);
pluginManager.register(ReadNotifications);

// ── Build Pipeline ────────────────────────────────────────────────────────
const executionLayer = new ExecutionLayer();
const pipeline = new Pipeline()
    .use(new InputParser())
    .use(contextManager)          // ContextManager acts as its own stage
    .use(new RouterLayer())
    .use(executionLayer)
    .use(new ReflectionLayer())
    .use(new OutputLayer());

// ── Global State ──────────────────────────────────────────────────────────
let WORKSPACE_DIR = process.cwd();
let activeAgentContext = null;
let activeAgentSocket = null;
const activeProcesses = new Map();

// ── Message Queue ─────────────────────────────────────────────────────────
// Holds pending prompts while a generation is already running.
// This prevents accidental abort of long-running tasks (e.g. docx generation)
// when the user sends a second message.
const messageQueue = [];
let pipelineRunning = false;
let drainingQueue = false;
let currentRunId = 0;

function classifyVisionModeForPrompt(cleanPrompt) {
    const p = String(cleanPrompt || '').trim();
    if (!p) return 'none';

    // Short greetings / acknowledgments never need screenshots or cloud VLMs
    if (/^(hi+|hey+|hello+|yo|oh+|ok+|okay|cool|nice|thanks?|thank you|bye+|good\s+(morning|night|evening|afternoon)|yes|no|sure|got it|try again|again)\b[.!?]*$/i.test(p)) {
        return 'none';
    }

    // Pure open/type/scroll/tab desktop actions or timer/notification/trigger commands don't need cloud VLM either
    const isPureDesktopCmd = /\b(open|launch|focus|switch to|type|scroll|press|new tab|close tab|next tab|previous tab|reopen tab|what tabs|which tabs|list tabs|notification|notify|timer|remind me|wake up in)\b/i.test(p) &&
        !/\b(screen|see|look|visible|what's on|whats on|click|checkbox|button|error|read)\b/i.test(p);
    if (isPureDesktopCmd) return 'none';

    // Prompts explicitly asking about what's on screen, errors, UI elements, or visuals → full vision
    const needsFullVlm = /\b(on my screen|see my screen|look at|screenshot|visible|what('s| is) on|this page|this window|this error|screen|read this|click|button|checkbox|image on|ui|layout|showing|displayed|analyze.*screen)\b/i.test(p);
    if (needsFullVlm) return 'full';

    // Everything else while Eyes is ON: fast local window + WinOCR only (no cloud VLM stall)
    return 'ocr_only';
}

async function enqueuePrompt(socket, data) {
    messageQueue.push({ socket, data });
    if (!drainingQueue) {
        await drainQueue();
    }
}

function parseExecutionPolicyPrompt(rawPrompt, explicitPolicy) {
    let prompt = String(rawPrompt || '');
    let policy = ['ask', 'direct', 'policy'].includes(explicitPolicy) ? explicitPolicy : 'policy';
    const directTag = /\s*(?:#(?:direct|auto|run_direct)|\[(?:direct|run directly|run direct|auto)\])/gi;
    const askTag = /\s*(?:#(?:ask|confirm|permission)|\[(?:ask|ask permission|confirm)\])/gi;
    if (directTag.test(prompt)) {
        policy = 'direct';
        prompt = prompt.replace(directTag, ' ').replace(/\s+/g, ' ').trim();
    } else if (askTag.test(prompt)) {
        policy = 'ask';
        prompt = prompt.replace(askTag, ' ').replace(/\s+/g, ' ').trim();
    }
    return { prompt: prompt || rawPrompt, policy };
}

async function drainQueue() {
    if (drainingQueue) return;
    drainingQueue = true;
    try {
        while (messageQueue.length > 0) {
            const { socket, data } = messageQueue.shift();
            pipelineRunning = true;
            const runId = ++currentRunId;

            const { prompt: cleanPrompt, policy: executionPolicy } = parseExecutionPolicyPrompt(data.prompt, data.executionPolicy);

            console.log(`[Queue] Processing prompt: "${cleanPrompt}" (policy=${executionPolicy})`);
            Logger.info(`[Chat UI] Received prompt: "${cleanPrompt}"`);

            // Create AgentContext BEFORE vision so chat:stop aborts slow captures/VLMs immediately
            const triggerId = data.triggerId || null;
            const autoChainDepth = Number(data.autoChainDepth || 0);
            const ctx = new AgentContext(cleanPrompt, {
                workspaceDir: WORKSPACE_DIR,
                history:      contextManager.getHistory(),
                userProfile:  contextManager.getProfile(),
                visualContext: null,
                executionPolicy,
            });
            ctx.triggerId = triggerId;
            ctx.autoChainDepth = autoChainDepth;
            activeAgentContext = ctx;
            activeAgentSocket  = socket;

            if (triggerId || autoChainDepth > 0) {
                broadcastWs({
                    type: 'agent:auto_status',
                    payload: {
                        phase: 'started',
                        triggerId,
                        autoChainDepth,
                        label: triggerId ? `Auto task (${triggerId})` : `Follow-up step ${autoChainDepth}`,
                        prompt: cleanPrompt.slice(0, 80),
                    },
                });
            }

            const visionMode = classifyVisionModeForPrompt(cleanPrompt);
            if (visionMode !== 'none' && visualContextManager.permissions?.enabled) {
                ctx.visualContext = await visualContextManager.buildContextForPrompt(WORKSPACE_DIR, cleanPrompt, {
                    signal: ctx.signal,
                    mode: visionMode,
                });
            }

            if (ctx.signal?.aborted || runId !== currentRunId) {
                if (activeAgentContext === ctx) activeAgentContext = null;
                if (activeAgentSocket === socket) activeAgentSocket = null;
                continue;
            }

            bus.emit(AGENT_EVENTS.INPUT_RECEIVED, { input: cleanPrompt });

            try {
                await pipeline.run(ctx);
                // Bounded autonomous self-continuation: Aria can schedule its own follow-up step without user input
                const MAX_AUTO_CHAIN_DEPTH = 3;
                if (ctx.followUp?.prompt && !ctx.signal?.aborted && autoChainDepth < MAX_AUTO_CHAIN_DEPTH) {
                    const nextDepth = autoChainDepth + 1;
                    const delayMs = Math.max(1000, Math.round((ctx.followUp.delaySeconds ?? 2) * 1000));
                    const nextTrigger = triggerManager.scheduleTimeTrigger({
                        delayMs,
                        actionType: 'prompt',
                        prompt: ctx.followUp.prompt,
                        label: `Auto step ${nextDepth}: ${ctx.followUp.prompt.slice(0, 60)}`,
                    });
                    Logger.info(`[AutoChain] Scheduled follow-up step ${nextDepth}/${MAX_AUTO_CHAIN_DEPTH} (${nextTrigger.id}) in ${(delayMs / 1000).toFixed(1)}s`);
                    broadcastWs({
                        type: 'agent:auto_status',
                        payload: {
                            phase: 'scheduled',
                            triggerId: nextTrigger.id,
                            autoChainDepth: nextDepth,
                            label: `Next step in ${(delayMs / 1000).toFixed(0)}s`,
                        },
                    });
                }
            } catch (err) {
                console.error('[Queue] Pipeline error:', err.message);
            } finally {
                if (activeAgentContext === ctx) activeAgentContext = null;
                if (activeAgentSocket  === socket) activeAgentSocket = null;
            }
        }
    } finally {
        drainingQueue = false;
        pipelineRunning = false;
    }
}

// ── Live Dashboard (HTTP + WebSocket) ────────────────────────────────────
const WS_PORT         = Number(process.env.ARIA_PORT || 4200);
const ARIA_SUPERVISED = process.env.ARIA_SUPERVISED === '1';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let DASH_PATH = path.join(__dirname, '..', 'dist', 'index.html');
if (!fs.existsSync(DASH_PATH)) {
    DASH_PATH = path.join(__dirname, 'dashboard', 'index.html');
}
if (!fs.existsSync(DASH_PATH)) {
    DASH_PATH = path.join(process.cwd(), 'dashboard', 'index.html');
}

let wsClients    = new Set();

function listWorkspaceFiles(dir, baseDir) {
    let results = [];
    try {
        const list = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of list) {
            const resPath = path.join(dir, entry.name);
            const relPath = path.relative(baseDir, resPath).replace(/\\/g, '/');
            if (entry.isDirectory()) {
                if (['node_modules', '.git', '.gemini', 'dist', 'build', 'public/assets'].includes(entry.name)) continue;
                results.push({
                    name: entry.name,
                    path: relPath,
                    isDir: true
                });
                results = results.concat(listWorkspaceFiles(resPath, baseDir));
            } else {
                if (['package-lock.json', '.DS_Store', 'eslint.config.js'].includes(entry.name)) continue;
                const stats = fs.statSync(resPath);
                results.push({
                    name: entry.name,
                    path: relPath,
                    isDir: false,
                    size: stats.size,
                    mtime: stats.mtime
                });
            }
        }
    } catch (e) {
        console.error("[listWorkspaceFiles] error:", e.message);
    }
    results.sort((a, b) => {
        if (a.isDir && !b.isDir) return -1;
        if (!a.isDir && b.isDir) return 1;
        return a.name.localeCompare(b.name);
    });
    return results;
}

function findFileRecursively(dir, fileName) {
    try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (['node_modules', '.git', '.gemini', 'dist', 'build', 'public/assets'].includes(entry.name)) continue;
                const found = findFileRecursively(fullPath, fileName);
                if (found) return found;
            } else if (entry.isFile() && entry.name === fileName) {
                return fullPath;
            }
        }
    } catch (e) {
        console.error("[findFileRecursively] error:", e.message);
    }
    return null;
}

// ── Low-power Sleep / Wake Manager ──────────────────────────────────────────
let serverSleeping = false;
let shuttingDownForSleep = false;
let lastActivityAt = Date.now();
const SERVER_IDLE_SLEEP_MS = Number(process.env.ARIA_IDLE_SLEEP_MS || 10 * 60_000);
let visionWasEnabledBeforeSleep = false;
let activeHttpServer = null;

function releaseHeavyResources(deleteTempMedia = true) {
    try {
        visionWasEnabledBeforeSleep = Boolean(visualContextManager.permissions?.enabled);
        if (visionWasEnabledBeforeSleep) {
            visualContextManager.stop({ deleteTemp: false });
        }
    } catch {}
    try { sttService.shutdown(); } catch {}
    try { ttsService.shutdown(); } catch {}
    try { modelScoreManager.flush(); } catch {}
    if (deleteTempMedia) {
        try { tempMediaService.shutdown(); } catch {}
    }
}

function gracefulExitForSleep(reason = 'supervisor_sleep') {
    if (shuttingDownForSleep) return;
    shuttingDownForSleep = true;
    serverSleeping = true;
    Logger.info(`[Sleep] Stopping Aria worker process (${reason}) to free RAM/CPU...`);
    broadcastWs({
        type: 'system:sleep_state',
        payload: { sleeping: true, processStopped: true, reason, ts: Date.now() },
    });
    releaseHeavyResources(true);
    setTimeout(() => {
        try { activeHttpServer?.close(); } catch {}
        process.exit(0);
    }, 180).unref();
}

if (ARIA_SUPERVISED) {
    process.on('message', (msg) => {
        if (msg?.type === 'sleep') {
            gracefulExitForSleep(msg.reason || 'supervisor_sleep');
        }
    });
}

function enterServerSleep(reason = 'idle') {
    if (serverSleeping || pipelineRunning) return;
    if (ARIA_SUPERVISED && process.connected && !triggerManager.hasImminentTriggers()) {
        serverSleeping = true;
        broadcastWs({
            type: 'system:sleep_state',
            payload: { sleeping: true, processStopped: true, reason, ts: Date.now() },
        });
        try { process.send({ type: 'request_sleep', reason }); } catch {}
        return;
    }
    serverSleeping = true;
    releaseHeavyResources(true);
    Logger.info(`[Sleep] Server entered low-power sleep (${reason}) — STT/TTS workers stopped.${triggerManager.hasActiveTriggers() ? ' (Armed triggers kept active)' : ''}`);
    broadcastWs({ type: 'system:sleep_state', payload: { sleeping: true, processStopped: false, reason, ts: Date.now() } });
}

triggerManager.configure({
    wakeFn: (reason) => wakeServer(reason),
    notifyFn: (message) => executionLayer.dispatchWindowsNotification(message),
    runPromptFn: async (prompt, trigger) => {
        const targetSocket = Array.from(wsClients).find(c => c.readyState === 1) || null;
        if (pipelineRunning) {
            messageQueue.push({ socket: targetSocket, data: { prompt, triggerId: trigger.id } });
            Logger.info(`[Trigger] Queued wake prompt for ${trigger.id}: "${prompt}"`);
            return;
        }
        await enqueuePrompt(targetSocket, { prompt, triggerId: trigger.id });
    },
    broadcastFn: broadcastWs,
});
triggerManager.restorePersistedTriggers();

function wakeServer(reason = 'activity') {
    lastActivityAt = Date.now();
    if (!serverSleeping) return;
    serverSleeping = false;
    Logger.info(`[Sleep] Waking server (${reason}) — restarting STT/TTS workers...`);
    sttService.ensureStarted().catch(err => Logger.warn(`[STT] Wake restart warning: ${err.message}`));
    ttsService.ensureStarted().catch(err => Logger.warn(`[TTS] Wake restart warning: ${err.message}`));
    if (visionWasEnabledBeforeSleep) {
        visionWasEnabledBeforeSleep = false;
        try {
            visualContextManager.start({ allowCloudVision: true, allowCloudOcr: true });
            broadcastWs({ type: 'vision:status', payload: visualContextManager.getStatus() });
        } catch {}
    }
    broadcastWs({ type: 'system:sleep_state', payload: { sleeping: false, processStopped: false, reason, ts: Date.now() } });
}

setInterval(() => {
    if (!serverSleeping && !pipelineRunning && (Date.now() - lastActivityAt >= SERVER_IDLE_SLEEP_MS)) {
        enterServerSleep('server_idle_timeout');
    }
}, 30_000).unref();

async function handleClientMessage(socket, rawText) {
    try {
        console.log("[WebSocket] Raw text received from client:", rawText.length > 300 ? `${rawText.slice(0, 120)}... (${rawText.length} bytes)` : rawText);
        const data = JSON.parse(rawText);

        if (data.type === 'system:sleep') {
            enterServerSleep(data.reason || 'client_idle');
            return;
        }
        if (data.type === 'system:wake') {
            wakeServer('client_wake');
            return;
        }
        if (data.type === 'system:sleep_status') {
            sendWs(socket, { type: 'system:sleep_state', payload: { sleeping: serverSleeping, processStopped: false, ts: Date.now() } });
            return;
        }
        if (data.type === 'telemetry:get_scores') {
            sendWs(socket, { type: 'model:scores', payload: modelScoreManager.getSnapshot() });
            return;
        }
        if (data.type === 'telemetry:reset_scores') {
            modelScoreManager.reset();
            Logger.info('[ModelScore] Model health scores reset by user.');
            broadcastWs({ type: 'model:scores', payload: modelScoreManager.getSnapshot() });
            return;
        }
        if (data.type === 'telemetry:prune_retired') {
            modelScoreManager.pruneRetired();
            Logger.info('[ModelScore] Pruned retired model entries.');
            broadcastWs({ type: 'model:scores', payload: modelScoreManager.getSnapshot() });
            return;
        }
        if (data.type === 'settings:refresh_models') {
            try {
                const installedModels = await refreshInstalledModels({ force: true });
                sendWs(socket, {
                    type: 'settings:installed_models',
                    payload: {
                        installedModels,
                        modelCatalogStatus: getModelCatalogStatus(),
                        modelScores: modelScoreManager.getSnapshot(),
                        requestId: data.requestId || null,
                    },
                });
            } catch (error) {
                Logger.error(`[Model Catalog] Manual refresh failed: ${error.message}`);
                sendWs(socket, {
                    type: 'settings:installed_models',
                    payload: {
                        modelCatalogStatus: { ...getModelCatalogStatus(), error: error.message },
                        refreshError: error.message,
                        requestId: data.requestId || null,
                    },
                });
            }
            return;
        }
        if (data.type === 'media:register_session' && data.sessionId) {
            if (!socket._mediaSessions) socket._mediaSessions = new Set();
            socket._mediaSessions.add(String(data.sessionId));
            return;
        }
        if (data.type === 'media:cleanup_temp' && data.sessionId) {
            tempMediaService.cleanupSession(data.sessionId);
            return;
        }
        if (data.type !== 'ping') {
            wakeServer(data.type);
        }

        if (data.type === 'chat:message' && data.prompt) {
            if (pipelineRunning) {
                // Another task is actively running — queue this message instead of aborting
                messageQueue.push({ socket, data });
                Logger.info(`[Queue] Prompt queued (pipeline busy): "${data.prompt}" — position ${messageQueue.length}`);
                sendWs(socket, {
                    type: 'chat:queued',
                    payload: {
                        prompt: data.prompt,
                        position: messageQueue.length,
                        message: `⏳ I'm still working on your previous request. Your message has been queued (position ${messageQueue.length}) and will be answered next.`
                    }
                });
            } else {
                // Nothing running — process immediately
                enqueuePrompt(socket, data);
            }
        }
        else if (data.type === 'chat:stop') {
            // Clear the queue and invalidate currentRunId; aborting lets drainQueue exit cleanly
            messageQueue.length = 0;
            currentRunId += 1;
            if (activeAgentContext && activeAgentContext.abortController) {
                console.log("[WebSocket] Explicit Stop Request received. Aborting active generation...");
                activeAgentContext.abortController.abort();
                activeAgentContext = null;
            }
            activeAgentSocket = null;
        }
        else if (data.type === 'chat:sync_history' && Array.isArray(data.history)) {
            contextManager.setHistory(data.history);
            Logger.success(`[Chat UI] Synchronized conversation history with backend (${data.history.length} messages)`);
        }
        else if (data.type === 'chat:name_session' && data.sessionId && Array.isArray(data.messages)) {
            (async () => {
                const snippet = data.messages
                    .filter(m => m && m.text)
                    .slice(0, 4)
                    .map(m => `${m.sender === 'ai' ? 'Aria' : 'User'}: ${String(m.text).slice(0, 140)}`)
                    .join('\n');
                if (!snippet) return;
                try {
                    const raw = await routerModel([
                        {
                            role: 'system',
                            content: 'Create a short 2 to 5 word conversation title and pick the closest icon category. Output JSON ONLY: {"title":"...", "category":"chat|desktop|search|image|code|timer|settings|history"}'
                        },
                        { role: 'user', content: snippet }
                    ], true);
                    const parsed = extractJson(raw);
                    if (parsed?.title && typeof parsed.title === 'string') {
                        const cleanTitle = parsed.title.replace(/["']/g, '').trim().slice(0, 40);
                        const validCat = ['chat','desktop','search','image','code','timer','settings','history'].includes(parsed.category)
                            ? parsed.category
                            : 'chat';
                        if (cleanTitle) {
                            sendWs(socket, {
                                type: 'chat:session_named',
                                payload: { sessionId: data.sessionId, title: cleanTitle, iconCategory: validCat },
                            });
                        }
                    }
                } catch { /* non-critical AI naming failure */ }
            })();
        }
        else if (data.type === 'ping') {
            sendWs(socket, { type: 'pong' });
        }
        else if (data.type === 'trigger:list') {
            sendWs(socket, { type: 'trigger:list', payload: { triggers: triggerManager.listTriggers() } });
        }
        else if (data.type === 'trigger:cancel' && data.triggerId) {
            const ok = triggerManager.cancelTrigger(data.triggerId);
            sendWs(socket, { type: 'trigger:cancelled', payload: { triggerId: data.triggerId, ok, triggers: triggerManager.listTriggers() } });
        }
        else if (data.type === 'trigger:create' && data.trigger) {
            const cfg = data.trigger;
            const created = cfg.kind === 'condition'
                ? triggerManager.scheduleConditionTrigger(cfg)
                : triggerManager.scheduleTimeTrigger(cfg);
            sendWs(socket, { type: 'trigger:created', payload: { triggerId: created.id, triggers: triggerManager.listTriggers() } });
        }
        // ── Local Whisper STT WebSocket Commands ─────────────────────────────
        else if (data.type === 'stt:status') {
            sendWs(socket, { type: 'stt:status', payload: sttService.getStatus() });
        }
        else if (data.type === 'stt:transcribe' && data.audio) {
            const reqId = data.requestId || null;
            sttService.transcribeBase64(data.audio, {
                mimeType: data.mimeType || 'audio/webm',
                workspaceDir: WORKSPACE_DIR,
                language: data.language || null,
            })
                .then(res => {
                    Logger.info(`[STT] Transcribed (${res.transcribeMs ?? 0}ms): "${(res.text || '').slice(0, 80)}"`);
                    sendWs(socket, {
                        type: 'stt:result',
                        payload: {
                            requestId: reqId,
                            target: data.target || 'default',
                            text: res.text || '',
                            language: res.language || 'en',
                            durationSec: res.durationSec || 0,
                            transcribeMs: res.transcribeMs || 0,
                        }
                    });
                })
                .catch(err => {
                    Logger.error(`[STT] Transcription error: ${err.message}`);
                    sendWs(socket, {
                        type: 'stt:error',
                        payload: { requestId: reqId, target: data.target || 'default', error: err.message }
                    });
                });
        }
        // ── Neural TTS WebSocket Commands (edge-tts) ─────────────────────────
        else if (data.type === 'tts:speak' && data.text) {
            const reqId = data.requestId || null;
            ttsService.synthesize(data.text, {
                voice: data.voice || null,
                rate: data.rate ?? 1.0,
                pitch: data.pitch ?? 1.0,
            })
                .then(res => {
                    Logger.info(`[TTS] Synthesized ${res.bytes} bytes (${res.voice}) in ${res.durationMs}ms`);
                    sendWs(socket, {
                        type: 'tts:audio',
                        payload: {
                            requestId: reqId,
                            audio: res.audio,
                            mimeType: res.mimeType || 'audio/mpeg',
                            voice: res.voice,
                            durationMs: res.durationMs,
                        }
                    });
                })
                .catch(err => {
                    Logger.warn(`[TTS] Neural synthesis failed: ${err.message}`);
                    sendWs(socket, {
                        type: 'tts:error',
                        payload: { requestId: reqId, error: err.message }
                    });
                });
        }
        // ── Visual Perception (Tier 5) WebSocket Commands ────────────────────
        else if (data.type === 'vision:status') {
            sendWs(socket, { type: 'vision:status', payload: visualContextManager.getStatus() });
        }
        else if (data.type === 'vision:start') {
            const status = visualContextManager.start(data.options || {});
            broadcastWs({ type: 'vision:status', payload: visualContextManager.getStatus() });
            sendWs(socket, { type: 'vision:started', payload: status });
        }
        else if (data.type === 'vision:set_permissions') {
            const status = visualContextManager.permissions.setPermissions(data.permissions || {});
            broadcastWs({ type: 'vision:status', payload: visualContextManager.getStatus() });
            sendWs(socket, { type: 'vision:permissions_updated', payload: status });
        }
        else if (data.type === 'vision:stop') {
            const status = visualContextManager.stop({ deleteTemp: !!data.deleteTemp });
            broadcastWs({ type: 'vision:status', payload: visualContextManager.getStatus() });
            sendWs(socket, { type: 'vision:stopped', payload: status });
        }
        else if (data.type === 'vision:window') {
            const activeWindow = await visualContextManager.detectActiveWindow();
            sendWs(socket, { type: 'vision:window', payload: { activeWindow } });
        }
        else if (data.type === 'vision:capture') {
            visualContextManager.captureOnly(WORKSPACE_DIR, { explicit: true, ...(data.options || {}) })
                .then(({ screenshot, activeWindow }) => {
                    sendWs(socket, { type: 'vision:capture_done', payload: { screenshot, activeWindow } });
                })
                .catch(err => {
                    sendWs(socket, { type: 'vision:error', payload: { error: err.message } });
                });
        }
        else if (data.type === 'vision:ocr') {
            visualContextManager.runOcrOnly(WORKSPACE_DIR, { explicit: true, ...(data.options || {}) })
                .catch(err => {
                    sendWs(socket, { type: 'vision:error', payload: { error: err.message } });
                });
        }
        else if (data.type === 'vision:analyze') {
            visualContextManager.analyze(WORKSPACE_DIR, {
                explicit: true,
                question: data.question || '',
                includeVision: data.includeVision !== false,
                ...(data.options || {}),
            }).catch(err => {
                sendWs(socket, { type: 'vision:error', payload: { error: err.message } });
            });
        }
        // ── Desktop Control (P2) WebSocket Commands ──────────────────────────
        else if (data.type === 'desktop:status') {
            sendWs(socket, { type: 'desktop:status', payload: desktopController.getStatus() });
        }
        else if (data.type === 'desktop:enable') {
            const status = desktopController.enable(data.options || {});
            broadcastWs({ type: 'desktop:status', payload: status });
        }
        else if (data.type === 'desktop:disable') {
            const status = desktopController.disable();
            broadcastWs({ type: 'desktop:status', payload: status });
        }
        else if (data.type === 'desktop:set_policy') {
            const status = desktopController.setPolicy(data.policy || {});
            broadcastWs({ type: 'desktop:status', payload: status });
        }
        else if (data.type === 'desktop:uia') {
            desktopController.uiAutomation.getActiveWindowElements()
                .then(res => sendWs(socket, { type: 'desktop:uia_result', payload: res }))
                .catch(err => sendWs(socket, { type: 'desktop:error', payload: { error: err.message } }));
        }
        else if (data.type === 'desktop:approve' && data.actionId) {
            desktopController.approve(data.actionId)
                .then(res => sendWs(socket, { type: 'desktop:approve_done', payload: { success: true, ...res } }))
                .catch(err => sendWs(socket, { type: 'desktop:error', payload: { error: err.message } }));
        }
        else if (data.type === 'desktop:reject' && data.actionId) {
            const res = desktopController.reject(data.actionId);
            sendWs(socket, { type: 'desktop:reject_done', payload: res });
        }
        else if (data.type === 'settings:update_workspace' && data.path) {
            WORKSPACE_DIR = path.resolve(data.path);
            if (!fs.existsSync(WORKSPACE_DIR)) fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
            
            const profile = contextManager.getProfile();
            profile.workspace_dir = WORKSPACE_DIR;
            contextManager.saveProfile(profile);

            contextManager.invalidateSnapshot();
            Logger.success(`[Chat UI] Workspace changed: ${WORKSPACE_DIR}`);
            broadcastWs({ type: 'system:workspace_changed', payload: { workspaceDir: WORKSPACE_DIR } });
            
            // Broadcast files list for new workspace
            const files = listWorkspaceFiles(WORKSPACE_DIR, WORKSPACE_DIR);
            broadcastWs({ type: 'workbench:files_list', payload: { files } });
        }
        else if (data.type === 'settings:update_profile' && data.profile) {
            contextManager.saveProfile(data.profile);
            Logger.success(`[Chat UI] Profile updated`);
            broadcastWs({ type: 'system:profile_updated', payload: { profile: data.profile } });
        }
        else if (data.type === 'settings:clear_memory') {
            contextManager.clearAll();
            Logger.success(`[Chat UI] Memory and context cleared`);
            broadcastWs({ type: 'system:memory_cleared' });
            
            // Broadcast profile update as well to sync frontend
            broadcastWs({ type: 'system:profile_updated', payload: { profile: contextManager.getProfile() } });
        }
        else if (data.type === 'settings:pull_model' && data.model) {
            Logger.info(`[Chat UI] Pulling model: ${data.model}`);
            broadcastWs({
                type: 'log',
                level: 'info',
                message: `Starting pull for model: ${data.model}...`,
                ts: new Date().toISOString()
            });
            pluginManager.execute('ollama_pull', { model: data.model })
                .then(async res => {
                    Logger.success(`[Chat UI] Model pulled: ${data.model}`);
                    broadcastWs({ type: 'settings:pull_model_done', payload: { success: true, result: res, model: data.model } });
                    // Refresh and broadcast installed models list
                    const installedModels = await refreshInstalledModels({ force: true }).catch(() => []);
                    broadcastWs({
                        type: 'settings:installed_models',
                        payload: { installedModels, modelCatalogStatus: getModelCatalogStatus() },
                    });
                })
                .catch(err => {
                    Logger.error(`[Chat UI] Failed to pull model: ${err.message}`);
                    broadcastWs({ type: 'settings:pull_model_done', payload: { success: false, error: err.message, model: data.model } });
                });
        }
        // Workbench WebSocket Commands
        else if (data.type === 'workbench:list_files') {
            const files = listWorkspaceFiles(WORKSPACE_DIR, WORKSPACE_DIR);
            sendWs(socket, { type: 'workbench:files_list', payload: { files } });
        }
        else if (data.type === 'workbench:run_terminal_command' && data.command) {
            Logger.info(`[Terminal] User command execution requested: "${data.command}"`);
            
            // Kill any currently active process on this socket first
            if (activeProcesses.has(socket)) {
                try { activeProcesses.get(socket).kill(); } catch (e) {}
            }

            try {
                const { exec } = await import('child_process');
                const proc = exec(data.command, {
                    cwd: WORKSPACE_DIR,
                    shell: true,
                    encoding: 'utf-8'
                });
                
                activeProcesses.set(socket, proc);

                proc.stdout.on('data', (chunk) => {
                    sendWs(socket, { type: 'workbench:terminal_output', payload: { data: chunk } });
                });

                proc.stderr.on('data', (chunk) => {
                    sendWs(socket, { type: 'workbench:terminal_output', payload: { data: chunk, isError: true } });
                });

                proc.on('close', (code) => {
                    activeProcesses.delete(socket);
                    sendWs(socket, { type: 'workbench:terminal_done', payload: { code } });
                });
                
                proc.on('error', (err) => {
                    activeProcesses.delete(socket);
                    sendWs(socket, { type: 'workbench:terminal_output', payload: { data: `Process error: ${err.message}\n`, isError: true } });
                    sendWs(socket, { type: 'workbench:terminal_done', payload: { code: 1 } });
                });
            } catch (err) {
                sendWs(socket, { type: 'workbench:terminal_output', payload: { data: `Error executing command: ${err.message}\n`, isError: true } });
                sendWs(socket, { type: 'workbench:terminal_done', payload: { code: 1 } });
            }
        }
        else if (data.type === 'workbench:kill_terminal_command') {
            if (activeProcesses.has(socket)) {
                try {
                    activeProcesses.get(socket).kill();
                    sendWs(socket, { type: 'workbench:terminal_output', payload: { data: `\n[Process Terminated by User]\n` } });
                } catch (e) {
                    sendWs(socket, { type: 'workbench:terminal_output', payload: { data: `Error terminating process: ${e.message}\n`, isError: true } });
                }
                activeProcesses.delete(socket);
                sendWs(socket, { type: 'workbench:terminal_done', payload: { code: null } });
            }
        }
        else if (data.type === 'workbench:save_file' && data.path) {
            try {
                const targetPath = path.resolve(WORKSPACE_DIR, data.path);
                const safeBase = path.resolve(WORKSPACE_DIR);
                if (!targetPath.startsWith(safeBase)) {
                    throw new Error('Access Denied: Cannot write outside workspace directory');
                }
                fs.writeFileSync(targetPath, data.content || '', 'utf-8');
                Logger.success(`[Workbench] Saved file: ${data.path}`);
                sendWs(socket, { type: 'workbench:save_done', payload: { success: true, path: data.path } });
                
                const files = listWorkspaceFiles(WORKSPACE_DIR, WORKSPACE_DIR);
                broadcastWs({ type: 'workbench:files_list', payload: { files } });
            } catch (err) {
                Logger.error(`[Workbench] Save file failed: ${err.message}`);
                sendWs(socket, { type: 'workbench:save_done', payload: { success: false, error: err.message, path: data.path } });
            }
        }
        else if (data.type === 'workbench:create_file' && data.path) {
            try {
                const targetPath = path.resolve(WORKSPACE_DIR, data.path);
                const safeBase = path.resolve(WORKSPACE_DIR);
                if (!targetPath.startsWith(safeBase)) {
                    throw new Error('Access Denied: Cannot create outside workspace directory');
                }
                if (data.isDir) {
                    fs.mkdirSync(targetPath, { recursive: true });
                } else {
                    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
                    fs.writeFileSync(targetPath, '', 'utf-8');
                }
                Logger.success(`[Workbench] Created: ${data.path}`);
                sendWs(socket, { type: 'workbench:create_done', payload: { success: true, path: data.path } });
                
                const files = listWorkspaceFiles(WORKSPACE_DIR, WORKSPACE_DIR);
                broadcastWs({ type: 'workbench:files_list', payload: { files } });
            } catch (err) {
                Logger.error(`[Workbench] Create failed: ${err.message}`);
                sendWs(socket, { type: 'workbench:create_done', payload: { success: false, error: err.message, path: data.path } });
            }
        }
        else if (data.type === 'workbench:delete_file' && data.path) {
            try {
                const targetPath = path.resolve(WORKSPACE_DIR, data.path);
                const safeBase = path.resolve(WORKSPACE_DIR);
                if (!targetPath.startsWith(safeBase)) {
                    throw new Error('Access Denied: Cannot delete outside workspace directory');
                }
                if (fs.existsSync(targetPath)) {
                    const stats = fs.statSync(targetPath);
                    if (stats.isDirectory()) {
                        fs.rmSync(targetPath, { recursive: true, force: true });
                    } else {
                        fs.unlinkSync(targetPath);
                    }
                    Logger.success(`[Workbench] Deleted: ${data.path}`);
                    sendWs(socket, { type: 'workbench:delete_done', payload: { success: true, path: data.path } });
                    
                    const files = listWorkspaceFiles(WORKSPACE_DIR, WORKSPACE_DIR);
                    broadcastWs({ type: 'workbench:files_list', payload: { files } });
                } else {
                    throw new Error('File not found');
                }
            } catch (err) {
                Logger.error(`[Workbench] Delete failed: ${err.message}`);
                sendWs(socket, { type: 'workbench:delete_done', payload: { success: false, error: err.message, path: data.path } });
            }
        }
        else if (data.type === 'workbench:execute_tool' && data.name && data.params) {
            Logger.info(`[Workbench] Executing plugin "${data.name}" directly`);
            broadcastWs({
                type: 'log',
                level: 'info',
                message: `[Workbench API] Direct tool execute started: ${data.name}...`,
                ts: new Date().toISOString()
            });
            pluginManager.execute(data.name, data.params, WORKSPACE_DIR)
                .then(result => {
                    Logger.success(`[Workbench API] Direct tool execute complete: ${data.name}`);
                    sendWs(socket, { type: 'workbench:execute_done', payload: { success: true, name: data.name, result } });
                    
                    // If image was generated or file created, update files list
                    if (data.name === 'generate_image' || data.name === 'run_command' || data.name === 'installer') {
                        const files = listWorkspaceFiles(WORKSPACE_DIR, WORKSPACE_DIR);
                        broadcastWs({ type: 'workbench:files_list', payload: { files } });
                    }
                })
                .catch(err => {
                    Logger.error(`[Workbench API] Direct tool execute failed: ${err.message}`);
                    sendWs(socket, { type: 'workbench:execute_done', payload: { success: false, name: data.name, error: err.message } });
                });
        }
    } catch (err) {
        console.error("[WebSocket] Error in handleClientMessage:", err);
        Logger.error(`[WebSocket] Error handling client message: ${err.message}`);
    }
}

function decodeWsFrame(buf) {
    if (buf.length < 2) return null;
    const firstByte = buf[0];
    const fin = (firstByte & 0x80) !== 0;
    const opcode = firstByte & 0x0f;
    
    const secondByte = buf[1];
    const isMasked = (secondByte & 0x80) !== 0;
    let payloadLen = secondByte & 0x7f;
    let offset = 2;
    
    if (payloadLen === 126) {
        if (buf.length < 4) return null;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
    } else if (payloadLen === 127) {
        if (buf.length < 10) return null;
        payloadLen = buf.readUInt32BE(6); // lower 32-bits of 64-bit length
        offset = 10;
    }
    
    let maskingKeyOffset = offset;
    if (isMasked) {
        offset += 4;
    }
    
    if (buf.length < offset + payloadLen) {
        return null;
    }
    
    const data = Buffer.alloc(payloadLen);
    if (isMasked) {
        const mask = buf.slice(maskingKeyOffset, maskingKeyOffset + 4);
        for (let i = 0; i < payloadLen; i++) {
            data[i] = buf[offset + i] ^ mask[i % 4];
        }
    } else {
        buf.copy(data, 0, offset, offset + payloadLen);
    }

    if (opcode === 8) return { type: 'close', fin: true, opcode, raw: data, length: offset + payloadLen };
    if (opcode === 9) return { type: 'ws_ping', fin: true, opcode, raw: data, length: offset + payloadLen };
    if (opcode === 10) return { type: 'ws_pong', fin: true, opcode, raw: data, length: offset + payloadLen };
    
    return {
        type: opcode === 0 ? 'continuation' : (opcode === 1 ? 'text' : 'binary'),
        fin,
        opcode,
        raw: data,
        length: offset + payloadLen
    };
}

function startDashboard() {
    const hasDashHtml = fs.existsSync(DASH_PATH);
    if (!hasDashHtml) {
        Logger.info('Dashboard HTML not found on disk — starting headless HTTP/WebSocket backend.');
    }
    const DASH_DIR = hasDashHtml ? path.dirname(DASH_PATH) : __dirname;
    const server = http.createServer(async (req, res) => {
        // Enable CORS for local development requests
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', '*');

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        const urlPath = req.url.split('?')[0];
        const remoteAddr = req.socket?.remoteAddress || '';
        const isLoopback = remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';

        const readJsonBody = () => new Promise((resolve) => {
            let body = '';
            req.on('data', chunk => {
                body += chunk;
                if (body.length > 64 * 1024) {
                    req.destroy();
                    resolve({});
                }
            });
            req.on('end', () => {
                try { resolve(body ? JSON.parse(body) : {}); }
                catch { resolve({}); }
            });
            req.on('error', () => resolve({}));
        });

        if (urlPath === '/__internal/health' && isLoopback) {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, sleeping: serverSleeping, busy: pipelineRunning, pid: process.pid }));
            return;
        }
        if (urlPath === '/__internal/shutdown' && req.method === 'POST' && isLoopback) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
            gracefulExitForSleep('supervisor_http_shutdown');
            return;
        }

        if (urlPath === '/api/settings/providers' && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(getProviderSettings()));
            return;
        }

        if (urlPath === '/api/settings/providers' && req.method === 'POST') {
            try {
                const body = await readJsonBody();
                const updated = saveProviderSettings(body);
                const installed = await refreshInstalledModels({ force: true });
                const catalog = getModelCatalogStatus();
                broadcastWs({
                    type: 'settings:installed_models',
                    payload: {
                        installedModels: installed,
                        modelCatalogStatus: catalog,
                        modelScores: modelScoreManager.getSnapshot(),
                    },
                });
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify({ ok: true, settings: { ...updated, catalogStatus: catalog }, installedCount: installed.length }));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify({ ok: false, error: err.message }));
            }
            return;
        }

        if (urlPath === '/api/notifications/ingest' && req.method === 'POST') {
            try {
                const body = await readJsonBody() || {};
                const receivedAt = body.receivedAt || (
                    Number.isFinite(Number(body.receivedAtMs))
                        ? new Date(Number(body.receivedAtMs)).toISOString()
                        : null
                );
                const { entry, isNew } = addExternalNotificationWithStatus({ ...body, receivedAt });
                const isSelf = String(entry.sourceName || entry.appName || '').toLowerCase() === 'aria';
                const spokenText = (!isSelf && isNew) ? formatIncomingNotificationSpeech(entry) : '';

                if (isNew && !isSelf) {
                    Logger.info(`[Notification] External (${entry.sourceName}): ${[entry.title, entry.body].filter(Boolean).join(' — ') || 'received'}`);
                    triggerManager.handleIncomingNotification(entry).catch((err) => {
                        Logger.warn(`[Trigger] Notification trigger handler failed: ${err.message}`);
                    });
                    broadcastWs({ type: 'notification:external', payload: { ...entry, isNew: true, spokenText } });
                }

                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify({ ok: true, isNew, entry, spokenText }));
            } catch (err) {
                res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify({ ok: false, error: err.message }));
            }
            return;
        }

        if (urlPath === '/api/notifications/recent' && req.method === 'GET') {
            const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
            const appFilter = urlObj.searchParams.get('app') || '';
            const limit = Number(urlObj.searchParams.get('limit') || 20);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, notifications: getExternalNotifications({ app: appFilter, limit }) }));
            return;
        }

        if (urlPath === '/api/media/capabilities') {
            const caps = await tempMediaService.detectCapabilities();
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(caps));
            return;
        }

        if (urlPath === '/api/media/extract' && req.method === 'POST') {
            try {
                const body = await readJsonBody();
                const result = await tempMediaService.extractVideo(body.url, {
                    sessionId: body.sessionId || 'default',
                    title: body.title || 'video',
                });
                res.writeHead(result.success ? 200 : 422, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify(result));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
            return;
        }

        if (urlPath === '/api/media/cleanup' && req.method === 'POST') {
            const body = await readJsonBody();
            const removed = body.id
                ? (tempMediaService.deleteItem(body.id) ? 1 : 0)
                : (body.sessionId ? tempMediaService.cleanupSession(body.sessionId) : 0);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, removed }));
            return;
        }

        if (urlPath.startsWith('/api/media/temp/')) {
            const parts = urlPath.slice('/api/media/temp/'.length).split('/').filter(Boolean);
            const [sessionId, itemId] = parts;
            if (req.method === 'DELETE' && itemId) {
                const deleted = tempMediaService.deleteItem(itemId);
                res.writeHead(deleted ? 200 : 404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: deleted }));
                return;
            }
            const entry = tempMediaService.getItem(sessionId, itemId);
            if (!entry) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Temp media not found or already deleted.' }));
                return;
            }
            const searchParams = new URL(req.url, `http://${req.headers.host || 'localhost'}`).searchParams;
            const isDownload = searchParams.get('download') === '1';
            const totalSize = entry.size;
            const baseHeaders = {
                'Content-Type': entry.mimeType,
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'no-store',
                'Access-Control-Allow-Origin': '*',
            };
            if (isDownload) {
                baseHeaders['Content-Disposition'] = `attachment; filename="${entry.filename}"`;
                baseHeaders['Content-Length'] = totalSize;
                res.writeHead(200, baseHeaders);
                fs.createReadStream(entry.filePath).pipe(res);
                return;
            }
            const range = req.headers.range;
            if (range) {
                const match = /bytes=(\d*)-(\d*)/.exec(range);
                const start = match && match[1] ? parseInt(match[1], 10) : 0;
                const end = match && match[2] ? Math.min(totalSize - 1, parseInt(match[2], 10)) : totalSize - 1;
                if (start >= totalSize || end < start) {
                    res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
                    res.end();
                    return;
                }
                res.writeHead(206, {
                    ...baseHeaders,
                    'Content-Range': `bytes ${start}-${end}/${totalSize}`,
                    'Content-Length': (end - start) + 1,
                });
                fs.createReadStream(entry.filePath, { start, end }).pipe(res);
            } else {
                res.writeHead(200, { ...baseHeaders, 'Content-Length': totalSize });
                fs.createReadStream(entry.filePath).pipe(res);
            }
            return;
        }

        if (urlPath === '/' || urlPath === '/index.html') {
            if (hasDashHtml && fs.existsSync(DASH_PATH)) {
                res.writeHead(200, { 'Content-Type': 'text/html' });
                fs.createReadStream(DASH_PATH).pipe(res);
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: true, service: 'Aria Backend', wsPort: WS_PORT }));
            }
        } else if (urlPath.startsWith('/vision-temp/')) {
            try {
                const fileName = path.basename(decodeURIComponent(urlPath.slice(13)));
                if (!/^capture_\d+_[a-f0-9]+\.png$/i.test(fileName)) {
                    res.writeHead(403);
                    res.end('Access Denied');
                    return;
                }
                const captureDirs = [
                    path.resolve(visualContextManager.screenCapture.getTempDir(WORKSPACE_DIR)),
                    path.resolve(WORKSPACE_DIR, '.aria_vision_captures'),
                    path.resolve(WORKSPACE_DIR, '.aria_vision_tmp'),
                ];
                let targetPath = null;
                for (const captureDir of captureDirs) {
                    const candidate = path.resolve(captureDir, fileName);
                    const rel = path.relative(captureDir, candidate);
                    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
                    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
                        targetPath = candidate;
                        break;
                    }
                }
                if (targetPath) {
                    const ext = path.extname(targetPath).toLowerCase();
                    const contentType = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
                    res.writeHead(200, {
                        'Content-Type': contentType,
                        'Cache-Control': 'no-store',
                        'Access-Control-Allow-Origin': '*',
                    });
                    fs.createReadStream(targetPath).pipe(res);
                } else {
                    res.writeHead(404);
                    res.end('Capture Not Found');
                }
            } catch (err) {
                res.writeHead(500);
                res.end(`Vision temp error: ${err.message}`);
            }
        } else if (urlPath.startsWith('/workspace/')) {
            // Serve files from the workspace directory securely
            try {
                const relativePath = decodeURIComponent(urlPath.slice(11));
                const targetPath = path.resolve(WORKSPACE_DIR, relativePath);
                const safeBase = path.resolve(WORKSPACE_DIR);
                
                // Security check: ensure path does not escape the workspace directory
                if (!targetPath.startsWith(safeBase)) {
                    res.writeHead(403);
                    res.end('Access Denied');
                    return;
                }
                
                let finalPath = targetPath;
                if (!fs.existsSync(finalPath) || !fs.statSync(finalPath).isFile()) {
                    const filename = path.basename(relativePath);
                    const foundPath = findFileRecursively(WORKSPACE_DIR, filename);
                    if (foundPath && foundPath.startsWith(safeBase)) {
                        finalPath = foundPath;
                    }
                }
                
                if (fs.existsSync(finalPath) && fs.statSync(finalPath).isFile()) {
                    const ext = path.extname(finalPath).toLowerCase();
                    let contentType = 'application/octet-stream';
                    let headers = {
                        'Access-Control-Allow-Origin': '*',
                        'Access-Control-Allow-Methods': 'GET, OPTIONS',
                        'Access-Control-Allow-Headers': '*'
                    };
                    
                    if (ext === '.png') contentType = 'image/png';
                    else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
                    else if (ext === '.gif') contentType = 'image/gif';
                    else if (ext === '.svg') contentType = 'image/svg+xml';
                    else if (ext === '.docx') contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
                    else if (ext === '.pdf') contentType = 'application/pdf';
                    else if (ext === '.md') contentType = 'text/markdown';
                    else if (ext === '.txt') contentType = 'text/plain';
                    
                    headers['Content-Type'] = contentType;
                    
                    // If it is a docx document or markdown file, download as attachment
                    if (ext === '.docx' || ext === '.md' || ext === '.pdf' || ext === '.txt') {
                        headers['Content-Disposition'] = `attachment; filename="${path.basename(finalPath)}"`;
                    }
                    
                    res.writeHead(200, headers);
                    fs.createReadStream(finalPath).pipe(res);
                } else {
                    res.writeHead(404);
                    res.end('File Not Found');
                }
            } catch (err) {
                res.writeHead(500);
                res.end(`Internal Server Error: ${err.message}`);
            }
        } else if (urlPath === '/proxy') {
            try {
                const searchParams = new URL(req.url, `http://${req.headers.host || 'localhost'}`).searchParams;
                const targetUrl = searchParams.get('url');
                const downloadMode = searchParams.get('download') === '1';
                if (!targetUrl) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Missing url parameter' }));
                    return;
                }
                let parsed;
                try {
                    parsed = new URL(targetUrl);
                } catch {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Invalid URL' }));
                    return;
                }
                if (!['http:', 'https:'].includes(parsed.protocol)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Unsupported protocol' }));
                    return;
                }
                const hostLow = parsed.hostname.toLowerCase();
                if (hostLow === 'localhost' || hostLow === '127.0.0.1' || hostLow === '::1' || /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostLow)) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Blocked private host' }));
                    return;
                }

                const tryFetchImage = async (referer = '') => {
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), 8000);
                    try {
                        const headers = {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                            'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                        };
                        if (referer) headers['Referer'] = referer;
                        return await fetch(targetUrl, { headers, signal: controller.signal });
                    } finally {
                        clearTimeout(timer);
                    }
                };

                let proxyRes = await tryFetchImage('');
                if (!proxyRes.ok && (proxyRes.status === 401 || proxyRes.status === 403)) {
                    proxyRes = await tryFetchImage(`${parsed.origin}/`);
                }
                if (!proxyRes.ok) {
                    res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ error: `Upstream HTTP ${proxyRes.status}` }));
                    return;
                }

                const contentType = (proxyRes.headers.get('content-type') || '').toLowerCase();
                const isImageMime = contentType.startsWith('image/');
                const looksUnsupportedInBrowser = /image\/(tiff|x-tiff|heic|heif|jxl)/i.test(contentType);
                if (!isImageMime) {
                    res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ error: `Not an image (${contentType || 'unknown'})` }));
                    return;
                }
                if (looksUnsupportedInBrowser && !downloadMode) {
                    res.writeHead(415, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ error: `Unsupported browser image format: ${contentType}` }));
                    return;
                }

                const arrayBuffer = await proxyRes.arrayBuffer();
                const respHeaders = {
                    'Content-Type': contentType,
                    'Cache-Control': 'public, max-age=300',
                    'Access-Control-Allow-Origin': '*',
                };
                if (downloadMode) {
                    const baseName = path.basename(parsed.pathname) || 'image';
                    respHeaders['Content-Disposition'] = `attachment; filename="${baseName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`;
                }
                res.writeHead(200, respHeaders);
                res.end(Buffer.from(arrayBuffer));
            } catch (err) {
                res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ error: `Proxy error: ${err.message}` }));
            }
        } else {
            const filePath = path.join(DASH_DIR, urlPath);
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
                const ext = path.extname(filePath);
                let contentType = 'text/plain';
                if (ext === '.js') contentType = 'application/javascript';
                else if (ext === '.css') contentType = 'text/css';
                else if (ext === '.svg') contentType = 'image/svg+xml';
                else if (ext === '.png') contentType = 'image/png';
                
                res.writeHead(200, { 'Content-Type': contentType });
                fs.createReadStream(filePath).pipe(res);
            } else {
                res.writeHead(404); res.end('Not found');
            }
        }
    });

    // Minimal WebSocket upgrade handling (no external dep)
    server.on('upgrade', async (req, socket) => {
        const key    = req.headers['sec-websocket-key'];
        const hash   = crypto.createHash('sha1')
            .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
            .digest('base64');
        socket.write([
            'HTTP/1.1 101 Switching Protocols',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Accept: ${hash}`,
            '\r\n'
        ].join('\r\n'));

        socket.resume();

        let socketBuf = Buffer.alloc(0);
        let fragChunks = [];
        let fragOpcode = null;

        socket.on('data', (chunk) => {
            socketBuf = Buffer.concat([socketBuf, chunk]);
            while (true) {
                const frame = decodeWsFrame(socketBuf);
                if (!frame) break;
                socketBuf = socketBuf.slice(frame.length);

                if (frame.type === 'close') {
                    wsClients.delete(socket);
                    bus.setUiClientCount(wsClients.size);
                    socket.end();
                    break;
                }
                if (frame.type === 'ws_ping' || frame.type === 'ws_pong') {
                    continue;
                }

                if (frame.opcode === 1 || frame.opcode === 2) {
                    if (frame.fin) {
                        if (frame.opcode === 1) handleClientMessage(socket, frame.raw.toString('utf8'));
                    } else {
                        fragOpcode = frame.opcode;
                        fragChunks = [frame.raw];
                    }
                } else if (frame.opcode === 0 && fragOpcode !== null) {
                    fragChunks.push(frame.raw);
                    if (frame.fin) {
                        const fullBuf = Buffer.concat(fragChunks);
                        const doneOpcode = fragOpcode;
                        fragChunks = [];
                        fragOpcode = null;
                        if (doneOpcode === 1) handleClientMessage(socket, fullBuf.toString('utf8'));
                    }
                }
            }
        });

        const handleClientDisconnect = () => {
            wsClients.delete(socket);
            bus.setUiClientCount(wsClients.size);
            if (socket._mediaSessions) {
                for (const sid of socket._mediaSessions) {
                    tempMediaService.cleanupSession(sid);
                }
                socket._mediaSessions.clear();
            }
            if (activeProcesses.has(socket)) {
                try { activeProcesses.get(socket).kill(); } catch (e) {}
                activeProcesses.delete(socket);
            }
            if (activeAgentSocket === socket) {
                activeAgentSocket = null;
            }
        };

        socket.on('error', () => {
            handleClientDisconnect();
            socket.destroy();
        });
        socket.on('end', () => {
            handleClientDisconnect();
            socket.end();
        });
        socket.on('close', () => {
            handleClientDisconnect();
        });
        wsClients.add(socket);
        bus.setUiClientCount(wsClients.size);

        // Send initial state sync event
        const installedModels = await refreshInstalledModels().catch(() => []);
        sendWs(socket, {
            type: 'system:sync',
            payload: {
                workspaceDir: WORKSPACE_DIR,
                profile: contextManager.getProfile(),
                history: contextManager.getHistory(),
                installedModels,
                modelCatalogStatus: getModelCatalogStatus(),
                plugins: pluginManager.getAll().map(p => ({
                    name: p.name,
                    description: p.description,
                    schema: p.schema || {}
                })),
                visionStatus: visualContextManager.getStatus(),
                desktopStatus: desktopController.getStatus(),
                sttStatus: sttService.getStatus(),
                ttsStatus: ttsService.getStatus(),
                modelScores: modelScoreManager.getSnapshot()
            }
        });

        // Replay recent event history to new client
        const history = bus.getHistory(30);
        history.forEach(evt => sendWs(socket, evt));

        Logger.debug(`[Dashboard] WebSocket client connected (total: ${wsClients.size})`);
        bus.emit(AGENT_EVENTS.WS_CLIENT_CONNECTED, { clientCount: wsClients.size });
    });

    server.on('error', (e) => {
        if (e.code === 'EADDRINUSE') {
            Logger.warn(`Dashboard port ${WS_PORT} is already in use (likely by another Aria instance). Dashboard will not start, but Aria will continue to work.`);
        } else {
            Logger.error(`Dashboard server error: ${e.message}`);
        }
    });

    activeHttpServer = server;
    server.listen(WS_PORT, () => {
        Logger.info(`@ Dashboard: http://localhost:${WS_PORT}${ARIA_SUPERVISED ? ' (supervised worker)' : ''}`);
    });
}

function sendWs(socket, data) {
    try {
        const msg = JSON.stringify(data);
        const buf = Buffer.from(msg);
        let header;
        
        if (buf.length < 126) {
            header = Buffer.alloc(2);
            header[0] = 0x81; // text frame
            header[1] = buf.length;
        } else if (buf.length < 65536) {
            header = Buffer.alloc(4);
            header[0] = 0x81;
            header[1] = 126;
            header.writeUInt16BE(buf.length, 2);
        } else {
            header = Buffer.alloc(10);
            header[0] = 0x81;
            header[1] = 127;
            header.writeUInt32BE(0, 2); // High 32 bits
            header.writeUInt32BE(buf.length, 6); // Low 32 bits
        }
        
        socket.write(Buffer.concat([header, buf]));
    } catch (err) {
        wsClients.delete(socket);
    }
}

function broadcastWs(data) {
    wsClients.forEach(s => sendWs(s, data));
}

// Wire EventBus → WebSocket broadcast
bus.on('*', (evt) => broadcastWs(evt));
setWsBroadcast(broadcastWs);

// ── Built-in Command Handler ──────────────────────────────────────────────
async function handleBuiltin(ctx) {
    const cmd = ctx.parsedCommand;
    switch (cmd.type) {
    case 'exit':
        Logger.info('Goodbye!');
        process.exit(0);
        break;
    case 'models': {
        const { stdout } = runTerminal('ollama list');
        console.log(`\n+ Ollama Models:\n${stdout}\n`);
        ctx.builtinResult = stdout;
        break;
    }
    case 'profile': {
        const p = contextManager.getProfile();
        console.log(`\n@ User Profile:\n${JSON.stringify(p, null, 2)}\n`);
        ctx.builtinResult = JSON.stringify(p);
        break;
    }
    case 'clear':
        contextManager.clearAll();
        console.log('\n~ Memory, history, and user profile have been cleared and reset.\n');
        ctx.builtinResult = 'cleared';
        break;
    case 'run': {
        const { stdout, stderr, code } = runTerminal(cmd.args);
        const out = (stdout + stderr).trim();
        console.log(`\n${code === 0 ? '✅' : '❌'} Exit ${code}:\n${out}\n`);
        ctx.builtinResult = out;
        break;
    }
    case 'install': {
        const result = await pluginManager.execute('install', { manager: 'npm', package: cmd.args });
        console.log(`\n${result}\n`);
        ctx.builtinResult = result;
        break;
    }
    case 'pull': {
        const result = await pluginManager.execute('ollama_pull', { model: cmd.args });
        console.log(`\n${result}\n`);
        ctx.builtinResult = result;
        break;
    }
    case 'workspace':
        WORKSPACE_DIR = path.resolve(cmd.args);
        if (!fs.existsSync(WORKSPACE_DIR)) fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
        contextManager.invalidateSnapshot();
        console.log(`\n🔒  Workspace changed to: ${WORKSPACE_DIR}\n`);
        ctx.builtinResult = WORKSPACE_DIR;
        break;
    case 'help':
        printHelp();
        ctx.builtinResult = 'help';
        break;
    case 'status':
        printStatus();
        ctx.builtinResult = 'status';
        break;
    default:
        ctx.builtinResult = 'unknown command';
    }
}

function printHelp() {
    console.log(`
\x1b[1m\x1b[96m━━━  Aria — Command Reference  ━━━\x1b[0m

  \x1b[93mexit\x1b[0m              Quit Aria
  \x1b[93m/models\x1b[0m           List installed Ollama models
  \x1b[93m/profile\x1b[0m          Show current user profile
  \x1b[93m/clear\x1b[0m            Reset memory, history & profile
  \x1b[93m/run <cmd>\x1b[0m        Execute a shell command directly
  \x1b[93m/install <pkg>\x1b[0m    Install an npm package
  \x1b[93m/pull <model>\x1b[0m     Download an Ollama model
  \x1b[93m/workspace <dir>\x1b[0m  Change workspace directory
  \x1b[93m/status\x1b[0m           Show system status
  \x1b[93m/help\x1b[0m             Show this help

  \x1b[2mPlugins: ${pluginManager.getNames().join(', ')}\x1b[0m
  \x1b[2mDashboard: http://localhost:${WS_PORT}\x1b[0m
`);
}

function printStatus() {
    const profile = contextManager.getProfile();
    const history = contextManager.getHistory();
    console.log(`
\x1b[1m\x1b[96m━━━  Aria — System Status  ━━━\x1b[0m

  Workspace : ${WORKSPACE_DIR}
  User      : ${profile.user_name} | ${profile.operating_system}
  Memory    : ${history.length} messages stored
  Plugins   : ${pluginManager.getNames().join(', ')}
  Dashboard : http://localhost:${WS_PORT}
  WS Clients: ${wsClients.size}
`);
}

// ── Main Interaction Loop ─────────────────────────────────────────────────
async function startServer() {
    let profile = contextManager.getProfile();
    let detectedWs = profile.workspace_dir;
    if (!detectedWs) {
        const userHome = process.env.USERPROFILE || process.env.HOME || process.cwd();
        detectedWs = path.join(userHome, 'Desktop', 'AriaWorkspace');
        profile.workspace_dir = detectedWs;
        contextManager.saveProfile(profile);
    }
    WORKSPACE_DIR = path.resolve(detectedWs);
    if (!fs.existsSync(WORKSPACE_DIR)) {
        fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
    }

    // Banner
    Logger.banner([
        '\x1b[1m\x1b[96m🚀  Aria AI Backend Server  v2.0\x1b[0m',
        '\x1b[2m  Structured Pipeline · Web UI Chat Workspace\x1b[0m',
        '',
        `  🔵 Router   : poolside/laguna-xs-2.1`,
        `  🟢 Reactive  : nvidia/nemotron-3.5-lightning-30b-a3b (SSE stream)`,
        `  🟡 Complex   : qwen/qwen4-35b-a3b`,
        `  🟠 Verify    : qwen/qwen4-35b-a3b`,
        `  👁️  Vision    : nvidia/nemotron-3.5-super-vl-120b-a12b + WinOCR`,
        `  🌐 Dashboard : http://localhost:4200`,
        `  📁 Workspace : ${WORKSPACE_DIR}`,
    ]);

    // Start dashboard server
    startDashboard();

    // Warm up local faster-whisper STT & edge-tts workers asynchronously
    sttService.ensureStarted().catch(err => {
        Logger.warn(`[STT] Background warmup skipped: ${err.message}`);
    });
    ttsService.ensureStarted().catch(err => {
        Logger.warn(`[TTS] Background warmup skipped: ${err.message}`);
    });
}

startServer();
