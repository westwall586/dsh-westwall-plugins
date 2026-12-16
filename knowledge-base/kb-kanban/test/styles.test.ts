import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../client/src/styles.css', import.meta.url), 'utf8')

function declarations(property: string): string[] {
  const pattern = new RegExp(`${property}:\\s*([^;]+);`, 'g')
  return [...css.matchAll(pattern)].map(match => match[1].trim())
}

test('字号声明引用变量，不写死像素', () => {
  const sizes = declarations('font-size')
  assert.ok(sizes.length > 0, '样式里应当有 font-size 声明')
  for (const value of sizes) {
    assert.ok(!/^\d/.test(value), `font-size 必须是变量或计算值：${value}`)
  }
})

test('行高不写死像素', () => {
  for (const value of declarations('line-height')) {
    assert.ok(!/^\d+(\.\d+)?px$/.test(value), `line-height 不能是固定像素：${value}`)
  }
})

test('样式依赖 DSH 内容字号与代码字体变量', () => {
  assert.ok(css.includes('--dsh-content-font-size'), '字号应派生自 --dsh-content-font-size')
  assert.ok(!css.includes("'SF Mono'"), '等宽标签不再硬编码 SF Mono')
})
