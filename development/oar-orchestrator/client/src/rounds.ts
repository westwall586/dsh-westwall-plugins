/** Round folding and default-open rules for the read-only viewer. */
import type { ViewMessage, ViewTurn } from '@botiverse/oar/observe'

export interface TranscriptRound {
  readonly id: string
  readonly number: number
  readonly messages: readonly ViewMessage[]
}

export type RoundStatus = 'done' | 'canceled' | 'failed' | 'running'
export type ToggleOverrides = Readonly<Record<string, boolean>>

export const INPUT_CLAMP_LINES = 4
export const INPUT_CLAMP_CHARS = 160

function turnsOf(round: TranscriptRound): readonly ViewTurn[] {
  return round.messages.filter((message): message is ViewTurn => message.kind === 'turn')
}

/**
 * An input opens a round and everything after it belongs to that round until
 * the next input. Leading non-input messages become their own round.
 */
export function groupRounds(messages: readonly ViewMessage[]): readonly TranscriptRound[] {
  const groups: ViewMessage[][] = []
  for (const message of messages) {
    if (groups.length === 0 || message.kind === 'input') groups.push([message])
    else groups[groups.length - 1]!.push(message)
  }
  return groups.map((group, index) => {
    const first = group[0]!
    return {
      id: first.kind === 'input' ? `input:${first.id}` : `leading:${first.id}`,
      number: index + 1,
      messages: group,
    }
  })
}

export function roundExcerpt(round: TranscriptRound): string {
  for (const message of round.messages) {
    if (message.kind !== 'input') continue
    const text = message.input.input.trim()
    if (text.length > 0) return text.replace(/\s+/g, ' ')
  }
  return ''
}

/**
 * The round's state follows its last turn. A running latest round without an
 * outcome is the only status the turns themselves cannot establish.
 */
export function roundStatus(round: TranscriptRound, isLatest: boolean, running: boolean): RoundStatus | undefined {
  const turns = turnsOf(round)
  const outcome = turns[turns.length - 1]?.outcome
  if (outcome !== undefined) {
    if (outcome.kind === 'completed') return 'done'
    if (outcome.kind === 'aborted') return 'canceled'
    return 'failed'
  }
  return isLatest && running ? 'running' : undefined
}

export function lastTurnOf(round: TranscriptRound): ViewTurn | undefined {
  return turnsOf(round).at(-1)
}

export function turnHasAnswer(turn: ViewTurn): boolean {
  return turn.sections.some(section =>
    section.parts.some(part => part.kind === 'text' && part.text.trim().length > 0))
}

export function roundHasCurrentAnswer(round: TranscriptRound): boolean {
  const turn = lastTurnOf(round)
  if (turn !== undefined && turnHasAnswer(turn)) return true
  return round.messages.some(message =>
    message.kind === 'activity' && message.sections.some(section =>
      section.parts.some(part => part.kind === 'text' && part.text.trim().length > 0)))
}

export function reasoningOpenByDefault(round: TranscriptRound, isLatest: boolean, running: boolean): boolean {
  return roundStatus(round, isLatest, running) === 'running' && !roundHasCurrentAnswer(round)
}

export function isLongInput(text: string): boolean {
  if (text.length > INPUT_CLAMP_CHARS) return true
  return text.split(/\r\n|\r|\n/).length > INPUT_CLAMP_LINES
}

/** A manual toggle is an in-memory override; absent keys keep the default. */
export function effectiveOpen(defaultOpen: boolean, key: string, overrides: ToggleOverrides): boolean {
  return overrides[key] ?? defaultOpen
}

export function reasoningPartKey(roundId: string, messageIndex: number, sectionIndex: number, partIndex: number): string {
  return `${roundId}:${messageIndex}:${sectionIndex}:${partIndex}`
}
