#!/usr/bin/env node
/**
 * 校验每个插件包的兼容声明落在 DSH 真正读取的字段上。
 *
 * 用法：
 *   node scripts/check-manifests.mjs
 *
 * DSH 在安装与启动时只读清单的顶层 `engines.dsh`；存在时它单独决定兼容性，
 * 缺少它才回退到 `peerDependencies` 里的 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*`。
 * `dsh.engines.dsh`（写在 dsh 字段下的同名结构）不是 DSH 读取的字段，写了等于没写：
 * 插件会按 peer 区间判定，而 peer 区间一旦收窄就会在 DSH 升级后整包被拒。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []

function check(file, label, { requirePeer = true } = {}) {
  if (!existsSync(file)) {
    problems.push(`${label}：找不到 ${file}`)
    return
  }
  let pkg
  try {
    pkg = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    problems.push(`${label}：package.json 不是合法 JSON（${String(error)}）`)
    return
  }
  const name = pkg.name ?? label
  const engines = pkg.engines
  const dshRange = typeof engines === 'object' && engines !== null && !Array.isArray(engines) ? engines.dsh : undefined
  if (typeof dshRange !== 'string' || dshRange.trim() === '') {
    problems.push(`${name}：缺少顶层 engines.dsh（DSH 安装与启动只读这个字段）`)
  }
  if (pkg.dsh?.engines !== undefined) {
    problems.push(`${name}：dsh.engines 不是 DSH 读取的字段，兼容区间请写在顶层 engines.dsh`)
  }
  if (requirePeer) {
    const peer = pkg.peerDependencies?.['@deepseek-ai/dsh']
    if (typeof peer !== 'string' || peer.trim() === '') {
      problems.push(`${name}：缺少 peerDependencies["@deepseek-ai/dsh"]`)
    } else if (typeof dshRange === 'string' && peer !== dshRange) {
      problems.push(`${name}：engines.dsh（${dshRange}）与 peerDependencies["@deepseek-ai/dsh"]（${peer}）不一致，请写成同一区间`)
    }
  }
}

for (const dir of readdirSync(join(root, 'packages')).sort()) {
  if (!/^[a-z0-9-]+$/.test(dir)) continue
  check(join(root, 'packages', dir, 'package.json'), `packages/${dir}`)
}
check(join(root, 'templates', 'hello', 'package.json'), 'templates/hello')
// 根聚合包是 private 的整包组合，不对外发布，也就不写 peer；它的兼容区间只由引擎字段表达。
check(join(root, 'package.json'), '根包', { requirePeer: false })

if (problems.length > 0) {
  console.error('[manifests] ✗ 兼容声明有问题：')
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log('[manifests] OK（顶层的 engines.dsh 与 @deepseek-ai/dsh peer 区间一致）')
