// A goal several sessions work on, with its chatter kept outside any repository, in a folder of its own that is never
// renamed: `<name>_<date>_<time>`, the local time it was opened. In it `team.json` is the record, with the newest lines
// only; `lines.jsonl` every line said or struck, only ever added to; `chatter.txt` the same as text for a person. Every
// member may do everything; nothing here tells anyone of a new line.
import fs from 'node:fs'
import { opening, stamp, unmarked } from '../../lib/format.mjs'
import { fnv1a32hex } from '../../lib/key.mjs'
import { locked } from './outside.mjs'
import { forgetReads, home, readJson, removeFile, writeAtomic } from './store.mjs'

const HOUR = 36e5
const OLD_FILE_MS = 14 * 24 * HOUR
const NAME_CHARS = 80
const NAME_BYTES = 200 // a file system takes 255, and the time in a folder's name needs its share
const NEWEST = 20 // as many as `goal show` prints, which is the most any view takes
// no name holds `_` or a dot
const TEAM = /^([^_.]+)_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d(?:-\d+)?$/

const folder = () => `${home()}/goals`

const cut = (text, chars, bytes) => {
  const some = [...text].slice(0, chars)
  while (Buffer.byteLength(some.join('')) > bytes) some.pop()
  return some.join('').replace(/-+$/, '')
}

/** The letters and digits of a title, in any script. A name made here comes out of it unchanged. */
function nameOf(title) {
  const whole = String(title).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
  if (!whole) throw new Error('a goal needs a letter or a digit in its name')
  if (cut(whole, NAME_CHARS, NAME_BYTES) === whole) return whole
  // the hash keeps apart long titles that begin alike
  return `${cut(whole, NAME_CHARS - 9, NAME_BYTES - 9)}-${fnv1a32hex(whole)}`
}

const iso = (ms) => new Date(ms).toISOString()
const recordFile = (dir) => `${dir}/team.json`
const linesFile = (dir) => `${dir}/lines.jsonl`
/** The text file that holds every line of a goal. */
export const chatterFile = (goal) => `${goal.dir}/chatter.txt`
const oneLine = (text) => {
  const line = unmarked(text).replace(/\s+/g, ' ').trim()
  if (!line) throw new Error('the line is empty')
  return line
}

const listed = (dir) => {
  try { return fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] }
}
const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0

// two different lines may hold one number, so a line is the same only where all of it is
const keyOf = (l) => JSON.stringify([l.n, l.at, l.by?.id, l.text])
const inOrder = (a, b) => a.n - b.n || Date.parse(a.at) - Date.parse(b.at)

/** Every line of the goal in a folder, a struck one saying when and by whom. A strike names a line by its key. */
function readLines(dir) {
  let text = ''
  try { text = fs.readFileSync(linesFile(dir), 'utf8') } catch {}
  const lines = new Map()
  for (const row of text.split('\n')) {
    let entry
    try { entry = JSON.parse(row) } catch { continue }
    if (entry.strike === undefined) {
      if (!lines.has(keyOf(entry))) lines.set(keyOf(entry), entry)
      continue
    }
    const line = lines.get(entry.strike)
    if (line && !line.struck) line.struck = { at: entry.at, by: entry.by }
  }
  return [...lines.values()].sort(inOrder)
}

/** Every line of a goal, struck ones too: its record holds only the newest that stand. */
export const everyLine = (goal) => readLines(goal.dir)

/**
 * The lines that go on holding and are not struck, newest first. A copy of LCW that knows of none writes the record's
 * list back as it found it, so it counts only when taken at the size the record has now.
 */
export const decisions = (goal) => (goal.holding?.size === goal.size ? [...goal.holding.lines] : everyLine(goal).filter((l) => l.holds && !l.struck)).reverse()

const strikeOf = (line, struck) => ({ strike: keyOf(line), ...struck })

function addLines(dir, entries) {
  if (!entries.length) return
  const file = linesFile(dir)
  const size = sizeOf(file)
  let cutShort = false
  if (size) {
    const last = Buffer.alloc(1)
    const handle = fs.openSync(file, 'r')
    try { fs.readSync(handle, last, 0, 1, size - 1) } finally { fs.closeSync(handle) }
    cutShort = last[0] !== 10
  }
  // a write cut short has no end of line, and the next must not join it
  fs.appendFileSync(file, (cutShort ? '\n' : '') + entries.map((e) => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600 })
}

// the status line parses the record at every draw, so of the person's message it holds only what a view shows
const brief = (line) => (line.words ? { ...line, words: { at: line.words.at, text: opening(line.words.text), ...(line.words.pressed ? { pressed: true } : {}) } } : line)

/** What the record takes from the lines; `size` is that of the file it was taken from. */
function summed(dir, last = 0) {
  const size = sizeOf(linesFile(dir))
  const lines = readLines(dir)
  const standing = lines.filter((l) => !l.struck)
  const holding = { size, lines: standing.filter((l) => l.holds).map(brief) }
  return { lines, record: { last: lines.reduce((most, l) => Math.max(most, l.n), last), count: standing.length, chatter: standing.slice(-NEWEST).map(brief), holding, size } }
}

/** The goal in a folder, `dir`; null when its record cannot be read. */
function load(dir) {
  const goal = readJson(recordFile(dir))
  if (![goal?.members, goal?.chatter].every(Array.isArray)) return null
  // lines are written before the record, so one stopped between the two leaves the record behind them
  return { ...goal, ...(sizeOf(linesFile(dir)) === goal.size ? {} : summed(dir, goal.last).record), dir }
}

// no break or escape sequence gets through, so that no text passes for a heading
const flat = (text) => unmarked(text).replace(/[\s\p{Cc}]+/gu, ' ')
const writer = (who) => flat(who?.name ?? 'a colleague')

// each break of their message starts an indented row, so that nothing in it begins a row or passes for a heading
const indented = (text, indent) => String(text).split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/).map((row) => indent + row.replace(/\p{Cc}+/gu, ' ')).join('\n')

const personRows = ({ at, text, session, pressed, question }) => {
  const how = `${pressed ? ', pressed' : ''}${question ? `, to the question "${flat(question)}"` : ''}`
  return `        the person, ${stamp(Date.parse(at))}, in ${flat(session.name)} (${flat(session.id).slice(0, 8)})${how}\n${indented(text, '            ')}\n`
}

/** A line as the text file holds it: its time, number and writer, its text, and the person's message kept with it. */
export function entry(l) {
  const holds = l.holds ? `  holds for ${flat(l.holds)}` : ''
  const struck = l.struck ? `  (struck ${stamp(Date.parse(l.struck.at))} by ${writer(l.struck.by)})` : ''
  return `${stamp(Date.parse(l.at))}  line ${l.n}  ${writer(l.by)}${holds}${struck}\n    ${flat(l.text)}\n${l.words ? personRows(l.words) : ''}`
}

const asText = (goal, lines) => [`The chatter of "${flat(goal.title)}" (${goal.slug}), every line. Times are local.\n`, ...lines.map(entry)].join('\n')

/** Writes a goal's record and text from its lines, which are to be added before this. */
function save(goal) {
  const { dir, ...rest } = goal
  const { lines, record } = summed(dir, rest.last)
  Object.assign(goal, record)
  // it holds the start of what the person wrote, so it is its owner's alone, as the other files are
  writeAtomic(recordFile(dir), JSON.stringify({ ...rest, ...record }, null, 2) + '\n', 0o600)
  // only a view of the lines: a failure would have the line said again, and the next save writes it whole
  try { writeAtomic(chatterFile(goal), asText(goal, lines), 0o600) } catch {}
}

const folders = (slug) => listed(folder())
  .filter((e) => e.isDirectory() && (slug === undefined ? TEAM.test(e.name) : TEAM.exec(e.name)?.[1] === slug))
  .map((e) => `${folder()}/${e.name}`).sort()

/** Whether a goal is over for good: another took its name, or it ended long ago. It is read no more at every look. */
const isPast = (dir) => fs.existsSync(`${dir}/past`)
const byOpening = (a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt) || 0
const loaded = (dirs) => dirs.map(load).filter(Boolean).sort(byOpening)

/** The goal that has a name now, open or lately ended. */
const current = (slug) => loaded(folders(slug).filter((d) => !isPast(d))).at(-1) ?? null

/** One goal for each name that has one. */
const all = () => [...new Map(loaded(folders().filter((d) => !isPast(d))).map((goal) => [goal.slug, goal])).values()]

const alive = (goal, live) => goal.members.some((m) => live(m.who.id))

/** Whether a folder holds more than an empty record and its text: one that does not is not worth keeping. */
const wrote = (dir) => listed(dir).some((e) => !['team.json', 'chatter.txt'].includes(e.name) && !e.name.endsWith('.tmp'))

function retire(dir) {
  if (wrote(dir)) writeAtomic(`${dir}/past`, '')
  else fs.rmSync(dir, { recursive: true, force: true })
}

/** A folder for a goal of this name opened at `ms`: a new one, or one already there that `mine` says is this goal's. */
function folderFor(slug, ms, mine = () => false) {
  const when = stamp(ms).slice(0, 19).replace(' ', '_').replaceAll(':', '-')
  for (let i = 1; ; i++) {
    const dir = `${folder()}/${slug}_${when}${i > 1 ? `-${i}` : ''}`
    if (fs.existsSync(dir) && !mine(dir)) continue
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }
}

/**
 * The goal in a flat file, as an older LCW writes one, its `chatter` every line; null when it cannot be read. An older
 * one still trims `chatter` to a day and 40 lines at any write and keeps its own `announcements`, but writes `log` back
 * as it found it, and `struck` likewise.
 */
function readFlat(file) {
  const goal = readJson(file)
  if (![goal?.members, goal?.chatter].every(Array.isArray)) return null
  const { log, struck, announcements, ...rest } = goal
  const lines = new Map([log, goal.chatter, announcements, struck].flatMap((l) => l ?? []).map((l) => [keyOf(l), l]))
  return { ...rest, chatter: [...lines.values()].sort(inOrder) }
}

/**
 * The files an older LCW keeps flat in the folder, by team: `<name>.<kind>`, or `<name>.<ms>.<kind>` for one it set
 * aside at that time. A name holds no dot, so whatever stands before the first one is the name, whatever the kind.
 */
function flatTeams() {
  const teams = new Map()
  for (const e of listed(folder())) {
    const [, slug, aside, kind] = /^([^.]+)\.(?:(\d+)\.)?(.+)$/.exec(e.name) ?? []
    let named = false
    try { named = nameOf(slug ?? '') === slug } catch {}
    if (!named || !e.isFile() || e.name.endsWith('.tmp')) continue
    const key = `${slug}.${aside ?? ''}`
    if (!teams.has(key)) teams.set(key, { slug, aside: Number(aside) || 0, files: new Map() })
    teams.get(key).files.set(kind, `${folder()}/${e.name}`)
  }
  return [...teams.values()]
}

const flatRecord = (team) => team.files.get(team.aside ? 'log' : 'json')

/** Whether a flat team may be another than the one that has its name, which only knowing who is open can settle. */
function waits({ slug, aside, files }, live) {
  if (live || aside || !files.has('json')) return false
  const old = readFlat(files.get('json'))
  const now = old && current(slug)
  return !!now && now.openedAt !== old.openedAt
}

/** Appends one text file to another, or renames it where there is none to append to. */
function move(from, to) {
  if (!fs.existsSync(to)) return fs.renameSync(from, to)
  const text = fs.readFileSync(from, 'utf8')
  // already there when a run was stopped before the flat one went
  if (!fs.readFileSync(to, 'utf8').includes(text)) fs.appendFileSync(to, text)
  removeFile(from)
}

/**
 * Brings one flat team into a folder: that of the goal it is (the same opening time, or an open one of its name), else
 * its own. The flat record goes last, so that a run stopped anywhere finds the same folder and goes on. Into an open
 * one opened at another time, its lines take new numbers: members' read marks and `strike` go by them.
 */
function takeIn(team, live) {
  const { slug, aside, files } = team
  const record = flatRecord(team)
  const old = record ? readFlat(record) : null
  const opened = Date.parse(old?.openedAt) || aside || Math.min(...[...files.values()].map((f) => fs.statSync(f).mtimeMs))
  const now = aside ? null : current(slug)
  const joins = !!now && (old ? now.openedAt === old.openedAt || alive(now, live) : !record)
  const dir = joins ? now.dir : folderFor(slug, opened, (d) => !fs.existsSync(recordFile(d)) || (!!old && readJson(recordFile(d))?.openedAt === old.openedAt))
  if (aside) writeAtomic(`${dir}/past`, '')
  if (old) {
    const was = load(dir)
    const renumbers = joins && now.openedAt !== old.openedAt
    const goal = was ? {
      ...was,
      speaker: was.speaker ?? old.speaker,
      members: [...was.members, ...old.members.filter((m) => !was.members.some((w) => w.who.id === m.who.id))],
      last: renumbers ? was.last : Math.max(was.last, old.last ?? 0),
    } : { ...old, slug, dir }
    // a line given a new number is known again without it
    const same = renumbers ? (l) => JSON.stringify([l.at, l.by?.id, l.text]) : keyOf
    const have = new Map(readLines(dir).map((l) => [same(l), l]))
    addLines(dir, old.chatter.flatMap(({ struck, ...line }) => {
      const there = have.get(same(line))
      const added = there ? [] : [renumbers ? { ...line, n: ++goal.last } : line]
      return [...added, ...(struck && !there?.struck ? [strikeOf(there ?? added[0], struck)] : [])]
    }))
    save(goal)
    // how long ago it was last written decides when an ended one is past
    if (!was) fs.utimesSync(recordFile(dir), new Date(), fs.statSync(record).mtime)
  }
  for (const [kind, file] of files) {
    if (file === record) continue
    // the text is drawn anew from the lines
    if (kind === 'chatter.txt' && old) removeFile(file)
    else move(file, `${dir}/${kind}`)
  }
  if (old) removeFile(record)
  else if (record) fs.renameSync(record, recordFile(dir))
}

/** Takes in every flat team that can be, under the lock. */
function tidy(live) {
  for (const team of flatTeams()) {
    // one that fails keeps none of the others out, and is tried again at the next look
    try { if (!waits(team, live)) takeIn(team, live) } catch {}
  }
}

/** Takes in what an older LCW has written flat, before a look. */
function settle(live) {
  try {
    if (flatTeams().every((team) => waits(team, live))) return
    locked(folder(), () => {
      forgetReads()
      tidy(live)
    })
  } catch {}
}

/** Reads, changes and writes one goal while no other process does; `fn` puts the lines to add in `added`. */
const change = (name, fn, live) => locked(folder(), () => {
  forgetReads()
  tidy(live)
  const goal = current(nameOf(name))
  if (!goal) throw new Error(`there is no goal named ${nameOf(name)}`)
  const added = []
  const result = fn(goal, added)
  addLines(goal.dir, added)
  save(goal)
  return result
})

function enter(goal, who, now) {
  const member = goal.members.find((m) => m.who.id === who.id)
  if (member) member.who = who
  else goal.members.push({ who, joinedAt: iso(now) })
}

function removeOld(live, now) {
  const stale = (file) => {
    const written = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs
    return !!written && now - written >= OLD_FILE_MS
  }
  const sweep = (dir) => {
    for (const e of listed(dir)) if (e.name.endsWith('.tmp') && stale(`${dir}/${e.name}`)) removeFile(`${dir}/${e.name}`)
  }
  sweep(folder())
  for (const dir of folders()) {
    if (isPast(dir)) continue
    sweep(dir)
    if (!stale(recordFile(dir))) continue
    // one that cannot be read may hold lines
    const goal = load(dir)
    if (goal && !alive(goal, live)) retire(dir)
  }
}

/**
 * Opens the goal of this title; one with no member still an open session starts afresh. A goal that is open and
 * that `who` is not on is left alone and given back with `taken`, since it may be other work under the same name.
 */
export function openGoal(title, who, { live, now = Date.now() }) {
  const line = oneLine(title)
  return locked(folder(), () => {
    forgetReads()
    tidy(live)
    removeOld(live, now)
    const slug = nameOf(line)
    const old = current(slug)
    const open = !!old && alive(old, live)
    if (open && !old.members.some((m) => m.who.id === who.id)) return { ...old, taken: true }
    let goal = old
    if (!open) {
      for (const dir of folders(slug)) if (!isPast(dir) && load(dir)) retire(dir)
      goal = { slug, title: line, openedAt: iso(now), speaker: null, last: 0, members: [], dir: folderFor(slug, now) }
    }
    enter(goal, who, now)
    save(goal)
    return goal
  })
}

export function joinGoal(name, who, { live, now = Date.now() }) {
  return change(name, (goal) => {
    if (!alive(goal, live)) throw new Error(`there is no goal named ${nameOf(name)}`)
    enter(goal, who, now)
    return goal
  }, live)
}

export function leaveGoal(name, who) {
  change(name, (goal) => {
    goal.members = goal.members.filter((m) => m.who.id !== who.id)
    if (goal.speaker?.id === who.id) goal.speaker = null
  })
}

/** Adds a line to the chatter and gives its number. */
const add = (goal, added, who, text, now, words, holds) => {
  const n = ++goal.last
  added.push({ n, at: iso(now), by: who, text, ...(holds ? { holds } : {}), ...(words ? { words } : {}) })
  return n
}

/**
 * Says a line and gives its number; `words` is the person's message that LCW found for it, kept with it, and `holds`
 * whom their decision binds for as long as the line stands.
 */
export function say(name, who, text, { now = Date.now(), words, holds } = {}) {
  const line = oneLine(text)
  const whom = holds === undefined ? undefined : oneLine(holds)
  return change(name, (goal, added) => add(goal, added, who, line, now, words, whom))
}

/** Marks a line as struck, whoever wrote it, so that no session is told it; false when no line stands under `n`. */
export function strike(name, n, who, { now = Date.now() } = {}) {
  return change(name, (goal, added) => {
    const lines = readLines(goal.dir).filter((l) => l.n === Number(n) && !l.struck)
    for (const l of lines) added.push(strikeOf(l, { at: iso(now), by: who }))
    return lines.length > 0
  })
}

/** Makes this member the one who speaks to the person for the goal, and says so there; false when it already was. */
export function speak(name, who, { now = Date.now() } = {}) {
  return change(name, (goal, added) => {
    enter(goal, who, now)
    const takes = goal.speaker?.id !== who.id
    goal.speaker = who
    if (takes) add(goal, added, who, 'now speaks to the person', now)
    return takes
  })
}

/** The goals with at least one member that is an open session; `live` says whether an identity is one. */
export function goals({ live }) {
  settle(live)
  return all().filter((goal) => alive(goal, live))
}

/** Every goal that has its name now, open or lately ended. */
export function everyGoal() {
  settle()
  return all()
}

/** The goal of this name with no member still an open session, the latest one opened; null when there is none. */
export function endedGoal(name, { live }) {
  let slug
  try { slug = nameOf(name) } catch { return null }
  settle(live)
  const goal = loaded(folders(slug)).at(-1)
  return goal && (isPast(goal.dir) || !alive(goal, live)) ? goal : null
}

/**
 * Every team that has a folder, open ones first, each group newest opened first. Only the records are read, never the
 * lines. `record` is null where it cannot be read.
 */
export function everyTeam({ live }) {
  settle(live)
  return folders().map((dir) => {
    const [, slug, day, hour, minute, second] = /([^/_]+)_([\d-]+)_(\d\d)-(\d\d)-(\d\d)(?:-\d+)?$/.exec(dir)
    const read = readJson(recordFile(dir))
    const record = [read?.members, read?.chatter].every(Array.isArray) ? read : null
    const open = !!record && !isPast(dir) && alive(record, live)
    const openedAt = Date.parse(record?.openedAt) || Date.parse(`${day}T${hour}:${minute}:${second}`)
    return { dir, slug, record, open, openedAt, writtenAt: fs.statSync(recordFile(dir), { throwIfNoEntry: false })?.mtimeMs }
  }).sort((a, b) => b.open - a.open || b.openedAt - a.openedAt)
}

export const goalsOf = (who) => everyGoal().filter((goal) => goal.members.some((m) => m.who.id === who.id))
