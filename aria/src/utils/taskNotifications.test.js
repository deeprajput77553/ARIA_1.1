import test from 'node:test';
import assert from 'node:assert/strict';
import { announceTaskUpdate } from './taskNotifications.js';

function createBrowser({ hidden = true, permission = 'granted' } = {}) {
    const calls = { notifications: [], speech: [], focused: false };

    class MockNotification {
        constructor(title, options) {
            this.title = title;
            this.options = options;
            calls.notifications.push(this);
        }

        close() {}
    }
    MockNotification.permission = permission;

    class MockUtterance {
        constructor(text) {
            this.text = text;
        }
    }

    return {
        calls,
        browser: {
            document: { hidden },
            Notification: MockNotification,
            SpeechSynthesisUtterance: MockUtterance,
            speechSynthesis: { speak: (utterance) => calls.speech.push(utterance) },
            focus: () => { calls.focused = true; },
        },
    };
}

test('announces task updates with a desktop notification and speech while hidden', () => {
    const { browser, calls } = createBrowser();
    const result = announceTaskUpdate({
        title: 'Aria task complete',
        body: 'Aria finished your task.',
        desktopNotifications: true,
        spokenAlerts: true,
        rate: 1.2,
        pitch: 0.9,
    }, browser);

    assert.equal(result.notificationShown, true);
    assert.equal(result.speechQueued, true);
    assert.equal(calls.notifications.length, 1);
    assert.equal(calls.notifications[0].options.body, 'Aria finished your task.');
    assert.equal(calls.notifications[0].options.icon, '/aria-star.png');
    assert.equal(calls.speech[0].text, 'Aria finished your task.');
    assert.equal(calls.speech[0].rate, 1.2);
    assert.equal(calls.speech[0].pitch, 0.9);
});

test('does not announce while the app is visible', () => {
    const { browser, calls } = createBrowser({ hidden: false });
    const result = announceTaskUpdate({
        title: 'Aria task complete',
        body: 'Aria finished your task.',
        desktopNotifications: true,
        spokenAlerts: true,
    }, browser);

    assert.equal(result.notificationShown, false);
    assert.equal(result.speechQueued, false);
    assert.equal(calls.notifications.length, 0);
    assert.equal(calls.speech.length, 0);
});

test('respects disabled alerts and missing notification permission', () => {
    const { browser, calls } = createBrowser({ permission: 'denied' });
    const result = announceTaskUpdate({
        title: 'Aria task complete',
        body: 'Aria finished your task.',
        desktopNotifications: true,
        spokenAlerts: false,
    }, browser);

    assert.equal(result.notificationShown, false);
    assert.equal(result.speechQueued, false);
    assert.equal(calls.notifications.length, 0);
    assert.equal(calls.speech.length, 0);
});

test('speaks while visible when speakWhenVisible is enabled without showing desktop notification', () => {
    const { browser, calls } = createBrowser({ hidden: false });
    const result = announceTaskUpdate({
        title: 'Aria task complete',
        body: 'Aria finished your task.',
        desktopNotifications: true,
        spokenAlerts: true,
        speakWhenVisible: true,
    }, browser);

    assert.equal(result.notificationShown, false);
    assert.equal(result.speechQueued, true);
    assert.equal(calls.notifications.length, 0);
    assert.equal(calls.speech.length, 1);
    assert.equal(calls.speech[0].text, 'Aria finished your task.');
});
