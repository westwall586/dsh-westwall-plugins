/** Bundle the browser program into client.js plus the package-local chunks it loads on demand. */
import { writeFile } from 'node:fs/promises'
import { CHUNKS } from '../client/src/components/chunks.ts'
import { assertLimit, bundleModule, CHUNK_LIMIT, ENTRY_LIMIT, wrapChunk, wrapEntry } from './client-bundle.mjs'

const root = new URL('../', import.meta.url)

const ENTRY = { entryPoint: 'client/src/main.tsx', globalName: 'DshActiveMarkdownClient', fileName: 'client.js' }

/**
 * Bundle one program, guard its size, and write it beside this plugin.
 * @param program - entry point, IIFE global, and output file name.
 * @param limit - size ceiling of the artifact.
 * @param wrap - loader wrapper for this artifact kind.
 */
async function emit(program, limit, wrap) {
  const text = wrap(await bundleModule(program.entryPoint, program.globalName))
  assertLimit(program.fileName, text, limit)
  await writeFile(new URL(program.fileName, root), text)
  const bytes = Buffer.byteLength(text)
  console.log(`built ${program.fileName} (${bytes} bytes, ${(bytes / 1024).toFixed(0)}KB)`)
}

await emit(ENTRY, ENTRY_LIMIT, text => wrapEntry(text, ENTRY.globalName))
for (const chunk of Object.values(CHUNKS)) {
  await emit(chunk, CHUNK_LIMIT, text => wrapChunk(text, chunk.globalName, chunk.fileName))
}
