// The human name of a session, "Shop: Luke": which one it gets, and when it gets none.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sessionFile } from '../../lib/key.mjs'
import { listRuns } from './runs.mjs'
import { attended, sessionRecord } from './session-record.mjs'
import { claudeStarts, processes } from './share.mjs'
import { home, mainCheckout, readJson, writeJson } from './store.mjs'
import { liveWhip } from './whip.mjs'

// short, from many places, and no two that sound alike
export const NAMES = [
  'Ada', 'Amara', 'Anika', 'Arjun', 'Astrid', 'Beatriz', 'Bianca', 'Bruno', 'Carmen', 'Chidi',
  'Chloe', 'Cyrus', 'Diego', 'Dmitri', 'Elif', 'Emeka', 'Enzo', 'Esther', 'Farah', 'Felix',
  'Freya', 'Gideon', 'Goran', 'Greta', 'Hana', 'Hassan', 'Hugo', 'Idris', 'Imani', 'Ines',
  'Ingrid', 'Ivan', 'Jade', 'Jamal', 'Jorge', 'Keiko', 'Kenji', 'Kofi', 'Lars', 'Leila',
  'Luke', 'Maeve', 'Mateo', 'Mei', 'Mika', 'Moses', 'Nadia', 'Nils', 'Noor', 'Olga',
  'Omar', 'Otto', 'Paloma', 'Pavel', 'Pedro', 'Priya', 'Quentin', 'Rafael', 'Ravi', 'Rosa',
  'Ruth', 'Sven', 'Tamsin', 'Tariq', 'Thandi', 'Tomas', 'Uma', 'Vera', 'Victor', 'Walid',
  'Wren', 'Xavier', 'Yara', 'Yusuf', 'Zainab', 'Zola',
]

export function projectName(root) {
  // the home folder's own name is the person's
  if (path.resolve(String(root)) === os.homedir()) return 'Home'
  const folder = path.basename(String(root)) || 'Home'
  return folder.length <= 3 ? folder.toUpperCase() : folder.charAt(0).toUpperCase() + folder.slice(1)
}

const words = (text) => String(text ?? '').toLowerCase().match(/\p{L}+/gu) ?? []

const claudeRecords = () => `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/sessions`

/** The names of every other open Claude session on this computer, whether or not LCW knows it, and those just picked for one and not yet on its record. */
function openNames(myPid) {
  const running = claudeStarts(processes())
  return fs.readdirSync(claudeRecords())
    .map((file) => Number(/^(\d+)\.json$/.exec(file)?.[1]))
    .filter((pid) => pid !== myPid && running.has(pid))
    .flatMap((pid) => {
      const { name, id } = sessionRecord(pid)
      return [name, (id && readJson(sessionFile(home(), id))?.givenNames?.at(-1)) || '']
    })
}

/** The titles the unfinished runs of every repository keep, except the run in `mine`, if any. */
function keptElsewhere(mine) {
  const repos = `${home()}/repos`
  if (!fs.existsSync(repos)) return []
  return fs.readdirSync(repos).flatMap((key) => listRuns(`${repos}/${key}/runs`))
    .filter(({ dir, state }) => (!mine || path.resolve(dir) !== path.resolve(mine)) && state.status !== 'finished' && state.status !== 'stopped')
    .map(({ state }) => state.sessionName)
}

/** Whether LCW made this title and another open session now goes by its name: one closed for a while may come back to that. */
function lentOut(title, pid) {
  const name = NAMES.find((n) => title.endsWith(`: ${n}`))
  return !!name && openNames(pid).some((other) => other.endsWith(`: ${name}`))
}

/** Whether LCW gave this title to an earlier session of the same process: /clear starts a new one, which still carries it. */
function fromBefore(title, pid) {
  if (!NAMES.some((n) => title.endsWith(`: ${n}`))) return false
  return fs.readdirSync(`${home()}/sessions`).some((file) => {
    const s = file.endsWith('.json') && readJson(`${home()}/sessions/${file}`)
    return !!s && s.claudePid === pid && Array.isArray(s.givenNames) && s.givenNames.includes(title)
  })
}

/** Whether an open session has this title, or the name at its end as a word of its own. */
function takenBy(title, others) {
  const name = NAMES.find((n) => title.endsWith(`: ${n}`))?.toLowerCase()
  return others.some((other) => other === title || words(other).includes(name))
}

function underLock(fn) {
  const lock = `${home()}/names.lock`
  const until = Date.now() + 5000
  for (;;) {
    try { fs.mkdirSync(lock); break } catch (e) {
      if (e.code !== 'EEXIST') throw e
      // longer than a run's lock can keep the holder waiting
      if (Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 60_000) { fs.rmSync(lock, { recursive: true, force: true }); continue }
      if (Date.now() > until) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
    }
  }
  try { return fn() } finally { fs.rmSync(lock, { recursive: true, force: true }) }
}

/**
 * The title this session is to be renamed to, or '' when there is nothing to do, or anything it needs is missing.
 * `run` is the run it is bound to, or null, and `root` the folder its project is named after. The session's own file
 * lists the titles LCW gave it, the newest last; `keep(title, note)` writes the title to the run it drives, if any.
 */
export function nameSession({ run, root, sessionId, keep, random = Math.random }) {
  try {
    const file = sessionFile(home(), sessionId)
    const session = readJson(file)
    const pid = session?.claudePid
    const record = pid && readJson(`${claudeRecords()}/${pid}.json`)
    const whip = liveWhip()
    if (!record || (whip && (whip.session === sessionId || whip.pid === pid))) return ''
    const driver = run?.state.driver
    const own = driver && (driver === sessionId || readJson(sessionFile(home(), driver))?.claudePid === pid) ? run : null
    const tell = (title, note) => { if (own && own.state.sessionName !== title) keep(title, `${note} ${title}`) }
    const { name } = sessionRecord(pid)
    const given = Array.isArray(session.givenNames) ? session.givenNames : []
    // Claude Code records LCW's own rename as the person's too: only the titles LCW gave tell the two apart
    const theirs = record.nameSource === 'user' && !given.includes(name) && !fromBefore(name, pid)
    const kept = given.at(-1) ?? own?.state.sessionName ?? ''
    if (theirs || (name && name === kept && !lentOut(name, pid))) {
      if (name) tell(name, 'this session keeps the name it was given:')
      // a driver cleared mid-run keeps the run's name, and must still own it once the run is over
      if (!theirs && !given.length) writeJson(file, { ...readJson(file), givenNames: [name] })
      return ''
    }
    return underLock(() => {
      const others = openNames(pid)
      let title = name !== kept && kept && !takenBy(kept, others) ? kept : ''
      if (!title) {
        const used = new Set([...others, name, ...keptElsewhere(own?.dir)].flatMap(words))
        const free = NAMES.filter((n) => !used.has(n.toLowerCase()))
        if (!free.length) return ''
        title = `${projectName(own?.state.repoRoot ?? root)}: ${free[Math.floor(random() * free.length)]}`
      }
      if (title !== given.at(-1)) writeJson(file, { ...readJson(file), givenNames: [...given.filter((t) => t !== title), title] })
      tell(title, 'this session is now called')
      return title
    })
  } catch {
    return ''
  }
}

/**
 * The title for a session at its first prompt, or '' when it has had one, nobody sits at it, or it is bound to a run:
 * the mod names that one with `lcw name`, which writes the title to the run too, and any session this misses.
 */
export function firstName({ sessionId, cwd }) {
  try {
    const session = readJson(sessionFile(home(), sessionId))
    if (!session?.claudePid || session.runDir || session.givenNames?.length) return ''
    if (!attended(readJson(`${claudeRecords()}/${session.claudePid}.json`))) return ''
    return nameSession({ run: null, root: mainCheckout(cwd), sessionId })
  } catch {
    return ''
  }
}
