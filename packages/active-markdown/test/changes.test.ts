import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  changedLinesOf,
  newestChangeMarks,
  type ChangeDiffLike,
  type ChangeEventLike,
  type ChangeHunkLike,
  type ChangeMarksSources,
  type ChangeSummaryLike,
} from '../src/changes.ts'

function hunk(newStart: number, lines: readonly string[]): ChangeHunkLike {
  return { newStart, newLines: lines.filter(line => !line.startsWith('-')).length, lines }
}

test('新增的行按 newStart 起算', () => {
  assert.deepEqual(changedLinesOf([hunk(10, ['+第一行', '+第二行'])]), [10, 11])
})

test('改写只标新行，删除行不推进行号', () => {
  const hunks = [hunk(3, ['-旧行', '+新行', ' 上下文', '+补充'])]
  assert.deepEqual(changedLinesOf(hunks), [3, 5])
})

test('纯删除没有行号', () => {
  assert.deepEqual(changedLinesOf([hunk(4, ['-删掉的一行', ' 保留的一行'])]), [])
})

test('只有上下文行时是空的', () => {
  assert.deepEqual(changedLinesOf([hunk(1, [' 一', ' 二'])]), [])
})

test('跨 hunk 去重并升序', () => {
  const hunks = [hunk(5, ['+五行']), hunk(2, ['+二行', ' 三行', '+四行']), hunk(5, ['+五行'])]
  assert.deepEqual(changedLinesOf(hunks), [2, 4, 5])
})

interface Turn {
  readonly session: string
  readonly seq: number
  readonly time: number
  readonly turn: number
  readonly cwd: string
  readonly files: readonly string[]
  readonly diff?: ChangeDiffLike
}

function sourcesOf(turns: readonly Turn[]): ChangeMarksSources {
  const events = new Map<string, ChangeEventLike[]>()
  const summaries = new Map<string, ChangeSummaryLike>()
  const diffs = new Map<string, ChangeDiffLike | undefined>()
  for (const turn of turns) {
    const list = events.get(turn.session) ?? []
    list.push({ seq: turn.seq, type: 'workspace/changes', time: turn.time, data: { turn: turn.turn } })
    events.set(turn.session, list)
    summaries.set(`${turn.session}/${turn.seq}`, {
      turn: turn.turn,
      cwd: turn.cwd,
      files: turn.files.map(path => ({ path })),
    })
    diffs.set(`${turn.session}/${turn.seq}`, turn.diff)
  }
  return {
    events: sessionId => events.get(sessionId) ?? [],
    summary: (sessionId, seq) => summaries.get(`${sessionId}/${seq}`),
    async diff(sessionId, seq) {
      return diffs.get(`${sessionId}/${seq}`)
    },
  }
}

function text(hunks: readonly ChangeHunkLike[], coarse = false, before = true, after = true): ChangeDiffLike {
  return { kind: 'text', hunks, coarse, before, after }
}

const signal = new AbortController().signal

test('取最近一个列出该文件的轮次，跳过更早的匹配', async () => {
  const sources = sourcesOf([
    { session: 's1', seq: 1, time: 100, turn: 1, cwd: '/w', files: ['a.md'], diff: text([hunk(1, ['+一'])]) },
    { session: 's1', seq: 2, time: 200, turn: 2, cwd: '/w', files: ['b.md'], diff: text([hunk(1, ['+二'])]) },
    { session: 's1', seq: 3, time: 300, turn: 3, cwd: '/w', files: ['a.md'], diff: text([hunk(7, ['+七'])]) },
  ])
  assert.deepEqual(await newestChangeMarks(sources, ['s1'], '/w/a.md', signal), {
    turn: 3,
    lines: [7],
    coarse: false,
    created: false,
  })
})

test('事件乱序时按 seq 从新到旧找，不看数组顺序', async () => {
  const sources = sourcesOf([
    { session: 's1', seq: 9, time: 100, turn: 1, cwd: '/w', files: ['a.md'], diff: text([hunk(1, ['+一'])]) },
    { session: 's1', seq: 2, time: 900, turn: 2, cwd: '/w', files: ['a.md'], diff: text([hunk(2, ['+二'])]) },
  ])
  assert.deepEqual((await newestChangeMarks(sources, ['s1'], '/w/a.md', signal))?.turn, 1)
})

test('跨会话按事件时间取最新，参数顺序不影响结果', async () => {
  const sources = sourcesOf([
    { session: 's1', seq: 5, time: 500, turn: 7, cwd: '/w', files: ['a.md'], diff: text([hunk(1, ['+一'])]) },
    { session: 's2', seq: 9, time: 900, turn: 9, cwd: '/w', files: ['a.md'], diff: text([hunk(3, ['+三'])]) },
  ])
  assert.deepEqual(await newestChangeMarks(sources, ['s1', 's2'], '/w/a.md', signal), {
    turn: 9,
    lines: [3],
    coarse: false,
    created: false,
  })
  assert.deepEqual(await newestChangeMarks(sources, ['s2', 's1'], '/w/a.md', signal), {
    turn: 9,
    lines: [3],
    coarse: false,
    created: false,
  })
})

test('相对路径带反斜杠分隔符也匹配，绝对路径同样匹配', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'am-changes-'))
  try {
    await mkdir(join(workspace, 'docs'), { recursive: true })
    const target = join(workspace, 'docs', 'a.md')
    await writeFile(target, '# 一\n')
    const relative = sourcesOf([
      { session: 's1', seq: 1, time: 1, turn: 1, cwd: workspace, files: ['docs\\a.md'], diff: text([hunk(1, ['+一'])]) },
    ])
    assert.deepEqual(await newestChangeMarks(relative, ['s1'], target, signal), { turn: 1, lines: [1], coarse: false, created: false })

    const absolute = sourcesOf([
      { session: 's1', seq: 1, time: 1, turn: 1, cwd: '/elsewhere', files: [target], diff: text([hunk(2, ['+二'])]) },
    ])
    assert.deepEqual(await newestChangeMarks(absolute, ['s1'], target, signal), { turn: 1, lines: [2], coarse: false, created: false })
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
})

test('粗比较标整个文档，没有行号', async () => {
  const sources = sourcesOf([
    { session: 's1', seq: 1, time: 1, turn: 4, cwd: '/w', files: ['a.md'], diff: text([], true) },
  ])
  assert.deepEqual(await newestChangeMarks(sources, ['s1'], '/w/a.md', signal), { turn: 4, lines: [], coarse: true, created: false })
})

test('二进制、超大与没有比较结果都是 null', async () => {
  for (const diff of [
    undefined,
    { kind: 'binary' } as const,
    { kind: 'oversized' } as const,
  ]) {
    const sources = sourcesOf([{ session: 's1', seq: 1, time: 1, turn: 1, cwd: '/w', files: ['a.md'], diff }])
    assert.equal(await newestChangeMarks(sources, ['s1'], '/w/a.md', signal), null)
  }
})

test('没有摘要、没有事件、或没有可用会话 id 都是 null', async () => {
  const orphan: ChangeMarksSources = {
    events: () => [{ seq: 1, type: 'workspace/changes', time: 1, data: { turn: 1 } }],
    summary: () => undefined,
    async diff() { return text([hunk(1, ['+一'])]) },
  }
  assert.equal(await newestChangeMarks(orphan, ['s1'], '/w/a.md', signal), null)
  assert.equal(await newestChangeMarks(sourcesOf([]), ['s1'], '/w/a.md', signal), null)
  assert.equal(await newestChangeMarks(sourcesOf([]), ['', ''], '/w/a.md', signal), null)
})

test('已取消的信号不返回标记', async () => {
  const controller = new AbortController()
  controller.abort()
  const sources = sourcesOf([
    { session: 's1', seq: 1, time: 1, turn: 1, cwd: '/w', files: ['a.md'], diff: text([hunk(1, ['+一'])]) },
  ])
  assert.equal(await newestChangeMarks(sources, ['s1'], '/w/a.md', controller.signal), null)
})

test('新建文件的轮次带 created，行号仍按新增算出来', async () => {
  const sources = sourcesOf([
    { session: 's1', seq: 1, time: 1, turn: 5, cwd: '/w', files: ['a.md'], diff: text([hunk(1, ['+一', '+二'])], false, false, true) },
  ])
  assert.deepEqual(await newestChangeMarks(sources, ['s1'], '/w/a.md', signal), {
    turn: 5,
    lines: [1, 2],
    coarse: false,
    created: true,
  })
})

test('粗比较也保留 created', async () => {
  const sources = sourcesOf([
    { session: 's1', seq: 1, time: 1, turn: 6, cwd: '/w', files: ['a.md'], diff: text([], true, false, true) },
  ])
  assert.deepEqual(await newestChangeMarks(sources, ['s1'], '/w/a.md', signal), {
    turn: 6,
    lines: [],
    coarse: true,
    created: true,
  })
})

test('文件在轮次开始前就存在时不算新建', async () => {
  const sources = sourcesOf([
    { session: 's1', seq: 1, time: 1, turn: 7, cwd: '/w', files: ['a.md'], diff: text([hunk(2, ['+二'])], false, true, true) },
  ])
  assert.equal((await newestChangeMarks(sources, ['s1'], '/w/a.md', signal))?.created, false)
})
