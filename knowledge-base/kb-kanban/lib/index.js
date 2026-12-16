import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { Config, knowledgeBasePathOf } from "./config.js";
import { scanKnowledgeBase } from "./scan.js";
export { Config } from "./config.js";
export default class KbKanban extends TypertRemoteService {
    static Config = Config;
    /** 构造时的插件上下文；Remote 调用时 this.ctx 会指向调用方，不能用来读本插件配置。 */
    owner;
    constructor(ctx) {
        super(ctx, 'kbKanban');
        this.owner = ctx;
    }
    /** 每次调用都重新扫描磁盘；配置从 loader 的当前文档读取，不缓存旧路径。 */
    async snapshot() {
        const raw = this.owner.fiber?.rawConfig;
        return scanKnowledgeBase(knowledgeBasePathOf(raw));
    }
}
const REMOTE_METHODS = ['snapshot'];
Object.defineProperty(KbKanban.prototype, '@deepseek-ai/dsh-typert-protocol/remote-methods', {
    configurable: true,
    value: Object.freeze(structuredClone({ version: 1, methods: REMOTE_METHODS.map((method) => ({ method, invocation: { kind: 'direct' } })) })),
});
//# sourceMappingURL=index.js.map