import test from 'node:test'
import assert from 'node:assert/strict'

import { withBinDir } from '../src/shell-path.ts'

test('把目录放到 PATH 最前', () => {
  assert.equal(withBinDir('/usr/bin:/bin', '/home/me/.dsh-active-markdown/bin', ':'), '/home/me/.dsh-active-markdown/bin:/usr/bin:/bin')
})

test('已经是第一项时保持不变', () => {
  assert.equal(withBinDir('/x/bin:/usr/bin', '/x/bin', ':'), '/x/bin:/usr/bin')
})

test('出现在后面时不重复添加', () => {
  assert.equal(withBinDir('/usr/bin:/x/bin', '/x/bin', ':'), '/usr/bin:/x/bin')
})

test('空 PATH 只得到该目录', () => {
  assert.equal(withBinDir('', '/x/bin', ':'), '/x/bin')
  assert.equal(withBinDir(undefined, '/x/bin', ':'), '/x/bin')
})

test('用传入的分隔符切分，不假设冒号', () => {
  assert.equal(withBinDir('C:\\Windows;C:\\Tools', 'C:\\bin', ';'), 'C:\\bin;C:\\Windows;C:\\Tools')
})
