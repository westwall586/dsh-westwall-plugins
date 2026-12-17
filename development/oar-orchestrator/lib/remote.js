import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
const RUNTIMES = ['codex', 'claude'];
/** Host service exposed to the browser as the `oarRuntime` Remote namespace. */
export class OarRuntimeRemote extends TypertRemoteService {
    static inject = ['oarOrchestrator'];
    constructor(ctx) {
        super(ctx, 'oarRuntime');
    }
    status() {
        const engine = this.ctx.oarOrchestrator;
        return {
            runtimes: RUNTIMES.map(runtime => {
                const info = engine?.installations.get(runtime);
                return {
                    runtime,
                    kind: info?.kind ?? 'not_found',
                    ...(info?.version === undefined ? {} : { version: info.version }),
                    ...(info?.command === undefined ? {} : { command: info.command }),
                    ...(info?.reason === undefined ? {} : { reason: info.reason }),
                };
            }),
        };
    }
    async refresh() {
        await this.ctx.oarOrchestrator?.refreshAvailability();
        return this.status();
    }
}
Object.defineProperty(OarRuntimeRemote.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
    configurable: true,
    value: Object.freeze({
        version: 1,
        methods: [
            { method: 'status', invocation: { kind: 'direct' } },
            { method: 'refresh', invocation: { kind: 'direct' } },
        ],
    }),
});
//# sourceMappingURL=remote.js.map