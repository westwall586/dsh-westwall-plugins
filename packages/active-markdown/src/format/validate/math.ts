/** KaTeX validation for inline and display TeX. */
import { KATEX_OPTIONS } from '../engines.ts'
import type { Diagnostic, KatexEngine } from './types.ts'

/** Flatten a multi-line parser message into one line. */
function oneLine(message: string): string {
  return message.replace(/\s+/g, ' ').trim()
}

/**
 * Read the character offset and message from a KaTeX ParseError.
 * @param error - whatever the engine threw.
 * @returns the offset inside the TeX and its raw message, or null for another failure.
 */
function parseErrorOf(error: unknown): { position: number, message: string } | null {
  if (typeof error !== 'object' || error === null) return null
  const candidate = error as { position?: unknown, rawMessage?: unknown, message?: unknown }
  if (typeof candidate.position !== 'number') return null
  const message = typeof candidate.rawMessage === 'string'
    ? candidate.rawMessage
    : typeof candidate.message === 'string' ? candidate.message : 'KaTeX parse error'
  return { position: candidate.position, message }
}

/**
 * Validate one TeX string at its source position.
 * @param engine - the injected KaTeX.
 * @param tex - the TeX between the delimiters.
 * @param line - 1-based source line of the first TeX character.
 * @param column - 1-based source column of the first TeX character.
 * @param displayMode - whether the construct renders inline or as a block.
 * @returns one diagnostic for a parse error, none when the TeX renders.
 */
export function validateMath(
  engine: KatexEngine,
  tex: string,
  line: number,
  column: number,
  displayMode: boolean,
): Diagnostic[] {
  try {
    engine.renderToString(tex, { ...KATEX_OPTIONS, displayMode })
    return []
  } catch (error) {
    const parseError = parseErrorOf(error)
    if (parseError === null) throw error
    const before = tex.slice(0, Math.max(0, parseError.position))
    const lineDelta = before.split('\n').length - 1
    return [{
      severity: 'error',
      code: 'math/parse-error',
      line: line + lineDelta,
      column: lineDelta === 0 ? column + parseError.position : parseError.position - before.lastIndexOf('\n'),
      message: oneLine(parseError.message),
    }]
  }
}
