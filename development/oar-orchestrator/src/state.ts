/** Pure record helpers and name rules. No framework or OAR dependency. */
import type {
  ExternalRecord, InputRecord, InputState, Notice, Phase, PolicySnapshot, RuntimeId,
} from './types.ts'

const NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

export function isValidName(name: string): boolean {
  return NAME_PATTERN.test(name)
}

export function isReservedName(name: string): boolean {
  return name === 'lead'
}

export function defaultName(runtime: RuntimeId, index: number): string {
  return `${runtime}-${index}`
}

/** Full path from the tree root; root children are just their name. */
export function childPath(creatorPath: string | undefined, name: string): string {
  return creatorPath === undefined || creatorPath === '' ? name : `${creatorPath}/${name}`
}

export function isUnsettled(state: InputState): boolean {
  return state === 'requested' || state === 'accepted'
}

export function unsettledInputs(record: ExternalRecord): readonly InputRecord[] {
  return Object.values(record.inputs).filter(input => isUnsettled(input.state))
}

export function published(record: ExternalRecord): boolean {
  return record.publishedAt !== undefined && record.phase !== 'abandoned'
}

export function engagedRecords(records: Iterable<ExternalRecord>, rootSessionId: string): ExternalRecord[] {
  return [...records].filter(record => record.rootSessionId === rootSessionId && published(record))
}

/** Reserved or occupied slots in one tree, including a starting record whose name is not published yet. */
export function activeCount(records: Iterable<ExternalRecord>, rootSessionId: string): number {
  let count = 0
  for (const record of records) {
    if (record.rootSessionId === rootSessionId && (record.phase === 'starting' || record.phase === 'running')) count += 1
  }
  return count
}

export function updateRecord(record: ExternalRecord, now: number, patch: Partial<Omit<ExternalRecord, 'handleId' | 'createdAt'>>): ExternalRecord {
  return { ...record, ...patch, updatedAt: now }
}

export function withInput(record: ExternalRecord, input: InputRecord, now: number): ExternalRecord {
  return updateRecord(record, now, { inputs: { ...record.inputs, [input.inputId]: input } })
}

export function updateInput(record: ExternalRecord, inputId: string, now: number, patch: Partial<Omit<InputRecord, 'inputId'>>): ExternalRecord {
  const existing = record.inputs[inputId]
  if (existing === undefined) return record
  return withInput(record, { ...existing, ...patch }, now)
}

export function withPhase(record: ExternalRecord, phase: Phase, now: number): ExternalRecord {
  return updateRecord(record, now, { phase })
}

export function clearActive(record: ExternalRecord, now: number): ExternalRecord {
  const { active: _active, ...rest } = record
  return { ...rest, updatedAt: now }
}

export function setNotice(record: ExternalRecord, notice: Notice, now: number): ExternalRecord {
  return updateRecord(record, now, { notice })
}

/** Find the next free default name for one creator. */
export function nextDefaultName(records: readonly ExternalRecord[], creatorSessionId: string, runtime: RuntimeId, localNames: ReadonlySet<string>): string {
  let index = 1
  for (;;) {
    const candidate = defaultName(runtime, index)
    const taken = localNames.has(candidate)
      || records.some(record => record.creatorSessionId === creatorSessionId
        && record.phase !== 'abandoned'
        && record.name === candidate)
    if (!taken) return candidate
    index += 1
  }
}

/** Build the policy snapshot for a runtime from settings' selected mode. */
export function makePolicy(runtime: 'codex', mode: 'inherit' | 'read-only' | 'workspace-write' | 'danger-full-access'): PolicySnapshot
export function makePolicy(runtime: 'claude', mode: 'default' | 'dontAsk' | 'acceptEdits' | 'plan'): PolicySnapshot
export function makePolicy(runtime: RuntimeId, mode: string): PolicySnapshot {
  if (runtime === 'codex') {
    return mode === 'inherit'
      ? { runtime: 'codex', nativePermissions: 'inherit' }
      : { runtime: 'codex', sandbox: mode as 'read-only' | 'workspace-write' | 'danger-full-access' }
  }
  return { runtime: 'claude', permissionMode: mode as 'default' | 'dontAsk' | 'acceptEdits' | 'plan' }
}

/** A child selection is valid when it is empty or passes the native name rule. */
export function validateRequestedName(name: string | undefined): string | undefined {
  if (name === undefined) return undefined
  if (!isValidName(name)) return 'name must match ^[a-z][a-z0-9-]{0,31}$'
  if (isReservedName(name)) return 'name "lead" is reserved'
  return undefined
}
