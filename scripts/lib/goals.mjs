// A goal several sessions work on, with two boards kept outside any repository: announcements, which hold until
// struck, and chatter, which drops off. Every member may do everything; nothing here tells anyone of a new line.
import fs from 'node:fs'
import { fnv1a32hex } from '../../lib/key.mjs'
import { locked } from './outside.mjs'
import { forgetReads, home, readJson, removeFile, writeJson } from './store.mjs'

const HOUR = 36e5
const CHATTER_MS = 24 * HOUR
const CHATTER_MOST = 40
const ANNOUNCEMENTS_MOST = 20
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

const fresh = (chatter, now) => chatter.filter((c) => now - Date.parse(c.at) < CHATTER_MS)

/** The goal in a file, its old chatter left out; null when there is none that can be read. */
function load(file, now) {
  const goal = readJson(file)
  if (![goal?.members, goal?.announcements, goal?.chatter].every(Array.isArray)) return null
  return { ...goal, chatter: fresh(goal.chatter, now) }
}

const alive = (goal, live) => goal.members.some((m) => live(m.who.id))

const all = (now) => {
  let files = []
  try { files = fs.readdirSync(folder()) } catch {}
  return files.filter((f) => f.endsWith('.json')).map((f) => load(`${folder()}/${f}`, now)).filter(Boolean)
}

/** Reads, changes and writes one goal while no other process does. */
const change = (name, now, fn) => locked(folder(), () => {
  forgetReads()
  const goal = load(fileOf(name), now)
  if (!goal) throw new Error(`there is no goal named ${nameOf(name)}`)
  const result = fn(goal)
  writeJson(fileOf(name), goal)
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
    const goal = load(file, now)
    if (!goal || !alive(goal, live)) removeFile(file)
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
    const old = load(file, now)
    const open = !!old && alive(old, live)
    if (open && !old.members.some((m) => m.who.id === who.id)) return { ...old, taken: true }
    const goal = open ? old
      : { slug: nameOf(line), title: line, openedAt: iso(now), speaker: null, last: 0, members: [], announcements: [], chatter: [] }
    enter(goal, who, now)
    writeJson(file, goal)
    return goal
  })
}

export function joinGoal(name, who, { live, now = Date.now() }) {
  return change(name, now, (goal) => {
    if (!alive(goal, live)) throw new Error(`there is no goal named ${nameOf(name)}`)
    enter(goal, who, now)
    return goal
  })
}

export function leaveGoal(name, who, { now = Date.now() } = {}) {
  change(name, now, (goal) => {
    goal.members = goal.members.filter((m) => m.who.id !== who.id)
    if (goal.speaker?.id === who.id) goal.speaker = null
  })
}

/** Adds a line to a board and gives its number, which rises across both boards. */
const add = (board, name, who, text, now) => {
  const line = oneLine(text)
  return change(name, now, (goal) => {
    const n = ++goal.last
    goal[board].push({ n, at: iso(now), by: who, text: line })
    goal.chatter = goal.chatter.slice(-CHATTER_MOST)
    goal.announcements = goal.announcements.slice(-ANNOUNCEMENTS_MOST)
    return n
  })
}

export const say = (name, who, text, { now = Date.now() } = {}) => add('chatter', name, who, text, now)

export const announce = (name, who, text, { now = Date.now() } = {}) => add('announcements', name, who, text, now)

/** Takes a line off either board, whoever wrote it; false when no such line is there. */
export function strike(name, n, { now = Date.now() } = {}) {
  return change(name, now, (goal) => {
    const count = () => goal.announcements.length + goal.chatter.length
    const before = count()
    goal.announcements = goal.announcements.filter((l) => l.n !== Number(n))
    goal.chatter = goal.chatter.filter((l) => l.n !== Number(n))
    return count() < before
  })
}

/** Makes this member the one who speaks to the person for the goal. */
export function speak(name, who, { now = Date.now() } = {}) {
  change(name, now, (goal) => {
    enter(goal, who, now)
    goal.speaker = who
  })
}

/** The goals with at least one member that is an open session; `live` says whether an identity is one. */
export const goals = ({ live, now = Date.now() }) => all(now).filter((goal) => alive(goal, live))

export const goalsOf = (who, { now = Date.now() } = {}) => all(now).filter((goal) => goal.members.some((m) => m.who.id === who.id))

/** The announcements that hold, newest last. */
export const standing = (goal) => goal.announcements

/** The lines of both boards after position `readTo` that others wrote, oldest first. */
export const since = (goal, readTo, who) => [...goal.announcements, ...goal.chatter]
  .filter((l) => l.n > readTo && l.by.id !== who.id)
  .sort((a, b) => a.n - b.n)
