/**
 * Copy text with the async clipboard, falling back to the selection-based
 * `execCommand('copy')` path for environments where the Clipboard API is
 * unavailable or denied.
 */
export async function copyText(text, env = globalThis) {
  const value = String(text ?? '')
  const navigator = env?.navigator
  if (navigator?.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // A denied async clipboard can still succeed through the legacy path below.
    }
  }

  const doc = env?.document
  if (!doc || typeof doc.createElement !== 'function' || typeof doc.execCommand !== 'function') return false

  const area = doc.createElement('textarea')
  area.value = value
  area.setAttribute('readonly', '')
  area.setAttribute('aria-hidden', 'true')
  if (area.style) {
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.left = '0'
    area.style.width = '1px'
    area.style.height = '1px'
    area.style.padding = '0'
    area.style.border = '0'
    area.style.outline = '0'
    area.style.opacity = '0'
    area.style.pointerEvents = 'none'
  }

  const host = doc.body || doc.documentElement
  if (!host || typeof host.appendChild !== 'function') return false
  const previous = doc.activeElement
  let copied = false
  try {
    host.appendChild(area)
    if (typeof area.focus === 'function') area.focus()
    if (typeof area.select === 'function') area.select()
    copied = doc.execCommand('copy') === true
  } catch {
    copied = false
  } finally {
    try {
      if (typeof area.remove === 'function') area.remove()
      else if (typeof host.removeChild === 'function') host.removeChild(area)
    } catch {
      // The temporary selection node is already gone.
    }
    if (previous && typeof previous.focus === 'function') {
      try { previous.focus() } catch { /* the previous control may have unmounted */ }
    }
  }
  return copied
}
