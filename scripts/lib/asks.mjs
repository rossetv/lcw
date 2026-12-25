// A session's own asks, raised by lcw ask with no run, and what a session waits on the person for.
import fs from 'node:fs'
import { asksDir, asksFile } from '../../lib/key.mjs'
import { locked } from './outside.mjs'
import { sessionIdentity } from './quota-session.mjs'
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

/**
 * What a session waits on the person for, null for nothing: `prompt`, Claude Code's own question or permission box,
 * and `ask`, the first open ask that holds it, its run's before its own.
 */
export function waitsOn({ prompt = false, run = [], own = [] }) {
  const ask = [...run, ...own].find((a) => !a.nowait) ?? null
  return prompt || ask ? { prompt, ask } : null
}
