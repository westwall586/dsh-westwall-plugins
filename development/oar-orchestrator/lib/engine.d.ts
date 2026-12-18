/** Stateful control plane for logical external subagents. */
import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { OarInstallation, OarPort } from './oar/types.ts';
import type { RecordStore } from './store.ts';
import type { TranscriptLog } from './transcript.ts';
import type { ExternalRecord, PolicySnapshot, RuntimeId } from './types.ts';
export interface EngineOptions {
    readonly ctx: Context;
    readonly store: RecordStore;
    readonly port: OarPort;
    readonly transcripts?: TranscriptLog;
    readonly now?: () => number;
    readonly newId?: () => string;
}
export interface StartSubagentInput {
    readonly creator: Agent;
    readonly runtime: RuntimeId;
    readonly description: string;
    readonly prompt: string;
    readonly name?: string;
    readonly policy: PolicySnapshot;
    readonly signal: AbortSignal;
}
export interface StartResult {
    readonly handleId: string;
    readonly name: string;
    readonly path: string;
}
export type ListAgentStatus = 'running' | 'inactive' | 'corrupt' | 'unsupported' | 'unavailable';
export interface ListAgentEntry {
    readonly name: string;
    readonly status: ListAgentStatus;
    readonly description?: string;
}
export interface ListAgentsResult {
    readonly running: number;
    readonly limit: number;
    readonly agents: ListAgentEntry[];
}
export declare class OrchestratorEngine {
    private readonly ctx;
    private readonly store;
    private readonly port;
    private readonly now;
    private readonly newId;
    private readonly records;
    private readonly sessions;
    private readonly pendingOutcomes;
    private readonly locks;
    private readonly engagedListeners;
    private readonly changeListeners;
    readonly transcripts: TranscriptLog | undefined;
    private availabilityRefresh;
    private closing;
    /** Latest installation probe result per runtime; read by the settings page. */
    readonly installations: Map<RuntimeId, OarInstallation>;
    private initialized;
    constructor(options: EngineOptions);
    /** Rebuild indexes from persisted records and convert a previous run's active states. */
    init(): Promise<void>;
    /** Observe rows published by this plugin, so the mount layer can install controls. */
    onTreeEngaged(listener: (rootSessionId: string) => void): () => void;
    /** Wake live UI watchers after a handle's visible state changed. */
    onChanged(listener: (rootSessionId: string) => void): () => void;
    private emitChanged;
    private recordSink;
    hasPublishedHandle(rootSessionId: string): boolean;
    recordsForRoot(rootSessionId: string): ExternalRecord[];
    /**
     * Handles a Session panel or start receipt should show. A root shows its
     * whole tree; a local child shows the whole tree once it has created an
     * external handle of its own.
     */
    recordsForView(sessionId: string): ExternalRecord[];
    getRecord(handleId: string): ExternalRecord | undefined;
    allRecords(): readonly ExternalRecord[];
    private emitEngaged;
    private lockTree;
    private serial;
    private localTree;
    private assertNameFree;
    private admissionFailure;
    /** Start a new continuable external subagent. The name is published only after OAR accepts the first input. */
    startSubagent(input: StartSubagentInput): Promise<StartResult>;
    private watchTurn;
    private onWaitFailure;
    private onWaitResult;
    private settle;
    private deliverNotice;
    /** Re-inject every undelivered notice owned by this parent (session reopen or plugin late load). */
    deliverPendingNotices(agent: Agent): Promise<void>;
    /** Observed Session log delivery confirmation for an at-least-once notice. */
    onSessionEvent(session: {
        readonly id: string;
    }, event: {
        readonly type: string;
        readonly data?: unknown;
    }): void;
    private resolveTarget;
    /** Route the unified send_message tool. */
    sendMessage(caller: Agent, target: string, message: string, signal: AbortSignal): Promise<{
        messageId: string;
    }>;
    private sendToExternal;
    setAvailabilityRefresh(refresh: () => Promise<void>): void;
    /** Re-run both installation probes and let the plugin re-sync start tools. */
    refreshAvailability(): Promise<void>;
    /** Whether the caller may interrupt an external handle: creator or a DSH ancestor of the creator. */
    canInterrupt(caller: Agent, record: ExternalRecord): boolean;
    /** Route the unified interrupt_agent tool. */
    interruptAgent(caller: Agent, target: string, signal: AbortSignal): Promise<{
        accepted: true;
    }>;
    /** Merge local continuable rows with this tree's published external rows. */
    listAgents(caller: Agent, signal: AbortSignal): Promise<ListAgentsResult>;
    /** Abort and persist interrupted active handles before the plugin unloads. */
    shutdown(): Promise<void>;
    /** Snapshot for diagnostics/settings: probe-independent state. */
    counts(): {
        records: number;
        engagedRoots: number;
    };
}
