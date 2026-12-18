import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  ConversationInput, ViewActivity, ViewMessage, ViewPart, ViewSection, ViewTurn,
} from '@botiverse/oar/observe'
import {
  effectiveOpen, groupRounds, INPUT_CLAMP_CHARS, INPUT_CLAMP_LINES, isLongInput, reasoningOpenByDefault,
  reasoningPartKey, roundExcerpt, roundStatus, lastTurnOf, turnHasAnswer, roundHasCurrentAnswer, type TranscriptRound,
} from '../client/src/rounds.ts'

function input(id: string, text: string, state: ConversationInput['state'] = 'accepted'): ViewMessage {
  return {
    kind: 'input',
    id,
    input: { id: `input-${id}`, input: text, state, attempts: [], observations: [] },
  }
}

function section(parts: readonly ViewPart[], agentPath: readonly string[] = []): ViewSection {
  return { sessionId: 'session-1', agentPath, parts }
}

function turn(id: string, parts: readonly ViewPart[] = [], outcome?: ViewTurn['outcome']): ViewTurn {
  return {
    kind: 'turn',
    id,
    sections: [section(parts)],
    ...(outcome === undefined ? {} : { outcome }),
  }
}

function activity(id: string, parts: readonly ViewPart[] = []): ViewActivity {
  return { kind: 'activity', id, sections: [section(parts)] }
}

function notice(id: string): ViewMessage {
  return { kind: 'notice', id, notice: { cause: 'exited', code: 0 } }
}

function round(messages: readonly ViewMessage[]): TranscriptRound {
  return { id: 'round-1', number: 1, messages }
}

test('groupRounds starts a round at each input and keeps later messages in order', () => {
  const messages: ViewMessage[] = [
    notice('lead-notice'),
    activity('lead-activity', [{ kind: 'text', text: 'lead' }]),
    input('i1', 'first prompt'),
    turn('t1', [{ kind: 'text', text: 'one' }], { kind: 'completed' }),
    turn('t2', [{ kind: 'text', text: 'two' }]),
    activity('a1', [{ kind: 'text', text: 'activity' }]),
    notice('n1'),
    input('i2', 'second prompt'),
    turn('t3', [{ kind: 'text', text: 'three' }], { kind: 'completed' }),
  ]
  const rounds = groupRounds(messages)
  assert.equal(rounds.length, 3)
  assert.deepEqual(rounds.map(item => item.number), [1, 2, 3])
  assert.deepEqual(rounds[0]!.messages.map(message => message.id), ['lead-notice', 'lead-activity'])
  assert.deepEqual(rounds[1]!.messages.map(message => message.id), ['i1', 't1', 't2', 'a1', 'n1'])
  assert.deepEqual(rounds[2]!.messages.map(message => message.id), ['i2', 't3'])
  assert.equal(rounds[0]!.id, 'leading:lead-notice')
  assert.equal(rounds[1]!.id, 'input:i1')
  assert.equal(new Set(rounds.map(item => item.id)).size, rounds.length)
  assert.equal(groupRounds([]).length, 0)
})

test('consecutive inputs each open a round and multiple turns stay together', () => {
  const rounds = groupRounds([
    input('a', 'one'),
    input('b', 'two'),
    turn('t1'),
    turn('t2'),
  ])
  assert.equal(rounds.length, 2)
  assert.deepEqual(rounds[0]!.messages.map(message => message.id), ['a'])
  assert.deepEqual(rounds[1]!.messages.map(message => message.id), ['b', 't1', 't2'])
})

test('roundExcerpt picks the first non-empty prompt and collapses whitespace', () => {
  assert.equal(roundExcerpt(round([
    notice('n'),
    input('i', '   \n  '),
    input('j', '  first line\n second  '),
  ])), 'first line second')
  assert.equal(roundExcerpt(round([turn('t')])), '')
})

test('roundStatus maps the last turn outcome and only the latest running round', () => {
  assert.equal(roundStatus(round([input('i', 'x'), turn('t', [], { kind: 'completed' })]), true, true), 'done')
  assert.equal(roundStatus(round([input('i', 'x'), turn('t', [], { kind: 'aborted' })]), false, false), 'canceled')
  assert.equal(roundStatus(round([
    input('i', 'x'),
    turn('t', [], { kind: 'failed', failure: 'unknown', reason: 'boom' }),
  ]), true, true), 'failed')

  const pending = round([input('i', 'x'), turn('t')])
  assert.equal(roundStatus(pending, true, true), 'running')
  assert.equal(roundStatus(pending, false, true), undefined)
  assert.equal(roundStatus(pending, true, false), undefined)

  const multi = round([turn('a', [], { kind: 'completed' }), turn('b')])
  assert.equal(roundStatus(multi, true, true), 'running')
  assert.equal(roundStatus(round([turn('a', [], { kind: 'failed', failure: 'unknown', reason: 'x' }), turn('b', [], { kind: 'completed' })]), true, false), 'done')
})

test('lastTurnOf and turnHasAnswer inspect only the current turn', () => {
  const earlier = turn('t1', [{ kind: 'text', text: 'earlier answer' }], { kind: 'completed' })
  const current = turn('t2', [{ kind: 'text', text: '   ' }, { kind: 'reasoning', content: { kind: 'text', text: 'thought' } }])
  const value = round([input('i', 'prompt'), earlier, current, activity('a', [{ kind: 'text', text: 'activity answer' }])])
  assert.equal(lastTurnOf(value), current)
  assert.equal(turnHasAnswer(current), false)
  assert.equal(turnHasAnswer(turn('t3', [{ kind: 'text', text: ' answer ' }])), true)
  assert.equal(lastTurnOf(round([input('i', 'prompt')])), undefined)
})

test('reasoning defaults open only for a running latest round without answer or outcome', () => {
  const pending = round([input('i', 'x'), turn('t')])
  assert.equal(reasoningOpenByDefault(pending, true, true), true)
  assert.equal(reasoningOpenByDefault(pending, false, true), false)
  assert.equal(reasoningOpenByDefault(pending, true, false), false)
  assert.equal(reasoningOpenByDefault(round([turn('t', [{ kind: 'text', text: 'answer' }])]), true, true), false)
  assert.equal(reasoningOpenByDefault(round([turn('t', [], { kind: 'completed' })]), true, true), false)
})

test('activity content participates in the current answer check', () => {
  const reasoningOnly = round([
    input('i', 'prompt'),
    activity('a', [{ kind: 'reasoning', content: { kind: 'text', text: 'thinking' } }]),
  ])
  assert.equal(roundHasCurrentAnswer(reasoningOnly), false)
  assert.equal(reasoningOpenByDefault(reasoningOnly, true, true), true)

  const answerThenTurn = round([
    input('i', 'prompt'),
    activity('a', [{ kind: 'text', text: 'answer outside a turn' }]),
    turn('t'),
  ])
  assert.equal(roundHasCurrentAnswer(answerThenTurn), true)
  assert.equal(reasoningOpenByDefault(answerThenTurn, true, true), false)
})

test('a multi-turn round opens reasoning for its open turn despite an earlier outcome', () => {
  const running = round([
    input('i', 'retry this'),
    turn('t1', [{ kind: 'text', text: 'earlier answer' }], { kind: 'failed', failure: 'unknown', reason: 'boom' }),
    turn('t2'),
  ])
  assert.equal(roundStatus(running, true, true), 'running')
  assert.equal(reasoningOpenByDefault(running, true, true), true)

  const answered = round([
    input('i', 'retry this'),
    turn('t1', [], { kind: 'failed', failure: 'unknown', reason: 'boom' }),
    turn('t2', [{ kind: 'text', text: 'answer now' }]),
  ])
  assert.equal(reasoningOpenByDefault(answered, true, true), false)
})

test('manual overrides win over changing round and reasoning defaults', () => {
  const overrides = { manual: false }
  assert.equal(effectiveOpen(true, 'unset', overrides), true)
  assert.equal(effectiveOpen(false, 'unset', overrides), false)
  assert.equal(effectiveOpen(true, 'manual', overrides), false)
  assert.equal(effectiveOpen(false, 'manual', { manual: true }), true)

  const key = reasoningPartKey('input:i1', 1, 0, 2)
  assert.equal(key, reasoningPartKey('input:i1', 1, 0, 2))
  assert.notEqual(key, reasoningPartKey('input:i1', 2, 0, 2))
  assert.equal(effectiveOpen(true, key, { [key]: false }), false)
})

test('isLongInput uses a line or character threshold', () => {
  assert.equal(isLongInput('short prompt'), false)
  assert.equal(isLongInput('a'.repeat(INPUT_CLAMP_CHARS)), false)
  assert.equal(isLongInput('a'.repeat(INPUT_CLAMP_CHARS + 1)), true)
  assert.equal(isLongInput(Array.from({ length: INPUT_CLAMP_LINES }, () => 'line').join('\n')), false)
  assert.equal(isLongInput(Array.from({ length: INPUT_CLAMP_LINES + 1 }, () => 'line').join('\n')), true)
})
