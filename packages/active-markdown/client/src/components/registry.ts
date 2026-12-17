/** The component table every non-text block renders through, and its per-block projection. */
import { hashText, type Block, type ComponentKind } from '../../../src/format/model.ts'
import { resolveCallout, type CalloutType } from '../../../src/format/callout.ts'
import { calloutLabel } from '../markdown/callout-ui.ts'
import type { ChunkKind } from './chunks.ts'

export type WrapCapability = 'none' | 'default-off' | 'default-on'

const WRAP_BEHAVIOUR: Record<WrapCapability, { toggle: boolean, initial: boolean }> = {
  none: { toggle: false, initial: false },
  'default-off': { toggle: true, initial: false },
  'default-on': { toggle: true, initial: true },
}

export function wrapBehaviour(capability: WrapCapability): { toggle: boolean, initial: boolean } {
  return WRAP_BEHAVIOUR[capability]
}

/**
 * What the shared shell offers one component. The header buttons come from
 * `fullscreen`, `wrap`, `annotate`, and `copy`; the rest describe what the
 * body does in the expanded panel.
 */
export interface ComponentCapabilities {
  /** The panel toggle and, inside the panel, the close button. */
  fullscreen: boolean
  /** Clicking the inline body, or Enter / Space on it, opens the panel. */
  clickToExpand: boolean
  /** The footer zoom bar, and a zoomable panel body. */
  zoom: boolean
  /** Dragging the panel body pans it. */
  pan: boolean
  wrap: WrapCapability
  /** The header's copy button, when the component has text to copy. */
  copy: boolean
  /** The header's annotation button, when the view is not read-only. */
  annotate: boolean
}

/**
 * How much of the pane a component's body may take.
 *
 * This is the component's editorial classification, not a measurement: it says
 * what the content should look like when the pane is wide, and every value is
 * capped by the pane itself, so a classification never changes what fits in a
 * narrow sidebar. The CSS side lives in one place — the `data-measure` rule
 * block in `styles.css` — and a new component only picks a value here.
 *
 * - `prose`: reads like a paragraph, so it holds the reading measure. A callout
 *   is prose in a box, and holding the measure is what keeps it aligned with
 *   the text above and below it.
 * - `wide`: must not waste the pane's width. Text that scrolls sideways, or
 *   cells that would otherwise squeeze to one character, need the room.
 * - `graphic`: a picture needs to stay inspectable at a glance. Given the whole
 *   pane it stretches until its nodes drift apart and only the expanded panel
 *   is legible; given the reading measure it is too small to read at all. It
 *   gets its own, larger cap between the two.
 */
export type ComponentMeasure = 'prose' | 'wide' | 'graphic'

/** One non-text block family; new rich blocks register here instead of a new frame. */
export interface ComponentDefinition {
  kind: ComponentKind
  capabilities: ComponentCapabilities
  measure: ComponentMeasure
  /** The lazily loaded chunk family this component renders through, if any. */
  chunk?: ChunkKind
  /** What the shell shows instead when the component cannot render. */
  degraded: 'source-with-error' | 'plain'
}

export const COMPONENT_REGISTRY: Record<ComponentKind, ComponentDefinition> = {
  table: {
    kind: 'table',
    measure: 'wide',
    capabilities: { fullscreen: true, clickToExpand: false, zoom: false, pan: false, wrap: 'default-on', copy: false, annotate: true },
    degraded: 'plain',
  },
  code: {
    kind: 'code',
    measure: 'wide',
    capabilities: { fullscreen: true, clickToExpand: false, zoom: false, pan: false, wrap: 'default-off', copy: true, annotate: true },
    degraded: 'plain',
  },
  callout: {
    kind: 'callout',
    measure: 'prose',
    capabilities: { fullscreen: false, clickToExpand: false, zoom: false, pan: false, wrap: 'none', copy: false, annotate: true },
    degraded: 'plain',
  },
  mermaid: {
    kind: 'mermaid',
    measure: 'graphic',
    capabilities: { fullscreen: true, clickToExpand: true, zoom: true, pan: true, wrap: 'none', copy: true, annotate: true },
    chunk: 'mermaid',
    degraded: 'source-with-error',
  },
  mindmap: {
    kind: 'mindmap',
    measure: 'graphic',
    // Folding is the map's own click; keep it from also opening the expanded panel.
    capabilities: { fullscreen: true, clickToExpand: false, zoom: true, pan: true, wrap: 'none', copy: true, annotate: true },
    chunk: 'mindmap',
    degraded: 'source-with-error',
  },
  math: {
    kind: 'math',
    measure: 'wide',
    capabilities: { fullscreen: false, clickToExpand: false, zoom: false, pan: false, wrap: 'none', copy: true, annotate: true },
    chunk: 'math',
    degraded: 'source-with-error',
  },
}

/**
 * Block types that render through the component shell, and so set their own
 * width from `measure`; every other block goes in the shared reading column.
 */
export const COMPONENT_BLOCKS: ReadonlySet<string> = new Set(['code', 'table', 'mermaid', 'mindmap', 'math'])

/** One header button slot, in the order the shell renders them. */
export type FrameButton = 'fullscreen' | 'wrap' | 'annotate' | 'copy'

/**
 * Project capabilities onto the header buttons, in render order.
 * @param capabilities - one component's capability record.
 * @returns fullscreen, wrap, annotate, copy, keeping only what the component has.
 */
export function frameButtons(capabilities: ComponentCapabilities): readonly FrameButton[] {
  // Right-to-left reading: the most-used action sits closest to the content,
  // the panel toggle at the far edge.
  const buttons: FrameButton[] = []
  if (wrapBehaviour(capabilities.wrap).toggle) buttons.push('wrap')
  if (capabilities.copy) buttons.push('copy')
  if (capabilities.annotate) buttons.push('annotate')
  if (capabilities.fullscreen) buttons.push('fullscreen')
  return buttons
}

/** The dimensions or language a frame shows in its header. */
export type ComponentLabel =
  | { kind: 'table', columns: number, rows: number }
  | { kind: 'code', lang: string }
  | { kind: 'callout', type: CalloutType }
  | { kind: 'mermaid' }
  | { kind: 'mindmap' }
  | { kind: 'math' }

export interface ComponentView {
  kind: ComponentKind
  label: ComponentLabel
  /** Content identity for block annotation restore; line shifts keep it stable. */
  signature: string
  lineStart: number
  lineEnd: number
  capabilities: ComponentCapabilities
  /** The body's width policy; see {@link ComponentMeasure}. */
  measure: ComponentMeasure
  copyText?: string
}

/**
 * Project one block onto its component shell; text blocks have no frame.
 */
export function componentOf(block: Block): ComponentView | null {
  switch (block.type) {
    case 'table':
      return {
        kind: 'table',
        label: { kind: 'table', columns: block.header.length, rows: block.rows.length },
        signature: `table:${block.header.length}x${block.rows.length}:${hashText(block.text)}:${block.text.length}`,
        lineStart: block.sourceStartLine,
        lineEnd: block.sourceEndLine,
        capabilities: COMPONENT_REGISTRY.table.capabilities,
        measure: COMPONENT_REGISTRY.table.measure,
      }
    case 'code':
      return {
        kind: 'code',
        label: { kind: 'code', lang: block.lang },
        signature: `code:${block.lang}:${hashText(block.content)}:${block.content.length}`,
        lineStart: block.sourceStartLine,
        lineEnd: block.sourceEndLine,
        capabilities: COMPONENT_REGISTRY.code.capabilities,
        measure: COMPONENT_REGISTRY.code.measure,
        copyText: block.content,
      }
    case 'callout': {
      const type = resolveCallout(block.kind)
      if (type === undefined) return null
      return {
        kind: 'callout',
        label: { kind: 'callout', type },
        signature: `callout:${block.kind}:${hashText(block.text)}:${block.text.length}`,
        lineStart: block.sourceStartLine,
        lineEnd: block.sourceEndLine,
        capabilities: COMPONENT_REGISTRY.callout.capabilities,
        measure: COMPONENT_REGISTRY.callout.measure,
      }
    }
    case 'mermaid':
      return {
        kind: 'mermaid',
        label: { kind: 'mermaid' },
        signature: `mermaid:${hashText(block.content)}:${block.content.length}`,
        lineStart: block.sourceStartLine,
        lineEnd: block.sourceEndLine,
        capabilities: COMPONENT_REGISTRY.mermaid.capabilities,
        measure: COMPONENT_REGISTRY.mermaid.measure,
        copyText: block.content,
      }
    case 'mindmap':
      return {
        kind: 'mindmap',
        label: { kind: 'mindmap' },
        signature: `mindmap:${hashText(block.content)}:${block.content.length}`,
        lineStart: block.sourceStartLine,
        lineEnd: block.sourceEndLine,
        capabilities: COMPONENT_REGISTRY.mindmap.capabilities,
        measure: COMPONENT_REGISTRY.mindmap.measure,
        copyText: block.content,
      }
    case 'math':
      return {
        kind: 'math',
        label: { kind: 'math' },
        signature: `math:${hashText(block.tex)}:${block.tex.length}`,
        lineStart: block.sourceStartLine,
        lineEnd: block.sourceEndLine,
        capabilities: COMPONENT_REGISTRY.math.capabilities,
        measure: COMPONENT_REGISTRY.math.measure,
        copyText: block.tex,
      }
    default:
      return null
  }
}

/** The one-line label shared by the frame header and the block annotation quote. */
export function componentLabel(view: ComponentView, format: (key: string, params?: Record<string, string | number>) => string): string {
  switch (view.label.kind) {
    case 'table':
      return format('component.table', { columns: view.label.columns, rows: view.label.rows })
    case 'code':
      return format('component.code', { lang: view.label.lang === '' ? 'text' : view.label.lang })
    case 'callout':
      return format('component.callout', { type: calloutLabel(view.label.type, format) })
    case 'mermaid':
      return format('component.mermaid')
    case 'mindmap':
      return format('component.mindmap')
    case 'math':
      return format('component.math')
  }
}
