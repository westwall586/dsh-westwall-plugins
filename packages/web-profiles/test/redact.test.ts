import test from 'node:test'
import assert from 'node:assert/strict'
import { redactText } from '../src/redact.ts'

test('token query values are replaced with the documented bullets', () => {
  assert.equal(
    redactText('dsh web: http://127.0.0.1:3085/?token=abc123&x=1'),
    'dsh web: http://127.0.0.1:3085/?token=••••&x=1',
  )
  assert.equal(redactText('open http://localhost:1/?foo=1&token=zzz#frag'), 'open http://localhost:1/?foo=1&token=••••#frag')
  assert.equal(redactText('no token here'), 'no token here')
})

test('captured token literals are removed wherever they appear', () => {
  assert.equal(redactText('value=SECRET and SECRET again', new Set(['SECRET'])), 'value=•••• and •••• again')
})
