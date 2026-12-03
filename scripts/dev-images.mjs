// Dev image labels and cleanup for .github/workflows/dev-image.yml.
// Usage: node scripts/dev-images.mjs tag | prune | close
import { appendFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const DEV_TAG = /^([a-z0-9]+(?:-[a-z0-9]+)*)-dev-([0-9a-f]{7})$/
const KEEP = 2

export function devTag(login, sha) {
  // Truncated so the whole tag stays well under the registry's 128 characters.
  const name = login.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 100).trim().replaceAll(' ', '-')
  if (!name || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('cannot form a dev tag')
  return `${name}-dev-${sha.slice(0, 7)}`
}

const tagsOf = (version) => version.metadata?.container?.tags ?? []

// Only a version whose every tag is a dev tag chosen for removal: deleting a version removes all its tags.
function removable(versions, chosen) {
  return versions.filter((v) => tagsOf(v).length > 0 && tagsOf(v).every((t) => DEV_TAG.test(t) && chosen(t, v)))
}

/** Versions beyond the contributor's newest two; `current`, just pushed, is always one of the two. */
export function overLimit(versions, current) {
  const contributor = DEV_TAG.exec(current)[1]
  const own = (tag) => DEV_TAG.exec(tag)?.[1] === contributor
  const others = versions
    .filter((v) => !tagsOf(v).includes(current) && tagsOf(v).some(own))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)
  const old = new Set(others.slice(KEEP - 1).map((v) => v.id))
  return removable(versions, (tag, v) => own(tag) && old.has(v.id))
}

/** Versions built from any of the given commits. */
export function builtFrom(versions, shas) {
  const short = new Set(shas.map((sha) => sha.slice(0, 7)))
  return removable(versions, (tag) => short.has(DEV_TAG.exec(tag)[2]))
}

async function api(url, method = 'GET') {
  const res = await fetch(`https://api.github.com${url}`, {
    method,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
  })
  // Already deleted by a concurrent run.
  if (method === 'DELETE' && res.status === 404) return null
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
  return res.status === 204 ? null : res.json()
}

async function all(url, pick = (body) => body) {
  const out = []
  for (let page = 1; ; page++) {
    const items = pick(await api(`${url}${url.includes('?') ? '&' : '?'}per_page=100&page=${page}`))
    out.push(...items)
    if (items.length < 100) return out
  }
}

// Every commit this workflow ran on for the branch, which includes ones since force-pushed away.
async function branchCommits(repo, branch) {
  const url = `/repos/${repo}/actions/workflows/dev-image.yml/runs?branch=${encodeURIComponent(branch)}`
  const runs = await all(url, (body) => body.workflow_runs)
  return runs.filter((run) => run.head_repository?.full_name === repo).map((run) => run.head_sha)
}

async function main(command) {
  const env = process.env
  if (command === 'tag') {
    const tag = devTag(env.CONTRIBUTOR, env.HEAD_SHA)
    await appendFile(env.GITHUB_OUTPUT, `tag=${tag}\n`)
    return
  }
  if (command !== 'prune' && command !== 'close') throw new Error('usage: dev-images.mjs tag | prune | close')

  const [owner, name] = env.GITHUB_REPOSITORY.split('/')
  const base = `/orgs/${owner}/packages/container/${name}/versions`
  const shas = command === 'close' ? await branchCommits(env.GITHUB_REPOSITORY, env.BRANCH) : []
  const versions = await all(base)
  const doomed = command === 'prune' ? overLimit(versions, env.TAG) : builtFrom(versions, shas)
  for (const version of doomed) {
    await api(`${base}/${version.id}`, 'DELETE')
    console.log(`removed ${tagsOf(version).join(', ')}`)
  }
  if (doomed.length === 0) console.log('nothing to remove')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv[2])
