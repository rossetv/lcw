// The outside check: a brand-new reader is given the person's own words and the bare list of the work, says what
// makes no sense, and is gone. This file starts it, keeps what it said and what was answered, and refuses nothing.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isoLocal, stampOf } from '../../lib/format.mjs'
import { idName, runPaths } from '../../lib/key.mjs'
import { chainOf, untold, wanderingNote } from '../../lib/outside.mjs'
import { runningFor } from '../../lib/stuck.mjs'
import { alive } from './awake.mjs'
import { atMark, gateHolds, readUsage, sessionMark } from './gate.mjs'
import { readMoney } from './money.mjs'
import { buildFile, findWords, scrub } from './outside-file.mjs'
import { readSessionQuota } from './quota-session.mjs'
import { appendLedger, home, loadState, mainCheckout, readJson, readText, writeAtomic, writeJson } from './store.mjs'
import { added, around, eachSaid, matcher, saidIn } from './transcript.mjs'

const HOUR = 36e5
const DAY = 24 * HOUR
const KILL_MS = 4 * 60_000
const SPARE_MS = 2 * 60_000 // for putting the file together, before the reader's own time starts
const MOST_A_DAY = 12
const LOWEST = [2, 1, 353] // the first Claude Code known to run such a reader
const POLL_MS = 100
const OLD_FILE = 3 * DAY
const STANDS_MS = 3 * 60_000 // an answer's age before a second reader judges it: a misquote is put right within moments

const texts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../outside')
const PROMPT = 'Do the job the text you were given describes in its first section, on the rest of that text. Reply with the answer only.'
const HOW_TO = [
  'lcw outside answer <point> acted "<what was done>"',
  'lcw outside answer <point> words "<the person\'s words>"',
  'lcw outside answer <point> fact "<what is true>" --shown "<the command, file or page that shows it>"',
  'lcw outside answer <point> own "<the reason>"',
]

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
const iso = (ms) => new Date(ms).toISOString()
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** Where a run's readings are kept, or those of a session with no run. */
export const placeOf = ({ run, sessionId }) => (run ? `${run.paths.dir}/outside` : `${home()}/outside/${idName(sessionId)}`)

const recordFile = (folder) => `${folder}/outside.json`
const readingFile = (folder, n) => `${folder}/${n}.reading.md`
const recordOf = (folder) => ({ checks: [], points: [], running: null, ready: [], whole: null, off: null, ...readJson(recordFile(folder)) })

/** Does fn while no other process reads or changes the record. */
export function locked(folder, fn, waitMs = 10_000) {
  const lock = `${folder}/lock`
  fs.mkdirSync(folder, { recursive: true })
  const until = Date.now() + waitMs
  for (;;) {
    try { fs.mkdirSync(lock); break } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const since = fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs
      if (since && Date.now() - since > 30_000) {
        const aside = `${lock}.${process.pid}`
        try { fs.renameSync(lock, aside); fs.rmSync(aside, { recursive: true, force: true }) } catch {}
        continue
      }
      if (Date.now() > until) throw new Error('its records are being written by another command')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
    }
  }
  try { return fn() } finally { fs.rmSync(lock, { recursive: true, force: true }) }
}

const change = (folder, fn) => locked(folder, () => {
  const s = recordOf(folder)
  const result = fn(s)
  writeJson(recordFile(folder), s)
  return result
})

/** One plain line in the run's ledger. Every size on record grows by it, so that a line of ours never looks like new work. */
function note(run, s, text) {
  if (!run) return
  const line = oneLine(text)
  try { appendLedger(run.paths, line) } catch { return }
  const size = Buffer.byteLength(`- ${isoLocal(0)} ${line}\n`)
  for (const c of s.checks) c.ledgerBytes += size
}

/** A session's transcript, for one with no run: its size stands in for the ledger's, and it names the folder worked in. */
export function transcriptOf(sessionId) {
  const projects = `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/projects`
  let dirs = []
  try { dirs = fs.readdirSync(projects) } catch {}
  return dirs.map((dir) => `${projects}/${dir}/${idName(sessionId)}.jsonl`)
    .map((file) => ({ file, stat: fs.statSync(file, { throwIfNoEntry: false }) }))
    .filter((t) => t.stat).sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)[0] ?? null
}

/** The model a session last answered on, as its transcript names it, or null where none is found. */
export function modelOf(sessionId) {
  let file = null
  // a folder of transcripts this user cannot enter must not stop the command that asks
  try { file = sessionId && transcriptOf(sessionId)?.file } catch {}
  for (const line of file ? added(file, 0, 1024 * 1024).lines.reverse() : []) {
    if (!line.includes('"type":"assistant"')) continue
    // a row Claude Code writes itself names no model of Claude's
    try { const model = JSON.parse(line).message?.model; if (/^claude-/.test(model)) return model } catch {}
  }
  return null
}

const sizeNow = ({ run, sessionId }) => (run ? fs.statSync(run.paths.ledger, { throwIfNoEntry: false }) : transcriptOf(sessionId)?.stat)?.size ?? 0

function rootOf({ run, sessionId }) {
  if (run) return run.state.repoRoot
  const file = transcriptOf(sessionId)?.file
  for (const line of file ? added(file, 0, 1024 * 1024).lines : []) {
    try { const { cwd } = JSON.parse(line); if (cwd) return mainCheckout(cwd) } catch {}
  }
  return mainCheckout(process.cwd())
}

function markReached({ run, sessionId }, state, now) {
  if (run) return gateHolds(run.paths, state, now)
  const mark = sessionMark(sessionId)
  const quota = readSessionQuota(sessionId, now, mark)
  if (quota) return quota.hold
  const money = readMoney({ sessionId, now })
  return money ? atMark(null, null, now, money) : atMark(mark, readUsage(), now)
}

// The reader

function claudePath() {
  const local = `${os.homedir()}/.local/bin/claude`
  return [process.env.CLAUDE_CODE_EXECPATH, local].find((file) => file && fs.existsSync(file)) ?? 'claude'
}

// What ties a process to the session that started it, and an effort that would stand over the one asked for. The rest
// stays: how the person signs in is in there.
const TIES = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|AI_AGENT|CLAUDE_CODE_(SESSION|CHILD|PARENT|BRIDGE|MESSAGING|STARTER|AGENT|TEAM|TASK|SSE|ENTRYPOINT|EXECPATH|EFFORT)(_.*)?)$/

function cleanEnv() {
  const env = { ...process.env }
  for (const name of Object.keys(env)) if (TIES.test(name)) delete env[name]
  return { ...env, CLAUDE_CODE_MAX_RETRIES: '0' }
}

/** An empty folder of LCW's own: the reader finds no project in it. */
function emptyFolder() {
  const dir = `${home()}/outside/empty`
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Why this Claude Code cannot run a reader, or null. A version that cannot be read is given its try. */
function tooOld() {
  let said = ''
  try { said = execFileSync(claudePath(), ['--version'], { cwd: emptyFolder(), env: cleanEnv(), encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }) } catch {}
  const version = /(\d+)\.(\d+)\.(\d+)/.exec(said)?.slice(1).map(Number)
  const differs = version?.findIndex((v, i) => v !== LOWEST[i]) ?? -1
  return differs >= 0 && version[differs] < LOWEST[differs] ? `Claude Code ${version.join('.')} is too old for outside checks, which need ${LOWEST.join('.')}` : null
}

/** Gives the text to a one-shot Claude and returns { text, usd }; throws the reason, in plain words, when that fails. */
function runReader(input, killMs) {
  return new Promise((done, failed) => {
    const child = spawn(claudePath(), ['-p', '--safe-mode', '--tools', '', '--model', 'opus', '--effort', 'medium', '--no-session-persistence', '--output-format', 'json', PROMPT],
      { cwd: emptyFolder(), env: cleanEnv(), stdio: ['pipe', 'pipe', 'ignore'] })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      child.stdout.destroy()
      failed(new Error(`the reader gave no answer in ${Math.max(1, Math.round(killMs / 60_000))} minutes`))
    }, killMs)
    let out = ''
    child.stdout.setEncoding('utf8').on('data', (part) => { out += part })
    child.stdin.on('error', () => {}) // a reader that ends early says why itself
    child.on('error', (e) => { clearTimeout(timer); failed(new Error(e.code === 'ENOENT' ? 'Claude Code was not found' : `the reader did not start: ${oneLine(e.message)}`)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      let answer = null
      try { answer = JSON.parse(out) } catch {}
      const said = typeof answer?.result === 'string' ? answer.result.trim() : ''
      if (code !== 0 || answer?.is_error) failed(new Error(`the reader failed${said ? `: ${oneLine(said).slice(0, 200)}` : ` with exit code ${code}`}`))
      else if (!said) failed(new Error('the reader gave no usable answer'))
      else done({ text: said, usd: Number(answer.total_cost_usd) || 0 })
    })
    child.stdin.end(input)
  })
}

const FIXED = /^[\s>*_`#•\-–\d.)]*(POINT|AGAIN|RUN)\b[\s\d*_`]*:[\s*_`]*(.*)$/
const AGAIN = /[\s([*_`.]*AGAIN[\s*_`]*:\W*(P\d+)\b.*$/i
const tidy = (text) => oneLine(text).replace(/^[*_`]+|[*_`]+$/g, '').trim()
const empty = (text) => /^[\W_]*(none|nothing|n\/a)?[\W_]*$/i.test(text)

/** Takes the lines meant for this script out of a reading: { text, points: [{ text, again }], line }. The rest stays word for word. */
export function parse(said) {
  const prose = []
  const found = []
  let open = null // the fixed line whose sentence may go on in the next one
  for (const row of said.split('\n')) {
    const [, name, rest] = FIXED.exec(row) ?? []
    if (name) found.push(open = { name, text: rest })
    else if (open && row.trim() && !/^\s*(`{3}|-{3,}|\*{3,}|#)/.test(row)) open.text += ` ${row.trim()}`
    else { open = null; prose.push(row) }
  }
  const points = []
  let line = null
  for (const { name, text } of found) {
    if (name === 'RUN') line = empty(text) ? line : tidy(text)
    else if (name === 'AGAIN') { if (points.length) points.at(-1).again = /\bP\d+\b/i.exec(text)?.[0].toUpperCase() ?? null }
    else {
      const sentence = tidy(text.replace(AGAIN, ''))
      if (!empty(sentence)) points.push({ text: sentence.replace(/^"([^"]*)"$/, '$1'), again: AGAIN.exec(text)?.[1].toUpperCase() ?? null })
    }
  }
  // a rule or a code fence that held only those lines goes with them
  const text = found.length ? prose.join('\n').replace(/(\s*(`{3}\w*\s*`{3}|-{3,}|\*{3,}))*\s*$/, '') : said
  return { text: text.trim() || points.map((p) => p.text).join('\n') || line || said, points: points.slice(0, 3), line }
}

// What the reader is given

const partsOf = (text, whole) => text.replace(/^\[whole\]\n([\s\S]*?)^\[\/whole\]\n/gm, whole ? '$1' : '')

/** An earlier point as the next reader may see it: with the person's words or a shown fact, never the builder's own sentence. */
function forReader({ id, raisedAt, text, answer, person }) {
  const given = person?.how === 'words' ? { ...person }
    : answer?.how === 'words' ? { how: 'words', ...answer.found }
      : answer?.how === 'fact' ? { how: 'fact', text: answer.text, shown: answer.shown, at: answer.at }
        : answer?.how === 'acted' ? { how: 'acted', at: answer.at } : null
  return { id, at: raisedAt, text, answer: given }
}

/** The ids of the points the person let carry on, with the earlier ones they repeated. */
function carried(points) {
  const ids = new Set()
  for (const p of [...points].reverse()) if (p.person?.how === 'carry' || ids.has(p.id)) { ids.add(p.id); if (p.again) ids.add(p.again) }
  return ids
}

/** The points the person has not settled, as forReader gives them, each of their messages written out only once. */
function earlierPoints(points) {
  const settled = carried(points)
  const under = new Map() // a message, to the first point that shows it
  return points.filter((p) => !settled.has(p.id) && p.person?.how !== 'stop').map(forReader).map((p) => {
    if (p.answer?.how !== 'words') return p
    const { at, text, question } = p.answer
    const key = JSON.stringify([at, text, question])
    if (under.has(key)) return { ...p, answer: { ...p.answer, text: `[the same message as under ${under.get(key)}]`, question: undefined } }
    under.set(key, p.id)
    return p
  })
}

/** The hours at which a check answers for the whole run too: 5, 20, then each further 24. The last one reached. */
const wholeMark = (ms) => { const h = ms / HOUR; return h < 5 ? 0 : h < 20 ? 5 : 20 + 24 * Math.floor((h - 20) / 24) }

function question(folder, s, entry, whole) {
  const text = partsOf(readText(`${texts}/${entry.kind === 'check' ? 'read' : entry.kind}.md`), whole)
  if (entry.kind === 'ask') return `${text}\n# The question\n\n${entry.asked}\n`
  if (entry.kind === 'judge') {
    const p = s.points.find((x) => x.id === entry.point)
    if (!p) return `${text}\n# What the two sides say\n\n${entry.asked}\n`
    const offered = { words: 'It was offered as the person\'s words, and LCW did not find it in anything they said.', fact: 'It was offered as a fact, with nothing that shows it.' }[p.answer.as] ?? 'It is the builder\'s own reason.'
    return `${text}\n# What the first reader said\n\n${readText(readingFile(folder, p.n)) ?? p.text}\n\nThe point in dispute: ${p.text}\n\n# What the builder answers\n\n${p.answer.text}\n\n${offered}\n`
  }
  const on = carried(s.points)
  const stopped = s.points.filter((p) => p.person?.how === 'stop').map((p) => p.id)
  // a settled point is given in this one line and nowhere else
  const named = (ids) => ids.map((id) => `- ${id}: ${pointOf(s, id)?.text}\n`).join('')
  return [text,
    on.size ? `The person was shown these points and chose to let the work carry on, so they are settled; do not make them again: ${[...on].join(', ')}.\n${named([...on])}` : '',
    stopped.length ? `The person was shown these points and said to stop that work: ${stopped.join(', ')}.\n${named(stopped)}` : ''].filter(Boolean).join('\n')
}

// Starting one, and its end

/** Why this point is not for a second reader, or null. */
function noJudge(s, point) {
  if (chainOf(s.points, point).same.some((p) => p.person)) return 'the person has settled it'
  if (s.checks.some((c) => c.kind === 'judge' && c.point === point.id)) return 'a second reader has judged it already'
  return point.answer?.how === 'own' ? null : 'the point has another answer now'
}

const alone = (n, one, many) => `${n} ${n === 1 ? one : many}`

/** Ends the entry of a reading that failed; the ledger hears of the first failure only, until a reading works again. */
function fail(run, s, entry, why, now) {
  const before = s.checks.filter((c) => c.endedAt).at(-1)
  Object.assign(entry, { endedAt: iso(now), ok: false, failed: why })
  if (before?.ok !== false) note(run, s, `outside ${entry.kind} ${entry.n} gave no reading: ${why}. The run carries on without it; further failures are not noted until one works`)
}

/** Frees the place of a reading whose process is gone, or that is older than it can be. */
function reap(run, s, now, killMs) {
  const { pid, n, at } = s.running ?? {}
  if (!s.running || (alive(pid) && now - Date.parse(at) <= killMs + SPARE_MS)) return
  s.running = null
  const entry = s.checks.find((c) => c.n === n)
  if (entry && !entry.endedAt) fail(run, s, entry, 'the reader was gone before it answered', now)
}

const dayFull = (s, now) => (s.checks.filter((c) => now - Date.parse(c.startedAt) < DAY).length >= MOST_A_DAY ? `there were ${MOST_A_DAY} in the last 24 hours` : null)

/** Why no reader may start now, or null: what no wait of a few minutes changes. */
function cannot(who, now) {
  const { run } = who
  const state = run ? loadState(run.paths) ?? run.state : null
  if (['paused', 'stopped', 'finished'].includes(state?.status)) return `the run is ${state.status}`
  if (markReached(who, state, now)) return `the ${run ? 'run' : 'session'} is at its usage mark`
  const folder = placeOf(who)
  const s = recordOf(folder)
  const full = dayFull(s, now)
  if (full) return full
  const old = tooOld()
  if (old !== s.off) {
    change(folder, (record) => {
      if (old && !record.off) note(run, record, `no outside checks: ${old}`)
      record.off = old
    })
  }
  return old
}

function startProcess(folder, ...args) {
  const child = spawn(process.execPath, [`${texts}/reader.mjs`, ...args.map(String)], { cwd: folder, detached: true, stdio: 'ignore' })
  child.on('error', () => {})
  child.unref()
  if (!child.pid) throw new Error('its process did not start')
  return child.pid
}

/** Whether the person has written in this session after `since`. */
function heard(sessionId, since) {
  const file = transcriptOf(sessionId)?.file
  return (file ? added(file, 0).lines : []).some((line) => {
    try {
      const row = JSON.parse(line)
      return Date.parse(row.timestamp) > since && saidIn(row).length > 0
    } catch { return false }
  })
}

/** Takes the one place there is and starts a reader in it: { n }, { busy } while another runs, or { why }. */
function start(who, { kind, why = '', asked, point, waiter }, now, killMs) {
  const { run, sessionId } = who
  const folder = placeOf(who)
  return change(folder, (s) => {
    reap(run, s, now, killMs)
    if (s.running) return { busy: true, why: 'one is running' }
    const last = s.checks.filter((c) => c.kind === 'check').at(-1)
    const read = s.checks.filter((c) => c.kind === 'check' && c.ok).at(-1)
    const size = sizeNow(who)
    const not = dayFull(s, now)
      ?? (kind === 'check' && read && size <= read.ledgerBytes && !heard(sessionId, Date.parse(read.startedAt)) ? 'nothing is new since the last one' : null)
      ?? (point ? noJudge(s, pointOf(s, point)) : null)
    if (not) return { why: not }
    const n = Math.max(0, ...s.checks.map((c) => c.n)) + 1
    s.checks.push({ n, kind, why: oneLine(why), asked, point, waiter, startedAt: iso(now), endedAt: null, ok: null, usd: null, ledgerBytes: kind === 'check' ? size : last?.ledgerBytes ?? 0 })
    s.running = { pid: startProcess(folder, 'read', run?.paths.dir ?? '', sessionId ?? '', n, killMs), n, at: iso(now) }
    return { n }
  })
}

/** Waits for reading n to end: { ok, text, why? }. */
async function ended(who, n, clock, killMs) {
  const folder = placeOf(who)
  for (;;) {
    const s = recordOf(folder)
    const entry = s.checks.find((c) => c.n === n)
    if (!entry) return { ok: false, text: '', why: 'its record is gone' }
    if (entry.endedAt) return entry.ok ? { ok: true, text: readText(readingFile(folder, n)) ?? '' } : { ok: false, text: '', why: entry.failed }
    if (s.running?.n !== n || !alive(s.running.pid) || clock() - Date.parse(entry.startedAt) > killMs + SPARE_MS) change(folder, (record) => reap(who.run, record, clock(), killMs))
    await sleep(POLL_MS)
  }
}

const clockFrom = (now) => { const began = Date.now(); return () => now + Date.now() - began }

/**
 * Starts a check of a run, or of a session with no run, in a process of its own, and returns at once; with `wait`,
 * when it has ended. `why` in the answer says what kept it from starting, or from giving a reading.
 */
export async function check({ run = null, sessionId, why = '', wait = false, now = Date.now(), killMs = KILL_MS }) {
  try {
    const who = { run, sessionId }
    const not = cannot(who, now)
    if (not) return { started: false, why: not }
    const got = start(who, { kind: 'check', why, waiter: wait ? process.pid : undefined }, now, killMs)
    if (!got.n) return { started: false, why: got.why }
    if (!wait) return { started: true, n: got.n }
    const { text, why: failed } = await ended(who, got.n, clockFrom(now), killMs)
    const reason = recordOf(placeOf(who)).checks.find((c) => c.n === got.n)?.wandering
    return { started: true, n: got.n, text: reason == null ? text : `${text}\n\n${wanderingNote(reason)}`, ...(failed && { why: failed }) }
  } catch (e) { return { started: false, why: oneLine(e.message) } }
}

/** Asks a new reader, after the one that is running, and waits for its answer. */
async function consult(who, what, now, killMs) {
  try {
    const clock = clockFrom(now)
    const folder = placeOf(who)
    for (let waited = false; ; waited = true) {
      const held = recordOf(folder).running
      if (held && alive(held.pid) && clock() - Date.parse(held.at) <= killMs + SPARE_MS) { await sleep(POLL_MS); continue }
      // asked before each start: the run may have been paused or finished while this one waited
      const not = cannot(who, clock())
      const got = not ? { why: not } : start(who, what, clock(), killMs)
      if (got.n) return { n: got.n, ...await ended(who, got.n, clock, killMs) }
      if (!got.busy) {
        const which = what.kind === 'ask' ? 'question' : `judgement${what.point ? ` on ${what.point}` : ''}`
        if (waited || what.point) change(folder, (s) => note(who.run, s, `outside ${which} not started: ${got.why}`))
        return { ok: false, text: '', why: got.why }
      }
      await sleep(POLL_MS)
    }
  } catch (e) { return { ok: false, text: '', why: oneLine(e.message) } }
}

/** Puts a bare question to a new reader, who has the person's words, and waits for the answer. */
export const ask = ({ run = null, sessionId, question, now = Date.now(), killMs = KILL_MS }) =>
  consult({ run, sessionId }, { kind: 'ask', asked: String(question ?? ''), waiter: process.pid }, now, killMs)

/** Has a new reader say who is right when two sides disagree, and waits for the answer. */
export const judge = ({ run = null, sessionId, sides, now = Date.now(), killMs = KILL_MS }) =>
  consult({ run, sessionId }, { kind: 'judge', asked: String(sides ?? ''), waiter: process.pid }, now, killMs)

/** Keeps the last two files a reader was given, which hold everything the person wrote; the readings all stay. */
function dropOldFiles(folder) {
  const given = fs.readdirSync(folder).flatMap((f) => /^(\d+)\.file\.md$/.exec(f)?.[1] ?? []).map(Number).sort((a, b) => b - a)
  for (const n of given.slice(2)) fs.rmSync(`${folder}/${n}.file.md`, { force: true })
}

/** A session with no run may never be read again, so what its readers were given is cleared by the readers of others. */
function dropStaleFiles(own) {
  const base = `${home()}/outside`
  for (const name of fs.readdirSync(base)) {
    const folder = `${base}/${name}`
    if (folder === own) continue
    try {
      for (const f of fs.readdirSync(folder)) if (/^\d+\.file\.md$/.test(f) && Date.now() - fs.statSync(`${folder}/${f}`).mtimeMs > OLD_FILE) fs.rmSync(`${folder}/${f}`, { force: true })
    } catch {}
  }
}

/** The reader's own process: puts the file together, has it read, and records what came back. */
export async function readNow({ run, sessionId, n, killMs }) {
  const who = { run, sessionId }
  const folder = placeOf(who)
  // the lock is held until the start is on record
  const s = locked(folder, () => recordOf(folder))
  const mine = (record) => record.running?.n === n && record.running.pid === process.pid
  if (!mine(s)) return
  const entry = s.checks.find((c) => c.n === n)
  let got = null
  let why = null
  const now = Date.parse(entry.startedAt)
  const ran = run && entry.kind === 'check' ? runningFor(run.state, readText(run.paths.ledger) ?? '', now) : 0
  const whole = wholeMark(ran) > wholeMark(s.whole?.ran ?? 0)
  try {
    const facts = buildFile({ run, sessionId, repoRoot: rootOf(who), now, points: entry.kind === 'check' ? earlierPoints(s.points) : [] })
    const file = `${question(folder, s, entry, whole)}\n${facts.text}`
    writeAtomic(`${folder}/${n}.file.md`, file)
    const { text, usd } = await runReader(file, killMs)
    got = { ...(entry.kind === 'check' ? parse(text) : { text, points: [], line: null }), usd }
    writeAtomic(readingFile(folder, n), got.text)
  } catch (e) { why = oneLine(e.message) || 'it could not be run'; got = null }
  try { dropOldFiles(folder) } catch {}
  try { dropStaleFiles(folder) } catch {}
  change(folder, (record) => {
    if (!mine(record)) return // it took too long, and its place was given to another
    const own = record.checks.find((c) => c.n === n)
    const at = Date.now()
    record.running = null
    if (!got) return fail(run, record, own, why, at)
    Object.assign(own, { endedAt: iso(at), ok: true, usd: got.usd })
    const settled = carried(record.points)
    const raised = got.points.filter((p) => !settled.has(p.again)).map((p, i) => ({
      id: `P${record.points.length + 1 + i}`, n, text: p.text, again: record.points.some((x) => x.id === p.again) ? p.again : null, raisedAt: iso(at), answer: null, person: null,
    }))
    record.points.push(...raised)
    if (whole && got.line) {
      // the reason goes to the session, and the card says only what the session was told
      const reason = /^[\W_]*wandering[*_`"”]*(?=\s*(?:$|[:.–—]|-(?![a-z0-9])))[\W_]*(.*?)["”]?$/i.exec(got.line)?.[1]
      if (reason != null) own.wandering = reason
      record.whole = { at: iso(at), line: `${ran < DAY ? `${Math.floor(ran / HOUR)} hours in` : `Day ${Math.floor(ran / DAY) + 1}`}: ${reason != null ? 'wandering. I told it to finish what is open and end.' : got.line}`, ran, n, wandering: reason }
    }
    else if (own.kind === 'check' && !raised.length && record.whole?.wandering != null) record.whole = { ...record.whole, line: '', wandering: undefined } // `ran` stays, so the question is not asked again early
    // a caller that still waits prints it; one that was cut off gets it as any other reading
    if (!alive(own.waiter)) record.ready.push(n)
    note(run, record, entry.kind === 'check'
      ? `outside check ${n}: ${raised.length ? `${alone(raised.length, 'point', 'points')}. ${raised.map((p) => `${p.id}${p.again ? ` (${p.again} again)` : ''}: ${p.text}`).join(' ')}` : 'no points'}`
      : entry.kind === 'ask' ? `outside question ${n} answered: ${entry.asked}` : `outside judgement ${n} given${entry.point ? ` on ${entry.point}` : ''}`)
  })
}

/** The second reader's own process, on a point that was turned down: it lets the answer stand, waits for its turn, and its answer goes to `ready`. */
export async function judgePoint({ run, sessionId, id, at, killMs }) {
  await sleep(Math.max(0, Date.parse(at) + STANDS_MS - Date.now()))
  await consult({ run, sessionId }, { kind: 'judge', point: id, why: `${id} was turned down` }, Date.now(), killMs)
}

// The answers

/** What the person wrote in one session, the latest that holds one of these quotes: as findWords gives it. */
function saidTo(session, quotes, answers) {
  const wanted = quotes.map((q) => matcher(q, { answers }))
  const file = transcriptOf(session)?.file
  let found = null
  if (file) eachSaid(file, (s) => { if (wanted.some((held) => held(s))) found = s })
  return found && { at: iso(found.at), text: scrub(found.text), pressed: found.pressed, ...(found.question && { question: scrub(found.question) }) }
}

/**
 * The person's message that holds one of these quotes, or null: in this repository, and in the session that calls when
 * it is another, as the Whip passes on what the person told it. Without `answers`, a numbered answer is not split off
 * its number: it may be to something else.
 */
function personWords(who, quotes, { answers = true } = {}) {
  const caller = process.env.CLAUDE_CODE_SESSION_ID
  const found = []
  try { const root = rootOf(who); found.push(...quotes.map((q) => findWords(root, q, who.sessionId, { answers, run: who.run }))) } catch {}
  if (caller && caller !== who.sessionId) try { found.push(saidTo(caller, quotes, answers)) } catch {}
  const latest = found.filter(Boolean).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  return latest ? { ...latest, text: around(latest.text, quotes[0]) } : null
}

const pointOf = (s, id) => s.points.find((p) => p.id === String(id ?? '').trim().toUpperCase())
const noPoint = (s, id) => `There is no point ${id}${s.points.length ? `; the last is ${s.points.at(-1).id}` : ''}. Nothing was recorded. lcw outside show lists them.`

/**
 * Records what was done about a point, in place of an earlier answer. Words that are not the person's, and a fact with
 * nothing that shows it, count as a reason of the builder's own, which a second reader judges.
 */
export function answer({ run = null, sessionId, id, how, text, shown, now = Date.now(), killMs = KILL_MS }) {
  try {
    const who = { run, sessionId }
    const folder = placeOf(who)
    const said = String(text ?? '').trim()
    if (!['acted', 'words', 'fact', 'own'].includes(how) || !said) return { point: null, note: `Nothing was recorded: an answer says how and what.\n${HOW_TO.join('\n')}`, second: false }
    const record = recordOf(folder)
    if (!pointOf(record, id)) return { point: null, note: noPoint(record, id), second: false }
    const found = how === 'words' ? personWords(who, [said]) : null
    const proof = String(shown ?? '').trim()
    const own = how === 'own' || (how === 'words' && !found) || (how === 'fact' && !proof)
    const given = { how: own ? 'own' : how, text: said, ...(own && how !== 'own' && { as: how }), ...(proof && { shown: proof }), ...(found && { found }), at: iso(now) }
    const line = { acted: 'acted on', words: 'answered with the person\'s words', fact: 'answered with a fact', own: 'turned down for a reason of its own' }[given.how]
    const missed = { words: 'offered as the person\'s words, not found', fact: 'offered as a fact, nothing shows it' }[given.as]
    const point = change(folder, (s) => {
      const p = pointOf(s, id)
      p.answer = given
      if (given.how === 'acted') p.actedAt ??= given.at // kept when a later answer replaces this one
      note(run, s, `outside point ${p.id} ${line}${missed ? ` (${missed})` : ''}: ${found?.text ?? said}${proof ? ` (shown by: ${proof})` : ''}`)
      return p
    })
    let second = false
    let waiting = false // one is to judge it, started now or before
    let not = null
    if (own) {
      try {
        not = cannot(who, now)
        not ??= change(folder, (s) => {
          const p = pointOf(s, id)
          waiting = alive(p.reader) && !s.checks.some((c) => c.kind === 'judge' && c.point === p.id)
          const why = waiting ? 'one already waits to judge this point' : noJudge(s, p)
          if (!why) p.reader = startProcess(folder, 'judge', run?.paths.dir ?? '', sessionId ?? '', p.id, given.at, killMs)
          return why
        })
        second = !not
      } catch (e) { not = oneLine(e.message) }
    }
    const notes = []
    const soon = second || waiting
    if (given.as === 'words') notes.push(`LCW did not find these words in anything the person said, so the answer counts as your own reason. If they did say it, answer again with their exact words${soon ? ' within a few minutes, or a second reader weighs it' : ''}: lcw outside answer ${point.id} words "<the person's words>". Words they only pasted do not count: for those, give words they typed, or answer with a fact and what shows it: lcw outside answer ${point.id} fact "<what is true>" --shown "<the command, file or page that shows it>"`)
    if (given.as === 'fact') notes.push(`Nothing was named that shows this, so the answer counts as your own reason. Answer again with it: lcw outside answer ${point.id} fact "<what is true>" --shown "<the command, file or page that shows it>"`)
    if (found) notes.push(`Found: the person ${found.pressed ? 'pressed' : 'said'} it on ${stampOf(found.at, 16)}.`)
    if (own) notes.push(second ? 'A second reader judges it in a few minutes unless you answer it anew by then, and what it says comes to you as a prompt. Carry on meanwhile.' : `No second reader was started: ${not}.`)
    return { point, note: notes.join('\n') || `Recorded: ${point.id} ${line}.`, second }
  } catch (e) { return { point: null, note: `The answer could not be recorded: ${oneLine(e.message)}.`, second: false } }
}

/**
 * Records what the person decided about a point that was put to them. It is theirs when they pressed it on LCW's box, or
 * when they wrote these words since the point was raised; anything else is kept as the builder's account, and settles nothing.
 */
export function settle({ run = null, sessionId, id, how, text, pressed = false, now = Date.now() }) {
  try {
    const who = { run, sessionId }
    const folder = placeOf(who)
    const said = String(text ?? '').trim()
    const record = recordOf(folder)
    const raised = pointOf(record, id)
    if (!raised) return { point: null, note: noPoint(record, id) }
    if (!['stop', 'carry', 'words'].includes(how)) return { point: null, note: 'Nothing was recorded: the person\'s decision is stop, carry or words.' }
    const byPress = !!pressed && how !== 'words'
    // a decision puts the point away for good, so only the whole message counts, or what follows this point's own opening
    let found = how === 'words' && said ? personWords(who, [said, `Your call on ${raised.id} of the outside check: ${said}`], { answers: false }) : null
    if (found && Date.parse(found.at) < Date.parse(raised.raisedAt)) found = null // said before there was a point to decide on
    const line = { stop: 'to stop that work', carry: 'to carry on', words: 'this' }[how]
    return change(folder, (s) => {
      const point = pointOf(s, id)
      let undone = false
      if (found) point.person = { how, text: found.text, at: found.at, pressed: found.pressed, ...(found.question && { question: found.question }) }
      else if (byPress) point.person = { how, text: said, at: iso(now) }
      else {
        point.told = { how, text: said, at: iso(now) }
        // the last settle counts over words that may not have been about this point; a press on the box was
        undone = point.person?.how === 'words'
        if (undone) point.person = null
      }
      const kept = found?.text ?? said
      note(run, s, `outside point ${point.id}: the person ${byPress ? 'pressed' : found ? 'said' : 'is said to have said'} ${line}${kept ? `: ${kept}` : ''}`)
      return { point, note: found ? `Recorded: on ${point.id} the person ${found.pressed ? 'pressed' : 'said'} this, on ${stampOf(found.at, 16)}${found.question ? `, to the question "${found.question}"` : ''}:
${found.text}
Is this what they said about ${point.id}? If not, settle it again: lcw outside settle ${point.id} words "<what they did say>", or with stop or carry, which is kept as your account and leaves the point open. The last one counts.`
        : byPress ? `Recorded: on ${point.id} the person pressed ${line}.`
          : point.person ? `LCW found no such words of the person, so this is kept as your account. What they pressed on LCW's box for ${point.id} stands. Words they only pasted do not count: only words they typed can replace it.`
            : `LCW found no words of the person on ${point.id} since it was raised, so this is kept as your account, and the point ${undone ? 'is open again' : 'stays open'} for them. Words they only pasted do not count. Once they have answered, give the exact words they typed: lcw outside settle ${point.id} words "<their words>". Words from before count as an answer: lcw outside answer ${point.id} words "<their words>"` }
    })
  } catch (e) { return { point: null, note: `It could not be recorded: ${oneLine(e.message)}.` } }
}

const saidOn = (m) => ` (${m.pressed ? 'pressed' : 'said'} on ${stampOf(m.at, 16)}${m.question ? `, to the question "${m.question}"` : ''})`

/** The points, what answered each and how to answer the open ones; with `n`, that reading word for word. */
export function show({ run = null, sessionId, n } = {}) {
  const folder = placeOf({ run, sessionId })
  const s = recordOf(folder)
  if (n !== undefined && n !== null) {
    const entry = s.checks.find((c) => c.n === Number(n))
    if (!entry) return `There is no reading ${n}.`
    if (!entry.endedAt) return `Reading ${n} has not ended yet.`
    return entry.ok ? readText(readingFile(folder, entry.n)) ?? `Reading ${n} is no longer on this computer.` : `Reading ${n} gave nothing: ${entry.failed}.`
  }
  const lines = []
  if (s.off) lines.push(`No outside checks: ${s.off}.`)
  if (s.whole?.line) lines.push(untold(s) ? `${s.whole.line.split(':')[0]}: wandering, not handed over yet.` : s.whole.line)
  if (s.whole?.wandering) lines.push(`  why: ${s.whole.wandering}`)
  let open = false
  for (const p of s.points) {
    lines.push(`${p.id} (reading ${p.n}${p.again ? `, ${p.again} again` : ''}): ${p.text}`)
    const a = p.answer
    const second = s.checks.filter((c) => c.point === p.id && c.ok).at(-1)
    if (a) lines.push(`  ${{ acted: 'acted on', words: 'answered with the person\'s words', fact: 'answered with a fact', own: 'your own reason' }[a.how]}${a.as ? `, offered as ${a.as === 'words' ? 'the person\'s words but not found' : 'a fact but nothing shows it'}` : ''}: ${a.found ? `${a.found.text}${saidOn(a.found)}` : a.text}${a.shown ? ` (shown by: ${a.shown})` : ''}`)
    if (second) lines.push(`  a second reader judged it: lcw outside show ${second.n}`)
    if (p.person) lines.push(`  the person: ${{ stop: 'stop that work', carry: 'carry on', words: 'answered' }[p.person.how]}${p.person.text ? `: ${p.person.text}` : ''}${p.person.how === 'words' ? saidOn(p.person) : ''}`)
    if (p.told && !p.person) lines.push(`  you said the person said ${{ stop: 'to stop that work', carry: 'to carry on', words: 'this' }[p.told.how]}, and LCW did not find it${p.told.text ? `: ${p.told.text}` : ''}`)
    if (!a && !p.person) { lines.push('  open'); open = true }
  }
  if (!s.points.length) lines.push(s.checks.some((c) => c.ok) ? 'No points so far.' : 'No outside reading yet.')
  if (s.running) lines.push(`Reading ${s.running.n} is running.`)
  if (open) lines.push('To answer a point:', ...HOW_TO.map((l) => `  ${l}`))
  return lines.join('\n')
}

/**
 * The run whose records, or the session's own (null), hold a point, a reading by its number, or one not handed over yet.
 * An open run comes first; between a session's own and its ended run's, the later one is meant.
 */
export function holderOf({ run = null, ended = null, sessionId }, { point, n, ready } = {}) {
  const at = (one) => {
    const s = recordOf(placeOf({ run: one, sessionId }))
    if (point) return pointOf(s, point)?.raisedAt
    if (ready) return s.ready.includes(Number(ready)) ? s.checks.find((c) => c.n === Number(ready))?.startedAt : undefined
    return (n ? s.checks.find((c) => c.n === Number(n)) : s.checks.at(-1))?.startedAt
  }
  if (run && at(run)) return run
  const found = [ended, ...(sessionId ? [null] : [])].map((one) => ({ one, at: (one || sessionId) && at(one) })).filter((c) => c.at)
  return found.length ? found.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0].one : run ?? ended
}

/** Notes that reading n has reached the session. */
export function handed({ run = null, sessionId, n }) {
  try { change(placeOf({ run, sessionId }), (s) => { s.ready = s.ready.filter((x) => x !== Number(n)) }) } catch {}
}

/** A run by its folder, whatever its status now: a reader's process outlives the command that started it. */
export const runAt = (dir) => { const paths = runPaths(dir); return { dir, paths, state: loadState(paths) ?? {} } }
