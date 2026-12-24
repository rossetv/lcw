// The human name of a session that drives a run, "Shop: Luke": which one it gets, and when it gets none.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sessionFile } from '../../lib/key.mjs'
import { listRuns } from './runs.mjs'
import { sessionRecord } from './session-record.mjs'
import { claudeStarts, processes } from './share.mjs'
import { home, readJson } from './store.mjs'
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
  const folder = path.basename(String(root))
  return folder.length <= 3 ? folder.toUpperCase() : folder.charAt(0).toUpperCase() + folder.slice(1)
}

const words = (text) => String(text ?? '').toLowerCase().match(/\p{L}+/gu) ?? []

const claudeRecords = () => `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/sessions`

/** The names of every other open Claude session on this computer, whether or not LCW knows it. */
function openNames(myPid) {
  const running = claudeStarts(processes())
  return fs.readdirSync(claudeRecords())
    .map((file) => Number(/^(\d+)\.json$/.exec(file)?.[1]))
    .filter((pid) => pid !== myPid && running.has(pid))
    .map((pid) => sessionRecord(pid).name)
}

/** The titles the unfinished runs of every repository keep, except the run in `mine`. */
function keptElsewhere(mine) {
  const repos = `${home()}/repos`
  return fs.readdirSync(repos).flatMap((key) => listRuns(`${repos}/${key}/runs`))
    .filter(({ dir, state }) => path.resolve(dir) !== path.resolve(mine) && state.status !== 'finished' && state.status !== 'stopped')
    .map(({ state }) => state.sessionName)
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
 * `keep(title, note)` writes the title to the run's state and the note to its ledger.
 */
export function nameSession({ run, sessionId, keep, random = Math.random }) {
  try {
    const pid = readJson(sessionFile(home(), sessionId))?.claudePid
    const record = pid && readJson(`${claudeRecords()}/${pid}.json`)
    const { state } = run
    const drives = state.driver === sessionId || (state.driver && readJson(sessionFile(home(), state.driver))?.claudePid === pid)
    if (!record || !drives) return ''
    const { name } = sessionRecord(pid)
    const kept = typeof state.sessionName === 'string' ? state.sessionName : ''
    if (name && name === kept) return ''
    const whip = liveWhip()
    if (whip && (whip.session === sessionId || whip.pid === pid)) return ''
    if (record.nameSource === 'user') {
      if (name) keep(name, `this session keeps the name it was given: ${name}`)
      return ''
    }
    return underLock(() => {
      const others = openNames(pid)
      if (kept && !takenBy(kept, others)) return kept
      const used = new Set([...others, ...keptElsewhere(run.dir)].flatMap(words))
      const free = NAMES.filter((n) => !used.has(n.toLowerCase()))
      if (!free.length) return ''
      const title = `${projectName(state.repoRoot)}: ${free[Math.floor(random() * free.length)]}`
      keep(title, `this session is now called ${title}`)
      return title
    })
  } catch {
    return ''
  }
}
