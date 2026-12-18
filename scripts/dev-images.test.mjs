import assert from 'node:assert/strict'
import { test } from 'node:test'
import { childrenOf, devTag, mine, planPrune } from './dev-images.mjs'

const version = (id, ...tags) => ({ id, name: `sha256:${id}`, metadata: { container: { tags } } })
const ids = (versions) => versions.map((v) => v.id).sort((a, b) => a - b)

test('the tag is the lowercased, sanitised login plus -dev', () => {
  assert.equal(devTag('LunarVagabond'), 'lunarvagabond-dev')
  assert.equal(devTag('renovate[bot]'), 'renovate-bot-dev')
  assert.equal(devTag('--A__b--'), 'a-b-dev')
  assert.ok(devTag('x'.repeat(300)).length <= 128)
  assert.throws(() => devTag('[]'))
})

test('the previous image of the tag goes, the new one stays', () => {
  const versions = [version(1), version(2, 'ann-dev')]
  assert.deepEqual(ids(planPrune(versions, 'ann-dev', new Set([1]))), [1])
  assert.deepEqual(planPrune([version(2, 'ann-dev')], 'ann-dev', new Set([2])), [])
})

test('legacy hash tags go, other tags and people are never touched', () => {
  const versions = [
    version(1, 'ann-dev-1111111'),
    version(2, 'ann-dev'),
    version(3, 'bob-dev'),
    version(4, 'ann-x-dev'),
    version(5, 'ann-dev-2222222', 'main'),
    version(6, 'v1.0.0'),
    version(7, 'ann-dev-3333333', 'bob-dev'),
    version(8),
  ]
  assert.deepEqual(ids(planPrune(versions, 'ann-dev', new Set())), [1])
  assert.deepEqual(ids(mine(versions, 'ann')), [1, 2])
})

test('only untagged children of an index are returned', () => {
  const versions = [version(31), version(32), version(33, 'v1.0.0'), version(34)]
  const index = { manifests: [{ digest: 'sha256:31' }, { digest: 'sha256:33' }, { digest: 'sha256:32' }] }
  assert.deepEqual(ids(childrenOf(index, versions)), [31, 32])
})
