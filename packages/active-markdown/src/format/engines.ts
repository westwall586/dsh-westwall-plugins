/** Engine options shared by the browser renderer and the command line. */

/** Mermaid's `initialize` options; the caller supplies `themeVariables`. */
export const MERMAID_CONFIG = {
  startOnLoad: false,
  securityLevel: 'strict',
  suppressErrorRendering: true,
  theme: 'base',
  maxTextSize: 20000,
  maxEdges: 500,
} as const

/** KaTeX's render options; the caller supplies `displayMode`. */
export const KATEX_OPTIONS = {
  throwOnError: true,
  strict: 'ignore',
  trust: false,
} as const
