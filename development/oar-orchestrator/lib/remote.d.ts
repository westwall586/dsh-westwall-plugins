/** Remote surface for settings, external-handle summaries, and their recorded transcripts. */
import type { Context } from '@deepseek-ai/cordis';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { TranscriptEntry } from './transcript.ts';
import type { ExternalRecord, RuntimeId } from './types.ts';
export interface RuntimeStatus {
    readonly runtime: RuntimeId;
    readonly kind: 'available' | 'not_found' | 'unsupported';
    readonly version?: string;
    readonly command?: string;
    readonly reason?: string;
}
export interface RuntimeStatusView {
    readonly runtimes: readonly RuntimeStatus[];
}
export interface HandleSummary {
    readonly handleId: string;
    readonly runtime: RuntimeId;
    readonly name: string;
    readonly path: string;
    readonly description: string;
    readonly phase: ExternalRecord['phase'];
    readonly cwd: string;
    readonly createdAt: number;
    readonly updatedAt: number;
    readonly publishedAt?: number;
    readonly nativeSessionId?: string;
    readonly active?: {
        readonly startedAt: number;
    };
    readonly lastOutcome?: {
        readonly stopReason: NonNullable<ExternalRecord['lastOutcome']>['stopReason'];
        readonly endedAt: number;
        readonly diagnostic?: string;
    };
}
export interface HandleDetail extends HandleSummary {
    readonly lastOutcomeText?: string;
}
export interface HandleTreeEvent {
    readonly handles: readonly HandleSummary[];
}
export type TranscriptStreamEvent = {
    readonly kind: 'snapshot';
    readonly handle: HandleDetail;
    readonly entries: readonly TranscriptEntry[];
} | {
    readonly kind: 'records';
    readonly entries: readonly TranscriptEntry[];
} | {
    readonly kind: 'handle';
    readonly handle: HandleDetail;
};
export declare function handleSummaries(records: Iterable<ExternalRecord>): HandleSummary[];
/** Host service exposed to the browser as the `oarRuntime` Remote namespace. */
export declare class OarRuntimeRemote extends TypertRemoteService {
    static inject: string[];
    constructor(ctx: Context);
    status(): RuntimeStatusView;
    refresh(): Promise<RuntimeStatusView>;
    /** Snapshot first, then a fresh snapshot whenever this Session tree's handles change. */
    watchTree(sessionId: string): AsyncGenerator<HandleTreeEvent, void, void>;
    /**
     * Replay one handle's journal (every OAR stream segment, in order), then
     * follow new records and handle-state changes until the view closes.
     */
    watchTranscript(handleId: string): AsyncGenerator<TranscriptStreamEvent, void, void>;
}
