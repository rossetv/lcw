import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { git, cli } from './helpers.mjs'
import { hunting, shippedWaves, commit, passed, fakeGh, waiting, checks } from './sweep-kit.mjs'

const CLI = fileURLToPath(new URL('../../scripts/lcw.mjs', import.meta.url))
const open = () => fakeGh({ GH_STATE: 'OPEN' })

/** A sweep merged as it goes with its waves built, reviewed and in Ship, their final checks started and no pass on record. */
async function inShip(count = 1) {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=merged')
  await t.cli('wave', 'add', ...Array(count).fill('1'))
  const wts = []
  for (let n = 1; n <= count; n++) {
    await t.start()
    wts.push(t.wt)
    commit(t.wt, `f${n}.txt`, 'fix\n')
    await t.cli('stage', 'Review', '--wave', String(n))
    await passed(t, n)
    await t.cli('stage', 'Ship', '--wave', String(n))
    await t.cli('wave', 'step', 'final checks', '--wave', String(n))
  }
  const run = async (...a) => { const r = await cli(a, { ...t.o, env: open().env }); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r }
  return { ...t, wts, run }
}

test('a wave put back is as it was before it shipped, and ships again just as it did', async () => {
  const t = await inShip()
  const before = t.state().sweep
  await t.run('wave', 'shipped', '--wave', '1', '--pr', '7')
  const shipped = t.state().sweep
  assert.equal(shipped.waves[0].unchecked, 'unfinished')
  const r = await t.run('wave', 'unship', '--wave', '1', 'recorded too soon')
  assert.match(r.out, /PR #7 is still open.*lcw wave shipped --wave 1 --pr 7/)
  assert.deepEqual(t.state().sweep, { ...before, partial: 0 })
  for (const file of ['ledger.md', 'waves/1/ledger.md']) assert.match(fs.readFileSync(`${t.dir}/${file}`, 'utf8'), /wave 1 put back: recorded too soon \(PR #7\)/)
  await t.run('wave', 'shipped', '--wave', '1', '--pr', '7')
  assert.deepEqual(t.state().sweep, shipped)
})

test('a wave put back gets its worktree again, and the wave that landed before it counts as landed last', async () => {
  const t = await inShip(3)
  for (const n of ['1', '3', '2']) await t.run('wave', 'shipped', '--wave', n)
  assert.ok(!fs.existsSync(t.wts[0]))
  await t.run('wave', 'unship', '--wave', '2', 'by mistake')
  assert.equal(t.state().sweep.lastLanded, 3)
  await t.run('wave', 'unship', '--wave', '1', 'by mistake')
  const [one] = t.state().sweep.waves
  assert.equal(git(one.worktree, 'branch', '--show-current'), 'lcw/tidy-wave-1')
  assert.equal(t.state().sweep.fixed, 1)
  await t.run('wave', 'unship', '--wave', '3', 'by mistake')
  assert.equal(t.state().sweep.lastLanded, undefined)
})

test('a shipped wave keeps its worktree until its pull request is merged, and loses it as the next one ships', async () => {
  const t = await inShip(3)
  await t.run('wave', 'shipped', '--wave', '1', '--pr', '7')
  const second = await t.run('wave', 'shipped', '--wave', '2', '--pr', '8')
  assert.match(second.out, /worktree kept: \S+wave-1, until #7 is recorded as merged/)
  assert.ok(fs.existsSync(t.wts[0]))
  t.edit((s) => { s.sweep.waves[0].merged = true })
  await t.run('wave', 'shipped', '--wave', '3', '--pr', '9')
  assert.deepEqual(t.wts.map((wt) => fs.existsSync(wt)), [false, true, true])
  assert.deepEqual(t.state().sweep.waves.map((w) => Boolean(w.worktree)), [false, true, true])
  // merged, no wave is open any more, and the clean-up at the end still has to find both
  t.edit((s) => { for (const w of s.sweep.waves) w.merged = true })
  const status = (await t.run('status')).out
  for (const [i, wt] of t.wts.entries()) assert.equal(status.includes(`  worktree: ${wt}\n`), i > 0, status)
})

test('a kept worktree that somebody removed by hand is said to be gone', async () => {
  const t = await inShip(2)
  await t.run('wave', 'shipped', '--wave', '1', '--pr', '7')
  git(t.repo, 'worktree', 'remove', '--force', t.wts[0])
  assert.match((await t.run('wave', 'shipped', '--wave', '2', '--pr', '8')).out, /worktree \S+wave-1 was already gone/)
})

test('a wave is not put back where that would undo what has landed, or where GitHub cannot say', async () => {
  const t = await shippedWaves()
  const refused = async (why, env = open().env, ...words) => {
    const before = t.state().sweep
    const r = await cli(['wave', 'unship', '--wave', '1', ...(words.length ? words : ['by mistake'])], { ...t.o, env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, why)
    assert.deepEqual(t.state().sweep, before)
  }
  await refused(/Usage: lcw wave unship --wave <n> "<why>"/, open().env, ' ')
  await refused(/merged on GitHub/, fakeGh({ GH_STATE: 'MERGED' }).env)
  await refused(/gh could not read #12: GraphQL: not mergeable/, fakeGh({ GH_FAIL: 'pr view' }).env)
  await refused(/branch lcw\/tidy-wave-1 is gone/)
  t.edit((s) => { s.sweep.waves[0].merged = true })
  await refused(/merged already/)
  t.edit((s) => { Object.assign(s.sweep.waves[0], { merged: false, status: 'running', stage: 'Ship' }) })
  await refused(/has not shipped/)
  for (const prs of ['stacked', 'end']) {
    t.edit((s) => { s.sweep.prs = prs; s.sweep.waves[0].status = 'shipped' })
    await refused(/Only a sweep merged as it goes/)
  }
})

test('merge --wait ends, merging nothing, once the wave it waits for is put back', async () => {
  const t = await shippedWaves()
  git(t.repo, 'branch', 'lcw/tidy-wave-1')
  const gh = waiting(checks('pending'), { LCW_CHECKS_MINUTE_MS: '200' })
  const p = spawn('node', [CLI, 'merge', '1', '--wait', '60'], { cwd: t.o.cwd, env: { ...process.env, ...gh.env, LCW_HOME: t.o.home, CLAUDE_CODE_SESSION_ID: t.o.session } })
  let out = ''
  p.stdout.on('data', (d) => { out += d })
  const done = new Promise((res) => p.on('close', res))
  const end = Date.now() + 30000
  while (!gh.calls().some((c) => c.startsWith('pr checks'))) {
    assert.ok(Date.now() < end, `lcw merge --wait never read the checks: ${out}`)
    await new Promise((r) => setTimeout(r, 20))
  }
  const r = await cli(['wave', 'unship', '--wave', '1', 'by mistake'], { ...t.o, env: open().env })
  assert.equal(r.code, 0, r.out)
  assert.equal(await done, 1, out)
  assert.match(out, /Wave 1 is no longer shipped.*#12.*Nothing was merged/)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1: the wait for the checks of #12 ended with no merge/)
  assert.ok(!gh.calls().some((c) => c.startsWith('pr merge')))
})
