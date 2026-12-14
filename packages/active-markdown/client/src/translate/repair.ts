/**
 * Repair a chunk whose translation lost the source's line count: keep appending
 * turns to the same model conversation and re-translate only the section that
 * drifted, until the chunk lines up or the three-turn budget runs out.
 *
 * Nothing survives the call. The history lives in this function's local array
 * and is sent again with every request; no run, cache, or session gains a
 * second copy.
 */
import type { HostBridge, RepairAttempt, RepairRequest } from '../context.ts'
import { normalize } from './plan.ts'
import { alignOf, aligned, mismatchSection, type Alignment } from './verify.ts'

/** How many extra user turns one chunk may spend on repair. */
export const MAX_REPAIR_ATTEMPTS = 3

export interface RepairChunkInput {
  readonly bridge: HostBridge
  readonly sessionId: string
  /** Absolute document path; the Host uses it to name the call. */
  readonly path: string
  /** The source chunk the translation belongs to. */
  readonly sourceText: string
  /** The first translation of this chunk, never a previously patched version. */
  readonly translatedText: string
  readonly lang: string
  readonly provider?: string
  readonly model?: string
  readonly promptVersion: string
  readonly extraInstruction: string
  readonly translateComments: boolean
  readonly signal: AbortSignal
}

export interface RepairChunkResult {
  readonly text: string
  readonly alignment: Alignment
  /** How many repair turns actually reached the model. */
  readonly attempts: number
}

function aborted(): Error {
  return new DOMException('翻译已取消', 'AbortError')
}

/**
 * Replace one translated section and keep the rest of the chunk as it was.
 * @param lines - the current translation, split into lines.
 * @param section - the half-open line range the model's output replaces.
 * @param output - the model's repaired section.
 * @returns the whole chunk with the repaired section spliced in.
 */
function splice(lines: readonly string[], section: { readonly start: number; readonly end: number }, output: string): string {
  return [
    ...lines.slice(0, section.start),
    ...normalize(output).split('\n'),
    ...lines.slice(section.end),
  ].join('\n')
}

/**
 * Run the bounded repair loop for one translated chunk.
 *
 * Every round sends the initial translation as the assistant turn (not the
 * patched one) plus each earlier repair attempt, so the conversation stays one
 * model reply per user turn. A section that cannot be located stops the loop.
 *
 * @param input - the chunk, its first translation, and the run identity.
 * @returns the text reached and its alignment; the caller decides how to
 * present an unaligned result. A non-abort call failure stops repairing and
 * accepts the current text; an abort rejects.
 */
export async function repairChunk(input: RepairChunkInput): Promise<RepairChunkResult> {
  let text = normalize(input.translatedText)
  let alignment = alignOf(input.sourceText, text)
  if (aligned(alignment)) return { text, alignment, attempts: 0 }

  const priorAttempts: RepairAttempt[] = []
  for (let round = 0; round < MAX_REPAIR_ATTEMPTS; round += 1) {
    if (input.signal.aborted) throw aborted()
    const mismatch = mismatchSection(input.sourceText, text)
    if (mismatch === null) break

    let output: string
    try {
      const request: RepairRequest = {
        sessionId: input.sessionId,
        path: input.path,
        sourceText: input.sourceText,
        // Always the first translation: the Host replays it as the assistant turn.
        translatedText: input.translatedText,
        sectionText: mismatch.sectionText,
        expectedLines: mismatch.expectedLines,
        // A snapshot, so the request carries exactly the turns that happened before it.
        priorAttempts: [...priorAttempts],
        lang: input.lang,
        ...(input.provider === undefined ? {} : { provider: input.provider }),
        ...(input.model === undefined ? {} : { model: input.model }),
        promptVersion: input.promptVersion,
        ...(input.extraInstruction === '' ? {} : { extraInstruction: input.extraInstruction }),
        translateComments: input.translateComments,
      }
      output = await input.bridge.repair(request, input.signal)
    } catch (error) {
      // A cancelled run must still end as cancelled; anything else accepts the text.
      if (input.signal.aborted) throw error
      break
    }
    if (input.signal.aborted) throw aborted()

    text = splice(normalize(text).split('\n'), mismatch.translated, output)
    priorAttempts.push({
      sectionText: mismatch.sectionText,
      expectedLines: mismatch.expectedLines,
      output,
    })
    alignment = alignOf(input.sourceText, text)
    if (aligned(alignment)) break
  }
  return { text, alignment, attempts: priorAttempts.length }
}
