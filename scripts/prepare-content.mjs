// Copies each product's docs/ into site/<id>/ (pages and images) and site/public/<id>/ (other files),
// and writes site/<id>/.source.json with the sidebar and the pages left out.
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { writeApiPages } from './api-page.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const siteDir = path.join(root, 'site')
const IMAGE = /\.(png|jpe?g|gif|svg|webp|avif)$/i

const MANIFEST = '.source.json'

function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)
  return m ? (parse(m[1]) ?? {}) : {}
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

function pageLink(id, out) {
  return `/${id}/${out.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')}`
}

const REQUIRED = ['id', 'name', 'web', 'issueUrl', 'fileUrl', 'icon', 'branch', 'docs', 'local', 'fallbackNav']

async function prepare(source) {
  const missing = REQUIRED.filter((key) => !source[key])
  if (missing.length) throw new Error(`${source.id ?? 'source'}: sources.yml lacks ${missing.join(', ')}`)
  const src = process.env[source.local.env] || path.resolve(root, source.local.default)
  if (!existsSync(src)) {
    throw new Error(`${source.id}: docs source ${src} not found; set ${source.local.env}`)
  }
  const pagesDir = path.join(siteDir, source.id)
  const publicDir = path.join(siteDir, 'public', source.id)
  await rm(pagesDir, { recursive: true, force: true })
  await rm(publicDir, { recursive: true, force: true })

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
      pages.set(rel, { out, title: pageTitle(text, fm) ?? rel })
      to = path.join(pagesDir, out)
    } else {
      to = path.join(IMAGE.test(rel) ? pagesDir : publicDir, rel)
    }
    await mkdir(path.dirname(to), { recursive: true })
    await copyFile(from, to)
  }

  const ownNav = path.join(src, '_nav.yml')
  const navFile = existsSync(ownNav) ? ownNav : path.resolve(root, source.fallbackNav)
  const listed = new Set()
  const sidebar = []
  for (const section of parse(await readFile(navFile, 'utf8')) ?? []) {
    const items = []
    for (const entry of section.pages ?? []) {
      const rel = typeof entry === 'string' ? entry : entry.path
      const page = pages.get(rel)
      if (!page) {
        if (!skipped.includes(rel)) console.warn(`${source.id}: ${path.basename(navFile)} lists missing page ${rel}`)
        continue
      }
      listed.add(rel)
      items.push({ text: (typeof entry === 'object' && entry.title) || page.title, link: pageLink(source.id, page.out) })
    }
    if (items.length) sidebar.push({ text: section.section, items })
  }
  for (const rel of pages.keys()) {
    if (!listed.has(rel)) console.warn(`${source.id}: ${rel} is published but not in ${path.basename(navFile)}`)
  }

  await writeApiPages(source, { docsDir: src, outDir: pagesDir, sidebar, link: (out) => pageLink(source.id, out) })

  const manifest = {
    id: source.id,
    name: source.name,
    web: source.web,
    issueUrl: source.issueUrl,
    fileUrl: source.fileUrl,
    icon: source.icon,
    branch: source.branch,
    docs: source.docs,
    skipped,
    sidebar,
  }
  await mkdir(pagesDir, { recursive: true })
  await writeFile(path.join(pagesDir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n')
  console.log(`${source.id}: ${pages.size} pages from ${src} (${skipped.length} skipped, nav from ${path.relative(root, navFile) || navFile})`)
}

const sources = parse(await readFile(path.join(root, 'sources.yml'), 'utf8'))
for (const source of sources) await prepare(source)
