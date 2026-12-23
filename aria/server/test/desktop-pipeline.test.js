import assert from 'node:assert/strict';
import test from 'node:test';
import { DesktopPipeline } from '../src/desktop/DesktopPipeline.js';

function createPipelineHarness(verifyResult, maxGoalVerificationIterations = 5, observation = {}, initialStage = {}) {
    let verificationCalls = 0;
    let executedActions = 0;
    const planner = {
        async gatherObservation() {
            return {
                activeWindow: { title: 'Test window' },
                uia: { elements: [] },
                uiaList: [],
                cleanTabs: [],
                ocrElements: [],
                pageUrl: '',
                hasDocument: false,
                ...observation,
            };
        },
        async createWorkflowPlan() {
            return {
                summary: 'Test desktop goal',
                stages: [{
                    id: 's1',
                    name: 'Initial stage',
                    dynamic: true,
                    actions: [],
                    waitFor: { type: 'none' },
                    attempts: 0,
                    maxRetries: 1,
                    onError: 'stop',
                    status: 'pending',
                    ...initialStage,
                }],
            };
        },
        async groundStage(_goal, stage) {
            if (stage.id !== 'goal-verification') return { skip: true, actions: [] };
            verificationCalls += 1;
            return verifyResult(verificationCalls);
        },
    };
    const controller = {
        getStatus: () => ({}),
        isHighRisk: () => false,
        async executeSteps(actions) {
            executedActions += actions.length;
            return { results: actions.map(() => ({ ok: true })) };
        },
    };
    const pipeline = new DesktopPipeline({
        planner,
        controller,
        visualManager: { async detectActiveWindow() { return null; } },
        maxGoalVerificationIterations,
    });

    return {
        pipeline,
        get verificationCalls() { return verificationCalls; },
        get executedActions() { return executedActions; },
    };
}

test('desktop pipeline reports planner provider failures and stops before executing actions', async () => {
    const failure = 'No valid desktop plan was produced. model-a (nvidia): timed out';
    const pipeline = new DesktopPipeline({
        planner: {
            async gatherObservation() { return {}; },
            async createWorkflowPlan() { throw new Error(failure); },
        },
        controller: { getStatus: () => ({}) },
        visualManager: {},
    });

    const result = await pipeline.run('Fill the practice quiz', {
        workspaceDir: 'C:\\test',
    });

    assert.equal(result, `Could not build a desktop action pipeline. ${failure}`);
});

test('desktop pipeline re-observes and acts until the overall goal is verified', async () => {
    const harness = createPipelineHarness(call =>
        call === 1
            ? { actions: [{ action: 'wait', ms: 100 }], waitFor: { type: 'none' } }
            : { skip: true, reason: 'Goal is visibly complete', actions: [] }
    );

    const result = await harness.pipeline.run('Complete the test goal', {
        workspaceDir: 'C:\\test',
    });

    assert.match(result, /final result verified/);
    assert.equal(harness.verificationCalls, 2);
    assert.equal(harness.executedActions, 1);
    assert.equal(
        harness.pipeline.history[harness.pipeline.history.length - 1].goalVerification.status,
        'verified'
    );
});

test('desktop pipeline stops and reports when bounded goal verification cannot confirm success', async () => {
    const harness = createPipelineHarness(
        () => ({ actions: [{ action: 'wait', ms: 100 }], waitFor: { type: 'none' } }),
        2
    );

    const result = await harness.pipeline.run('Complete the test goal', {
        workspaceDir: 'C:\\test',
    });

    assert.match(result, /after 2 observe\/act cycles/);
    assert.equal(harness.verificationCalls, 2);
    assert.equal(harness.executedActions, 2);
    assert.equal(
        harness.pipeline.history[harness.pipeline.history.length - 1].goalVerification.status,
        'failed'
    );
});

test('desktop pipeline does not claim a requested song is playing without visible playback evidence', async () => {
    const harness = createPipelineHarness(
        () => ({ skip: true, reason: 'Goal is complete', actions: [] }),
        2
    );

    const result = await harness.pipeline.run('Play "Out of Focus"', {
        workspaceDir: 'C:\\test',
    });

    assert.match(result, /without verifying that the final goal was achieved/);
    assert.doesNotMatch(result, /final result verified/);
});

test('desktop pipeline verifies a song when the selected Spotify tab shows it playing', async () => {
    const harness = createPipelineHarness(
        () => ({ skip: true, reason: 'Goal is complete', actions: [] }),
        5,
        {
            activeWindow: { application: 'chrome.exe', title: 'Spotify' },
            pageUrl: 'https://open.spotify.com/track/test',
            cleanTabs: [{ selected: true, tab: 'Out of Focus - Audio playing' }],
        }
    );

    const result = await harness.pipeline.run('Play "Out of Focus"', {
        workspaceDir: 'C:\\test',
    });

    assert.match(result, /final result verified/);
});

test('desktop pipeline does not switch away from Spotify search results to a browser tab', async () => {
    const harness = createPipelineHarness(
        () => ({ skip: true, reason: 'Goal is complete', actions: [] }),
        2,
        {
            activeWindow: { application: 'chrome.exe', title: 'Spotify' },
            pageUrl: 'https://open.spotify.com/search/Out%20of%20Focus',
        },
        {
            dynamic: false,
            actions: [{ action: 'switch_tab', query: 'Out of Focus', browser: 'brave' }],
        }
    );

    const result = await harness.pipeline.run('Play "Out of Focus"', {
        workspaceDir: 'C:\\test',
    });

    assert.match(result, /Spotify search results.*already open/);
    assert.equal(harness.executedActions, 0);
});

test('media_playing wait completes only when the selected tab shows the requested track playing', async () => {
    const pipeline = new DesktopPipeline({
        planner: {},
        controller: {
            getStatus: () => ({}),
            uiAutomation: {
                async getBrowserTabs() {
                    return {
                        tabs: [{
                            isSelected: true,
                            name: 'Out of Focus - Audio playing',
                        }],
                    };
                },
            },
        },
        visualManager: {},
    });

    const result = await pipeline._waitForCondition(
        { type: 'media_playing', match: 'Out of Focus', timeoutMs: 2000 },
        { pageUrl: 'https://open.spotify.com/search/Out%20of%20Focus' },
        null
    );

    assert.equal(result.ok, true);
});

test('smart quiz solver copies full page text once, solves all answers, and ticks grounded matches across scrolls', async () => {
    let clipboardCalls = 0;
    let solveCalls = 0;
    let scrolled = false;
    const clickedNames = [];

    const pipeline = new DesktopPipeline({
        planner: {
            async gatherObservation() {
                return { activeWindow: { title: 'Quiz - Brave' }, uia: { elements: [] }, hasDocument: true };
            },
            async createWorkflowPlan() {
                return {
                    summary: 'Fill all MCQs',
                    stages: [{
                        id: 'fill',
                        name: 'Fill all MCQs',
                        hint: 'Answer every MCQ on the form',
                        dynamic: true,
                        actions: [],
                        waitFor: { type: 'none' },
                        attempts: 0,
                        maxRetries: 2,
                        onError: 'stop',
                        status: 'pending',
                    }],
                };
            },
            async solveFormQuestionsFromText(_prompt, pageText) {
                solveCalls += 1;
                assert.match(pageText, /Question 2/);
                return [
                    { question: 'Q1', answer: 'Option Bravo' },
                    { question: 'Q2', answer: 'Option Delta' },
                ];
            },
        },
        controller: {
            getStatus: () => ({}),
            isHighRisk: () => false,
            async readPageClipboardText() {
                clipboardCalls += 1;
                return 'Question 1\nOption Alpha\nOption Bravo\nQuestion 2\nOption Charlie\nOption Delta';
            },
            async executeSteps(actions) {
                for (const a of actions) {
                    if (a.action === 'click_element') clickedNames.push(a.groundedName);
                    if (a.action === 'scroll') scrolled = true;
                }
                return { results: actions.map(() => ({ ok: true })) };
            },
            uiAutomation: {
                async getActiveWindowElements() {
                    if (!scrolled) {
                        return {
                            windowHandle: '101',
                            processId: 42,
                            hasDocument: true,
                            elements: [
                                { name: 'Option Alpha', controlType: 'RadioButton', scope: 'page', centerX: 200, centerY: 300, isEnabled: true, isSelected: false },
                                { name: 'Option Bravo', controlType: 'RadioButton', scope: 'page', centerX: 200, centerY: 340, isEnabled: true, isSelected: clickedNames.includes('Option Bravo') },
                            ],
                        };
                    }
                    return {
                        windowHandle: '101',
                        processId: 42,
                        hasDocument: true,
                        elements: [
                            { name: 'Option Charlie', controlType: 'RadioButton', scope: 'page', centerX: 200, centerY: 400, isEnabled: true, isSelected: false },
                            { name: 'Option Delta', controlType: 'RadioButton', scope: 'page', centerX: 200, centerY: 440, isEnabled: true, isSelected: clickedNames.includes('Option Delta') },
                        ],
                    };
                },
            },
        },
        visualManager: { async detectActiveWindow() { return null; } },
    });

    const result = await pipeline.run('open the google form and fill all mcqs', { workspaceDir: 'C:\\test' });

    assert.equal(clipboardCalls, 1);
    assert.equal(solveCalls, 1);
    assert.equal(scrolled, true);
    assert.deepEqual(clickedNames, ['Option Bravo', 'Option Delta']);
    assert.match(result, /answered all \*\*2\/2\*\* questions on the form/);
});

test('page_ready matches regex-escaped URL patterns like docs\\.google\\.com/forms', async () => {
    const pipeline = new DesktopPipeline({
        planner: {},
        controller: {
            getStatus: () => ({}),
            uiAutomation: {
                async getActiveWindowElements() {
                    return {
                        ok: true,
                        windowTitle: 'Quiz Form - Brave',
                        pageUrl: 'docs.google.com/forms/d/e/1FAIpQLSd/viewform',
                        hasDocument: true,
                        elements: [
                            { name: 'Option A', controlType: 'RadioButton', scope: 'page' },
                        ],
                    };
                },
            },
        },
        visualManager: {},
    });

    const result = await pipeline._waitForCondition(
        { type: 'page_ready', match: 'docs\\.google\\.com/forms', timeoutMs: 1500 },
        {},
        null
    );

    assert.equal(result.ok, true);
});

test('failed switch_tab triggers immediate replan instead of waiting for page_ready timeout', async () => {
    let waited = false;
    let replanHint = '';
    let attempts = 0;

    const pipeline = new DesktopPipeline({
        planner: {
            async gatherObservation() {
                return { activeWindow: { title: 'Brave' }, uia: { elements: [] }, hasDocument: false };
            },
            async createWorkflowPlan() {
                return {
                    summary: 'Open form URL',
                    stages: [{
                        id: 's1',
                        name: 'Open form tab',
                        hint: 'Navigate to form URL',
                        dynamic: false,
                        actions: [{ action: 'switch_tab', query: 'docs.google.com/forms/xyz', browser: 'brave' }],
                        waitFor: { type: 'page_ready', match: 'docs.google.com/forms', timeoutMs: 5000 },
                        attempts: 0,
                        maxRetries: 3,
                        onError: 'replan',
                        status: 'pending',
                    }],
                };
            },
            async groundStage(_goal, stage) {
                if (stage.id === 'goal-verification') return { skip: true, actions: [] };
                replanHint = stage.strategyHint;
                return {
                    actions: [{ action: 'open_url', url: 'https://docs.google.com/forms/xyz' }],
                    waitFor: { type: 'none' },
                };
            },
        },
        controller: {
            getStatus: () => ({}),
            isHighRisk: () => false,
            async executeSteps(steps) {
                attempts += 1;
                if (steps[0].action === 'switch_tab') {
                    return { results: [{ ok: false, action: 'switch_tab', error: "No open tab matching 'docs.google.com/forms/xyz'" }] };
                }
                return { results: [{ ok: true, action: steps[0].action }] };
            },
        },
        visualManager: { async detectActiveWindow() { return null; } },
    });
    pipeline._waitForCondition = async (w) => {
        if (w?.type === 'page_ready') waited = true;
        return { ok: true, waitedMs: 0 };
    };

    const result = await pipeline.run('open form', { workspaceDir: 'C:\\test' });

    assert.equal(attempts, 2);
    assert.equal(waited, false, 'should NOT enter page_ready wait when switch_tab failed');
    assert.match(replanHint, /switch_tab.*failed.*navigate to the URL directly/i);
    assert.match(result, /final result verified/);
});

test('switch_tab accepts active matching window title when element_visible wait times out', async () => {
    const pipeline = new DesktopPipeline({
        planner: {
            async gatherObservation() {
                return {
                    activeWindow: { title: 'WhatsApp - Brave' },
                    uia: { elements: [], windowTitle: 'WhatsApp - Brave', hasDocument: true },
                    cleanTabs: [{ browser: 'brave', tab: 'WhatsApp', selected: true }],
                    ocrElements: [],
                    pageUrl: 'web.whatsapp.com',
                };
            },
            async createWorkflowPlan() {
                return {
                    summary: 'Switch to WhatsApp Web',
                    stages: [{
                        id: 's1',
                        name: 'Switch to WhatsApp Web',
                        hint: 'Switch to WhatsApp Web tab',
                        dynamic: false,
                        actions: [{ action: 'switch_tab', query: 'WhatsApp', browser: 'brave' }],
                        waitFor: { type: 'element_visible', match: 'message', timeoutMs: 1500 },
                        attempts: 0,
                        maxRetries: 2,
                        onError: 'replan',
                        status: 'pending',
                    }],
                };
            },
            async groundStage(_goal, stage) {
                if (stage.id === 'goal-verification') return { skip: true, actions: [] };
                return { skip: true, actions: [] };
            },
        },
        controller: {
            getStatus: () => ({}),
            isHighRisk: () => false,
            async executeSteps(steps) {
                return { results: steps.map(() => ({ ok: true, browser: 'brave', tab: 'WhatsApp' })) };
            },
            uiAutomation: {
                async getActiveWindowElements() {
                    return {
                        ok: true,
                        windowTitle: 'WhatsApp - Brave',
                        pageUrl: 'web.whatsapp.com',
                        hasDocument: true,
                        elements: [{ name: 'Chats', controlType: 'Button', scope: 'page' }],
                    };
                },
            },
        },
        visualManager: { async detectActiveWindow() { return { title: 'WhatsApp - Brave' }; } },
    });

    const result = await pipeline.run('switch to whatsapp web', { workspaceDir: 'C:\\test' });
    assert.match(result, /Completed desktop pipeline \(1\/1 stages/);
});

test('resume spotify goal rejects false skip when no playback action was performed', async () => {
    const harness = createPipelineHarness(
        () => ({ skip: true, reason: 'looks done', actions: [] }),
        2,
        {
            activeWindow: { title: 'Spotify - Brave', application: 'brave.exe' },
            cleanTabs: [{ browser: 'brave', tab: 'Spotify - Web Player', selected: true }],
            pageUrl: 'https://open.spotify.com/',
        }
    );

    const result = await harness.pipeline.run(
        'open brave in spotify tab continue play the song',
        { workspaceDir: 'C:\\test' }
    );
    assert.match(result, /No playback action was executed on Spotify yet/);
    assert.equal(harness.verificationCalls, 2);
});
