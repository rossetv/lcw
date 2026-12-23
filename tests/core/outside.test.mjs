import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmp, makeRepo } from './helpers.mjs'
import { answer, ask, check, handed, judge, parse, placeOf, runAt, settle, show } from '../../scripts/lib/outside.mjs'

const MODULE = fileURLToPath(new URL('../../scripts/lib/outside.mjs', import.meta.url))
const HOUR = 3600_000
const read = (file) => fs.readFileSync(file, 'utf8')
const until = async (what) => {
  for (let i = 0; i < 500; i++) { if (what()) return; await new Promise((done) => setTimeout(done, 20)) }
  assert.fail('it did not happen in time')
}

// Stands in for claude: keeps what it was given, and prints what reply.json says.
const CLAUDE = `#!${process.execPath}
const fs = require('node:fs')
const dir = __dirname
const reply = JSON.parse(fs.readFileSync(dir + '/reply.json', 'utf8'))
if (process.argv.includes('--version')) { console.log((reply.version ?? '2.1.353') + ' (Claude Code)'); process.exit() }
const got = { args: process.argv.slice(2), env: process.env, files: fs.readdirSync('.'), input: fs.readFileSync(0, 'utf8') }
fs.appendFileSync(dir + '/got.jsonl', JSON.stringify(got) + '\\n')
setTimeout(() => {
  process.stdout.write(reply.raw ?? JSON.stringify({ type: 'result', subtype: 'success', is_error: !!reply.error, result: reply.text, total_cost_usd: 0.25 }))
  process.exitCode = reply.code ?? 0
}, reply.ms ?? 0)
`

/** A run at work with an LCW home, a Claude folder and a stand-in for claude of its own; the tests of one file run one after another. */
function world(state = {}) {
  const repo = makeRepo()
  const home = `${tmp('lcw')}/.lcw`
  const bin = tmp('claude-bin')
  fs.writeFileSync(`${bin}/claude`, CLAUDE, { mode: 0o755 })
  Object.assign(process.env, { LCW_HOME: home, CLAUDE_CONFIG_DIR: tmp('claude'), CLAUDE_CODE_EXECPATH: `${bin}/claude` })
  const dir = `${home}/repos/kites/runs/r1`
  fs.mkdirSync(dir, { recursive: true })
  const save = (more) => fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ id: 'r1', status: 'running', repoRoot: repo, driver: 's1', createdAt: Date.now() - HOUR, ...state, ...more }))
  save()
  const work = (text) => fs.appendFileSync(`${dir}/ledger.md`, `- ${new Date().toISOString()} ${text}\n`)
  work('run started: Kites')
  const run = runAt(dir)
  const place = placeOf({ run })
  const says = (reply) => fs.writeFileSync(`${bin}/reply.json`, JSON.stringify(typeof reply === 'string' ? { text: reply } : reply))
  says('It all makes sense.')
  return {
    run, repo, home, save, work, says, who: { run, sessionId: 's1' },
    got: () => (fs.existsSync(`${bin}/got.jsonl`) ? read(`${bin}/got.jsonl`).trim().split('\n').map((l) => JSON.parse(l)) : []),
    record: () => JSON.parse(read(`${place}/outside.json`)),
    keep: (record) => { fs.mkdirSync(place, { recursive: true }); fs.writeFileSync(`${place}/outside.json`, JSON.stringify(record)) },
    ledger: () => read(`${dir}/ledger.md`).split('\n').filter((l) => /^- \S+ (outside|no outside)/.test(l)),
    file: (n) => read(`${place}/${n}.file.md`),
    /** A check that ends with these words, after some new work. */
    reading: async (text) => { work('task 1: done'); says(text); return check({ run, sessionId: 's1', wait: true }) },
    typed: (text) => {
      const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/${repo.replace(/[^A-Za-z0-9]/g, '-')}`
      fs.mkdirSync(project, { recursive: true })
      fs.appendFileSync(`${project}/s1.jsonl`, `${JSON.stringify({ type: 'user', cwd: repo, timestamp: '2026-03-01T10:00:00Z', origin: { kind: 'human' }, message: { content: text } })}\n`)
    },
  }
}

test('the reader is a Claude with no tools, no ties to a session and an empty folder, given the question and then the facts', async () => {
  const w = world()
  w.typed('the kites can be bought again in minutes')
  Object.assign(process.env, { CLAUDECODE: '1', CLAUDE_PID: '9', CLAUDE_EFFORT: 'max', AI_AGENT: 'x', CLAUDE_CODE_SESSION_ID: 's1' })
  try { await w.reading('Fine.') } finally { for (const k of ['CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'AI_AGENT', 'CLAUDE_CODE_SESSION_ID']) delete process.env[k] }
  const [{ args, env, files, input }] = w.got()
  assert.deepEqual(args.slice(0, -1), ['-p', '--safe-mode', '--tools', '', '--model', 'opus', '--effort', 'medium', '--no-session-persistence', '--output-format', 'json'])
  assert.deepEqual(Object.keys(env).filter((k) => /^(CLAUDE|AI_AGENT)/.test(k)).sort(), ['CLAUDE_CODE_MAX_RETRIES', 'CLAUDE_CONFIG_DIR'])
  assert.equal(env.CLAUDE_CODE_MAX_RETRIES, '0')
  assert.deepEqual(files, [])
  assert.match(input, /^# Your job[\s\S]*the kites can be bought again in minutes/)
  assert.doesNotMatch(input, /\[\/?whole\]|RUN:/)
  assert.equal(input, w.file(1))
})

test('a check returns before its reader has answered, and its reading is recorded and made ready', async () => {
  const w = world()
  w.says({ text: 'Stop painting.\n\nPOINT: Stop painting the kites twice.', ms: 200 })
  assert.deepEqual(await check(w.who), { started: true, n: 1 })
  assert.equal(w.record().running.n, 1)
  await until(() => !w.record().running)
  const { checks: [c], points: [p], ready } = w.record()
  assert.deepEqual([c.ok, c.usd, c.kind, ready], [true, 0.25, 'check', [1]])
  assert.deepEqual([p.id, p.n, p.text, p.answer], ['P1', 1, 'Stop painting the kites twice.', null])
  assert.equal(show({ ...w.who, n: 1 }), 'Stop painting.')
  handed({ ...w.who, n: 1 })
  assert.deepEqual(w.record().ready, [])
})

test('a caller that waits gets the reading itself, and it is not handed over a second time', async () => {
  const w = world()
  const { text } = await w.reading('**Fine** as it is.')
  assert.equal(text, '**Fine** as it is.')
  assert.deepEqual(w.record().ready, [])
})

test('a reader that fails in any way leaves one line in the ledger, until one works again', async () => {
  const w = world()
  const failures = [
    [{ text: 'Please log in', error: true }, /Please log in/],
    [{ raw: '{"result": "cut' }, /no usable answer/],
    [{ text: 'half an answer', code: 3 }, /failed/],
    [{ text: '' }, /no usable answer/],
  ]
  for (const [reply, why] of failures) assert.match((await w.reading(reply)).why, why)
  assert.equal(w.ledger().length, 1)
  assert.deepEqual([w.record().ready, w.record().points], [[], []])
  await w.reading('Fine.')
  await w.reading({ code: 1, raw: '' })
  assert.equal(w.ledger().length, 3)
})

test('a reader that takes too long is ended, and counts as failed', async () => {
  const w = world()
  w.says({ text: 'late', ms: 20_000 })
  const began = Date.now()
  const { why } = await check({ ...w.who, wait: true, killMs: 500 })
  assert.match(why, /no answer/)
  assert.ok(Date.now() - began < 10_000)
  assert.equal(w.record().running, null)
})

test('the points are read from a tidy ending and from an untidy one, and the rest stays word for word', () => {
  assert.deepEqual(parse('**1.** They want kites.\n  - cheap: paint\n\nPOINT: Drop the glue rule.\nPOINT: Is the shop open?\nAGAIN: P4\nRUN: good work, two pieces left.'),
    { text: '**1.** They want kites.\n  - cheap: paint', points: [{ text: 'Drop the glue rule.', again: null }, { text: 'Is the shop open?', again: 'P4' }], line: 'good work, two pieces left.' })
  const untidy = parse('Prose: point by point.\n\n---\n```\n1. **POINT:** Drop the\nglue rule.\n   - **AGAIN: p2**\n* POINT 2: "Sell the kites." (AGAIN: P3)\n**POINT**: c\nPOINT: d\n> **RUN:** wandering: glue.\n```\n')
  assert.equal(untidy.text, 'Prose: point by point.')
  assert.deepEqual(untidy.points, [{ text: 'Drop the glue rule.', again: 'P2' }, { text: 'Sell the kites.', again: 'P3' }, { text: 'c', again: null }])
  assert.equal(untidy.line, 'wandering: glue.')
  assert.deepEqual(parse('All makes sense.\n\nPOINT: none\nAGAIN: none'), { text: 'All makes sense.', points: [], line: null })
  assert.deepEqual(parse('No block.\n\n---'), { text: 'No block.\n\n---', points: [], line: null })
})

test('no check starts while nothing is new, and the lines LCW writes about its own checks are not new', async () => {
  const w = world()
  await w.reading('POINT: Drop the glue rule.')
  answer({ ...w.who, id: 'P1', how: 'acted', text: 'dropped it – für immer' })
  settle({ ...w.who, id: 'P1', how: 'carry' })
  assert.match((await check(w.who)).why, /nothing is new/)
  assert.equal(fs.statSync(w.run.paths.ledger).size, w.record().checks[0].ledgerBytes)
  w.work('task 2: done')
  assert.equal((await check({ ...w.who, wait: true })).started, true)
})

test('no check starts for a run that is paused, stopped, finished or at its mark, or after 12 in a day', async () => {
  const w = world()
  const now = Date.now()
  for (const status of ['paused', 'stopped', 'finished']) {
    w.save({ status })
    assert.match((await check(w.who)).why, new RegExp(status))
  }
  w.save({ markPercent: 50 })
  fs.writeFileSync(`${w.home}/usage.json`, JSON.stringify({ at: now, seen: now, sevenDay: { percentUsed: 60, resetsAt: new Date(now + 48 * HOUR).toISOString() } }))
  assert.match((await check(w.who)).why, /mark/)
  fs.rmSync(`${w.home}/usage.json`)
  const checks = Array.from({ length: 12 }, (_, i) => ({ n: i + 1, kind: i % 2 ? 'ask' : 'judge', startedAt: new Date(now - 23 * HOUR).toISOString(), endedAt: 'x', ok: true, ledgerBytes: 0 }))
  w.keep({ checks })
  assert.match((await check(w.who)).why, /12 in the last 24 hours/)
  assert.match((await ask({ ...w.who, question: 'glue?' })).why, /12 in the last 24 hours/)
  assert.deepEqual(w.got(), [])
  assert.deepEqual(w.ledger(), [])
  assert.equal((await check({ ...w.who, now: now + 2 * HOUR, wait: true })).n, 13)
})

test('a Claude Code too old for a reader means no checks, said once, and a newer one ends that', async () => {
  const w = world()
  w.says({ version: '2.1.352' })
  await check(w.who)
  assert.match((await check(w.who)).why, /2\.1\.352 is too old/)
  assert.match(w.record().off, /too old/)
  assert.equal(w.ledger().length, 1)
  w.says({ version: '2.2.0', text: 'Fine.' })
  assert.equal((await check({ ...w.who, wait: true })).text, 'Fine.')
  assert.equal(w.record().off, null)
})

test('of two processes that start a check at the same moment, one does', async () => {
  const w = world()
  w.says({ text: 'Fine.', ms: 1500 })
  const code = `const m = await import(${JSON.stringify(MODULE)}); console.log(JSON.stringify(await m.check({ run: m.runAt(${JSON.stringify(w.run.dir)}), sessionId: 's1' })))`
  const both = await Promise.all([1, 2].map(() => new Promise((done) => {
    let out = ''
    spawn(process.execPath, ['--input-type=module', '-e', code]).on('close', () => done(JSON.parse(out))).stdout.on('data', (d) => { out += d })
  })))
  assert.deepEqual(both.map((r) => r.started).sort(), [false, true])
  assert.match(both.find((r) => !r.started).why, /running/)
  await until(() => !w.record().running)
  assert.equal(w.got().length, 1)
})

test('a reader whose process is gone, or that is older than it can be, gives up its place', async () => {
  for (const [pid, at] of [[spawnSync('true').pid, Date.now()], [process.pid, Date.now() - HOUR]]) {
    const w = world()
    const startedAt = new Date(at).toISOString()
    w.keep({ checks: [{ n: 1, kind: 'check', startedAt, endedAt: null, ok: null, ledgerBytes: 9999 }], running: { pid, n: 1, at: startedAt } })
    assert.equal((await check({ ...w.who, wait: true })).n, 2)
    assert.deepEqual(w.record().checks.map((c) => c.ok), [false, true])
  }
})

test('a question waits for the check that is running, and is read with the person\'s words and no earlier points', async () => {
  const w = world()
  w.typed('the kites can be bought again in minutes')
  await w.reading('POINT: Drop the glue rule.')
  w.work('task 2: done')
  w.says({ text: 'Yes, buy them.', ms: 300 })
  await check(w.who)
  const { ok, text } = await ask({ ...w.who, question: 'Repair the kites or buy new ones?' })
  assert.deepEqual([ok, text], [true, 'Yes, buy them.'])
  const [, second, third] = w.record().checks
  assert.ok(third.startedAt >= second.endedAt)
  assert.match(w.file(3), /# The question\s+Repair the kites or buy new ones\?[\s\S]*bought again in minutes/)
  assert.doesNotMatch(w.file(3), /glue rule/)
  assert.deepEqual(w.record().ready, [2])
})

test('a judge of two sides is given what each says', async () => {
  const w = world()
  w.says('The first is right.')
  assert.equal((await judge({ ...w.who, sides: 'A: glue. B: string.' })).text, 'The first is right.')
  assert.match(w.file(1), /two sides say\s+A: glue\. B: string\./)
})

test('an answer in the person\'s words is looked up, and one they never said counts as the builder\'s own', async () => {
  const w = world()
  w.typed('please keep the long tails, they fly better')
  await w.reading('POINT: Drop the long tails.')
  const kept = answer({ ...w.who, id: 'p1', how: 'words', text: 'Keep the long tails' })
  assert.deepEqual([kept.second, kept.point.answer.how, kept.point.answer.found.text], [false, 'words', 'please keep the long tails, they fly better'])
  w.says('The reader is right.')
  const not = answer({ ...w.who, id: 'P1', how: 'words', text: 'tails are sacred to me' })
  assert.deepEqual([not.second, not.point.answer.how, not.point.answer.text], [true, 'own', 'tails are sacred to me'])
  assert.match(not.note, /did not find[\s\S]*outside answer P1 words/)
  await until(() => w.record().ready.length)
})

test('a fact counts with what shows it, and without that as the builder\'s own', async () => {
  const w = world()
  await w.reading('POINT: Drop the long tails.')
  const fact = answer({ ...w.who, id: 'P1', how: 'fact', text: 'short tails fall', shown: 'wind.log' })
  assert.deepEqual([fact.second, fact.point.answer.how, fact.point.answer.shown], [false, 'fact', 'wind.log'])
  const bare = answer({ ...w.who, id: 'P1', how: 'fact', text: 'short tails fall' })
  assert.deepEqual([bare.second, bare.point.answer.how], [true, 'own'])
  assert.match(bare.note, /--shown/)
  await until(() => w.record().ready.length)
})

test('a point turned down for an own reason goes to a second reader, with the first reading and that reason whole', async () => {
  const w = world()
  await w.reading('The tails are your rule.\n\nPOINT: Drop the long tails.')
  w.says('The builder is wrong.')
  const reason = `we settled on tails: ${'a long reason. '.repeat(60)}the end`
  assert.equal(answer({ ...w.who, id: 'P1', how: 'own', text: reason }).second, true)
  await until(() => w.record().ready.length)
  const { checks, ready, points } = w.record()
  assert.deepEqual([checks[1].kind, checks[1].point, ready, points.length], ['judge', 'P1', [2], 1])
  assert.equal(show({ ...w.who, n: 2 }), 'The builder is wrong.')
  assert.ok(w.file(2).includes('The tails are your rule.') && w.file(2).includes(reason))
  assert.ok(w.ledger().some((l) => l.endsWith('the end')))
})

test('the next reader is given earlier points with the words or fact that answered them, never the builder\'s sentences', async () => {
  const w = world()
  w.typed('please keep the long tails, they fly better')
  await w.reading('POINT: Drop the tails.\nPOINT: Drop the glue.\nPOINT: Drop the paint.')
  answer({ ...w.who, id: 'P1', how: 'words', text: 'keep the long tails' })
  answer({ ...w.who, id: 'P2', how: 'acted', text: 'BUILDER SAYS glue is gone' })
  await w.reading('POINT: Drop the string.')
  w.says('No.')
  answer({ ...w.who, id: 'P3', how: 'own', text: 'BUILDER SAYS paint is needed' })
  await until(() => w.record().ready.length)
  answer({ ...w.who, id: 'P4', how: 'fact', text: 'string holds the kite', shown: 'knot.txt' })
  await w.reading('Fine.')
  const { n } = w.record().checks.at(-1)
  const earlier = w.file(n).slice(w.file(n).indexOf('- P1 ('))
  assert.match(earlier, /P1 .*Drop the tails\.\n.*they fly better/)
  assert.match(earlier, /P4 .*Drop the string\.\n.*string holds the kite.*knot\.txt/)
  assert.doesNotMatch(w.file(n), /BUILDER SAYS/)
})

test('a point made again says of which one, and one the person let carry on is not raised again', async () => {
  const w = world()
  await w.reading('POINT: Drop the glue.')
  await w.reading('POINT: The glue is still there.\nAGAIN: P1\nPOINT: Drop the paint.\nAGAIN: P77')
  assert.deepEqual(w.record().points.map((p) => [p.id, p.again]), [['P1', null], ['P2', 'P1'], ['P3', null]])
  settle({ ...w.who, id: 'P2', how: 'carry' })
  await w.reading('POINT: Glue!\nAGAIN: P1\nPOINT: Drop the string.')
  assert.deepEqual(w.record().points.map((p) => p.text).slice(3), ['Drop the string.'])
  assert.match(w.file(3), /do not make them again: P2, P1/)
})

test('what the person decided is kept in their words and shown, and an unknown point changes nothing', async () => {
  const w = world()
  await w.reading('POINT: Drop the glue.')
  assert.match(show(w.who), /P1 .*Drop the glue\.\n +open[\s\S]*outside answer/)
  settle({ ...w.who, id: 'P1', how: 'words', text: 'glue only the red ones' })
  assert.match(show(w.who), /the person: answered: glue only the red ones/)
  const before = w.record()
  assert.equal(answer({ ...w.who, id: 'P9', how: 'acted', text: 'x' }).point, null)
  assert.equal(settle({ ...w.who, id: 'P9', how: 'stop' }).point, null)
  assert.deepEqual(w.record(), before)
  await w.reading('Fine.')
  assert.match(w.file(2), /glue only the red ones/)
})

test('at 5 hours, at 20 and each further 24 a check also answers for the whole run, once for each', async () => {
  const w = world()
  const asked = async (hours) => {
    w.save({ createdAt: Date.now() - hours * HOUR - 60_000 })
    w.run.state = runAt(w.run.dir).state
    await w.reading('Fine.\n\nRUN: good work, two pieces left.')
    return /RUN:/.test(w.got().at(-1).input)
  }
  assert.equal(await asked(4), false)
  assert.equal(await asked(6), true)
  assert.equal(w.record().whole.line, '6 hours in: good work, two pieces left.')
  assert.equal(await asked(19), false)
  assert.equal(await asked(43), true)
  assert.equal(await asked(45), true)
  assert.equal(await asked(50), false)
  assert.match(w.record().whole.line, /^Day 2: /)
})

test('a session with no run is read too, its records kept by its id', async () => {
  const w = world()
  w.typed('sell kites in pairs')
  const { text } = await check({ sessionId: 's1', wait: true })
  assert.equal(text, 'It all makes sense.')
  assert.equal(path.dirname(placeOf({ sessionId: 's1' })), `${w.home}/outside`)
  assert.match(w.got()[0].input, /sell kites in pairs/)
  assert.match((await check({ sessionId: 's1' })).why, /nothing is new/)
})

test('a run whose records cannot be written gets a plain answer and no error', async () => {
  const w = world()
  fs.writeFileSync(placeOf(w.who), 'a file where the folder should be')
  const { started, why } = await check(w.who)
  assert.equal(started, false)
  assert.ok(why)
  assert.ok(answer({ ...w.who, id: 'P1', how: 'acted', text: 'x' }).note)
  assert.equal(settle({ ...w.who, id: 'P1', how: 'carry' }).point, null)
  assert.equal(show(w.who), 'No outside reading yet.')
})
