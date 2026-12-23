import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, makeRepo, git, cli, readJson } from './helpers.mjs'

const BYPASS = /BYPASS, not standard LCW: /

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
  const t = await planning()
  const refused = await t.cli('wave', 'round')
  assert.equal(refused.code, 1)
  assert.match(refused.out, /--bypass/)
  assert.equal(t.wave().round, 0)

  const r = await t.cli('wave', 'round', '--bypass', 'the review ran early by hand')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.wave().round, 1)
  const line = /BYPASS, not standard LCW: the review ran early by hand; went past: .*wave 1.*Plan.*review round.*Review/i
  assert.match(r.out, line)
  assert.match(t.ledger(), line)
  assert.match(t.waveLedger(), line)
})

test('an empty bypass reason is refused and changes nothing', async () => {
  const t = await planning()
  for (const flag of [['--bypass', ''], ['--bypass=  ']]) {
    const r = await t.cli('wave', 'round', ...flag)
    assert.equal(r.code, 1)
    assert.match(r.out, /--bypass needs the reason/)
  }
  assert.equal(t.wave().round, 0)
  assert.doesNotMatch(t.ledger(), BYPASS)
})

test('a command that goes past a process refusal and then cannot work writes no bypass', async () => {
  const t = await planning()
  fs.writeFileSync(`${t.dir}/charter.md`, '')
  assert.match((await t.cli('stage', 'Hunt')).out, /charter\.md is empty.*--bypass/s)
  // a folder that is not the hunt's sits where the next round's worktree goes
  fs.mkdirSync(`${t.repo}/.claude/worktrees/tidy-latest`, { recursive: true })
  fs.writeFileSync(`${t.repo}/.claude/worktrees/tidy-latest/notes.txt`, 'mine\n')
  const r = await t.cli('stage', 'Hunt', '--bypass', 'testing')
  assert.equal(r.code, 1)
  assert.match(r.out, /not the hunt's/)
  assert.doesNotMatch(t.ledger(), BYPASS)
})

test('a --bypass that meets no refusal says it was not needed and writes no bypass', async () => {
  const t = await planning()
  await t.cli('stage', 'Ship')
  await t.cli('task', 'add', 'T1', 'fix it')
  await t.cli('task', 'T1', 'running')
  const r = await t.cli('wave', 'step', 'final checks', '--bypass', 'the worker only writes its report')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.wave().step, 'final checks')
  assert.match(r.out, /--bypass was not needed/)
  assert.doesNotMatch(t.ledger(), BYPASS)
  assert.equal(t.state().bypasses, undefined)
  // a refusal that names the flag is silent about it once its reason is used
  await t.cli('stage', 'Plan')
  const used = await t.cli('wave', 'round', '--bypass', 'the review ran early by hand')
  assert.equal(used.code, 0, used.out)
  assert.doesNotMatch(used.out, /not needed/)
  // and of two reasons where one refusal is met, the spare one is said
  await t.cli('stage', 'Plan')
  const spare = await t.cli('wave', 'round', '--bypass', 'a second early round', '--bypass', 'in case')
  assert.equal(spare.code, 0, spare.out)
  assert.match(spare.out, /1 of its 2 reasons/)
  assert.equal(t.state().bypasses, 2)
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

test('a pull request recorded past the closed-unmerged rule says what GitHub showed of the one it replaces', async () => {
  const t = await shipped()
  assert.match((await t.gh('OPEN', 'wave', 'pr', '1', '6')).out, /--bypass/)
  const open = await t.gh('OPEN', 'wave', 'pr', '1', '6', '--bypass', 'the old one is stale')
  assert.equal(open.code, 0, open.out)
  assert.match(open.out, /in place of #5, which GitHub shows open/)
  const unread = await t.gh('', 'wave', 'pr', '1', '7', '--bypass', 'gh is offline')
  assert.match(unread.out, /in place of #6, whose state could not be read from GitHub/)
  assert.doesNotMatch(t.ledger(), /in place of #\d+, which GitHub closed unmerged/)
  assert.equal(t.wave().pr, 7)
})

test('a wave shipped past its stage and final checks is bypassed once per refusal and leaves a sweep that carries on', async () => {
  const t = await planning()
  commit(t.wt, 'b.txt')
  await t.cli('stage', 'Build')
  // one reason goes past one refusal: the second refusal stands, and nothing is changed or written
  const one = await t.cli('wave', 'shipped', '--bypass', 'checked by hand')
  assert.equal(one.code, 1, one.out)
  assert.match(one.out, /another --bypass/)
  assert.equal(t.wave().status, 'running')
  assert.doesNotMatch(t.ledger(), BYPASS)
  const r = await t.cli('wave', 'shipped', '--bypass', 'the person asked for it as it stands', '--bypass', 'checked by hand')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.wave().status, 'shipped')
  const lines = t.ledger().split('\n').filter((l) => BYPASS.test(l))
  assert.equal(lines.length, 2, lines.join('\n'))
  assert.match(lines[0], /the person asked for it as it stands; went past: /, 'each refusal carries its own reason, in the order met')
  assert.match(lines[1], /checked by hand; went past: /)
  assert.doesNotMatch(t.ledger(), /moved from null/)
  assert.match((await t.cli('status')).out, /^bypasses: 2$/m)
  assert.equal(t.state().bypasses, 2, 'the state keeps the count, for the card')
  await t.cli('wave', 'add', '1')
  const next = await t.cli('wave', 'start')
  assert.equal(next.code, 0, next.out)
  assert.equal((await t.cli('wave', 'files')).code, 0)
  assert.equal((await t.cli('wave', 'take')).code, 0)
  assert.match(fs.readFileSync(`${/^worktree: (.+)$/m.exec(next.out)[1]}/b.txt`, 'utf8'), /fix/, 'the next wave holds the shipped work')
})

test('a wave in Ship with no final checks on record ships past that on one reason', async () => {
  const t = await planning()
  commit(t.wt, 'b.txt')
  await t.cli('stage', 'Ship')
  const r = await t.cli('wave', 'shipped', '--bypass', 'checked by hand')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.wave().status, 'shipped')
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
  const t = await planning()
  await t.cli('ledger', 'the person asked what BYPASS, not standard LCW: means')
  assert.doesNotMatch((await t.cli('status')).out, /bypasses:/, 'a note that quotes one is not a bypass')
  await t.cli('wave', 'round', '--bypass', 'the review ran early by hand')
  assert.match((await t.cli('status')).out, /^bypasses: 1$/m)
})
