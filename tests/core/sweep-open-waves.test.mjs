import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, git, cli } from './helpers.mjs'
import { hunting, shipping, commit, overlapping, bothShipping, shippedWaves, twoOpen, three, holdingWithClosure } from './sweep-kit.mjs'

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
  assert.equal((await t.cli('req', 'F1', 'pass')).code, 0)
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
  await t.cli('stage', 'Ship')
  commit(t.wt, 'b.txt', 'fix\n')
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
  await t.cli('req', 'F1', 'pass')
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
  await t.cli('stage', 'Ship')
  const tip = commit(t.wt, 'b.txt', 'fix\n')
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
  await t.at(1, 'stage', 'Ship')
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  const out = (await t.cli('wave', 'files')).out
  assert.match(out, /^ {2}e\.txt \(wave 2\)$/m)
  assert.doesNotMatch(out, /c\.txt|b\.txt/)
})

test('a wave takes in a fix an earlier wave got after the wave it was cut from, and is reviewed only with it', async () => {
  const t = await three()
  await t.start()
  await t.ok('stage', 'Ship', '--wave', '1')
  await t.ok('stage', 'Review', '--wave', '2')
  await t.ok('stage', 'Ship', '--wave', '2')
  await t.start()
  await t.ok('stage', 'Build', '--wave', '3')
  await t.ok('stage', 'Build', '--wave', '1')
  const fix = commit(t.wt1, 'f.txt', 'checks fix\n')
  const r = await t.cli('stage', 'Review', '--wave', '3')
  assert.equal(r.code, 1)
  assert.match(r.out, /lcw\/tidy-wave-1/)
  await t.ok('wave', 'take', '--wave', '2')
  await t.ok('wave', 'take', '--wave', '3')
  assert.equal(git(t.wt, 'rev-parse', 'HEAD'), fix, 'a wave with no commits of its own fast-forwards')
  await t.ok('stage', 'Review', '--wave', '3')
})

test('a wave takes in only the wave before it, once that wave holds every earlier one, so its review range and files are its own', async () => {
  const t = await three()
  await t.start()
  await t.ok('stage', 'Ship', '--wave', '1')
  commit(t.wt, 'e.txt', 'wave 2 fix\n')
  await t.ok('stage', 'Review', '--wave', '2')
  await t.ok('stage', 'Ship', '--wave', '2')
  await t.start()
  const had = commit(t.wt, 'g.txt', 'wave 3 fix\n')
  await t.ok('stage', 'Build', '--wave', '3')
  await t.ok('stage', 'Build', '--wave', '1')
  commit(t.wt1, 'f.txt', 'checks fix\n')
  const r = await t.cli('wave', 'take', '--wave', '3')
  assert.equal(r.code, 1)
  assert.match(r.out, /lcw wave take --wave 2\b/)
  assert.equal(git(t.wt, 'rev-parse', 'HEAD'), had)
  await t.ok('wave', 'take', '--wave', '2')
  await t.ok('wave', 'take', '--wave', '3')
  const range = /^wave 3: .*\n {2}review range: git diff (\S+)$/m.exec((await t.cli('status')).out)[1]
  assert.equal(git(t.repo, 'diff', '--name-only', range), 'g.txt')
  assert.deepEqual((await t.cli('wave', 'files')).out.trim().split('\n').slice(1), ['  b.txt (wave 1)', '  e.txt (wave 2)', '  f.txt (wave 1)', '  g.txt (wave 3)'])
  await t.ok('stage', 'Review', '--wave', '3')
})

test('an earlier wave whose head moved after its final checks passed holds back the next wave\'s final checks', async () => {
  const t = await bothShipping()
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  commit(t.wt1, 'g.txt', 'late\n')
  await t.at(2, 'wave', 'take')
  const r = await t.at(2, 'wave', 'step', 'final checks')
  assert.equal(r.code, 1)
  assert.match(r.out, /Wave 1/)
})

test('final checks start while a task of the wave is running, and a commit that lands after them is refused at merging', async () => {
  const t = await shipping(1)
  commit(t.wt, 'a.txt', 'fix\n')
  await t.cli('task', 'add', 'FC', 'final checks')
  await t.cli('task', 'FC', 'running')
  const started = await t.cli('wave', 'step', 'final checks')
  assert.equal(started.code, 0, started.out)
  const late = commit(t.wt, 'late.txt', 'late\n')
  const r = await t.cli('wave', 'step', 'merging')
  assert.equal(r.code, 1)
  assert.match(r.out, new RegExp(late))
  assert.equal(t.state().sweep.waves[0].step, 'final checks')
  assert.equal((await t.cli('wave', 'step', 'final checks')).code, 0)
  assert.equal((await t.cli('wave', 'step', 'merging')).code, 0)
})

test('final checks recorded while the wave is reviewed still count once it enters Ship, by stage Ship or by merging itself', async () => {
  for (const enter of ['stage', 'merging']) {
    const t = await hunting(`tidy-${enter}`)
    await t.cli('wave', 'add', '1')
    await t.start()
    const tip = commit(t.wt, 'a.txt', 'fix\n')
    await t.cli('stage', 'Build')
    assert.equal((await t.cli('wave', 'step', 'final checks')).code, 1, 'a wave still being built has no final checks')
    await t.cli('stage', 'Review')
    const started = await t.cli('wave', 'step', 'final checks')
    assert.equal(started.code, 0, started.out)
    const wave = () => t.state().sweep.waves[0]
    assert.deepEqual([wave().stage, wave().step, wave().checked], ['Review', 'final checks', tip])
    if (enter === 'stage') {
      assert.equal((await t.cli('stage', 'Ship')).code, 0)
      assert.deepEqual([wave().stage, wave().step, wave().checked], ['Ship', 'final checks', tip], enter)
    }
    const merging = await t.cli('wave', 'step', 'merging')
    assert.equal(merging.code, 0, merging.out)
    assert.deepEqual([wave().stage, wave().step, wave().checked], ['Ship', 'merging', tip], enter)
    assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1 stage: Ship/)
    assert.equal((await t.cli('wave', 'shipped')).code, 0)
  }
})

test('final checks recorded before the closures step still count: through stage Ship, or straight to merging, and not once a closure moves the head', async () => {
  for (const enter of ['stage', 'merging', 'moved', 'stage-moved']) {
    const t = await hunting(`tidy-${enter}`)
    await t.cli('wave', 'add', '1')
    await t.start()
    const tip = commit(t.wt, 'a.txt', 'fix\n')
    await t.cli('stage', 'Review')
    assert.equal((await t.cli('wave', 'step', 'final checks')).code, 0)
    assert.equal((await t.cli('wave', 'step', 'closures')).code, 0)
    const wave = () => t.state().sweep.waves[0]
    assert.deepEqual([wave().step, wave().checked], ['closures', tip], enter)
    if (enter === 'moved') {
      const closure = commit(t.wt, 'closure.txt', 'closed\n')
      const r = await t.cli('wave', 'step', 'merging')
      assert.equal(r.code, 1)
      assert.match(r.out, new RegExp(closure))
      assert.doesNotMatch(r.out, /records it/, 'a closure\'s commit never counts as checked')
      assert.equal(wave().stage, 'Review')
      continue
    }
    if (enter === 'stage' || enter === 'stage-moved') assert.equal((await t.cli('stage', 'Ship')).code, 0)
    if (enter === 'stage-moved') {
      // a closure's commit, the wave having entered Ship after closures, gets no word on recording the new head either
      const late = commit(t.wt, 'closure.txt', 'closed\n')
      const r = await t.cli('wave', 'step', 'merging')
      assert.equal(r.code, 1)
      assert.match(r.out, new RegExp(late))
      assert.doesNotMatch(r.out, /records it/)
      continue
    }
    const merging = await t.cli('wave', 'step', 'merging')
    assert.equal(merging.code, 0, merging.out)
    assert.deepEqual([wave().stage, wave().step, wave().checked], ['Ship', 'merging', tip], enter)
  }
})

test('merging from Review enters Ship by Ship\'s own rules, and with no final checks on record it names the step to run', async () => {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'a.txt', 'fix\n')
  await t.cli('req', 'add', 'F1', 'a fix')
  await t.cli('stage', 'Review')
  const open = await t.cli('wave', 'step', 'merging')
  assert.equal(open.code, 1)
  assert.match(open.out, /F1/, 'a fix with no verdict holds it, as at stage Ship')
  assert.equal(t.state().sweep.waves[0].stage, 'Review')
  await t.cli('req', 'F1', 'pass')
  const unrecorded = await t.cli('wave', 'step', 'merging')
  assert.equal(unrecorded.code, 1)
  assert.match(unrecorded.out, /lcw wave step "final checks" --wave 1/)
  assert.equal(t.state().sweep.waves[0].stage, 'Review', 'a refused step moves nothing')
  // sent back to Build, the checks no longer count
  await t.cli('wave', 'step', 'final checks')
  await t.cli('stage', 'Build')
  assert.deepEqual([t.state().sweep.waves[0].step, t.state().sweep.waves[0].checked], [null, null])
})

test('a wave with nothing of its own beyond what it took in merges with no final checks, once the wave before it has passed', async () => {
  const t = await overlapping()
  await t.at(1, 'stage', 'Ship')
  await t.at(2, 'stage', 'Review')
  await t.at(2, 'stage', 'Ship')
  const early = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(early.code, 1)
  assert.match(early.out, /Wave 1's final checks have not passed/)
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  const r = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  assert.equal((await t.at(2, 'wave', 'shipped')).code, 0)
  assert.equal(t.w(2).empty, true)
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
