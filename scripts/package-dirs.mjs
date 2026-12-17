#!/usr/bin/env node
/**
 * 插件包分类目录的唯一来源。
 *
 * 新增顶层分类目录时只改这里：聚合、清单校验、脚手架与发布都按同一份列表找包。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** 顶层分类目录，按聚合输出顺序排列。 */
export const CATEGORY_DIRS = ['packages', 'knowledge-base', 'development']

/**
 * 找出所有分类目录下带 package.json 的插件包。
 * @param {string} root 仓库根目录。
 * @returns {{category: string, dir: string, path: string, pkg: object}[]} 按分类、目录名排序的包。
 */
export function discoverPackages(root) {
  const found = []
  for (const category of CATEGORY_DIRS) {
    const base = join(root, category)
    if (!existsSync(base)) continue
    for (const dir of readdirSync(base).sort()) {
      if (!/^[a-z0-9-]+$/.test(dir)) continue
      const path = join(base, dir)
      const pkgPath = join(path, 'package.json')
      if (!existsSync(pkgPath)) continue
      found.push({ category, dir, path, pkg: JSON.parse(readFileSync(pkgPath, 'utf8')) })
    }
  }
  return found
}
