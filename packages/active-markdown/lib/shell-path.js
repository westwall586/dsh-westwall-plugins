/** Put the installed command's bin directory on the PATH every child process inherits. */
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
/** Environment variable that moves the install directory away from its default. */
export const INSTALL_DIR_ENV = 'DSH_ACTIVE_MARKDOWN_HOME';
/** The install directory this process should expose. */
export function installRoot() {
    const configured = process.env[INSTALL_DIR_ENV];
    return configured === undefined || configured === '' ? join(homedir(), '.dsh-active-markdown') : configured;
}
/**
 * Prepend one directory to a PATH value.
 * @param pathValue - the current PATH, possibly undefined or empty.
 * @param binDir - the directory to put first.
 * @param separator - the platform path separator.
 * @returns the new PATH; unchanged when the directory is already present.
 */
export function withBinDir(pathValue, binDir, separator = delimiter) {
    const current = pathValue === undefined ? '' : pathValue;
    const parts = current === '' ? [] : current.split(separator);
    if (parts.includes(binDir))
        return current;
    return [binDir, ...parts].join(separator);
}
/**
 * Expose the installed command to this process's children.
 *
 * DSH spawns commands from the host process environment and never reads the
 * user's shell rc files, so a PATH block in `~/.zshrc` cannot reach an agent
 * shell. Prepending here is what makes the bare `active-markdown` name resolve.
 * Running it before the command is installed is harmless: the entry exists and
 * points at a directory that appears later.
 */
export function exposeActiveMarkdown() {
    process.env.PATH = withBinDir(process.env.PATH, join(installRoot(), 'bin'));
}
//# sourceMappingURL=shell-path.js.map