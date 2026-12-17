/** Model-visible tools. Start tools are host-global; control tools are mounted per engaged tree. */
import { defineTool, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools';
import { OarSubagentError } from "./errors.js";
const GUIDANCE_SECTION = 'tool:oar-orchestrator:delegation';
const START_DESCRIPTION = (runtimeLabel, example) => `Start an independent ${runtimeLabel} subagent through OAR and return its name immediately. `
    + 'The subagent keeps its native prompt, tools, skills, MCP servers, model, and permissions. '
    + 'You can start several at once; they share the subagent concurrency limit. '
    + 'While it runs, you will receive a completion notice when its turn settles. '
    + 'Use `send_message` to steer it while it runs or to continue its conversation after it finishes. '
    + `Names look like ${example}. This subagent has no DSH Session: built-in list_agents/send_message cannot see it. `
    + 'After the first external subagent is started in a tree, the plugin\'s send_message, list_agents, and interrupt_agent tools become available from the next model step.';
/** A host-global start tool bound to one OAR runtime. */
export function createStartTool(options) {
    const { engine, runtime } = options;
    const label = runtime === 'codex' ? 'Codex' : 'Claude Code';
    const example = runtime === 'codex' ? 'codex-1' : 'claude-1';
    return defineTool({
        name: runtime === 'codex' ? 'subagent_oar_codex' : 'subagent_oar_claude_code',
        host: 'independent',
        guidance: {
            section: GUIDANCE_SECTION,
            order: 'TOOL_SUBAGENT',
            retirement: 'The OAR external subagent tools are no longer available. Their instructions no longer apply.',
            text: available => `Start external OAR subagents with ${available.map(name => `\`${name}\``).join(' or ')} together in one assistant message when the tasks are independent, then continue useful work while they run. Their concurrency limit is shared with local subagents. When only waiting for their results remains, end your turn instead of polling. Use \`list_agents\` to see the whole tree (local and external), and \`send_message\` to steer or continue any name it lists. External subagents have no DSH Session and cannot call DSH tools.`,
        },
        description: START_DESCRIPTION(label, example),
        parameters: {
            description: {
                type: 'string',
                required: true,
                description: 'A short (3-5 word) description of the delegated task, for display. Use the language of the user\'s current request.',
            },
            name: {
                type: 'string',
                description: `Optional short name, unique among the subagents this creator starts: lower-case letters, digits, and hyphens, starting with a letter, at most 32 characters; lead is reserved. Omitted names default to ${runtime}-1, ${runtime}-2, and so on.`,
            },
            prompt: {
                type: 'string',
                required: true,
                description: 'The complete task for the external subagent. It starts with an empty DSH context; include everything it needs. Its final answer is delivered in the completion notice.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    kind: { type: 'string', required: true, const: 'activation' },
                    name: { type: 'string', required: true },
                },
            },
            render: (_args, value) => [{ type: 'text', text: `started subagent ${value.name}` }],
            presentationMeta: (_args, value) => ({ kind: value.kind, name: value.name }),
        },
        isConcurrencySafe: () => true,
        async execute(args, exec) {
            const creator = exec.agent;
            if (creator === undefined)
                throw new ToolContextUnavailableError('the OAR start tool requires a calling agent (exec.agent was undefined)');
            if (options.enabled !== undefined && !options.enabled()) {
                throw new OarSubagentError('this runtime is disabled in the OAR external subagents settings', 'SUBAGENT_RUNTIME_UNAVAILABLE');
            }
            const result = await engine.startSubagent({
                creator,
                runtime,
                description: args.description,
                prompt: args.prompt,
                ...(args.name === undefined ? {} : { name: args.name }),
                policy: options.policy(),
                signal: exec.signal,
            });
            return { kind: 'activation', name: result.path };
        },
    });
}
const SEND_DESCRIPTION = 'Send a message to an agent in your subagent tree, local or external OAR. '
    + 'A running local agent receives it at its next step; an idle local agent starts a new turn. '
    + 'A running external subagent is steered at its next step; an idle external subagent resumes its saved native session and starts a new turn. '
    + 'Returns delivery confirmation. Use the names shown by list_agents.';
const LIST_DESCRIPTION = 'List your entire subagent tree: the root agent and all reachable continuable descendants, including yourself and external OAR subagents. '
    + 'Shared capacity reports running/limit; do not spawn more agents when capacity is limited. '
    + 'Rows carry names, descriptions, and status. A descendant\'s name is its path from the root, such as reviewer/checker. '
    + 'running means it is working; inactive means no turn is executing; it does not indicate task completion, success, or failure. '
    + 'corrupt, unsupported, or unavailable means this row\'s own descendants could not be read; the row itself is still a member you can message. '
    + 'You can message any other agent in the subagent tree. Use send_message to continue the conversation.';
const INTERRUPT_DESCRIPTION = 'Ask an agent in your subagent tree to stop its current work. This call returns without waiting for it to stop. '
    + 'A local subagent can continue its conversation later with send_message. '
    + 'For an external subagent, this interrupts its current native turn and keeps its native session resumable with send_message; it does not permanently end the conversation. '
    + 'Subagents it started will keep running.';
export function createSendMessageTool(engine) {
    return defineTool({
        name: 'send_message',
        host: 'independent',
        description: SEND_DESCRIPTION,
        parameters: {
            agent: { type: 'string', required: true, description: 'The name of another agent in your subagent tree, as shown by list_agents.' },
            message: { type: 'string', required: true, description: 'The message to deliver to the agent.' },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: { messageId: { type: 'string', required: true } },
            },
            render: (args, _value) => [{ type: 'text', text: `message delivered to agent ${args.agent}` }],
        },
        async execute(args, exec) {
            const caller = exec.agent;
            if (caller === undefined)
                throw new ToolContextUnavailableError('send_message requires a calling agent (exec.agent was undefined)');
            return engine.sendMessage(caller, args.agent, args.message, exec.signal);
        },
    });
}
export function createListAgentsTool(engine) {
    return defineTool({
        name: 'list_agents',
        host: 'independent',
        description: LIST_DESCRIPTION,
        parameters: {},
        isConcurrencySafe: () => true,
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    running: { type: 'integer', required: true },
                    limit: { type: 'integer', required: true },
                    agents: {
                        type: 'array',
                        required: true,
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                name: { type: 'string', required: true },
                                status: { type: 'string', required: true, enum: ['running', 'inactive', 'corrupt', 'unsupported', 'unavailable'] },
                                description: { type: 'string' },
                            },
                        },
                    },
                },
            },
            render: (_args, value) => [{
                    type: 'text',
                    text: [
                        `Subagent capacity: running=${value.running}, limit=${value.limit}`,
                        ...value.agents.map(entry => `${entry.name} [${entry.status}]${entry.description === undefined ? '' : ` — ${entry.description}`}`),
                    ].join('\n'),
                }],
        },
        async execute(_args, exec) {
            const caller = exec.agent;
            if (caller === undefined)
                throw new ToolContextUnavailableError('list_agents requires a calling agent (exec.agent was undefined)');
            return engine.listAgents(caller, exec.signal);
        },
    });
}
export function createInterruptAgentTool(engine) {
    return defineTool({
        name: 'interrupt_agent',
        host: 'independent',
        description: INTERRUPT_DESCRIPTION,
        parameters: {
            agent: { type: 'string', required: true, description: 'The name of another agent in your subagent tree, as shown by list_agents.' },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: { accepted: { type: 'boolean', required: true } },
            },
            render: (args, _value) => [{ type: 'text', text: `interrupt requested for agent ${args.agent}` }],
        },
        async execute(args, exec) {
            const caller = exec.agent;
            if (caller === undefined)
                throw new ToolContextUnavailableError('interrupt_agent requires a calling agent (exec.agent was undefined)');
            return engine.interruptAgent(caller, args.agent, exec.signal);
        },
    });
}
//# sourceMappingURL=tools.js.map