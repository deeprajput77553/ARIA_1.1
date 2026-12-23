// server/src/desktop/DesktopPipeline.js
// Dynamic, stage-based Desktop Execution Pipeline with:
//   - Stored stage queue (Plan -> Execute -> WaitFor -> Verify -> Fallback)
//   - Dynamic loading waits (window_title, window_exists, tab_exists, page_ready, element_visible, url_change)
//   - Error-driven recovery (retry/wait, scroll-and-replan, re-observe & re-ground)
//   - Hard safety stops: 5 consecutive errors, user abort signal, or high-risk confirmation pause

import { cwd } from 'node:process';
import Logger from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { desktopController } from './DesktopController.js';
import { desktopActionPlanner } from './DesktopActionPlanner.js';
import { isGenericPlayTarget } from './DesktopTargetResolver.js';
import { visualContextManager } from '../vision/index.js';

const MAX_CONSECUTIVE_ERRORS = 5;
const MAX_GOAL_VERIFICATION_ITERATIONS = 18;
const POLL_INTERVAL_MS = 500;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function getRequestedTrack(prompt) {
    const match = String(prompt || '').match(/\b(?:play|listen to)\s+["“']([^"”']+)["”']/i);
    return match?.[1]?.trim() || null;
}

function asksToResumeSpotify(prompt) {
    const text = String(prompt || '');
    return /spotify/i.test(text)
        && /\b(continue\s+play|resume\s+(?:the\s+)?(?:song|music|playback)|unpause|play\s+(?:the\s+)?song)\b/i.test(text);
}

function isFormQuizPrompt(prompt) {
    return /\b(mcq|mcqs|quiz|google\s*form|fill\s+(?:all|the|this)\s+(?:form|mcq|mcqs|quiz|answers|questions)|answer\s+(?:all|the)\s+(?:questions|mcqs))\b/i.test(String(prompt || ''));
}

function isFormExecutionStage(stage) {
    const name = String(stage?.name || '');
    const hint = String(stage?.hint || '');
    if (/\b(open|launch|focus|switch|navigate|go\s+to|load|find)\b/i.test(name)) {
        return false;
    }
    return /\b(fill|answer|solve|tick|complete)\b/i.test(`${name} ${hint}`);
}

function normalizeMatchText(value) {
    return String(value || '')
        .replace(/^\s*(?:option\s+[a-d]|quiz\s+)?(?:[a-d]|\d+)\s*[.):\-]\s+/i, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function optionsMatch(elNorm, ansNorm) {
    if (!elNorm || !ansNorm || elNorm.length < 2 || ansNorm.length < 2) return false;
    if (elNorm === ansNorm) return true;
    if (elNorm.length >= 6 && ansNorm.length >= 6 && (elNorm.includes(ansNorm) || ansNorm.includes(elNorm))) {
        return true;
    }
    const elWords = elNorm.split(' ').filter(w => w.length >= 3);
    const ansWords = ansNorm.split(' ').filter(w => w.length >= 3);
    if (ansWords.length >= 3 && elWords.length >= 3) {
        const elSet = new Set(elWords);
        const hits = ansWords.filter(w => elSet.has(w)).length;
        const ratio = hits / Math.max(ansWords.length, elWords.length);
        if (ratio >= 0.8) return true;
    }
    return false;
}

export class DesktopPipeline {
    constructor({
        maxConsecutiveErrors = MAX_CONSECUTIVE_ERRORS,
        maxGoalVerificationIterations = MAX_GOAL_VERIFICATION_ITERATIONS,
        planner = desktopActionPlanner,
        controller = desktopController,
        visualManager = visualContextManager,
    } = {}) {
        this.maxConsecutiveErrors = maxConsecutiveErrors;
        this.maxGoalVerificationIterations = Math.max(1, Math.floor(Number(maxGoalVerificationIterations) || 1));
        this.planner = planner;
        this.controller = controller;
        this.visualManager = visualManager;
        this.activePipeline = null;
        this.history = [];
    }

    getStatus() {
        return {
            active: this.activePipeline,
            recent: this.history.slice(-5),
        };
    }

    _emitProgress(pipeline) {
        this.activePipeline = pipeline;
        bus.emit(AGENT_EVENTS.DESKTOP_STATUS, {
            ...this.controller.getStatus(),
            pipeline: {
                id: pipeline.id,
                summary: pipeline.summary,
                status: pipeline.status,
                consecutiveErrors: pipeline.consecutiveErrors,
                goalVerification: pipeline.goalVerification || null,
                stages: pipeline.stages.map(s => ({
                    id: s.id,
                    name: s.name,
                    status: s.status,
                    attempts: s.attempts,
                    lastError: s.lastError,
                })),
            },
        });
    }

    _hasPlaybackEvidence(track, obs) {
        const activeWindow = obs.activeWindow || {};
        const spotifyContext = `${obs.pageUrl || ''} ${activeWindow.application || ''} ${activeWindow.title || ''}`;
        if (!/spotify/i.test(spotifyContext)) return false;

        const titles = [
            activeWindow.title || '',
            ...(obs.cleanTabs || [])
                .filter(tab => tab.selected)
                .map(tab => tab.tab || ''),
        ];
        return titles.some(title =>
            String(title).toLowerCase().includes(track.toLowerCase())
            && /\b(?:audio playing|now playing|playing)\b/i.test(String(title))
        );
    }

    async _waitForCondition(waitFor, prevObs, signal) {
        if (!waitFor || !waitFor.type || waitFor.type === 'none') {
            return { ok: true, waitedMs: 0 };
        }
        const type = String(waitFor.type).toLowerCase();
        const rawMatch = String(waitFor.match || '').trim();
        const match = rawMatch
            .replace(/\\([.*+?^${}()|[\]\\/])/g, '$1')
            .replace(/^https?:\/\//i, '');
        const timeoutMs = Math.min(25_000, Math.max(1_500, Number(waitFor.timeoutMs) || 10_000));
        const matcher = match
            ? new RegExp(match.split('|').map(part => part.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean).join('|'), 'i')
            : null;
        const looksLikeUrlMatch = Boolean(match && (match.includes('/') || /\.[a-z]{2,}\b/i.test(match)));
        const t0 = Date.now();

        Logger.stage('DesktopPipeline', `Waiting dynamically for ${type}${match ? `("${match}")` : ''} (up to ${timeoutMs}ms)...`);

        while (Date.now() - t0 < timeoutMs) {
            if (signal?.aborted) {
                return { ok: false, aborted: true, error: 'Aborted while waiting.' };
            }

            if (type === 'tab_exists') {
                const tabs = await this.controller.uiAutomation.getBrowserTabs();
                if ((tabs.tabs || []).some(t => !matcher || matcher.test(String(t.name || '')))) {
                    return { ok: true, waitedMs: Date.now() - t0 };
                }
            } else if (type === 'media_playing') {
                const tabs = await this.controller.uiAutomation.getBrowserTabs();
                const playingTab = (tabs.tabs || []).some(tab =>
                    tab.isSelected
                    && (!matcher || matcher.test(String(tab.name || '')))
                    && /\b(?:audio playing|now playing)\b/i.test(String(tab.name || ''))
                );
                if (playingTab) return { ok: true, waitedMs: Date.now() - t0 };
                // Fallback for browsers (e.g. Brave) that don't expose "Audio playing" in the tab title:
                // verify a live "Pause" button exists in Spotify's playbar!
                const uia = await this.controller.uiAutomation.getActiveWindowElements().catch(() => null);
                if (/spotify/i.test(`${uia?.pageUrl || ''} ${uia?.windowTitle || ''} ${prevObs?.pageUrl || ''}`)) {
                    const hasPauseBtn = (uia?.elements || []).some(e =>
                        e.controlType === 'Button' && /^pause(?:\b|\s)/i.test(String(e.name || '').trim())
                    );
                    if (hasPauseBtn && (!matcher || /spotify/i.test(match) || matcher.test(`${uia?.windowTitle || ''}`))) {
                        return { ok: true, waitedMs: Date.now() - t0 };
                    }
                }
            } else if (type === 'window_exists') {
                const tabs = await this.controller.uiAutomation.getBrowserTabs();
                const hitTabWin = (tabs.tabs || []).some(t => !matcher || matcher.test(String(t.windowTitle || '')) || matcher.test(String(t.browser || '')));
                const uia = await this.controller.uiAutomation.getActiveWindowElements();
                if (hitTabWin || (uia.windowTitle && (!matcher || matcher.test(uia.windowTitle)))) {
                    return { ok: true, waitedMs: Date.now() - t0 };
                }
            } else {
                const uia = await this.controller.uiAutomation.getActiveWindowElements();
                const title = String(uia.windowTitle || '');
                const url = String(uia.pageUrl || '');
                const pageElements = (uia.elements || []).filter(e => e.scope === 'page');

                if (type === 'window_title') {
                    if (title && (!matcher || matcher.test(title))) {
                        return { ok: true, waitedMs: Date.now() - t0 };
                    }
                } else if (type === 'url_change') {
                    const alreadyLoadedMatch = Boolean(matcher && uia.hasDocument && pageElements.length >= 1 && (matcher.test(url) || matcher.test(title)));
                    if (alreadyLoadedMatch || (url && url !== prevObs?.pageUrl) || (title && title !== prevObs?.uia?.windowTitle)) {
                        if (!matcher || matcher.test(url) || matcher.test(title)) {
                            return { ok: true, waitedMs: Date.now() - t0 };
                        }
                    }
                } else if (type === 'page_ready') {
                    const urlLoadedFallback = looksLikeUrlMatch && !url && pageElements.length >= 2 && !/^(new tab|loading|untitled|\s*$)/i.test(title);
                    const matches = !matcher || matcher.test(title) || matcher.test(url) || urlLoadedFallback;
                    const loaded = Boolean(uia.hasDocument) && (
                        pageElements.length >= 1 ||
                        (Boolean(url) && Boolean(matcher) && matcher.test(url))
                    );
                    if (loaded && matches) {
                        await sleep(400); // brief settle for SPA hydration
                        return { ok: true, waitedMs: Date.now() - t0 };
                    }
                } else if (type === 'element_visible') {
                    const allEls = uia.elements || [];
                    const pool = uia.hasDocument
                        ? allEls.filter(e => e.scope === 'page')
                        : allEls;
                    if (/^(selected|checked)$/i.test(match)) {
                        const checked = pool.some(e => e.isSelected || e.isChecked || /\b(?:selected|checked)\b/i.test(String(e.name || '')));
                        if (checked || Date.now() - t0 >= 1_000) {
                            return { ok: true, waitedMs: Date.now() - t0 };
                        }
                    } else {
                        const exactMatcher = match && match.length <= 6
                            ? new RegExp(`\\b${match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
                            : matcher;
                        const found = pool.some(e => !exactMatcher || exactMatcher.test(String(e.name || '')));
                        if (found) {
                            return { ok: true, waitedMs: Date.now() - t0 };
                        }
                    }
                } else {
                    return { ok: true, waitedMs: 0 };
                }
            }

            await sleep(POLL_INTERVAL_MS);
        }

        return { ok: false, error: `Timed out waiting for ${type}${match ? `("${match}")` : ''} after ${timeoutMs}ms` };
    }

    async run(prompt, ctx) {
        const signal = ctx?.signal || null;
        const workspaceDir = ctx?.workspaceDir || cwd();

        // Stage 0: Observe initial desktop state
        Logger.stage('DesktopPipeline', 'Observing initial desktop state & planning stages...');
        const initialObs = await this.planner.gatherObservation(workspaceDir, ctx?.visualContext || null, true);

        // Stage 1: Create & store structured workflow pipeline
        let plan;
        try {
            plan = await this.planner.createWorkflowPlan(prompt, initialObs, signal, ctx?.history || []);
        } catch (error) {
            Logger.error(`[DesktopPipeline] Workflow planning failed: ${error.message}`);
            return `Could not build a desktop action pipeline. ${error.message}`;
        }
        if (!Array.isArray(plan?.stages) || plan.stages.length === 0) {
            return 'The desktop planner returned no workflow stages. No desktop actions were run; check the planner model output and try again.';
        }

        const pipeline = {
            id: `pipe_${Date.now()}`,
            goal: prompt,
            summary: plan.summary,
            status: 'running',
            consecutiveErrors: 0,
            totalErrors: 0,
            executedActions: 0,
            playbackActionPerformed: false,
            createdAt: Date.now(),
            workspaceDir,
            goalVerification: { status: 'pending', attempts: 0, lastError: null },
            targetContext: null, // tracks pinned app/window/browser/tab so actions don't hit the wrong window!
            stages: plan.stages,
            log: [],
        };

        Logger.stage('DesktopPipeline', `Stored ${pipeline.stages.length} stage(s): ${pipeline.stages.map((s, i) => `${i + 1}. ${s.name}`).join(' → ')}`);
        this._emitProgress(pipeline);

        for (let idx = 0; idx < pipeline.stages.length; idx++) {
            const stage = pipeline.stages[idx];

            if (
                isFormQuizPrompt(prompt) &&
                isFormExecutionStage(stage) &&
                typeof this.controller.readPageClipboardText === 'function' &&
                typeof this.planner.solveFormQuestionsFromText === 'function'
            ) {
                const quizRes = await this._runSmartFormSolver(prompt, pipeline, signal);
                if (quizRes?.handled) {
                    for (let j = idx; j < pipeline.stages.length; j++) {
                        pipeline.stages[j].status = 'done';
                    }
                    pipeline.status = 'completed';
                    pipeline.goalVerification = { status: 'verified', attempts: 1, lastError: null };
                    this._emitProgress(pipeline);
                    this._finalize(pipeline);
                    return quizRes.summary;
                }
            }

            while (stage.status !== 'done' && stage.status !== 'skipped') {
                if (signal?.aborted) {
                    pipeline.status = 'aborted';
                    this._finalize(pipeline);
                    return `Desktop pipeline aborted at stage ${idx + 1}/${pipeline.stages.length} (${stage.name}).`;
                }

                if (pipeline.consecutiveErrors >= this.maxConsecutiveErrors) {
                    pipeline.status = 'failed';
                    this._finalize(pipeline);
                    return `Desktop pipeline stopped after ${this.maxConsecutiveErrors} consecutive errors at stage **${stage.name}**.\nLast error: ${stage.lastError || 'unknown'}`;
                }

                stage.status = 'running';
                this._emitProgress(pipeline);
                const stageT0 = Date.now();
                Logger.stage('DesktopPipeline', `Stage ${idx + 1}/${pipeline.stages.length} [${stage.name}] (attempt ${stage.attempts + 1}/${stage.maxRetries})`);

                let obs = await this.planner.gatherObservation(workspaceDir, null, true);
                let actionsToRun = stage.actions;
                let waitFor = stage.waitFor;

                // Ground dynamically when actions aren't fixed yet OR when retrying after failure
                if (stage.dynamic || actionsToRun.length === 0 || stage.attempts > 0) {
                    const grounded = await this.planner.groundStage(
                        prompt,
                        stage,
                        obs,
                        pipeline.log,
                        stage.lastError,
                        signal,
                        pipeline.targetContext,
                        pipeline.extractedPageText || ''
                    );
                    if (grounded.skip) {
                        stage.status = 'skipped';
                        stage.lastError = null;
                        pipeline.consecutiveErrors = 0;
                        Logger.info(`[DesktopPipeline] Stage ${idx + 1} skipped: ${grounded.reason}`);
                        pipeline.log.push({ stageId: stage.id, stageName: stage.name, actions: [], ok: true, skipped: true });
                        this._emitProgress(pipeline);
                        break;
                    }
                    if (grounded.cannotProceed) {
                        pipeline.status = 'paused';
                        stage.status = 'failed';
                        stage.lastError = grounded.reason;
                        this._finalize(pipeline);
                        return `Paused at stage **${stage.name}**: ${grounded.reason}`;
                    }
                    if (grounded.error || grounded.actions.length === 0) {
                        const errMsg = grounded.error || 'No actions grounded';
                        const handled = await this._handleStageError(pipeline, stage, errMsg, signal);
                        if (!handled) {
                            pipeline.status = 'failed';
                            this._finalize(pipeline);
                            return `Desktop pipeline failed at stage **${stage.name}**: ${errMsg}`;
                        }
                        continue;
                    }
                    actionsToRun = grounded.actions;
                    waitFor = grounded.waitFor || waitFor;
                    stage.actions = actionsToRun;
                }

                const requestedTrack = getRequestedTrack(prompt);
                if (requestedTrack && actionsToRun.some(isGenericPlayTarget)) {
                    const error = `Ambiguous generic Play target for "${requestedTrack}". Use a uniquely named track control or its exact result row.`;
                    const handled = await this._handleStageError(pipeline, stage, error, signal);
                    if (!handled) {
                        pipeline.status = 'failed';
                        this._finalize(pipeline);
                        return `Desktop pipeline failed at stage **${stage.name}**: ${error}`;
                    }
                    stage.strategyHint = `Avoid a generic Play label. Use the unique result row for "${requestedTrack}" or a uniquely named track-specific Play control.`;
                    stage.dynamic = true;
                    stage.actions = [];
                    continue;
                }
                if (
                    requestedTrack
                    && /open\.spotify\.com\/search/i.test(obs.pageUrl || '')
                    && actionsToRun.some(action => action.action === 'switch_tab')
                ) {
                    const error = `Spotify search results for "${requestedTrack}" are already open; switch tabs only after finding the matching track.`;
                    const handled = await this._handleStageError(pipeline, stage, error, signal);
                    if (!handled) {
                        pipeline.status = 'failed';
                        this._finalize(pipeline);
                        return `Desktop pipeline failed at stage **${stage.name}**: ${error}`;
                    }
                    stage.strategyHint = `Stay on Spotify search results for "${requestedTrack}" and click its matching Play control.`;
                    stage.dynamic = true;
                    stage.actions = [];
                    continue;
                }

                // Safety gate: pause before any high-risk step discovered dynamically
                if (this.controller.isHighRisk(actionsToRun)) {
                    pipeline.status = 'awaiting_confirmation';
                    const pending = this.controller.queueForConfirmation({
                        prompt,
                        steps: actionsToRun,
                        activeWindow: obs.activeWindow,
                        workspaceDir,
                        summary: `${stage.name} (${pipeline.summary})`,
                    });
                    this._finalize(pipeline);
                    const lines = actionsToRun.map((s, i) => `${i + 1}. \`${s.action}\` ${JSON.stringify(s)}`).join('\n');
                    return `Paused for confirmation at stage **${stage.name}**:\n\n**${pending.summary}**\n${lines}\n\nClick **Approve & Run** to continue.`;
                }

                // Target-window verification: before clicking/typing/hotkeys inside a previously pinned window/tab,
                // confirm it is STILL focused so we never click or pause another window/video!
                const needsTargetPin = actionsToRun.some(a =>
                    ['click', 'click_element', 'double_click', 'right_click', 'type_text', 'hotkey'].includes(a.action) &&
                    !(a.action === 'hotkey' && Array.isArray(a.keys) && a.keys.map(k => String(k).toLowerCase()).join('+') === 'win+l')
                );
                const stageSwitchesTarget = actionsToRun.some(a =>
                    ['switch_tab', 'open_app', 'focus_window', 'open_url'].includes(a.action)
                );
                if (pipeline.targetContext && needsTargetPin && !stageSwitchesTarget) {
                    const liveWin = await this.visualManager.detectActiveWindow();
                    const liveTitle = String(liveWin?.title || '').toLowerCase();
                    const liveApp = String(liveWin?.application || '').toLowerCase();
                    const pinApp = String(pipeline.targetContext.browser || pipeline.targetContext.app || '').toLowerCase();
                    const pinToken = String(pipeline.targetContext.tab || pipeline.targetContext.windowTitle || '').split(/[-–|]/)[0].trim().toLowerCase();
                    const appMatches = !pinApp || liveApp.includes(pinApp) || liveTitle.includes(pinApp);
                    const titleMatches = !pinToken || pinToken.length < 3 || liveTitle.includes(pinToken);
                    if (!appMatches || !titleMatches) {
                        Logger.warn(
                            `[DesktopPipeline] Active window drifted to "${liveWin?.application}: ${liveWin?.title}" ` +
                            `(expected "${pipeline.targetContext.tab || pipeline.targetContext.windowTitle}") — refocusing before running stage.`
                        );
                        try {
                            if (pipeline.targetContext.tab && pipeline.targetContext.browser) {
                                await this.controller.executeSteps([{
                                    action: 'switch_tab',
                                    query: pipeline.targetContext.tab,
                                    browser: pipeline.targetContext.browser,
                                }], { prompt: 'refocus pinned tab', workspaceDir });
                            } else if (pipeline.targetContext.windowTitle || pinApp) {
                                await this.controller.executeSteps([{
                                    action: 'focus_window',
                                    query: pinToken || pinApp,
                                }], { prompt: 'refocus pinned window', workspaceDir });
                            }
                            await sleep(300);
                            obs = await this.planner.gatherObservation(workspaceDir, null, true);
                            // Re-ground click coordinates after refocusing so clicks never land on stale coords
                            if (actionsToRun.some(a => ['click', 'click_element', 'double_click', 'right_click'].includes(a.action))) {
                                actionsToRun = this.planner.groundSteps(
                                    actionsToRun,
                                    obs.uia.elements || [],
                                    obs.ocrElements,
                                    obs.activeWindow,
                                    obs.uia
                                );
                                if (actionsToRun.length === 0) {
                                    throw new Error(`Target refocused, but click target could not be grounded on "${obs.activeWindow?.title}".`);
                                }
                            }
                        } catch (refErr) {
                            const handled = await this._handleStageError(pipeline, stage, refErr.message, signal);
                            if (!handled) {
                                pipeline.status = 'failed';
                                this._finalize(pipeline);
                                return `Desktop pipeline stopped at stage **${stage.name}**: could not keep focus on target window (${refErr.message})`;
                            }
                            continue;
                        }
                    }
                }

                if (
                    requestedTrack
                    && /spotify/i.test(String(obs.pageUrl || ''))
                    && actionsToRun.some(action => ['click', 'click_element', 'double_click'].includes(action.action))
                ) {
                    waitFor = { type: 'media_playing', match: requestedTrack, timeoutMs: 10_000 };
                }

                // Execute actions
                try {
                    Logger.toolCall('DesktopPipeline', `${stage.name} → ${JSON.stringify(actionsToRun)}`);
                    const extractSteps = actionsToRun.filter(a => a.action === 'extract_page_text');
                    const normalSteps = actionsToRun.filter(a => a.action !== 'extract_page_text');
                    let execRes = { results: [] };
                    if (extractSteps.length > 0 && typeof this.controller.readPageClipboardText === 'function') {
                        const pageText = await this.controller.readPageClipboardText(workspaceDir);
                        if (pageText) {
                            pipeline.extractedPageText = pageText;
                            Logger.info(`[DesktopPipeline] Extracted ${pageText.length} chars of full page text.`);
                        }
                        execRes.results.push({ ok: true, action: 'extract_page_text', length: pageText?.length || 0 });
                    }
                    if (normalSteps.length > 0) {
                        const stepRes = await this.controller.executeSteps(normalSteps, { prompt, workspaceDir });
                        execRes.results.push(...(stepRes.results || []));
                    }
                    pipeline.executedActions += actionsToRun.length;
                    ctx?.recordToolCall?.(`desktop:${stage.id}`, actionsToRun, execRes.results);

                    // Check whether any executed action itself reported ok: false (e.g., switch_tab/focus_window found no match)
                    const resultsArr = Array.isArray(execRes.results) ? execRes.results : [];
                    const failedIdx = resultsArr.findIndex(r => r && r.ok === false);
                    if (failedIdx >= 0) {
                        const failedAct = actionsToRun[failedIdx] || {};
                        const failedRes = resultsArr[failedIdx] || {};
                        const failReason = failedRes.error || `Action "${failedAct.action || 'step'}" failed.`;
                        const handled = await this._handleStageError(pipeline, stage, failReason, signal);
                        if (!handled) {
                            pipeline.status = 'failed';
                            this._finalize(pipeline);
                            return `Desktop pipeline failed at stage **${stage.name}**: ${failReason}`;
                        }
                        if (failedAct.action === 'switch_tab') {
                            stage.strategyHint = `switch_tab("${failedAct.query || ''}") failed (${failReason}). Do NOT retry the same switch_tab; instead focus/open the target browser and navigate to the URL directly via open_url or hotkey(["ctrl","l"]) + type_text(url, pressEnter:true).`;
                            stage.dynamic = true;
                            stage.actions = [];
                        }
                        continue;
                    }

                    // Pin the target window/tab after any switch/open/focus action so later stages know their workspace
                    for (let ri = 0; ri < actionsToRun.length; ri++) {
                        const act = actionsToRun[ri];
                        const r = resultsArr[ri] || {};
                        if (act.action === 'switch_tab' && r.ok) {
                            pipeline.targetContext = {
                                browser: r.browser || act.browser || '',
                                tab: r.tab || act.query || '',
                                windowTitle: r.tab || act.query || '',
                                app: r.browser || act.browser || '',
                            };
                            Logger.info(`[DesktopPipeline] Pinned target tab: [${pipeline.targetContext.browser}] "${pipeline.targetContext.tab}"`);
                        } else if (act.action === 'open_app' && r.ok && !act.background) {
                            pipeline.targetContext = {
                                browser: '',
                                tab: '',
                                windowTitle: r.launched || act.app || '',
                                app: r.launched || act.app || '',
                            };
                            Logger.info(`[DesktopPipeline] Pinned target app: "${pipeline.targetContext.app}"`);
                        } else if (act.action === 'focus_window' && r.ok) {
                            pipeline.targetContext = {
                                browser: pipeline.targetContext?.browser || '',
                                tab: '',
                                windowTitle: r.title || act.query || '',
                                app: r.title || act.query || '',
                            };
                            Logger.info(`[DesktopPipeline] Pinned target window: "${pipeline.targetContext.windowTitle}"`);
                        }

                        const inSpotify = /spotify/i.test(
                            `${obs.pageUrl || ''} ${obs.activeWindow?.title || ''} ${pipeline.targetContext?.tab || ''} ${pipeline.targetContext?.windowTitle || ''}`
                        );
                        if (r.ok !== false && inSpotify) {
                            const keys = Array.isArray(act.keys) ? act.keys.map(k => String(k).toLowerCase()) : [];
                            if (
                                keys.includes('media_play_pause')
                                || keys.includes('space')
                                || (['click', 'click_element', 'double_click'].includes(act.action) && /play|resume|pause/i.test(String(act.groundedName || act.target?.name || act.target || '')))
                            ) {
                                pipeline.playbackActionPerformed = true;
                            }
                        }
                    }

                    // Dynamic loading wait condition
                    stage.status = 'waiting';
                    this._emitProgress(pipeline);
                    const waitRes = await this._waitForCondition(waitFor, obs, signal);
                    if (!waitRes.ok) {
                        if (waitRes.aborted) {
                            pipeline.status = 'aborted';
                            this._finalize(pipeline);
                            return `Desktop pipeline aborted while waiting on **${stage.name}**.`;
                        }
                        // If switch_tab succeeded and only an overly strict element_visible wait timed out
                        // (e.g. element_visible("message") on WhatsApp Web), accept the switch once the tab title matches.
                        const switchAction = actionsToRun.find(a => a.action === 'switch_tab');
                        let acceptSwitchedTab = false;
                        if (
                            switchAction
                            && String(waitFor?.type || '').toLowerCase() === 'element_visible'
                        ) {
                            const liveUia = typeof this.controller.uiAutomation?.getActiveWindowElements === 'function'
                                ? await this.controller.uiAutomation.getActiveWindowElements().catch(() => null)
                                : null;
                            const liveTitle = String(liveUia?.windowTitle || '').toLowerCase();
                            const liveUrl = String(liveUia?.pageUrl || '').toLowerCase();
                            const q = String(switchAction.query || '').trim().toLowerCase();
                            if (q && (liveTitle.includes(q) || liveUrl.includes(q))) {
                                acceptSwitchedTab = true;
                                Logger.warn(
                                    `[DesktopPipeline] Tab "${switchAction.query}" is already active ("${liveUia?.windowTitle}"), ` +
                                    `continuing despite unconfirmed element_visible("${waitFor?.match || ''}").`
                                );
                            } else {
                                stage.waitFor = { type: 'window_title', match: switchAction.query || '', timeoutMs: 6000 };
                            }
                        }
                        if (!acceptSwitchedTab) {
                            // Waiting timed out: treat as recoverable error (re-observe & retry/wait)
                            const handled = await this._handleStageError(pipeline, stage, waitRes.error, signal);
                            if (!handled) {
                                pipeline.status = 'failed';
                                this._finalize(pipeline);
                                return `Desktop pipeline stopped at stage **${stage.name}**: ${waitRes.error}`;
                            }
                            continue;
                        }
                    }

                    // Refresh pinned tab/window title after successful navigation
                    if (pipeline.targetContext && waitFor?.type && waitFor.type !== 'none') {
                        const afterWin = await this.visualManager.detectActiveWindow({ forceRefresh: true }).catch(() => null);
                        if (afterWin?.title) {
                            pipeline.targetContext.windowTitle = afterWin.title;
                            if (pipeline.targetContext.browser) {
                                pipeline.targetContext.tab = afterWin.title.replace(/\s*-\s*(Brave|Google Chrome|Microsoft Edge|Firefox).*$/i, '').trim();
                            }
                        }
                    }

                    stage.status = 'done';
                    stage.lastError = null;
                    pipeline.consecutiveErrors = 0; // reset consecutive error streak on progress!
                    pipeline.log.push({ stageId: stage.id, stageName: stage.name, actions: actionsToRun, ok: true });
                    Logger.success(`[DesktopPipeline] Stage ${idx + 1}/${pipeline.stages.length} DONE (${Date.now() - stageT0}ms)`);
                    this._emitProgress(pipeline);
                } catch (err) {
                    const handled = await this._handleStageError(pipeline, stage, err.message, signal);
                    if (!handled) {
                        pipeline.status = 'failed';
                        this._finalize(pipeline);
                        return `Desktop pipeline failed at stage **${stage.name}**: ${err.message}`;
                    }
                }
            }
        }

        const verification = await this._verifyGoal(prompt, ctx, pipeline);
        if (!verification.ok) {
            pipeline.status = verification.status || 'failed';
            this._finalize(pipeline);
            return verification.message;
        }

        pipeline.status = 'completed';
        this._finalize(pipeline);
        const completedCount = pipeline.stages.filter(s => s.status === 'done' || s.status === 'skipped').length;
        return `Completed desktop pipeline (${completedCount}/${pipeline.stages.length} stages, ${pipeline.executedActions} action(s)); final result verified: ${pipeline.summary}`;
    }

    async _runSmartFormSolver(prompt, pipeline, signal = null) {
        Logger.stage('DesktopPipeline', 'Smart Quiz Solver: copying full page (Ctrl+A → Ctrl+C) to solve all answers first...');
        let pageText = '';
        try {
            pageText = await this.controller.readPageClipboardText(pipeline.workspaceDir);
        } catch (err) {
            Logger.warn(`[QuizSolver] Clipboard extraction skipped: ${err.message}`);
            return { handled: false };
        }
        if (!pageText || pageText.length < 40) {
            Logger.warn('[QuizSolver] Extracted page text too short; falling back to visual stage execution.');
            return { handled: false };
        }

        const answers = await this.planner.solveFormQuestionsFromText(prompt, pageText, signal);
        if (!answers.length) {
            Logger.warn('[QuizSolver] Could not derive structured answers from extracted page text.');
            return { handled: false };
        }

        const remaining = [...answers];
        const tickedItems = [];
        const clickedKeys = new Set();
        let tickedCount = 0;
        let staleScrolls = 0;
        let prevPageSignature = '';
        let usePageDownFallback = false;

        while (remaining.length > 0 && staleScrolls < 5) {
            if (signal?.aborted) break;

            const uia = await this.controller.uiAutomation.getActiveWindowElements();
            const allEls = Array.isArray(uia?.elements) ? uia.elements : [];
            const pagePool = uia?.hasDocument
                ? allEls.filter(e => e.scope === 'page')
                : allEls;
            const candidateControls = pagePool.filter(e =>
                e.isEnabled !== false &&
                e.centerX > 0 &&
                e.centerY > 0 &&
                /RadioButton|CheckBox|ListItem|MenuItem|Button/i.test(String(e.controlType || ''))
            ).sort((a, b) => a.centerY - b.centerY);

            // Pick the first unanswered UIA option matching any remaining solved answer
            let matchedIndex = -1;
            let matchedElement = null;
            for (const el of candidateControls) {
                if (el.isSelected || el.isChecked) continue;
                const elNorm = normalizeMatchText(el.name);
                if (!elNorm || elNorm.length < 2) continue;
                const elKey = `${elNorm}#${el.automationId || ''}`;
                if (clickedKeys.has(elKey)) continue;

                const idx = remaining.findIndex(ans => optionsMatch(elNorm, normalizeMatchText(ans.answer)));
                if (idx >= 0) {
                    matchedIndex = idx;
                    matchedElement = el;
                    break;
                }
            }

            if (matchedElement && matchedIndex >= 0) {
                const chosen = remaining.splice(matchedIndex, 1)[0];
                const elNorm = normalizeMatchText(matchedElement.name);
                clickedKeys.add(`${elNorm}#${matchedElement.automationId || ''}`);
                const clickStep = {
                    action: 'click_element',
                    target: matchedElement,
                    x: matchedElement.centerX,
                    y: matchedElement.centerY,
                    groundedBy: 'ui-automation',
                    groundedName: matchedElement.name,
                    groundedWindow: { handle: uia.windowHandle, pid: uia.processId },
                    groundedAt: Date.now(),
                };
                if (this.controller.isHighRisk([clickStep])) break;

                await this.controller.executeSteps([clickStep], {
                    prompt,
                    workspaceDir: pipeline.workspaceDir,
                });
                pipeline.executedActions += 1;
                tickedCount += 1;
                tickedItems.push({ question: chosen.question || `Question ${tickedCount}`, answer: matchedElement.name });
                staleScrolls = 0;
                usePageDownFallback = false;
                Logger.success(`[QuizSolver] Selected (${tickedCount}/${answers.length}): "${matchedElement.name}"`);
                await sleep(140);
                continue;
            }

            const sig = candidateControls.slice(0, 8).map(e => `${e.name}@${e.centerY}`).join('|');
            if (sig && sig === prevPageSignature) {
                staleScrolls += 1;
                usePageDownFallback = !usePageDownFallback;
            } else {
                prevPageSignature = sig;
                staleScrolls = sig ? 0 : staleScrolls + 1;
                usePageDownFallback = false;
            }
            if (staleScrolls >= 5) break;

            const anchorEl = candidateControls[Math.floor(candidateControls.length / 2)] || pagePool[0];
            const scrollX = anchorEl?.centerX || 600;
            const scrollY = anchorEl?.centerY || 500;
            const scrollSteps = usePageDownFallback
                ? [
                    { action: 'hotkey', keys: ['page_down'] },
                    { action: 'wait', ms: 300 },
                ]
                : [
                    { action: 'scroll', direction: 'down', amount: 4, x: scrollX, y: scrollY },
                    { action: 'wait', ms: 260 },
                ];

            await this.controller.executeSteps(scrollSteps, {
                prompt: 'Scroll down for remaining form questions',
                workspaceDir: pipeline.workspaceDir,
            });
            pipeline.executedActions += 1;
        }

        if (tickedCount === 0) {
            return { handled: false };
        }

        const tickedPreview = tickedItems
            .map((item, i) => `${i + 1}. **${item.question}** → ${item.answer}`)
            .join('\n');
        let summary;
        if (remaining.length === 0) {
            summary = `Done — I answered all **${tickedCount}/${answers.length}** questions on the form:\n\n${tickedPreview}`;
        } else {
            const missedPreview = remaining
                .map(item => `- **${item.question || 'Unmatched question'}** → Suggested: *${item.answer}*`)
                .join('\n');
            summary = `I filled **${tickedCount} of ${answers.length}** questions on the form:\n\n${tickedPreview}\n\n**Could not auto-select (${remaining.length}):** please check these on the page:\n${missedPreview}`;
        }
        return {
            handled: true,
            tickedCount,
            totalSolved: answers.length,
            summary,
        };
    }

    async _verifyGoal(prompt, ctx, pipeline) {
        const signal = ctx?.signal || null;
        const stage = {
            id: 'goal-verification',
            name: 'Verify final result',
            strategy: 'ui_element',
            strategyHint: '',
            dynamic: true,
            hint: `Verify the overall goal is visibly complete: ${prompt}`,
            actions: [],
            waitFor: { type: 'none', match: '', timeoutMs: 8000 },
            attempts: 0,
            maxRetries: this.maxGoalVerificationIterations,
        };
        const requestedTrack = getRequestedTrack(prompt);
        let lastError = null;
        pipeline.goalVerification.status = 'running';

        for (let iteration = 0; iteration < this.maxGoalVerificationIterations; iteration++) {
            if (signal?.aborted) {
                pipeline.goalVerification.status = 'aborted';
                return {
                    ok: false,
                    status: 'aborted',
                    message: 'Desktop pipeline aborted before the final result could be verified.',
                };
            }

            const obs = await this.planner.gatherObservation(pipeline.workspaceDir, null, true);
            pipeline.goalVerification.attempts = iteration + 1;
            pipeline.goalVerification.lastError = lastError;
            this._emitProgress(pipeline);

            const grounded = await this.planner.groundStage(
                prompt,
                stage,
                obs,
                pipeline.log,
                lastError,
                signal,
                pipeline.targetContext
            );
            stage.attempts = iteration + 1;

            if (grounded.skip) {
                if (requestedTrack && !this._hasPlaybackEvidence(requestedTrack, obs)) {
                    lastError = `Playback of "${requestedTrack}" is not visibly confirmed in Spotify.`;
                    stage.strategyHint = `Do not mark the goal complete yet. Search for "${requestedTrack}" in Spotify and click the matching track's Play control.`;
                    pipeline.goalVerification.lastError = lastError;
                    continue;
                }
                if (
                    !requestedTrack
                    && asksToResumeSpotify(prompt)
                    && !pipeline.playbackActionPerformed
                    && !this._hasPlaybackEvidence('', obs)
                ) {
                    lastError = 'No playback action was executed on Spotify yet; the tab was only switched.';
                    stage.strategyHint = 'Switch to the Spotify tab (if not active) and click its Play button or press hotkey(["space"]) to actually resume playback.';
                    pipeline.goalVerification.lastError = lastError;
                    continue;
                }
                pipeline.goalVerification.status = 'verified';
                pipeline.goalVerification.lastError = null;
                return { ok: true };
            }
            if (grounded.cannotProceed) {
                pipeline.goalVerification.status = 'blocked';
                pipeline.goalVerification.lastError = grounded.reason;
                return {
                    ok: false,
                    message: `Desktop actions finished, but the final goal is blocked: ${grounded.reason}`,
                };
            }
            if (grounded.error || !grounded.actions?.length) {
                lastError = grounded.error || 'The final result could not be verified from the current screen.';
                pipeline.goalVerification.lastError = lastError;
                continue;
            }

            const actionsToRun = Array.isArray(grounded.actions) ? grounded.actions.slice(0, 2) : [];
            const actionSig = JSON.stringify(actionsToRun.map(a => ({
                action: a.action,
                name: a.groundedName || a.target?.name || a.target || '',
                x: a.x,
                y: a.y,
                text: a.text,
            })));
            if (actionSig === pipeline._lastVerifySig) {
                pipeline._verifyRepeatCount = (pipeline._verifyRepeatCount || 1) + 1;
            } else {
                pipeline._lastVerifySig = actionSig;
                pipeline._verifyRepeatCount = 1;
            }
            if (pipeline._verifyRepeatCount >= 3) {
                pipeline.goalVerification.status = 'failed';
                return {
                    ok: false,
                    message: `Desktop pipeline stopped because final verification repeated the same action 3 times without advancing (${actionsToRun[0]?.action || 'action'}).`,
                };
            }
            if (requestedTrack && actionsToRun.some(action =>
                action.action === 'switch_tab'
                && (
                    /open\.spotify\.com\/search/i.test(obs.pageUrl || '')
                    || String(action.query || '').toLowerCase().includes(requestedTrack.toLowerCase())
                )
            )) {
                lastError = `Do not switch away from Spotify search results or use the track name "${requestedTrack}" as a tab target.`;
                stage.strategyHint = `Stay on Spotify search results for "${requestedTrack}" and click its matching Play control.`;
                pipeline.goalVerification.lastError = lastError;
                continue;
            }
            if (this.controller.isHighRisk(actionsToRun)) {
                pipeline.status = 'awaiting_confirmation';
                pipeline.goalVerification.status = 'awaiting_confirmation';
                const pending = this.controller.queueForConfirmation({
                    prompt,
                    steps: actionsToRun,
                    activeWindow: obs.activeWindow,
                    workspaceDir: pipeline.workspaceDir,
                    summary: `Complete and verify the requested desktop goal (${pipeline.summary})`,
                });
                const lines = actionsToRun.map((action, index) =>
                    `${index + 1}. \`${action.action}\` ${JSON.stringify(action)}`
                ).join('\n');
                return {
                    ok: false,
                    status: 'awaiting_confirmation',
                    message: `Paused for confirmation before final verification:\n\n**${pending.summary}**\n${lines}\n\nClick **Approve & Run** to continue.`,
                };
            }

            try {
                const extractSteps = actionsToRun.filter(a => a.action === 'extract_page_text');
                const normalSteps = actionsToRun.filter(a => a.action !== 'extract_page_text');
                const execResults = [];
                if (extractSteps.length > 0 && typeof this.controller.readPageClipboardText === 'function') {
                    const pageText = await this.controller.readPageClipboardText(pipeline.workspaceDir);
                    if (pageText) {
                        pipeline.extractedPageText = pageText;
                        Logger.info(`[DesktopPipeline] Verification extracted ${pageText.length} chars of page text.`);
                    }
                    execResults.push({ ok: true, action: 'extract_page_text', length: pageText?.length || 0 });
                }
                if (normalSteps.length > 0) {
                    const stepRes = await this.controller.executeSteps(normalSteps, { prompt, workspaceDir: pipeline.workspaceDir });
                    execResults.push(...(stepRes.results || []));
                }
                const execRes = { results: execResults };
                pipeline.executedActions += actionsToRun.length;
                pipeline.log.push({
                    stageId: stage.id,
                    stageName: stage.name,
                    actions: actionsToRun,
                    ok: true,
                });
                ctx?.recordToolCall?.(`desktop:${stage.id}`, actionsToRun, execRes.results);

                const waitRes = await this._waitForCondition(grounded.waitFor || stage.waitFor, obs, signal);
                if (waitRes.aborted) {
                    pipeline.goalVerification.status = 'aborted';
                    return {
                        ok: false,
                        status: 'aborted',
                        message: 'Desktop pipeline aborted while waiting to verify the final result.',
                    };
                }
                lastError = waitRes.ok ? null : waitRes.error;
            } catch (err) {
                lastError = err.message;
                pipeline.log.push({
                    stageId: stage.id,
                    stageName: stage.name,
                    actions: actionsToRun,
                    ok: false,
                    error: lastError,
                });
            }

            pipeline.goalVerification.lastError = lastError;
            this._emitProgress(pipeline);
        }

        pipeline.goalVerification.status = 'failed';
        const reason = lastError ? ` Last observation/action issue: ${lastError}` : '';
        return {
            ok: false,
            message: `Desktop pipeline stopped after ${this.maxGoalVerificationIterations} observe/act cycles without verifying that the final goal was achieved.${reason}`,
        };
    }

    async _handleStageError(pipeline, stage, errMsg, signal) {
        stage.attempts += 1;
        stage.lastError = errMsg;
        pipeline.consecutiveErrors += 1;
        pipeline.totalErrors += 1;
        pipeline.log.push({ stageId: stage.id, stageName: stage.name, actions: stage.actions, ok: false, error: errMsg });

        Logger.warn(
            `[DesktopPipeline] Error ${pipeline.consecutiveErrors}/${this.maxConsecutiveErrors} on [${stage.name}] ` +
            `(attempt ${stage.attempts}/${stage.maxRetries}): ${errMsg} | fallback=${stage.onError}`
        );

        if (pipeline.consecutiveErrors >= this.maxConsecutiveErrors) return false;
        if (stage.onError === 'stop') return false;

        // If a tab does not exist yet, grant one smart fallback attempt to open it instead of failing immediately
        if (/No open tab matching/i.test(errMsg) && !stage._didMissingTabFallback) {
            stage._didMissingTabFallback = true;
            stage.maxRetries = Math.max(stage.maxRetries, stage.attempts + 1);
            stage.strategyHint = 'No existing matching tab is open — do NOT retry switch_tab! Think of the best alternative: open it directly (if incognito/private was requested, focus/open the browser and press hotkey(["ctrl","shift","n"]) first), then navigate via open_url or hotkey(["ctrl","l"]) + type_text(url, pressEnter:true) (e.g. https://web.whatsapp.com for WhatsApp Web, https://open.spotify.com for Spotify).';
            stage.dynamic = true;
            stage.actions = [];
            stage.status = 'retrying';
            this._emitProgress(pipeline);
            Logger.info(`[DesktopPipeline] Tab not open on [${stage.name}] — escalating to open it directly instead of retrying switch_tab.`);
            await sleep(300);
            return true;
        }

        if (stage.attempts >= stage.maxRetries) return false;
        if (signal?.aborted) return false;

        stage.status = 'retrying';
        this._emitProgress(pipeline);

        // Adaptive fallback backoff + strategy escalation based on error type
        if (/No open tab matching/i.test(errMsg)) {
            stage.strategyHint = 'No existing matching tab is open — do NOT retry switch_tab! Open the target site directly via open_url or focus/open the browser (ctrl+shift+n for incognito/private) + ctrl+l + direct URL.';
            stage.dynamic = true;
            stage.actions = [];
            await sleep(300);
        } else if (/ambiguous generic Play target|Fresh OCR could not uniquely locate ["']Play["']/i.test(errMsg)) {
            stage.strategyHint = 'Do not use the generic Play label. Click the unique result row for the requested song or a uniquely named Play control.';
            stage.dynamic = true;
            stage.actions = [];
            await sleep(400);
        } else if (/media_playing/i.test(errMsg)) {
            stage.strategyHint = 'Playback did not start yet — do NOT click a playlist/album Hyperlink title again! Click a controlType="Button" Play button near the bottom playbar or press hotkey(["space"]) while Spotify is focused.';
            stage.dynamic = true;
            stage.actions = [];
            await sleep(500);
        } else if (/no actions grounded|coordinates|not found.*element|search/i.test(errMsg)) {
            if (stage.attempts === 1) {
                stage.strategyHint = 'Avoid fragile (x,y) search-box clicks! Use ctrl+l with a direct search URL for the site (e.g. site native search URL) OR a keyboard shortcut ("/" or "ctrl+k").';
            } else {
                stage.strategyHint = 'Use WEB_SEARCH_FALLBACK: navigate via ctrl+l to https://www.google.com/search?q=<site>+<query> (or DuckDuckGo) and click the best matching result link.';
            }
            stage.dynamic = true;
            stage.actions = [];
            Logger.info(`[DesktopPipeline] Escalating strategy on [${stage.name}] (attempt ${stage.attempts}): ${stage.strategyHint}`);
            await sleep(700);
        } else if (/not found|timed out waiting|not open|no visible window/i.test(errMsg)) {
            Logger.info(`[DesktopPipeline] Window/page not ready — waiting 1.5s before retry...`);
            await sleep(1500);
        } else if (/refused to type into aria/i.test(errMsg)) {
            stage.strategyHint = 'Target window is not focused! First switch_tab, focus_window, or open_app before typing anything.';
            stage.dynamic = true;
            stage.actions = [];
            await sleep(400);
        } else if (stage.onError === 'scroll_and_replan') {
            try {
                await this.controller.executeSteps(
                    [{ action: 'scroll', direction: 'down', amount: 5 }],
                    { prompt: 'fallback scroll', workspaceDir: pipeline.workspaceDir }
                );
            } catch (err) {
                Logger.warn(`[DesktopPipeline] Fallback scroll failed: ${err.message}`);
            }
            stage.dynamic = true;
            stage.actions = [];
            await sleep(600);
        } else {
            // Re-observe & re-ground on next attempt with strategy escalation
            stage.strategyHint = 'Previous approach failed — prefer direct URLs, reuse_tab, or keyboard shortcuts instead of repeating the same click.';
            stage.dynamic = true;
            await sleep(1000);
        }
        return true;
    }

    _finalize(pipeline) {
        pipeline.finishedAt = Date.now();
        this.history.push(pipeline);
        if (this.history.length > 10) this.history.shift();
        this._emitProgress(pipeline);
        this.activePipeline = null;
    }
}

export const desktopPipeline = new DesktopPipeline();
export default DesktopPipeline;
