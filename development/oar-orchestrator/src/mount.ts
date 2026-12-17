/** Mounts the unified control tools only into trees that own a published external handle. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createScope, type Scope } from '@deepseek-ai/dsh-scope'
import type {} from '@deepseek-ai/dsh-subagent'
import type { OrchestratorEngine } from './engine.ts'
import { createInterruptAgentTool, createListAgentsTool, createSendMessageTool } from './tools.ts'

const PREFIX = '[dsh-oar-orchestrator]'

export class ControlMounts {
  private readonly ctx: Context
  private readonly engine: OrchestratorEngine
  private readonly mounted = new Map<string, { readonly agent: Agent; readonly scope: Scope }>()
  private readonly disposers: Array<() => void> = []

  constructor(ctx: Context, engine: OrchestratorEngine) {
    this.ctx = ctx
    this.engine = engine
  }

  /** Install the three control tools for one engaged Agent. Never throws into an Agent lifecycle event. */
  private ensure(agent: Agent, quiet = false): void {
    try {
      const root = this.ctx.subagents.rootOf(agent)
      if (!this.engine.hasPublishedHandle(root.id)) return
      const existing = this.mounted.get(agent.id)
      if (existing?.agent === agent) return
      if (existing !== undefined) {
        this.mounted.delete(agent.id)
        void existing.scope.dispose().catch(() => undefined)
      }
      const scope = createScope(agent.ctx, agent)
      try {
        scope.ctx.tools.register(createSendMessageTool(this.engine))
        scope.ctx.tools.register(createListAgentsTool(this.engine))
        scope.ctx.tools.register(createInterruptAgentTool(this.engine))
      } catch (error) {
        void scope.dispose().catch(() => undefined)
        throw error
      }
      this.mounted.set(agent.id, { agent, scope })
      scope.ctx.effect(() => () => {
        const current = this.mounted.get(agent.id)
        if (current?.scope === scope) this.mounted.delete(agent.id)
      }, 'oar-orchestrator.agent-tools')
    } catch (error) {
      if (!quiet) console.warn(`${PREFIX} could not mount control tools for agent ${agent.id}:`, error)
    }
  }

  private ensureIfResolvable(agent: Agent, quiet = false): void {
    try {
      this.ensure(agent, quiet)
    } catch (error) {
      if (!quiet) console.warn(`${PREFIX} control tool sync failed for ${agent.id}:`, error)
    }
  }

  private getAgent(id: SessionId): Agent | undefined {
    return this.ctx.agents.get(id)
  }

  /** Reconcile every idle agent in a tree after its first published external handle. */
  reconcileIdleTree(rootSessionId: string): void {
    for (const agent of this.ctx.agents.list()) {
      if (agent.status === 'running') continue
      try {
        if (this.ctx.subagents.rootOf(agent).id !== rootSessionId) continue
      } catch {
        continue
      }
      this.ensureIfResolvable(agent)
    }
  }

  /** Scan already-live Agents after the plugin (re)loads; running steps wait for their next safe point. */
  reconcileIdleAll(): void {
    for (const agent of this.ctx.agents.list()) {
      if (agent.status === 'running') continue
      this.ensureIfResolvable(agent)
    }
  }

  start(): void {
    const onCreated = (payload: { readonly agent: Agent }): undefined => {
      const agent = payload.agent
      if (agent.session.header.origin === 'subagent') {
        // Fresh local children are announced before the manager's resident.set:
        // rootOf is expected to throw here and subagent/start mounts them later.
        try { this.ensure(agent, true) } catch { /* expected pre-resident gap */ }
      } else {
        this.ensureIfResolvable(agent)
      }
      return undefined
    }
    const onSubagentStart = (info: { readonly id: SessionId; readonly local: boolean }): void => {
      if (!info.local) return
      const agent = this.getAgent(info.id)
      if (agent !== undefined) this.ensureIfResolvable(agent)
    }
    const onSessionEvent = (session: { readonly id: SessionId }, event: { readonly type: string }): void => {
      if (event.type !== 'step/end') return
      const agent = this.getAgent(session.id)
      if (agent !== undefined) this.ensureIfResolvable(agent)
    }
    const onStatus = (payload: { readonly agent: Agent; readonly status: string }): void => {
      if (payload.status === 'idle') this.ensureIfResolvable(payload.agent)
    }
    const onDisposed = (payload: { readonly agent: Agent }): void => {
      const entry = this.mounted.get(payload.agent.id)
      if (entry?.agent !== payload.agent) return
      this.mounted.delete(payload.agent.id)
      void entry.scope.dispose().catch(() => undefined)
    }
    this.disposers.push(
      this.ctx.on('agent/created', onCreated),
      this.ctx.on('subagent/start', onSubagentStart as never),
      this.ctx.on('session/event', onSessionEvent as never),
      this.ctx.on('agent/status', onStatus),
      this.ctx.on('agent/disposed', onDisposed),
      this.engine.onTreeEngaged((rootId: string) => this.reconcileIdleTree(rootId)),
    )
  }

  async dispose(): Promise<void> {
    for (const dispose of this.disposers.splice(0)) {
      try { dispose() } catch { /* listeners may already be gone during context teardown */ }
    }
    const running: Promise<void>[] = []
    for (const { scope } of this.mounted.values()) running.push(scope.dispose().catch(() => undefined))
    this.mounted.clear()
    await Promise.all(running)
  }
}
