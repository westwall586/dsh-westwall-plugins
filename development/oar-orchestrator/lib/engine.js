import { OarSubagentError } from "./errors.js";
import { createSettlementNotice } from "./notify.js";
import { mapOarOutcome, truncateDiagnostic } from "./outcome.js";
import { activeCount, childPath, clearActive, isReservedName, isValidName, nextDefaultName, published, unsettledInputs, updateInput, updateRecord, validateRequestedName, withInput, withPhase, } from "./state.js";
function intoUnknown(record, now, reason) {
    let next = record;
    for (const input of Object.values(record.inputs)) {
        if (input.state === 'requested' || input.state === 'accepted') {
            next = updateInput(next, input.inputId, now, { state: 'unknown', reason });
        }
    }
    return clearActive(next, now);
}
function settlementOf(record, stopReason, text, diagnostic, settlementId, now) {
    return {
        lastOutcome: {
            settlementId,
            stopReason,
            ...(text === undefined || text.length === 0 ? {} : { text }),
            ...(diagnostic === undefined || diagnostic.length === 0 ? {} : { diagnostic: truncateDiagnostic(diagnostic) }),
            endedAt: now,
        },
        notice: { settlementId, state: 'pending', attempts: 0 },
    };
}
export class OrchestratorEngine {
    ctx;
    store;
    port;
    now;
    newId;
    records = new Map();
    sessions = new Map();
    pendingOutcomes = new Map();
    locks = new Map();
    engagedListeners = new Set();
    changeListeners = new Set();
    transcripts;
    availabilityRefresh;
    closing = false;
    /** Latest installation probe result per runtime; read by the settings page. */
    installations = new Map();
    initialized = false;
    constructor(options) {
        this.ctx = options.ctx;
        this.store = options.store;
        this.port = options.port;
        this.transcripts = options.transcripts;
        this.now = options.now ?? (() => Date.now());
        this.newId = options.newId ?? (() => crypto.randomUUID());
    }
    /** Rebuild indexes from persisted records and convert a previous run's active states. */
    async init() {
        if (this.initialized)
            return;
        const loaded = await this.store.load();
        this.records.clear();
        for (const record of loaded)
            this.records.set(record.handleId, record);
        const now = this.now();
        for (const record of [...this.records.values()]) {
            let next = record;
            if (record.phase === 'starting' || record.phase === 'running') {
                if (record.publishedAt === undefined) {
                    next = withPhase(intoUnknown(record, now, 'plugin stopped before the name was published'), 'abandoned', now);
                }
                else {
                    next = withPhase(intoUnknown(record, now, 'DSH restarted before this turn was confirmed'), 'interrupted', now);
                    const settlementId = this.newId();
                    const settled = settlementOf(next, 'aborted', undefined, 'DSH restarted before this external subagent finished; its last turn outcome is unknown.', settlementId, now);
                    next = updateRecord(next, now, settled);
                }
            }
            if (next !== record) {
                this.records.set(next.handleId, next);
                await this.store.put(next);
            }
        }
        this.initialized = true;
    }
    /** Observe rows published by this plugin, so the mount layer can install controls. */
    onTreeEngaged(listener) {
        this.engagedListeners.add(listener);
        return () => this.engagedListeners.delete(listener);
    }
    /** Wake live UI watchers after a handle's visible state changed. */
    onChanged(listener) {
        this.changeListeners.add(listener);
        return () => this.changeListeners.delete(listener);
    }
    emitChanged(rootSessionId) {
        for (const listener of [...this.changeListeners]) {
            try {
                listener(rootSessionId);
            }
            catch { /* A UI observer never changes engine state. */ }
        }
    }
    recordSink(handleId) {
        const transcripts = this.transcripts;
        if (transcripts === undefined)
            return () => { };
        const segment = this.newId();
        return record => transcripts.append(handleId, segment, record);
    }
    hasPublishedHandle(rootSessionId) {
        return this.recordsForRoot(rootSessionId).some(record => published(record));
    }
    recordsForRoot(rootSessionId) {
        return [...this.records.values()].filter(record => record.rootSessionId === rootSessionId);
    }
    /**
     * Handles a Session panel or start receipt should show. A root shows its
     * whole tree; a local child shows the whole tree once it has created an
     * external handle of its own.
     */
    recordsForView(sessionId) {
        const all = [...this.records.values()];
        const direct = all.filter(record => record.rootSessionId === sessionId || record.creatorSessionId === sessionId);
        const roots = new Set(direct.map(record => record.rootSessionId));
        if (roots.size === 0)
            return [];
        return all.filter(record => roots.has(record.rootSessionId));
    }
    getRecord(handleId) {
        return this.records.get(handleId);
    }
    allRecords() {
        return [...this.records.values()];
    }
    emitEngaged(rootSessionId) {
        for (const listener of this.engagedListeners) {
            try {
                listener(rootSessionId);
            }
            catch { /* A mount observer never changes the start result. */ }
        }
    }
    lockTree(rootSessionId, fn) {
        const prev = this.locks.get(rootSessionId) ?? Promise.resolve();
        const run = prev.catch(() => undefined).then(fn);
        this.locks.set(rootSessionId, run.then(() => undefined, () => undefined));
        return run;
    }
    serial(handleId, fn) {
        const key = `handle:${handleId}`;
        const prev = this.locks.get(key) ?? Promise.resolve();
        const run = prev.catch(() => undefined).then(fn);
        this.locks.set(key, run.then(() => undefined, () => undefined));
        return run;
    }
    async localTree(creator, signal) {
        const root = this.ctx.subagents.rootOf(creator);
        const entries = await this.ctx.subagents.listDescendants(root.id, signal);
        const creatorPath = creator.id === root.id
            ? 'lead'
            : entries.find(entry => entry.id === creator.id)?.path ?? creator.id;
        const localSiblingNames = new Set();
        const localPaths = new Set(['lead']);
        for (const entry of entries) {
            localPaths.add(entry.path ?? entry.id);
            if (entry.kind === 'child' && entry.parentId === creator.id && entry.mode === 'continuable') {
                localSiblingNames.add(entry.name ?? entry.path?.split('/').at(-1) ?? entry.id);
            }
        }
        return { root, creatorPath, localSiblingNames, localPaths };
    }
    assertNameFree(requested, creatorSessionId, rootSessionId, localSiblingNames, localPaths, path) {
        if (localSiblingNames.has(requested)
            || localPaths.has(path)
            || [...this.records.values()].some(record => record.rootSessionId === rootSessionId
                && record.phase !== 'abandoned'
                && (record.creatorSessionId === creatorSessionId && record.name === requested || record.path === path))) {
            throw new OarSubagentError(`agent name "${requested}" is already in use`, 'SUBAGENT_NAME_TAKEN');
        }
    }
    admissionFailure(admitted) {
        const code = admitted.code === 'busy' || admitted.code === 'no_active_turn' || admitted.code === 'unsupported'
            ? 'SUBAGENT_BUSY'
            : admitted.code === 'session_not_found'
                ? 'SUBAGENT_SESSION_UNAVAILABLE'
                : 'SUBAGENT_SESSION_UNAVAILABLE';
        return new OarSubagentError(`external subagent rejected the input: ${admitted.reason}`, code);
    }
    /** Start a new continuable external subagent. The name is published only after OAR accepts the first input. */
    async startSubagent(input) {
        if (!this.initialized)
            await this.init();
        if (input.name !== undefined) {
            const problem = validateRequestedName(input.name);
            if (problem !== undefined)
                throw new OarSubagentError(problem, 'SUBAGENT_NAME_INVALID');
        }
        const now = this.now();
        const cwd = await this.ctx.workingDirectory.ensure(input.creator, input.signal);
        const root = this.ctx.subagents.rootOf(input.creator);
        const handleId = this.newId();
        const inputId = this.newId();
        let record;
        await this.lockTree(root.id, async () => {
            const tree = await this.localTree(input.creator, input.signal);
            const capacity = this.ctx.subagents.capacityOf(input.creator);
            if (capacity.running + activeCount(this.records.values(), root.id) >= capacity.limit) {
                throw new OarSubagentError('the shared subagent capacity is full; wait for a running subagent to settle', 'SUBAGENT_LIMIT_REACHED');
            }
            let name = input.name?.trim();
            if (name === undefined || name === '') {
                name = nextDefaultName([...this.records.values()], input.creator.id, input.runtime, tree.localSiblingNames);
            }
            else if (!isValidName(name) || isReservedName(name)) {
                throw new OarSubagentError('name must match ^[a-z][a-z0-9-]{0,31}$ and must not be "lead"', 'SUBAGENT_NAME_INVALID');
            }
            const path = childPath(input.creator.id === root.id ? undefined : tree.creatorPath, name);
            this.assertNameFree(name, input.creator.id, root.id, tree.localSiblingNames, tree.localPaths, path);
            record = {
                handleId,
                runtime: input.runtime,
                name,
                path,
                description: input.description,
                creatorSessionId: input.creator.id,
                creatorPath: tree.creatorPath,
                rootSessionId: root.id,
                cwd,
                policy: input.policy,
                phase: 'starting',
                inputs: {},
                createdAt: now,
                updatedAt: now,
            };
            this.records.set(handleId, record);
            await this.store.put(record);
        });
        if (record === undefined)
            throw new OarSubagentError('could not reserve an external subagent name', 'SUBAGENT_NAME_TAKEN');
        let session;
        try {
            if (this.closing)
                throw new OarSubagentError('the orchestrator plugin is shutting down', 'SUBAGENT_SESSION_UNAVAILABLE');
            input.signal.throwIfAborted();
            session = await this.port.open({
                runtime: record.runtime, cwd: record.cwd, policy: record.policy, onRecord: this.recordSink(handleId),
            });
            if (this.closing)
                throw new OarSubagentError('the orchestrator plugin is shutting down', 'SUBAGENT_SESSION_UNAVAILABLE');
            input.signal.throwIfAborted();
            let next = updateRecord(this.records.get(handleId), this.now(), { nativeSessionId: session.id });
            next = withInput(next, { inputId, kind: 'prompt', state: 'requested', at: this.now() }, this.now());
            this.records.set(handleId, next);
            await this.store.put(next);
            const admitted = await session.prompt(input.prompt, inputId);
            if (admitted.kind === 'rejected') {
                const failed = withPhase(updateInput(next, inputId, this.now(), { state: 'dropped', reason: admitted.code }), 'abandoned', this.now());
                this.records.set(handleId, failed);
                await this.store.put(failed);
                await session.dispose().catch(() => undefined);
                throw this.admissionFailure(admitted);
            }
            const at = this.now();
            next = updateInput(this.records.get(handleId), inputId, at, { state: 'accepted', seq: admitted.seq, landed: 'prompt' });
            next = updateRecord(next, at, {
                phase: 'running',
                publishedAt: at,
                active: { turnSeq: admitted.seq, inputId, startedAt: at },
            });
            // Publish the name only after the durable write succeeds; a failed put
            // leaves the in-memory record starting and the catch abandons it.
            await this.store.put(next);
            this.records.set(handleId, next);
            this.sessions.set(handleId, session);
            this.watchTurn(handleId, session, admitted.seq, inputId);
            this.emitEngaged(root.id);
            this.emitChanged(root.id);
            return { handleId, name: next.name, path: next.path };
        }
        catch (error) {
            const current = this.records.get(handleId);
            if (current !== undefined && current.phase === 'starting') {
                const abandoned = withPhase(intoUnknown(current, this.now(), 'startup failed before publication'), 'abandoned', this.now());
                this.records.set(handleId, abandoned);
                await this.store.put(abandoned).catch(() => undefined);
            }
            if (session !== undefined)
                await session.dispose().catch(() => undefined);
            this.sessions.delete(handleId);
            throw error;
        }
    }
    watchTurn(handleId, session, seq, inputId) {
        void session.waitForTurnEnd(seq, inputId).then(result => this.serial(handleId, () => this.onWaitResult(handleId, inputId, result)), error => this.serial(handleId, () => this.onWaitFailure(handleId, inputId, error))).catch(() => undefined);
    }
    async onWaitFailure(handleId, inputId, error) {
        if (this.closing)
            return;
        const record = this.records.get(handleId);
        if (record === undefined)
            return;
        const input = record.inputs[inputId];
        if (input === undefined || (input.state !== 'requested' && input.state !== 'accepted'))
            return;
        const now = this.now();
        let next = updateInput(record, inputId, now, {
            state: 'unknown',
            reason: truncateDiagnostic(error instanceof Error ? error.message : String(error)),
        });
        this.records.set(handleId, next);
        await this.store.put(next).catch(() => undefined);
        if (unsettledInputs(next).length === 0) {
            next = await this.settle(handleId, { kind: 'failed', failure: 'unknown', reason: 'lost terminal evidence for the turn' });
            await this.store.put(next).catch(() => undefined);
        }
    }
    async onWaitResult(handleId, inputId, result) {
        if (this.closing)
            return;
        const record = this.records.get(handleId);
        if (record === undefined)
            return;
        const input = record.inputs[inputId];
        if (input === undefined || (input.state !== 'requested' && input.state !== 'accepted'))
            return;
        const now = this.now();
        let next = record;
        const session = this.sessions.get(handleId);
        if (session !== undefined) {
            for (const terminal of session.drainInputTerminals()) {
                const existing = next.inputs[terminal.inputId];
                if (existing !== undefined && (existing.state === 'requested' || existing.state === 'accepted')) {
                    next = updateInput(next, terminal.inputId, now, { state: terminal.state });
                }
            }
        }
        if (result.kind === 'handled') {
            // Native input_handled is terminal for this input but produces no
            // turn outcome. Close whatever else is still open so capacity is released.
            next = updateInput(next, inputId, now, { state: 'consumed' });
            for (const remaining of Object.values(next.inputs)) {
                if (remaining.state === 'requested' || remaining.state === 'accepted') {
                    next = updateInput(next, remaining.inputId, now, { state: 'unknown', reason: 'input handled without a turn outcome' });
                }
            }
            this.records.set(handleId, next);
            await this.store.put(next).catch(() => undefined);
            next = await this.settle(handleId, { kind: 'completed' });
            await this.store.put(next).catch(() => undefined);
            return;
        }
        // A turn-ended outcome is turn-level evidence. An input without its own
        // terminal evidence (turn_ended.inputId/inputIds, input_dropped,
        // input_handled) is unknown; never assume a completed turn consumed it.
        for (const remaining of Object.values(next.inputs)) {
            if (remaining.state === 'requested' || remaining.state === 'accepted') {
                next = updateInput(next, remaining.inputId, now, {
                    state: 'unknown',
                    reason: 'turn ended without per-input terminal evidence',
                });
            }
        }
        this.records.set(handleId, next);
        await this.store.put(next).catch(() => undefined);
        next = await this.settle(handleId, result.outcome);
        await this.store.put(next).catch(() => undefined);
    }
    async settle(handleId, outcome) {
        const record = this.records.get(handleId);
        if (record === undefined)
            throw new Error('settle called without a record');
        const now = this.now();
        const session = this.sessions.get(handleId);
        const text = session?.outputText();
        const mapped = mapOarOutcome(outcome);
        const settlementId = this.newId();
        let next = record;
        const settled = settlementOf(next, mapped.stopReason, text, mapped.diagnostic, settlementId, now);
        next = updateRecord(next, now, settled);
        next = clearActive(next, now);
        next = updateRecord(next, now, { phase: 'idle' });
        this.pendingOutcomes.delete(handleId);
        this.records.set(handleId, next);
        if (session !== undefined) {
            this.sessions.delete(handleId);
            await session.dispose().catch(() => undefined);
        }
        await this.deliverNotice(handleId, next);
        this.emitChanged(next.rootSessionId);
        return this.records.get(handleId) ?? next;
    }
    async deliverNotice(handleId, record) {
        if (record.notice?.state !== 'pending' || record.lastOutcome === undefined)
            return;
        const target = this.ctx.agents.get(record.creatorSessionId);
        if (target === undefined)
            return;
        try {
            if (target.status === 'running')
                target.steer(createSettlementNotice(record, record.lastOutcome));
            else
                target.followup(createSettlementNotice(record, record.lastOutcome));
            const next = updateRecord(record, this.now(), {
                notice: { ...record.notice, attempts: record.notice.attempts + 1, lastAttemptAt: this.now() },
            });
            this.records.set(handleId, next);
            await this.store.put(next).catch(() => undefined);
        }
        catch {
            // Delivery stays pending; a later activation can retry.
        }
    }
    /** Re-inject every undelivered notice owned by this parent (session reopen or plugin late load). */
    async deliverPendingNotices(agent) {
        for (const record of this.records.values()) {
            if (record.creatorSessionId !== agent.id || record.notice?.state !== 'pending' || record.lastOutcome === undefined)
                continue;
            try {
                agent.inject(createSettlementNotice(record, record.lastOutcome));
                const next = updateRecord(record, this.now(), {
                    notice: { ...record.notice, attempts: record.notice.attempts + 1, lastAttemptAt: this.now() },
                });
                this.records.set(record.handleId, next);
                await this.store.put(next).catch(() => undefined);
            }
            catch {
                // Keep pending; the next activation or plugin load retries.
            }
        }
    }
    /** Observed Session log delivery confirmation for an at-least-once notice. */
    onSessionEvent(session, event) {
        if (event.type !== 'user/message')
            return;
        const message = event.data;
        const source = message?.source;
        if (source?.kind !== 'subagent-settled' || typeof source.senderSessionId !== 'string')
            return;
        const handleId = source.senderSessionId;
        void this.serial(handleId, async () => {
            if (this.closing)
                return;
            const record = this.records.get(handleId);
            if (record === undefined || record.notice?.state !== 'pending')
                return;
            if (record.creatorSessionId !== session.id)
                return;
            const next = updateRecord(record, this.now(), { notice: { ...record.notice, state: 'delivered' } });
            this.records.set(handleId, next);
            await this.store.put(next).catch(() => undefined);
        }).catch(() => undefined);
    }
    async resolveTarget(caller, target, signal) {
        const root = this.ctx.subagents.rootOf(caller);
        const entries = await this.ctx.subagents.listDescendants(root.id, signal);
        const localPaths = new Set(['lead']);
        for (const entry of entries)
            localPaths.add(entry.path ?? entry.id);
        const external = [...this.records.values()].filter(record => record.rootSessionId === root.id
            && published(record)
            && record.path === target);
        if (external.length > 1 || (external.length === 1 && localPaths.has(target))) {
            throw new OarSubagentError(`agent name "${target}" is ambiguous between a local and an external subagent`, 'SUBAGENT_NAME_TAKEN');
        }
        const record = external[0];
        return record === undefined ? { kind: 'local' } : { kind: 'external', handleId: record.handleId };
    }
    /** Route the unified send_message tool. */
    async sendMessage(caller, target, message, signal) {
        if (!this.initialized)
            await this.init();
        const resolved = await this.resolveTarget(caller, target, signal);
        if (resolved.kind === 'local') {
            const targetId = await this.ctx.subagents.resolveName(caller, target, signal);
            const content = [{ type: 'text', text: message }];
            const messageId = await this.ctx.subagents.sendMessage(caller, targetId, content, { signal });
            return { messageId: String(messageId) };
        }
        return this.serial(resolved.handleId, () => this.sendToExternal(caller, resolved.handleId, message, signal));
    }
    async sendToExternal(caller, handleId, message, signal) {
        const record = this.records.get(handleId);
        if (record === undefined || !published(record))
            throw new OarSubagentError('external subagent was not found', 'SUBAGENT_NOT_FOUND');
        if (record.phase === 'running') {
            const session = this.sessions.get(handleId);
            if (session === undefined)
                throw new OarSubagentError('the external session is unavailable', 'SUBAGENT_SESSION_UNAVAILABLE');
            if (!session.canSteer)
                throw new OarSubagentError('this external runtime cannot accept input while a turn is running', 'SUBAGENT_BUSY');
            const inputId = this.newId();
            const now = this.now();
            let next = withInput(record, { inputId, kind: 'steer', state: 'requested', at: now }, now);
            this.records.set(handleId, next);
            await this.store.put(next);
            const admitted = await session.steer(message, inputId);
            if (admitted.kind === 'rejected') {
                next = updateInput(next, inputId, this.now(), { state: 'dropped', reason: admitted.code });
                this.records.set(handleId, next);
                await this.store.put(next).catch(() => undefined);
                throw this.admissionFailure(admitted);
            }
            next = updateInput(next, inputId, this.now(), { state: 'accepted', seq: admitted.seq, landed: 'steer' });
            this.records.set(handleId, next);
            await this.store.put(next);
            this.emitChanged(record.rootSessionId);
            // A steer joins the active turn. The turn-start watcher settles the
            // whole turn, so no second wait is registered for this input.
            return { messageId: inputId };
        }
        if (record.phase === 'starting')
            throw new OarSubagentError('external subagent is still starting', 'SUBAGENT_BUSY');
        if (record.phase === 'abandoned')
            throw new OarSubagentError('external subagent was not found', 'SUBAGENT_NOT_FOUND');
        signal.throwIfAborted();
        if (this.closing)
            throw new OarSubagentError('the orchestrator plugin is shutting down', 'SUBAGENT_SESSION_UNAVAILABLE');
        const previous = record;
        await this.lockTree(record.rootSessionId, async () => {
            const current = this.records.get(handleId);
            if (current === undefined || current.phase !== previous.phase)
                return;
            const capacity = this.ctx.subagents.capacityOf(caller);
            if (capacity.running + activeCount(this.records.values(), record.rootSessionId) >= capacity.limit) {
                throw new OarSubagentError('the shared subagent capacity is full; wait for a running subagent to settle', 'SUBAGENT_LIMIT_REACHED');
            }
            const next = withPhase(current, 'running', this.now());
            await this.store.put(next);
            this.records.set(handleId, next);
            this.emitChanged(record.rootSessionId);
        });
        let session = this.sessions.get(handleId);
        let inputId;
        let accepted = false;
        try {
            if (session === undefined) {
                session = await this.port.open({
                    runtime: record.runtime, cwd: record.cwd, policy: record.policy,
                    resume: record.nativeSessionId, onRecord: this.recordSink(handleId),
                });
                if (this.closing)
                    throw new OarSubagentError('the orchestrator plugin is shutting down', 'SUBAGENT_SESSION_UNAVAILABLE');
                this.sessions.set(handleId, session);
            }
            signal.throwIfAborted();
            inputId = this.newId();
            let next = this.records.get(handleId);
            next = withInput(next, { inputId, kind: 'prompt', state: 'requested', at: this.now() }, this.now());
            this.records.set(handleId, next);
            await this.store.put(next);
            const admitted = await session.prompt(message, inputId);
            if (admitted.kind === 'rejected') {
                next = updateInput(next, inputId, this.now(), { state: 'dropped', reason: admitted.code });
                next = withPhase(next, previous.phase, this.now());
                this.records.set(handleId, next);
                await this.store.put(next).catch(() => undefined);
                await session.dispose().catch(() => undefined);
                this.sessions.delete(handleId);
                throw this.admissionFailure(admitted);
            }
            accepted = true;
            const at = this.now();
            next = updateInput(next, inputId, at, { state: 'accepted', seq: admitted.seq, landed: 'prompt' });
            next = updateRecord(next, at, { active: { turnSeq: admitted.seq, inputId, startedAt: at }, phase: 'running' });
            this.records.set(handleId, next);
            await this.store.put(next);
            this.watchTurn(handleId, session, admitted.seq, inputId);
            this.emitChanged(record.rootSessionId);
            return { messageId: inputId };
        }
        catch (error) {
            const current = this.records.get(handleId);
            if (current !== undefined) {
                let next = current;
                if (inputId !== undefined) {
                    const existing = current.inputs[inputId];
                    if (existing !== undefined && (existing.state === 'requested' || existing.state === 'accepted')) {
                        next = updateInput(next, inputId, this.now(), {
                            state: 'unknown',
                            reason: error instanceof Error ? error.message : String(error),
                        });
                    }
                }
                if (!accepted) {
                    next = clearActive(withPhase(next, previous.phase, this.now()), this.now());
                }
                this.records.set(handleId, next);
                await this.store.put(next).catch(() => undefined);
                this.emitChanged(record.rootSessionId);
            }
            if (session !== undefined) {
                await session.dispose().catch(() => undefined);
                this.sessions.delete(handleId);
            }
            if (accepted) {
                const settled = await this.settle(handleId, {
                    kind: 'failed',
                    failure: 'unknown',
                    reason: `send failed after acceptance: ${error instanceof Error ? error.message : String(error)}`,
                });
                await this.store.put(settled).catch(() => undefined);
            }
            throw error;
        }
    }
    setAvailabilityRefresh(refresh) {
        this.availabilityRefresh = refresh;
    }
    /** Re-run both installation probes and let the plugin re-sync start tools. */
    async refreshAvailability() {
        await this.availabilityRefresh?.();
    }
    /** Whether the caller may interrupt an external handle: creator or a DSH ancestor of the creator. */
    canInterrupt(caller, record) {
        if (caller.id === record.creatorSessionId || caller.id === record.rootSessionId)
            return true;
        try {
            const self = this.ctx.subagents.namesOf(caller).self;
            return record.creatorPath === self || record.creatorPath.startsWith(`${self}/`);
        }
        catch {
            return false;
        }
    }
    /** Route the unified interrupt_agent tool. */
    async interruptAgent(caller, target, signal) {
        if (!this.initialized)
            await this.init();
        const resolved = await this.resolveTarget(caller, target, signal);
        if (resolved.kind === 'local') {
            const targetId = await this.ctx.subagents.resolveName(caller, target, signal);
            this.ctx.subagents.interrupt(targetId, { kind: 'ancestor', agent: caller });
            return { accepted: true };
        }
        return this.serial(resolved.handleId, async () => {
            const record = this.records.get(resolved.handleId);
            if (record === undefined || !published(record))
                throw new OarSubagentError('external subagent was not found', 'SUBAGENT_NOT_FOUND');
            if (!this.canInterrupt(caller, record))
                throw new OarSubagentError('only an ancestor of the creator may interrupt this external subagent', 'SUBAGENT_NOT_AUTHORIZED');
            if (record.phase !== 'running')
                return { accepted: true };
            const session = this.sessions.get(resolved.handleId);
            if (session === undefined)
                return { accepted: true };
            const outcome = await session.abort();
            if (outcome.kind === 'accepted' || outcome.code === 'no_active_turn')
                return { accepted: true };
            throw this.admissionFailure(outcome);
        });
    }
    /** Merge local continuable rows with this tree's published external rows. */
    async listAgents(caller, signal) {
        if (!this.initialized)
            await this.init();
        const root = this.ctx.subagents.rootOf(caller);
        const entries = await this.ctx.subagents.listDescendants(root.id, signal);
        const capacity = this.ctx.subagents.capacityOf(caller);
        const statusOf = (id) => this.ctx.agents.get(id)?.status === 'running' ? 'running' : 'inactive';
        const agents = [
            { name: 'lead', status: statusOf(root.id), description: 'root agent' },
        ];
        for (const entry of entries) {
            const name = entry.path ?? entry.id;
            if (entry.kind === 'diagnostic') {
                agents.push({ name, status: entry.reason });
            }
            else if (entry.mode === 'continuable') {
                agents.push({ name, status: statusOf(entry.id), description: entry.label });
            }
        }
        for (const record of [...this.records.values()]
            .filter(record => record.rootSessionId === root.id && published(record))
            .sort((a, b) => a.path.localeCompare(b.path))) {
            agents.push({
                name: record.path,
                status: record.phase === 'running' || record.phase === 'starting' ? 'running' : 'inactive',
                description: record.description,
            });
        }
        return {
            running: capacity.running + activeCount(this.records.values(), root.id),
            limit: capacity.limit,
            agents,
        };
    }
    /** Abort and persist interrupted active handles before the plugin unloads. */
    async shutdown() {
        this.closing = true;
        const now = this.now();
        for (const [handleId, session] of [...this.sessions.entries()]) {
            try {
                await session.abort();
            }
            catch { /* best effort */ }
            try {
                await session.dispose();
            }
            catch { /* best effort */ }
            this.sessions.delete(handleId);
            const record = this.records.get(handleId);
            if (record === undefined || record.phase !== 'running')
                continue;
            const next = withPhase(intoUnknown(record, now, 'plugin unloaded before this turn was confirmed'), 'interrupted', now);
            const settled = settlementOf(next, 'aborted', undefined, 'The oar-orchestrator plugin was unloaded before this external subagent finished; its last turn outcome is unknown.', this.newId(), now);
            this.records.set(handleId, updateRecord(next, now, settled));
            await this.store.put(this.records.get(handleId)).catch(() => undefined);
        }
        await this.transcripts?.flush().catch(() => undefined);
        await this.store.close?.();
    }
    /** Snapshot for diagnostics/settings: probe-independent state. */
    counts() {
        return {
            records: this.records.size,
            engagedRoots: new Set([...this.records.values()].filter(published).map(record => record.rootSessionId)).size,
        };
    }
}
//# sourceMappingURL=engine.js.map