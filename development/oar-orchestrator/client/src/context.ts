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

export interface ClientContext {
  effect(execute: () => (() => void) | void, label?: string): () => void
  get(name: string): any
  inject(deps: string[], callback: (ctx: ClientContext) => void): () => void
  on(event: string, listener: (...args: any[]) => void): () => void
  locale: LocaleService
  slots: SlotService
  configForms?: ConfigForms
  remote?: RemoteApi
}
