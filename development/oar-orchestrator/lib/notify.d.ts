/** Model-visible settlement notices mirror DSH's continuable-subagent notice. */
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { ExternalRecord, LastOutcome } from './types.ts';
export declare function createSettlementNotice(record: ExternalRecord, outcome: LastOutcome): ReturnType<typeof createUserMessage>;
export interface NoticeDeliveryTarget {
    readonly status: string;
    followup(message: ReturnType<typeof createUserMessage>): void;
    steer(message: ReturnType<typeof createUserMessage>): void;
    inject(message: ReturnType<typeof createUserMessage>): void;
}
/**
 * Deliver one notice to the direct creator if it is online. Delivery is
 * confirmed separately by watching the parent Session log for the notice's
 * senderSessionId; this function only attempts the inbox operation.
 */
export declare function tryDeliverNotice(target: NoticeDeliveryTarget | undefined, record: ExternalRecord, outcome: LastOutcome): 'sent' | 'offline';
