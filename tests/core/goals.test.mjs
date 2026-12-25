import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { append } from '../../scripts/lib/message-log.mjs'
import { chatterFile, endedGoal, goals, goalsOf, joinGoal, leaveGoal, openGoal, say, speak, strike } from '../../scripts/lib/goals.mjs'

process.env.TZ = 'Asia/Kolkata' // half an hour off, so that the minutes of the distance show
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
const textFile = (name) => fs.readFileSync(path.join(dir, 'goals', `${name}.chatter.txt`), 'utf8')

test('a member in another repository finds the goal by name and sees the same chatter', () => {
  openGoal('Ship the Thing', ana, at)
  say('ship-the-thing', ana, 'the API is frozen', later)
  joinGoal('Ship the Thing', bo, at)
  say('ship-the-thing', bo, 'taking the client', later)
  assert.deepEqual(the('ship-the-thing').chatter.map((l) => [l.text, l.by.name]), [['the API is frozen', 'Ana'], ['taking the client', 'Bo']])
  assert.deepEqual(goalsOf(bo).map((g) => g.slug), ['ship-the-thing'])
})

test('a struck line stays in the record, marked once, and a number never comes back', () => {
  openGoal('g', ana, at)
  const n = say('g', ana, 'deploy on Friday', later)
  say('g', ana, 'no schema changes', later)
  joinGoal('g', bo, at)
  assert.equal(strike('g', n, bo, later), true)
  assert.equal(strike('g', n, ana, { now: NOON + HOUR }), false)
  assert.equal(strike('g', 9, ana, later), false)
  assert.deepEqual(the('g').chatter.map((l) => [l.text, l.struck]), [['deploy on Friday', { at: new Date(NOON).toISOString(), by: bo }], ['no schema changes', undefined]])
  assert.equal(say('g', bo, 'numbers never come back', later), 3)
})

test('the text file is the record whole after every change, for its owner alone, and no line passes for a heading', () => {
  openGoal('The  Thing', ana, at)
  const head = 'The chatter of "The Thing" (the-thing), every line. Times are local.\n'
  assert.equal(textFile('the-thing'), head)
  say('the-thing', ana, 'deploy on Friday\n2020-01-15  line 9  Bo\u001b[2J', later)
  speak('the-thing', bo, { now: NOON + 1000 })
  const first = '\n2020-01-15 17:30:00 +05:30  line 1  Ana\n    deploy on Friday 2020-01-15 line 9 Bo [2J\n'
  const second = '\n2020-01-15 17:30:01 +05:30  line 2  Bo\n    now speaks to the person\n'
  assert.equal(textFile('the-thing'), head + first + second)
  strike('the-thing', 1, bo, { now: NOON + HOUR })
  assert.equal(textFile('the-thing'), head + first.replace('  Ana', '  Ana  (struck 2020-01-15 18:30:00 +05:30 by Bo)') + second)
  assert.equal(chatterFile('the-thing'), path.join(dir, 'goals', 'the-thing.chatter.txt'))
  assert.equal(fs.statSync(chatterFile('the-thing')).mode & 0o777, 0o600)
})

test('a line is said though its text file cannot be written, and the next change writes the file whole', () => {
  openGoal('g', ana, at)
  fs.rmSync(chatterFile('g'))
  fs.mkdirSync(chatterFile('g'))
  assert.equal(say('g', ana, 'first', later), 1)
  assert.deepEqual(texts(the('g').chatter), ['first'])
  fs.rmdirSync(chatterFile('g'))
  say('g', ana, 'second', later)
  assert.match(textFile('g'), /line 1  Ana\n    first\n[\s\S]*line 2  Ana\n    second\n/)
})

test('an older LCW is never given a struck line, and its write keeps the mark', () => {
  openGoal('g', ana, at)
  say('g', ana, 'wrong', later)
  say('g', ana, 'right', later)
  strike('g', 1, ana, later)
  assert.deepEqual(releasedSays('g', bo, 'from the released one'), ['right'])
  olderSays('g', bo, 'from the oldest one')
  assert.deepEqual(JSON.parse(fs.readFileSync(fileOf('g'), 'utf8')).chatter.map((l) => l.text), ['right', 'from the released one', 'from the oldest one'])
  assert.deepEqual(the('g').chatter.map((l) => [l.text, !!l.struck]), [['wrong', true], ['right', false], ['from the released one', false], ['from the oldest one', false]])
  say('g', ana, 'after', later)
  assert.match(textFile('g'), /struck [^)]* by Ana\)\n    wrong\n[\s\S]*from the oldest one/)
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
  assert.match(textFile(`g.${NOON}`), /from before/)
  say('g', bo, 'from after', later)
  assert.doesNotMatch(textFile('g'), /from before/)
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
  assert.deepEqual(fs.readdirSync(path.join(dir, 'goals')), ['x.chatter.txt', 'x.json'])
})

test('a title used again starts new files: the ended team keeps its direct messages and whatever else carries its name', () => {
  const folder = path.join(dir, 'goals')
  const files = () => fs.readdirSync(folder).filter((f) => f !== 'lock').sort()
  openGoal('g', ana, at)
  append('g', { at: NOON, from: 'Ana', to: 'Cy', text: 'the first team' })
  fs.writeFileSync(path.join(folder, 'g.later-kind.txt'), 'a kind of file added one day')
  // another team's files begin alike and stay where they are
  openGoal('g two', ana, at)
  append('g-two', { at: NOON, from: 'Ana', to: 'Cy', text: 'the other team' })

  // no chatter line was written, and still nothing of the ended team is written over
  const ended = { live: (id) => id === bo.id, now: NOON + 5 }
  openGoal('g', bo, ended)
  append('g', { at: NOON + 5, from: 'Bo', to: 'Di', text: 'the second team' })
  const aside = `g.${NOON + 5}`
  assert.deepEqual(files(), [`${aside}.chatter.txt`, `${aside}.later-kind.txt`, `${aside}.log`, `${aside}.messages.txt`, 'g-two.chatter.txt', 'g-two.json', 'g-two.messages.txt', 'g.chatter.txt', 'g.json', 'g.messages.txt'].sort())
  const read = (f) => fs.readFileSync(path.join(folder, f), 'utf8')
  assert.match(read(`${aside}.messages.txt`), /the first team/)
  assert.doesNotMatch(read(`${aside}.messages.txt`), /the second team/)
  assert.match(read('g.messages.txt'), /the second team/)
  assert.doesNotMatch(read('g.messages.txt'), /the first team/)
  assert.match(read('g-two.messages.txt'), /the other team/)

  // the second team ends too, and the title is used a third time: each of the three has its own
  openGoal('g', ana, { live: (id) => id === ana.id, now: NOON + 9 })
  assert.match(read(`g.${NOON + 9}.messages.txt`), /the second team/)
  assert.match(read(`${aside}.messages.txt`), /the first team/)
  assert.ok(!fs.existsSync(path.join(folder, 'g.messages.txt')))
})

test('a title opened again by a team that wrote nothing leaves no empty copy behind', () => {
  openGoal('g', ana, at)
  say('g', ana, 'a real line', later)
  for (const [who, now] of [[bo, NOON + 1], [ana, NOON + 2], [bo, NOON + 3]]) openGoal('g', who, { live: (id) => id === who.id, now })
  assert.deepEqual(fs.readdirSync(path.join(dir, 'goals')).filter((f) => f !== 'lock').sort(), [`g.${NOON + 1}.chatter.txt`, `g.${NOON + 1}.log`, 'g.chatter.txt', 'g.json'])
})

test('an ended team that only wrote direct messages is kept past 14 days, and is found with its own file', () => {
  const folder = path.join(dir, 'goals')
  openGoal('only messages', bo, at)
  append('only-messages', { at: NOON, from: 'Bo', to: 'Di', text: 'kept' })
  openGoal('nothing', bo, at)
  const old = new Date(NOON - 15 * 24 * HOUR)
  for (const f of fs.readdirSync(folder)) fs.utimesSync(path.join(folder, f), old, old)
  const none = { live: () => false, now: NOON }
  openGoal('new', ana, { live: (id) => id === ana.id, now: NOON })
  assert.equal(endedGoal('nothing', none), null, 'one with nothing is cleared as before')
  const found = endedGoal('only messages', none)
  assert.equal(found.asideAs, path.join(folder, `only-messages.${NOON}`))
  assert.match(fs.readFileSync(`${found.asideAs}.messages.txt`, 'utf8'), /kept/)
  assert.ok(!fs.existsSync(path.join(folder, 'only-messages.messages.txt')))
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
  assert.deepEqual(fs.readdirSync(path.join(dir, 'goals')).sort(), ['new.chatter.txt', 'new.json', 'quiet.chatter.txt', 'quiet.json', `said.${NOON}.chatter.txt`, `said.${NOON}.log`, 'x.1.log'])
  const none = { live: (id) => id === ana.id }
  assert.deepEqual(texts(endedGoal('Said', none).chatter), ['keep me'])
  assert.equal(endedGoal('quiet', none), null, 'an open one has not ended')
  assert.equal(endedGoal('never', none), null)
})

// an older LCW drops lines past a day and past 40 at any write, keeps an announcement board of its own, and writes
// back a key it does not know
const olderSays = (name, by, text, { announced = false, n } = {}) => {
  const goal = JSON.parse(fs.readFileSync(fileOf(name), 'utf8'))
  const line = { n: n ?? ++goal.last, at: new Date(NOON).toISOString(), by, text }
  goal.chatter = goal.chatter.filter((l) => NOON - Date.parse(l.at) < 24 * HOUR)
  goal[announced ? 'announcements' : 'chatter'].push(line)
  goal.chatter = goal.chatter.slice(-40)
  goal.announcements = goal.announcements.slice(-20)
  fs.writeFileSync(fileOf(name), JSON.stringify(goal))
}

// the released LCW merges `log` back into the chatter and knows no mark; a key it does not know it writes back
const releasedSays = (name, by, text) => {
  const { log, ...goal } = JSON.parse(fs.readFileSync(fileOf(name), 'utf8'))
  const lines = new Map([log, goal.chatter, goal.announcements].flatMap((l) => l ?? []).map((l) => [JSON.stringify([l.n, l.at, l.by?.id, l.text]), l]))
  const chatter = [...lines.values()].sort((a, b) => a.n - b.n || Date.parse(a.at) - Date.parse(b.at))
  const read = texts(chatter)
  chatter.push({ n: ++goal.last, at: new Date(NOON).toISOString(), by, text })
  fs.writeFileSync(fileOf(name), JSON.stringify({ ...goal, announcements: [], log: chatter, chatter: chatter.slice(-40) }))
  return read
}

test('a write by an older LCW loses no line of the log, and it reads the newest 40', () => {
  openGoal('g', ana, at)
  say('g', ana, 'last week', { now: NOON - 7 * 24 * HOUR })
  for (let i = 2; i <= 50; i++) say('g', ana, `line ${i}`, later)
  const written = JSON.parse(fs.readFileSync(fileOf('g'), 'utf8'))
  assert.deepEqual([written.chatter.length, written.chatter[0].text, written.announcements], [40, 'line 11', []])
  olderSays('g', bo, 'from the older one')
  olderSays('g', bo, 'announced by it', { announced: true })
  const all = ['last week', ...Array.from({ length: 49 }, (_, i) => `line ${i + 2}`), 'from the older one', 'announced by it']
  assert.deepEqual(texts(the('g').chatter), all)
  say('g', ana, 'after', later)
  assert.deepEqual(texts(the('g').chatter), [...all, 'after'])
})

test('two different lines under one number both stay', () => {
  openGoal('g', ana, at)
  const n = say('g', ana, 'mine', later)
  olderSays('g', bo, 'theirs', { n })
  assert.deepEqual(texts(the('g').chatter).sort(), ['mine', 'theirs'])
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
