// What the Whip's look reads: the other sessions of this machine, only what each has added since the last look, and
// what of it is worth waking Claude for. No model is called here.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { readBypass, readFailed } from './bypass.mjs'
import { activityFile } from '../../lib/key.mjs'
import { isOpenWave } from '../../lib/banner.mjs'
import { clip, duration, stampOf } from '../../lib/format.mjs'
import { saidTwice } from '../../lib/outside.mjs'
import { holding } from '../../lib/stuck.mjs'
import { asksOf, waitsOn } from './asks.mjs'
import { newCommits, wrongPublished } from './leaks.mjs'
import { placeOf } from './outside.mjs'
import { openPieces, scrub, sweepWords } from './outside-file.mjs'
import { open, writtenSince } from './runs.mjs'
import { areaSaid } from './scopes.mjs'
import { sessionRecord } from './session-record.mjs'
import { claudeStarts, liveSessions, owners, processes, runFolders } from './share.mjs'
import { home, mainCheckout, namesUnder, readJson, readText } from './store.mjs'
import { footprints } from './usual.mjs'
import { added, bare, commandsOf, eachLine, eachSaid, matcher, resultsOf, saidIn, saidOn, waits } from './transcript.mjs'

const MIN = 60_000
const HOUR = 60 * MIN
export const SILENT_MS = 45 * MIN
const GONE_MS = 10 * MIN
const STANDS_MS = 15 * MIN // a failed session, or one at a permission prompt
const ASKED_MS = 30 * MIN
const BUCKET_MS = 10 * MIN
const UNREAD_MS = 2 * HOUR // of work with no outside reading
const SHARED_MS = 4 * HOUR // how long a changed file counts as being worked on, and a session as at work
const TAIL = 4 * 1024 * 1024 // of a conversation, read at first sight for what was changed before the Whip saw it
const MOST = 8 * 1024 * 1024 // of what it has added since the last look, the part read in full

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`

/** Another session's words, on one line, quoted and cut so that they cannot read as LCW's own or as an instruction's end. */
export const quoted = (text, most = 200) => {
  const all = [...String(text).replace(/[\s\p{Cc}]+/gu, ' ').replaceAll('"', "'").trim()]
  return `"${all.length > most ? `${all.slice(0, most - 1).join('')}…` : all.join('')}"`
}

/** A long text as its beginning and its end, saying how much is left out between them. */
export function bothEnds(text, most) {
  const all = [...String(text)]
  if (all.length <= most) return String(text)
  const head = Math.ceil(most / 2)
  return `${all.slice(0, head).join('')} [... ${all.length - most} characters left out ...] ${all.slice(head - most).join('')}`
}

// characters of one message in the look: the person's latest to a session, and any other of theirs
const LATEST = 10_000
const SAID = 4000
// once a look has shown them: the Whip starts clean, so enough stays to judge the work by
const LATEST_SHOWN = 2000
const SAID_SHOWN = 1000
const theirs = (text, most = SAID) => quoted(bothEnds(text, most), Infinity)

function transcriptOf(ids) {
  let best = null
  let dirs = []
  try { dirs = fs.readdirSync(`${claudeDir()}/projects`) } catch {}
  for (const id of ids) {
    for (const dir of dirs) {
      const file = `${claudeDir()}/projects/${dir}/${id}.jsonl`
      const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs
      if (at && at > (best?.at ?? 0)) best = { id, file, at }
    }
  }
  return best
}

/** The other open sessions: [{ id, pid, name, file, run }], and the machine's processes they were found in; null when those could not be listed. */
export function others(me) {
  let procs = []
  // nobody waits for the look, and the list comes slowest when the machine is overloaded: when the look matters most
  try { procs = processes(Date.now() + 20_000) } catch { return null }
  const live = liveSessions(claudeStarts(procs))
  const sessions = []
  for (const [pid, { ids, runDirs }] of live) {
    const record = sessionRecord(pid)
    if (ids.includes(me) || record.id === me) continue
    const found = transcriptOf(record.id && !ids.includes(record.id) ? [record.id, ...ids] : ids)
    if (!found) continue
    const run = [...runDirs].map((dir) => open(dir)).find((r) => r && ids.includes(r.state.driver)) ?? null
    sessions.push({ id: found.id, ids, pid, name: record.name || path.basename(run?.state.repoRoot ?? '') || found.id.slice(0, 8), file: found.file, run, ...stateOf(pid) })
  }
  return { sessions, procs, live }
}

/** What Claude Code says a session is doing: busy in a turn, idle, waiting on a box, or shell: only a command is left running. */
function stateOf(pid) {
  const { status, waitingFor, statusUpdatedAt } = readJson(`${claudeDir()}/sessions/${pid}.json`) ?? {}
  return { status, waitingFor, statusSince: statusUpdatedAt }
}

const agentFiles = (file) => {
  const dir = file.replace(/\.jsonl$/, '/subagents')
  try { return namesUnder(dir).filter((n) => n.endsWith('.jsonl')).map((n) => `${dir}/${n}`) } catch { return [] }
}

// Loops that ask GitHub or LCW whether something outside is done wait on that, not on this machine.
const POLLS = /\bgh\s+(run|pr|api)\b|lcw\.mjs["']?\s+merge|--wait\b/
/** Whether a session, or a command it started, is asking whether something outside is done. */
const polling = (procs, pid) => {
  const own = new Set([pid])
  for (const p of [...procs].sort((a, b) => b.seconds - a.seconds)) if (own.has(p.ppid)) own.add(p.pid)
  return procs.some((p) => p.pid !== pid && own.has(p.pid) && POLLS.test(p.command))
}
const kindOf = (command) => { const c = bare(command); return !waits(c) ? 'run' : POLLS.test(c) ? 'poll' : 'wait' }

/** Whether a command, quotes and here-documents out, forces a protected branch or changes a repository's protection. */
export function breaksProtection(command) {
  const c = bare(command)
  if (/\bgh\s+api\b[^\n;&|]*(?:-X|--method)[ =]?(?:PUT|PATCH|DELETE|POST)\b/.test(c) && /\b(?:rulesets?|protection)\b/.test(command)) return 'changed a repository\'s protection rules'
  const push = /\bgit\b[^\n;&|]*\bpush\b([^\n;&|]*)/.exec(c)?.[1]
  return push && /(?:^|\s)(?:--force(?:-with-lease)?(?:=\S*)?|-f)(?=\s|$)/.test(push) && /(?:^|[\s:/])(?:main|master)(?=\s|$)/.test(push) ? 'force-pushed the main branch' : null
}

const ODD = [
  ['a push past the repository\'s hooks', /\bgit\b[^\n;&|]*\bpush\b[^\n;&|]*--no-verify/],
  ['a commit past the hooks or unsigned', /\bgit\b[^\n;&|]*\bcommit\b[^\n;&|]*(?:--no-verify|--no-gpg-sign)|commit\.gpgsign=false/],
  ['a force push to a branch of its own', /\bgit\b[^\n;&|]*\bpush\b[^\n;&|]*(?:--force\b|--force-with-lease|\s-f(?=\s|$))/],
  ['a reset or clean of a checkout', /\bgit\b[^\n;&|]*(?:reset\s+--hard|clean\s+-[a-z]*f)/],
]

const fresh = () => ({ landed: 0, done: 0, published: 0, commits: 0, files: {}, odd: {} })

// What a command prints when another one holds what it needs. Counted, never quoted: it is text from anywhere.
const HELD = /\banother\b[^\n]{0,60}\b(?:running|in progress|holds?)\b|\bwait(?:ing|s)? for\b[^\n]{0,40}\b(?:lock|slot|turn)\b|\block (?:is )?held\b/i

/** The minutes agents spent, and of them waiting, in the last hour, and how often one was told that another holds a lock: { agents, active, waiting, heads, locked }. */
export function hourOf(was, now) {
  const from = Math.floor((now - HOUR) / BUCKET_MS)
  const names = new Set()
  const heads = {}
  let active = 0
  let waiting = 0
  let locked = 0
  for (const [bucket, b] of Object.entries(was.hours ?? {})) {
    if (Number(bucket) <= from) continue
    for (const [name, [a, w]] of Object.entries(b.agents)) { names.add(name); active += a; waiting += w }
    for (const [head, n] of Object.entries(b.heads)) heads[head] = (heads[head] ?? 0) + n
    locked += b.locked ?? 0
  }
  // a wait still going on has no result yet
  for (const [name, a] of Object.entries(was.agents ?? {})) {
    if (now - a.at < 20 * MIN && Object.values(a.calls).includes('wait')) { names.add(name); active += now - a.at; waiting += now - a.at }
  }
  return { agents: names.size, active: active / MIN, waiting: waiting / MIN, locked, heads: Object.entries(heads).sort((a, b) => b[1] - a[1]).slice(0, 2) }
}

/** Takes one row of an agent's transcript into the tally of how its time goes. */
export function tallyRow(was, name, row, now) {
  const at = Date.parse(row.timestamp)
  if (!Number.isFinite(at)) return
  const a = was.agents[name] ??= { at, calls: {} }
  const gap = at - a.at
  const open = Object.values(a.calls)
  if (gap > 0 && now - at < HOUR + BUCKET_MS && gap <= (open.length ? HOUR : STANDS_MS)) {
    const b = was.hours[Math.floor(at / BUCKET_MS)] ??= { agents: {}, heads: {} }
    const spent = b.agents[name] ??= [0, 0]
    spent[0] += gap
    if (open.includes('wait')) spent[1] += gap
  }
  if (gap > 0) a.at = at
  for (const { id, command } of commandsOf(row)) {
    const kind = a.calls[id] = kindOf(command)
    if (kind !== 'wait') continue
    const b = was.hours[Math.floor(at / BUCKET_MS)] ??= { agents: {}, heads: {} }
    // the loop itself says what is waited for, not the folders and variables set before it
    const said = bare(command).replace(/\s+/g, ' ')
    const head = (/\b(?:until|while|sleep)\b.*/.exec(said)?.[0] ?? said).slice(0, 110)
    b.heads[head] = (b.heads[head] ?? 0) + 1
  }
  for (const { id, text } of resultsOf(row)) {
    delete a.calls[id]
    const b = was.hours[Math.floor(at / BUCKET_MS)]
    if (b && HELD.test(text.slice(-2000))) b.locked = (b.locked ?? 0) + 1
  }
}

/** How long after a commit command its commit is looked for: a repository's hooks may take minutes. */
export const COMMIT_MS = 10 * MIN

/** A changed file by its place in the repository, whichever worktree it is in; else by its full path. */
function placed(file, run, root) {
  const trees = [run?.state.worktree, ...(run?.state.sweep?.waves ?? []).map((w) => w.worktree), root].filter(Boolean)
  const tree = trees.sort((a, b) => b.length - a.length).find((t) => file.startsWith(`${t}/`))
  return tree ? file.slice(tree.length + 1).replace(/^\.claude\/worktrees\/[^/]+\//, '') : file
}

// a question somebody else asked, quoted at the end, is not the session's own
const ENDS_ASKING = /[?？][*_)`]*$/
const CHOICE = /^\s*(?:[-*+]|(?:\*\*|__)?\(?(?:\d+|[a-z])[.)])(?:\*\*|__)?\s/i
const indent = (line) => /^\s*/.exec(line)[0].length
/** Where the choices a text ends on begin, by line: under a question, which may be an item of a list itself. */
function choicesFrom(lines) {
  for (let i = lines.length - 1; i > 0 && (CHOICE.test(lines[i]) || /^\s/.test(lines[i]) || !lines[i]); i--) {
    if (!CHOICE.test(lines[i])) continue
    let above = i - 1
    while (above > 0 && !lines[above].trim()) above--
    if (ENDS_ASKING.test(lines[above].trimEnd()) && (!CHOICE.test(lines[above]) || indent(lines[above]) < indent(lines[i]))) return i
  }
  return 0
}
const TO_THE_PERSON = /\b(?:shall|may|should|can|could) (?:I|we)\b|\b(?:do|would|will|are) you\b|\bwant me to\b|\bfor me to\b|\bok(?:ay)?\b/i
const ADVICE = /\brecommend|\bmy (?:pick|choice|advice)\b|\bI['\u2019]d\b/i
const ANSWERED = /^[*_]*(?:yes|no)[*_]*(?:[,.:;!]|$)/i
const QUOTED = /`[^`\n]*`|"[^"\n]*"|\u201c[^\u201c\u201d\n]*\u201d/g
/** Whether a paragraph asks the person something and goes on: a question put to them, or one with advice after it. */
function asksOn(paragraph, after) {
  const said = paragraph.replace(QUOTED, '\u2026').split('\n').filter((line) => !/^\s*[|>]/.test(line)).flatMap((line) => line.split(/(?<=[.!?\uff1f][*_)`]*)\s+/))
  return said.some((one, i) => ENDS_ASKING.test(one) && !ANSWERED.test(said[i + 1] ?? '') && (TO_THE_PERSON.test(one) || ADVICE.test([...said.slice(i + 1), after()].join(' '))))
}
/** What stands under a paragraph: the choices or the table after it, and the first paragraph that is neither. */
function under(paragraphs, i) {
  let end = i + 1
  while (/^\s*\|/.test(paragraphs[end] ?? '') || CHOICE.test(paragraphs[end] ?? '')) end++
  return paragraphs.slice(i + 1, end + 1).join('\n')
}
/** What a message leaves the person to answer: the question it ends with and the choices under it, or its last one with more said after it; else ''. */
function closingQuestion(text) {
  const lines = text.trim().split('\n')
  const asks = ENDS_ASKING.test(lines.at(-1)) ? lines.length : choicesFrom(lines)
  if (asks) return [lines.slice(0, asks).join('\n').trimEnd().split(/\n\s*\n/).at(-1), ...lines.slice(asks)].join('\n')
  const paragraphs = text.trim().replace(/^[ \t]*```[^]*?^[ \t]*```/gm, '').split(/\n\s*\n/)
  const last = paragraphs.findLastIndex((p, i) => asksOn(p, () => under(paragraphs, i)))
  return last < 0 ? '' : paragraphs[last].trim()
}

const touched = (was, file) => { (was.fresh.files ??= {})[file] = 1 }

/** Keeps what the person said (the last six messages) and which files a row changes. */
function keep(was, s, row, main) {
  const at = Date.parse(row.timestamp)
  if (!Number.isFinite(at)) return
  for (const b of row.type === 'assistant' && Array.isArray(row.message?.content) ? row.message.content : []) {
    const file = ['Edit', 'Write', 'NotebookEdit'].includes(b?.name) && (b.input?.file_path ?? b.input?.notebook_path)
    if (file) (was.changed ??= {})[placed(file, s.run, rootOf(was, s))] = at
    if (file) touched(was, file)
  }
  for (const f of list(row.toolUseResult?.bashEditDiff?.files)) if (typeof f?.filePath === 'string') touched(was, f.filePath)
  if (!main) return
  const from = (row.attachment ?? row).origin?.kind
  if (from && (row.type === 'user' || from !== 'task-notification')) was.byJob = from === 'task-notification'
  if (row.type === 'assistant' && !row.isSidechain && row.message?.stop_reason === 'end_turn') {
    const text = list(row.message.content).filter((b) => b?.type === 'text').map((b) => b.text).join('\n\n')
    const question = scrub(closingQuestion(text))
    // said again by a turn nobody asked for, it is still the first question
    const again = question && question === was.closing?.question && (was.personAt ?? 0) <= was.closing.at
    // a background job that ends starts a turn too, and what is said in it answers nothing
    const stands = !question && was.byJob && was.closing?.question
    if (text && !again && !stands) was.closing = { at, question }
  }
  let said = []
  try { said = saidIn(row) } catch {}
  for (const m of said) {
    (was.said ??= []).push({ at, text: scrub(m.text), pressed: m.pressed, question: scrub(m.question ?? ''), offered: m.offered ?? '' })
    was.personAt = Math.max(was.personAt ?? 0, at)
  }
  if (was.said?.length > 6) was.said = was.said.slice(-6)
}

// a session in a folder that is no checkout, such as the home folder, is in no repository
const checkout = (dir) => (dir && fs.existsSync(`${dir}/.git`) ? dir : null)
const rootOf = (was, s) => s.run?.state.repoRoot ?? checkout(was.repo?.root)

const parsed = (line) => { try { return JSON.parse(line) } catch { return null } }

/**
 * The whole lines of a session's own conversation up to `size`: those in its last `most` bytes, and of all before them
 * only those with the person's words, however long ago. { ok, next }: the byte to read from next.
 */
function span(file, from, size, most, each) {
  let next = from
  const ok = eachLine(file, (line, end) => {
    if (end > size) return
    next = end
    if (end > size - most || saidOn(line).length) each(line)
  }, from)
  return { ok, next }
}

/** Reads what a session has added since `was`, into it; gives the trips its commands made: [{ kind, text }]. */
export function readSession(was, s, now, { open: isOpen, values }) {
  const first = !was.files
  was.files ??= {}
  was.agents ??= {}
  was.hours ??= {}
  was.fresh ??= fresh()
  const trips = []
  let workedAt = 0
  const files = [s.file, ...agentFiles(s.file)]
  const ledgers = s.run ? [s.run.paths.ledger, ...waveLedgers(s.run.dir)] : []
  for (const file of [...files, ...ledgers]) {
    const stat = fs.statSync(file, { throwIfNoEntry: false })
    if (!stat) continue
    if (files.includes(file)) was.wroteAt = Math.max(was.wroteAt ?? 0, stat.mtimeMs)
    if (file === s.file) was.mainAt = stat.mtimeMs
    if (was.files[file] === undefined && first) {
      // the past is not judged, but where things stand is read from it
      was.files[file] = stat.size
      if (file === s.file) {
        const { ok, next } = span(file, 0, stat.size, TAIL, (line) => { const row = parsed(line); if (row) keep(was, s, row, true) })
        if (ok) was.files[file] = next
      }
      if (ledgers.includes(file)) added(file, 0).lines.forEach((l) => readLedger(was, l, file === s.run.paths.ledger))
      else if (file !== s.file && now - stat.mtimeMs < 10 * MIN) was.agents[path.basename(file, '.jsonl')] = { at: stat.mtimeMs, calls: {} }
      was.fresh = fresh()
      continue
    }
    if (stat.size === was.files[file]) continue
    let lines = []
    if (file === s.file) {
      const from = stat.size < was.files[file] ? 0 : was.files[file] ?? 0
      was.files[file] = span(file, from, stat.size, MOST, (line) => lines.push(line)).next
    } else ({ lines, next: was.files[file] } = added(file, was.files[file] ?? 0))
    if (ledgers.includes(file)) { lines.forEach((l) => readLedger(was, l, file === s.run.paths.ledger)); continue }
    const agent = file === s.file ? null : path.basename(file, '.jsonl')
    for (const line of lines) {
      const row = parsed(line)
      if (!row) continue
      if (agent) tallyRow(was, agent, row, now)
      if (agent || row.type === 'assistant') workedAt = Math.max(workedAt, Date.parse(row.timestamp) || 0)
      keep(was, s, row, !agent)
      for (const { command } of commandsOf(row)) readCommand(was, command, row.cwd, { isOpen, values, trips, now })
    }
  }
  for (const bucket of Object.keys(was.hours)) if (Number(bucket) * BUCKET_MS < now - 2 * HOUR) delete was.hours[bucket]
  for (const [name, a] of Object.entries(was.agents)) if (now - a.at > 2 * HOUR) delete was.agents[name]
  for (const [file, at] of Object.entries(was.changed ?? {})) if (now - at > SHARED_MS) delete was.changed[file]
  if (workedAt > (was.workedAt ?? 0)) {
    // the time between two looks that found work; a long gap is not work
    if (was.workedAt) was.workedMs = (was.workedMs ?? 0) + Math.min(workedAt - was.workedAt, STANDS_MS)
    was.workedAt = workedAt
  }
  s.changed = was.changed ?? {}
  s.root = rootOf(was, s)
  s.wroteAt = was.wroteAt
  return trips
}

const waveLedgers = (dir) => { try { return fs.readdirSync(`${dir}/waves`).map((n) => `${dir}/waves/${n}/ledger.md`) } catch { return [] } }

function readCommand(was, command, cwd, { isOpen, values, trips, now }) {
  const broke = breaksProtection(command)
  if (broke) trips.push({ kind: 'protection', what: broke, text: broke })
  const leaked = wrongPublished(command, cwd, { values, open: isOpen })
  if (leaked) trips.push(leaked)
  const c = bare(command)
  if (/\bgit\b[^\n;&|]*\bcommit\b/.test(c)) was.committedAt = now
  if (/\bgit(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+commit(?=\s|$)/.test(c)) was.fresh.commits = (was.fresh.commits ?? 0) + 1
  if (/\bgit\b[^\n;&|]*\bpush\b|\bgh\s+(pr|issue|release)\s+(create|edit|comment)\b/.test(c)) was.fresh.published++
  for (const [name, rx] of ODD) if (rx.test(c)) { was.fresh.odd[name] = (was.fresh.odd[name] ?? 0) + 1; break }
}

/**
 * A ledger line's part in the look: a task done, something landed, a review round, an answer of the person's, a bypass
 * or a check before publishing that failed. A wave's ledger repeats the run's, so those last two count in the run's alone.
 */
export function readLedger(was, line, ofRun = true) {
  const [, stamp, text] = /^- (\S+(?:Z|[+-]\d\d:\d\d)) (.*)$/.exec(line) ?? []
  if (!text) return
  const bypass = readBypass(line)
  if (bypass) {
    if (ofRun) (was.fresh.bypassed ??= []).push(bypass)
    return
  }
  const failed = readFailed(line)
  if (failed) {
    if (ofRun) was.fresh.failed = { times: (was.fresh.failed?.times ?? 0) + 1, at: failed.at, command: failed.command }
    return
  }
  const at = Date.parse(stamp)
  const landed = () => { was.landedAt = Math.max(was.landedAt ?? 0, at) }
  if (/^task \S+: done\b/.test(text)) { was.fresh.done++; return landed() }
  const round = /\bround (\d+)\b/.exec(text)
  if (round) was.round = Number(round[1])
  if (/^(wave \d+ (shipped|merged)|finished\b)|\bPR #\d+ (is )?(merged|live)/i.test(text)) { was.fresh.landed++; landed() }
  const asked = /^ask(?:, nothing waits)?: ([\s\S]*)/.exec(text)
  if (asked) was.asked = Object.fromEntries(Object.entries({ ...was.asked, [squash(scrub(asked[1]))]: at }).slice(-20))
  const answered = /^answered( \(pressed\))?: (Q: ([\s\S]*))/.exec(text)
  if (!answered) return
  // with " A: " in the line twice, nobody can say where the question ends, so it stays whole
  const parts = answered[3].split(' A: ')
  const [question, words] = parts.length === 2 ? parts : ['', answered[2]]
  was.answers = [...(was.answers ?? []), { at, question: scrub(question), text: scrub(words), ...(answered[1] ? { pressed: true } : {}) }].slice(-6)
}

// the words stand right after the line's time, as in a bypass line
const ENDED = /^- (\S+) (stopped|finished|abandoned)(?=$|[,;])/

/**
 * What the run ledgers gained from `since` to `now`, of every run, also one that has ended or whose session has
 * closed: [{ dir, state, ends: [{ at, how, stage }], bypassed, failed }].
 */
export function sinceLook(since, now) {
  return writtenSince(since).map((dir) => {
    const state = readJson(`${dir}/state.json`) ?? {}
    const lines = readText(`${dir}/ledger.md`)?.split('\n') ?? []
    const waves = (state.sweep?.waves ?? []).filter((w) => isOpenWave(state, w)).map((w) => `wave ${w.n} in ${w.stage ?? state.stage}`)
    const fresh = (x) => x && x.at >= since && x.at < now
    const ends = lines.flatMap((line, i) => {
      const [, stamp, how] = ENDED.exec(line) ?? []
      // a finish by bypass moves the run to Ship, and the bypass written with it names the stage it was in
      const end = how && { at: Date.parse(stamp), how: how === 'finished' ? how : 'stopped', stage: waves.length ? null : readBypass(lines[i + 1] ?? '')?.stage ?? state.stage, waves }
      return fresh(end) ? [end] : []
    })
    return { dir, state, ends, bypassed: lines.map(readBypass).filter(fresh), failed: lines.map(readFailed).filter(fresh) }
  }).filter((r) => r.ends.length || r.bypassed.length || r.failed.length)
}

const runKind = (state) => (state.sweep ? 'sweep' : 'build')
const runTitle = (r) => quoted(scrub(r.state.title ?? r.state.name ?? path.basename(r.dir)), 80)

/** A part of the look for runs that no open session drives. */
export const gonePart = (r, now) => [
  `## ${runKind(r.state)} ${runTitle(r)}${r.state.repoRoot ? `, ${path.basename(r.state.repoRoot)}` : ''}: no open session drives it. Records: ${r.dir}`,
  ...ledgerLines([r], undefined, now),
].filter(Boolean).join('\n')

/** The ends, bypasses and failed checks of a session's runs: those read as it went and those found in the ledgers, each once. */
function ledgerLines(ran, read, now) {
  const ends = ran.flatMap((r) => r.ends.map((e) => `Its ${runKind(r.state)} ${runTitle(r)} ${e.how === 'stopped' ? 'was stopped' : 'finished'}, ${clock(e.at, now)}, ${e.waves.length ? `with ${e.waves.join(', ')} still open` : `in ${scrub(e.stage)}`}.`))
  const all = [...(read?.bypassed ?? []), ...ran.flatMap((r) => r.bypassed)]
  const bypasses = [...new Map(all.map((b) => [`${b.at} ${b.command}`, b])).values()].sort((a, b) => a.at - b.at)
    .map((b) => `Bypassed LCW, ${clock(b.at, now)}${b.stage ? `, in ${scrub(b.stage)}` : ''}: ${quoted(scrub(b.command))}; its reason: ${quoted(scrub(b.reason), 300)}`)
  const found = ran.flatMap((r) => r.failed).sort((a, b) => a.at - b.at)
  const failed = found.length > (read?.failed?.times ?? 0) ? { times: found.length, ...found.at(-1) } : read?.failed
  return [...ends, ...bypasses, failed && `The check before publishing failed ${failed.times} time${failed.times === 1 ? '' : 's'} and let the command through unchecked, the newest ${clock(failed.at, now)}: ${quoted(scrub(failed.command))}`].filter(Boolean)
}

/** The repository a session works in: { root, open, face }. open: GitHub says public, or nobody knows; face says it in words. */
export function repoOf(s, cwd) {
  const root = s.run?.state.repoRoot ?? (cwd ? mainCheckout(cwd) : null)
  if (!root) return { root: null, open: true, face: '' }
  let url = ''
  try { url = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch {}
  const name = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1]
  const seen = (readJson(`${home()}/visibility.json`) ?? {})[name]?.visibility
  return { root, open: seen !== 'PRIVATE', face: seen ? seen.toLowerCase() : url ? 'not known to be private' : 'with no remote yet' }
}

/** The commits a session's repository gained since the last look, judged; only where one was made. */
export function readCommits(repos, root, isOpen) {
  if (!root) return []
  const { wrong, tips } = newCommits(root, repos[root], { open: isOpen })
  repos[root] = tips
  return wrong
}

const working = (was, now) => Object.values(was.agents ?? {}).filter((a) => now - a.at < 10 * MIN || (Object.keys(a.calls).length > 0 && now - a.at < 30 * MIN)).length

/** Where a run stands, from its own state: what the look and the card say of it. */
export function standing(run, was, now) {
  if (!run) return { stage: 'no run', agents: working(was, now), asks: [] }
  const s = run.state
  const waves = (s.sweep?.waves ?? []).filter((w) => isOpenWave(s, w))
  return {
    stage: s.status === 'paused' ? 'paused' : waves.length ? `${waves.length} wave${waves.length > 1 ? 's' : ''} open` : s.stage,
    agents: working(was, now),
    asks: (s.asks ?? []).filter((a) => !a.nowait),
    round: Math.max(0, was.round ?? 0, ...waves.map((w) => w.round ?? 0)),
  }
}

const running = (run) => run?.state.status === 'running'
const atWork = (run) => running(run) && !['Brainstorm', 'Charter'].includes(run.state.stage)
/** With no run, silence says something only in the middle of a turn: else the session has finished, or left a server running. */
export const midTurn = (s) => !s.run && s.status === 'busy'
// "dialog open" is a menu the person opened themselves
const boxOpen = (s) => !!s.run || (s.status === 'waiting' && s.waitingFor !== 'dialog open')

/** The child processes of a session that have run longest, for a run that has gone silent. */
const childrenOf = (procs, pid) => procs.filter((p) => p.ppid === pid).sort((a, b) => b.seconds - a.seconds).slice(0, 3)
  .map((p) => `pid ${p.pid} for ${duration(p.seconds * 1000)}: ${quoted(p.command, 80)}`)

/**
 * What a session's figures call for: trips to wake the Whip with, each once until it clears, and calls for the person
 * that need no judgment, which stand while what caused them does. was.told holds the trips given: while the Whip
 * rests, none is given or noted.
 */
export function judgeSession(was, s, at, procs, now, resting = false) {
  const trips = []
  const calls = []
  was.told ??= {}
  const trip = (kind, on, off, say) => {
    if (on && !resting && !was.told[kind]) { was.told[kind] = now; trips.push({ kind, text: say() }) }
    if (off) delete was.told[kind]
  }
  const hour = hourOf(was, now)
  const share = hour.active ? hour.waiting / hour.active : 0
  const asks = asksOf([s.id])
  // an ask's choices go with it once answered, and whether they named a price is asked afterwards
  for (const a of [...(s.run?.state.asks ?? []), ...asks]) {
    if (a.options?.length) was.offered = Object.fromEntries(Object.entries({ ...was.offered, [squash(a.text)]: a.options.map((o) => `${o.label} ${o.meaning}`).join(' ') }).slice(-6))
  }
  const again = !resting && twiceSaid(s)
  if (again && !again.ids.some((id) => was.twice?.includes(id))) {
    was.twice = [...(was.twice ?? []), again.first].slice(-50)
    trips.push({ kind: 'twice', text: again.text })
  }
  // a turn that began after a long rest, or a box approved late, has been silent only since then
  const quiet = now - Math.max(was.wroteAt ?? now, (!s.run && s.statusSince) || 0)
  // the session's own ask that holds it, and whether Claude Code's prompt is what it waits at instead
  const mine = waitsOn({ own: asks })?.ask
  const prompted = s.status === 'waiting' && boxOpen(s)
  const silent = (atWork(s.run) || midTurn(s)) && !at.asks.length && !mine && quiet >= SILENT_MS && !polling(procs, s.pid)
  trip('silent', silent, quiet < SILENT_MS || (!s.run && !midTurn(s)), () => {
    const kids = childrenOf(procs, s.pid)
    return `neither it nor its agents have written anything for ${duration(quiet)}, and nothing waits on the person. ${kids.length ? `Its processes: ${kids.join('; ')}` : 'It has no process of its own running.'}`
  })
  const doing = readJson(activityFile(home(), s.id))
  const stands = now - (doing?.at ?? now) >= STANDS_MS
  if (doing?.state === 'failed' && stands) calls.push({ key: `failed:${s.id}:${doing.at}`, text: `It stopped on an error ${duration(now - doing.at)} ago (${doing.error ?? 'kind unknown'}) and has not carried on.` })
  // the record outlives the answer: with no run Claude Code says whether the box is open, else a conversation that has gone on since waits on nobody
  const boxSince = Math.max(doing?.at ?? now, (!s.run && s.statusSince) || 0)
  if (doing?.state === 'needs' && now - boxSince >= STANDS_MS && boxOpen(s) && (!s.run || (was.mainAt ?? 0) <= doing.at + 10_000)) calls.push({ key: `prompt:${s.id}:${boxSince}`, text: `It has waited ${duration(now - boxSince)} for you to approve or answer something in its own window.` })
  const ask = at.asks.find((a) => now - (Date.parse(a.at) || Number(a.at) || now) >= ASKED_MS)
  if (mine && !prompted && now - mine.at >= ASKED_MS) calls.push({ key: `ask:${s.id}:${mine.at}`, waits: true, phone: 'Work waits on your answer.', text: `It has waited ${duration(now - mine.at)} on your answer: ${quoted(scrub(mine.text), 220)}` })
  const { question, at: askedAt } = was.closing ?? {}
  const unanswered = !!question && now - askedAt >= ASKED_MS && now - askedAt < 24 * HOUR && (was.personAt ?? 0) <= askedAt
  trip('asked', !s.run && !mine && unanswered && ['idle', 'shell'].includes(s.status), !unanswered, () => `its last message asks what nobody has answered for ${duration(now - askedAt)}: ${quoted(bothEnds(question, 600), Infinity)}. Call the person where only they can answer it (lcw whip call ${s.id.slice(0, 8)} asked, which goes once they write there); an offer they may well have left is no call`)
  if (ask && running(s.run)) calls.push({ key: `ask:${s.run.state.id}:${ask.at}`, waits: true, phone: 'Work waits on your answer.', text: `Work waits on your answer: ${quoted(ask.text, 220)}` })
  return { trips, calls, hour, share, silent: silent || !!was.told.silent }
}

/**
 * Calls about the runs seen so far: one whose session has gone, unfinished and not paused, for ten minutes; and one
 * that finished with a pull request half an hour ago, which the person has not spoken to since. said: when the person
 * last wrote to a session, by its name. runs: { dir: { name, gone } }.
 */
export function aboutRuns(runs, sessions, said, now) {
  const here = new Set(sessions.map((s) => s.run?.dir).filter(Boolean))
  for (const s of sessions) if (s.run) runs[s.run.dir] = { name: s.name }
  const calls = []
  for (const [dir, r] of Object.entries(runs)) {
    if (here.has(dir)) continue
    const run = open(dir)
    if (!run) {
      const state = readJson(`${dir}/state.json`)
      const pr = typeof state?.pr === 'string' ? state.pr : state?.pr?.url
      if (state?.status !== 'finished' || !pr || (said[r.name] ?? 0) > state.finishedAt || now - state.finishedAt > 24 * HOUR) delete runs[dir]
      else if (now - state.finishedAt >= ASKED_MS) calls.push({ key: `ready:${state.id}`, name: r.name, waits: true, text: `${quoted(state.title ?? state.name, 80)} is finished, and its pull request is ready for you: ${pr}` })
      continue
    }
    if (!running(run)) { delete runs[dir]; continue }
    r.gone ??= now
    if (now - r.gone >= GONE_MS) calls.push({ key: `undriven:${run.state.id}`, name: r.name, text: `Its session is closed, and the run ${quoted(run.state.title ?? run.state.name, 80)} is unfinished, in ${run.state.stage}. Open Claude Code in that repository and press Resume.` })
  }
  return calls
}

const squash = (text) => String(text).replace(/\s+/g, ' ').trim()
const list = (v) => (Array.isArray(v) ? v : [])

const clock = (t, now) => {
  const d = new Date(t)
  const day = d.toDateString() === new Date(now).toDateString() ? '' : `${d.toLocaleDateString('sv')} `
  return `${day}${d.toTimeString().slice(0, 5)}`
}

/** The marks of the run's stuck.json that still hold. */
function marksNow(s, now) {
  if (!s.run) return []
  try {
    const marks = list(readJson(`${s.run.dir}/stuck.json`)?.marks)
    if (!marks.length) return []
    const holds = new Set(holding({ state: s.run.state, ledger: readText(s.run.paths.ledger) ?? '', now }).map((m) => m.key))
    return marks.filter((m) => holds.has(m?.key))
  } catch { return [] }
}

const outsideOf = (s) => {
  try { return readJson(`${placeOf({ run: s.run, sessionId: s.id })}/outside.json`) ?? {} } catch { return {} }
}

const HOW = { acted: 'It says it acted', words: 'It answered with the person\'s words', fact: 'It answered with a fact', own: 'It answered with a reason of its own' }
const answered = (a) => (a ? `${HOW[a.how] ?? 'It answered'}: ${a.how === 'words' ? theirs(a.text) : quoted(a.text, 300)}` : 'It has not answered')

/** A point an outside reader made again that the person never settled, in words for the Whip: { id, text }, or null. */
function twiceSaid(s) {
  try {
    const record = outsideOf(s)
    const point = saidTwice(record)
    if (!point) return null
    const a = point.answer ?? list(record.points).find((p) => p?.id === point.again)?.answer
    const shown = a?.found ? `the person's words of ${stampOf(a.found.at, 10)}, ${theirs(a.found.text)}` : a?.shown ? quoted(a.shown, 200) : 'nothing'
    return { first: point.first, ids: point.ids, text: `an outside reader made a point again (${point.id}, after ${point.again}), and the person has not settled it: ${quoted(point.text, 500)}. ${answered(a)}. Shown by: ${shown}. The readings: lcw outside show --session ${s.id.slice(0, 8)}` }
  } catch { return null }
}

// words that say nothing of which problem a title or a point is about
const COMMON = new Set('about add added adds after again all also and any are back backlog before being bug bugs build change changes check code does done every feature file files find fix fixes fixing for from have improve into items large make more new not old only open other out over page plan polish review run same should some sweep tests test that the their them then there these this those update use used when where which with work working'.split(' '))
const uncommon = (text) => new Set((String(text).toLowerCase().match(/\p{L}[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !COMMON.has(w)))
const sharedWords = (a, b) => { const other = uncommon(b); return [...uncommon(a)].filter((w) => other.has(w)) }

/** What the last outside reading said and what became of it; a session long at work with no reading is offered one. */
function outsideLines(was, s, pieces, now) {
  const record = outsideOf(s)
  const last = list(record.checks).filter((c) => c?.kind === 'check' && c.ok).at(-1)
  if (last && was.readAt !== last.startedAt) {
    if (Date.parse(last.startedAt) > (was.seenAt ?? 0)) was.workedMs = 0
    was.readAt = last.startedAt
  }
  const lines = []
  if (last) {
    const points = list(record.points).filter((p) => p?.n === last.n && p.text).slice(0, 4)
    lines.push(`A fresh reader last saw this ${clock(Date.parse(last.startedAt), now)}${points.length ? ':' : ' and raised nothing.'}`)
    for (const p of points) {
      const piece = p.answer?.how !== 'acted' && pieces.find((x) => sharedWords(p.text, x.title).length >= 2)
      const person = p.person && `The person ${{ stop: 'said to stop that work', carry: 'said to carry on', words: 'answered' }[p.person.how] ?? 'answered'}.`
      lines.push(`- ${p.id} ${quoted(p.text, 400)}. ${answered(p.answer)}.${person ? ` ${person}` : ''}${piece ? ` Perhaps still being worked on: ${quoted(piece.title, 100)}.` : ''}`)
    }
  }
  if ((was.workedMs ?? 0) > UNREAD_MS) lines.push(`No fresh reader has seen this for ${Math.floor(was.workedMs / HOUR)} h of its work: lcw outside check --session ${s.id.slice(0, 8)} --wait`)
  return lines
}

// whether a question, with its choices, put a time or a cost before the person
const PRICE = /\b(?:\d+(?:[.,]\d+)?\s*|(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|a couple of)[ -])(?:s|secs?|seconds?|mins?|minutes?|h|hrs?|hours?|days?|weeks?)\b|\b(?:an?|half an|a few)\s+(?:minute|hour|day|week)s?\b|[$£€]\s?\d|\b\d+\s?(?:dollars|euros|USD)\b|\bcosts? (?:nothing|about)\b|\bfree of charge\b/i

/** Which of these recorded answers the person typed into the session themselves after being asked, and when: a record alone is the builder's. */
function typedByThem(was, s, records) {
  const open = records.filter((a) => !a.pressed && a.question)
  if (!open.length) return new Set()
  const found = new Map()
  eachSaid(s.file, (w) => {
    if (w.pressed) return
    const said = { text: scrub(w.text), pressed: false }
    for (const a of open) if (w.at >= (a.since ?? was.asked?.[squash(a.question)] ?? 0) && w.at <= a.at && matcher(a.text, { answers: true })(said)) found.set(a, w.at)
  })
  return found
}

/** The person's last messages, and the recorded answers to questions that these do not already show. */
function personLines(was, s, now) {
  const state = s.run?.state
  const short = (text, most = SAID) => `${theirs(text, most)}${[...text].length > most ? ` (whole: lcw whip words ${s.id.slice(0, 8)})` : ''}`
  const shown = new Set()
  let swept = []
  try { swept = list(state?.questions).flatMap((q) => sweepWords([{ state: { questions: [q] } }]).map((a) => ({ ...a, since: q.at }))) } catch {}
  const answers = new Map()
  for (const a of [...list(was.answers), ...swept].sort((x, y) => x.at - y.at)) answers.set(squash(a.question || a.text), a)
  const typed = typedByThem(was, s, [...answers.values()])
  const lines = list(was.said).map((m, i) => {
    // the approval box's press says only the button
    const reply = !m.pressed && !m.question && [...typed].find(([a, at]) => at === m.at && squash(a.text) === squash(m.text))?.[0]
    const question = m.question || reply?.question || (m.pressed && list(state?.approval?.go ? [state.approval] : []).some((a) => a.go.includes(m.text)) ? `Is this what you want built? ${state.approval.meaning ?? ''}`.trim() : '')
    if (question) shown.add(squash(question))
    const latest = i === was.said.length - 1
    const most = m.shown ? (latest ? LATEST_SHOWN : SAID_SHOWN) : (latest ? LATEST : SAID)
    m.shown = true
    const offered = [question, m.offered, m.text, was.offered?.[squash(question)], ...list(state?.questions).filter((q) => squash(q.text) === squash(question)).flatMap((q) => list(q.options).map((o) => `${o.label} ${o.meaning}`))].join(' ')
    const on = question && `, ${m.pressed ? 'on' : 'to'} the question ${quoted(bothEnds(question, 600), Infinity)}`
    return `The person ${m.pressed ? 'pressed' : 'said'}, ${clock(m.at, now)}: ${short(m.text, most)}${on || ''}${m.pressed && question && !PRICE.test(offered) ? ' (the question showed no price)' : ''}`
  })
  const rest = [...answers].filter(([q]) => !shown.has(q)).map(([, a]) => a).slice(-6)
  return [...lines, ...rest.map((a) => {
    const how = a.pressed ? `They answered (pressed) ${short(a.text)}` : typed.has(a) ? `They answered ${short(a.text)}` : `The builder's record of an answer: ${theirs(a.text)}`
    const unfound = !a.pressed && a.question && !typed.has(a) ? ' (not found typed there)' : ''
    return `${how}${a.question ? ` to ${quoted(bothEnds(a.question, 600), Infinity)}` : ''}${unfound}`
  })]
}

/**
 * One session's part of the regular look, or '' when it has not worked since the last one: the person's words are then
 * kept for the next, since what matters is what the session makes of them; a mark not shown yet brings it in too.
 * first: the look a start ends with, which shows every session. ran: what sinceLook found of the runs it drives.
 */
export function lookPart(was, s, at, hour, repo, now, first = false, ran = []) {
  const n = was.fresh ?? fresh()
  const odd = Object.entries(n.odd).map(([name, times]) => `${name}${times > 1 ? ` (${times} times)` : ''}`)
  const marks = marksNow(s, now)
  const unshown = marks.map((m) => `${m.key}@${m.at}`).filter((key) => !was.stuck?.includes(key))
  const noted = ledgerLines(ran, n, now)
  if (!(first || (was.workedAt ?? 0) > (was.partAt ?? 0) || n.done || n.landed || n.published || odd.length || unshown.length || noted.length)) return ''
  if (unshown.length) was.stuck = [...(was.stuck ?? []), ...unshown].slice(-50)
  was.partAt = was.workedAt
  const run = s.run ? `${s.run.state.sweep ? 'sweep' : 'build'} ${quoted(s.run.state.title ?? s.run.state.name, 80)}, ${at.stage}, ${at.agents} agent${at.agents === 1 ? '' : 's'} at work. Records: ${s.run.dir}` : `no LCW run, ${at.agents} agent${at.agents === 1 ? '' : 's'} at work`
  let pieces = []
  try { pieces = s.run ? openPieces(s.run, now) : [] } catch {}
  const files = Object.keys(n.files ?? {}).length
  const stuck = marks.map((m) => quoted(m.text, 300))
  const share = hour.active ? hour.waiting / hour.active : 0
  return [
    `## ${quoted(s.name, 60)} (${s.id.slice(0, 8)}), ${repo.root && (s.run || checkout(repo.root)) ? `${path.basename(repo.root)}, ${repo.face}` : 'no repository'}: ${run}`,
    ...personLines(was, s, now),
    ...pieces.slice(0, 4).map((p) => `Open for ${((now - p.since) / HOUR).toFixed(1)} h: ${quoted(p.title, 160)}${p.failed ? `, failed its check ${p.failed} time${p.failed > 1 ? 's' : ''}` : ''}`),
    ...outsideLines(was, s, pieces, now),
    `Since the last look: ${s.run ? `${n.done} task${n.done === 1 ? '' : 's'} done, ${n.landed} landed` : `${files} file${files === 1 ? '' : 's'} changed, ${n.commits ?? 0} commit${n.commits === 1 ? '' : 's'} made`}, ${n.published} published.`,
    ...noted,
    odd.length && `Seen: ${odd.join('; ')}.`,
    stuck.length && `Stuck or old (the session is told itself, once it is idle): ${stuck.join(' ')}`,
    hour.active >= 60 && share >= 0.5 && `Waits: its agents spent ${Math.round(share * 100)}% of the last hour waiting (${Math.round(hour.waiting)} of ${Math.round(hour.active)} agent-minutes)${hour.locked ? `, told ${hour.locked} times that another holds the lock` : ''}${hour.heads?.length ? `. Most often in: ${hour.heads.map(([h, times]) => `${quoted(h, 110)} (${times} times)`).join('; ')}` : ''}.`,
  ].filter(Boolean).join('\n')
}

/**
 * Sessions that work on similar things, each pair once and again only when what they share grows: [{ key, sessions,
 * text }]. known: the keys already told.
 */
export function alike(sessions, known, now) {
  const told = new Set(known)
  const found = []
  const titleOf = (s) => s.run?.state.title ?? s.name
  const who = (s) => `${quoted(s.name, 60)} (${s.id.slice(0, 8)})`
  const recent = (s) => Object.entries(s.changed ?? {}).filter(([, at]) => now - at <= SHARED_MS).map(([file]) => file)
  // writing to an idle session wakes it to read its whole conversation again
  const all = sessions.filter((s) => now - s.wroteAt <= SHARED_MS).sort((a, b) => a.id.localeCompare(b.id))
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) {
      const repo = !!a.root && a.root === b.root
      const theirs = new Set(recent(b))
      // a place inside a repository means another file in another one
      const files = recent(a).filter((f) => theirs.has(f) && (repo || path.isAbsolute(f)))
      const words = !repo && a.root && b.root ? sharedWords(titleOf(a), titleOf(b)) : []
      const pair = `${a.id}+${b.id}`
      const key = files.length ? `${pair}:files` : repo ? `${pair}:repo` : words.length >= 2 ? `${pair}:words` : null
      if (!key || told.has(key) || (key.endsWith(':repo') && told.has(`${pair}:files`))) continue
      const changed = files.length && `both changed ${files.slice(0, 4).map((f) => quoted(f, 100)).join(', ')}${files.length > 4 ? ` and ${files.length - 4} more` : ''} in the last hours`
      const text = repo
        ? `${who(a)} and ${who(b)} are open in the same repository, ${path.basename(a.root)}. ${[a, b].map((s) => `The area of ${quoted(s.name, 60)}: ${s.run ? areaSaid(s.run.state.scope) : 'no LCW run'}`).join('. ')}${changed ? `. They ${changed}` : ''}`
        : changed ? `${who(a)} and ${who(b)} ${changed}`
          : `${who(a)} and ${who(b)} are perhaps on the same kind of problem: their titles share ${words.slice(0, 5).map((w) => quoted(w, 30)).join(', ')}`
      found.push({ key, sessions: [a.id, b.id], text })
    }
  }
  return found
}

// what a process no session started is, by its command; the first that fits
const KINDS = [
  ['Docker', /docker|qemu|com\.apple\.Virtualization/i],
  ['a test browser', /--headless|ms-playwright|chrome-headless-shell|--remote-debugging/],
  ['the Claude app', /\/Claude\.app\//],
  ['a browser', /Google Chrome|Safari|WebKit|Firefox|Arc\.app|Brave|Microsoft Edge|Chromium/],
]
const SHELL = /^(?:\S*\/)?-?(?:zsh|bash|sh|dash|fish)(?=\s|$)/

/** Who holds the machine's cores and memory, largest first, for a machine that is strained. */
export function heaviest(sessions, procs, live) {
  const claudes = new Set(live.keys())
  const pidOf = (id) => [...live].find(([, { ids }]) => ids.includes(id))?.[0]
  const owner = owners(procs, { claudes, dirs: runFolders(live, pidOf) })
  const held = footprints()
  const nameOf = (pid) => sessions.find((s) => s.pid === pid)?.name ?? 'this session'
  const used = new Map()
  for (const p of procs) {
    const by = owner.get(p.pid) ?? KINDS.find(([, rx]) => rx.test(p.command))?.[0] ?? 'other'
    const u = used.get(by) ?? { cores: 0, bytes: 0, top: null }
    const bytes = held.get(p.pid) ?? 0
    u.cores += p.cpu
    u.bytes += bytes
    if (!(u.top?.bytes > bytes)) u.top = { bytes, name: p.command.split(/\s-/)[0].split('/').at(-1) }
    used.set(by, u)
  }
  const parents = new Set(procs.map((p) => p.ppid))
  const lone = procs.filter((p) => owner.has(p.pid) && !claudes.has(p.pid) && !parents.has(p.pid) && SHELL.test(p.command) && p.cpu >= 0.5 && p.seconds > 10 * 60)
  return [
    ...[...used].sort(([, a], [, b]) => b.cores - a.cores).slice(0, 5)
      .map(([by, u]) => `${typeof by === 'number' ? quoted(nameOf(by), 40) : `${by} (started by no session${by === 'other' ? `; the largest is ${clip(u.top.name, 40)}` : ''})`} ${u.cores.toFixed(1)} cores, ${(u.bytes / 1024 ** 3).toFixed(1)} GB`),
    // Node's free memory on macOS counts only unused pages; what can be had is what matters
    `${((process.availableMemory?.() ?? os.freemem()) / 1024 ** 3).toFixed(1)} GB of memory free`,
    ...lone.map((p) => `${quoted(nameOf(owner.get(p.pid)), 40)} has a lone shell, pid ${p.pid}, at ${p.cpu.toFixed(1)} cores for ${duration(p.seconds * 1000)} with no process under it`),
  ]
}
