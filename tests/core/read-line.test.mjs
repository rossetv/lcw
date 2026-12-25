import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { begin } from './helpers.mjs'
import { hunting, sweep } from './sweep-kit.mjs'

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
  const mark = await t.cli('pause', 'mark')
  assert.equal(mark.code, 0, mark.out + mark.err)
  assert.doesNotMatch(mark.out, /Read: /, 'a pause at the usage mark is not pointed to what ends its resume')
  assert.deepEqual(reads(await t.cli('pause', 'human')), ['when/stopped.md'])
  assert.deepEqual(reads(await t.cli('pause')), ['when/stopped.md'])
  assert.deepEqual(reads(await t.cli('stop')), ['when/stopped.md'])
})

test('a move refused after its stage is found names nothing', async () => {
  const t = await sweep()
  const r = await t.cli('stage', 'Hunt') // the charter has not been put to the person yet
  assert.notEqual(r.code, 0, r.out)
  assert.doesNotMatch(r.out + r.err, /Read: /)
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

test('setting the pull request choice says to read its file now, and after a compaction', async () => {
  const t = await hunting()
  const set = await t.cli('set', 'sweep.prs=merged')
  assert.ok(set.out.includes(`${TEXT}sweep/merged.md: read it now, and again after a compaction`), set.out)
})

test('a wave\'s start says to read the choice\'s file if it has not been, and after a compaction', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=end')
  await t.cli('wave', 'add', '1')
  const first = await t.start()
  assert.ok(first.out.includes(`${TEXT}sweep/end.md: read it if you have not, and again after a compaction`), first.out)
})

test('stopping a sweep with one pull request at the end says where that pull request is still owed', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=end')
  const r = await t.cli('stop')
  assert.ok(r.out.includes(`${TEXT}sweep/end.md`), r.out)
  assert.match(r.out, /stop --pr can no longer record/)
})
