/** 本插件用到的 DSH Client 服务的结构化类型。 */
import type { ComponentType, ReactNode } from 'react'

export type Translate = (key: string, params?: Record<string, string | number>) => string

export interface LocaleService {
  register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
  bind(namespace: string): Translate
}

export interface SlotOptions {
  name: string
  key?: string
  id?: string
  order?: number
  locale?: string
  label?: string | (() => string)
  inject?: unknown
  children?: Record<string, unknown>
  [option: string]: unknown
}

export interface SlotService {
  inject(name: string, register: () => (() => void) | void): () => void
  register(options: SlotOptions, component: ComponentType<any>): () => void
}

export interface SidebarRightTabDefinition {
  id: string
  kind: string
  priority?: 'extension' | 'builtin' | 'fallback'
  title: (address: string) => string
}

export interface SidebarRightTabsService {
  register(definition: SidebarRightTabDefinition): () => void
}

export interface SidebarRightService {
  openResource(address: string): void
}

export interface TabActions {
  close(): void
}

export interface TabInfo {
  tab: {
    actions: TabActions
  }
}

export interface TabBodyProps {
  useTabInfo: () => TabInfo
  sessionId: string
  t: Translate
}

export type DocumentPortal = ComponentType<{ children?: ReactNode }>

export interface ConversationViewProps {
  sessionId: string
  t: Translate
  useDocumentPortal: () => DocumentPortal
}

export type SettingsOp =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] }

export interface ConfigFormSnapshotLike {
  status: 'loading' | 'ready' | 'unavailable'
  value: Record<string, unknown> | undefined
  user?: unknown
  revision?: number
  writable: boolean
}

export interface ConfigFormLike {
  getSnapshot(): ConfigFormSnapshotLike
  subscribe(listener: () => void): () => void
  mutate(ops: readonly SettingsOp[], revision?: number): Promise<boolean>
}

export interface ConfigFormsService {
  get(entryId: string): ConfigFormLike
  whileServed?(ids: readonly string[], register: () => () => void): () => void
}

export interface ClientContext {
  effect(execute: () => (() => void) | void, label?: string): () => void
  get(name: string): any
  inject(deps: string[], callback: (ctx: ClientContext) => void): () => void
  locale: LocaleService
  slots: SlotService
  sidebarRightTabs: SidebarRightTabsService
  sidebarRight: SidebarRightService
  remote: { $mount?(contribution: unknown): Promise<void> | void }
  configForms?: ConfigFormsService
}
