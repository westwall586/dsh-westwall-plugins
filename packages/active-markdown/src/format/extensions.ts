/** The one declaration of every Active Markdown extension: syntax, validator, engines, renderer. */
import type { ComponentKind } from './model.ts'

/** How one extension is written in a Markdown source. */
export type Syntax =
  | { kind: 'fence', info: string }
  | { kind: 'block-delimiter', open: string, close: string }
  | { kind: 'inline-delimiter', open: string, close: string }
  | { kind: 'quote-marker' }

/** One extension; every face the command line, the validator, and the renderer share comes from here. */
export interface Extension {
  /** Stable id: the documentation file name and the CLI operand. */
  id: string
  /** Display name, used by the index and the documentation H1. */
  title: string
  /** One-line purpose, used by the index. */
  summary: string
  /** Recognition rules; canonical spelling first, aliases after it. */
  syntax: readonly Syntax[]
  /** Validator id; absent means the extension has no validator. */
  validate?: 'mermaid' | 'katex' | 'callout'
  /** Libraries the validator and the bundle need. */
  engines: readonly ('mermaid' | 'katex')[]
  /** Component the renderer dispatches to; the command line never reads it. */
  renderer: ComponentKind
}

/** Registry order is index output order. */
export const EXTENSIONS: readonly Extension[] = [
  {
    id: 'callout',
    title: 'Callout',
    summary: '引用块开头的类型标记',
    syntax: [{ kind: 'quote-marker' }],
    validate: 'callout',
    engines: [],
    renderer: 'callout',
  },
  {
    id: 'mermaid',
    title: 'Mermaid',
    summary: '围栏里的 Mermaid 图表',
    syntax: [{ kind: 'fence', info: 'mermaid' }],
    validate: 'mermaid',
    engines: ['mermaid'],
    renderer: 'mermaid',
  },
  {
    id: 'markmap',
    title: 'Markmap',
    summary: '围栏里的思维导图',
    syntax: [
      { kind: 'fence', info: 'markmap' },
      { kind: 'fence', info: 'mindmap' },
    ],
    engines: [],
    renderer: 'markmap',
  },
  {
    id: 'math',
    title: 'Math',
    summary: '行内与行间公式',
    syntax: [
      { kind: 'block-delimiter', open: '$$', close: '$$' },
      { kind: 'inline-delimiter', open: '$', close: '$' },
      { kind: 'fence', info: 'math' },
    ],
    validate: 'katex',
    engines: ['katex'],
    renderer: 'math',
  },
]
