// Writes the HTTP API pages for a source with `openapi` (a path in its docs directory): api.md, the Scalar
// reference, and api-operations.md, a searchable list of operations. Both are added to the Reference section.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { regularFile, sourcePage } from './prepare-content.mjs'

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace']
const REFERENCE = 'Reference'
const UNTAGGED = 'Other'

// Scalar's anchor slug: lowercase, letters and digits only, runs of spaces, _ and - as one hyphen.
function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// Scalar's hash for an operation: tag/<tag>/<METHOD><path>, or <METHOD><path> when untagged.
function anchor(tag, method, opPath) {
  const op = `${method.toUpperCase()}${opPath}`
  return tag ? `tag/${slugify(tag)}/${op}` : op
}

// Table cell text: one line, no pipes, no HTML or Vue interpolation.
function cell(text) {
  return text
    .split(/\r?\n/)[0]
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/\{/g, '&#123;')
    .replace(/\|/g, '\\|')
    .trim()
}

function operations(spec) {
  const groups = new Map()
  for (const [opPath, item] of Object.entries(spec.paths ?? {})) {
    for (const method of METHODS) {
      const op = item?.[method]
      if (!op || op['x-internal'] || op['x-scalar-ignore']) continue
      const tags = op.tags?.length ? op.tags : [undefined]
      for (const tag of tags) {
        const key = tag ?? UNTAGGED
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push({ tag, method, path: opPath, summary: op.summary || op.operationId || '' })
      }
    }
  }
  return groups
}

function operationsPage(spec) {
  const out = [
    '---',
    'title: HTTP API operations',
    '---',
    '',
    '# HTTP API operations',
    '',
    `Every operation in the [HTTP API reference](./api), by tag${spec.info?.version ? `, for API version ${cell(String(spec.info.version))}` : ''}.`,
    '',
  ]
  const groups = operations(spec)
  const names = [...groups.keys()].sort((a, b) => (a === UNTAGGED) - (b === UNTAGGED) || a.localeCompare(b))
  for (const name of names) {
    out.push(`## ${cell(name)}`, '', '| Method | Operation | Path |', '| --- | --- | --- |')
    for (const op of groups.get(name)) {
      const text = cell(op.summary) || 'Operation'
      out.push(`| ${op.method.toUpperCase()} | [${text}](./api#${anchor(op.tag, op.method, op.path)}) | \`${op.path}\` |`)
    }
    out.push('')
  }
  return out.join('\n')
}

// The theme shows the reference for `apiSpec` (theme/Layout.vue).
function apiPage(openapi) {
  return [
    '---',
    'title: HTTP API',
    'layout: page',
    'sidebar: false',
    'aside: false',
    'search: false',
    `apiSpec: ${JSON.stringify(openapi)}`,
    '---',
    '',
  ].join('\n')
}

export async function writeApiPages(source, { docsDir, outDir, sidebar, link }) {
  if (!source.openapi) return
  const file = path.join(docsDir, source.openapi)
  if (!(await regularFile(file))) {
    console.warn(`${source.id}: openapi ${source.openapi} not found, no HTTP API pages`)
    return
  }
  for (const page of ['api.md', 'api-operations.md']) {
    if (await regularFile(path.join(outDir, page))) throw new Error(`${source.id}: ${page} exists in the source; it is generated`)
  }
  const spec = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(path.join(outDir, 'api.md'), apiPage(source.openapi))
  await writeFile(path.join(outDir, 'api-operations.md'), sourcePage(operationsPage(spec), 'HTTP API operations'))

  let section = sidebar.find((s) => s.text === REFERENCE)
  if (!section) {
    section = { text: REFERENCE, items: [] }
    sidebar.push(section)
  }
  section.items.push({ text: 'HTTP API', link: link('api.md') }, { text: 'HTTP API operations', link: link('api-operations.md') })
}
