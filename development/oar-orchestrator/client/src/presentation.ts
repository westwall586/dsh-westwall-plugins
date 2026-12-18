/** Pure presentation rules shared by the activity, tool card, and viewer. */
import type { HandleSummary } from './api.ts'

export type ActivityItemStatus = 'running' | 'attention' | 'waiting' | 'done' | 'failed' | 'canceled' | 'inactive'
export type RuntimeId = HandleSummary['runtime']

export function runtimeLabel(runtime: RuntimeId): string {
  return runtime === 'codex' ? 'Codex' : 'Claude Code'
}

export function toolRuntime(toolName: string): RuntimeId | undefined {
  if (toolName === 'subagent_oar_codex') return 'codex'
  if (toolName === 'subagent_oar_claude_code') return 'claude'
  return undefined
}

export function handleRunning(handle: Pick<HandleSummary, 'phase'>): boolean {
  return handle.phase === 'running' || handle.phase === 'starting'
}

export function activityStatus(handle: Pick<HandleSummary, 'phase' | 'lastOutcome'>): ActivityItemStatus {
  if (handle.phase === 'running' || handle.phase === 'starting') return 'running'
  if (handle.phase === 'interrupted') return 'canceled'
  if (handle.phase === 'unknown') return 'attention'
  const reason = handle.lastOutcome?.stopReason
  if (reason === 'completed') return 'done'
  if (reason === 'aborted') return 'canceled'
  if (reason === 'error' || reason === 'refusal' || reason === 'max-tokens') return 'failed'
  return 'inactive'
}

/** A timestamp for DSH's live elapsed / relative label. */
export function activityTime(handle: Pick<HandleSummary, 'phase' | 'active' | 'lastOutcome' | 'updatedAt'>): number {
  if (handle.phase === 'running' || handle.phase === 'starting') {
    return handle.active?.startedAt ?? handle.updatedAt
  }
  return handle.lastOutcome?.endedAt ?? handle.updatedAt
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

/** Both CLIs scope their session store by the directory they run in. */
export function resumeCommandFor(handle: Pick<HandleSummary, 'runtime' | 'nativeSessionId' | 'cwd'>): string | undefined {
  if (handle.nativeSessionId === undefined || handle.nativeSessionId.length === 0 || handle.cwd.length === 0) return undefined
  const resume = handle.runtime === 'claude'
    ? `claude --resume ${shellQuote(handle.nativeSessionId)}`
    : `codex resume ${shellQuote(handle.nativeSessionId)}`
  return `cd ${shellQuote(handle.cwd)} && ${resume}`
}

export function tabLabel(handle: Pick<HandleSummary, 'runtime' | 'path'>): string {
  return `${runtimeLabel(handle.runtime)} · ${handle.path}`
}
