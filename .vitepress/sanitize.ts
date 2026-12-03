// The last pass over a source page's HTML: an allowlist of elements and attributes, whatever produced them.
// VitePress interpolates fence languages, code-group labels and the like into its output unescaped.
import path from 'node:path'
import { type DefaultTreeAdapterTypes as Tree, parseFragment, serialize } from 'parse5'

const ELEMENTS = new Set(
  ('a abbr b bdi bdo blockquote br button caption cite code col colgroup data dd del details dfn div dl dt em ' +
    'h1 h2 h3 h4 h5 h6 hr i img input ins kbd label li mark nav ol p pre q rp rt ruby s samp small span strong sub ' +
    'summary sup table tbody td tfoot th thead time tr u ul var wbr')
    .split(' '),
)
// Dropped with their contents; any other unknown element is unwrapped.
const OPAQUE = new Set(['script', 'style', 'template', 'iframe', 'object', 'svg', 'math', 'textarea', 'select', 'title', 'noscript'])

const GLOBAL = new Set(['class', 'id', 'title', 'lang', 'dir', 'role', 'tabindex', 'aria-label', 'aria-hidden'])
const OWN: Record<string, string[]> = {
  a: ['href', 'target', 'rel'],
  img: ['src', 'alt', 'width', 'height', 'loading'],
  input: ['type', 'name', 'checked'],
  label: ['for', 'data-title'],
  ol: ['start'],
  td: ['style', 'colspan', 'rowspan'],
  th: ['style', 'colspan', 'rowspan'],
  pre: ['style'],
  span: ['style'],
  details: ['open'],
}

const IMAGE = /\.(png|jpe?g|gif|svg|webp|avif)$/i
const SCHEME = /^[a-z][a-z\d+.-]*:/i

function safeHref(url: string) {
  // Browsers ignore control characters and spaces inside a scheme.
  const bare = url.replace(/[\u0000- ]/g, '')
  return !SCHEME.test(bare) || /^(https?|mailto):/i.test(bare)
}

// A relative image becomes a Vite import, so it must name an image file inside the docs.
function safeSrc(url: string, page: string) {
  if (/^https?:\/\//i.test(url)) return true
  if (SCHEME.test(url) || url.startsWith('/') || /[?#%\\\u0000-\u001f]/.test(url) || !IMAGE.test(url)) return false
  return !path.posix.join(path.posix.dirname(page), url).startsWith('..')
}

// Shiki's colours and table alignment: no url() or other functions that load anything.
const safeStyle = (css: string) => !/[\\@]|(url|image|image-set|expression)\s*\(/i.test(css)

function safeAttr(tag: string, name: string, value: string, page: string) {
  if (!GLOBAL.has(name) && !OWN[tag]?.includes(name)) return false
  if (name === 'href') return safeHref(value)
  if (name === 'src') return safeSrc(value, page)
  if (name === 'style') return safeStyle(value)
  return true
}

function clean(nodes: Tree.ChildNode[], parent: Tree.ParentNode, page: string): Tree.ChildNode[] {
  return nodes.flatMap((node) => {
    if (node.nodeName === '#text') return [node]
    if (!('tagName' in node) || OPAQUE.has(node.tagName)) return []
    const children = clean(node.childNodes, node, page)
    if (!ELEMENTS.has(node.tagName)) {
      for (const child of children) child.parentNode = parent
      return children
    }
    node.attrs = node.attrs.filter((a) => safeAttr(node.tagName, a.name, a.value, page))
    // The only inputs are code-group tabs.
    if (node.tagName === 'input' && !node.attrs.some((a) => a.name === 'type' && a.value === 'radio')) return []
    node.childNodes = children
    return [node]
  })
}

export function sanitize(html: string, page: string): string {
  const fragment = parseFragment(html)
  fragment.childNodes = clean(fragment.childNodes, fragment, page)
  return serialize(fragment)
}
