import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createHandler } from './serve.mjs'
import { lineTarget, releases, siteIndex, splitBuildOrder } from './versions.mjs'

const source = { tags: '^v(?<major>\\d+)\\.(?<minor>\\d+)\\.(?<patch>\\d+)(?:-(?<pre>[0-9A-Za-z.-]+))?$', minVersion: '0.2' }
const tagMap = (...names) => names.map((n, i) => [n, `c${i}`])
const ids = (list) => list.map((r) => r.id)

test('every release from minVersion up is a version with its full number, newest first', () => {
  const list = releases(source, tagMap('v0.1.9', 'v0.2.0', 'v0.4.5', 'v0.4.10', 'v0.4.9', 'v1.0.0', 'nightly'))
  assert.deepEqual(ids(list), ['1.0.0', '0.4.10', '0.4.9', '0.4.5', '0.2.0'])
})

test('a hotfix tag outranks the plain tag of the same number, the highest hotfix wins', () => {
  const pick = (...names) => releases(source, tagMap(...names)).map((r) => r.tag)
  assert.deepEqual(pick('v0.4.7', 'v0.4.7-hotfix'), ['v0.4.7-hotfix'])
  assert.deepEqual(pick('v0.4.7-hotfix', 'v0.4.7'), ['v0.4.7-hotfix'])
  assert.deepEqual(pick('v0.4.7', 'v0.4.7-hotfix', 'v0.4.7-hotfix.2', 'v0.4.7-hotfix.10', 'v0.4.7-hotfix.3'), ['v0.4.7-hotfix.10'])
  assert.deepEqual(pick('v0.4.7-hotfix', 'v0.4.7-hotfix.1'), ['v0.4.7-hotfix.1'])
})

test('other suffixes name a release: shown as X.Y.Z, the plain tag preferred', () => {
  const list = releases(source, tagMap('v0.3.0-alpha', 'v0.4.0-Secure-by-default', 'v0.4.0', 'v0.5.0-testing', 'v0.5.0-alpha'))
  assert.deepEqual(ids(list), ['0.5.0', '0.4.0', '0.3.0'])
  assert.deepEqual(list.map((r) => r.tag), ['v0.5.0-testing', 'v0.4.0', 'v0.3.0-alpha'])
})

test('keep limits the newest releases, unset keeps all', () => {
  const tags = tagMap('v0.2.0', 'v0.3.0', 'v0.4.0', 'v0.4.1')
  assert.deepEqual(ids(releases({ ...source, keep: 2 }, tags)), ['0.4.1', '0.4.0'])
  assert.equal(releases(source, tags).length, 4)
})

test('the first build covers main and the newest release only', () => {
  const list = [{ id: '0.4.2' }, { id: '0.4.1' }, { id: '0.3.0' }, { id: 'main', unreleased: true }]
  const { first, later } = splitBuildOrder(list)
  assert.deepEqual(first.map((v) => v.id), ['0.4.2', 'main'])
  assert.deepEqual(later.map((v) => v.id), ['0.4.1', '0.3.0'])
})

test('the index lists only built versions, newest release as latest, and hides a superseded X.Y build', () => {
  const builds = {
    server: {
      main: { label: 'main', unreleased: true },
      '0.4.2': { label: '0.4.2', ref: 'v0.4.2' },
      '0.4': { label: '0.4', ref: 'v0.4.1' },
      '0.3': { label: '0.3', ref: 'v0.3.0' },
      '0.2.0': { label: '0.2.0', ref: 'v0.2.0' },
    },
  }
  const built = new Set(['server/main', 'server/0.4.2', 'server/0.4', 'server/0.3'])
  const index = siteIndex([{ id: 'server', name: 'Server' }], builds, (id, v) => built.has(`${id}/${v}`))
  assert.equal(index.products[0].latest, '0.4.2')
  assert.deepEqual(index.products[0].versions.map((v) => v.id), ['main', '0.4.2', '0.3'])
})

test('lineTarget finds the newest release of an X.Y line', () => {
  const versions = [{ id: 'main' }, { id: '0.4.10' }, { id: '0.4.2' }, { id: '0.3.1' }]
  assert.equal(lineTarget(versions, '0.4'), '0.4.10')
  assert.equal(lineTarget(versions, '0.5'), null)
  assert.equal(lineTarget(versions, '0.4.2'), null)
  assert.equal(lineTarget(versions, 'main'), null)
})

test('/<product>/<X.Y>/<page> redirects to the newest X.Y.Z, keeping path and query', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'docs-line-'))
  await mkdir(path.join(dir, 'server', '0.4.7'), { recursive: true })
  await writeFile(path.join(dir, 'versions.json'), JSON.stringify({ products: [{ id: 'server', latest: '0.4.7', versions: [{ id: '0.4.7' }, { id: '0.4.5' }, { id: '0.3.0' }] }] }))
  const server = createServer(createHandler(dir))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const get = (p) => fetch(`http://127.0.0.1:${server.address().port}${p}`, { redirect: 'manual' })
  const r = await get('/server/0.4/concepts/locks?x=1#a')
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('location'), '/server/0.4.7/concepts/locks?x=1')
  assert.equal((await get('/server/0.3/')).headers.get('location'), '/server/0.3.0/')
  assert.equal((await get('/server/0.9/')).status, 404)
})

// refreshAll with the git listing and the builds replaced.
async function runRefresh({ lists, onBuild, onLanding, legacy, failing, transient = false, interrupted, retry = true }) {
  const data = await mkdtemp(path.join(tmpdir(), 'docs-refresh-'))
  process.env.PYN_DOCS_DATA = data
  const { refreshAll } = await import('./refresh.mjs?' + data)
  const siteDir = path.join(data, 'site')
  await mkdir(siteDir, { recursive: true })
  const built = []
  let call = 0
  const state = { builds: {}, failed: {}, ...(interrupted ? { interrupted } : {}) }
  if (legacy) {
    const dir = path.join(data, 'builds', 'server', `${legacy}-old`)
    await mkdir(dir, { recursive: true })
    await mkdir(path.join(siteDir, 'server'), { recursive: true })
    await symlink(dir, path.join(siteDir, 'server', legacy))
    state.builds.server = { [legacy]: { key: 'old', label: legacy, ref: `v${legacy}.1`, dir } }
  }
  const ctx = {
    local: false,
    retry,
    siteDir,
    stateFile: path.join(data, 'state.json'),
    site: 's',
    state,
    failures: 0,
    attempted: new Set(),
    listFailed: new Set(),
    deps: {
      wanted: async () => lists(call),
      buildVersion: async (src, v) => {
        built.push(v.id)
        if (failing?.includes(v.id)) throw Object.assign(new Error('boom'), { transient })
        const dir = path.join(data, 'builds', src.id, v.id)
        await mkdir(dir, { recursive: true })
        await mkdir(path.join(siteDir, src.id), { recursive: true })
        await rm(path.join(siteDir, src.id, v.id), { force: true })
        await writeFile(path.join(dir, 'x'), '')
        await symlink(dir, path.join(siteDir, src.id, v.id))
        call++
        await onBuild?.(v.id, built)
        return { dir, commit: v.commit }
      },
      refreshLanding: async () => onLanding?.(JSON.parse(await readFile(path.join(siteDir, 'versions.json'), 'utf8')), built.slice()),
    },
  }
  await refreshAll([{ id: 'server', name: 'Server', local: { env: 'NONE_SET_X' }, git: 'x', branch: 'main', docs: 'docs', tags: 'x', web: 'w', issueUrl: 'i', fileUrl: 'f', fallbackNav: 'n' }], ctx)
  const listed = JSON.parse(await readFile(path.join(siteDir, 'versions.json'), 'utf8')).products[0].versions.map((x) => x.id)
  const there = new Set(['0.3', '0.4', '0.3.0'].filter((id) => existsSync(path.join(siteDir, 'server', id))))
  const exists = (id) => there.has(id)
  await rm(data, { recursive: true, force: true })
  return { built, ctx, listed, exists }
}

const v = (id, commit = id) => ({ id, label: id, ref: id === 'main' ? 'main' : `v${id}`, commit, ...(id === 'main' ? { unreleased: true } : {}) })

test('a cold start builds main and the newest release, publishes, then backfills newest first', async () => {
  const landings = []
  const { built } = await runRefresh({
    lists: () => [v('0.4.2'), v('0.4.1'), v('0.3.0'), v('main')],
    onLanding: (index, builtSoFar) => landings.push({ listed: index.products[0].versions.map((x) => x.id), built: builtSoFar }),
  })
  assert.deepEqual(built, ['0.4.2', 'main', '0.4.1', '0.3.0'])
  assert.deepEqual(landings[0], { listed: ['main', '0.4.2'], built: ['0.4.2', 'main'] })
  // After each backfill build the index lists exactly what is built.
  assert.deepEqual(landings.at(-1).listed, ['main', '0.4.2', '0.4.1', '0.3.0'])
  for (const l of landings) assert.deepEqual([...l.listed].sort(), [...l.built].sort())
})

test('a new commit on main during the backfill is built before the next older release', async () => {
  const { built } = await runRefresh({
    lists: (call) => [v('0.4.2'), v('0.4.1'), v('0.3.0'), v('main', call < 3 ? 'a' : 'b')],
  })
  assert.deepEqual(built, ['0.4.2', 'main', '0.4.1', 'main', '0.3.0'])
})

test('a new release tag during the backfill is built first', async () => {
  const old = [v('0.4.2'), v('0.4.1'), v('0.3.0'), v('main')]
  const { built } = await runRefresh({ lists: (call) => (call < 3 ? old : [v('0.4.3'), ...old]) })
  assert.deepEqual(built, ['0.4.2', 'main', '0.4.1', '0.4.3', '0.3.0'])
})

test('an X.Y build from the old layout is removed only once its replacement is served', async () => {
  const lists = () => [v('0.4.2'), v('0.3.0'), v('main')]
  const ok = await runRefresh({ lists, legacy: '0.3' })
  assert.deepEqual(ok.listed, ['main', '0.4.2', '0.3.0'])
  assert.equal(ok.exists('0.3'), false)
  // 0.3.0 is built after 0.4.2, and the old 0.3 stays listed until then.
  const failed = await runRefresh({ lists, legacy: '0.3', failing: ['0.3.0'] })
  assert.deepEqual(failed.listed, ['main', '0.4.2', '0.3'])
  assert.equal(failed.exists('0.3'), true)
})

test('a failed fetch is tried again on the next pass, a failed build is not', async () => {
  const lists = () => [v('0.4.2'), v('0.3.0'), v('main')]
  const fetch = await runRefresh({ lists, failing: ['0.3.0'], transient: true })
  assert.deepEqual(fetch.ctx.state.failed, {})
  const build = await runRefresh({ lists, failing: ['0.3.0'] })
  assert.deepEqual(build.ctx.state.failed, { 'server/0.3.0': '0.3.0:s' })
  assert.deepEqual(build.ctx.state.interrupted, {})
})

test('a build that stopped the process twice no longer holds up the others', async () => {
  const lists = () => [v('0.4.2'), v('0.4.1'), v('0.3.0'), v('main')]
  const at = (times) => ({ 'server/0.4.1': { key: '0.4.1:s', times } })
  assert.deepEqual((await runRefresh({ lists, retry: false, interrupted: at(1) })).built, ['0.4.2', 'main', '0.4.1', '0.3.0'])
  assert.deepEqual((await runRefresh({ lists, retry: false, interrupted: at(2) })).built, ['0.4.2', 'main', '0.3.0'])
})

test('builds left behind by a stopped process are removed, used and served ones stay', async (t) => {
  const data = await mkdtemp(path.join(tmpdir(), 'docs-orphans-'))
  t.after(() => rm(data, { recursive: true, force: true }))
  const { removeOrphans } = await import('./refresh.mjs')
  const builds = path.join(data, 'builds')
  const siteDir = path.join(data, 'site')
  for (const name of ['used', 'served', 'orphan']) await mkdir(path.join(builds, 'server', name), { recursive: true })
  await mkdir(path.join(siteDir, 'server'), { recursive: true })
  await symlink('../../builds/server/served', path.join(siteDir, 'server', '0.4.1'))
  await removeOrphans(builds, { siteDir, state: { builds: { server: { '0.4.2': { dir: path.join(builds, 'server', 'used') } } } } })
  assert.deepEqual(['used', 'served', 'orphan'].map((name) => existsSync(path.join(builds, 'server', name))), [true, true, false])
})

test('redirects keep escaped characters escaped', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'docs-redirect-'))
  await writeFile(path.join(dir, 'versions.json'), JSON.stringify({ products: [{ id: 'server', latest: '0.4.7', versions: [{ id: '0.4.7' }] }] }))
  const server = createServer(createHandler(dir))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  for (const page of ['a%3Fb', '%E2%82%AC', '%0D%0AX%3A1', 'concepts/locks?x=1']) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/server/0.4/${page}`, { redirect: 'manual' })
    assert.equal(res.status, 302)
    assert.equal(res.headers.get('location'), `/server/0.4.7/${page}`)
  }
})
