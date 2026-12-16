#!/usr/bin/env node
/**
 * 复制 templates/hello 生成一个新插件包，并自动重跑聚合。
 * 用法：node scripts/create-plugin.mjs <name> [id] [--category <dir>]
 *   <name> 包名后缀（小写字母/数字/连字符）→ @westwall/dsh-<name>、<category>/<name>
 *   [id]   cordis 插件 id（默认与 <name> 相同）
 *   --category 顶层分类目录（默认 packages；可选值见 package-dirs.mjs）
 * 等价快捷方式：pnpm create-plugin <name> [id] [--category <dir>]
 */
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { CATEGORY_DIRS } from './package-dirs.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = join(root, 'templates', 'hello')

const args = process.argv.slice(2)
const categoryIndex = args.indexOf('--category')
const category = categoryIndex === -1 ? 'packages' : args[categoryIndex + 1]
const positional = args.filter((_, index) => categoryIndex === -1 || index < categoryIndex || index > categoryIndex + 1)
const name = positional[0] ?? ''
const id = positional[1] ?? name
const slug = /^[a-z0-9][a-z0-9-]*$/

if (!slug.test(name) || !slug.test(id)) {
  console.error('用法：node scripts/create-plugin.mjs <name> [id] [--category <dir>]')
  console.error('  name/id 仅允许小写字母、数字、连字符，且以字母或数字开头')
  process.exit(1)
}
if (category === undefined || !CATEGORY_DIRS.includes(category)) {
  console.error(`--category 只能是：${CATEGORY_DIRS.join('、')}`)
  process.exit(1)
}

const destDir = join(root, category, name)
if (!existsSync(join(srcDir, 'package.json'))) {
  console.error('模板 templates/hello 不存在')
  process.exit(1)
}
if (existsSync(destDir)) {
  console.error(`目标 ${category}/${name} 已存在`)
  process.exit(1)
}

cpSync(srcDir, destDir, { recursive: true })

const TEXT_EXTS = new Set(['.json', '.yml', '.yaml', '.ts', '.md', '.svg'])
function rewrite(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      rewrite(full)
      continue
    }
    if (!TEXT_EXTS.has(full.slice(full.lastIndexOf('.')))) continue
    const text = readFileSync(full, 'utf8')
      .replaceAll('@westwall/dsh-hello', `@westwall/dsh-${name}`)
      .replaceAll('id: hello', `id: ${id}`)
      .replaceAll("'hello'", `'${id}'`)
      .replaceAll('dsh-hello', `dsh-${name}`)
      .replaceAll('packages/hello', `${category}/${name}`)
      .replace(/\bhello\b/g, id)
    writeFileSync(full, text)
  }
}
rewrite(destDir)

const templateTest = join(destDir, 'test', 'hello.test.ts')
if (existsSync(templateTest)) renameSync(templateTest, join(destDir, 'test', `${name}.test.ts`))

const agg = spawnSync(process.execPath, [join(root, 'scripts', 'aggregate.mjs')], { stdio: 'inherit' })
if (agg.status !== 0) {
  console.error('[create-plugin] 聚合清单生成失败：已回滚生成的包')
  rmSync(destDir, { recursive: true, force: true })
  process.exit(1)
}

console.log(`[create-plugin] ${category}/${name} 已生成（@westwall/dsh-${name}，插件 id ${id}）`)
console.log('[create-plugin] 下一步：按 docs/PLUGIN-GUIDE.md 补齐 locale 标题与描述、README 和图标')
console.log('[create-plugin] 然后运行 pnpm install && pnpm -r build')
