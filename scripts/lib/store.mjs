import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { sessionFile } from '../../lib/key.mjs'
import { isClaude } from '../../lib/claude.mjs'
import { isoLocal } from '../../lib/format.mjs'

export const home = () => process.env.LCW_HOME || `${process.env.HOME}/.lcw`

// While a process holds its reads, each file is read from disk once: later reads get the same text, or what this
// process wrote or removed since. The text is kept, not the parsed value, so no caller can change another's copy.
let held = null
// Every file read, written or removed while reads are held: whether it was there after, and its text when every read
// and write of it gave the same one (undefined when they did not). What the reads depended on.
let seen = null
const note = (file, text) => { const was = seen.get(file); seen.set(file, { there: text !== null, text: !was || was.text === text ? text : undefined }) }

/**
 * Holds reads (see above) until called with false. Only a short process that reads its records once may hold them.
 * `known` gives [path, text] pairs this process has already read from disk, which count as read once touched.
 */
export function holdReads(on = true, known = []) { held = on ? new Map(known) : null; seen = on ? new Map() : null }

/** The files touched since reads were held, as [path, whether it is there, its one text or undefined]. */
export const heldFiles = () => [...(seen ?? [])].map(([file, { there, text }]) => [file, there, text])

/** Forgets what was held, so the next reads come from disk: for work under a lock, where what was read before it may be old. */
export function forgetReads() { if (held) held = new Map() }

/** A file's text, or null when it cannot be read. */
export function readText(file) {
  if (held?.has(file)) {
    const text = held.get(file)
    if (!seen.has(file)) note(file, text)
    return text
  }
  let text = null
  try { text = fs.readFileSync(file, 'utf8') } catch {}
  if (held) { held.set(file, text); note(file, text) }
  return text
}

// readdirSync's `recursive` is ignored without an error by Node 18.0 to 18.16
/** Every name under a folder, as paths from it, level by level and through links to folders. Throws where one cannot be read. */
export function namesUnder(dir) {
  const names = []
  const folders = ['']
  for (const folder of folders) {
    for (const entry of fs.readdirSync(path.join(dir, folder), { withFileTypes: true })) {
      const name = path.join(folder, entry.name)
      names.push(name)
      if (entry.isDirectory() || (entry.isSymbolicLink() && leadsToFolder(path.join(dir, name)))) folders.push(name)
    }
  }
  return names
}

const leadsToFolder = (link) => { try { return fs.statSync(link).isDirectory() } catch { return false } }

export function readJson(file) {
  const text = readText(file)
  try { return text === null ? null : JSON.parse(text) } catch { return null }
}

export function writeAtomic(file, text, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text, { mode })
  fs.renameSync(tmp, file)
  if (held) { held.set(file, String(text)); note(file, String(text)) }
}

/** Removes a file if it is there. */
export function removeFile(file) {
  if (fs.existsSync(file)) fs.rmSync(file, { force: true })
  if (held) { held.set(file, null); note(file, null) }
}

export const writeJson = (file, value) => writeAtomic(file, JSON.stringify(value, null, 2) + '\n')

/**
 * Removes what writeAtomic leaves when its process is stopped between the write and the rename: files named
 * <file>.<pid>.tmp, once they are an hour old, in LCW's home folder and the folders in it that the status line,
 * the hooks and setup write to. Run folders are left alone: a temp file there is rare, and listing every run at
 * each session start would cost more with every run.
 */
export function sweepTemp(lcwHome, now = Date.now()) {
  for (const dir of [lcwHome, ...['bin', 'cache', 'sessions', 'spend', 'activity', 'places', 'told', 'news', 'asks'].map((d) => `${lcwHome}/${d}`)]) {
    let names = []
    try { names = fs.readdirSync(dir) } catch { continue }
    for (const name of names) {
      // a folder's git record is asked again at its next tick; a session's context record is read only while minutes old; diff records are no longer read at all; a visibility lookup's claim file only matters within its hour; the record of a
      // once-only note goes a week after it was written, so a session open longer than that may hear the note once more
      const cache = dir === `${lcwHome}/cache`
      const age = /\.\d+\.tmp$/.test(name) ? 3600_000 : cache && /^(git|context)-.*\.json$/.test(name) ? 86400_000 : cache && /^diff-.*\.json$/.test(name) ? 0
        : cache && /^visibility-try-/.test(name) ? 3600_000
        : dir === `${lcwHome}/told` && name.endsWith('.json') ? 7 * 86400_000 : null
      if (age === null) continue
      try { if (now - fs.statSync(`${dir}/${name}`).mtimeMs >= age) fs.rmSync(`${dir}/${name}`, { force: true }) } catch {}
    }
  }
  // A session's saved frames: every draw renames into its folder, so one not written for a day belongs to a session that ended.
  let sessions = []
  try { sessions = fs.readdirSync(`${lcwHome}/frames`) } catch {}
  for (const name of sessions) {
    try { if (now - fs.statSync(`${lcwHome}/frames/${name}`).mtimeMs >= 86400_000) fs.rmSync(`${lcwHome}/frames/${name}`, { recursive: true, force: true }) } catch {}
  }
}

/**
 * Clears the after-call markers a session left behind, so none keeps the hook after a tool call starting Node: an empty
 * one goes; a filled one stays while a session it names (in its content or its file name) has a recorded Claude Code
 * process that isAlive says runs, and goes when every recorded one is dead. The mod rewrites a marker only when it is gone, so a
 * session with no recorded process has no other sign of life: its marker goes once it is older than maxAgeMs, and a live mod puts it back within a second.
 */
export function sweepAfter(lcwHome, isAlive) {
  const now = Date.now()
  const maxAgeMs = 600_000
  const dir = `${lcwHome}/after`
  let names = []
  try { names = fs.readdirSync(dir) } catch { return }
  for (const name of names) {
    try {
      const file = `${dir}/${name}`
      const text = fs.readFileSync(file, 'utf8')
      if (text.trim()) {
        let named = []
        try { const m = JSON.parse(text); named = [m?.session, m?.transcript].filter((x) => typeof x === 'string' && x) } catch {}
        const pids = [...named, name].map((id) => readJson(sessionFile(lcwHome, id))?.claudePid).filter(Boolean)
        if (pids.some(isAlive) || (!pids.length && now - fs.statSync(file).mtimeMs < maxAgeMs)) continue
      }
      fs.rmSync(file, { force: true })
    } catch {}
  }
}

/**
 * Removes what was kept to tell sessions of each other once theirs has ended: the two markers and the record of what
 * it was told. One with no recorded process goes by its age, as above, and so does one whose pid may be another's by now.
 */
export function sweepNews(lcwHome) {
  const now = Date.now()
  const old = []
  for (const [folder, ending, maxAgeMs] of [['tell', '', 600_000], ['company', '', 600_000], ['news', '.json', 86400_000]]) {
    let names = []
    try { names = fs.readdirSync(`${lcwHome}/${folder}`) } catch { continue }
    for (const name of names) {
      try {
        if (!name.endsWith(ending) || name === 'lock') continue
        const file = `${lcwHome}/${folder}/${name}`
        const pid = readJson(sessionFile(lcwHome, name.slice(0, name.length - ending.length)))?.claudePid
        const aged = now - fs.statSync(file).mtimeMs >= maxAgeMs
        if (pid ? !signals(pid) : aged) fs.rmSync(file, { force: true })
        else if (pid && aged) old.push({ pid, file })
      } catch {}
    }
  }
  if (!old.length) return
  // one listing for all of them: a start must not run a command for each
  let out
  try {
    out = execFileSync('ps', ['-ww', '-o', 'pid=,args=', '-p', [...new Set(old.map((o) => o.pid))].join(',')], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch (e) {
    if (e.status !== 1) return // unknown: they stay for a later start
    out = String(e.stdout)
  }
  const claudes = new Set(out.split('\n').map((l) => /^\s*(\d+)\s+(.*)$/.exec(l)).filter((m) => m && isClaude(m[2])).map((m) => Number(m[1])))
  for (const { pid, file } of old) if (!claudes.has(pid)) try { fs.rmSync(file, { force: true }) } catch {}
}

const signals = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

export function gitWithin(timeout, cwd, ...args) {
  return execFileSync('git', args, { cwd, timeout, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export const git = (cwd, ...args) => gitWithin(undefined, cwd, ...args)

/** Root of the main working tree, also when called from a worktree. Outside git: cwd. */
export function mainCheckout(cwd) {
  try {
    // Not --path-format=absolute, which git before 2.31 prints back as output: git's answer can be relative to the real cwd.
    const common = fs.realpathSync(path.resolve(fs.realpathSync(cwd), git(cwd, 'rev-parse', '--git-common-dir')))
    return path.basename(common) === '.git' ? path.dirname(common) : git(cwd, 'rev-parse', '--show-toplevel')
  } catch {
    return cwd
  }
}

export const loadState = (paths) => readJson(paths.state)

export function saveState(paths, state) {
  state.updatedAt = Date.now()
  writeJson(paths.state, state)
}

export function appendLedger(paths, text) {
  fs.appendFileSync(paths.ledger, `- ${isoLocal(Date.now())} ${text}\n`)
}
