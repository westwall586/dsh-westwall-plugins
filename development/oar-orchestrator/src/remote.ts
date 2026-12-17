/** Remote status surface for the settings page: probe results and explicit refresh. */
import type { Context } from '@deepseek-ai/cordis'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { RuntimeId } from './types.ts'

export interface RuntimeStatus {
  readonly runtime: RuntimeId
  readonly kind: 'available' | 'not_found' | 'unsupported'
  readonly version?: string
  readonly command?: string
  readonly reason?: string
}

export interface RuntimeStatusView {
  readonly runtimes: readonly RuntimeStatus[]
}

const RUNTIMES: readonly RuntimeId[] = ['codex', 'claude']

/** Host service exposed to the browser as the `oarRuntime` Remote namespace. */
export class OarRuntimeRemote extends TypertRemoteService {
  static inject = ['oarOrchestrator']

  constructor(ctx: Context) {
    super(ctx, 'oarRuntime')
  }

  status(): RuntimeStatusView {
    const engine = this.ctx.oarOrchestrator
    return {
      runtimes: RUNTIMES.map(runtime => {
        const info = engine?.installations.get(runtime)
        return {
          runtime,
          kind: info?.kind ?? 'not_found',
          ...(info?.version === undefined ? {} : { version: info.version }),
          ...(info?.command === undefined ? {} : { command: info.command }),
          ...(info?.reason === undefined ? {} : { reason: info.reason }),
        }
      }),
    }
  }

  async refresh(): Promise<RuntimeStatusView> {
    await this.ctx.oarOrchestrator?.refreshAvailability()
    return this.status()
  }
}

Object.defineProperty(OarRuntimeRemote.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
  configurable: true,
  value: Object.freeze({
    version: 1,
    methods: [
      { method: 'status', invocation: { kind: 'direct' } },
      { method: 'refresh', invocation: { kind: 'direct' } },
    ],
  }),
})
