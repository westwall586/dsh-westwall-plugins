const NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export function isValidName(name) {
    return NAME_PATTERN.test(name);
}
export function isReservedName(name) {
    return name === 'lead';
}
export function defaultName(runtime, index) {
    return `${runtime}-${index}`;
}
/** Full path from the tree root; root children are just their name. */
export function childPath(creatorPath, name) {
    return creatorPath === undefined || creatorPath === '' ? name : `${creatorPath}/${name}`;
}
export function isUnsettled(state) {
    return state === 'requested' || state === 'accepted';
}
export function unsettledInputs(record) {
    return Object.values(record.inputs).filter(input => isUnsettled(input.state));
}
export function published(record) {
    return record.publishedAt !== undefined && record.phase !== 'abandoned';
}
export function engagedRecords(records, rootSessionId) {
    return [...records].filter(record => record.rootSessionId === rootSessionId && published(record));
}
/** Reserved or occupied slots in one tree, including a starting record whose name is not published yet. */
export function activeCount(records, rootSessionId) {
    let count = 0;
    for (const record of records) {
        if (record.rootSessionId === rootSessionId && (record.phase === 'starting' || record.phase === 'running'))
            count += 1;
    }
    return count;
}
export function updateRecord(record, now, patch) {
    return { ...record, ...patch, updatedAt: now };
}
export function withInput(record, input, now) {
    return updateRecord(record, now, { inputs: { ...record.inputs, [input.inputId]: input } });
}
export function updateInput(record, inputId, now, patch) {
    const existing = record.inputs[inputId];
    if (existing === undefined)
        return record;
    return withInput(record, { ...existing, ...patch }, now);
}
export function withPhase(record, phase, now) {
    return updateRecord(record, now, { phase });
}
export function clearActive(record, now) {
    const { active: _active, ...rest } = record;
    return { ...rest, updatedAt: now };
}
export function setNotice(record, notice, now) {
    return updateRecord(record, now, { notice });
}
/** Find the next free default name for one creator. */
export function nextDefaultName(records, creatorSessionId, runtime, localNames) {
    let index = 1;
    for (;;) {
        const candidate = defaultName(runtime, index);
        const taken = localNames.has(candidate)
            || records.some(record => record.creatorSessionId === creatorSessionId
                && record.phase !== 'abandoned'
                && record.name === candidate);
        if (!taken)
            return candidate;
        index += 1;
    }
}
export function makePolicy(runtime, mode) {
    if (runtime === 'codex') {
        return mode === 'inherit'
            ? { runtime: 'codex', nativePermissions: 'inherit' }
            : { runtime: 'codex', sandbox: mode };
    }
    return { runtime: 'claude', permissionMode: mode };
}
/** A child selection is valid when it is empty or passes the native name rule. */
export function validateRequestedName(name) {
    if (name === undefined)
        return undefined;
    if (!isValidName(name))
        return 'name must match ^[a-z][a-z0-9-]{0,31}$';
    if (isReservedName(name))
        return 'name "lead" is reserved';
    return undefined;
}
//# sourceMappingURL=state.js.map