import { parseDocument } from '../blocks.ts'
import { MERMAID_CONFIG } from '../engines.ts'
import type { Block, Inline, MermaidBlock } from '../model.ts'
import { validateCallouts } from './callout.ts'
import { canonicalDiagramType } from './mermaid/samples.ts'
import { validateMath } from './math.ts'
import type { Diagnostic, KatexEngine, MermaidEngine } from './types.ts'

export interface ValidationProviders {
  katex: KatexEngine
  /** Loaded only when the document contains at least one mermaid block. */
  mermaid(): Promise<MermaidEngine>
}

/** Flatten a parser message into one line. */
function oneLine(message: string): string {
  return message.replace(/\s+/g, ' ').trim()
}

/** Keep only the expectation list of a legacy PEG error. */
function legacyMessage(raw: string): string {
  const lines = raw.split('\n').map(line => line.trim()).filter(line => line !== '')
  return oneLine(lines[lines.length - 1] ?? raw)
}

/** Strip the `Parsing failed:` prefix and every position segment. */
function langiumMessage(raw: string): string {
  return oneLine(
    raw
      .replace(/^Parsing failed:\s*/i, '')
      .replace(/(?:Parse|Lexer) error on line \d+(?:,\s*column \d+)?:\s*/gi, ''),
  )
}

/**
 * Normalize one Mermaid parse failure.
 * @param error - whatever the engine threw.
 * @param sourceStartLine - 1-based source line of the block's fence.
 * @returns the source position and the single-line message.
 */
function mermaidFailure(error: unknown, sourceStartLine: number): { line: number, column: number | null, message: string } {
  if (typeof error !== 'object' || error === null) {
    return { line: sourceStartLine, column: null, message: oneLine(String(error)) }
  }
  const candidate = error as { hash?: { line?: unknown }, message?: unknown }
  const raw = typeof candidate.message === 'string' ? candidate.message : String(error)
  const hashLine = candidate.hash?.line
  if (typeof hashLine === 'number') {
    // The legacy parsers count lines from the content start; the message's own
    // "on line N" can differ by one, so hash.line is the one to trust.
    return { line: sourceStartLine + hashLine, column: null, message: legacyMessage(raw) }
  }
  const position = /on line (\d+)(?:,\s*column (\d+))?/.exec(raw)
  if (position !== null) {
    return {
      line: sourceStartLine + Number(position[1]),
      column: position[2] === undefined ? null : Number(position[2]),
      message: langiumMessage(raw),
    }
  }
  return { line: sourceStartLine, column: null, message: oneLine(raw) }
}

/** Validate one mermaid block against the loaded engine. */
async function validateMermaid(engine: MermaidEngine, block: MermaidBlock): Promise<Diagnostic[]> {
  if (block.content.length > MERMAID_CONFIG.maxTextSize) {
    return [{
      severity: 'error',
      code: 'mermaid/too-large',
      line: block.sourceStartLine,
      column: null,
      message: `内容 ${block.content.length} 字符，超过上限 ${MERMAID_CONFIG.maxTextSize} 字符`,
    }]
  }
  let detected: string
  try {
    detected = engine.detectType(block.content)
  } catch {
    return [{
      severity: 'error',
      code: 'mermaid/parse-error',
      line: block.sourceStartLine,
      column: null,
      message: '无法识别图类型',
    }]
  }
  const diagramType = canonicalDiagramType(detected)
  if (!await engine.supports(diagramType)) {
    return [{
      severity: 'warning',
      code: 'mermaid/unsupported-diagram',
      line: block.sourceStartLine,
      column: null,
      message: '该图类型无法在当前环境校验',
    }]
  }
  try {
    await engine.parse(block.content)
    return []
  } catch (error) {
    const failure = mermaidFailure(error, block.sourceStartLine)
    return [{ severity: 'error', code: 'mermaid/parse-error', ...failure }]
  }
}

/** Sort by line, then column with unknown last, then code; string compare is deterministic. */
function sortDiagnostics(diagnostics: Diagnostic[]): void {
  diagnostics.sort((a, b) => {
    if (a.line !== b.line) return a.line - b.line
    if (a.column !== b.column) {
      if (a.column === null) return 1
      if (b.column === null) return -1
      return a.column - b.column
    }
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0
  })
}

/**
 * Validate every construct whose extension declares a validator.
 * @param text - the whole Markdown source.
 * @param providers - the injected engines.
 * @returns diagnostics sorted by line, column, and code.
 */
export async function validateDocument(text: string, providers: ValidationProviders): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = []
  const mermaidBlocks: MermaidBlock[] = []

  const walkInline = (inlines: readonly Inline[]): void => {
    for (const inline of inlines) {
      switch (inline.kind) {
        case 'math':
          diagnostics.push(...validateMath(providers.katex, inline.tex, inline.line, inline.column, false))
          break
        case 'strong':
        case 'em':
        case 'del':
        case 'link':
          walkInline(inline.children)
          break
        default:
          break
      }
    }
  }

  const walkBlock = (block: Block): void => {
    switch (block.type) {
      case 'math':
        diagnostics.push(...validateMath(providers.katex, block.tex, block.texLine, block.texColumn, true))
        break
      case 'mermaid':
        mermaidBlocks.push(block)
        break
      case 'heading':
      case 'paragraph':
        walkInline(block.inline)
        break
      case 'table':
        for (const cell of [...block.header, ...block.rows.flat()]) walkInline(cell.inline)
        break
      case 'list':
        for (const item of block.items) for (const child of item.blocks) walkBlock(child)
        break
      case 'quote':
      case 'callout':
        for (const child of block.blocks) walkBlock(child)
        break
      default:
        break
    }
  }

  const parsed = parseDocument(text)
  for (const block of parsed.blocks) walkBlock(block)
  diagnostics.push(...validateCallouts(text, parsed.blocks))

  if (mermaidBlocks.length > 0) {
    const engine = await providers.mermaid()
    for (const block of mermaidBlocks) diagnostics.push(...await validateMermaid(engine, block))
  }

  sortDiagnostics(diagnostics)
  return diagnostics
}
