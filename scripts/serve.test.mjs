import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { slugify } from '../.vitepress/slug.ts'
import { createHandler } from './serve.mjs'

test('heading anchors follow the code hosts', () => {
  assert.equal(slugify('1. Find the release'), '1-find-the-release')
  assert.equal(slugify('locks --watch'), 'locks---watch')
  assert.equal(slugify('The repo_tool marker'), 'the-repo_tool-marker')
  assert.equal(slugify("Across an owner's repositories"), 'across-an-owners-repositories')
  assert.equal(slugify('repository.storage_cap_changed'), 'repositorystorage_cap_changed')
})

test('requests that arrive together all see the version list', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'docs-serve-'))
  await mkdir(path.join(dir, 'server', 'main'), { recursive: true })
  await writeFile(path.join(dir, 'server', 'main', 'index.html'), 'ok')
  await writeFile(path.join(dir, 'versions.json'), JSON.stringify({ products: [{ id: 'server', latest: 'main', versions: [{ id: 'main' }] }] }))
  const server = createServer(createHandler(dir))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const url = `http://127.0.0.1:${server.address().port}/server/main/`
  const codes = await Promise.all(Array.from({ length: 8 }, () => fetch(url).then((r) => r.status)))
  assert.deepEqual(codes, Array(8).fill(200))
})
