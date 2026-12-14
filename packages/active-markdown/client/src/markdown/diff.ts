/**
 * The "updated" marks behind the table of contents and the line numbers. The
 * Host serves the lines the latest turn added or rewrote; a top-level block is
 * updated when one of them falls inside it, and the line numbers themselves are
 * what the reader sees recoloured.
 */
import type { Block } from '../../../src/format/model.ts'

export type DiffStatus = 'updated'

export interface DocumentDiff {
  /** One entry per top-level block; undefined means untouched this turn. */
  statuses: readonly (DiffStatus | undefined)[]
  /** Line numbers to recolour; empty when nothing is marked. */
  lines: ReadonlySet<number>
  counts: { updated: number }
}

export interface TocEntry {
  anchor: string
  text: string
  level: number
}

/**
 * Turn the Host's change marks into per-block statuses and the line numbers to
 * recolour. A coarse comparison marks every top-level block, because the Host
 * could not tell which lines changed.
 * @param blocks - the document's top-level blocks.
 * @param marks - the Host view, or null when no turn can describe the document.
 * @returns the statuses, marked lines, and updated block count.
 */
export function changeMarksOf(
  blocks: readonly Block[],
  marks: { lines: readonly number[]; coarse: boolean } | null,
): DocumentDiff {
  if (marks === null) return { statuses: [], lines: new Set(), counts: { updated: 0 } }
  if (marks.coarse) {
    return {
      statuses: blocks.map(() => 'updated' as const),
      lines: new Set(blocks.map(block => block.sourceStartLine)),
      counts: { updated: blocks.length },
    }
  }
  if (marks.lines.length === 0) {
    return { statuses: blocks.map(() => undefined), lines: new Set(), counts: { updated: 0 } }
  }
  // One pass over both lists: a summary of a large document can carry
  // thousands of lines, and a per-block `some` would be blocks times lines.
  const sorted = [...marks.lines].sort((left, right) => left - right)
  const statuses: (DiffStatus | undefined)[] = new Array(blocks.length).fill(undefined)
  let updated = 0
  let cursor = 0
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!
    while (cursor < sorted.length && sorted[cursor]! < block.sourceStartLine) cursor += 1
    if (cursor >= sorted.length || sorted[cursor]! > block.sourceEndLine) continue
    statuses[index] = 'updated'
    updated += 1
  }
  return { statuses, lines: new Set(sorted), counts: { updated } }
}

/**
 * Whether the turn marked every line that carries text. A file created this
 * turn, or rewritten end to end, would otherwise mark every block as updated;
 * the body uses this to show no marks at all.
 * @param lines - 1-based line numbers the turn added or rewrote.
 * @param source - the document's source lines, with line 1 at index 0.
 * @returns true when every non-blank line is marked and at least one is.
 */
export function allLinesMarked(lines: readonly number[], source: readonly string[]): boolean {
  if (lines.length === 0) return false
  const marked = new Set(lines)
  let text = 0
  for (let index = 0; index < source.length; index += 1) {
    if (source[index]!.trim() === '') continue
    text += 1
    if (!marked.has(index + 1)) return false
  }
  return text > 0
}

/**
 * The heading anchor each updated block belongs to, one entry per updated
 * block. A heading marks itself; body blocks mark the nearest open heading;
 * blocks before the first heading have no section.
 */
export function updatedSections(
  blocks: readonly Block[],
  statuses: readonly (DiffStatus | undefined)[],
): readonly string[] {
  const sections: string[] = []
  const headings: { level: number, anchor: string }[] = []
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]
    if (block.type === 'heading') {
      while (headings.length > 0 && headings[headings.length - 1].level >= block.level) headings.pop()
      headings.push({ level: block.level, anchor: block.anchor })
      if (statuses[index] === 'updated') sections.push(block.anchor)
      continue
    }
    if (statuses[index] !== 'updated') continue
    const heading = headings[headings.length - 1]
    if (heading !== undefined) sections.push(heading.anchor)
  }
  return sections
}

/** H1-H6 headings in document order, for the minimal table of contents. */
export function tocEntries(blocks: readonly Block[]): readonly TocEntry[] {
  return blocks.flatMap((block) => block.type === 'heading'
    ? [{ anchor: block.anchor, text: block.text, level: block.level }]
    : [])
}
