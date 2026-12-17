import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeDescription, normalizeProfileName, parsePort } from '../src/validate.ts'

test('profile names are trimmed and follow the documented ASCII shape', () => {
  assert.equal(normalizeProfileName('  research  '), 'research')
  assert.equal(normalizeProfileName('A.b_c-9'), 'A.b_c-9')
  assert.equal(normalizeProfileName('a'.repeat(48)), 'a'.repeat(48))
  for (const bad of ['', '   ', '.', '-lead', 'has space', 'a'.repeat(49), '中文', 'node_modules']) {
    assert.throws(() => normalizeProfileName(bad), /英文名|保留名称/, bad)
  }
})

test('ports accept integer values in range and reject the rest', () => {
  assert.equal(parsePort(1024), 1024)
  assert.equal(parsePort(65535), 65535)
  assert.equal(parsePort('3080'), 3080)
  for (const bad of [1023, 65536, 0, 1.5, 'abc', '', null, undefined, Number.NaN]) {
    assert.throws(() => parsePort(bad), /端口必须是/, String(bad))
  }
})

test('descriptions are trimmed, single-line and at most 80 characters', () => {
  assert.equal(normalizeDescription('  笔记与摘录  '), '笔记与摘录')
  assert.equal(normalizeDescription(undefined), '')
  assert.equal(normalizeDescription(''), '')
  assert.equal(normalizeDescription('工'.repeat(80)), '工'.repeat(80))
  assert.throws(() => normalizeDescription('工'.repeat(81)), /80/)
  assert.throws(() => normalizeDescription('第一行\n第二行'), /一行/)
  assert.throws(() => normalizeDescription(123), /一行文本/)
})
