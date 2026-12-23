// src/agent/AgentLoop.js
// Unified ReAct tool-calling loop for Aria.
// Runs multi-step & parallel tool execution against ToolRegistry until the LLM
// emits a final answer, hits maxSteps, detects a repeated-call loop, or aborts.

import Logger from '../utils/Logger.js';
import { bus, AGENT_EVENTS } from '../core/EventBus.js';
import { extractDirectives } from '../utils/SpokenSummary.js';
import { callAgentStepWithTools } from '../layers/OutputLayer.js';

function normalizeToolCallArgs(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try {
        const parsed = JSON.parse(String(raw));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

export class AgentLoop {
    constructor({ toolRegistry, executionLayer = null, callStepFn = callAgentStepWithTools, maxSteps = 8 } = {}) {
        this.toolRegistry = toolRegistry;
        this.executionLayer = executionLayer;
        this.callStepFn = callStepFn;
        this.maxSteps = maxSteps;
    }

    _buildSystemPrompt(ctx) {
        const catalog = this.toolRegistry.toPromptCatalog();
        const extra = ctx?.routeDecision?.extraPrompt ? `\nHint: ${ctx.routeDecision.extraPrompt}` : '';
        return [
            'You are Aria, an autonomous local Windows AI assistant executing tasks through a structured tool-calling loop.',
            'Available tools:',
            catalog,
            '',
            'OPERATING RULES:',
            '1. Call tools to inspect real state and perform actions — NEVER pretend you opened an app, checked tabs, read notifications, or sent a toast without calling the tool first.',
            '2. You may emit MULTIPLE independent tool calls in the same step to run them in parallel.',
            '3. Chain dependent steps sequentially: inspect the real tool output first, then decide the next tool call.',
            '4. If a requested tab or app is not open yet, call desktop_task to open it directly instead of giving up.',
            '5. Use the `speak` tool (or append <speak>one short natural sentence</speak>) when your written answer contains lists, URLs, or detailed output.',
            '6. Be concise, accurate, and grounded strictly in tool results.',
            extra,
        ].filter(Boolean).join('\n');
    }

    async run(ctx, { systemPrompt = null } = {}) {
        const tools = this.toolRegistry.toOpenAITools();
        const toolCatalog = this.toolRegistry.toPromptCatalog();
        const messages = [
            { role: 'system', content: systemPrompt || this._buildSystemPrompt(ctx) },
            ...((ctx?.history || []).slice(-6).map((m) => ({
                role: m.role === 'assistant' ? 'assistant' : 'user',
                content: String(m.content || ''),
            }))),
            { role: 'user', content: String(ctx?.enrichedPrompt || ctx?.rawInput || '') },
        ];

        const seenCalls = new Map();
        const toolCallsExecuted = [];
        let lastToolOutput = '';

        for (let step = 1; step <= this.maxSteps; step++) {
            if (ctx?.signal?.aborted) {
                return { output: 'Task cancelled.', spokenText: ctx?.spokenText || '', followUp: null, steps: step - 1, toolCallsExecuted, aborted: true };
            }

            bus.emit(AGENT_EVENTS.AGENT_STEP, {
                step,
                maxSteps: this.maxSteps,
                phase: 'thinking',
                detail: step === 1 ? 'Planning tool calls...' : `Step ${step}: analyzing tool results...`,
            });

            const response = await this.callStepFn(messages, tools, {
                signal: ctx?.signal,
                toolCatalog,
            });

            if (!response || response.aborted) {
                const msg = response?.aborted
                    ? 'Task cancelled.'
                    : (lastToolOutput || 'I could not complete the request because the AI model did not respond.');
                return { output: msg, spokenText: ctx?.spokenText || '', followUp: null, steps: step, toolCallsExecuted, aborted: Boolean(response?.aborted) };
            }

            const rawToolCalls = Array.isArray(response.toolCalls) ? response.toolCalls : [];
            if (rawToolCalls.length === 0) {
                const rawText = String(response.content || lastToolOutput || 'Done.').trim();
                const { displayText, spokenText, followUp } = extractDirectives(rawText);
                const finalSpoken = String(ctx?.spokenText || spokenText || '').trim();
                if (ctx && finalSpoken) ctx.spokenText = finalSpoken;
                if (ctx && followUp) ctx.followUp = followUp;
                bus.emit(AGENT_EVENTS.AGENT_STEP, {
                    step,
                    maxSteps: this.maxSteps,
                    phase: 'done',
                    detail: `Completed in ${step} step(s)`,
                });
                return {
                    output: displayText || rawText,
                    spokenText: finalSpoken,
                    followUp,
                    steps: step,
                    toolCallsExecuted,
                    aborted: false,
                };
            }

            // Record assistant tool_calls turn in OpenAI format
            const normalizedCalls = rawToolCalls.map((tc, idx) => ({
                id: tc.id || `call_${step}_${idx + 1}`,
                name: tc.name || tc.function?.name || '',
                args: normalizeToolCallArgs(tc.arguments ?? tc.args ?? tc.function?.arguments),
            }));

            messages.push({
                role: 'assistant',
                content: response.content || null,
                tool_calls: normalizedCalls.map((c) => ({
                    id: c.id,
                    type: 'function',
                    function: { name: c.name, arguments: JSON.stringify(c.args) },
                })),
            });

            // Loop guard: block repeating the exact same (tool, args) more than twice
            const runnable = [];
            const blocked = [];
            for (const call of normalizedCalls) {
                const sig = `${call.name}:${JSON.stringify(call.args)}`;
                const count = (seenCalls.get(sig) || 0) + 1;
                seenCalls.set(sig, count);
                if (count > 2) {
                    blocked.push({
                        call,
                        result: {
                            ok: false,
                            output: `Loop guard: skipped repeated call ${call.name} with identical arguments. Summarize progress or pick a different approach.`,
                        },
                    });
                } else {
                    runnable.push(call);
                }
            }

            bus.emit(AGENT_EVENTS.AGENT_STEP, {
                step,
                maxSteps: this.maxSteps,
                phase: 'executing',
                tools: runnable.map((c) => c.name),
                detail: runnable.length
                    ? `Running: ${runnable.map((c) => c.name).join(', ')}`
                    : 'Loop guard triggered',
            });

            // Execute independent tool calls in parallel
            const executed = await Promise.all(
                runnable.map(async (call) => {
                    const result = await this.toolRegistry.execute(call.name, call.args, {
                        ctx,
                        executionLayer: this.executionLayer,
                    });
                    return { call, result };
                })
            );

            for (const { call, result } of [...executed, ...blocked]) {
                toolCallsExecuted.push({ tool: call.name, args: call.args, ok: result.ok });
                if (result.output) lastToolOutput = result.output;
                messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    name: call.name,
                    content: String(result.output || (result.ok ? 'OK' : 'Failed')).slice(0, 4000),
                });
            }

            Logger.info(`[AgentLoop] Step ${step}/${this.maxSteps}: executed ${executed.length} tool(s)${blocked.length ? ` (${blocked.length} blocked by loop guard)` : ''}`);
        }

        const fallbackOut = lastToolOutput || 'Reached the maximum number of tool-calling steps.';
        return {
            output: fallbackOut,
            spokenText: ctx?.spokenText || '',
            followUp: null,
            steps: this.maxSteps,
            toolCallsExecuted,
            aborted: false,
        };
    }
}

export default AgentLoop;
