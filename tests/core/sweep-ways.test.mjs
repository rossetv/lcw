import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { git, cli, tmp, REVIEWER } from './helpers.mjs'
import { hunting, commit, fakeGh } from './sweep-kit.mjs'
import { buildView, renderCard } from '../../lib/card.mjs'
import { toPlain } from '../../lib/paint.mjs'

const STACKED_FILE = /skills\/lcw\/sweep\/stacked\.md/

/** Records every fix of wave n as passed, one added where it has none: what a wave in Review needs before it ships. */
async function passed(t, n) {
  const ids = () => t.state().sweep.waves[n - 1].requirements.map((r) => r.id)
  if (!ids().length) await t.on(n, 'req', 'add', `F${n}`, 'fix')
  for (const id of ids()) await t.on(n, 'req', id, 'pass', '--by', REVIEWER)
}

/** A sweep of one choice with its waves queued; prs null: the choice was never recorded. */
async function sweeping(prs, ...waves) {
  const t = await hunting()
  t.edit((s) => { if (prs) s.sweep.prs = prs; else delete s.sweep.prs })
  if (waves.length) await t.cli('wave', 'add', ...waves)
  t.run = async (...a) => { const r = await t.cli(...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r.out }
  t.on = (n, ...a) => t.run(...a, '--wave', String(n))
  t.w = (n) => t.state().sweep.waves[n - 1]
  t.head = (ref = 'lcw/tidy') => git(t.repo, 'rev-parse', ref)
  t.card = () => toPlain(renderCard(buildView({ state: t.state(), now: Date.now() }), { width: 200 }))
  t.holds = (commits, ref = 'lcw/tidy') => commits.filter((c) => { try { git(t.repo, 'merge-base', '--is-ancestor', c, ref); return false } catch { return true } })
  /** Starts the next wave and commits one file in it; its worktree and commit. */
  t.wave = async (file, text = 'fix\n') => {
    assert.equal((await t.start()).code, 0)
    const wt = t.wt
    return { wt, at: file ? commit(wt, file, text) : git(wt, 'rev-parse', 'HEAD') }
  }
  t.checks = async (n) => {
    await t.on(n, 'stage', 'Review')
    await passed(t, n)
    await t.on(n, 'stage', 'Ship')
    await t.on(n, 'wave', 'step', 'final checks')
    return await t.on(n, 'wave', 'step', 'merging')
  }
  return t
}

test('one at the end: waves are cut from the sweep\'s branch and land in any order, the open ones told what they lack when something lands and again at their checks and landing', async () => {
  const t = await sweeping('end', '1', '1', '1')
  const base = t.head()
  const one = await t.wave('a.txt')
  const two = await t.wave('b.txt')
  const three = await t.wave('c.txt')
  for (const w of [two, three]) assert.equal(git(w.wt, 'rev-parse', 'HEAD~1'), base, 'cut from the sweep\'s branch, not from the wave before')
  assert.match(await t.run('status'), /^pull requests: one at the end/m)
  for (const n of [1, 2, 3]) assert.match(t.card(), new RegExp(`wave ${n} `))

  await t.checks(3)
  const landed = await t.on(3, 'wave', 'shipped')
  assert.match(landed, /Wave 1 and wave 2 now lack what wave 3 landed/)
  assert.equal(t.head(), three.at)
  assert.match(t.card(), /1 done/)
  assert.match(await t.run('status'), /^ {2}3 \[shipped\]/m)

  assert.doesNotMatch(await t.on(1, 'wave', 'round'), /taken in|lacks/, 'not said at every step: wave round')
  await passed(t, 1)
  assert.doesNotMatch(await t.on(1, 'stage', 'Ship'), /taken in|lacks/, 'not said at every step: stage Ship')
  assert.match(await t.on(1, 'wave', 'step', 'final checks'), /Wave 1 has not taken in the latest of wave 3,.*lcw wave take --wave 1/)
  assert.match(await t.on(1, 'wave', 'step', 'merging'), /Wave 1 has not taken in the latest of wave 3,/)
  const refused = await t.cli('wave', 'shipped', '--wave', '1')
  assert.equal(refused.code, 1)
  assert.match(refused.out, /wave 3.*lcw wave take --wave 1/)
  assert.match(await t.on(1, 'wave', 'take'), /wave 1 took in lcw\/tidy/)
  assert.match(await t.on(1, 'wave', 'shipped'), /Wave 2 now lacks what wave 1 landed/)
  await t.on(2, 'wave', 'take')
  await t.checks(2)
  assert.doesNotMatch(await t.on(2, 'wave', 'shipped'), /lack/)
  assert.deepEqual(t.holds([one.at, two.at, three.at]), [])
  assert.match(t.card(), /3 done/)
  assert.doesNotMatch(t.card(), /in progress|merging/)
})

test('a sweep whose choice was never recorded works as one at the end', async () => {
  const t = await sweeping(null, '1', '1')
  const base = t.head()
  await t.wave('a.txt')
  const two = await t.wave('b.txt')
  assert.equal(git(two.wt, 'rev-parse', 'HEAD~1'), base)
  assert.doesNotMatch(await t.run('status'), STACKED_FILE)
  await t.on(1, 'stage', 'Review')
  await passed(t, 1)
  assert.match(await t.on(1, 'wave', 'step', 'merging'), /no final checks are on record for wave 1\. Nothing else tests this code until the pull request at the end/)
})

test('one at the end: a wave that lands nothing asks for no take-in and moves nothing once another has landed', async () => {
  const t = await sweeping('end', '1', '1')
  await t.wave('a.txt')
  await t.run('req', 'add', 'F1', 'x', '--wave', '1')
  await t.wave(null)
  await t.checks(1)
  await t.on(1, 'wave', 'shipped')
  const tip = t.head()
  assert.doesNotMatch(await t.on(2, 'wave', 'step', 'merging'), /taken in/)
  assert.match(await t.on(2, 'wave', 'shipped'), /shipped empty/)
  assert.equal(t.head(), tip)
  assert.equal(t.state().sweep.lastLanded, 1)
})

test('one at the end: one run of the checks covers several waves, and each landing before the last says which of them have not landed', async () => {
  const t = await sweeping('end', '1', '1', '1')
  const made = [await t.wave('a.txt'), await t.wave('b.txt'), await t.wave('c.txt')]
  for (const n of [1, 2, 3]) await t.on(n, 'stage', 'Review')
  const run = `${tmp('run')}/all`
  git(t.repo, 'worktree', 'add', '-q', '--detach', run, 'lcw/tidy')
  for (const n of [1, 2, 3]) git(run, 'merge', '-q', '--no-edit', `lcw/tidy-wave-${n}`)
  const all = git(run, 'rev-parse', 'HEAD')
  for (const n of [1, 2, 3]) {
    await passed(t, n)
    await t.on(n, 'stage', 'Ship')
    await t.on(n, 'wave', 'step', 'final checks', '--at', all)
    await t.on(n, 'wave', 'step', 'merging')
  }
  assert.match(await t.on(1, 'wave', 'shipped'), /Wave 1's final checks ran with wave 2 and wave 3 merged in, which have not landed/)
  await t.on(2, 'wave', 'take')
  const second = await t.on(2, 'wave', 'shipped')
  assert.match(second, /ran with wave 3 merged in, which has not landed/)
  assert.doesNotMatch(second, /changed since/)
  await t.on(3, 'wave', 'take')
  assert.doesNotMatch(await t.on(3, 'wave', 'shipped'), /merged in|changed since/)
  assert.deepEqual(t.holds(made.map((w) => w.at)), [])
})

test('merged as it goes: a wave whose checks ran on several waves together says as it ships which of them it lands without', async () => {
  const t = await sweeping('merged', '1', '1', '1')
  for (const file of ['a.txt', 'b.txt', 'c.txt']) await t.wave(file)
  for (const n of [1, 2, 3]) await t.on(n, 'stage', 'Review')
  // wave 3 is not in the run, though it and the run both hold what the default branch gained meanwhile
  const later = commit(t.repo, 'main.txt', 'landed elsewhere\n')
  git(t.repo, 'update-ref', 'refs/remotes/origin/main', later)
  git(t.wt, 'merge', '-q', '--no-edit', later)
  const run = `${tmp('run')}/both`
  git(t.repo, 'worktree', 'add', '-q', '--detach', run, later)
  for (const n of [1, 2]) git(run, 'merge', '-q', '--no-edit', `lcw/tidy-wave-${n}`)
  for (const n of [1, 2]) {
    await passed(t, n)
    await t.on(n, 'stage', 'Ship')
    await t.on(n, 'wave', 'step', 'final checks', '--at', git(run, 'rev-parse', 'HEAD'))
    await t.on(n, 'wave', 'step', 'merging')
  }
  assert.match(await t.on(1, 'wave', 'shipped', '--pr', '12'), /Wave 1's final checks ran with wave 2 merged in, which has not landed/)
  assert.match(await t.on(2, 'wave', 'shipped', '--pr', '13'), /ran with wave 1 merged in, which has not landed/, 'shipped is not merged yet')
  assert.match(await t.on(1, 'wave', 'step', 'final checks', '--at', git(run, 'rev-parse', 'HEAD')), /ran with wave 2 merged in/, 'also of checks recorded once it has shipped')
})

test('stacked: the file of its rules is named, waves build on one another, and the card says their pull requests wait for people', async () => {
  const t = await sweeping(null, '1', '1')
  assert.match(await t.run('set', 'sweep.prs=stacked'), STACKED_FILE)
  const started = await t.start()
  assert.match(started.out, STACKED_FILE)
  const one = commit(t.wt, 'w1.txt', 'one\n')
  await t.on(1, 'stage', 'Review')
  const two = await t.wave('b.txt')
  assert.equal(git(two.wt, 'rev-parse', 'HEAD~1'), one, 'cut from the wave before')
  assert.match(await t.run('status'), STACKED_FILE)
  await t.checks(1)
  await t.on(1, 'wave', 'shipped', '--pr', '11')
  assert.match(t.card(), /1 for people to merge/)
  assert.doesNotMatch(t.card(), /\bdone\b|merging/)
  await t.checks(2)
  await t.on(2, 'wave', 'shipped', '--pr', '12')
  assert.match(t.card(), /2 for people to merge/)
  const gh = fakeGh({ GH_STATE: 'MERGED', GH_HEAD: one })
  assert.equal((await cli(['merge', '1'], { ...t.o, env: gh.env })).code, 0)
  assert.match(t.card(), /1 done.*1 for people to merge/)
  assert.deepEqual(t.holds([one, two.at]), [])
})

test('stacked: a take-in out of order goes ahead, and says what the wave still lacks and which commands bring it', async () => {
  const t = await sweeping('stacked', '1', '1', '1')
  const one = await t.wave('a.txt')
  await t.on(1, 'stage', 'Review')
  const two = await t.wave('b.txt')
  await t.on(2, 'stage', 'Review')
  const three = await t.wave('c.txt')
  const fix = commit(one.wt, 'late.txt', 'wave 1 review fix\n')
  const more = commit(two.wt, 'more.txt', 'wave 2 review fix\n')
  const out = await t.on(3, 'wave', 'take')
  assert.match(out, /Wave 3 still lacks the latest of wave 1, which wave 2 has not taken in\. Run lcw wave take --wave 2, then lcw wave take --wave 3/)
  assert.deepEqual(t.holds([more, three.at], 'lcw/tidy-wave-3'), [])
  assert.deepEqual(t.holds([fix], 'lcw/tidy-wave-3'), [fix])
  await t.on(2, 'wave', 'take')
  assert.doesNotMatch(await t.on(3, 'wave', 'take'), /still lacks/)
  assert.deepEqual(t.holds([fix, more, three.at], 'lcw/tidy-wave-3'), [])
})

test('stacked: starting a wave ahead of the one queued before it names the commands that change the order, and they work', async () => {
  const t = await sweeping('stacked', '2', '1')
  const r = await t.cli('wave', 'start', '--wave', '2')
  assert.equal(r.code, 1)
  assert.match(r.out, /lcw wave size 0 --wave 1, lcw wave start, then lcw wave add/)
  await t.run('wave', 'size', '0', '--wave', '1')
  await t.run('wave', 'start')
  await t.run('wave', 'add', '2')
  assert.deepEqual(t.state().sweep.waves.map((w) => [w.n, w.status]), [[2, 'running'], [3, 'queued']])
})

test('merged as it goes: each wave is cut from the sweep\'s branch, landing leaves that branch, and the card holds the wave until its pull request merges', async () => {
  const t = await sweeping('merged', '1', '1')
  t.o.env = { GIT_ALLOW_PROTOCOL: 'file' }
  const base = t.head()
  await t.wave('a.txt')
  const two = await t.wave('b.txt')
  assert.equal(git(two.wt, 'rev-parse', 'HEAD~1'), base)
  await t.checks(2)
  const shipped = await t.on(2, 'wave', 'shipped', '--pr', '12')
  assert.equal(t.head(), base)
  assert.doesNotMatch(shipped, /now lack/)
  assert.match(await t.run('status'), /^ {2}2 \[shipped\].*PR #12 not merged/m)
  assert.match(t.card(), /waiting to merge/)
  assert.doesNotMatch(t.card(), /for people/)
})

/** A sweep as it was before the update: waves 1 and 2, the second cut from the first, which went on. Then the choice is one at the end. */
async function chained() {
  const t = await sweeping('stacked', '1', '1', '1')
  const one = await t.wave('a.txt')
  await t.on(1, 'stage', 'Review')
  const two = await t.wave('b.txt')
  await t.on(2, 'stage', 'Review')
  const later = commit(one.wt, 'later.txt', 'one, later\n')
  await t.on(1, 'wave', 'step', 'closures') // wave 2 holds its commits, so its review has to have passed
  t.edit((s) => { delete s.sweep.prs })
  return { t, one, two, later }
}

for (const order of [[2, 1, 3], [3, 2, 1]]) {
  test(`a sweep open before the update, with a wave cut from another beside one cut after it, lands every commit (${order.join(', ')})`, async () => {
    const { t, one, two, later } = await chained()
    const base = t.head()
    const three = await t.wave('c.txt')
    assert.equal(git(three.wt, 'rev-parse', 'HEAD~1'), base, 'the new wave is cut from the sweep\'s branch')
    for (const n of order) {
      const left = t.w(n).status === 'running'
      assert.ok(left)
      await t.on(n, 'wave', 'take')
      await t.checks(n)
      const out = await t.on(n, 'wave', 'shipped')
      if (n === 2 && order[0] === 2) assert.match(out, /1 of its commits lands with wave 2\. It has later commits/)
    }
    assert.deepEqual(t.holds([one.at, two.at, later, three.at]), [])
  })
}

test('a sweep open before the update: an empty wave on top of another still ships empty, though it had taken in that one\'s later fix', async () => {
  const t = await sweeping('stacked', '1', '1')
  const one = await t.wave('a.txt')
  await t.on(1, 'stage', 'Review')
  await t.wave(null)
  commit(one.wt, 'later.txt', 'one, later\n')
  await t.on(2, 'wave', 'take')
  await t.on(1, 'wave', 'step', 'closures')
  t.edit((s) => { s.sweep.prs = 'end' })
  const tip = t.head()
  await t.on(2, 'wave', 'step', 'merging')
  assert.match(await t.on(2, 'wave', 'shipped'), /shipped empty/)
  assert.equal(t.head(), tip)
  assert.ok(fs.existsSync(one.wt))
})

test('a wave sent back to Build keeps none of the final checks it had recorded', async () => {
  const t = await sweeping('end', '1')
  await t.wave('x.txt')
  await t.on(1, 'stage', 'Review')
  await t.on(1, 'wave', 'step', 'final checks')
  await t.on(1, 'stage', 'Build')
  assert.deepEqual([t.w(1).step, t.w(1).checked], [null, null])
})

for (const prs of ['merged', 'end', 'stacked']) {
  test(`a wave whose commits the sweep's branch already holds, merged by hand, is not recorded as empty (${prs})`, async () => {
    const t = await sweeping(prs, '1', '1')
    t.o.env = { GIT_ALLOW_PROTOCOL: 'file' }
    const one = await t.wave('x.txt')
    await t.checks(1)
    if (prs === 'merged') {
      git(t.repo, 'merge', '-q', '--no-ff', '--no-edit', 'lcw/tidy-wave-1')
      git(t.repo, 'update-ref', 'refs/remotes/origin/main', 'main')
      await t.wave('y.txt')
      await t.on(1, 'wave', 'take')
    } else git(t.repo, 'branch', '-f', 'lcw/tidy', one.at)
    assert.deepEqual(t.holds([one.at]), [], 'the sweep\'s branch holds its work')
    const out = await t.on(1, 'wave', 'shipped', ...(prs === 'merged' ? ['--pr', '12'] : []))
    assert.doesNotMatch(out, /empty|no commits|no final checks/)
    assert.equal(t.w(1).empty, undefined)
  })
}
