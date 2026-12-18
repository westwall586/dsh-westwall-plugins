import z from '@deepseek-ai/schemastery';
import { dshPath } from '@deepseek-ai/dsh-home-paths';
import { OrchestratorEngine } from "./engine.js";
import { ControlMounts } from "./mount.js";
import { OarRuntimePort } from "./oar/oar-port.js";
import { OarRuntimeRemote } from "./remote.js";
import { openDomainStore } from "./store.js";
import { createStartTool } from "./tools.js";
import { TranscriptLog } from "./transcript.js";
import { makePolicy } from "./state.js";
const PREFIX = '[dsh-oar-orchestrator]';
export const name = 'oar-orchestrator';
export const inject = ['tools', 'agents', 'subagents', 'systemPrompt', 'workingDirectory', 'storageDomain'];
export const Config = z.object({
    codexEnabled: z.boolean().default(true).volatile(),
    codexPermission: z.union(['inherit', 'read-only', 'workspace-write', 'danger-full-access']).default('inherit').volatile(),
    claudeEnabled: z.boolean().default(true).volatile(),
    claudePermission: z.union(['default', 'dontAsk', 'acceptEdits', 'plan']).default('dontAsk').volatile(),
});
const RUNTIMES = ['codex', 'claude'];
function readValue(value, fallback) {
    if (value === undefined)
        return fallback;
    if (typeof value === 'object' && value !== null && typeof value.get === 'function') {
        return value.get();
    }
    return value;
}
function policyFor(runtime, config) {
    if (runtime === 'codex') {
        return makePolicy('codex', readValue(config.codexPermission, 'inherit'));
    }
    return makePolicy('claude', readValue(config.claudePermission, 'dontAsk'));
}
function runtimeEnabled(runtime, config) {
    return runtime === 'codex'
        ? readValue(config.codexEnabled, true)
        : readValue(config.claudeEnabled, true);
}
export async function apply(ctx, config) {
    const transcripts = new TranscriptLog(dshPath('state', 'oar-orchestrator', 'transcripts'));
    await applyWithDeps(ctx, config, { transcripts });
}
/** Test seam: the same plugin with an injected OarPort instead of real CLIs. */
export async function applyWithDeps(ctx, config, deps = {}) {
    const facility = ctx.get('storageDomain');
    if (facility === undefined) {
        throw new Error(`${PREFIX} storageDomain service is unavailable; cannot open subagent_external`);
    }
    const store = await openDomainStore(facility);
    const port = deps.port ?? new OarRuntimePort();
    const engine = new OrchestratorEngine({
        ctx, store, port,
        ...(deps.transcripts === undefined ? {} : { transcripts: deps.transcripts }),
    });
    ctx.provide('oarOrchestrator', engine);
    await engine.init();
    const mounts = new ControlMounts(ctx, engine);
    mounts.start();
    mounts.reconcileIdleAll();
    // Confirm at-least-once notices by observing the parent Session log, and
    // re-inject pending ones when a parent Agent is (re)opened.
    ctx.on('session/event', (session, event) => engine.onSessionEvent(session, event));
    ctx.on('agent/created', (payload) => {
        void engine.deliverPendingNotices(payload.agent).catch(error => {
            console.warn(`${PREFIX} failed to deliver pending notices:`, error);
        });
        return undefined;
    });
    for (const agent of ctx.agents.list()) {
        void engine.deliverPendingNotices(agent).catch(error => {
            console.warn(`${PREFIX} failed to deliver pending notices:`, error);
        });
    }
    const installations = engine.installations;
    const startTools = new Map();
    const syncStartTools = () => {
        for (const runtime of RUNTIMES) {
            const wanted = runtimeEnabled(runtime, config) && installations.get(runtime)?.kind === 'available';
            const current = startTools.get(runtime);
            if (wanted && current === undefined) {
                try {
                    startTools.set(runtime, ctx.tools.register(createStartTool({
                        engine,
                        runtime,
                        policy: () => policyFor(runtime, config),
                        enabled: () => runtimeEnabled(runtime, config),
                    })));
                }
                catch (error) {
                    console.warn(`${PREFIX} could not register the ${runtime} start tool:`, error);
                }
            }
            else if (!wanted && current !== undefined) {
                startTools.delete(runtime);
                try {
                    current();
                }
                catch { /* already disposed */ }
            }
        }
    };
    let refreshing = false;
    let refreshAgain = false;
    const refreshAvailability = async () => {
        if (refreshing) {
            refreshAgain = true;
            return;
        }
        refreshing = true;
        try {
            do {
                refreshAgain = false;
                const results = await Promise.all(RUNTIMES.map(async (runtime) => [runtime, await port.probe(runtime)]));
                for (const [runtime, result] of results)
                    installations.set(runtime, result);
                syncStartTools();
            } while (refreshAgain);
        }
        finally {
            refreshing = false;
        }
    };
    engine.setAvailabilityRefresh(refreshAvailability);
    await refreshAvailability().catch(error => {
        console.warn(`${PREFIX} initial runtime probe failed:`, error);
    });
    await ctx.plugin(OarRuntimeRemote);
    // Volatile Config fields do not remount the plugin. Re-read them when the
    // Loader applies a live update; settings writes emit the same event. A probe
    // refresh also covers removing/adding a start tool after a settings save.
    ctx.on('loader/volatile-update', () => { void refreshAvailability(); });
    ctx.on('settings/document-updated', (ns) => {
        if (ns === name)
            void refreshAvailability();
    });
    ctx.effect(() => async () => {
        for (const dispose of startTools.values()) {
            try {
                dispose();
            }
            catch { /* already disposed */ }
        }
        startTools.clear();
        await mounts.dispose();
        await engine.shutdown();
    }, 'oar-orchestrator lifecycle');
}
//# sourceMappingURL=index.js.map