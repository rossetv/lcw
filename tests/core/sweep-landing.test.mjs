// What a wave may land: nothing it dropped but still holds, and nothing of another wave that no review has passed.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { git, begin, REVIEWER } from './helpers.mjs'
import { hunting, commit, passed, BYPASS_FLAG } from './sweep-kit.mjs'
import { holdsUnpassed } from '../../scripts/lib/stages.mjs'

const WAYS = ['stacked', 'merged', 'end']
const DOORS = [['wave', 'step', 'merging'], ['wave', 'shipped']]

/** A sweep of one way with its waves queued, one fix each, and the main branch as fetched. */
async function sweepOf(prs, count = 1) {
  const t = await hunting()
  await t.cli('set', `sweep.prs=${prs}`)
  await t.cli('wave', 'add', ...Array(count).fill('1'))
  git(t.repo, 'update-ref', 'refs/remotes/origin/main', 'main')
  t.ok = async (...a) => { const r = await t.cli(...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r.out }
  t.on = (n, ...a) => t.ok(...a, '--wave', String(n))
  t.refused = async (n, said, ...a) => {
    const before = fs.readFileSync(`${t.dir}/state.json`, 'utf8')
    const r = await t.cli(...a, '--wave', String(n))
    assert.equal(r.code, 1, `wave ${n}: ${a.join(' ')}\n${r.out}`)
    for (const part of said) assert.match(r.out, part, a.join(' '))
    assert.equal(fs.readFileSync(`${t.dir}/state.json`, 'utf8'), before, a.join(' '))
  }
  /** Starts the next wave, commits the files in it and gives its worktree. */
  t.wave = async (...files) => {
    assert.equal((await t.start()).code, 0)
    for (const file of files) commit(t.wt, file, `${file}\n`)
    return t.wt
  }
  t.review = async (n) => {
    await t.on(n, 'stage', 'Review')
    await passed(t, n)
  }
  t.w = (n) => t.state().sweep.waves[n - 1]
  t.head = () => git(t.repo, 'rev-parse', 'lcw/tidy')
  return t
}

/** A commit on main, fetched, and merged into the wave in the folder. */
function takeMain(t, wt) {
  commit(t.repo, 'elsewhere.txt', 'on main\n')
  git(t.repo, 'update-ref', 'refs/remotes/origin/main', 'main')
  git(wt, 'merge', '-q', '--no-ff', '--no-edit', 'origin/main')
}

for (const prs of WAYS) test(`a dropped fix still in its wave holds it back, and a wave that changes nothing of its own closes from any stage (${prs})`, async () => {
  const t = await sweepOf(prs, 4)

  const one = await t.wave('dropped.txt')
  await t.on(1, 'stage', 'Build')
  await t.on(1, 'req', 'add', 'F1', 'the 404')
  await t.on(1, 'req', 'F1', 'drop')
  for (const door of DOORS) await t.refused(1, [/every fix of it is parked or dropped, and it still changes dropped\.txt/, /git revert/, /lcw req add C1/], ...door)
  git(one, 'revert', '--no-edit', 'HEAD')
  await t.on(1, 'wave', 'step', 'merging')
  assert.match(await t.on(1, 'wave', 'shipped'), /shipped empty: it changes nothing of its own/)

  const two = await t.wave('reverted.txt')
  git(two, 'revert', '--no-edit', 'HEAD')
  assert.match(await t.on(2, 'wave', 'shipped'), /changes nothing of its own/, 'from Plan')

  takeMain(t, await t.wave())
  assert.match(await t.on(3, 'wave', 'shipped'), /changes nothing of its own/, 'having only merged the default branch in')

  await t.wave()
  await t.on(4, 'stage', 'Build')
  await t.on(4, 'req', 'add', 'F4', 'the 409')
  await t.on(4, 'req', 'F4', 'park')
  assert.match(await t.on(4, 'wave', 'shipped'), /shipped empty: it has no commits of its own/)
  // merged as it goes the sweep's branch follows the default branch, and else it stays: no wave's commit either way
  git(t.repo, 'merge-base', '--is-ancestor', t.head(), 'refs/remotes/origin/main')
})

for (const prs of ['stacked', 'end']) test(`a wave whose pull request GitHub merged is not taken for empty by its content (${prs})`, async () => {
  const t = await sweepOf(prs)
  await t.wave('fix.txt')
  await t.on(1, 'stage', 'Build')
  git(t.repo, 'update-ref', 'refs/remotes/origin/main', 'lcw/tidy-wave-1')
  await t.refused(1, [/a wave ships from Ship, and it is in Build/], 'wave', 'shipped')
})

for (const prs of WAYS) test(`a wave holding another's commits lands only once that one's review has passed (${prs})`, async () => {
  const t = await sweepOf(prs, 2)
  await t.wave('one.txt')
  // a wave started beside one not yet in Review holds nothing of it
  await t.on(1, 'stage', 'Review')
  const two = await t.wave()
  // cut from wave 1 where stacked, merged in by hand where the waves are independent
  if (prs !== 'stacked') git(two, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-1')
  commit(two, 'two.txt', 'two\n')
  await t.review(2)
  await t.on(2, 'stage', 'Ship')
  const held = [/holds commits of wave 1, whose Review has not passed/, /Next: get wave 1 through its Review first: /]
  const refused = async () => { for (const door of DOORS) await t.refused(2, held, ...door) }
  await refused()
  await t.review(1)
  await refused()
  await t.on(1, 'wave', 'step', 'closures')
  await t.on(1, 'stage', 'Build')
  await refused()
  await t.on(1, 'stage', 'Review')
  await t.on(1, 'wave', 'step', 'final checks')
  await t.on(2, 'wave', 'step', 'merging')
  await t.on(2, 'wave', 'shipped')
})

for (const prs of ['merged', 'end']) test(`a wave another has merged in by hand lands once its own review has passed (${prs})`, async () => {
  const t = await sweepOf(prs, 2)
  const one = await t.wave('one.txt')
  takeMain(t, one)
  await t.on(1, 'stage', 'Review')
  const two = await t.wave('two.txt')
  git(two, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-1')
  await t.on(2, 'stage', 'Build')
  await t.review(1)
  await t.on(1, 'stage', 'Ship')
  assert.equal(holdsUnpassed(t.state(), 'lcw/tidy-wave-1'), null, 'nor is its push held')
  // nothing of wave 2's goes along, only what wave 1 made and main's own
  const foreign = /of wave 2|of its commits|Wave 2's final checks/
  assert.doesNotMatch(await t.on(1, 'wave', 'step', 'merging'), foreign)
  assert.doesNotMatch(await t.on(1, 'wave', 'shipped'), foreign)
})

for (const prs of ['merged', 'end']) test(`a commit two waves merged in is credited to the wave that made it (${prs})`, async () => {
  const t = await sweepOf(prs, 3)
  await t.wave('one.txt')
  await t.on(1, 'stage', 'Review')
  const two = await t.wave('two.txt')
  const three = await t.wave('three.txt')
  for (const wt of [two, three]) git(wt, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-1')
  await t.review(2)
  await t.on(2, 'stage', 'Ship')
  await t.refused(2, [/holds commits of wave 1.*whose Review has not passed/, /Next: get wave 1 through/], 'wave', 'step', 'merging')

  await t.review(1)
  await t.on(1, 'wave', 'step', 'final checks')
  const merging = await t.on(2, 'wave', 'step', 'merging')
  assert.match(merging, /Wave 2 carries 1 commit of wave 1, which has passed its review/)
  assert.doesNotMatch(merging, /wave 3/i)
  assert.doesNotMatch(await t.on(2, 'wave', 'shipped'), /Wave 3 has/)
})

/** Wave 2 reviewed and in Ship, holding wave 3, whose review has not passed: it may not go to merging. */
async function heldByThree(t, two) {
  git(two, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-3')
  await t.review(2)
  await t.on(2, 'stage', 'Ship')
  await t.refused(2, [/holds commits of wave 3, whose Review has not passed/], 'wave', 'step', 'merging')
}

for (const [how, takeOut] of [['reset', ['reset', '-q', '--hard', 'HEAD~1']], ['revert', ['revert', '--no-edit', 'HEAD']]]) {
  test(`what a reviewed wave took out by ${how} is not credited to it where another still holds it`, async () => {
    const t = await sweepOf('merged', 3)
    const one = await t.wave('one.txt', 'bad.txt')
    await t.on(1, 'stage', 'Review')
    const two = await t.wave('two.txt')
    git(await t.wave(), 'merge', '-q', '--no-ff', '--no-edit', 'lcw/tidy-wave-1')
    git(one, ...takeOut)
    await t.review(1)
    await t.on(1, 'wave', 'step', 'final checks')
    await heldByThree(t, two)
  })
}

test('what is committed on a wave after it shipped is not credited to its review', async () => {
  const t = await sweepOf('merged', 3)
  const one = await t.wave('one.txt')
  await t.review(1)
  await t.on(1, 'wave', 'step', 'merging')
  await t.on(1, 'wave', 'shipped', '--pr', '7')
  commit(one, 'late.txt', 'late\n')
  const two = await t.wave('two.txt')
  git(await t.wave(), 'merge', '-q', '--no-ff', '--no-edit', 'lcw/tidy-wave-1')
  await heldByThree(t, two)
})

test('final checks recorded again on a shipped wave do not stand for a review of what came after it', async () => {
  const t = await sweepOf('merged', 3)
  const one = await t.wave('one.txt')
  await t.review(1)
  await t.on(1, 'wave', 'step', 'final checks')
  await t.on(1, 'wave', 'step', 'merging')
  await t.on(1, 'wave', 'shipped', '--pr', '7')
  commit(one, 'late.txt', 'late\n')
  await t.on(1, 'wave', 'step', 'final checks')
  const two = await t.wave('two.txt')
  git(await t.wave(), 'merge', '-q', '--no-ff', '--no-edit', 'lcw/tidy-wave-1')
  await heldByThree(t, two)
})

test('what a wave took out between its final checks and shipping is not credited to it', async () => {
  const t = await sweepOf('merged', 3)
  const one = await t.wave('one.txt', 'bad.txt')
  await t.review(1)
  await t.on(1, 'wave', 'step', 'final checks')
  const two = await t.wave('two.txt')
  git(await t.wave(), 'merge', '-q', '--no-ff', '--no-edit', 'lcw/tidy-wave-1')
  git(one, 'revert', '--no-edit', 'HEAD')
  await t.on(1, 'wave', 'step', 'merging')
  await t.on(1, 'wave', 'shipped', '--pr', '7')
  await heldByThree(t, two)
})

test('commits of a wave that gets no line of its own are counted with the reviewed wave that brings them', async () => {
  const shipped = await sweepOf('merged', 3)
  await shipped.wave('one.txt')
  await shipped.review(1)
  await shipped.on(1, 'wave', 'step', 'merging')
  await shipped.on(1, 'wave', 'shipped', '--pr', '7')
  const later = await sweepOf('stacked', 3)
  const first = await later.wave('one.txt')
  await later.on(1, 'stage', 'Review')

  const two = await shipped.wave('two.txt')
  git(await shipped.wave('three.txt'), 'merge', '-q', '--no-edit', 'lcw/tidy-wave-1')
  const second = await later.wave('two.txt')
  await later.on(2, 'stage', 'Review')
  await later.wave('three.txt')
  git(first, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-3')
  await later.review(3)
  await later.on(3, 'wave', 'step', 'final checks')

  for (const [t, wt, by] of [[shipped, two, 3], [later, second, 1]]) {
    await t.review(by)
    await t.on(by, 'wave', 'step', 'final checks')
    git(wt, 'merge', '-q', '--no-edit', `lcw/tidy-wave-${by}`)
    await t.review(2)
    await t.on(2, 'stage', 'Ship')
    assert.match(await t.on(2, 'wave', 'step', 'merging'), new RegExp(`Wave 2 carries 2 commits of wave ${by}, which has passed`))
  }
})

test('a shipped wave is credited with what was reviewed, and one whose base is gone stops nothing', async () => {
  const t = await sweepOf('merged', 3)
  await t.wave('one.txt')
  await t.review(1)
  await t.on(1, 'wave', 'step', 'merging')
  await t.on(1, 'wave', 'shipped', '--pr', '7')
  const two = await t.wave('two.txt')
  for (const wt of [two, await t.wave('three.txt')]) git(wt, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-1')
  await t.review(2)
  await t.on(2, 'stage', 'Ship')
  const { base } = t.w(1)
  t.edit((s) => { s.sweep.waves[0].base = '1'.repeat(40) })
  await t.refused(2, [/holds commits of wave 3, whose Review has not passed/], 'wave', 'step', 'merging')
  t.edit((s) => { s.sweep.waves[0].base = base })
  assert.doesNotMatch(await t.on(2, 'wave', 'step', 'merging'), /wave 3/i)
})

test('a reviewed wave rebased in place is not credited with the unreviewed work beneath its own', async () => {
  const t = await sweepOf('merged', 3)
  const one = await t.wave()
  git(one, 'switch', '-q', '-c', 'side')
  commit(one, 'one.txt', 'one\n')
  git(one, 'switch', '-q', 'lcw/tidy-wave-1')
  git(one, 'merge', '-q', '--ff-only', 'side')
  await t.on(1, 'stage', 'Review')
  const two = await t.wave('two.txt')
  const three = await t.wave()
  git(three, 'merge', '-q', '--ff-only', 'lcw/tidy-wave-1')
  commit(three, 'three.txt', 'three\n')
  commit(three, 'three.txt', 'more\n')
  git(three, '-c', 'sequence.editor=sed -i.bak "3s/^pick/fixup/"', 'rebase', '-q', '-i', 'origin/main')
  assert.match(git(three, 'log', '-g', '-1', '--format=%gs', 'refs/heads/lcw/tidy-wave-3'), /finish/)
  await t.review(3)
  await t.on(3, 'wave', 'step', 'final checks')
  git(two, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-3')
  await t.review(2)
  await t.on(2, 'stage', 'Ship')
  await t.refused(2, [/holds commits of wave 1, whose Review has not passed/], 'wave', 'step', 'merging')
})

for (const where of ['its branch', 'a side branch', 'a wave with no base on record']) test(`a wave that settled a conflict with a reviewed one is still held to its own review (${where})`, async () => {
  const t = await sweepOf('merged', 3)
  const one = await t.wave()
  commit(one, 'same.txt', 'one\n')
  await t.review(1)
  await t.on(1, 'wave', 'step', 'final checks')
  const two = await t.wave('two.txt')
  const three = await t.wave()
  // the resolution is all wave 3 made of its own, once what it conflicted with is on main
  commit(t.repo, 'same.txt', 'main\n')
  git(t.repo, 'update-ref', 'refs/remotes/origin/main', 'main')
  git(three, 'merge', '-q', '--ff-only', 'origin/main')
  if (where === 'a side branch') git(three, 'switch', '-q', '-c', 'side')
  assert.throws(() => git(three, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-1'))
  commit(three, 'same.txt', 'both\n')
  if (where === 'a side branch') {
    git(three, 'switch', '-q', 'lcw/tidy-wave-3')
    git(three, 'merge', '-q', '--ff-only', 'side')
  }
  if (where === 'a wave with no base on record') t.edit((s) => { delete s.sweep.waves[2].base })
  await heldByThree(t, two)
})

// what reached a wave by fast-forward is in no branch's log as made there
test('a wave holding what an unreviewed one took from a side branch is not landed', async () => {
  const t = await sweepOf('merged', 2)
  const one = await t.wave('one.txt')
  const two = await t.wave()
  git(two, 'switch', '-q', '-c', 'side')
  commit(two, 'two.txt', 'two\n')
  git(two, 'switch', '-q', 'lcw/tidy-wave-2')
  git(two, 'merge', '-q', '--ff-only', 'side')
  git(one, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-2')
  await t.review(1)
  await t.on(1, 'stage', 'Ship')
  await t.refused(1, [/holds commits of wave 2, whose Review has not passed/], 'wave', 'step', 'merging')
})

for (const prs of WAYS) test(`a later wave merged into an earlier one by hand is not landed with it, nor closed as empty (${prs})`, async () => {
  const t = await sweepOf(prs, 2)
  const one = await t.wave('one.txt')
  await t.wave('two.txt')
  git(one, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-2')
  await t.review(1)
  await t.on(1, 'stage', 'Ship')
  await t.refused(1, [/holds commits of wave 2, whose Review has not passed/], 'wave', 'step', 'merging')
  await t.on(2, 'stage', 'Build')
  await t.on(2, 'req', 'add', 'F2', 'the 409')
  await t.on(2, 'req', 'F2', 'drop')
  await t.refused(2, [/a wave ships from Ship/], 'wave', 'shipped')
})

// a later wave is never what an earlier one stands on, or one holding it would leave it nothing of its own
test('a later wave merged into an earlier one by hand counts as the earlier one\'s own work', async () => {
  const t = await sweepOf('merged', 2)
  const one = await t.wave()
  await t.wave('two.txt')
  await t.review(2)
  git(one, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-2')
  await t.on(1, 'req', 'add', 'F1', 'the 404')
  await t.on(1, 'req', 'F1', 'drop')
  await t.refused(1, [/it still changes two\.txt/], 'wave', 'shipped')
})

test('a wave does not carry another that was merged into the sweep\'s branch by hand before its review', async () => {
  const t = await sweepOf('end', 2)
  await t.wave('one.txt')
  git(t.repo, 'update-ref', 'refs/heads/lcw/tidy', 'lcw/tidy-wave-1')
  await t.wave('two.txt')
  await t.review(2)
  await t.on(2, 'stage', 'Ship')
  await t.refused(2, [/holds commits of wave 1, whose Review has not passed/], 'wave', 'step', 'merging')
})

test('a wave whose fix went past a refusal for its verdict is not carried by another', async () => {
  const t = await sweepOf('stacked', 2)
  await t.wave('one.txt')
  await t.on(1, 'req', 'add', 'F1', 'the 404')
  await t.on(1, 'req', 'F1', 'pass', '--by', REVIEWER, ...BYPASS_FLAG)
  await t.on(1, 'stage', 'Review')
  await t.on(1, 'wave', 'step', 'closures')
  await t.wave('two.txt')
  await t.review(2)
  await t.on(2, 'stage', 'Ship')
  await t.refused(2, [/holds commits of wave 1/], 'wave', 'step', 'merging')
})

test('a wave whose work landed with a later one closes from Review, though an earlier wave has since taken that work in', async () => {
  const t = await sweepOf('stacked', 3)
  for (const n of [1, 2, 3]) {
    await t.wave(`${n}.txt`)
    await t.review(n)
    await t.on(n, 'wave', 'step', 'closures')
  }
  await t.on(3, 'stage', 'Ship')
  await t.on(3, 'wave', 'shipped')
  await t.on(1, 'wave', 'take')
  assert.match(await t.on(2, 'wave', 'shipped'), /its work landed with wave 3/)
})

test('closures left beside dropped fixes land only once a reviewer passed them as an item', async () => {
  const t = await sweepOf('end')
  await t.wave('pages.txt')
  await t.on(1, 'stage', 'Build')
  await t.on(1, 'req', 'add', 'F1', 'the 404')
  await t.on(1, 'req', 'F1', 'drop')
  const merging = ['wave', 'step', 'merging']
  await t.on(1, 'stage', 'Review')
  await t.on(1, 'req', 'add', 'C1', 'the closures')
  await t.refused(1, [/C1 todo/, /it still changes pages\.txt/], ...merging)
  await t.on(1, 'req', 'C1', 'failing', '--by', REVIEWER)
  await t.refused(1, [/C1 failing/, /it still changes pages\.txt/], ...merging)
  await t.on(1, 'req', 'C1', 'pass', ...BYPASS_FLAG)
  await t.refused(1, [/it still changes pages\.txt/], ...merging)
  await t.on(1, 'req', 'C1', 'pass', '--by', REVIEWER)
  await t.on(1, ...merging)
  await t.on(1, 'wave', 'shipped')
  assert.equal(t.head(), git(t.repo, 'rev-parse', 'lcw/tidy-wave-1'))
})

test('a closures item is in no count of fixes, passed, listed or dropped', async () => {
  const t = await sweepOf('end')
  await t.wave('fix.txt')
  await t.on(1, 'req', 'add', 'F1', 'the 404')
  await t.on(1, 'req', 'add', 'C1', 'the closures')
  await t.on(1, 'req', 'add', 'C2', 'more closures')
  await t.on(1, 'req', 'add', 'C3', 'and more')
  assert.match(await t.ok('wave'), /^ {2}1 \[running\] 1 fixes /m)
  await t.on(1, 'req', 'C3', 'drop')
  await t.on(1, 'stage', 'Review')
  for (const id of ['F1', 'C1']) await t.on(1, 'req', id, 'pass', '--by', REVIEWER)
  await t.on(1, 'req', 'C2', 'partial', '--by', REVIEWER)
  await t.on(1, 'stage', 'Ship')
  assert.match(await t.on(1, 'wave', 'shipped'), /; 1 fixed, 0 dropped/)
  const { fixed, partial, dropped } = t.state().sweep
  assert.deepEqual([fixed, partial, dropped, t.w(1).dropped], [1, 0, 0, 0])
})

test('a sweep already under way goes on to finish with no bypass, its verdicts given in Build with no reviewer named', async () => {
  const t = await sweepOf('end', 2)
  await t.wave('one.txt')
  await t.wave('two.txt')
  t.edit((s) => {
    delete s.drivers
    for (const w of s.sweep.waves) Object.assign(w, { stage: 'Build', requirements: [{ id: `F${w.n}`, title: 'fix', status: w.n === 1 ? 'pass' : 'partial' }] })
    // the second had reached its merging step
    Object.assign(s.sweep.waves[1], { stage: 'Ship', step: 'merging' })
  })
  await t.on(1, 'stage', 'Review')
  await t.on(1, 'wave', 'step', 'final checks')
  await t.on(1, 'stage', 'Ship')
  await t.on(1, 'wave', 'step', 'merging')
  await t.on(1, 'wave', 'shipped')
  await t.on(2, 'wave', 'take')
  await t.on(2, 'wave', 'shipped')
  await t.ok('finish')
  assert.doesNotMatch(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /BYPASS/)
})

test('a refused verdict, drop or rename names the command itself as the next step', async () => {
  const t = await sweepOf('end')
  await t.wave()
  await t.on(1, 'req', 'add', 'F1', 'the 404')
  await t.on(1, 'stage', 'Review')
  await t.refused(1, [/\nNext: `lcw req F1 pass --by <its reviewer's agent id> --wave 1`\./], 'req', 'F1', 'pass')

  const build = await begin()
  await build.cli('req', 'add', 'R1', 'a thing')
  await build.cli('stage', 'Review', ...BYPASS_FLAG)
  assert.match((await build.cli('req', 'R1', 'drop')).out, /\nNext: `lcw req R1 drop --words "<their words>"`/)
  assert.match((await build.cli('req', 'R1', 'rename', 'less')).out, /\nNext: `lcw req R1 rename "<name>" --words "<their words>"`/)
})
