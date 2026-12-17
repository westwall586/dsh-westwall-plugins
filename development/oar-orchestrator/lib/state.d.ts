/** Pure record helpers and name rules. No framework or OAR dependency. */
import type { ExternalRecord, InputRecord, InputState, Notice, Phase, PolicySnapshot, RuntimeId } from './types.ts';
export declare function isValidName(name: string): boolean;
export declare function isReservedName(name: string): boolean;
export declare function defaultName(runtime: RuntimeId, index: number): string;
/** Full path from the tree root; root children are just their name. */
export declare function childPath(creatorPath: string | undefined, name: string): string;
export declare function isUnsettled(state: InputState): boolean;
export declare function unsettledInputs(record: ExternalRecord): readonly InputRecord[];
export declare function published(record: ExternalRecord): boolean;
export declare function engagedRecords(records: Iterable<ExternalRecord>, rootSessionId: string): ExternalRecord[];
/** Reserved or occupied slots in one tree, including a starting record whose name is not published yet. */
export declare function activeCount(records: Iterable<ExternalRecord>, rootSessionId: string): number;
export declare function updateRecord(record: ExternalRecord, now: number, patch: Partial<Omit<ExternalRecord, 'handleId' | 'createdAt'>>): ExternalRecord;
export declare function withInput(record: ExternalRecord, input: InputRecord, now: number): ExternalRecord;
export declare function updateInput(record: ExternalRecord, inputId: string, now: number, patch: Partial<Omit<InputRecord, 'inputId'>>): ExternalRecord;
export declare function withPhase(record: ExternalRecord, phase: Phase, now: number): ExternalRecord;
export declare function clearActive(record: ExternalRecord, now: number): ExternalRecord;
export declare function setNotice(record: ExternalRecord, notice: Notice, now: number): ExternalRecord;
/** Find the next free default name for one creator. */
export declare function nextDefaultName(records: readonly ExternalRecord[], creatorSessionId: string, runtime: RuntimeId, localNames: ReadonlySet<string>): string;
/** Build the policy snapshot for a runtime from settings' selected mode. */
export declare function makePolicy(runtime: 'codex', mode: 'inherit' | 'read-only' | 'workspace-write' | 'danger-full-access'): PolicySnapshot;
export declare function makePolicy(runtime: 'claude', mode: 'default' | 'dontAsk' | 'acceptEdits' | 'plan'): PolicySnapshot;
/** A child selection is valid when it is empty or passes the native name rule. */
export declare function validateRequestedName(name: string | undefined): string | undefined;
