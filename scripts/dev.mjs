// Runs the VitePress dev server for one product's local docs (as version main) or for the landing page.
// Usage: node scripts/dev.mjs [product id | landing]   (default: the first product in sources.yml)
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadSources, root } from './builder.mjs'
import { prepare } from './prepare-content.mjs'

const sources = await loadSources()
const wantedId = process.argv[2] ?? sources[0].id
const work = path.join(root, '.vitepress', 'cache', 'dev')
await mkdir(work, { recursive: true })
let build
if (wantedId === 'landing') {
  build = { kind: 'landing', srcDir: path.join(root, 'site'), outDir: path.join(work, 'dist'), base: '/', strict: true, products: [] }
} else {
  const source = sources.find((s) => s.id === wantedId)
  if (!source) throw new Error(`no product ${wantedId} in sources.yml`)
  const srcDir = path.join(work, 'src')
  const src = path.resolve(process.env[source.local.env] || path.join(root, source.local.default))
  const product = await prepare(source, { src, outDir: srcDir, ref: source.branch })
  const version = { id: 'main', label: 'main', unreleased: true }
  build = { kind: 'product', srcDir, outDir: path.join(work, 'dist'), base: `/${source.id}/main/`, strict: true, product, version, products: [] }
}
const file = path.join(work, 'build.json')
await writeFile(file, JSON.stringify(build, null, 2))
const vitepress = path.join(root, 'node_modules', 'vitepress', 'bin', 'vitepress.js')
spawn(process.execPath, [vitepress, 'dev', root], { stdio: 'inherit', env: { ...process.env, PYN_DOCS_BUILD: file } }).on('exit', (code) => process.exit(code ?? 0))
