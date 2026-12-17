import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeDescription, normalizeDshHome, normalizeListenHost, normalizeProfileName, parsePort,
} from '../src/validate.ts'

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

test('listen hosts are concrete IPv4 literals and default to the fallback', () => {
  assert.equal(normalizeListenHost(undefined), '127.0.0.1')
  assert.equal(normalizeListenHost(''), '127.0.0.1')
  assert.equal(normalizeListenHost(' 192.168.1.23 ', '127.0.0.1'), '192.168.1.23')
  assert.equal(normalizeListenHost(undefined, '192.168.1.23'), '192.168.1.23')
  for (const bad of ['0.0.0.0', '::', '::1', 'localhost', '192.168.1.999', '192.168.1.23:3080']) {
    assert.throws(() => normalizeListenHost(bad), /监听地址|通配地址/, bad)
  }
  assert.throws(() => normalizeListenHost(123), /监听地址无效/)
})

test('DSH_HOME paths expand ~ and must be absolute', () => {
  assert.equal(normalizeDshHome('~/dsh-homes/notes', '/Users/me'), '/Users/me/dsh-homes/notes')
  assert.equal(normalizeDshHome('  /srv/dsh-homes/notes  ', '/Users/me'), '/srv/dsh-homes/notes')
  assert.equal(normalizeDshHome('~', '/Users/me'), '/Users/me')
  for (const bad of ['', '   ', 'relative/home', './home']) {
    assert.throws(() => normalizeDshHome(bad, '/Users/me'), /DSH_HOME/, JSON.stringify(bad))
  }
  assert.throws(() => normalizeDshHome(123, '/Users/me'), /DSH_HOME/)
})
