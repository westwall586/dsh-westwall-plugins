import test from 'node:test'
import assert from 'node:assert/strict'
import { isListenHostLiteral, listLocalAddresses } from '../src/network.ts'

test('listen hosts are concrete IPv4 literals only', () => {
  for (const good of ['127.0.0.1', '192.168.1.23', '10.0.0.7', '100.64.0.2']) {
    assert.equal(isListenHostLiteral(good), true, good)
  }
  for (const bad of ['0.0.0.0', '::1', 'localhost', '192.168.1.23:3080', '', 4, null]) {
    assert.equal(isListenHostLiteral(bad), false, String(bad))
  }
})

test('local addresses are non-internal IPv4, deduplicated and ordered by interface', () => {
  const interfaces = {
    lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    en1: [{ address: '10.0.0.5', family: 'IPv4', internal: false }],
    utun2: [{ address: '100.64.0.2', family: 4, internal: false }],
    en0: [
      { address: '192.168.1.23', family: 'IPv4', internal: false },
      { address: 'fe80::dead', family: 'IPv6', internal: false },
    ],
    en2: [
      { address: '192.168.1.23', family: 'IPv4', internal: false },
      { address: '169.254.1.2', family: 'IPv4', internal: false },
    ],
    down0: undefined,
  }
  assert.deepEqual(listLocalAddresses(interfaces), [
    { address: '192.168.1.23', interface: 'en0' },
    { address: '10.0.0.5', interface: 'en1' },
    { address: '169.254.1.2', interface: 'en2' },
    { address: '100.64.0.2', interface: 'utun2' },
  ])
  assert.deepEqual(listLocalAddresses({}), [])
})
