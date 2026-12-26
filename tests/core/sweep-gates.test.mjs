import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { REVIEWER, git, begin } from './helpers.mjs'
import { hunting, commit, passed, overlapping, BYPASS_FLAG } from './sweep-kit.mjs'
import { holdsUnpassed, nextStep, passedReview } from '../../scripts/lib/stages.mjs'
import { judge, refusal } from '../../scripts/lib/publish.mjs'

const DOORS = [['stage', 'Ship'], ['wave', 'step', 'merging'], ['wave', 'shipped']]

/** Wave 1 running in `stage`, gone there in order, with a commit unless empty, and helpers to read it. */
async function waveIn(stage = 'Build', { empty = false } = {}) {
  const t = await hunting()
  await t.cli('wave', 'add', '1')
  await t.start()
  if (!empty) commit(t.wt, 'b.txt', 'fix\n')
  t.ok = async (...a) => { const r = await t.cli(...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r.out }
  t.refused = async (said, ...a) => {
    const before = fs.readFileSync(`${t.dir}/state.json`, 'utf8')
    const r = await t.cli(...a)
    assert.equal(r.code, 1, `${a.join(' ')}\n${r.out}`)
    for (const part of said) assert.match(r.out, part, a.join(' '))
    assert.match(r.out, /\nNext: /)
    assert.equal(fs.readFileSync(`${t.dir}/state.json`, 'utf8'), before, a.join(' '))
    return r.out
  }
  t.wave = () => t.state().sweep.waves[0]
  if (stage !== 'Plan') await t.ok('stage', stage)
  return t
}

for (const stage of ['Plan', 'Build']) test(`no door to shipping opens from ${stage} for a wave with work`, async () => {
  const t = await waveIn(stage)
  await t.ok('req', 'add', 'F1', 'the 404')
  for (const door of DOORS) await t.refused([new RegExp(`it is in ${stage}`), /F1 todo/], ...door)
})

test('each door names all a wave lacks in one refusal', async () => {
  const t = await waveIn('Review')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('req', 'add', 'F2', 'the 409')
  await t.ok('task', 'add', 'T1', 'fix it')
  await t.ok('task', 'T1', 'running')
  await t.ok('req', 'F2', 'failing', '--by', REVIEWER)
  for (const door of DOORS) await t.refused([/tasks still open: T1 running/, /F1 todo, F2 failing/], ...door)
})

test('a wave with work and no fix on record is not let through, having had nothing judged', async () => {
  const t = await waveIn('Review')
  for (const door of DOORS) await t.refused([/no fix is on record/, /lcw req add C1/], ...door)
})

test('a wave that only writes closures lands once its closures item has passed', async () => {
  const t = await waveIn('Review')
  await t.ok('req', 'add', 'C1', 'the closures')
  await t.refused([/C1 todo/], 'stage', 'Ship')
  await t.ok('req', 'C1', 'pass', '--by', REVIEWER)
  await t.ok('stage', 'Ship')
  await t.ok('wave', 'step', 'merging')
  assert.equal(t.wave().step, 'merging')
})

test('a wave enters Review with its tasks closed, by stage and by wave round, and goes back from Ship freely', async () => {
  const t = await waveIn('Build')
  await t.ok('task', 'add', 'T1', 'fix it')
  await t.ok('task', 'T1', 'running')
  await t.refused([/cannot enter Review with tasks still open: T1 running/], 'stage', 'Review')
  await t.refused([/cannot enter Review with tasks still open: T1 running/], 'wave', 'round')
  await t.ok('task', 'T1', 'done')
  await t.ok('stage', 'Review')
  await passed(t, 1)
  await t.ok('stage', 'Ship')
  await t.ok('task', 'add', 'T2', 'one more')
  assert.match(await t.ok('stage', 'Review'), /The verdicts stand: `lcw req <id> todo --wave 1` for each fix this work changes\./)
  assert.equal(t.wave().requirements[0].status, 'pass')
  await t.ok('task', 'T2', 'done')
  await t.ok('stage', 'Ship')
  await t.ok('task', 'add', 'T3', 'and one')
  assert.match(await t.ok('wave', 'round'), /The verdicts stand/)
})

test('merging from Build is refused while a task runs, and names it', async () => {
  const t = await waveIn('Build')
  await t.ok('task', 'add', 'T1', 'x')
  await t.ok('task', 'T1', 'running')
  await t.refused([/tasks still open: T1 running/], 'wave', 'step', 'merging')
})

test('a wave goes through all its stages with no bypass, a partly fixed fix included', async () => {
  const t = await waveIn('Build')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('req', 'add', 'F2', 'the 409')
  await t.ok('stage', 'Review')
  await t.ok('req', 'F1', 'pass', '--by', REVIEWER)
  await t.ok('req', 'F2', 'partial', '--by', REVIEWER)
  await t.ok('wave', 'step', 'final checks')
  await t.ok('stage', 'Ship')
  await t.ok('wave', 'step', 'merging')
  await t.ok('wave', 'shipped')
  assert.deepEqual([t.state().sweep.fixed, t.state().sweep.partial, t.wave().forced], [1, 1, undefined])
  assert.doesNotMatch(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /BYPASS|went ahead/)
})

test('an empty wave closes from Plan by each door, but not past a running task or an unjudged fix', async () => {
  const t = await waveIn('Plan', { empty: true })
  await t.ok('task', 'add', 'T1', 'fix it')
  await t.ok('task', 'T1', 'running')
  await t.refused([/T1 running/], 'wave', 'shipped')
  await t.ok('task', 'T1', 'done')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.refused([/F1 todo/], 'wave', 'step', 'merging')
  await t.ok('req', 'F1', 'park')
  await t.ok('wave', 'step', 'merging')
  await t.ok('wave', 'shipped')
  assert.deepEqual([t.wave().status, t.wave().forced], ['shipped', undefined])
})

for (const gone of [[['stage', 'Ship']], [['wave', 'step', 'merging']], [['stage', 'Ship'], ['stage', 'Build'], ['stage', 'Review']]]) test(`a wave that went ${gone.map((a) => a.join(' ')).join(', ')} while empty is reviewed before it lands what was built since`, async () => {
  const t = await waveIn('Plan', { empty: true })
  for (const a of gone) await t.ok(...a)
  commit(t.wt, 'b.txt', 'fix\n')
  const inReview = t.wave().stage === 'Review'
  await passed(t, 1)
  if (!inReview) {
    assert.equal(passedReview(t.wave()), false, 'nor may its branch be pushed')
    assert.match(nextStep(t.state(), t.wave()), /^go back with `lcw stage Review --wave 1`/)
    for (const door of DOORS.slice(t.wave().step === 'merging' ? 2 : 1)) await t.refused([/never been in Review/, /lcw stage Review --wave 1/], ...door)
    await t.ok('stage', 'Review')
  }
  await t.ok('stage', 'Ship')
  await t.ok('wave', 'step', 'merging')
  await t.ok('wave', 'shipped')
})

test('merging by bypass from Build marks Ship and merging, and a clean entry into Ship clears them', async () => {
  const t = await waveIn('Build')
  await t.ok('req', 'add', 'F1', 'the 404')
  assert.match(await t.ok('wave', 'step', 'merging', ...BYPASS_FLAG), /The hook still holds wave 1.*lcw stage Review --wave 1.*lcw wave step merging --wave 1/)
  assert.deepEqual(t.wave().forced, ['Ship', 'merging'])
  assert.ok(t.wave().firstReviewAt > 0, 'sent past Review, so it has a first Review')
  assert.match(await t.ok('wave', 'step', 'merging'), /at merging already[\s\S]*The hook still holds wave 1/, 'a repeat changes nothing and says how to clear it')
  await t.ok('stage', 'Review')
  await passed(t, 1)
  await t.ok('stage', 'Ship')
  assert.deepEqual(t.wave().forced, [])
})

test('a clean merging step from Ship keeps what stage Ship was entered past, and a repeat of the stage says how to clear it', async () => {
  const t = await waveIn('Build')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('stage', 'Ship', ...BYPASS_FLAG)
  assert.deepEqual(t.wave().forced, ['Ship'])
  await passed(t, 1)
  assert.match(await t.ok('stage', 'Ship'), /The hook still holds wave 1.*lcw stage Ship --wave 1/)
  await t.ok('wave', 'step', 'merging')
  assert.deepEqual(t.wave().forced, ['Ship'])
})

test('Review and shipped entered by bypass are marked, and a clean entry into Ship settles Review', async () => {
  const t = await waveIn('Build')
  await t.ok('task', 'add', 'T1', 'x')
  await t.ok('task', 'T1', 'running')
  await t.ok('stage', 'Review', ...BYPASS_FLAG)
  assert.deepEqual(t.wave().forced, ['Review'])
  assert.match(await t.ok('stage', 'Review'), /lcw stage Build --wave 1.*lcw stage Review --wave 1/)
  await t.ok('task', 'T1', 'done')
  await passed(t, 1)
  await t.ok('stage', 'Ship')
  assert.deepEqual(t.wave().forced, [])
  await t.ok('stage', 'Review')
  await t.ok('wave', 'shipped', ...BYPASS_FLAG)
  assert.deepEqual([t.wave().status, t.wave().forced], ['shipped', ['merging']])
})

test('a verdict recorded by bypass stays marked through a clean entry into Ship, which names it', async () => {
  const t = await waveIn('Build')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('req', 'F1', 'pass', '--by', REVIEWER, ...BYPASS_FLAG)
  await t.ok('stage', 'Review')
  assert.match(await t.ok('stage', 'Ship'), /The hook still holds wave 1.*record F1's verdict again/)
  assert.deepEqual(t.wave().requirements[0].forced, ['verdict'])
})

test('a wave already reviewed before this was recorded keeps its earlier reviewers', async () => {
  const t = await waveIn('Review')
  t.edit((s) => { delete s.sweep.waves[0].firstReviewAt })
  await passed(t, 1)
  await t.ok('stage', 'Ship')
  assert.equal(t.wave().firstReviewAt, 0)
})

test('a sweep does not finish over a wave with unreviewed work, and its way out closes it', async () => {
  const t = await waveIn('Build')
  await t.ok('wave', 'add', '1')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.refused([/wave 1 .*in Build: F1 todo/, /lcw wave shipped --wave 1/, /lcw stop/, /--bypass/], 'finish')
  await t.ok('req', 'F1', 'drop')
  await t.refused([/wave 1 /], 'finish')
  git(t.wt, 'revert', '--no-edit', 'HEAD')
  await t.ok('wave', 'shipped')
  await t.ok('finish')
})

test('a sweep finishes over a wave that passed and has not landed, and one that has no commit yet', async () => {
  const t = await waveIn('Review')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('req', 'F1', 'pass', '--by', REVIEWER)
  await t.ok('wave', 'step', 'final checks')
  // the whole suites may still be running, or may have failed
  await t.refused([/wave 1 .*in Review/, /lcw stage Ship --wave 1/], 'finish')
  await t.ok('stage', 'Ship')
  await t.ok('finish')

  const u = await waveIn('Plan', { empty: true })
  await u.ok('wave', 'add', '1')
  await u.ok('finish')

  // stacked, every wave shipped with its pull request waiting for the person
  const v = await waveIn('Review')
  await passed(v, 1)
  await v.ok('wave', 'step', 'final checks')
  await v.ok('wave', 'step', 'merging')
  await v.ok('wave', 'shipped', '--pr', '7')
  await v.ok('finish')
})

test('a sweep whose wave git cannot read does not finish without a bypass', async () => {
  const t = await waveIn('Review')
  t.edit((s) => { s.sweep.waves[0].branch = 'lcw/gone' })
  await t.refused([/wave 1 /], 'finish')
  await t.ok('finish', ...BYPASS_FLAG)
})

test('only a wave is told that what is partly fixed waits for Review', async () => {
  const t = await begin()
  for (const s of ['Spec', 'Plan', 'Build']) await t.cli('stage', s)
  assert.doesNotMatch((await t.cli('stage', 'Ship')).out, /partly fixed/)
  const w = await waveIn('Build')
  assert.match((await w.cli('stage', 'Ship')).out, /partly fixed/)
})

test('a shipped wave takes the verdict it lacks, so a verdict bypassed and then given properly frees it', async () => {
  const t = await waveIn('Review')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('req', 'F1', 'pass', '--by', REVIEWER)
  await t.ok('wave', 'step', 'final checks')
  await t.ok('wave', 'step', 'merging')
  await t.ok('wave', 'shipped')
  for (const left of ['todo', 'failing']) {
    t.edit((s) => { s.sweep.waves[0].requirements[0].status = left })
    await t.ok('req', 'F1', 'pass', '--by', REVIEWER, '--wave', '1')
    assert.equal(t.wave().requirements[0].status, 'pass')
  }
  t.edit((s) => { s.sweep.waves[0].requirements[0].forced = ['verdict'] })
  await t.ok('req', 'F1', 'failing', '--by', REVIEWER, '--wave', '1')
  await t.ok('req', 'F1', 'pass', '--by', REVIEWER, '--wave', '1')
  assert.equal(t.wave().requirements[0].forced, undefined)
  assert.equal(holdsUnpassed(t.state()), null)
})

test('a wave shipped with no refusal keeps no mark of a way in since put right', async () => {
  const t = await waveIn('Build')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('wave', 'step', 'merging', ...BYPASS_FLAG)
  await passed(t, 1)
  await t.ok('wave', 'shipped')
  assert.deepEqual(t.wave().forced, [])
})

test('a wave shipped past a refusal is settled by coming through the door again once nothing refuses it', async () => {
  const t = await waveIn('Review')
  await t.ok('req', 'add', 'F1', 'the 404')
  await t.ok('task', 'add', 'T1', 'left over')
  await t.ok('stage', 'Ship', ...BYPASS_FLAG)
  await t.ok('wave', 'shipped', ...BYPASS_FLAG)
  await t.refused([/fixes not passed: F1 todo/, /lcw req <id> pass .*; settle how it shipped with `lcw wave shipped --wave 1`/], 'wave', 'shipped', '--wave', '1')
  await t.ok('req', 'F1', 'pass', '--by', REVIEWER, '--wave', '1')
  await t.refused([/tasks still open: T1 todo/, /close T1 todo/], 'wave', 'shipped', '--wave', '1')
  await t.ok('task', 'T1', 'done', '--wave', '1')
  assert.notEqual(holdsUnpassed(t.state()), null)
  await t.ok('wave', 'shipped', '--wave', '1')
  assert.deepEqual(t.wave().forced, [])
  assert.equal(holdsUnpassed(t.state()), null)
})

test('a verdict given once a wave has shipped counts in the totals, and one taken back does not', async () => {
  const t = await waveIn('Review')
  for (const id of ['F1', 'F2']) await t.ok('req', 'add', id, 'a fix')
  await t.ok('wave', 'shipped', ...BYPASS_FLAG)
  const counts = () => [t.wave().fixed, t.wave().partial ?? 0, t.state().sweep.fixed, t.state().sweep.partial]
  const given = (...a) => t.ok('req', ...a, '--by', REVIEWER, '--wave', '1')
  await given('F1', 'pass')
  await given('F2', 'partial')
  assert.deepEqual(counts(), [1, 1, 1, 1])
  t.edit((s) => { s.sweep.waves[0].requirements[0].forced = ['verdict'] })
  await given('F1', 'failing')
  assert.deepEqual(counts(), [0, 1, 0, 1])
})

test('a wave shipped past a refusal from before Ship, or with nothing judged, has no door back', async () => {
  for (const fixes of [['F1'], []]) {
    const t = await waveIn(fixes.length ? 'Build' : 'Review')
    for (const id of fixes) await t.ok('req', 'add', id, 'the 404')
    await t.ok('wave', 'shipped', ...BYPASS_FLAG)
    for (const id of fixes) await t.ok('req', id, 'pass', '--by', REVIEWER, '--wave', '1')
    assert.match((await t.cli('wave', 'shipped', '--wave', '1')).out, /Wave 1 has shipped\. Nothing was changed\./)
    assert.match(nextStep(t.state(), t.wave()), /^tell the person: wave 1 shipped past a refusal/)
  }
})

test('a held shipped wave keeps back a later wave that holds its commits, at the doors and at its push', async () => {
  const t = await overlapping()
  await t.at(1, 'req', 'add', 'F1', 'a fix')
  await t.at(1, 'req', 'F1', 'pass', ...BYPASS_FLAG)
  await t.at(1, 'wave', 'step', 'final checks')
  await t.at(1, 'wave', 'step', 'merging')
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  commit(t.wt2, 'e.txt', 'two\n')
  await t.at(2, 'stage', 'Review')
  await passed(t, 2)
  assert.equal(holdsUnpassed(t.state(), t.w(2).branch)?.n, 1)
  const r = await t.at(2, 'wave', 'step', 'merging')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /commits of wave 1.*\nNext: .*lcw req F1 pass/s)
  assert.equal((await t.at(1, 'req', 'F1', 'pass', '--by', REVIEWER)).code, 0)
  assert.equal(holdsUnpassed(t.state(), t.w(2).branch), null)
  assert.equal((await t.at(2, 'wave', 'step', 'merging')).code, 0)
})

test('a wave with no fix is told to record closures, not that it needs none', async () => {
  const t = await waveIn('Plan')
  assert.match(await t.ok('stage', 'Build'), /closures.*lcw req add C1 "<the closures>" --wave 1/)
})

for (const prs of ['stacked', 'merged', 'end']) test(`a later wave does not land a commit that an earlier one took out on its own branch (${prs})`, async () => {
  const t = await overlapping(prs)
  if (prs !== 'stacked') git(t.wt2, 'merge', '--no-edit', '-q', t.w(1).branch)
  commit(t.wt2, 'e.txt', 'two\n')
  await t.at(1, 'req', 'add', 'F1', 'a fix')
  await t.at(1, 'req', 'F1', 'failing', '--by', REVIEWER)
  await t.at(1, 'req', 'F1', 'drop')
  git(t.wt1, 'revert', '--no-edit', 'HEAD')
  await t.at(2, 'stage', 'Review')
  await passed(t, 2)
  const merging = () => t.at(2, 'wave', 'step', 'merging')
  const said = /commits of wave 1.*\nNext: .*git merge lcw\/tidy-wave-1/s

  const open = await merging()
  assert.equal(open.code, 1, open.out)
  assert.match(open.out, said)
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  const closed = await merging()
  assert.equal(closed.code, 1, closed.out)
  assert.match(closed.out, said)
  assert.equal(holdsUnpassed(t.state(), t.w(2).branch)?.n, 1)

  git(t.wt2, 'merge', '--no-edit', '-q', t.w(1).branch)
  assert.equal(holdsUnpassed(t.state(), t.w(2).branch), null)
  await t.at(2, 'wave', 'step', 'final checks')
  const r = await merging()
  assert.equal(r.code, 0, r.out)
})

test('the sweep\'s branch is held where it has a commit of an empty wave without what took it out', async () => {
  const t = await overlapping()
  await t.at(1, 'req', 'add', 'F1', 'a fix')
  await t.at(1, 'req', 'F1', 'drop')
  git(t.wt1, 'revert', '--no-edit', 'HEAD')
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  git(t.repo, 'branch', '-f', t.state().branch, t.w(2).branch)
  assert.equal(holdsUnpassed(t.state())?.n, 1)
  git(t.repo, 'branch', '-f', t.state().branch, t.w(1).branch)
  assert.equal(holdsUnpassed(t.state()), null)
})

/** Runs every command a refusal's "Next:" line names, as written: git in the wave's worktree, lcw in the sweep's. */
async function follow(t, said) {
  const line = /^Next: (.*)$/m.exec(said)?.[1] ?? ''
  const commands = [...line.matchAll(/`((?:git|lcw) [^`]+)`/g)].map((m) => m[1].split(' '))
  assert.ok(commands.length, said)
  for (const [program, ...args] of commands) {
    if (program === 'git') git(t.wt2, ...args)
    else assert.equal((await t.cli(...args)).code, 0, `${args.join(' ')} after\n${said}`)
  }
}

/** The ways a commit is taken out of wave 1's branch. */
const TAKEN_OUT = {
  revert: (t) => git(t.wt1, 'revert', '--no-edit', 'HEAD'),
  reset: (t) => git(t.wt1, 'reset', '-q', '--hard', 'HEAD~1'),
  rebase: (t) => {
    git(t.repo, 'commit', '-q', '--allow-empty', '-m', 'moved on')
    git(t.wt1, 'rebase', '-q', 'main')
    git(t.wt1, 'revert', '--no-edit', 'HEAD')
  },
}

/** Waves 1 and 2, wave 2 holding wave 1's one commit and one of its own. */
async function carrying(prs) {
  const t = await overlapping(prs)
  if (prs !== 'stacked') git(t.wt2, 'merge', '--no-edit', '-q', t.w(1).branch)
  commit(t.wt2, 'e.txt', 'two\n')
  await t.at(1, 'req', 'add', 'F1', 'a fix')
  return t
}

const without = (t, file) => assert.ok(!git(t.repo, 'ls-tree', '--name-only', t.w(2).branch).split('\n').includes(file), `${file} is still in wave 2`)

for (const prs of ['stacked', 'merged', 'end']) for (const how of ['reset', 'rebase']) {
  test(`following each next step, a later wave lands without a commit an earlier one took out by ${how} (${prs})`, async () => {
    const t = await carrying(prs)
    await t.at(1, 'req', 'F1', 'failing', '--by', REVIEWER)
    await t.at(1, 'req', 'F1', 'drop')
    TAKEN_OUT[how](t)
    await t.at(2, 'stage', 'Review')
    await passed(t, 2)
    let r = await t.at(2, 'wave', 'step', 'merging')
    for (let turn = 0; r.code !== 0 && turn < 3; turn++) {
      await follow(t, r.out)
      r = await t.at(2, 'wave', 'step', 'merging')
    }
    assert.equal(r.code, 0, r.out)
    without(t, 'b.txt')
    const shipped = await t.at(2, 'wave', 'shipped')
    assert.equal(shipped.code, 0, shipped.out)
  })
}

for (const how of Object.keys(TAKEN_OUT)) test(`the hook gives a wave at merging the next step that frees it, after a ${how}`, async () => {
  const t = await carrying('stacked')
  await t.at(1, 'req', 'F1', 'pass', '--by', REVIEWER)
  await t.at(1, 'stage', 'Ship')
  await t.at(2, 'stage', 'Review')
  await passed(t, 2)
  assert.equal((await t.at(2, 'wave', 'step', 'merging')).code, 0)
  await t.at(1, 'req', 'F1', 'drop')
  TAKEN_OUT[how](t)
  assert.equal((await t.at(1, 'wave', 'shipped')).code, 0)
  const push = () => judge({ command: `git push origin ${t.w(2).branch}`, cwd: t.wt2, state: t.state() })
  const refused = push()
  assert.equal(refused.length, 1)
  await follow(t, refusal(t.state(), refused))
  assert.deepEqual(push(), [])
  without(t, 'b.txt')
})
