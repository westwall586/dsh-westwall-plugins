/** The Mind Elixir data and theme shapes the entry and its lazy chunk exchange. */
export interface MindmapNode {
  topic: string
  id: string
  children?: MindmapNode[]
  dangerouslySetInnerHTML?: string
  [key: string]: unknown
}

export interface MindmapData {
  nodeData: MindmapNode
  arrows?: unknown[]
  summaries?: unknown[]
  direction?: number
  compact?: boolean
  meta?: Record<string, unknown>
  theme?: unknown
  [key: string]: unknown
}

export interface MindmapTheme {
  name: string
  type?: 'light' | 'dark'
  palette: string[]
  cssVar?: Record<string, string>
}
