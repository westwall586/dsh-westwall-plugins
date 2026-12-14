/** The callout dialect: 13 canonical types over 7 visual families. */

/** Visual family a callout type maps onto; each family owns one semantic token. */
export type CalloutFamily = 'info' | 'abstract' | 'success' | 'warning' | 'danger' | 'example' | 'quote'

/** One canonical callout type. */
export interface CalloutType {
  id: string
  /** Canonical label, used when the locale dictionary has no entry. */
  label: string
  family: CalloutFamily
  /** Alternate words that resolve to this type, matched case-insensitively. */
  aliases: readonly string[]
}

/** Every canonical type, in spec order. */
export const CALLOUT_TYPES: readonly CalloutType[] = [
  { id: 'note', label: '说明', family: 'info', aliases: [] },
  { id: 'abstract', label: '摘要', family: 'abstract', aliases: [ 'summary', 'tldr' ] },
  { id: 'info', label: '信息', family: 'info', aliases: [] },
  { id: 'todo', label: '待办', family: 'info', aliases: [] },
  { id: 'tip', label: '建议', family: 'success', aliases: [ 'hint', 'important' ] },
  { id: 'success', label: '成功', family: 'success', aliases: [ 'check', 'done' ] },
  { id: 'question', label: '问题', family: 'warning', aliases: [ 'help', 'faq' ] },
  { id: 'warning', label: '注意', family: 'warning', aliases: [ 'caution', 'attention' ] },
  { id: 'failure', label: '失败', family: 'danger', aliases: [ 'fail', 'missing' ] },
  { id: 'danger', label: '危险', family: 'danger', aliases: [ 'error' ] },
  { id: 'bug', label: '缺陷', family: 'danger', aliases: [] },
  { id: 'example', label: '示例', family: 'example', aliases: [] },
  { id: 'quote', label: '引用', family: 'quote', aliases: [ 'cite' ] },
]

/**
 * Resolve a `[!type]` marker to its canonical type.
 * @param word - the bare marker word, without brackets.
 * @returns the canonical type, or undefined when the word is not a type or alias.
 */
export function resolveCallout(word: string): CalloutType | undefined {
  const needle = word.toLowerCase()
  return CALLOUT_TYPES.find(type => type.id === needle)
    ?? CALLOUT_TYPES.find(type => type.aliases.some(alias => alias === needle))
}

/** `[!type]` plus everything after it, read from one already-unwrapped line. */
const MARKER = /^\[!([A-Za-z][A-Za-z0-9-]*)\](.*)$/

/**
 * Read one line as a callout marker.
 * @param line - the line with its blockquote prefix removed.
 * @returns the type and trimmed title, or undefined when the line is plain quote text.
 */
export function parseCalloutMarker(line: string): { type: CalloutType, title: string } | undefined {
  const match = MARKER.exec(line.trim())
  if (match === null) return undefined
  const rest: string = match[2]
  // Obsidian binds `-`/`+` straight to the marker to fold the block; keep those quotes.
  if (rest.startsWith('-') || rest.startsWith('+')) return undefined
  const type = resolveCallout(match[1])
  if (type === undefined) return undefined
  return { type, title: rest.trim() }
}
