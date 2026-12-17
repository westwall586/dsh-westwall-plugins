/** Model-visible settlement notices mirror DSH's continuable-subagent notice. */
import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm';
import { settlementSummary } from "./outcome.js";
export function createSettlementNotice(record, outcome) {
    const summary = settlementSummary(record.name, outcome.stopReason);
    const closing = outcome.text === undefined || outcome.text.length === 0
        ? [{ type: 'text', text: 'It left no closing message.' }]
        : [{ type: 'text', text: 'Its closing message:' }, { type: 'text', text: outcome.text }];
    return createUserMessage({
        content: [
            { type: 'text', text: summary },
            ...closing,
            ...(outcome.diagnostic === undefined ? [] : [{ type: 'text', text: outcome.diagnostic }]),
        ],
        source: {
            kind: 'subagent-settled',
            form: 'notice',
            summary: boundContextSummary(summary),
            stopReason: outcome.stopReason,
            senderSessionId: record.handleId,
        },
    });
}
/**
 * Deliver one notice to the direct creator if it is online. Delivery is
 * confirmed separately by watching the parent Session log for the notice's
 * senderSessionId; this function only attempts the inbox operation.
 */
export function tryDeliverNotice(target, record, outcome) {
    if (target === undefined)
        return 'offline';
    const message = createSettlementNotice(record, outcome);
    if (target.status === 'running')
        target.steer(message);
    else
        target.followup(message);
    return 'sent';
}
//# sourceMappingURL=notify.js.map