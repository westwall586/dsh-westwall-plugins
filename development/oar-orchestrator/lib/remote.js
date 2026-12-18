import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { published } from "./state.js";
const RUNTIMES = ['codex', 'claude'];
function summaryOf(record) {
    return {
        handleId: record.handleId,
        runtime: record.runtime,
        name: record.name,
        path: record.path,
        description: record.description,
        phase: record.phase,
        cwd: record.cwd,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        ...(record.publishedAt === undefined ? {} : { publishedAt: record.publishedAt }),
        ...(record.nativeSessionId === undefined ? {} : { nativeSessionId: record.nativeSessionId }),
        ...(record.active === undefined ? {} : { active: { startedAt: record.active.startedAt } }),
        ...(record.lastOutcome === undefined ? {} : {
            lastOutcome: {
                stopReason: record.lastOutcome.stopReason,
                endedAt: record.lastOutcome.endedAt,
                ...(record.lastOutcome.diagnostic === undefined ? {} : { diagnostic: record.lastOutcome.diagnostic }),
            },
        }),
    };
}
function detailOf(record) {
    return {
        ...summaryOf(record),
        ...(record.lastOutcome?.text === undefined ? {} : { lastOutcomeText: record.lastOutcome.text }),
    };
}
/** Make an OAR record lossless over the Gateway's JSON-only stream items. */
function wireValue(value) {
    return JSON.parse(JSON.stringify(value));
}
function invocationSignal(ctx) {
    return ctx.invocation?.signal;
}
export function handleSummaries(records) {
    return [...records].filter(published).map(summaryOf).sort((a, b) => a.createdAt - b.createdAt);
}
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
    /** Snapshot first, then a fresh snapshot whenever this Session tree's handles change. */
    async *watchTree(sessionId) {
        const engine = this.ctx.oarOrchestrator;
        if (engine === undefined) {
            yield { handles: [] };
            return;
        }
        const signal = invocationSignal(this.ctx);
        let dirty = true;
        let wake;
        const changed = () => {
            dirty = true;
            wake?.();
            wake = undefined;
        };
        const aborted = () => {
            wake?.();
            wake = undefined;
        };
        const stopChanges = engine.onChanged(changed);
        signal?.addEventListener('abort', aborted, { once: true });
        let last = '';
        try {
            while (!signal?.aborted) {
                if (!dirty) {
                    await new Promise(resolve => { wake = resolve; });
                    continue;
                }
                dirty = false;
                const handles = handleSummaries(engine.recordsForView(sessionId));
                const encoded = JSON.stringify(handles);
                if (encoded === last)
                    continue;
                last = encoded;
                yield wireValue({ handles });
            }
        }
        finally {
            stopChanges();
            signal?.removeEventListener('abort', aborted);
        }
    }
    /**
     * Replay one handle's journal (every OAR stream segment, in order), then
     * follow new records and handle-state changes until the view closes.
     */
    async *watchTranscript(handleId) {
        const engine = this.ctx.oarOrchestrator;
        if (engine === undefined)
            throw new Error('oarRuntime: the orchestrator is not available');
        const record = engine.getRecord(handleId);
        if (record === undefined || !published(record))
            throw new Error(`oarRuntime: no external subagent ${handleId}`);
        const transcripts = engine.transcripts;
        if (transcripts === undefined)
            throw new Error('oarRuntime: transcript recording is unavailable');
        const rootSessionId = record.rootSessionId;
        const signal = invocationSignal(this.ctx);
        const queued = [];
        let handleDirty = true;
        let wake;
        const poke = () => {
            wake?.();
            wake = undefined;
        };
        const offChanged = engine.onChanged(root => {
            if (root !== rootSessionId)
                return;
            handleDirty = true;
            poke();
        });
        const onAbort = () => poke();
        signal?.addEventListener('abort', onAbort, { once: true });
        let watch;
        try {
            watch = await transcripts.openWatch(handleId, entry => {
                queued.push(entry);
                poke();
            });
        }
        catch (error) {
            offChanged();
            signal?.removeEventListener('abort', onAbort);
            throw error;
        }
        try {
            const initial = detailOf(engine.getRecord(handleId) ?? record);
            let sentHandle = JSON.stringify(initial);
            yield wireValue({ kind: 'snapshot', handle: initial, entries: watch.entries });
            while (!signal?.aborted) {
                if (queued.length > 0) {
                    const entries = queued.splice(0);
                    yield wireValue({ kind: 'records', entries });
                    continue;
                }
                if (handleDirty) {
                    handleDirty = false;
                    const current = engine.getRecord(handleId);
                    if (current !== undefined) {
                        const detail = detailOf(current);
                        const encoded = JSON.stringify(detail);
                        if (encoded !== sentHandle) {
                            sentHandle = encoded;
                            yield wireValue({ kind: 'handle', handle: detail });
                        }
                    }
                    continue;
                }
                await new Promise(resolve => { wake = resolve; });
            }
        }
        finally {
            watch.close();
            offChanged();
            signal?.removeEventListener('abort', onAbort);
        }
    }
}
Object.defineProperty(OarRuntimeRemote.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
    configurable: true,
    value: Object.freeze({
        version: 1,
        methods: [
            { method: 'status', invocation: { kind: 'direct' } },
            { method: 'refresh', invocation: { kind: 'direct' } },
            { method: 'watchTree', invocation: { kind: 'direct' }, mode: 'stream' },
            { method: 'watchTranscript', invocation: { kind: 'direct' }, mode: 'stream' },
        ],
    }),
});
//# sourceMappingURL=remote.js.map