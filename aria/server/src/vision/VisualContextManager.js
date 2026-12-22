// server/src/vision/VisualContextManager.js
// Central coordinator for TIER 5 — Visual Perception Engine.
// Combines WindowMonitor, ScreenCapture, VisionCache, VisionPermissions, OCRService, and VisionService
// into a clean, metadata-only visualContext object for AgentContext.

import Logger from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { VisionPermissions } from './VisionPermissions.js';
import { VisionCache } from './VisionCache.js';
import { WindowMonitor } from './WindowMonitor.js';
import { ScreenCapture } from './ScreenCapture.js';
import { OCRService } from './OCRService.js';
import { VisionService } from './VisionService.js';
import { toScreenOcrElements } from './VisionCoordinates.js';

export class VisualContextManager {
    constructor() {
        this.permissions = new VisionPermissions();
        this.cache = new VisionCache({ ttlMs: 30_000, maxEntries: 20 });
        this.windowMonitor = new WindowMonitor();
        this.screenCapture = new ScreenCapture({ maxHistory: 10 });
        this.ocrService = new OCRService();
        this.visionService = new VisionService();
        this._latestContext = null;
        this._lastWorkspaceDir = null;
    }

    getStatus() {
        return {
            ...this.permissions.getStatus(),
            cacheSize: this.cache.size(),
            latestWindow: this.windowMonitor.getLastWindow(),
            captureCount: this.screenCapture.getHistory().length,
            latestContext: this._latestContext,
            vlmCircuit: this.visionService.getCircuitStatus(),
        };
    }

    start(options = {}) {
        const status = this.permissions.enable(options);
        Logger.success('[Vision] Screen Awareness enabled by user.');
        bus.emit(AGENT_EVENTS.VISION_STARTED, status);
        return status;
    }

    stop({ deleteTemp = false } = {}) {
        const status = this.permissions.disable();
        if (deleteTemp) {
            this.screenCapture.clearTempFiles({ workspaceDir: this._lastWorkspaceDir || process.cwd() });
            this.cache.clear();
            this._latestContext = null;
        }
        Logger.info('[Vision] Screen Awareness disabled.');
        bus.emit(AGENT_EVENTS.VISION_STOPPED, status);
        return status;
    }

    async detectActiveWindow(options = {}) {
        const win = await this.windowMonitor.getActiveWindow(options);
        bus.emit(AGENT_EVENTS.VISION_WINDOW, { activeWindow: win });
        return win;
    }

    async captureOnly(workspaceDir, options = {}) {
        this._lastWorkspaceDir = workspaceDir;
        const gate = this.permissions.isAllowedToCapture({ ignoreEnabledFlag: !!options.explicit });
        if (!gate.allowed) {
            const err = new Error(gate.reason);
            bus.emit(AGENT_EVENTS.VISION_ERROR, { error: err.message });
            throw err;
        }

        const activeWindow = await this.windowMonitor.getActiveWindow({ forceRefresh: !!options.forceRefreshWindow });
        const sensitivity = this.permissions.checkWindowSensitive(activeWindow);
        if (sensitivity.sensitive) {
            const err = new Error(`Privacy block: ${sensitivity.reason}`);
            Logger.warn(`[Vision] ${err.message}`);
            bus.emit(AGENT_EVENTS.VISION_ERROR, { error: err.message, activeWindow });
            throw err;
        }

        const captureOpts = {
            ...options,
            persistCaptures: this.permissions.persistCaptures,
            maxCaptures: this.permissions.maxTempCaptures,
            activeWindowBounds: (
                options.activeWindowOnly
                || this.permissions.captureMode === 'active_window'
            ) && activeWindow?.bounds ? activeWindow.bounds : null,
        };
        if (this.permissions.captureMode === 'monitor' && activeWindow?.bounds) {
            try {
                const monitors = await this.screenCapture.listMonitors();
                const cx = activeWindow.bounds.x + activeWindow.bounds.width / 2;
                const cy = activeWindow.bounds.y + activeWindow.bounds.height / 2;
                const monitor = monitors.find(m =>
                    cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height
                );
                if (monitor) captureOpts.monitorIndex = monitor.index;
            } catch {}
        }
        const record = await this.screenCapture.capture(workspaceDir, captureOpts);
        const safeShot = this._stripPaths(record);
        bus.emit(AGENT_EVENTS.VISION_CAPTURED, { screenshot: safeShot, activeWindow });
        return { record, screenshot: safeShot, activeWindow };
    }

    async runOcrOnly(workspaceDir, options = {}) {
        const { record, screenshot, activeWindow } = await this.captureOnly(workspaceDir, options);
        const extra = options.preferCloud ? 'cloud' : 'local';
        const cacheKey = this.cache.makeKey('ocr', record.hash, extra);
        let ocr = this.cache.get(cacheKey) || this.cache.findSimilar('ocr', record.signature, extra);
        let cacheHit = !!ocr;

        if (!ocr) {
            ocr = await this.ocrService.extractText(record, {
                preferCloud: !!options.preferCloud,
                allowCloud: this.permissions.allowCloudOcr,
                allowLocal: this.permissions.allowLocalOcr,
                workspaceDir,
                signal: options.signal || null,
            });
            if (ocr.ok) this.cache.set(cacheKey, ocr, { kind: 'ocr', extra, signature: record.signature });
        }

        const result = {
            enabled: this.permissions.enabled,
            activeWindow,
            screenshot,
            ocr: this._compactOcr(ocr, record),
            cacheHit,
            timestamp: Date.now(),
        };
        this._latestContext = { ...(this._latestContext || {}), ...result };
        bus.emit(AGENT_EVENTS.VISION_OCR, result);
        return result;
    }

    async analyze(workspaceDir, options = {}) {
        const { record, screenshot, activeWindow } = await this.captureOnly(workspaceDir, options);
        const ocrExtra = options.preferCloudOcr ? 'cloud' : 'local';
        const ocrCacheKey = this.cache.makeKey('ocr', record.hash, ocrExtra);
        let ocr = this.cache.get(ocrCacheKey) || this.cache.findSimilar('ocr', record.signature, ocrExtra);
        let ocrCacheHit = !!ocr;

        if (!ocr) {
            ocr = await this.ocrService.extractText(record, {
                preferCloud: !!options.preferCloudOcr,
                allowCloud: this.permissions.allowCloudOcr,
                allowLocal: this.permissions.allowLocalOcr,
                workspaceDir,
                signal: options.signal || null,
            });
            if (ocr.ok) this.cache.set(ocrCacheKey, ocr, { kind: 'ocr', extra: ocrExtra, signature: record.signature });
        }

        let vision = {
            ok: false,
            provider: 'skipped',
            model: null,
            description: options.includeVision === false
                ? 'Skipped cloud VLM for fast local OCR context.'
                : 'Cloud vision disabled by user permission.',
            detectedElements: [],
            errorsVisible: [],
            confidence: 0,
        };
        let visionCacheHit = false;

        if (options.includeVision !== false && this.permissions.allowCloudVision) {
            const qKey = (options.question || '').trim().slice(0, 80);
            const vCacheKey = this.cache.makeKey('vision', record.hash, qKey);
            const cachedV = this.cache.get(vCacheKey) || this.cache.findSimilar('vision', record.signature, qKey);
            if (cachedV) {
                vision = cachedV;
                visionCacheHit = true;
            } else {
                vision = await this.visionService.analyzeScreenshot(record, {
                    question: options.question || '',
                    activeWindow,
                    ocrText: ocr?.text || '',
                    workspaceDir,
                    signal: options.signal || null,
                });
                if (vision.ok) this.cache.set(vCacheKey, vision, { kind: 'vision', extra: qKey, signature: record.signature });
            }
        }

        const visualContext = {
            enabled: this.permissions.enabled,
            activeWindow,
            screenshot,
            ocr: this._compactOcr(ocr, record),
            vision,
            vlmCircuit: this.visionService.getCircuitStatus(),
            cache: { ocrHit: ocrCacheHit, visionHit: visionCacheHit },
            timestamp: Date.now(),
        };

        this._latestContext = visualContext;
        bus.emit(AGENT_EVENTS.VISION_OCR, { activeWindow, screenshot, ocr: visualContext.ocr, cacheHit: ocrCacheHit });
        bus.emit(AGENT_EVENTS.VISION_RESULT, visualContext);
        return visualContext;
    }

    async buildContextForPrompt(workspaceDir, prompt, { signal = null, mode = 'auto' } = {}) {
        if (!this.permissions.enabled || this.permissions.paused || signal?.aborted) return null;
        try {
            const includeVision = mode === 'full'
                ? this.permissions.allowCloudVision
                : false; // 'ocr_only' skips slow cloud VLM unless prompt truly needs visual analysis
            return await this.analyze(workspaceDir, {
                question: prompt,
                includeVision,
                signal,
            });
        } catch (err) {
            if (!signal?.aborted) {
                Logger.warn(`[Vision] Skipped attaching visualContext: ${err.message}`);
            }
            return null;
        }
    }

    getLatestContext() {
        return this._latestContext;
    }

    _stripPaths(record) {
        if (!record) return null;
        const { filePath, vlmPath, signature, ...safe } = record;
        return safe;
    }

    _compactOcr(ocr, captureRecord = null) {
        if (!ocr) return { ok: false, text: '', elements: [], elementCount: 0 };
        return {
            ok: !!ocr.ok,
            provider: ocr.provider || 'unknown',
            language: ocr.language || null,
            text: (ocr.text || '').slice(0, 6000),
            elementCount: ocr.elementCount ?? (ocr.elements?.length || 0),
            // Keep top 120 word boxes in WS payload to avoid huge JSON frames
            elements: toScreenOcrElements(ocr.elements?.slice(0, 120), captureRecord, {
                resized: ocr.provider === 'nvidia-paddleocr',
            }),
            durationMs: ocr.durationMs ?? 0,
            error: ocr.error || null,
        };
    }
}

export const visualContextManager = new VisualContextManager();
export default VisualContextManager;
