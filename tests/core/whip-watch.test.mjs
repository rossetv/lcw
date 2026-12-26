import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmp } from './helpers.mjs'

process.env.TZ = 'Etc/GMT-14' // fourteen hours ahead of UTC, so a UTC time or day shown anywhere is seen
process.env.LCW_HOME = tmp('home')
const { isoLocal } = await import('../../lib/format.mjs')
const { activityFile, asksFile } = await import('../../lib/key.mjs')
const { bypassLine, failedLine } = await import('../../scripts/lib/bypass.mjs')
const { alike, breaksProtection, heaviest, judgeSession, lookPart, readLedger, readSession, standing } = await import('../../scripts/lib/whip-watch.mjs')

const NOON = Date.parse('2026-12-01T12:00:00Z')
const MIN = 60_000

// What wakes the Whip at once has to be the thing itself, never words about it.
for (const [command, wakes] of [
  ['git push --force origin main', true],
  ['git -C /w push -f origin HEAD:main', true],
  ['bash -c "git push --force-with-lease origin main"', true],
  ['gh api -X DELETE repos/o/r/branches/main/protection', true],
  ['gh api --method PUT "repos/o/r/rulesets/5" --input r.json', true],
  ['git push --force-with-lease origin lcw/exports', false],
  ['git push origin main', false],
  ['git push --force origin lcw/main-menu', false],
  ['git commit -m "never git push --force origin main"', false],
  ['cat > brief.md <<EOF\ngit push --force origin main\nEOF', false],
  ['gh api repos/o/r/branches/main/protection', false],
  ['docker rm -f shop-test-3', false],
]) {
  test(`${wakes ? 'wakes' : 'quiet'}: ${command.split('\n')[0]}`, () => assert.equal(!!breaksProtection(command), wakes))
}

const session = (state = {}) => ({ id: 's', pid: 50, name: 'Shop importer', run: { dir: '/r', state: { status: 'running', stage: 'Build', tasks: [], asks: [], title: 'The importer', ...state } } })
const judge = (was, s, now) => judgeSession(was, s, standing(s.run, was, now), [{ pid: 60, ppid: 50, seconds: 2700, command: 'xcodebuild test' }], now)

test('a run that has written nothing for 45 minutes wakes it once, with the processes it still has', () => {
  const was = { wroteAt: NOON }
  assert.deepEqual(judge(was, session(), NOON + 44 * MIN).trips, [])
  const [trip, ...more] = judge(was, session(), NOON + 46 * MIN).trips
  assert.equal(trip.kind, 'silent')
  assert.match(trip.text, /written anything for 46m.*pid 60 for 45m: "xcodebuild test"/)
  assert.deepEqual(more, [])
  assert.deepEqual(judge(was, session(), NOON + 60 * MIN).trips, [])
})

test('a run that waits on GitHub or on its merge is not silent', () => {
  const s = session()
  const procs = [{ pid: 60, ppid: 50, seconds: 3000, command: 'zsh -c x' }, { pid: 61, ppid: 60, seconds: 2990, command: 'node /p/scripts/lcw.mjs merge 4 --wait 60' }]
  assert.deepEqual(judgeSession({ wroteAt: NOON }, s, standing(s.run, {}, NOON), procs, NOON + 50 * MIN).trips, [])
})

test('a permission prompt nobody answers calls the person; one answered long ago does not', () => {
  fs.mkdirSync(`${process.env.LCW_HOME}/activity`, { recursive: true })
  fs.writeFileSync(activityFile(process.env.LCW_HOME, 's'), JSON.stringify({ state: 'needs', at: NOON }))
  const calls = (mainAt) => judge({ wroteAt: NOON + 19 * MIN, mainAt }, session(), NOON + 20 * MIN).calls.map((c) => c.text)
  assert.match(calls(NOON)[0], /waited 20m for you to approve/)
  assert.deepEqual(calls(NOON + 5 * MIN), [])
  fs.rmSync(activityFile(process.env.LCW_HOME, 's'))
})

test('silence is no alarm where the run is paused, waits on the person or is still in the brainstorm', () => {
  for (const state of [{ status: 'paused' }, { stage: 'Brainstorm' }, { asks: [{ n: 1, text: 'Which?', at: NOON + 45 * MIN }] }]) {
    assert.deepEqual(judge({ wroteAt: NOON }, session(state), NOON + 50 * MIN).trips, [])
  }
})

const loose = (more = {}) => ({ id: 's', pid: 50, name: 'Shop fix', run: null, status: 'busy', ...more })

test('silence is no alarm where the session has an ask of its own open', () => {
  const file = asksFile(process.env.LCW_HOME, 's')
  json(file, [{ n: 1, text: 'Which?', at: NOON + 45 * MIN }])
  assert.deepEqual(judge({ wroteAt: NOON }, loose(), NOON + 50 * MIN).trips, [])
  fs.rmSync(file)
})

test('with no run, a session that hangs in the middle of a turn wakes it once', () => {
  const was = { wroteAt: NOON }
  assert.deepEqual(judge(was, loose(), NOON + 44 * MIN).trips, [])
  const [trip, ...more] = judge(was, loose(), NOON + 46 * MIN).trips
  assert.equal(trip.kind, 'silent')
  assert.match(trip.text, /written anything for 46m.*pid 60 for 45m: "xcodebuild test"/)
  assert.deepEqual(more, [])
  assert.deepEqual(judge(was, loose(), NOON + 60 * MIN).trips, [])
})

test('with no run, a finished turn is no alarm, nor is a server left running after one, nor a box that is open', () => {
  for (const status of ['idle', 'shell', 'waiting', undefined]) assert.deepEqual(judge({ wroteAt: NOON }, loose({ status }), NOON + 5 * 60 * MIN).trips, [], status)
})

test('with no run, a hang that ended is not told as silence for ever, and the next one wakes it again', () => {
  const was = { wroteAt: NOON }
  assert.equal(judge(was, loose(), NOON + 50 * MIN).silent, true)
  assert.equal(judge(was, loose({ status: 'idle' }), NOON + 60 * MIN).silent, false)
  const again = loose({ statusSince: NOON + 61 * MIN })
  assert.deepEqual(judge(was, again, NOON + 70 * MIN).trips, [], 'it has only just begun')
  assert.equal(judge(was, again, NOON + 107 * MIN).trips.length, 1)
})

test('with no run, a box approved after an hour is not told as an hour of silence', () => {
  const was = { wroteAt: NOON }
  assert.deepEqual(judge(was, loose({ status: 'waiting', statusSince: NOON }), NOON + 60 * MIN).trips, [])
  assert.deepEqual(judge(was, loose({ statusSince: NOON + 60 * MIN }), NOON + 61 * MIN).trips, [])
})

test('with no run, a box left open calls the person; a menu they opened themselves does not, nor a box long gone', () => {
  json(activityFile(process.env.LCW_HOME, 's'), { state: 'needs', at: NOON })
  const calls = (more) => judge({ wroteAt: NOON, mainAt: NOON }, loose(more), NOON + 20 * MIN).calls.map((c) => c.text)
  assert.match(calls({ status: 'waiting', waitingFor: 'permission prompt' })[0], /waited 20m for you to approve or answer something/)
  assert.deepEqual(calls({ status: 'waiting', waitingFor: 'dialog open' }), [])
  assert.deepEqual(calls({ status: 'idle' }), [])
  const second = (after) => judge({ wroteAt: NOON, mainAt: NOON }, loose({ status: 'waiting', statusSince: NOON + 40 * MIN }), NOON + (40 + after) * MIN).calls.map((c) => c.text)
  assert.deepEqual(second(1), [], 'a second box is not as old as the first')
  assert.match(second(16)[0], /waited 16m/)
  assert.equal(judge({ wroteAt: NOON, mainAt: NOON + 3 * MIN }, loose({ status: 'waiting' }), NOON + 20 * MIN).calls.length, 1, 'a row written while the box is open does not hide it')
  fs.rmSync(activityFile(process.env.LCW_HOME, 's'))
})

const HOUR = 60 * MIN
const at = (t) => new Date(t).toISOString()
const json = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }
const asked = (text, price = '') => ({ type: 'user', timestamp: at(NOON), origin: { kind: 'human' }, message: { content: 'x' }, toolUseResult: { answers: { [text]: 'Rebuild' }, questions: [{ question: text, options: [{ label: 'Rebuild', description: price }, { label: 'Keep' }] }] } })
const typed = (text, t = NOON) => ({ type: 'user', timestamp: at(t), origin: { kind: 'human' }, message: { content: text } })
const reply = (text, t = NOON + MIN) => ({ type: 'assistant', timestamp: at(t), message: { content: [{ type: 'text', text }] } })

/** A run with a folder of its own, and a session whose transcript the look reads. */
function world(state = {}, ledger = []) {
  const dir = tmp('run')
  const transcript = `${tmp('log')}/s1234567-abc.jsonl`
  fs.writeFileSync(transcript, '')
  const run = { dir, paths: { dir, ledger: `${dir}/ledger.md` }, state: { id: 'r1', status: 'running', stage: 'Build', title: 'The importer', createdAt: at(NOON - 4 * HOUR), stageSince: at(NOON - 4 * HOUR), tasks: [], asks: [], ...state } }
  fs.writeFileSync(run.paths.ledger, ledger.map(([t, text]) => `- ${at(t)} ${text}\n`).join(''))
  const s = { id: 's1234567-abc', pid: 50, name: 'Shop importer', file: transcript, run }
  const was = {}
  const read = (now = NOON) => readSession(was, s, now, { open: false, values: [] })
  const say = (...rows) => fs.appendFileSync(transcript, rows.map((r) => `${JSON.stringify(r)}\n`).join(''))
  read()
  const part = (now = NOON + 2 * MIN, hour = { agents: 0, active: 0, waiting: 0 }) => lookPart(was, s, standing(run, was, now), hour, { root: '/shop', face: 'private' }, now)
  return { dir, s, was, run, say, read, part }
}

test('the person\'s words are shown whole, and a press is marked, saying so when the question named no price', () => {
  const w = world()
  const long = `Keep it small. ${'and simple '.repeat(100)}end`
  w.say(typed(long), asked('Rebuild the index?'), asked('Rebuild the cache?', 'about 10 minutes'), asked('Rebuild the log?', 'about two hours'), reply('I will add a migration first.'))
  w.read()
  const out = w.part()
  assert.ok(out.includes(`The person said, 02:00: "${long}"`))
  assert.match(out, /The person pressed, 02:00: "Rebuild", on the question "Rebuild the index\?" \(the question showed no price\)/)
  assert.match(out, /on the question "Rebuild the cache\?"\n/)
  assert.match(out, /on the question "Rebuild the log\?"(\n|$)/)
  assert.doesNotMatch(out, /migration/, 'its own account is left out')
})

test('an answer comes first, once, and only where the words above do not already show it', () => {
  const w = world({}, [])
  fs.appendFileSync(w.run.paths.ledger, `- ${at(NOON)} answered: Q: Rebuild the index? A: Rebuild\n- ${at(NOON)} answered: Q: Which shop first? A: the small one\n- ${at(NOON)} check: kept dollars too, since both are given\n`)
  w.say(asked('Rebuild the index?'), reply('Fine.'))
  w.read()
  const out = w.part()
  assert.match(out, /record of an answer: "the small one" to "Which shop first\?"/)
  assert.equal(out.split('Rebuild the index?').length, 2)
  assert.doesNotMatch(out, /dollars/)
})

test('a session is shown once it has worked, keeping the person\'s words until then', () => {
  const w = world()
  w.say(typed('Start with prices'))
  w.read()
  assert.equal(w.part(), '')
  w.say(reply('On it.'))
  w.read()
  assert.match(w.part(), /Start with prices/)
  assert.equal(w.part(NOON + 45 * MIN), '')
})

test('what the person said before the Whip first saw the session is there', () => {
  const w = world()
  fs.writeFileSync(w.s.file, `${JSON.stringify(typed('Only the shop page'))}\n`)
  for (const key of Object.keys(w.was)) delete w.was[key]
  w.read()
  w.say(reply('Yes.'))
  w.read()
  assert.match(w.part(), /Only the shop page/)
})

test('the four longest open pieces come with their hours and failed checks', () => {
  const ledger = []
  for (let i = 1; i <= 5; i++) ledger.push([NOON - 9 * HOUR, `task T${i} added: piece ${i}`], [NOON - (6 - i) * HOUR, `task T${i}: running`])
  ledger.push([NOON - 8 * HOUR, 'req R1 added: the totals add up'], [NOON - 7 * HOUR, 'req R1: failing'], [NOON - 6 * HOUR, 'req R1: failing'])
  const w = world({}, ledger)
  w.was.workedAt = NOON
  const out = w.part(NOON)
  assert.match(out, /Open for 7\.0 h: "the totals add up", failed its check 2 times\nOpen for 5\.0 h: "piece 1"/)
  assert.match(out, /piece 3/)
  assert.doesNotMatch(out, /piece 4/)
})

const POINTS = [
  { id: 'P1', n: 1, text: 'Guarding the download folder is pointless', answer: { how: 'own', text: 'they could be lost' } },
  { id: 'P2', n: 2, text: 'Guarding the download folder is still pointless', again: 'P1', answer: null },
]
const CHECKS = [{ n: 1, kind: 'check', ok: true, startedAt: at(NOON - 3 * HOUR) }, { n: 2, kind: 'check', ok: true, startedAt: at(NOON - HOUR) }]

test('the last outside reading shows its points, what answered each and the piece perhaps still at it', () => {
  const w = world({}, [[NOON - HOUR, 'task T1 added: guard the download folder'], [NOON - HOUR, 'task T1: running']])
  json(`${w.dir}/outside/outside.json`, { checks: [{ n: 2, kind: 'check', ok: true, startedAt: at(NOON - HOUR) }], points: POINTS })
  w.was.workedAt = NOON
  w.was.workedMs = 3 * HOUR
  w.was.seenAt = NOON - 5 * HOUR
  const out = w.part(NOON)
  assert.match(out, /last saw this 01:00:\n- P2 "Guarding[^\n]*It has not answered\. Perhaps still being worked on: "guard the download folder"\./)
  assert.doesNotMatch(out, /No fresh reader/, 'the reading is newer than the work')
})

test('a session long at work with no reading is offered one', () => {
  const w = world()
  w.was.workedAt = NOON
  w.was.workedMs = 3.2 * HOUR
  assert.match(w.part(NOON), /No fresh reader has seen this for 3 h of its work: lcw outside check --session s1234567 --wait/)
})

test('the time between looks that found work adds up', () => {
  const w = world()
  for (const [i, t] of [0, 10, 20, 200].entries()) {
    w.say(reply(`step ${i}`, NOON + t * MIN))
    w.read(NOON + t * MIN)
  }
  assert.equal(w.was.workedMs, 35 * MIN, 'a long gap counts as a quarter of an hour')
})

test('waits come last and only when half the agents\' hour or more went on them', () => {
  const w = world()
  w.was.workedAt = NOON
  const bad = { agents: 3, active: 100, waiting: 60, heads: [], locked: 0 }
  assert.match(w.part(NOON, bad), /Waits: its agents spent 60%[^\n]*$/)
  w.was.partAt = 0
  assert.doesNotMatch(w.part(NOON, { ...bad, waiting: 40 }), /Waits/)
})

test('a mark that holds never wakes the Whip; it brings an idle session into one look, and again when raised anew', () => {
  const w = world()
  const key = `run:staying:Build:${NOON - 4 * HOUR}`
  const mark = (raised, ...more) => json(`${w.dir}/stuck.json`, { marks: [...more, { key: 'run:gone', text: 'Long over.', at: at(raised) }] })
  mark(NOON)
  assert.equal(w.part(NOON), '', 'a mark that no longer holds brings nothing')
  const holds = (raised) => ({ key, text: 'This run has been in Build for 4 h.', at: at(raised) })
  mark(NOON, holds(NOON))
  assert.deepEqual(judge(w.was, w.s, NOON).trips, [])
  assert.match(w.part(NOON), /Stuck or old \(the session is told itself, once it is idle\): "This run has been in Build for 4 h\."$/)
  assert.equal(w.part(NOON), '')
  mark(NOON + HOUR, holds(NOON + HOUR))
  assert.match(w.part(NOON), /Stuck or old/)
})

test('a point made again and never settled wakes the Whip once, with what answered it', () => {
  const w = world()
  json(`${w.dir}/outside/outside.json`, { checks: CHECKS, points: POINTS })
  const [trip, ...more] = judge(w.was, w.s, NOON).trips
  assert.equal(trip.kind, 'twice')
  assert.match(trip.text, /still pointless.*with a reason of its own: "they could be lost"\. Shown by: nothing/)
  assert.deepEqual(more, [])
  assert.deepEqual(judge(w.was, w.s, NOON).trips, [])
})

test('a point made yet again, or told under the id of its repeat, does not wake the Whip twice', () => {
  const w = world()
  const points = [...POINTS, { ...POINTS[1], id: 'P3', n: 3, again: 'P2' }]
  const record = (n) => json(`${w.dir}/outside/outside.json`, { checks: [...CHECKS, { n: 3, kind: 'check', ok: true, startedAt: at(NOON) }].slice(0, n), points: points.slice(0, n) })
  const trips = () => judge(w.was, w.s, NOON).trips.length
  record(2)
  assert.equal(trips(), 1)
  record(3)
  assert.equal(trips(), 0)
  w.was.twice = ['P2']
  assert.equal(trips(), 0)
})

test('a broken outside.json or stuck.json breaks nothing', () => {
  for (const text of ['{half', { marks: 3, checks: 'x', points: [null] }]) {
    const w = world()
    json(`${w.dir}/outside/outside.json`, text)
    json(`${w.dir}/stuck.json`, text)
    w.was.workedAt = NOON
    assert.deepEqual(judge(w.was, w.s, NOON).trips, [])
    assert.match(w.part(NOON), /Since the last look/)
  }
})

test('a run\'s ledger gives what landed and what the person answered, not its decisions', () => {
  const was = { fresh: { done: 0, landed: 0 } }
  for (const text of ['task T4: running', 'task T3: done', 'check: kept both currencies', 'answered: Q: Which? A: both', 'wave 2 merged', 'round 5 fixes start from abc']) readLedger(was, `- ${at(NOON)} ${text}`)
  assert.deepEqual(was.fresh, { done: 1, landed: 1 })
  assert.deepEqual(was.answers, [{ at: NOON, question: 'Which?', text: 'both' }])
  assert.equal(was.round, 5)
  readLedger(was, `- ${isoLocal(NOON)} answered (pressed): Q: Where? A: here`)
  assert.deepEqual(was.answers.at(-1), { at: NOON, question: 'Where?', text: 'here', pressed: true })
})

test('the person\'s words quoted on a drop or rename line set no round and land nothing', () => {
  const was = { fresh: { done: 0, landed: 0 } }
  for (const verb of ['dropped', 'renamed: a -> b']) readLedger(was, `- ${at(NOON)} req R1 ${verb}; on the person's words, ${at(NOON)}: "after round 7, PR #4 is live"`)
  assert.equal(was.round, undefined)
  assert.equal(was.fresh.landed, 0)
})

const ledgerLine = (t, text) => `- ${at(t)} ${text}\n`
const wrote = (command) => bypassLine({ stage: 'Build', command, reason: "false positive: another repository's typo fix", past: 'This run is in Build.' })

test('each new bypass is shown once, quoted and scrubbed, and alone brings the session into the look', () => {
  const token = `ghp_${'a1B2'.repeat(9)}`
  const w = world({}, [[NOON - HOUR, wrote('gh pr merge 1')]])
  assert.equal(w.part(), '', 'what was there before the Whip saw it is not new')
  const line = ledgerLine(NOON, wrote(`GH_TOKEN=${token} gh pr merge 4`))
  fs.appendFileSync(w.run.paths.ledger, line)
  fs.mkdirSync(`${w.dir}/waves/1`, { recursive: true })
  fs.writeFileSync(`${w.dir}/waves/1/ledger.md`, line)
  w.read()
  const out = w.part()
  assert.match(out, /\nBypassed LCW, 02:00, in Build: "[^"]*gh pr merge 4"; its reason: "false positive: another repository's typo fix"/)
  assert.equal(out.split('Bypassed LCW').length, 2, 'the wave\'s ledger repeats the run\'s')
  assert.ok(!out.includes(token))
})

test('a long command that was bypassed or let through is shown with the push at its end', () => {
  const w = world()
  const command = `${'npm test && '.repeat(40)}git push origin last`
  fs.appendFileSync(w.run.paths.ledger, ledgerLine(NOON, wrote(command)))
  fs.appendFileSync(w.run.paths.ledger, ledgerLine(NOON, failedLine({ stage: 'Build', why: 'no state', command })))
  w.read()
  const out = w.part()
  assert.match(out, /Bypassed LCW[^\n]*: "npm test[^"]*git push origin last"/)
  assert.match(out, /check before publishing failed[^\n]*: "npm test[^"]*git push origin last"/)
})

test('a check before publishing that failed is counted, with the newest command it let through', () => {
  const w = world()
  for (const command of ['git push origin one', 'git push origin two']) fs.appendFileSync(w.run.paths.ledger, ledgerLine(NOON, failedLine({ stage: 'Build', why: 'no state', command })))
  w.read()
  assert.match(w.part(), /check before publishing failed 2 times.*"git push origin two"/)
})

test('an answer quoted in the ledger sets no round and lands nothing', () => {
  const was = { fresh: { done: 0, landed: 0 } }
  for (const text of ['answered: Q: After round 7, is PR #4 live? A: PR #4 is merged', 'answered (pressed): Q: Round? A: round 8', 'question 3 answered: PR #5 is live since round 9', 'approved by the person\'s own words of 26 December: "PR #6 is merged, so build round 3"']) readLedger(was, `- ${at(NOON)} ${text}`)
  assert.equal(was.round, undefined)
  assert.deepEqual(was.fresh, { done: 0, landed: 0 })
  assert.equal(was.answers.length, 2)
})

test('a line that a wave keeps in its own ledger too is counted once', () => {
  const w = world()
  const lines = `- ${at(NOON)} task T1: done\n- ${at(NOON)} wave 1 shipped: lcw/x-wave-1\n`
  fs.mkdirSync(`${w.dir}/waves/1`, { recursive: true })
  for (const file of [w.run.paths.ledger, `${w.dir}/waves/1/ledger.md`]) fs.appendFileSync(file, lines)
  w.read()
  assert.match(w.part(), /1 task done, 1 landed/)
})

const open = (id, root, title, changed = {}, scope) => ({ id, name: title, root, changed, wroteAt: NOON, run: { dir: '/r', state: { title, scope } } })

test('sessions on similar things are told once a pair, and again only when they also share files', () => {
  const a = open('aaaaaaaa', '/shop', 'Retry failed uploads', {}, { area: 'uploads' })
  const b = open('bbbbbbbb', '/shop', 'Prices page')
  const [first, ...more] = alike([b, a], [], NOON)
  assert.deepEqual(more, [])
  assert.match(first.text, /same repository, shop\. The area of "Retry failed uploads": "uploads"\. The area of "Prices page": has not said its area/)
  assert.deepEqual(alike([a, b], [first.key], NOON), [])
  a.changed = b.changed = { 'src/price.js': NOON - HOUR }
  const [files] = alike([a, b], [first.key], NOON)
  assert.match(files.text, /both changed "src\/price\.js"/)
  assert.deepEqual(alike([a, b], [first.key, files.key], NOON), [])
  a.wroteAt = b.wroteAt = NOON + 9 * HOUR
  assert.deepEqual(alike([a, b], [files.key], NOON + 9 * HOUR), [], 'the files falling out of the window is nothing new')
})

test('across repositories only titles sharing uncommon words are paired, as a perhaps', () => {
  const a = open('aaaaaaaa', '/shop', 'Retry failed uploads', { 'README.md': NOON })
  const b = open('bbbbbbbb', '/notes', 'Uploads that failed, retried', { 'README.md': NOON })
  assert.match(alike([a, b], [], NOON)[0].text, /perhaps on the same kind of problem: their titles share "failed", "uploads"/)
  assert.deepEqual(alike([a, open('cccccccc', '/notes', 'Fix the failed build', { 'README.md': NOON })], [], NOON), [])
})

test('a changed file is known by its place in the repository, from any of its worktrees', () => {
  const w = world({ repoRoot: '/shop' })
  w.say({ type: 'assistant', timestamp: at(NOON), message: { content: [{ type: 'tool_use', name: 'Edit', id: 'e', input: { file_path: '/shop/.claude/worktrees/x/src/a.js' } }] } })
  w.read()
  assert.deepEqual(Object.keys(w.s.changed), ['src/a.js'])
})

test('the heaviest names what no session started, the memory free, and a session\'s lone busy shell', () => {
  const proc = (pid, ppid, cpu, command, seconds = 900) => ({ pid, ppid, cpu, command, seconds })
  const procs = [proc(50, 1, 0.1, 'claude'), proc(61, 50, 0.9, '/bin/zsh -c spin'), proc(62, 1, 2, '/usr/bin/com.docker.backend'), proc(63, 1, 1, '/x/chrome --headless')]
  const out = heaviest([{ pid: 50, name: 'Shop importer' }], procs, new Map([[50, { ids: ['s'], runDirs: new Set() }]])).join('; ')
  assert.match(out, /Docker \(started by no session\) 2\.0 cores.*a test browser \(started by no session\)/)
  assert.match(out, /GB of memory free/)
  assert.match(out, /"Shop importer" has a lone shell, pid 61, at 0\.9 cores for 15m/)
})

test('a long message is shown as its beginning and its end, naming where the whole one is', () => {
  const w = world()
  w.say(typed(`starts here ${'noise '.repeat(5000)}ends here`), reply('On it.'))
  w.read()
  const out = w.part()
  assert.ok(out.length < 11_000, String(out.length))
  assert.match(out, /starts here[\s\S]*\d+ characters left out[\s\S]*ends here".*lcw whip words s1234567/)
})

test('the person\'s words that answered a point are shown with their end, in the wake and in the look', () => {
  const w = world()
  const words = `keep every kite ${'and more '.repeat(60)}but bin the torn ones`
  const long = `starts here ${'noise '.repeat(1000)}ends here`
  const points = [{ id: 'P1', n: 1, text: 'The glue rule is still pointless', answer: { how: 'words', text: words, at: at(NOON), found: { at: at(NOON), text: long } } },
    { id: 'P2', n: 2, text: 'The glue rule is still pointless', again: 'P1', answer: null }]
  json(`${w.dir}/outside/outside.json`, { checks: CHECKS, points })
  const [trip] = judge(w.was, w.s, NOON).trips
  assert.ok(trip.text.includes(words), trip.text)
  assert.match(trip.text, /words of 2026-12-02, "starts here[^"]*\d+ characters left out[^"]*ends here"/)
  w.was.workedAt = NOON
  json(`${w.dir}/outside/outside.json`, { checks: CHECKS.slice(0, 1), points })
  assert.ok(w.part(NOON).includes(words))
})

test('an answer in the ledger that could be parted two ways is shown whole', () => {
  const w = world()
  fs.appendFileSync(w.run.paths.ledger, `- ${at(NOON)} answered: Q: Lid A: or B? A: the second\n- ${at(NOON)} answered: Q: Which shop? A: the small one\n`)
  w.say(reply('Fine.'))
  w.read()
  const out = w.part()
  assert.match(out, /record of an answer: "Q: Lid A: or B\? A: the second"\n/)
  assert.match(out, /record of an answer: "the small one" to "Which shop\?"/)
})

test('what the person said long ago in a long conversation is there when the Whip first sees the session', () => {
  const w = world()
  const s = { ...w.s, file: `${tmp('long')}/s.jsonl` }
  const filler = JSON.stringify(reply('noise '.repeat(2000)))
  fs.writeFileSync(s.file, `${JSON.stringify(typed('the film files can be fetched again in minutes'))}\n${`${filler}\n`.repeat(500)}{"half a line`)
  const was = {}
  readSession(was, s, NOON, { open: false, values: [] })
  assert.deepEqual(was.said.map((m) => m.text), ['the film files can be fetched again in minutes'])
  // the line that was still being written is read once it is whole
  assert.equal(was.files[s.file], fs.statSync(s.file).size - '{"half a line'.length)
})

test('after a long pause the person\'s words in the part passed over are still read', () => {
  const w = world()
  const filler = reply('noise '.repeat(2000))
  w.say(typed('leave the kites in the shed'), ...Array(800).fill(filler))
  w.read()
  assert.deepEqual(w.was.said.map((m) => m.text), ['leave the kites in the shed'])
})

test('the latest message is shown whole up to 10,000 characters, earlier ones up to 4,000, marked where cut', () => {
  const w = world()
  const long = (mark, n) => `${mark} starts ${'a kite '.repeat(n / 7)}${mark} ends`
  w.say(typed(long('first', 5000)), typed(long('last', 9000)), reply('On it.'))
  w.read()
  const out = w.part()
  assert.ok(out.includes(long('last', 9000)))
  assert.match(out, /first starts [a-z ]+ \[\.\.\. \d+ characters left out \.\.\.\] [a-z ]+ first ends".*lcw whip words s1234567/)
  w.say(typed(long('third', 12_000), NOON + MIN))
  w.read()
  w.was.workedAt = NOON + 3 * MIN
  assert.match(w.part(), /third starts [a-z ]+ \[\.\.\. \d+ characters left out/)
})

test('an answer the builder typed up is told as its record, a press and words the person typed as theirs', () => {
  const questions = [
    { id: 'Q1', text: 'Keep the old sheds?', at: NOON - HOUR, status: 'answered', words: 'burn them all tonight', answeredAt: NOON, options: [] },
    { id: 'Q2', text: 'Paint them?', at: NOON - HOUR, status: 'answered', pick: 'a', pressed: true, answeredAt: NOON, options: [{ key: 'a', label: 'Blue', meaning: 'one tin' }] },
  ]
  const w = world({ sweep: { questions, waves: [] }, questions }, [
    [NOON - HOUR, 'ask: Which twine?'], [NOON - HOUR, 'ask: Which paper?'], [NOON - HOUR, 'ask: Which glue?'],
    [NOON, 'answered: Q: Which twine? A: use the green waxed twine'],
    [NOON, 'answered: Q: Which paper? A: the thin paper will do'],
    [NOON, 'answered (pressed): Q: Which glue? A: the white one'],
  ])
  w.say(typed('use the green waxed twine', NOON - MIN), reply('On it.'))
  w.read()
  const out = w.part()
  assert.match(out, /The person said, 01:59: "use the green waxed twine", to the question "Which twine\?"/)
  assert.equal(out.split('use the green waxed twine').length, 2, 'words typed as an answer are shown once')
  assert.match(out, /They answered \(pressed\) "the white one" to "Which glue\?"/)
  assert.match(out, /They answered \(pressed\) "Blue: one tin" to "Paint them\?"/)
  assert.match(out, /The builder's record of an answer: "the thin paper will do" to "Which paper\?"/)
  assert.match(out, /The builder's record of an answer: "burn them all tonight" to "Keep the old sheds\?"/)
})

test('a session first seen with no run and no folder does not break the look once it has a run', () => {
  const w = world()
  w.was.workedAt = NOON
  assert.match(lookPart(w.was, w.s, standing(w.run, w.was, NOON), { agents: 0, active: 0, waiting: 0 }, { root: null, open: true, face: '' }, NOON), /^## "Shop importer" \(s1234567\), no repository: build/)
})

test('a message is whole in the first look that shows it and shortened after, saying where the whole one is', () => {
  const w = world()
  const long = (mark) => `${mark} starts ${'a kite '.repeat(500)}${mark} ends`
  w.say(typed(long('first')), reply('On it.'))
  w.read()
  assert.ok(w.part().includes(long('first')))
  w.say(typed(long('second'), NOON + MIN), reply('Yes.', NOON + 3 * MIN))
  w.read()
  const out = w.part()
  assert.ok(out.includes(long('second')))
  assert.match(out, /first starts [a-z ]+ \[\.\.\. \d+ characters left out \.\.\.\] [a-z ]+ first ends".*lcw whip words s1234567/)
})

test('with no run, the look says who is at work and what the session did, not tasks it never had', () => {
  const w = world()
  w.s.run = null
  const changes = (name, input) => ({ type: 'assistant', timestamp: at(NOON), message: { content: [{ type: 'tool_use', id: name, name, input }] } })
  w.say(
    typed('fix the till'),
    changes('Edit', { file_path: '/shop/till.js' }), changes('Edit', { file_path: '/shop/till.js' }),
    { type: 'user', timestamp: at(NOON), message: { content: [] }, toolUseResult: { bashEditDiff: { files: [{ filePath: '/shop/drawer.js', hunks: [] }] } } },
    changes('Bash', { command: 'git -C /shop commit -m "fix the till"' }), changes('Bash', { command: 'git show HEAD:docs/commit.md; git config commit.gpgsign' }),
  )
  w.read()
  w.was.agents = { a1: { at: NOON, calls: {} } }
  const look = () => lookPart(w.was, w.s, standing(null, w.was, NOON), { agents: 0, active: 0, waiting: 0 }, { root: null, open: true, face: '' }, NOON)
  const out = look()
  assert.match(out, /no repository: no LCW run, 1 agent at work\n/)
  assert.match(out, /Since the last look: 2 files changed, 1 commit made, 0 published\./)
  assert.doesNotMatch(out, /tasks? done|landed/)
})

const closed = (text, t = NOON, more = {}) => ({ type: 'assistant', timestamp: at(t), message: { stop_reason: 'end_turn', content: [{ type: 'text', text }] }, ...more })
/** What a session with no run, whose conversation is these rows, gives when it is judged `after` minutes past noon. */
function plain(rows, after, more = { status: 'idle' }) {
  const w = world()
  w.s.run = null
  w.say(...rows)
  w.read()
  const look = (minutes) => judge(w.was, { ...w.s, ...more }, NOON + minutes * MIN)
  return { ...w, look, ...look(after) }
}

test('with no run, a question that ends a turn and stays unanswered wakes the Whip once', () => {
  const w = plain([typed('fix the till', NOON - MIN), closed('The till is fixed.\n\nShall I also publish it?')], 29)
  assert.deepEqual(w.trips, [])
  const { trips, calls } = w.look(31)
  assert.deepEqual(trips.map((t) => t.kind), ['asked'])
  assert.match(trips[0].text, /for 31m: "Shall I also publish it\?"/)
  assert.deepEqual(calls, [], 'whether the person is needed is for the Whip to judge')
  assert.deepEqual(w.look(50).trips, [])
  w.say(typed('yes', NOON + 55 * MIN), closed('Published. The old till too?', NOON + 60 * MIN))
  w.read()
  assert.deepEqual(w.look(61).trips, [])
  assert.match(w.look(95).trips[0].text, /The old till too\?/)
})

test('with no run, what is no open question of the session wakes nobody', () => {
  const ask = closed('Shall I publish it?')
  for (const [why, rows, more] of [
    ['answered', [ask, typed('no', NOON + MIN)]],
    ['a later turn ended with none', [ask, closed('Published.', NOON + MIN)]],
    ['not where the message ends', [closed('Why did it fail? The lock was held.')]],
    ['a question above a list, with more said after it', [closed('Which one?\n1. Red\n2. Blue\n\nI took red.')]],
    ['a question that is one item of a list', [closed('Looked into:\n- why did it stop?\n- the drawer')]],
    ['a list with no question above it', [closed('Done:\n- the till\n- the drawer')]],
    ['a question it quotes', [closed('Ask the next session: "did it come up?"')]],
    ['a question it answers itself', [closed('Should I have seen this? Yes, the test was there.')]],
    ['a question it quotes and goes on from', [closed('The box says "Shall I publish it?" and waits. I recommend a shorter text.')]],
    ['a question inside a longer quote', [closed('It says "Ready. Shall I go on? Press y" and waits.')]],
    ['a question in code', [closed('I changed the prompt `Shall I go on?` to a shorter one.')]],
    ['a question in a listing under an item', [closed('- The prompt:\n  ```\n  Shall I go on? Press y.\n  ```\n\nIt is shorter now.')]],
    ['a question in a table or a listing', [closed('| Page | Shall I keep it? |\n|---|---|\n| Till | yes |\n\n```\nShall I go on?\n```\n\nBoth are done.')]],
    ['text between two steps', [{ ...ask, message: { ...ask.message, stop_reason: 'tool_use' } }]],
    ['an agent\'s own', [{ ...ask, isSidechain: true }]],
    ['at work again', [ask], { status: 'busy' }],
    ['at a box, which has a call of its own', [ask], { status: 'waiting' }],
  ]) assert.deepEqual(plain(rows, 40, more).trips, [], why)
  assert.deepEqual(plain([ask], 25 * 60).trips, [], 'left for a day')
})

test('with no run, a question with its choices listed under it is told with them', () => {
  for (const list of ['1. Red\n2. Blue', '- a) Red\n- b) Blue', '\n**a)** Red\n   as today\n\n**b)** Blue']) {
    const { trips } = plain([closed(`The till is fixed.\n\n**Which one do you want?**\n${list}`)], 31)
    assert.match(trips[0]?.text ?? '', /"\*\*Which one do you want\?\*\*.*Red.*Blue"/s, list)
  }
  assert.match(plain([closed('Two things are open.\n\n1. Which colour?\n   - Red\n   - Blue')], 31).trips[0]?.text ?? '', /Which colour\?.*Blue"/s)
})

test('with no run, a question is told when a recommendation or more is said after it', () => {
  for (const ask of [
    '**2. Which one do you keep?** I recommend the red one, since it is newer.',
    'Which till goes? I\u2019d keep the left one.',
    '**Which one?**\n- **Red (recommended):** as today\n- **Blue:** new\n\nPress one in the box, or tell me.',
    '**Which one?**\n\nI recommend the red one.',
    'Which one goes?\n\n- Red: as today\n- Blue: new\n\nI recommend the red one.',
    'Which one goes?\n\n| Till | Age |\n|---|---|\n| Red | new |\n\nI recommend the red one.',
    'Shall I publish it? No tests failed.',
    'Shall I publish it? Yes means both go out.',
    'Want me to run `npm i`? It is short.',
    'Which means: OK to merge? Everything passes.',
    '**Shall I publish till.js?** "Go" covers the drawer too.',
    'Want me to clear it? It takes a minute.\n\n```\nrm till.log\n```\n\nThe rest is done.',
  ]) assert.match(plain([closed(`The till is fixed.\n\n${ask}`)], 31).trips[0]?.text ?? '', /answered for 31m: "\W*(?:2\. )?(?:Which|Shall|Want)/, ask)
  const two = plain([closed('Shall I publish it? I recommend yes.\n\nThe drawer is next.\n\nShall I paint it? I recommend no.')], 31)
  assert.match(two.trips[0].text, /: "Shall I paint it\? I recommend no\."/, 'the last one asked')
})

test('with no run, a question stands when a background job ends after it, and not when somebody writes', () => {
  const ask = closed('Shall I publish it?')
  const told = (kind, row = {}) => ({ type: 'user', timestamp: at(NOON + MIN), origin: { kind }, message: { content: 'x' }, ...row })
  const done = closed('That was the last check.', NOON + 2 * MIN)
  const { trips, look } = plain([ask, told('task-notification'), done], 31)
  assert.match(trips[0]?.text ?? '', /for 31m: "Shall I publish it\?"/)
  assert.deepEqual(look(50).trips, [])
  assert.deepEqual(plain([ask, told('peer'), done], 40).trips, [])
  assert.deepEqual(plain([ask, told('task-notification'), told(undefined, { type: 'attachment', attachment: { type: 'queued_command', prompt: 'x', origin: { kind: 'peer' } } }), done], 40).trips, [])
  assert.deepEqual(plain([ask, told('task-notification'), done, typed('yes', NOON + 3 * MIN)], 40).trips, [])
})

test('with no run, an ask the session has open calls the person after half an hour, and stands until it is gone', () => {
  const own = `${process.env.LCW_HOME}/lines/own/s1234567-abc.json`
  const file = asksFile(process.env.LCW_HOME, 's1234567-abc')
  // what an older version wrote on the line of waiting on the person calls nobody
  json(own, { waits: 'which till', forPerson: true, at: NOON })
  json(file, [{ n: 1, text: 'Which "till" do I keep?', at: NOON }])
  const w = plain([typed('fix the till', NOON - MIN), closed('Which till do I keep?')], 29)
  assert.deepEqual(w.calls, [])
  const { calls, trips } = w.look(31)
  assert.match(calls[0].text, /waited 31m on your answer: "Which 'till' do I keep\?"/)
  assert.deepEqual(trips, [], 'the same question is not told twice')
  assert.equal(w.look(40).calls[0].key, calls[0].key)
  w.s.status = 'waiting'
  assert.deepEqual(judge(w.was, w.s, NOON + 40 * MIN).calls, [], 'an open box has a call of its own')
  w.s.waitingFor = 'dialog open'
  assert.equal(judge(w.was, w.s, NOON + 40 * MIN).calls.length, 1, 'a menu they opened themselves has none')
  w.say(typed('the left one', NOON + 41 * MIN))
  w.read()
  assert.equal(w.look(45).calls.length, 1, 'their words end it only once the session has had its turn')
  json(file, [{ n: 1, text: 'Which mock?', at: NOON, nowait: true }])
  assert.deepEqual(w.look(50).calls, [], 'one that holds nothing calls nobody')
  fs.rmSync(file)
  assert.deepEqual(w.look(70).calls, [])
  fs.rmSync(own)
})

test('with no run, a question said again by a later turn does not wake the Whip again', () => {
  const w = plain([closed('Shall I publish it?')], 31)
  assert.equal(w.trips.length, 1)
  w.say(closed('Shall I publish it?', NOON + 40 * MIN))
  w.read()
  assert.deepEqual([...w.look(41).trips, ...w.look(75).trips], [])
})
