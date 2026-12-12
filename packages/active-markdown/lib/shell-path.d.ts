/** Environment variable that moves the install directory away from its default. */
export declare const INSTALL_DIR_ENV = "DSH_ACTIVE_MARKDOWN_HOME";
/** The install directory this process should expose. */
export declare function installRoot(): string;
/**
 * Prepend one directory to a PATH value.
 * @param pathValue - the current PATH, possibly undefined or empty.
 * @param binDir - the directory to put first.
 * @param separator - the platform path separator.
 * @returns the new PATH; unchanged when the directory is already present.
 */
export declare function withBinDir(pathValue: string | undefined, binDir: string, separator?: string): string;
/**
 * Expose the installed command to this process's children.
 *
 * DSH spawns commands from the host process environment and never reads the
 * user's shell rc files, so a PATH block in `~/.zshrc` cannot reach an agent
 * shell. Prepending here is what makes the bare `active-markdown` name resolve.
 * Running it before the command is installed is harmless: the entry exists and
 * points at a directory that appears later.
 */
export declare function exposeActiveMarkdown(): void;
