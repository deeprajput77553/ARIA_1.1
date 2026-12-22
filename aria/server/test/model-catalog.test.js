import assert from 'node:assert/strict';
import test from 'node:test';
import { createNvidiaModelEntries, limitCandidatesByProvider } from '../src/layers/ModelCatalog.js';
import {
    buildFallbackCandidates,
    isNetworkFailure,
    MODELS,
    modelScoreManager,
    ROLE_FALLBACK_POOLS,
} from '../src/layers/OutputLayer.js';
import { rankModelsByReliability } from '../../src/utils/modelCatalog.js';

test('NVIDIA catalog keeps every unique API model and marks non-chat endpoints', () => {
    const models = createNvidiaModelEntries({
        data: [
            { id: 'vendor/chat-model' },
            { id: 'vendor/embed-model' },
            { id: 'vendor/chat-model' },
            { id: '' },
        ],
    });

    assert.deepEqual(models.map(model => model.name), ['vendor/chat-model', 'vendor/embed-model']);
    assert.equal(models[0].supportsChat, true);
    assert.equal(models[1].supportsChat, false);
    assert.equal(models[1].catalogSource, 'api');
});

test('NVIDIA attempt limit preserves ranking and leaves local fallbacks intact', () => {
    const candidates = [
        ...Array.from({ length: 5 }, (_, index) => ({ provider: 'nvidia', model: `cloud-${index}` })),
        { provider: 'ollama', model: 'local:latest' },
    ];

    assert.deepEqual(
        limitCandidatesByProvider(candidates, { nvidia: 3 }).map(candidate => candidate.model),
        ['cloud-0', 'cloud-1', 'cloud-2', 'local:latest']
    );
});

test('model selector ranks successful models first and cooling models last', () => {
    const models = [
        { name: 'cloud-unknown', provider: 'nvidia' },
        { name: 'cloud-slow', provider: 'nvidia' },
        { name: 'cloud-reliable', provider: 'nvidia' },
    ];
    const scores = [
        { provider: 'nvidia', role: 'ROUTER', model: 'cloud-slow', score: 40, successes: 0, failures: 3, cooldownRemainingSec: 60 },
        { provider: 'nvidia', role: 'ROUTER', model: 'cloud-reliable', score: 91, successes: 5, failures: 1 },
    ];

    assert.deepEqual(
        rankModelsByReliability(models, scores, 'ROUTER').map(model => model.name),
        ['cloud-reliable', 'cloud-unknown', 'cloud-slow']
    );
});

test('preferred default model leads same-provider candidates when healthy', () => {
    const ranked = modelScoreManager.rankCandidates([
        { provider: 'nvidia', model: 'test-default-model', tierIndex: 3 },
        { provider: 'nvidia', model: 'test-fallback-model', tierIndex: 0 },
    ], 'PREFERENCE_TEST', 'nvidia', 'test-default-model');

    assert.equal(ranked[0].model, 'test-default-model');
});

test('desktop fallback candidates stay within the configured desktop pool', () => {
    const candidates = buildFallbackCandidates({
        model: MODELS.DESKTOP,
        role: 'DESKTOP',
        nvKey: 'configured',
        preferModel: true,
    });
    const configuredModels = new Set([MODELS.DESKTOP, ...ROLE_FALLBACK_POOLS.DESKTOP]);

    assert.ok(candidates.length > 0);
    assert.ok(candidates.every(candidate => configuredModels.has(candidate.model)));
    assert.equal(candidates[0].model, MODELS.DESKTOP);
});

test('network classifier recognizes fetch and DNS failures', () => {
    assert.equal(isNetworkFailure(new Error('fetch failed')), true);
    assert.equal(isNetworkFailure(Object.assign(new Error('connect failed'), {
        cause: { code: 'ENOTFOUND' },
    })), true);
    assert.equal(isNetworkFailure(new Error('HTTP 404: model not found')), false);
});
