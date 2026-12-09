/** The DOM half of find: text runs, ranges, highlight painting, and scroll. */
import { pointAt, type FindBlock, type FindMatch, type TextRun } from './model.ts'

const HIGHLIGHT = 'am-find'
const CURRENT_HIGHLIGHT = 'am-find-current'

/**
 * Component chrome and non-text renderings are not document prose. The callout
 * title is checked before this list because it sits inside `.am-component-head`.
 */
const SKIP = 'svg, .katex, .am-math-inline, .am-math-block, .am-component-head, .am-frontmatter-head, button, script, style'
const BLOCK_BOUNDARY = '[data-block-type], td, th, dt, dd'

/** The front matter card and the article; never the toolbar, pins, or the bar itself. */
export function contentRoots(root: HTMLElement): HTMLElement[] {
  const roots: HTMLElement[] = []
  const frontmatter = root.querySelector<HTMLElement>('[data-active-markdown-frontmatter]')
  if (frontmatter !== null) roots.push(frontmatter)
  const doc = root.querySelector<HTMLElement>('.am-doc')
  if (doc !== null) roots.push(doc)
  return roots
}

function skipped(element: HTMLElement): boolean {
  if (element.closest('.am-component-title') !== null) return false
  return element.closest(SKIP) !== null
}

function blockOf(element: HTMLElement, scope: HTMLElement): HTMLElement {
  return element.closest<HTMLElement>(BLOCK_BOUNDARY) ?? scope
}

/**
 * A block's stable name. The nearest `data-block-id` alone would merge every
 * cell of a table into one block, so a structural path from that host down to
 * the boundary separates cells while surviving text changes.
 */
export function blockKeyOf(element: HTMLElement, scope: HTMLElement): string {
  const host = element.closest<HTMLElement>('[data-block-id]')
  const anchor = host ?? scope
  const base = host?.dataset.blockId
    ?? (scope.hasAttribute('data-active-markdown-frontmatter') ? 'frontmatter' : 'doc')
  const path: number[] = []
  let node: HTMLElement | null = element
  while (node !== null && node !== anchor) {
    const parent: HTMLElement | null = node.parentElement
    if (parent === null) break
    path.unshift(Array.from(parent.children).indexOf(node))
    node = parent
  }
  return path.length === 0 ? base : `${base}/${path.join('/')}`
}

/** One run per rendered text node, in document order. */
export function scanRuns(root: HTMLElement): TextRun<Text>[] {
  const runs: TextRun<Text>[] = []
  for (const scope of contentRoots(root)) {
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node !== null) {
      if (node instanceof Text && node.data !== '') {
        const parent = node.parentElement
        if (parent !== null && !skipped(parent)) {
          const boundary = blockOf(parent, scope)
          runs.push({ blockKey: blockKeyOf(boundary, scope), node, text: node.data })
        }
      }
      node = walker.nextNode()
    }
  }
  return runs
}

export function rangeForMatch(block: FindBlock<Text>, match: FindMatch): Range | null {
  const start = pointAt(block, match.start, 'start')
  const end = pointAt(block, match.end, 'end')
  if (start === null || end === null) return null
  const range = document.createRange()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  return range
}

/**
 * Scroll only the document body. `scrollIntoView` would also move ancestors and
 * park the match against the pane edge, losing the surrounding text.
 */
export function revealRange(port: HTMLElement, range: Range, topInset: number): void {
  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
  const portRect = port.getBoundingClientRect()
  const visibleTop = portRect.top + topInset
  const visibleBottom = portRect.bottom - 8
  if (rect.top >= visibleTop && rect.bottom <= visibleBottom) return
  const free = Math.max(0, portRect.height - topInset - 8)
  port.scrollTop += rect.top - (visibleTop + free / 3)
}

/**
 * Register both highlight ranges. Absent the Custom Highlight API this is a
 * no-op: painting is cosmetic, and stepping still works by scrolling.
 */
export function applyHighlights(
  matches: readonly FindMatch[],
  blocks: readonly FindBlock<Text>[],
  current: number,
  root: HTMLElement,
): () => void {
  if (typeof CSS === 'undefined' || CSS.highlights === undefined || typeof Highlight === 'undefined') {
    return () => {}
  }
  const registry = CSS.highlights
  const all = new Highlight()
  all.priority = 1
  const active = new Highlight()
  active.priority = 2
  for (const [index, match] of matches.entries()) {
    const block = blocks[match.block]
    if (block === undefined) continue
    const range = rangeForMatch(block, match)
    // The scan's nodes can be gone when a re-render lands between walk and paint.
    if (range === null || !root.contains(range.startContainer)) continue
    all.add(range)
    if (index === current) active.add(range)
  }
  registry.set(HIGHLIGHT, all)
  registry.set(CURRENT_HIGHLIGHT, active)
  return () => {
    registry.delete(HIGHLIGHT)
    registry.delete(CURRENT_HIGHLIGHT)
  }
}
