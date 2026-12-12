import test from 'node:test'
import assert from 'node:assert/strict'

import {
  INTERNAL_DIAGRAM_IDS,
  SAMPLES,
  canonicalDiagramType,
} from '../src/format/validate/mermaid/samples.ts'

const engine = await import('../src/format/validate/mermaid/engine.ts')

test('注册的每个图类型都有样例，样例没有孤儿', () => {
  const ids = engine.registeredDiagramIds()
  assert.ok(ids.length >= 20, `只枚举到 ${ids.length} 个图类型`)
  for (const id of ids) assert.equal(typeof SAMPLES[id], 'string', `${id} 缺少样例`)
  assert.deepEqual(Object.keys(SAMPLES).sort(), [...ids].sort())
})

test('每个样例在当前环境都能通过自检', async () => {
  for (const id of engine.registeredDiagramIds()) {
    assert.equal(await engine.supports(id), true, `${id} 的样例无法解析`)
  }
})

test('内部图类型不进入注册清单', () => {
  const ids = engine.registeredDiagramIds()
  for (const internal of INTERNAL_DIAGRAM_IDS) assert.equal(ids.includes(internal), false, internal)
})

test('别名归一化把注册 id 映射到 detectType 的返回值', () => {
  assert.equal(canonicalDiagramType('classDiagram'), 'class')
  assert.equal(canonicalDiagramType('stateDiagram'), 'state')
  assert.equal(canonicalDiagramType('flowchart-v2'), 'flowchart')
  assert.equal(canonicalDiagramType('flowchart-elk'), 'flowchart')
  assert.equal(canonicalDiagramType('pie'), 'pie')
})
