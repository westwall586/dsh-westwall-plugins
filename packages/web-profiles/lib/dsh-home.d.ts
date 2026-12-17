/** Whether one absolute path equals or contains the other. */
export declare function pathsOverlap(left: string, right: string): boolean;
/** Resolve symlinks in the deepest existing ancestor; a missing suffix is kept literally. */
export declare function canonicalizePath(path: string): Promise<string>;
/**
 * Copy a profile definition directory. Symlinks that point inside the profile
 * are re-rooted to the copy; links to external checkouts keep their resolved
 * absolute target so installed `link:` plugins stay reachable.
 */
export declare function copyProfileDefinition(sourceDir: string, targetDir: string): Promise<void>;
