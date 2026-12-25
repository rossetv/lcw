// Keys and paths of the LCW archive. Pure code: no Node APIs, so the mod and the scripts share it.

/** 32-bit FNV-1a over the UTF-8 bytes of str, as 8 lower-case hex digits. */
export function fnv1a32hex(str) {
  let h = 0x811c9dc5
  for (const byte of utf8(String(str))) {
    h ^= byte
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

function utf8(str) {
  const out = []
  for (let i = 0; i < str.length; i++) {
    const c = str.codePointAt(i)
    if (c > 0xffff) i++
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return out
}

/** Lower-case letters, digits and dashes only. */
export function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x'
}

/** <basename>-<hash of the absolute path of the main checkout>. */
export function repoKey(mainCheckoutPath) {
  const path = String(mainCheckoutPath).replace(/\/+$/, '')
  return `${slug(path.split('/').pop())}-${fnv1a32hex(path)}`
}

/**
 * A session id as a file name. A plain id (1 to 128 of A-Z a-z 0-9 _ -) is kept as it is; any other becomes
 * invalid.<hash>, which holds a dot and so can never be a real id, and no separator, so it stays in its folder.
 */
export function idName(sessionId) {
  const id = String(sessionId)
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : `invalid.${fnv1a32hex(id)}`
}

export const sessionFile = (lcwHome, sessionId) => `${lcwHome}/sessions/${idName(sessionId)}.json`
/** What a session asked the person with no run: its own, beside the line it writes of itself. */
export const asksDir = (lcwHome) => `${lcwHome}/asks`
export const asksFile = (lcwHome, sessionId) => `${asksDir(lcwHome)}/${idName(sessionId)}.json`
/** The next step of a session with no run that asked to be compacted when its turn ends, and how long that stands. */
export const compactFile = (lcwHome, sessionId) => `${lcwHome}/compact/${idName(sessionId)}.json`
export const COMPACT_STANDS_MS = 3600000
export const placeFile =(lcwHome, absPath) => `${lcwHome}/places/${fnv1a32hex(String(absPath).replace(/\/+$/, ''))}.json`
export const spendFile = (lcwHome, sessionId) => `${lcwHome}/spend/${idName(sessionId)}.json`
export const spendDir = (lcwHome) => `${lcwHome}/spend`
export const capFile = (lcwHome) => `${lcwHome}/cap.json`
/** The banners the person said never to show again on this machine: { spend: 'never', ... }. */
export const noticesFile = (lcwHome) => `${lcwHome}/notices.json`
// One bounded filename per proxy host avoids read-modify-write loss between different hosts' choices.
export async function proxyQuotaNoticeFile(lcwHome, host) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(utf8(host))))
  return `${lcwHome}/notices/proxy-quota/${[...digest].map((b) => b.toString(16).padStart(2, '0')).join('')}.json`
}
/** The spend command the person set, and what it last gave. */
export const spendCommandFile = (lcwHome) => `${lcwHome}/spend-command.json`
export const spendReadingFile = (lcwHome) => `${lcwHome}/spend-reading.json`
/** The lock of one one-minute window: whoever creates it runs the spend command in that window. */
export const spendTryFile = (lcwHome, window) => `${lcwHome}/cache/spend-try-${window}`
export const quotaFile = (lcwHome) => `${lcwHome}/quota-command.json`
export const usageFile = (lcwHome) => `${lcwHome}/usage.json`
/** What a session is doing, as its hooks last recorded it: the mascot's mood is read from it. */
export const contextFile = (lcwHome, sessionId) => `${lcwHome}/cache/context-${idName(sessionId)}.json`
export const activityFile = (lcwHome, sessionId) => `${lcwHome}/activity/${idName(sessionId)}.json`
/** The marker that has the command hook after a tool call start the limit check: up while the file is not empty. */
export const afterFile = (lcwHome, sessionId) => `${lcwHome}/after/${idName(sessionId)}`
/** Up while there is news for this session; the hook that tells it takes it down. */
export const tellFile = (lcwHome, sessionId) => `${lcwHome}/tell/${idName(sessionId)}`
/** Up while another session is lately at work in this one's repository. */
export const companyFile = (lcwHome, sessionId) => `${lcwHome}/company/${idName(sessionId)}`
/** What a session has been told of the others, so that nothing is told twice. */
export const newsFile = (lcwHome, identity) => `${lcwHome}/news/${idName(identity)}.json`
export const runsDir = (lcwHome, key) => `${lcwHome}/repos/${key}/runs`
/** The memory notes that were read and stay, each by the hash of its sentences that read as rules, and those the person took back. */
export const memoryKeptFile = (lcwHome) => `${lcwHome}/memory-kept.json`
/** The update check's result: the versions available and updated, and their bullets. */
export const updateFile = (lcwHome) => `${lcwHome}/update.json`
/** When the machine-wide weekly update check last ran. */
export const checksFile = (lcwHome) => `${lcwHome}/checks.json`
/** When this repository's weekly cleanup check last ran. */
export const repoChecksFile = (lcwHome, key) => `${lcwHome}/repos/${key}/checks.json`
/** The cleanup box a check recorded for this repository. */
export const cleanupFile = (lcwHome, key) => `${lcwHome}/repos/${key}/cleanup.json`
/** The keep-awake hold of a run. */
export const awakeFile = (runDir) => `${runDir}/awake`

/** Every file of one run. */
export function runPaths(runDir) {
  return {
    dir: runDir,
    state: `${runDir}/state.json`,
    ledger: `${runDir}/ledger.md`,
    brainstorm: `${runDir}/brainstorm.md`,
    spec: `${runDir}/spec.md`,
    plan: `${runDir}/plan.md`,
    artifacts: `${runDir}/artifacts`,
    checkpoint: `${runDir}/checkpoint`,
    gate: `${runDir}/gate`,
    modAlive: `${runDir}/mod-alive`,
    quiet: `${runDir}/quiet-agents.json`,
    awake: `${runDir}/awake`,
  }
}

/**
 * The names a session's rows are kept under: its transcript's name first, which a resumed session keeps, then its id.
 * A row that records another Claude Code still running is that session's, and then only the other name is the
 * caller's. row(name) is the row as read, alive(pid) whether that process runs, pid the caller's CLAUDE_PID (0 if unset).
 */
export function sessionNames(transcript, id, row, alive, pid) {
  if (transcript && id && transcript !== id) {
    const fromTranscript = row(transcript)
    const current = row(id)
    const own = pid || current?.claudePid
    if (alive(fromTranscript?.claudePid) && fromTranscript.claudePid !== own) return [id]
    if (pid && alive(current?.claudePid) && current.claudePid !== pid) return [transcript]
  }
  return [...new Set([transcript, id].filter(Boolean))]
}
