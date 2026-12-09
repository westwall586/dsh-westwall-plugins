/**
 * In-document find, pure half. Offsets live in one block's joined text, never in
 * the document, so a match cannot cross a block and no separator exists between
 * coordinates. The DOM adapter supplies nodes; tests pass strings as handles.
 */

export interface TextRun<H> {
  /** Stable identity of the block this text belongs to. */
  blockKey: string
  node: H
  text: string
}

export interface RunSegment<H> {
  node: H
  /** Offsets in the owning block's text. */
  start: number
  end: number
}

export interface FindBlock<H> {
  key: string
  text: string
  segments: readonly RunSegment<H>[]
}

export interface FindMatch {
  /** Index into the block list the match was computed from. */
  block: number
  blockKey: string
  /** Offsets inside that block's text. */
  start: number
  end: number
}

export interface FindIndex<H> {
  blocks: readonly FindBlock<H>[]
  /** Recomputed by search, never stored on the index. */
  matches: readonly FindMatch[]
}

interface DraftBlock<H> {
  key: string
  text: string
  segments: RunSegment<H>[]
}

/**
 * Group consecutive runs into blocks. Splitting at a key change keeps the block
 * order equal to the DOM order, which is what the match index points into.
 */
export function buildBlocks<H>(runs: readonly TextRun<H>[]): FindBlock<H>[] {
  const blocks: DraftBlock<H>[] = []
  let current: DraftBlock<H> | null = null
  for (const run of runs) {
    if (run.text === '') continue
    if (current === null || current.key !== run.blockKey) {
      current = { key: run.blockKey, text: '', segments: [] }
      blocks.push(current)
    }
    const start = current.text.length
    current.segments.push({ node: run.node, start, end: start + run.text.length })
    current.text += run.text
  }
  return blocks
}

/**
 * Lowercase per code point without changing the string's length. A code point
 * whose lowercase form is longer (Turkish dotted I) is kept as it is, so every
 * offset still addresses the original text.
 */
export function foldLengthPreserving(text: string): string {
  let folded = ''
  for (const point of text) {
    const lower = point.toLowerCase()
    folded += lower.length === point.length ? lower : point
  }
  return folded
}

/** Non-overlapping substring matches, ordered by block and then by offset. */
export function searchBlocks<H>(
  blocks: readonly FindBlock<H>[],
  query: string,
  caseSensitive = false,
): FindMatch[] {
  if (query === '') return []
  const needle = caseSensitive ? query : foldLengthPreserving(query)
  if (needle === '') return []
  const matches: FindMatch[] = []
  for (const [block, entry] of blocks.entries()) {
    const haystack = caseSensitive ? entry.text : foldLengthPreserving(entry.text)
    let from = 0
    while (from + needle.length <= haystack.length) {
      const index = haystack.indexOf(needle, from)
      if (index === -1) break
      matches.push({ block, blockKey: entry.key, start: index, end: index + needle.length })
      from = index + needle.length
    }
  }
  return matches
}

export function stepMatch(current: number, total: number, delta: 1 | -1): number {
  if (total <= 0) return -1
  if (current < 0 || current >= total) return delta === 1 ? 0 : total - 1
  return (current + delta + total) % total
}

/**
 * Keep the reader near the match they had. The block key survives a re-render,
 * and its offsets survive edits elsewhere in the same text.
 */
export function reanchorMatch(previous: FindMatch | null, matches: readonly FindMatch[]): number {
  if (matches.length === 0) return -1
  if (previous === null) return 0
  const sameBlock = (match: FindMatch): boolean => match.blockKey === previous.blockKey
  const after = matches.findIndex(match => sameBlock(match) && match.start >= previous.start)
  if (after !== -1) return after
  const first = matches.findIndex(sameBlock)
  return first === -1 ? 0 : first
}

/**
 * Map a block offset to a node offset. `end` looks at the character before the
 * offset, so an end sitting on a segment boundary stays in the previous node
 * instead of collapsing onto the start of the next one.
 */
export function pointAt<H>(
  block: FindBlock<H>,
  offset: number,
  edge: 'start' | 'end',
): { node: H, offset: number } | null {
  const target = edge === 'start' ? offset : offset - 1
  for (const segment of block.segments) {
    if (target >= segment.start && target < segment.end) {
      return { node: segment.node, offset: offset - segment.start }
    }
  }
  return null
}

export function countText(current: number, total: number): string {
  return total <= 0 ? '0/0' : `${current + 1}/${total}`
}
