/** The lazy mind-map chunk's public contract; it imports no Mind Elixir runtime. */
import type { MindmapData, MindmapTheme } from './types.ts'

export type MindmapMode = 'inline' | 'panel' | 'page'

export interface MindmapMountOptions {
  data: MindmapData
  editable: boolean
  theme: MindmapTheme
  /** In place the wheel scrolls the page; the panel and the full page pan/zoom. */
  mode: MindmapMode
  /** Called only when a user action changed the plaintext, never on mount or fold. */
  onChange?: (text: string) => void
  onLink?: (href: string) => void
  onScale?: (scale: number) => void
}

export interface MindmapHandle {
  data(): MindmapData
  plaintext(): string
  setTheme(theme: MindmapTheme): void
  scale(): number
  /** The scale the last fit produced; the footer reads percent against it. */
  fitScale(): number
  rescale(factor: number): void
  fit(): void
  actual(): void
  dispose(): void
}

export interface MindmapChunk {
  plaintextToData(text: string): MindmapData
  markdownToData(text: string, rootTopic?: string): MindmapData
  dataToPlaintext(data: MindmapData): string
  mount(element: HTMLElement, options: MindmapMountOptions): Promise<MindmapHandle>
}

export type MindmapMountState =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'error', error: unknown }
