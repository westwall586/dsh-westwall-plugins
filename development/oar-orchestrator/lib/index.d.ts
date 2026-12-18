/** Host half of oar-orchestrator: DSH's Leader over local Codex / Claude Code via OAR. */
import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { OrchestratorEngine } from './engine.ts';
import type { OarPort } from './oar/types.ts';
import { TranscriptLog } from './transcript.ts';
import type { ClaudePermissionMode, CodexPermissionMode } from './types.ts';
export declare const name = "oar-orchestrator";
/** Ambient service handle for diagnostics and tests. */
declare module '@deepseek-ai/cordis' {
    interface Context {
        oarOrchestrator?: OrchestratorEngine;
    }
}
export declare const inject: string[];
export interface Config {
    /** Enable the OAR-backed Codex start tool when a local Codex installation is found. */
    codexEnabled: Volatile<boolean>;
    /** `inherit` follows local Codex config; the other modes pass an explicit OAR sandbox. */
    codexPermission: Volatile<CodexPermissionMode>;
    /** Enable the OAR-backed Claude Code start tool when a local Claude Code installation is found. */
    claudeEnabled: Volatile<boolean>;
    /** Claude Code permission mode; OAR runs non-interactively and never falls back to YOLO. */
    claudePermission: Volatile<ClaudePermissionMode>;
}
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    codexEnabled: z<boolean, boolean, "volatile-defined">;
    codexPermission: z<"read-only" | "workspace-write" | "danger-full-access" | "inherit", "read-only" | "workspace-write" | "danger-full-access" | "inherit", "volatile-defined">;
    claudeEnabled: z<boolean, boolean, "volatile-defined">;
    claudePermission: z<"default" | "dontAsk" | "acceptEdits" | "plan", "default" | "dontAsk" | "acceptEdits" | "plan", "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    codexEnabled: z<boolean, boolean, "volatile-defined">;
    codexPermission: z<"read-only" | "workspace-write" | "danger-full-access" | "inherit", "read-only" | "workspace-write" | "danger-full-access" | "inherit", "volatile-defined">;
    claudeEnabled: z<boolean, boolean, "volatile-defined">;
    claudePermission: z<"default" | "dontAsk" | "acceptEdits" | "plan", "default" | "dontAsk" | "acceptEdits" | "plan", "volatile-defined">;
}>>, "plain">;
export declare function apply(ctx: Context, config: Config): Promise<void>;
/** Test seam: the same plugin with an injected OarPort instead of real CLIs. */
export declare function applyWithDeps(ctx: Context, config: Config, deps?: {
    readonly port?: OarPort;
    readonly transcripts?: TranscriptLog;
}): Promise<void>;
