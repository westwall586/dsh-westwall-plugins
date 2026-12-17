import type { Context } from '@deepseek-ai/cordis';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { CommandView, CreateProfileInput, LocalAddressesView, LogsView, OpenProfileResult, ProfilesView, RemoveProfileOptions, UpdateProfileInput } from './contract.ts';
/**
 * Host half: exposes profile management as the `webProfiles` Remote service.
 * The filesystem and lifecycle rules live in WebProfilesController, which is
 * also testable without a Cordis tree.
 */
export default class WebProfilesService extends TypertRemoteService {
    static inject: string[];
    private readonly controller;
    constructor(ctx: Context);
    list(): Promise<ProfilesView>;
    suggestPort(): Promise<number>;
    localAddresses(): Promise<LocalAddressesView>;
    create(input: CreateProfileInput): Promise<void>;
    update(input: UpdateProfileInput): Promise<void>;
    removeProfile(name: string, options?: RemoveProfileOptions): Promise<void>;
    start(name: string): Promise<void>;
    stop(name: string): Promise<void>;
    open(name: string): Promise<OpenProfileResult>;
    accessUrl(name: string): Promise<OpenProfileResult>;
    logs(name: string): Promise<LogsView>;
    command(name: string): Promise<CommandView>;
}
declare module '@deepseek-ai/cordis' {
    interface Context {
        /** Local Web profile console registered by this plugin row. */
        webProfiles: WebProfilesService;
    }
}
