import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, git, cli, REVIEWER } from './helpers.mjs'
import { hunting, shipping, commit, overlapping, three, passed, bothShipping, BYPASS_FLAG } from './sweep-kit.mjs'

test('a wave started once the wave before it is built is cut from that wave\'s branch in its own worktree, and is told the files it changed', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '2', '2')
  await t.start()
  const wt1 = t.wt
  commit(wt1, 'b.txt', 'one\n')
  await t.cli('stage', 'Build')
  await t.cli('stage', 'Review')
  assert.match((await t.cli('wave', 'files')).out, /^ {2}b\.txt \(wave 1\)$/m)
  const r = await t.start()
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^ {2}b\.txt \(wave 1\)$/m)
  const w2 = t.state().sweep.waves[1]
  assert.deepEqual([w2.stage, w2.after, w2.base, w2.worktree], ['Plan', 'lcw/tidy-wave-1', git(wt1, 'rev-parse', 'HEAD'), fs.realpathSync(`${t.repo}/.claude/worktrees/tidy-wave-2`)])
  assert.equal(git(t.wt, 'rev-parse', 'HEAD'), w2.base, 'wave 2 builds on wave 1\'s work')
  assert.deepEqual([t.state().stage, t.state().sweep.waves[0].stage], ['Plan', 'Review'], 'the run\'s stage follows the newest wave')
})

test('a third wave starts while two are being built or reviewed', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1')
  await t.start()
  await t.cli('stage', 'Review')
  await t.start()
  await t.cli('stage', 'Review', '--wave', '2')
  const r = await t.start()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(t.state().sweep.waves.map((w) => w.stage), ['Review', 'Review', 'Plan'])
  assert.equal(t.state().sweep.waves[2].after, 'lcw/tidy-wave-2')
})

test('a wave starts beside one still being built, cut from where that wave was cut, and takes it in only once it is built', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  await t.start()
  const wt1 = t.wt
  const cut = git(wt1, 'rev-parse', 'HEAD')
  await t.cli('stage', 'Build')
  commit(wt1, 'b.txt', 'half built\n')
  const r = await t.start()
  assert.equal(r.code, 0, r.out)
  const wt2 = t.wt
  const at = async (n, ...a) => await t.cli(...a, '--wave', String(n))
  const w = (n) => t.state().sweep.waves[n - 1]
  assert.deepEqual([w(2).after, w(2).base], ['lcw/tidy-wave-1', cut])
  assert.equal(fs.existsSync(`${wt2}/b.txt`), false, 'none of wave 1\'s half-built work')
  commit(wt2, 'e.txt', 'wave 2 fix\n')
  const files = (await t.cli('wave', 'files')).out
  assert.match(files, /^ {2}b\.txt \(wave 1\)$/m)
  assert.match(files, /^ {2}e\.txt \(wave 2\)$/m)
  const head2 = git(wt2, 'rev-parse', 'HEAD')
  const none = await at(2, 'wave', 'take')
  assert.equal(none.code, 0, none.out)
  assert.match(none.out, /^Wave 2 has lcw\/tidy already; wave 1 is still being built/)
  assert.equal(git(wt2, 'rev-parse', 'HEAD'), head2, 'nothing to take in while wave 1 is unbuilt')
  assert.equal((await at(2, 'stage', 'Build')).code, 0)
  assert.equal((await at(2, 'stage', 'Review')).code, 0, 'its review range is its own while wave 1 is unbuilt')
  assert.doesNotMatch((await at(2, 'wave', 'take')).out, /go on to Review/, 'wave 2 is in Review already')
  assert.match((await t.cli('status')).out, /review range: git diff lcw\/tidy-wave-1\.\.\.lcw\/tidy-wave-2/)
  assert.equal(git(t.repo, 'diff', '--name-only', 'lcw/tidy-wave-1...lcw/tidy-wave-2'), 'e.txt')
  const built = commit(wt1, 'c.txt', 'the rest\n')
  assert.equal((await at(1, 'stage', 'Review')).code, 0)
  await passed(t, 2)
  const early = await at(2, 'stage', 'Ship')
  assert.equal(early.code, 0, early.out)
  assert.match(early.out, /^went ahead: Wave 2 has not taken in the latest of wave 1,.*lcw wave take --wave 2/m)
  assert.equal((await at(2, 'wave', 'take')).code, 0)
  assert.equal(git(wt2, 'rev-parse', 'HEAD^2'), built, 'a merge commit of wave 1\'s tip')
  assert.equal(fs.existsSync(`${wt2}/b.txt`), true)
  assert.equal(git(t.repo, 'diff', '--name-only', 'lcw/tidy-wave-1...lcw/tidy-wave-2'), 'e.txt', 'the range is still wave 2\'s own work')
  assert.equal((await at(2, 'stage', 'Ship')).code, 0)
})

test('a wave cut from a built wave goes on to Review while an older wave is still being built, and takes that one in through the wave before once it is built', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1')
  const at = async (n, ...a) => await t.cli(...a, '--wave', String(n))
  await t.start()
  const wt1 = t.wt
  await at(1, 'stage', 'Build')
  commit(wt1, 'b.txt', 'half built\n')
  await t.start()
  commit(t.wt, 'e.txt', 'wave 2 fix\n')
  await at(2, 'stage', 'Build')
  await at(2, 'stage', 'Review')
  assert.equal((await t.start()).code, 0)
  commit(t.wt, 'f.txt', 'wave 3 fix\n')
  await at(3, 'stage', 'Build')
  const review = await at(3, 'stage', 'Review')
  assert.equal(review.code, 0, review.out)
  commit(wt1, 'c.txt', 'the rest\n')
  await at(1, 'stage', 'Review')
  await passed(t, 3)
  const early = await at(3, 'stage', 'Ship')
  assert.equal(early.code, 0, early.out)
  assert.match(early.out, /^went ahead: Wave 3 has not taken in the latest of wave 1,/m)
  assert.doesNotMatch(early.out, /not its own/, 'it holds nothing that wave 2 lacks')
  assert.match((await at(3, 'wave', 'take')).out, /lcw wave take --wave 2, then lcw wave take --wave 3/)
  assert.equal((await at(2, 'wave', 'take')).code, 0)
  assert.equal((await at(3, 'wave', 'take')).code, 0)
  assert.equal(fs.existsSync(`${t.wt}/c.txt`), true)
  assert.equal((await at(3, 'stage', 'Ship')).code, 0)
})

test('a third wave started beside two still being built is cut from where the first of them was cut', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1')
  await t.start()
  const cut = git(t.wt, 'rev-parse', 'HEAD')
  commit(t.wt, 'b.txt', 'one\n')
  await t.start()
  commit(t.wt, 'e.txt', 'two\n')
  const r = await t.start()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(t.state().sweep.waves.map((x) => x.base), [cut, cut, cut])
  assert.equal(t.state().sweep.waves[2].after, 'lcw/tidy-wave-2')
  const line = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8').trim().split('\n').filter((l) => /wave 3 started/.test(l)).at(-1)
  assert.match(line, /beside waves 1, 2\b/, 'it names the waves still being built')
  assert.match(line, /cut from where wave 1 was cut/, 'and the wave they were cut from')
  assert.ok(line.includes(cut), 'at the commit it was cut from')
})

test('a wave reviewed without what the wave before it changed since is told which wave that is, and can take it in after', async () => {
  const t = await overlapping()
  commit(t.wt2, 'e.txt', 'wave 2 fix\n')
  const fix = commit(t.wt1, 'c.txt', 'review fix\n')
  const r = await t.at(2, 'stage', 'Review')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^went ahead: Wave 2 has not taken in the latest of wave 1, so the later fixes there are not in what is reviewed or checked/m)
  assert.match(fs.readFileSync(`${t.dir}/waves/2/ledger.md`, 'utf8'), /went ahead: Wave 2 has not taken in/)
  assert.deepEqual([t.w(2).stage, t.w(2).round], ['Review', 1])
  assert.match((await t.at(2, 'wave', 'round')).out, /not taken in the latest of wave 1/)
  assert.equal(t.w(2).round, 2)
  assert.equal((await t.at(2, 'wave', 'take')).code, 0)
  assert.equal(git(t.wt2, 'rev-parse', 'HEAD^2'), fix, 'a merge commit of wave 1\'s tip')
  assert.doesNotMatch((await t.at(2, 'wave', 'round')).out, /went ahead/)
})

test('a take-in that conflicts is undone, and names the worktree and the branch to resolve it in', async () => {
  const t = await overlapping()
  commit(t.wt2, 'b.txt', 'two\n')
  commit(t.wt1, 'b.txt', 'one, reviewed\n')
  const had = git(t.wt2, 'rev-parse', 'HEAD')
  const r = await t.at(2, 'wave', 'take')
  assert.equal(r.code, 1)
  assert.ok(r.out.includes(t.wt2) && r.out.includes('lcw/tidy-wave-2') && r.out.includes('b.txt'), r.out)
  assert.equal(git(t.wt2, 'rev-parse', 'HEAD'), had)
  assert.equal(git(t.wt2, 'status', '--porcelain'), '')
  assert.match(fs.readFileSync(`${t.dir}/waves/2/ledger.md`, 'utf8'), /conflicts in b\.txt/, 'the wave\'s ledger keeps that a resolution waits')
})

test('a take-in run while the conflicted one is still being settled leaves the unfinished merge as it is', async () => {
  const t = await overlapping()
  commit(t.wt2, 'b.txt', 'two\n')
  commit(t.wt1, 'b.txt', 'one, reviewed\n')
  assert.throws(() => git(t.wt2, 'merge', '--no-ff', '-q', 'lcw/tidy-wave-1'))
  fs.writeFileSync(`${t.wt2}/b.txt`, 'both\n')
  git(t.wt2, 'add', 'b.txt')
  const r = await t.at(2, 'wave', 'take')
  assert.equal(r.code, 1)
  assert.equal(fs.readFileSync(`${t.wt2}/b.txt`, 'utf8'), 'both\n')
  assert.ok(git(t.wt2, 'rev-parse', '--verify', 'MERGE_HEAD'))
  assert.ok(r.out.includes(t.wt2) && r.out.includes('lcw wave take --wave 2') && !r.out.includes('--bypass'), r.out)
  git(t.wt2, 'commit', '-q', '--no-edit')
  assert.equal((await t.at(2, 'wave', 'take')).code, 0)
})

test('a take-in git refuses over uncommitted changes leaves them in the worktree', async () => {
  const t = await overlapping()
  commit(t.wt1, 'b.txt', 'one, reviewed\n')
  fs.writeFileSync(`${t.wt2}/b.txt`, 'not committed\n')
  const had = git(t.wt2, 'rev-parse', 'HEAD')
  assert.equal((await t.at(2, 'wave', 'take')).code, 1)
  assert.equal(fs.readFileSync(`${t.wt2}/b.txt`, 'utf8'), 'not committed\n')
  assert.equal(git(t.wt2, 'rev-parse', 'HEAD'), had)
})

test('an older wave merged straight into a wave in Review leaves the range showing that wave\'s own work only', async () => {
  const t = await three()
  await t.start()
  await passed(t, 1)
  await t.ok('stage', 'Ship', '--wave', '1')
  await t.ok('stage', 'Review', '--wave', '2')
  await t.ok('stage', 'Ship', '--wave', '2')
  await t.start()
  await t.ok('stage', 'Build', '--wave', '3')
  await t.ok('stage', 'Review', '--wave', '3')
  commit(t.wt1, 'f.txt', 'checks fix\n')
  git(t.wt, 'merge', '--no-edit', '-q', 'lcw/tidy-wave-1') // a worker's direct merge past wave 2, not lcw wave take
  commit(t.wt, 'g.txt', 'wave 3 fix\n')
  assert.deepEqual(await shownBy(t, 3), ['g.txt'])
  await t.ok('wave', 'take', '--wave', '2')
  await t.ok('wave', 'take', '--wave', '3')
  assert.deepEqual(await shownBy(t, 3), ['g.txt'])
})

test('merged as it goes, waves are cut from the sweep\'s branch and are reviewed, checked and shipped in any order with no take-in', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=merged')
  await t.cli('wave', 'add', '1', '1')
  await t.start()
  const wt1 = t.wt
  commit(wt1, 'b.txt', 'one\n')
  const ok = async (...a) => { const r = await t.cli(...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r }
  await ok('stage', 'Review')
  const base = git(t.repo, 'rev-parse', 'lcw/tidy')
  assert.equal((await t.start()).code, 0)
  const wt2 = t.wt
  assert.equal(git(wt2, 'rev-parse', 'HEAD'), base, 'cut from the sweep\'s branch, not from wave 1')
  commit(wt2, 'e.txt', 'two\n')
  commit(wt1, 'c.txt', 'wave 1 review fix\n')
  await ok('stage', 'Review', '--wave', '2')
  await passed(t, 1)
  await passed(t, 2)
  await ok('stage', 'Ship', '--wave', '1')
  await ok('stage', 'Ship', '--wave', '2')
  await ok('wave', 'step', 'final checks', '--wave', '2')
  assert.doesNotMatch((await ok('wave', 'step', 'merging', '--wave', '2')).out, /carries/)
  git(wt1, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-2')
  await ok('wave', 'step', 'final checks', '--wave', '1')
  const merging = (await ok('wave', 'step', 'merging', '--wave', '1')).out
  assert.doesNotMatch(merging, /Hold the push/)
  assert.match(merging,/Wave 1 carries 1 commit of wave 2, which has passed its review: pushing its branch publishes it/, 'another wave\'s work merged in by hand goes out with the push, whatever the numbers')
  await ok('wave', 'shipped', '--wave', '2', '--pr', '20')
  assert.equal(git(t.repo, 'rev-parse', 'lcw/tidy'), base, 'the sweep\'s branch follows the default branch, not the waves')
  const ledger = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  assert.ok(!ledger.includes('BYPASS'), ledger)
})

test('final checks of a later wave go ahead of an earlier one\'s, and keep counting when the earlier wave is sent back', async () => {
  const t = await bothShipping()
  const r = await t.at(2, 'wave', 'step', 'final checks')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^went ahead: Wave 1's final checks have not passed yet/m)
  assert.match(r.out, /^went ahead: Wave 2 has not taken in the latest of wave 1,/m)
  assert.equal((await t.at(2, 'wave', 'step', 'merging')).code, 0)
  const checked = t.w(2).checked
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal((await t.at(1, 'stage', 'Build')).code, 0)
  assert.deepEqual([t.w(1).step, t.w(1).checked], [null, null], 'its own checks go')
  assert.deepEqual([t.w(2).step, t.w(2).checked], ['merging', checked])
})

test('commits after the checked one do not hold a wave back: it merges and ships, names the files and keeps the checked commit on record', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  const checked = commit(t.wt, 'b.txt', 'fix\n')
  await t.cli('wave', 'step', 'final checks')
  commit(t.wt, 'README.md', 'a corrected line\n')
  const merging = await t.cli('wave', 'step', 'merging')
  assert.equal(merging.code, 0, merging.out)
  assert.match(merging.out, new RegExp(`^went ahead: Wave 1's final checks ran on ${checked}, and README\\.md changed since\\. .*a comment, or a merge that needed no hand, is no reason`, 'm'))
  assert.equal(t.state().sweep.waves[0].checked, checked)
  const ledger = () => fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  assert.match(ledger(), new RegExp(`wave 1 step: merging at ${checked}$`, 'm'))
  for (const f of ['c', 'd', 'e', 'f', 'g', 'h']) fs.writeFileSync(`${t.wt}/${f}.txt`, 'late\n')
  git(t.wt, 'add', '.')
  git(t.wt, 'commit', '-q', '-m', 'late')
  const before = ledger()
  const again = await t.cli('wave', 'step', 'merging')
  assert.match(again.out, /merging already/)
  assert.equal(ledger(), before, 'a repeat writes nothing')
  const shipped = await t.cli('wave', 'shipped')
  assert.equal(shipped.code, 0, shipped.out)
  assert.match(shipped.out, /README\.md, c\.txt, d\.txt, e\.txt, f\.txt and 2 more \(git diff --name-only \w+\.\.\w+\) changed since/)
  assert.equal(git(t.repo, 'rev-parse', 'lcw/tidy'), git(t.repo, 'rev-parse', 'lcw/tidy-wave-1'))
  assert.equal(t.state().sweep.waves[0].checked, checked)
})

test('a commit that changes no file after the checked one is passed over in silence', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  commit(t.wt, 'b.txt', 'fix\n')
  await t.cli('wave', 'step', 'final checks')
  git(t.wt, 'commit', '-q', '--allow-empty', '-m', 'no change')
  for (const a of [['step', 'merging'], ['shipped']]) {
    const r = await t.cli('wave', ...a)
    assert.equal(r.code, 0, r.out)
    assert.doesNotMatch(r.out, /changed since|final checks/, a.join(' '))
  }
})

test('one run of final checks is recorded for several waves with --at, on a commit that holds each wave\'s tip', async () => {
  const t = await bothShipping()
  await t.at(2, 'wave', 'take')
  const run = git(t.wt2, 'rev-parse', 'HEAD')
  for (const n of [1, 2]) {
    const r = await t.at(n, 'wave', 'step', 'final checks', '--at', run.slice(0, 12))
    assert.equal(r.code, 0, r.out)
    assert.equal(t.w(n).checked, run)
    assert.doesNotMatch(r.out, /changed since/, 'nothing of the wave is missing from that commit')
    const merging = await t.at(n, 'wave', 'step', 'merging')
    assert.equal(merging.code, 0, merging.out)
    assert.doesNotMatch(merging.out, /changed since/, 'the tip is in the checked commit')
  }
})

test('--at is turned down for a commit that holds none of the wave\'s commits, one that is not there, and on another step', async () => {
  const t = await bothShipping()
  commit(t.wt2, 'e.txt', 'wave 2 fix\n')
  const other = git(t.wt1, 'rev-parse', 'HEAD')
  for (const [step, at, why] of [['final checks', other, /holds none of wave 2's commits/], ['final checks', 'nosuch', /No commit nosuch/], ['closures', other, /--at goes with/]]) {
    const r = await t.at(2, 'wave', 'step', step, '--at', at)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, why)
  }
  assert.deepEqual([t.w(2).step, t.w(2).checked], [null, null])
})

test('--at HEAD names the head of the worktree it is typed in', async () => {
  const t = await shipping(1)
  commit(t.wt, 'b.txt', 'fix\n')
  const scratch = `${tmp('combined')}/wt`
  git(t.repo, 'worktree', 'add', '-q', '--detach', scratch, 'lcw/tidy-wave-1')
  const ran = commit(scratch, 'c.txt', 'only here\n')
  const r = await cli(['wave', 'step', 'final checks', '--at', '@', '--wave', '1'], { ...t.o, cwd: scratch })
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].checked, ran)
})

test('--at takes the commit a run was on after the wave has moved past it, and names what changed since', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  const ran = commit(t.wt, 'b.txt', 'fix\n')
  commit(t.wt, 'notes.md', 'a line\n')
  const r = await t.cli('wave', 'step', 'final checks', '--at', ran)
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].checked, ran)
  assert.match(r.out, /final checks ran on .*, and notes\.md changed since/, 'said at this step, while they can still be run again')
  assert.doesNotMatch(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /changed since/, 'merging and landing record it')
  assert.match((await t.cli('wave', 'step', 'merging')).out, /notes\.md changed since/)
})

test('final checks on a commit git has since pruned are said to be gone, and the wave still merges and ships', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  commit(t.wt, 'b.txt', 'fix\n')
  const scratch = `${tmp('combined')}/wt`
  git(t.repo, 'worktree', 'add', '-q', '--detach', scratch, 'lcw/tidy-wave-1')
  const ran = commit(scratch, 'c.txt', 'only here\n')
  await t.cli('wave', 'step', 'final checks', '--at', ran)
  git(t.repo, 'worktree', 'remove', scratch)
  git(t.repo, 'gc', '-q', '--prune=now')
  for (const a of [['wave', 'step', 'merging'], ['wave', 'shipped']]) {
    const r = await t.cli(...a)
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /^went ahead: Wave 1's final checks ran on .*, which is gone from the repository/m)
  }
})

test('an empty wave merges behind a wave whose checked commit is gone', async () => {
  const t = await overlapping()
  await t.at(2, 'stage', 'Review')
  await passed(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(2, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  t.edit((s) => { s.sweep.waves[0].checked = '1'.repeat(40) })
  const r = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
})

test('a commit dropped since the final checks is named, though the tip is in the checked commit', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  commit(t.wt, 'b.txt', 'fix\n')
  commit(t.wt, 'needed.txt', 'needed\n')
  await t.cli('wave', 'step', 'final checks')
  git(t.wt, 'reset', '-q', '--hard', 'HEAD~1')
  assert.match((await t.cli('wave', 'step', 'merging')).out, /needed\.txt changed since/)
  assert.match((await t.cli('wave', 'shipped')).out, /needed\.txt changed since/)
})

test('an amend that drops a file since the final checks names that file and not the ones it left alone', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  fs.writeFileSync(`${t.wt}/b.txt`, 'fix\n')
  git(t.wt, 'add', 'b.txt')
  commit(t.wt, 'needed.txt', 'needed\n')
  await t.cli('wave', 'step', 'final checks')
  git(t.wt, 'rm', '-q', 'needed.txt')
  git(t.wt, 'commit', '-q', '--amend', '--no-edit')
  const out = (await t.cli('wave', 'step', 'merging')).out
  assert.match(out, /, and needed\.txt changed since/)
})

test('after one run on several waves, a later wave that takes in an earlier one is not told its checked work changed', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  await t.start()
  await t.cli('stage', 'Build')
  await t.start()
  const [wt1, wt2] = [t.state().sweep.waves[0].worktree, t.wt]
  commit(wt1, 'w1.txt', 'one\n')
  commit(wt2, 'w2.txt', 'two\n')
  const at = async (n, ...a) => { const r = await t.cli(...a, '--wave', String(n)); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r }
  for (const n of [1, 2]) { await at(n, 'stage', 'Review'); await passed(t, n); await at(n, 'stage', 'Ship') }
  git(t.repo, 'checkout', '-q', '--detach', 'lcw/tidy-wave-1')
  git(t.repo, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-2')
  const run = git(t.repo, 'rev-parse', 'HEAD')
  git(t.repo, 'checkout', '-q', 'main')
  await at(1, 'wave', 'step', 'final checks', '--at', run)
  const second = await at(2, 'wave', 'step', 'final checks', '--at', run)
  assert.doesNotMatch(second.out, /Wave 1's final checks/, 'one run covers both')
  commit(wt1, 'late.txt', 'late\n')
  await at(1, 'wave', 'step', 'merging')
  await at(1, 'wave', 'shipped')
  await at(2, 'wave', 'take')
  const r = await at(2, 'wave', 'step', 'merging')
  assert.match(r.out, /, and late\.txt changed since/)
})

test('a wave that lacks what has landed is told which wave that is, and how to take it in once git cannot fast-forward', async () => {
  const t = await bothShipping()
  commit(t.wt2, 'w2.txt', 'two\n')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  const checks = await t.at(2, 'wave', 'step', 'final checks')
  assert.match(checks.out, /Wave 2 has not taken in the latest of wave 1,/)
  await t.at(2, 'wave', 'step', 'merging')
  const r = await t.at(2, 'wave', 'shipped')
  assert.equal(r.code, 1)
  assert.match(r.out, /lcw wave take --wave 2/)
})

test('a repeat of step merging on the head that was checked says it is at merging already and changes nothing', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  const tip = commit(t.wt, 'b.txt', 'fix\n')
  await t.cli('wave', 'step', 'final checks')
  await t.cli('wave', 'step', 'merging')
  const before = JSON.stringify(t.state().sweep)
  const ledger = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  const r = await t.cli('wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.ok(r.out.includes(tip), r.out)
  assert.equal(JSON.stringify(t.state().sweep), before)
  assert.equal(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), ledger)
})

test('a shipped wave\'s worktree stays as the latest work until a later wave ships', async () => {
  const t = await bothShipping()
  commit(t.wt2, 'w2.txt', 'two\n')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  await t.at(2, 'wave', 'take')
  await t.at(2, 'wave', 'step', 'final checks')
  await t.at(2, 'wave', 'step', 'merging')
  const r = await t.at(1, 'wave', 'shipped')
  assert.equal(r.code, 0, r.out)
  assert.doesNotMatch(r.out, /land with/, 'in order, nothing goes along')
  assert.ok(fs.existsSync(t.wt1))
  assert.match((await t.cli('status')).out, /^ {2}review range: git diff lcw\/tidy\.\.\.lcw\/tidy-wave-2$/m, 'wave 2 reads its own changes on top of what landed')
  assert.equal((await t.cli('wave', 'shipped')).code, 0, 'the only open wave')
  assert.deepEqual([fs.existsSync(t.wt1), t.w(1).worktree, fs.existsSync(t.wt2)], [false, null, true])
  assert.notEqual(git(t.repo, 'branch', '--list', 'lcw/tidy-wave-1'), '', 'its branch stays')
  assert.equal(git(t.repo, 'rev-parse', 'lcw/tidy'), git(t.wt2, 'rev-parse', 'HEAD'))
  assert.match((await t.cli('status')).out, new RegExp(`^latest work: ${t.wt2}$`, 'm'))
})

/** Waves 1, 2 and 3, each cut from the one before: wave 1 holds three commits when wave 2 is cut, and one more (d.txt) after. */
async function chain(prs) {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1')
  await t.start()
  const wt1 = t.wt
  for (const f of ['a1.txt', 'a2.txt', 'a3.txt']) commit(wt1, f, 'one\n')
  await t.cli('stage', 'Review')
  await t.start()
  const wt2 = t.wt
  commit(wt2, 'b.txt', 'two\n')
  await t.cli('stage', 'Review', '--wave', '2')
  await t.start()
  const wt3 = t.wt
  commit(wt3, 'c.txt', 'three\n')
  commit(wt1, 'd.txt', 'one, later\n')
  // one at the end no longer cuts a wave from another: such a chain is one begun before it stopped
  if (prs) await t.cli('set', `sweep.prs=${prs}`)
  const at = async (n, ...a) => await t.cli(...a, '--wave', String(n))
  const ok = async (n, ...a) => { const r = await at(n, ...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r }
  const land = async (n) => {
    await ok(n, 'stage', 'Review')
    await passed(t, n)
    await ok(n, 'stage', 'Ship')
    await ok(n, 'wave', 'step', 'final checks')
    await ok(n, 'wave', 'step', 'merging')
    return await ok(n, 'wave', 'shipped')
  }
  return { ...t, wt1, wt2, wt3, at, ok, land, shown: (n) => shownBy(t, n), w: (n) => t.state().sweep.waves[n - 1] }
}

/** The files each review range of an open wave shows, as lcw status prints them. */
async function shownBy(t, n) {
  const out = (await t.cli('status')).out
  const block = out.slice(out.search(new RegExp(`^wave ${n}:`, 'm'))).split('\n  plan:')[0]
  const ranges = [...block.matchAll(/review range.*: git diff (\S+)$/gm)].map((m) => m[1])
  return [...new Set(ranges.flatMap((r) => git(t.repo, 'diff', '--name-only', r).split('\n').filter(Boolean)))].sort()
}

const OF_WAVE_1 = ['a1.txt', 'a2.txt', 'a3.txt', 'd.txt']

test('a wave lands ahead of an earlier one once that one\'s review passed, says what goes along, and every open wave\'s review range still shows its own work and no other', async () => {
  const t = await chain()
  await t.ok(2, 'stage', 'Review')
  await passed(t, 2)
  await t.ok(2, 'stage', 'Ship')
  await t.ok(2, 'wave', 'step', 'final checks')
  const refused = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(refused.code, 1, refused.out)
  assert.match(refused.out, /holds commits of wave 1, whose Review has not passed[\s\S]*\nNext: get wave 1 through its Review first: /)
  await passed(t, 1)
  await t.ok(1, 'wave', 'step', 'closures')
  const r = await t.land(2)
  assert.match(r.out, /Wave 1 has passed its review; 3 of its commits land with wave 2\. It has later commits, which do not go along\./)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /went ahead: Wave 1 has passed/)
  assert.deepEqual(await t.shown(1), OF_WAVE_1)
  assert.deepEqual(await t.shown(3), ['c.txt'])
  assert.match((await t.cli('status')).out, new RegExp(`^latest work: ${t.wt3}$`, 'm'), 'an open wave newer than the landed one')
  await t.ok(1, 'wave', 'take')
  assert.deepEqual(await t.shown(1), OF_WAVE_1, 'the take-in moves nothing out of the range')
  assert.deepEqual(await t.shown(3), ['c.txt'])
  const last = await t.land(1)
  assert.doesNotMatch(last.out, /land with wave 1/)
  assert.equal(git(t.repo, 'rev-parse', 'lcw/tidy'), git(t.wt1, 'rev-parse', 'HEAD'))
  assert.deepEqual([t.w(1).status, t.w(1).empty, fs.existsSync(t.wt2), t.w(2).worktree], ['shipped', undefined, false, null], 'the wave that landed last keeps its worktree, not the highest numbered')
  assert.deepEqual(await t.shown(3), ['c.txt'])
})

test('status names the wave that landed last once a lower one lands after a higher', async () => {
  const t = await bothShipping()
  await t.cli('set', 'sweep.prs=stacked')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(2, 'wave', 'take')
  await t.at(2, 'wave', 'step', 'final checks')
  await t.at(2, 'wave', 'step', 'merging')
  await t.at(2, 'wave', 'shipped')
  assert.doesNotMatch((await t.cli('status')).out, /landed last/, 'the highest shipped wave is the base as it stands')
  commit(t.wt1, 'f.txt', 'a second closure\n')
  await t.at(1, 'wave', 'take')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  await t.at(1, 'wave', 'shipped')
  assert.match((await t.cli('status')).out, /^landed last: wave 1 \(lcw\/tidy-wave-1\), the base of a stacked pull request$/m)
})

test('after the lower wave lands last, its worktree is the latest work and the next wave at merging builds on its checks', async () => {
  const t = await bothShipping()
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(2, 'wave', 'take')
  await t.at(2, 'wave', 'step', 'final checks')
  await t.at(2, 'wave', 'step', 'merging')
  assert.equal((await t.at(2, 'wave', 'shipped')).code, 0)
  commit(t.wt1, 'f.txt', 'a second closure\n')
  await t.at(1, 'wave', 'take')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  const r = await t.at(1, 'wave', 'shipped')
  assert.equal(r.code, 0, r.out)
  assert.match((await t.cli('status')).out, new RegExp(`^latest work: ${t.wt1}$`, 'm'))
})

for (const prs of ['stacked', 'end']) {
  test(`a wave with nothing left to land is recorded as landed with the later wave, never as empty (${prs})`, async () => {
    const t = await chain(prs)
    git(t.wt1, 'reset', '-q', '--hard', 'HEAD~1')
    await passed(t, 1)
    await t.ok(1, 'stage', 'Ship')
    assert.match((await t.land(2)).out, /3 of its commits land with wave 2\.(?! It has later)/)
    await t.ok(1, 'stage', 'Ship')
    await t.ok(1, 'wave', 'step', 'merging')
    assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), new RegExp(`wave 1 step: merging at ${git(t.wt1, 'rev-parse', 'HEAD')}$`, 'm'))
    assert.equal(t.w(1).checked, null, 'no checks are claimed for it')
    const r = await t.ok(1, 'wave', 'shipped')
    assert.match(r.out, /wave 1 shipped: .*dropped; its work landed with wave 2/)
    assert.doesNotMatch(r.out, /empty|no commits/)
    assert.equal(git(t.repo, 'rev-parse', 'lcw/tidy'), git(t.wt2, 'rev-parse', 'HEAD'), 'the sweep\'s branch does not move back')
    assert.ok(fs.existsSync(t.wt2), 'the latest work stays')
    const out = (await t.cli('status')).out
    assert.match(out, /^ {2}1 \[shipped\].*landed with wave 2, no PR$/m)
    assert.match(out, new RegExp(`^latest work: ${t.wt3}$`, 'm'))
    if (prs === 'stacked') assert.match((await t.cli('wave', 'pr', '1', '9')).out, /landed with wave 2/)
  })
}

test('a wave whose work all landed with a later one goes to merging from Review with no word of a take-in', async () => {
  const t = await chain('stacked')
  git(t.wt1, 'reset', '-q', '--hard', 'HEAD~1')
  await passed(t, 1)
  await t.ok(1, 'wave', 'step', 'closures')
  await t.land(2)
  const r = await t.at(1, 'wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^wave 1 stage Ship$/m)
  assert.doesNotMatch(r.out, /taken in|wave take/)
})

test('an earlier wave in Ship with nothing judged is not taken for reviewed, and one at its final checks with a verdict is', async () => {
  const unreviewed = await hunting()
  await unreviewed.cli('wave', 'add', '1', '1')
  await unreviewed.start()
  commit(unreviewed.wt, 'b.txt', 'one\n')
  await unreviewed.cli('stage', 'Build')
  await unreviewed.cli('stage', 'Ship', ...BYPASS_FLAG)
  await unreviewed.start()
  commit(unreviewed.wt, 'c.txt', 'two\n')
  await unreviewed.cli('stage', 'Ship', '--wave', '2', ...BYPASS_FLAG)
  await unreviewed.cli('wave', 'step', 'final checks', '--wave', '2')
  assert.match((await unreviewed.cli('wave', 'step', 'merging', '--wave', '2', ...BYPASS_FLAG)).out, /commits? of wave 1, which has not passed its review \(it is in Ship\)/)

  const t = await overlapping()
  commit(t.wt2, 'e.txt', 'wave 2 fix\n')
  await t.at(2, 'stage', 'Review')
  await passed(t, 2)
  await t.at(2, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(2, 'wave', 'step', 'final checks')
  assert.match((await t.at(2, 'wave', 'step', 'merging')).out, /holds commits of wave 1, whose Review has not passed/)
  await passed(t, 1)
  const merging = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(merging.code, 0, merging.out)
  assert.match(merging.out, /commits? of wave 1, which has passed its review: pushing its branch publishes/)
})

test('a take-in merge that is all a wave has left to land is named and recorded with the wave that lands it', async () => {
  const t = await three()
  await t.start()
  const wt2 = t.wt
  commit(wt2, 'shared.txt', 'wave 2 fix\n')
  await t.ok('stage', 'Review', '--wave', '2')
  await t.start()
  commit(t.wt, 'w3.txt', 'three\n')
  commit(t.wt1, 'shared.txt', 'wave 1 fix\n')
  assert.equal((await t.cli('wave', 'take', '--wave', '2')).code, 1, 'it conflicts')
  assert.throws(() => git(wt2, 'merge', '-q', '--no-ff', 'lcw/tidy-wave-1'))
  const resolved = commit(wt2, 'shared.txt', 'both, settled by hand\n')
  await t.ok('stage', 'Review', '--wave', '3')
  await passed(t, 3)
  for (const n of [1, 2]) {
    await passed(t, n)
    await t.ok('wave', 'step', 'closures', '--wave', String(n))
  }
  await t.ok('stage', 'Ship', '--wave', '3')
  await t.ok('wave', 'step', 'final checks', '--wave', '3')
  await t.ok('wave', 'step', 'merging', '--wave', '3')
  await t.ok('wave', 'shipped', '--wave', '3')
  await t.ok('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'w4.txt', 'four\n')
  git(t.wt, 'merge', '-q', '--no-edit', 'lcw/tidy')
  await t.ok('stage', 'Review', '--wave', '4')
  await passed(t, 4)
  await t.ok('stage', 'Ship', '--wave', '4')
  await t.ok('wave', 'step', 'final checks', '--wave', '4')
  await t.ok('wave', 'step', 'merging', '--wave', '4')
  const r = await t.ok('wave', 'shipped', '--wave', '4')
  assert.match(r.out, /went ahead: Wave 2 .*; 1 of its commits lands with wave 4\./)
  assert.equal(t.w(2).landed.at(-1).to, resolved)
})

test('a wave going to merging says which unlanded commits of an earlier wave pushing its branch publishes', async () => {
  const t = await chain('stacked')
  await passed(t, 2)
  await t.ok(2, 'stage', 'Ship')
  await t.ok(2, 'wave', 'step', 'final checks')
  await passed(t, 1)
  await t.ok(1, 'wave', 'step', 'closures')
  const said = /Wave 2 carries 3 commits of wave 1, which has passed its review: pushing its branch publishes them.*Hold the push: wave 1 has later commits this one lacks\. Take them in first: lcw wave take --wave 2/
  assert.match((await t.ok(2, 'wave', 'step', 'merging')).out, said)
  assert.match((await t.ok(2, 'wave', 'step', 'merging')).out, said, 'a repeat says it too')
  assert.doesNotMatch(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /carries/)
  await t.ok(1, 'stage', 'Ship')
  await t.ok(1, 'wave', 'step', 'final checks')
  assert.doesNotMatch((await t.ok(1, 'wave', 'step', 'merging')).out, /carries/, 'wave 1 holds no other wave\'s work')
})

for (const landed of [false, true]) test(`a stacked wave is held until it has the fixes of the reviewed wave beneath it${landed ? ', which has landed' : ''}`, async () => {
  const t = await chain('stacked')
  await passed(t, 1)
  await t.ok(1, 'wave', 'step', 'closures')
  await passed(t, 2)
  await t.ok(2, 'stage', 'Ship')
  await t.ok(2, 'wave', 'step', 'final checks')
  await t.ok(2, 'wave', 'step', 'merging')
  commit(t.wt1, 'a1.txt', 'review fix\n')
  await t.ok(1, 'wave', 'round')
  await t.ok(1, 'stage', 'Ship')
  if (landed) {
    await t.ok(1, 'wave', 'step', 'final checks')
    await t.ok(1, 'wave', 'step', 'merging')
    await t.ok(1, 'wave', 'shipped', '--pr', '10')
  }
  assert.match((await t.ok(2, 'wave', 'step', 'merging')).out, /Hold the push: .*lacks\. Take them in first: lcw wave take --wave 2/)
  await t.ok(2, 'wave', 'take')
  await t.ok(2, 'wave', 'step', 'final checks')
  assert.doesNotMatch((await t.ok(2, 'wave', 'step', 'merging')).out, /Hold the push/)
  assert.equal(git(t.repo, 'show', 'lcw/tidy-wave-2:a1.txt'), 'review fix')
})

for (const prs of ['merged', 'end']) test(`a wave that lacks what a reviewed wave merged in by hand has changed since is told to hold its push (${prs})`, async () => {
  const t = await chain(prs)
  await passed(t, 1)
  await t.ok(1, 'stage', 'Ship')
  git(t.wt2, 'merge', '-q', '--no-edit', 'lcw/tidy-wave-1')
  git(t.wt1, 'revert', '--no-edit', 'HEAD')
  await passed(t, 2)
  await t.ok(2, 'stage', 'Ship')
  assert.match((await t.ok(2, 'wave', 'step', 'merging')).out, /Hold the push: wave 1 has later commits this one lacks/)
})

test('a wave whose review has passed is named as passed when its commits go along', async () => {
  const t = await chain()
  await passed(t, 1)
  await t.ok(1, 'stage', 'Ship')
  assert.match((await t.land(2)).out, /Wave 1 has passed its review; 3 of its commits land with wave 2\./)
})

test('a later wave holding nothing of the earlier one lands with no word of it, and the earlier one can still take in and land', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  await t.start()
  const wt1 = t.wt
  await t.cli('stage', 'Build')
  await t.start()
  const wt2 = t.wt
  commit(wt1, 'w1.txt', 'one\n')
  commit(wt2, 'b.txt', 'two\n')
  const at = async (n, ...a) => await t.cli(...a, '--wave', String(n))
  const reviewed = await at(2, 'stage', 'Review')
  assert.equal(reviewed.code, 0, reviewed.out)
  const said = [reviewed.out]
  await passed(t, 2)
  for (const a of [['wave', 'step', 'final checks'], ['stage', 'Ship'], ['wave', 'step', 'merging'], ['wave', 'shipped']]) {
    const r = await at(2, ...a)
    assert.equal(r.code, 0, r.out)
    said.push(r.out)
  }
  assert.doesNotMatch(said.join('\n'), /went ahead|[Ww]ave 1'?s? (final|has|is)|with wave 2/)
  await t.cli('stage', 'Review', '--wave', '1')
  const taken = await at(1, 'wave', 'take')
  assert.equal(taken.code, 0, taken.out)
  assert.match((await t.cli('status')).out, /^ {2}review range: git diff lcw\/tidy\.\.\.lcw\/tidy-wave-1$/m)
})

test('a wave built beside one still being built takes in what a later wave landed ahead of both', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1')
  await t.start()
  await t.cli('stage', 'Build')
  await t.start()
  const wt2 = t.wt
  await t.cli('stage', 'Build')
  await t.start()
  const wt3 = t.wt
  commit(wt2, 'b.txt', 'two\n')
  commit(wt3, 'c.txt', 'three\n')
  const at = async (n, ...a) => await t.cli(...a, '--wave', String(n))
  for (const n of [2, 3]) await at(n, 'stage', 'Review')
  await passed(t, 3)
  for (const a of [['stage', 'Ship'], ['wave', 'step', 'final checks'], ['wave', 'step', 'merging'], ['wave', 'shipped']]) assert.equal((await at(3, ...a)).code, 0, a.join(' '))
  const r = await at(2, 'wave', 'take')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /took in lcw\/tidy/)
  const out = (await t.cli('status')).out
  assert.match(out, /^ {2}review range: git diff lcw\/tidy\.\.\.lcw\/tidy-wave-2$/m)
})

test('a hunt\'s worktree holds what a wave landed ahead of an open one', async () => {
  const t = await chain()
  for (const n of [1, 2]) {
    await passed(t, n)
    await t.ok(n, 'wave', 'step', 'closures')
  }
  await t.land(3)
  await t.land(2)
  t.edit((s) => { s.sweep.sorted = true })
  git(t.wt1, 'reset', '-q', '--hard', 'HEAD~1')
  const r = await t.cli('stage', 'Hunt')
  assert.equal(r.code, 0, r.out)
  const dir = /^latest work: ([^,]+),/m.exec(r.out)[1]
  for (const f of ['b.txt', 'c.txt']) assert.ok(fs.existsSync(`${dir}/${f}`), f)
})

test('a wave that starts Build from Plan with no fix recorded is told to record its fixes, and still changes stage', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  const r = await t.cli('stage', 'Build')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^note: wave 1 has no fix recorded\. Record each fix it builds \(lcw req add F<id> "<recipe in a line>" --wave 1\)/m)
  assert.equal(t.state().sweep.waves[0].stage, 'Build')
})

test('the no-fix note is left out for a wave with a fix, and on a return from Review to Build', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  await t.cli('req', 'add', 'F1', 'one')
  assert.doesNotMatch((await t.cli('stage', 'Build')).out, /no fix recorded/)
  const u = await hunting()
  await u.cli('wave', 'add', '1')
  await u.start()
  await u.cli('stage', 'Review')
  const r = await u.cli('stage', 'Build')
  assert.equal(r.code, 0, r.out)
  assert.doesNotMatch(r.out, /no fix recorded/)
})

test('merged as it goes, a small wave queued last starts, ships and lands ahead of the waves queued before it, which still start after it', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=merged')
  await t.cli('wave', 'add', '20', '20')
  await t.cli('wave', 'add', '1')
  const r = await t.start('--wave', '3')
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(t.state().sweep.waves.map((w) => w.status), ['queued', 'queued', 'running'])
  commit(t.wt, 'b.txt', 'small fix\n')
  for (const stage of ['Build', 'Review']) assert.equal((await t.cli('stage', stage)).code, 0, stage)
  await passed(t, 3)
  assert.equal((await t.cli('stage', 'Ship')).code, 0)
  const shipped = await t.ship('--pr', '7')
  assert.equal(shipped.code, 0, shipped.out)
  assert.equal((await t.cli('wave', 'start', '--wave', '3')).code, 1, 'it has started already')
  const next = await t.start()
  assert.equal(next.code, 0, next.out)
  assert.deepEqual(t.state().sweep.waves.map((w) => w.status), ['running', 'queued', 'shipped'])
  assert.equal(t.state().sweep.waves[0].after, 'lcw/tidy')
})

test('stacked, a queued wave does not start ahead of the one before it', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=stacked')
  await t.cli('wave', 'add', '2', '1')
  const r = await t.start('--wave', '2')
  assert.equal(r.code, 1)
  assert.match(r.out, /start in order/)
  assert.deepEqual(t.state().sweep.waves.map((w) => w.status), ['queued', 'queued'])
  assert.equal((await t.start('--wave', '1')).code, 0)
})

for (const prs of ['stacked', 'end']) {
  test(`a later wave landing leaves a wave that took a later fix in showing its own commits, not only that fix (${prs})`, async () => {
    const t = await hunting()
    await t.cli('set', `sweep.prs=${prs}`)
    await t.cli('wave', 'add', '1', '1', '1')
    await t.start()
    const wt1 = t.wt
    commit(wt1, 'w1-first.txt', 'one\n')
    await t.cli('stage', 'Review')
    await t.start()
    for (const f of ['b1.txt', 'b2.txt', 'b3.txt']) commit(t.wt, f, 'two\n')
    await t.cli('stage', 'Review', '--wave', '2')
    await t.start()
    commit(t.wt, 'c.txt', 'three\n')
    commit(wt1, 'w1-later.txt', 'one, later\n')
    assert.equal((await t.cli('wave', 'take', '--wave', '2')).code, 0)
    for (const n of [1, 2]) {
      await passed(t, n)
      assert.equal((await t.cli('wave', 'step', 'closures', '--wave', String(n))).code, 0)
    }
    assert.equal((await t.cli('stage', 'Review', '--wave', '3')).code, 0)
    await passed(t, 3)
    for (const a of [['stage', 'Ship'], ['wave', 'step', 'final checks'], ['wave', 'step', 'merging'], ['wave', 'shipped']]) assert.equal((await t.cli(...a, '--wave', '3')).code, 0, a.join(' '))
    assert.deepEqual(await shownBy(t, 2), ['b1.txt', 'b2.txt', 'b3.txt'])
    assert.deepEqual(await shownBy(t, 1), ['w1-first.txt', 'w1-later.txt'])
    const files = (await t.cli('wave', 'files')).out
    assert.match(files, /^ {2}w1-later\.txt \(wave 1\)$/m)
  })
}

/** Waves 1 to 3 started beside each other, all in Build, each in its own worktree. */
async function besideThree() {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1')
  const wts = []
  for (let n = 0; n < 3; n++) {
    await t.start()
    wts.push(t.wt)
    await t.cli('stage', 'Build', '--wave', String(n + 1))
  }
  const ok = async (n, ...a) => { const r = await t.cli(...a, '--wave', String(n)); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r }
  const land = async (n) => {
    await ok(n, 'stage', 'Review')
    await passed(t, n)
    await ok(n, 'stage', 'Ship')
    await ok(n, 'wave', 'step', 'final checks')
    await ok(n, 'wave', 'step', 'merging')
    return await ok(n, 'wave', 'shipped')
  }
  return { ...t, wts, ok, land }
}

test('a wave ready to land behind one still being built takes in what an earlier wave landed, and lands', async () => {
  const t = await besideThree()
  commit(t.wts[0], 'w1.txt', 'one\n')
  commit(t.wts[2], 'c.txt', 'three\n')
  await t.land(1)
  await t.ok(3, 'stage', 'Review')
  await passed(t, 3)
  await t.ok(3, 'stage', 'Ship')
  await t.ok(3, 'wave', 'step', 'final checks')
  await t.ok(3, 'wave', 'step', 'merging')
  const stuck = await t.cli('wave', 'shipped', '--wave', '3')
  assert.match(stuck.out, /lcw wave take --wave 3/)
  assert.match((await t.ok(3, 'wave', 'take')).out, /took in lcw\/tidy:/)
  const ledger = () => fs.readFileSync(`${t.dir}/waves/3/ledger.md`, 'utf8')
  const had = [git(t.wts[2], 'rev-parse', 'HEAD'), ledger()]
  assert.match((await t.ok(3, 'wave', 'take')).out, /has lcw\/tidy already/)
  assert.deepEqual([git(t.wts[2], 'rev-parse', 'HEAD'), ledger()], had, 'a second call takes nothing in and records nothing')
  assert.deepEqual(await shownBy(t, 3), ['c.txt'])
  await t.ok(3, 'wave', 'shipped')
  assert.ok(fs.existsSync(`${t.wts[2]}/w1.txt`))
})

test('a conflicted take-in past an unbuilt wave, once resolved, is finished without that wave\'s half-built work, and the wave lands', async () => {
  const t = await besideThree()
  commit(t.wts[0], 'w.txt', 'one\n')
  commit(t.wts[1], 'half.txt', 'half built\n')
  commit(t.wts[2], 'w.txt', 'three\n')
  await t.land(1)
  assert.equal((await t.cli('wave', 'take', '--wave', '3')).code, 1)
  assert.throws(() => git(t.wts[2], 'merge', '--no-ff', '-q', 'lcw/tidy'))
  commit(t.wts[2], 'w.txt', 'one and three\n')
  const again = await t.ok(3, 'wave', 'take')
  assert.match(again.out, /has lcw\/tidy already/)
  assert.equal(fs.existsSync(`${t.wts[2]}/half.txt`), false)
  await t.land(3)
})

test('a wave holding an unlanded wave\'s commits and landed work apart from them shows neither as its own', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1', '1', '1')
  const wts = []
  const start = async (stage) => {
    wts.push(/^worktree: (.+)$/m.exec((await t.start()).out)[1])
    await t.cli('stage', stage, '--wave', String(wts.length))
  }
  const ok = async (n, ...a) => { const r = await t.cli(...a, '--wave', String(n)); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r }
  const land = async (n) => { await passed(t, n); for (const a of [['stage', 'Ship'], ['wave', 'step', 'final checks'], ['wave', 'step', 'merging'], ['wave', 'shipped']]) await ok(n, ...a) }
  await start('Build')
  await start('Build')
  commit(wts[1], 'two.txt', 'two\n')
  await ok(2, 'stage', 'Review')
  await start('Build') // cut from wave 2, so it holds two.txt
  await start('Build') // beside wave 3, cut where it was
  commit(wts[0], 'one.txt', 'one\n')
  commit(wts[3], 'four.txt', 'four\n')
  await ok(1, 'stage', 'Review')
  await land(1)
  await ok(4, 'stage', 'Review')
  await ok(4, 'wave', 'take')
  assert.deepEqual(await shownBy(t, 4), ['four.txt'])
  await start('Review')
  commit(wts[4], 'five.txt', 'five\n')
  for (const n of [2, 4]) {
    await passed(t, n)
    await ok(n, 'wave', 'step', 'closures')
  }
  await land(5)
  assert.deepEqual([await shownBy(t, 2), await shownBy(t, 4)], [['two.txt'], ['four.txt']], 'what wave 5 carried stays shown')
})

test('a wave started beside an unbuilt one after a later wave landed holds what landed', async () => {
  const t = await besideThree()
  commit(t.wts[1], 'b.txt', 'two\n')
  await t.land(2)
  await t.cli('wave', 'add', '1')
  const r = await t.start()
  assert.equal(r.code, 0, r.out)
  assert.ok(fs.existsSync(`${/^worktree: (.+)$/m.exec(r.out)[1]}/b.txt`))
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 4 started .*cut from lcw\/tidy, not where wave 1 was cut, at \w+$/m)
})

test('a wave started after one that lacks landed work is told so, with the take-ins that bring it', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1', '1')
  await t.start()
  await t.cli('stage', 'Build')
  await t.start()
  const wt2 = t.wt
  await t.cli('stage', 'Build', '--wave', '2')
  commit(wt2, 'b.txt', 'two\n')
  assert.equal((await t.cli('stage', 'Review', '--wave', '2')).code, 0)
  await passed(t, 2)
  for (const a of [['stage', 'Ship'], ['wave', 'step', 'final checks'], ['wave', 'step', 'merging'], ['wave', 'shipped']]) assert.equal((await t.cli(...a, '--wave', '2')).code, 0, a.join(' '))
  await t.cli('stage', 'Review', '--wave', '1')
  const r = await t.start()
  assert.match(r.out, /^Wave 1, the wave before wave 3, has not taken in the latest of wave 2, so wave 3, cut from it, lacks that too\. Run lcw wave take --wave 1 first, then lcw wave take --wave 3\.$/m)
  assert.ok(!fs.existsSync(`${t.wt}/b.txt`))
})

test('requirements.txt and CMakeLists.txt are named with the code, not left behind five documents', async () => {
  const t = await shipping(1)
  await passed(t, 1)
  commit(t.wt, 'x.txt', 'fix\n')
  await t.cli('wave', 'step', 'final checks')
  fs.mkdirSync(`${t.wt}/src`)
  for (const f of ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'requirements.txt', 'src/CMakeLists.txt']) fs.writeFileSync(`${t.wt}/${f}`, 'late\n')
  git(t.wt, 'add', '.')
  git(t.wt, 'commit', '-q', '-m', 'late')
  assert.match((await t.cli('wave', 'step', 'merging')).out, /, and requirements\.txt, src\/CMakeLists\.txt, a\.md/)
})

test('files changed after the final checks are named code first, with the command that lists them all', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'x.txt', 'fix\n')
  await t.cli('stage', 'Review')
  await passed(t, 1)
  await t.cli('wave', 'step', 'final checks')
  await t.cli('stage', 'Ship')
  fs.mkdirSync(`${t.wt}/src`)
  for (const f of ['a.md', 'b.mdx', 'c.txt', 'd.rst', 'e.md', 'src/money.js']) fs.writeFileSync(`${t.wt}/${f}`, 'late\n')
  git(t.wt, 'add', '.')
  git(t.wt, 'commit', '-q', '-m', 'late')
  const out = (await t.cli('wave', 'step', 'merging')).out
  assert.match(out, /, and src\/money\.js, a\.md/)
  const command = /and 1 more \(git diff --name-only (\w+\.\.\w+)\)/.exec(out)
  assert.ok(command, out)
  assert.equal(git(t.wt, 'diff', '--name-only', command[1]).split('\n').length, 6)
})

test('a wave is shown by its number, on status and on wave, shipped and queued ones too, and wave alone lists them', async () => {
  const t = await overlapping()
  await t.cli('wave', 'add', '3')
  const one = await t.cli('status', '--wave', '1')
  assert.equal(one.code, 0, one.out)
  assert.match(one.out, /^ {2}1 \[running\] /m)
  assert.match(one.out, /^wave 1: Review/m)
  assert.doesNotMatch(one.out, /^wave 2:|ledger \(last/m)
  for (const a of [['status', '1'], ['wave', '1'], ['wave', '--wave', '1'], ['--wave', '1', 'status']]) assert.equal((await t.cli(...a)).out, one.out, a.join(' '))
  assert.match((await t.cli('status', '--wave', '3')).out, /^ {2}3 \[queued\] 3 fixes/m)
  for (const a of [['wave'], ['wave', 'list']]) {
    const r = await t.cli(...a)
    assert.equal(r.code, 0, r.out)
    assert.deepEqual([...r.out.matchAll(/^ {2}(\d) \[(\w+)\]/gm)].map((m) => m.slice(1).join(' ')), ['1 running', '2 running', '3 queued'])
  }
  assert.match((await t.cli('status', '9')).out, /ledger \(last 15\)/, 'a number that is no wave changes nothing')
})

test('a wave\'s task is shown without --wave, and with several waves open the list says whose each is', async () => {
  const t = await overlapping()
  await t.at(1, 'task', 'add', 'T1', 'first')
  await t.at(2, 'task', 'add', 'T1', 'second')
  assert.equal((await t.cli('task')).out, 'wave 1: T1 [todo] first\nwave 2: T1 [todo] second\n')
  assert.equal((await t.cli('task', 'T1', '--wave', '2')).out, 'T1 [todo] second\n')
})

test('a queued wave takes a ledger line, and keeps it when it starts', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '2')
  const r = await t.cli('ledger', 'waits for the branch', '--wave', '1')
  assert.equal(r.code, 0, r.out)
  await t.start()
  assert.match(fs.readFileSync(`${t.dir}/waves/1/ledger.md`, 'utf8'), /waits for the branch/)
})

test('a fix added to a queued wave, or ids given where wave add takes counts, are answered with the ways to say it', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '2')
  const before = JSON.stringify(t.state())
  const req = await t.cli('req', 'add', 'F1', 'x', '--wave', '1')
  assert.equal(req.code, 1)
  assert.match(req.out, /queued.*lcw wave start.*lcw wave size/)
  const add = await t.cli('wave', 'add', 'F1,F2')
  assert.equal(add.code, 1)
  assert.match(add.out, /lcw wave add 2.*lcw wave add 1 1.*lcw req add/)
  assert.equal(JSON.stringify(t.state()), before)
})

test('a stacked sweep refuses a bare number past the front wave, and starts no other in its place', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  const r = await t.start('2')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /they start in order.*Nothing was changed\./)
  assert.deepEqual(t.state().sweep.waves.map((x) => x.status), ['queued', 'queued'])
})

test('a bare wave number names the wave to act on, and no other wave is touched', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=end')
  await t.cli('wave', 'add', '1', '1', '1', '1')
  assert.equal((await t.start('3')).code, 0)
  const w = (n) => t.state().sweep.waves[n - 1]
  assert.deepEqual(t.state().sweep.waves.map((x) => x.status), ['queued', 'queued', 'running', 'queued'])
  commit(t.wt, 'c.txt', 'three\n')
  await t.cli('stage', 'Review', '--wave', '3')
  await passed(t, 3)
  await t.ship('3')
  await t.start('2')
  commit(t.wt, 'b.txt', 'two\n')
  const landed = git(t.repo, 'rev-parse', 'lcw/tidy')
  const again = await t.cli('wave', 'shipped', '3')
  assert.equal(again.code, 1, again.out)
  assert.match(again.out, /Wave 3 has shipped\. Nothing was changed\./)
  assert.deepEqual([w(2).status, git(t.repo, 'rev-parse', 'lcw/tidy')], ['running', landed])
  await t.start('1')
  for (const a of [['stage', 'Build', '2'], ['wave', 'take', '2'], ['wave', 'step', 'final checks', '2'], ['wave', 'step', '2', 'closures']]) {
    const r = await t.cli(...a)
    assert.equal(r.code, 0, `${a.join(' ')}: ${r.out}`)
    assert.doesNotMatch(r.out, /ignored/, a.join(' '))
  }
  assert.deepEqual([w(2).stage, w(2).step, w(1).stage], ['Build', 'closures', 'Plan'])
  assert.ok(w(2).checked)
})

test('two numbers that could each be the wave, or two that differ, change nothing and are told how to write it', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=end')
  await t.cli('wave', 'add', '2', '2')
  await t.start()
  const before = JSON.stringify(t.state().sweep)
  for (const a of [['wave', 'start', '2', '--wave', '1'], ['wave', 'shipped', '1', '2'], ['wave', 'take', '2', '--wave', '1'], ['wave', 'round', '2', '1'], ['wave', 'defer', '1', '2'], ['wave', 'step', 'merging', '1', '2'], ['stage', 'Ship', '2', '--wave', '1']]) {
    const r = await t.cli(...a)
    assert.equal(r.code, 1, `${a.join(' ')}: ${r.out}`)
    assert.match(r.out, /--wave <n>.*Nothing was changed\./, a.join(' '))
  }
  assert.equal(JSON.stringify(t.state().sweep), before)
  // a round's own number stays the round
  await t.cli('stage', 'Review')
  assert.equal((await t.cli('wave', 'round', '2')).code, 0)
  assert.equal(t.state().sweep.waves[0].round, 2)
})

test('a fix or a task of a shipped wave is still shown, by its id or in the list, with its wave', async () => {
  const t = await shipping(1)
  await t.cli('req', 'add', 'F1', 'rows')
  await t.cli('task', 'add', 'T1', 'Build it')
  await t.cli('req', 'F1', 'pass', '--by', REVIEWER)
  await t.cli('task', 'T1', 'done')
  await t.ship()
  assert.equal((await t.cli('req', 'F1')).out, 'wave 1: F1 [pass] rows\n')
  assert.equal((await t.cli('task', 'T1')).out, 'wave 1: T1 [done] Build it\n')
  assert.equal((await t.cli('req')).out, 'wave 1: F1 [pass] rows\n')
  assert.equal((await t.cli('req', 'F9')).code, 1)
})

test('a wave that will land nothing is not told to take in what another wave landed', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=end')
  await t.cli('wave', 'add', '1', '2', '1')
  await t.start()
  commit(t.wt, 'b.txt', 'one\n')
  const wt1 = t.wt
  await t.start()
  await t.cli('req', 'add', 'F1', 'rows', '--wave', '2')
  await t.cli('req', 'add', 'F2', 'columns', '--wave', '2')
  await t.cli('req', 'F1', 'drop', '--wave', '2')
  await t.cli('req', 'F2', 'park', '--wave', '2')
  await t.start()
  await t.cli('stage', 'Review', '--wave', '1')
  await passed(t, 1)
  await t.cli('wave', 'step', 'final checks', '--wave', '1')
  await t.cli('wave', 'step', 'merging', '--wave', '1')
  const r = await cli(['wave', 'shipped'], { ...t.o, cwd: wt1 })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^Wave 3 now lacks what wave 1 landed/m)
})
