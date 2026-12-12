/** Package-local dynamic chunks: entry point, IIFE global, and output file name of each. */

/** The chunk families the component table can declare. */
export type ChunkKind = 'mermaid' | 'markmap' | 'math'

/** One chunk's build inputs and the file name it is written to. */
export interface ChunkDefinition {
  entryPoint: string
  globalName: string
  fileName: string
}

/**
 * Chunks the entry loads through `__dshRequire.async` instead of carrying them in `client.js`.
 * Each file name must match the loader's `client.<name>.js` form, and its module must
 * default-export the API that `client/src/components/load-chunk.ts` hands back.
 */
export const CHUNKS: Record<ChunkKind, ChunkDefinition> = {
  mermaid: { entryPoint: 'client/src/rich/mermaid/chunk.tsx', globalName: 'DshActiveMarkdownMermaid', fileName: 'client.mermaid.js' },
  markmap: { entryPoint: 'client/src/rich/markmap/chunk.tsx', globalName: 'DshActiveMarkdownMarkmap', fileName: 'client.markmap.js' },
  math: { entryPoint: 'client/src/rich/math/chunk.tsx', globalName: 'DshActiveMarkdownMath', fileName: 'client.math.js' },
}
