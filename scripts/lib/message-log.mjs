// A team's direct messages, kept for audit: every message one member of a goal sends another with SendMessage is
// written down whole when it is sent, in a file of its own beside the goal's. The chatter never holds them.
import fs from 'node:fs'
import os from 'node:os'
import { sessionFile } from '../../lib/key.mjs'
import { goals } from './goals.mjs'
import { sessionIds } from './gate.mjs'
import { callerPid, sessionIdentity } from './quota-session.mjs'
import { home, readJson } from './store.mjs'

const claudeSessions = () => `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/sessions`

/** Where a goal's direct messages are kept. */
export const messagesFile = (slug) => `${home()}/goals/${slug}.messages.txt`

/** Claude Code's own records of the sessions open on this computer: [{ pid, sessionId, name }]. */
function records() {
  let files = []
  try { files = fs.readdirSync(claudeSessions()) } catch {}
  return files.filter((f) => /^\d+\.json$/.test(f)).map((f) => readJson(`${claudeSessions()}/${f}`)).filter(Boolean)
}

/**
 * The sessions a message may be addressed to, from what the sender wrote: a name, with or without the mark that tells
 * two of one name apart, or the address a reply copies. `names` are the names it may have meant, where no open session has one.
 */
function addressed(to) {
  const word = to.trim()
  const pid = Number(/^uds:.*\/(\d+)\.sock$/.exec(word)?.[1])
  if (pid) return { sessions: [known(readJson(`${claudeSessions()}/${pid}.json`)?.sessionId, pid)], names: [] }
  // a name may itself end in brackets, so the shorter one counts only where no session has the whole word
  const names = [...new Set([word, word.replace(/\s*\[[^\]]*\]$/, '')])].filter(Boolean)
  const open = records()
  const found = names.map((name) => open.filter((r) => r.name === name)).find((list) => list.length) ?? []
  return { sessions: found.map((r) => known(r.sessionId, r.pid)), names: found.length ? [] : names }
}

/** A session as a member may be known: by its ids, and by the Claude Code it runs in, with the moment that one started. */
function known(id, pid) {
  const ids = [].concat(id ?? []).filter(Boolean)
  const at = pid || ids.map((i) => readJson(sessionFile(home(), i))?.claudePid).find(Boolean) || 0
  return { ids: new Set(ids.flatMap((i) => [i, sessionIdentity(i)])), pid: at, start: at ? readJson(`${claudeSessions()}/${at}.json`)?.procStart : undefined }
}

/**
 * The member of a goal a session is: the one with its id, else, after a /clear gave it a new one, the one whose
 * Claude Code is the same process. A process number alone is not enough, since an ended member's is given out again.
 */
function memberOf(goal, { ids, pid, start }) {
  const byId = goal.members.find((m) => ids.has(m.who.id))
  if (byId || !pid || !start) return byId ?? null
  return goal.members.find((m) => {
    const row = readJson(sessionFile(home(), m.who.id))
    return row?.claudePid === pid && row.claudeStart === start
  }) ?? null
}

const two = (n) => String(n).padStart(2, '0')

/** Local date, time and seconds, with how far that is from UTC. */
export function stamp(ms) {
  const d = new Date(ms)
  const off = -d.getTimezoneOffset()
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${off < 0 ? '-' : '+'}${two(Math.floor(Math.abs(off) / 60))}:${two(Math.abs(off) % 60)}`
}

// a line of the text is indented, so none can pass for the heading of another message
const entry = (at, from, to, text, note) => `${stamp(at)}  ${from} to ${to}${note ? `  (${note})` : ''}\n${String(text).replace(/\r\n?/g, '\n').split('\n').map((l) => `    ${l}`).join('\n')}\n\n`

/** Adds one message to the log of a goal, whole. */
export function append(slug, { at, from, to, text, note }) {
  const file = messagesFile(slug)
  fs.mkdirSync(`${home()}/goals`, { recursive: true })
  // one write at the file's end, so two members sending at once do not run into each other
  fs.appendFileSync(file, entry(at, from, to, text, note), { mode: 0o600 })
  return file
}

/**
 * Writes down a message a session has just sent, in the log of every goal both sessions are members of, and gives
 * those files. A message to or from a session on no shared goal is written nowhere.
 */
export function logMessage(input, now = Date.now()) {
  const { to, message } = input?.tool_input ?? {}
  if (input?.tool_name !== 'SendMessage' || typeof to !== 'string' || typeof message !== 'string' || !message) return []
  if (input.tool_response?.success === false) return [] // it was not sent
  const mine = known(sessionIds(input), callerPid())
  const peer = addressed(to)
  const written = []
  for (const goal of goals({ live: () => true })) {
    const from = memberOf(goal, mine)
    if (!from) continue
    let readers = [...new Set(peer.sessions.map((session) => memberOf(goal, session)))].filter((m) => m && m !== from)
    // a member with no open session is still known by the name it joined under; only a message to another session
    // has an id of its own, one to an agent of the sender's has none
    if (!readers.length && peer.names.length && input.tool_response?.msg_id) readers = goal.members.filter((m) => m !== from && peer.names.includes(m.who.name)).slice(0, 1)
    if (!readers.length) continue
    // which of several sessions of one name the message reached cannot be told from here
    const note = readers.length > 1 ? `${readers.length} members have the name it was sent to`
      : peer.sessions.length > 1 ? `${peer.sessions.length} open sessions have this name, not all on the team` : ''
    written.push(append(goal.slug, { at: now, from: from.who.name, to: readers.map((m) => m.who.name).join(' or '), text: message, note }))
  }
  return written
}
