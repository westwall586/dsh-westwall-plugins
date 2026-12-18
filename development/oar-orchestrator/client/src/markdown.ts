/** Safe Markdown rendering for assistant replies in the viewer. */
import MarkdownIt from 'markdown-it'

const md = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: false,
})

md.validateLink = (url: string): boolean => /^(?:https?|mailto):/i.test(url.trim())
md.disable('image')

const renderLinkOpen = md.renderer.rules.link_open
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  if (token !== undefined) {
    token.attrSet('target', '_blank')
    token.attrSet('rel', 'noopener noreferrer')
  }
  return renderLinkOpen === undefined
    ? self.renderToken(tokens, idx, options)
    : renderLinkOpen(tokens, idx, options, env, self)
}

export function markdownToHtml(source: string): string {
  return md.render(source)
}
