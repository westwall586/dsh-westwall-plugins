/** Changing the prompt requires bumping this, because it is part of every cache key. */
export declare const PROMPT_VERSION = "am.translate.v7";
export interface PromptInput {
    /** The language code from the wire; the prompt interpolates its label. */
    readonly lang: string;
    readonly translateComments: boolean;
    readonly extraInstruction?: string;
}
/** Substitute the language label and comment rule, then append the optional retranslation block from 4.3. */
export declare function buildSystemPrompt(input: PromptInput): string;
export interface RepairMessageInput {
    /** The source lines of the one section that must be translated again. */
    readonly sectionText: string;
    /** The line count that section must keep. */
    readonly expectedLines: number;
    /** The best earlier repair output for the same section, when there is one. */
    readonly previousOutput?: string;
}
/**
 * One repair turn: the problem section and its line budget, never the whole
 * document again. The system prompt still supplies the language and the
 * line-for-line contract.
 * @param input - the section, the lines it must produce, and optional feedback.
 * @returns the user message for one appended repair turn.
 */
export declare function buildRepairMessage(input: RepairMessageInput): string;
