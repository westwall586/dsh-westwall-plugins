/** 本插件用到的 DSH Client 服务的结构化类型。 */
import type { ComponentType } from 'react'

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
  inject?: unknown
  children?: Record<string, unknown>
  [option: string]: unknown
}

export interface SlotService {
  inject(name: string, register: () => (() => void) | void): () => void
  register(options: SlotOptions, component: ComponentType<any>): () => void
}

export interface GuideEntry {
  id: string
  order: number
  title: () => string
  description?: () => string
  icon?: ComponentType<{ size?: number; className?: string }>
}

export interface SidebarRightTabDefinition {
  id: string
  kind: string
  priority?: 'extension' | 'builtin' | 'fallback'
  keepMounted?: boolean
  title: (address: string) => string
  guide?: readonly GuideEntry[]
}

export interface SidebarRightTabsService {
  register(definition: SidebarRightTabDefinition): () => void
}

export interface OpenResourceOptions {
  params?: Record<string, unknown>
  paneId?: string
  revealIfOpened?: boolean
}

export interface TabActions {
  openResource(address: string, options?: OpenResourceOptions): void
  openTab?(kind: string, options?: { params?: Record<string, unknown> }): void
  close?(): void
}

export interface TabInfo {
  sidebar: { expanded: boolean; fullscreen: boolean }
  panel: { id: string; isFloating: boolean }
  tab: {
    id: string
    visible: boolean
    signal: AbortSignal
    actions: TabActions
    navigation: { params?: Record<string, unknown> }
  }
}

export interface TabBodyProps {
  useTabInfo: () => TabInfo
  sessionId: string
  t: Translate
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
  remote: { $mount?(contribution: unknown): Promise<void> | void }
  configForms?: ConfigFormsService
}
