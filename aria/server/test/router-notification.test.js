import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { ExecutionLayer } from '../src/layers/ExecutionLayer.js';
import { RouterLayer } from '../src/layers/RouterLayer.js';
import { collectWindowsNotifications, formatNotificationDigest } from '../src/plugins/ReadNotifications.js';
import { extractSpokenDirective, extractDirectives, buildNotificationSpokenSummary, formatIncomingNotificationSpeech } from '../src/utils/SpokenSummary.js';
import { clearExternalNotifications } from '../src/plugins/NotificationFeedStore.js';
import { winSdkClient } from '../src/native/WinSdkClient.js';

test.after(() => {
    winSdkClient.close();
});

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

test('router fallback routes notification summary sends to notification mode instead of reactive', async () => {
    const router = new RouterLayer({ model: async () => null });
    const ctx = {
        enrichedPrompt: 'can u send me a notifiaction of summary of my notification',
        history: [],
    };
    await router.process(ctx);

    assert.equal(ctx.routeDecision.mode, 'notification');
    assert.equal(ctx.routeDecision.featureParams.message, 'Summary of your notifications');
});

test('router fallback routes reading recent app notifications to read_notifications feature', async () => {
    const router = new RouterLayer({ model: async () => null });
    const ctx = {
        enrichedPrompt: 'check my recent whatsapp notifications',
        history: [],
    };
    await router.process(ctx);

    assert.equal(ctx.routeDecision.mode, 'feature');
    assert.equal(ctx.routeDecision.featureName, 'read_notifications');
    assert.equal(ctx.routeDecision.featureParams.app, 'whatsapp');
});

test('router fallback still uses reactive for general non-action prompts', async () => {
    const router = new RouterLayer({ model: async () => null });
    const ctx = {
        enrichedPrompt: 'what is the weather on mars',
        history: [],
    };
    await router.process(ctx);

    assert.equal(ctx.routeDecision.mode, 'reactive');
});

test('collectWindowsNotifications reads from packaged desktop bridge and deduplicates repeated polls', async () => {
    clearExternalNotifications();
    const prevBridgeUrl = process.env.ARIA_WIN_NOTIFICATIONS_URL;
    const server = http.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            available: true,
            needsPackageIdentity: false,
            status: 'allowed',
            notifications: [
                {
                    id: '101',
                    appName: 'WhatsApp',
                    sourceName: 'WhatsApp',
                    title: 'Alex',
                    body: 'See you at 6pm',
                    receivedAtMs: 1797940000000,
                },
                {
                    id: '102',
                    appName: 'WhatsApp',
                    sourceName: 'WhatsApp',
                    title: 'Alex',
                    body: 'See you at 6pm',
                    receivedAtMs: 1797940005000,
                },
            ],
        }));
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    process.env.ARIA_WIN_NOTIFICATIONS_URL = `http://127.0.0.1:${port}/notifications`;

    try {
        const first = await collectWindowsNotifications({ limit: 5 });
        const second = await collectWindowsNotifications({ limit: 5 });

        assert.equal(first.sdkStatus.available, true);
        assert.equal(first.items.length, 1);
        assert.equal(second.items.length, 1);
        assert.equal(second.items[0].sourceName, 'WhatsApp');
        assert.equal(second.items[0].body, 'See you at 6pm');
    } finally {
        clearExternalNotifications();
        if (prevBridgeUrl === undefined) delete process.env.ARIA_WIN_NOTIFICATIONS_URL;
        else process.env.ARIA_WIN_NOTIFICATIONS_URL = prevBridgeUrl;
        await new Promise((resolve) => server.close(resolve));
    }
});

test('formatNotificationDigest keeps toast concise without mid-word truncation and formats chat bullets', () => {
    const digest = formatNotificationDigest([
        {
            sourceName: 'Brave',
            title: 'Proton VPN',
            body: 'Connected to NL-FREE#222 in Amsterdam',
        },
        {
            sourceName: 'HP Audio Control',
            title: 'New audio device detected',
            body: 'You can personalize your listening profile using HP Audio Control. → Go to notification setting',
        },
        {
            sourceName: 'HP Audio Control',
            title: '',
            body: 'Enhance audio experience with HP Dynamic Audio extension for your Microsoft Edge',
        },
    ]);

    assert.ok(digest.toastText.length <= 148, `Expected toastText <= 148 chars, got ${digest.toastText.length}`);
    assert.ok(!/Go to notification setting/i.test(digest.toastText));
    assert.equal(digest.chatLines.length, 3);
    assert.match(digest.chatLines[0], /^- \*\*Brave:\*\*/);
});

test('extractSpokenDirective separates hidden <speak> text from visible chat output', () => {
    const parsed = extractSpokenDirective(
        'Here are your 3 tabs:\n- Brave\n<speak>You have three tabs open in Brave.</speak>'
    );
    assert.equal(parsed.displayText, 'Here are your 3 tabs:\n- Brave');
    assert.equal(parsed.spokenText, 'You have three tabs open in Brave.');
    assert.equal(
        buildNotificationSpokenSummary([
            { sourceName: 'Brave' },
            { sourceName: 'HP Audio Control' },
            { sourceName: 'HP Audio Control' },
        ]),
        'I sent a notification summarizing 3 notifications from Brave and HP Audio Control.'
    );
    assert.equal(
        formatIncomingNotificationSpeech({
            sourceName: 'WhatsApp',
            title: 'Alex',
            body: 'See you at 6pm',
        }),
        'You have a notification on WhatsApp from Alex: See you at 6pm'
    );
});

test('notification execution reads notifications instead of asking what to send when user asks to check them', async () => {
    const execution = new ExecutionLayer();
    const output = await execution._handleWindowsNotification({
        routeDecision: { featureParams: {} },
        rawInput: 'can u check my notification',
        enrichedPrompt: 'can u check my notification',
    });

    assert.notEqual(output, 'What should the Windows notification say?');
});

test('multi-step desktop sequences stay in desktop mode instead of being hijacked to parallel subagent', async () => {
    const prompt = 'open brave in spotify tab continue play the song and then switch to whatsapp web and check for new messages';
    const { route } = await routePrompt(prompt, {
        target_model: 'desktop',
        message_summary: 'multi_step_desktop_action',
        sub_tasks: ['open brave', 'play spotify', 'switch to whatsapp web'],
    });

    assert.equal(route.mode, 'desktop');
});

test('router fallback routes imperative multi-step desktop prompts to desktop instead of reactive', async () => {
    const router = new RouterLayer({ model: async () => null });
    const ctx = {
        enrichedPrompt: 'open brave in spotify tab continue play the song and then switch to whatsapp web',
        history: [],
    };
    await router.process(ctx);

    assert.equal(ctx.routeDecision.mode, 'desktop');
});

test('extractDirectives extracts both <speak> and <follow_up> tags while cleaning visible output', () => {
    const parsed = extractDirectives(
        'Opening Brave now.\n<speak>Opening Brave.</speak>\n<follow_up delay_seconds="4">check spotify tab in brave</follow_up>'
    );
    assert.equal(parsed.displayText, 'Opening Brave now.');
    assert.equal(parsed.spokenText, 'Opening Brave.');
    assert.deepEqual(parsed.followUp, { prompt: 'check spotify tab in brave', delaySeconds: 4 });
});
