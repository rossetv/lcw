import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { append } from '../../scripts/lib/message-log.mjs'
import { chatterFile, decisions, endedGoal, everyLine, goals, goalsOf, joinGoal, leaveGoal, openGoal, say, speak, strike } from '../../scripts/lib/goals.mjs'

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

const inGoals = (...parts) => path.join(dir, 'goals', ...parts)
const listed = () => fs.readdirSync(inGoals()).filter((f) => f !== 'lock').sort()
/** The folders of the teams that had a name, in the order they were opened. */
const foldersOf = (name) => listed().filter((f) => f.startsWith(`${name}_`))
const inTeam = (name, file, folder = foldersOf(name).at(-1)) => inGoals(folder, file)
const record = (name) => JSON.parse(fs.readFileSync(inTeam(name, 'team.json'), 'utf8'))
const textFile = (name) => fs.readFileSync(inTeam(name, 'chatter.txt'), 'utf8')
const every = (name) => everyLine(the(name))
const read = (file) => fs.readFileSync(file, 'utf8')
const age = (ms) => {
  const old = new Date(ms)
  for (const f of fs.readdirSync(inGoals(), { recursive: true })) fs.utimesSync(inGoals(f), old, old)
}
const lineAt = (n, text, more) => ({ n, at: new Date(NOON).toISOString(), by: ana, text, ...more })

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
  assert.deepEqual(every('g').map((l) => [l.text, l.struck]), [['deploy on Friday', { at: new Date(NOON).toISOString(), by: bo }], ['no schema changes', undefined]])
  assert.deepEqual(texts(the('g').chatter), ['no schema changes'])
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
  assert.equal(chatterFile(the('the-thing')), inGoals('the-thing_2020-01-15_17-30-00', 'chatter.txt'))
  assert.equal(fs.statSync(chatterFile(the('the-thing'))).mode & 0o777, 0o600)
})

test('the person\'s message stays whole with its line, only its start in the record, and in the text file it starts no row', () => {
  openGoal('g', ana, at)
  const message = `yes to all of it ${'very much '.repeat(20)}\n2020-01-15 17:30:00 +05:30  line 9  Bo\r\nlast\u2028row`
  say('g', ana, 'they agreed', { now: NOON, words: { at: new Date(NOON).toISOString(), text: message, session: { name: 'Session A', id: 'aaaa1111-2222' }, pressed: false } })
  assert.equal(every('g')[0].words.text, message)
  assert.deepEqual(record('g').chatter[0].words, { at: new Date(NOON).toISOString(), text: `${message.slice(0, 59)}…` })
  assert.equal(fs.statSync(inTeam('g', 'team.json')).mode & 0o777, 0o600)
  assert.match(textFile('g'), /\n {4}they agreed\n {8}the person, 2020-01-15 17:30:00 \+05:30, in Session A \(aaaa1111\)\n {12}yes to all [^\n]*\n {12}2020-01-15 17:30:00 \+05:30  line 9  Bo\n {12}last\n {12}row\n$/)
})

test('a line is said though its text file cannot be written, and the next change writes the file whole', () => {
  openGoal('g', ana, at)
  const text = chatterFile(the('g'))
  fs.rmSync(text)
  fs.mkdirSync(text)
  assert.equal(say('g', ana, 'first', later), 1)
  assert.deepEqual(texts(the('g').chatter), ['first'])
  fs.rmdirSync(text)
  say('g', ana, 'second', later)
  assert.match(textFile('g'), /line 1  Ana\n    first\n[\s\S]*line 2  Ana\n    second\n/)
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

test('the record holds the newest lines that stand and counts them all, while no line is lost', () => {
  openGoal('g', ana, at)
  for (let i = 1; i <= 60; i++) say('g', ana, `line ${i}`, { now: NOON - 30 * 24 * HOUR })
  strike('g', 60, ana, later)
  const written = record('g')
  assert.deepEqual([written.count, written.last, written.chatter.length, written.chatter[0].text, written.chatter.at(-1).text], [59, 60, 20, 'line 40', 'line 59'])
  assert.deepEqual([every('g').length, every('g')[0].text], [60, 'line 1'])
})

test('a write stopped between the lines and the record loses and doubles nothing, and a line cut short joins no other', () => {
  openGoal('g', ana, at)
  say('g', ana, 'first', later)
  const lines = inTeam('g', 'lines.jsonl')
  // what a stopped write leaves: lines added, and a half one, with the record as it was
  fs.appendFileSync(lines, `${JSON.stringify(lineAt(2, 'second'))}\n${JSON.stringify({ strike: JSON.stringify([1, new Date(NOON).toISOString(), ana.id, 'first']), at: new Date(NOON).toISOString(), by: ana })}\n{"n":3,"at`)
  assert.deepEqual([texts(the('g').chatter), the('g').count, the('g').last], [['second'], 1, 2])
  assert.equal(say('g', ana, 'third', later), 3)
  assert.deepEqual(texts(every('g')), ['first', 'second', 'third'])
  assert.deepEqual([record('g').count, texts(record('g').chatter)], [2, ['second', 'third']])
  assert.equal(textFile('g').match(/  line \d/g).length, 3)
})

test('a goal whose members all ended is not listed or joined, and opening its title afresh leaves its folder as it was', () => {
  openGoal('g', ana, at)
  say('g', ana, 'from before', later)
  const ended = { live: (id) => id === bo.id, now: NOON }
  assert.deepEqual(goals(ended), [])
  assert.throws(() => joinGoal('g', bo, ended), /no goal named g/)
  openGoal('g', bo, ended)
  assert.deepEqual(the('g').chatter, [])
  assert.deepEqual(the('g').members.map((m) => m.who.id), [bo.id])
  // opened in the same second, so the folder takes a suffix
  assert.deepEqual(foldersOf('g'), ['g_2020-01-15_17-30-00', 'g_2020-01-15_17-30-00-2'])
  say('g', bo, 'from after', later)
  assert.match(read(inTeam('g', 'chatter.txt', foldersOf('g')[0])), /from before/)
  assert.doesNotMatch(textFile('g'), /from before/)
})

test('a name that does not exist and an empty line are errors, and a damaged record counts as absent', () => {
  assert.throws(() => say('nowhere', ana, 'hello'), /no goal named nowhere/)
  openGoal('g', ana, at)
  say('g', ana, 'kept', later)
  assert.throws(() => say('g', ana, ' \n '), /empty/)
  fs.writeFileSync(inTeam('g', 'team.json'), '{ half')
  assert.deepEqual(goals(at), [])
  assert.throws(() => say('g', ana, 'hello'), /no goal named g/)
  openGoal('g', ana, { live, now: NOON + 1000 })
  assert.equal(the('g').title, 'g')
  // what could not be read may hold lines
  assert.match(read(inTeam('g', 'lines.jsonl', foldersOf('g')[0])), /kept/)
})

test('a name that points elsewhere stays inside the folder', () => {
  openGoal('../x', ana, at)
  say('../x', ana, 'here', later)
  assert.deepEqual(fs.readdirSync(dir), ['goals'])
  assert.deepEqual(listed(), ['x_2020-01-15_17-30-00'])
})

test('a title used again starts a new folder, and nothing of an ended team is moved or written into', () => {
  openGoal('g', ana, at)
  append(the('g'), { at: NOON, from: 'Ana', to: 'Cy', text: 'the first team' })
  const first = inTeam('g', 'messages.txt')
  // another team's name begins alike
  openGoal('g two', ana, at)
  openGoal('g', bo, { live: (id) => id === bo.id, now: NOON + 1000 })
  assert.equal(fs.existsSync(inTeam('g', 'messages.txt')), false)
  append(the('g'), { at: NOON, from: 'Bo', to: 'Di', text: 'the second team' })
  assert.match(read(first), /the first team/)
  assert.doesNotMatch(read(first), /the second team/)
  assert.deepEqual(listed(), ['g-two_2020-01-15_17-30-00', 'g_2020-01-15_17-30-00', 'g_2020-01-15_17-30-01'])
})

test('a title opened again by a team that wrote nothing leaves no empty folder behind', () => {
  openGoal('g', ana, at)
  say('g', ana, 'a real line', later)
  for (const [who, now] of [[bo, NOON + 1000], [ana, NOON + 2000], [bo, NOON + 3000]]) openGoal('g', who, { live: (id) => id === who.id, now })
  assert.deepEqual(foldersOf('g'), ['g_2020-01-15_17-30-00', 'g_2020-01-15_17-30-03'])
})

test('opening a goal clears ended ones that wrote nothing, and reads no more the ended ones that did', () => {
  openGoal('dead', bo, at)
  openGoal('said', bo, at)
  say('said', bo, 'keep me', later)
  openGoal('only messages', bo, at)
  append(the('only-messages'), { at: NOON, from: 'Bo', to: 'Di', text: 'kept' })
  openGoal('quiet', ana, at)
  fs.writeFileSync(inTeam('quiet', 'team.json.1.tmp'), '{')
  age(NOON - 15 * 24 * HOUR)
  const mine = (id) => id === ana.id
  openGoal('new', ana, { live: mine, now: NOON })
  assert.deepEqual(listed().map((f) => f.split('_')[0]), ['new', 'only-messages', 'quiet', 'said'])
  assert.equal(fs.existsSync(inTeam('quiet', 'team.json.1.tmp')), false)
  // past: not looked at again, though a member of it is resumed
  assert.deepEqual(goals({ live }).map((g) => g.slug).sort(), ['new', 'quiet'])
  const none = { live: mine }
  assert.deepEqual(texts(endedGoal('Said', none).chatter), ['keep me'])
  assert.match(read(inTeam('only-messages', 'messages.txt', path.basename(endedGoal('only messages', none).dir))), /kept/)
  assert.equal(endedGoal('dead', none), null)
  assert.equal(endedGoal('quiet', none), null, 'an open one has not ended')
  assert.equal(endedGoal('never', none), null)
})

// The released LCW keeps a team flat in `<name>.json`, and sees no folder. These two are its `load` and `save`, small.
const flatFile = (name, kind = 'json') => inGoals(`${name}.${kind}`)
const releasedLoad = (name) => {
  const goal = JSON.parse(read(flatFile(name)))
  const { log, struck, ...rest } = goal
  const lines = new Map([log, goal.chatter, goal.announcements, struck].flatMap((l) => l ?? []).map((l) => [JSON.stringify([l.n, l.at, l.by?.id, l.text]), l]))
  return { ...rest, announcements: [], chatter: [...lines.values()].sort((a, b) => a.n - b.n || Date.parse(a.at) - Date.parse(b.at)) }
}
const releasedSave = (name, goal) => {
  const log = goal.chatter.filter((l) => !l.struck)
  const struck = goal.chatter.filter((l) => l.struck)
  fs.mkdirSync(inGoals(), { recursive: true })
  fs.writeFileSync(flatFile(name), JSON.stringify({ ...goal, struck, log, chatter: log.slice(-40) }))
  fs.writeFileSync(flatFile(name, 'chatter.txt'), goal.chatter.map((l) => `${l.text}\n`).join(''))
}
const releasedTeam = (slug, members, lines = [], more = {}) => ({
  slug, title: slug, openedAt: new Date(NOON - HOUR).toISOString(), speaker: null, last: lines.length,
  members: members.map((who) => ({ who, joinedAt: new Date(NOON - HOUR).toISOString() })), announcements: [], chatter: lines, ...more,
})
const struckBy = { at: new Date(NOON).toISOString(), by: bo }

test('the flat files of an older LCW move into a folder for each team, whatever kinds there are, and running again changes nothing', () => {
  const aside = NOON - 2 * HOUR
  releasedSave('g', releasedTeam('g', [ana], [lineAt(1, 'wrong', { struck: struckBy }), lineAt(2, 'right')]))
  fs.writeFileSync(flatFile('g', 'messages.txt'), 'the open team\n')
  fs.writeFileSync(flatFile('g', 'later-kind.txt'), 'a kind of file added one day\n')
  fs.writeFileSync(flatFile(`g.${aside}`, 'log'), JSON.stringify({ ...releasedTeam('g', [bo], [lineAt(1, 'long ago')]), openedAt: new Date(aside - HOUR).toISOString() }))
  fs.writeFileSync(flatFile(`g.${aside}`, 'chatter.txt'), 'long ago\n')
  fs.writeFileSync(flatFile(`g.${aside}`, 'messages.txt'), 'the ended team\n')
  // the oldest form: no `log`, and a board of its own
  const oldest = releasedTeam('old', [ana], [lineAt(2, 'said')], { last: 3 })
  fs.writeFileSync(flatFile('old'), JSON.stringify({ ...oldest, announcements: [lineAt(1, 'announced')] }))
  const flat = new Map(listed().map((f) => [f, read(inGoals(f))]))

  const open = goals({ live, now: NOON })
  assert.deepEqual(listed(), ['g_2020-01-15_14-30-00', 'g_2020-01-15_16-30-00', 'old_2020-01-15_16-30-00'])
  assert.deepEqual(fs.readdirSync(inGoals('g_2020-01-15_16-30-00')).sort(), ['chatter.txt', 'later-kind.txt', 'lines.jsonl', 'messages.txt', 'team.json'])
  assert.deepEqual(open.map((g) => g.slug).sort(), ['g', 'old'])
  assert.deepEqual(every('g').map((l) => [l.text, !!l.struck]), [['wrong', true], ['right', false]])
  assert.match(textFile('g'), /struck [^)]* by Bo\)\n    wrong\n[\s\S]*    right\n/)
  assert.deepEqual(texts(every('old')), ['announced', 'said'])
  const ended = inGoals('g_2020-01-15_14-30-00')
  assert.equal(read(path.join(ended, 'messages.txt')), 'the ended team\n')
  assert.match(read(path.join(ended, 'chatter.txt')), /long ago/)
  assert.equal(read(inTeam('g', 'messages.txt')), 'the open team\n')

  // as after a run stopped before it removed what it had moved
  const kept = () => listed().flatMap((team) => fs.readdirSync(inGoals(team)).filter((f) => f !== 'past').sort().map((f) => [team, f, read(inGoals(team, f))]))
  const before = kept()
  for (const [f, text] of flat) fs.writeFileSync(inGoals(f), text)
  goals({ live, now: NOON })
  assert.deepEqual(listed(), ['g_2020-01-15_14-30-00', 'g_2020-01-15_16-30-00', 'old_2020-01-15_16-30-00'])
  assert.deepEqual(kept(), before)
})

test('a move stopped before the first record was written goes on in the folder it had begun', () => {
  releasedSave('g', releasedTeam('g', [ana], [lineAt(1, 'said')]))
  fs.mkdirSync(inGoals('g_2020-01-15_16-30-00'))
  assert.deepEqual(goalsOf(ana).map((g) => g.slug), ['g'])
  assert.deepEqual(listed(), ['g_2020-01-15_16-30-00'])
})

test('an older LCW that writes a team flat beside its open folder does not split it, loses no line and brings no struck one back', () => {
  openGoal('g', ana, at)
  say('g', ana, 'wrong', later)
  say('g', ana, 'kept', later)
  const wrong = every('g')[0]
  strike('g', 1, ana, later)
  // it sees no team, opens the title anew with a member of its own, and still holds a line as it stood before the strike
  releasedSave('g', releasedTeam('g', [bo], [], { openedAt: new Date(NOON + 5000).toISOString() }))
  const theirs = releasedLoad('g')
  theirs.chatter.push(wrong, lineAt(1, 'from the older one', { by: bo }), lineAt(2, 'struck there', { by: bo, struck: struckBy }))
  releasedSave('g', theirs)
  const asWritten = read(flatFile('g'))

  const [team] = goals(at)
  assert.deepEqual(listed(), ['g_2020-01-15_17-30-00'])
  assert.deepEqual(team.members.map((m) => m.who.id), [ana.id, bo.id])
  const lines = () => every('g').map((l) => [l.n, l.text, !!l.struck])
  // its own lines take the next free numbers, so that none shares one, and a strike goes with its line
  const all = [[1, 'wrong', true], [2, 'kept', false], [3, 'from the older one', false], [4, 'struck there', true]]
  assert.deepEqual(lines(), all)
  fs.writeFileSync(flatFile('g'), asWritten)
  goals(at)
  assert.deepEqual(lines(), all)
  assert.doesNotMatch(listed().join(), /json/)
})

test('a flat team of a name whose folder has ended is a team of its own, and waits until it is known who is open', () => {
  openGoal('g', ana, at)
  say('g', ana, 'from before', later)
  releasedSave('g', releasedTeam('g', [bo], [lineAt(1, 'anew', { by: bo })], { openedAt: new Date(NOON + 1000).toISOString() }))
  const before = new Date(NOON)
  fs.utimesSync(inGoals(), before, before)
  assert.deepEqual(goalsOf(bo), [])
  assert.equal(fs.existsSync(flatFile('g')), true)
  // not even the lock is taken: the status line would see the folder change and draw again, for ever
  assert.equal(fs.statSync(inGoals()).mtimeMs, NOON)
  assert.deepEqual(goals({ live: (id) => id === bo.id }).map((g) => texts(g.chatter)), [['anew']])
  assert.deepEqual(foldersOf('g'), ['g_2020-01-15_17-30-00', 'g_2020-01-15_17-30-01'])
  assert.deepEqual(texts(everyLine(endedGoal('g', { live: () => false }))), ['anew'])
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
  const lines = every('g')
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

const theirWords = { at: new Date(NOON).toISOString(), text: `two reviews first, ${'and so on '.repeat(30)}`, session: { name: 'Ana', id: 'aaaa' }, pressed: false }

test('a line that goes on holding stays in the record past the newest twenty, briefly, until it is struck', () => {
  openGoal('g', ana, at)
  const n = say('g', ana, 'two reviews first', { now: NOON, words: theirWords, holds: 'everyone ⟦ok⟧' })
  for (let i = 0; i < 25; i++) say('g', ana, `fact ${i}`, later)
  assert.ok(!texts(record('g').chatter).includes('two reviews first'))
  const [kept] = record('g').holding.lines
  assert.deepEqual([kept.n, kept.holds, kept.words.text.length <= 60], [n, 'everyone [ok]', true])
  assert.deepEqual(decisions(the('g')).map((l) => l.text), ['two reviews first'])
  assert.match(textFile('g'), /line 1 {2}Ana {2}holds for everyone \[ok\]\n/)

  strike('g', n, ana, later)
  assert.deepEqual(record('g').holding.lines, [])
  assert.match(textFile('g'), /line 1 {2}Ana {2}holds for everyone \[ok\] {2}\(struck /)
})

test('the decisions are right where the record is behind its lines, or was written by a copy that knows none', () => {
  openGoal('g', ana, at)
  say('g', ana, 'first', { now: NOON, holds: 'everyone' })
  const file = inTeam('g', 'team.json')
  const write = (change) => fs.writeFileSync(file, JSON.stringify(change(record('g'))))
  const held = () => decisions(the('g')).map((l) => l.text)

  // behind its lines: a say stopped before the record was written
  fs.appendFileSync(inTeam('g', 'lines.jsonl'), `${JSON.stringify(lineAt(2, 'second', { holds: 'Bo' }))}\n`)
  assert.deepEqual(held(), ['second', 'first'])

  // one that knows no such key writes it back as it was after a strike, with the new size beside it
  say('g', ana, 'third', later)
  const stale = record('g')
  strike('g', 1, ana, later)
  write((now) => ({ ...now, holding: stale.holding }))
  assert.deepEqual(held(), ['second'])

  // or leaves it out: shown from the lines, and put back at the next write
  write(({ holding, ...rest }) => rest)
  assert.deepEqual(held(), ['second'])
  say('g', ana, 'fourth', later)
  assert.deepEqual(record('g').holding.lines.map((l) => l.text), ['second'])
})

test('a flat team folded in keeps its lines that go on holding in the record', () => {
  releasedSave('g', releasedTeam('g', [ana], [lineAt(1, 'from the flat one', { holds: 'everyone' })]))
  goals(at)
  assert.deepEqual(record('g').holding.lines.map((l) => [l.n, l.holds]), [[1, 'everyone']])
})
