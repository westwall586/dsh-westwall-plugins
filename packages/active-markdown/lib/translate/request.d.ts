import { type LlmLike, type LlmMessage } from './call.ts';
import type { LanguageOption } from './language.ts';
export declare const MAX_TEXT_BYTES: number;
export type TranslateErrorCode = 'invalid-session' | 'unknown-session' | 'invalid-path' | 'invalid-text' | 'text-too-large' | 'invalid-language' | 'no-model' | 'prompt-version' | 'provider-unknown' | 'llm-unavailable' | 'model-failed' | 'read-failed' | 'write-failed';
/** A boundary or model refusal; the service maps each code onto one Remote failure code. */
export declare class TranslateError extends Error {
    readonly code: TranslateErrorCode;
    constructor(code: TranslateErrorCode, message: string);
}
/** The subset of `agentDefaultModel` this Host half reads, declared structurally. */
export interface ModelSelection {
    readonly provider: string;
    readonly model: string;
}
export interface TranslateInput {
    readonly sessionId: string;
    readonly path: string;
    readonly text: string;
    /** The target language code; the prompt maps it to a label. */
    readonly lang: string;
    readonly provider?: string;
    readonly model?: string;
    readonly promptVersion: string;
    readonly translateComments: boolean;
    readonly extraInstruction?: string;
}
/** One earlier repair turn, replayed into the same conversation before the current one. */
export interface RepairAttemptInput {
    readonly sectionText: string;
    readonly expectedLines: number;
    readonly output: string;
}
/** Continue one translation conversation to re-translate the section that drifted. */
export interface RepairInput {
    readonly sessionId: string;
    readonly path: string;
    /** The source chunk, the opening user turn of the conversation. */
    readonly sourceText: string;
    /** The chunk's first translation, the opening assistant turn. */
    readonly translatedText: string;
    /** The one section to translate again. */
    readonly sectionText: string;
    /** The line count that section must keep. */
    readonly expectedLines: number;
    /** Repair turns that already failed, in order; at most {@link MAX_PRIOR_ATTEMPTS}. */
    readonly priorAttempts: readonly RepairAttemptInput[];
    readonly lang: string;
    readonly provider?: string;
    readonly model?: string;
    readonly promptVersion: string;
    readonly translateComments: boolean;
    readonly extraInstruction?: string;
}
export interface TranslateView {
    readonly text: string;
}
/** What the client reads before a run and what the settings page lists. */
export interface DescribeView {
    readonly promptVersion: string;
    readonly settings: EffectiveSettings;
    readonly languages: readonly LanguageOption[];
}
export interface EffectiveSettings {
    /** The language code the wire, cache keys, and saved paths carry. */
    readonly lang: string;
    /** null means the Host resolves the session default. */
    readonly model: ModelSelection | null;
    readonly translateComments: boolean;
}
export interface ValidatedInput {
    readonly sessionId: string;
    readonly path: string;
    readonly text: string;
    readonly lang: string;
    readonly provider?: string;
    readonly model?: string;
    readonly translateComments: boolean;
    readonly extraInstruction?: string;
}
export interface ValidatedRepairInput {
    readonly sessionId: string;
    readonly path: string;
    readonly sourceText: string;
    readonly translatedText: string;
    readonly sectionText: string;
    readonly expectedLines: number;
    readonly priorAttempts: readonly RepairAttemptInput[];
    readonly lang: string;
    readonly provider?: string;
    readonly model?: string;
    readonly translateComments: boolean;
    readonly extraInstruction?: string;
}
/** The current repair turn is the third request, so at most two turns precede it. */
export declare const MAX_PRIOR_ATTEMPTS = 2;
/** Parse raw wire fields into the typed request, or refuse with a typed code. */
export declare function validateInput(input: TranslateInput): ValidatedInput;
/** Parse one repair request, re-checking the history the client replayed. */
export declare function validateRepairInput(input: RepairInput): ValidatedRepairInput;
/**
 * An explicit provider or model wins over the session default; the default
 * fills whichever half the caller omitted.
 */
export declare function resolveModel(input: {
    readonly provider?: string;
    readonly model?: string;
    readonly readDefault: () => ModelSelection | null;
}): ModelSelection;
/** Validate, resolve the model, prompt, call, and return one whole translated document. */
export declare function translateRequest(input: {
    readonly llm: LlmLike | null;
    readonly readDefault: () => ModelSelection | null;
    readonly request: TranslateInput;
    readonly signal?: AbortSignal;
}): Promise<TranslateView>;
/**
 * Rebuild the one conversation a repair continues: the source chunk, its first
 * translation, every earlier repair turn and its answer, then the section that
 * is being repaired now. The client sends the first translation every round, so
 * this history never contains an already-spliced chunk.
 * @param input - the validated request, including the resolved model identity.
 * @returns the messages the provider sees, in order.
 */
export declare function repairMessages(input: ValidatedRepairInput, provider: string, model: string): LlmMessage[];
/**
 * Continue one translation conversation to repair a single section.
 * @param input - the model, the default selection, and the validated request.
 * @returns the repaired section's text, which the client splices back.
 */
export declare function repairRequest(input: {
    readonly llm: LlmLike | null;
    readonly readDefault: () => ModelSelection | null;
    readonly request: RepairInput;
    readonly signal?: AbortSignal;
}): Promise<TranslateView>;
