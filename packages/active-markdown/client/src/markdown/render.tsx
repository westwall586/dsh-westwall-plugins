/** Render the block tree as themed React elements. */
import * as React from 'react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CodeBlock, ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Inline, Block, ListItem } from '../../../src/format/model.ts'
import { componentOf, COMPONENT_BLOCKS } from '../components/registry.ts'
import type { DiffStatus, DocumentDiff } from './diff.ts'
import { ComponentFrame, type AnnotateHooks, type ComponentFrameLabels } from './component-frame.tsx'
import { CALLOUT_ICONS, calloutHeadTitle } from './callout-ui.ts'
import { resolveCallout } from '../../../src/format/callout.ts'
import { splitSourceLines, type SourceLine } from './lines.ts'
import { isRemoteSource } from '../images.ts'
import type { AnnotationLabels } from '../annotate/form.tsx'
import { MindmapView } from '../rich/mindmap.tsx'
import { MermaidView } from '../rich/mermaid.tsx'
import { MathInline, MathView } from '../rich/math.tsx'
import type { RichLabels } from '../rich/labels.ts'

/** Copy the labels this view needs. */
export interface RenderLabels {
  copy: string
  copied: string
  imageFailed: string
  imageDialog: string
  imageClose: string
  annotate: string
  edit: string
  wrap: string
  nowrap: string
  fullscreen: string
  close: string
  /** The annotation editor and drawer copy, shared by the popover and the panel drawer. */
  annotation: AnnotationLabels
  /** Localized copy for the lazily rendered diagrams. */
  rich: RichLabels
  /** One callout type's localized label. */
  calloutType: (id: string) => string
}

/** Side effects the view delegates to the body. */
export interface RenderActions {
  openLink(href: string): void
  resolveImage(src: string): Promise<string | undefined>
}

/** The block frame's annotation hooks; absent actions mean the view is read-only. */
export interface ComponentContext {
  labelOf(block: Block): string
  annotationOf(block: Block): { seq: number, body: string } | undefined
  annotate?: AnnotateHooks
}

export interface MarkdownViewProps {
  blocks: readonly Block[]
  labels: RenderLabels
  actions: RenderActions
  components: ComponentContext
  /** Present in the source view when the latest turn marked lines here. */
  diff?: DocumentDiff
}

/**
 * One mapping from the view's copy to the shell's copy, so every frame call site
 * passes the same shape instead of repeating it.
 */
function frameLabels(labels: RenderLabels): ComponentFrameLabels {
  return {
    annotate: labels.annotate,
    edit: labels.edit,
    copy: labels.copy,
    copied: labels.copied,
    wrap: labels.wrap,
    nowrap: labels.nowrap,
    fullscreen: labels.fullscreen,
    close: labels.close,
  }
}

/**
 * Render the whole document body.
 * @param props - block tree, labels, component hooks, and link/image behaviour.
 * @returns the rendered article.
 */
export function MarkdownView({ blocks, labels, actions, components, diff }: MarkdownViewProps): ReactNode {
  const doc = useRef<HTMLElement | null>(null)
  return (
    <article ref={doc} className="am-doc" data-active-markdown-doc>
      {blocks.map((block, index) => renderBlock(
        block,
        `b${index}`,
        labels,
        actions,
        components,
        true,
        diff?.statuses[index],
        diff?.lines,
      ))}
    </article>
  )
}

/**
 * Render one block, giving prose blocks the shared reading column.
 *
 * The column is a row element rather than a `max-width` on the block itself:
 * `em` on the block would resolve against the block's own font size, so a
 * heading would take a wider column than the paragraph under it. The row
 * inherits the plugin root's size, so `em` there is the body's size for every
 * block, and the boxes line up. A component is not wrapped — it carries its own
 * `data-measure` — so a `wide` one still fills the pane.
 * @param block - the block to render.
 * @param key - stable React key within the document.
 * @param labels - localized copy.
 * @param actions - link and image behaviour.
 * @param components - annotation and component hooks.
 * @param numbered - whether this block sits in a numbered reading level.
 * @param status - the block's change mark, when it changed.
 * @param changed - the line numbers this turn added or rewrote.
 * @returns the row, or the component slot.
 */
function renderBlock(
  block: Block,
  key: string,
  labels: RenderLabels,
  actions: RenderActions,
  components: ComponentContext,
  numbered: boolean,
  status?: DiffStatus,
  changed?: ReadonlySet<number>,
): ReactNode {
  const inner = renderBlockInner(block, key, labels, actions, components, numbered, status, changed)
  if (COMPONENT_BLOCKS.has(block.type)) {
    return inner === null || !numbered ? inner : componentRow(block, key, inner, status === 'updated')
  }
  // The row is the list item; the block keeps its key for inline ids and marks.
  return <div key={key} className="am-prose-row">{inner}</div>
}

function componentRow(block: Block, key: string, inner: ReactNode, marked: boolean): ReactNode {
  return (
    <div key={key} className="am-component-row">
      <span className="am-line-no" aria-hidden="true" {...lineNumberAttrs(block.sourceStartLine, marked)}>{block.sourceStartLine}</span>
      {inner}
    </div>
  )
}

/**
 * The markers one line number carries. `--am-digits` lets the stylesheet size
 * the underline to the digits alone, which `1ch` matches in a mono face.
 * @param line - the 1-based source line the number shows.
 * @param changed - whether this line number is marked.
 * @returns the attributes to spread on the number span.
 */
function lineNumberAttrs(
  line: number,
  changed: boolean | undefined,
): { 'data-change'?: '', style?: React.CSSProperties } {
  if (changed !== true) return {}
  return { 'data-change': '', style: { '--am-digits': String(line).length } as React.CSSProperties }
}

function lineAttrs(line: number, blockId: string): { 'data-line': number, 'data-block-id': string } {
  return { 'data-line': line, 'data-block-id': blockId }
}

function renderBlockInner(
  block: Block,
  key: string,
  labels: RenderLabels,
  actions: RenderActions,
  components: ComponentContext,
  numbered: boolean,
  status?: DiffStatus,
  changed?: ReadonlySet<number>,
): ReactNode {
  switch (block.type) {
    case 'heading': {
      const level = Math.min(Math.max(block.level, 1), 6)
      const Tag = `h${level}` as 'h1'
      return (
        <Tag key={key} className="am-heading" data-block-id={block.id} data-block-type="heading" data-source-line={block.sourceStartLine} data-anchor={block.anchor} data-diff={status}>
          {numbered
            ? <span className="am-line-no" aria-hidden="true" {...lineNumberAttrs(block.sourceStartLine, changed?.has(block.sourceStartLine))}>{block.sourceStartLine}</span>
            : null}
          <span className="am-h-badge" aria-hidden="true">H{level}</span>
          <span className="am-heading-text" {...lineAttrs(block.sourceStartLine, block.id)}>
            {renderInline(block.inline, key, labels, actions)}
          </span>
        </Tag>
      )
    }
    case 'paragraph': {
      const lines = splitSourceLines(block.inline, block.sourceStartLine)
      if (numbered) {
        const rows = renderLineRows(lines, key, labels, actions, block.id, changed)
        if (block.tight) return <React.Fragment key={key}>{rows}</React.Fragment>
        return (
          <p
            key={key}
            className="am-paragraph"
            data-block-id={block.id}
            data-block-type="paragraph"
            data-source-line={block.sourceStartLine}
            data-diff={status}
          >
            {rows}
          </p>
        )
      }
      if (block.tight) return <React.Fragment key={key}>{renderLineSpans(lines, key, labels, actions, block.id)}</React.Fragment>
      const single = lines.length === 1
      return (
        <p
          key={key}
          className="am-paragraph"
          data-block-id={block.id}
          data-block-type="paragraph"
          data-source-line={block.sourceStartLine}
          data-diff={status}
          {...(single ? { 'data-line': block.sourceStartLine } : {})}
        >
          {single ? renderInline(lines[0].inline, key, labels, actions) : renderLineSpans(lines, key, labels, actions, block.id)}
        </p>
      )
    }
    case 'code':
    case 'table':
    case 'mermaid':
    case 'mindmap':
    case 'math': {
      const component = componentOf(block)
      if (component === null) return null
      return (
        <ComponentFrame
          key={key}
          block={block}
          component={component}
          annotation={components.annotationOf(block)}
          diff={status}
          {...(components.annotate === undefined ? {} : { annotate: components.annotate })}
          label={components.labelOf(block)}
          labels={frameLabels(labels)}
        >
          {(context) => {
            switch (block.type) {
              case 'table': return renderTable(block, key, labels, actions, context.wrap)
              case 'code': return renderCode(block, context.wrap, labels)
              case 'mermaid': return <MermaidView code={block.content} labels={labels.rich} expanded={context.expanded} />
              case 'mindmap': return <MindmapView code={block.content} labels={labels.rich} expanded={context.expanded} onLink={actions.openLink} />
              case 'math': return <MathView tex={block.tex} labels={labels.rich} />
            }
          }}
        </ComponentFrame>
      )
    }
    case 'callout': return renderCallout(block, key, labels, actions, components, numbered, status, changed)
    case 'list': {
      const items = block.items.map((item, index) => renderItem(item, `${key}-i${index}`, labels, actions, components, numbered, changed))
      return block.ordered
        ? <ol key={key} className="am-list" start={block.start} data-block-id={block.id} data-block-type="list" data-source-line={block.sourceStartLine} data-diff={status}>{items}</ol>
        : <ul key={key} className="am-list" data-block-id={block.id} data-block-type="list" data-source-line={block.sourceStartLine} data-diff={status}>{items}</ul>
    }
    case 'quote': return (
      <blockquote key={key} className="am-quote" data-block-id={block.id} data-block-type="quote" data-source-line={block.sourceStartLine} data-diff={status}>
        {block.blocks.map((child, index) => renderBlock(child, `${key}-q${index}`, labels, actions, components, numbered, undefined, changed))}
      </blockquote>
    )
    case 'divider': return <hr key={key} className="am-divider" data-block-type="divider" data-source-line={block.sourceStartLine} {...lineAttrs(block.sourceStartLine, block.id)} data-diff={status} />
  }
}

function renderItem(
  item: ListItem,
  key: string,
  labels: RenderLabels,
  actions: RenderActions,
  components: ComponentContext,
  numbered: boolean,
  changed?: ReadonlySet<number>,
): ReactNode {
  const blocks = item.blocks.map((block, index) => renderBlock(
    block,
    `${key}-${index}`,
    labels,
    actions,
    components,
    numbered,
    undefined,
    changed,
  ))
  return (
    <li key={key} className={item.task === undefined ? 'am-item' : 'am-item am-item-task'} data-block-id={item.id} data-block-type="list-item" data-source-line={item.sourceStartLine}>
      {item.task === undefined ? blocks : (
        <React.Fragment>
          <input className="am-checkbox" type="checkbox" checked={item.task === 'done'} readOnly tabIndex={-1} aria-hidden="true" />
          <div className="am-item-body">{blocks}</div>
        </React.Fragment>
      )}
    </li>
  )
}

/** A callout keeps its semantic accent but wears the same shell head as every other component. */
function renderCallout(
  block: Extract<Block, { type: 'callout' }>,
  key: string,
  labels: RenderLabels,
  actions: RenderActions,
  components: ComponentContext,
  numbered: boolean,
  status?: DiffStatus,
  changed?: ReadonlySet<number>,
): ReactNode {
  const component = componentOf(block)
  const type = resolveCallout(block.kind)
  if (component === null || type === undefined) return null
  const typeLabel = labels.calloutType(block.kind)
  const frame = (
    <ComponentFrame
      key={key}
      block={block}
      component={component}
      annotation={components.annotationOf(block)}
      diff={status}
      {...(components.annotate === undefined ? {} : { annotate: components.annotate })}
      label={typeLabel}
      labelVisible={false}
      icon={<span dangerouslySetInnerHTML={{ __html: CALLOUT_ICONS[type.id] ?? '' }} />}
      title={calloutHeadTitle(block.title, typeLabel)}
      family={block.family}
      labels={frameLabels(labels)}
    >
      {() => block.blocks.length === 0
        ? null
        : (
          <div className="am-callout-body">
            {block.blocks.map((child, index) => renderBlock(child, `${key}-c${index}`, labels, actions, components, false, undefined, changed))}
          </div>
        )}
    </ComponentFrame>
  )
  return numbered ? componentRow(block, key, frame, status === 'updated') : frame
}

function renderTable(
  block: Extract<Block, { type: 'table' }>,
  key: string,
  labels: RenderLabels,
  actions: RenderActions,
  wrap: boolean,
): ReactNode {
  // Only the panel copy honors `wrap`; the inline copy is styled to scroll.
  return (
    <div className="am-table-wrap" data-wrap={wrap ? 'true' : undefined}>
      <table className="am-table">
        <thead><tr data-line={block.sourceStartLine}>{block.header.map((cell, index) => <th key={index} style={cell.align === undefined ? undefined : { textAlign: cell.align }}>{renderInline(cell.inline, `${key}-h${index}`, labels, actions)}</th>)}</tr></thead>
        <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex} data-line={block.sourceStartLine + 2 + rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} style={cell.align === undefined ? undefined : { textAlign: cell.align }}>{renderInline(cell.inline, `${key}-${rowIndex}-${cellIndex}`, labels, actions)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

/**
 * Render one fence body through the platform's code block, which carries the
 * syntax highlighting, scrollport, and wrapping semantics chat uses.
 */
function renderCode(block: Extract<Block, { type: 'code' }>, wrap: boolean, labels: RenderLabels): ReactNode {
  return (
    <CodeBlock
      // The frame owns the header, so the platform card only supplies the body;
      // the appended newline is what its display trim expects of a fence.
      code={`${block.content}\n`}
      lang={block.lang}
      showHeader={false}
      // The card decides the wrap flag and hides its own toolbar action; the
      // frame's header button is the only switch the reader sees.
      toolbarLabels={{ codeLabel: block.lang === '' ? 'text' : block.lang, wrapLabel: labels.wrap, unwrapLabel: labels.nowrap }}
      wrap={wrap}
      copyLabel={labels.copy}
      copiedLabel={labels.copied}
    />
  )
}

/** One numbered row per rendered source line. */
function renderLineRows(
  lines: readonly SourceLine[],
  key: string,
  labels: RenderLabels,
  actions: RenderActions,
  blockId: string,
  changed?: ReadonlySet<number>,
): ReactNode[] {
  return lines.map((line, index) => (
    <span key={`${key}-l${index}`} className="am-line-row">
      <span className="am-line-no" aria-hidden="true" {...lineNumberAttrs(line.line, changed?.has(line.line))}>{line.line}</span>
      <span className="am-line-body" {...lineAttrs(line.line, blockId)}>
        {renderInline(line.inline, `${key}-l${index}`, labels, actions)}
      </span>
    </span>
  ))
}

/** One element per rendered source line. */
function renderLineSpans(
  lines: readonly SourceLine[],
  key: string,
  labels: RenderLabels,
  actions: RenderActions,
  blockId: string,
): ReactNode[] {
  return lines.map((line, index) => (
    <span key={`${key}-l${index}`} {...lineAttrs(line.line, blockId)}>
      {renderInline(line.inline, `${key}-l${index}`, labels, actions)}
      {line.break === undefined ? null : line.break === 'hard' ? <br /> : ' '}
    </span>
  ))
}

function renderInline(inlines: readonly Inline[], key: string, labels: RenderLabels, actions: RenderActions): ReactNode[] {
  return inlines.map((inline, index) => {
    const itemKey = `${key}-${index}`
    switch (inline.kind) {
      case 'text': return <React.Fragment key={itemKey}>{inline.text}</React.Fragment>
      case 'softbreak': return <React.Fragment key={itemKey}> </React.Fragment>
      case 'hardbreak': return <br key={itemKey} />
      case 'code': return <code key={itemKey} className="am-inline-code">{inline.text}</code>
      case 'math': return <MathInline key={itemKey} tex={inline.tex} />
      case 'strong': return <strong key={itemKey}>{renderInline(inline.children, itemKey, labels, actions)}</strong>
      case 'em': return <em key={itemKey}>{renderInline(inline.children, itemKey, labels, actions)}</em>
      case 'del': return <del key={itemKey}>{renderInline(inline.children, itemKey, labels, actions)}</del>
      case 'link': return (
        <a
          key={itemKey}
          className="am-link"
          href={inline.href}
          title={inline.title}
          rel="noreferrer noopener"
          onClick={(event) => {
            event.preventDefault()
            actions.openLink(inline.href)
          }}
        >
          {renderInline(inline.children, itemKey, labels, actions)}
        </a>
      )
      case 'image': return <InlineImage key={itemKey} src={inline.src} alt={inline.alt} title={inline.title} labels={labels} actions={actions} />
    }
  })
}

interface InlineImageProps {
  src: string
  alt: string
  title?: string
  labels: RenderLabels
  actions: RenderActions
}

/** Resolve a local image only when it approaches the viewport. */
function InlineImage({ src, alt, title, labels, actions }: InlineImageProps): ReactNode {
  const remote = isRemoteSource(src)
  const [url, setUrl] = useState<string | undefined>(remote ? src : undefined)
  const [visible, setVisible] = useState(remote)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(false)
  const holder = useRef<HTMLSpanElement | null>(null)
  useEffect(() => {
    if (remote || holder.current === null) return
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(entry => entry.isIntersecting)) return
      setVisible(true)
      observer.disconnect()
    }, { rootMargin: '200px' })
    observer.observe(holder.current)
    return () => observer.disconnect()
  }, [remote])
  useEffect(() => {
    if (!visible || url !== undefined) return
    let alive = true
    void actions.resolveImage(src).then((next) => {
      if (!alive) return
      if (next === undefined) setFailed(true)
      else setUrl(next)
    })
    return () => { alive = false }
  }, [visible, url, src, actions])
  if (failed) return <span className="am-image-failed">{alt === '' ? labels.imageFailed : alt}</span>
  const open = (image: HTMLImageElement): void => {
    image.focus()
    setZoom(true)
  }
  return (
    <span ref={holder} className="am-image">
      {url === undefined
        ? <span className="am-image-pending">{alt}</span>
        : (
          <React.Fragment>
            <img
              src={url}
              alt={alt}
              title={title}
              loading="lazy"
              role="button"
              tabIndex={0}
              aria-label={alt === '' ? labels.imageDialog : undefined}
              onClick={event => open(event.currentTarget)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                open(event.currentTarget)
              }}
              onError={() => setFailed(true)}
            />
            {zoom
              ? (
                <ImageLightbox
                  src={url}
                  alt={alt}
                  labels={{ dialog: labels.imageDialog, close: labels.imageClose }}
                  onClose={() => setZoom(false)}
                />
              )
              : null}
          </React.Fragment>
        )}
    </span>
  )
}
