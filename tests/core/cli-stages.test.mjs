import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { begin, REVIEWER } from './helpers.mjs'
import { SENTENCE } from '../../scripts/lib/bypass.mjs'

const OK = `false positive: this run builds nothing here. ${SENTENCE}`
const WRONG = [`false positive: this run builds nothing here.`, `false positive: <why>. ${SENTENCE}`, '']

/** A Build taken in order to `stage`, with tasks and requirements added as given: { id: status }. */
async function build(stage, { tasks = {}, reqs = {} } = {}) {
  const t = await begin()
  const order = ['Brainstorm', 'Spec', 'Plan', 'Build', 'Review', 'Ship']
  for (const [id, status] of Object.entries(tasks)) {
    await t.cli('task', 'add', id, 'a task')
    if (status !== 'todo') await t.cli('task', id, status)
  }
  for (const id of Object.keys(reqs)) await t.cli('req', 'add', id, 'a thing')
  for (const s of order.slice(1, order.indexOf(stage) + 1)) {
    // verdicts are given in Review, on the way to Ship
    if (s === 'Ship') for (const [id, status] of Object.entries(reqs)) await t.cli('req', id, status, '--by', REVIEWER)
    const r = await t.cli('stage', s)
    assert.equal(r.code, 0, r.out)
  }
  if (stage === 'Review') for (const [id, status] of Object.entries(reqs)) await t.cli('req', id, status, '--by', REVIEWER)
  t.ledger = () => fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  return t
}

/** The command is refused with a next step, changes nothing, is refused again with each wrong bypass, and passes with a right one. */
async function refusedThenBypassed(t, argv, said) {
  const before = fs.readFileSync(`${t.dir}/state.json`, 'utf8')
  for (const more of [[], ...WRONG.map((w) => ['--bypass', w])]) {
    const r = await t.cli(...argv, ...more)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, said)
    assert.match(r.out, /\nNext: .*`lcw /)
    assert.match(r.out, /tell the person[\s\S]*--bypass "false positive: <why>\./)
  }
  assert.equal(fs.readFileSync(`${t.dir}/state.json`, 'utf8'), before)
  assert.doesNotMatch(t.ledger(), /BYPASS/)
  const r = await t.cli(...argv, '--bypass', OK)
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /Tell the person of this bypass now/)
  return r
}

test('a Build cannot skip a stage', async () => {
  const t = await build('Build')
  await refusedThenBypassed(t, ['stage', 'Ship'], /from Build to Ship: a Build goes one stage at a time, and Review is next/)
  assert.equal(t.state().stage, 'Ship')
  assert.deepEqual(t.state().forced, ['Ship'])
  assert.match(t.ledger(), /BYPASS, not standard LCW, in Build: lcw stage Ship; reason: false positive: this run builds nothing here; went past: The run cannot move from Build to Ship/)
})

test('Review opens only once every task is closed', async () => {
  const t = await build('Build', { tasks: { T1: 'running' } })
  await refusedThenBypassed(t, ['stage', 'Review'], /tasks still open: T1 running/)
  assert.deepEqual(t.state().forced, ['Review'])

  const u = await build('Build', { tasks: { T1: 'running' } })
  await u.cli('task', 'T1', 'done')
  assert.equal((await u.cli('stage', 'Review')).code, 0)
})

test('a move back out of Ship says the verdicts stand, and resets none', async () => {
  const t = await build('Ship', { reqs: { R1: 'pass' } })
  const said = /The verdicts stand: `lcw req <id> todo` for each requirement this work changes\./
  assert.match((await t.cli('stage', 'Build')).out, said)
  assert.doesNotMatch((await t.cli('stage', 'Review')).out, said, 'not out of Ship')
  assert.equal(t.state().requirements[0].status, 'pass')
})

test('a refusal in Review with a task open says to close it first', async () => {
  const t = await build('Review', { reqs: { R1: 'pass' } })
  await t.cli('task', 'add', 'X1', 'a fix found in review')
  assert.match((await t.cli('stage', 'Ship')).out, /\nNext: close the open tasks, then /)
})

test('Ship names all it lacks in one refusal', async () => {
  const t = await build('Review', { reqs: { R1: 'todo', R2: 'failing' } })
  await refusedThenBypassed(t, ['stage', 'Ship'], /requirements not passed: R1 todo, R2 failing/)
})

test('Ship refuses a run with no requirement on record', async () => {
  const t = await build('Review')
  await refusedThenBypassed(t, ['stage', 'Ship'], /no requirement is on record/)
})

test('a Build finishes only from Ship, with every requirement passed', async () => {
  const early = await build('Review', { reqs: { R1: 'pass' } })
  await refusedThenBypassed(early, ['finish'], /it is in Review, and a Build finishes only from Ship/)
  assert.equal(early.state().status, 'finished')

  const failing = await build('Ship', { reqs: { R1: 'pass' } })
  await failing.cli('req', 'R1', 'failing', '--by', REVIEWER)
  await refusedThenBypassed(failing, ['finish'], /requirements not passed: R1 failing/)

  const open = await build('Ship', { reqs: { R1: 'pass' } })
  await open.cli('task', 'add', 'T1', 'a fix')
  await refusedThenBypassed(open, ['finish'], /tasks still open: T1 todo/)
})

test('a Build goes through every stage and finishes with no bypass, and back from Ship is free', async () => {
  const t = await build('Ship', { tasks: { T1: 'done' }, reqs: { R1: 'pass' } })
  await t.cli('task', 'add', 'T2', 'the red check')
  for (const s of ['Review', 'Ship']) {
    if (s === 'Ship') await t.cli('task', 'T2', 'done')
    const r = await t.cli('stage', s)
    assert.equal(r.code, 0, r.out)
  }
  assert.equal((await t.cli('finish')).code, 0)
  assert.equal(t.state().begun, true)
  assert.equal(t.state().forced, undefined)
  assert.doesNotMatch(t.ledger(), /BYPASS/)
})

test('a stage entered by a bypass stays marked until it is entered again without one', async () => {
  const t = await build('Build', { reqs: { R1: 'todo' } })
  await t.cli('stage', 'Ship', '--bypass', OK)
  const first = t.state().firstReviewAt
  assert.ok(first, 'a bypass past Review counts as its first entry')

  const repeat = await t.cli('stage', 'Ship')
  assert.match(repeat.out, /entered by a bypass, so the hook still holds/)
  assert.deepEqual(t.state().forced, ['Ship'])

  assert.equal((await t.cli('stage', 'Review')).code, 0)
  await t.cli('req', 'R1', 'pass', '--by', REVIEWER)
  assert.equal((await t.cli('stage', 'Ship')).code, 0)
  assert.deepEqual(t.state().forced, [])
  assert.equal(t.state().firstReviewAt, first)
})

test('a clean entry into Ship settles a bypassed entry into Review', async () => {
  const t = await build('Build', { tasks: { T1: 'running' }, reqs: { R1: 'todo' } })
  await t.cli('stage', 'Review', '--bypass', OK)
  await t.cli('task', 'T1', 'done')
  await t.cli('req', 'R1', 'pass', '--by', REVIEWER)
  assert.deepEqual(t.state().forced, ['Review'])
  assert.equal((await t.cli('stage', 'Ship')).code, 0)
  assert.deepEqual(t.state().forced, [])
})

test('status counts both kinds of bypass line and the failed checks, and lcw bypasses lists the bypasses', async () => {
  const t = await build('Build')
  await t.cli('stage', 'Ship', '--bypass', OK)
  await t.cli('ledger', 'placeholder')
  fs.appendFileSync(`${t.dir}/ledger.md`, '- 2026-01-02T12:00:00.000Z BYPASS, not standard LCW: no LCW agent can; went past: an older refusal\n'
    + '- 2026-01-02T12:00:00.000Z The check before publishing failed, in Build: git not found; let through unchecked: git push\n')
  const status = (await t.cli('status')).out
  assert.match(status, /^bypasses: 2$/m)
  assert.match(status, /failed and let a command through: 1 time$/m)
  const list = (await t.cli('bypasses')).out
  assert.match(list, /demo, in Build +lcw stage Ship\n +false positive: this run builds nothing here\n[\s\S]*an older refusal/)
})

test('a run already under way, with none of the new fields, goes on to the end with no bypass', async () => {
  for (const [stage, rest] of [['Build', ['Review', 'Ship']], ['Review', ['Ship']]]) {
    const t = await build('Build')
    const s = t.state()
    for (const k of ['begun', 'drivers', 'firstReviewAt', 'forced']) delete s[k]
    Object.assign(s, { stage, requirements: [{ id: 'R1', name: 'a thing', status: 'pass' }] })
    fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify(s))
    for (const next of rest) assert.equal((await t.cli('stage', next)).code, 0)
    assert.equal((await t.cli('finish')).code, 0)
    assert.doesNotMatch(t.ledger(), /BYPASS/)
  }
})
