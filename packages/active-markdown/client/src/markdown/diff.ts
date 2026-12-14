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
  let updated = 0
  const statuses = blocks.map((block) => {
    const within = marks.lines.some(line => line >= block.sourceStartLine && line <= block.sourceEndLine)
    if (!within) return undefined
    updated += 1
    return 'updated' as const
  })
  return { statuses, lines: new Set(marks.lines), counts: { updated } }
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
