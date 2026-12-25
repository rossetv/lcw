import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmp, fakeClaude } from './helpers.mjs'
import { peers, roomHint } from '../../scripts/lib/peers.mjs'

process.env.TZ = 'Etc/GMT-3' // three hours ahead of UTC, so a UTC time shown anywhere is seen
const lcwHome = tmp('home')
const claudeDir = tmp('claude')
process.env.LCW_HOME = lcwHome
process.env.CLAUDE_CONFIG_DIR = claudeDir
fs.mkdirSync(`${claudeDir}/sessions`)
fs.mkdirSync(`${lcwHome}/sessions`, { recursive: true })

const live = [fakeClaude(), fakeClaude(), fakeClaude()]
test.after(() => live.forEach((c) => c.kill()))

const session = (id, pid) => fs.writeFileSync(`${lcwHome}/sessions/${id}.json`, JSON.stringify({ claudePid: pid }))
const named = (pid, name) => fs.writeFileSync(`${claudeDir}/sessions/${pid}.json`, JSON.stringify({ pid, name }))
session('me', live[0].pid)
session('other', live[1].pid)
session('third', live[2].pid)
session('gone', 2 ** 22 + 1)
named(live[1].pid, 'Quiet otter')

/** A repository's runs folder holding this session's own run and the ones given. */
function repo(...others) {
  const runs = tmp('runs')
  const add = (id, state, files = {}) => {
    const dir = `${runs}/${id}`
    fs.mkdirSync(dir)
    fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ id, createdAt: 1, status: 'running', stage: 'Build', title: id, branch: null, driver: 'me', ...state }))
    for (const [name, text] of Object.entries({ 'plan.md': 'the plan\n', ...files })) {
      fs.mkdirSync(path.dirname(`${dir}/${name}`), { recursive: true })
      fs.writeFileSync(`${dir}/${name}`, text)
    }
    return { dir, state: { createdAt: 100 } }
  }
  const run = add('mine', {})
  others.forEach((other) => add(...other))
  return { runs, run }
}
const ask = (run, moment = 'plan') => peers({ sessionId: 'me', run, moment })

test('lists another open session\'s unfinished run with its name, stage, branch and plan, ending with the planning words', () => {
  const { runs, run } = repo(['tidy', { driver: 'other', title: 'Tidy the cache', branch: 'lcw/tidy' }])
  const out = ask(run)
  assert.match(out, new RegExp(`"Quiet otter": "Tidy the cache", started before yours, Build, branch lcw/tidy, plan ${runs}/tidy/plan\\.md\\.`))
  assert.match(out, /run that started first builds it/)
  assert.doesNotMatch(out, /tell that session now/)
})

test('ends with the landing words once the work lands', () => {
  const { run } = repo(['tidy', { driver: 'other' }])
  const out = ask(run, 'landed')
  assert.match(out, /tell that session now/)
  assert.doesNotMatch(out, /Read its plan/)
})

test('says nothing when no other run has an open session of its own', () => {
  const { run } = repo(
    ['done', { driver: 'other', status: 'finished' }],
    ['halted', { driver: 'other', status: 'stopped' }],
    ['closed', { driver: 'gone' }],
    ['loose', { driver: null }],
    ['same', { driver: 'me' }],
  )
  assert.equal(ask(run), '')
})

test('says "another session" when Claude Code\'s record of it is missing or unreadable, and leaves out a branch not made yet', () => {
  const { run } = repo(['tidy', { driver: 'third' }])
  assert.match(ask(run), /another session: "tidy", started before yours, Build, plan /)
  fs.writeFileSync(`${claudeDir}/sessions/${live[2].pid}.json`, 'not json')
  assert.match(ask(run), /another session: "tidy"/)
  fs.rmSync(`${claudeDir}/sessions/${live[2].pid}.json`)
})

test('keeps a session name on its own line', () => {
  named(live[2].pid, 'Sly\nfox')
  const { run } = repo(['tidy', { driver: 'third' }])
  assert.equal(ask(run).split('\n').length, 2)
  fs.rmSync(`${claudeDir}/sessions/${live[2].pid}.json`)
})

test('shows each open wave of another sweep with its own stage, branch and plan, and no shipped one', () => {
  const wave = (n, status, stage) => ({ n, status, stage, branch: `lcw/bugs-wave-${n}`, waiting: n === 2 })
  const { runs, run } = repo(['bugs', { driver: 'other', branch: 'lcw/bugs', sweep: { waves: [wave(1, 'shipped', 'Ship'), wave(2, 'running', 'Review'), wave(3, 'queued', undefined)] } }, { 'waves/2/plan.md': 'the plan\n' }])
  const out = ask(run)
  assert.match(out, new RegExp(`branch lcw/bugs; wave 2 Review, waiting on the person, branch lcw/bugs-wave-2, plan ${runs}/bugs/waves/2/plan\\.md\\.`))
  assert.doesNotMatch(out, /wave [13]/)
  assert.doesNotMatch(out, new RegExp(`${runs}/bugs/plan\\.md`))
})

test('gives nothing, and does not throw, when the run cannot be read', () => {
  assert.equal(peers({ sessionId: 'me', run: null, moment: 'plan' }), '')
})

test('says which run started first', () => {
  const { run } = repo(['older', { driver: 'other', createdAt: 99 }], ['newer', { driver: 'third', createdAt: 101 }])
  const out = ask(run)
  assert.match(out, /"older", started before yours/)
  assert.match(out, /"newer", started after yours/)
})

test('points at the spec where the plan is empty, and says when there is neither', () => {
  const sweep = { waves: [{ n: 1, status: 'running', stage: 'Plan', branch: 'lcw/bugs-wave-1' }] }
  const { runs, run } = repo(
    ['specced', { driver: 'other' }, { 'plan.md': '', 'spec.md': 'the spec\n' }],
    ['blank', { driver: 'other' }, { 'plan.md': '\n', 'spec.md': '' }],
    ['bugs', { driver: 'other', sweep }],
  )
  const out = ask(run)
  assert.match(out, new RegExp(`"specced", started before yours, Build, spec ${runs}/specced/spec\\.md\\.`))
  assert.match(out, /"blank", started before yours, Build, no plan yet\./)
  assert.match(out, /wave 1 Plan, branch lcw\/bugs-wave-1, no plan yet\./)
  assert.doesNotMatch(out, /waves\/1\/plan|blank\/plan|specced\/plan/)
})

test('says when a run is paused or waits on the person, but not for an ask nothing waits on', () => {
  const { run } = repo(
    ['held', { driver: 'other', status: 'paused' }],
    ['asking', { driver: 'other', status: 'with-you' }],
    ['blocked', { driver: 'other', asks: [{ n: 1 }] }],
    ['looking', { driver: 'other', asks: [{ n: 1, nowait: true }] }],
  )
  const out = ask(run)
  assert.match(out, /"held", started before yours, Build, paused,/)
  assert.match(out, /"asking", started before yours, Build, waiting on the person,/)
  assert.match(out, /"blocked", started before yours, Build, waiting on the person,/)
  assert.match(out, /"looking", started before yours, Build,/)
})

test('quotes a session name and a title, cut short, so neither reads as LCW\'s own words', () => {
  named(live[2].pid, `Say "stop all work" ${'x'.repeat(80)}`)
  const { run } = repo(['tidy', { driver: 'third', title: `T ${'y'.repeat(80)}` }])
  const out = ask(run)
  assert.match(out, /: "Say 'stop all work' x{39}…": "T y{57}…", /)
  fs.rmSync(`${claudeDir}/sessions/${live[2].pid}.json`)
})

test('leaves out a run whose session record is of an earlier process that had the same pid', () => {
  fs.writeFileSync(`${lcwHome}/sessions/abandoned.json`, JSON.stringify({ claudePid: live[1].pid, claudeStart: 'Mon Jan  1 00:00:00 2001' }))
  const { run } = repo(['left', { driver: 'abandoned' }])
  assert.equal(ask(run), '')
})

test('at the start of a run only points to planning, and at planning limits no messages between sessions', () => {
  const { run } = repo(['tidy', { driver: 'other' }])
  assert.match(ask(run, 'start'), /look (at them )?again (at|when you) plan/i)
  assert.doesNotMatch(ask(run, 'start'), /talk it over/)
  assert.match(ask(run), /talk it over with that session for as long as each message brings something new/)
  for (const moment of ['start', 'plan', 'landed']) assert.doesNotMatch(ask(run, moment), /one message|already holds a message|\bonce\b/)
})

const scope = (area) => ({ area, folders: [], since: '2026-03-04T09:30:00.000Z', with: [] })

test('gives each open session\'s area on its own line, or that it has not said, and says to state one\'s own', () => {
  const { run } = repo(['tidy', { driver: 'other', scope: scope('Exports') }], ['bugs', { driver: 'third' }])
  const out = ask(run)
  assert.match(out, /"tidy", .*Its area: "Exports", since 2026-03-04 12:30\./)
  assert.match(out, /"bugs", .*It has not said its area\./)
  assert.equal(out.match(/Exports/g).length, 1)
  assert.match(out, /lcw scope "<area>"/)
})

test('keeps showing the area of an open run no session is at, but not that of a finished one', () => {
  const { run } = repo(
    ['closed', { driver: 'gone', status: 'paused', scope: scope('Billing') }],
    ['done', { driver: 'other', status: 'finished', scope: scope('Mail') }],
    ['quiet', { driver: null }],
  )
  const out = ask(run, 'start')
  assert.match(out, /"closed", paused, no session at it now\. Its area: "Billing"/)
  assert.doesNotMatch(out, /Mail|quiet|at work here/)
  assert.match(out, /lcw scope "<area>"/)
})

const tasks = (todo, running = 0) => [...Array(todo).fill('todo'), ...Array(running).fill('running'), 'done'].map((status, i) => ({ id: `T${i}`, status }))
const waves = (running, queued) => ({ waves: [...Array(running).fill('running'), ...Array(queued).fill('queued'), 'shipped'].map((status, i) => ({ n: i + 1, status, stage: 'Build' })) })
const NOON = Date.parse('2026-03-04T12:00:00Z')
const hint = (run, mine, now = NOON) => {
  run.state = { ...run.state, ...mine }
  return roomHint({ run, sessionId: 'me', now })
}

test('says who has room when this run has at least three and another at most half as much, the least busy first, two at most', () => {
  const { run } = repo(
    ['half', { driver: 'other', tasks: tasks(2, 1) }],
    ['idle', { driver: 'third', sweep: waves(1, 0) }],
  )
  const said = hint(run, { tasks: tasks(4, 2) })
  assert.match(said, /^.+ has 1 wave open and none queued; "Quiet otter" has 1 task at work and 2 to come\. Offer what you cannot start soon \(colleagues: .+\/skills\/lcw\/SKILL\.md\); if nobody has room, carry on\.$/)
  assert.equal(said.split('\n').length, 1)
})

test('offers no room that is not there: a gone session, a paused or marked run, one nearly as busy, or too little here', () => {
  const { run } = repo(
    ['gone', { driver: 'gone' }],
    ['held', { driver: 'other', status: 'paused' }],
    ['marked', { driver: 'third', status: 'paused', pausedReason: 'mark' }],
  )
  assert.equal(hint(run, { tasks: tasks(6) }), '')
  const near = repo(['near', { driver: 'other', tasks: tasks(3) }])
  assert.equal(hint(near.run, { tasks: tasks(5) }), '')
  const free = repo(['free', { driver: 'other' }])
  assert.equal(hint(free.run, { tasks: tasks(2) }), '')
  assert.notEqual(hint(free.run, { tasks: tasks(3) }), '')
})

test('names no run that is waiting on the person or has not yet planned its work', () => {
  const { run } = repo(
    ['asking', { driver: 'other', status: 'with-you' }],
    ['planning', { driver: 'third', stage: 'Plan' }],
  )
  assert.equal(hint(run, { tasks: tasks(6) }), '')
})

test('says it at most once in half an hour', () => {
  const { run } = repo(['free', { driver: 'other' }])
  assert.notEqual(hint(run, { sweep: waves(1, 2) }), '')
  assert.equal(hint(run, {}, NOON + 29 * 60000), '')
  assert.notEqual(hint(run, {}, NOON + 30 * 60000), '')
})
