/** Find's store and side effects, deliberately outside React so typing never re-renders the article. */
import { applyHighlights, contentRoots, rangeForMatch, revealRange, scanRuns } from './dom.ts'
import {
  buildBlocks,
  countText,
  reanchorMatch,
  searchBlocks,
  stepMatch,
  type FindBlock,
  type FindMatch,
} from './model.ts'

export interface FindSnapshot {
  open: boolean
  query: string
  caseSensitive: boolean
  /** '3/17', or '0/0' when nothing matches. */
  count: string
  /** No matches for the current query. */
  empty: boolean
  /** 0-based, -1 when empty. */
  current: number
  total: number
  /** Bumped by every open, so Cmd/Ctrl+F refocuses the input while it is already open. */
  focusSeq: number
}

export interface FindController {
  subscribe(listener: () => void): () => void
  getSnapshot(): FindSnapshot
  open(): void
  close(): void
  setQuery(value: string): void
  toggleCase(): void
  step(delta: 1 | -1): void
  /** Rebuild the index from the current DOM, keep the query, reanchor the current match. */
  rescan(): void
  /** True when the bar owns the keyboard focus. */
  ownsTarget(target: EventTarget | null): boolean
}

export interface FindOptions {
  root(): HTMLElement | null
  scrollport(): HTMLElement | null
  /** The sticky chrome the match must clear when scrolled into view. */
  topInset: number
}

const QUERY_DEBOUNCE_MS = 120
const MUTATION_DEBOUNCE_MS = 80

type ScanTrigger = 'open' | 'query' | 'case' | 'mutation' | 'nav' | 'rescan'

function sameSnapshot(a: FindSnapshot, b: FindSnapshot): boolean {
  return a.open === b.open
    && a.query === b.query
    && a.caseSensitive === b.caseSensitive
    && a.count === b.count
    && a.empty === b.empty
    && a.current === b.current
    && a.total === b.total
    && a.focusSeq === b.focusSeq
}

function sameMatch(a: FindMatch | null, b: FindMatch | null): boolean {
  if (a === null || b === null) return a === b
  return a.blockKey === b.blockKey && a.start === b.start && a.end === b.end
}

export function createFindController(options: FindOptions): FindController {
  const listeners = new Set<() => void>()
  let open = false
  let query = ''
  let caseSensitive = false
  let blocks: readonly FindBlock<Text>[] = []
  let matches: readonly FindMatch[] = []
  let current = -1
  let focusSeq = 0
  let snapshot: FindSnapshot = {
    open: false,
    query: '',
    caseSensitive: false,
    count: '0/0',
    empty: true,
    current: -1,
    total: 0,
    focusSeq: 0,
  }
  let queryTimer: ReturnType<typeof setTimeout> | undefined
  let rescanTimer: ReturnType<typeof setTimeout> | undefined
  let observers: MutationObserver[] = []
  let observed: HTMLElement[] = []
  let clearHighlights: (() => void) | null = null

  function publish(): void {
    const next: FindSnapshot = {
      open,
      query,
      caseSensitive,
      count: countText(current, matches.length),
      empty: matches.length === 0,
      current,
      total: matches.length,
      focusSeq,
    }
    if (sameSnapshot(next, snapshot)) return
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  function paint(): void {
    clearHighlights?.()
    clearHighlights = null
    const root = options.root()
    if (root === null) return
    clearHighlights = applyHighlights(matches, blocks, current, root)
  }

  function reveal(): void {
    const match = current >= 0 ? matches[current] : undefined
    if (match === undefined) return
    const block = blocks[match.block]
    const port = options.scrollport()
    if (block === undefined || port === null) return
    const range = rangeForMatch(block, match)
    if (range === null) return
    revealRange(port, range, options.topInset)
  }

  function cancelQuery(): void {
    if (queryTimer === undefined) return
    clearTimeout(queryTimer)
    queryTimer = undefined
  }

  function cancelRescan(): void {
    if (rescanTimer === undefined) return
    clearTimeout(rescanTimer)
    rescanTimer = undefined
  }

  function syncObservers(): void {
    if (!open) return
    const root = options.root()
    const next = root === null ? [] : contentRoots(root)
    if (next.length === observed.length && next.every((scope, index) => scope === observed[index])) return
    for (const observer of observers) observer.disconnect()
    observers = []
    observed = next
    for (const scope of next) {
      // No revision-keyed block memo: a memo would still need this walk to see
      // DOM-level changes (KaTeX swap, image load, streaming), and the debounce
      // is what coalesces them.
      const observer = new MutationObserver(() => scheduleRescan())
      observer.observe(scope, { subtree: true, characterData: true, childList: true })
      observers.push(observer)
    }
  }

  function scheduleRescan(): void {
    if (!open) return
    cancelRescan()
    rescanTimer = setTimeout(() => {
      rescanTimer = undefined
      scan('mutation')
    }, MUTATION_DEBOUNCE_MS)
  }

  function scan(trigger: ScanTrigger): void {
    if (!open) return
    const previous = current >= 0 ? matches[current] ?? null : null
    const root = options.root()
    blocks = root === null ? [] : buildBlocks(scanRuns(root))
    matches = searchBlocks(blocks, query, caseSensitive)
    current = reanchorMatch(previous, matches)
    const next = current >= 0 ? matches[current] ?? null : null
    paint()
    // Typing repaints but must not move the pane; navigation and a lost current
    // match are the two times the reader expects the view to follow.
    if (trigger === 'nav' || !sameMatch(previous, next)) reveal()
    syncObservers()
    publish()
  }

  function openFind(): void {
    // A repeated Cmd/Ctrl+F refocuses the input instead of doing nothing.
    focusSeq += 1
    if (open) {
      publish()
      return
    }
    open = true
    publish()
    scan('open')
  }

  function close(): void {
    open = false
    cancelQuery()
    cancelRescan()
    for (const observer of observers) observer.disconnect()
    observers = []
    observed = []
    clearHighlights?.()
    clearHighlights = null
    blocks = []
    matches = []
    current = -1
    publish()
  }

  function setQuery(value: string): void {
    query = value
    publish()
    cancelQuery()
    queryTimer = setTimeout(() => {
      queryTimer = undefined
      scan('query')
    }, QUERY_DEBOUNCE_MS)
  }

  function toggleCase(): void {
    caseSensitive = !caseSensitive
    cancelQuery()
    publish()
    scan('case')
  }

  function step(delta: 1 | -1): void {
    if (matches.length === 0) return
    current = stepMatch(current, matches.length, delta)
    paint()
    reveal()
    publish()
  }

  function rescan(): void {
    if (!open) return
    cancelRescan()
    scan('rescan')
  }

  function ownsTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Node)) return false
    const element = target instanceof Element ? target : target.parentElement
    return element !== null && element.closest('.am-find-bar') !== null
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function getSnapshot(): FindSnapshot {
    return snapshot
  }

  return { subscribe, getSnapshot, open: openFind, close, setQuery, toggleCase, step, rescan, ownsTarget }
}
