/** Host half of oar-orchestrator: DSH's Leader over local Codex / Claude Code via OAR. */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import type { Agent } from '@deepseek-ai/dsh-agent'
// Type-only imports bring service/event declarations into this Context.
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-subagent'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-working-directory'
import { OrchestratorEngine } from './engine.ts'
import { ControlMounts } from './mount.ts'
import { OarRuntimePort } from './oar/oar-port.ts'
import { OarRuntimeRemote } from './remote.ts'
import type { OarInstallation, OarPort } from './oar/types.ts'
import { openDomainStore, type StorageDomainFacility } from './store.ts'
import { createStartTool } from './tools.ts'
import { TranscriptLog } from './transcript.ts'
import { makePolicy } from './state.ts'
import type { ClaudePermissionMode, CodexPermissionMode, PolicySnapshot, RuntimeId } from './types.ts'

const PREFIX = '[dsh-oar-orchestrator]'

export const name = 'oar-orchestrator'

/** Ambient service handle for diagnostics and tests. */
declare module '@deepseek-ai/cordis' {
  interface Context {
    oarOrchestrator?: OrchestratorEngine
  }
}

export const inject = ['tools', 'agents', 'subagents', 'systemPrompt', 'workingDirectory', 'storageDomain']

export interface Config {
  /** Enable the OAR-backed Codex start tool when a local Codex installation is found. */
  codexEnabled: Volatile<boolean>
  /** `inherit` follows local Codex config; the other modes pass an explicit OAR sandbox. */
  codexPermission: Volatile<CodexPermissionMode>
  /** Enable the OAR-backed Claude Code start tool when a local Claude Code installation is found. */
  claudeEnabled: Volatile<boolean>
  /** Claude Code permission mode; OAR runs non-interactively and never falls back to YOLO. */
  claudePermission: Volatile<ClaudePermissionMode>
}

export const Config = z.object({
  codexEnabled: z.boolean().default(true).volatile(),
  codexPermission: z.union(['inherit', 'read-only', 'workspace-write', 'danger-full-access']).default('inherit').volatile(),
  claudeEnabled: z.boolean().default(true).volatile(),
  claudePermission: z.union(['default', 'dontAsk', 'acceptEdits', 'plan']).default('dontAsk').volatile(),
})

const RUNTIMES: readonly RuntimeId[] = ['codex', 'claude']

function readValue<T>(value: T | Volatile<T> | undefined, fallback: T): T {
  if (value === undefined) return fallback
  if (typeof value === 'object' && value !== null && typeof (value as { get?: unknown }).get === 'function') {
    return (value as { get(): T }).get()
  }
  return value as T
}

function policyFor(runtime: RuntimeId, config: Config): PolicySnapshot {
  if (runtime === 'codex') {
    return makePolicy('codex', readValue(config.codexPermission, 'inherit'))
  }
  return makePolicy('claude', readValue(config.claudePermission, 'dontAsk'))
}

function runtimeEnabled(runtime: RuntimeId, config: Config): boolean {
  return runtime === 'codex'
    ? readValue(config.codexEnabled, true)
    : readValue(config.claudeEnabled, true)
}

export async function apply(ctx: Context, config: Config): Promise<void> {
  const transcripts = new TranscriptLog(dshPath('state', 'oar-orchestrator', 'transcripts'))
  await applyWithDeps(ctx, config, { transcripts })
}

/** Test seam: the same plugin with an injected OarPort instead of real CLIs. */
export async function applyWithDeps(ctx: Context, config: Config, deps: {
  readonly port?: OarPort
  readonly transcripts?: TranscriptLog
} = {}): Promise<void> {
  const facility = ctx.get('storageDomain') as StorageDomainFacility | undefined
  if (facility === undefined) {
    throw new Error(`${PREFIX} storageDomain service is unavailable; cannot open subagent_external`)
  }
  const store = await openDomainStore(facility)
  const port = deps.port ?? new OarRuntimePort()
  const engine = new OrchestratorEngine({
    ctx, store, port,
    ...(deps.transcripts === undefined ? {} : { transcripts: deps.transcripts }),
  })
  ctx.provide('oarOrchestrator', engine)
  await engine.init()

  const mounts = new ControlMounts(ctx, engine)
  mounts.start()
  mounts.reconcileIdleAll()

  // Confirm at-least-once notices by observing the parent Session log, and
  // re-inject pending ones when a parent Agent is (re)opened.
  ctx.on('session/event', (session, event) => engine.onSessionEvent(session, event))
  ctx.on('agent/created', (payload: { readonly agent: Agent }) => {
    void engine.deliverPendingNotices(payload.agent).catch(error => {
      console.warn(`${PREFIX} failed to deliver pending notices:`, error)
    })
    return undefined
  })
  for (const agent of ctx.agents.list()) {
    void engine.deliverPendingNotices(agent).catch(error => {
      console.warn(`${PREFIX} failed to deliver pending notices:`, error)
    })
  }

  const installations = engine.installations
  const startTools = new Map<RuntimeId, () => void>()

  const syncStartTools = (): void => {
    for (const runtime of RUNTIMES) {
      const wanted = runtimeEnabled(runtime, config) && installations.get(runtime)?.kind === 'available'
      const current = startTools.get(runtime)
      if (wanted && current === undefined) {
        try {
          startTools.set(runtime, ctx.tools.register(createStartTool({
            engine,
            runtime,
            policy: () => policyFor(runtime, config),
            enabled: () => runtimeEnabled(runtime, config),
          })))
        } catch (error) {
          console.warn(`${PREFIX} could not register the ${runtime} start tool:`, error)
        }
      } else if (!wanted && current !== undefined) {
        startTools.delete(runtime)
        try { current() } catch { /* already disposed */ }
      }
    }
  }

  let refreshing = false
  let refreshAgain = false
  const refreshAvailability = async (): Promise<void> => {
    if (refreshing) { refreshAgain = true; return }
    refreshing = true
    try {
      do {
        refreshAgain = false
        const results = await Promise.all(RUNTIMES.map(async runtime => [runtime, await port.probe(runtime)] as const))
        for (const [runtime, result] of results) installations.set(runtime, result)
        syncStartTools()
      } while (refreshAgain)
    } finally {
      refreshing = false
    }
  }

  engine.setAvailabilityRefresh(refreshAvailability)
  await refreshAvailability().catch(error => {
    console.warn(`${PREFIX} initial runtime probe failed:`, error)
  })
  await ctx.plugin(OarRuntimeRemote)

  // Volatile Config fields do not remount the plugin. Re-read them when the
  // Loader applies a live update; settings writes emit the same event. A probe
  // refresh also covers removing/adding a start tool after a settings save.
  ctx.on('loader/volatile-update' as never, () => { void refreshAvailability() })
  ctx.on('settings/document-updated' as never, (ns: string) => {
    if (ns === name) void refreshAvailability()
  })

  ctx.effect(() => async () => {
    for (const dispose of startTools.values()) {
      try { dispose() } catch { /* already disposed */ }
    }
    startTools.clear()
    await mounts.dispose()
    await engine.shutdown()
  }, 'oar-orchestrator lifecycle')
}
