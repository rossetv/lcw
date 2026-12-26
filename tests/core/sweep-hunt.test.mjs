import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmp, git, cli, REVIEWER } from './helpers.mjs'
import { isOpenWave } from '../../lib/banner.mjs'
import { hunting, shipping, holdingWithClosure, commit, overlapping } from './sweep-kit.mjs'

// a git on PATH ahead of the real one: sh runs the shim's lines, then falls through to the real git
const realGit = process.env.PATH.split(path.delimiter).map((d) => `${d}/git`).find((p) => fs.existsSync(p))
const shim = (body) => {
  const bin = tmp('bin')
  fs.writeFileSync(`${bin}/git`, `#!/bin/sh\n${body}\nexec "${realGit}" "$@"\n`, { mode: 0o755 })
  return { PATH: `${bin}:${process.env.PATH}` }
}

test('a worktree folder deleted outside git does not block wave start or a hunt from making it again', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  const gone = (dir, ...a) => { git(t.repo, 'worktree', 'add', '-q', ...a, dir); fs.rmSync(dir, { recursive: true, force: true }) }
  gone(`${t.repo}/.claude/worktrees/tidy-wave-1`, '-b', 'stray')
  // a worktree of the person's own whose folder is missing, such as one on a drive not plugged in, stays on git's record
  const theirs = `${tmp('theirs')}/elsewhere`
  gone(theirs, '-b', 'their-work')
  const started = await t.start()
  assert.equal(started.code, 0, started.out)
  assert.match(git(t.repo, 'worktree', 'list', '--porcelain'), /their-work/)
  await t.cli('stage', 'Ship')
  gone(`${t.repo}/.claude/worktrees/tidy-latest`, '--detach')
  const hunt = await t.cli('stage', 'Hunt')
  assert.equal(hunt.code, 0, hunt.out)
  assert.equal(t.state().sweep.round, 2)
  assert.ok(fs.existsSync(`${t.repo}/.claude/worktrees/tidy-latest/a.txt`))
  assert.match(git(t.repo, 'worktree', 'list', '--porcelain'), /their-work/)
})

for (const [name, body, says, notSays] of [
  ['a worktree folder', `case "$PWD" in *tidy-latest) if [ "$1" = rev-parse ]; then echo "fatal: cannot read folder" >&2; exit 128; fi;; esac`,
    /tidy-latest.*cannot read folder/s, /not the hunt's/],
  ['the repository refs', `if [ "$1" = for-each-ref ]; then echo "fatal: cannot read refs" >&2; exit 128; fi`,
    /cannot read refs/, /folder at/],
]) {
  test(`a hunt whose git cannot read ${name} says what it could not read and removes nothing`, async () => {
    const t = await holdingWithClosure()
    assert.equal((await t.cli('stage', 'Hunt')).code, 0)
    t.edit((s) => { s.stage = 'Plan' })
    const before = JSON.stringify(t.state())
    const r = await cli(['stage', 'Hunt'], { ...t.o, env: shim(body) })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, says)
    assert.doesNotMatch(r.out, notSays)
    assert.ok(fs.existsSync(`${t.repo}/.claude/worktrees/tidy-latest`), 'nothing was removed')
    assert.equal(JSON.stringify(t.state()), before, 'the run is as it was')
  })
}

test('stop removes the hunt\'s worktree and the refs that kept its rounds\' commits', async () => {
  const t = await holdingWithClosure()
  assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  const latest = `${t.repo}/.claude/worktrees/tidy-latest`
  assert.notEqual(git(t.repo, 'for-each-ref', 'refs/lcw/'), '')
  assert.equal((await t.cli('stop')).code, 0)
  assert.ok(!fs.existsSync(latest))
  assert.equal(git(t.repo, 'for-each-ref', 'refs/lcw/'), '')
})

test('stop and finish still mark a sweep whose repository folder is gone', async () => {
  for (const end of ['stop', 'finish']) {
    const t = await holdingWithClosure()
    assert.equal((await t.cli('stage', 'Hunt')).code, 0)
    fs.renameSync(t.repo, `${tmp('gone')}/repo`)
    const r = await cli([end], { ...t.o, cwd: tmp('elsewhere') })
    assert.equal(r.code, 0, r.out)
    assert.equal(t.state().status, end === 'stop' ? 'stopped' : 'finished')
  }
})

test('only the last two hunt rounds\' commits stay kept, so a round can diff against the one before', async () => {
  const t = await holdingWithClosure()
  assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  const first = t.state().sweep.round
  for (let i = 0; i < 2; i++) {
    t.edit((st) => { st.stage = 'Ship' }) // the round is over; the open waves still hold in Ship
    assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  }
  const round = t.state().sweep.round
  assert.equal(round, first + 2)
  assert.equal(git(t.repo, 'for-each-ref', '--format=%(refname)', 'refs/lcw/'), `refs/lcw/tidy/hunt-${round - 1}\nrefs/lcw/tidy/hunt-${round}`)
})

test('a hunt whose merge of the waves fails for a reason other than a conflict is refused with git\'s message and leaves no worktree', async () => {
  const t = await holdingWithClosure()
  git(t.repo, 'config', 'commit.gpgSign', 'true')
  git(t.repo, 'config', 'gpg.program', 'false')
  const r = await t.cli('stage', 'Hunt')
  assert.equal(r.code, 1)
  assert.match(r.out, /gpg/)
  assert.doesNotMatch(r.out, /conflict/)
  assert.ok(!fs.existsSync(`${t.repo}/.claude/worktrees/tidy-latest`))
  assert.equal(t.state().stage, 'Ship')
})

test('a hunt whose merge of the waves conflicts reads the newest wave\'s tip and says so', async () => {
  const t = await holdingWithClosure(['e.txt', 'wave 1 too\n'])
  const r = await t.cli('stage', 'Hunt')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /conflicts/)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /stage: Hunt; latest work.*conflicts/, 'the run ledger records the conflict')
  assert.equal(git(`${t.repo}/.claude/worktrees/tidy-latest`, 'rev-parse', 'HEAD'), git(t.wt2, 'rev-parse', 'HEAD'))
})
test('during a hunt, ask and ledger from the main checkout stay off a wave still in Ship, and its worktree still reaches it', async () => {
  const t = await shipping(1)
  await t.cli('stage', 'Hunt')
  await t.cli('ask', 'which way?')
  await t.cli('ledger', 'a note for the run')
  await t.cli('hunt', '--fix', '2')
  await cli(['ledger', 'from the wave'], { ...t.o, cwd: t.wt })
  const wl = fs.readFileSync(`${t.dir}/waves/1/ledger.md`, 'utf8')
  assert.doesNotMatch(wl, /which way|a note for the run|hunt, round/)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /hunt, round/, 'the run ledger got the round line')
  assert.match(wl, /from the wave/)
  assert.equal(t.state().sweep.waves[0].waiting, false)
})
test('during a hunt, a shipped wave held for its merge is reached with --wave and stays off the run notes', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=merged')
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'b.txt', 'fix\n')
  await t.cli('stage', 'Review')
  await t.cli('req', 'add', 'F1', 'a fix')
  await t.cli('req', 'F1', 'pass', '--by', REVIEWER)
  await t.cli('stage', 'Ship')
  assert.equal((await t.ship('--pr', '5')).code, 0)
  const held = t.state().sweep.waves[0]
  assert.deepEqual([held.status, held.pr, held.merged], ['shipped', 5, false])
  assert.ok(isOpenWave(t.state(), held), 'shipped, and held open for its merge')
  assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  await t.cli('ask', 'which way?')
  await t.cli('ledger', 'a note for the run')
  await t.cli('hunt', '--fix', '2')
  await t.cli('ledger', 'from the wave', '--wave', '1')
  const wl = fs.readFileSync(`${t.dir}/waves/1/ledger.md`, 'utf8')
  assert.doesNotMatch(wl, /which way|a note for the run|hunt, round/)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /hunt, round/, 'the run ledger got the round line')
  assert.match(wl, /from the wave/)
  assert.equal(t.state().sweep.waves[0].status, 'shipped')
  assert.equal(t.state().sweep.waves[0].waiting, false)
})

test('merged as it goes, a hunt reads what has merged, whichever wave landed last, and every open wave but one that conflicts, which it names', async () => {
  const t = await overlapping('merged')
  const wt1 = t.wt1
  commit(t.wt2, 'e.txt', 'two\n')
  const main = git(t.repo, 'rev-parse', '--abbrev-ref', 'HEAD')
  const land = (n) => {
    git(t.repo, 'merge', '-q', '--no-ff', '--no-edit', `lcw/tidy-wave-${n}`)
    git(t.repo, 'update-ref', `refs/remotes/origin/${main}`, 'HEAD')
    t.edit((s) => { Object.assign(s.sweep.waves[n - 1], { status: 'shipped', stage: 'Ship', merged: true, pr: n }); s.stage = 'Ship' })
  }
  const latest = `${t.repo}/.claude/worktrees/tidy-latest`
  // wave 2 lands before wave 1, whose work its worktree never held
  land(2)
  land(1)
  assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  assert.deepEqual(['b.txt', 'e.txt'].map((f) => fs.existsSync(`${latest}/${f}`)), [true, true])
  assert.match((await t.cli('status')).out, /^latest work: .*tidy-latest$/m)
  // two open waves, one of which changes what has since landed another way
  t.edit((s) => { for (const w of s.sweep.waves) Object.assign(w, { status: 'running', merged: false, pr: null }); s.stage = 'Ship' })
  commit(wt1, 'b.txt', 'one, reworked\n')
  commit(t.wt2, 'f.txt', 'more\n')
  commit(t.repo, 'b.txt', 'landed another way\n')
  git(t.repo, 'update-ref', `refs/remotes/origin/${main}`, 'HEAD')
  const r = await t.cli('stage', 'Hunt')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /but wave 1's, which conflicts/)
  assert.equal(fs.readFileSync(`${latest}/b.txt`, 'utf8'), 'landed another way\n')
  assert.ok(fs.existsSync(`${latest}/f.txt`), 'wave 2 is there all the same')
})

test('a wave that starts while a round is still being hunted leaves the round and its worktree standing, and the next round waits for this one to be sorted', async () => {
  const t = await overlapping('merged')
  await t.at(2, 'stage', 'Review')
  assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  const round = t.state().sweep.round
  await t.cli('wave', 'add', '1')
  assert.equal((await t.start()).code, 0)
  assert.equal(t.state().stage, 'Hunt')
  const status = (await t.cli('status')).out
  assert.match(status, /^latest work: .*tidy-latest$/m)
  assert.match(status, /early: wave 1, 2/)
  for (const stage of ['Build', 'Review']) assert.equal((await t.at(3, 'stage', stage)).code, 0)
  assert.match((await t.cli('stage', 'Hunt')).out, /stands.*sort its findings/)
  assert.equal(t.state().sweep.round, round)
  await t.cli('hunt', '--fix', '1')
  assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  assert.equal(t.state().sweep.round, round + 1, 'its only fix was the one that had started, so the next round starts')
})

test('after a wave started during a round, the sorted round gives way to the next, with fixes in no wave said', async () => {
  for (const fix of ['6', '0']) {
    const t = await hunting()
    t.edit((s) => { s.sweep.sorted = false })
    await t.cli('wave', 'add', '1')
    assert.equal((await t.start()).code, 0)
    await t.cli('stage', 'Build')
    await t.cli('stage', 'Ship')
    await t.cli('hunt', '--fix', fix)
    const r = await t.cli('stage', 'Hunt')
    assert.equal(r.code, 0, r.out)
    assert.equal(t.state().sweep.round, 2, r.out)
    assert.equal(/other 5 are in a wave/.test(r.out), fix === '6', r.out)
  }
})
