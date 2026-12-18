import type { RawEvent } from '@botiverse/oar';
/** One OAR record and the fresh stream it belongs to. `seq` restarts at zero on every resume. */
export interface TranscriptEntry {
    readonly segment: string;
    readonly record: RawEvent;
}
export interface TranscriptWatch {
    readonly entries: readonly TranscriptEntry[];
    close(): void;
}
type TranscriptListener = (entry: TranscriptEntry) => void;
/**
 * Records are grouped by the OAR session that produced them. A handle keeps
 * every segment across restarts; its file is JSON Lines so a partial last line
 * is ignored when the next process reads it.
 */
export declare class TranscriptLog {
    private readonly directory;
    private readonly loaded;
    private readonly loading;
    private readonly tails;
    private readonly listeners;
    private readonly unterminated;
    constructor(directory: string);
    private pathFor;
    private load;
    /** Serialize work per handle so a snapshot and a subscription never interleave with an append. */
    private enqueue;
    private notify;
    /** Append one record. Persistence failures are logged; the stream keeps running. */
    append(handleId: string, segment: string, record: RawEvent): void;
    entries(handleId: string): Promise<readonly TranscriptEntry[]>;
    /** Let every queued append finish before the plugin hands the runtime back. */
    flush(): Promise<void>;
    /** Read everything already recorded, then receive every later entry in order. */
    openWatch(handleId: string, onEntry: TranscriptListener): Promise<TranscriptWatch>;
}
export {};
