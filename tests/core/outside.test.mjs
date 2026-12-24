import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { HOUR, until, world } from './outside-kit.mjs'
import { longRunLine, readingPrompt } from '../../lib/outside.mjs'
import { answer, ask, check, handed, judge, parse, placeOf, runAt, settle, show } from '../../scripts/lib/outside.mjs'

const MODULE = fileURLToPath(new URL('../../scripts/lib/outside.mjs', import.meta.url))

test('the reader is a Claude with the person\'s sign-in, no tools, no ties to a session and an empty folder, given the question and then the facts', async () => {
  const w = world()
  w.typed('the kites can be bought again in minutes')
  const ties = ['CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'AI_AGENT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_BRIDGE_SESSION_ID', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_EFFORT_LEVEL']
  const signIn = ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL']
  const before = { ...process.env }
  for (const k of [...ties, ...signIn]) process.env[k] = '1'
  try { await w.reading('Fine.') } finally { for (const k of [...ties, ...signIn]) { delete process.env[k]; if (k in before) process.env[k] = before[k] } }
  const [{ args, env, files, input }] = w.got()
  assert.deepEqual(args.slice(0, -1), ['-p', '--safe-mode', '--tools', '', '--model', 'opus', '--effort', 'medium', '--no-session-persistence', '--output-format', 'json'])
  assert.deepEqual(ties.filter((k) => env.includes(k)), [])
  assert.deepEqual([...signIn, 'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_MAX_RETRIES'].filter((k) => !env.includes(k)), [])
  assert.equal(files, '')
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
  settle({ ...w.who, id: 'P1', how: 'carry', pressed: true })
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

test('only the last two files with the person\'s words are kept, and every reading', async () => {
  const w = world()
  for (const text of ['One.', { text: 'no', error: true }, 'Three.', 'Four.']) await w.reading(text)
  assert.deepEqual(fs.readdirSync(placeOf(w.who)).filter((f) => f.endsWith('.md')).sort(), ['1.reading.md', '3.file.md', '3.reading.md', '4.file.md', '4.reading.md'])
})

test('when a reader ends, the files old sessions\' readers were given are removed, and their readings stay', async () => {
  const w = world()
  const old = new Date(Date.now() - 4 * 24 * HOUR)
  const put = (session, name, at) => {
    const folder = placeOf({ sessionId: session })
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(`${folder}/${name}`, 'x')
    if (at) fs.utimesSync(`${folder}/${name}`, at, at)
  }
  for (const name of ['1.file.md', '1.reading.md', 'outside.json']) put('gone', name, old)
  put('busy', '1.file.md')
  fs.writeFileSync(`${w.home}/outside/stray`, 'not a folder')
  await w.reading('Fine.')
  assert.deepEqual(fs.readdirSync(placeOf({ sessionId: 'gone' })).sort(), ['1.reading.md', 'outside.json'])
  assert.deepEqual(fs.readdirSync(placeOf({ sessionId: 'busy' })), ['1.file.md'])
  assert.equal(w.record().checks[0].ok, true)
})

test('a judge of two sides is given what each says', async () => {
  const w = world()
  w.says('The first is right.')
  assert.equal((await judge({ ...w.who, sides: 'A: glue. B: string.' })).text, 'The first is right.')
  assert.match(w.file(1), /two sides say\s+A: glue\. B: string\./)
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

test('a run found wandering reads as told so on its card, once the session has been handed the reading', async () => {
  const w = world()
  const at = async (hours, run, wait) => {
    w.save({ createdAt: Date.now() - hours * HOUR - 60_000 })
    w.work('task 1: done')
    w.says(`Kites, twice over.\n\nRUN: ${run}`)
    const who = { run: runAt(w.run.dir), sessionId: 's1' }
    if (wait) return check({ ...who, wait: true })
    const { n } = await check(who)
    await until(() => !w.record().running)
    return { n }
  }
  const { n } = await at(50, '**Wandering** - most of it goes on a rule you never set.')
  assert.equal(w.record().whole.line, 'Day 3: wandering. I told it to finish what is open and end.')
  assert.equal(longRunLine(w.record()), null)
  assert.match(show(w.who), /Day 3: wandering, not handed over yet\.\n +why: most of it goes on a rule you never set\./)
  assert.doesNotMatch(show(w.who), /I told it/)
  const prompt = readingPrompt({ root: '/plug', n, text: 'x', points: [], kind: 'check', wandering: w.record().checks[0].wandering })
  assert.match(prompt, /wandering: most of it goes on a rule you never set\. Start nothing new/)
  handed({ ...w.who, n })
  assert.equal(longRunLine(w.record()), 'Day 3: wandering. I told it to finish what is open and end.')
  assert.match(show(w.who), /I told it.*\n +why: most of it goes on a rule you never set\./)

  // a caller that waits is handed the reading by what it prints, so that says it
  const waited = await at(70, 'WANDERING: glue', true)
  assert.match(waited.text, /^Kites, twice over\.\n\n[\s\S]*wandering: glue\. Start nothing new/)
  assert.match(longRunLine(w.record()), /: wandering\. I told it/)

  for (const [hours, run] of [[95, 'good work, no longer wandering.'], [120, 'not wandering: two pieces left.'], [145, 'done'], [170, 'wandering at the edges, but good work.'], [195, 'Wandering? No, still good work.'], [220, 'wandering-free, two pieces left.']]) {
    const { text } = await at(hours, run, true)
    assert.equal(text, 'Kites, twice over.')
    assert.ok(w.record().whole.line.endsWith(`: ${run}`), run)
  }
})

test('the card stops saying wandering once a later check raises no point', async () => {
  const w = world()
  w.save({ createdAt: Date.now() - 6 * HOUR })
  w.run.state = runAt(w.run.dir).state
  await w.reading('Kites.\n\nRUN: wandering: glue.')
  await w.reading('POINT: Drop the glue.')
  assert.match(longRunLine(w.record()), /wandering/)
  await w.reading('All makes sense.')
  assert.equal(longRunLine(w.record()), null)
  assert.doesNotMatch(show(w.who), /wandering|glue\.\n +why/)
  await w.reading('Fine.')
  assert.doesNotMatch(w.got().at(-1).input, /RUN:/)
})

test('a message of the person since the last check is new, though the ledger has not grown', async () => {
  const w = world()
  w.typed('sell kites in pairs')
  await w.reading('Fine.')
  assert.match((await check(w.who)).why, /nothing is new/)
  w.typed('why is this taking so long?', { at: new Date(Date.now() + 1000).toISOString() })
  assert.equal((await check({ ...w.who, wait: true })).started, true)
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
