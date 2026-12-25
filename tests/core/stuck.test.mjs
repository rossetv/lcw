import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, makeRepo, git } from './helpers.mjs'
import { look } from '../../scripts/lib/stuck.mjs'
import { runningFor, marks } from '../../lib/stuck.mjs'
import { isoLocal } from '../../lib/format.mjs'

process.env.TZ = 'Etc/GMT-3'
const T0 = Date.parse('2026-01-05T08:00:00Z')
const H = 3600e3
const at = (h) => new Date(T0 + h * H).toISOString()
const line = (h, text) => `- ${at(h)} ${text}\n`

test('the running time leaves out the time paused, past and present, and stops when the run finishes', () => {
  const ledger = line(0, 'run started: Made-up work') + line(1, 'paused (human)') + line(2, 'paused (mark)') + line(3, 'resumed') + line(4, 'asked nothing')
  assert.equal(runningFor({ createdAt: T0 }, ledger, T0 + 10 * H), 8 * H)
  const still = ledger + line(6, 'paused (human)')
  assert.equal(runningFor({ createdAt: T0, status: 'paused', pausedAt: at(6) }, still, T0 + 10 * H), 4 * H)
  assert.equal(runningFor({ createdAt: T0, status: 'finished', finishedAt: T0 + 5 * H }, ledger, T0 + 90 * H), 3 * H)
})

test('a pause noted with a UTC stamp and ended with a local one is measured right', () => {
  const ledger = line(1, 'paused (human)') + `- ${isoLocal(T0 + 3 * H)} resumed\n`
  assert.equal(runningFor({ createdAt: T0 }, ledger, T0 + 10 * H), 8 * H)
})

const wave = (n, more = {}) => ({ n, status: 'running', stage: 'Ship', stageSince: T0, step: null, round: 0, ...more })
const sweep = (waves, more = {}) => ({ shape: 'sweep', status: 'running', stage: 'Ship', createdAt: T0, asks: [], sweep: { waves }, ...more })
// what a caller keeps of the marks it raised
const kept = (list, seen = {}) => ({ ...seen, ...Object.fromEntries(list.map((m) => [m.key, { at: at(0), lasted: m.lasted }])) })
const due = (state, h, { seen = {}, ledger = '' } = {}) => marks({ state, ledger, seen, now: T0 + h * H })
const kinds = (list) => list.map((m) => `${m.wave ?? 'run'} ${m.kind}`)

test('a landing is raised after an hour, once, and again when it has lasted twice as long', () => {
  const state = sweep([wave(3)])
  assert.deepEqual(due(state, 0.9), [])
  const first = due(state, 70 / 60)
  assert.equal(first[0].text, 'Wave 3 has been landing for 1 h 10.')
  const seen = kept(first)
  assert.deepEqual(due(state, 2.2, { seen }), [])
  assert.deepEqual(kinds(due(state, 2.4, { seen })), ['3 landing'])
})

test('a wave that moves on starts afresh, and one in Build or Review is raised after three hours', () => {
  const seen = kept(due(sweep([wave(1, { stage: 'Build' })]), 3.5))
  const moved = sweep([wave(1, { stage: 'Review', stageSince: T0 + 4 * H })])
  assert.deepEqual(due(moved, 6, { seen }).filter((m) => m.kind === 'staying'), [])
  assert.deepEqual(kinds(due(moved, 7, { seen }).filter((m) => m.kind === 'staying')), ['1 staying'])
  const again = sweep([wave(1, { stage: 'Build', stageSince: T0 + 10 * H })])
  assert.ok(kinds(due(again, 13.1, { seen })).includes('1 staying'), 'back in Build is a new visit')
})

test('the fifth review round is raised, then the tenth', () => {
  const on = (round, stage = 'Review') => sweep([wave(2, { stage, round, stageSince: T0 })])
  assert.deepEqual(due(on(4), 1), [])
  const first = due(on(5), 1)
  assert.equal(first[0].text, 'Wave 2 is on its fifth review round.')
  const seen = kept(first)
  assert.deepEqual(due(on(9), 1, { seen }), [])
  assert.deepEqual(kinds(due(on(10, 'Build'), 1, { seen })), ['2 rounds'])
  assert.deepEqual(due(on(5, 'Ship'), 0.5), [], 'a wave that got through review is no longer going round')
})

test('a run is old at five hours, twenty, and then every further twenty-four', () => {
  const state = { shape: 'build', status: 'running', stage: 'Plan', createdAt: T0, stageSince: T0 }
  let seen = {}
  const raised = []
  for (let h = 1; h <= 70; h++) {
    const list = due(state, h, { seen })
    if (list.length) raised.push(h)
    seen = kept(list, seen)
  }
  assert.deepEqual(raised, [5, 20, 44, 68])
  assert.equal(due(state, 21)[0].text, 'This run has been going for 21 hours.')
})

test('time paused counts neither for a stage nor for the age of the run', () => {
  const state = sweep([wave(1, { stage: 'Build' })])
  const ledger = line(1, 'paused (human)') + line(4, 'resumed')
  assert.deepEqual(due(state, 5.9, { ledger }), [])
  assert.deepEqual(kinds(due(state, 6.1, { ledger })), ['1 staying'])
})

test('work that has said what it waits for is held until another wave moves', () => {
  const state = sweep([wave(1, { waits: 'the made-up supplier' }), wave(2, { stage: 'Plan' })])
  const said = line(1, 'wave 2 stage: Plan') + line(2, 'wave 1 waits: the made-up supplier')
  assert.deepEqual(due(state, 4, { ledger: said }), [])
  assert.deepEqual(due(state, 4, { ledger: said + line(3, 'wave 1 step: merging') }), [], 'its own moves do not count')
  assert.deepEqual(kinds(due(state, 4, { ledger: said + line(3, 'wave 2 stage: Build') })), ['1 landing'])
  const asked = sweep([wave(1), wave(2, { stage: 'Plan' })], { asks: [{ n: 1, wave: 1, at: T0 + 2 * H }] })
  assert.deepEqual(due(asked, 4), [])
  assert.deepEqual(due(asked, 4, { ledger: line(3, 'wave 2 shipped: done') }), [], 'an open question holds, whatever else moves')
  asked.asks[0].nowait = true
  assert.deepEqual(kinds(due(asked, 4)), ['1 landing'], 'an ask that nothing waits on holds nothing')
})

test('nothing is raised for a run that is paused, over or with the person, nor for a shipped wave', () => {
  for (const more of [{ status: 'paused' }, { status: 'stopped' }, { status: 'finished' }, { status: 'with-you' }, { stage: 'Charter' }]) {
    assert.deepEqual(due(sweep([wave(1)], more), 30), [], JSON.stringify(more))
  }
  const shipped = sweep([wave(1, { status: 'shipped', tasks: [{ id: 'T1', status: 'running' }] }), wave(2, { status: 'queued' })])
  assert.deepEqual(kinds(due(shipped, 30)), ['run old'])
})

test('a build is watched by its own stage', () => {
  const state = { shape: 'build', status: 'running', stage: 'Ship', createdAt: T0, stageSince: T0, asks: [] }
  assert.equal(due(state, 1.5)[0].text, 'This run has been landing for 1 h 30.')
  assert.deepEqual(due({ ...state, asks: [{ n: 1, at: T0 }] }, 1.5), [])
})

// A run folder and a repository whose origin is a made-up GitHub one, with a sweep's wave branch in it.
function landingRun({ pr = null, ...more } = {}) {
  const root = makeRepo()
  git(root, 'remote', 'add', 'origin', 'git@github.com:made-up/thing.git')
  git(root, 'branch', 'lcw/made-up-wave-1')
  const dir = tmp('stuck-run')
  const state = sweep([wave(1, { branch: 'lcw/made-up-wave-1', pr })], { repoRoot: root, ...more })
  state.sweep.into = 'main'
  const run = { dir, state, paths: { ledger: `${dir}/ledger.md` } }
  return { run, tip: git(root, 'rev-parse', 'HEAD'), file: () => JSON.parse(fs.readFileSync(`${dir}/stuck.json`, 'utf8')) }
}
const github = (answer) => {
  const calls = []
  const gh = (cwd, ...a) => { calls.push(a.join(' ')); if (answer instanceof Error) throw answer; return JSON.stringify(answer) }
  return { gh, calls }
}
const mergedInto = (base, head) => ({ number: 7, state: 'MERGED', baseRefName: base, headRefOid: head })

test('a wave merged elsewhere is reported as merged, gives no mark, and GitHub is asked once', () => {
  const { run, tip, file } = landingRun()
  const { gh, calls } = github([mergedInto('main', tip)])
  assert.deepEqual(look({ run, now: T0 + 1.5 * H, gh }), { marks: [], merged: [{ wave: 1, pr: 7 }] })
  assert.deepEqual(file().marks, [])
  assert.deepEqual(look({ run, now: T0 + 1.7 * H, gh }), { marks: [], merged: [] })
  assert.equal(calls.length, 1)
  assert.match(calls[0], /--head lcw\/made-up-wave-1 --state merged/)
})

test('a merge into another branch, or of less than the wave now holds, leaves the mark', () => {
  for (const answer of [(tip) => mergedInto('lcw/elsewhere', tip), () => mergedInto('main', '0'.repeat(40)), (tip) => ({ ...mergedInto('main', tip), state: 'OPEN' })]) {
    const { run, tip } = landingRun({ pr: 7 })
    const found = look({ run, now: T0 + 1.5 * H, gh: github(answer(tip)).gh })
    assert.deepEqual([kinds(found.marks), found.merged], [['1 landing'], []])
  }
})

test('when GitHub cannot be asked the mark stands and is kept until it no longer holds', () => {
  const { run, file } = landingRun()
  const { gh } = github(new Error('no network'))
  const [mark] = look({ run, now: T0 + 1.5 * H, gh }).marks
  assert.equal(mark.text, 'Wave 1 has been landing for 1 h 30.')
  assert.deepEqual(look({ run, now: T0 + 2 * H, gh }).marks, [])
  assert.deepEqual(file().marks.map((m) => [m.text, m.at]), [['Wave 1 has been landing for 2 h.', at(1.5)]])
  run.state.sweep.waves[0].status = 'shipped'
  look({ run, now: T0 + 2.5 * H, gh })
  assert.deepEqual(file().marks, [])
})

test('a broken stuck.json is started again', () => {
  const { run, file } = landingRun()
  for (const broken of ['{"seen":', '{"seen":null,"marks":{}}', 'null']) {
    fs.writeFileSync(`${run.dir}/stuck.json`, broken)
    assert.equal(look({ run, now: T0 + 1.5 * H, gh: github([]).gh }).marks.length, 1)
    assert.equal(file().marks.length, 1)
  }
})

test('a shipped wave is still landing until merged, where the sweep merges as it goes', () => {
  const shipped = (more = {}, prs = 'merged') => {
    const state = sweep([wave(1, { status: 'shipped', merged: false, pr: 7, ...more })])
    state.sweep.prs = prs
    return state
  }
  assert.equal(due(shipped(), 70 / 60)[0].text, 'Wave 1 has been landing for 1 h 10.')
  const older = shipped({ stageSince: undefined })
  assert.equal(due(older, 2, { ledger: line(0.5, 'wave 1 stage: Ship') })[0].text, 'Wave 1 has been landing for 1 h 30.')
  for (const over of [shipped({}, 'end'), shipped({ merged: true }), shipped({ empty: true })]) assert.deepEqual(due(over, 70 / 60), [])
})

test('GitHub is asked about a shipped wave, and a merge there is reported', () => {
  const { run, tip } = landingRun({ pr: 7 })
  run.state.sweep.prs = 'merged'
  Object.assign(run.state.sweep.waves[0], { status: 'shipped', merged: false })
  assert.deepEqual(look({ run, now: T0 + 70 / 60 * H, gh: github(mergedInto('main', tip)).gh }), { marks: [], merged: [{ wave: 1, pr: 7 }] })
})

test('a wave is called by its first fix, cut on a word, and how many more it holds', () => {
  const named = (...names) => due(sweep([wave(3, { requirements: names.map((name) => ({ name })) })]), 70 / 60)[0].text
  assert.equal(named('Exports by email', 'b', 'c'), 'Wave 3 (Exports by email, and 2 more) has been landing for 1 h 10.')
  assert.equal(named('Send the made up monthly report to every made up reader by email on time'),
    'Wave 3 (Send the made up monthly report to every made up reader by…) has been landing for 1 h 10.')
})

test('a Build that has said what it waits for is held, and is raised again once that is gone', () => {
  const build = { shape: 'build', status: 'running', stage: 'Build', createdAt: T0, stageSince: T0 }
  const said = line(1, 'waits: the made-up supplier')
  assert.deepEqual(due({ ...build, waits: 'the made-up supplier' }, 4, { ledger: said }), [])
  assert.deepEqual(kinds(due(build, 4, { ledger: said })), ['run staying'])
})

test('the age of a run is counted from its approval, not from the night before it', () => {
  const state = { shape: 'build', status: 'running', stage: 'Build', createdAt: T0 }
  const ledger = line(0, 'run started: Made-up work') + line(14, 'stage: Spec') + line(15, 'stage: Build')
  assert.equal(runningFor(state, ledger, T0 + 16 * H), 2 * H)
  assert.equal(runningFor({ ...state, approved: { at: at(13) } }, ledger, T0 + 16 * H), 3 * H)
  assert.equal(runningFor({ ...state, stage: 'Brainstorm' }, line(0, 'run started: Made-up work'), T0 + 16 * H), 0, 'not approved yet')
  const swept = line(0, 'stage: Charter') + line(10, 'stage: Hunt; round 1') + line(11, 'wave 1 stage: Build')
  assert.equal(runningFor({ ...state, stage: 'Hunt' }, swept, T0 + 12 * H), 2 * H)
})
