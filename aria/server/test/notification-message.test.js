import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveNotificationMessage } from '../src/utils/NotificationMessage.js';

test('resolves the user-name placeholder from the saved profile', () => {
    assert.equal(
        resolveNotificationMessage('Hello {my name}', 'Deep Rajput'),
        'Hello Deep Rajput'
    );
});

test('resolves repeated placeholders case-insensitively and preserves replacement text', () => {
    assert.equal(
        resolveNotificationMessage('Hi {MY NAME}; hello { my name }', 'Alex $1'),
        'Hi Alex $1; hello Alex $1'
    );
});

test('leaves ordinary text unchanged and rejects an unresolved name placeholder', () => {
    assert.equal(resolveNotificationMessage('Hello Aria', ''), 'Hello Aria');
    assert.equal(resolveNotificationMessage('Hello {my name}', ''), null);
});
