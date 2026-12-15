import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

import { colorSchemeOf } from '../client/src/rich/scheme.ts'
import { scopeMindmapCss } from '../client/src/rich/mindmap/css.ts'
import { mindmapTheme } from '../client/src/rich/mindmap/theme.ts'
import { safeMindmapUrl, sanitizeMindmapData, sanitizeMindmapHtml } from '../client/src/rich/mindmap/sanitize.ts'
import { parseHTML } from 'linkedom'

const PARSER = { parseFromString: (html: string) => parseHTML(`<!doctype html><html><body>${html}</body></html>`).document }

test('浅色与深色方案都由宿主属性/系统偏好得出', () => {
  assert.equal(colorSchemeOf({ darkTheme: false, prefersDark: false }), 'light')
  assert.equal(colorSchemeOf({ darkTheme: true, prefersDark: false }), 'dark')
  assert.equal(colorSchemeOf({ darkTheme: false, prefersDark: true }), 'dark')
})

test('主题只用解析后的颜色，分支色收在链接与中性色两种以内', () => {
  const palette = {
    labelPrimary: '#111111',
    labelSecondary: '#666666',
    bgLayer1: '#fafafa',
    bgLayer2: '#ffffff',
    bgLayer3: '#eeeeee',
    borderL2: '#cccccc',
    link: '#0055ff',
    brandPrimary: '#222222',
  }
  for (const scheme of ['light', 'dark'] as const) {
    const theme = mindmapTheme(palette, scheme)
    assert.equal(theme.type, scheme)
    assert.ok(theme.palette.length >= 1 && theme.palette.length <= 2, `${scheme} 分支色数量受控`)
    assert.deepEqual(theme.palette, ['#0055ff', '#666666'])
    for (const value of Object.values(theme.cssVar ?? {})) {
      assert.equal(value.includes('var('), false, `CSS 变量必须解析成具体值：${value}`)
      assert.equal(value.includes('--dsw-'), false, `不能把宿主 token 名交给引擎：${value}`)
    }
    assert.equal(theme.cssVar?.['--bgcolor'], '#fafafa')
    assert.equal(theme.cssVar?.['--root-border-color'], '#222222')
    assert.equal(theme.cssVar?.['--main-color'], '#111111')
    assert.equal(theme.cssVar?.['--main-bgcolor'], '#ffffff')
    assert.equal(theme.cssVar?.['--panel-border-color'], '#cccccc')
  }
})

test('宿主 token 缺失时仍给出具体的中性回退色', () => {
  for (const scheme of ['light', 'dark'] as const) {
    const theme = mindmapTheme({}, scheme)
    assert.ok(theme.palette.every(color => /^#[0-9a-f]{6}$/i.test(color)), `${scheme} 回退色是十六进制`)
    assert.ok(Object.values(theme.cssVar ?? {}).every(value => !value.includes('var(')))
  }
})

test('引擎样式表只在 .am-mindmap 根下生效，@media 递归处理且 @keyframes 原样保留', () => {
  const css = [
    '.map-container{color:red}',
    '.me-tpc,.me-root .me-tpc{color:blue}',
    '@media (hover:hover){.me-epd:hover{opacity:.8}}',
    '@keyframes menu-in{0%{opacity:0}to{opacity:1}}',
  ].join('')
  const scoped = scopeMindmapCss(css)
  assert.match(scoped, /\.am-mindmap \.map-container\{color:red\}/)
  assert.match(scoped, /\.am-mindmap \.me-tpc,\.am-mindmap \.me-root \.me-tpc\{color:blue\}/)
  assert.match(scoped, /@media \(hover:hover\)\{\.am-mindmap \.me-epd:hover\{opacity:\.8\}\}/)
  assert.match(scoped, /@keyframes menu-in\{0%\{opacity:0\}to\{opacity:1\}\}/)
  assert.equal(/(^|\})\s*\.map-container/.test(scoped), false, '不能留下未加前缀的规则')
})

test('Mind Elixir 真实样式表同样被前缀，且包内不再有 markmap 的样式', () => {
  const engineCss = readFileSync(new URL('../node_modules/mind-elixir/dist/MindElixir.css', import.meta.url), 'utf8')
  const scoped = scopeMindmapCss(engineCss)
  assert.match(scoped, /\.am-mindmap \.map-container/)
  assert.match(scoped, /\.am-mindmap \.map-container \.me-tpc/)
  const styles = readFileSync(new URL('../client/src/styles.css', import.meta.url), 'utf8')
  assert.doesNotMatch(styles, /markmap/i)
})

test('文档 HTML 被清洗：脚本、事件、样式与危险链接都不留下，安全标签保留', () => {
  const html = [
    '<p onclick="alert(1)" style="color:red" id="clobber">Hi <strong>bold</strong>',
    '<script>alert(1)</script><a href="javascript:alert(1)">bad</a>',
    '<a href="https://example.test/a" target="_blank">ok</a>',
    '<img src="x" onerror="alert(1)" alt="pic">',
    '<iframe src="https://evil.test"></iframe></p>',
  ].join('')
  const clean = sanitizeMindmapHtml(html, PARSER)
  assert.equal(clean.includes('<script'), false)
  assert.equal(/onerror|onclick/i.test(clean), false)
  assert.equal(/style=|id=|iframe|javascript:/i.test(clean), false)
  assert.match(clean, /<strong>bold<\/strong>/)
  assert.match(clean, /<a href="https:\/\/example\.test\/a">ok<\/a>/)
  assert.match(clean, /<img src="x" alt="pic">/)
  assert.equal(safeMindmapUrl('java\nscript:alert(1)'), null)
  assert.equal(safeMindmapUrl('\u00a0javascript:alert(1)'), null)
  assert.equal(safeMindmapUrl('mailto:a@b.test'), 'mailto:a@b.test')
})

test('导入后的树里完全由危险 HTML 组成的节点被丢弃，安全节点留下', () => {
  const data = {
    nodeData: {
      id: 'root',
      topic: 'doc',
      children: [
        { id: 'script', topic: '', dangerouslySetInnerHTML: '<script>alert(1)</script>' },
        { id: 'safe', topic: '', dangerouslySetInnerHTML: '<p>ok <a href="javascript:x">bad</a></p>' },
      ],
    },
  }
  sanitizeMindmapData(data, PARSER)
  assert.deepEqual(data.nodeData.children.map(child => child.id), ['safe'])
  assert.equal(data.nodeData.children[0]!.dangerouslySetInnerHTML, '<p>ok <a>bad</a></p>')
})

test('入口不带 Mind Elixir 运行时，chunk 已生成且旧的 markmap chunk 已移除', () => {
  const root = new URL('../', import.meta.url)
  const entry = readFileSync(new URL('client.js', root), 'utf8')
  const chunk = readFileSync(new URL('client.mindmap.js', root), 'utf8')
  assert.match(entry, /client\.mindmap\.js/)
  for (const marker of ['MindElixir', 'mind-elixir', 'plaintextToMindElixir']) {
    assert.equal(entry.includes(marker), false, `入口不应包含 ${marker}`)
  }
  assert.ok(chunk.length > 1000, 'chunk 已生成')
  assert.equal(existsSync(new URL('client.markmap.js', root)), false, '旧 chunk 已删除')
})
