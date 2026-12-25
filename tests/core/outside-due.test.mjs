import { test } from 'node:test'
import assert from 'node:assert/strict'
import { failedTwice, isComplaint, longRunLine, offerDue, outsideDue, readingPrompt, saidTwice } from '../../lib/outside.mjs'

const NOW = Date.parse('2024-11-20T12:00:00Z')
const MIN = 60000
const HOUR = 60 * MIN
const iso = (ago) => new Date(NOW - ago).toISOString()
const check = (ago, extra) => ({ n: 1, kind: 'check', startedAt: iso(ago), ledgerBytes: 100, ...extra })
const FACTS = { now: NOW, status: 'running', stage: 'Build', workedMs: 2 * HOUR, ledgerBytes: 200 }
const STATE = { checks: [check(3 * HOUR)] }
const due = (facts, state = STATE) => !!outsideDue(state, { ...FACTS, ...facts })

test('a check is due after two hours at work when the ledger has grown', () => {
  assert.equal(due({}), true)
  assert.equal(due({ workedMs: 2 * HOUR - 1 }), false)
  assert.equal(due({ ledgerBytes: 100 }), false, 'nothing new since the last check')
  assert.equal(due({}, {}), true, 'a first check needs only a ledger')
  assert.equal(due({}, null), true)
})

test('no check is due before the approval, while the run stands still, or when LCW may not run one', () => {
  for (const facts of [
    { stage: 'Brainstorm' }, { stage: 'Charter' }, { status: 'with-you' },
    { status: 'paused' }, { status: 'stopped' }, { status: 'finished' }, { atMark: true },
  ]) assert.equal(due(facts), false, JSON.stringify(facts))
  assert.equal(due({ stage: 'Spec' }), true, 'a Build writes its spec after the approval')
  assert.equal(due({}, { ...STATE, running: { pid: 1, n: 2, at: iso(MIN) } }), false, 'one running')
  assert.equal(due({}, { ...STATE, running: { pid: 1, n: 2, at: iso(2 * HOUR) } }), true, 'a reader long dead does not end the checks')
  assert.equal(due({}, { ...STATE, off: 'Claude Code is too old' }), false)
  const many = (count, ago) => ({ checks: Array.from({ length: count }, () => check(ago, { kind: 'ask' })) })
  assert.equal(due({}, many(12, 3 * HOUR)), false, 'twelve in a day, questions counted')
  assert.equal(due({}, many(11, 3 * HOUR)), true)
  assert.equal(due({}, many(12, 25 * HOUR)), true)
})

test('a complaint or a second failure brings the check forward, a failure never within twenty minutes of the last', () => {
  const soon = { workedMs: MIN }
  const last = (ago) => ({ checks: [check(ago)] })
  for (const facts of [{ complaint: { at: NOW - MIN } }, { failedTwice: 'the export' }]) {
    assert.equal(due({ ...soon, ...facts }, last(21 * MIN)), true, JSON.stringify(facts))
    assert.equal(due({ ...soon, ...facts }, last(19 * MIN)), !!facts.complaint, 'only a complaint does not wait until then')
    assert.equal(due({ ...soon, ...facts }, {}), true)
  }
  const asked = { checks: [check(19 * MIN, { why: 'the person asked about the work' })] }
  assert.equal(due({ ...soon, complaint: { at: NOW - MIN } }, asked), false, 'one after a check made for a complaint waits')
  assert.equal(due({ ...soon, failedTwice: 'the export', ledgerBytes: 100 }, last(HOUR)), false, 'nothing is new')
  assert.equal(due({ ...soon, complaint: { at: NOW - 2 * HOUR }, ledgerBytes: 100 }, last(HOUR)), false, 'a complaint already read')
  assert.equal(due({ ...soon, complaint: { at: NOW - MIN }, ledgerBytes: 100 }, last(HOUR)), true, 'the complaint is itself new')
  // a question put to the reader is no reading of the run
  assert.equal(due({ ...soon, complaint: { at: NOW - MIN } }, { checks: [check(3 * HOUR), check(MIN, { kind: 'ask' })] }), true)
})

test('a complaint about the time or the sense of the work is told apart from an instruction with the same words', () => {
  for (const text of [
    'why is this taking so long?', 'Why is it so slow', 'why are you stuck again?', 'why the hell is this not done',
    'how much longer?', 'how long is this going to take?', 'How long has it been running?', 'how long?',
    "what's left?", 'what is left to do?', 'still not done?', 'is it stuck?', 'are you wasting my week?',
    'this is a fucking waste', 'nobody asked for that, why are you doing it?', 'damn, still not merged',
    'Fine. Why is this still running?',
  ]) assert.equal(isComplaint(text), true, text)
  for (const text of [
    'fix the slow query in the report', 'the upload gets stuck, please fix it', 'add a test so nobody asked twice is covered',
    'how long is the session timeout?', 'why does this test fail?', 'make the spinner show how long is left',
    'reduce food waste on the dashboard', 'is it still not possible to sort by date in the table?',
    'what is left of the padding after your change should be 8px', 'show what\'s left in the basket', 'why did you pick SQLite?',
    'how much longer should the token live?', '', null,
  ]) assert.equal(isComplaint(text), false, String(text))
})

test('the common ways of saying it is slow, stuck or a waste are heard, and ordinary messages with such words are not', () => {
  for (const text of [
    'what is taking so long', "why haven't you finished?", "why hasn't it finished yet?", 'why are you still at it?',
    'this is taking forever', 'you are going round in circles', 'stop wasting time on this', "why isn't it done yet?", 'why has it not finished?',
    "ugh, it's taking ages", 'what is holding you up?', 'you are wasting tokens',
  ]) assert.equal(isComplaint(text), true, text)
  for (const text of [
    'the import page takes forever to load, fix it', 'why is the button still blue?', 'stop the timer after 5 seconds',
    'it takes forever to load on a phone, can you cache it?', 'show a hint when it is taking too long',
    'what is taking up so much space in the bundle?', 'what is holding up the header?', "why haven't you added a test for that?",
    "why hasn't the email been sent?", 'the spinner should keep going round in circles', 'draw the dots going round in circles',
    'stop wasting space in the header', 'stop the server and restart it', 'finish the report page', 'why are you using a queue?',
    'why are you still using the old colour?', 'how do I stop the loop from going round forever?',
    "it's been a long day, we finish tomorrow", 'make the export take less time', 'why is this done in two places?',
  ]) assert.equal(isComplaint(text), false, text)
})

test('the second time a requirement fails its check is noticed, once it happens after the last check', () => {
  const ledger = [
    `- ${iso(5 * HOUR)} req F1: failing`, `- ${iso(4 * HOUR)} req F2: failing`,
    `- ${iso(3 * HOUR)} req F1: pass`, `- ${iso(HOUR)} req F1: failing`, `- ${iso(MIN)} req F3: failing`,
    'a broken line', `- ${iso(MIN)} req F2 added: the importer`,
  ].join('\n')
  assert.equal(failedTwice(ledger, NOW - 2 * HOUR), 'F1')
  assert.equal(failedTwice(ledger, NOW - 30 * MIN), null)
  assert.equal(failedTwice(ledger), 'F1')
  assert.equal(failedTwice(undefined, 0), null)
})

test('a failure that names its reviewer counts, one recorded without reviewers too', () => {
  const failed = (ago, end) => `- ${iso(ago)} req F1: failing${end}`
  assert.equal(failedTwice([failed(HOUR, ''), failed(MIN, ' by a11review, reviewer not checked')].join('\n')), 'F1')
})

test('the reading reaches the orchestrator word for word, with its points and how to answer them', () => {
  const text = 'You are polishing a thing   nobody asked for.\n\n  1. "Stop" — $HOME `x`'
  const p = readingPrompt({ root: '/plug', n: 3, text, points: [{ id: 'P3', text: 'Stop building questions.' }], kind: 'check' })
  assert.ok(p.includes(text))
  assert.ok(p.includes('P3: Stop building questions.'))
  for (const form of ['acted "', 'words "', 'fact "', 'own "']) assert.ok(p.includes(`node "/plug/scripts/lcw.mjs" outside answer P3 ${form}`), form)
  assert.ok(p.includes('--shown "'))
  assert.ok(p.includes('outside settle P<n> words "'))
  assert.match(p, /sometimes wrong/)
  assert.match(p, /Your own reasons are no answer/)

  const judged = readingPrompt({ root: '/plug', n: 4, text, points: [], kind: 'judge' })
  assert.match(judged, /second fresh reader/)
  assert.ok(judged.includes(text))
  assert.doesNotMatch(judged, /outside answer/)
  const weighed = readingPrompt({ root: '/plug', n: 4, text, points: [{ id: 'P3', text: 'Stop it.' }], kind: 'judge' })
  assert.ok(weighed.includes('outside answer P3 acted "'))
  assert.doesNotMatch(weighed, /outside answer P3 own|record what you did/)
  assert.match(weighed, /no new answer unless/)
  assert.match(readingPrompt({ root: '/plug', n: 5, text, points: [], kind: 'ask' }), /the question you put to it/)
})

const point = (id, extra) => ({ id, n: Number(id.slice(1)), text: id, again: null, person: null, ...extra })
const read = (n, kind = 'check', ok = true) => ({ n, kind, ok })
/** What is put to the person, each point raised by the check of its own number unless the checks are named. */
const put = (points, checks = points.map((p) => read(p.n))) => {
  const found = saidTwice({ checks, points })
  return found && [found.id, found.first]
}

test('a point made twice goes to the person once, under its first id, and never once they have settled it', () => {
  assert.equal(put([point('P1')]), null, 'made once')
  assert.deepEqual(put([point('P1'), point('P2', { again: 'P1' })]), ['P2', 'P1'])
  assert.deepEqual(put([point('P1'), point('P2', { again: 'P1' }), point('P3', { again: 'P2' })]), ['P3', 'P1'])
  assert.deepEqual(put([point('P1'), point('P2', { again: 'P1' }), point('P3', { again: 'P1' })]), ['P3', 'P1'])
  const carry = { how: 'carry' }
  assert.equal(put([point('P1'), point('P2', { again: 'P1', person: carry })]), null)
  assert.equal(put([point('P1', { person: carry }), point('P2', { again: 'P1' })]), null)
  assert.equal(put([point('P1'), point('P2', { again: 'P1', person: carry }), point('P3', { again: 'P2' })]), null)
  assert.equal(saidTwice(null), null)
})

test('a point counts as made twice only when two checks running made it', () => {
  const two = [point('P1'), point('P2', { n: 3, again: 'P1' })]
  assert.equal(put(two, [read(1), read(2), read(3)]), null)
  assert.deepEqual(put(two, [read(1), read(2, 'ask'), read(3)]), ['P2', 'P1'])
  assert.deepEqual(put(two, [read(1), read(2, 'judge'), read(3)]), ['P2', 'P1'])
  assert.deepEqual(put(two, [read(1), read(2, 'check', false), read(3)]), ['P2', 'P1'], 'a check with no reading said nothing')
  assert.deepEqual(put([...two, point('P3', { n: 4, again: 'P2' })], [read(1), read(2), read(3), read(4)]), ['P3', 'P1'])
})

test('a point the builder acted on, or the latest check left out, is not put to the person', () => {
  const acted = (at) => ({ how: 'acted', at })
  const made = (first, again) => [point('P1', { answer: first }), point('P2', { again: 'P1', raisedAt: iso(HOUR), answer: again })]
  assert.equal(put(made(null, acted(iso(MIN)))), null)
  assert.equal(put(made(acted(iso(MIN)), null)), null, 'recorded on the earlier id, after the repeat')
  assert.deepEqual(put(made(acted(iso(2 * HOUR)), null)), ['P2', 'P1'], 'made again after that work was said to be stopped')
  assert.equal(put(made(null, null), [read(1), read(2), read(3)]), null)
  assert.deepEqual(put(made(null, null), [read(1), read(2), read(3, 'check', null)]), ['P2', 'P1'], 'a check still running')
})

test('a point acted on once and made again stays with the person, however often it is acted on', () => {
  const acted = (ago) => ({ how: 'acted', at: iso(ago) })
  const p1 = (answer) => point('P1', { raisedAt: iso(6 * HOUR), answer })
  const p2 = (answer) => point('P2', { again: 'P1', raisedAt: iso(4 * HOUR), answer })
  const p3 = (answer) => point('P3', { again: 'P2', raisedAt: iso(2 * HOUR), answer })
  assert.equal(put([p1({ how: 'own', at: iso(5 * HOUR) }), p2(acted(3 * HOUR))]), null, 'the session stopped at last')
  assert.deepEqual(put([p1(acted(5 * HOUR)), p2(null)]), ['P2', 'P1'])
  assert.deepEqual(put([p1(acted(5 * HOUR)), p2(acted(3 * HOUR))]), ['P2', 'P1'])
  assert.deepEqual(put([p1(acted(5 * HOUR)), p2(acted(3 * HOUR)), p3(acted(HOUR))]), ['P3', 'P1'])
  assert.equal(put([p1(acted(5 * HOUR)), p2(acted(3 * HOUR))], [read(1), read(2), read(3)]), null, 'no longer repeated')
  assert.equal(saidTwice({ checks: [read(1), read(2)], points: [p1(acted(5 * HOUR)), p2(null)] }).acted, true)
  assert.equal(saidTwice({ checks: [read(1), read(2)], points: [p1(null), p2(null)] }).acted, false)
})

test('a Whip is offered for a long run or for several at work, and never with one open', () => {
  const sweep = { shape: 'sweep', stage: 'Hunt', approvedAt: iso(MIN), expectLong: true, runningMs: MIN, runsAtWork: 1, dismissed: [] }
  assert.equal(offerDue(sweep), 'long')
  assert.equal(offerDue({ ...sweep, stage: 'Charter' }), null, 'the charter is still with the person')
  assert.equal(offerDue({ ...sweep, approvedAt: null }), null)
  assert.equal(offerDue({ ...sweep, expectLong: false }), null)
  assert.equal(offerDue({ shape: 'build', runningMs: 5 * HOUR, runsAtWork: 1 }), 'long')
  assert.equal(offerDue({ shape: 'build', runningMs: 5 * HOUR - 1, runsAtWork: 2 }), null)
  assert.equal(offerDue({ runsAtWork: 3 }), 'several')
  assert.equal(offerDue({ ...sweep, runsAtWork: 3 }), 'several', 'several first: turning it down covers every session')
  assert.equal(offerDue({ ...sweep, whipLive: true, runsAtWork: 5 }), null)
})

test('Not now holds for the run, and for several runs at work until they are fewer', () => {
  const long = { runningMs: 6 * HOUR, runsAtWork: 4 }
  assert.equal(offerDue({ ...long, dismissed: ['run'] }), null)
  assert.equal(offerDue({ ...long, dismissed: ['several'] }), null, 'every session and every reason')
  assert.equal(offerDue({ runsAtWork: 4, dismissed: ['several'] }), null)
  assert.equal(offerDue({ ...long, runsAtWork: 2, dismissed: ['several'] }), 'long')
})

test('the line for a long run lasts a day', () => {
  const whole = { at: iso(23 * HOUR), line: 'Day 3: good work, two pieces left.' }
  assert.equal(longRunLine({ whole }, NOW), whole.line)
  assert.equal(longRunLine({ whole: { ...whole, at: iso(24 * HOUR) } }, NOW), null)
  assert.equal(longRunLine({ whole: null }, NOW), null)
  assert.equal(longRunLine(null, NOW), null)
})
