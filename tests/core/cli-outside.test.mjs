import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { CLI, begin, cli, fakeClaude, makeRepo, readJson, tmp } from './helpers.mjs'
import { shippedWaves } from './sweep-kit.mjs'

process.env.TZ = 'Etc/GMT-3' // three hours ahead of UTC, so a UTC time shown anywhere is seen

// stands in for claude: answers every reader with the same words
const bin = tmp('claude-bin')
fs.writeFileSync(`${bin}/claude`, `#!/bin/sh
[ "$1" = --version ] && echo "2.1.353 (Claude Code)" && exit 0
cat > /dev/null
cat "$(dirname "$0")/reply"
`, { mode: 0o755 })
fs.writeFileSync(`${bin}/reply`, JSON.stringify({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.1,
  result: 'The kites are being guarded for nothing.\n\nPOINT: Drop the glue rule.' }))

const claude = () => ({ CLAUDE_CODE_EXECPATH: `${bin}/claude`, CLAUDE_CONFIG_DIR: tmp('claude') })
const write = (file, value) => { fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }
const typed = (config, id, cwd, text, at = '2026-03-01T10:00:00Z') => {
  const project = `${config}/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}`
  fs.mkdirSync(project, { recursive: true })
  fs.appendFileSync(`${project}/${id}.jsonl`, `${JSON.stringify({ type: 'user', cwd, timestamp: at, origin: { kind: 'human' }, message: { content: text } })}\n`)
}
const passes = async (run, ...args) => { const r = await run(...args); assert.equal(r.code, 0, `${args.join(' ')}\n${r.out}`); return r.out }

test('a run is read, its points are answered and settled, and that still works once it is paused or finished', async () => {
  const env = claude()
  const t = await begin('kites', { env })
  typed(env.CLAUDE_CONFIG_DIR, 's1', t.repo, 'the kites can be bought again in minutes')
  const record = () => readJson(`${t.dir}/outside/outside.json`)
  const ok = (...a) => passes(t.cli, 'outside', ...a)

  assert.match(await ok('check', '--wait', '--why', 'a made-up reason'), /guarded for nothing[\s\S]*P1 \(reading 1\): Drop the glue rule\./)
  assert.equal(record().checks[0].why, 'a made-up reason')
  assert.match(await ok('check'), /No check was started: nothing is new/)

  const unfound = await ok('answer', 'P1', 'words', '- guard every kite with your life')
  assert.match(unfound, /did not find these words[\s\S]*your own reason/)
  assert.deepEqual([record().points[0].answer.how, record().points[0].answer.text], ['own', '- guard every kite with your life'])
  // the second reader is a process of its own, and waits for the answer to stand
  process.kill(record().points[0].reader)
  assert.equal(record().checks.length, 1)

  await t.cli('pause', 'human')
  assert.match(await ok('answer', 'P1', 'fact', 'they are paper', '--shown', 'notes.txt'), /P1 answered with a fact/)
  assert.match(await ok('check'), /paused/)
  await t.cli('stop')
  typed(env.CLAUDE_CONFIG_DIR, 's1', t.repo, 'keep the glue', new Date().toISOString())
  assert.match(await ok('settle', 'P1', 'words', 'keep the glue'), /Recorded: on P1/)
  assert.match(await ok('show'), /P1.*Drop the glue[\s\S]*shown by: notes\.txt[\s\S]*the person: answered: keep the glue/)
  assert.match(await ok('show', '1'), /guarded for nothing/)

  const unknown = await t.cli('outside', 'answer', 'P9', 'acted', 'x')
  assert.equal(unknown.code, 1)
  assert.match(unknown.out, /no point P9; the last is P1/)
})

test('an outside command short of its point or its words prints the usage', async () => {
  const t = await begin('kites')
  for (const args of [[], ['frob'], ['ask'], ['judge'], ['answer'], ['answer', 'P1', 'acted'], ['settle', 'P1'], ['settle', 'P1', 'words'], ['handed']]) {
    const r = await t.cli('outside', ...args)
    assert.equal(r.code, 1, args.join(' '))
    assert.match(r.out, /^Usage: lcw outside/, args.join(' '))
  }
})

test('a session with no run is read and asked, and its records are kept under its own id', async () => {
  const env = claude()
  const home = tmp('home')
  const o = { home, cwd: makeRepo(), session: 'lone-session', env }
  typed(env.CLAUDE_CONFIG_DIR, 'lone-session', o.cwd, 'fly the red kite first')
  // it has moved to a scratch folder since
  fs.appendFileSync(`${env.CLAUDE_CONFIG_DIR}/projects/${o.cwd.replace(/[^A-Za-z0-9]/g, '-')}/lone-session.jsonl`, `${JSON.stringify({ type: 'user', cwd: tmp('scratch'), message: { content: 'x' } })}\n`)
  const ok = (...a) => passes((...x) => cli(x, o), 'outside', ...a)
  assert.match(await ok('check', '--wait'), /P1 \(reading 1\)/)
  assert.match(await ok('ask', 'which kite first'), /guarded for nothing[\s\S]*\nRead: .+\/skills\/lcw\/when\/outside\.md/)
  assert.match(await ok('judge', '- one says paint, one says glue'), /guarded for nothing/)
  assert.match(await ok('answer', 'P1', 'words', 'fly the red kite first'), /Found: the person said it on 2026-03-01 13:00\./)
  assert.match(await ok('show'), /\(said on 2026-03-01 13:00\)/)
  assert.equal(readJson(`${home}/outside/lone-session/outside.json`).checks.length, 3)
})

test('a session whose run has ended is read again as itself, and the run\'s points are still found', async () => {
  const env = claude()
  const t = await begin('kites', { env })
  typed(env.CLAUDE_CONFIG_DIR, 's1', t.repo, 'the kites can be bought again in minutes')
  const ok = (...a) => passes(t.cli, 'outside', ...a)
  const own = () => readJson(`${t.home}/outside/s1/outside.json`)
  await ok('check', '--wait')
  await t.cli('stop')

  assert.match(await ok('show'), /P1 \(reading 1\)/)
  assert.match(await ok('answer', 'P1', 'acted', 'the rule is gone'), /P1 acted on/)
  assert.match(await ok('show', '1'), /guarded for nothing/)
  assert.match(await ok('ask', 'which kite first'), /guarded for nothing/)
  assert.match(await ok('judge', 'paint or glue'), /guarded for nothing/)
  assert.match(await ok('check', '--wait'), /P1 \(reading 3\)/)
  assert.equal(own().checks.length, 3)
  assert.match(await ok('show'), /P1 \(reading 3\)/)
  await ok('answer', 'P1', 'acted', 'gone again')
  assert.equal(own().points[0].answer.text, 'gone again')

  // reading 1 is in both, and the later one is the one meant; only the run's records have a reading still to hand over
  const records = readJson(`${t.dir}/outside/outside.json`)
  write(`${t.dir}/outside/outside.json`, { ...records, ready: [7], checks: [...records.checks, { ...records.checks[0], n: 7 }] })
  await ok('handed', '7')
  assert.deepEqual(readJson(`${t.dir}/outside/outside.json`).ready, [])
})

test('another open session is read by the first 8 characters of its id, with a run or without one', async (ctx) => {
  const env = claude()
  const t = await begin('shop', { session: '22222222-shop', env })
  const lone = '33333333-notes'
  for (const id of ['22222222-shop', lone]) {
    const process_ = fakeClaude()
    ctx.after(() => process_.kill())
    typed(env.CLAUDE_CONFIG_DIR, id, t.repo, 'sell the kites on friday')
    write(`${env.CLAUDE_CONFIG_DIR}/sessions/${process_.pid}.json`, { pid: process_.pid, sessionId: id, cwd: t.repo })
    write(`${t.home}/sessions/${id}.json`, { claudePid: process_.pid, ...(id === lone ? {} : { runDir: t.dir }) })
  }
  // asked from the run's own folder, which must not make this session, or the one with no run, part of that run
  const whip = { home: t.home, cwd: t.repo, session: '11111111-whip', env }
  const ok = (...a) => passes((...x) => cli(x, whip), 'outside', ...a)

  assert.match(await ok('check', '--wait', '--session', '22222222'), /guarded for nothing[\s\S]*P1 \(reading 1\)/)
  assert.deepEqual(readJson(`${t.dir}/outside/outside.json`).ready, [1], 'the run\'s own orchestrator is still to be given it')

  assert.match(await ok('check', '--wait', '--session', '33333333'), /P1 \(reading 1\)/)
  assert.equal(readJson(`${t.home}/outside/${lone}/outside.json`).checks.length, 1)
  assert.equal(readJson(`${t.home}/sessions/${lone}.json`).runDir, undefined)

  const none = await cli(['outside', 'check', '--session', '44444444'], whip)
  assert.equal(none.code, 1)
  assert.match(none.out, /No open session starts with 44444444/)
})

test('an area set by one run is shown to the other run of the repository, and is gone when done', async () => {
  const t = await begin('paint')
  const other = { home: t.home, cwd: t.repo, session: 's2' }
  await cli(['start', 'glue', '--title', 'Glue the kites'], other)
  const theirs = async () => (await cli(['status'], other)).out
  assert.match(await passes(t.cli, 'scope', 'the painting', '--folders', 'paint,brushes'), /scope: the painting \(folders paint, brushes\)/)
  assert.match(await theirs(), /"the painting" \(folders paint, brushes\)/)
  assert.match((await t.cli('status')).out, /^your area: "the painting"/m)
  assert.match(await passes(t.cli, 'scope', 'the framing'), /no longer.*folders paint, brushes.*\n.*--folders "paint,brushes"/)
  await passes(t.cli, 'scope', 'done')
  assert.doesNotMatch(await theirs(), /the painting/)
  assert.equal(t.state().scope, null)
  assert.equal(await passes(t.cli, 'scope'), await passes((...a) => cli(a, { ...other, session: 'none', cwd: t.repo }), 'scope').then((all) => all.split('\n').filter((l) => !l.includes('Demo run')).join('\n')))
  assert.match(await passes(t.cli, 'scope'), /"Glue the kites": has not said its area; no tasks at work, none to come/)
  assert.match((await cli(['scope'], { home: tmp('home'), cwd: makeRepo(), session: 'none' })).out, /^No other run is open in this repository\./)
  assert.match((await cli(['scope', 'x'], { home: tmp('home'), cwd: makeRepo(), session: 'none' })).out, /No LCW run/)
})

test('the lines that give back what another area dropped do so when they are run as printed', async () => {
  const t = await begin('paint')
  await passes(t.cli, 'scope', 'the painting', '--folders', 'paint,the brushes', '--with', 'Shop: Mei')
  await passes(t.cli, 'scope', 'the painting', '--with', 'glue')
  const area = 'the "old" `echo gone` frames, $HOME and \\\\'
  const printed = (await passes(t.cli, 'scope', area)).split('\n').filter((l) => l.startsWith('lcw scope "the'))
  assert.deepEqual([t.state().scope.folders, t.state().scope.with], [[], []])

  const env = { ...process.env, LCW_HOME: t.home, LCW_LOAD: '0', CLAUDE_CODE_SESSION_ID: 's1', LCW_CLI: CLI }
  execFileSync('sh', ['-ec', `lcw() { node "$LCW_CLI" "$@"; }\n${printed.join('\n')}`], { cwd: t.repo, env, stdio: 'pipe' })

  const { scope } = t.state()
  assert.deepEqual([scope.area, scope.folders, scope.with], [area, ['paint', 'the brushes'], ['Shop: Mei', 'glue']])
})

test('set hours= keeps the expected length as a number over 0, and takes it away when empty', async () => {
  const t = await begin()
  await passes(t.cli, 'set', 'hours=7.5')
  assert.equal(t.state().expectHours, 7.5)
  for (const bad of ['hours=0', 'hours=-2', 'hours=soon']) assert.equal((await t.cli('set', bad)).code, 1, bad)
  assert.equal(t.state().expectHours, 7.5)
  await passes(t.cli, 'set', 'hours=')
  assert.ok(!('expectHours' in t.state()))
})

test('stuck says nothing with no run, or with nothing stuck', async () => {
  assert.deepEqual(await cli(['stuck'], { home: tmp('home'), cwd: makeRepo(), session: 'none' }), { code: 0, out: '', err: '' })
  const t = await begin()
  assert.deepEqual(await t.cli('stuck'), { code: 0, out: '', err: '' })
})

// a gh whose pull request 12 is open or merged as GH_STATE says, and which notes every call
const ghBin = tmp('gh-bin')
fs.writeFileSync(`${ghBin}/gh`, `#!/bin/sh
echo "$*" >> "$GH_LOG"
[ "$1 $2" = "pr view" ] && echo "{\\"number\\":12,\\"state\\":\\"$GH_STATE\\",\\"baseRefName\\":\\"main\\",\\"headRefOid\\":\\"abc123\\"}"
exit 0
`, { mode: 0o755 })
function fakeGh(state) {
  const log = `${tmp('gh-log')}/calls`
  return { env: { PATH: `${ghBin}:${process.env.PATH}`, GH_LOG: log, GH_STATE: state }, calls: () => fs.readFileSync(log, 'utf8').trim().split('\n') }
}

const landing = (s) => s.sweep.waves.forEach((w) => Object.assign(w, { stage: 'Ship', stageSince: Date.now() - 2 * 3600_000 }))

test('stuck records a merge made on GitHub in a sweep of either kind, and LCW merges nothing', async () => {
  for (const [prs, status] of [['merged', 'shipped'], ['stacked', 'running']]) {
    const t = await shippedWaves(prs)
    t.edit((s) => { Object.assign(s, { stage: 'Ship', status: 'running' }); landing(s); s.sweep.waves.splice(1); Object.assign(s.sweep.waves[0], { status, step: 'merging' }) })
    const gh = fakeGh('MERGED')
    const r = await cli(['stuck'], { ...t.o, env: gh.env })
    assert.equal(r.code, 0, r.out)
    assert.doesNotMatch(r.out, /landing|could not/, prs)
    assert.match(r.out, /wave 1[^\n]*#12[\s\S]*nothing is queued/, prs)
    const [wave] = t.state().sweep.waves
    assert.deepEqual([wave.merged, wave.status], [true, 'shipped'], prs)
    assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1 merged/, prs)
    assert.ok(!gh.calls().some((c) => /^(pr (merge|ready|edit)|api )/.test(c)), gh.calls().join('\n'))
  }
})

test('stuck prints a mark for what is still not merged, once, and merge still merges nothing in a stacked sweep', async () => {
  const t = await shippedWaves('stacked')
  t.edit((s) => { Object.assign(s, { stage: 'Ship', status: 'running' }); landing(s); s.sweep.waves.splice(1); s.sweep.waves[0].status = 'running' })
  const gh = fakeGh('OPEN')
  const o = { ...t.o, env: gh.env }
  assert.match((await cli(['stuck'], o)).out, /^Wave 1 has been landing for /m)
  assert.doesNotMatch((await cli(['stuck'], o)).out, /landing/)
  const r = await cli(['merge', '1'], o)
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /the sweep merges nothing/)
  assert.ok(!gh.calls().some((c) => /^pr (merge|ready)/.test(c)), gh.calls().join('\n'))
})

test('a Build says what it waits for, and it goes with a stage change, a task started or an empty value', async () => {
  const t = await begin()
  const ledger = () => fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  await passes(t.cli, 'stage', 'Build')
  await passes(t.cli, 'task', 'add', 'T1', 'Paint the kites')
  for (const clear of [['set', 'waits='], ['stage', 'Review'], ['task', 'T1', 'running']]) {
    await passes(t.cli, 'set', 'waits=the paint  to dry')
    assert.equal(t.state().waits, 'the paint to dry')
    assert.match((await t.cli('status')).out, /^waits: the paint to dry$/m)
    await passes(t.cli, ...clear)
    assert.ok(!('waits' in t.state()), clear.join(' '))
  }
  assert.match(ledger(), /^- \S+ waits: the paint to dry$/m)
})

test('--pressed, which LCW\'s box gives, is taken by settle', async () => {
  const env = claude()
  const t = await begin('kites', { env })
  await passes(t.cli, 'outside', 'check', '--wait')
  assert.match(await passes(t.cli, 'outside', 'settle', 'P1', 'carry', '--pressed'), /Recorded: on P1/)
  assert.equal(readJson(`${t.dir}/outside/outside.json`).points[0].person.text, '')
})
