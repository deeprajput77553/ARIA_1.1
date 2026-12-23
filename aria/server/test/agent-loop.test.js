import assert from 'node:assert/strict';
import test from 'node:test';
import { ToolRegistry, AgentLoop } from '../src/agent/index.js';
import { ExecutionLayer } from '../src/layers/ExecutionLayer.js';
import { RouterLayer } from '../src/layers/RouterLayer.js';
import { bus, AGENT_EVENTS } from '../src/core/EventBus.js';

function makeMockCtx(rawInput = 'check tabs and notify me') {
    const toolCalls = [];
    return {
        rawInput,
        enrichedPrompt: rawInput,
        history: [],
        createdFiles: new Set(),
        workspaceDir: process.cwd(),
        routeDecision: { mode: 'agent', complexity: 'high', intent: 'multi_tool', extraPrompt: '' },
        spokenText: '',
        followUp: null,
        toolCalls,
        recordToolCall(name, args, result) {
            toolCalls.push({ name, args, result });
        },
    };
}

test('ToolRegistry validates required parameters and rejects unknown tools', async () => {
    const registry = new ToolRegistry();
    registry.register({
        name: 'echo_msg',
        description: 'Echoes a required message.',
        parameters: {
            type: 'object',
            properties: { message: { type: 'string', description: 'Message' } },
            required: ['message'],
        },
        async execute({ message }) {
            return { ok: true, output: `echo:${message}` };
        },
    });

    const missing = await registry.execute('echo_msg', {});
    assert.equal(missing.ok, false);
    assert.match(missing.output, /Missing required parameter "message"/);

    const unknown = await registry.execute('does_not_exist', {});
    assert.equal(unknown.ok, false);
    assert.match(unknown.output, /Unknown tool/);

    const valid = await registry.execute('echo_msg', { message: 'hello' });
    assert.equal(valid.ok, true);
    assert.equal(valid.output, 'echo:hello');
});

test('AgentLoop executes independent tool calls in parallel and emits agent:step events', async () => {
    const registry = new ToolRegistry();
    const active = [];
    let maxConcurrent = 0;

    for (const toolName of ['list_browser_tabs', 'send_notification']) {
        registry.register({
            name: toolName,
            description: `Mock ${toolName}`,
            parameters: { type: 'object', properties: {}, required: [] },
            async execute() {
                active.push(toolName);
                maxConcurrent = Math.max(maxConcurrent, active.length);
                await new Promise((r) => setTimeout(r, 25));
                active.splice(active.indexOf(toolName), 1);
                return { ok: true, output: `${toolName}:ok` };
            },
        });
    }

    const stepEvents = [];
    const unsub = bus.on(AGENT_EVENTS.AGENT_STEP, (evt) => stepEvents.push(evt.payload));

    let callCount = 0;
    const loop = new AgentLoop({
        toolRegistry: registry,
        callStepFn: async (messages) => {
            callCount++;
            if (callCount === 1) {
                return {
                    content: '',
                    toolCalls: [
                        { id: 'c1', name: 'list_browser_tabs', arguments: '{}' },
                        { id: 'c2', name: 'send_notification', arguments: '{}' },
                    ],
                };
            }
            const toolMsgs = messages.filter((m) => m.role === 'tool');
            assert.equal(toolMsgs.length, 2);
            return { content: 'Checked tabs and sent notification.', toolCalls: [] };
        },
    });

    try {
        const ctx = makeMockCtx();
        const result = await loop.run(ctx);
        assert.equal(maxConcurrent, 2, 'Expected independent tool calls to run concurrently');
        assert.equal(result.output, 'Checked tabs and sent notification.');
        assert.equal(result.steps, 2);
        assert.equal(result.toolCallsExecuted.length, 2);
        assert.ok(stepEvents.some((e) => e.phase === 'thinking'));
        assert.ok(stepEvents.some((e) => e.phase === 'executing'));
        assert.ok(stepEvents.some((e) => e.phase === 'done'));
    } finally {
        unsub();
    }
});

test('AgentLoop chains sequential calls, passes executionLayer, sets ctx.spokenText, and extracts followUp', async () => {
    const registry = new ToolRegistry();
    let seenExecutionLayer = null;
    const stubExecLayer = { tag: 'stub-exec-layer' };

    registry.register({
        name: 'speak',
        description: 'Sets spoken sentence',
        parameters: {
            type: 'object',
            properties: { text: { type: 'string', description: 'Speech' } },
            required: ['text'],
        },
        async execute({ text }, { ctx, executionLayer }) {
            seenExecutionLayer = executionLayer;
            ctx.spokenText = text;
            return { ok: true, output: `Speech set: ${text}` };
        },
    });

    let step = 0;
    const loop = new AgentLoop({
        toolRegistry: registry,
        executionLayer: stubExecLayer,
        callStepFn: async () => {
            step++;
            if (step === 1) {
                return {
                    content: '',
                    toolCalls: [{ id: 's1', name: 'speak', arguments: { text: 'I found two open tabs.' } }],
                };
            }
            return {
                content: '1. Spotify\n2. WhatsApp\n<follow_up delay_seconds="5">check unread whatsapp messages</follow_up>',
                toolCalls: [],
            };
        },
    });

    const ctx = makeMockCtx();
    const result = await loop.run(ctx);
    assert.equal(seenExecutionLayer, stubExecLayer);
    assert.equal(ctx.spokenText, 'I found two open tabs.');
    assert.equal(result.output, '1. Spotify\n2. WhatsApp');
    assert.deepEqual(result.followUp, { prompt: 'check unread whatsapp messages', delaySeconds: 5 });
});

test('AgentLoop loop guard blocks identical repeated tool calls past 2 attempts', async () => {
    const registry = new ToolRegistry();
    let execCount = 0;
    registry.register({
        name: 'ping_tool',
        description: 'Ping',
        parameters: { type: 'object', properties: { target: { type: 'string' } }, required: [] },
        async execute() {
            execCount++;
            return { ok: true, output: `pong-${execCount}` };
        },
    });

    let turn = 0;
    const loop = new AgentLoop({
        toolRegistry: registry,
        maxSteps: 5,
        callStepFn: async (messages) => {
            turn++;
            if (turn <= 3) {
                return {
                    content: '',
                    toolCalls: [{ id: `p${turn}`, name: 'ping_tool', arguments: { target: 'same' } }],
                };
            }
            const lastTool = messages.filter((m) => m.role === 'tool').at(-1);
            assert.match(lastTool.content, /Loop guard/);
            return { content: 'Stopped after loop guard.', toolCalls: [] };
        },
    });

    const result = await loop.run(makeMockCtx());
    assert.equal(execCount, 2);
    assert.equal(result.output, 'Stopped after loop guard.');
});

test('AgentLoop stops cleanly when AbortSignal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const loop = new AgentLoop({
        toolRegistry: new ToolRegistry(),
        callStepFn: async () => {
            throw new Error('Should not call model when aborted');
        },
    });
    const ctx = makeMockCtx();
    ctx.signal = controller.signal;
    const result = await loop.run(ctx);
    assert.equal(result.aborted, true);
    assert.equal(result.output, 'Task cancelled.');
});

test('ExecutionLayer routes mode "agent" through AgentLoop and forwards spokenText/followUp', async () => {
    const stubLoop = {
        async run(ctx) {
            ctx.recordToolCall('list_browser_tabs', {}, '2 tabs');
            return {
                output: 'You have 2 tabs open and I notified you.',
                spokenText: 'Two tabs open.',
                followUp: { prompt: 'follow up check', delaySeconds: 3 },
            };
        },
    };
    const execution = new ExecutionLayer({ agentLoop: stubLoop });
    const ctx = makeMockCtx();
    await execution.process(ctx);

    assert.equal(ctx.finalOutput, 'You have 2 tabs open and I notified you.');
    assert.equal(ctx.spokenText, 'Two tabs open.');
    assert.deepEqual(ctx.followUp, { prompt: 'follow up check', delaySeconds: 3 });
    assert.equal(ctx.toolCalls.length, 1);
});

test('RouterLayer supports agent mode, reroutes tool sub_tasks to agent, and keeps pure research on subagent', async () => {
    const routeWith = async (prompt, payload) => {
        const router = new RouterLayer({ model: async () => JSON.stringify(payload) });
        const ctx = { enrichedPrompt: prompt, history: [] };
        await router.process(ctx);
        return ctx.routeDecision;
    };

    const explicitAgent = await routeWith('check my tabs and send a notification', {
        target_model: 'agent',
        complexity: 'high',
        message_summary: 'tabs_and_notification',
        confidence: 0.95,
    });
    assert.equal(explicitAgent.mode, 'agent');

    const toolSubtasks = await routeWith('check tabs and notify me', {
        target_model: 'reactive',
        complexity: 'high',
        message_summary: 'multi_tool',
        sub_tasks: ['check browser tabs', 'send a Windows notification'],
    });
    assert.equal(toolSubtasks.mode, 'agent');

    const pureResearch = await routeWith('compare Python and Rust', {
        target_model: 'reactive',
        complexity: 'high',
        message_summary: 'research_compare',
        sub_tasks: ['summarize Python strengths', 'summarize Rust strengths'],
    });
    assert.equal(pureResearch.mode, 'subagent');

    const fallbackRouter = new RouterLayer({ model: async () => null });
    const fallbackCtx = { enrichedPrompt: 'check my other tabs and send me a notification', history: [] };
    await fallbackRouter.process(fallbackCtx);
    assert.equal(fallbackCtx.routeDecision.mode, 'agent');
});
