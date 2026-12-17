/** Stable error identities surfaced to the model and tool tests. */
import { HarnessError } from '@deepseek-ai/dsh-error';
export class OarSubagentError extends HarnessError {
    name = 'OarSubagentError';
    constructor(message, code, options) {
        super(message, code, options);
    }
}
//# sourceMappingURL=errors.js.map