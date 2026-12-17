/** Pure mapping from OAR turn outcomes to DSH stop reasons. */
import type { OarTurnOutcome } from './oar/types.ts'
import type { StopReason } from './types.ts'

export const DIAGNOSTIC_MAX_BYTES = 4096

/** Truncate to a UTF-8 byte budget without splitting a code point. */
export function truncateDiagnostic(text: string, maxBytes = DIAGNOSTIC_MAX_BYTES): string {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= maxBytes) return text
  let end = maxBytes
  while (end > 0 && (bytes[end]! & 0b1100_0000) === 0b1000_0000) end -= 1
  return bytes.subarray(0, end).toString('utf8')
}

export interface MappedOutcome {
  readonly stopReason: StopReason
  readonly diagnostic?: string
}

/**
 * `failure: 'model_refused'` is the only OAR failure with a distinct DSH
 * stop reason. `limit_reached` also covers max turns/budget, so it must not
 * be reported as max-tokens without separate evidence.
 */
export function mapOarOutcome(outcome: OarTurnOutcome): MappedOutcome {
  switch (outcome.kind) {
    case 'completed':
      return { stopReason: 'completed' }
    case 'aborted':
      return { stopReason: 'aborted' }
    case 'failed': {
      const text = `${outcome.failure}: ${outcome.reason}`
      if (outcome.failure === 'model_refused') {
        return { stopReason: 'refusal', diagnostic: truncateDiagnostic(outcome.reason) }
      }
      return { stopReason: 'error', diagnostic: truncateDiagnostic(text) }
    }
  }
}

/** The native notice summaries, matched to DSH's continuation-messages.ts. */
export function settlementSummary(name: string, stopReason: StopReason): string {
  const subject = `Background subagent ${name}`
  switch (stopReason) {
    case 'completed':
      return `${subject} finished and will do no further work unless you send it more.`
    case 'aborted':
      return `${subject} was stopped before it finished.`
    case 'max-tokens':
      return `${subject} ran out of room before it finished.`
    case 'refusal':
      return `${subject} declined the task.`
    case 'error':
      return `${subject} failed before it finished.`
  }
}
