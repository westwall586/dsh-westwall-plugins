/**
 * Translation as a domain, not a wire concern: parse the request at the Host
 * boundary, resolve the model (an explicit choice wins over the session
 * default), run one model call, and return the complete translated document.
 * The Cordis service only maps typed failures onto Remote codes.
 */
import { randomUUID } from 'node:crypto'
import { callTranslation, resolveMaxTokens, type LlmLike, type LlmMessage } from './call.ts'
import type { LanguageOption } from './language.ts'
import { buildRepairMessage, buildSystemPrompt, PROMPT_VERSION } from './prompt.ts'

export const MAX_TEXT_BYTES = 2 * 1024 * 1024

export type TranslateErrorCode =
  | 'invalid-session'
  | 'unknown-session'
  | 'invalid-path'
  | 'invalid-text'
  | 'text-too-large'
  | 'invalid-language'
  | 'no-model'
  | 'prompt-version'
  | 'provider-unknown'
  | 'llm-unavailable'
  | 'model-failed'
  | 'read-failed'
  | 'write-failed'

/** A boundary or model refusal; the service maps each code onto one Remote failure code. */
export class TranslateError extends Error {
  readonly code: TranslateErrorCode

  constructor(code: TranslateErrorCode, message: string) {
    super(message)
    this.name = 'TranslateError'
    this.code = code
  }
}

/** The subset of `agentDefaultModel` this Host half reads, declared structurally. */
export interface ModelSelection {
  readonly provider: string
  readonly model: string
}

export interface TranslateInput {
  readonly sessionId: string
  readonly path: string
  readonly text: string
  /** The target language code; the prompt maps it to a label. */
  readonly lang: string
  readonly provider?: string
  readonly model?: string
  readonly promptVersion: string
  readonly translateComments: boolean
  readonly extraInstruction?: string
}

/** One earlier repair turn, replayed into the same conversation before the current one. */
export interface RepairAttemptInput {
  readonly sectionText: string
  readonly expectedLines: number
  readonly output: string
}

/** Continue one translation conversation to re-translate the section that drifted. */
export interface RepairInput {
  readonly sessionId: string
  readonly path: string
  /** The source chunk, the opening user turn of the conversation. */
  readonly sourceText: string
  /** The chunk's first translation, the opening assistant turn. */
  readonly translatedText: string
  /** The one section to translate again. */
  readonly sectionText: string
  /** The line count that section must keep. */
  readonly expectedLines: number
  /** Repair turns that already failed, in order; at most {@link MAX_PRIOR_ATTEMPTS}. */
  readonly priorAttempts: readonly RepairAttemptInput[]
  readonly lang: string
  readonly provider?: string
  readonly model?: string
  readonly promptVersion: string
  readonly translateComments: boolean
  readonly extraInstruction?: string
}

export interface TranslateView {
  readonly text: string
}

/** What the client reads before a run and what the settings page lists. */
export interface DescribeView {
  readonly promptVersion: string
  readonly settings: EffectiveSettings
  readonly languages: readonly LanguageOption[]
}

export interface EffectiveSettings {
  /** The language code the wire, cache keys, and saved paths carry. */
  readonly lang: string
  /** null means the Host resolves the session default. */
  readonly model: ModelSelection | null
  readonly translateComments: boolean
}

export interface ValidatedInput {
  readonly sessionId: string
  readonly path: string
  readonly text: string
  readonly lang: string
  readonly provider?: string
  readonly model?: string
  readonly translateComments: boolean
  readonly extraInstruction?: string
}

export interface ValidatedRepairInput {
  readonly sessionId: string
  readonly path: string
  readonly sourceText: string
  readonly translatedText: string
  readonly sectionText: string
  readonly expectedLines: number
  readonly priorAttempts: readonly RepairAttemptInput[]
  readonly lang: string
  readonly provider?: string
  readonly model?: string
  readonly translateComments: boolean
  readonly extraInstruction?: string
}

/** The current repair turn is the third request, so at most two turns precede it. */
export const MAX_PRIOR_ATTEMPTS = 2

/** A repaired section may not exceed the same doubled ceiling as a saved translation. */
const MAX_REPAIR_TRANSLATED_BYTES = 2 * MAX_TEXT_BYTES

function textField(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A required, non-blank, size-bounded text field; `what` names it in the refusal. */
function boundedText(value: unknown, what: string, limit: number): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TranslateError('invalid-text', `${what}为空`)
  }
  if (Buffer.byteLength(value, 'utf8') > limit) {
    throw new TranslateError('text-too-large', `${what}超过 ${limit / 1024 / 1024} MiB`)
  }
  return value
}

/** The line count a section must keep; only a positive safe integer is meaningful. */
function positiveLines(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new TranslateError('invalid-text', `${what}必须是正整数`)
  }
  return value
}

/** Parse raw wire fields into the typed request, or refuse with a typed code. */
export function validateInput(input: TranslateInput): ValidatedInput {
  const sessionId = textField(input.sessionId).trim()
  if (sessionId === '') throw new TranslateError('invalid-session', '缺少会话标识')

  const text = input.text
  if (typeof text !== 'string' || text.trim() === '') {
    throw new TranslateError('invalid-text', '原文为空，无法翻译')
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
    throw new TranslateError('text-too-large', `原文超过 ${MAX_TEXT_BYTES / 1024 / 1024} MiB，未发送请求`)
  }

  const lang = textField(input.lang).trim()
  if (lang === '') throw new TranslateError('invalid-language', '缺少目标语言')

  if (input.promptVersion !== PROMPT_VERSION) {
    throw new TranslateError(
      'prompt-version',
      `提示词版本不匹配：期望 ${PROMPT_VERSION}，收到 ${textField(input.promptVersion) || '空'}`,
    )
  }

  const extraInstruction = textField(input.extraInstruction).trim()
  const provider = textField(input.provider).trim()
  const model = textField(input.model).trim()
  return {
    sessionId,
    path: textField(input.path),
    text,
    lang,
    ...(provider === '' ? {} : { provider }),
    ...(model === '' ? {} : { model }),
    translateComments: input.translateComments === true,
    ...(extraInstruction === '' ? {} : { extraInstruction }),
  }
}

/** Parse one repair request, re-checking the history the client replayed. */
export function validateRepairInput(input: RepairInput): ValidatedRepairInput {
  const sessionId = textField(input.sessionId).trim()
  if (sessionId === '') throw new TranslateError('invalid-session', '缺少会话标识')

  const sourceText = boundedText(input.sourceText, '原文', MAX_TEXT_BYTES)
  const translatedText = boundedText(input.translatedText, '译文', MAX_REPAIR_TRANSLATED_BYTES)
  const sectionText = boundedText(input.sectionText, '问题节原文', MAX_TEXT_BYTES)
  const expectedLines = positiveLines(input.expectedLines, '问题节行数')

  if (!Array.isArray(input.priorAttempts)) {
    throw new TranslateError('invalid-text', '修复历史不是数组')
  }
  if (input.priorAttempts.length > MAX_PRIOR_ATTEMPTS) {
    throw new TranslateError('invalid-text', `修复历史最多 ${MAX_PRIOR_ATTEMPTS} 轮`)
  }
  const priorAttempts = (input.priorAttempts as readonly unknown[]).map((attempt, index): RepairAttemptInput => {
    const entry = attempt as Partial<RepairAttemptInput> | null | undefined
    return {
      sectionText: boundedText(entry?.sectionText, `第 ${index + 1} 轮问题节原文`, MAX_TEXT_BYTES),
      expectedLines: positiveLines(entry?.expectedLines, `第 ${index + 1} 轮问题节行数`),
      output: boundedText(entry?.output, `第 ${index + 1} 轮译文`, MAX_REPAIR_TRANSLATED_BYTES),
    }
  })

  const lang = textField(input.lang).trim()
  if (lang === '') throw new TranslateError('invalid-language', '缺少目标语言')

  if (input.promptVersion !== PROMPT_VERSION) {
    throw new TranslateError(
      'prompt-version',
      `提示词版本不匹配：期望 ${PROMPT_VERSION}，收到 ${textField(input.promptVersion) || '空'}`,
    )
  }

  const extraInstruction = textField(input.extraInstruction).trim()
  const provider = textField(input.provider).trim()
  const model = textField(input.model).trim()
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
  }
}

/**
 * An explicit provider or model wins over the session default; the default
 * fills whichever half the caller omitted.
 */
export function resolveModel(input: {
  readonly provider?: string
  readonly model?: string
  readonly readDefault: () => ModelSelection | null
}): ModelSelection {
  const explicitProvider = textField(input.provider).trim()
  const explicitModel = textField(input.model).trim()
  if (explicitProvider !== '' && explicitModel !== '') {
    return { provider: explicitProvider, model: explicitModel }
  }

  const fallback = input.readDefault()
  const provider = explicitProvider !== '' ? explicitProvider : textField(fallback?.provider).trim()
  const model = explicitModel !== '' ? explicitModel : textField(fallback?.model).trim()
  if (provider === '' || model === '') {
    throw new TranslateError('no-model', '未配置翻译模型，请在插件设置里选择 provider 与模型')
  }
  return { provider, model }
}

async function maxTokensFor(llm: LlmLike, provider: string, model: string, signal?: AbortSignal): Promise<number> {
  try {
    return await resolveMaxTokens({ llm, provider, model, ...(signal === undefined ? {} : { signal }) })
  } catch (error) {
    throw new TranslateError(
      'provider-unknown',
      `无法解析翻译模型 ${provider}/${model}：${errorText(error)}`,
    )
  }
}

/** Validate, resolve the model, prompt, call, and return one whole translated document. */
export async function translateRequest(input: {
  readonly llm: LlmLike | null
  readonly readDefault: () => ModelSelection | null
  readonly request: TranslateInput
  readonly signal?: AbortSignal
}): Promise<TranslateView> {
  const request = validateInput(input.request)
  if (input.llm === null) throw new TranslateError('llm-unavailable', '模型服务不可用')

  const { provider, model } = resolveModel({
    ...(request.provider === undefined ? {} : { provider: request.provider }),
    ...(request.model === undefined ? {} : { model: request.model }),
    readDefault: input.readDefault,
  })
  const maxTokens = await maxTokensFor(input.llm, provider, model, input.signal)
  const system = buildSystemPrompt({
    lang: request.lang,
    translateComments: request.translateComments,
    ...(request.extraInstruction === undefined ? {} : { extraInstruction: request.extraInstruction }),
  })

  const result = await callTranslation({
    llm: input.llm,
    provider,
    model,
    maxTokens,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: request.text }] }],
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  })
  if (result.kind === 'failed') throw new TranslateError('model-failed', result.message)
  if (result.text.trim() === '') throw new TranslateError('model-failed', '模型没有返回译文')

  return { text: result.text }
}

/** A model-produced assistant turn for the replayed history. */
function assistantTurn(text: string, provider: string, model: string): LlmMessage {
  return {
    role: 'assistant',
    id: randomUUID(),
    content: [{ type: 'text', text }],
    source: { kind: 'model', provider, model },
  }
}

/** The user turn that closes one section, with the previous line count when it is the same section. */
function repairTurn(
  sectionText: string,
  expectedLines: number,
  previous: RepairAttemptInput | undefined,
): LlmMessage {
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
  }
}

/**
 * Rebuild the one conversation a repair continues: the source chunk, its first
 * translation, every earlier repair turn and its answer, then the section that
 * is being repaired now. The client sends the first translation every round, so
 * this history never contains an already-spliced chunk.
 * @param input - the validated request, including the resolved model identity.
 * @returns the messages the provider sees, in order.
 */
export function repairMessages(input: ValidatedRepairInput, provider: string, model: string): LlmMessage[] {
  const messages: LlmMessage[] = [
    { role: 'user', content: [{ type: 'text', text: input.sourceText }] },
    assistantTurn(input.translatedText, provider, model),
  ]
  for (const [index, attempt] of input.priorAttempts.entries()) {
    messages.push(repairTurn(attempt.sectionText, attempt.expectedLines, input.priorAttempts[index - 1]))
    messages.push(assistantTurn(attempt.output, provider, model))
  }
  messages.push(repairTurn(
    input.sectionText,
    input.expectedLines,
    input.priorAttempts[input.priorAttempts.length - 1],
  ))
  return messages
}

/**
 * Continue one translation conversation to repair a single section.
 * @param input - the model, the default selection, and the validated request.
 * @returns the repaired section's text, which the client splices back.
 */
export async function repairRequest(input: {
  readonly llm: LlmLike | null
  readonly readDefault: () => ModelSelection | null
  readonly request: RepairInput
  readonly signal?: AbortSignal
}): Promise<TranslateView> {
  const request = validateRepairInput(input.request)
  if (input.llm === null) throw new TranslateError('llm-unavailable', '模型服务不可用')

  const { provider, model } = resolveModel({
    ...(request.provider === undefined ? {} : { provider: request.provider }),
    ...(request.model === undefined ? {} : { model: request.model }),
    readDefault: input.readDefault,
  })
  const maxTokens = await maxTokensFor(input.llm, provider, model, input.signal)
  const system = buildSystemPrompt({
    lang: request.lang,
    translateComments: request.translateComments,
    ...(request.extraInstruction === undefined ? {} : { extraInstruction: request.extraInstruction }),
  })

  const result = await callTranslation({
    llm: input.llm,
    provider,
    model,
    maxTokens,
    system,
    messages: repairMessages(request, provider, model),
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  })
  if (result.kind === 'failed') throw new TranslateError('model-failed', result.message)
  if (result.text.trim() === '') throw new TranslateError('model-failed', '模型没有返回译文')

  return { text: result.text }
}
