import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getRecordedSuccessfulModelRtt } from '../../src/utils/modelTelemetry.js';
import { findUniqueOcrTarget, isGenericPlayTarget, resolveClickTarget, windowIdentityMatches } from '../src/desktop/DesktopTargetResolver.js';
import { formatTabListReport } from '../src/desktop/TabReport.js';
import { pruneCaptureFiles } from '../src/vision/ScreenCapture.js';
import { toScreenOcrElements } from '../src/vision/VisionCoordinates.js';
import { VisionPermissions } from '../src/vision/VisionPermissions.js';
import { UIAutomationService } from '../src/desktop/UIAutomationService.js';

test('vision preferences survive disable and re-enable', () => {
    const permissions = new VisionPermissions();
    permissions.enable({
        allowLocalOcr: false,
        allowCloudOcr: false,
        allowCloudVision: false,
        captureMode: 'monitor',
        persistCaptures: true,
    });

    permissions.disable();
    const restored = permissions.enable();

    assert.equal(restored.allowLocalOcr, false);
    assert.equal(restored.allowCloudOcr, false);
    assert.equal(restored.allowCloudVision, false);
    assert.equal(restored.captureMode, 'monitor');
    assert.equal(restored.persistCaptures, true);
});

test('capture pruning removes old capture pairs and leaves unrelated files', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aria-capture-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const expired = path.join(dir, 'capture_100_ab12cd.png');
    const expiredJpg = path.join(dir, 'capture_100_ab12cd_vlm.jpg');
    const retained = path.join(dir, 'capture_200_ef34ab.png');
    const unrelated = path.join(dir, 'notes.txt');
    for (const file of [expired, expiredJpg, retained, unrelated]) fs.writeFileSync(file, 'x');
    fs.utimesSync(expired, new Date(0), new Date(0));
    fs.utimesSync(expiredJpg, new Date(0), new Date(0));

    const removed = pruneCaptureFiles(dir, { maxCaptures: 10, maxAgeMs: 1000, now: 10_000 });

    assert.equal(removed, 2);
    assert.equal(fs.existsSync(expired), false);
    assert.equal(fs.existsSync(expiredJpg), false);
    assert.equal(fs.existsSync(retained), true);
    assert.equal(fs.existsSync(unrelated), true);
});

test('click grounding requires a live enabled UIA target and matching window identity', () => {
    const service = new UIAutomationService();
    const elements = [
        { name: 'Submit', controlType: 'Button', centerX: 120, centerY: 80, isEnabled: true },
        { name: 'Delete', controlType: 'Button', centerX: 140, centerY: 80, isEnabled: false },
    ];

    assert.deepEqual(
        resolveClickTarget({ action: 'click', target: { name: 'Submit' } }, elements, service).x,
        120
    );
    assert.equal(resolveClickTarget({ action: 'click', target: { name: 'Delete' } }, elements, service), null);
    assert.equal(
        resolveClickTarget({ action: 'click', target: { name: 'Different' }, x: 120, y: 80 }, elements, service),
        null
    );
    assert.equal(
        resolveClickTarget(
            { action: 'click', target: { name: 'Open' } },
            [
                { name: 'Open File', controlType: 'Button', centerX: 10, centerY: 10, isEnabled: true },
                { name: 'Open Folder', controlType: 'Button', centerX: 20, centerY: 10, isEnabled: true },
            ],
            service
        ),
        null
    );
    assert.equal(
        resolveClickTarget(
            { action: 'click', x: 10, y: 10 },
            [
                { name: 'One', controlType: 'Button', centerX: 10, centerY: 10, isEnabled: true },
                { name: 'Two', controlType: 'Button', centerX: 20, centerY: 10, isEnabled: true },
            ],
            service
        ),
        null
    );
    assert.equal(
        resolveClickTarget(
            { action: 'click', target: 'Play', x: 402, y: 102, groundedBy: 'verified-coord' },
            [
                { name: 'Play', controlType: 'Button', centerX: 100, centerY: 100, isEnabled: true },
                { name: 'Play', controlType: 'Button', centerX: 400, centerY: 100, isEnabled: true },
            ],
            service
        ).x,
        400
    );
    assert.equal(windowIdentityMatches({ handle: '0x10', pid: 7 }, { windowHandle: '16', processId: 7 }), true);
    assert.equal(windowIdentityMatches({ handle: '0x10', pid: 7 }, { windowHandle: '17', processId: 7 }), false);
});

test('generic Play labels are rejected for specific track targeting', () => {
    assert.equal(isGenericPlayTarget({ action: 'click', target: 'Play' }), true);
    assert.equal(isGenericPlayTarget({ action: 'click_element', target: 'Play button' }), true);
    assert.equal(isGenericPlayTarget({ action: 'click_element', target: 'Play Out of Focus' }), false);
    assert.equal(isGenericPlayTarget({ action: 'hotkey', keys: ['space'] }), false);
});

test('OCR target grounding resolves a unique phrase and rejects ambiguity', () => {
    const elements = [
        { text: 'Sign', x: 10, y: 20, width: 25, height: 10, lineIndex: 0 },
        { text: 'in', x: 38, y: 20, width: 10, height: 10, lineIndex: 0 },
        { text: 'Search', x: 100, y: 20, width: 40, height: 10, lineIndex: 0 },
        { text: 'Search', x: 200, y: 20, width: 40, height: 10, lineIndex: 1 },
    ];

    assert.deepEqual(findUniqueOcrTarget(elements, 'Sign in'), { x: 29, y: 25 });
    assert.equal(findUniqueOcrTarget(elements, 'Search'), null);
    assert.equal(findUniqueOcrTarget([
        { text: 'OK', x: 1, y: 1, width: 10, height: 10, lineIndex: 0 },
        { text: 'OK', x: 20, y: 1, width: 10, height: 10, lineIndex: 0 },
    ], 'OK'), null);
});

test('OCR bounds map crop-relative coordinates into screen coordinates', () => {
    assert.deepEqual(
        toScreenOcrElements([{ text: 'OK', x: 5, y: 8, width: 10, height: 12 }], { x: 100, y: 200 })[0],
        { text: 'OK', x: 105, y: 208, width: 10, height: 12 }
    );
});

test('tab reports summarize count, grouping, and private status', () => {
    const tabs = [
        { browser: 'chrome', hwnd: 1, windowTitle: 'Work', name: 'Docs', isSelected: true },
        { browser: 'chrome', hwnd: 1, windowTitle: 'Work', name: 'Mail', isPrivate: true },
        { browser: 'edge', hwnd: 2, windowTitle: 'Other', name: 'News' },
    ];

    const report = formatTabListReport(tabs);
    assert.match(report, /3 tabs open/);
    assert.match(report, /Chrome \(2\)/);
    assert.match(report, /1 private/);
    assert.match(report, /Mail \*\(Private\)\*/);
});

test('model RTT uses successful-call weighted recorded latency only', () => {
    assert.equal(getRecordedSuccessfulModelRtt([
        { avgLatencyMs: 100, successes: 2, inPool: true },
        { avgLatencyMs: 400, successes: 1, inPool: true },
        { avgLatencyMs: 900, successes: 10, inPool: false },
    ]), 200);
    assert.equal(getRecordedSuccessfulModelRtt([{ avgLatencyMs: 100, successes: 0 }]), null);
});
