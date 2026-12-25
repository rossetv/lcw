import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { announce, goals, goalsOf, joinGoal, leaveGoal, openGoal, say, since, speak, standing, strike } from '../../scripts/lib/goals.mjs'

const NOON = Date.parse('2020-01-15T12:00:00Z')
const HOUR = 36e5
const ana = { id: 'aaaa', name: 'Ana' } // one repository
const bo = { id: 'bbbb', name: 'Bo' } // another
const live = () => true
const at = { live, now: NOON }
const later = { now: NOON }

let dir
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lcw-goals-'))
  process.env.LCW_HOME = dir
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const the = (name, now = NOON) => goals({ live, now }).find((g) => g.slug === name)
const texts = (lines) => lines.map((l) => l.text)

test('a member in another repository finds the goal by name and sees the same boards, not its own lines as new', () => {
  openGoal('Ship the Thing', ana, at)
  announce('ship-the-thing', ana, 'the API is frozen', later)
  joinGoal('Ship the Thing', bo, at)
  say('ship-the-thing', bo, 'taking the client', later)
  const goal = the('ship-the-thing')
  assert.deepEqual(texts(standing(goal)), ['the API is frozen'])
  assert.deepEqual(texts(since(goal, 0, bo)), ['the API is frozen'])
  assert.deepEqual(since(goal, 0, ana).map((l) => [l.text, l.by.name]), [['taking the client', 'Bo']])
  assert.deepEqual(since(goal, 2, ana), [])
  assert.deepEqual(goalsOf(bo, later).map((g) => g.slug), ['ship-the-thing'])
})

test('a struck line is not given to a late member, and anyone strikes it and takes over speaking', () => {
  openGoal('g', ana, at)
  const n = announce('g', ana, 'deploy on Friday', later)
  announce('g', ana, 'no schema changes', later)
  speak('g', ana, later)
  joinGoal('g', bo, at)
  assert.equal(strike('g', n, later), true)
  speak('g', bo, later)
  assert.deepEqual(texts(since(the('g'), 0, bo)), ['no schema changes'])
  assert.deepEqual(texts(standing(the('g'))), ['no schema changes'])
  assert.equal(the('g').speaker.id, bo.id)
  assert.equal(say('g', bo, 'numbers never come back', later), 3)
})

test('a member that leaves stops speaking for the goal', () => {
  openGoal('g', ana, at)
  speak('g', ana, later)
  joinGoal('g', bo, at)
  leaveGoal('g', ana, later)
  assert.equal(the('g').speaker, null)
  assert.deepEqual(goalsOf(ana, later), [])
})

test('old chatter drops off by age and by number while announcements stand', () => {
  openGoal('g', ana, at)
  announce('g', ana, 'holds', later)
  say('g', ana, 'yesterday', later)
  assert.deepEqual(the('g', NOON + 25 * HOUR).chatter, [])
  assert.deepEqual(texts(standing(the('g', NOON + 25 * HOUR))), ['holds'])
  for (let i = 1; i <= 41; i++) say('g', ana, `line ${i}`, later)
  const kept = the('g').chatter
  assert.equal(kept.length, 40)
  assert.equal(kept[0].text, 'line 2')
  assert.deepEqual(texts(standing(the('g'))), ['holds'])
})

test('a goal whose members all ended is not listed or joined, and opening its title starts afresh', () => {
  openGoal('g', ana, at)
  announce('g', ana, 'from before', later)
  const ended = { live: (id) => id === bo.id, now: NOON }
  assert.deepEqual(goals(ended), [])
  assert.throws(() => joinGoal('g', bo, ended), /no goal named g/)
  openGoal('g', bo, ended)
  assert.deepEqual(standing(the('g')), [])
  assert.deepEqual(the('g').members.map((m) => m.who.id), [bo.id])
})

test('a name that does not exist and an empty line are errors, and a damaged file counts as absent', () => {
  assert.throws(() => say('nowhere', ana, 'hello'), /no goal named nowhere/)
  openGoal('g', ana, at)
  assert.throws(() => announce('g', ana, ' \n '), /empty/)
  fs.writeFileSync(path.join(dir, 'goals', 'g.json'), '{ half')
  assert.deepEqual(goals(at), [])
  assert.throws(() => say('g', ana, 'hello'), /no goal named g/)
  openGoal('g', ana, at)
  assert.equal(the('g').title, 'g')
})

test('a name that points elsewhere stays inside the folder', () => {
  openGoal('../x', ana, at)
  say('../x', ana, 'here', later)
  assert.deepEqual(fs.readdirSync(dir), ['goals'])
  assert.deepEqual(fs.readdirSync(path.join(dir, 'goals')), ['x.json'])
})

test('opening a goal removes files untouched for two weeks, but not one with an open member', () => {
  openGoal('dead', bo, at)
  openGoal('quiet', ana, at)
  const old = new Date(NOON - 15 * 24 * HOUR)
  for (const name of ['dead', 'quiet']) fs.utimesSync(path.join(dir, 'goals', `${name}.json`), old, old)
  openGoal('new', ana, { live: (id) => id === ana.id, now: NOON })
  assert.deepEqual(fs.readdirSync(path.join(dir, 'goals')).sort(), ['new.json', 'quiet.json'])
})

test('two processes writing at once lose no line', async () => {
  openGoal('g', ana, { live, now: Date.now() })
  const script = path.join(dir, 'writer.mjs')
  const goalsUrl = new URL('../../scripts/lib/goals.mjs', import.meta.url).href
  fs.writeFileSync(script, `import { say } from ${JSON.stringify(goalsUrl)}
process.once('message', () => { for (let i = 0; i < 20; i++) say('g', { id: 'w', name: 'W' }, process.argv[2] + i); process.disconnect() })
process.send('ready')
`)
  const writers = ['a', 'b'].map((tag) => fork(script, [tag]))
  await Promise.all(writers.map((w) => new Promise((done) => w.once('message', done))))
  const exits = writers.map((w) => new Promise((done) => w.once('exit', done)))
  for (const w of writers) w.send('go')
  assert.deepEqual(await Promise.all(exits), [0, 0])
  const lines = the('g', Date.now()).chatter
  assert.equal(new Set(texts(lines)).size, 40)
  assert.deepEqual(lines.map((l) => l.n), Array.from({ length: 40 }, (_, i) => i + 1))
})

test('whatever title opened a goal finds it again, as does the name the goal is listed under', () => {
  const long = `${'a'.repeat(79)} and then some more words`
  const titles = [long, 'Оплата картой', '支払いカード', '漢'.repeat(120), '𠜎'.repeat(120)]
  for (const title of titles) {
    const { slug } = openGoal(title, ana, at)
    say(title, ana, 'by title', later)
    say(slug, ana, 'by name', later)
    joinGoal(title, bo, at)
    assert.deepEqual(texts(the(slug).chatter), ['by title', 'by name'], title)
  }
  assert.equal(goals(at).length, titles.length)
})

test('two titles that differ do not share a goal, in any script or past the length of a name', () => {
  const start = 'a'.repeat(90)
  for (const title of ['Оплата', 'Возврат', 'Задача 1', 'Проект 1', `${start} one`, `${start} two`]) openGoal(title, ana, at)
  assert.equal(goals(at).length, 6)
})

test('a title with no letter or digit is refused', () => {
  assert.throws(() => openGoal('🚀 !!', ana, at), /letter or a digit/)
})
