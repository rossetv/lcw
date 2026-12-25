// A session's own asks, raised by lcw ask with no run, and what a session waits on the person for.
import fs from 'node:fs'
import { asksDir, asksFile } from '../../lib/key.mjs'
import { locked } from './outside.mjs'
import { sessionIdentity } from './quota-session.mjs'
import { eachLine, saidOn } from './transcript.mjs'
import { forgetReads, home, readJson, removeFile, writeJson } from './store.mjs'

// the identity it keeps across ids first, then the ids it is known by: a file under any of them is its own
export const namesOf = (ids) => {
  const mine = ids.filter(Boolean)
  return mine.length ? [...new Set([sessionIdentity(mine[0]), ...mine])] : []
}

// A file is its asks and one entry { last }, the highest number given: with no n, an LCW of before drops it as no ask.
const read = (name) => {
  const kept = readJson(asksFile(home(), name))
  return Array.isArray(kept) ? kept : []
}

const isAsk = (a) => Number.isInteger(a?.n)
const all = (names) => names.flatMap(read).filter(isAsk).sort((a, b) => a.n - b.n)
const highest = (entries) => Math.max(0, ...entries.map((e) => e?.n ?? e?.last).filter(Number.isInteger))

/** The open asks of the session known by these ids. Where nobody has asked yet, one look. */
export const asksOf = (ids) => (fs.existsSync(asksDir(home())) ? all(namesOf(ids)) : [])

/**
 * Changes them under their lock: fn gets them, with the highest number the session was ever given, and gives those that
 * stay. An entry { last: n } among those records a number given elsewhere, by its run.
 */
export function changeAsks(ids, fn, waitMs) {
  return locked(asksDir(home()), () => {
    forgetReads()
    const names = namesOf(ids)
    const was = all(names)
    const before = JSON.stringify(was)
    const given = highest(names.flatMap(read))
    const entries = fn(was, given)
    const next = entries.filter(isAsk)
    const last = Math.max(given, highest(entries))
    if (!names.length || (last === given && JSON.stringify(next) === before)) return next
    writeJson(asksFile(home(), names[0]), [...next, { last }])
    // one file: what stayed under another name would come back
    for (const name of names.slice(1)) removeFile(asksFile(home(), name))
    return next
  }, waitMs)
}

/** Marks every ask as written past: it lapses once the transcript, from its present end on, shows the person's message. */
export function markDue(asks, transcript) {
  let from = 0
  try { from = fs.statSync(transcript).size } catch {}
  return asks.map((a) => ({ ...a, due: Date.now(), from }))
}

// a press that answered an ask closed that one alone, and neither a dialog's answer nor a slash command is a message
const wrote = (said) => said.box !== 'ask' && said.offered === undefined && !/^\/[\w:-]+(?:\s|$)/.test(said.text)

/**
 * The asks left when a turn ends: one the person wrote past, neither kept nor asked anew, is answered. The transcript
 * says who wrote and whether the turn read it: a plugin's prompt looks typed to the hook, and a message sent while the
 * session wrote its last words is not there yet. Until it shows the person's message an ask stays.
 */
export function afterTurn(asks, transcript) {
  const due = asks.filter((a) => a.due)
  if (!due.length) return asks
  let size = 0
  try { size = fs.statSync(transcript).size } catch {}
  // no transcript to go by: the session was told what happens now
  if (!size) return asks.filter((a) => !a.due)
  const start = (a) => (a.from <= size ? a.from : 0) // a shorter one has replaced it
  let last = -1 // the byte after the person's newest message
  eachLine(transcript, (line, end) => { if (saidOn(line).some(wrote)) last = end }, Math.min(...due.map(start)))
  return asks.filter((a) => !a.due || last <= start(a))
}

/**
 * What a session waits on the person for, null for nothing: `prompt`, Claude Code's own question or permission box,
 * and `ask`, the first open ask that holds it, its run's before its own.
 */
export function waitsOn({ prompt = false, run = [], own = [] }) {
  const ask = [...run, ...own].find((a) => !a.nowait) ?? null
  return prompt || ask ? { prompt, ask } : null
}
