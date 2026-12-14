import test from 'node:test'
import assert from 'node:assert/strict'

import type { Annotation } from '../client/src/annotate/model.ts'
import {
  innermostAnnotation,
  overlappingAnnotation,
  sharedLength,
  spansOverlap,
  type AnnotationSpan,
  type Span,
} from '../client/src/annotate/overlap.ts'

function annotation(seq: number, quote: string): Annotation {
  return {
    id: `a${seq}`,
    seq,
    kind: 'text',
    body: '意见',
    quote,
    prefix: '',
    suffix: '',
    startOffset: 0,
    blockStartId: 'p1',
    blockEndId: 'p1',
    blockSignature: '',
    section: '',
    lineStart: 1,
    lineEnd: 1,
    createdAt: '2026-12-14T00:00:00.000Z',
  }
}

function entry(seq: number, start: number, end: number): AnnotationSpan {
  return { annotation: annotation(seq, 'x'.repeat(end - start)), span: { start, end } }
}

test('spans only overlap when they share at least one character', () => {
  assert.equal(spansOverlap({ start: 0, end: 4 }, { start: 3, end: 8 }), true)
  assert.equal(spansOverlap({ start: 0, end: 4 }, { start: 4, end: 8 }), false)
  assert.equal(spansOverlap({ start: 2, end: 4 }, { start: 0, end: 8 }), true)
  assert.equal(spansOverlap({ start: 0, end: 8 }, { start: 0, end: 8 }), true)
})

test('sharedLength counts the intersection only', () => {
  const selection: Span = { start: 2, end: 6 }
  assert.equal(sharedLength({ start: 0, end: 4 }, selection), 2)
  assert.equal(sharedLength({ start: 4, end: 10 }, selection), 2)
  assert.equal(sharedLength({ start: 6, end: 10 }, selection), 0)
})

test('a selection inside one annotation lands on that annotation', () => {
  const entries = [entry(1, 0, 10), entry(2, 20, 30)]
  assert.equal(overlappingAnnotation(entries, { start: 4, end: 6 })?.seq, 1)
  assert.equal(overlappingAnnotation(entries, { start: 12, end: 18 }), undefined)
})

test('the annotation sharing the most text wins a partial overlap', () => {
  const entries = [entry(1, 0, 6), entry(2, 5, 20)]
  assert.equal(overlappingAnnotation(entries, { start: 0, end: 8 })?.seq, 1)
  assert.equal(overlappingAnnotation(entries, { start: 4, end: 18 })?.seq, 2)
})

test('an equal share goes to the shorter span, then to the newer number', () => {
  const entries = [entry(1, 0, 20), entry(2, 0, 12)]
  assert.equal(overlappingAnnotation(entries, { start: 0, end: 12 })?.seq, 2)
  const twins = [entry(1, 0, 12), entry(3, 0, 12)]
  assert.equal(overlappingAnnotation(twins, { start: 2, end: 8 })?.seq, 3)
})

test('a point hit takes the innermost annotation', () => {
  assert.equal(innermostAnnotation([entry(1, 0, 20), entry(2, 4, 8)])?.seq, 2)
  assert.equal(innermostAnnotation([entry(1, 0, 8), entry(2, 0, 8)])?.seq, 2)
  assert.equal(innermostAnnotation([]), undefined)
})
