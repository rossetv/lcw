import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { begin } from './helpers.mjs'
import { hunting } from './sweep-kit.mjs'

const TEXT = fileURLToPath(new URL('../../skills/lcw/', import.meta.url))
const reads = (r) => {
  assert.equal(r.code, 0, r.out + r.err)
  const lines = r.out.split('\n').filter((l) => l.startsWith('Read: '))
  assert.equal(lines.length, 1, r.out)
  return lines[0].slice('Read: '.length).split(', ').map((p) => p.startsWith(TEXT) ? p.slice(TEXT.length) : p)
}

test('a build is pointed to each stage\'s files at its start, on each move and in status, and to the stopped file on pause and stop', async () => {
  const t = await begin()
  assert.deepEqual(reads(await t.cli('status')), ['build/brainstorm.md'])
  assert.deepEqual(reads(await t.cli('stage', 'Spec')), ['build/spec.md'])
  assert.deepEqual(reads(await t.cli('stage', 'Plan')), ['stages/plan.md', 'build/plan.md'])
  assert.deepEqual(reads(await t.cli('status')), ['stages/plan.md', 'build/plan.md'])
  assert.doesNotMatch((await t.cli('stage', 'Charter')).out, /Read: /, 'a refused move names nothing')
  assert.deepEqual(reads(await t.cli('pause')), ['when/stopped.md'])
  assert.deepEqual(reads(await t.cli('stop')), ['when/stopped.md'])
})

test('a sweep is pointed to its own files, its pull request choice\'s, and each open wave\'s stage', async () => {
  const t = await hunting()
  assert.deepEqual(reads(t.started), ['sweep/sweep.md', 'sweep/charter.md'])
  assert.deepEqual(reads(await t.cli('stage', 'Hunt')), ['sweep/hunt.md'])
  for (const prs of ['merged', 'end', 'stacked']) {
    const set = await t.cli('set', `sweep.prs=${prs}`)
    assert.ok(set.out.includes(`${TEXT}sweep/${prs}.md`), set.out)
  }
  await t.cli('wave', 'add', '1', '1')
  const first = await t.start()
  assert.deepEqual(reads(first), ['stages/plan.md', 'sweep/plan.md'])
  assert.ok(first.out.includes(`${TEXT}sweep/stacked.md`), first.out)
  assert.deepEqual(reads(await t.cli('stage', 'Build', '--wave', '1')), ['stages/build.md', 'sweep/build.md'])
  await t.start()
  assert.deepEqual(reads(await t.cli('status')), ['sweep/sweep.md', 'sweep/stacked.md', 'stages/plan.md', 'sweep/plan.md', 'stages/build.md', 'sweep/build.md'])
})
