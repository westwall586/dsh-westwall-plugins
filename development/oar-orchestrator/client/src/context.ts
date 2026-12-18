/** Structural client contract. The plugin does not import DSH client packages. */
import type { ComponentType } from 'react'

export interface Translate {
  (key: string, params?: Record<string, unknown>): string
}

export interface LocaleService {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
  bind(namespace: string): Translate
}

export interface SlotOptions {
  name: string
  id?: string
  key?: string
  order?: number
  label?: string | (() => string)
  locale?: string
  [option: string]: unknown
}

export interface SlotService {
  inject(name: string, register: () => (() => void) | void): () => void
  register(options: SlotOptions, component: ComponentType<any>): () => void
}

export interface ConfigFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value: unknown
  base: unknown
  user: unknown
  revision: number | undefined
  writable: boolean
}

export interface SettingsOp {
  readonly op: 'set' | 'unset'
  readonly path: readonly string[]
  readonly value?: unknown
}

export interface ConfigForm {
  getSnapshot(): ConfigFormSnapshot
  subscribe(listener: () => void): () => void
  mutate(ops: readonly SettingsOp[], expectedRevision?: number): Promise<boolean>
  set(field: string, value: unknown): Promise<boolean>
  unset(field: string): Promise<boolean>
}

export interface ConfigForms {
  get(entryId: string): ConfigForm
  whileServed?(
    namespaces: readonly string[],
    register: (served: ReadonlySet<string>) => () => void,
  ): () => void
}

export interface RemoteMountResult {
  readonly ok: boolean
  readonly value?: unknown
  readonly error?: { readonly message?: string }
}

export interface RemoteApi {
  $mount(contribution: unknown): Promise<void>
}

export interface ClientObservable<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

export interface SessionPanelActivityItem {
  readonly id: string
  readonly status: 'running' | 'attention' | 'waiting' | 'done' | 'failed' | 'canceled' | 'inactive'
  readonly text: string
  readonly icon?: string
  readonly time?: number | string | null
  readonly action?: { readonly kind: 'goto'; readonly onClick: () => void } | { readonly kind: 'expand' }
  readonly details?: {
    readonly title?: string | null
    readonly statusText?: string
    readonly description?: readonly string[]
    readonly usage?: { readonly tokens?: number; readonly durationMs?: number }
  }
  readonly onStop?: () => Promise<boolean | void> | boolean | void
}

export interface SessionPanelActivity {
  readonly id: string
  readonly title: () => string
  readonly order?: number
  readonly observe: (sessionId: string) => ClientObservable<readonly SessionPanelActivityItem[]>
}

export interface SessionPanelActivitiesService {
  register(activity: SessionPanelActivity): () => void
}

export interface SidebarRightTabDefinition {
  readonly id: string
  readonly kind: string
  readonly priority?: 'extension' | 'builtin' | 'fallback'
  readonly title: (address: string) => string
  readonly multiple?: boolean
  readonly keepMounted?: boolean
  readonly guide?: readonly { readonly id: string; readonly order: number; readonly title: () => string }[]
}

export interface SidebarRightTabsService {
  register(definition: SidebarRightTabDefinition): () => void
}

export interface SidebarRightOpenTab {
  readonly sessionId: string
  readonly tabId: string
  readonly kind: string
  readonly contentId: string
}

export interface SidebarRightService {
  readonly openTabs: ClientObservable<readonly SidebarRightOpenTab[]>
  openTab(kind: string, options?: { readonly params?: unknown; readonly replaceTab?: string }): void
  openTabIn?(sessionId: string, kind: string, options?: { readonly params?: unknown }): void
  openContent(kind: string, content: unknown, options?: { readonly key?: string; readonly destination?: 'sidebar' | 'float' }): void
}

export interface TerminalViewState {
  readonly phase: 'idle' | 'loading' | 'creating' | 'connecting' | 'connected' | 'disconnected' | 'closing' | 'closed' | 'failed'
  readonly writable: boolean
  readonly error?: string
  readonly render?: {
    readonly revision: number
    readonly frame:
      | { readonly type: 'snapshot'; readonly screen: string }
      | { readonly type: 'output'; readonly data: string }
  }
}

export interface TerminalView {
  readonly state: ClientObservable<TerminalViewState>
  write(data: string, typed?: boolean): void
}

export interface WebTerminalsService {
  view(sessionId: string, key: string, contentId: string, terminalId?: string, shellPath?: string): TerminalView
}

export interface ThemeSnapshot {
  readonly active: { readonly colorScheme: 'light' | 'dark' }
}

export interface ThemeService {
  getTheme(): ThemeSnapshot
}

export interface ClientContext {
  effect(execute: () => (() => void) | void, label?: string): () => void
  get(name: string): any
  inject(deps: string[], callback: (ctx: ClientContext) => void): () => void
  on(event: string, listener: (...args: any[]) => void): () => void
  locale: LocaleService
  slots: SlotService
  configForms?: ConfigForms
  remote?: RemoteApi
  sessionPanelActivities: SessionPanelActivitiesService
  sidebarRight: SidebarRightService
  sidebarRightTabs: SidebarRightTabsService
  webTerminals: WebTerminalsService
  theme: ThemeService
}
