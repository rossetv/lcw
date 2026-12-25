import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goals, goalsOf, joinGoal, leaveGoal, openGoal, say, speak, strike } from '../../scripts/lib/goals.mjs'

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

const fileOf = (name) => path.join(dir, 'goals', `${name}.json`)
const logs = () => fs.readdirSync(path.join(dir, 'goals')).filter((f) => f.endsWith('.log'))

test('a member in another repository finds the goal by name and sees the same chatter', () => {
  openGoal('Ship the Thing', ana, at)
  say('ship-the-thing', ana, 'the API is frozen', later)
  joinGoal('Ship the Thing', bo, at)
  say('ship-the-thing', bo, 'taking the client', later)
  assert.deepEqual(the('ship-the-thing').chatter.map((l) => [l.text, l.by.name]), [['the API is frozen', 'Ana'], ['taking the client', 'Bo']])
  assert.deepEqual(goalsOf(bo).map((g) => g.slug), ['ship-the-thing'])
})

test('a struck line is gone, and a number never comes back', () => {
  openGoal('g', ana, at)
  const n = say('g', ana, 'deploy on Friday', later)
  say('g', ana, 'no schema changes', later)
  joinGoal('g', bo, at)
  assert.equal(strike('g', n), true)
  assert.equal(strike('g', n), false)
  assert.deepEqual(texts(the('g').chatter), ['no schema changes'])
  assert.equal(say('g', bo, 'numbers never come back', later), 3)
})

test('one who takes over speaking says so in the chatter, once', () => {
  openGoal('g', ana, at)
  joinGoal('g', bo, at)
  assert.equal(speak('g', ana, later), true)
  assert.equal(speak('g', ana, later), false)
  assert.equal(speak('g', bo, later), true)
  assert.equal(the('g').speaker.id, bo.id)
  assert.deepEqual(the('g').chatter.map((l) => [l.by.name, l.text]), [['Ana', 'now speaks to the person'], ['Bo', 'now speaks to the person']])
})

test('a member that leaves stops speaking for the goal', () => {
  openGoal('g', ana, at)
  speak('g', ana, later)
  joinGoal('g', bo, at)
  leaveGoal('g', ana)
  assert.equal(the('g').speaker, null)
  assert.deepEqual(goalsOf(ana), [])
})

test('no line drops off, by age or by number', () => {
  openGoal('g', ana, at)
  for (let i = 1; i <= 60; i++) say('g', ana, `line ${i}`, { now: NOON - 30 * 24 * HOUR })
  say('g', ana, 'today', later)
  assert.equal(the('g').chatter.length, 61)
  assert.equal(the('g').chatter[0].text, 'line 1')
})

test('what an older LCW announced is in the chatter once, by its time, and the file still reads there', () => {
  const line = (n, text, hours) => ({ n, at: new Date(NOON - hours * HOUR).toISOString(), by: ana, text })
  openGoal('g', ana, at)
  const old = { ...JSON.parse(fs.readFileSync(fileOf('g'), 'utf8')), last: 3, announcements: [line(1, 'holds', 50), line(3, 'holds too', 1)], chatter: [line(2, 'said', 2)] }
  fs.writeFileSync(fileOf('g'), JSON.stringify(old))
  assert.deepEqual(texts(the('g').chatter), ['holds', 'said', 'holds too'])
  say('g', ana, 'after', later)
  const written = JSON.parse(fs.readFileSync(fileOf('g'), 'utf8'))
  assert.deepEqual(texts(written.chatter), ['holds', 'said', 'holds too', 'after'])
  // the older one reads a goal only where this is an array
  assert.deepEqual(written.announcements, [])
})

test('a goal whose members all ended is not listed or joined, and opening its title afresh keeps its log', () => {
  openGoal('g', ana, at)
  say('g', ana, 'from before', later)
  const ended = { live: (id) => id === bo.id, now: NOON }
  assert.deepEqual(goals(ended), [])
  assert.throws(() => joinGoal('g', bo, ended), /no goal named g/)
  openGoal('g', bo, ended)
  assert.deepEqual(the('g').chatter, [])
  assert.deepEqual(the('g').members.map((m) => m.who.id), [bo.id])
  assert.equal(logs().length, 1)
  assert.match(fs.readFileSync(path.join(dir, 'goals', logs()[0]), 'utf8'), /from before/)
})

test('a name that does not exist and an empty line are errors, and a damaged file counts as absent', () => {
  assert.throws(() => say('nowhere', ana, 'hello'), /no goal named nowhere/)
  openGoal('g', ana, at)
  assert.throws(() => say('g', ana, ' \n '), /empty/)
  fs.writeFileSync(path.join(dir, 'goals', 'g.json'), '{ half')
  assert.deepEqual(goals(at), [])
  assert.throws(() => say('g', ana, 'hello'), /no goal named g/)
  openGoal('g', ana, at)
  assert.equal(the('g').title, 'g')
  // what could not be read may hold lines
  assert.equal(fs.readFileSync(path.join(dir, 'goals', logs()[0]), 'utf8'), '{ half')
})

test('a name that points elsewhere stays inside the folder', () => {
  openGoal('../x', ana, at)
  say('../x', ana, 'here', later)
  assert.deepEqual(fs.readdirSync(dir), ['goals'])
  assert.deepEqual(fs.readdirSync(path.join(dir, 'goals')), ['x.json'])
})

test('opening a goal clears ended ones with no line, and never a log or one with an open member', () => {
  openGoal('dead', bo, at)
  openGoal('said', bo, at)
  say('said', bo, 'keep me', later)
  openGoal('quiet', ana, at)
  fs.writeFileSync(path.join(dir, 'goals', 'x.1.log'), '{}')
  fs.writeFileSync(path.join(dir, 'goals', 'x.json.1.tmp'), '{')
  const old = new Date(NOON - 15 * 24 * HOUR)
  for (const f of fs.readdirSync(path.join(dir, 'goals'))) fs.utimesSync(path.join(dir, 'goals', f), old, old)
  openGoal('new', ana, { live: (id) => id === ana.id, now: NOON })
  assert.deepEqual(fs.readdirSync(path.join(dir, 'goals')).sort(), ['new.json', 'quiet.json', 'said.json', 'x.1.log'])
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
