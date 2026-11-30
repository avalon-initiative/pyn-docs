import path from 'node:path'
import type { MarkdownRenderer } from 'vitepress'
import { BRAND } from './brand'
import { fillUrl, type Product } from './products'

type Token = ReturnType<MarkdownRenderer['parse']>[number]
type Env = { relativePath?: string }

const ISSUE = /(^|[^\w&/.#-])#(\d+)\b/g
const SCHEME = /^[a-z][a-z\d+.-]*:/i
const TAG = /^<\/?([A-Za-z][\w-]*)/
// Inline HTML a CommonMark renderer would pass through; anything else (`<path>` outside a code span) is text,
// since Vue would read it as an unclosed component.
const HTML_TAGS = new Set(
  ('a abbr b bdi bdo br cite code data del details dfn div em i img ins kbd mark p picture pre q rp rt ruby ' +
    's samp small source span strong sub summary sup table tbody td tfoot th thead time tr u var video wbr')
    .split(' '),
)

type TokenCtor = new (type: string, tag: string, nesting: number) => Token

function isUnknownTag(html: string) {
  const tag = TAG.exec(html)?.[1]
  return !!tag && !HTML_TAGS.has(tag.toLowerCase())
}

// Splits a text token so each bare `#123` becomes a link to the source repository's issue.
function issueTokens(text: string, product: Product, Ctor: TokenCtor): Token[] | null {
  const out: Token[] = []
  const add = (type: string, tag: string, nesting: number, content = '') => {
    const t = new Ctor(type, tag, nesting)
    t.content = content
    out.push(t)
    return t
  }
  let last = 0
  for (const m of text.matchAll(ISSUE)) {
    const at = m.index + m[1].length
    if (at > last) add('text', '', 0, text.slice(last, at))
    add('link_open', 'a', 1).attrSet('href', fillUrl(product.issueUrl, { web: product.web, n: m[2] }))
    add('text', '', 0, `#${m[2]}`)
    add('link_close', 'a', -1)
    last = at + m[2].length + 1
  }
  if (!out.length) return null
  if (last < text.length) add('text', '', 0, text.slice(last))
  return out
}

// Relative links are resolved against the product's docs/ in the source repository: a link that leaves
// docs/ or targets a page that is not published goes to the file on the source branch.
function rewriteHref(href: string, page: string, product: Product): string {
  if (!href || href.startsWith('#') || href.startsWith('/') || SCHEME.test(href)) return href
  const [file, hash = ''] = href.split(/(?=#)/)
  if (!file) return href
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(page), decodeURI(file)))
  const blob = (p: string) => fillUrl(product.fileUrl, { web: product.web, ref: product.ref, path: p }) + hash
  if (target.startsWith('..')) {
    const repoPath = path.posix.normalize(path.posix.join(product.docs, target))
    return repoPath.startsWith('..') ? href : blob(repoPath)
  }
  if (product.skipped.includes(target)) return blob(path.posix.join(product.docs, target))
  // prepare-content serves a folder's README.md as its index.md.
  if (path.posix.basename(target) === 'README.md') return file.replace(/README\.md$/, 'index.md') + hash
  return href
}

type BlockRule = { name: string; fn: (...args: never[]) => boolean }

// Sources are written for CommonMark renderers, where a tag at a line start (`<path>` wrapped from a code
// span) cannot interrupt a paragraph; VitePress's component rule lets it, so take paragraph out of its alt.
function commonMarkHtmlBlocks(md: MarkdownRenderer) {
  const rules = (md.block.ruler as unknown as { __rules__: BlockRule[] }).__rules__
  const html = rules.find((r) => r.name === 'html_block')
  if (html) md.block.ruler.at('html_block', html.fn as never, { alt: ['reference', 'blockquote'] })
}

// Splits a text token so each bare product name becomes **PYN**; code spans are their own tokens and stay as written.
function brandTokens(text: string, Ctor: TokenCtor): Token[] | null {
  const parts = text.split(BRAND)
  if (parts.length === 1) return null
  const out: Token[] = []
  const add = (type: string, tag: string, nesting: number, content = '') => {
    const t = new Ctor(type, tag, nesting)
    t.content = content
    out.push(t)
  }
  parts.forEach((part, i) => {
    if (i > 0) {
      add('strong_open', 'strong', 1)
      add('text', '', 0, 'PYN')
      add('strong_close', 'strong', -1)
    }
    if (part) add('text', '', 0, part)
  })
  return out
}

// A product build's pages are its docs/ at the source root; the landing build passes no product.
export function sourceMarkdown(product?: Product) {
  return (md: MarkdownRenderer) => {
    commonMarkHtmlBlocks(md)
    md.core.ruler.push('pyn_brand', (state) => {
      const Ctor = state.Token as unknown as TokenCtor
      for (const block of state.tokens) {
        if (block.type !== 'inline' || !block.children) continue
        block.children = block.children.flatMap((t) => (t.type === 'text' ? (brandTokens(t.content, Ctor) ?? [t]) : [t]))
      }
    })
    if (!product) return
    md.core.ruler.push('pyn_source_links', (state) => {
      const page = (state.env as Env).relativePath ?? ''
      const Ctor = state.Token as unknown as TokenCtor
      state.tokens.forEach((block, i) => {
        if (block.type !== 'inline' || !block.children) return
        const inHeading = state.tokens[i - 1]?.type === 'heading_open'
        const children: Token[] = []
        let linkDepth = 0
        for (const t of block.children) {
          if (t.type === 'link_open') {
            linkDepth++
            const href = t.attrGet('href')
            if (href) t.attrSet('href', rewriteHref(href, page, product))
          } else if (t.type === 'link_close') {
            linkDepth--
          } else if (t.type === 'html_inline' && isUnknownTag(t.content)) {
            t.type = 'text'
          } else if (t.type === 'text' && !linkDepth && !inHeading) {
            const split = issueTokens(t.content, product, Ctor)
            if (split) {
              children.push(...split)
              continue
            }
          }
          children.push(t)
        }
        block.children = children
      })
    })
  }
}
