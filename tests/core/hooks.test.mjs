import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import { hookIn } from './hook-inproc.mjs'
import { tmp, makeRepo, run, cli, begin, readJson, fakeClaude, installedConfig, git, START_HOOK, AGENT_START_HOOK, GATE_HOOK, LIMIT_HOOK, ACTIVITY_HOOK } from './helpers.mjs'
import * as gate from '../../scripts/lib/gate.mjs'
import { cases } from './mark-cases.mjs'
import { next as nextActivity } from '../../lib/activity.mjs'
import { processStamp } from '../../scripts/lib/share.mjs'
import { runsDir, repoKey } from '../../lib/key.mjs'
import { mainCheckout } from '../../scripts/lib/store.mjs'

process.env.TZ = 'Europe/Dublin'
process.env.LCW_AUTH_STATUS_JSON = 'fail' // the sign-in is stubbed: no test runs the real `claude auth status`
for (const key of ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN']) delete process.env[key]

const gateOpts = (t, input) => ({ home: t.home, cwd: t.repo, input: JSON.stringify(input) })
const gateHook = (t, input) => hookIn(GATE_HOOK, gateOpts(t, input))
const future = () => new Date(Date.now() + 86400000).toISOString()
const past = () => new Date(Date.now() - 1000).toISOString()
const weekAt = (home, pct) => fs.writeFileSync(`${home}/usage.json`, JSON.stringify({ at: 1, sevenDay: { percentUsed: pct, resetsAt: future() } }))

test('gate hook allows with no run and on broken input', () => {
  const home = tmp('home')
  const repo = makeRepo()
  for (const input of [JSON.stringify({ session_id: 'x', cwd: repo }), 'not json', '']) {
    const r = run(GATE_HOOK, [], { home, cwd: repo, input })
    assert.equal(r.code, 0)
    assert.equal(r.err, '')
  }
})

test('gate hook allows a run below its mark', async () => {
  const t = await begin()
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 0)
})

test('gate hook refuses at the mark and allows after the reset time', async () => {
  const t = await begin()
  const usage = (resetsAt) => fs.writeFileSync(`${t.home}/usage.json`, JSON.stringify({ at: 1, sevenDay: { percentUsed: 80, resetsAt } }))
  usage(future())
  await t.cli('usage')
  const refused = run(GATE_HOOK, [], gateOpts(t, { session_id: 's1', cwd: t.repo }))
  assert.equal(refused.code, 2)
  assert.match(refused.err, /usage mark/)
  assert.match(refused.err, /pause mark/)

  usage(past())
  const gate = JSON.parse(fs.readFileSync(`${t.dir}/gate`, 'utf8'))
  fs.writeFileSync(`${t.dir}/gate`, JSON.stringify({ ...gate, resetsAt: past() }))
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 0)
})

test('gate hook keeps refusing when the usage reading is gone but the gate still stands', async () => {
  const t = await begin()
  fs.writeFileSync(`${t.home}/usage.json`, JSON.stringify({ at: 1, sevenDay: { percentUsed: 80, resetsAt: future() } }))
  await t.cli('usage')
  fs.rmSync(`${t.home}/usage.json`)
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 2)
})

test('a process started by a test is given a throwaway home, never the real one', () => {
  assert.ok(process.env.HOME.startsWith(fs.realpathSync(os.tmpdir())), process.env.HOME)
})

test("a session that is not on the run is held to its own mark, not the run's", async () => {
  const t = await begin()
  weekAt(t.home, 80)
  await t.cli('usage')
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 2, 'the run is at its mark of 75')
  await cli(['mark', '95'], { home: t.home, cwd: t.repo, session: 'other' })
  assert.equal((await gateHook(t, { session_id: 'other', cwd: t.repo })).code, 0, 'its own mark lets the other session go on')
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 2, 'and does not lift the run')
})

test('gate hook refuses a run over its mark that has no gate file, and allows it once the mark is raised over the usage', async () => {
  const t = await begin()
  weekAt(t.home, 90) // another session read the week past the mark; this one has written no gate yet
  const refused = (await gateHook(t, { session_id: 's1', cwd: t.repo }))
  assert.equal(refused.code, 2)
  assert.match(refused.err, /this run is at its usage mark.*pause mark/)
  await t.cli('usage')
  await t.cli('pause', 'mark')
  await t.cli('resume')
  assert.equal(fs.existsSync(`${t.dir}/gate`), false, 'resume removes the gate')
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 2, 'resumed while still over the mark')
  await t.cli('mark', '95')
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 0)
})

test('gate hook refuses a run the user paused while over its mark', async () => {
  const t = await begin()
  weekAt(t.home, 90)
  await t.cli('pause', 'human')
  await t.cli('usage')
  assert.equal(fs.existsSync(`${t.dir}/gate`), false)
  const refused = (await gateHook(t, { session_id: 's1', cwd: t.repo }))
  assert.equal(refused.code, 2)
  assert.match(refused.err, /this run is at its usage mark/)
  assert.ok(!/pause mark/.test(refused.err), 'the user\'s pause is not turned into a pause at the mark')
})

test('gate hook allows a run whose percent gate has expired once the new week is under the mark', async () => {
  const t = await begin()
  fs.writeFileSync(`${t.dir}/gate`, JSON.stringify({ reason: 'mark', markPercent: 75, usedPercent: 80, resetsAt: past(), at: 1 }))
  weekAt(t.home, 10)
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 0)
  weekAt(t.home, 90)
  assert.equal((await gateHook(t, { session_id: 's1', cwd: t.repo })).code, 2, 'a new week already over the mark')
})

test('session-start hook without a run prints the rule and the command', () => {
  const home = tmp('home')
  const repo = makeRepo()
  const r = run(START_HOOK, [], { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }), env: { CLAUDE_CONFIG_DIR: installedConfig() } })
  assert.equal(r.code, 0)
  assert.match(r.out, /lcw:lcw skill/)
  assert.match(r.out, /large change[^\n]*open goal[^\n]*load the lcw:lcw skill/, 'an open goal loads the skill as a large change does')
  assert.match(r.out, /Nothing is changed without the user's go-ahead/)
  assert.match(r.out, /answer it and change nothing/)
  assert.match(r.out, /Number questions across the whole conversation, a repeat by its old number/)
  assert.ok(!/just make it/.test(r.out))
  assert.match(r.out, /scripts\/lcw\.mjs/)
  assert.ok(!/Unfinished/.test(r.out))
  assert.ok(!/past LCW runs/.test(r.out))
  const words = r.out.trim().split(/\s+/).length
  assert.ok(words <= 1326, `${words} words: every session of every repository reads them`)
  assert.ok(!/one-time setup/.test(r.out))
  assert.match(r.out, /"set up LCW"[^\n]*setup\.mjs install/)
  assert.ok(!/notices\.json/.test(r.out), 'the person\'s standing choices are not deleted')
  assert.ok(fs.existsSync(`${fs.readFileSync(`${home}/plugin-root`, 'utf8').trim()}/scripts/lcw.mjs`))
})

test('every session start, and one whose input cannot be read, names the skills for what people see and says the other sessions are colleagues, ahead of the command line', async () => {
  const repo = makeRepo()
  const config = installedConfig()
  const payloads = ['startup', 'resume', 'clear', 'compact'].map((source) => JSON.stringify({ session_id: 'a', cwd: repo, source }))
  for (const input of [...payloads, 'garbage']) {
    const { out } = await hookIn(START_HOOK, { home: tmp('home'), cwd: repo, input, env: { CLAUDE_CONFIG_DIR: config, LCW_AUTH_STATUS_JSON: 'fail' } })
    assert.match(out, /however small, in a run or not[\s\S]*lcw:docs before[^\n]*lcw:visuals before[^\n]*lcw:pull-request before/, input)
    assert.match(out, /which pages and pictures it makes false, another repository's too/, input)
    assert.match(out, /not done while a page or picture still shows the old way[^\n]*every name it added, removed or renamed[^\n]*say which changed or what you searched/, input)
    const at = out.indexOf('treat them as colleagues')
    const command = out.indexOf('LCW command line:')
    assert.ok(at > 0 && (command < 0 || at < command), input)
    assert.match(out, /never by itself the user's yes/, input)
    assert.match(out, /typed or pressed[\s\S]*lcw whip words <session>[\s\S]*do not ask again/, input)
    assert.match(out, /An agent of yours writes only to a name you give it/, input)
    assert.match(out, /"Colleagues" in the lcw:lcw skill/, input)
    assert.match(out, /human name[\s\S]*call others by theirs, to the user too/, input)
    // a session carrying on after a compaction has said its name
    if (input.includes('"compact"')) assert.doesNotMatch(out, /say yours|"Luke here"/, input)
    else assert.match(out, /say yours once \("Luke here"\) and call others by theirs/, input)
    assert.match(out, /how sure you are[\s\S]*never a private label/, input)
    assert.doesNotMatch(out, /One message|Answer one only|do not write to other sessions/, input)
  }
})

test('session-start hook says whether the repository is public and never to volunteer personal information', () => {
  const repo = makeRepo()
  const start = (env) => run(START_HOOK, [], { home: tmp('home'), cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }), env: { CLAUDE_CONFIG_DIR: installedConfig(), ...env } }).out
  const pub = start({ LCW_REPO_VISIBILITY: 'PUBLIC rossetv/lcw' })
  assert.match(pub, /This repository \(rossetv\/lcw\) is public on GitHub/)
  assert.match(pub, /Never volunteer personal information/)
  assert.match(pub, /any repository only where the work needs it[^\n]*public one never gets the real value/)
  assert.match(pub, /Secrets are never written or published/)
  const priv = start({ LCW_REPO_VISIBILITY: 'PRIVATE acme/app' })
  assert.match(priv, /This repository \(acme\/app\) is private on GitHub: treat it as one that may become public/)
  assert.match(priv, /Never volunteer personal information/)
  const unknown = start({ LCW_REPO_VISIBILITY: 'fail' })
  assert.match(unknown, /visibility is unknown: assume anything published could become public/)
})

// A stub gh that logs each run to `ran` and answers `answer` after `delay` seconds.
function stubGh(answer, delay = 0) {
  const dir = tmp('bin')
  fs.writeFileSync(`${dir}/gh`, `#!/bin/sh\necho ran >> "${dir}/ran"\nsleep ${delay}\nprintf "${answer}\\n"\n`, { mode: 0o755 })
  return { dir, ran: () => fs.existsSync(`${dir}/ran`) }
}
const seen = (home) => { try { return readJson(`${home}/visibility.json`) } catch { return {} } }
const until = async (check) => { for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 50)) }

function visibilityStart(home, gh) {
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', 'git@github.com:owner/name.git')
  return hookIn(START_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }), env: { CLAUDE_CONFIG_DIR: installedConfig(), PATH: `${gh.dir}:${process.env.PATH}` } })
}

test('session start with no stored visibility says it is unknown and looks it up in the background', async () => {
  const home = tmp('home')
  const gh = stubGh('PRIVATE')
  assert.match((await visibilityStart(home, gh)).out, /visibility is unknown/)
  await until(() => seen(home)['owner/name'])
  assert.equal(readJson(`${home}/visibility.json`)['owner/name'].visibility, 'PRIVATE')
})

test('session start uses a day-old visibility at any age and refreshes it in the background', async () => {
  const home = tmp('home')
  fs.writeFileSync(`${home}/visibility.json`, JSON.stringify({ 'owner/name': { visibility: 'PUBLIC', at: Date.now() - 2 * 86400_000 }, 'other/repo': { visibility: 'PRIVATE', at: 1 } }))
  const gh = stubGh('PRIVATE')
  assert.match((await visibilityStart(home, gh)).out, /This repository \(owner\/name\) is public on GitHub/)
  await until(() => seen(home)['owner/name']?.visibility === 'PRIVATE')
  const cache = readJson(`${home}/visibility.json`)
  assert.equal(cache['owner/name'].visibility, 'PRIVATE')
  assert.equal(cache['other/repo'].visibility, 'PRIVATE', 'other repositories keep their entries')
})

test('session start does not look up a repository whose lookup failed within the hour', async () => {
  const home = tmp('home')
  fs.writeFileSync(`${home}/visibility.json`, JSON.stringify({ 'owner/name': { failedAt: Date.now() - 600_000 } }))
  const gh = stubGh('PRIVATE')
  assert.match((await visibilityStart(home, gh)).out, /visibility is unknown/)
  await new Promise((r) => setTimeout(r, 400))
  assert.ok(!gh.ran())
})

test('a failed background lookup keeps the stored answer and notes the failure', async () => {
  const home = tmp('home')
  fs.writeFileSync(`${home}/visibility.json`, JSON.stringify({ 'owner/name': { visibility: 'PUBLIC', at: Date.now() - 2 * 86400_000 } }))
  const gh = stubGh('oops')
  await visibilityStart(home, gh)
  await until(() => seen(home)['owner/name']?.failedAt)
  const entry = readJson(`${home}/visibility.json`)['owner/name']
  assert.equal(entry.visibility, 'PUBLIC')
  assert.ok(entry.failedAt)
})

test('session start does not wait for a slow gh', async () => {
  const gh = stubGh('PRIVATE', 5)
  const t0 = Date.now()
  await visibilityStart(tmp('home'), gh)
  assert.ok(Date.now() - t0 < 3000)
})

test('a session start from a throwaway copy leaves the pointer and the status line\'s files alone, whether there are any or not', async () => {
  const repo = makeRepo()
  const env = { CLAUDE_CONFIG_DIR: installedConfig(tmp('installed')) }
  const start = (home) => hookIn(START_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }), env })
  const fresh = tmp('home')
  assert.match((await start(fresh)).out, /LCW command line: /)
  assert.ok(!fs.existsSync(`${fresh}/plugin-root`))
  const pointed = tmp('home')
  fs.writeFileSync(`${pointed}/plugin-root`, '/the/installed/plugin')
  fs.mkdirSync(`${pointed}/bin`)
  fs.writeFileSync(`${pointed}/bin/statusline.mjs`, '// an older launcher\n')
  await start(pointed)
  assert.equal(fs.readFileSync(`${pointed}/plugin-root`, 'utf8'), '/the/installed/plugin')
  assert.deepEqual(fs.readdirSync(`${pointed}/bin`), ['statusline.mjs'])
  assert.equal(fs.readFileSync(`${pointed}/bin/statusline.mjs`, 'utf8'), '// an older launcher\n')
})

test('a session start from the installed copy brings the status line\'s files up to date where LCW\'s status line was set up, and adds none elsewhere', async () => {
  const repo = makeRepo()
  const root = path.resolve(START_HOOK, '../..')
  const start = (home) => hookIn(START_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }), env: { CLAUDE_CONFIG_DIR: installedConfig() } })
  const home = tmp('home')
  fs.mkdirSync(`${home}/bin`)
  fs.writeFileSync(`${home}/bin/statusline.mjs`, '// an older launcher\n')
  await start(home)
  for (const f of fs.readdirSync(`${root}/scripts/bin`)) assert.equal(fs.readFileSync(`${home}/bin/${f}`, 'utf8'), fs.readFileSync(`${root}/scripts/bin/${f}`, 'utf8'), f)
  assert.equal(fs.readFileSync(`${home}/bin/setup-root`, 'utf8'), root + '\n')
  const none = tmp('home')
  await start(none)
  assert.ok(!fs.existsSync(`${none}/bin`), 'no status line of LCW\'s was set up there')
})

/** A copy of this plugin at dir, as Claude Code keeps one or as a checkout holds it, its player marked with the folder's name. */
function pluginCopy(dir) {
  const root = path.resolve(START_HOOK, '../..')
  for (const d of ['scripts', 'lib', '.claude-plugin', 'skills/lcw/rules.md']) fs.cpSync(`${root}/${d}`, `${dir}/${d}`, { recursive: true })
  fs.appendFileSync(`${dir}/scripts/bin/statusline.sh`, `# ${path.basename(dir)}\n`)
  return dir
}

test('a session start whose copy of LCW lacks the file of rules still says the few a session cannot do without', async () => {
  const copy = pluginCopy(tmp('no-rules'))
  fs.rmSync(`${copy}/skills/lcw/rules.md`)
  const repo = makeRepo()
  const { out, code } = await hookIn(`${copy}/scripts/hook-session-start.mjs`, { home: tmp('home'), cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }), env: { CLAUDE_CONFIG_DIR: installedConfig() } })
  assert.equal(code, 0)
  for (const rule of [/load the lcw:lcw skill/, /Nothing is changed without the user's go-ahead/, /did not write it has read the diff/, /personal information, and never write a secret/, /No AI attribution/, /treat them as colleagues/]) assert.match(out, rule)
  assert.doesNotMatch(out, /rules\.md/)
})

/**
 * A scratch Claude Code config folder with these marketplaces and install records (null: no record file), the
 * session-start hook of a copy run against it, and a home where LCW's status line was set up.
 */
function claudeWith(config, markets, plugins) {
  fs.mkdirSync(`${config}/plugins`, { recursive: true })
  fs.writeFileSync(`${config}/plugins/known_marketplaces.json`, JSON.stringify(markets))
  fs.rmSync(`${config}/plugins/installed_plugins.json`, { force: true })
  if (plugins) fs.writeFileSync(`${config}/plugins/installed_plugins.json`, JSON.stringify({ version: 2, plugins }))
  const repo = makeRepo()
  const start = (dir, home, source) => hookIn(`${dir}/scripts/hook-session-start.mjs`, { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo, ...(source ? { source } : {}) }), env: { CLAUDE_CONFIG_DIR: config, LCW_AUTH_STATUS_JSON: 'fail' } })
  const home = () => {
    const h = tmp('home')
    fs.mkdirSync(`${h}/bin`)
    fs.writeFileSync(`${h}/bin/statusline.mjs`, '// an older launcher\n')
    return h
  }
  return { start, home }
}
const pointerAndFiles = (home) => Object.fromEntries(['plugin-root', ...fs.readdirSync(`${home}/bin`).map((f) => `bin/${f}`)].map((f) => [f, fs.readFileSync(`${home}/${f}`, 'utf8')]))
/** Whether the pointer, setup-root and the player in home are the ones of the copy at dir. */
const movedTo = (home, dir) => fs.existsSync(`${home}/plugin-root`) && fs.readFileSync(`${home}/plugin-root`, 'utf8') === dir
  && fs.readFileSync(`${home}/bin/setup-root`, 'utf8') === dir + '\n'
  && fs.readFileSync(`${home}/bin/statusline.sh`, 'utf8') === fs.readFileSync(`${dir}/scripts/bin/statusline.sh`, 'utf8')
let shared = null
/**
 * Versions in Claude Code's cache, as an update leaves them, and a checkout, made once for the file: a copy's first run
 * is slow, and the tests only read them. Each test writes its own marketplace and install records into the one folder.
 */
function copies() {
  if (!shared) {
    const config = tmp('claude')
    const v = Object.fromEntries(['0.8.1', '0.8.0', '0.7.9'].map((n) => [n, pluginCopy(`${config}/plugins/cache/lcw/lcw/${n}`)]))
    shared = { config, v, checkout: pluginCopy(`${tmp('dev')}/lcw`) }
  }
  return shared
}
/** The cached versions with install records naming those given, in that order. */
function cached(recorded) {
  const { config, v } = copies()
  const records = recorded && recorded.map(([n, scope]) => ({ scope, installPath: v[n], version: n, ...(scope === 'project' ? { projectPath: '/a/project' } : {}) }))
  return { v, ...claudeWith(config, { lcw: { source: { source: 'github', repo: 'owner/lcw' } } }, records && { 'lcw@lcw': records }) }
}

test('the installed version\'s start moves the pointer and the status line\'s files; an older version still open never moves them back, at any source', async () => {
  const c = cached([['0.8.1', 'user']])
  const said = {}
  const home = c.home()
  await c.start(c.v['0.8.1'], home, 'startup')
  assert.ok(movedTo(home, c.v['0.8.1']))
  const before = pointerAndFiles(home)
  for (const source of ['compact', 'clear', 'startup', 'resume', undefined]) {
    const r = await c.start(c.v['0.8.0'], home, source)
    assert.equal(r.code, 0, r.err)
    said[source] = r.out
    assert.deepEqual(pointerAndFiles(home), before, String(source))
  }
  // a session that carries on after a compaction has said its name: that one phrase is all the source changes
  assert.match(said.startup, /say yours once/)
  for (const source of ['clear', 'startup', 'resume', undefined]) assert.equal(said[source].replace('say yours once ("Luke here") and ', ''), said.compact, 'what the hook prints depends on the source in nothing else')
})

test('with no install record a cached version that starts or resumes moves the pointer and the files, as an input with no source does; one that clears or compacts does not', async () => {
  const c = cached(null)
  for (const source of ['compact', 'clear', 'startup', 'resume', undefined]) {
    const home = c.home()
    await c.start(c.v['0.8.1'], home, 'startup')
    const before = pointerAndFiles(home)
    await c.start(c.v['0.8.0'], home, source)
    if (source === 'compact' || source === 'clear') assert.deepEqual(pointerAndFiles(home), before, source)
    else assert.ok(movedTo(home, c.v['0.8.0']), String(source))
  }
})

test('every version an install record names counts, whatever the order of the records; a cached one none names moves nothing', async () => {
  const c = cached([['0.8.0', 'project'], ['0.8.1', 'user']])
  const fresh = c.home()
  await c.start(c.v['0.8.1'], fresh, 'startup')
  assert.ok(movedTo(fresh, c.v['0.8.1']), 'the user\'s version, recorded second')
  const home = c.home()
  await c.start(c.v['0.8.0'], home, 'startup')
  assert.ok(movedTo(home, c.v['0.8.0']), 'the project\'s version, recorded first')
  await c.start(c.v['0.8.1'], home, 'resume')
  assert.ok(movedTo(home, c.v['0.8.1']), 'a resume')
  const before = pointerAndFiles(home)
  await c.start(c.v['0.7.9'], home, 'startup')
  assert.deepEqual(pointerAndFiles(home), before, 'no record names it')
})

test('a checkout a directory marketplace loads is the installed copy, listed after another marketplace offering the plugin', async () => {
  const { config, v, checkout } = copies()
  const b = claudeWith(config, { tools: { source: { source: 'github', repo: 'owner/tools' } }, lcw: { source: { source: 'directory', path: checkout } } },
    { 'lcw@tools': [{ scope: 'user', installPath: v['0.7.9'], version: '0.7.9' }] })
  const home = b.home()
  await b.start(checkout, home, 'startup')
  assert.ok(movedTo(home, checkout))
})

test('a checkout a directory marketplace loads is the installed copy, and the older cached copy its install record names is not', async () => {
  const { config, v, checkout } = copies()
  const c = claudeWith(config, { lcw: { source: { source: 'directory', path: checkout } } }, { 'lcw@lcw': [{ scope: 'user', installPath: v['0.7.9'], version: '0.7.9' }] })
  const h = c.home()
  await c.start(checkout, h, 'startup')
  assert.ok(movedTo(h, checkout))
  const before = pointerAndFiles(h)
  await c.start(v['0.7.9'], h, 'startup')
  assert.deepEqual(pointerAndFiles(h), before, 'the older copy the record names is not the one loaded')
})

test('session-start hook with an unfinished run names it and the next step', async () => {
  const t = await begin('carry')
  await t.cli('stage', 'Spec')
  await t.cli('checkpoint', 'run the blind review')
  const r = await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo }) })
  assert.match(r.out, /Unfinished LCW run: \d{8}-carry/)
  assert.match(r.out, /Stage Spec, status running/)
  assert.match(r.out, /Next step: run the blind review/)
  assert.match(r.out, /carry on/)
})

test('session-start hook says why a run is paused: a pause by the user stays until they say so, one at the mark ends when the limit resets', async () => {
  const t = await begin('hold')
  const said = async () => (await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo }) })).out
  await t.cli('pause', 'human')
  const human = await said()
  assert.match(human, /status paused \(paused by the user\)/)
  assert.match(human, /stays paused until they say carry on/)
  assert.ok(!/Load the lcw:lcw skill and carry on/.test(human), human)
  const fromElsewhere = /While the run is paused, a message from another session starts no work: record it with `lcw ledger` and leave the run paused/
  assert.match(human, fromElsewhere)
  await t.cli('resume')
  await t.cli('pause', 'mark')
  const mark = await said()
  assert.match(mark, /status paused \(paused at the usage mark\)/)
  assert.ok(!/stays paused until they say/.test(mark), mark)
  assert.match(mark, /lcw\.mjs resume/)
  assert.match(mark, /still says at the mark, the run stays paused and you end your turn/)
  assert.match(mark, fromElsewhere)
})

test('a session in a run that was compacted or cleared is told to read the rules again, not only if it lacks them', async () => {
  const t = await begin('reread')
  const said = async (source) => (await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo, source }) })).out.split('\n')[0]
  for (const source of ['compact', 'clear']) {
    const line = await said(source)
    assert.match(line, /skills\/lcw\/rules\.md again now/, source)
    assert.doesNotMatch(line, /unless this conversation/, source)
  }
  for (const source of ['startup', 'resume']) assert.match(await said(source), /skills\/lcw\/rules\.md before anything else, unless this conversation already holds it/, source)
})

test('session start finds the run of a resumed session by its transcript', async () => {
  const t = await begin('resumed')
  const input = JSON.stringify({ session_id: 'process-7', transcript_path: '/x/projects/y/s1.jsonl', cwd: t.repo })
  assert.match((await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input })).out, /Unfinished LCW run: \d{8}-resumed/)
})

test('session start says the mark the session really has, not always the default', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const said = async () => (await hookIn(START_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }) })).out
  assert.match(await said(), /: 75% of the week/)
  await cli(['mark', '90'], { home, cwd: repo, session: 'a' })
  assert.match(await said(), /: 90% of the week/)
})

/** A PRODUCT.md and a DESIGN.md at the root, and both in each of `services` subfolders. */
const standing = (repo, services = 0, names = ['PRODUCT.md', 'DESIGN.md']) => {
  for (const folder of ['', ...Array.from({ length: services }, (_, i) => `service-${i + 1}/`)]) {
    if (folder) fs.mkdirSync(`${repo}/${folder}`, { recursive: true })
    for (const name of names) fs.writeFileSync(`${repo}/${folder}${name}`, 'It stores text.\n')
  }
}
const startText = async (home, repo, session) => (await hookIn(START_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: session, cwd: repo }) })).out
const agentText = async (home, cwd, session, type) => {
  const { out } = await hookIn(AGENT_START_HOOK, { home, cwd, input: JSON.stringify({ hook_event_name: 'SubagentStart', session_id: session, cwd, agent_type: type }) })
  return JSON.parse(out).hookSpecificOutput.additionalContext
}

test('a session with no run or in one, and an agent of any type, are told of every PRODUCT.md and DESIGN.md by path', async () => {
  const t = await begin()
  standing(t.repo, 1)
  for (const [who, text] of [
    ['a session in a run', await startText(t.home, t.repo, 's1')],
    ['a session with none', await startText(tmp('home'), t.repo, 'other')],
    ['an Explore agent', await agentText(t.home, t.repo, 's1', 'Explore')],
    ['an LCW worker', await agentText(t.home, t.repo, 'other', 'lcw:worker')],
  ]) {
    assert.match(text, /This repository has PRODUCT\.md, service-1\/PRODUCT\.md, DESIGN\.md and service-1\/DESIGN\.md\./, who)
  }
})

test('with one kind of file nothing names the other, and with neither an agent is told the command rule alone', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const rule = await agentText(home, repo, 'a', 'Explore')
  assert.doesNotMatch(`${rule}\n${await startText(home, repo, 'a')}`, /PRODUCT\.md|DESIGN\.md/)
  assert.doesNotMatch(rule, /\n/)
  for (const [name, other] of [['PRODUCT.md', /DESIGN\.md/], ['DESIGN.md', /PRODUCT\.md/]]) {
    const own = makeRepo()
    standing(own, 0, [name])
    for (const text of [await startText(home, own, 'a'), await agentText(home, own, 'a', 'Explore')]) {
      assert.ok(text.includes(`This repository has ${name}.`))
      assert.doesNotMatch(text, other)
    }
  }
})

test('a run whose worktree alone has a file tells its session and its agents of it', async () => {
  const t = await begin()
  const worktree = `${t.repo}/.claude/worktrees/w`
  git(t.repo, 'worktree', 'add', '-q', worktree, '-b', 'w')
  fs.writeFileSync(`${worktree}/PRODUCT.md`, 'It stores text.\n')
  fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify({ ...t.state(), worktree }))
  for (const text of [await startText(t.home, t.repo, 's1'), await agentText(t.home, t.repo, 's1', 'lcw:worker')]) assert.match(text, /This repository has PRODUCT\.md\./)
})

test('the blind designer hears of no DESIGN.md, and of a PRODUCT.md only what binds it', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  standing(repo, 0, ['DESIGN.md'])
  assert.doesNotMatch(await agentText(home, repo, 'a', 'lcw:blind-designer'), /\n/)
  standing(repo)
  const text = await agentText(home, repo, 'a', 'lcw:blind-designer')
  assert.match(text, /PRODUCT\.md binds you too/)
  assert.doesNotMatch(text, /DESIGN/)
})

test('an agent whose input cannot be read is still told the command rule', () => {
  const r = run(AGENT_START_HOOK, [], { home: tmp('home'), input: 'not json' })
  assert.equal(r.code, 0, r.err)
  assert.match(JSON.parse(r.out).hookSpecificOutput.additionalContext, /two dollar signs together/)
})

// what a session is told of the two files, in the long form or the short
const STANDING = [
  /Read it before you plan or change anything it covers, and obey what it means|Before you plan or change anything, read PRODUCT\.md[^\n]*obey its meaning/,
  /Only their yes changes the file: their own words on how it is to change are that yes|Only their yes changes it, before the work; their words on how to change it are one/,
  /Read and follow it before you draw|follow DESIGN\.md/,
  /Where the two disagree, PRODUCT\.md wins|PRODUCT\.md over DESIGN\.md/,
  /makes a service go against its own PRODUCT\.md|in shared code a service uses too/,
  /Where a request goes against (it|DESIGN\.md), ask/,
  /no more than the work needs|changed only as needed/,
]

test('session-start hook binds by place and does not take over from the main checkout', async () => {
  const t = await begin('bindme')
  const wt = (await t.cli('worktree')).out.trim()
  const inWt = await hookIn(START_HOOK, { home: t.home, cwd: wt, input: JSON.stringify({ session_id: 'resumed', cwd: wt }) })
  assert.match(inWt.out, /Unfinished LCW run/)
  assert.ok(fs.existsSync(`${t.home}/sessions/resumed.json`))
  const inMain = await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 'newcomer', cwd: t.repo }) })
  assert.ok(!/Unfinished/.test(inMain.out))
  assert.match(inMain.out, /past LCW runs/)
  assert.ok(!fs.existsSync(`${t.home}/sessions/newcomer.json`))
})

test('a new session in the worktree of a run another open session drives neither carries it on nor takes it', async () => {
  const t = await begin('busy')
  const wt = (await t.cli('worktree')).out.trim()
  const claude = fakeClaude()
  const driver = `${t.home}/sessions/s1.json`
  fs.writeFileSync(driver, JSON.stringify({ ...readJson(driver), claudePid: claude.pid }))
  const start = (id, env) => hookIn(START_HOOK, { home: t.home, cwd: wt, input: JSON.stringify({ session_id: id, cwd: wt }), env })
  try {
    assert.ok(!/Unfinished/.test((await start('second')).out))
    assert.equal((await cli(['task', 'add', 'T1', 'x'], { home: t.home, cwd: wt, session: 'second' })).code, 1, 'nor do its lcw calls drive it')
    assert.equal(t.state().driver, 's1')
    assert.equal(fs.existsSync(`${t.home}/sessions/second.json`), false)
    // /clear: a new session id in the driver's own Claude Code process carries on
    assert.match((await start('cleared', { CLAUDE_PID: String(claude.pid) })).out, /Unfinished LCW run: \d{8}-busy/)
  } finally { claude.ref(); claude.kill() }
  await new Promise((resolve) => (claude.exitCode !== null || claude.signalCode !== null ? resolve() : claude.once('exit', resolve)))
  // once the driver's Claude Code has closed, a session in the worktree carries the run on
  assert.match((await start('later')).out, /Unfinished LCW run: \d{8}-busy/)
})

test('session start gives a command line that runs from a plugin folder with a space in its path', () => {
  const plugin = tmp('plug in')
  for (const dir of ['scripts', 'lib']) fs.cpSync(`${path.dirname(path.dirname(START_HOOK))}/${dir}`, `${plugin}/${dir}`, { recursive: true })
  const home = tmp('home')
  const repo = makeRepo()
  const out = run(`${plugin}/scripts/hook-session-start.mjs`, [], { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }) }).out
  const cli = /^LCW command line: (.+) \(add --session/m.exec(out)[1]
  assert.ok(gate.lcwOnly(`${cli} mark 80`), cli)
  const r = spawnSync('sh', ['-c', `${cli} runs`], { cwd: repo, encoding: 'utf8', env: { ...process.env, LCW_HOME: home } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(out, /"set up LCW": run node '[^']+\/scripts\/setup\.mjs' install/)
})

test('session-start hook survives bad input', () => {
  const r = run(START_HOOK, [], { home: tmp('home'), cwd: tmp('x'), input: 'garbage' })
  assert.equal(r.code, 0)
  assert.match(r.out, /lcw:lcw skill/)
})

test('session start records the id of Claude Code\'s process under both ids of a resumed payload, keeping what is there', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  fs.mkdirSync(`${home}/sessions`)
  fs.writeFileSync(`${home}/sessions/old.json`, JSON.stringify({ markPercent: 90 }))
  await hookIn(START_HOOK, { home, cwd: repo, env: { CLAUDE_PID: '4242' }, input: JSON.stringify({ session_id: 'old', transcript_path: '/x/new.jsonl', cwd: repo }) })
  for (const id of ['old', 'new']) assert.equal(readJson(`${home}/sessions/${id}.json`).claudePid, 4242)
  assert.equal(readJson(`${home}/sessions/old.json`).markPercent, 90)
})

test('session start leaves a live process id in the old session\'s file alone', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const claude = fakeClaude()
  try {
    fs.mkdirSync(`${home}/sessions`)
    fs.writeFileSync(`${home}/sessions/old.json`, JSON.stringify({ claudePid: claude.pid }))
    await hookIn(START_HOOK, { home, cwd: repo, env: { CLAUDE_PID: '4242' }, input: JSON.stringify({ session_id: 'old', transcript_path: '/x/new.jsonl', cwd: repo }) })
    assert.equal(readJson(`${home}/sessions/old.json`).claudePid, claude.pid)
    assert.equal(readJson(`${home}/sessions/new.json`).claudePid, 4242)
  } finally { claude.kill() }
})

test('session start takes over a record whose pid a new process has since been given', { skip: process.platform === 'win32' }, async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const claude = fakeClaude()
  try {
    fs.mkdirSync(`${home}/sessions`)
    fs.writeFileSync(`${home}/sessions/a.json`, JSON.stringify({ claudePid: claude.pid, claudeStart: 'an earlier one' }))
    await hookIn(START_HOOK, { home, cwd: repo, env: { CLAUDE_PID: '4242' }, input: JSON.stringify({ session_id: 'a', cwd: repo }) })
    assert.equal(readJson(`${home}/sessions/a.json`).claudePid, 4242)
  } finally { claude.kill() }
})

test('session start stamps the record with its Claude Code\'s start, and again when the pid was taken over by a new process', { skip: process.platform === 'win32' }, async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const claude = fakeClaude()
  try {
    fs.mkdirSync(`${home}/sessions`)
    const file = `${home}/sessions/a.json`
    const start = async () => {
      await hookIn(START_HOOK, { home, cwd: repo, env: { CLAUDE_PID: String(claude.pid) }, input: JSON.stringify({ session_id: 'a', cwd: repo }) })
      return readJson(file)
    }
    const stamp = processStamp(claude.pid)
    assert.ok(stamp)
    assert.equal((await start()).claudeStart, stamp)
    fs.writeFileSync(file, JSON.stringify({ claudePid: claude.pid, claudeStart: 'an earlier one', markPercent: 90 }))
    assert.deepEqual(await start().then(({ claudeStart, markPercent }) => [claudeStart, markPercent]), [stamp, 90])
    // a pid that no process has leaves no earlier stamp behind to tell the record apart by
    fs.writeFileSync(file, JSON.stringify({ claudePid: 5000100, claudeStart: 'an earlier one' }))
    await hookIn(START_HOOK, { home, cwd: repo, env: { CLAUDE_PID: '5000101' }, input: JSON.stringify({ session_id: 'a', cwd: repo }) })
    assert.deepEqual([readJson(file).claudePid, 'claudeStart' in readJson(file)], [5000101, false])
  } finally { claude.kill() }
})

test('session start tells of the Whip as a colleague whose first question is whether the work makes sense', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  fs.mkdirSync(`${home}/sessions`)
  fs.writeFileSync(`${home}/sessions/boss.json`, JSON.stringify({ claudePid: process.pid }))
  const claude = fakeClaude()
  try {
    fs.writeFileSync(`${home}/whip.json`, JSON.stringify({ session: 'boss', pid: claude.pid }))
    const { out } = await hookIn(START_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 'a', cwd: repo }) })
    assert.match(out, /"The Whip here"[\s\S]*makes sense[\s\S]*typed or pressed[\s\S]*as said to you/)
    assert.doesNotMatch(out, /only when given in this session|whatever it quotes/)
    assert.doesNotMatch(out, /in one message|may come back once/)
  } finally { claude.kill() }
})

test('session start replaces a recorded process id that now belongs to a program other than Claude Code', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const other = spawn('sleep', ['30'], { stdio: 'ignore' })
  try {
    fs.mkdirSync(`${home}/sessions`)
    fs.writeFileSync(`${home}/sessions/a.json`, JSON.stringify({ claudePid: other.pid }))
    await hookIn(START_HOOK, { home, cwd: repo, env: { CLAUDE_PID: '4242' }, input: JSON.stringify({ session_id: 'a', cwd: repo }) })
    assert.equal(readJson(`${home}/sessions/a.json`).claudePid, 4242)
  } finally { other.kill() }
})

test('a session with no run is refused new agents at its mark, and allowed once the user raises it', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  weekAt(home, 80)
  const ask = () => hookIn(GATE_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 'solo', cwd: repo }) })
  const refused = await ask()
  assert.equal(refused.code, 2)
  assert.match(refused.err, /usage mark/)
  await cli(['mark', '90'], { home, cwd: repo, session: 'solo' })
  assert.equal((await ask()).code, 0)
})

test('at its mark the hook answers a prompt and a tool call in the form Claude Code reads, and says nothing below it', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const say = (more) => {
    const r = run(LIMIT_HOOK, [], { home, cwd: repo, input: JSON.stringify({ session_id: 'solo', cwd: repo, ...more }) })
    assert.equal(r.code, 0, r.err)
    return r.out.trim() ? JSON.parse(r.out).hookSpecificOutput : null
  }
  weekAt(home, 70)
  assert.equal(say({ hook_event_name: 'PostToolUse', tool_name: 'Edit' }), null, 'below the mark it says nothing')
  weekAt(home, 80)
  const onPrompt = say({ hook_event_name: 'UserPromptSubmit' })
  assert.equal(onPrompt.hookEventName, 'UserPromptSubmit')
  assert.match(onPrompt.additionalContext, /STOP/)
  const afterCall = say({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: 'a.txt' } })
  assert.equal(afterCall.hookEventName, 'PostToolUse')
  assert.match(afterCall.additionalContext, /^STOP!/)
  await cli(['mark', '90'], { home, cwd: repo, session: 'solo' })
  assert.equal(say({ hook_event_name: 'UserPromptSubmit' }), null, 'a mark raised from its shell lifts the stop')
})

test('only a shell line that runs lcw and nothing else is spared the stop note', () => {
  for (const line of [
    'node /p/scripts/lcw.mjs pause mark',
    'node "/my plugins/lcw/scripts/lcw.mjs" status 2>&1',
    "node /p/scripts/lcw.mjs ledger 'check: kept the old name; it'\\''s what the spec says && no more'",
    'node /p/scripts/lcw.mjs task T1 done && node /p/scripts/lcw.mjs task T2 done',
    "node /p/scripts/lcw.mjs ledger 'ran `npm test`, all green'",
  ]) assert.equal(gate.lcwOnly(line), true, line)
  for (const line of [
    'grep -n mark scripts/lcw.mjs',
    'node /p/scripts/lcw.mjs task T1 running && npm test',
    'npm test; node /p/scripts/lcw.mjs task T1 done',
    'node /p/scripts/lcw.mjs status | tee /tmp/out',
    'node /p/scripts/lcw.mjs ledger "$(npm test)"',
    'node /p/scripts/lcw.mjs ledger "`npm test`"',
    '',
    undefined,
  ]) assert.equal(gate.lcwOnly(line), false, String(line))
})

test('the stop hook never blocks: on broken input it exits 0 and says nothing', () => {
  const r = run(LIMIT_HOOK, [], { home: tmp('home'), cwd: makeRepo(), input: 'not json' })
  assert.equal(r.code, 0)
  assert.equal(r.out, '')
})

test('a resumed session is known by its transcript, so the mark set from its shell is the one the hooks read', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  weekAt(home, 80)
  await cli(['mark', '90'], { home, cwd: repo, session: 'conversation-1' })
  const input = JSON.stringify({ session_id: 'process-7', transcript_path: '/x/projects/y/conversation-1.jsonl', cwd: repo, hook_event_name: 'UserPromptSubmit' })
  assert.equal((await hookIn(LIMIT_HOOK, { home, cwd: repo, input })).out, '')
  assert.equal((await hookIn(GATE_HOOK, { home, cwd: repo, input })).code, 0)
})

test('the activity record follows a turn: its failed calls, the question that waits, the stop and the failure that ends it', () => {
  let record = null
  for (const [event, state, fails] of [
    [{ hook_event_name: 'UserPromptSubmit' }, 'working', 0],
    [{ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash' }, 'working', 1],
    [{ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', is_interrupt: true }, 'working', 1], // cancelled, not failed
    [{ hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion' }, 'needs', 1],
    [{ hook_event_name: 'Notification', notification_type: 'idle_prompt' }, 'needs', 1], // closes only a turn still working
    [{ hook_event_name: 'Stop' }, 'done', 1],
    [{ hook_event_name: 'UserPromptSubmit' }, 'working', 0], // a new turn starts clean
    [{ hook_event_name: 'StopFailure', error: 'server_error' }, 'failed', 0],
  ]) {
    record = nextActivity(event, record, 1) ?? record
    assert.deepEqual([record.state, record.fails], [state, fails], JSON.stringify(event))
  }
  assert.equal(record.error, 'server_error', 'the error kind of the failed turn')
})

test('the activity hook records the turn and its failed calls for the mascot, prints nothing, and ignores a subagent', async () => {
  const home = tmp('home')
  const fire = (o) => hookIn(ACTIVITY_HOOK, { home, input: JSON.stringify({ session_id: 'a1', ...o }) })
  const record = () => JSON.parse(fs.readFileSync(`${home}/activity/a1.json`, 'utf8'))
  for (const [event, state, fails] of [
    [{ hook_event_name: 'UserPromptSubmit' }, 'working', 0],
    [{ hook_event_name: 'Stop', agent_id: 'sub-1' }, 'working', 0], // a subagent's event
    [{ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash' }, 'working', 1],
    [{ hook_event_name: 'Stop' }, 'done', 1],
    [{ hook_event_name: 'StopFailure', error: 'server_error' }, 'failed', 1],
  ]) {
    const r = await fire(event)
    assert.equal(r.code, 0)
    assert.equal(r.out + r.err, '', 'what a hook prints on a prompt goes into the conversation')
    assert.deepEqual([record().state, record().fails], [state, fails], JSON.stringify(event))
  }
  assert.equal(record().error, 'server_error', 'the error kind of the failed turn')
  assert.equal((await fire({ hook_event_name: 'SessionEnd' })).code, 0)
  assert.ok(!fs.existsSync(`${home}/activity/a1.json`), 'a session that has ended leaves no record behind')
  assert.equal(run(ACTIVITY_HOOK, [], { home, input: 'not json' }).code, 0)
})

// ---- pay-per-token billing: what Claude is told ----

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0) // 10 June 2026, 12:00 UTC
const QUARTER = Math.floor(NOW / 900000)
const writeSession = (home, id, body) => { fs.mkdirSync(`${home}/sessions`, { recursive: true }); fs.writeFileSync(`${home}/sessions/${id}.json`, JSON.stringify(body)) }
const sessionOf = (home, id) => readJson(`${home}/sessions/${id}.json`)
/** A spend record: the session spent `usd` dollars in the quarter that is `hoursAgo` hours before NOW. */
const spent = (home, id, usd, hoursAgo = 0) => {
  fs.mkdirSync(`${home}/spend`, { recursive: true })
  fs.writeFileSync(`${home}/spend/${id}.json`, JSON.stringify({ v: 1, base: 0, max: usd, q: { [QUARTER - hoursAgo * 4]: usd } }))
}
const SUB = { LCW_AUTH_STATUS_JSON: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'me@example.test' }) }
const KEY = { LCW_AUTH_STATUS_JSON: JSON.stringify({ loggedIn: true, authMethod: 'api_key', email: 'me@example.test', orgName: 'Example Org' }) }
const clock = { LCW_NOW: String(NOW) }
const startNote = async (home, repo, env, id = 'p1') => (await hookIn(START_HOOK, { home, cwd: repo, env: { ...clock, ...env }, input: JSON.stringify({ session_id: id, cwd: repo }) })).out
const limit = async (home, repo, more, id = 'p1') => {
  const r = await hookIn(LIMIT_HOOK, { home, cwd: repo, env: clock, input: JSON.stringify({ session_id: id, cwd: repo, ...more }) })
  assert.equal(r.code, 0, r.err)
  return r.out.trim() ? JSON.parse(r.out).hookSpecificOutput.additionalContext : null
}
const spawnGate = (home, repo, id = 'p1') => hookIn(GATE_HOOK, { home, cwd: repo, env: clock, input: JSON.stringify({ session_id: id, cwd: repo }) })

test('session start on a per-token sign-in states the mark in dollars, asks for the cap, and keeps nothing of the sign-in report', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const out = await startNote(home, repo, { ...KEY, CLAUDE_CONFIG_DIR: installedConfig() })
  assert.match(out, /billed per token/)
  assert.ok(out.includes('lcw spend-command sets a command for the 7-day figure; set, change or turn it off only on their explicit words, as with the mark.'), 'the spend command clause')
  assert.ok(out.includes('$3,000 (75% of the $4,000 weekly cap, assumed)'), 'the mark in dollars')
  assert.ok(out.includes('an LCW banner above the prompt asks them. When they say "Set my weekly cap for LCW."'), 'the banner asks; Claude takes the figure')
  assert.ok(out.includes('When they say "Set up my LCW spend check."'), 'and the spend check')
  assert.ok(!out.includes('% of the week'), 'the percentage line is not given')
  assert.deepEqual(sessionOf(home, 'p1'), { billing: 'payg', toldPayg: true })
  for (const file of [`${home}/sessions/p1.json`, `${home}/plugin-root`]) assert.ok(!/example/i.test(fs.readFileSync(file, 'utf8')), 'no email or organisation is kept')
  assert.ok(!/example/i.test(out), 'nor said')
})

test('session start gives every command the note names in a form lcwOnly lets through, and asks no cap question once the cap is stated', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  fs.writeFileSync(`${home}/cap.json`, JSON.stringify({ usd: 5000, at: new Date(NOW).toISOString() }))
  const out = await startNote(home, repo, KEY)
  assert.ok(!out.includes('Set my weekly cap'), 'a stated cap is not asked for again')
  assert.ok(out.includes('$3,750 (75% of the $5,000 weekly cap) unless the user raises it'))
  const commands = [...out.matchAll(/(node \S+\/lcw\.mjs (?:cap|mark) [\w%]+)/g)].map((m) => m[1])
  assert.deepEqual(commands.map((c) => c.split('lcw.mjs ')[1]), ['cap 5000', 'mark 5500usd', 'mark 80', 'mark 100'])
  for (const c of commands) assert.ok(gate.lcwOnly(c), c)
  assert.ok(!commands.some((c) => c.includes('$')), 'no dollar sign to quote')
})

test('session start names the dollar mark the session has, as a share of the cap or as dollars', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  writeSession(home, 'p1', { markPercent: 80 })
  assert.ok((await startNote(home, repo, KEY)).includes('$3,200 (80% of the $4,000 weekly cap, assumed), as the user set it'))
  writeSession(home, 'p2', { markUsd: 5500 })
  assert.ok((await startNote(home, repo, KEY, 'p2')).includes('usage mark, run or no run: $5,500, as the user set it'))
})

test('session start on a subscription, an unreadable sign-in or an unclear one says exactly what it said before, and stores no dollars', async () => {
  const repo = makeRepo()
  const same = (out, home) => out.split(home).join('<home>') // the setup line names the home
  const homeFor = async (env) => { const home = tmp('home'); return [home, same(await startNote(home, repo, env), home)] }
  const [, plain] = await homeFor({ LCW_AUTH_STATUS_JSON: 'fail' })
  assert.ok(plain.includes(': 75% of the week unless the user raises it. At the mark LCW refuses to launch agents'))
  for (const env of [SUB, { LCW_AUTH_STATUS_JSON: 'fail' }, { LCW_AUTH_STATUS_JSON: 'not json' }, { LCW_AUTH_STATUS_JSON: JSON.stringify({ authMethod: 'oauth_token' }) }]) {
    const [home, out] = await homeFor(env)
    assert.equal(out, plain, JSON.stringify(env))
    assert.ok(!/per token|weekly cap/.test(out))
    assert.ok(!fs.existsSync(`${home}/sessions/p1.json`) || sessionOf(home, 'p1').billing === 'subscription')
  }
  const [home] = await homeFor(SUB)
  assert.deepEqual(sessionOf(home, 'p1'), { billing: 'subscription' })
})

test('session start under an API key leaves a settled subscription unclear and says nothing of dollars, and a subscription sign-in takes back the dollars of a per-token session', async () => {
  const repo = makeRepo()
  const home = tmp('home')
  writeSession(home, 'p1', { billing: 'subscription' })
  fs.mkdirSync(`${home}/told`)
  fs.writeFileSync(`${home}/told/p1.json`, JSON.stringify({ payg: true }))
  const out = await startNote(home, repo, KEY)
  assert.doesNotMatch(out, /per token/)
  assert.equal(sessionOf(home, 'p1').billing, 'unclear')
  assert.ok(!fs.existsSync(`${home}/told/p1.json`), 'the mod\'s record of the note goes with it, so the note is said again')
  const other = tmp('home')
  writeSession(other, 'p1', { billing: 'payg', toldPayg: true })
  spent(other, 'p1', 40)
  await startNote(other, repo, SUB)
  assert.equal(sessionOf(other, 'p1').billing, 'subscription')
  assert.ok(!fs.existsSync(`${other}/spend/p1.json`))
})

test('a sign-in that cannot tell leaves a settled per-token session as it is', async () => {
  const repo = makeRepo()
  const home = tmp('home')
  writeSession(home, 'p1', { billing: 'payg', toldPayg: true })
  assert.match(await startNote(home, repo, { LCW_AUTH_STATUS_JSON: 'fail' }), /billed per token/)
})

test('a per-token session stops at a spend over its dollar mark, and not once the mark is raised or the old spend has dropped out', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const prompt = () => limit(home, repo, { hook_event_name: 'UserPromptSubmit' })
  writeSession(home, 'p1', { billing: 'payg', toldPayg: true })
  spent(home, 'p1', 2900)
  assert.equal(await prompt(), null, 'under the mark')
  spent(home, 'p1', 3020)
  assert.match(await prompt(), /STOP.*\$3,020.*\$3,000/s)
  writeSession(home, 'p1', { billing: 'payg', toldPayg: true, markUsd: 5500 })
  assert.equal(await prompt(), null, 'a raised dollar mark')
  writeSession(home, 'p1', { billing: 'payg', toldPayg: true })
  spent(home, 'p1', 3020, 8 * 24) // spent eight days ago: it no longer counts
  assert.equal(await prompt(), null, 'old spend drops out')
})

test('the limit hook gives a command line that runs from a plugin folder with a space in its path', async () => {
  const plugin = tmp('plug in')
  for (const dir of ['scripts', 'lib']) fs.cpSync(`${path.dirname(path.dirname(LIMIT_HOOK))}/${dir}`, `${plugin}/${dir}`, { recursive: true })
  const home = tmp('home')
  const repo = makeRepo()
  writeSession(home, 'p1', { billing: 'payg' })
  spent(home, 'p1', 100)
  const hooked = run(`${plugin}/scripts/hook-limit.mjs`, [], { home, cwd: repo, env: clock, input: JSON.stringify({ session_id: 'p1', cwd: repo, hook_event_name: 'PostToolUse', tool_name: 'Edit' }) })
  const told = JSON.parse(hooked.out).hookSpecificOutput.additionalContext
  const cli = /run (node \S.*lcw\.mjs'?) cap 5000/.exec(told)[1]
  assert.ok(gate.lcwOnly(`${cli} cap 5000`), cli)
  const r = spawnSync('sh', ['-c', `${cli} runs`], { cwd: repo, encoding: 'utf8', env: { ...process.env, LCW_HOME: home } })
  assert.equal(r.status, 0, r.stderr)
})

test('a resumed per-token session told at its start is not told again at its first prompt, whether or not the sign-in can be read', async () => {
  for (const signIn of [KEY, { LCW_AUTH_STATUS_JSON: 'fail' }]) {
    const home = tmp('home')
    const repo = makeRepo()
    writeSession(home, 'A', { sessionCanonicalId: 'A', billing: 'payg', toldPayg: true })
    writeSession(home, 'B', { sessionCanonicalId: 'A', billing: 'payg' })
    spent(home, 'A', 100)
    assert.match(await startNote(home, repo, signIn, 'B'), /billed per token/)
    const prompt = await limit(home, repo, { hook_event_name: 'UserPromptSubmit' }, 'B')
    assert.ok(!/turned out/.test(prompt ?? ''), prompt)
  }
})

test('a two-name session that settles as billed per token at its start has the note recorded under both names', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  const input = JSON.stringify({ session_id: 'i1', transcript_path: '/x/projects/y/t1.jsonl', cwd: repo })
  const out = (await hookIn(START_HOOK, { home, cwd: repo, env: { ...clock, ...KEY }, input })).out
  assert.match(out, /billed per token/)
  assert.equal(sessionOf(home, 't1').toldPayg, true)
  assert.equal(sessionOf(home, 'i1').toldPayg, true)
})

/**
 * The session files the real hooks leave for p1, resumed (on a per-token sign-in unless signIn says otherwise) from
 * transcript t1 whose row records an older Claude Code, running or ended, after then(home, repo); pids are given back
 * as the limit hook's cases name them: 111 the older process, 222 this one.
 */
async function resumed(oldRunning, t1, signIn = KEY, then = () => {}) {
  const home = tmp('home')
  const repo = makeRepo()
  const old = oldRunning ? spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' }) : { pid: 2000000000 } // no process holds that pid
  try {
    writeSession(home, 't1', { ...t1, claudePid: old.pid })
    const env = { ...clock, ...signIn, CLAUDE_PID: String(process.pid), LCW_CLAUDE_ARGS: '' }
    await hookIn(START_HOOK, { home, cwd: repo, env, input: JSON.stringify({ session_id: 'p1', transcript_path: '/x/projects/y/t1.jsonl', cwd: repo }) })
    await then(home, repo)
    const pids = { [old.pid]: 111, [process.pid]: 222 }
    return Object.fromEntries(fs.readdirSync(`${home}/sessions`).map((file) => {
      const session = readJson(`${home}/sessions/${file}`)
      delete session.claudeStart // differs from run to run
      return [path.basename(file, '.json'), session.claudePid ? { ...session, claudePid: pids[session.claudePid] ?? session.claudePid } : session]
    }))
  } finally {
    if (oldRunning) old.kill()
  }
}
const caseRows = (name) => cases.find((c) => c.name === name).sessions

test('a session resumed from a transcript leaves the rows its limit-hook case holds, whether the older Claude Code ended or still runs', async () => {
  const markRaised = async (home, repo) => {
    assert.equal((await cli(['mark', '90'], { home, cwd: repo, session: 'p1', env: { CLAUDE_PID: String(process.pid) } })).code, 0)
  }
  for (const [name, run, expected] of [
    ['per-token, the older process has ended', () => resumed(false, { billing: 'payg' }), 'a note given at a resumed start under both names, which share one anchor, leaves the marker down'],
    ['per-token, told, the older process runs', () => resumed(true, { billing: 'payg', toldPayg: true }), 'a note given under both names leaves the marker down though the transcript row records an older process'],
    ['per-token, untold, the older process runs', () => resumed(true, { billing: 'payg' }), 'a note given under the id at a resumed start leaves the marker down though the transcript row, kept by an older process, records none'],
    ['a mark raised, the older process runs', () => resumed(true, {}, { LCW_AUTH_STATUS_JSON: 'fail' }, markRaised), 'a mark raised under the id while the transcript row is kept by an older process leaves the marker down below it'],
  ]) assert.deepEqual(await run(), caseRows(expected), name)
})

test('a session that turns out to be billed per token is told once, with the commands, and a subscriber is never stopped by dollars', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  writeSession(home, 'p1', { billing: 'unclear' })
  spent(home, 'p1', 3500)
  assert.equal(await limit(home, repo, { hook_event_name: 'UserPromptSubmit' }), null, 'unclear billing shows nothing in dollars')
  writeSession(home, 'p1', { billing: 'payg' })
  const first = await limit(home, repo, { hook_event_name: 'PostToolUse', tool_name: 'Edit' })
  assert.match(first, /billed per token/)
  assert.ok(first.includes('Set my weekly cap for LCW.'))
  assert.ok(first.includes('mark 5500usd') && first.includes('STOP!'), 'the stop follows when the spend is at the mark')
  assert.equal(sessionOf(home, 'p1').toldPayg, true)
  assert.ok(!/billed per token/.test(await limit(home, repo, { hook_event_name: 'PostToolUse', tool_name: 'Edit' })), 'told once')
  writeSession(home, 'p1', { billing: 'subscription' })
  assert.equal(await limit(home, repo, { hook_event_name: 'UserPromptSubmit' }), null, 'a subscriber with dollars on record is not stopped')
  weekAt(home, 80)
  assert.match(await limit(home, repo, { hook_event_name: 'UserPromptSubmit' }), /80% of the week is used and the mark is 75%/)
})

test('the agent gate refuses new agents at a dollar mark in dollars, and only while the spend is at or over it', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  writeSession(home, 'p1', { billing: 'payg', toldPayg: true })
  spent(home, 'p1', 2000)
  assert.equal((await spawnGate(home, repo)).code, 0)
  spent(home, 'p1', 3020)
  const refused = await spawnGate(home, repo)
  assert.equal(refused.code, 2)
  assert.match(refused.err, /\$3,020 was spent in the last 7 days and the mark is \$3,000/)
  assert.ok(!/%/.test(refused.err.replace(/N%/, '')))
  spent(home, 'p1', 3020, 8 * 24)
  assert.equal((await spawnGate(home, repo)).code, 0, 'old spend dropped out')
})

test('the agent gate holds a run at its dollar gate only while the spend is over the mark, at any hour', async () => {
  const t = await begin('dollars')
  writeSession(t.home, 's1', { ...readJson(`${t.home}/sessions/s1.json`), billing: 'payg', toldPayg: true }) // the file also binds the session to the run
  fs.writeFileSync(`${t.dir}/gate`, JSON.stringify({ reason: 'mark', unit: 'usd', markUsd: 3000, usedUsd: 3020, retryAt: NOW + 3600000, retried: false, at: NOW }))
  spent(t.home, 's1', 3020)
  const refused = await spawnGate(t.home, t.repo, 's1')
  assert.equal(refused.code, 2)
  assert.match(refused.err, /\$3,020 was spent in the last 7 days and the mark is \$3,000.*pause mark/)
  spent(t.home, 's1', 2500)
  assert.equal((await spawnGate(t.home, t.repo, 's1')).code, 0, 'under the mark again, though the gate file stands')
})

test('the agent gate refuses a run billed per token whose spend is over its mark before any gate file is written', async () => {
  const t = await begin('dollars')
  writeSession(t.home, 's1', { ...readJson(`${t.home}/sessions/s1.json`), billing: 'payg', toldPayg: true })
  weekAt(t.home, 90) // a share of the week does not count for a session billed per token
  spent(t.home, 's1', 2500)
  assert.equal((await spawnGate(t.home, t.repo, 's1')).code, 0)
  spent(t.home, 's1', 3020)
  assert.equal(fs.existsSync(`${t.dir}/gate`), false)
  const refused = await spawnGate(t.home, t.repo, 's1')
  assert.equal(refused.code, 2)
  assert.match(refused.err, /\$3,020 was spent in the last 7 days and the mark is \$3,000.*pause mark/)
})

test('at a mark of the whole week or the full cap the stop text does not offer "finish this regardless", which would lift nothing', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  writeSession(home, 'p1', { billing: 'payg', toldPayg: true, markPercent: 100 })
  spent(home, 'p1', 4020)
  const usd = await limit(home, repo, { hook_event_name: 'UserPromptSubmit' })
  assert.ok(usd.includes('$4,020') && usd.includes('past the weekly cap'), usd)
  assert.ok(!usd.includes('finish this regardless'), usd)
  writeSession(home, 'p2', { markPercent: 100 })
  weekAt(home, 100)
  const pct = await limit(home, repo, { hook_event_name: 'UserPromptSubmit' }, 'p2')
  assert.ok(pct.includes('100% of the week is used') && pct.includes('resets'), pct)
  assert.ok(!pct.includes('finish this regardless'), pct)
})

test('session start removes the temp files a stopped writer left an hour ago or more, and nothing else', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  for (const dir of ['cache', 'bin']) fs.mkdirSync(`${home}/${dir}`, { recursive: true })
  const old = [`${home}/usage.json.123.tmp`, `${home}/cache/diff-a.json.456.tmp`, `${home}/bin/statusline.mjs.789.tmp`]
  const fresh = `${home}/usage.json.321.tmp` // a writer may be between its write and its rename right now
  const others = [`${home}/usage.json`, `${home}/notes.tmp`]
  for (const f of [...old, fresh, ...others]) fs.writeFileSync(f, '{}')
  const twoHoursAgo = new Date(Date.now() - 2 * 3600_000)
  for (const f of [...old, ...others]) fs.utimesSync(f, twoHoursAgo, twoHoursAgo)
  await hookIn(START_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 's1', cwd: repo }) })
  for (const f of old) assert.equal(fs.existsSync(f), false, f)
  for (const f of [fresh, ...others]) assert.equal(fs.existsSync(f), true, f)
})

test('session-start hook names each open wave of a sweep with its stage and worktree', async () => {
  const t = await begin('multi')
  const s = t.state()
  fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify({ ...s, shape: 'sweep', stage: 'Build', sweep: { prs: 'stacked', waves: [
    { n: 1, status: 'running', stage: 'Ship', step: 'final checks', worktree: '/w/one' },
    { n: 2, status: 'running', stage: 'Build', step: null, worktree: '/w/two' },
    { n: 3, status: 'queued' }] } }))
  const r = await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo }) })
  assert.match(r.out, /wave 1 in Ship \(final checks\), worktree \/w\/one; wave 2 in Build, worktree \/w\/two\./)
  assert.doesNotMatch(r.out, /wave 3/)
})

// Past 10,000 characters Claude Code shows only a preview of what a hook says.
test('session start stays well under the preview limit at its longest: billed per token, public, a sweep with several waves open', async () => {
  const t = await begin('multi')
  const waves = [1, 2, 3, 4, 5, 6].map((n) => ({ n, status: 'running', stage: 'Build', step: 'final checks', waiting: true, worktree: `${t.repo}/.claude/worktrees/a-long-wave-name-${n}` }))
  fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify({ ...t.state(), title: 'A long title of the run '.repeat(4), shape: 'sweep', stage: 'Build', sweep: { prs: 'stacked', waves } }))
  fs.appendFileSync(`${t.dir}/ledger.md`, `- checkpoint: ${'what comes next, told in full. '.repeat(20)}\n`)
  const { out } = await hookIn(START_HOOK, { home: t.home, cwd: t.repo, env: { ...KEY, ...clock, LCW_REPO_VISIBILITY: 'PUBLIC example-organisation/a-rather-long-repository-name', CLAUDE_CONFIG_DIR: installedConfig() }, input: JSON.stringify({ session_id: 's1', cwd: t.repo }) })
  assert.match(out, /billed per token/)
  assert.match(out, /wave 6 in Build/)
  assert.doesNotMatch(out, /Look for the holes first/, 'a run reads the rules in their file')
  assert.match(out, /general rules hold[^\n]*skills\/lcw\/rules\.md/)
  assert.match(out, /"set up LCW"/)
  assert.match(out, /Next step: what comes next/)
  assert.ok(out.length < 9500, `${out.length} characters`)
})

test('with a Whip open and many other runs\' scopes it still fits, keeping the rules and the next step', async (ctx) => {
  const t = await begin('multi')
  const waves = [1, 2, 3, 4, 5, 6].map((n) => ({ n, status: 'running', stage: 'Build', step: 'final checks', waiting: true, worktree: `${t.repo}/.claude/worktrees/a-long-wave-name-${n}` }))
  fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify({ ...t.state(), title: 'A long title of the run '.repeat(4), shape: 'sweep', stage: 'Build', sweep: { prs: 'stacked', waves } }))
  fs.appendFileSync(`${t.dir}/ledger.md`, `- checkpoint: ${'what comes next, told in full. '.repeat(20)}\n`)
  const whip = fakeClaude()
  ctx.after(() => whip.kill())
  fs.writeFileSync(`${t.home}/whip.json`, JSON.stringify({ session: 'boss', pid: whip.pid }))
  standing(t.repo)
  for (let n = 1; n <= 20; n++) {
    const other = `${runsDir(t.home, repoKey(mainCheckout(t.repo)))}/other-${n}`
    fs.mkdirSync(other, { recursive: true })
    fs.writeFileSync(`${other}/state.json`, JSON.stringify({ id: `other-${n}`, status: 'running', title: 'Another long title of a run '.repeat(4), scope: { area: 'the whole of a very wide area '.repeat(8), folders: ['src/some/deep/folder'], since: new Date().toISOString(), with: [] } }))
  }
  const { out } = await hookIn(START_HOOK, { home: t.home, cwd: t.repo, env: { ...KEY, ...clock, LCW_REPO_VISIBILITY: 'PUBLIC example-organisation/a-rather-long-repository-name', CLAUDE_CONFIG_DIR: installedConfig() }, input: JSON.stringify({ session_id: 's1', cwd: t.repo }) })
  assert.ok(out.length < 9500, `${out.length} characters`)
  assert.match(out, /treat them as colleagues/)
  assert.match(out, /"The Whip here"/)
  assert.match(out, /Next step: what comes next/)
  for (const kept of [/general rules hold[^\n]*skills\/lcw\/rules\.md/, /"set up LCW"/, /This repository has PRODUCT\.md and DESIGN\.md/, /never raise the mark/, ...STANDING, /for that work only; judge what it means for yours/]) assert.match(out, kept)
  assert.match(out, /`lcw status` prints the rest/)
})

// each rule by words of its own, so one that drops out or loses its reason is missed; a run reads these in rules.md
const IN_THE_FILE = [
  /load the lcw:lcw skill before any other tool call/, /that wins: no run/, /Nothing is changed without the user's go-ahead/, /answer it and change nothing/,
  /a repeat by its old number/, /No AI attribution, ever/, /only the repository: name no local path, spec, plan, task id/, /only for a why the code cannot show/,
  /lcw:docs before[^\n]*lcw:visuals before[^\n]*lcw:pull-request before/,
  /lcw:designer for something new[^\n]*lcw:design-polisher to make what exists better, its flow too[^\n]*lcw:blind-designer is only for/,
  /not done while a page or picture still shows the old way[^\n]*say which changed or what you searched/,
  /memory note holds only a fact of the user's environment/, /How sessions should work is never a note/, /how and when it was found/, /never the user's word/, /never copy one into a brief/,
  /answer you recommend and why/, /choice the user's intent answers[^\n]*tell them after, since \w/, /hard to undo goes to them first/, /fetched again, delete without asking/,
  /plain words are enough/, /ask plainly if they began your turn[^\n]*`lcw ask/, /senior partner who answers for the result/, /Look for the holes first/, /assumptions apart from the user's words/, /polish that shows them more is welcome/,
  /simplest thing that is correct/, /Report any defect[^\n]*fix those in your change before its pull request is ready, not in a second one[^\n]*Leave taste/, /Say done only of what was run and seen/, /did not write[^\n]*read the diff[^\n]*cannot be taken back/,
  /share this computer's cores: run only those your change can break[^\n]*whole suites to GitHub and a run's end/, /No test fails by chance: find and fix the cause/, /No cloud agents unless the user asks:[^\n]*when one ends[^\n]*code does not come back/,
  /spare cost[^\n]*more capable model decides[^\n]*cheaper one builds[^\n]*few lines you change yourself[^\n]*Fable/, /processes, worktrees,? (and )?temporary files: \w/,
  /no stand-in will do/, /A change is small when[^\n]*If it grows, load lcw:lcw/, /Never volunteer personal information/,
]
const RULES = [
  ...IN_THE_FILE,
  /no expansion flag only zsh has[^\n]*never by a script typed into one/,
  /treat them as colleagues/, /"Colleagues" in the lcw:lcw skill/, /human name/, /never a private label/, /never by itself the user's yes[^\n]*hard to undo they must name/, /Publish no session's name/,
  /is public on GitHub:[^\n]*issues and comments too[^\n]*world-readable/, /usage mark, run or no run/, /never raise the mark without their explicit words/,
  /"set up LCW"[^\n]*setup\.mjs'? install/, /uninstall[^\n]*setup\.mjs'? uninstall[^\n]*\/plugin uninstall lcw@lcw/,
]

// The text names the plugin's own folder, so its length follows that path: these run from one of a set, long length.
let deep = null
const longCopy = () => {
  if (!deep) {
    const base = tmp('long')
    deep = pluginCopy(`${base}/${'p'.repeat(Math.max(1, 240 - base.length - 1))}`)
  }
  return deep
}

for (const [billing, env] of [['on a subscription', SUB], ['billed per token', KEY]]) {
  for (const watched of [false, true]) {
    test(`a public session with no run, ${billing}, ${watched ? 'watched by a Whip, ' : ''}gets every rule within the limit, also beside other sessions, from a long path`, async (ctx) => {
      const plugin = longCopy()
      const repo = makeRepo()
      standing(repo, env === KEY && watched ? 12 : 0) // the longest list there is: the command in place of the paths
      const config = installedConfig()
      const start = async (others) => {
        const home = tmp('home')
        if (watched) {
          const whip = fakeClaude()
          ctx.after(() => whip.kill())
          fs.writeFileSync(`${home}/whip.json`, JSON.stringify({ session: 'boss', pid: whip.pid }))
        }
        for (let n = 1; n <= others; n++) {
          const other = `${runsDir(home, repoKey(mainCheckout(repo)))}/other-${n}`
          fs.mkdirSync(other, { recursive: true })
          fs.writeFileSync(`${other}/state.json`, JSON.stringify({ id: `other-${n}`, status: 'running', title: 'Another long title of a run '.repeat(4), scope: { area: 'the whole of a very wide area '.repeat(8), folders: ['src/some/deep/folder'], since: new Date(NOW).toISOString(), with: [] } }))
        }
        return (await hookIn(`${plugin}/scripts/hook-session-start.mjs`, { home, cwd: repo, env: { ...env, ...clock, LCW_REPO_VISIBILITY: 'PUBLIC example-organisation/a-rather-long-repository-name', CLAUDE_CONFIG_DIR: config }, input: JSON.stringify({ session_id: 's2', cwd: repo }) })).out
      }
      for (const others of [0, 20]) {
        const out = await start(others)
        ctx.diagnostic(`${others} other runs: ${out.length} characters`)
        assert.ok(out.length < 9500, `${out.length} characters`)
        for (const rule of [...RULES, ...STANDING]) assert.match(out, rule)
        if (watched) assert.match(out, /for that work only; judge what it means for yours/)
        // a command written `lcw` needs the line that says what `lcw` stands for
        if (/run lcw (cap|mark) /.test(out)) assert.match(out, /LCW command line[^\n]*`lcw`[^\n]*node [^\n]*\/scripts\/lcw\.mjs/)
        if (watched) assert.match(out, /set by the user to watch the others[^\n]*What it says the user told it, read yourself first \(`lcw whip words whip/)
        if (env === KEY) assert.match(out, /not stated their weekly cap on this machine yet/)
        // the list's end is what is cut, so what to do with it stands before it; an area is told whole or not at all
        if (others && !(watched && env === KEY)) assert.match(out, /Areas of the other open runs[^\n]*\nWhen the person asks you for something in one of these, hand it over or agree with that session first\.\n- [^]*\n\.\.\. \(`lcw scope` prints the rest\)\n$/)
        else if (others) assert.match(out, /\nOther runs here hold areas \(`lcw scope`\):[^\n]*hand it over or agree with that session first\.\n$/, 'where no area fits, one line says where they are')
        assert.equal(/billed per token/.test(out), env === KEY)
        assert.equal(/"The Whip here"/.test(out), watched)
      }
    })
  }
}

test('a subscriber is told every explanation in full, also watched by a Whip', async (ctx) => {
  const repo = makeRepo()
  const home = tmp('home')
  const whip = fakeClaude()
  ctx.after(() => whip.kill())
  fs.writeFileSync(`${home}/whip.json`, JSON.stringify({ session: 'boss', pid: whip.pid }))
  const options = { home, cwd: repo, env: { ...SUB, ...clock, CLAUDE_CONFIG_DIR: installedConfig() } }
  const { out } = await hookIn(`${longCopy()}/scripts/hook-session-start.mjs`, { ...options, input: JSON.stringify({ session_id: 's2', cwd: repo }) })
  assert.ok(out.length < 9500, `${out.length} characters`)
  for (const told of [/who sees all of you/, /Arguing a point out, areas, shared servers/, /"Luke here"/]) assert.match(out, told)
})

test('from a long path, a run beside others and a machine with no git are told how to set LCW up and uninstall it, and every rule their start holds', async (ctx) => {
  const whip = fakeClaude()
  ctx.after(() => whip.kill())
  const { home, repo } = await begin()
  areas(home, repo, 20)
  standing(repo)
  fs.writeFileSync(`${home}/whip.json`, JSON.stringify({ session: 'boss', pid: whip.pid }))
  const noGit = tmp('bin') // a PATH with ps, which finds the Whip's process, and nothing else
  fs.symlinkSync(spawnSync('which', ['ps'], { encoding: 'utf8' }).stdout.trim(), `${noGit}/ps`)
  // the line on a missing git comes on top of the fullest text there is, and still fits in what Claude Code shows whole
  for (const [who, session, most, PATH] of [['a run beside others', 's1', 9500, process.env.PATH], ['no run and no git', 'other', 10000, noGit]]) {
    const { out } = await hookIn(`${longCopy()}/scripts/hook-session-start.mjs`, { home, cwd: repo, env: { ...KEY, ...clock, PATH, LCW_REPO_VISIBILITY: 'PUBLIC example-organisation/a-rather-long-repository-name', CLAUDE_CONFIG_DIR: installedConfig() }, input: JSON.stringify({ session_id: session, cwd: repo }) })
    ctx.diagnostic(`${who}: ${out.length} characters`)
    assert.equal(/Unfinished LCW run/.test(out), session === 's1')
    assert.equal(/git is not installed/.test(out), PATH === noGit)
    assert.match(out, /"The Whip here"/)
    assert.ok(out.length < most, `${who}: ${out.length} characters`)
    for (const rule of [...RULES, ...STANDING]) if (session === 'other' || !IN_THE_FILE.includes(rule)) assert.match(out, rule)
    assert.match(out, /for that work only; judge what it means for yours/)
    assert.match(out, /run lcw cap 5000/)
    assert.match(out, /LCW command line, written `lcw`[^\n]*node [^\n]*\/scripts\/lcw\.mjs/)
  }
})

// an area of each other run, whole where its line says what that run has on
const wholeAreas = (out) => out.split('\n').filter((l) => /^- .*other-\d+ .*tasks? /.test(l) && !l.includes('prints the rest')).length
const areas = (home, repo, count) => {
  for (let n = 1; n <= count; n++) {
    const other = `${runsDir(home, repoKey(mainCheckout(repo)))}/other-${n}`
    fs.mkdirSync(other, { recursive: true })
    fs.writeFileSync(`${other}/state.json`, JSON.stringify({ id: `other-${n}`, status: 'running', title: 'Rework the login page', scope: { area: 'the login page and its tests', folders: ['src/some/deep/folder'], since: new Date(NOW).toISOString(), with: [] } }))
  }
}

for (const [billing, env, watched, count] of [['billed per token', KEY, false, 1], ['billed per token, watched by a Whip', KEY, true, 1], ['on a subscription, watched by a Whip', SUB, true, 6]]) {
  test(`explanations give way before an area of another run does: ${billing}, ${count} other`, async (ctx) => {
    const home = tmp('home')
    const repo = makeRepo()
    if (watched) {
      const whip = fakeClaude()
      ctx.after(() => whip.kill())
      fs.writeFileSync(`${home}/whip.json`, JSON.stringify({ session: 'boss', pid: whip.pid }))
    }
    areas(home, repo, count)
    const { out } = await hookIn(`${longCopy()}/scripts/hook-session-start.mjs`, { home, cwd: repo, env: { ...env, ...clock, LCW_REPO_VISIBILITY: 'PUBLIC example-organisation/a-rather-long-repository-name', CLAUDE_CONFIG_DIR: installedConfig() }, input: JSON.stringify({ session_id: 's2', cwd: repo }) })
    assert.doesNotMatch(out, /"Luke here"/, 'what is told is too long to keep every explanation')
    assert.equal(wholeAreas(out), count, out)
    assert.ok(out.length < 9500, `${out.length} characters`)
    for (const rule of RULES) assert.match(out, rule)
  })
}

test('with more areas than fit, the list is cut and the command it points to prints the rest with no run', async () => {
  const home = tmp('home')
  const repo = makeRepo()
  areas(home, repo, 60)
  const options = { home, cwd: repo, env: { ...SUB, ...clock, CLAUDE_CONFIG_DIR: installedConfig() } }
  const { out } = await hookIn(START_HOOK, { ...options, input: JSON.stringify({ session_id: 's2', cwd: repo }) })
  assert.match(out, /`lcw scope` prints the rest/)
  const listed = run(fileURLToPath(new URL('../../scripts/lcw.mjs', import.meta.url)), ['scope'], options)
  assert.match(listed.out, /other-60/)
})

test('every agent, and every session with a run or without one, is told in the same words which commands wait for a person', async () => {
  const agent = run(AGENT_START_HOOK, [], { home: tmp('home'), input: JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'Explore' }) })
  assert.equal(agent.code, 0, agent.err)
  const { hookEventName, additionalContext: rule } = JSON.parse(agent.out).hookSpecificOutput
  assert.equal(hookEventName, 'SubagentStart')
  assert.match(rule, /waits for a person[^\n]*flag only zsh has[^\n]*`rm` of a relative path after a `cd`[^\n]*two dollar signs together[^\n]*Write and Edit tools/)
  const t = await begin()
  for (const session of ['s1', 'other']) {
    const { out } = await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: session, cwd: t.repo }) })
    assert.equal(/Unfinished LCW run/.test(out), session === 's1')
    assert.equal(out.split('\n').filter((line) => line === rule).length, 1, session)
  }
})

test('a run too long to tell in full is cut to fit, its rules kept, and points to lcw status', async () => {
  const t = await begin('multi')
  const state = t.state()
  const said = async (count, worktree, step) => {
    const waves = Array.from({ length: count }, (_, i) => ({ n: i + 1, status: 'running', stage: 'Build', worktree: `${worktree}-${i + 1}` }))
    fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify({ ...state, shape: 'sweep', stage: 'Build', status: 'paused', pausedReason: 'mark', sweep: { prs: 'stacked', waves } }))
    fs.appendFileSync(`${t.dir}/ledger.md`, `- checkpoint: ${step}\n`)
    const { out } = await hookIn(START_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo }) })
    assert.ok(out.length < 9500, `${out.length} characters`)
    assert.match(out, /treat them as colleagues/)
    assert.match(out, /`lcw status` prints the rest/)
    assert.match(out, /leave the run paused/)
    return out
  }
  // each of the three is over the limit by itself: the waves' folders, the waves without them, the next step
  assert.match(await said(60, `/w/${'long'.repeat(50)}`, 'carry on'), /wave 60 in Build \(`lcw status` prints the rest\)[^\n]*\nNext step: carry on\./, 'the folders go first, and every wave stays')
  assert.match(await said(700, '/w', 'carry on'), /wave 1 in Build; [^\n]*\nNext step: carry on\./)
  const out = await said(2, '/w', 'what comes next, told in full, '.repeat(400))
  assert.ok(out.length > 9400, `the next step takes the room there is: ${out.length} characters`)
})
