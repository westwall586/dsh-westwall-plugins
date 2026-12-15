import test from 'node:test'
import assert from 'node:assert/strict'

import {
  classifyMapText,
  createMapSession,
  mapEditable,
  mapFailureMessage,
  mapInputOf,
  mapReduce,
  mapSessionPending,
  type MapInput,
  type MapSourceSnapshot,
} from '../client/src/brainstorm/model.ts'

const SNAPSHOT: MapSourceSnapshot = { text: '- Root\n  - Child', version: 'v1' }
const WRITE = { sessionId: 's1', path: '/w/a.md' }
const PLAINTEXT: MapInput = { kind: 'plaintext', text: SNAPSHOT.text, write: WRITE }

test('trim 后以 - 空格开头的文档是纯文本，其余是普通 Markdown', () => {
  assert.equal(classifyMapText('- Root\n  - Child\n'), 'plaintext')
  assert.equal(classifyMapText('\n  - Root\n'), 'plaintext')
  assert.equal(classifyMapText('- '), 'markdown', 'trim 去掉尾随空格后只剩 -，不再以 "- " 开头')
  assert.equal(classifyMapText('# Title\n- item'), 'markdown')
  assert.equal(classifyMapText('-Root'), 'markdown')
  assert.equal(classifyMapText(''), 'markdown')
})

test('可编辑性由纯文本与写入门共同决定', () => {
  assert.equal(mapEditable(mapInputOf(SNAPSHOT.text, WRITE)), true)
  assert.equal(mapEditable(mapInputOf(SNAPSHOT.text, null)), false)
  const markdown = mapInputOf('# Title', WRITE)
  assert.deepEqual(markdown, { kind: 'markdown', text: '# Title' })
  assert.equal(mapEditable(markdown), false)
})

test('挂载不改变状态：只有 edit 才把干净的会话变成 dirty', () => {
  const session = createMapSession(PLAINTEXT, SNAPSHOT, 1)
  assert.equal(session.save.status, 'clean')
  assert.equal(session.draft, SNAPSHOT.text)
  assert.equal(mapSessionPending(session), false)
  const stored = { ...session, base: { text: '- Root\n', version: 'v1' } }
  assert.equal(mapReduce(stored, { type: 'edit', text: '- Root\n  - Child\n' }).save.status, 'dirty')
})

test('保存成功后 base 与版本前进，草稿未变才回到 clean', () => {
  let session = createMapSession(PLAINTEXT, SNAPSHOT, 1)
  session = mapReduce(session, { type: 'edit', text: '- Root\n  - Child 2\n' })
  session = mapReduce(session, { type: 'save-start' })
  assert.equal(session.save.status, 'saving')
  session = mapReduce(session, { type: 'saved', text: '- Root\n  - Child 2\n', version: 'v2' })
  assert.equal(session.save.status, 'clean')
  assert.deepEqual(session.base, { text: '- Root\n  - Child 2\n', version: 'v2' })
  assert.equal(session.input.kind, 'plaintext')
  if (session.input.kind === 'plaintext') assert.equal(session.input.text, '- Root\n  - Child 2\n')
})

test('保存期间的新草稿在 saved 后保持 dirty，并保留新版本作为下一次守卫', () => {
  let session = createMapSession(PLAINTEXT, SNAPSHOT, 1)
  session = mapReduce(session, { type: 'edit', text: '- Root\n  - A\n' })
  session = mapReduce(session, { type: 'save-start' })
  session = mapReduce(session, { type: 'edit', text: '- Root\n  - B\n' })
  assert.equal(session.save.status, 'saving', '保存中的新编辑不改状态')
  session = mapReduce(session, { type: 'saved', text: '- Root\n  - A\n', version: 'v2' })
  assert.equal(session.save.status, 'dirty')
  assert.equal(session.base.version, 'v2')
  assert.equal(session.draft, '- Root\n  - B\n')
})

test('stale 之后继续编辑仍停在 stale，不偷偷变回 dirty', () => {
  let session = createMapSession(PLAINTEXT, SNAPSHOT, 1)
  session = mapReduce(session, { type: 'edit', text: '- Root\n  - A\n' })
  session = mapReduce(session, { type: 'save-start' })
  session = mapReduce(session, { type: 'stale' })
  assert.equal(session.save.status, 'stale')
  session = mapReduce(session, { type: 'edit', text: '- Root\n  - B\n' })
  assert.equal(session.save.status, 'stale')
  assert.equal(session.draft, '- Root\n  - B\n')
})

test('failed 记录失败原因与是否覆盖保存；重试从 failed 开始保存', () => {
  let session = createMapSession(PLAINTEXT, SNAPSHOT, 1)
  session = mapReduce(session, { type: 'edit', text: '- Root\n  - A\n' })
  session = mapReduce(session, { type: 'save-start' })
  session = mapReduce(session, { type: 'failed', failure: { status: 'denied', mode: 'workspace-write' }, overwrite: false })
  assert.equal(session.save.status, 'failed')
  if (session.save.status === 'failed') {
    assert.deepEqual(session.save.failure, { status: 'denied', mode: 'workspace-write' })
    assert.equal(session.save.overwrite, false)
  }
  assert.equal(mapReduce(session, { type: 'save-start' }).save.status, 'saving')
})

test('非 saving 状态的保存结果不会改状态', () => {
  const session = createMapSession(PLAINTEXT, SNAPSHOT, 1)
  assert.equal(mapReduce(session, { type: 'saved', text: 'x', version: 'v9' }), session)
  assert.equal(mapReduce(session, { type: 'stale' }), session)
  assert.equal(mapReduce(session, { type: 'failed', failure: { status: 'exists', absolutePath: '/w/x' }, overwrite: false }), session)
})

test('失败文案复用既有编辑文案键', () => {
  const calls: string[] = []
  const format = (key: string): string => {
    calls.push(key)
    return key
  }
  assert.equal(mapFailureMessage({ status: 'error', message: 'boom' }, format), 'edit.saveFailed')
  assert.equal(mapFailureMessage({ status: 'denied', mode: 'read-only' }, format), 'edit.readOnly')
  assert.equal(mapFailureMessage({ status: 'too-large', limit: 1 }, format), 'edit.tooLarge')
  assert.deepEqual(calls, ['edit.saveFailed', 'edit.readOnly', 'edit.tooLarge'])
})
