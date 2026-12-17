import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { REMOTE_METHODS, REMOTE_SERVICE } from './contract.ts'
import type {
  CommandView, CreateProfileInput, LocalAddressesView, LogsView, OpenProfileResult, ProfilesView,
  RemoveProfileOptions, UpdateProfileInput,
} from './contract.ts'
import { WebProfilesController } from './controller.ts'

const here = dirname(fileURLToPath(import.meta.url))
const runnerPath = existsSync(join(here, 'runner.js')) ? join(here, 'runner.js') : join(here, 'runner.ts')

function methodNames(): { [key: string]: unknown } {
  return {
    version: 1,
    methods: REMOTE_METHODS.map(method => ({ method, invocation: { kind: 'direct' } })),
  }
}

/**
 * Host half: exposes profile management as the `webProfiles` Remote service.
 * The filesystem and lifecycle rules live in WebProfilesController, which is
 * also testable without a Cordis tree.
 */
export default class WebProfilesService extends TypertRemoteService {
  static inject = ['profileContext']

  private readonly controller: WebProfilesController

  constructor(ctx: Context) {
    super(ctx, REMOTE_SERVICE)
    const profile = ctx.profileContext
    this.controller = new WebProfilesController({
      home: profile.home,
      installAnchor: profile.installAnchor,
      runnerPath,
    })
  }

  list(): Promise<ProfilesView> {
    return this.controller.list()
  }

  suggestPort(): Promise<number> {
    return this.controller.suggestPort()
  }

  localAddresses(): Promise<LocalAddressesView> {
    return this.controller.localAddresses()
  }

  create(input: CreateProfileInput): Promise<void> {
    return this.controller.create(input)
  }

  update(input: UpdateProfileInput): Promise<void> {
    return this.controller.update(input)
  }

  removeProfile(name: string, options?: RemoveProfileOptions): Promise<void> {
    return this.controller.remove(name, options)
  }

  start(name: string): Promise<void> {
    return this.controller.start(name)
  }

  stop(name: string): Promise<void> {
    return this.controller.stop(name)
  }

  open(name: string): Promise<OpenProfileResult> {
    return this.controller.open(name)
  }

  accessUrl(name: string): Promise<OpenProfileResult> {
    return this.controller.accessUrl(name)
  }

  logs(name: string): Promise<LogsView> {
    return this.controller.logs(name)
  }

  command(name: string): Promise<CommandView> {
    return this.controller.command(name)
  }
}

Object.defineProperty(WebProfilesService.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
  configurable: true,
  value: Object.freeze(structuredClone(methodNames())),
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Local Web profile console registered by this plugin row. */
    webProfiles: WebProfilesService
  }
}
