import assert from 'node:assert/strict';
import test from 'node:test';
import { ExecutionLayer } from '../src/layers/ExecutionLayer.js';
import { RouterLayer } from '../src/layers/RouterLayer.js';

function createRouteModel(route, calls) {
    return async (messages) => {
        calls.push(messages);
        return JSON.stringify(route);
    };
}

async function routePrompt(prompt, route, calls = []) {
    const router = new RouterLayer({ model: createRouteModel(route, calls) });
    const ctx = { enrichedPrompt: prompt, history: [] };
    await router.process(ctx);
    return { route: ctx.routeDecision, calls };
}

test('browser tab inspection is selected by the router model', async () => {
    const prompt = 'Can you tell me what tabs I have open?';
    const { route, calls } = await routePrompt(prompt, {
        target_model: 'desktop_tabs',
        message_summary: 'open_tab_query',
        feature_metadata: { params: {} },
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0][1].content, prompt);
    assert.equal(route.mode, 'desktop_tabs');
});

test('router distinguishes quiz capability questions from requested page interaction', async () => {
    const prompt = 'Please read and answer the practice quiz in the current tab';
    const { route, calls } = await routePrompt(prompt, {
        target_model: 'desktop',
        message_summary: 'practice_quiz',
    });

    assert.equal(route.mode, 'desktop');
    assert.match(calls[0][0].content, /A capability question is not authorization to operate the desktop/);
    assert.match(calls[0][0].content, /visible web form or practice quiz/);
});

test('Windows notification text comes from the router model payload', async () => {
    const prompt = 'Remind me with a Windows notification that the meeting starts now';
    const { route, calls } = await routePrompt(prompt, {
        target_model: 'notification',
        message_summary: 'windows_notification',
        feature_metadata: { params: { message: 'The meeting starts now' } },
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0][1].content, prompt);
    assert.equal(route.mode, 'notification');
    assert.equal(route.featureParams.message, 'The meeting starts now');
});

test('feature selection is retried instead of inferred from prompt keywords', async () => {
    const calls = [];
    const responses = [
        { target_model: 'feature', message_summary: 'image_generation' },
        {
            target_model: 'feature',
            message_summary: 'image_generation',
            feature_metadata: { name: 'generate_image', params: { prompt: 'a blue bird' } },
        },
    ];
    const router = new RouterLayer({
        model: async (messages) => {
            calls.push(messages);
            return JSON.stringify(responses[calls.length - 1]);
        },
    });
    const ctx = { enrichedPrompt: 'Please make a picture of a blue bird', history: [] };
    await router.process(ctx);

    assert.equal(calls.length, 2);
    assert.equal(ctx.routeDecision.featureName, 'generate_image');
    assert.deepEqual(ctx.routeDecision.featureParams, { prompt: 'a blue bird' });
});

test('mentioning a notification or browser tab does not force an action route', async () => {
    const { route } = await routePrompt(
        'I am debugging the notification component in a browser tab',
        { target_model: 'reactive', message_summary: 'debugging_question' }
    );

    assert.equal(route.mode, 'reactive');
});

test('notification execution asks for content when the router omitted it', async () => {
    const execution = new ExecutionLayer();
    const output = await execution._handleWindowsNotification({
        routeDecision: { featureParams: {} },
        enrichedPrompt: 'show a Windows notification',
    });

    assert.equal(output, 'What should the Windows notification say?');
});
