/** Prefix Mind Elixir's stylesheet with our root so it cannot restyle the host. */
export const MINDMAP_SCOPE = '.am-mindmap'

/**
 * Split one selector list on its top-level commas.
 * @param selector - the raw selector list.
 * @returns the individual selectors, trimmed, empty entries dropped.
 */
function splitSelectors(selector: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const character of selector) {
    if (character === '(' || character === '[') depth += 1
    else if (character === ')' || character === ']') depth = Math.max(0, depth - 1)
    if (character === ',' && depth === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += character
  }
  parts.push(current)
  return parts.map(part => part.trim()).filter(part => part !== '')
}

/**
 * Prefix every selector in a stylesheet with the mind-map root.
 *
 * At-rules that contain style rules (@media, @supports, @container, @layer)
 * are processed recursively; @keyframes and @font-face stay intact because
 * they have no selectors that could match the host. Comments and strings are
 * skipped while scanning.
 * @param css - the raw Mind Elixir stylesheet.
 * @returns the scoped stylesheet.
 */
export function scopeMindmapCss(css: string): string {
  let output = ''
  let index = 0

  const isSpace = (character: string): boolean => /\s/.test(character)

  while (index < css.length) {
    while (index < css.length && isSpace(css[index]!)) {
      output += css[index]
      index += 1
    }
    if (index >= css.length) break
    if (css[index] === '}') {
      output += '}'
      index += 1
      continue
    }

    const start = index
    let parens = 0
    let quote: string | null = null
    let comment = false
    while (index < css.length) {
      const character = css[index]!
      if (comment) {
        if (character === '*' && css[index + 1] === '/') {
          comment = false
          index += 2
          continue
        }
        index += 1
        continue
      }
      if (quote !== null) {
        if (character === '\\') {
          index += 2
          continue
        }
        if (character === quote) quote = null
        index += 1
        continue
      }
      if (character === '/' && css[index + 1] === '*') {
        comment = true
        index += 2
        continue
      }
      if (character === '"' || character === "'") {
        quote = character
        index += 1
        continue
      }
      if (character === '(') {
        parens += 1
        index += 1
        continue
      }
      if (character === ')') {
        parens = Math.max(0, parens - 1)
        index += 1
        continue
      }
      if (parens === 0 && (character === '{' || character === ';' || character === '}')) break
      index += 1
    }

    const header = css.slice(start, index).trim()
    if (index >= css.length) {
      output += header
      break
    }
    if (css[index] === ';') {
      output += `${header};`
      index += 1
      continue
    }
    if (css[index] === '}') {
      output += header
      continue
    }

    const blockStart = index + 1
    let depth = 1
    let cursor = blockStart
    quote = null
    comment = false
    while (cursor < css.length && depth > 0) {
      const character = css[cursor]!
      if (comment) {
        if (character === '*' && css[cursor + 1] === '/') {
          comment = false
          cursor += 2
          continue
        }
        cursor += 1
        continue
      }
      if (quote !== null) {
        if (character === '\\') {
          cursor += 2
          continue
        }
        if (character === quote) quote = null
        cursor += 1
        continue
      }
      if (character === '/' && css[cursor + 1] === '*') {
        comment = true
        cursor += 2
        continue
      }
      if (character === '"' || character === "'") {
        quote = character
        cursor += 1
        continue
      }
      if (character === '{') depth += 1
      else if (character === '}') depth -= 1
      if (depth > 0) cursor += 1
    }
    const inner = css.slice(blockStart, cursor)
    index = depth === 0 ? cursor + 1 : cursor

    if (header.startsWith('@')) {
      const name = /^@([a-zA-Z-]+)/.exec(header)?.[1]?.toLowerCase() ?? ''
      if (name === 'media' || name === 'supports' || name === 'container' || name === 'layer') {
        output += `${header}{${scopeMindmapCss(inner)}}`
      } else {
        output += `${header}{${inner}}`
      }
      continue
    }

    const selectors = splitSelectors(header).map(selector => `${MINDMAP_SCOPE} ${selector}`)
    output += `${selectors.join(',')}{${inner}}`
  }

  return output
}
