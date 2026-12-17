/** Stable wire shapes shared by the Host service and the browser half. */
export type RunSource = 'panel' | 'command';
/** One IPv4 address currently assigned to a local network interface. */
export interface LocalAddress {
    address: string;
    interface: string;
}
export interface LocalAddressesView {
    addresses: LocalAddress[];
}
/** Data-isolation settings sent from the browser when a profile is created or edited. */
export type DshHomeInput = {
    mode: 'shared';
} | {
    mode: 'isolated';
    path?: string;
    definitionFrom?: string;
};
/** Present on a profile that uses its own DSH_HOME instead of the shared one. */
export interface ProfileDshHome {
    path: string;
    displayPath: string;
    /** Shared Web profile name whose definition seeds the isolated home; null means the official Web template. */
    definitionFrom: string | null;
}
export interface StoppedState {
    kind: 'stopped';
    /** When the last run ended normally. */
    endedAt?: string;
    /** Another process is listening on this profile's port. */
    portOccupied: boolean;
}
export interface StartingState {
    kind: 'starting';
    startedAt: string;
    source: RunSource;
}
export interface RunningState {
    kind: 'running';
    startedAt: string;
    pid: number;
    source: RunSource;
    /** The launch URL exists and passes Host validation. */
    openable: boolean;
    /** User-facing reason when the state is running but the URL cannot be used. */
    urlProblem?: string;
}
export interface StoppingState {
    kind: 'stopping';
    startedAt: string;
    pid: number;
}
export interface ErrorState {
    kind: 'error';
    reason: string;
    endedAt?: string;
    portOccupied: boolean;
}
export type ProfileState = StoppedState | StartingState | RunningState | StoppingState | ErrorState;
/** What the row's controls can do, decided once by the Host and rendered by the browser. */
export interface ProfileActions {
    lifecycle: 'start' | 'retry' | 'stop' | 'cancel' | 'none';
    open: boolean;
    copy: boolean;
    edit: boolean;
    remove: boolean;
    logs: boolean;
}
export interface ProfileView {
    name: string;
    port: number;
    /** The configured listen address; `127.0.0.1` means this computer only. */
    host: string;
    /** Whether the configured host is currently assigned to this computer. */
    hostAvailable: boolean;
    /** Null when this profile shares the console's DSH_HOME. */
    dshHome: ProfileDshHome | null;
    /** Empty string when the user has not written one. */
    description: string;
    builtin: boolean;
    /** Display form of the profile directory, used by the delete confirmation. */
    profilePath: string;
    state: ProfileState;
    actions: ProfileActions;
}
export interface ProfilesView {
    profiles: ProfileView[];
}
export interface CreateProfileInput {
    name: string;
    port: number;
    description?: string;
    /** Optional IPv4 listen address; omitted means `127.0.0.1`. */
    host?: string;
    /** Omitted means the shared DSH_HOME. */
    dshHome?: DshHomeInput;
}
export interface UpdateProfileInput {
    name: string;
    port: number;
    description?: string;
    /** Optional IPv4 listen address; omitted keeps the current one. */
    host?: string;
    /** Omitted keeps the current data-isolation settings. */
    dshHome?: DshHomeInput;
}
export interface RemoveProfileOptions {
    /** Also delete the dedicated DSH_HOME; never true for the shared home. Default false. */
    deleteDshHome?: boolean;
}
export interface OpenProfileResult {
    /** The absolute launch URL, including its process token. Never cached. */
    url: string;
}
export interface LogsView {
    /** At most the last 200 lines, redacted by the Host. */
    lines: string[];
}
export interface CommandView {
    profile: string;
    port: number;
    /** A complete shell command, without any token. */
    command: string;
}
/** Ordered Host methods. The browser contribution mirrors this list. */
export declare const REMOTE_METHODS: readonly ["list", "suggestPort", "localAddresses", "create", "update", "removeProfile", "start", "stop", "open", "accessUrl", "logs", "command"];
export declare const REMOTE_SERVICE = "webProfiles";
export declare const REMOTE_NAMESPACE = "webProfiles";
export declare const REMOTE_PACKAGE = "dsh-web-profiles";
