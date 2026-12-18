/** Remote descriptors for the oarRuntime Host namespace. */
import type { RuntimeApi } from './settings.tsx'

export const JSON_CODEC = {
  mode: 'strict',
  typeSymbol: 'json',
  create: () => ({ parse: (value: unknown) => value }),
}

const METHODS: readonly { readonly method: string; readonly stream?: true; readonly parameters?: readonly string[] }[] = [
  { method: 'status' },
  { method: 'refresh' },
  { method: 'watchTree', stream: true, parameters: ['sessionId'] },
  { method: 'watchTranscript', stream: true, parameters: ['handleId'] },
]

const DESCRIPTORS = METHODS.map(({ method, stream, parameters }) => ({
  version: 1,
  id: `dsh-oar-orchestrator/oarRuntime.${method}`,
  service: 'oarRuntime',
  namespace: 'oarRuntime',
  method,
  invocation: { kind: 'direct' },
  ...(stream === true ? { mode: 'stream' as const } : {}),
  parameters: (parameters ?? []).map(name => ({
    name,
    wire: name,
    source: 'json' as const,
    codec: JSON_CODEC,
  })),
  result: JSON_CODEC,
}))

export const CLIENT_CONTRIBUTION = { package: 'dsh-oar-orchestrator', descriptors: DESCRIPTORS }

interface RemoteResult<T> {
  readonly ok: boolean
  readonly value?: T
  readonly error?: { readonly message?: string; readonly code?: string }
}

export function unwrap<T>(result: RemoteResult<T>): T {
  if (result.ok && result.value !== undefined) return result.value
  const error = new Error(result.error?.message ?? 'oarRuntime request failed') as Error & { code?: string }
  if (result.error?.code !== undefined) error.code = result.error.code
  throw error
}

interface RuntimeNamespace extends HandleStreamNamespace {
  status(): Promise<RemoteResult<{ runtimes: import('./settings.tsx').RuntimeStatus[] }>>
  refresh(): Promise<RemoteResult<{ runtimes: import('./settings.tsx').RuntimeStatus[] }>>
}

export interface HandleSummary {
  readonly handleId: string
  readonly runtime: 'codex' | 'claude'
  readonly name: string
  readonly path: string
  readonly description: string
  readonly phase: 'starting' | 'running' | 'idle' | 'interrupted' | 'unknown' | 'abandoned'
  readonly cwd: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly publishedAt?: number
  readonly nativeSessionId?: string
  readonly active?: { readonly startedAt: number }
  readonly lastOutcome?: {
    readonly stopReason: 'completed' | 'aborted' | 'max-tokens' | 'refusal' | 'error'
    readonly endedAt: number
    readonly diagnostic?: string
  }
}

export interface HandleDetail extends HandleSummary {
  readonly lastOutcomeText?: string
}

export interface HandleTreeEvent {
  readonly handles: readonly HandleSummary[]
}

export type TranscriptEntry = {
  readonly segment: string
  readonly record: unknown
}

export type TranscriptStreamEvent =
  | { readonly kind: 'snapshot'; readonly handle: HandleDetail; readonly entries: readonly TranscriptEntry[] }
  | { readonly kind: 'records'; readonly entries: readonly TranscriptEntry[] }
  | { readonly kind: 'handle'; readonly handle: HandleDetail }

export interface WatchTreeStream extends AsyncIterable<HandleTreeEvent> {
  dispose(): void
  return?(value?: unknown): Promise<IteratorResult<HandleTreeEvent>>
}

export interface WatchTranscriptStream extends AsyncIterable<TranscriptStreamEvent> {
  dispose(): void
  return?(value?: unknown): Promise<IteratorResult<TranscriptStreamEvent>>
}

export interface HandleStreamNamespace {
  watchTree(sessionId: string): WatchTreeStream
  watchTranscript(handleId: string): WatchTranscriptStream
}

export { METHODS }

export interface LiveRuntimeApi extends RuntimeApi, HandleStreamNamespace {}

export function createRuntimeApi(namespace: RuntimeNamespace): LiveRuntimeApi {
  return {
    async status() { return unwrap(await namespace.status()) },
    async refresh() { return unwrap(await namespace.refresh()) },
    watchTree: sessionId => namespace.watchTree(sessionId),
    watchTranscript: handleId => namespace.watchTranscript(handleId),
  }
}
