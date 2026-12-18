/** Narrow seam over OAR's session API so the state machine can be tested without real CLIs. */
import type { PolicySnapshot, RuntimeId } from '../types.ts';
import type { RawEvent } from '@botiverse/oar';
export type { RawEvent };
export interface OarInstallation {
    readonly kind: 'available' | 'not_found' | 'unsupported';
    readonly version?: string;
    readonly command?: string;
    readonly reason?: string;
}
export interface OarAdmitted {
    readonly kind: 'accepted';
    readonly seq: number;
}
export interface OarRejected {
    readonly kind: 'rejected';
    readonly code: string;
    readonly reason: string;
    readonly failure?: string;
}
export type OarAdmission = OarAdmitted | OarRejected;
export type OarTurnOutcome = {
    readonly kind: 'completed';
    readonly structuredOutput?: unknown;
} | {
    readonly kind: 'aborted';
} | {
    readonly kind: 'failed';
    readonly failure: string;
    readonly reason: string;
};
export type OarWaitResult = {
    readonly kind: 'turn';
    readonly outcome: OarTurnOutcome;
} | {
    readonly kind: 'handled';
};
/** Per-input terminal evidence observed on the native stream. */
export interface OarInputTerminal {
    readonly inputId: string;
    readonly state: 'consumed' | 'dropped';
}
export interface OarOpenRequest {
    readonly runtime: RuntimeId;
    readonly cwd: string;
    readonly policy: PolicySnapshot;
    readonly resume?: string;
    /** Every record this opened native stream produces, including a fresh resume's seq-zero segment. */
    readonly onRecord?: (record: RawEvent) => void;
}
/** One opened or resumed native OAR session. */
export interface OarSession {
    readonly id: string;
    readonly runtime: RuntimeId;
    readonly canSteer: boolean;
    readonly queueDurable: boolean;
    prompt(text: string, inputId: string): Promise<OarAdmission>;
    steer(text: string, inputId: string): Promise<OarAdmission>;
    abort(): Promise<OarAdmission>;
    waitForTurnEnd(afterSeq: number, inputId: string): Promise<OarWaitResult>;
    /** Terminal per-input evidence observed so far; the caller clears it after folding. */
    drainInputTerminals(): readonly OarInputTerminal[];
    outputText(): string | undefined;
    resetOutput(): void;
    dispose(): Promise<void>;
}
export interface OarPort {
    probe(runtime: RuntimeId): Promise<OarInstallation>;
    open(request: OarOpenRequest): Promise<OarSession>;
}
