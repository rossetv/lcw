import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, makeRepo, git, cli, readJson } from './helpers.mjs'
import { SENTENCE } from '../../scripts/lib/bypass.mjs'

const BYPASS = /BYPASS, not standard LCW/
const bypass = (why) => `false positive: ${why}. ${SENTENCE}`
const EARLY = bypass('the review ran early by hand')

/** A sweep in Hunt with wave 1 started, in Plan. */
async function planning() {
  const home = tmp('home')
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')
  const o = { home, cwd: repo, session: 's1' }
  const dir = /^folder: (.+)$/m.exec((await cli(['start', 'tidy', '--title', 'Tidy the backlog', '--shape', 'sweep'], o)).out)[1]
  const run = (...a) => cli(a, o)
  fs.writeFileSync(`${dir}/charter.md`, 'goals: fix the backlog\n')
  await run('approval')
  await run('stage', 'Hunt')
  await run('worktree')
  await run('hunt', '--fix', '1')
  await run('wave', 'add', '1')
  const ledger = () => fs.readFileSync(`${dir}/ledger.md`, 'utf8')
  const waveLedger = () => fs.readFileSync(`${dir}/waves/1/ledger.md`, 'utf8')
  const wt = /^worktree: (.+)$/m.exec((await run('wave', 'start')).out)[1]
  const state = () => readJson(`${dir}/state.json`)
  return { o, repo, dir, wt, cli: run, ledger, waveLedger, state, wave: () => state().sweep.waves[0] }
}

function commit(wt, file) {
  fs.writeFileSync(`${wt}/${file}`, 'fix\n')
  git(wt, 'add', file)
  git(wt, 'commit', '-q', '-m', `change ${file}`)
}

/** planning(), with a fix no reviewer has judged, which holds wave 1 out of Ship. */
async function unjudged() {
  const t = await planning()
  await t.cli('req', 'add', 'R1', 'the 409')
  return t
}

/** planning(), with wave 1 shipped as pull request #5, and a gh that shows each pull request in the state GH_STATE names, or fails with none. */
async function shipped() {
  const t = await planning()
  commit(t.wt, 'b.txt')
  await t.cli('stage', 'Ship')
  await t.cli('wave', 'step', 'final checks')
  await t.cli('wave', 'step', 'merging')
  assert.equal((await t.cli('wave', 'shipped', '--pr', '5')).code, 0)
  const bin = tmp('bin')
  fs.writeFileSync(`${bin}/gh`, '#!/bin/sh\n[ -n "$GH_STATE" ] || exit 1\necho "{\\"state\\":\\"$GH_STATE\\"}"\n', { mode: 0o755 })
  t.gh = (state, ...a) => cli(a, { ...t.o, env: { PATH: `${bin}:${process.env.PATH}`, GH_STATE: state } })
  return t
}

test('a process refusal names --bypass, and with a reason the command goes ahead and the ledgers say so', async () => {
  const t = await unjudged()
  const refused = await t.cli('stage', 'Ship')
  assert.equal(refused.code, 1)
  assert.match(refused.out, /R1 todo: nothing unreviewed goes to GitHub.*lcw req <id> pass\|partial --wave 1.*park\|drop.*--bypass/s)
  assert.equal(t.wave().stage, 'Plan')

  const r = await t.cli('stage', 'Ship', '--bypass', EARLY)
  assert.equal(r.code, 0, r.out)
  assert.equal(t.wave().stage, 'Ship')
  const line = /BYPASS, not standard LCW, in wave 1, Plan: lcw stage Ship; reason: false positive: the review ran early by hand; went past: Wave 1 cannot enter Ship with R1 todo/
  assert.match(r.out, line)
  assert.match(t.ledger(), line)
  assert.match(t.waveLedger(), line)
})

test('a bypass missing its parts gets the same refusal again and changes nothing', async () => {
  const t = await unjudged()
  const plain = await t.cli('stage', 'Ship')
  for (const flag of [['--bypass', ''], ['--bypass=  '], ['--bypass', 'the review ran early by hand'], ['--bypass', `false positive: ${SENTENCE}`]]) {
    const r = await t.cli('stage', 'Ship', ...flag)
    assert.equal(r.code, 1)
    assert.equal(r.out, plain.out, flag.join(' '))
  }
  assert.equal(t.wave().stage, 'Plan')
  assert.doesNotMatch(t.ledger(), BYPASS)
})

test('a --bypass that meets no refusal says it was not needed and writes no bypass', async () => {
  const t = await planning()
  await t.cli('stage', 'Ship')
  await t.cli('task', 'add', 'T1', 'fix it')
  await t.cli('task', 'T1', 'running')
  const r = await t.cli('wave', 'step', 'final checks', '--bypass', bypass('the worker only writes its report'))
  assert.equal(r.code, 0, r.out)
  assert.equal(t.wave().step, 'final checks')
  assert.match(r.out, /--bypass was not needed/)
  assert.doesNotMatch(t.ledger(), BYPASS)
  assert.equal(t.state().bypasses, undefined)
  // a refusal that names the flag is silent about it once its reason is used
  await t.cli('stage', 'Plan')
  await t.cli('req', 'add', 'R1', 'the 409')
  const used = await t.cli('stage', 'Ship', '--bypass', EARLY)
  assert.equal(used.code, 0, used.out)
  assert.doesNotMatch(used.out, /not needed/)
  assert.equal(t.state().bypasses, 1)
})

test('refusals that are hard, or that come first, never give way to --bypass, name it, or write a bypass', async () => {
  const hard = [
    {
      name: 'a hard refusal comes before a process one',
      setup: async (t) => { commit(t.wt, 'b.txt'); await t.cli('req', 'add', 'R2', 'the 409') },
      calls: [['wave', 'shipped'], ['wave', 'shipped', '--bypass', 'want it anyway']],
      reason: /cannot ship with R2 todo/,
      after: (t) => assert.equal(t.wave().status, 'running'),
    },
    {
      name: 'what LCW keeps hard',
      setup: async (t) => {
        await t.cli('task', 'add', 'T1', 'fix it')
        await t.cli('task', 'T1', 'running')
        await t.cli('req', 'add', 'R1', 'the 409')
        await t.cli('req', 'R1', 'park')
      },
      calls: [
        ['set', 'markPercent=95'], // the usage mark moves only on the person's words
        ['merge', '1'], // the charter chose no merging as it goes
      ].map((c) => [...c, '--bypass', 'want it anyway']),
      after: (t) => {
        assert.equal(t.state().sweep.parked, 1)
        assert.equal(t.wave().status, 'running')
      },
    },
    {
      name: "a shipped wave's lists, whose fixes the sweep has counted",
      shipped: true,
      calls: [['task', 'add', 'T9', 'late'], ['req', 'add', 'R9', 'late']].map((c) => [...c, '--wave', '1', '--bypass', 'want it anyway']),
    },
  ]
  for (const { name, setup, shipped: ship, calls, reason, after } of hard) {
    const t = ship ? await shipped() : await planning()
    await setup?.(t)
    for (const c of calls) {
      const r = await t.cli(...c)
      assert.equal(r.code, 1, `${name}: ${c.join(' ')}`)
      if (reason) assert.match(r.out, reason, name)
      assert.doesNotMatch(r.out, /--bypass/, `${name}: ${c.join(' ')}`)
    }
    assert.doesNotMatch(t.ledger(), BYPASS, name)
    after?.(t)
  }
})

test('another pull request number is taken, saying what GitHub showed of the one it replaces, which the ledger keeps', async () => {
  const t = await shipped()
  const open = await t.gh('OPEN', 'wave', 'pr', '1', '6')
  assert.equal(open.code, 0, open.out)
  assert.match(open.out, /went ahead: Wave 1's pull request #5 is still open on GitHub/)
  const unread = await t.gh('', 'wave', 'pr', '1', '7')
  assert.match(unread.out, /#6 may still be open, since GitHub could not be read/)
  assert.match(t.ledger(), /in place of #5, which GitHub shows open/)
  assert.match(t.ledger(), /in place of #6, whose state could not be read from GitHub/)
  assert.doesNotMatch(t.ledger(), /in place of #\d+, which GitHub closed unmerged/)
  assert.equal(t.wave().pr, 7)
})

test('a wave marked shipped from Build with no final checks goes ahead, says so, and leaves a sweep that carries on', async () => {
  const t = await planning()
  commit(t.wt, 'b.txt')
  await t.cli('stage', 'Build')
  const r = await t.cli('wave', 'shipped')
  assert.equal(r.code, 0, r.out)
  assert.deepEqual([t.wave().status, t.wave().stage, t.wave().unchecked], ['shipped', 'Build', 'none'])
  for (const said of [/ships in Ship; wave 1 is in Build/, /no final checks are on record for wave 1\. Nothing else tests this code/, /has had no review round/]) {
    assert.match(r.out, said)
    assert.match(t.ledger(), said)
  }
  assert.doesNotMatch(t.ledger(), BYPASS)
  assert.match((await t.cli('status')).out, /^ {2}1 \[shipped\].* {2}no final checks$/m)
  await t.cli('wave', 'add', '1')
  const next = await t.cli('wave', 'start')
  assert.equal(next.code, 0, next.out)
  assert.equal((await t.cli('wave', 'files')).code, 0)
  assert.equal((await t.cli('wave', 'take')).code, 0)
  assert.match(fs.readFileSync(`${/^worktree: (.+)$/m.exec(next.out)[1]}/b.txt`, 'utf8'), /fix/, 'the next wave holds the shipped work')
})

test('final checks run after a wave was marked shipped are still recorded, and only their pass takes "no final checks" away', async () => {
  const t = await planning()
  commit(t.wt, 'b.txt')
  await t.cli('stage', 'Ship')
  await t.cli('wave', 'shipped')
  const unrun = await t.cli('wave', 'step', 'merging', '--wave', '1')
  assert.equal(unrun.code, 0, unrun.out)
  assert.match(unrun.out, /no final checks are on record for wave 1/)
  assert.equal(t.wave().unchecked, 'none')
  assert.equal((await t.cli('wave', 'step', 'final checks', '--wave', '1')).code, 0)
  assert.equal(t.wave().unchecked, 'unfinished')
  assert.doesNotMatch((await t.cli('status')).out, /final checks on:/)
  const passed = await t.cli('wave', 'step', 'merging', '--wave', '1')
  assert.equal(passed.code, 0, passed.out)
  assert.deepEqual([t.wave().unchecked, t.wave().step, t.wave().status, t.wave().stage], [undefined, 'merging', 'shipped', 'Ship'])
  assert.doesNotMatch((await t.cli('status')).out, /^ {2}1 \[shipped\].*no final checks/m)
})

test('a pull request GitHub shows merged is not replaced, even with --bypass', async () => {
  const t = await shipped()
  const r = await t.gh('MERGED', 'wave', 'pr', '1', '6', '--bypass', 'the old one is stale')
  assert.equal(r.code, 1, r.out)
  assert.doesNotMatch(r.out, /--bypass/)
  assert.doesNotMatch(t.ledger(), BYPASS)
  assert.equal(t.wave().pr, 5)
})

test('status counts the bypasses in the ledger', async () => {
  const t = await unjudged()
  await t.cli('ledger', 'the person asked what BYPASS, not standard LCW: means')
  assert.doesNotMatch((await t.cli('status')).out, /bypasses:/, 'a note that quotes one is not a bypass')
  await t.cli('stage', 'Ship', '--bypass', EARLY)
  assert.match((await t.cli('status')).out, /^bypasses: 1$/m)
})
