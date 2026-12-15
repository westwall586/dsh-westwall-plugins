import { parseCalloutMarker } from '../callout.ts'
import type { Block, CalloutBlock, QuoteBlock } from '../model.ts'
import type { Diagnostic } from './types.ts'

const QUOTE_PREFIX = /^[ \t]*>[ \t]?/

const EMPTY_BODY = 'callout 没有正文，正文应另起一行写 ">"'
const MARKER_NOT_FIRST = 'callout 标记必须在引用块首行，整块按普通引用渲染'
const NOT_TOP_LEVEL = 'callout 只支持顶层引用块，这里的标记按普通引用渲染'

interface LineRange {
  start: number
  end: number
}

function stripLevels(line: string, levels: number): string {
  let text = line
  for (let level = 0; level < levels; level += 1) text = text.replace(QUOTE_PREFIX, '')
  return text
}

function isCalloutMarker(stripped: string): boolean {
  return parseCalloutMarker(stripped) !== undefined
}

function markerColumn(line: string | undefined): number | null {
  if (line === undefined) return null
  const index = line.replace(/^\uFEFF/, '').indexOf('[!')
  return index === -1 ? null : index + 1
}

function collectLiteralRanges(blocks: readonly Block[], ranges: LineRange[]): void {
  for (const block of blocks) {
    switch (block.type) {
      case 'code':
      case 'mermaid':
      case 'mindmap':
      case 'math':
        ranges.push({ start: block.sourceStartLine, end: block.sourceEndLine })
        break
      case 'list':
        for (const item of block.items) collectLiteralRanges(item.blocks, ranges)
        break
      case 'quote':
      case 'callout':
        collectLiteralRanges(block.blocks, ranges)
        break
      default:
        break
    }
  }
}

function insideLiteral(line: number, ranges: readonly LineRange[]): boolean {
  return ranges.some(range => line >= range.start && line <= range.end)
}

function firstContentLine(lines: readonly string[], start: number, end: number, levels: number): number | undefined {
  for (let line = start; line <= end; line += 1) {
    if (stripLevels(lines[line - 1], levels).trim() !== '') return line
  }
  return undefined
}

/**
 * Validate callout structure across a parsed block tree.
 * @param text - the whole Markdown source, used for lines and columns.
 * @param blocks - the parsed top-level blocks.
 * @returns warnings in traversal order; empty when every marker is well placed.
 */
export function validateCallouts(text: string, blocks: readonly Block[]): Diagnostic[] {
  const lines = text.split('\n')
  const diagnostics: Diagnostic[] = []

  const rangeOf = (start: number, end: number): { start: number, end: number } => ({
    start: Math.max(1, start),
    end: Math.min(lines.length, end),
  })

  const checkEmptyBody = (block: CalloutBlock, depth: number): void => {
    if (block.blocks.length > 0) return
    const range = rangeOf(block.sourceStartLine, block.sourceEndLine)
    for (let line = range.start; line <= range.end; line += 1) {
      if (!isCalloutMarker(stripLevels(lines[line - 1], depth + 1))) continue
      diagnostics.push({
        severity: 'warning',
        code: 'callout/empty-body',
        line,
        column: markerColumn(lines[line - 1]),
        message: EMPTY_BODY,
      })
      return
    }
    diagnostics.push({
      severity: 'warning',
      code: 'callout/empty-body',
      line: block.sourceStartLine,
      column: null,
      message: EMPTY_BODY,
    })
  }

  const checkQuote = (block: QuoteBlock, depth: number): void => {
    const range = rangeOf(block.sourceStartLine, block.sourceEndLine)
    if (range.start > range.end) return
    const levels = depth + 1
    const ranges: LineRange[] = []
    collectLiteralRanges(block.blocks, ranges)
    const first = firstContentLine(lines, range.start, range.end, levels)
    if (first === undefined) return

    if (depth > 0 && !insideLiteral(first, ranges)) {
      const source = lines[first - 1]
      if (isCalloutMarker(stripLevels(source, levels))) {
        diagnostics.push({
          severity: 'warning',
          code: 'callout/not-top-level',
          line: first,
          column: markerColumn(source),
          message: NOT_TOP_LEVEL,
        })
      }
    }

    for (let line = first + 1; line <= range.end; line += 1) {
      if (insideLiteral(line, ranges)) continue
      const source = lines[line - 1]
      if (!isCalloutMarker(stripLevels(source, levels))) continue
      diagnostics.push({
        severity: 'warning',
        code: 'callout/marker-not-first',
        line,
        column: markerColumn(source),
        message: MARKER_NOT_FIRST,
      })
    }
  }

  const walk = (nodes: readonly Block[], depth: number): void => {
    for (const block of nodes) {
      switch (block.type) {
        case 'callout':
          checkEmptyBody(block, depth)
          walk(block.blocks, depth + 1)
          break
        case 'quote':
          checkQuote(block, depth)
          walk(block.blocks, depth + 1)
          break
        case 'list':
          for (const item of block.items) walk(item.blocks, depth + 1)
          break
        default:
          break
      }
    }
  }

  walk(blocks, 0)
  return diagnostics
}
