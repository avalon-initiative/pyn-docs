// Builds every product version that changed since the last pass and swaps it into the served directory.
// Usage: node scripts/refresh.mjs [--once] [--local]
//   --once   one pass, exit 1 if any build failed; otherwise a pass every PYN_DOCS_REFRESH_INTERVAL seconds (300)
//   --local  read every product from its local docs directory (sources.yml `local`) instead of git
// Data lives in PYN_DOCS_DATA (default .data): site/ is served, builds/, cache/ and state.json back it.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  buildLanding,
  buildProduct,
  docsHash,
  landingLink,
  loadSources,
  pagePaths,
  readJson,
  root,
  siteHash,
  swapLink,
  writeJson,
} from './builder.mjs'
import { checkSource } from './prepare-content.mjs'

export const dataDir = path.resolve(process.env.PYN_DOCS_DATA || path.join(root, '.data'))

function git(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'http.lowSpeedLimit=1000', '-c', 'http.lowSpeedTime=60', ...args],
      { cwd, timeout: 10 * 60_000, maxBuffer: 64 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, stdout, stderr) => (err ? reject(new Error(`git ${args[0]}: ${(stderr || err.message).trim()}`)) : resolve(stdout)),
    )
  })
}

function versionNumber(v) {
  return v.split('.').map(Number)
}

function compareParts(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d
  }
  return 0
}

// SemVer precedence for the pre-release part: a release outranks its pre-releases.
function comparePre(a, b) {
  if (a === b) return 0
  if (!a) return 1
  if (!b) return -1
  const x = a.split('.')
  const y = b.split('.')
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1
    if (y[i] === undefined) return 1
    const nx = /^\d+$/.test(x[i])
    const ny = /^\d+$/.test(y[i])
    if (nx && ny && Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i])
    if (nx !== ny) return nx ? -1 : 1
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  }
  return 0
}

// The newest tag of each MAJOR.MINOR line at or above minVersion, newest line first.
export function releases(source, tags) {
  const pattern = new RegExp(source.tags)
  const min = versionNumber(String(source.minVersion ?? '0.0'))
  const lines = new Map()
  for (const [tag, commit] of tags) {
    const g = pattern.exec(tag)?.groups
    if (!g) continue
    const id = `${Number(g.major)}.${Number(g.minor)}`
    if (compareParts(versionNumber(id), min) < 0) continue
    const cand = { id, tag, commit, patch: Number(g.patch ?? 0), pre: g.pre ?? '' }
    const best = lines.get(id)
    if (!best || cand.patch - best.patch > 0 || (cand.patch === best.patch && comparePre(cand.pre, best.pre) > 0)) lines.set(id, cand)
  }
  return [...lines.values()].sort((a, b) => compareParts(versionNumber(b.id), versionNumber(a.id)))
}

async function remoteRefs(source) {
  const out = await git(['ls-remote', '--tags', '--heads', source.git])
  const heads = new Map()
  const tags = new Map()
  for (const line of out.split('\n')) {
    const [commit, ref] = line.split('\t')
    if (!ref) continue
    if (ref.startsWith('refs/heads/')) heads.set(ref.slice(11), commit)
    else if (ref.startsWith('refs/tags/')) {
      const name = ref.slice(10)
      // An annotated tag is listed twice; the peeled (^{}) line is the commit.
      if (name.endsWith('^{}')) tags.set(name.slice(0, -3), commit)
      else if (!tags.has(name)) tags.set(name, commit)
    }
  }
  return { heads, tags }
}

// The versions a product should have: { id, label, ref (branch or tag), refname, commit, unreleased }.
async function wanted(source, localDir) {
  const main = { id: 'main', label: 'main', ref: source.branch, unreleased: true }
  if (localDir) return [{ ...main, local: localDir, commit: `local-${await docsHash(localDir)}` }]
  const { heads, tags } = await remoteRefs(source)
  const list = releases(source, tags).map((r) => ({ id: r.id, label: r.id, ref: r.tag, refname: `refs/tags/${r.tag}`, commit: r.commit }))
  const head = heads.get(source.branch)
  if (head) list.push({ ...main, refname: `refs/heads/${source.branch}`, commit: head })
  return list
}

// Shallow-fetches the version's ref into the product's cache repository and checks out its docs directory.
async function checkout(source, version) {
  const repo = path.join(dataDir, 'cache', `${source.id}.git`)
  if (!existsSync(path.join(repo, 'HEAD'))) {
    await mkdir(repo, { recursive: true })
    await git(['init', '--bare', '--quiet', repo])
  }
  await git(['--git-dir', repo, 'fetch', '--quiet', '--depth', '1', '--no-tags', source.git, version.refname])
  const commit = (await git(['--git-dir', repo, 'rev-parse', 'FETCH_HEAD^{commit}'])).trim()
  const tree = path.join(dataDir, 'work', 'checkout')
  await rm(tree, { recursive: true, force: true })
  await mkdir(tree, { recursive: true })
  await git(['--git-dir', repo, '--work-tree', tree, 'checkout', '--force', commit, '--', source.docs])
  const docsDir = path.join(tree, source.docs)
  if (!(await lstat(docsDir)).isDirectory()) throw new Error(`${source.id}: ${source.docs} at ${commit} is not a directory`)
  return { docsDir, commit }
}

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')
}

async function buildVersion(source, version, ctx) {
  const name = `${source.id}/${version.id}`
  const started = Date.now()
  let docsDir = version.local
  let commit = version.commit
  if (!docsDir) ({ docsDir, commit } = await checkout(source, version))
  const outDir = path.join(dataDir, 'builds', source.id, `${version.id}-${commit.replace(/^local-/, '').slice(0, 12)}-${stamp()}`)
  try {
    await buildProduct({ source, docsDir, ref: version.ref, version: { id: version.id, label: version.label, ...(version.unreleased ? { unreleased: true } : {}) }, outDir, work: path.join(dataDir, 'work', 'build'), strict: ctx.strict })
  } catch (err) {
    await rm(outDir, { recursive: true, force: true })
    throw err
  }
  await swapLink(ctx.siteDir, name, outDir)
  console.log(`${name}: built ${version.ref} at ${commit.slice(0, 12)} in ${((Date.now() - started) / 1000).toFixed(1)}s`)
  return { dir: outDir, commit }
}

async function refreshProduct(source, ctx) {
  checkSource(source)
  const envDir = process.env[source.local.env]
  const localDir = envDir ? path.resolve(envDir) : ctx.local ? path.resolve(root, source.local.default) : null
  const builds = (ctx.state.builds[source.id] ??= {})
  let list
  try {
    list = await wanted(source, localDir)
  } catch (err) {
    console.error(`${source.id}: cannot list versions, keeping the current builds: ${err.message}`)
    ctx.failures++
    return
  }
  for (const version of list) {
    const name = `${source.id}/${version.id}`
    const key = `${version.commit}:${ctx.site}`
    const have = builds[version.id]
    if (have?.key === key && existsSync(path.join(ctx.siteDir, name))) continue
    // In the loop a failed build is retried when its source or the site changes, not on every pass.
    if (!ctx.retry && ctx.state.failed[name] === key) continue
    try {
      const { dir, commit } = await buildVersion(source, version, ctx)
      if (have?.dir && have.dir !== dir) await rm(have.dir, { recursive: true, force: true })
      builds[version.id] = { key, commit, ref: version.ref, label: version.label, unreleased: !!version.unreleased, dir, builtAt: new Date().toISOString() }
      delete ctx.state.failed[name]
    } catch (err) {
      ctx.failures++
      ctx.state.failed[name] = key
      console.error(`${name}: build of ${version.ref} failed${have ? ', still serving the last good build' : ''}:\n${err.message}`)
    }
    await writeJson(ctx.stateFile, ctx.state)
  }
  // Versions no longer wanted (a source moved to local mode, or minVersion went up) leave the site.
  const keep = new Set(list.map((v) => v.id))
  for (const id of Object.keys(builds)) {
    if (keep.has(id)) continue
    await rm(path.join(ctx.siteDir, source.id, id), { force: true })
    await rm(builds[id].dir, { recursive: true, force: true })
    delete builds[id]
    console.log(`${source.id}/${id}: removed`)
  }
}

function orderVersions(builds) {
  return Object.entries(builds)
    .map(([id, b]) => ({ id, label: b.label, ...(b.unreleased ? { unreleased: true } : { tag: b.ref }) }))
    .sort((a, b) => (a.unreleased ? -1 : b.unreleased ? 1 : compareParts(versionNumber(b.id), versionNumber(a.id))))
}

function siteIndex(sources, state) {
  const products = []
  for (const source of sources) {
    const versions = orderVersions(state.builds[source.id] ?? {})
    if (!versions.length) continue
    const latest = versions.find((v) => !v.unreleased)?.id ?? versions[0].id
    products.push({ id: source.id, name: source.name, latest, versions })
  }
  return { products }
}

async function refreshLanding(sources, index, ctx) {
  const products = []
  for (const p of index.products) {
    const build = ctx.state.builds[p.id][p.latest]
    const manifest = await readJson(path.join(build.dir, '.source.json'), null)
    if (!manifest) continue
    // Pages that /<id>/latest/<path> reaches: the newest release's, then the unreleased versions' (scripts/serve.mjs).
    const reach = [manifest]
    for (const v of p.versions) {
      if (!v.unreleased || v.id === p.latest) continue
      const m = await readJson(path.join(ctx.state.builds[p.id][v.id].dir, '.source.json'), null)
      if (m) reach.push(m)
    }
    const pages = pagePaths(reach)
    const pagesKey = createHash('sha256').update(pages.join('\n')).digest('hex').slice(0, 16)
    products.push({ ...manifest, version: p.latest, key: `${build.key}:${pagesKey}`, pages })
  }
  const key = `${ctx.site}:${products.map((p) => `${p.id}/${p.version}/${p.key}`).join(',')}`
  if (ctx.state.landing?.key === key && existsSync(path.join(ctx.siteDir, landingLink))) return
  const outDir = path.join(dataDir, 'builds', landingLink, stamp())
  const started = Date.now()
  try {
    await buildLanding({ products, outDir, work: path.join(dataDir, 'work', 'build'), strict: ctx.strict })
  } catch (err) {
    ctx.failures++
    await rm(outDir, { recursive: true, force: true })
    console.error(`landing: build failed${ctx.state.landing ? ', still serving the last good build' : ''}:\n${err.message}`)
    return
  }
  await swapLink(ctx.siteDir, landingLink, outDir)
  if (ctx.state.landing?.dir && ctx.state.landing.dir !== outDir) await rm(ctx.state.landing.dir, { recursive: true, force: true })
  ctx.state.landing = { key, dir: outDir, builtAt: new Date().toISOString() }
  console.log(`landing: built in ${((Date.now() - started) / 1000).toFixed(1)}s`)
}

// One pass over every source. Returns the number of failures.
export async function refresh({ local = false, retry = false } = {}) {
  const started = Date.now()
  const siteDir = path.join(dataDir, 'site')
  const stateFile = path.join(dataDir, 'state.json')
  await mkdir(siteDir, { recursive: true })
  await rm(path.join(dataDir, 'work'), { recursive: true, force: true })
  const strictEnv = process.env.PYN_DOCS_STRICT
  const ctx = {
    local,
    retry,
    // Local builds (development, CI) fail on dead links; published releases cannot be fixed, so the refresher only warns.
    strict: strictEnv ? strictEnv === '1' : local,
    siteDir,
    stateFile,
    // Settings that change the output are part of every build's key.
    site: [await siteHash(), process.env.PYN_DOCS_BASE_URL ?? '', process.env.PYN_DOCS_FIXTURES ?? ''].join('|'),
    state: await readJson(stateFile, {}),
    failures: 0,
  }
  ctx.state.builds ??= {}
  ctx.state.failed ??= {}
  const sources = await loadSources()
  for (const source of sources) await refreshProduct(source, ctx)
  // Products no longer in the sources file leave the site.
  for (const id of Object.keys(ctx.state.builds)) {
    if (sources.some((s) => s.id === id)) continue
    for (const b of Object.values(ctx.state.builds[id])) await rm(b.dir, { recursive: true, force: true })
    await rm(path.join(siteDir, id), { recursive: true, force: true })
    delete ctx.state.builds[id]
  }
  const index = siteIndex(sources, ctx.state)
  await writeJson(path.join(siteDir, 'versions.json'), index)
  await refreshLanding(sources, index, ctx)
  ctx.state.refreshedAt = new Date().toISOString()
  await writeJson(stateFile, ctx.state)
  await rm(path.join(dataDir, 'work'), { recursive: true, force: true })
  console.log(`refresh: done in ${((Date.now() - started) / 1000).toFixed(1)}s, ${ctx.failures} failure(s)`)
  return ctx.failures
}

export function refreshInterval() {
  const seconds = Number(process.env.PYN_DOCS_REFRESH_INTERVAL || 300)
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 300) * 1000
}

// Runs a pass now and then one every interval after the previous pass ends.
export function refreshLoop(options) {
  const pass = async () => {
    try {
      await refresh(options)
    } catch (err) {
      console.error(`refresh: ${err.stack ?? err}`)
    }
    setTimeout(pass, refreshInterval())
  }
  return pass()
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const options = { local: args.includes('--local') }
  if (args.includes('--once')) process.exitCode = (await refresh({ ...options, retry: true })) ? 1 : 0
  else refreshLoop(options)
}
