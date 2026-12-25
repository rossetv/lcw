// A goal several sessions work on, with its chatter kept outside any repository: a log of every line, of which
// sessions read the end. Every member may do everything; nothing here tells anyone of a new line.
import fs from 'node:fs'
import { fnv1a32hex } from '../../lib/key.mjs'
import { locked } from './outside.mjs'
import { forgetReads, home, readJson, removeFile, writeJson } from './store.mjs'

const HOUR = 36e5
const OLD_READERS_MOST = 40
const OLD_FILE_MS = 14 * 24 * HOUR
const NAME_CHARS = 80
const NAME_BYTES = 200 // a file system takes 255, and the ending and a temp file's suffix need their share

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

const fileOf = (name) => `${folder()}/${nameOf(name)}.json`
const iso = (ms) => new Date(ms).toISOString()
const oneLine = (text) => {
  const line = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!line) throw new Error('the line is empty')
  return line
}

/**
 * The goal in a file, its `chatter` every line; null when there is none that can be read. An older LCW trims `chatter`
 * to a day and 40 lines at any write and keeps its own `announcements`, but writes `log` back as it found it.
 */
function load(file) {
  const goal = readJson(file)
  if (![goal?.members, goal?.chatter].every(Array.isArray)) return null
  const { log, ...rest } = goal
  // two different lines may hold one number, so a line is the same only where all of it is
  const lines = new Map([log, goal.chatter, goal.announcements].flatMap((l) => l ?? []).map((l) => [JSON.stringify([l.n, l.at, l.by?.id, l.text]), l]))
  return { ...rest, announcements: [], chatter: [...lines.values()].sort((a, b) => a.n - b.n || Date.parse(a.at) - Date.parse(b.at)) }
}

// an older LCW reads a goal only where `announcements` is an array, so one stays
const save = (file, goal) => writeJson(file, { ...goal, log: goal.chatter, chatter: goal.chatter.slice(-OLD_READERS_MOST) })

const alive = (goal, live) => goal.members.some((m) => live(m.who.id))

const all = () => {
  let files = []
  try { files = fs.readdirSync(folder()) } catch {}
  return files.filter((f) => f.endsWith('.json')).map((f) => load(`${folder()}/${f}`)).filter(Boolean)
}

/** Reads, changes and writes one goal while no other process does. */
const change = (name, fn) => locked(folder(), () => {
  forgetReads()
  const goal = load(fileOf(name))
  if (!goal) throw new Error(`there is no goal named ${nameOf(name)}`)
  const result = fn(goal)
  save(fileOf(name), goal)
  return result
})

function enter(goal, who, now) {
  const member = goal.members.find((m) => m.who.id === who.id)
  if (member) member.who = who
  else goal.members.push({ who, joinedAt: iso(now) })
}

function removeOld(live, now) {
  for (const f of fs.readdirSync(folder())) {
    if (!/\.(json|tmp)$/.test(f)) continue
    const file = `${folder()}/${f}`
    const written = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs
    if (!written || now - written < OLD_FILE_MS) continue
    // a goal with lines is their log, and one that cannot be read may be
    const goal = f.endsWith('.json') && load(file)
    if (f.endsWith('.tmp')) removeFile(file)
    else if (goal && !alive(goal, live)) {
      // renamed, so that it is not read again at every look for the open goals
      if (goal.chatter.length) fs.renameSync(file, `${folder()}/${f.slice(0, -'.json'.length)}.${now}.log`)
      else removeFile(file)
    }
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
    removeOld(live, now)
    const file = fileOf(line)
    const old = load(file)
    const open = !!old && alive(old, live)
    if (open && !old.members.some((m) => m.who.id === who.id)) return { ...old, taken: true }
    const goal = open ? old
      : { slug: nameOf(line), title: line, openedAt: iso(now), speaker: null, last: 0, members: [], announcements: [], chatter: [] }
    enter(goal, who, now)
    // the log of an ended goal of this title is set aside, not written over
    if (!open && (old ? old.chatter.length : fs.existsSync(file))) fs.renameSync(file, `${folder()}/${goal.slug}.${now}.log`)
    save(file, goal)
    return goal
  })
}

export function joinGoal(name, who, { live, now = Date.now() }) {
  return change(name, (goal) => {
    if (!alive(goal, live)) throw new Error(`there is no goal named ${nameOf(name)}`)
    enter(goal, who, now)
    return goal
  })
}

export function leaveGoal(name, who) {
  change(name, (goal) => {
    goal.members = goal.members.filter((m) => m.who.id !== who.id)
    if (goal.speaker?.id === who.id) goal.speaker = null
  })
}

/** Adds a line to the chatter and gives its number. */
const add = (goal, who, text, now) => {
  const n = ++goal.last
  goal.chatter.push({ n, at: iso(now), by: who, text })
  return n
}

export function say(name, who, text, { now = Date.now() } = {}) {
  const line = oneLine(text)
  return change(name, (goal) => add(goal, who, line, now))
}

/** Takes a line off the chatter, whoever wrote it; false when no such line is there. */
export function strike(name, n) {
  return change(name, (goal) => {
    const before = goal.chatter.length
    goal.chatter = goal.chatter.filter((l) => l.n !== Number(n))
    return goal.chatter.length < before
  })
}

/** Makes this member the one who speaks to the person for the goal, and says so there; false when it already was. */
export function speak(name, who, { now = Date.now() } = {}) {
  return change(name, (goal) => {
    enter(goal, who, now)
    const takes = goal.speaker?.id !== who.id
    goal.speaker = who
    if (takes) add(goal, who, 'now speaks to the person', now)
    return takes
  })
}

/** The goals with at least one member that is an open session; `live` says whether an identity is one. */
export const goals = ({ live }) => all().filter((goal) => alive(goal, live))

/** The goal of this name with no member still an open session, from its file or its latest log; null when there is none. */
export function endedGoal(name, { live }) {
  let slug
  try { slug = nameOf(name) } catch { return null }
  const goal = load(fileOf(slug))
  if (goal) return alive(goal, live) ? null : goal
  let files = []
  try { files = fs.readdirSync(folder()) } catch {}
  const at = (f) => Number(f.slice(slug.length + 1, -'.log'.length))
  const logs = files.filter((f) => f.startsWith(`${slug}.`) && /^\.\d+\.log$/.test(f.slice(slug.length))).sort((a, b) => at(b) - at(a))
  for (const f of logs) {
    const old = load(`${folder()}/${f}`)
    if (old) return old
  }
  return null
}

export const goalsOf = (who) => all().filter((goal) => goal.members.some((m) => m.who.id === who.id))
