export interface ProfileConfig {
    port: number;
    description: string;
    /** Optional IPv4 listen address; omitted means `127.0.0.1`. */
    host?: string;
    /** Absolute DSH_HOME used only by this profile; omitted means the console's shared home. */
    dshHome?: string;
    /** Shared Web profile copied into a new dshHome; omitted means the official Web template. */
    definitionFrom?: string;
}
export interface ConsoleConfig {
    version: 1;
    profiles: Record<string, ProfileConfig>;
}
export declare function emptyConfig(): ConsoleConfig;
/** Read the console config. Missing is empty; malformed external data is rejected at this boundary. */
export declare function readConfig(path: string): Promise<ConsoleConfig>;
/** Replace the config atomically. Temp file and final file stay 0600. */
export declare function writeConfig(path: string, config: ConsoleConfig): Promise<void>;
export declare function writePrivateFile(path: string, text: string): Promise<void>;
