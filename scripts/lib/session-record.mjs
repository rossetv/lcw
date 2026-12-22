// What Claude Code records of an open session. The record is undocumented, so anything unexpected leaves it unnamed.
import os from 'node:os'
import { readJson } from './store.mjs'

/** A session's present name ('' when none, one line) and id (null when none), by its Claude Code process. */
export function sessionRecord(pid) {
  // only the .json: the files beside it hold keys
  const row = Number.isInteger(pid) ? readJson(`${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/sessions/${pid}.json`) : null
  const name = typeof row?.name === 'string' ? row.name.replace(/[\s\p{Cc}]+/gu, ' ').trim() : ''
  return { name, id: typeof row?.sessionId === 'string' && /^[\w-]+$/.test(row.sessionId) ? row.sessionId : null }
}
