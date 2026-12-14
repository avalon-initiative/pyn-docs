// Builds every product version that changed since the last pass and swaps it into the served directory.
// Usage: node scripts/refresh.mjs [--once] [--local]
//   --once   one pass, exit 1 if any build failed; otherwise a pass every PYN_DOCS_REFRESH_INTERVAL seconds (300)
//   --local  read every product from its local docs directory (sources.yml `local`) instead of git
// Data lives in PYN_DOCS_DATA (default .data): site/ is served, builds/, cache/ and state.json back it.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, readdir, realpath, rm } from 'node:fs/promises'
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
import { isSuperseded, releases, siteIndex, splitBuildOrder } from './versions.mjs'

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
  if (!docsDir) {
    try {
      ;({ docsDir, commit } = await checkout(source, version))
    } catch (err) {
      throw Object.assign(err, { transient: true })
    }
  }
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

// ctx.deps replaces the git listing and the builds in tests.
const deps = (ctx) => ctx.deps ?? { wanted, buildVersion, refreshLanding }

function sourceDir(source, ctx) {
  const envDir = process.env[source.local.env]
  return envDir ? path.resolve(envDir) : ctx.local ? path.resolve(root, source.local.default) : null
}

// A version is tried once per pass for a given commit, so a failure does not loop; a newer commit is tried again.
function isStale(source, version, ctx) {
  const name = `${source.id}/${version.id}`
  const key = `${version.commit}:${ctx.site}`
  if (ctx.attempted.has(`${name}:${key}`)) return false
  if (ctx.state.builds[source.id]?.[version.id]?.key === key && existsSync(path.join(ctx.siteDir, name))) return false
  // In the loop a failed build is retried when its source or the site changes, not on every pass. A build that stopped
  // the process twice (out of memory, for example) counts as failed, so it cannot hold up the rest after each restart.
  const interrupted = ctx.state.interrupted?.[name]
  return ctx.retry || (ctx.state.failed[name] !== key && !(interrupted?.key === key && interrupted.times >= 2))
}

async function ensureBuilt(source, version, ctx) {
  const name = `${source.id}/${version.id}`
  const key = `${version.commit}:${ctx.site}`
  const builds = (ctx.state.builds[source.id] ??= {})
  const have = builds[version.id]
  ctx.attempted.add(`${name}:${key}`)
  const interrupted = (ctx.state.interrupted ??= {})
  interrupted[name] = { key, times: interrupted[name]?.key === key ? interrupted[name].times + 1 : 1 }
  await writeJson(ctx.stateFile, ctx.state)
  try {
    const { dir, commit } = await deps(ctx).buildVersion(source, version, ctx)
    if (have?.dir && have.dir !== dir) await rm(have.dir, { recursive: true, force: true })
    builds[version.id] = { key, commit, ref: version.ref, label: version.label, unreleased: !!version.unreleased, dir, builtAt: new Date().toISOString() }
    delete ctx.state.failed[name]
  } catch (err) {
    ctx.failures++
    // A fetch that failed is tried again on the next pass.
    if (!err.transient) ctx.state.failed[name] = key
    console.error(`${name}: build of ${version.ref} failed${have ? ', still serving the last good build' : ''}:\n${err.message}`)
  }
  delete interrupted[name]
  await writeJson(ctx.stateFile, ctx.state)
}

// Removes builds that neither the state nor a served link points to, as a stopped process leaves behind.
export async function removeOrphans(buildsDir, ctx) {
  const dirs = async (dir) => (await readdir(dir).catch(() => [])).map((name) => path.join(dir, name))
  const used = new Set([ctx.state.landing?.dir, ...Object.values(ctx.state.builds).flatMap((builds) => Object.values(builds).map((b) => b.dir))])
  for (const entry of await dirs(ctx.siteDir)) {
    for (const link of [entry, ...(await dirs(entry))]) used.add(await realpath(link).catch(() => null))
  }
  for (const group of await dirs(buildsDir)) {
    for (const dir of await dirs(group)) {
      if (!used.has(dir) && !used.has(await realpath(dir))) await rm(dir, { recursive: true, force: true })
    }
  }
}

// Versions no longer wanted (a source moved to local mode, minVersion went up, the keep count) leave the site; an
// older layout's X.Y version stays until a full version of its line is built.
async function prune(source, list, ctx) {
  const builds = ctx.state.builds[source.id] ?? {}
  const keep = new Set(list.map((v) => v.id))
  for (const id of Object.keys(builds)) {
    if (keep.has(id)) continue
    const legacy = /^\d+\.\d+$/.test(id)
    if (legacy && !isSuperseded(id, Object.keys(builds))) continue
    await rm(path.join(ctx.siteDir, source.id, id), { force: true })
    await rm(builds[id].dir, { recursive: true, force: true })
    delete builds[id]
    console.log(`${source.id}/${id}: removed`)
  }
}

// versions.json lists only what is built; the landing page follows the newest releases.
async function publish(sources, lists, ctx) {
  for (const source of sources) if (lists.has(source.id)) await prune(source, lists.get(source.id), ctx)
  for (const id of Object.keys(ctx.state.builds)) {
    if (sources.some((s) => s.id === id)) continue
    for (const b of Object.values(ctx.state.builds[id])) await rm(b.dir, { recursive: true, force: true })
    await rm(path.join(ctx.siteDir, id), { recursive: true, force: true })
    delete ctx.state.builds[id]
  }
  const index = siteIndex(sources, ctx.state.builds, (id, v) => existsSync(path.join(ctx.siteDir, id, v)))
  await writeJson(path.join(ctx.siteDir, 'versions.json'), index)
  await deps(ctx).refreshLanding(sources, index, ctx)
  await writeJson(ctx.stateFile, ctx.state)
}

// Lists every product's wanted versions; a product that cannot be listed keeps its current builds (counted once per pass).
async function listAll(sources, ctx) {
  const lists = new Map()
  for (const source of sources) {
    checkSource(source)
    try {
      lists.set(source.id, await deps(ctx).wanted(source, sourceDir(source, ctx)))
    } catch (err) {
      console.error(`${source.id}: cannot list versions, keeping the current builds: ${err.message}`)
      if (!ctx.listFailed.has(source.id)) ctx.failures++
      ctx.listFailed.add(source.id)
    }
  }
  return lists
}

// main and the newest release of every product come first and go live with the landing page; older releases follow
// newest first, listed as each is built. The refs are listed again after every build, so a new commit on main or a new
// tag goes ahead of the rest of the backfill.
export async function refreshAll(sources, ctx) {
  for (;;) {
    const lists = await listAll(sources, ctx)
    for (const source of sources) {
      for (const v of splitBuildOrder(lists.get(source.id) ?? []).first) {
        if (isStale(source, v, ctx)) await ensureBuilt(source, v, ctx)
      }
    }
    await publish(sources, lists, ctx)
    let next
    for (const source of sources) {
      const v = splitBuildOrder(lists.get(source.id) ?? []).later.find((x) => isStale(source, x, ctx))
      if (v) {
        next = [source, v]
        break
      }
    }
    if (!next) return
    await ensureBuilt(next[0], next[1], ctx)
  }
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
    attempted: new Set(),
    listFailed: new Set(),
  }
  ctx.state.builds ??= {}
  ctx.state.failed ??= {}
  const sources = await loadSources()
  await removeOrphans(path.join(dataDir, 'builds'), ctx)
  await refreshAll(sources, ctx)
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
