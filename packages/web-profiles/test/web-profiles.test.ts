import test from 'node:test'
import assert from 'node:assert/strict'
import WebProfilesService from '../src/index.ts'
import { REMOTE_METHODS } from '../src/contract.ts'

test('the host service exports exactly the agreed Remote methods', () => {
  const descriptor = Object.getOwnPropertyDescriptor(
    WebProfilesService.prototype,
    '@deepseek-ai/dsh-typert-protocol/remote-methods',
  )?.value as { version: number; methods: Array<{ method: string; invocation: { kind: string } }> }
  assert.equal(descriptor.version, 1)
  assert.deepEqual(descriptor.methods.map(item => item.method), [...REMOTE_METHODS])
  assert.ok(descriptor.methods.every(item => item.invocation.kind === 'direct'))
  assert.deepEqual((WebProfilesService as unknown as { inject: string[] }).inject, ['profileContext'])
})
