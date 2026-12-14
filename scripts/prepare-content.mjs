// Copies one product's docs/ into a build's source directory (pages and images) and its public/ (other files),
// and writes .source.json there with the sidebar and the pages left out.
import { existsSync } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { writeApiPages } from './api-page.mjs'

// The product name in navigation is PYN; see .vitepress/brand.ts.
const brandText = (text) => text.replace(/(?<![\w./@~-])pyn(?![\w-]|\.\w|\/)/gi, 'PYN')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IMAGE = /\.(png|jpe?g|gif|svg|webp|avif)$/i

const MANIFEST = '.source.json'
// Other files are served as they are, so nothing a browser would run.
const PUBLIC = /\.(json|ya?ml|toml|txt|csv|pdf)$/i
// Paths end up in URLs, imports and inline data; brackets would make a VitePress dynamic route.
const SAFE_PATH = /^[\p{L}\p{N} ._()+/-]+$/u
const FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

function frontMatter(text) {
  const m = FRONT_MATTER.exec(text)
  return m ? (parse(m[1]) ?? {}) : {}
}

// VitePress reads `<!-- @include: file -->` from the raw text, before Markdown; a zero-width space stops it.
const noIncludes = (text) => text.replace(/(<!--\s*)@include:/g, '$1\u200b@include:')

const plain = (value) => String(value).replace(/[<>]/g, '')

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The front matter is rewritten with only a title and description: source keys could add head tags or layouts, and
// `---js` front matter is evaluated. The block written here is the only one VitePress reads.
export function sourcePage(text, title) {
  const bare = text.replace(/^\uFEFF/, '')
  const { description } = frontMatter(bare)
  const lines = [`title: ${JSON.stringify(plain(title))}`]
  if (typeof description === 'string') lines.push(`description: ${JSON.stringify(plain(description))}`)
  return noIncludes(`---\n${lines.join('\n')}\n---\n${bare.replace(FRONT_MATTER, '')}`)
}

// A symlink in a source could point anywhere on the machine.
export async function regularFile(file) {
  return existsSync(file) && (await lstat(file)).isFile()
}

function pageTitle(text, fm) {
  if (typeof fm.title === 'string') return fm.title
  const h1 = /^# (.+)$/m.exec(text)
  return h1 ? h1[1].replace(/`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim() : undefined
}

async function walk(dir, base = '') {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue
    const rel = base ? `${base}/${entry.name}` : entry.name
    if (!SAFE_PATH.test(rel)) {
      console.warn(`skipped unsafe file name ${JSON.stringify(rel)}`)
      continue
    }
    if (entry.isDirectory()) out.push(...(await walk(path.join(dir, entry.name), rel)))
    else if (entry.isFile()) out.push(rel)
  }
  return out
}

// README.md is a folder's index unless the folder has its own index.md.
function outPath(rel, files) {
  if (path.posix.basename(rel) !== 'README.md') return rel
  const index = path.posix.join(path.posix.dirname(rel), 'index.md')
  return files.includes(index) ? rel : index
}

const flatItems = (items) => items.flatMap((i) => (i.items ? flatItems(i.items) : [i]))

// Links are relative to the build's base (/<id>/<version>/).
function pageLink(out) {
  return `/${out.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')}`
}

const REQUIRED = ['id', 'name', 'web', 'issueUrl', 'fileUrl', 'git', 'branch', 'docs', 'tags', 'local', 'fallbackNav']

export function checkSource(source) {
  const missing = REQUIRED.filter((key) => !source[key])
  if (missing.length) throw new Error(`${source.id ?? 'source'}: sources.yml lacks ${missing.join(', ')}`)
  if (source.keep !== undefined && !(Number.isInteger(source.keep) && source.keep > 0)) throw new Error(`${source.id}: keep must be a positive whole number`)
}

// src: the docs directory; outDir: the build's source directory; ref: the branch or tag the files link to.
export async function prepare(source, { src, outDir, ref }) {
  checkSource(source)
  if (!existsSync(src)) throw new Error(`${source.id}: docs source ${src} not found`)
  const pagesDir = outDir
  const publicDir = path.join(outDir, 'public')
  await rm(pagesDir, { recursive: true, force: true })

  const files = await walk(src)
  const skipList = new Set(source.skip ?? [])
  const pages = new Map()
  const skipped = []
  for (const rel of files) {
    const from = path.join(src, rel)
    let to
    if (rel.endsWith('.md')) {
      const text = await readFile(from, 'utf8')
      const fm = frontMatter(text)
      if (fm.audience === 'maintainer' || skipList.has(rel)) {
        skipped.push(rel)
        continue
      }
      const out = outPath(rel, files)
      const title = String(pageTitle(text, fm) ?? rel)
      pages.set(rel, { out, title })
      to = path.join(pagesDir, out)
      await mkdir(path.dirname(to), { recursive: true })
      await writeFile(to, sourcePage(text, title))
      continue
    }
    if (IMAGE.test(rel)) to = path.join(pagesDir, rel)
    else if (PUBLIC.test(rel)) to = path.join(publicDir, rel)
    else {
      skipped.push(rel)
      continue
    }
    await mkdir(path.dirname(to), { recursive: true })
    await copyFile(from, to)
  }

  const ownNav = path.join(src, '_nav.yml')
  const navFile = (await regularFile(ownNav)) ? ownNav : path.resolve(root, source.fallbackNav)
  const listed = new Set()
  // A nav entry is a page path, {path, title}, or a nested {section, pages, collapsed}. Every group is collapsible and
  // starts closed unless `collapsed: false`; the group holding the current page opens itself.
  const group = (section) => {
    const items = []
    for (const entry of section.pages ?? []) {
      if (entry && typeof entry === 'object' && entry.section) {
        const sub = group(entry)
        if (sub) items.push(sub)
        continue
      }
      const rel = typeof entry === 'string' ? entry : entry.path
      const page = pages.get(rel)
      if (!page) {
        if (!skipped.includes(rel)) console.warn(`${source.id}: ${path.basename(navFile)} lists missing page ${rel}`)
        continue
      }
      listed.add(rel)
      items.push({ text: escapeHtml(brandText(String((typeof entry === 'object' && entry.title) || page.title))), link: pageLink(page.out) })
    }
    return items.length ? { text: escapeHtml(brandText(String(section.section))), collapsed: section.collapsed ?? true, items } : null
  }
  const sidebar = (parse(await readFile(navFile, 'utf8')) ?? []).map((s) => group(s)).filter(Boolean)
  for (const rel of pages.keys()) {
    if (!listed.has(rel)) console.warn(`${source.id}: ${rel} is published but not in ${path.basename(navFile)}`)
  }

  await mkdir(pagesDir, { recursive: true })
  await writeApiPages(source, { docsDir: src, outDir: pagesDir, sidebar, link: (out) => pageLink(out) })
  // Older sources may have no docs/README.md: the version's home lists the sidebar.
  if (![...pages.values()].some((p) => p.out === 'index.md')) {
    const list = sidebar
      .map((s) => `## ${s.text}\n\n${flatItems(s.items).map((i) => `- [${i.text}](${i.link})`).join('\n')}`)
      .join('\n\n')
    await writeFile(path.join(pagesDir, 'index.md'), `---\ntitle: ${source.name}\n---\n\n# ${source.name}\n\n${list}\n`)
  }

  const manifest = {
    id: source.id,
    name: source.name,
    web: source.web,
    issueUrl: source.issueUrl,
    fileUrl: source.fileUrl,
    ref,
    docs: source.docs,
    skipped,
    sidebar,
  }
  await writeFile(path.join(pagesDir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`${source.id}@${ref}: ${pages.size} pages (${skipped.length} skipped, nav from ${path.relative(root, navFile) || navFile})`)
  return manifest
}
