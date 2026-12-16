import test from 'node:test'
import assert from 'node:assert/strict'

import { sessionFileAddress } from '../client/src/address.ts'

test('文件地址逐段编码并保留绝对路径的斜杠', () => {
  assert.equal(
    sessionFileAddress('session:1', '/Users/me/wiki/示例 笔记.md'),
    'dsh-resource://file/session/session:1//Users/me/wiki/%E7%A4%BA%E4%BE%8B%20%E7%AC%94%E8%AE%B0.md',
  )
  assert.equal(
    sessionFileAddress('s', 'C:\\notes\\a#b?.md'),
    'dsh-resource://file/session/s/C:/notes/a%23b%3F.md',
  )
})
