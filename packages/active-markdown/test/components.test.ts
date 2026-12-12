import test from 'node:test'
import assert from 'node:assert/strict'

import { CHUNKS, type ChunkKind } from '../client/src/components/chunks.ts'
import { COMPONENT_REGISTRY } from '../client/src/components/registry.ts'

test('注册表每个条目的 kind 等于它在表中的键', () => {
  for (const [key, definition] of Object.entries(COMPONENT_REGISTRY)) {
    assert.equal(definition.kind, key, `${key} 的 kind 必须与键一致`)
  }
})

test('注册表声明的 chunk 与 CHUNKS 的键双向一致', () => {
  const referenced = Object.values(COMPONENT_REGISTRY)
    .flatMap(entry => (entry.chunk === undefined ? [] : [entry.chunk]))
  const declared = Object.keys(CHUNKS) as ChunkKind[]
  assert.deepEqual(
    [...new Set(referenced)].sort(),
    [...declared].sort(),
    `COMPONENT_REGISTRY 引用的 chunk ${JSON.stringify([...referenced].sort())} 必须等于 CHUNKS 的键 ${JSON.stringify([...declared].sort())}`,
  )
  for (const kind of declared) {
    const owners = Object.entries(COMPONENT_REGISTRY)
      .filter(([, entry]) => entry.chunk === kind)
      .map(([key]) => key)
    assert.equal(owners.length, 1, `chunk ${kind} 必须恰好被一个组件引用，实际是 ${JSON.stringify(owners)}`)
  }
})

test('带 chunk 的组件降级为源码加错误，其余三个只显示文本', () => {
  for (const [key, definition] of Object.entries(COMPONENT_REGISTRY)) {
    const expected = definition.chunk === undefined ? 'plain' : 'source-with-error'
    assert.equal(definition.degraded, expected, `${key} 的降级形态必须是 ${expected}`)
  }
  assert.deepEqual(
    Object.values(COMPONENT_REGISTRY).filter(entry => entry.chunk === undefined).map(entry => entry.kind),
    ['table', 'code', 'callout'],
    '没有 chunk 的组件只有 table、code、callout',
  )
})
