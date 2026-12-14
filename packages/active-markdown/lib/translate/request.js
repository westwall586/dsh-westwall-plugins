/**
 * Translation as a domain, not a wire concern: parse the request at the Host
 * boundary, resolve the model (an explicit choice wins over the session
 * default), run one model call, and return the complete translated document.
 * The Cordis service only maps typed failures onto Remote codes.
 */
import { randomUUID } from 'node:crypto';
import { callTranslation, resolveMaxTokens } from "./call.js";
import { buildRepairMessage, buildSystemPrompt, PROMPT_VERSION } from "./prompt.js";
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;
/** A boundary or model refusal; the service maps each code onto one Remote failure code. */
export class TranslateError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = 'TranslateError';
        this.code = code;
    }
}
/** The current repair turn is the third request, so at most two turns precede it. */
export const MAX_PRIOR_ATTEMPTS = 2;
/** A repaired section may not exceed the same doubled ceiling as a saved translation. */
const MAX_REPAIR_TRANSLATED_BYTES = 2 * MAX_TEXT_BYTES;
function textField(value) {
    return typeof value === 'string' ? value : '';
}
function errorText(error) {
    return error instanceof Error ? error.message : String(error);
}
/** A required, non-blank, size-bounded text field; `what` names it in the refusal. */
function boundedText(value, what, limit) {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new TranslateError('invalid-text', `${what}为空`);
    }
    if (Buffer.byteLength(value, 'utf8') > limit) {
        throw new TranslateError('text-too-large', `${what}超过 ${limit / 1024 / 1024} MiB`);
    }
    return value;
}
/** The line count a section must keep; only a positive safe integer is meaningful. */
function positiveLines(value, what) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
        throw new TranslateError('invalid-text', `${what}必须是正整数`);
    }
    return value;
}
/** Parse raw wire fields into the typed request, or refuse with a typed code. */
export function validateInput(input) {
    const sessionId = textField(input.sessionId).trim();
    if (sessionId === '')
        throw new TranslateError('invalid-session', '缺少会话标识');
    const text = input.text;
    if (typeof text !== 'string' || text.trim() === '') {
        throw new TranslateError('invalid-text', '原文为空，无法翻译');
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
        throw new TranslateError('text-too-large', `原文超过 ${MAX_TEXT_BYTES / 1024 / 1024} MiB，未发送请求`);
    }
    const lang = textField(input.lang).trim();
    if (lang === '')
        throw new TranslateError('invalid-language', '缺少目标语言');
    if (input.promptVersion !== PROMPT_VERSION) {
        throw new TranslateError('prompt-version', `提示词版本不匹配：期望 ${PROMPT_VERSION}，收到 ${textField(input.promptVersion) || '空'}`);
    }
    const extraInstruction = textField(input.extraInstruction).trim();
    const provider = textField(input.provider).trim();
    const model = textField(input.model).trim();
    return {
        sessionId,
        path: textField(input.path),
        text,
        lang,
        ...(provider === '' ? {} : { provider }),
        ...(model === '' ? {} : { model }),
        translateComments: input.translateComments === true,
        ...(extraInstruction === '' ? {} : { extraInstruction }),
    };
}
/** Parse one repair request, re-checking the history the client replayed. */
export function validateRepairInput(input) {
    const sessionId = textField(input.sessionId).trim();
    if (sessionId === '')
        throw new TranslateError('invalid-session', '缺少会话标识');
    const sourceText = boundedText(input.sourceText, '原文', MAX_TEXT_BYTES);
    const translatedText = boundedText(input.translatedText, '译文', MAX_REPAIR_TRANSLATED_BYTES);
    const sectionText = boundedText(input.sectionText, '问题节原文', MAX_TEXT_BYTES);
    const expectedLines = positiveLines(input.expectedLines, '问题节行数');
    if (!Array.isArray(input.priorAttempts)) {
        throw new TranslateError('invalid-text', '修复历史不是数组');
    }
    if (input.priorAttempts.length > MAX_PRIOR_ATTEMPTS) {
        throw new TranslateError('invalid-text', `修复历史最多 ${MAX_PRIOR_ATTEMPTS} 轮`);
    }
    const priorAttempts = input.priorAttempts.map((attempt, index) => {
        const entry = attempt;
        return {
            sectionText: boundedText(entry?.sectionText, `第 ${index + 1} 轮问题节原文`, MAX_TEXT_BYTES),
            expectedLines: positiveLines(entry?.expectedLines, `第 ${index + 1} 轮问题节行数`),
            output: boundedText(entry?.output, `第 ${index + 1} 轮译文`, MAX_REPAIR_TRANSLATED_BYTES),
        };
    });
    const lang = textField(input.lang).trim();
    if (lang === '')
        throw new TranslateError('invalid-language', '缺少目标语言');
    if (input.promptVersion !== PROMPT_VERSION) {
        throw new TranslateError('prompt-version', `提示词版本不匹配：期望 ${PROMPT_VERSION}，收到 ${textField(input.promptVersion) || '空'}`);
    }
    const extraInstruction = textField(input.extraInstruction).trim();
    const provider = textField(input.provider).trim();
    const model = textField(input.model).trim();
    return {
        sessionId,
        path: textField(input.path),
        sourceText,
        translatedText,
        sectionText,
        expectedLines,
        priorAttempts,
        lang,
        ...(provider === '' ? {} : { provider }),
        ...(model === '' ? {} : { model }),
        translateComments: input.translateComments === true,
        ...(extraInstruction === '' ? {} : { extraInstruction }),
    };
}
/**
 * An explicit provider or model wins over the session default; the default
 * fills whichever half the caller omitted.
 */
export function resolveModel(input) {
    const explicitProvider = textField(input.provider).trim();
    const explicitModel = textField(input.model).trim();
    if (explicitProvider !== '' && explicitModel !== '') {
        return { provider: explicitProvider, model: explicitModel };
    }
    const fallback = input.readDefault();
    const provider = explicitProvider !== '' ? explicitProvider : textField(fallback?.provider).trim();
    const model = explicitModel !== '' ? explicitModel : textField(fallback?.model).trim();
    if (provider === '' || model === '') {
        throw new TranslateError('no-model', '未配置翻译模型，请在插件设置里选择 provider 与模型');
    }
    return { provider, model };
}
async function maxTokensFor(llm, provider, model, signal) {
    try {
        return await resolveMaxTokens({ llm, provider, model, ...(signal === undefined ? {} : { signal }) });
    }
    catch (error) {
        throw new TranslateError('provider-unknown', `无法解析翻译模型 ${provider}/${model}：${errorText(error)}`);
    }
}
/** Validate, resolve the model, prompt, call, and return one whole translated document. */
export async function translateRequest(input) {
    const request = validateInput(input.request);
    if (input.llm === null)
        throw new TranslateError('llm-unavailable', '模型服务不可用');
    const { provider, model } = resolveModel({
        ...(request.provider === undefined ? {} : { provider: request.provider }),
        ...(request.model === undefined ? {} : { model: request.model }),
        readDefault: input.readDefault,
    });
    const maxTokens = await maxTokensFor(input.llm, provider, model, input.signal);
    const system = buildSystemPrompt({
        lang: request.lang,
        translateComments: request.translateComments,
        ...(request.extraInstruction === undefined ? {} : { extraInstruction: request.extraInstruction }),
    });
    const result = await callTranslation({
        llm: input.llm,
        provider,
        model,
        maxTokens,
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: request.text }] }],
        ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    if (result.kind === 'failed')
        throw new TranslateError('model-failed', result.message);
    if (result.text.trim() === '')
        throw new TranslateError('model-failed', '模型没有返回译文');
    return { text: result.text };
}
/** A model-produced assistant turn for the replayed history. */
function assistantTurn(text, provider, model) {
    return {
        role: 'assistant',
        id: randomUUID(),
        content: [{ type: 'text', text }],
        source: { kind: 'model', provider, model },
    };
}
/** The user turn that closes one section, with the previous line count when it is the same section. */
function repairTurn(sectionText, expectedLines, previous) {
    return {
        role: 'user',
        content: [{
                type: 'text',
                text: buildRepairMessage({
                    sectionText,
                    expectedLines,
                    ...(previous !== undefined && previous.sectionText === sectionText ? { previousOutput: previous.output } : {}),
                }),
            }],
    };
}
/**
 * Rebuild the one conversation a repair continues: the source chunk, its first
 * translation, every earlier repair turn and its answer, then the section that
 * is being repaired now. The client sends the first translation every round, so
 * this history never contains an already-spliced chunk.
 * @param input - the validated request, including the resolved model identity.
 * @returns the messages the provider sees, in order.
 */
export function repairMessages(input, provider, model) {
    const messages = [
        { role: 'user', content: [{ type: 'text', text: input.sourceText }] },
        assistantTurn(input.translatedText, provider, model),
    ];
    for (const [index, attempt] of input.priorAttempts.entries()) {
        messages.push(repairTurn(attempt.sectionText, attempt.expectedLines, input.priorAttempts[index - 1]));
        messages.push(assistantTurn(attempt.output, provider, model));
    }
    messages.push(repairTurn(input.sectionText, input.expectedLines, input.priorAttempts[input.priorAttempts.length - 1]));
    return messages;
}
/**
 * Continue one translation conversation to repair a single section.
 * @param input - the model, the default selection, and the validated request.
 * @returns the repaired section's text, which the client splices back.
 */
export async function repairRequest(input) {
    const request = validateRepairInput(input.request);
    if (input.llm === null)
        throw new TranslateError('llm-unavailable', '模型服务不可用');
    const { provider, model } = resolveModel({
        ...(request.provider === undefined ? {} : { provider: request.provider }),
        ...(request.model === undefined ? {} : { model: request.model }),
        readDefault: input.readDefault,
    });
    const maxTokens = await maxTokensFor(input.llm, provider, model, input.signal);
    const system = buildSystemPrompt({
        lang: request.lang,
        translateComments: request.translateComments,
        ...(request.extraInstruction === undefined ? {} : { extraInstruction: request.extraInstruction }),
    });
    const result = await callTranslation({
        llm: input.llm,
        provider,
        model,
        maxTokens,
        system,
        messages: repairMessages(request, provider, model),
        ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    if (result.kind === 'failed')
        throw new TranslateError('model-failed', result.message);
    if (result.text.trim() === '')
        throw new TranslateError('model-failed', '模型没有返回译文');
    return { text: result.text };
}
//# sourceMappingURL=request.js.map