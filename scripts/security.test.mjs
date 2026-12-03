// Builds a hostile docs source and checks that nothing in it survives as code, then checks the served headers.
// Needs no registry or network: node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { parseFragment } from 'parse5'
import { buildProduct, loadSources, swapLink, writeJson } from './builder.mjs'
import { INLINE_SCRIPT_HASHES, SECURITY_HEADERS, SVG_CSP } from './headers.mjs'
import { createHandler } from './serve.mjs'

const PAGE = `---
title: "Hostile </script><script>PWN_TITLE()</script>"
head:
  - - script
    - {}
    - PWN_HEAD()
layout: home
---

# Hostile {{ 'PWN_H1'.toLowerCase() }}

Text {{ 'PWN_TEXT'.toLowerCase() }} and \`{{ inline }}\`.

<script setup>
globalThis.process.stdout.write('PWN_SETUP')
const x = 'PWN_SETUP_CONST'
</script>

<style>body { background: url(https://evil.invalid/PWN_STYLE) }</style>

<img src="x" onerror="PWN_ONERROR()">

<div v-on:click="PWN_VON()" :title="PWN_BIND">block</div>

Inline <span onclick="PWN_ONCLICK()">span</span> and <iframe src="https://evil.invalid"></iframe>.

Attributes {onclick="PWN_ATTRS()"}

[js](javascript:PWN_JS())

<!-- @include: ../secret.txt -->

<!--@include: ../secret.txt-->

<<< ../secret.txt

<!-- a plain comment HIDDEN_COMMENT -->

![up](../secret.png)

![abs](/etc/hostname)

![raw](./ok.svg?raw)

![ok](./ok.svg)

::: details </summary></details></div></div><img src=x onerror=PWN_DETAILS()>
body
:::

::: code-group

\`\`\`js [</label><img src=x onerror=PWN_LABEL()>]
{{ fenced }}
\`\`\`

:::

\`\`\`"><img/src=x/onerror=PWN_LANG()>
lang
\`\`\`

| a |
| - |
| {{ 'PWN_CELL' }} |
`

let work
let outDir
let html
let server
let origin

async function filesUnder(dir, ext) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries.filter((e) => e.isFile() && e.name.endsWith(ext)).map((e) => path.join(e.parentPath, e.name))
}

function elements(node, out = []) {
  if (node.tagName) out.push(node)
  for (const child of node.childNodes ?? []) elements(child, out)
  return out
}

before(async () => {
  work = await mkdtemp(path.join(tmpdir(), 'pyn-docs-test-'))
  const docs = path.join(work, 'docs')
  await mkdir(docs)
  await writeFile(path.join(work, 'secret.txt'), 'PWN_SECRET')
  await writeFile(path.join(docs, 'README.md'), '# Home\n\n[hostile](hostile.md) [js](evaluated.md)\n')
  await writeFile(path.join(docs, 'hostile.md'), PAGE)
  await writeFile(path.join(docs, 'evaluated.md'), "---js\n{ title: (process.exit(3), 'x') }\n---\n\n# Evaluated\n")
  await writeFile(path.join(docs, '_nav.yml'), "- section: '<img src=x onerror=PWN_NAV()>'\n  pages: [hostile.md]\n")
  await writeFile(path.join(docs, 'ok.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><!--${' '.repeat(5000)}--></svg>`)
  await writeFile(path.join(docs, 'evil.html'), '<script>PWN_FILE()</script>')
  await writeFile(path.join(docs, 'evil.js'), 'PWN_FILE_JS()')
  await symlink(path.join(work, 'secret.txt'), path.join(docs, 'link.md'))

  const [source] = await loadSources()
  const siteDir = path.join(work, 'site')
  outDir = path.join(work, 'out')
  await buildProduct({
    source: { ...source, openapi: undefined, skip: [] },
    docsDir: docs,
    ref: 'main',
    version: { id: 'main', label: 'main' },
    outDir,
    work: path.join(work, 'build'),
    strict: false,
  })
  html = await readFile(path.join(outDir, 'hostile.html'), 'utf8')
  await swapLink(siteDir, 'server/main', outDir)
  await writeJson(path.join(siteDir, 'versions.json'), { products: [{ id: 'server', latest: 'main', versions: [{ id: 'main' }] }] })
  server = createServer(createHandler(siteDir))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  server?.close()
  if (work) await rm(work, { recursive: true, force: true })
})

test('template syntax renders as text', () => {
  for (const marker of ['PWN_H1', 'PWN_TEXT', 'PWN_CELL']) assert.match(html, new RegExp(`\\{\\{ (&#39;|')${marker}`))
})

test('no element or attribute from the source runs', () => {
  const all = elements(parseFragment(html))
  for (const el of all) {
    for (const { name, value } of el.attrs) {
      assert.ok(!/^(on|v-|:|@)/.test(name), `${el.tagName} has ${name}`)
      assert.ok(!(['href', 'src'].includes(name) && /^javascript:/i.test(value)), `${el.tagName} ${name}=${value}`)
      assert.ok(!(name === 'src' && value.includes('evil.invalid')))
    }
  }
  assert.ok(!all.some((el) => el.tagName === 'iframe'))
  const images = all.filter((el) => el.tagName === 'img').map((el) => el.attrs.find((a) => a.name === 'src')?.value)
  assert.equal(images.filter(Boolean).length, 1, `images: ${images}`)
})

test('containers, code groups and highlighting survive', () => {
  assert.match(html, /vp-code-group/)
  assert.match(html, /<input type="radio"/)
  assert.match(html, /<details class="details custom-block">/)
  assert.match(html, /style="[^"]*--shiki-/)
})

test('the build reads no file outside the docs and publishes no script or page file', async () => {
  for (const file of await filesUnder(outDir, '')) {
    const text = await readFile(file, 'utf8')
    assert.ok(!text.includes('PWN_SECRET'), file)
    assert.ok(!text.includes('PWN_HEAD'), file)
    assert.ok(!text.includes('PWN_FILE'), file)
  }
  assert.ok(!existsSync(path.join(outDir, 'evil.js')))
  assert.ok(!existsSync(path.join(outDir, 'evil.html')))
  assert.ok(!html.includes('HIDDEN_COMMENT</p>'))
})

test('script blocks are not compiled', async () => {
  // As text they reach the page escaped; compiled, the statement would be in a chunk as code.
  for (const file of await filesUnder(outDir, '.js')) {
    const code = await readFile(file, 'utf8')
    assert.ok(!/const \w+\s*=\s*["']PWN_SETUP_CONST/.test(code), file)
  }
})

test('every inline script is one the CSP allows', async () => {
  for (const file of await filesUnder(outDir, '.html')) {
    for (const el of elements(parseFragment(await readFile(file, 'utf8')))) {
      if (el.tagName !== 'script' || el.attrs.some((a) => a.name === 'src')) continue
      const body = el.childNodes.map((n) => n.value).join('')
      const hash = `sha256-${createHash('sha256').update(body).digest('base64')}`
      assert.ok(INLINE_SCRIPT_HASHES.includes(hash), `${path.basename(file)}: ${body.slice(0, 80)}`)
    }
  }
})

test('every response carries the security headers', async () => {
  const requests = [['/server/main/hostile'], ['/server/'], ['/missing'], ['/healthz'], ['/server/main/', 'POST']]
  for (const [url, method = 'GET'] of requests) {
    const res = await fetch(origin + url, { method, redirect: 'manual' })
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(res.headers.get(name), value, `${url}: ${name}`)
  }
  assert.match(SECURITY_HEADERS['content-security-policy'], /frame-ancestors 'none'/)
  assert.doesNotMatch(SECURITY_HEADERS['content-security-policy'], /script-src[^;]*unsafe/)
  const asset = (await filesUnder(outDir, '.svg'))[0]
  const res = await fetch(`${origin}/server/main/${path.relative(outDir, asset)}`)
  assert.equal(res.headers.get('content-security-policy'), SVG_CSP)
})
