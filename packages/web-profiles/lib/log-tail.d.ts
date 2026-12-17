/** Read at most the newest `maxLines` lines without loading a large log into memory. */
export declare function readTailLines(path: string, maxLines?: number, maxBytes?: number): Promise<string[]>;
