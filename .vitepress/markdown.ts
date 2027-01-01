import path from 'node:path'
import type { MarkdownRenderer } from 'vitepress'
import { splitBite } from './bite'
import { BRAND } from './brand'
import { fillUrl, type Product } from './products'
import { sanitize } from './sanitize'

type Token = ReturnType<MarkdownRenderer['parse']>[number]
type Env = { relativePath?: string }

const ISSUE = /(^|[^\w&/.#-])#(\d+)\b/g
const SCHEME = /^[a-z][a-z\d+.-]*:/i

type TokenCtor = new (type: string, tag: string, nesting: number) => Token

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

// HTML is off for sources, so comments are dropped here rather than shown as text.
function dropComments(md: MarkdownRenderer) {
  md.block.ruler.before(
    'paragraph',
    'pyn_comment',
    (state, startLine, endLine, silent) => {
      if (state.sCount[startLine] - state.blkIndent >= 4) return false
      const start = state.bMarks[startLine] + state.tShift[startLine]
      if (!state.src.startsWith('<!--', start)) return false
      const close = state.src.indexOf('-->', start + 4)
      if (close < 0) return false
      let line = startLine
      while (line < endLine - 1 && state.eMarks[line] < close + 3) line++
      // Text after the comment on its closing line makes it a paragraph with an inline comment.
      if (state.src.slice(close + 3, state.eMarks[line]).trim()) return false
      if (!silent) state.line = line + 1
      return true
    },
    { alt: ['paragraph', 'reference', 'blockquote'] },
  )
  md.inline.ruler.before('autolink', 'pyn_comment', (state) => {
    if (!state.src.startsWith('<!--', state.pos)) return false
    const close = state.src.indexOf('-->', state.pos + 4)
    if (close < 0 || close + 3 > state.posMax) return false
    state.pos = close + 3
    return true
  })
}

// Source pages are data: no HTML, no file snippets, and v-pre so Vue evaluates nothing in them.
function inert(md: MarkdownRenderer) {
  md.set({ html: false })
  md.block.ruler.disable('snippet')
  dropComments(md)
  const render = md.render.bind(md)
  md.render = (src, env) => `<div v-pre>${sanitize(render(src, env), (env as Env | undefined)?.relativePath ?? '')}</div>`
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

// Wraps the first thematic word of a page heading in a span; command names are left whole.
function biteHeadings(md: MarkdownRenderer) {
  md.core.ruler.push('pyn_bite', (state) => {
    const Ctor = state.Token as unknown as TokenCtor
    state.tokens.forEach((block, i) => {
      const open = state.tokens[i - 1]
      if (block.type !== 'inline' || !block.children || open?.type !== 'heading_open' || open.tag !== 'h1') return
      if (/^pyn\b/i.test(block.content)) return
      for (const [at, t] of block.children.entries()) {
        const split = t.type === 'text' ? splitBite(t.content) : null
        if (!split) continue
        const [before, word, after] = split.map((content) => Object.assign(new Ctor('text', '', 0), { content }))
        const start = new Ctor('pyn_bite_open', 'span', 1)
        start.attrSet('class', 'pyn-bite')
        block.children.splice(at, 1, before, start, word, new Ctor('pyn_bite_close', 'span', -1), after)
        break
      }
    })
  })
}

// A product build's pages are its docs/ at the source root; the landing build passes no product.
export function sourceMarkdown(product?: Product) {
  return (md: MarkdownRenderer) => {
    md.core.ruler.push('pyn_brand', (state) => {
      const Ctor = state.Token as unknown as TokenCtor
      for (const block of state.tokens) {
        if (block.type !== 'inline' || !block.children) continue
        block.children = block.children.flatMap((t) => (t.type === 'text' ? (brandTokens(t.content, Ctor) ?? [t]) : [t]))
      }
    })
    biteHeadings(md)
    if (!product) return
    inert(md)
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
