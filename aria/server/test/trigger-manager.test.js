import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TriggerManager } from '../src/core/TriggerManager.js';

test('time trigger waits for delay and calls wakeFn + notifyFn', async () => {
    const tm = new TriggerManager();
    const events = [];
    tm.configure({
        wakeFn: (reason) => events.push(['wake', reason]),
        notifyFn: (msg) => events.push(['notify', msg]),
    });

    const t = tm.scheduleTimeTrigger({
        delayMs: 280,
        actionType: 'notification',
        message: '10s test toast',
    });

    assert.equal(tm.hasActiveTriggers(), true);
    assert.equal(events.length, 0, 'must not fire immediately');

    await new Promise(r => setTimeout(r, 420));

    assert.equal(events.length, 2);
    assert.equal(events[0][0], 'wake');
    assert.equal(events[0][1], `trigger:${t.id}`);
    assert.deepEqual(events[1], ['notify', '10s test toast']);
    assert.equal(tm.hasActiveTriggers(), false);
});

test('cancelled trigger does not fire', async () => {
    const tm = new TriggerManager();
    let fired = false;
    tm.configure({ notifyFn: () => { fired = true; } });

    const t = tm.scheduleTimeTrigger({
        delayMs: 260,
        actionType: 'notification',
        message: 'should not fire',
    });
    assert.equal(tm.cancelTrigger(t.id), true);

    await new Promise(r => setTimeout(r, 340));
    assert.equal(fired, false);
});

test('condition trigger (file_exists) wakes and executes prompt when satisfied', async () => {
    const tm = new TriggerManager();
    const tmpFile = path.join(os.tmpdir(), `aria-trigger-test-${Date.now()}.txt`);
    const calls = [];
    tm.configure({
        wakeFn: (reason) => calls.push(['wake', reason]),
        runPromptFn: (prompt) => calls.push(['prompt', prompt]),
    });

    const t = tm.scheduleConditionTrigger({
        condition: { type: 'file_exists', target: tmpFile },
        actionType: 'prompt',
        prompt: 'Check the new file',
    });

    // Manually trigger poll once before file exists
    await tm._pollConditions();
    assert.equal(calls.length, 0);

    fs.writeFileSync(tmpFile, 'ready', 'utf8');
    try {
        await tm._pollConditions();
        assert.equal(calls.length, 2);
        assert.equal(calls[0][1], `trigger:${t.id}`);
        assert.deepEqual(calls[1], ['prompt', 'Check the new file']);
    } finally {
        tm.clearAll();
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
});
