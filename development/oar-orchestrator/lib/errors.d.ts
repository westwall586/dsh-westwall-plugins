/** Stable error identities surfaced to the model and tool tests. */
import { HarnessError } from '@deepseek-ai/dsh-error';
export type SubagentErrorCode = 'SUBAGENT_RUNTIME_UNAVAILABLE' | 'SUBAGENT_NAME_TAKEN' | 'SUBAGENT_NAME_INVALID' | 'SUBAGENT_LIMIT_REACHED' | 'SUBAGENT_NOT_FOUND' | 'SUBAGENT_NOT_AUTHORIZED' | 'SUBAGENT_BUSY' | 'SUBAGENT_SESSION_UNAVAILABLE' | 'SUBAGENT_SESSION_IN_USE' | 'SUBAGENT_OPTION_REFUSED' | 'SUBAGENT_RUNTIME_EXITED';
export declare class OarSubagentError extends HarnessError {
    readonly name = "OarSubagentError";
    constructor(message: string, code: SubagentErrorCode, options?: ErrorOptions);
}
