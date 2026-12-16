import test from 'node:test'
import assert from 'node:assert/strict'

import { isSubmitEnter } from '../client/src/model/keyboard.ts'

test('Enter 在非组合输入时提交，输入法组合输入中不提交', () => {
  assert.equal(isSubmitEnter('Enter', false, 13), true)
  assert.equal(isSubmitEnter('Enter', true, 13), false)
  assert.equal(isSubmitEnter('Enter', false, 229), false)
  assert.equal(isSubmitEnter('a', false, 65), false)
})
