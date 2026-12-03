import assert from 'node:assert/strict'
import { test } from 'node:test'
import { builtFrom, devTag, overLimit } from './dev-images.mjs'

const sha = (c) => c.repeat(40)
const version = (id, ...tags) => ({ id, created_at: `2026-01-${String(id).padStart(2, '0')}T00:00:00Z`, metadata: { container: { tags } } })
const ids = (versions) => versions.map((v) => v.id).sort((a, b) => a - b)

test('labels are lowercased and sanitised', () => {
  assert.equal(devTag('LunarVagabond', 'a1b2c3d'.padEnd(40, '0')), 'lunarvagabond-dev-a1b2c3d')
  assert.equal(devTag('renovate[bot]', sha('a')), 'renovate-bot-dev-aaaaaaa')
  assert.equal(devTag('--A__b--', sha('a')), 'a-b-dev-aaaaaaa')
  assert.ok(devTag('x'.repeat(300), sha('a')).length <= 128)
  assert.throws(() => devTag('[]', sha('a')))
  assert.throws(() => devTag('ann', 'main'))
})

test('keeps two dev images per contributor and never touches other tags', () => {
  const versions = [
    version(1, 'ann-dev-1111111'),
    version(2, 'ann-dev-2222222'),
    version(3, 'ann-dev-3333333'),
    version(4, 'ann-dev-4444444'),
    version(5, 'bob-dev-5555555'),
    version(6, 'ann-dev-6666666', 'main'),
    version(7, 'ann-dev-7777777', 'sha-7777777'),
    version(8, 'ann-dev-8888888', 'bob-dev-8888888'),
    version(9, 'v1.0.0'),
    version(10),
    version(11, 'ann-x-dev-9999999'),
  ]
  // Versions 6 to 8 still count as ann's, so only the newest of them fills the second place.
  assert.deepEqual(ids(overLimit(versions, 'ann-dev-4444444')), [1, 2, 3])
  assert.deepEqual(ids(overLimit(versions.slice(0, 4), 'ann-dev-4444444')), [1, 2])
  assert.deepEqual(ids(overLimit(versions.slice(0, 2), 'ann-dev-2222222')), [])
})

test('the image just pushed survives even when its version is the oldest', () => {
  const versions = [version(1, 'ann-dev-1111111'), version(2, 'ann-dev-2222222'), version(3, 'ann-dev-3333333')]
  assert.deepEqual(ids(overLimit(versions, 'ann-dev-1111111')), [2])
})

test('a closed branch loses only dev-only versions of its commits', () => {
  const versions = [
    version(1, 'ann-dev-aaaaaaa'),
    version(2, 'bob-dev-bbbbbbb'),
    version(3, 'ann-dev-ccccccc'),
    version(4, 'ann-dev-aaaaaaa', 'main'),
    version(5, 'sha-aaaaaaa'),
    version(6),
    version(7, 'ann-dev-bbbbbbb', 'ann-dev-ccccccc'),
  ]
  assert.deepEqual(ids(builtFrom(versions, [sha('a'), sha('b')])), [1, 2])
  assert.deepEqual(builtFrom(versions, []), [])
})
