import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Logger from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { extractDirectives } from '../utils/SpokenSummary.js';
import { modelScoreManager } from './ModelScoreManager.js';
import {
    createNvidiaModelEntries,
    isNvidiaChatModel,
    limitCandidatesByProvider,
} from './ModelCatalog.js';

export { modelScoreManager };

export const OLLAMA_URL = 'http://127.0.0.1:11434/api/chat';
export const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';

const PROVIDER_PRESETS = {
    nvidia: { label: 'NVIDIA NIM', baseUrl: 'https://integrate.api.nvidia.com/v1', envKey: 'NVIDIA_API_KEY' },
    openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', envKey: 'OPENAI_API_KEY' },
    openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', envKey: 'OPENROUTER_API_KEY' },
    groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', envKey: 'GROQ_API_KEY' },
    custom: { label: 'Custom OpenAI-Compatible', baseUrl: '', envKey: 'ARIA_CUSTOM_API_KEY' },
};

function readServerEnvMap() {
    const map = {};
    try {
        const __dirname = path.dirname(fileURLToPath(import.meta.url));
        const envPath = path.join(__dirname, '..', '..', '.env');
        if (fs.existsSync(envPath)) {
            const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith('#')) continue;
                const eq = trimmed.indexOf('=');
                if (eq <= 0) continue;
                const k = trimmed.slice(0, eq).trim();
                let v = trimmed.slice(eq + 1).trim();
                if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                    v = v.slice(1, -1);
                }
                map[k] = v;
            }
        }
    } catch {}
    return map;
}

function getEnvOrFile(key, fileMap = null) {
    if (process.env[key]) return process.env[key];
    const m = fileMap || readServerEnvMap();
    return m[key] || '';
}

function maskKey(k = '') {
    if (!k) return '';
    if (k.length <= 10) return '••••••';
    return `${k.slice(0, 6)}••••${k.slice(-4)}`;
}

export function getProviderSettings() {
    const fileMap = readServerEnvMap();
    const activeProvider = (getEnvOrFile('ARIA_AI_PROVIDER', fileMap) || 'nvidia').toLowerCase();
    const nvidiaKey = getEnvOrFile('NVIDIA_API_KEY', fileMap) || getEnvOrFile('image', fileMap);
    const openaiKey = getEnvOrFile('OPENAI_API_KEY', fileMap);
    const openrouterKey = getEnvOrFile('OPENROUTER_API_KEY', fileMap);
    const groqKey = getEnvOrFile('GROQ_API_KEY', fileMap);
    const customApiKey = getEnvOrFile('ARIA_CUSTOM_API_KEY', fileMap);
    const customBaseUrl = getEnvOrFile('ARIA_CUSTOM_BASE_URL', fileMap);
    const ollamaUrl = getEnvOrFile('ARIA_OLLAMA_URL', fileMap) || OLLAMA_URL;

    return {
        activeProvider: PROVIDER_PRESETS[activeProvider] ? activeProvider : 'nvidia',
        customBaseUrl,
        ollamaUrl,
        keys: {
            nvidia: { configured: Boolean(nvidiaKey), masked: maskKey(nvidiaKey) },
            openai: { configured: Boolean(openaiKey), masked: maskKey(openaiKey) },
            openrouter: { configured: Boolean(openrouterKey), masked: maskKey(openrouterKey) },
            groq: { configured: Boolean(groqKey), masked: maskKey(groqKey) },
            custom: { configured: Boolean(customApiKey), masked: maskKey(customApiKey) },
        },
        catalogStatus: { ...modelCatalogStatus },
    };
}

export function getCloudProviderConfig() {
    const fileMap = readServerEnvMap();
    const active = (getEnvOrFile('ARIA_AI_PROVIDER', fileMap) || 'nvidia').toLowerCase();
    const preset = PROVIDER_PRESETS[active] || PROVIDER_PRESETS.nvidia;
    const baseUrl = active === 'custom'
        ? (getEnvOrFile('ARIA_CUSTOM_BASE_URL', fileMap) || NVIDIA_BASE_URL).replace(/\/+$/, '')
        : preset.baseUrl;
    const apiKey = active === 'nvidia'
        ? (getNvidiaApiKey() || '')
        : getEnvOrFile(preset.envKey, fileMap);

    // Fallback cleanly to NVIDIA if selected provider has no key yet and NVIDIA does
    if (!apiKey && active !== 'nvidia') {
        const nvFallback = getNvidiaApiKey();
        if (nvFallback) {
            return { provider: 'nvidia', baseUrl: NVIDIA_BASE_URL, apiKey: nvFallback };
        }
    }
    return { provider: active, baseUrl, apiKey };
}

export function saveProviderSettings(payload = {}) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const envPath = path.join(__dirname, '..', '..', '.env');
    const existing = readServerEnvMap();

    const setOrKeep = (envKey, val) => {
        if (typeof val !== 'string') return;
        const trimmed = val.trim();
        if (trimmed === '') {
            delete existing[envKey];
            delete process.env[envKey];
        } else {
            existing[envKey] = trimmed;
            process.env[envKey] = trimmed;
        }
    };

    if (typeof payload.activeProvider === 'string' && PROVIDER_PRESETS[payload.activeProvider.toLowerCase()]) {
        setOrKeep('ARIA_AI_PROVIDER', payload.activeProvider.toLowerCase());
    }
    if (typeof payload.customBaseUrl === 'string') setOrKeep('ARIA_CUSTOM_BASE_URL', payload.customBaseUrl);
    if (typeof payload.ollamaUrl === 'string') setOrKeep('ARIA_OLLAMA_URL', payload.ollamaUrl || OLLAMA_URL);

    // Only update keys when user explicitly provided a non-masked string (or empty string to clear)
    const keyMap = {
        nvidiaKey: 'NVIDIA_API_KEY',
        openaiKey: 'OPENAI_API_KEY',
        openrouterKey: 'OPENROUTER_API_KEY',
        groqKey: 'GROQ_API_KEY',
        customApiKey: 'ARIA_CUSTOM_API_KEY',
    };
    for (const [field, envKey] of Object.entries(keyMap)) {
        if (typeof payload[field] === 'string' && !payload[field].includes('••••')) {
            setOrKeep(envKey, payload[field]);
        }
    }

    const serialized = Object.entries(existing)
        .map(([k, v]) => `${k}=${/[\s#"'`]/.test(v) ? JSON.stringify(v) : v}`)
        .join('\n') + '\n';
    fs.writeFileSync(envPath, serialized, 'utf-8');

    cachedInstalledModels = null;
    lastCheckTime = 0;
    return getProviderSettings();
}
const NVIDIA_MODEL_CACHE_TTL_MS = 10 * 60_000;
const MAX_NVIDIA_CANDIDATES = 4;
const NVIDIA_REQUEST_TIMEOUT_MS = 30_000;

// ── Model Registry (NVIDIA-first using live models from GET /v1/models) ─────
export const MODELS = {
    ROUTER:   'poolside/laguna-xs-2.1',                // fastest clean JSON router (~1.5s, 0 JSON failures)
    DESKTOP:  'poolside/laguna-xs-2.1',                // fastest clean JSON GUI planner without Invalid JSON retries
    REACTIVE: 'nvidia/nemotron-3.5-lightning-30b-a3b',  // chat / streaming answers
    COMPLEX:  'qwen/qwen4-35b-a3b',                     // coding + multi-step planning (~2.3s)
    VERIFY:   'qwen/qwen4-35b-a3b',                     // starcoder2-15b returns 404 on this account
    VISION:   'nvidia/nemotron-3.5-super-vl-120b-a12b', // multimodal VLM
    EMBED:    'nvidia/nemotron-3.5-embed-1b',           // vector embeddings
};

// Bundled offline catalog only; the authenticated NVIDIA endpoint is the source of truth.
export const NVIDIA_FALLBACK_CATALOG = [
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'qwen/qwen4-35b-a3b',
    'nvidia/nemotron-3-ultra-550b-a55b',
    'moonshotai/kimi-k3.1-pro',
    'minimaxai/minimax-m3.1-flash',
    'z-ai/glm-5.3-flash',
    'thinkingmachines/inkling-2-small',
    'thinkingmachines/inkling-2-mini',
    'stepfun-ai/step-5-preview',
    'poolside/laguna-xs-2.1',
    'nvidia/nemotron-3.5-bolt-e4b',
    'nvidia/nemotron-3.5-decision-8b',
    'perplexity-ai/pplx-decider-v1.3',
    'bigcode/starcoder2-15b',
    'google/gemma-3-12b-it',
    'google/gemma-3-4b-it',
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    'nvidia/cosmos-reason2-8b',
    'nvidia/llama-3.1-nemoguard-8b-topic-control',
    'nvidia/llama-3.1-nemotron-safety-guard-8b-v3',
    'nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1',
    'nvidia/llama-3.2-nv-embedqa-1b-v1',
    'nvidia/nemotron-3.5-embed-1b',
    'nvidia/nemotron-3.5-embed-8b',
    'nvidia/nv-embedqa-mistral-7b-v2',
    'nvidia/embed-qa-4',
    'nvidia/nvclip',
    'nvidia/riva-translate-4b-instruct-v2',
    'snowflake/arctic-embed-l',
    'fastino/gliner2-pii',
    'nvidia/ai-synthetic-video-detector',
    'nvidia/ising-calibration-1.5-31b',
];

// Role-specific ordered fallback pools (verified live on account — dead 404 & DEGRADED endpoints removed)
export const ROLE_FALLBACK_POOLS = {
    ROUTER: [
        'poolside/laguna-xs-2.1',
        'qwen/qwen4-35b-a3b',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
        'thinkingmachines/inkling-2-mini',
    ],
    DESKTOP: [
        'poolside/laguna-xs-2.1',
        'thinkingmachines/inkling-2-mini',
        'qwen/qwen4-35b-a3b',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
    ],
    REACTIVE: [
        'nvidia/nemotron-3.5-lightning-30b-a3b',
        'poolside/laguna-xs-2.1',
        'qwen/qwen4-35b-a3b',
        'thinkingmachines/inkling-2-mini',
    ],
    COMPLEX: [
        'qwen/qwen4-35b-a3b',
        'poolside/laguna-xs-2.1',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
        'thinkingmachines/inkling-2-mini',
    ],
    AGENT: [
        'qwen/qwen4-35b-a3b',
        'poolside/laguna-xs-2.1',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
        'thinkingmachines/inkling-2-mini',
    ],
    VERIFY: [
        'qwen/qwen4-35b-a3b',
        'poolside/laguna-xs-2.1',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
        'thinkingmachines/inkling-2-mini',
    ],
    VISION_FALLBACK: [
        'poolside/laguna-xs-2.1',
        'qwen/qwen4-35b-a3b',
        'nvidia/nemotron-3.5-lightning-30b-a3b',
        'thinkingmachines/inkling-2-mini',
    ],
};

// Keep ModelScoreManager baseScores synced with active pools on module load
modelScoreManager.syncRolePools(ROLE_FALLBACK_POOLS);

export function getNvidiaApiKey(workspaceDir = process.cwd()) {
    if (process.env.NVIDIA_API_KEY) return process.env.NVIDIA_API_KEY;
    if (process.env.image && process.env.image.startsWith('nvapi-')) return process.env.image;
    try {
        const __dirname = path.dirname(fileURLToPath(import.meta.url));
        const SERVER_DIR = path.join(__dirname, '..', '..');
        const envPaths = [
            path.join(workspaceDir, '.env'),
            path.join(process.cwd(), '.env'),
            path.join(SERVER_DIR, '.env')
        ];
        for (const envPath of envPaths) {
            if (fs.existsSync(envPath)) {
                const envContent = fs.readFileSync(envPath, 'utf-8');
                const nvMatch = envContent.match(/NVIDIA_API_KEY\s*=\s*["']?(nvapi-[^"'\s]+)["']?/);
                if (nvMatch) return nvMatch[1];
                const imgMatch = envContent.match(/image\s*=\s*["']?(nvapi-[^"'\s]+)["']?/);
                if (imgMatch) return imgMatch[1];
            }
        }
    } catch {}
    return null;
}

let _ollamaCache = { models: [], checkedAt: 0 };
const OLLAMA_CACHE_TTL_MS = 30_000;
let cachedInstalledModels = null;
let lastCheckTime = 0;
let modelCatalogStatus = {
    provider: 'unknown',
    source: 'unknown',
    checkedAt: null,
    error: null,
};

export async function getLocalOllamaModels({ force = false } = {}) {
    const now = Date.now();
    if (!force && _ollamaCache.checkedAt > 0 && (now - _ollamaCache.checkedAt < OLLAMA_CACHE_TTL_MS)) {
        return _ollamaCache.models;
    }
    try {
        const ollamaEndpoint = getEnvOrFile('ARIA_OLLAMA_URL') || OLLAMA_URL;
        const tagsUrl = ollamaEndpoint.replace(/\/chat\/?$/, '/tags');
        const res = await fetch(tagsUrl, { method: 'GET', signal: AbortSignal.timeout(700) });
        if (!res.ok) {
            _ollamaCache = { models: [], checkedAt: now };
            return [];
        }
        const data = await res.json();
        const models = (data.models || []).map(m => ({
            name: m.name,
            size: m.size,
            format: m.details?.format || 'gguf',
            provider: 'ollama',
            parameterSize: m.details?.parameter_size || 'N/A',
            quantizationLevel: m.details?.quantization_level || 'N/A',
            supportsChat: true,
        }));
        _ollamaCache = { models, checkedAt: now };
        return models;
    } catch {
        _ollamaCache = { models: [], checkedAt: now };
        return [];
    }
}

export async function getInstalledModels() {
    const cloud = getCloudProviderConfig();
    if (cloud.apiKey && cloud.baseUrl) {
        try {
            const res = await fetch(`${cloud.baseUrl}/models`, {
                method: 'GET',
                headers: { Authorization: `Bearer ${cloud.apiKey}` },
                signal: AbortSignal.timeout(8_000),
            });
            if (!res.ok) {
                throw new Error(`${cloud.provider.toUpperCase()} model catalog returned HTTP ${res.status}`);
            }
            const data = await res.json();
            const rawList = Array.isArray(data?.data) ? data.data : (Array.isArray(data?.models) ? data.models : []);
            const models = cloud.provider === 'nvidia'
                ? createNvidiaModelEntries(data)
                : rawList
                    .map(m => ({
                        name: typeof m === 'string' ? m : (m?.id || m?.name),
                        provider: cloud.provider,
                        supportsChat: true,
                    }))
                    .filter(m => m.name);

            if (models.length === 0) {
                throw new Error('Model catalog response contained no model IDs');
            }
            modelCatalogStatus = {
                provider: cloud.provider,
                source: 'api',
                checkedAt: new Date().toISOString(),
                error: null,
            };
            return models;
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            Logger.warn(`[Model Catalog] Could not refresh ${cloud.provider} models: ${detail}`);
            const cachedCloudModels = cachedInstalledModels?.filter(model => model.provider === cloud.provider) || [];
            modelCatalogStatus = {
                provider: cloud.provider,
                source: cachedCloudModels.length > 0 ? 'stale' : 'bundled',
                checkedAt: new Date().toISOString(),
                error: detail,
            };
            if (cachedCloudModels.length > 0) return cachedCloudModels;
            if (cloud.provider === 'nvidia') return createNvidiaModelEntries(NVIDIA_FALLBACK_CATALOG, 'bundled');
        }
    }

    const models = await getLocalOllamaModels();
    modelCatalogStatus = {
        provider: 'ollama',
        source: models.length > 0 ? 'local' : 'unavailable',
        checkedAt: new Date().toISOString(),
        error: models.length > 0 ? null : 'No cloud API key or local Ollama models are available.',
    };
    return models;
}

export async function refreshInstalledModels({ force = false } = {}) {
    const now = Date.now();
    if (!force && cachedInstalledModels && (now - lastCheckTime < NVIDIA_MODEL_CACHE_TTL_MS)) {
        return cachedInstalledModels;
    }
    const list = await getInstalledModels();
    cachedInstalledModels = list;
    lastCheckTime = now;
    if (modelCatalogStatus.provider === 'nvidia' &&
        (modelCatalogStatus.source === 'api' || modelCatalogStatus.source === 'stale')) {
        const chatModels = list
            .filter(model => model.provider === 'nvidia' && model.supportsChat)
            .map(model => model.name);
        const rolePools = Object.fromEntries(
            Object.entries(ROLE_FALLBACK_POOLS).map(([role, pool]) => [
                role,
                [...new Set([...pool, ...chatModels])],
            ])
        );
        modelScoreManager.syncRolePools(rolePools);
    }
    return list;
}

export function getModelCatalogStatus() {
    return { ...modelCatalogStatus };
}

function pickBestInstalledMatch(requestedModel, installed) {
    if (!installed || installed.length === 0) return requestedModel;
    if (installed.includes(requestedModel)) return requestedModel;

    const cleanName = String(requestedModel).split(':')[0];
    const matchWithoutTag = installed.find(m => m.split(':')[0] === cleanName);
    if (matchWithoutTag) return matchWithoutTag;

    const low = String(requestedModel).toLowerCase();
    if (low.includes('coder') || low.includes('qwen') || low.includes('starcoder')) {
        const fallback = installed.find(m => /coder|qwen|starcoder|llama3/i.test(m));
        if (fallback) return fallback;
    } else if (low.includes('1b') || low.includes('router') || low.includes('3.2') || low.includes('laguna')) {
        const fallback = installed.find(m => /1b|3b|8b|llama3\.2|llama3/i.test(m));
        if (fallback) return fallback;
    }

    return installed[0];
}

export async function resolveModelFallback(requestedModel) {
    try {
        const installedList = await refreshInstalledModels();
        if (!installedList || installedList.length === 0) {
            return requestedModel;
        }
        const installed = installedList.map(m => typeof m === 'string' ? m : m.name);
        return pickBestInstalledMatch(requestedModel, installed);
    } catch {
        return requestedModel;
    }
}

// ── JSON Extractor ──────────────────────────────────────────────────────────
export function extractJson(text) {
    if (!text) return null;
    // Strip Qwen3/think blocks
    let cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    try { return JSON.parse(cleaned); } catch {}
    const stripped = cleaned.replace(/```json\s*/gi, '').replace(/```\s*/gi, '').trim();
    try { return JSON.parse(stripped); } catch {}
    // Brace scan
    let depth = 0, start = -1, inStr = false, esc = false;
    for (let i = 0; i < cleaned.length; i++) {
        const c = cleaned[i];
        if (inStr)  { esc = !esc && c === '\\'; if (!esc && c === '"') inStr = false; }
        else if (c === '"') inStr = true;
        else if (c === '{') { if (start === -1) start = i; depth++; }
        else if (c === '}' && start !== -1) {
            depth--;
            if (depth === 0) {
                try { return JSON.parse(cleaned.slice(start, i + 1)); }
                catch { start = -1; }
            }
        }
    }
    return null;
}

// ── Shared Abort + Stream Helpers ───────────────────────────────────────────
function createLinkedAbortController(signal, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let onAbort = null;
    if (signal) {
        if (signal.aborted) {
            controller.abort();
        } else {
            onAbort = () => controller.abort();
            signal.addEventListener('abort', onAbort, { once: true });
        }
    }
    const cleanup = () => {
        clearTimeout(timer);
        if (signal && onAbort) {
            signal.removeEventListener('abort', onAbort);
        }
    };
    return { controller, cleanup };
}

function emitToken(token, onToken) {
    if (!token) return;
    if (onToken) onToken(token);
    else Logger.token(token);
    bus.emit(AGENT_EVENTS.STREAM_TOKEN, { token });
}

function emitChunkedStream(text, onToken, chunkSize = 20) {
    for (let i = 0; i < text.length; i += chunkSize) {
        const chunk = text.slice(i, i + chunkSize);
        if (onToken) onToken(chunk);
        bus.emit(AGENT_EVENTS.STREAM_TOKEN, { token: chunk });
    }
    bus.emit(AGENT_EVENTS.STREAM_DONE, { totalTokens: text.length });
}

export function isNetworkFailure(err) {
    const msg = String(err?.message || '');
    const code = String(err?.cause?.code || '');
    return msg === 'fetch failed'
        || /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|EHOSTUNREACH|ENETUNREACH|UND_ERR_/i.test(code)
        || /unable to connect|network is unreachable|name resolution|dns/i.test(msg);
}

function inferRoleFromModel(model) {
    for (const [role, m] of Object.entries(MODELS)) {
        if (m === model && ROLE_FALLBACK_POOLS[role]) return role;
    }
    return 'REACTIVE';
}

// ── Single-Provider Model Invokers ──────────────────────────────────────────
const jsonModeUnsupportedModels = new Set();

async function invokeNvidiaOnce(messages, apiKey, modelName, { stream = false, onToken = null, signal = null, timeoutMs = null, maxTokens = null, role = null, jsonFormat = false, baseUrl = null } = {}) {
    const NVIDIA_NIM_URL = `${(baseUrl || NVIDIA_BASE_URL).replace(/\/+$/, '')}/chat/completions`;
    const defaultTimeout = NVIDIA_REQUEST_TIMEOUT_MS;
    const effectiveTimeout = timeoutMs ?? defaultTimeout;
    const effectiveMaxTokens = maxTokens ?? (role === 'ROUTER' ? 1024 : 2048);
    const { controller, cleanup } = createLinkedAbortController(signal, effectiveTimeout);
    const useJsonObject = Boolean(jsonFormat && !stream && !jsonModeUnsupportedModels.has(modelName));

    try {
        const body = {
            model: modelName,
            messages,
            temperature: role === 'ROUTER' ? 0.0 : (stream ? 0.5 : 0.4),
            top_p: 0.95,
            max_tokens: effectiveMaxTokens,
            stream,
        };
        if (useJsonObject) {
            body.response_format = { type: 'json_object' };
        }

        const res = await fetch(NVIDIA_NIM_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                'Accept': stream ? 'text/event-stream' : 'application/json',
            },
            body: JSON.stringify(body),
            signal: controller.signal,
        });

        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            if (useJsonObject && res.status === 400 && /response_format|json_object|unsupported|invalid/i.test(errText)) {
                jsonModeUnsupportedModels.add(modelName);
                cleanup();
                return invokeNvidiaOnce(messages, apiKey, modelName, { stream, onToken, signal, timeoutMs, maxTokens, role, jsonFormat: false });
            }
            return { text: null, networkDown: false, error: `HTTP ${res.status}: ${errText.slice(0, 120)}` };
        }

        if (!stream) {
            const data = await res.json();
            const msg = data.choices?.[0]?.message;
            const content = msg?.content || msg?.reasoning_content || '';
            return content
                ? { text: content, networkDown: false, error: null }
                : { text: null, networkDown: false, error: 'Empty response' };
        }

        if (!res.body) {
            return { text: null, networkDown: false, error: 'Missing stream body' };
        }

        let fullText = '';
        const decoder = new TextDecoder();
        let buf = '';

        for await (const chunk of res.body) {
            buf += decoder.decode(chunk, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('data:')) continue;
                const payloadStr = trimmed.slice(5).trim();
                if (payloadStr === '[DONE]') break;
                try {
                    const data = JSON.parse(payloadStr);
                    const token = data.choices?.[0]?.delta?.content || '';
                    if (token) {
                        fullText += token;
                        emitToken(token, onToken);
                    }
                } catch { /* skip malformed SSE line */ }
            }
        }

        if (fullText) {
            bus.emit(AGENT_EVENTS.STREAM_DONE, { totalTokens: fullText.length });
            return { text: fullText, networkDown: false, error: null };
        }
        return { text: null, networkDown: false, error: 'Empty stream response' };
    } catch (err) {
        if (signal?.aborted) return { text: null, networkDown: false, aborted: true, error: 'Aborted' };
        if (err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''))) {
            return { text: null, networkDown: false, error: `NVIDIA NIM request timed out after ${effectiveTimeout}ms` };
        }
        return { text: null, networkDown: isNetworkFailure(err), error: err.message };
    } finally {
        cleanup();
    }
}

async function invokeOllamaOnce(messages, modelName, { jsonFormat = false, stream = false, onToken = null, signal = null, timeoutMs = null } = {}) {
    const effectiveTimeout = timeoutMs ?? (stream ? 180_000 : 120_000);
    const { controller, cleanup } = createLinkedAbortController(signal, effectiveTimeout);
    const payload = { model: modelName, messages, stream };
    if (jsonFormat && !stream) payload.format = 'json';

    try {
    const res = await fetch(getEnvOrFile('ARIA_OLLAMA_URL') || OLLAMA_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: controller.signal,
        });

        if (!res.ok) {
            return { text: null, networkDown: false, error: `Ollama HTTP ${res.status}: ${res.statusText}` };
        }

        if (!stream) {
            const data = await res.json();
            const content = data.message?.content ?? null;
            return content
                ? { text: content, networkDown: false, error: null }
                : { text: null, networkDown: false, error: 'Empty response' };
        }

        let fullText = '';
        const decoder = new TextDecoder();
        let buf = '';

        for await (const chunk of res.body) {
            buf += decoder.decode(chunk, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();

            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) continue;
                try {
                    const data = JSON.parse(trimmed);
                    const token = data.message?.content || '';
                    if (token) {
                        fullText += token;
                        emitToken(token, onToken);
                    }
                    if (data.done) {
                        bus.emit(AGENT_EVENTS.STREAM_DONE, { totalTokens: fullText.length });
                    }
                } catch { /* skip malformed JSON line */ }
            }
        }

        if (buf.trim()) {
            try {
                const data = JSON.parse(buf.trim());
                const token = data.message?.content || '';
                if (token) {
                    fullText += token;
                    emitToken(token, onToken);
                }
            } catch {}
        }

        return fullText
            ? { text: fullText, networkDown: false, error: null }
            : { text: null, networkDown: false, error: 'Empty stream response' };
    } catch (err) {
        if (signal?.aborted) return { text: null, networkDown: false, aborted: true, error: 'Aborted' };
        if (err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''))) {
            return { text: null, networkDown: false, error: `Ollama request timed out after ${effectiveTimeout}ms` };
        }
        const cause = err.cause ? ` | ${err.cause.code ?? err.cause.message ?? err.cause}` : '';
        return { text: null, networkDown: isNetworkFailure(err), error: `${err.message}${cause}` };
    } finally {
        cleanup();
    }
}

// ── Fallback Chain Builder & Unified Executor ───────────────────────────────
/**
 * Builds an ordered, deduplicated list of { provider, model } candidates
 * starting from the requested model, followed by role/custom cloud fallbacks
 * and local Ollama fallbacks.
 */
export function buildFallbackCandidates({
    model = MODELS.REACTIVE,
    role = null,
    fallbackModels = [],
    nvKey = null,
    localOllamaNames = [],
    preferModel = false,
} = {}) {
    const candidates = [];
    const seen = new Set();
    const push = (provider, m) => {
        if (!m) return;
        const key = `${provider}:${m}`;
        if (seen.has(key)) return;
        seen.add(key);
        candidates.push({ provider, model: m, tierIndex: candidates.length });
    };

    const resolvedRole = role || inferRoleFromModel(model);
    const rolePool = ROLE_FALLBACK_POOLS[resolvedRole] || ROLE_FALLBACK_POOLS.REACTIVE;
    const isLocalPrimary = !nvKey || String(model).includes(':');

    if (isLocalPrimary) {
        const localPrimary = localOllamaNames.length > 0
            ? pickBestInstalledMatch(model, localOllamaNames)
            : model;
        push('ollama', localPrimary);
        for (const fb of fallbackModels) {
            if (String(fb).includes(':')) push('ollama', fb);
        }
        for (const localName of localOllamaNames) {
            push('ollama', localName);
        }
        if (nvKey) {
            if (!String(model).includes(':')) push('nvidia', model);
            for (const fb of fallbackModels) {
                if (!String(fb).includes(':')) push('nvidia', fb);
            }
            if (process.env.NVIDIA_CHAT_MODEL) push('nvidia', process.env.NVIDIA_CHAT_MODEL);
            for (const m of rolePool) push('nvidia', m);
        }
    } else {
        push('nvidia', model);
        for (const fb of fallbackModels) {
            if (!String(fb).includes(':')) push('nvidia', fb);
        }
        if (process.env.NVIDIA_CHAT_MODEL) push('nvidia', process.env.NVIDIA_CHAT_MODEL);
        for (const m of rolePool) push('nvidia', m);

        // Local Ollama fallback if cloud models fail or network is down
        for (const fb of fallbackModels) {
            if (String(fb).includes(':')) push('ollama', fb);
        }
        if (localOllamaNames.length > 0) {
            push('ollama', pickBestInstalledMatch(model, localOllamaNames));
            for (const localName of localOllamaNames) {
                push('ollama', localName);
            }
        }
    }

    const primaryProv = isLocalPrimary ? 'ollama' : 'nvidia';
    const ranked = modelScoreManager.rankCandidates(
        candidates,
        resolvedRole,
        primaryProv,
        preferModel ? model : null
    );
    return limitCandidatesByProvider(ranked, { nvidia: MAX_NVIDIA_CANDIDATES });
}

/**
 * Executes a model call with automatic multi-model and cross-provider fallback.
 * Supports both streaming and non-streaming modes, optional JSON validation,
 * abort signals, and per-provider network-down short-circuiting.
 *
 * @param {Array<{role: string, content: string}>} messages
 * @param {Object} [options]
 * @param {string} [options.model] - Primary model name (defaults to MODELS.REACTIVE)
 * @param {string} [options.role] - Role key ('ROUTER' | 'REACTIVE' | 'COMPLEX' | 'VERIFY')
 * @param {string[]} [options.fallbackModels] - Extra fallback model names
 * @param {boolean} [options.preferModel=false] - Prefer the requested model unless it is cooling down
 * @param {boolean} [options.jsonFormat=false] - Request JSON output format
 * @param {boolean} [options.validateJson=false] - Retry next fallback if extractJson() returns null
 * @param {boolean} [options.stream=false] - Stream tokens via onToken and EventBus
 * @param {Function|null} [options.onToken=null] - Token callback for streaming
 * @param {AbortSignal|null} [options.signal=null] - Abort signal
 * @param {number|null} [options.timeoutMs=null] - Per-attempt timeout in ms
 * @param {Function|null} [options.onFallback=null] - Callback on fallback transition
 * @returns {Promise<{text: string|null, model: string|null, provider: string|null, fallbackUsed: boolean, attempts: Array}>}
 */
export async function executeModelWithFallback(messages, options = {}) {
    const {
        model = MODELS.REACTIVE,
        role = null,
        fallbackModels = [],
        preferModel = false,
        jsonFormat = false,
        validateJson = false,
        stream = false,
        onToken = null,
        signal = null,
        timeoutMs = null,
        maxTokens = null,
        onFallback = null,
    } = options;

    if (signal?.aborted) {
        return { text: null, model: null, provider: null, fallbackUsed: false, attempts: [] };
    }

    const resolvedRole = role || inferRoleFromModel(model);
    const cloudCfg = getCloudProviderConfig();
    const nvKey = cloudCfg.apiKey || getNvidiaApiKey();
    const localOllamaList = await getLocalOllamaModels();
    const localOllamaNames = localOllamaList.map(m => m.name);

    const candidates = buildFallbackCandidates({
        model,
        role: resolvedRole,
        fallbackModels,
        preferModel,
        nvKey,
        localOllamaNames,
    });

    const attempts = [];
    const unreachableProviders = new Set();

    // Fast hedged race for ROUTER: if candidate #0 takes >2.2s, race candidate #1 in parallel
    if (resolvedRole === 'ROUTER' && !stream && candidates.length >= 2) {
        const invokeCandidate = async (candidate, raceSignal) => {
            const t0 = Date.now();
            let res;
            if (candidate.provider === 'nvidia') {
                res = await invokeNvidiaOnce(messages, nvKey, candidate.model, {
                    stream: false,
                    signal: raceSignal,
                    timeoutMs,
                    maxTokens,
                    role: resolvedRole,
                    jsonFormat,
                    baseUrl: cloudCfg.baseUrl,
                });
            } else {
                res = await invokeOllamaOnce(messages, candidate.model, {
                    jsonFormat,
                    stream: false,
                    signal: raceSignal,
                    timeoutMs,
                });
            }
            if (res.text && jsonFormat && validateJson && !extractJson(res.text)) {
                res = { text: null, networkDown: false, error: 'Invalid JSON output' };
            }
            return { candidate, res, latencyMs: Date.now() - t0 };
        };

        const c0 = candidates[0];
        const c1 = candidates[1];
        const ac0 = new AbortController();
        const ac1 = new AbortController();
        const onParentAbort = () => { ac0.abort(); ac1.abort(); };
        if (signal) signal.addEventListener('abort', onParentAbort, { once: true });

        try {
            const p0 = invokeCandidate(c0, ac0.signal);
            const winner = await new Promise((resolve) => {
                let p1Started = false;
                let doneCount = 0;
                const finishWin = (out) => {
                    if (out.res.text) {
                        resolve(out);
                    } else {
                        doneCount++;
                        attempts.push({
                            provider: out.candidate.provider,
                            model: out.candidate.model,
                            success: false,
                            latencyMs: out.latencyMs,
                            error: out.res.error,
                        });
                        modelScoreManager.recordFailure(
                            out.candidate.provider, resolvedRole, out.candidate.model,
                            out.res.error, { aborted: out.res.aborted, networkDown: out.res.networkDown },
                            out.candidate.tierIndex ?? 0
                        );
                        if (out.res.networkDown) unreachableProviders.add(out.candidate.provider);
                        if (!p1Started && !signal?.aborted) {
                            clearTimeout(hedgeTimer);
                            p1Started = true;
                            invokeCandidate(c1, ac1.signal).then(finishWin);
                        } else if (doneCount >= 2 || signal?.aborted) {
                            resolve(null);
                        }
                    }
                };

                const hedgeTimer = setTimeout(() => {
                    if (!p1Started && !signal?.aborted) {
                        p1Started = true;
                        invokeCandidate(c1, ac1.signal).then(finishWin);
                    }
                }, 2200);

                p0.then((out) => {
                    clearTimeout(hedgeTimer);
                    finishWin(out);
                });
            });

            if (winner?.res?.text) {
                ac0.abort();
                ac1.abort();
                modelScoreManager.recordSuccess(
                    winner.candidate.provider, resolvedRole, winner.candidate.model,
                    winner.latencyMs, winner.candidate.tierIndex ?? 0
                );
                return {
                    text: winner.res.text,
                    model: winner.candidate.model,
                    provider: winner.candidate.provider,
                    fallbackUsed: winner.candidate.model !== model,
                    attempts,
                };
            }
        } finally {
            if (signal) signal.removeEventListener('abort', onParentAbort);
        }
        // Both hedged candidates failed; skip them in sequential fallback loop below
        candidates.splice(0, 2);
    }

    for (let i = 0; i < candidates.length; i++) {
        if (signal?.aborted) break;

        const candidate = candidates[i];
        if (unreachableProviders.has(candidate.provider)) {
            continue;
        }

        const attemptStart = Date.now();
        let res;
        if (candidate.provider === 'nvidia') {
            res = await invokeNvidiaOnce(messages, nvKey, candidate.model, {
                stream,
                onToken,
                signal,
                timeoutMs,
                maxTokens,
                role: resolvedRole,
                jsonFormat,
                baseUrl: cloudCfg.baseUrl,
            });
            // If SSE streaming failed with no output, try non-streaming on the same cloud model
            if (stream && !res.text && !res.aborted && !res.networkDown &&
                !/\btimeout\b/i.test(String(res.error || ''))) {
                const textRes = await invokeNvidiaOnce(messages, nvKey, candidate.model, {
                    stream: false,
                    signal,
                    timeoutMs,
                    maxTokens,
                    role: resolvedRole,
                    baseUrl: cloudCfg.baseUrl,
                });
                if (textRes.text) {
                    emitChunkedStream(textRes.text, onToken);
                    res = textRes;
                }
            }
        } else {
            res = await invokeOllamaOnce(messages, candidate.model, {
                jsonFormat,
                stream,
                onToken,
                signal,
                timeoutMs,
            });
        }

        const latencyMs = Date.now() - attemptStart;
        if (res.aborted) break;

        if (res.text && jsonFormat && validateJson && !extractJson(res.text)) {
            res = { text: null, networkDown: false, error: 'Invalid JSON output' };
        }

        attempts.push({
            provider: candidate.provider,
            model: candidate.model,
            success: Boolean(res.text),
            latencyMs,
            error: res.error,
        });

        const origTierIndex = candidate.tierIndex ?? i;

        if (res.text) {
            modelScoreManager.recordSuccess(candidate.provider, resolvedRole, candidate.model, latencyMs, origTierIndex);
            const fallbackUsed = i > 0 || candidate.model !== model;
            return {
                text: res.text,
                model: candidate.model,
                provider: candidate.provider,
                fallbackUsed,
                attempts,
            };
        }

        modelScoreManager.recordFailure(
            candidate.provider,
            resolvedRole,
            candidate.model,
            res.error,
            { aborted: res.aborted, networkDown: res.networkDown },
            origTierIndex
        );

        if (res.networkDown) {
            unreachableProviders.add(candidate.provider);
        }

        const nextCandidate = candidates.slice(i + 1).find(c => !unreachableProviders.has(c.provider));
        if (nextCandidate) {
            Logger.warn(
                `[Model Fallback] ${candidate.model} (${candidate.provider}) failed (${res.error}) → trying ${nextCandidate.model} (${nextCandidate.provider})`
            );
            if (onFallback) {
                onFallback({
                    fromModel: candidate.model,
                    fromProvider: candidate.provider,
                    toModel: nextCandidate.model,
                    toProvider: nextCandidate.provider,
                    reason: res.error,
                });
            }
        } else {
            Logger.error(`[Model Fallback] All candidates exhausted. Last error [${candidate.model}]: ${res.error}`);
        }
    }

    return { text: null, model: null, provider: null, fallbackUsed: attempts.length > 1, attempts };
}

// ── Non-streaming & Streaming calls (backed by executeModelWithFallback) ────
export async function callOllama(messages, model = MODELS.REACTIVE, jsonFormat = false, signal = null, options = {}) {
    const { text } = await executeModelWithFallback(messages, {
        model,
        jsonFormat,
        stream: false,
        signal,
        ...options,
    });
    return text;
}

export async function callOllamaStream(messages, model = MODELS.REACTIVE, onToken = null, signal = null, options = {}) {
    const { text } = await executeModelWithFallback(messages, {
        model,
        stream: true,
        onToken,
        signal,
        ...options,
    });
    return text;
}

// ── Convenience model wrappers ──────────────────────────────────────────────
export const routerModel   = (msgs, json = true, signal = null) => callOllama(msgs, MODELS.ROUTER,   json, signal, { role: 'ROUTER', validateJson: json, maxTokens: json ? 512 : 1024, timeoutMs: 5_500 });
export const reactModel    = (msgs, signal = null)              => callOllamaStream(msgs, MODELS.REACTIVE, null, signal, { role: 'REACTIVE' });
export const complexModel  = (msgs, json = true, signal = null) => callOllama(msgs, MODELS.COMPLEX,  json, signal, { role: 'COMPLEX' });
export const verifyModel   = (msgs, signal = null)              => callOllama(msgs, MODELS.VERIFY,   false, signal, { role: 'VERIFY' });

// ── NVIDIA NIM Text Generation (tries requested model first, then verified fast pool) ─
export async function callNvidiaText(messages, nvidiaApiKey = null, signal = null, preferredModel = null) {
    const cloudCfg = getCloudProviderConfig();
    const key = nvidiaApiKey || cloudCfg.apiKey || getNvidiaApiKey();
    if (!key) return null;

    const basePool = [
        process.env.NVIDIA_CHAT_MODEL,
        ...ROLE_FALLBACK_POOLS.COMPLEX,
    ].filter(Boolean);

    const rawModels = [...new Set([
        ...(preferredModel && !String(preferredModel).includes(':') ? [preferredModel] : []),
        ...basePool,
    ])];
    const modelsToTry = limitCandidatesByProvider(
        modelScoreManager.rankCandidates(
            rawModels.map(m => ({ provider: 'nvidia', model: m })),
            'COMPLEX',
            'nvidia'
        ),
        { nvidia: MAX_NVIDIA_CANDIDATES }
    ).map(candidate => candidate.model);

    for (let i = 0; i < modelsToTry.length; i++) {
        const modelName = modelsToTry[i];
        if (signal?.aborted) return null;
        const start = Date.now();
        const res = await invokeNvidiaOnce(messages, key, modelName, { stream: false, signal, baseUrl: cloudCfg.baseUrl });
        if (res.text) {
            modelScoreManager.recordSuccess('nvidia', 'COMPLEX', modelName, Date.now() - start, i);
            return res.text;
        }
        modelScoreManager.recordFailure('nvidia', 'COMPLEX', modelName, res.error, { aborted: res.aborted, networkDown: res.networkDown }, i);
        if (res.error) Logger.warn(`NVIDIA NIM [${modelName}] failed: ${res.error}`);
        if (res.networkDown) break;
    }
    return null;
}

// ── NVIDIA NIM Real SSE Streaming ───────────────────────────────────────────
export async function callNvidiaStream(messages, nvidiaApiKey = null, preferredModel = null, onToken = null, signal = null) {
    const cloudCfg = getCloudProviderConfig();
    const key = nvidiaApiKey || cloudCfg.apiKey || getNvidiaApiKey();
    if (!key) return null;

    const basePool = [
        process.env.NVIDIA_CHAT_MODEL,
        ...ROLE_FALLBACK_POOLS.REACTIVE,
    ].filter(Boolean);

    const rawModels = [...new Set([
        ...(preferredModel && !String(preferredModel).includes(':') ? [preferredModel] : []),
        ...basePool,
    ])];
    const modelsToTry = limitCandidatesByProvider(
        modelScoreManager.rankCandidates(
            rawModels.map(m => ({ provider: 'nvidia', model: m })),
            'REACTIVE',
            'nvidia'
        ),
        { nvidia: MAX_NVIDIA_CANDIDATES }
    ).map(candidate => candidate.model);

    for (let i = 0; i < modelsToTry.length; i++) {
        const modelName = modelsToTry[i];
        if (signal?.aborted) return null;
        const start = Date.now();
        const res = await invokeNvidiaOnce(messages, key, modelName, { stream: true, onToken, signal, baseUrl: cloudCfg.baseUrl });
        if (res.text) {
            modelScoreManager.recordSuccess('nvidia', 'REACTIVE', modelName, Date.now() - start, i);
            return res.text;
        }
        modelScoreManager.recordFailure('nvidia', 'REACTIVE', modelName, res.error, { aborted: res.aborted, networkDown: res.networkDown }, i);
        if (res.error) Logger.warn(`NVIDIA NIM Stream [${modelName}] failed: ${res.error}`);
        if (res.networkDown) break;
    }
    return null;
}


// ── Native Tool-Calling Step Executor (for AgentLoop) ───────────────────────
const toolsUnsupportedModels = new Set();

function parseFallbackJsonToolResponse(text = '') {
    const obj = extractJson(text);
    if (!obj || typeof obj !== 'object') return null;
    const rawCalls = Array.isArray(obj.tool_calls) ? obj.tool_calls : [];
    const toolCalls = rawCalls
        .filter((c) => c && (c.name || c.tool))
        .map((c, idx) => ({
            id: c.id || `json_call_${idx + 1}`,
            name: String(c.name || c.tool),
            arguments: c.arguments || c.args || c.params || {},
        }));
    const finalAnswer = typeof obj.final_answer === 'string' && obj.final_answer.trim()
        ? obj.final_answer.trim()
        : (typeof obj.answer === 'string' && obj.answer.trim() ? obj.answer.trim() : '');
    if (toolCalls.length === 0 && !finalAnswer) return null;
    return {
        content: finalAnswer,
        toolCalls,
        aborted: false,
    };
}

function buildFallbackToolMessages(messages = [], toolCatalog = '') {
    const serialized = messages.map((m) => {
        if (m.role === 'tool') {
            return { role: 'user', content: `[TOOL_RESULT name="${m.name || 'tool'}"]: ${m.content}` };
        }
        if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
            return { role: 'assistant', content: JSON.stringify({ tool_calls: m.tool_calls.map((c) => ({ name: c.function?.name, arguments: c.function?.arguments })) }) };
        }
        return { role: m.role, content: m.content || '' };
    });

    const schemaNote = `\n\nJSON TOOL CALLING PROTOCOL (Output ONLY valid JSON, no markdown):\n`
        + `To call tools: { "tool_calls": [{ "name": "<tool_name>", "arguments": { ... } }], "final_answer": null }\n`
        + `When finished: { "tool_calls": [], "final_answer": "<your final answer>" }\n`
        + (toolCatalog ? `\nTools:\n${toolCatalog}` : '');

    if (serialized.length && serialized[0].role === 'system') {
        serialized[0] = { role: 'system', content: serialized[0].content + schemaNote };
    } else {
        serialized.unshift({ role: 'system', content: schemaNote });
    }
    return serialized;
}

/**
 * Calls the active cloud/local LLM with native OpenAI-style `tools`, automatically
 * falling back to strict JSON tool-call parsing when a model rejects native `tools`.
 */
export async function callAgentStepWithTools(messages, tools = [], { signal = null, timeoutMs = 20_000, toolCatalog = '' } = {}) {
    if (signal?.aborted) return { content: '', toolCalls: [], aborted: true };

    const cloudCfg = getCloudProviderConfig();
    const nvKey = cloudCfg.apiKey || getNvidiaApiKey();
    const localOllamaList = await getLocalOllamaModels();
    const localOllamaNames = localOllamaList.map((m) => m.name);

    const candidates = buildFallbackCandidates({
        model: MODELS.COMPLEX,
        role: 'AGENT',
        nvKey,
        localOllamaNames,
    });

    for (let i = 0; i < candidates.length; i++) {
        if (signal?.aborted) return { content: '', toolCalls: [], aborted: true };
        const candidate = candidates[i];
        const modelKey = `${candidate.provider}:${candidate.model}`;
        const start = Date.now();

        if (candidate.provider === 'nvidia' && nvKey && !toolsUnsupportedModels.has(modelKey)) {
            const { controller, cleanup } = createLinkedAbortController(signal, timeoutMs);
            try {
                const endpoint = `${(cloudCfg.baseUrl || NVIDIA_BASE_URL).replace(/\/+$/, '')}/chat/completions`;
                const res = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${nvKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        model: candidate.model,
                        messages,
                        tools,
                        tool_choice: 'auto',
                        temperature: 0.1,
                        max_tokens: 1500,
                        stream: false,
                    }),
                    signal: controller.signal,
                });

                if (res.ok) {
                    const data = await res.json();
                    const msg = data.choices?.[0]?.message || {};
                    const rawCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
                    const toolCalls = rawCalls.map((tc, idx) => ({
                        id: tc.id || `call_${idx + 1}`,
                        name: tc.function?.name || '',
                        arguments: tc.function?.arguments || '{}',
                    })).filter((tc) => tc.name);

                    const content = String(msg.content || '').trim();
                    if (!content && toolCalls.length === 0) {
                        modelScoreManager.recordFailure('nvidia', 'AGENT', candidate.model, 'Empty tool-loop response', {}, candidate.tierIndex ?? i);
                        continue;
                    }
                    modelScoreManager.recordSuccess('nvidia', 'AGENT', candidate.model, Date.now() - start, candidate.tierIndex ?? i);
                    return {
                        content,
                        toolCalls,
                        aborted: false,
                    };
                }

                const errText = await res.text().catch(() => '');
                if (res.status === 400 && /tool|function|choice|unsupported/i.test(errText)) {
                    toolsUnsupportedModels.add(modelKey);
                } else {
                    modelScoreManager.recordFailure('nvidia', 'AGENT', candidate.model, `HTTP ${res.status}: ${errText.slice(0, 120)}`, {}, candidate.tierIndex ?? i);
                    continue;
                }
            } catch (err) {
                if (signal?.aborted) return { content: '', toolCalls: [], aborted: true };
                modelScoreManager.recordFailure('nvidia', 'AGENT', candidate.model, err.message, { networkDown: isNetworkFailure(err) }, candidate.tierIndex ?? i);
                continue;
            } finally {
                cleanup();
            }
        }

        // JSON-protocol fallback (for models rejecting native `tools`, or local Ollama fallback)
        const fbMessages = buildFallbackToolMessages(messages, toolCatalog);
        const fbRes = candidate.provider === 'nvidia' && nvKey
            ? await invokeNvidiaOnce(fbMessages, nvKey, candidate.model, {
                stream: false,
                signal,
                timeoutMs,
                maxTokens: 1200,
                role: 'AGENT',
                jsonFormat: true,
                baseUrl: cloudCfg.baseUrl,
            })
            : await invokeOllamaOnce(fbMessages, candidate.model, {
                jsonFormat: true,
                stream: false,
                signal,
                timeoutMs,
            });

        if (fbRes.aborted) return { content: '', toolCalls: [], aborted: true };
        if (fbRes.text) {
            const parsed = parseFallbackJsonToolResponse(fbRes.text);
            if (parsed) {
                modelScoreManager.recordSuccess(candidate.provider, 'AGENT', candidate.model, Date.now() - start, candidate.tierIndex ?? i);
                return parsed;
            }
            modelScoreManager.recordFailure(candidate.provider, 'AGENT', candidate.model, 'Invalid tool-call JSON output', {}, candidate.tierIndex ?? i);
        } else {
            modelScoreManager.recordFailure(candidate.provider, 'AGENT', candidate.model, fbRes.error || 'Empty response', { networkDown: fbRes.networkDown }, candidate.tierIndex ?? i);
        }
    }

    return null;
}

// ── Output Stage ────────────────────────────────────────────────────────────
export class OutputLayer {
    get name() { return 'OutputLayer'; }

    async process(ctx) {
        const rawOutput = ctx.finalOutput || (ctx.error ? `[Error]: ${ctx.error}` : 'Task completed.');
        const { displayText, spokenText: taggedSpeech, followUp } = extractDirectives(rawOutput);
        const output = displayText || rawOutput;
        const spokenText = String(ctx.spokenText || taggedSpeech || '').trim();
        ctx.finalOutput = output;
        ctx.spokenText = spokenText;
        ctx.followUp = ctx.followUp || followUp || null;

        Logger.nl();
        Logger.divider('─', 62);
        Logger.banner([
            `\x1b[1m\x1b[96m> Aria\x1b[0m`,
        ]);

        // The output was already streamed token-by-token during reactive mode.
        // For complex/terminal modes, display the final result now.
        if (ctx.routeDecision?.mode !== 'reactive' && output) {
            console.log(`\x1b[93m${output}\x1b[0m`);
        }

        Logger.nl();
        Logger.divider('─', 62);

        bus.emit(AGENT_EVENTS.OUTPUT_READY, {
            output,
            spokenText,
            followUp: ctx.followUp,
            triggerId: ctx.triggerId || null,
            autoChainDepth: Number(ctx.autoChainDepth || 0),
        });
    }
}

export default OutputLayer;
