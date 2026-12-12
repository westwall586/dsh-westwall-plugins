/**
 * The Node-only Mermaid entry bundled as `mermaid-check.mjs`.
 *
 * The DOM globals are installed before the dynamic import because Mermaid reads
 * them while its module is evaluated; a static import would be hoisted above the
 * shim and break the class, state, gantt, pie, journey, mindmap, timeline,
 * quadrant, xychart, and sankey parsers.
 */
import { parseHTML } from 'linkedom'
import { MERMAID_CONFIG } from '../../engines.ts'
import type { MermaidEngine } from '../types.ts'
import { INTERNAL_DIAGRAM_IDS, SAMPLES, canonicalDiagramType } from './samples.ts'

const { window, document, DOMParser } = parseHTML('<!doctype html><html><head></head><body></body></html>')
Object.assign(globalThis, {
  window,
  document,
  DOMParser,
  Node: window.Node,
  Element: window.Element,
  SVGElement: window.SVGElement,
})

const mermaid: typeof import('mermaid')['default'] = (await import('mermaid')).default
mermaid.initialize(MERMAID_CONFIG)

const support = new Map<string, Promise<boolean>>()

export function detectType(text: string): string {
  return mermaid.detectType(text)
}

export async function parse(text: string): Promise<unknown> {
  return mermaid.parse(text)
}

/**
 * Whether this environment can validate one diagram type.
 * The first call parses the type's sample; later calls reuse the result.
 */
export function supports(diagramType: string): Promise<boolean> {
  const cached = support.get(diagramType)
  if (cached !== undefined) return cached
  const sample = SAMPLES[diagramType]
  const pending = sample === undefined
    ? Promise.resolve(false)
    : mermaid.parse(sample).then(() => true, () => false)
  support.set(diagramType, pending)
  return pending
}

/** Every author-facing diagram id Mermaid registers, normalized and deduplicated. */
export function registeredDiagramIds(): string[] {
  const ids = mermaid.getRegisteredDiagramsMetadata()
    .map(meta => canonicalDiagramType(meta.id))
    .filter(id => !INTERNAL_DIAGRAM_IDS.has(id))
  return [...new Set(ids)].sort()
}

/** The engine surface the document validator consumes. */
export const engine: MermaidEngine = { detectType, parse, supports, registeredDiagramIds }
