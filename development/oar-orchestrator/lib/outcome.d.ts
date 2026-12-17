/** Pure mapping from OAR turn outcomes to DSH stop reasons. */
import type { OarTurnOutcome } from './oar/types.ts';
import type { StopReason } from './types.ts';
export declare const DIAGNOSTIC_MAX_BYTES = 4096;
/** Truncate to a UTF-8 byte budget without splitting a code point. */
export declare function truncateDiagnostic(text: string, maxBytes?: number): string;
export interface MappedOutcome {
    readonly stopReason: StopReason;
    readonly diagnostic?: string;
}
/**
 * `failure: 'model_refused'` is the only OAR failure with a distinct DSH
 * stop reason. `limit_reached` also covers max turns/budget, so it must not
 * be reported as max-tokens without separate evidence.
 */
export declare function mapOarOutcome(outcome: OarTurnOutcome): MappedOutcome;
/** The native notice summaries, matched to DSH's continuation-messages.ts. */
export declare function settlementSummary(name: string, stopReason: StopReason): string;
