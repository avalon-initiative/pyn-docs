// One dev image per contributor for .github/workflows/dev-image.yml.
// Usage: node scripts/dev-images.mjs tag | snapshot | prune
import { appendFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const DEV_TAG = /^([a-z0-9]+(?:-[a-z0-9]+)*)-dev(?:-[0-9a-f]{7})?$/
const INDEX_TYPES = 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json'

export function devTag(login) {
  // Truncated so the whole tag stays well under the registry's 128 characters.
  const name = login.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 100).trim().replaceAll(' ', '-')
  if (!name) throw new Error('cannot form a dev tag')
  return `${name}-dev`
}

const tagsOf = (version) => version.metadata?.container?.tags ?? []

/** Versions whose every tag is one of the contributor's dev tags (deleting a version removes all its tags). */
export function mine(versions, contributor) {
  return versions.filter((v) => tagsOf(v).length > 0 && tagsOf(v).every((t) => DEV_TAG.exec(t)?.[1] === contributor))
}

/** The versions that held the dev tag before this build (now untagged) plus legacy hash-tagged ones; never the one holding `tag`. */
export function planPrune(versions, tag, oldIds) {
  const contributor = DEV_TAG.exec(tag)[1]
  const legacy = new Set(mine(versions, contributor).map((v) => v.id))
  return versions.filter((v) => !tagsOf(v).includes(tag) && (oldIds.has(v.id) || legacy.has(v.id)))
}

/** Untagged versions holding the manifests an image index lists (platform images, attestations). */
export function childrenOf(index, versions) {
  const digests = new Set((index.manifests ?? []).map((m) => m.digest))
  return versions.filter((v) => digests.has(v.name) && tagsOf(v).length === 0)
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

async function all(url) {
  const out = []
  for (let page = 1; ; page++) {
    const items = await api(`${url}?per_page=100&page=${page}`)
    out.push(...items)
    if (items.length < 100) return out
  }
}

async function indexOf(owner, name, digest) {
  const res = await fetch(`https://ghcr.io/v2/${owner}/${name}/manifests/${digest}`, {
    headers: { authorization: `Bearer ${Buffer.from(process.env.GITHUB_TOKEN).toString('base64')}`, accept: INDEX_TYPES },
  })
  return res.ok ? res.json() : {}
}

async function main(command) {
  const env = process.env
  const tag = devTag(env.CONTRIBUTOR)
  if (command === 'tag') {
    await appendFile(env.GITHUB_OUTPUT, `tag=${tag}\n`)
    return
  }
  if (command !== 'snapshot' && command !== 'prune') throw new Error('usage: dev-images.mjs tag | snapshot | prune')

  const [owner, name] = env.GITHUB_REPOSITORY.split('/')
  const base = `/orgs/${owner}/packages/container/${name}/versions`
  const versions = await all(base)
  if (command === 'snapshot') {
    const ids = mine(versions, DEV_TAG.exec(tag)[1]).map((v) => v.id)
    await appendFile(env.GITHUB_OUTPUT, `old=${JSON.stringify(ids)}\n`)
    return
  }
  const doomed = planPrune(versions, tag, new Set(JSON.parse(env.OLD || '[]')))
  const children = []
  for (const version of doomed) children.push(...childrenOf(await indexOf(owner, name, version.name), versions))
  for (const version of [...doomed, ...children]) {
    await api(`${base}/${version.id}`, 'DELETE')
    console.log(`removed ${tagsOf(version).join(', ') || version.name}`)
  }
  if (doomed.length === 0) console.log('nothing to remove')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv[2])
