import test from 'node:test'
import assert from 'node:assert/strict'

import { MAP_SCALE_MAX, MAP_SCALE_MIN, wheelZoomScale, type WheelZoomInput } from '../client/src/rich/mindmap/zoom.ts'

const base: WheelZoomInput = {
  mode: 'page',
  deltaY: -100,
  deltaMode: 0,
  ctrlKey: false,
  metaKey: false,
  scale: 1,
  sensitivity: 0.1,
  viewportHeight: 800,
}

test('头脑风暴页与全屏面板直接用滚轮缩放，内嵌阅读仍由页面滚动接管', () => {
  assert.equal(wheelZoomScale(base), 1.1)
  assert.equal(wheelZoomScale({ ...base, mode: 'panel' }), 1.1)
  assert.equal(wheelZoomScale({ ...base, mode: 'inline' }), null)
  assert.equal(wheelZoomScale({ ...base, mode: 'inline', ctrlKey: true }), 1.1)
  assert.equal(wheelZoomScale({ ...base, mode: 'inline', metaKey: true }), 1.1)
})

test('滚轮步长按 delta 平滑缩放并封顶在引擎敏感度', () => {
  assert.equal(wheelZoomScale({ ...base, deltaY: -1 }), 1.01)
  assert.equal(wheelZoomScale({ ...base, deltaY: -10000 }), 1.1)
  assert.equal(wheelZoomScale({ ...base, deltaY: 1 }), 0.99)
  assert.equal(wheelZoomScale({ ...base, deltaY: 10000 }), 0.9)
  assert.equal(wheelZoomScale({ ...base, deltaY: 0 }), null)
})

test('缩放范围由引擎上下限收口，行/page 方式的 delta 会先归一', () => {
  assert.equal(wheelZoomScale({ ...base, scale: MAP_SCALE_MIN, deltaY: 10000 }), MAP_SCALE_MIN)
  assert.equal(wheelZoomScale({ ...base, scale: MAP_SCALE_MAX, deltaY: -10000 }), MAP_SCALE_MAX)
  assert.equal(wheelZoomScale({ ...base, scale: 0.0756, deltaY: 10000 }), 0.0756)
  assert.equal(wheelZoomScale({ ...base, deltaMode: 1, deltaY: -3 }), 1.1)
  assert.equal(wheelZoomScale({ ...base, deltaMode: 2, deltaY: -1 }), 1.1)
})
