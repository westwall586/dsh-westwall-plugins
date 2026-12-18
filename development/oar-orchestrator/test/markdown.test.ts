import test from 'node:test'
import assert from 'node:assert/strict'
import { markdownToHtml } from '../client/src/markdown.ts'

test('renders headings, lists, bold, and inline code', () => {
  const html = markdownToHtml('## Title\n\n- **bold**\n- `code`\n')
  assert.match(html, /<h2>Title<\/h2>/)
  assert.match(html, /<ul>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /<code>code<\/code>/)
})

test('raw HTML is escaped rather than rendered as markup', () => {
  const html = markdownToHtml('<b>raw</b>\n\n<script>alert(1)</script>')
  assert.equal(html.includes('<b>'), false)
  assert.equal(html.includes('<script>'), false)
  assert.equal(html.includes('&lt;b&gt;'), true)
  assert.equal(html.includes('&lt;script&gt;'), true)
})

test('javascript and data links do not become anchors', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'ftp://example.com/file']) {
    const html = markdownToHtml(`[link](${url})`)
    assert.equal(/<a\b/i.test(html), false, `${url} must not become an anchor`)
  }
})

test('safe links carry target and rel', () => {
  for (const url of ['http://example.com/a', 'https://example.com/b', 'mailto:dev@example.com']) {
    const html = markdownToHtml(`[link](${url})`)
    assert.equal(html.includes(`href="${url}"`), true, url)
    assert.equal(html.includes('target="_blank"'), true, url)
    assert.equal(html.includes('rel="noopener noreferrer"'), true, url)
  }
})

test('linkifies bare URLs and renders plain paragraphs', () => {
  const linked = markdownToHtml('Open https://example.com/docs now')
  assert.equal(linked.includes('href="https://example.com/docs"'), true)
  assert.equal(linked.includes('target="_blank"'), true)
  assert.equal(markdownToHtml('hello world'), '<p>hello world</p>\n')
  assert.equal(markdownToHtml('first\n\nsecond'), '<p>first</p>\n<p>second</p>\n')
})

test('image syntax never becomes an img element', () => {
  const html = markdownToHtml('![tracking](https://example.com/pixel.png)\n\n![bad](javascript:alert(1))')
  assert.equal(html.includes('<img'), false)
  assert.equal(html.includes('src='), false)
  assert.equal(html.includes('tracking'), true)
})
