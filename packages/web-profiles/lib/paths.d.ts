/** Every file the console owns under one DSH home. */
export interface StorePaths {
    readonly home: string;
    readonly profilesDir: string;
    readonly configDir: string;
    readonly configPath: string;
    readonly stateRoot: string;
    readonly locksDir: string;
    readonly runsDir: string;
    lockPath(name: string): string;
    runDir(name: string): string;
    statePath(name: string): string;
    launchUrlPath(name: string): string;
    logPath(name: string): string;
}
export declare const CONFIG_FILENAME = "dsh-web-profiles.json";
export declare const STATE_DIR_NAME = "dsh-web-profiles";
export declare function storePaths(home: string): StorePaths;
