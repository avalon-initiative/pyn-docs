// Runs one VitePress build (a product version or the landing page) in a writable work directory, so the
// site's own files can stay read-only, and lays builds out in the served directory.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { prepare } from './prepare-content.mjs'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VITEPRESS = path.join(root, 'node_modules', 'vitepress', 'bin', 'vitepress.js')
const LANDING = '_root'

export async function loadSources() {
  const file = process.env.PYN_DOCS_SOURCES || path.join(root, 'sources.yml')
  return parse(await readFile(file, 'utf8'))
}

async function files(dir, skip = () => false) {
  const out = []
  if (!existsSync(dir)) return out
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (skip(entry.name, dir)) continue
    if (entry.isDirectory()) out.push(...(await files(full, skip)))
    else if (entry.isFile()) out.push(full)
  }
  return out.sort()
}

export async function hashFiles(list, base) {
  const hash = createHash('sha256')
  for (const f of list) hash.update(path.relative(base, f)).update('\0').update(await readFile(f)).update('\0')
  return hash.digest('hex').slice(0, 16)
}

const SITE_SKIP = (name) => name === 'cache' || name === 'dist' || name.includes('.timestamp-')
// The landing build's sources: the pages at the top of site/ and site/public/.
const siteSrc = path.join(root, 'site')
const LANDING_SKIP = (name, dir) => dir === siteSrc && !name.endsWith('.md') && name !== 'public'

// Changes to the theme, configuration or build rebuild every version.
export async function siteHash() {
  const list = [
    ...(await files(path.join(root, '.vitepress'), SITE_SKIP)),
    ...(await files(siteSrc, LANDING_SKIP)),
    ...(await files(path.join(root, 'nav'))),
    ...(await files(path.join(root, 'scripts'))),
    path.join(root, 'package-lock.json'),
  ]
  return hashFiles(list, root)
}

export async function docsHash(dir) {
  return hashFiles(await files(dir), dir)
}

function run(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let log = ''
    const keep = (chunk) => {
      log = (log + chunk).slice(-20000)
    }
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve(log)
      else reject(new Error(`${path.basename(args[0] ?? cmd)} ${args[1] ?? ''} exited ${code}\n${log.trim()}`))
    })
  })
}

// Copies keep their mode, and the site's files may be read-only.
async function makeWritable(dir) {
  await chmod(dir, 0o755)
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await makeWritable(full)
    else if (entry.isFile()) await chmod(full, 0o644)
  }
}

// A work root holds a copy of .vitepress (Vite writes its bundled config next to it) and links node_modules.
async function workRoot(dir) {
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  await cp(path.join(root, '.vitepress'), path.join(dir, '.vitepress'), {
    recursive: true,
    filter: (src) => !SITE_SKIP(path.basename(src)),
  })
  await makeWritable(path.join(dir, '.vitepress'))
  await symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir')
  return dir
}

async function vitepress(dir, build) {
  const file = path.join(dir, 'build.json')
  await writeFile(file, JSON.stringify(build, null, 2))
  const log = await run(process.execPath, [VITEPRESS, 'build', dir], { PYN_DOCS_BUILD: file })
  const warnings = log.split('\n').filter((l) => l.startsWith('dead link ')).length
  if (warnings) console.warn(`${build.base}: ${warnings} dead link(s) ignored`)
}

// Builds docsDir as one product version into outDir and returns the product's manifest.
export async function buildProduct({ source, docsDir, ref, version, outDir, work, strict }) {
  const dir = await workRoot(work)
  const srcDir = path.join(dir, 'src')
  const product = await prepare(source, { src: docsDir, outDir: srcDir, ref })
  await rm(outDir, { recursive: true, force: true })
  await vitepress(dir, { kind: 'product', srcDir, outDir, base: `/${source.id}/${version.id}/`, strict, product, version, products: [] })
  await writeFile(path.join(outDir, '.source.json'), JSON.stringify(product))
  await rm(dir, { recursive: true, force: true })
  return product
}

const prefixLinks = (items, prefix) =>
  items.map((i) => (i.items ? { ...i, items: prefixLinks(i.items, prefix) } : { ...i, link: `${prefix}${i.link}` }))

// products: [{ id, name, web, version, sidebar, pages }] with each product's newest version.
export async function buildLanding({ products, outDir, work, strict }) {
  const dir = await workRoot(work)
  const srcDir = path.join(dir, 'src')
  await cp(siteSrc, srcDir, { recursive: true, filter: (src) => !LANDING_SKIP(path.basename(src), path.dirname(src)) })
  await makeWritable(srcDir)
  const prefixed = products.map((p) => ({
    id: p.id,
    name: p.name,
    web: p.web,
    sidebar: prefixLinks(p.sidebar, `/${p.id}/${p.version}`),
    pages: p.pages ?? [],
  }))
  await rm(outDir, { recursive: true, force: true })
  await vitepress(dir, { kind: 'landing', srcDir, outDir, base: '/', strict, products: prefixed })
  await rm(dir, { recursive: true, force: true })
}

// Points site/<link> at target by renaming a fresh symlink over the old one, so readers never see a gap.
export async function swapLink(siteDir, link, target) {
  const at = path.join(siteDir, link)
  await mkdir(path.dirname(at), { recursive: true })
  const tmp = `${at}.${process.pid}.tmp`
  await rm(tmp, { force: true })
  await symlink(path.relative(path.dirname(at), target), tmp, 'dir')
  await rename(tmp, at)
}

export const landingLink = LANDING

export async function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n')
  await rename(tmp, file)
}

const sidebarLinks = (items) => items.flatMap((i) => [...(i.link ? [i.link] : []), ...sidebarLinks(i.items ?? [])])

// The page paths ('downloads', 'concepts/') of manifests' sidebars, sorted and without duplicates.
export function pagePaths(manifests) {
  return [...new Set(manifests.flatMap((m) => sidebarLinks(m.sidebar ?? [])).map((l) => l.replace(/^\//, '')))].sort()
}

export async function readJson(file, fallback) {
  if (!existsSync(file)) return fallback
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}
