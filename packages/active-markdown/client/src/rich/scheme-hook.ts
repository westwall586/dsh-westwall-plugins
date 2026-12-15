/** Subscribe React views to the host's light/dark scheme. */
import { useSyncExternalStore } from 'react'
import { readColorScheme, type ColorScheme } from './scheme.ts'

let current = ''
const listeners = new Set<() => void>()
let observer: MutationObserver | undefined
let media: MediaQueryList | undefined

function refresh(): void {
  const next = readColorScheme()
  if (next === current) return
  current = next
  for (const listener of listeners) listener()
}

function snapshot(): ColorScheme {
  if (current === '') current = readColorScheme()
  return current as ColorScheme
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (observer === undefined && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(refresh)
    for (const target of [document.body, document.documentElement]) {
      if (target === null) continue
      observer.observe(target, { attributes: true, attributeFilter: ['class', 'style', 'data-ds-dark-theme', 'data-theme'] })
    }
  }
  if (media === undefined && typeof matchMedia !== 'undefined') {
    media = matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', refresh)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    observer?.disconnect()
    observer = undefined
    media?.removeEventListener('change', refresh)
    media = undefined
  }
}

/** The host scheme, re-read when the body attribute or system preference changes. */
export function useColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribe, snapshot, () => 'light')
}
