/** Build the command line under assets/cli/: entry, lazy Mermaid engine, launcher, versions, docs. */
import { chmod, copyFile, cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { EXTENSIONS } from '../src/format/extensions.ts'

const root = new URL('../', import.meta.url)
const out = new URL('assets/cli/', root)
const ENTRY_LIMIT = 2 * 1024 * 1024
const ENGINE_LIMIT = 5 * 1024 * 1024

const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))

/**
 * Bundle one ESM artifact and enforce its size gate.
 * @param entryPoint - package-relative source path.
 * @param fileName - output name under assets/cli/.
 * @param externals - import specifiers esbuild must leave alone.
 * @param limit - byte ceiling.
 */
async function bundle(entryPoint, fileName, externals, limit) {
  await build({
    entryPoints: [fileURLToPath(new URL(entryPoint, root))],
    outfile: fileURLToPath(new URL(fileName, out)),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify: true,
    external: externals,
    logLevel: 'silent',
  })
  const { size } = await stat(new URL(fileName, out))
  if (size > limit) throw new Error(`${fileName} 超过体积门：${size} > ${limit} 字节`)
  console.log(`built assets/cli/${fileName} (${size} bytes)`)
}

/**
 * Read one installed package version.
 * @param name - package name under node_modules.
 * @returns its package.json version.
 */
async function installedVersion(name) {
  const raw = await readFile(new URL(`node_modules/${name}/package.json`, root), 'utf8')
  return JSON.parse(raw).version
}

/**
 * The one line appended to every extension doc at build time.
 * @param extension - the registry entry.
 * @param versions - the generated engine versions.
 * @returns the version note, without engine text when the extension has none.
 */
function versionNote(extension, versions) {
  const engines = extension.engines.map(name => `${name} ${versions[name]}`).join(', ')
  return engines === '' ? `> 内置 ${pkg.version}` : `> 内置 ${pkg.version} · 引擎 ${engines}`
}

const engines = {
  mermaid: await installedVersion('mermaid'),
  katex: await installedVersion('katex'),
  markdownit: await installedVersion('markdown-it'),
  linkedom: await installedVersion('linkedom'),
}

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })

await bundle('src/format/cli/index.ts', 'active-markdown.mjs', ['./mermaid-check.mjs'], ENTRY_LIMIT)
await bundle('src/format/validate/mermaid/engine.ts', 'mermaid-check.mjs', [], ENGINE_LIMIT)

await mkdir(new URL('bin/', out), { recursive: true })
await copyFile(new URL('tools/cli/active-markdown', root), new URL('bin/active-markdown', out))
await chmod(new URL('bin/active-markdown', out), 0o755)
await copyFile(new URL('tools/cli/active-markdown.cmd', root), new URL('bin/active-markdown.cmd', out))

await writeFile(
  new URL('versions.json', out),
  `${JSON.stringify({ schema: 1, plugin: pkg.version, engines }, null, 2)}\n`,
)

await mkdir(new URL('extensions/', out), { recursive: true })
for (const extension of EXTENSIONS) {
  const source = await readFile(new URL(`docs/extensions/${extension.id}.md`, root), 'utf8')
  const body = source.endsWith('\n') ? source : `${source}\n`
  await writeFile(new URL(`extensions/${extension.id}.md`, out), `${body}${versionNote(extension, engines)}\n`)
}
console.log(`built assets/cli/versions.json and ${EXTENSIONS.length} extension docs`)

await rm(new URL('assets/skill/', root), { recursive: true, force: true })
await cp(new URL('skill/', root), new URL('assets/skill/', root), { recursive: true })
const skillUrl = new URL('assets/skill/active-markdown/SKILL.md', root)
const skill = await readFile(skillUrl, 'utf8')
const generated = `本技能随插件 ${pkg.version} 发布，支持的扩展：${EXTENSIONS.map(extension => extension.id).join('、')}。`
const nextSkill = skill.replace(
  /<!-- begin:extensions -->[\s\S]*?<!-- end:extensions -->/,
  `<!-- begin:extensions -->\n${generated}\n<!-- end:extensions -->`,
)
if (!nextSkill.includes('<!-- begin:extensions -->')) {
  throw new Error('skill/active-markdown/SKILL.md 缺少生成标记区')
}
await writeFile(skillUrl, nextSkill)
console.log('built assets/skill/active-markdown/SKILL.md')
