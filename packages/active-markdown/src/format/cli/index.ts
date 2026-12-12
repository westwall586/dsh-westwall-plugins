/** The executable entry bundled as `assets/cli/active-markdown.mjs`. */
import { readFileSync } from 'node:fs'
import katex from 'katex'
import { EXTENSIONS } from '../extensions.ts'
import { validateDocument } from '../validate/index.ts'
import type { MermaidEngine } from '../validate/types.ts'
import { ReadError, readTarget as readFileTarget } from './read.ts'
import { failureResult, run, type RunResult } from './run.ts'

/** The interface `versions.json` describes. */
function readVersions(): { plugin: string } {
  let raw: string
  try {
    raw = readFileSync(new URL('./versions.json', import.meta.url), 'utf8')
  } catch {
    throw new ReadError('找不到 versions.json，请重新安装')
  }
  try {
    const parsed = JSON.parse(raw) as { plugin?: unknown }
    if (typeof parsed.plugin !== 'string' || parsed.plugin === '') throw new Error('missing plugin')
    return { plugin: parsed.plugin }
  } catch {
    throw new ReadError('versions.json 无法解析，请重新安装')
  }
}

/** One installed extension doc; undefined means the installation is incomplete. */
function readDoc(id: string): string | undefined {
  try {
    return readFileSync(new URL(`./extensions/${id}.md`, import.meta.url), 'utf8')
  } catch {
    return undefined
  }
}

/** Load the Node Mermaid bundle only when the document has a mermaid block. */
async function loadMermaid(): Promise<MermaidEngine> {
  // @ts-expect-error built beside this entry by tools/build-cli.mjs
  const module = await import('./mermaid-check.mjs') as { engine: MermaidEngine }
  return module.engine
}

function write(result: RunResult): void {
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  process.exitCode = result.code
}

function nodeSupportsCli(): boolean {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
  return major > 22 || (major === 22 && minor >= 19)
}

if (!nodeSupportsCli()) {
  process.stderr.write(`[env/node-version] 环境错误：Node.js ${process.versions.node} 低于要求的最低版本 22.19（入口）\n`)
  process.exitCode = 1
} else {
  try {
    const { plugin } = readVersions()
    const stdinTTY = process.stdin.isTTY === true
    write(await run(process.argv.slice(2), {
      version: plugin,
      registry: EXTENSIONS,
      readDoc,
      readTarget: target => readFileTarget(target, { isStdinTTY: stdinTTY }),
      isStdinTTY: stdinTTY,
      validate: text => validateDocument(text, { katex, mermaid: loadMermaid }),
    }))
  } catch (error) {
    write(failureResult(error))
  }
}
