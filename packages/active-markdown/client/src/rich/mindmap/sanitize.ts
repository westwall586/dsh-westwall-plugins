/** Make document-supplied HTML safe before Mind Elixir inserts it into a node. */
import type { MindmapData, MindmapNode } from './types.ts'

export interface HtmlParser {
  parseFromString(input: string, type: 'text/html'): Document
}

const ALLOWED_TAGS = new Set([
  'a', 'b', 'blockquote', 'br', 'code', 'del', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'i', 'img', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 's', 'span', 'strong', 'sub', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
])

const DROP_TAGS = new Set([
  'audio', 'base', 'button', 'canvas', 'embed', 'form', 'iframe', 'input', 'link', 'math', 'meta',
  'noscript', 'object', 'option', 'script', 'select', 'source', 'style', 'svg', 'template',
  'textarea', 'track', 'video',
])

type AttributeRole = 'url' | 'plain' | 'alt' | 'title' | null

function attributeRole(tag: string, name: string): AttributeRole {
  if (name === 'title') return 'title'
  if (name === 'alt' && tag === 'img') return 'alt'
  if (name === 'href' && tag === 'a') return 'url'
  if (name === 'src' && tag === 'img') return 'url'
  if ((tag === 'td' || tag === 'th') && (name === 'align' || name === 'colspan' || name === 'rowspan')) return 'plain'
  if (tag === 'ol' && name === 'start') return 'plain'
  return null
}

/**
 * Keep only ordinary links and images; script-capable schemes are never returned.
 * @param value - the raw attribute value.
 * @returns the trimmed URL, or null when the scheme is not allowed.
 */
export function safeMindmapUrl(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  const compact = trimmed.replace(/[\s\u0000-\u001f\u007f]+/g, '')
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact)
  if (scheme === null) return trimmed
  const name = scheme[1]!.toLowerCase()
  return name === 'http' || name === 'https' || name === 'mailto' ? trimmed : null
}

function sanitizeAttributes(element: Element, tag: string): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase()
    const role = attributeRole(tag, name)
    if (role === null) {
      element.removeAttribute(attribute.name)
      continue
    }
    if (role !== 'url') continue
    const safe = safeMindmapUrl(attribute.value)
    if (safe === null) element.removeAttribute(attribute.name)
    else if (safe !== attribute.value) element.setAttribute(attribute.name, safe)
  }
}

function sanitizeChildren(parent: Element): void {
  for (const child of Array.from(parent.children)) {
    const tag = child.localName.toLowerCase()
    if (DROP_TAGS.has(tag)) {
      child.remove()
      continue
    }
    if (!ALLOWED_TAGS.has(tag)) {
      sanitizeChildren(child)
      while (child.firstChild !== null) parent.insertBefore(child.firstChild, child)
      child.remove()
      continue
    }
    sanitizeAttributes(child, tag)
    sanitizeChildren(child)
  }
}

/**
 * Sanitize one node's HTML with a strict allowlist: no scripts, event
 * handlers, styles, ids, forms, or unsafe URL schemes survive.
 * @param html - document-supplied HTML.
 * @param parser - a DOM parser; the browser passes `DOMParser`, tests linkedom.
 * @returns the sanitized HTML fragment.
 */
export function sanitizeMindmapHtml(html: string, parser: HtmlParser): string {
  if (html.trim() === '') return ''
  const document = parser.parseFromString(html, 'text/html')
  const body = document.body
  if (body === null) return ''
  sanitizeChildren(body)
  return body.innerHTML
}

/**
 * Sanitize every HTML-bearing node in an imported Mind Elixir tree, dropping
 * nodes whose content was entirely unsafe.
 * @param data - the tree from the Markdown importer.
 * @param parser - a DOM parser for the HTML fragments.
 * @returns the same tree, sanitized in place.
 */
export function sanitizeMindmapData<D extends MindmapData>(data: D, parser: HtmlParser): D {
  const visit = (node: MindmapNode): boolean => {
    if (typeof node.dangerouslySetInnerHTML === 'string') {
      const cleaned = sanitizeMindmapHtml(node.dangerouslySetInnerHTML, parser)
      if (cleaned === '') delete node.dangerouslySetInnerHTML
      else node.dangerouslySetInnerHTML = cleaned
    }
    const hyperLink = (node as { hyperLink?: unknown }).hyperLink
    if (typeof hyperLink === 'string') {
      const safe = safeMindmapUrl(hyperLink)
      if (safe === null) delete (node as { hyperLink?: unknown }).hyperLink
      else (node as { hyperLink?: string }).hyperLink = safe
    }
    if (Array.isArray(node.children)) {
      node.children = node.children.filter(child => visit(child))
    }
    const hasTopic = typeof node.topic === 'string' && node.topic !== ''
    const hasHtml = typeof node.dangerouslySetInnerHTML === 'string' && node.dangerouslySetInnerHTML !== ''
    return hasTopic || hasHtml || (Array.isArray(node.children) && node.children.length > 0)
  }
  if (data.nodeData !== undefined) visit(data.nodeData)
  return data
}
