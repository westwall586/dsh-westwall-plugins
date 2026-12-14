import test from 'node:test'
import assert from 'node:assert/strict'

import {
  dispatchSelection,
  registerSelectionHandler,
  selectionActions,
  type SelectionAction,
  type SelectionLabels,
  type SelectionMenuValue,
} from '../client/src/menus.ts'
import type { Anchor } from '../client/src/annotate/model.ts'

const LABELS: SelectionLabels = {
  annotate: '批注',
  copy: '复制',
  showSource: '查看原文',
  edit: seq => `编辑批注 #${seq}`,
}

const ANCHOR: Anchor = {
  quote: '选中的文字',
  prefix: '',
  suffix: '',
  startOffset: 12,
  blockStartId: 'p1',
  blockEndId: 'p1',
  blockSignature: '',
  section: '',
  lineStart: 1,
  lineEnd: 1,
}

function value(overrides: Partial<SelectionMenuValue> = {}): SelectionMenuValue {
  return {
    instanceId: 'i1',
    view: 'source',
    text: '选中的文字',
    lineStart: 1,
    lineEnd: 1,
    rect: { left: 10, top: 20, right: 60, bottom: 40 },
    canShowSource: true,
    anchor: ANCHOR,
    ...overrides,
  }
}

function record(): { actions: SelectionAction[] } {
  const log: SelectionAction[] = []
  registerSelectionHandler('i1', (_value, action) => { log.push(action) })
  return { actions: log }
}

test('a free selection offers a new annotation', () => {
  const actions = selectionActions(value(), LABELS)
  assert.deepEqual(actions.map(action => action.id), ['annotate', 'copy'])
  assert.equal(actions[0]?.label, '批注')
})

test('a selection on a highlight edits that annotation instead', () => {
  const log = record()
  const actions = selectionActions(value({ overlap: { id: 'a3', seq: 3 } }), LABELS)
  assert.deepEqual(actions.map(action => action.id), ['edit-annotation', 'copy'])
  assert.equal(actions[0]?.label, '编辑批注 #3')
  actions[0]?.run()
  assert.deepEqual(log.actions, ['edit'])
})

test('the translated view never offers edit or annotate', () => {
  const actions = selectionActions(value({ view: 'translated', overlap: { id: 'a3', seq: 3 } }), LABELS)
  assert.deepEqual(actions.map(action => action.id), ['show-source', 'copy'])
})

test('a selection without an anchor only copies', () => {
  const actions = selectionActions(value({ anchor: undefined, overlap: { id: 'a3', seq: 3 } }), LABELS)
  assert.deepEqual(actions.map(action => action.id), ['copy'])
})
