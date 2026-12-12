/** The shapes the validators produce and the engines they consume. */

/** How a diagnostic affects the document. */
export type DiagnosticSeverity = 'error' | 'warning'

/** One problem found in one extension construct. */
export interface Diagnostic {
  severity: DiagnosticSeverity
  /** Stable, branchable code; see the CLI contract. */
  code: string
  /** 1-based source line, always known. */
  line: number
  /** 1-based source column, or null when the parser cannot place it. */
  column: number | null
  /** Single-line human message, without a position. */
  message: string
}

/** The subset of KaTeX the math validator needs. */
export interface KatexEngine {
  renderToString(tex: string, options: object): string
}

/** The subset of Mermaid the validator needs; the Node entry supplies it. */
export interface MermaidEngine {
  detectType(text: string): string
  parse(text: string): Promise<unknown>
  /** Parses the canonical sample for this diagram type, cached per type. */
  supports(diagramType: string): Promise<boolean>
  registeredDiagramIds(): string[]
}
