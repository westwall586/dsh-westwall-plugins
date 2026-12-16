/** 本插件 Host 服务的 Remote 描述与惰性桥接。 */
import type { ClientContext } from './context.ts'
import type { KbSnapshotResult } from '../../src/contract.ts'

const JSON_CODEC = {
  mode: 'strict' as const,
  typeSymbol: 'json',
  create: () => ({ parse: (value: unknown) => value }),
}

export const DESCRIPTORS = [
  {
    version: 1,
    id: 'dsh-kb-kanban/kbKanban.snapshot',
    service: 'kbKanban',
    namespace: 'kbKanban',
    method: 'snapshot',
    invocation: { kind: 'direct' as const },
    parameters: [],
    result: JSON_CODEC,
  },
]

export const CLIENT_CONTRIBUTION = { package: 'dsh-kb-kanban', descriptors: DESCRIPTORS }

export interface KbRemote {
  snapshot(): Promise<KbSnapshotResult>
}

interface RemoteOutcome<T> {
  ok: boolean
  value?: T
  error?: { code?: string; message?: string }
}

interface Namespace {
  snapshot(): Promise<RemoteOutcome<KbSnapshotResult>>
}

interface MountableRemote {
  $mount?(contribution: unknown): Promise<void> | void
}

const MOUNT_TIMEOUT_MS = 4000

/** 挂载描述符并在命名空间出现后解析；插件不直接消费 Host 类型。 */
export function mountHostBridge(ctx: ClientContext): Promise<KbRemote> {
  const remote = ctx.get('remote') as MountableRemote | undefined
  if (remote?.$mount === undefined) return Promise.reject(new Error('remote unavailable'))
  const mounted = Promise.resolve(remote.$mount(CLIENT_CONTRIBUTION))
  return mounted.then(() => new Promise<KbRemote>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('kbKanban namespace did not mount')), MOUNT_TIMEOUT_MS)
    ctx.inject(['remote.kbKanban'], (scoped) => {
      clearTimeout(deadline)
      const namespace = (scoped as unknown as { remote?: { kbKanban?: Namespace } }).remote?.kbKanban
      if (namespace === undefined) {
        reject(new Error('kbKanban namespace did not mount'))
        return
      }
      resolve({
        snapshot: async () => {
          const outcome = await namespace.snapshot()
          if (outcome.ok) return outcome.value as KbSnapshotResult
          const error = new Error(outcome.error?.message ?? 'knowledge base request failed')
          ;(error as Error & { code?: string }).code = outcome.error?.code
          throw error
        },
      })
    })
  }))
}
