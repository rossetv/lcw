import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, fakeClaude } from './helpers.mjs'
import { peers } from '../../scripts/lib/peers.mjs'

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
  const add = (id, state) => {
    const dir = `${runs}/${id}`
    fs.mkdirSync(dir)
    fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ id, createdAt: 1, status: 'running', stage: 'Build', title: id, branch: null, driver: 'me', ...state }))
    return { dir, state: {} }
  }
  const run = add('mine', {})
  others.forEach(([id, state]) => add(id, state))
  return { runs, run }
}
const ask = (run, moment = 'plan') => peers({ sessionId: 'me', run, moment })

test('lists another open session\'s unfinished run with its name, stage, branch and plan, ending with the planning words', () => {
  const { runs, run } = repo(['tidy', { driver: 'other', title: 'Tidy the cache', branch: 'lcw/tidy' }])
  const out = ask(run)
  assert.match(out, new RegExp(`Quiet otter: Tidy the cache, Build, branch lcw/tidy, plan ${runs}/tidy/plan\\.md\\.`))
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
  assert.match(ask(run), /another session: tidy, Build, plan /)
  fs.writeFileSync(`${claudeDir}/sessions/${live[2].pid}.json`, 'not json')
  assert.match(ask(run), /another session: tidy/)
  fs.rmSync(`${claudeDir}/sessions/${live[2].pid}.json`)
})

test('keeps a session name on its own line', () => {
  named(live[2].pid, 'Sly\nfox')
  const { run } = repo(['tidy', { driver: 'third' }])
  assert.equal(ask(run).split('\n').length, 2)
  fs.rmSync(`${claudeDir}/sessions/${live[2].pid}.json`)
})

test('shows each open wave of another sweep with its own stage, branch and plan, and no shipped one', () => {
  const wave = (n, status, stage) => ({ n, status, stage, branch: `lcw/bugs-wave-${n}` })
  const { runs, run } = repo(['bugs', { driver: 'other', branch: 'lcw/bugs', sweep: { waves: [wave(1, 'shipped', 'Ship'), wave(2, 'running', 'Review'), wave(3, 'queued', undefined)] } }])
  const out = ask(run)
  assert.match(out, new RegExp(`branch lcw/bugs; wave 2 Review, branch lcw/bugs-wave-2, plan ${runs}/bugs/waves/2/plan\\.md\\.`))
  assert.doesNotMatch(out, /wave [13]/)
  assert.doesNotMatch(out, new RegExp(`${runs}/bugs/plan\\.md`))
})

test('gives nothing, and does not throw, when the run cannot be read', () => {
  assert.equal(peers({ sessionId: 'me', run: null, moment: 'plan' }), '')
})
