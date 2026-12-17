/** Shared domain types for the external subagent orchestrator. */
export type RuntimeId = 'codex' | 'claude';
export type ClaudePermissionMode = 'default' | 'dontAsk' | 'acceptEdits' | 'plan';
export type CodexSandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access';
export type CodexPermissionMode = 'inherit' | CodexSandboxMode;
/** Non-secret launch policy captured when a handle is created and replayed on every resume. */
export type PolicySnapshot = {
    readonly runtime: 'codex';
    readonly nativePermissions?: 'inherit';
    readonly sandbox?: CodexSandboxMode;
} | {
    readonly runtime: 'claude';
    readonly permissionMode: ClaudePermissionMode;
};
export type Phase = 'starting' | 'running' | 'idle' | 'interrupted' | 'unknown' | 'abandoned';
export type StopReason = 'completed' | 'aborted' | 'max-tokens' | 'refusal' | 'error';
export type InputKind = 'prompt' | 'steer';
export type InputState = 'requested' | 'accepted' | 'consumed' | 'dropped' | 'unknown';
export interface InputRecord {
    readonly inputId: string;
    readonly kind: InputKind;
    readonly state: InputState;
    readonly seq?: number;
    readonly landed?: InputKind;
    readonly reason?: string;
    readonly at: number;
}
export interface ActiveTurn {
    readonly turnSeq: number;
    readonly inputId: string;
    readonly startedAt: number;
}
export interface LastOutcome {
    readonly settlementId: string;
    readonly stopReason: StopReason;
    readonly text?: string;
    readonly diagnostic?: string;
    readonly endedAt: number;
}
export type NoticeState = 'pending' | 'delivered' | 'superseded';
export interface Notice {
    readonly settlementId: string;
    readonly state: NoticeState;
    readonly attempts: number;
    readonly lastAttemptAt?: number;
}
/** One persisted logical external subagent. */
export interface ExternalRecord {
    readonly handleId: string;
    readonly runtime: RuntimeId;
    readonly runtimeVersion?: string;
    readonly nativeSessionId?: string;
    readonly name: string;
    readonly path: string;
    readonly description: string;
    readonly creatorSessionId: string;
    readonly creatorPath: string;
    readonly rootSessionId: string;
    readonly cwd: string;
    readonly policy: PolicySnapshot;
    readonly phase: Phase;
    readonly publishedAt?: number;
    readonly active?: ActiveTurn;
    readonly inputs: Readonly<Record<string, InputRecord>>;
    readonly lastOutcome?: LastOutcome;
    readonly notice?: Notice;
    readonly createdAt: number;
    readonly updatedAt: number;
}
/** The action one tree-aware tool routes to. */
export type ControlAction = 'send' | 'interrupt' | 'list';
export interface StartRequest {
    readonly creatorSessionId: string;
    readonly runtime: RuntimeId;
    readonly description: string;
    readonly prompt: string;
    readonly name?: string;
}
