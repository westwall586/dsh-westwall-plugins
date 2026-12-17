import type { CommandView, CreateProfileInput, LocalAddress, LocalAddressesView, LogsView, OpenProfileResult, ProfilesView, RemoveProfileOptions, UpdateProfileInput } from './contract.ts';
import { type ProfileTemplates } from './discovery.ts';
import { type StorePaths } from './paths.ts';
import { type LaunchRuntime } from './runtime.ts';
export interface ControllerOptions {
    home: string;
    installAnchor: string;
    runnerPath: string;
    runtime?: LaunchRuntime;
    templates?: ProfileTemplates;
    env?: NodeJS.ProcessEnv;
    now?: () => number;
    isPortListening?: (port: number, host: string) => Promise<boolean>;
    isPortBindable?: (port: number, host: string) => Promise<boolean>;
    listAddresses?: () => LocalAddress[];
    /** Parent directory for the default isolated DSH_HOME (homedir/.dsh-web-profiles). */
    dataHomeRoot?: string;
}
export declare class WebProfilesController {
    readonly paths: StorePaths;
    private readonly templates;
    private readonly runtime;
    private readonly runnerPath;
    private readonly installAnchor;
    private readonly env;
    private readonly now;
    private readonly listen;
    private readonly bindable;
    private readonly listAddresses;
    private readonly dataHomeRoot;
    private queue;
    private readonly freshRuns;
    private readonly suspectSince;
    constructor(options: ControllerOptions);
    private hostAvailable;
    private assertHostAvailable;
    private withMutation;
    private readRunAndLock;
    private ensureStateDirs;
    /**
     * Reconcile the console config with the Web profiles on disk: every live
     * profile gets a port, while configured ports keep their owner.
     */
    private loadAndSyncConfig;
    private readLaunchCheck;
    private portListening;
    private viewFor;
    list(): Promise<ProfilesView>;
    suggestPort(): Promise<number>;
    localAddresses(): Promise<LocalAddressesView>;
    private resolveDshHomeInput;
    private assertDshHomeNoOverlap;
    private assertDshHomeUsable;
    /**
     * Give an isolated DSH_HOME its first definition of this profile. Copying is
     * skipped when the profile already exists there, so repeated starts and
     * concurrently prepared copies converge on the same directory.
     */
    private ensureIsolatedProfile;
    private assertNotRunning;
    create(input: CreateProfileInput): Promise<void>;
    update(input: UpdateProfileInput): Promise<void>;
    remove(name: string, options?: RemoveProfileOptions): Promise<void>;
    private lockRecord;
    private createLock;
    private lastLogLine;
    private waitForStart;
    start(name: string): Promise<void>;
    stop(name: string): Promise<void>;
    private readyLaunchUrl;
    open(name: string): Promise<OpenProfileResult>;
    accessUrl(name: string): Promise<OpenProfileResult>;
    logs(name: string): Promise<LogsView>;
    command(name: string): Promise<CommandView>;
}
