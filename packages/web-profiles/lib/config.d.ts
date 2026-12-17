export interface ProfileConfig {
    port: number;
    description: string;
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
