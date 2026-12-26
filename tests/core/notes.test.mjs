// When a command or a launch tells a session about the other runs in its repository and about the machine's load.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { tmp, makeRepo, git, cli, begin, readJson, fakeClaude, GATE_HOOK } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'
import { hunting, commit, fakeGh, shippedWaves, passed } from './sweep-kit.mjs'
import { sessionFile } from '../../lib/key.mjs'

// a config folder with no session records, so no real session is named
process.env.CLAUDE_CONFIG_DIR = tmp('claude')

const other = fakeClaude()
test.after(() => other.kill())

const BUSY = { LCW_LOAD: String(os.cpus().length * 10) }
const PLANNING = /Also at work in this repository: another session: "Tidy the cache", [\s\S]*run that started first builds it/
const AT_START = /Also at work in this repository: another session: "Tidy the cache", started before yours, \w+, waiting on the person, [\s\S]*again at planning/
const LANDED = /Also at work in this repository: another session: "Tidy the cache", [\s\S]*tell that session now/
const PEERS = /Also at work/

/** Another open session, with its own run in the same repository. */
async function neighbour({ home, repo }) {
  await cli(['start', 'cache', '--title', 'Tidy the cache'], { home, cwd: repo, session: 'other' })
  const file = sessionFile(home, 'other')
  fs.writeFileSync(file, JSON.stringify({ ...readJson(file), claudePid: other.pid }))
}

const context = (r) => JSON.parse(r.out).hookSpecificOutput.additionalContext
const launch = ({ home, repo }, tool_input, { env = BUSY, session = 's1' } = {}) =>
  hookIn(GATE_HOOK, { home, cwd: repo, env, input: JSON.stringify({ session_id: session, cwd: repo, tool_input }) })

test('a launch by a session with no run is told of a busy machine, and of a quiet one nothing', async () => {
  const t = { home: tmp('home'), repo: makeRepo() }
  const busy = await launch(t, { subagent_type: 'general-purpose', prompt: 'x' })
  assert.equal(busy.code, 0, busy.err)
  assert.match(context(busy), /^LCW: machine busy: load/)
  assert.match(fs.readFileSync(`${t.home}/load.log`, 'utf8'), /shown=1/)
  assert.equal((await launch(t, { subagent_type: 'general-purpose', prompt: 'x' }, { env: {} })).out, '')
})

test('a launch with several things to say says them in one JSON object', async () => {
  const t = await begin()
  const bypass = context(await launch(t, { subagent_type: 'Explore', prompt: '--bypass "no LCW agent can"' }))
  assert.match(bypass, /BYPASS, not standard LCW: no LCW agent can[\s\S]*\nLCW: machine busy/)
  const model = context(await launch(t, { subagent_type: 'lcw:worker', model: 'fable', effort: 'high' }))
  assert.match(model, /Fable never implements[\s\S]*\nLCW: machine busy/)
})

// finishing needs a Build in Ship, which these tests are not about
const inShip = (dir) => fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ ...JSON.parse(fs.readFileSync(`${dir}/state.json`, 'utf8')), stage: 'Ship' }))

test('start, stage Plan and a landed pull request list the other runs, each at its moment, and a pull request only once', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  await neighbour({ home, repo })
  const o = { home, cwd: repo, session: 's1' }
  const lcw = async (...a) => (await cli(a, o)).out

  const started = await lcw('start', 'mine', '--title', 'Mine')
  assert.match(started, AT_START)
  await lcw('stage', 'Spec')
  assert.match(await lcw('stage', 'Plan'), PLANNING)
  assert.doesNotMatch(await lcw('stage', 'Build'), PEERS)
  assert.match(await lcw('set', 'pr=https://github.com/acme/widgets/pull/7'), LANDED)
  assert.doesNotMatch(await lcw('set', 'pr=https://github.com/acme/widgets/pull/7'), PEERS)
  inShip(/^folder: (.+)$/m.exec(started)[1])
  assert.doesNotMatch(await lcw('finish', '--pr', 'https://github.com/acme/widgets/pull/7'), PEERS)
})

test('finish --pr lists the other runs where the pull request was not recorded before, and set keeps it as finish does', async () => {
  const t = await begin()
  await neighbour(t)
  git(t.repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')
  await t.cli('set', 'pr=7')
  assert.deepEqual(t.state().pr, { number: 7, url: 'https://github.com/acme/widgets/pull/7' })
  inShip(t.dir)
  assert.match((await t.cli('finish', '--pr', '8')).out, LANDED)
})

test('a lone run is listed nothing', async () => {
  const t = await begin()
  await t.cli('stage', 'Spec')
  assert.doesNotMatch((await t.cli('stage', 'Plan')).out, PEERS)
  assert.doesNotMatch((await t.cli('set', 'pr=https://github.com/acme/widgets/pull/7')).out, PEERS)
})

test('a wave lists the other runs as it starts, is planned, ships and gets its pull request, not when it ships without one', async () => {
  const t = await hunting()
  await neighbour(t)
  await t.cli('wave', 'add', '1')
  assert.match((await t.start()).out, PLANNING)
  assert.match((await t.cli('stage', 'Plan')).out, PLANNING)
  commit(t.wt, 'b.txt', 'one\n')
  await t.cli('stage', 'Review')
  await passed(t, 1)
  await t.cli('stage', 'Ship')
  const shipped = await t.cli('wave', 'shipped')
  assert.equal(shipped.code, 0, shipped.out)
  assert.doesNotMatch(shipped.out, PEERS)
  assert.match((await t.cli('wave', 'pr', '1', '12')).out, LANDED)
})

test('a merge lists the other runs, whether it merged or recorded GitHub\'s, and not when nothing merged', async () => {
  const t = await shippedWaves()
  await neighbour(t)
  const refused = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_FAIL: 'pr merge' }).env })
  assert.equal(refused.code, 1)
  assert.doesNotMatch(refused.out, PEERS)
  assert.match((await cli(['merge', '1'], { ...t.o, env: fakeGh().env })).out, LANDED)
  t.edit((s) => Object.assign(s.sweep.waves[1], { status: 'running', stage: 'Ship' }))
  const recorded = await cli(['merge', '2'], { ...t.o, env: fakeGh({ GH_STATE: 'MERGED', GH_HEAD: '' }).env })
  assert.equal(recorded.code, 0, recorded.out)
  assert.match(recorded.out, LANDED)
})

test('a wave shipped with its pull request lists the other runs', async () => {
  const t = await hunting()
  await neighbour(t)
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'b.txt', 'one\n')
  await t.cli('stage', 'Review')
  await passed(t, 1)
  await t.cli('stage', 'Ship')
  assert.match((await t.ship('--pr', '12')).out, LANDED)
})

test('a sweep stopped with its pull request, and a build finished on a branch, list the other runs', async () => {
  const s = await hunting()
  await neighbour(s)
  assert.match((await s.cli('stop', '--pr', '9')).out, LANDED)
  const b = await begin()
  await neighbour(b)
  inShip(b.dir)
  assert.match((await b.cli('finish', '--branch', 'lcw/demo')).out, LANDED)
})

test('the recorded pull request shows in status and the ledger, and pr=null clears it as pr= does', async () => {
  const t = await begin()
  const url = 'https://github.com/acme/widgets/pull/7'
  await t.cli('set', `pr=${url}`)
  assert.ok((await t.cli('status')).out.includes(`\npull request: ${url}\n`))
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /pull request recorded: \S+pull\/7/)
  for (const clear of ['pr=null', 'pr=']) {
    await t.cli('set', `pr=${url}`)
    await t.cli('set', clear)
    assert.equal(t.state().pr, null, clear)
    assert.doesNotMatch((await t.cli('status')).out, /^pull request:/m)
  }
})

test('status tells a session with no run of a busy machine, after its own message and with its own exit code', async () => {
  const o = { home: tmp('home'), cwd: makeRepo(), session: 's1' }
  const busy = await cli(['status'], { ...o, env: BUSY })
  assert.equal(busy.code, 1)
  assert.match(busy.out, /^No LCW run for this session[^\n]*\nmachine busy: load/)
  assert.doesNotMatch((await cli(['status'], o)).out, /machine busy/)
  assert.doesNotMatch((await cli(['task', 'add', 'T1', 'x'], { ...o, env: BUSY })).out, /machine busy/)
})
