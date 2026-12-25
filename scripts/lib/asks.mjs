// A session's own asks, raised by lcw ask with no run, and what a session waits on the person for.
import fs from 'node:fs'
import { asksDir, asksFile } from '../../lib/key.mjs'
import { locked } from './outside.mjs'
import { sessionIdentity } from './quota-session.mjs'
import { added, saidOn } from './transcript.mjs'
import { forgetReads, home, readJson, removeFile, writeJson } from './store.mjs'

// the identity it keeps across ids first, then the ids it is known by: a file under any of them is its own
const namesOf = (ids) => {
  const mine = ids.filter(Boolean)
  return mine.length ? [...new Set([sessionIdentity(mine[0]), ...mine])] : []
}

const read = (name) => {
  const kept = readJson(asksFile(home(), name))
  return Array.isArray(kept) ? kept.filter((a) => Number.isInteger(a?.n)) : []
}

const all = (names) => names.flatMap(read).sort((a, b) => a.n - b.n)

/** The open asks of the session known by these ids. Where nobody has asked yet, one look. */
export const asksOf = (ids) => (fs.existsSync(asksDir(home())) ? all(namesOf(ids)) : [])

/** Changes them under their lock: fn gets them and gives those that stay. */
export function changeAsks(ids, fn, waitMs) {
  return locked(asksDir(home()), () => {
    forgetReads()
    const names = namesOf(ids)
    const was = all(names)
    const before = JSON.stringify(was)
    const next = fn(was)
    if (JSON.stringify(next) === before) return next
    if (next.length) writeJson(asksFile(home(), names[0]), next)
    // one file: what stayed under another name would come back
    for (const name of next.length ? names.slice(1) : names) removeFile(asksFile(home(), name))
    return next
  }, waitMs)
}

const TAIL = 4 * 1024 * 1024 // of the transcript, to find what the person last wrote
const CLOCK_MS = 5000 // the transcript's time of a message and the hook's differ a little

/**
 * The asks left when a turn ends: one the person wrote past, neither kept nor asked anew, is answered. A message sent
 * while the session wrote its last words is not in the transcript yet, so its asks stay for the turn that reads it.
 */
export function afterTurn(asks, transcript) {
  const due = asks.filter((a) => a.due)
  if (!due.length) return asks
  const { lines } = added(transcript, 0, TAIL)
  const read = lines.flatMap(saidOn).map((said) => said.at)
  const unread = (a) => lines.length > 0 && !a.passed && !read.some((at) => at >= a.due - CLOCK_MS)
  return asks.filter((a) => !a.due || unread(a)).map((a) => (a.due ? { ...a, passed: true } : a))
}

/**
 * What a session waits on the person for, null for nothing: `prompt`, Claude Code's own question or permission box,
 * and `ask`, the first open ask that holds it, its run's before its own.
 */
export function waitsOn({ prompt = false, run = [], own = [] }) {
  const ask = [...run, ...own].find((a) => !a.nowait) ?? null
  return prompt || ask ? { prompt, ask } : null
}
