/** Model-visible settlement notices mirror DSH's continuable-subagent notice. */
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
// Type-only: brings the subagent-settled MessageSourceMap entry into this module.
import type {} from '@deepseek-ai/dsh-subagent'
import { settlementSummary } from './outcome.ts'
import type { ExternalRecord, LastOutcome } from './types.ts'

export function createSettlementNotice(record: ExternalRecord, outcome: LastOutcome): ReturnType<typeof createUserMessage> {
  const summary = settlementSummary(record.name, outcome.stopReason)
  const closing = outcome.text === undefined || outcome.text.length === 0
    ? [{ type: 'text' as const, text: 'It left no closing message.' }]
    : [{ type: 'text' as const, text: 'Its closing message:' }, { type: 'text' as const, text: outcome.text }]
  return createUserMessage({
    content: [
      { type: 'text' as const, text: summary },
      ...closing,
      ...(outcome.diagnostic === undefined ? [] : [{ type: 'text' as const, text: outcome.diagnostic }]),
    ],
    source: {
      kind: 'subagent-settled',
      form: 'notice',
      summary: boundContextSummary(summary),
      stopReason: outcome.stopReason,
      senderSessionId: record.handleId as unknown as SessionId,
    },
  })
}

export interface NoticeDeliveryTarget {
  readonly status: string
  followup(message: ReturnType<typeof createUserMessage>): void
  steer(message: ReturnType<typeof createUserMessage>): void
  inject(message: ReturnType<typeof createUserMessage>): void
}

/**
 * Deliver one notice to the direct creator if it is online. Delivery is
 * confirmed separately by watching the parent Session log for the notice's
 * senderSessionId; this function only attempts the inbox operation.
 */
export function tryDeliverNotice(
  target: NoticeDeliveryTarget | undefined,
  record: ExternalRecord,
  outcome: LastOutcome,
): 'sent' | 'offline' {
  if (target === undefined) return 'offline'
  const message = createSettlementNotice(record, outcome)
  if (target.status === 'running') target.steer(message)
  else target.followup(message)
  return 'sent'
}
