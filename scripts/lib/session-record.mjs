// What Claude Code records of an open session. The record is undocumented, so anything unexpected leaves it unnamed.
import os from 'node:os'
import { unmarked } from '../../lib/format.mjs'
import { readJson } from './store.mjs'

const recordsDir = () => `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/sessions`
const oneLine = (name) => (typeof name === 'string' ? unmarked(name).replace(/[\s\p{Cc}]+/gu, ' ').trim() : '')
const sessionId = (id) => (typeof id === 'string' && /^[\w-]+$/.test(id) ? id : null)

/** A session's present name ('' when none, one line) and id (null when none), by its Claude Code process. */
export function sessionRecord(pid) {
  // only the .json: the files beside it hold keys
  const row = Number.isInteger(pid) ? readJson(`${recordsDir()}/${pid}.json`) : null
  return { name: oneLine(row?.name), id: sessionId(row?.sessionId) }
}

/** Whether a person sits at the session of this record. `claude -p` calls itself interactive; its entry point tells it apart. */
export const attended = (row) => (!row?.kind || row.kind === 'interactive') && !String(row?.entrypoint).startsWith('sdk-')

// "dialog open" is also what Claude Code's own menus give, which the person opened themselves
export const menuOpen = (row) => row?.status === 'waiting' && row.waitingFor === 'dialog open'
