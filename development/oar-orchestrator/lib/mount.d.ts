/** Mounts the unified control tools only into trees that own a published external handle. */
import type { Context } from '@deepseek-ai/cordis';
import type { OrchestratorEngine } from './engine.ts';
export declare class ControlMounts {
    private readonly ctx;
    private readonly engine;
    private readonly mounted;
    private readonly disposers;
    constructor(ctx: Context, engine: OrchestratorEngine);
    /** Install the three control tools for one engaged Agent. Never throws into an Agent lifecycle event. */
    private ensure;
    private ensureIfResolvable;
    private getAgent;
    /** Reconcile every idle agent in a tree after its first published external handle. */
    reconcileIdleTree(rootSessionId: string): void;
    /** Scan already-live Agents after the plugin (re)loads; running steps wait for their next safe point. */
    reconcileIdleAll(): void;
    start(): void;
    dispose(): Promise<void>;
}
