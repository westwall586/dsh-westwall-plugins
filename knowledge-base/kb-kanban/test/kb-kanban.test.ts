import test from 'node:test'
import assert from 'node:assert/strict'

import KbKanban from '../src/index.ts'
import { knowledgeBasePathOf } from '../src/config.ts'

test('默认导出是带 Config 的宿主服务', () => {
  assert.equal(typeof KbKanban, 'function')
  assert.ok(KbKanban.Config !== undefined)
  assert.equal(typeof KbKanban.prototype.snapshot, 'function')
})

test('知识库目录先 trim，缺失或类型不符时为空字符串', () => {
  assert.equal(knowledgeBasePathOf({ knowledgeBasePath: '  /tmp/knowledge  ' }), '/tmp/knowledge')
  assert.equal(knowledgeBasePathOf({ knowledgeBasePath: '   ' }), '')
  assert.equal(knowledgeBasePathOf({ knowledgeBasePath: 42 }), '')
  assert.equal(knowledgeBasePathOf(undefined), '')
})
