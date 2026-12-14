/**
 * 选区与已有批注的重叠判定。一条批注就是原文里的一段连续区间，点高亮或
 * 右键只能落到唯一一条上，所以新选区不允许与已有的重叠：落在谁身上就编辑谁。
 *
 * 旧草稿、以及文档改过之后重新定位出来的区间，仍可能重叠。这类数据不改写，
 * 只在这里给一个确定的挑选顺序，保证同一个点永远打开同一条。
 */
import type { Annotation } from './model.ts'

export interface Span {
  start: number
  end: number
}

export interface AnnotationSpan {
  annotation: Annotation
  span: Span
}

export function spansOverlap(left: Span, right: Span): boolean {
  return left.start < right.end && right.start < left.end
}

/** How much text two spans share; 0 when they only touch. */
export function sharedLength(left: Span, right: Span): number {
  return Math.max(0, Math.min(left.end, right.end) - Math.max(left.start, right.start))
}

/**
 * Pick the annotation a new selection lands on: the most shared text wins, then
 * the shorter span, then the newer number. The rule is total, so two annotations
 * that drifted into each other still resolve to one.
 * @param entries - every locatable text annotation with its current span.
 * @param selection - the span the reader just selected.
 * @returns the annotation to edit, or undefined for a free selection.
 */
export function overlappingAnnotation(
  entries: readonly AnnotationSpan[],
  selection: Span,
): Annotation | undefined {
  let best: AnnotationSpan | undefined
  let bestShared = 0
  for (const entry of entries) {
    const shared = sharedLength(entry.span, selection)
    if (shared === 0) continue
    if (best === undefined || shared > bestShared) {
      best = entry
      bestShared = shared
      continue
    }
    if (shared < bestShared) continue
    if (narrower(entry, best)) best = entry
  }
  return best?.annotation
}

/**
 * Pick the annotation under a point: no shared length to compare, so the
 * shortest annotated span wins and the newer number breaks a tie.
 * @param entries - the annotations whose painted range covers the point.
 * @returns the innermost annotation, or undefined when nothing was hit.
 */
export function innermostAnnotation(entries: readonly AnnotationSpan[]): Annotation | undefined {
  let best: AnnotationSpan | undefined
  for (const entry of entries) {
    if (best === undefined || narrower(entry, best)) best = entry
  }
  return best?.annotation
}

/** Shorter span first; an equal one goes to the higher seq, i.e. the newer annotation. */
function narrower(candidate: AnnotationSpan, current: AnnotationSpan): boolean {
  const candidateLength = candidate.span.end - candidate.span.start
  const currentLength = current.span.end - current.span.start
  if (candidateLength !== currentLength) return candidateLength < currentLength
  return candidate.annotation.seq > current.annotation.seq
}
