import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, makeRepo, git, cli, REVIEWER } from './helpers.mjs'
import { sweep, hunting, shipping, commit, overlapping, bothShipping, twoOpen, three } from './sweep-kit.mjs'

/** A fix on record for the running wave, or wave n, passed by its review, so that the wave's work may land. */
async function passedFix(t, n) {
  const at = n ? ['--wave', String(n)] : []
  await t.cli('req', 'add', `F9${n ?? 0}`, 'a fix', ...at)
  await t.cli('req', `F9${n ?? 0}`, 'pass', '--by', REVIEWER, ...at)
}

test('a take-in goes ahead with a task of the wave still marked running, and says so only when it merges', async () => {
  const t = await overlapping()
  await t.at(2, 'task', 'add', 'T1', 'fix it')
  await t.at(2, 'task', 'T1', 'running')
  assert.doesNotMatch((await t.at(2, 'wave', 'take')).out, /went ahead/, 'nothing to take, nothing gone past')
  const fix = commit(t.wt1, 'c.txt', 'review fix\n')
  const r = await t.at(2, 'wave', 'take')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /went ahead: Wave 2's task T1 is still marked running; lcw\/tidy-wave-1 is merged into the worktree its agent works in/)
  assert.doesNotMatch(r.out, /not included/, 'what the agent commits later lands on the merge, inside the wave')
  git(t.wt2, 'merge-base', '--is-ancestor', fix, 'HEAD')
})

/** await three(), with waves 1 and 2 in Ship and wave 3 started: wave 3 has merged wave 2's tip and wave 1's later fix, but wave 2 lacks that fix. */
async function mergedPastTheWaveBefore() {
  const t = await three()
  await t.start()
  const wt2 = t.wt
  commit(wt2, 'e.txt', 'wave 2 fix\n')
  await passedFix(t, 1)
  await t.ok('stage', 'Ship', '--wave', '1')
  await t.ok('stage', 'Review', '--wave', '2')
  await passedFix(t, 2)
  await t.ok('stage', 'Ship', '--wave', '2')
  await t.start()
  const wt3 = t.wt
  commit(wt3, 'g.txt', 'wave 3 fix\n')
  await t.ok('stage', 'Build', '--wave', '1')
  const fix = commit(t.wt1, 'f.txt', 'checks fix\n')
  git(wt3, 'merge', '--no-ff', '--no-edit', '-q', 'lcw/tidy-wave-2')
  git(wt3, 'merge', '--no-ff', '--no-edit', '-q', 'lcw/tidy-wave-1')
  await t.ok('stage', 'Build', '--wave', '3')
  return { ...t, wt2, wt3, fix }
}

test('a wave that merged an older wave straight in shows only its own work, before and after the wave before takes that wave in', async () => {
  const t = await mergedPastTheWaveBefore()
  const shown = async () => git(t.repo, 'diff', '--name-only', /^wave 3: .*\n {2}review range: git diff (\S+)$/m.exec((await t.cli('status')).out)[1])
  await t.ok('stage', 'Review', '--wave', '3')
  assert.equal(await shown(), 'g.txt')
  await t.ok('wave', 'take', '--wave', '2')
  assert.equal(git(t.wt2, 'rev-parse', 'HEAD^2'), t.fix)
  await t.ok('wave', 'take', '--wave', '3')
  assert.equal(await shown(), 'g.txt')
})

test('a take-in refuses a worktree git no longer finds on the wave\'s branch, and merges nowhere', async () => {
  const t = await overlapping()
  commit(t.wt1, 'c.txt', 'review fix\n')
  fs.rmSync(`${t.wt2}/.git`)
  const main = git(t.repo, 'rev-parse', 'HEAD')
  const r = await t.at(2, 'wave', 'take')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /is not on lcw\/tidy-wave-2.*Nothing was changed/)
  assert.equal(git(t.repo, 'rev-parse', 'HEAD'), main)
})

test('status names the wave an ask is about', async () => {
  const t = await twoOpen()
  await t.cli('ask', 'push needs your token', '--wave', '2')
  assert.match((await t.cli('status')).out, /^ {2}1\. push needs your token \(wave 2\)$/m)
})

test('a take-in beside a wave sent back to Plan says its later work comes once it is built, when this wave holds its earlier work', async () => {
  const t = await overlapping()
  await t.at(1, 'stage', 'Plan')
  const r = await t.at(2, 'wave', 'take')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /wave 1 is still being planned, and its later work comes once it is built/)
})

test('wave files leaves out the newest open wave once it is at merging, as the next wave is cut from it', async () => {
  const t = await shipping(1)
  commit(t.wt, 'b.txt', 'fix\n')
  await passedFix(t)
  await t.cli('wave', 'step', 'final checks')
  assert.match((await t.cli('wave', 'files')).out, /^ {2}b\.txt \(wave 1\)$/m)
  await t.cli('wave', 'step', 'merging')
  assert.equal((await t.cli('wave', 'files')).out.trim(), 'files the open waves have changed: none')
})

test('wave files and wave start leave out an older wave at merging that the later wave the next is cut from already holds', async () => {
  const t = await overlapping()
  commit(t.wt2, 'e.txt', 'wave 2 fix\n')
  await t.at(2, 'stage', 'Review')
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  assert.match((await t.cli('wave', 'files')).out, /^ {2}b\.txt \(wave 1\)$/m)
  await t.at(1, 'wave', 'step', 'merging')
  assert.deepEqual((await t.cli('wave', 'files')).out.trim().split('\n').slice(1), ['  e.txt (wave 2)'])
  await t.cli('wave', 'add', '1')
  const r = await t.start()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(r.out.split('\n').filter((l) => /^ {2}\S+ \(wave /.test(l)), ['  e.txt (wave 2)'])
})

test('wave files lists a wave at merging whose review fix the next wave, cut beside a later wave, does not hold', async () => {
  const t = await overlapping()
  commit(t.wt2, 'e.txt', 'wave 2 fix\n')
  await t.at(1, 'stage', 'Build')
  commit(t.wt1, 'F.txt', 'review fix\n')
  await t.at(1, 'stage', 'Review')
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal(t.w(1).step, 'merging')
  assert.match((await t.cli('wave', 'files')).out, /^ {2}F\.txt \(wave 1\)$/m)
})

const listed = (out) => out.split('\n').filter((l) => /^ {2}\S+ \(wave /.test(l))

test('merged as it goes, wave files and wave start list everything a wave shipped and held for its merge changes, since the next wave is cut without it', async () => {
  const t = await overlapping('merged')
  await t.at(2, 'stage', 'Review')
  commit(t.wt1, 'd.txt', 'closure\n')
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal((await t.at(1, 'wave', 'shipped', '--pr', '12')).code, 0)
  assert.deepEqual(listed((await t.cli('wave', 'files')).out), ['  b.txt (wave 1)', '  d.txt (wave 1)'])
  await t.cli('wave', 'add', '1')
  const r = await t.start()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(listed(r.out), ['  b.txt (wave 1)', '  d.txt (wave 1)'])
})

test('wave files lists only what the newest built wave lacks of an older wave at merging', async () => {
  const t = await bothShipping()
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.deepEqual(listed((await t.cli('wave', 'files')).out), ['  d.txt (wave 1)'])
})

test('a wave leaves Review only once every fix has its verdict', async () => {
  const t = await overlapping()
  for (const id of ['F1', 'F2', 'F3']) await t.at(1, 'req', 'add', id, `fix ${id}`)
  await t.at(1, 'req', 'F1', 'pass', '--by', REVIEWER)
  await t.at(1, 'req', 'F3', 'failing', '--by', REVIEWER)
  const r = await t.at(1, 'stage', 'Ship')
  assert.equal(r.code, 1)
  assert.match(r.out, /F2 todo, F3 failing/)
  assert.equal(t.w(1).stage, 'Review')
  await t.at(1, 'req', 'F2', 'partial', '--by', REVIEWER)
  await t.at(1, 'req', 'F3', 'park')
  assert.equal((await t.at(1, 'stage', 'Ship')).code, 0)
})

test('a wave enters Ship from any stage only with every fix given its verdict, is told of a take-in it lacks, and an emptied wave still does', async () => {
  const t = await overlapping()
  for (const id of ['F1', 'F2']) await t.at(1, 'req', 'add', id, `fix ${id}`)
  await t.at(1, 'req', 'F1', 'pass', '--by', REVIEWER)
  await t.at(1, 'req', 'F2', 'failing', '--by', REVIEWER)
  assert.equal((await t.at(1, 'stage', 'Ship')).code, 1)
  await t.at(1, 'stage', 'Build')
  commit(t.wt1, 'c.txt', 'review fix\n')
  const r = await t.at(1, 'stage', 'Ship')
  assert.equal(r.code, 1, 'from Build too')
  assert.match(r.out, /F2 failing/)
  assert.equal(t.w(1).stage, 'Build')
  await t.at(2, 'req', 'add', 'F3', 'fix F3')
  await t.at(2, 'req', 'F3', 'park')
  const w2 = await t.at(2, 'stage', 'Ship')
  assert.equal(w2.code, 0, 'every fix parked or dropped')
  assert.match(w2.out, /not taken in the latest of wave 1,/, 'wave 2 lacks wave 1\'s review fix')
  await t.at(1, 'stage', 'Review')
  await t.at(1, 'req', 'F2', 'pass', '--by', REVIEWER)
  assert.equal((await t.at(1, 'stage', 'Ship')).code, 0)
})

test('a wave refuses a task named with one of its fixes\' ids', async () => {
  const t = await overlapping()
  await t.at(1, 'req', 'add', 'F21', 'fix F21')
  const r = await t.at(1, 'task', 'add', 'F21', 'move the shared rule')
  assert.equal(r.code, 1)
  assert.match(r.out, /F21.*wave 1's fixes/, 'it names the fix and the wave it belongs to')
  assert.equal((await t.at(1, 'task', 'add', 'X1', 'move the shared rule')).code, 0)
  assert.deepEqual(t.w(1).tasks.map((x) => x.id), ['X1'])
})

test('a shipped wave\'s worktree goes with the files it ignores, and stays while it holds an untracked one', async () => {
  for (const [stray, gone] of [[null, true], ['notes.txt', false]]) {
    const t = await bothShipping()
    commit(t.wt1, '.gitignore', 'cache/\n')
    commit(t.wt2, 'w2.txt', 'two\n')
    await passedFix(t, 2)
    fs.mkdirSync(`${t.wt1}/cache`)
    fs.writeFileSync(`${t.wt1}/cache/built`, 'made again by a build\n')
    await t.at(1, 'wave', 'step', 'final checks')
    await t.at(1, 'wave', 'step', 'merging')
    await t.at(2, 'wave', 'take')
    await t.at(2, 'wave', 'step', 'final checks')
    await t.at(2, 'wave', 'step', 'merging')
    await t.at(1, 'wave', 'shipped')
    if (stray) fs.writeFileSync(`${t.wt1}/${stray}`, 'mine\n')
    const r = await t.cli('wave', 'shipped')
    assert.equal(r.code, 0, r.out)
    assert.equal(fs.existsSync(t.wt1), !gone, r.out)
    assert.match(r.out, gone ? /worktree removed/ : /worktree kept: .*uncommitted or untracked/)
  }
})

test('status counts the fixes a wave holds once more have joined it than were queued', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '2')
  await t.start()
  for (const id of ['F1', 'F2', 'F3']) await t.cli('req', 'add', id, `fix ${id}`)
  await t.cli('req', 'F3', 'drop')
  const out = (await t.cli('status')).out
  assert.match(out, /^ {2}1 \[running\] 3 fixes /m)
  assert.match(out, /^ {2}2 \[queued\] 2 fixes /m)
})

test('set waits records why a wave has no agent at work: on the wave named, in its ledger and in status, as text', async () => {
  const t = await twoOpen()
  const none = await t.cli('set', 'waits=the screens need the player files')
  assert.equal(none.code, 1)
  assert.match(none.out, /1 and 2.*--wave/)
  assert.equal((await t.cli('set', 'waits=the  screens need\nthe player files', '--wave', '2')).code, 0)
  assert.equal(t.wave(2).waits, 'the screens need the player files')
  assert.equal(t.wave(1).waits, undefined)
  assert.match((await t.cli('status')).out, /^wave 2: Build, waits: the screens need the player files {2}branch/m)
  for (const ledger of [`${t.dir}/ledger.md`, `${t.dir}/waves/2/ledger.md`]) assert.match(fs.readFileSync(ledger, 'utf8'), /wave 2 waits: the screens need the player files/)
  // the same reason given again, as an answer to being asked again, is one line still; a new reason is a new line
  await t.cli('set', 'waits=the screens need the player files', '--wave', '2')
  await t.cli('set', 'waits=the player files are in, the thumbs are not', '--wave', '2')
  assert.equal(fs.readFileSync(`${t.dir}/waves/2/ledger.md`, 'utf8').match(/wave 2 waits:/g).length, 2)
  // a figure is still words, and nothing after the = takes the reason away without a ledger line
  await t.cli('set', 'waits=16', '--wave', '1')
  assert.equal(t.wave(1).waits, '16')
  const lines = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8').split('\n').length
  assert.equal((await t.cli('set', 'waits=', '--wave', '1')).code, 0)
  assert.equal('waits' in t.wave(1), false)
  assert.equal(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8').split('\n').length, lines)
})

test('set waits gives several waves one reason, each with a line in its own ledger and the time it began, kept while the reason stays', async () => {
  const t = await twoOpen()
  const at = (ms, ...more) => cli(['set', ...more], { ...t.o, env: { ...t.o.env, LCW_NOW: String(ms) } })
  const first = await at(1e12, 'waits=the tests on GitHub', '--wave', '1, 2')
  assert.equal(first.code, 0, first.out)
  for (const n of [1, 2]) {
    assert.deepEqual([t.wave(n).waits, t.wave(n).waitsAt], ['the tests on GitHub', 1e12])
    assert.match(fs.readFileSync(`${t.dir}/waves/${n}/ledger.md`, 'utf8'), new RegExp(`wave ${n} waits: the tests on GitHub`))
  }
  await at(2e12, 'waits=the tests on GitHub', '--wave', '1')
  await at(2e12, 'waits=the first wave to land', '--wave', '2')
  assert.deepEqual([t.wave(1).waitsAt, t.wave(2).waitsAt], [1e12, 2e12])
  // one wave that is not there, or a key only one wave can take, and nothing is recorded for any
  for (const bad of [['waits=another reason', '--wave', '1,9'], ['plan.tasks=3', 'waits=another reason', '--wave', '1,2']]) assert.equal((await t.cli('set', ...bad)).code, 1, bad.join(' '))
  assert.equal(t.wave(1).waits, 'the tests on GitHub')
})

test('what a wave waited for is over once work starts for it: a task that starts, a stage, a step or a review round takes the reason away', async () => {
  const two = await twoOpen()
  await two.cli('set', 'waits=the screens need the player files', '--wave', '2')
  await two.cli('set', 'waits=ships after the first', '--wave', '1')
  await two.cli('task', 'add', 'T1', 'the screens', '--wave', '2')
  assert.equal(two.wave(2).waits, 'the screens need the player files', 'a task added has not started')
  await two.cli('task', 'T1', 'running', '--wave', '2')
  assert.equal('waits' in two.wave(2), false)
  assert.equal(two.wave(1).waits, 'ships after the first', 'another wave keeps its own')

  const t = await hunting()
  await t.cli('wave', 'add', '2')
  await t.start()
  const waits = () => t.state().sweep.waves[0].waits
  const set = async () => { assert.equal((await t.cli('set', 'waits=held for the first wave')).code, 0); assert.equal(waits(), 'held for the first wave') }
  for (const moves of [['stage', 'Build'], ['stage', 'Review'], ['wave', 'round'], ['wave', 'step', 'closures']]) {
    await set()
    assert.equal((await t.cli(...moves)).code, 0, moves.join(' '))
    assert.equal(waits(), undefined, moves.join(' '))
  }
})

test('a shipped wave held for its merge has left its old reason behind and can be given a new one, but no plan', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=merged')
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'b.txt', 'one\n')
  await t.cli('stage', 'Review')
  await passedFix(t)
  await t.cli('stage', 'Ship')
  await t.cli('wave', 'step', 'final checks')
  await t.cli('wave', 'step', 'merging')
  const wave = () => t.state().sweep.waves[0]
  await t.cli('set', 'waits=its pull request to open', '--wave', '1')
  const r = await t.cli('wave', 'shipped', '--pr', '12')
  assert.equal(r.code, 0, r.out)
  assert.deepEqual([wave().status, wave().waits], ['shipped', undefined])
  assert.equal((await t.cli('set', 'waits=the tests on GitHub', '--wave', '1')).code, 0)
  assert.equal(wave().waits, 'the tests on GitHub')
  assert.equal((await t.cli('set', 'plan.tasks=3', '--wave', '1')).code, 1)
})

test('set waits is refused in a sweep that is hunting, where no wave is open', async () => {
  const t = await hunting()
  const r = await t.cli('set', 'waits=nothing to do')
  assert.equal(r.code, 1)
  assert.match(r.out, /waits is a wave's own/)
  assert.equal('waits' in t.state(), false)
})

test('a question option with no meaning is refused by naming it and the form it needs', async () => {
  const t = await hunting()
  const r = await t.cli('question', 'add', 'Q1', '--text', 'Allow a 422?', '--a', 'Answer 422', '--b', 'Keep the 409: closed as decided', '--recommend', 'b')
  assert.equal(r.code, 1)
  assert.match(r.out, /--a is "Answer 422"/)
  assert.match(r.out, /<label>: <what it means>/)
  const one = await t.cli('question', 'add', 'Q1', '--text', 'Allow a 422?', '--a', 'Yes: fix it', '--recommend', 'a')
  assert.match(one.out, /at least two.*only --a was given/)
})

test('a sweep name is taken while a wave branch of that name is left behind', async () => {
  const t = await sweep()
  git(t.repo, 'branch', 'lcw/other-wave-1')
  const second = await cli(['start', 'other', '--title', 'Other', '--shape', 'sweep'], { ...t.o, session: 's2' })
  assert.equal(second.code, 0, second.out)
  assert.match(second.out, /^Run \d+-other-2$/m)
})

test('a worktree git refuses says why, not its progress line', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '3')
  git(t.repo, 'branch', 'lcw/tidy-wave-1')
  const r = await t.start()
  assert.equal(r.code, 1)
  assert.match(r.out, /already exists/)
  assert.doesNotMatch(r.out, /Preparing worktree/)
})

test('a wave start whose worktree git refuses leaves no branch behind, so the retry works', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '3')
  const dir = `${t.repo}/.claude/worktrees/tidy-wave-1`
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(`${dir}/stray.txt`, 'x')
  assert.equal((await t.start()).code, 1)
  assert.equal(git(t.repo, 'branch', '--list', 'lcw/tidy-wave-1'), '', 'the branch the failed add made is deleted')
  fs.rmSync(`${dir}/stray.txt`)
  assert.equal((await t.start()).code, 0)
})

test('re-recording a hunt round\'s park and drop counts after the totals were settled down never takes them below zero', async () => {
  const t = await hunting()
  await t.cli('hunt', '--park', '2', '--drop', '3')
  assert.deepEqual([t.state().sweep.parked, t.state().sweep.dropped], [2, 3])
  t.edit((s) => { s.sweep.parked = 0; s.sweep.dropped = 0 }) // answered questions and dropped fixes took them off
  await t.cli('hunt', '--park', '0', '--drop', '0')
  assert.deepEqual([t.state().sweep.parked, t.state().sweep.dropped], [0, 0])
})

test('a queued wave says why it has not started: status shows it, its plan stays out of reach, and starting it takes the reason away', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '2', '1')
  await t.start()
  const queued = () => t.state().sweep.waves[1]
  assert.equal(queued().status, 'queued')
  const set = await t.cli('set', 'waits=needs the player files of wave 1', '--wave', '2')
  assert.equal(set.code, 0, set.out)
  assert.equal(queued().waits, 'needs the player files of wave 1')
  assert.match((await t.cli('status')).out, /^ {2}2 \[queued\] 1 fixes .*waits: needs the player files of wave 1$/m)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 2 waits: needs the player files of wave 1/)
  const plan = await t.cli('set', 'plan.tasks=3', '--wave', '2')
  assert.equal(plan.code, 1, 'only its reason: a queued wave has no plan yet')
  assert.equal((await t.cli('task', 'add', 'T1', 'a task', '--wave', '2')).code, 1)
  // wave 1 lands on the sweep's branch: the command says what is queued and why
  await t.cli('stage', 'Ship')
  const landed = await t.ship()
  assert.equal(landed.code, 0, landed.out)
  assert.match(landed.out, /queued: wave 2 \(waits: needs the player files of wave 1\).*wave start/)
  const started = await t.start()
  assert.equal(started.code, 0, started.out)
  assert.equal('waits' in queued(), false)
})

test('a wave that lands with nothing queued says so, since a fix held for its files can start now', async () => {
  const t = await shipping(1)
  const landed = await t.ship()
  assert.equal(landed.code, 0, landed.out)
  assert.match(landed.out, /nothing is queued.*wave 1.*lcw wave add/)
})

test('where git cannot use the repository\'s own folder, wave start\'s refusal names --in, and once lcw worktree --in names a folder the waves start there with no flag', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  fs.mkdirSync(`${t.repo}/.claude`, { recursive: true })
  fs.writeFileSync(`${t.repo}/.claude/worktrees`, 'a file where the folder would go\n')
  const refused = await t.start()
  assert.equal(refused.code, 1)
  assert.match(refused.out, /--in <folder>/)
  const trees = tmp('trees')
  const named = await t.cli('worktree', '--in', trees)
  assert.equal(named.code, 0, named.out)
  assert.equal((await t.start()).code, 0)
  assert.equal(t.wt, `${trees}/tidy-wave-1`)
  assert.equal((await t.start()).code, 0)
  assert.equal(t.wt, `${trees}/tidy-wave-2`)
  assert.doesNotMatch(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /BYPASS/)
})

test('wave start --in moves only the worktrees made from then on: the open wave stays, and the hunt\'s worktree follows and goes when the sweep stops', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  const wt1 = t.wt
  await t.cli('stage', 'Ship')
  assert.equal((await t.cli('stage', 'Hunt')).code, 0)
  const before = `${t.repo}/.claude/worktrees/tidy-latest`
  assert.ok(fs.existsSync(before))
  await t.cli('hunt', '--fix', '1')
  await t.cli('wave', 'add', '1')
  const trees = tmp('trees')
  const moved = await t.start('--in', trees)
  assert.equal(moved.code, 0, moved.out)
  assert.equal(t.wt, `${trees}/tidy-wave-2`)
  assert.ok(fs.existsSync(`${wt1}/a.txt`), 'the wave already open keeps its worktree')
  assert.equal((await t.cli('stage', 'Ship', '--wave', '2')).code, 0)
  const hunt = await t.cli('stage', 'Hunt')
  assert.equal(hunt.code, 0, hunt.out)
  assert.ok(!fs.existsSync(before), 'the last round\'s worktree is not left behind in the old folder')
  assert.ok(fs.existsSync(`${trees}/tidy-latest/a.txt`))
  assert.match((await t.cli('status')).out, new RegExp(`^worktrees in: ${trees}$`, 'm'))
  assert.equal((await t.cli('stop')).code, 0)
  assert.ok(!fs.existsSync(`${trees}/tidy-latest`))
})
