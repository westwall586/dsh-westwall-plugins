/** Production OarPort over the bundled OAR runtime registry. */
import { awaitTurnEnd, defaultRuntimes, SessionNotFoundError, SessionUnavailableError, UnsupportedOptionError, } from '@botiverse/oar';
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess';
import { OarSubagentError } from "../errors.js";
/**
 * Translate DSH's credential scrub into OAR's inherited-environment overlay.
 * Mirrors the experimental OAR provider: OAR merges `env` over the parent
 * process, so every scrubbed-away name must be explicitly removed and changed
 * proxy values restated.
 */
export function oarEnvironment(extra = {}) {
    const scrubbed = scrubbedParentEnv();
    const overlay = {};
    for (const key of Object.keys(process.env)) {
        if (!Object.hasOwn(scrubbed, key))
            overlay[key] = null;
    }
    for (const [key, value] of Object.entries(scrubbed)) {
        if (process.env[key] !== value)
            overlay[key] = value;
    }
    return { ...overlay, ...extra };
}
function safeError(error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
function snapshotInfo(snapshot) {
    if (snapshot === undefined)
        return { kind: 'unsupported', reason: 'runtime has no installation probe' };
    if (snapshot.kind === 'available') {
        return {
            kind: 'available',
            ...(snapshot.via === 'executable' ? { command: snapshot.command } : {}),
            ...(snapshot.via === 'executable' && snapshot.version !== undefined ? { version: snapshot.version } : {}),
        };
    }
    if (snapshot.kind === 'not_found')
        return { kind: 'not_found' };
    return {
        kind: 'unsupported',
        ...('reason' in snapshot ? { reason: snapshot.reason } : {}),
        ...('installedVersion' in snapshot && snapshot.installedVersion !== undefined
            ? { version: snapshot.installedVersion } : {}),
    };
}
/**
 * SessionOptions that are not persisted by native runtimes. Re-supplied on
 * every open/resume from the handle's stored snapshot.
 */
export function buildSessionOptions(request) {
    const extra = {};
    if (request.policy.runtime === 'codex') {
        if (request.policy.sandbox !== undefined)
            extra.OAR_CODEX_SANDBOX = request.policy.sandbox;
    }
    const base = {
        cwd: request.cwd,
        env: oarEnvironment(extra),
        ...(request.resume === undefined ? {} : { resume: request.resume }),
    };
    if (request.policy.runtime === 'codex') {
        return request.policy.nativePermissions === 'inherit'
            ? { ...base, nativePermissions: 'inherit' }
            : base;
    }
    return { ...base, launchArgs: ['--permission-mode', request.policy.permissionMode] };
}
function admission(outcome) {
    if (outcome.kind === 'accepted')
        return { kind: 'accepted', seq: outcome.seq };
    return {
        kind: 'rejected',
        code: outcome.code,
        reason: outcome.reason,
        ...(outcome.failure === undefined ? {} : { failure: outcome.failure }),
    };
}
function normalizeOutcome(outcome) {
    if (outcome.kind === 'completed') {
        return { kind: 'completed', ...(outcome.structuredOutput === undefined ? {} : { structuredOutput: outcome.structuredOutput }) };
    }
    if (outcome.kind === 'aborted')
        return { kind: 'aborted' };
    return { kind: 'failed', failure: outcome.failure, reason: outcome.reason };
}
class ProductionOarSession {
    id;
    canSteer;
    queueDurable;
    session;
    runtime;
    parts = [];
    terminals = new Map();
    unsubscribe;
    unsubscribeRaw;
    disposed = false;
    constructor(session, runtime, onRecord) {
        this.session = session;
        this.runtime = runtime;
        this.id = session.id;
        this.canSteer = typeof session.steer === 'function';
        this.queueDurable = session.capabilities.queue.durable;
        // Subscribe right after open, before the first prompt. Events() is a
        // synchronous side-tap and does not replay by default; there is no turn
        // yet, so nothing from an earlier turn can be missed.
        this.unsubscribe = session.events((event) => {
            if (event.sessionId !== this.id || event.agentPath.length !== 0)
                return;
            if (event.kind === 'text_delta') {
                this.appendText(event);
                return;
            }
            if (event.kind === 'input_dropped') {
                const inputId = 'inputId' in event ? event.inputId : undefined;
                if (typeof inputId === 'string')
                    this.terminals.set(inputId, 'dropped');
                return;
            }
            if (event.kind === 'input_handled') {
                const inputId = 'inputId' in event ? event.inputId : undefined;
                if (typeof inputId === 'string')
                    this.terminals.set(inputId, 'consumed');
                return;
            }
            if (event.kind === 'turn_ended') {
                if (event.inputId !== undefined)
                    this.terminals.set(event.inputId, 'consumed');
                for (const inputId of event.inputIds ?? [])
                    this.terminals.set(inputId, 'consumed');
            }
        });
        // Start from seq -1: records produced while the runtime opened are part of
        // this stream and must not be lost before the sink is attached.
        this.unsubscribeRaw = onRecord === undefined
            ? undefined
            : session.rawEvents(onRecord, { sessionId: session.id, afterSeq: -1 });
    }
    appendText(event) {
        const index = event.messageId === undefined
            ? this.parts.length === 0 || this.parts[this.parts.length - 1]?.messageId !== undefined
                ? -1
                : this.parts.length - 1
            : this.parts.findIndex(part => part.messageId === event.messageId);
        if (index === -1) {
            const part = {
                ...(event.messageId === undefined ? {} : { messageId: event.messageId }),
                ...(event.phase === undefined ? {} : { phase: event.phase }),
                text: event.text,
            };
            this.parts.push(part);
            return;
        }
        const existing = this.parts[index];
        if (event.phase !== undefined)
            existing.phase = event.phase;
        existing.text += event.text;
    }
    prompt(text, inputId) {
        this.resetOutput();
        this.assertOpen();
        return this.session.prompt(text, { inputId }).then(admission);
    }
    steer(text, inputId) {
        this.assertOpen();
        const steer = this.session.steer;
        if (steer === undefined) {
            return Promise.resolve({ kind: 'rejected', code: 'unsupported', reason: 'this runtime cannot steer' });
        }
        return steer.call(this.session, text, { inputId }).then(admission);
    }
    abort() {
        this.assertOpen();
        return this.session.abort().then(admission);
    }
    drainInputTerminals() {
        const result = [...this.terminals].map(([inputId, state]) => ({ inputId, state }));
        this.terminals.clear();
        return result;
    }
    async waitForTurnEnd(afterSeq, inputId) {
        const result = await awaitTurnEnd(this.session, afterSeq, inputId);
        if (result.kind === 'handled')
            return { kind: 'handled' };
        return { kind: 'turn', outcome: normalizeOutcome(result) };
    }
    resetOutput() {
        this.parts = [];
    }
    outputText() {
        return foldOarOutput(this.runtime, this.parts);
    }
    assertOpen() {
        if (this.disposed)
            throw new OarSubagentError('the external session has been disposed', 'SUBAGENT_SESSION_UNAVAILABLE');
    }
    async dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.unsubscribe();
        this.unsubscribeRaw?.();
        await this.session.dispose();
    }
}
/**
 * Select the final assistant text from OAR text deltas.
 * Codex: last non-empty final_answer, then partial_answer, then unphased;
 * commentary is excluded. Claude: last non-empty message in stream order.
 * Deltas without a message id share one part.
 */
export function foldOarOutput(runtime, parts) {
    if (runtime === 'claude') {
        for (let index = parts.length - 1; index >= 0; index -= 1) {
            const text = parts[index].text;
            if (text.length > 0)
                return text;
        }
        return undefined;
    }
    let final;
    let partial;
    let plain;
    for (const part of parts) {
        if (part.text.length === 0)
            continue;
        if (part.phase === 'final_answer')
            final = part.text;
        else if (part.phase === 'partial_answer')
            partial = part.text;
        else if (part.phase === undefined || part.phase === '')
            plain = part.text;
    }
    return final ?? partial ?? plain;
}
function runtimeFor(id) {
    const runtime = defaultRuntimes.get(id);
    if (runtime === undefined)
        throw new OarSubagentError(`unknown OAR runtime: ${id}`, 'SUBAGENT_RUNTIME_UNAVAILABLE');
    return runtime;
}
/** OarPort backed by the real `@botiverse/oar` package and local CLIs. */
export class OarRuntimePort {
    async probe(runtimeId) {
        const runtime = defaultRuntimes.get(runtimeId);
        if (runtime === undefined)
            return { kind: 'unsupported', reason: `unknown OAR runtime: ${runtimeId}` };
        if (runtime.installation === undefined)
            return { kind: 'unsupported', reason: 'runtime has no installation probe' };
        try {
            return snapshotInfo(await runtime.installation({ env: oarEnvironment(), timeoutMs: 30_000 }));
        }
        catch (error) {
            return { kind: 'unsupported', reason: safeError(error) };
        }
    }
    async open(request) {
        const runtime = runtimeFor(request.runtime);
        if (runtime.installation === undefined) {
            throw new OarSubagentError(`${request.runtime} cannot be probed for installation`, 'SUBAGENT_RUNTIME_UNAVAILABLE');
        }
        let installation;
        try {
            installation = await runtime.installation({ env: oarEnvironment(), timeoutMs: 30_000 });
        }
        catch (error) {
            throw new OarSubagentError(`failed to probe ${request.runtime}: ${safeError(error)}`, 'SUBAGENT_RUNTIME_UNAVAILABLE', { cause: error });
        }
        if (installation.kind !== 'available') {
            const reason = installation.kind === 'not_found' ? 'not installed' : installation.reason;
            throw new OarSubagentError(`${request.runtime} is unavailable: ${reason}`, 'SUBAGENT_RUNTIME_UNAVAILABLE');
        }
        try {
            const session = await runtime.session(installation, buildSessionOptions(request));
            return new ProductionOarSession(session, request.runtime, request.onRecord);
        }
        catch (error) {
            if (error instanceof SessionNotFoundError) {
                throw new OarSubagentError(`native session ${request.resume ?? ''} was not found`, 'SUBAGENT_SESSION_UNAVAILABLE', { cause: error });
            }
            if (error instanceof SessionUnavailableError) {
                throw new OarSubagentError(error.reason === 'in_use'
                    ? 'native session is in use by another process; close it there before retrying'
                    : 'native session is archived; unarchive it in the native CLI before retrying', error.reason === 'in_use' ? 'SUBAGENT_SESSION_IN_USE' : 'SUBAGENT_SESSION_UNAVAILABLE', { cause: error });
            }
            if (error instanceof UnsupportedOptionError) {
                throw new OarSubagentError(`the selected runtime refused a session option: ${error.message}`, 'SUBAGENT_OPTION_REFUSED', { cause: error });
            }
            throw new OarSubagentError(`failed to open ${request.runtime}: ${safeError(error)}`, 'SUBAGENT_SESSION_UNAVAILABLE', { cause: error });
        }
    }
}
/** Current policy for one runtime, from user-facing settings. */
export function defaultPolicy(runtime) {
    return runtime === 'codex'
        ? { runtime: 'codex', nativePermissions: 'inherit' }
        : { runtime: 'claude', permissionMode: 'dontAsk' };
}
//# sourceMappingURL=oar-port.js.map