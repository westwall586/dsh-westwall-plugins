/** Model-visible tools. Start tools are host-global; control tools are mounted per engaged tree. */
import { type ToolDefinition } from '@deepseek-ai/dsh-tools';
import type { OrchestratorEngine } from './engine.ts';
import type { PolicySnapshot, RuntimeId } from './types.ts';
export interface StartToolOptions {
    readonly engine: OrchestratorEngine;
    readonly runtime: RuntimeId;
    readonly policy: () => PolicySnapshot;
    readonly enabled?: () => boolean;
}
/** A host-global start tool bound to one OAR runtime. */
export declare function createStartTool(options: StartToolOptions): ToolDefinition;
export declare function createSendMessageTool(engine: OrchestratorEngine): ToolDefinition;
export declare function createListAgentsTool(engine: OrchestratorEngine): ToolDefinition;
export declare function createInterruptAgentTool(engine: OrchestratorEngine): ToolDefinition;
