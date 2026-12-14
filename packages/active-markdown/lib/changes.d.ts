/** The slice of one Session event the change record needs. */
export interface ChangeEventLike {
    readonly seq: number;
    readonly type: string;
    readonly time: number;
    readonly data: {
        readonly turn: number;
    };
}
/** One file listed by a turn summary. */
export interface ChangedFileLike {
    readonly path: string;
}
/** The summary announced by one `workspace/changes` event. */
export interface ChangeSummaryLike {
    readonly turn: number;
    readonly cwd: string;
    readonly files: readonly ChangedFileLike[];
}
/** One unified-diff hunk; every body line keeps its `+`, `-`, or space prefix. */
export interface ChangeHunkLike {
    readonly newStart: number;
    readonly newLines: number;
    readonly lines: readonly string[];
}
/** One listed file's comparison, narrowed to what decides the marks. */
export type ChangeDiffLike = {
    readonly kind: 'text';
    readonly hunks: readonly ChangeHunkLike[];
    readonly coarse: boolean;
    /** Whether the file existed at turn start; false means this turn created it. */
    readonly before: boolean;
    /** Whether the file existed at turn end. */
    readonly after: boolean;
} | {
    readonly kind: 'binary';
} | {
    readonly kind: 'oversized';
};
/** The live services behind the probe, one method per fact it needs. */
export interface ChangeMarksSources {
    events(sessionId: string): readonly ChangeEventLike[];
    summary(sessionId: string, seq: number): ChangeSummaryLike | undefined;
    diff(sessionId: string, seq: number, index: number, signal: AbortSignal): Promise<ChangeDiffLike | undefined>;
}
/** 1-based line numbers in the turn-end file that the turn added or rewrote, ascending, unique. */
export interface ChangeMarksView {
    readonly turn: number;
    readonly lines: readonly number[];
    readonly coarse: boolean;
    /**
     * The turn created the file. Its whole content is "added", so marking every
     * block would describe the file's birth as an update; the client renders no
     * marks at all for this view.
     */
    readonly created: boolean;
}
/**
 * The turn-end lines a hunk set added or rewrote. A context line advances the
 * counter without marking it, and a removed line does not advance at all.
 * @param hunks - unified-diff hunks in file order.
 * @returns ascending unique 1-based line numbers.
 */
export declare function changedLinesOf(hunks: readonly ChangeHunkLike[]): number[];
/**
 * The marks of the most recent top-level turn that touched one document,
 * chosen across the given sessions by event time. A turn listed the document
 * but has no usable comparison (gone, binary, oversized) yields null rather
 * than an older turn: the user is looking at the latest state.
 * @param sources - the live change record.
 * @param sessionIds - the document's session and the composer's session.
 * @param path - the document's canonical absolute path.
 * @param signal - cancels the comparison.
 * @returns the marks, or null when no turn can describe this document.
 */
export declare function newestChangeMarks(sources: ChangeMarksSources, sessionIds: readonly string[], path: string, signal: AbortSignal): Promise<ChangeMarksView | null>;
