import type { RunSource } from './contract.ts';
/** How the real DSH process is reached from this installation. */
export interface LaunchRuntime {
    /** Executable that runs JavaScript. Electron needs ELECTRON_RUN_AS_NODE=1. */
    readonly node: string;
    readonly electron: boolean;
    readonly cli: string;
    readonly installAnchor: string;
}
export interface RuntimeOptions {
    installAnchor: string;
    execPath?: string;
    electron?: boolean;
}
/** Locate the CLI that belongs to the running DSH installation. */
export declare function resolveCli(installAnchor: string): string;
export declare function resolveLaunchRuntime(options: RuntimeOptions): LaunchRuntime;
export interface RunnerParams {
    home: string;
    profile: string;
    port: number;
    /** IPv4 listen address passed to the Web host's `--host` flag. */
    host: string;
    /** DSH_HOME for the DSH child process; the shared home when isolation is off. */
    dshHome: string;
    source: RunSource;
    installAnchor: string;
    runId?: string;
}
export declare function runnerFlags(params: RunnerParams): string[];
/** Environment for a Runner and its DSH child. Desktop markers are removed; DSH_HOME is explicit. */
export declare function childEnvironment(base: NodeJS.ProcessEnv, home: string, runtime: LaunchRuntime): NodeJS.ProcessEnv;
/**
 * Render the complete shell command for foreground (command) mode. It embeds
 * absolute paths only and never carries a launch token.
 */
export declare function buildRunnerCommand(runtime: Pick<LaunchRuntime, 'node' | 'electron'>, runnerPath: string, params: Omit<RunnerParams, 'runId'>): string;
