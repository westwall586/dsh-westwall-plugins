import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { REMOTE_METHODS, REMOTE_SERVICE } from "./contract.js";
import { WebProfilesController } from "./controller.js";
const here = dirname(fileURLToPath(import.meta.url));
const runnerPath = existsSync(join(here, 'runner.js')) ? join(here, 'runner.js') : join(here, 'runner.ts');
function methodNames() {
    return {
        version: 1,
        methods: REMOTE_METHODS.map(method => ({ method, invocation: { kind: 'direct' } })),
    };
}
/**
 * Host half: exposes profile management as the `webProfiles` Remote service.
 * The filesystem and lifecycle rules live in WebProfilesController, which is
 * also testable without a Cordis tree.
 */
export default class WebProfilesService extends TypertRemoteService {
    static inject = ['profileContext'];
    controller;
    constructor(ctx) {
        super(ctx, REMOTE_SERVICE);
        const profile = ctx.profileContext;
        this.controller = new WebProfilesController({
            home: profile.home,
            installAnchor: profile.installAnchor,
            runnerPath,
        });
    }
    list() {
        return this.controller.list();
    }
    suggestPort() {
        return this.controller.suggestPort();
    }
    localAddresses() {
        return this.controller.localAddresses();
    }
    create(input) {
        return this.controller.create(input);
    }
    update(input) {
        return this.controller.update(input);
    }
    removeProfile(name, options) {
        return this.controller.remove(name, options);
    }
    start(name) {
        return this.controller.start(name);
    }
    stop(name) {
        return this.controller.stop(name);
    }
    open(name) {
        return this.controller.open(name);
    }
    accessUrl(name) {
        return this.controller.accessUrl(name);
    }
    logs(name) {
        return this.controller.logs(name);
    }
    command(name) {
        return this.controller.command(name);
    }
}
Object.defineProperty(WebProfilesService.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
    configurable: true,
    value: Object.freeze(structuredClone(methodNames())),
});
//# sourceMappingURL=index.js.map