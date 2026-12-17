import { useEffect, useRef } from 'react'

const FOCUSABLE = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function focusableWithin(container) {
  if (!container) return []
  return Array.from(container.querySelectorAll(FOCUSABLE)).filter((node) => {
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return false
    return node.tabIndex >= 0
  })
}

/**
 * Modal/drawer keyboard contract: focus moves inside on open, Tab stays inside,
 * Escape calls the latest close handler, and focus returns to the opener.
 */
export function useDialogFocus({ containerRef, initialFocusRef, returnTo, onEscape }) {
  const escapeRef = useRef(onEscape)
  escapeRef.current = onEscape

  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined
    const previous = document.activeElement

    const initial = initialFocusRef?.current
      || container.querySelector('[data-autofocus]')
      || focusableWithin(container)[0]
      || container
    if (initial && typeof initial.focus === 'function') initial.focus({ preventScroll: true })

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        escapeRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const nodes = focusableWithin(container)
      if (nodes.length === 0) {
        event.preventDefault()
        container.focus()
        return
      }
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      const current = document.activeElement
      if (event.shiftKey) {
        if (current === first || !container.contains(current)) {
          event.preventDefault()
          last.focus()
        }
      } else if (current === last || !container.contains(current)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      const target = returnTo && returnTo.isConnected ? returnTo : previous
      if (target && target.isConnected && typeof target.focus === 'function') {
        target.focus({ preventScroll: true })
      }
    }
    // The dialog's mount/unmount defines its focus lifetime.
  }, [])
}
