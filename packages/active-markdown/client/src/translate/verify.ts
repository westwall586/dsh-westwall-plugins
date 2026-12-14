/**
 * Heading alignment: compare every heading's source line and level in document
 * order. Paragraph, code, table, and inline content stay outside the check.
 */
import type { Block } from '../../../src/format/model.ts'
import { parseDocument } from '../../../src/format/blocks.ts'
import { countLines, normalize } from './plan.ts'

export interface HeadingAnchor {
  readonly line: number
  readonly level: number
}

/** The first heading difference; `mismatch` carries both sides, the other two carry the one that exists. */
export type HeadingBreak =
  | { readonly kind: 'mismatch', readonly source: HeadingAnchor, readonly translated: HeadingAnchor }
  | { readonly kind: 'missing', readonly source: HeadingAnchor }
  | { readonly kind: 'extra', readonly translated: HeadingAnchor }

/** Both line counts and the first heading difference, so one value answers every alignment question. */
export interface Alignment {
  readonly sourceLines: number
  readonly translatedLines: number
  readonly headingBreak: HeadingBreak | null
}

/** One section of a document, as 0-based half-open indices into `normalize(text).split('\n')`. */
export interface SectionRange {
  readonly start: number
  readonly end: number
}

/** The first section that explains a line-count mismatch, plus what one repair call needs. */
export interface SectionMismatch {
  /** The source section to translate again. */
  readonly source: SectionRange
  /** Its counterpart in the translation, replaced by the repaired section. */
  readonly translated: SectionRange
  /** The source section's lines, the only source a repair message carries. */
  readonly sectionText: string
  /** The line count the repaired section must have. */
  readonly expectedLines: number
}

function headingsOf(blocks: readonly Block[]): HeadingAnchor[] {
  const anchors: HeadingAnchor[] = []
  const walk = (list: readonly Block[]): void => {
    for (const block of list) {
      if (block.type === 'heading') {
        anchors.push({ line: block.sourceStartLine, level: block.level })
      } else if (block.type === 'list') {
        for (const item of block.items) walk(item.blocks)
      } else if (block.type === 'quote') {
        walk(block.blocks)
      }
    }
  }
  walk(blocks)
  return anchors
}

function firstBreak(source: readonly HeadingAnchor[], translated: readonly HeadingAnchor[]): HeadingBreak | null {
  const shared = Math.min(source.length, translated.length)
  for (let index = 0; index < shared; index += 1) {
    const left = source[index]!
    const right = translated[index]!
    if (left.line !== right.line || left.level !== right.level) {
      return { kind: 'mismatch', source: left, translated: right }
    }
  }
  if (source.length > shared) return { kind: 'missing', source: source[shared]! }
  if (translated.length > shared) return { kind: 'extra', translated: translated[shared]! }
  return null
}

/** How many leading headings agree on both line and level. */
function sharedHeadings(source: readonly HeadingAnchor[], translated: readonly HeadingAnchor[]): number {
  const shared = Math.min(source.length, translated.length)
  let count = 0
  while (count < shared) {
    const left = source[count]!
    const right = translated[count]!
    if (left.line !== right.line || left.level !== right.level) break
    count += 1
  }
  return count
}

/**
 * Cut one document at its heading starts. Section 0 is the text before the first
 * heading (empty when the document starts with one); section i + 1 belongs to
 * heading i, so two documents with the same heading count hold the same number
 * of sections in the same order.
 */
function sectionsOf(headings: readonly HeadingAnchor[], lineCount: number): SectionRange[] {
  const sections: SectionRange[] = []
  let start = 0
  for (const heading of headings) {
    const line = Math.min(Math.max(heading.line - 1, start), lineCount)
    sections.push({ start, end: line })
    start = line
  }
  sections.push({ start, end: lineCount })
  return sections
}

function lengthOf(section: SectionRange): number {
  return section.end - section.start
}

/**
 * Drop the blank separator before the next heading from the range: the model is
 * asked for exactly N content lines and would drop a trailing empty line, so
 * the separator stays in the untouched translation instead.
 */
function contentRange(lines: readonly string[], section: SectionRange): SectionRange {
  let end = section.end
  while (end > section.start && lines[end - 1]!.trim() === '') end -= 1
  return { start: section.start, end }
}

/** Build the answer, or refuse a section that cannot be cut out and replaced safely. */
function mismatchOf(
  sourceLines: readonly string[],
  translatedLines: readonly string[],
  source: SectionRange,
  translated: SectionRange,
): SectionMismatch | null {
  if (source.start < 0 || source.end <= source.start || source.end > sourceLines.length) return null
  if (translated.start < 0 || translated.end <= translated.start || translated.end > translatedLines.length) return null
  const content = contentRange(sourceLines, source)
  const counterpart = contentRange(translatedLines, translated)
  if (content.end <= content.start || counterpart.end <= counterpart.start) return null
  if (lengthOf(content) === lengthOf(counterpart)) return null
  return {
    source: content,
    translated: counterpart,
    sectionText: sourceLines.slice(content.start, content.end).join('\n'),
    expectedLines: lengthOf(content),
  }
}

/**
 * Compare a source document's headings and line count with its translation's.
 * @param sourceText - the whole source file.
 * @param translatedText - the whole translated file.
 * @returns both line counts and the first heading difference, if any.
 */
export function alignOf(sourceText: string, translatedText: string): Alignment {
  return {
    sourceLines: countLines(sourceText),
    translatedLines: countLines(translatedText),
    headingBreak: firstBreak(
      headingsOf(parseDocument(sourceText).blocks),
      headingsOf(parseDocument(translatedText).blocks),
    ),
  }
}

/** True only when both line counts match and every heading matched. */
export function aligned(alignment: Alignment): boolean {
  return alignment.sourceLines === alignment.translatedLines && alignment.headingBreak === null
}

/**
 * Locate the one section whose line count can explain a whole-document line
 * mismatch. The client repairs that section and splices it back, so this is the
 * only place that decides what "this section" means.
 *
 * The document is cut at heading starts. When both sides hold the same number
 * of headings, section i on each side is the same section even if a level or
 * line number moved; the first content-length difference is the culprit. When
 * those counts differ, only the span from the last agreed heading to the next
 * boundary can be paired safely. A document with no headings is one section.
 *
 * @param sourceText - the whole source file (or one translation chunk).
 * @param translatedText - its translation (or one chunk's translation).
 * @returns the first repairable section, or null when the counts already match
 * or no safe section can be cut.
 */
export function mismatchSection(sourceText: string, translatedText: string): SectionMismatch | null {
  const sourceLines = normalize(sourceText).split('\n')
  const translatedLines = normalize(translatedText).split('\n')
  if (sourceLines.length === translatedLines.length) return null

  const sourceHeadings = headingsOf(parseDocument(sourceText).blocks)
  const translatedHeadings = headingsOf(parseDocument(translatedText).blocks)

  if (sourceHeadings.length === translatedHeadings.length) {
    const sourceSections = sectionsOf(sourceHeadings, sourceLines.length)
    const translatedSections = sectionsOf(translatedHeadings, translatedLines.length)
    const index = sourceSections.findIndex((section, at) => {
      const sourceContent = contentRange(sourceLines, section)
      const translatedContent = contentRange(translatedLines, translatedSections[at]!)
      return lengthOf(sourceContent) !== lengthOf(translatedContent)
    })
    if (index < 0) return null
    return mismatchOf(sourceLines, translatedLines, sourceSections[index]!, translatedSections[index]!)
  }

  if (sourceHeadings.length === 0) {
    // No heading anchors the document, so the whole file is the one section.
    return mismatchOf(
      sourceLines,
      translatedLines,
      { start: 0, end: sourceLines.length },
      { start: 0, end: translatedLines.length },
    )
  }

  const agreed = sharedHeadings(sourceHeadings, translatedHeadings)
  if (agreed === 0) return null
  const start = sourceHeadings[agreed - 1]!.line - 1
  const sourceEnd = sourceHeadings[agreed] === undefined ? sourceLines.length : sourceHeadings[agreed]!.line - 1
  const translatedEnd = translatedHeadings[agreed] === undefined
    ? translatedLines.length
    : translatedHeadings[agreed]!.line - 1
  return mismatchOf(
    sourceLines,
    translatedLines,
    { start, end: sourceEnd },
    { start, end: translatedEnd },
  )
}
