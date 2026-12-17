import type { ProfileActions, ProfileState, RunSource } from './contract.ts';
export declare const HEARTBEAT_INTERVAL_MS = 2000;
export declare const HEARTBEAT_STALE_MS = 6000;
export declare const START_TIMEOUT_MS = 30000;
export declare const STOP_TIMEOUT_MS = 10000;
export declare const HEARTBEAT_GRACE_MS = 2000;
export declare const LOCK_STATE_GRACE_MS = 5000;
export type ActivePhase = 'starting' | 'running' | 'stopping';
export type RunPhase = ActivePhase | 'stopped' | 'failed';
export interface RunRecord {
    version: 1;
    runId: string;
    profile: string;
    port: number;
    /** Listen address used by this run. Absent in records written before addresses were configurable. */
    host?: string;
    /** DSH_HOME used by this run. Absent in records written before homes were configurable. */
    dshHome?: string;
    phase: RunPhase;
    source: RunSource;
    runnerPid: number;
    childPid: number | null;
    startedAt: string;
    heartbeatAt: string;
    endedAt?: string;
    logPath: string;
    lastError: string | null;
    exitCode?: number | null;
    exitSignal?: string | null;
}
export interface LockRecord {
    version: 1;
    runId: string;
    profile: string;
    source: RunSource;
    createdAt: string;
}
export type ActiveStatus = 'starting' | 'running' | 'stopping';
export declare function isActivePhase(phase: RunPhase): phase is ActivePhase;
export declare function parseRunRecord(raw: unknown): RunRecord | null;
export declare function parseLockRecord(raw: unknown): LockRecord | null;
export type FileRead<T> = {
    kind: 'missing';
} | {
    kind: 'corrupt';
    error: string;
} | {
    kind: 'ok';
    value: T;
};
export declare function readJsonRecord<T>(path: string, parse: (raw: unknown) => T | null): Promise<FileRead<T>>;
export declare function heartbeatFresh(record: Pick<RunRecord, 'heartbeatAt'>, nowMs: number): boolean;
export interface ProjectionInput {
    record: RunRecord;
    /** Whether the heartbeat is treated as fresh; the caller owns sleep-wake grace. */
    fresh: boolean;
    portListening: boolean;
    url: {
        ok: boolean;
        problem?: string;
    };
    /** Whether the configured listen address is still assigned (defaults to true). */
    hostAvailable?: boolean;
}
/** Turn a Runner record plus live probes into the state the browser renders. */
export declare function projectRecord(input: ProjectionInput): ProfileState;
export declare function actionsFor(state: ProfileState, builtin: boolean): ProfileActions;
/** Reasons a stopped row is not runnable without a failed start attempt yet. */
export declare function stateAllowsRemoval(state: ProfileState): boolean;
