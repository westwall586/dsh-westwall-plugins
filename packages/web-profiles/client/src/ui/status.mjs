import { createElement as h } from 'react'
import { stateLabelKey } from '../format.mjs'

export function StatusGlyph({ kind }) {
  if (kind === 'starting' || kind === 'stopping') {
    return h('span', {
      className: `wp-spinner${kind === 'stopping' ? ' wp-spinner--muted' : ''}`,
      'aria-hidden': 'true',
    })
  }
  const tone = kind === 'running' ? 'success' : kind === 'error' ? 'error' : 'default'
  return h('span', { className: `wp-dot wp-dot--${tone}`, 'aria-hidden': 'true' })
}

export function StatusLabel({ kind, text }) {
  return h('span', { className: `wp-status wp-status--${kind}` },
    h(StatusGlyph, { kind }),
    h('span', null, text(stateLabelKey(kind))))
}
