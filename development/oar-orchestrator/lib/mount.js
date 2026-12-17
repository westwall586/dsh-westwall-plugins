import { createScope } from '@deepseek-ai/dsh-scope';
import { createInterruptAgentTool, createListAgentsTool, createSendMessageTool } from "./tools.js";
const PREFIX = '[dsh-oar-orchestrator]';
export class ControlMounts {
    ctx;
    engine;
    mounted = new Map();
    disposers = [];
    constructor(ctx, engine) {
        this.ctx = ctx;
        this.engine = engine;
    }
    /** Install the three control tools for one engaged Agent. Never throws into an Agent lifecycle event. */
    ensure(agent, quiet = false) {
        try {
            const root = this.ctx.subagents.rootOf(agent);
            if (!this.engine.hasPublishedHandle(root.id))
                return;
            const existing = this.mounted.get(agent.id);
            if (existing?.agent === agent)
                return;
            if (existing !== undefined) {
                this.mounted.delete(agent.id);
                void existing.scope.dispose().catch(() => undefined);
            }
            const scope = createScope(agent.ctx, agent);
            try {
                scope.ctx.tools.register(createSendMessageTool(this.engine));
                scope.ctx.tools.register(createListAgentsTool(this.engine));
                scope.ctx.tools.register(createInterruptAgentTool(this.engine));
            }
            catch (error) {
                void scope.dispose().catch(() => undefined);
                throw error;
            }
            this.mounted.set(agent.id, { agent, scope });
            scope.ctx.effect(() => () => {
                const current = this.mounted.get(agent.id);
                if (current?.scope === scope)
                    this.mounted.delete(agent.id);
            }, 'oar-orchestrator.agent-tools');
        }
        catch (error) {
            if (!quiet)
                console.warn(`${PREFIX} could not mount control tools for agent ${agent.id}:`, error);
        }
    }
    ensureIfResolvable(agent, quiet = false) {
        try {
            this.ensure(agent, quiet);
        }
        catch (error) {
            if (!quiet)
                console.warn(`${PREFIX} control tool sync failed for ${agent.id}:`, error);
        }
    }
    getAgent(id) {
        return this.ctx.agents.get(id);
    }
    /** Reconcile every idle agent in a tree after its first published external handle. */
    reconcileIdleTree(rootSessionId) {
        for (const agent of this.ctx.agents.list()) {
            if (agent.status === 'running')
                continue;
            try {
                if (this.ctx.subagents.rootOf(agent).id !== rootSessionId)
                    continue;
            }
            catch {
                continue;
            }
            this.ensureIfResolvable(agent);
        }
    }
    /** Scan already-live Agents after the plugin (re)loads; running steps wait for their next safe point. */
    reconcileIdleAll() {
        for (const agent of this.ctx.agents.list()) {
            if (agent.status === 'running')
                continue;
            this.ensureIfResolvable(agent);
        }
    }
    start() {
        const onCreated = (payload) => {
            const agent = payload.agent;
            if (agent.session.header.origin === 'subagent') {
                // Fresh local children are announced before the manager's resident.set:
                // rootOf is expected to throw here and subagent/start mounts them later.
                try {
                    this.ensure(agent, true);
                }
                catch { /* expected pre-resident gap */ }
            }
            else {
                this.ensureIfResolvable(agent);
            }
            return undefined;
        };
        const onSubagentStart = (info) => {
            if (!info.local)
                return;
            const agent = this.getAgent(info.id);
            if (agent !== undefined)
                this.ensureIfResolvable(agent);
        };
        const onSessionEvent = (session, event) => {
            if (event.type !== 'step/end')
                return;
            const agent = this.getAgent(session.id);
            if (agent !== undefined)
                this.ensureIfResolvable(agent);
        };
        const onStatus = (payload) => {
            if (payload.status === 'idle')
                this.ensureIfResolvable(payload.agent);
        };
        const onDisposed = (payload) => {
            const entry = this.mounted.get(payload.agent.id);
            if (entry?.agent !== payload.agent)
                return;
            this.mounted.delete(payload.agent.id);
            void entry.scope.dispose().catch(() => undefined);
        };
        this.disposers.push(this.ctx.on('agent/created', onCreated), this.ctx.on('subagent/start', onSubagentStart), this.ctx.on('session/event', onSessionEvent), this.ctx.on('agent/status', onStatus), this.ctx.on('agent/disposed', onDisposed), this.engine.onTreeEngaged((rootId) => this.reconcileIdleTree(rootId)));
    }
    async dispose() {
        for (const dispose of this.disposers.splice(0)) {
            try {
                dispose();
            }
            catch { /* listeners may already be gone during context teardown */ }
        }
        const running = [];
        for (const { scope } of this.mounted.values())
            running.push(scope.dispose().catch(() => undefined));
        this.mounted.clear();
        await Promise.all(running);
    }
}
//# sourceMappingURL=mount.js.map