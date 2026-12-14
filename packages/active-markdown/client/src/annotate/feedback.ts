/**
 * The quote text inserted into the composer. Identity is the marker line and
 * the round id, never the prose: this module only builds text and that marker.
 */
import type { Annotation } from './model.ts'

/** Round ids are short; the draft check and the sent-message scan key on them. */
const ROUND_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ROUND_LENGTH = 8

/** The line that ties a sent quote back to its pending record. */
export const REVIEW_MARKER = 'dsh-active-markdown-review'

export function reviewMarker(roundId: string): string {
  return `${REVIEW_MARKER}: ${roundId}`
}

export interface QuoteInput {
  /** Localized human title; the quote's first line and the chip's body. */
  title: string
  roundId: string
  /** Workspace-relative display path; the Agent reads this. */
  sourcePath: string
  annotations: readonly Annotation[]
  /** Annotation ids that no longer resolve in the current source. */
  unlocatable?: ReadonlySet<string>
  editedSinceOpen?: boolean
}

export function newRoundId(random: () => number = Math.random): string {
  let id = ''
  for (let index = 0; index < ROUND_LENGTH; index += 1) {
    const value = Math.floor(random() * ROUND_ALPHABET.length)
    id += ROUND_ALPHABET[Math.min(ROUND_ALPHABET.length - 1, Math.max(0, value))]
  }
  return id
}

function quoteLines(text: string): string[] {
  return text.split('\n').map(line => `> ${line}`)
}

function lineLabel(annotation: Annotation): string {
  return annotation.lineStart === annotation.lineEnd
    ? `${annotation.lineStart}`
    : `${annotation.lineStart}-${annotation.lineEnd}`
}

function entryOf(annotation: Annotation, changed: boolean): string[] {
  const label = changed ? `${lineLabel(annotation)}（原文可能已变化）` : lineLabel(annotation)
  return [
    `行号：${label}`,
    '原文：',
    ...quoteLines(annotation.quote),
    '',
    '意见：',
    ...quoteLines(annotation.body),
  ]
}

/**
 * Render the composer quote. Unresolvable entries go last so the Agent reads
 * the ones with trustworthy anchors first.
 */
export function renderQuote(input: QuoteInput): string {
  const resolvable = input.annotations.filter(annotation => input.unlocatable?.has(annotation.id) !== true)
  const changed = input.annotations.filter(annotation => input.unlocatable?.has(annotation.id) === true)
  const lines = [
    input.title,
    '',
  ]
  for (const annotation of resolvable) lines.push(...entryOf(annotation, false), '')
  for (const annotation of changed) lines.push(...entryOf(annotation, true), '')
  // The record goes last: the composer and the sent-quote chip show the text's
  // opening, so the marker must not be the first thing a reader sees.
  lines.push(
    reviewMarker(input.roundId),
    `source: ${input.sourcePath}`,
    ...(input.editedSinceOpen === true ? ['本文件已被用户修改，请重新读取。'] : []),
  )
  return lines.join('\n').replace(/\n+$/u, '')
}
