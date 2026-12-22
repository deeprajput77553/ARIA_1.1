// server/src/vision/VisionService.js
// Understands screenshots using NVIDIA NIM Vision-Language Models (VLMs).
// Features:
//  - Safety-screening outage circuit breaker (avoids burning 15-45s on repeated 503 screening outages)
//  - Linked AbortSignal + per-attempt timeout
//  - Health-scored OCR-reasoning fallback via OutputLayer's executeModelWithFallback (role: VISION_FALLBACK)

import fs from 'fs';
import Logger from '../utils/Logger.js';
import { getNvidiaApiKey, extractJson, executeModelWithFallback, MODELS } from '../layers/OutputLayer.js';

const NVIDIA_CHAT_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';

const DEFAULT_VLM_MODELS = [
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    'qwen/qwen4-35b-a3b',
];

const SAFETY_OUTAGE_COOLDOWN_MS = 90_000;

function createLinkedSignal(parentSignal, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`timeout_${timeoutMs}`)), timeoutMs);
    let onAbort = null;
    if (parentSignal) {
        if (parentSignal.aborted) {
            controller.abort(parentSignal.reason);
        } else {
            onAbort = () => controller.abort(parentSignal.reason);
            parentSignal.addEventListener('abort', onAbort, { once: true });
        }
    }
    return {
        signal: controller.signal,
        cleanup: () => {
            clearTimeout(timer);
            if (parentSignal && onAbort) parentSignal.removeEventListener('abort', onAbort);
        },
    };
}

export class VisionService {
    constructor() {
        this.configuredModel = process.env.NVIDIA_VISION_MODEL || null;
        this._safetyOutageUntil = 0;
        this._lastOutageReason = null;
    }

    _getModelsToTry() {
        return this.configuredModel
            ? [this.configuredModel, ...DEFAULT_VLM_MODELS.filter(m => m !== this.configuredModel)]
            : DEFAULT_VLM_MODELS;
    }

    getCircuitStatus() {
        const now = Date.now();
        const remainingSec = this._safetyOutageUntil > now
            ? Math.ceil((this._safetyOutageUntil - now) / 1000)
            : 0;
        return {
            open: remainingSec > 0,
            cooldownRemainingSec: remainingSec,
            reason: remainingSec > 0 ? this._lastOutageReason : null,
        };
    }

    resetCircuit() {
        this._safetyOutageUntil = 0;
        this._lastOutageReason = null;
    }

    async analyzeScreenshot(captureRecord, { question = '', activeWindow = null, ocrText = '', workspaceDir = process.cwd(), signal = null } = {}) {
        const key = getNvidiaApiKey(workspaceDir);
        if (!key) {
            return {
                ok: false,
                provider: 'none',
                model: null,
                description: 'No NVIDIA_API_KEY found in server/.env.',
                detectedElements: [],
                errorsVisible: [],
                confidence: 0,
            };
        }

        if (signal?.aborted) {
            return {
                ok: false,
                provider: 'aborted',
                model: null,
                description: 'Vision analysis cancelled.',
                detectedElements: [],
                errorsVisible: [],
                confidence: 0,
            };
        }

        const imgPath = captureRecord?.vlmPath && fs.existsSync(captureRecord.vlmPath)
            ? captureRecord.vlmPath
            : captureRecord?.filePath;

        if (!imgPath || !fs.existsSync(imgPath)) {
            throw new Error('Screenshot file missing for VisionService.');
        }

        const b64 = fs.readFileSync(imgPath).toString('base64');
        const mime = imgPath.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
        const prompt = this._buildPrompt(question, activeWindow, ocrText);

        const vlmErrors = [];
        const circuit = this.getCircuitStatus();

        // 1. Try multimodal VLMs unless upstream safety-screening circuit breaker is open
        if (!circuit.open) {
            let screeningFailures = 0;
            for (const model of this._getModelsToTry()) {
                if (signal?.aborted) break;
                const t0 = Date.now();
                const linked = createLinkedSignal(signal, 8_000);
                try {
                    const res = await fetch(NVIDIA_CHAT_URL, {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${key}`,
                            'Content-Type': 'application/json',
                            Accept: 'application/json',
                        },
                        body: JSON.stringify({
                            model,
                            messages: [
                                {
                                    role: 'user',
                                    content: [
                                        { type: 'text', text: prompt },
                                        { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
                                    ],
                                },
                            ],
                            max_tokens: 768,
                            temperature: 0.2,
                            stream: false,
                        }),
                        signal: linked.signal,
                    });
                    linked.cleanup();

                    if (!res.ok) {
                        const txt = await res.text().catch(() => '');
                        vlmErrors.push(`${model}: HTTP ${res.status}`);
                        Logger.warn(`[VisionService] ${model} HTTP ${res.status}: ${txt.slice(0, 120)}`);
                        if (/content safety screening is temporarily unavailable|CONTENT_FILTERED/i.test(txt)) {
                            screeningFailures += 1;
                            // Fast-trip circuit breaker on upstream safety outage (no point hammering other VLMs)
                            if (screeningFailures >= 1) {
                                this._safetyOutageUntil = Date.now() + SAFETY_OUTAGE_COOLDOWN_MS;
                                this._lastOutageReason = 'NVIDIA VLM content safety screening unavailable';
                                Logger.warn(`[VisionService] Tripping VLM circuit breaker for ${SAFETY_OUTAGE_COOLDOWN_MS / 1000}s — using fast OCR reasoning fallback.`);
                                break;
                            }
                        }
                        continue;
                    }

                    const data = await res.json();
                    const msg = data.choices?.[0]?.message || {};
                    const raw = msg.content || msg.reasoning_content || '';
                    if (!raw) {
                        vlmErrors.push(`${model}: empty response`);
                        continue;
                    }

                    this.resetCircuit();
                    return this._formatResult(raw, {
                        provider: 'nvidia-vlm',
                        model,
                        mode: 'multimodal',
                        durationMs: Date.now() - t0,
                    });
                } catch (err) {
                    linked.cleanup();
                    if (signal?.aborted) break;
                    const errMsg = /timeout_/i.test(String(err?.message || '')) ? 'Request timed out after 8000ms' : err.message;
                    vlmErrors.push(`${model}: ${errMsg}`);
                    Logger.warn(`[VisionService] ${model} failed: ${errMsg}`);
                }
            }
        } else {
            vlmErrors.push(`VLM circuit open (${circuit.cooldownRemainingSec}s left: ${circuit.reason})`);
        }

        if (signal?.aborted) {
            return {
                ok: false,
                provider: 'aborted',
                model: null,
                mode: 'cancelled',
                description: 'Vision analysis cancelled.',
                detectedElements: [],
                errorsVisible: [],
                confidence: 0,
            };
        }

        // 2. Graceful health-scored fallback: reason over OCR text + active window via ModelScoreManager
        if (ocrText || activeWindow?.title) {
            const t0 = Date.now();
            const fallbackPrompt = `${prompt}\n\n[NOTE: Direct image VLM endpoints are temporarily unavailable (${vlmErrors[0] || 'outage'}). Analyze using the active window metadata and extracted OCR text below.]\nActive Window: ${activeWindow?.application || 'unknown'} — "${activeWindow?.title || ''}"\nExtracted OCR Text:\n${(ocrText || '').slice(0, 3500)}`;

            const fb = await executeModelWithFallback(
                [{ role: 'user', content: fallbackPrompt }],
                {
                    model: MODELS.ROUTER,
                    role: 'VISION_FALLBACK',
                    jsonFormat: true,
                    validateJson: false,
                    stream: false,
                    timeoutMs: 8_000,
                    maxTokens: 512,
                    signal,
                }
            );

            if (fb.text) {
                return this._formatResult(fb.text, {
                    provider: 'nvidia-ocr-reasoning-fallback',
                    model: fb.model,
                    mode: 'ocr-text-fallback',
                    durationMs: Date.now() - t0,
                    vlmCircuitOpen: this.getCircuitStatus().open,
                    vlmErrors,
                });
            }
        }

        return {
            ok: false,
            provider: 'nvidia-nim',
            model: null,
            mode: 'unavailable',
            description: `Vision models temporarily unavailable (${vlmErrors.join(' | ')}).`,
            detectedElements: [],
            errorsVisible: [],
            confidence: 0,
            vlmCircuitOpen: this.getCircuitStatus().open,
            vlmErrors,
        };
    }

    _buildPrompt(question, activeWindow, ocrText) {
        const winLine = activeWindow
            ? `Active window: ${activeWindow.application} — "${activeWindow.title}"`
            : 'Active window: unknown';
        const ocrHint = ocrText
            ? `\nVisible OCR excerpt (may help verify exact text):\n${ocrText.slice(0, 1000)}`
            : '';
        const q = question ? `\nUser question: ${question}` : '';

        return `You are ARIA's Visual Perception Engine analyzing a desktop screenshot.
${winLine}${ocrHint}${q}

Respond ONLY with valid JSON matching this schema:
{
  "description": "concise summary of what is visible on screen",
  "detectedElements": ["notable UI components, panels, buttons, dialogs, charts"],
  "errorsVisible": ["any visible error messages or warnings"],
  "suggestedAction": "brief helpful next step or answer to the user question",
  "confidence": 0.0
}`;
    }

    _formatResult(raw, meta) {
        const parsed = extractJson(raw);
        if (parsed && typeof parsed === 'object') {
            return {
                ok: true,
                ...meta,
                description: parsed.description || raw.slice(0, 500),
                detectedElements: Array.isArray(parsed.detectedElements) ? parsed.detectedElements : [],
                errorsVisible: Array.isArray(parsed.errorsVisible) ? parsed.errorsVisible : [],
                suggestedAction: parsed.suggestedAction || '',
                confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.75,
            };
        }
        return {
            ok: true,
            ...meta,
            description: raw.trim(),
            detectedElements: [],
            errorsVisible: [],
            suggestedAction: '',
            confidence: 0.7,
        };
    }
}

export default VisionService;
