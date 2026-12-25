// What Claude Code records of an open session. The record is undocumented, so anything unexpected leaves it unnamed.
import fs from 'node:fs'
import os from 'node:os'
import { runPaths, sessionFile } from '../../lib/key.mjs'
import { readJson } from './store.mjs'

const recordsDir = () => `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/sessions`
const oneLine = (name) => (typeof name === 'string' ? name.replace(/[\s\p{Cc}]+/gu, ' ').trim() : '')
const sessionId = (id) => (typeof id === 'string' && /^[\w-]+$/.test(id) ? id : null)

/** A session's present name ('' when none, one line) and id (null when none), by its Claude Code process. */
export function sessionRecord(pid) {
  // only the .json: the files beside it hold keys
  const row = Number.isInteger(pid) ? readJson(`${recordsDir()}/${pid}.json`) : null
  return { name: oneLine(row?.name), id: sessionId(row?.sessionId) }
}

// Read past the store: the status line draws its saved rows again when a file the store read changes, and these
// records change whenever any session moves.
const peek = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const running = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

/** Whether the run this session drives has an open question that holds tasks. */
function runAsks(home, id, pid, runDir) {
  const state = typeof runDir === 'string' ? peek(runPaths(runDir).state) : null
  if (!state || state.status === 'finished' || state.status === 'stopped' || !Array.isArray(state.asks)) return false
  const driver = sessionId(state.driver)
  return !!driver && (driver === id || peek(sessionFile(home, driver))?.claudePid === pid) && state.asks.some((a) => a && !a.nowait)
}

// "dialog open" is also what Claude Code's own menus give, which the person opened themselves
export const menuOpen = (row) => row?.status === 'waiting' && row.waitingFor === 'dialog open'

/**
 * The names of the other open sessions that wait on the person, '' for one with no name: an interactive session
 * that LCW has on record, leaving out the caller's own processes. Starts no process.
 */
export function waitingOnPerson({ home, pids }) {
  let files = []
  try { files = fs.readdirSync(recordsDir()) } catch {}
  return files.flatMap((file) => {
    try {
      const pid = Number(/^([1-9]\d*)\.json$/.exec(file)?.[1])
      if (!pid || pids.includes(pid)) return []
      const row = peek(`${recordsDir()}/${file}`)
      const id = sessionId(row?.sessionId)
      if (row?.kind !== 'interactive' || !id || !running(pid)) return []
      const own = peek(sessionFile(home, id))
      if (own?.claudePid !== pid) return []
      const waits = (row.status === 'waiting' && !menuOpen(row)) || peek(`${home}/lines/own/${id}.json`)?.forPerson === true || runAsks(home, id, pid, own.runDir)
      // "Shop: Priya" goes by Priya
      return waits ? [oneLine(row.name).split(': ').pop()] : []
    } catch {
      return []
    }
  })
}
