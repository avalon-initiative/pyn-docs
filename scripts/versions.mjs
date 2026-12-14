// Pure version rules: which release tags become versions, how they are ordered and listed, and the build order.

const FULL = /^\d+\.\d+\.\d+$/
const LEGACY = /^\d+\.\d+$/

export function versionNumber(v) {
  return v.split('.').map(Number)
}

export function compareParts(a, b) {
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

// Which tag stands for a number: the highest -hotfix[.N], else the plain tag, else the best-ranked other suffix.
function compareTags(a, b) {
  const ha = /^hotfix(?:\.(\d+))?$/.exec(a.pre)
  const hb = /^hotfix(?:\.(\d+))?$/.exec(b.pre)
  if (ha || hb) return !ha ? -1 : !hb ? 1 : Number(ha[1] ?? 0) - Number(hb[1] ?? 0)
  return comparePre(a.pre, b.pre)
}

// One version per X.Y.Z at or above minVersion, newest first; source.keep limits how many of the newest are kept.
export function releases(source, tags) {
  const pattern = new RegExp(source.tags)
  const min = versionNumber(String(source.minVersion ?? '0.0'))
  const numbers = new Map()
  for (const [tag, commit] of tags) {
    const g = pattern.exec(tag)?.groups
    if (!g) continue
    const parts = [Number(g.major), Number(g.minor), Number(g.patch ?? 0)]
    if (compareParts(parts.slice(0, 2), min) < 0) continue
    const id = parts.join('.')
    const cand = { id, tag, commit, pre: g.pre ?? '' }
    const best = numbers.get(id)
    if (!best || compareTags(cand, best) > 0) numbers.set(id, cand)
  }
  const list = [...numbers.values()].sort((a, b) => compareParts(versionNumber(b.id), versionNumber(a.id)))
  const keep = Number(source.keep)
  return Number.isInteger(keep) && keep > 0 ? list.slice(0, keep) : list
}

// Wanted versions are the releases newest first, then main. The first pass builds main and the newest release.
export function splitBuildOrder(list) {
  const newest = list.find((v) => !v.unreleased)
  const first = list.filter((v) => v.unreleased || v === newest)
  return { first, later: list.filter((v) => !first.includes(v)) }
}

// A version of an older layout (X.Y, the newest patch of a line) stays listed only until a full version of its line is built.
export function isSuperseded(id, builtIds) {
  return LEGACY.test(id) && builtIds.some((b) => b.startsWith(`${id}.`))
}

export function orderVersions(builds) {
  const ids = Object.keys(builds)
  return ids
    .filter((id) => !isSuperseded(id, ids))
    .map((id) => ({ id, label: builds[id].label, ...(builds[id].unreleased ? { unreleased: true } : { tag: builds[id].ref }) }))
    .sort((a, b) => (a.unreleased ? -1 : b.unreleased ? 1 : compareParts(versionNumber(b.id), versionNumber(a.id))))
}

// versions.json: only versions that are built (`exists` says whether a build is being served).
export function siteIndex(sources, builds, exists) {
  const products = []
  for (const source of sources) {
    const built = Object.fromEntries(Object.entries(builds[source.id] ?? {}).filter(([id]) => exists(source.id, id)))
    const versions = orderVersions(built)
    if (!versions.length) continue
    const latest = versions.find((v) => !v.unreleased)?.id ?? versions[0].id
    products.push({ id: source.id, name: source.name, latest, versions })
  }
  return { products }
}

// The newest listed X.Y.Z of an X.Y line, for the old /<product>/<X.Y>/ links.
export function lineTarget(versions, line) {
  if (!LEGACY.test(line)) return null
  return versions.find((v) => FULL.test(v.id) && v.id.startsWith(`${line}.`))?.id ?? null
}
