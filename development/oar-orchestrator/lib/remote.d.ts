/** Remote status surface for the settings page: probe results and explicit refresh. */
import type { Context } from '@deepseek-ai/cordis';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { RuntimeId } from './types.ts';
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
/** Host service exposed to the browser as the `oarRuntime` Remote namespace. */
export declare class OarRuntimeRemote extends TypertRemoteService {
    static inject: string[];
    constructor(ctx: Context);
    status(): RuntimeStatusView;
    refresh(): Promise<RuntimeStatusView>;
}
