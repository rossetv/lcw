import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, git, cli, REVIEWER } from './helpers.mjs'
import { hunting, shipping, commit, overlapping, bothShipping, shippedWaves, twoOpen, three, holdingWithClosure } from './sweep-kit.mjs'

/** A fix on record for the running wave, or wave n, passed by its review, so that the wave's work may land. */
async function passedFix(t, n) {
  const at = n ? ['--wave', String(n)] : []
  await t.cli('req', 'add', `F9${n ?? 0}`, 'a fix', ...at)
  await t.cli('req', `F9${n ?? 0}`, 'pass', '--by', REVIEWER, ...at)
}

test('with two waves open a wave command needs --wave, except inside a wave\'s worktree, where that wave is meant', async () => {
  const t = await twoOpen()
  const r = await t.cli('task', 'add', 'T1', 'one')
  assert.equal(r.code, 1)
  assert.match(r.out, /1 and 2.*--wave/)
  assert.equal((await t.cli('task', 'add', 'T1', 'one', '--wave', '1')).code, 0)
  assert.equal((await t.at(t.wts[1], 'task', 'add', 'T1', 'two')).code, 0)
  assert.equal((await t.at(t.wts[1], 'task', 'T1', 'done')).code, 0)
  assert.equal((await t.at(t.wts[1], 'set', 'plan.tasks=3', 'milestone=1 of 2')).code, 0)
  assert.equal((await t.cli('req', 'add', 'F1', 'fix', '--wave', '2')).code, 0)
  assert.deepEqual([t.wave(1).tasks.map((x) => x.status), t.wave(2).tasks.map((x) => x.status)], [['todo'], ['done']])
  assert.deepEqual([t.wave(2).plan.tasks, t.wave(2).milestone, t.wave(2).requirements.length, t.wave(1).plan.tasks], [3, '1 of 2', 1, 0])
  assert.deepEqual([t.state().tasks, t.state().requirements], [[], []])
  assert.equal((await t.cli('stage', 'Ship')).code, 1)
  assert.equal((await t.cli('task', 'add', 'T2', 'x', '--wave', '3')).code, 1, 'no wave 3')
  assert.equal((await t.cli('set', 'sweep.open=1', '--wave', '1')).code, 0, 'a key of the run is set on the run, whatever wave is named')
  assert.deepEqual([t.state().sweep.open, t.wave(1).sweep], [1, undefined])
})

test('a ledger line about one wave goes to its own ledger too, and one with several waves open to the run\'s only', async () => {
  const t = await twoOpen()
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')
  await t.cli('ledger', 'both waves')
  await t.cli('ledger', 'about wave 2', '--wave', '2')
  await t.at(t.wts[0], 'ledger', 'from wave 1')
  assert.match(read(`${t.dir}/ledger.md`), /both waves[\s\S]*about wave 2[\s\S]*from wave 1/)
  assert.ok(!read(`${t.dir}/waves/1/ledger.md`).includes('both waves') && !read(`${t.dir}/waves/2/ledger.md`).includes('both waves'))
  assert.match(read(`${t.dir}/waves/2/ledger.md`), /about wave 2/)
  assert.match(read(`${t.dir}/waves/1/ledger.md`), /from wave 1/)
  assert.ok(!read(`${t.dir}/waves/1/ledger.md`).includes('about wave 2'))
})

test('ask --no-wait holds no wave, is told apart in status, and leaves a wave waiting only on the asks that hold it', async () => {
  const t = await twoOpen()
  assert.match((await t.cli('ask', 'look at the mock', '--no-wait', '--wave', '1')).out, /nothing waits/)
  assert.equal(t.wave(1).waiting, false)
  assert.equal(t.state().asks[0].nowait, true)
  assert.match((await t.cli('status')).out, /^ {2}1\. look at the mock \(wave 1\) \(nothing waits on it\)$/m)
  await t.cli('ask', 'push needs your token', '--wave', '1')
  await t.cli('answer', '2', 'here')
  assert.equal(t.wave(1).waiting, false, 'the ask left open holds nothing')
  const refused = await t.cli('ask', 'and this?', '--no-wait', '--waiting', '2')
  assert.equal(refused.code, 1)
  assert.equal(t.state().asks.length, 1)
})

test('ask --wave marks that wave waiting until its last ask is answered', async () => {
  const t = await twoOpen()
  await t.cli('ask', 'push needs your token', '--wave', '1')
  await t.cli('ask', 'and the tag?', '--wave', '1')
  await t.cli('ask', 'about the run')
  assert.deepEqual([t.wave(1).waiting, t.wave(2).waiting], [true, false])
  await t.cli('answer', '1', 'here')
  assert.equal(t.wave(1).waiting, true, 'ask 2 still names it')
  await t.cli('answer', '2', 'v1')
  assert.equal(t.wave(1).waiting, false)
  assert.equal(t.state().asks.length, 1)
})

test('a sweep from before waves kept their own records has its running wave\'s stage, lists and worktree moved onto it by the next change', async () => {
  const t = await hunting()
  const wt = tmp('old')
  t.edit((s) => {
    s.sweep.waves = [{ n: 1, fixes: 2, status: 'shipped', branch: 'lcw/tidy-wave-1', pr: 4, merged: false, dropped: 0, fixed: 2 }, { n: 2, fixes: 2, status: 'running', branch: 'lcw/tidy-wave-2', pr: null, merged: false, dropped: 0 }]
    Object.assign(s, { stage: 'Review', stageSince: 1234, worktree: wt, base: 'abc', milestone: '1 of 1', plan: { tasks: 2, atOnce: 2, models: {} } })
    s.tasks = [{ id: 'T1', title: 'one', status: 'done' }]
    s.requirements = [{ id: 'F1', name: 'fix', status: 'todo' }]
  })
  assert.match((await t.cli('status')).out, /waves\/2\/plan.md/, 'status shows the wave as it will be')
  assert.equal(t.state().sweep.waves[1].stage, undefined, 'status changes nothing')
  assert.equal((await t.cli('req', 'F1', 'pass', '--by', REVIEWER)).code, 0)
  const s = t.state()
  const w = s.sweep.waves[1]
  assert.deepEqual([w.stage, w.stageSince, w.round, w.worktree, w.base, w.after, w.milestone, w.plan.tasks], ['Review', 1234, 1, wt, 'abc', 'lcw/tidy', '1 of 1', 2])
  assert.deepEqual([w.tasks.map((x) => x.id), w.requirements.map((x) => x.status)], [['T1'], ['pass']])
  assert.deepEqual([s.tasks, s.requirements, s.worktree, s.stage], [[], [], null, 'Review'])
  assert.equal(s.sweep.waves[0].stage, undefined, 'a shipped wave is left as it was')
})

test('a shipped wave held for its merge is not the default wave: run-level commands act on the run, and a new wave on itself', async () => {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=merged')
  await t.cli('wave', 'add', '1')
  await t.start()
  await t.cli('stage', 'Review')
  commit(t.wt, 'b.txt', 'fix\n')
  await passedFix(t)
  assert.equal((await t.ship('--pr', '5')).code, 0)
  assert.equal((await t.cli('stage', 'Hunt')).code, 0, 'wave 1 holds for its merge')
  const wave = (n) => t.state().sweep.waves[n - 1]
  assert.equal((await t.cli('ask', 'about the run')).code, 0)
  assert.equal(wave(1).waiting, false)
  assert.equal((await t.cli('ask', 'merge it?', '--wave', '1')).code, 0)
  assert.equal(wave(1).waiting, true, 'still reached with --wave')
  for (const a of [['task', 'add', 'T1', 'one'], ['req', 'add', 'F1', 'fix'], ['set', 'plan.tasks=2']]) assert.equal((await t.cli(...a)).code, 0, a.join(' '))
  assert.deepEqual([t.state().tasks.length, t.state().requirements.length, t.state().plan.tasks, wave(1).tasks.length], [1, 1, 2, 0])

  await t.cli('wave', 'add', '1')
  await t.start()
  assert.equal((await t.cli('task', 'add', 'T1', 'two')).code, 0, 'the running wave, not a refusal for two open')
  assert.equal((await t.cli('stage', 'Build')).code, 0)
  assert.deepEqual([wave(2).tasks.length, wave(2).stage, wave(1).stage], [1, 'Build', 'Ship'])
})

test('a shipped wave drops only its parked fixes, and a fix that passed keeps its count', async () => {
  const t = await shipping(2)
  await t.cli('req', 'add', 'F1', 'one')
  await t.cli('req', 'F1', 'pass', '--by', REVIEWER)
  await t.cli('req', 'add', 'F2', 'two')
  await t.cli('req', 'F2', 'park')
  commit(t.wt, 'b.txt', 'fix\n')
  await t.ship()
  assert.equal((await t.cli('req', 'F1', 'drop', '--wave', '1')).code, 1)
  assert.match((await t.cli('req', 'F2', 'drop')).out, /--wave 1/, 'with no --wave it names the shipped wave')
  const s = t.state().sweep
  assert.deepEqual([s.waves[0].requirements.map((r) => r.id), s.fixed, s.dropped], [['F1', 'F2'], 1, 0])
  assert.equal((await t.cli('req', 'F2', 'drop', '--wave', '1')).code, 0)
})

test('a sweep whose worktree from before waves had their own sits on its branch ships a wave and moves that worktree with the branch', async () => {
  const t = await hunting()
  const old = `${tmp('old')}/wt`
  git(t.repo, 'worktree', 'add', '-q', old, 'lcw/tidy')
  t.edit((s) => { s.worktree = old })
  await t.cli('wave', 'add', '1')
  await t.start()
  await t.cli('stage', 'Review')
  const tip = commit(t.wt, 'b.txt', 'fix\n')
  await passedFix(t)
  const r = await t.ship()
  assert.equal(r.code, 0, r.out)
  assert.deepEqual([git(t.repo, 'rev-parse', 'lcw/tidy'), git(old, 'rev-parse', 'HEAD'), git(old, 'symbolic-ref', 'HEAD')], [tip, tip, 'refs/heads/lcw/tidy'])
  assert.equal(fs.readFileSync(`${old}/b.txt`, 'utf8'), 'fix\n')
})

test('a wave sent back to Build keeps its review round when it enters Review again', async () => {
  const t = await shipping(1)
  await t.cli('stage', 'Review')
  await t.cli('wave', 'round')
  await t.cli('stage', 'Build')
  await t.cli('stage', 'Review')
  assert.equal(t.state().sweep.waves[0].round, 2)
  await t.cli('wave', 'round')
  assert.equal(t.state().sweep.waves[0].round, 3)
})

test('a wave with no commits of its own still ships empty after taking in the wave before it, and holds its work', async () => {
  const t = await overlapping()
  const fix = commit(t.wt1, 'c.txt', 'review fix\n')
  assert.equal((await t.at(2, 'wave', 'take')).code, 0)
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  assert.equal((await t.at(2, 'wave', 'take')).code, 0)
  await t.at(2, 'stage', 'Review')
  await t.at(2, 'stage', 'Ship')
  await t.at(2, 'wave', 'step', 'final checks')
  await t.at(2, 'wave', 'step', 'merging')
  assert.equal((await t.at(2, 'wave', 'shipped')).code, 0)
  assert.equal(t.w(2).empty, true)
  assert.equal(git(t.repo, 'merge-base', '--is-ancestor', fix, 'lcw/tidy-wave-2'), '')
})

test('ask and ledger with no --wave, run from the main checkout while one wave is held and another runs, are the run\'s own', async () => {
  const t = await shippedWaves()
  t.edit((s) => { s.sweep.waves.pop(); s.sweep.waves.push({ n: 2, fixes: 1, status: 'running', branch: 'lcw/tidy-wave-2', worktree: `${t.repo}/.claude/worktrees/tidy-wave-2`, stage: 'Build', step: null, round: 0, waiting: false, tasks: [], requirements: [], plan: { tasks: 0, atOnce: 0, models: {} } }) })
  assert.equal((await t.cli('ask', 'which way?')).code, 0)
  assert.equal((await t.cli('ledger', 'a note for the run')).code, 0)
  assert.equal(t.state().sweep.waves[1].waiting, false)
  assert.equal(t.state().asks[0].wave, undefined)
  const own = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  assert.match(own, /which way\?/)
  assert.match(own, /a note for the run/)
  const wl = `${t.dir}/waves/2/ledger.md`
  assert.equal(fs.existsSync(wl) && /which way|a note for the run/.test(fs.readFileSync(wl, 'utf8')), false)
})

test('a wave sent back from Ship goes back while two other waves are being built or reviewed', async () => {
  const t = await three()
  await t.start()
  await passedFix(t, 1)
  await t.ok('stage', 'Ship', '--wave', '1')
  await t.ok('stage', 'Review', '--wave', '2')
  await t.start()
  await t.ok('stage', 'Build', '--wave', '1')
  assert.deepEqual([t.w(1).stage, t.w(2).stage, t.w(3).stage], ['Build', 'Review', 'Plan'])
})

test('a wave back in Build for review fixes counts as built, so the next wave may start', async () => {
  const t = await three()
  await t.ok('stage', 'Build')
  assert.equal((await t.start()).code, 0)
})

test('wave files lists each open wave\'s own changes, not a file it only took in from a wave that shipped', async () => {
  const t = await overlapping()
  commit(t.wt2, 'e.txt', 'wave 2 fix\n')
  commit(t.wt1, 'c.txt', 'review fix\n')
  await t.at(2, 'wave', 'take')
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  const out = (await t.cli('wave', 'files')).out
  assert.match(out, /^ {2}e\.txt \(wave 2\)$/m)
  assert.doesNotMatch(out, /c\.txt|b\.txt/)
})

test('a wave takes in a fix an earlier wave got after the wave it was cut from, and is told of it when reviewed without', async () => {
  const t = await three()
  await t.start()
  await passedFix(t, 1)
  await t.ok('stage', 'Ship', '--wave', '1')
  await t.ok('stage', 'Review', '--wave', '2')
  await t.ok('stage', 'Ship', '--wave', '2')
  await t.start()
  await t.ok('stage', 'Build', '--wave', '3')
  await t.ok('stage', 'Build', '--wave', '1')
  const fix = commit(t.wt1, 'f.txt', 'checks fix\n')
  const r = await t.ok('stage', 'Review', '--wave', '3')
  assert.match(r.out, /not taken in the latest of wave 1,/)
  await t.ok('wave', 'take', '--wave', '2')
  await t.ok('wave', 'take', '--wave', '3')
  assert.equal(git(t.wt, 'rev-parse', 'HEAD'), fix, 'a wave with no commits of its own fast-forwards')
})

test('a wave takes in only the wave before it, saying what it still lacks of an earlier one, so its review range and files are its own', async () => {
  const t = await three()
  await t.start()
  await passedFix(t, 1)
  await t.ok('stage', 'Ship', '--wave', '1')
  commit(t.wt, 'e.txt', 'wave 2 fix\n')
  await t.ok('stage', 'Review', '--wave', '2')
  await passedFix(t, 2)
  await t.ok('stage', 'Ship', '--wave', '2')
  await t.start()
  const had = commit(t.wt, 'g.txt', 'wave 3 fix\n')
  await t.ok('stage', 'Build', '--wave', '3')
  await t.ok('stage', 'Build', '--wave', '1')
  commit(t.wt1, 'f.txt', 'checks fix\n')
  const r = await t.cli('wave', 'take', '--wave', '3')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /still lacks the latest of wave 1,.*lcw wave take --wave 2\b/)
  assert.equal(git(t.wt, 'rev-parse', 'HEAD'), had, 'nothing of wave 1 comes past wave 2')
  await t.ok('wave', 'take', '--wave', '2')
  await t.ok('wave', 'take', '--wave', '3')
  const range = /^wave 3: .*\n {2}review range: git diff (\S+)$/m.exec((await t.cli('status')).out)[1]
  assert.equal(git(t.repo, 'diff', '--name-only', range), 'g.txt')
  assert.deepEqual((await t.cli('wave', 'files')).out.trim().split('\n').slice(1), ['  b.txt (wave 1)', '  e.txt (wave 2)', '  f.txt (wave 1)', '  g.txt (wave 3)'])
  await t.ok('stage', 'Review', '--wave', '3')
})

test('files an earlier wave changed after its final checks passed are named when the next wave runs its own', async () => {
  const t = await bothShipping()
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  commit(t.wt1, 'g.txt', 'late\n')
  await t.at(2, 'wave', 'take')
  const r = await t.at(2, 'wave', 'step', 'final checks')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^went ahead: Wave 1's final checks ran on \w+, and g\.txt changed since/m)
})

test('final checks start while a task of the wave is running, and a commit that lands after them is named at merging', async () => {
  const t = await shipping(1)
  commit(t.wt, 'a.txt', 'fix\n')
  await t.cli('task', 'add', 'FC', 'final checks')
  await t.cli('task', 'FC', 'running')
  await passedFix(t)
  const started = await t.cli('wave', 'step', 'final checks')
  assert.equal(started.code, 0, started.out)
  assert.match(started.out, /^went ahead: Wave 1's task FC is still marked running; what its agent commits later is not in what is checked/m)
  const late = commit(t.wt, 'late.txt', 'late\n')
  await t.cli('task', 'FC', 'done')
  const r = await t.cli('wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /late\.txt changed since/)
  assert.notEqual(t.state().sweep.waves[0].checked, late)
})

test('final checks recorded while the wave is reviewed still count once it enters Ship, by stage Ship or by merging itself', async () => {
  for (const enter of ['stage', 'merging']) {
    const t = await hunting(`tidy-${enter}`)
    await t.cli('wave', 'add', '1')
    await t.start()
    const tip = commit(t.wt, 'a.txt', 'fix\n')
    await t.cli('stage', 'Build')
    const early = await t.cli('wave', 'step', 'final checks')
    assert.equal(early.code, 0, early.out)
    assert.match(early.out, /went ahead: The step final checks is in Review or Ship; wave 1 is in Build\./)
    assert.equal(t.state().sweep.waves[0].stage, 'Build')
    await t.cli('stage', 'Review')
    await passedFix(t)
    assert.equal(t.state().sweep.waves[0].checked, tip, 'a move onward keeps them')
    const started = await t.cli('wave', 'step', 'final checks')
    assert.equal(started.code, 0, started.out)
    const wave = () => t.state().sweep.waves[0]
    assert.deepEqual([wave().stage, wave().step, wave().checked], ['Review', 'final checks', tip])
    if (enter === 'stage') {
      assert.equal((await t.cli('stage', 'Ship')).code, 0)
      assert.deepEqual([wave().stage, wave().step, wave().checked], ['Ship', null, tip], enter)
    }
    const merging = await t.cli('wave', 'step', 'merging')
    assert.equal(merging.code, 0, merging.out)
    assert.deepEqual([wave().stage, wave().step, wave().checked], ['Ship', 'merging', tip], enter)
    assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1 stage: Ship/)
    assert.equal((await t.cli('wave', 'shipped')).code, 0)
  }
})

test('final checks recorded before the closures step still count: through stage Ship, or straight to merging, and a closure\'s commit after them is named', async () => {
  for (const enter of ['stage', 'merging', 'moved', 'stage-moved']) {
    const t = await hunting(`tidy-${enter}`)
    await t.cli('wave', 'add', '1')
    await t.start()
    const tip = commit(t.wt, 'a.txt', 'fix\n')
    await t.cli('stage', 'Review')
    await passedFix(t)
    assert.equal((await t.cli('wave', 'step', 'final checks')).code, 0)
    assert.equal((await t.cli('wave', 'step', 'closures')).code, 0)
    const wave = () => t.state().sweep.waves[0]
    assert.deepEqual([wave().step, wave().checked], ['closures', tip], enter)
    if (enter === 'stage' || enter === 'stage-moved') assert.equal((await t.cli('stage', 'Ship')).code, 0)
    if (enter === 'moved' || enter === 'stage-moved') {
      commit(t.wt, 'closure.txt', 'closed\n')
      assert.match((await t.cli('wave', 'step', 'merging')).out, /closure\.txt changed since/, enter)
      assert.equal(wave().checked, tip, enter)
      continue
    }
    const merging = await t.cli('wave', 'step', 'merging')
    assert.equal(merging.code, 0, merging.out)
    assert.deepEqual([wave().stage, wave().step, wave().checked], ['Ship', 'merging', tip], enter)
  }
})

test('merging from Review enters Ship by Ship\'s own rules, and with no final checks on record says so and goes ahead', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'a.txt', 'fix\n')
  await t.cli('req', 'add', 'F1', 'a fix')
  await t.cli('stage', 'Review')
  const open = await t.cli('wave', 'step', 'merging')
  assert.equal(open.code, 1)
  assert.match(open.out, /F1/, 'a fix with no verdict holds it')
  assert.equal(t.state().sweep.waves[0].stage, 'Review')
  await t.cli('req', 'F1', 'pass', '--by', REVIEWER)
  const r = await t.cli('wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /went ahead: no final checks are on record for wave 1\./)
  assert.doesNotMatch(r.out, /no review round/)
  const wave = () => t.state().sweep.waves[0]
  assert.deepEqual([wave().stage, wave().checked, wave().unchecked], ['Ship', null, 'none'])
  // sent back to Build, nothing of it is landing any more
  await t.cli('stage', 'Build')
  assert.deepEqual([wave().step, wave().checked, wave().unchecked], [null, null, undefined])
})

test('a wave with nothing of its own beyond what it took in goes to merging at any time, and claims checks only where those under it passed', async () => {
  const t = await overlapping()
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(2, 'stage', 'Review')
  await t.at(2, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  const running = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(running.code, 0, running.out)
  assert.doesNotMatch(running.out, /no final checks/)
  assert.deepEqual([t.w(2).checked, t.w(2).unchecked], [null, undefined], 'the checks under it have not passed')
  await t.at(1, 'wave', 'step', 'merging')
  const checked = t.w(1).checked
  commit(t.wt1, 'README.md', 'a corrected line\n')
  await t.at(2, 'wave', 'step', 'none')
  await t.at(2, 'wave', 'take')
  const r = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.w(2).checked, checked, 'the commit the checks ran on, not the head it sits on')
  assert.match(r.out, /README\.md changed since/)
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  assert.equal((await t.at(2, 'wave', 'shipped')).code, 0)
  assert.equal(t.w(2).empty, true)
})

test('an empty wave beside one still being built merges and ships with no final checks', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  await t.start()
  await t.start()
  await t.cli('stage', 'Ship', '--wave', '2')
  const merging = await t.cli('wave', 'step', 'merging', '--wave', '2')
  assert.equal(merging.code, 0, merging.out)
  const shipped = await t.cli('wave', 'shipped', '--wave', '2')
  assert.equal(shipped.code, 0, shipped.out)
  assert.equal(t.state().sweep.waves[1].empty, true)
})

test('a wave that holds only an earlier open wave\'s work is closed from planning without landing any of it', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  await t.start()
  commit(t.wt, 'b.txt', 'one\n')
  await t.cli('stage', 'Review')
  await t.start()
  const before = git(t.repo, 'rev-parse', 'lcw/tidy')
  const r = await t.cli('wave', 'shipped', '--wave', '2')
  assert.equal(r.code, 0, r.out)
  assert.equal(git(t.repo, 'rev-parse', 'lcw/tidy'), before, 'wave 1 has not been reviewed')
  assert.doesNotMatch(r.out, /went ahead|push/)
  const w = t.state().sweep
  assert.deepEqual([w.lastLanded, w.waves[1].empty, w.waves[1].unchecked, w.waves[1].landed, w.waves[0].landed], [undefined, true, undefined, undefined, undefined])
})

test('a wave with work of its own that merges with no checks on record claims none from the wave under it', async () => {
  const t = await overlapping()
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(2, 'stage', 'Review')
  await passedFix(t, 2)
  await t.at(2, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  commit(t.wt2, 'c.txt', 'wave 2 fix\n')
  await t.at(2, 'wave', 'take')
  const r = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.deepEqual([t.w(2).checked, t.w(2).unchecked], [null, 'none'], 'the checks under it did not run on its work')
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), new RegExp(`wave 2 step: merging at ${git(t.wt2, 'rev-parse', 'HEAD')}$`, 'm'))
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  const landed = await t.at(2, 'wave', 'shipped')
  assert.equal(landed.code, 0, landed.out)
  assert.match(landed.out, /no final checks are on record for wave 2/)
  assert.equal(t.w(2).unchecked, 'none')
})

test('a hunt beside open waves reads a fresh worktree of every wave\'s latest work, removed when the sweep finishes', async () => {
  const t = await holdingWithClosure()
  const r = await t.cli('stage', 'Hunt')
  assert.equal(r.code, 0, r.out)
  const latest = fs.realpathSync(`${t.repo}/.claude/worktrees/tidy-latest`)
  assert.match((await t.cli('status')).out, new RegExp(`^latest work: ${latest}$`, 'm'))
  assert.ok(fs.existsSync(`${latest}/d.txt`) && fs.existsSync(`${latest}/e.txt`), 'both waves\' work')
  assert.equal(git(t.repo, 'rev-parse', 'lcw/tidy-wave-2'), git(t.wt2, 'rev-parse', 'HEAD'), 'no wave\'s branch moves')
  assert.equal(git(t.repo, 'rev-parse', `refs/lcw/tidy/hunt-${t.state().sweep.round}`), git(latest, 'rev-parse', 'HEAD'), 'the round\'s commit stays reachable')
  assert.equal((await t.cli('finish')).code, 0)
  assert.ok(!fs.existsSync(latest))
  assert.equal(git(t.repo, 'for-each-ref', 'refs/lcw/'), '')
})

test('final checks that ran before the wave had a commit of its own count as none', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  await t.cli('wave', 'step', 'final checks')
  commit(t.wt, 'a.txt', 'fix\n')
  await t.cli('stage', 'Build')
  await t.cli('stage', 'Review')
  await passedFix(t)
  const r = await t.cli('wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /no final checks are on record/)
  assert.deepEqual([t.state().sweep.waves[0].checked, t.state().sweep.waves[0].unchecked], [null, 'none'])
})

test('final checks started and not passed are said as such, and a later empty wave does not take their commit', async () => {
  const t = await overlapping()
  await passedFix(t, 1)
  await t.at(1, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  const r = await t.at(1, 'wave', 'shipped')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /final checks were started for wave 1 and no pass is on record/)
  assert.equal(t.w(1).unchecked, 'unfinished')
  await t.at(2, 'wave', 'take')
  await t.at(2, 'wave', 'step', 'merging')
  assert.equal(t.w(2).checked, null)
})

test('a review round raised outside Review puts the wave in Review, so a wave never counts as built for its round alone', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'a.txt', 'fix\n')
  await t.cli('stage', 'Build')
  const r = await t.cli('wave', 'round')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /went ahead: Wave 1 was in Build.*in Review now/)
  assert.deepEqual([t.state().sweep.waves[0].stage, t.state().sweep.waves[0].round], ['Review', 1])
})

test('a wave that took the checks under it while empty has none once it gains a commit of its own', async () => {
  const t = await overlapping()
  await passedFix(t, 1)
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  await t.at(2, 'stage', 'Review')
  await t.at(2, 'wave', 'step', 'merging')
  assert.equal(t.w(2).checked, t.w(1).checked)
  commit(t.wt2, 'c.txt', 'wave 2 fix\n')
  await passedFix(t, 2)
  const r = await t.at(2, 'wave', 'step', 'merging')
  assert.match(r.out, /no final checks are on record for wave 2/)
  assert.deepEqual([t.w(2).checked, t.w(2).unchecked], [null, 'none'])
})


/** Wave 1 of two, with a commit and a passed fix, in Review; ok() runs a command that must work. */
async function reviewed() {
  const t = await hunting()
  await t.cli('wave', 'add', '1', '1')
  await t.start()
  commit(t.wt, 'a.txt', 'fix\n')
  await t.cli('stage', 'Review')
  await passedFix(t)
  t.ok = async (...a) => { const r = await t.cli(...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r.out }
  t.w = (n = 1) => t.state().sweep.waves[n - 1]
  return t
}

test('entering Ship with final checks on record says they passed, and merging takes their commit and the named checks', async () => {
  const t = await reviewed()
  await t.ok('set', 'sweep.checks=lint')
  await t.ok('wave', 'step', 'final checks')
  const tip = t.w().checked
  const entered = await t.ok('stage', 'Ship')
  assert.match(entered, new RegExp(`final checks passed at ${tip}`))
  assert.deepEqual([t.w().step, t.w().checked], [null, tip], 'no step is left running')
  const merging = await t.ok('wave', 'step', 'merging', '--passed', 'lint')
  assert.doesNotMatch(entered + merging, /went ahead/)
  assert.deepEqual([t.w().checked, t.w().passed, t.w().unchecked], [tip, ['lint'], undefined])
})

test('a wave in Ship with its final checks passed ships without merging as checked, and can run them again after a take-in', async () => {
  const t = await reviewed()
  await t.ok('wave', 'step', 'final checks')
  await t.ok('stage', 'Ship')
  const landed = commit(t.wt, 'closure.txt', 'taken in\n')
  assert.doesNotMatch(await t.ok('wave', 'step', 'final checks'), /went ahead/)
  assert.equal(t.w().checked, landed)
  assert.doesNotMatch(await t.ok('wave', 'step', 'merging'), /went ahead/)

  const other = await reviewed()
  await other.ok('wave', 'step', 'final checks')
  await other.ok('stage', 'Ship')
  assert.doesNotMatch(await other.ok('wave', 'shipped'), /no final checks|no pass is on record/)
  assert.equal(other.w().unchecked, undefined)
})

test('a later wave built on one in Ship with its final checks passed is told nothing about them', async () => {
  const t = await reviewed()
  await t.ok('wave', 'step', 'final checks')
  await t.ok('stage', 'Ship')
  await t.start()
  commit(t.wt, 'b.txt', 'wave 2 fix\n')
  await t.ok('stage', 'Review', '--wave', '2')
  await passedFix(t, 2)
  assert.doesNotMatch(await t.ok('wave', 'step', 'final checks', '--wave', '2'), /have not passed/)
})

test('a wave entering Ship with no final checks on record goes ahead and says where they run', async () => {
  const t = await reviewed()
  assert.match(await t.ok('stage', 'Ship'), /went ahead: No final checks are on record for wave 1\..*in Review.*lcw stage Review --wave 1.*lcw wave step "final checks" --wave 1/)
  assert.deepEqual([t.w().stage, t.w().step], ['Ship', null])
})

test('failed final checks taken off with step none stop a wave that carries this one from landing', async () => {
  const t = await reviewed()
  await t.ok('wave', 'step', 'final checks')
  await t.start()
  commit(t.wt, 'b.txt', 'wave 2 fix\n')
  await t.ok('stage', 'Review', '--wave', '2')
  await passedFix(t, 2)
  await t.ok('wave', 'step', 'none', '--wave', '1')
  const r = await t.cli('wave', 'step', 'merging', '--wave', '2')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /holds commits of wave 1, whose Review has not passed/)
})

test('a wave already in Ship at its final checks still merges as checked', async () => {
  const t = await reviewed()
  await t.ok('wave', 'step', 'final checks')
  const tip = t.w().checked
  await t.ok('stage', 'Ship')
  t.edit((s) => { s.sweep.waves[0].step = 'final checks' })
  assert.doesNotMatch(await t.ok('wave', 'step', 'merging'), /went ahead/)
  assert.deepEqual([t.w().step, t.w().checked, t.w().unchecked], ['merging', tip, undefined])
})
