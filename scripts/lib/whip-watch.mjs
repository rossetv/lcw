// What the Whip's look reads: the other sessions of this machine, only what each has added since the last look, and
// what of it is worth waking Claude for. No model is called here.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { activityFile } from '../../lib/key.mjs'
import { isOpenWave } from '../../lib/banner.mjs'
import { duration } from '../../lib/format.mjs'
import { newCommits, wrongPublished } from './leaks.mjs'
import { open } from './runs.mjs'
import { sessionRecord } from './session-record.mjs'
import { claudeStarts, liveSessions, owners, processes, runFolders } from './share.mjs'
import { home, mainCheckout, readJson } from './store.mjs'
import { added, bare, claudeSaid, commandsOf, personSaid, resultsOf, waits } from './transcript.mjs'

const MIN = 60_000
const HOUR = 60 * MIN
export const SILENT_MS = 45 * MIN
const GONE_MS = 10 * MIN
const STANDS_MS = 15 * MIN // a failed session, or one at a permission prompt
const ASKED_MS = 30 * MIN
const BUCKET_MS = 10 * MIN

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`

/** Another session's words, on one line, quoted and cut so that they cannot read as LCW's own or as an instruction's end. */
export const quoted = (text, most = 200) => {
  const all = [...String(text).replace(/[\s\p{Cc}]+/gu, ' ').replaceAll('"', "'").trim()]
  return `"${all.length > most ? `${all.slice(0, most - 1).join('')}…` : all.join('')}"`
}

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
  const listed = Date.now()
  let procs = []
  // nobody waits for the look, and the list comes slowest when the machine is overloaded: when the look matters most
  try { procs = processes(Date.now() + 20_000) } catch { return null }
  const live = liveSessions(claudeStarts(procs, listed))
  const sessions = []
  for (const [pid, { ids, runDirs }] of live) {
    const record = sessionRecord(pid)
    if (ids.includes(me) || record.id === me) continue
    const found = transcriptOf(record.id && !ids.includes(record.id) ? [record.id, ...ids] : ids)
    if (!found) continue
    const run = [...runDirs].map((dir) => open(dir)).find((r) => r && ids.includes(r.state.driver)) ?? null
    sessions.push({ id: found.id, pid, name: record.name || path.basename(run?.state.repoRoot ?? '') || found.id.slice(0, 8), file: found.file, run })
  }
  return { sessions, procs, live }
}

const agentFiles = (file) => {
  const dir = file.replace(/\.jsonl$/, '/subagents')
  try { return fs.readdirSync(dir, { recursive: true }).filter((n) => n.endsWith('.jsonl')).map((n) => `${dir}/${n}`) } catch { return [] }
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

const fresh = () => ({ person: [], told: '', decided: [], landed: 0, done: 0, published: 0, odd: {} })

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

/** Reads what a session has added since `was`, into it; gives the trips its commands made: [{ kind, text }]. */
export function readSession(was, s, now, { open: isOpen, values }) {
  const first = !was.files
  was.files ??= {}
  was.agents ??= {}
  was.hours ??= {}
  was.fresh ??= fresh()
  const trips = []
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
      if (ledgers.includes(file)) added(file, 0).lines.forEach((l) => readLedger(was, l))
      else if (file !== s.file && now - stat.mtimeMs < 10 * MIN) was.agents[path.basename(file, '.jsonl')] = { at: stat.mtimeMs, calls: {} }
      was.fresh = fresh()
      continue
    }
    if (stat.size === was.files[file]) continue
    const { lines, next } = added(file, was.files[file] ?? 0)
    was.files[file] = next
    if (ledgers.includes(file)) { lines.forEach((l) => readLedger(was, l)); continue }
    const agent = file === s.file ? null : path.basename(file, '.jsonl')
    for (const line of lines) {
      let row
      try { row = JSON.parse(line) } catch { continue }
      if (agent) tallyRow(was, agent, row, now)
      else {
        for (const text of personSaid(row)) { was.fresh.person.push({ at: Date.parse(row.timestamp), text: text.slice(0, 400) }); was.personAt = Math.max(was.personAt ?? 0, Date.parse(row.timestamp) || 0) }
        was.fresh.told = claudeSaid(row).at(-1)?.slice(0, 600) ?? was.fresh.told
      }
      for (const { command } of commandsOf(row)) readCommand(was, command, row.cwd, { isOpen, values, trips, now })
    }
  }
  for (const bucket of Object.keys(was.hours)) if (Number(bucket) * BUCKET_MS < now - 2 * HOUR) delete was.hours[bucket]
  for (const [name, a] of Object.entries(was.agents)) if (now - a.at > 2 * HOUR) delete was.agents[name]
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
  if (/\bgit\b[^\n;&|]*\bpush\b|\bgh\s+(pr|issue|release)\s+(create|edit|comment)\b/.test(c)) was.fresh.published++
  for (const [name, rx] of ODD) if (rx.test(c)) { was.fresh.odd[name] = (was.fresh.odd[name] ?? 0) + 1; break }
}

/** A ledger line's part in the look: a task done, something landed, or a decision worth reading. */
export function readLedger(was, line) {
  const [, stamp, text] = /^- (\S+Z) (.*)$/.exec(line) ?? []
  if (!text) return
  const at = Date.parse(stamp)
  const landed = () => { was.landedAt = Math.max(was.landedAt ?? 0, at) }
  if (/^task \S+: done\b/.test(text)) { was.fresh.done++; return landed() }
  const round = /\bround (\d+)\b/.exec(text)
  if (round) was.round = Number(round[1])
  if (/^(wave \d+ (shipped|merged)|finished\b)|\bPR #\d+ (is )?(merged|live)/i.test(text)) { was.fresh.landed++; landed() }
  if (/^(check:|BYPASS|asked|ask \d|answer|parked|paused|resumed|stopped|finished|another session)/i.test(text)) was.fresh.decided.push(text.slice(0, 300))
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
  if (!run) return { stage: 'no run', agents: working(was, now), todo: 0, held: [], asks: [] }
  const s = run.state
  const waves = (s.sweep?.waves ?? []).filter((w) => isOpenWave(s, w))
  const queued = (s.sweep?.waves ?? []).filter((w) => w.status === 'queued')
  const tasks = [...(s.tasks ?? []), ...waves.flatMap((w) => w.tasks ?? [])]
  return {
    stage: s.status === 'paused' ? 'paused' : waves.length ? `${waves.length} wave${waves.length > 1 ? 's' : ''} open` : s.stage,
    agents: working(was, now), todo: tasks.filter((t) => t.status === 'todo').length + queued.length,
    held: queued.filter((w) => w.waits).map((w) => ({ n: w.n, why: w.waits })),
    asks: (s.asks ?? []).filter((a) => !a.nowait),
    round: Math.max(0, was.round ?? 0, ...waves.map((w) => w.round ?? 0)),
  }
}

const running = (run) => run?.state.status === 'running'
const atWork = (run) => running(run) && !['Brainstorm', 'Charter'].includes(run.state.stage)

/** The child processes of a session that have run longest, for a run that has gone silent. */
const childrenOf = (procs, pid) => procs.filter((p) => p.ppid === pid).sort((a, b) => b.seconds - a.seconds).slice(0, 3)
  .map((p) => `pid ${p.pid} for ${duration(p.seconds * 1000)}: ${quoted(p.command, 80)}`)

/**
 * What a session's figures call for: trips to wake the Whip with, each once until it clears, and calls for the person
 * that need no judgment, which stand while what caused them does. was.told holds the trips given.
 */
export function judgeSession(was, s, at, procs, now) {
  const trips = []
  const calls = []
  was.told ??= {}
  const trip = (kind, on, off, say) => {
    if (on && !was.told[kind]) { was.told[kind] = now; trips.push({ kind, text: say() }) }
    if (off) delete was.told[kind]
  }
  const hour = hourOf(was, now)
  const share = hour.active ? hour.waiting / hour.active : 0
  const quiet = now - (was.wroteAt ?? now)
  const silent = atWork(s.run) && !at.asks.length && quiet >= SILENT_MS && !polling(procs, s.pid)
  trip('silent', silent, quiet < SILENT_MS, () => {
    const kids = childrenOf(procs, s.pid)
    return `neither it nor its agents have written anything for ${duration(quiet)}, and nothing waits on the person. ${kids.length ? `Its processes: ${kids.join('; ')}` : 'It has no process of its own running.'}`
  })
  const doing = readJson(activityFile(home(), s.id))
  const stands = now - (doing?.at ?? now) >= STANDS_MS
  if (doing?.state === 'failed' && stands) calls.push({ key: `failed:${s.id}:${doing.at}`, text: `It stopped on an error ${duration(now - doing.at)} ago (${doing.error ?? 'kind unknown'}) and has not carried on.` })
  // the record outlives the answer, but a conversation that has gone on since is waiting on nobody
  if (doing?.state === 'needs' && stands && s.run && (was.mainAt ?? 0) <= doing.at + 10_000) calls.push({ key: `prompt:${s.id}:${doing.at}`, text: `It has waited ${duration(now - doing.at)} for you to approve something in its own window.` })
  const ask = at.asks.find((a) => now - (Date.parse(a.at) || Number(a.at) || now) >= ASKED_MS)
  if (ask && running(s.run)) calls.push({ key: `ask:${s.run.state.id}:${ask.at}`, waits: true, phone: 'Work waits on your answer.', text: `Work waits on your answer: ${quoted(ask.text, 220)}` })
  return { trips, calls, hour, share }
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

/** The flags that stand on a session at a look, each new once: the poor reasons and loops no single figure proves. */
export function flagsOf(was, s, at, hour, now) {
  const flags = {}
  const share = hour.active ? hour.waiting / hour.active : 0
  // not an alarm: an agent also waits like this for a long build of its own
  if (hour.agents >= 3 && hour.active >= 60 && share >= 0.5) {
    flags[`${hour.locked ? 'queue' : 'builds'}-${Math.floor(now / (4 * HOUR))}`] = `its agents spent ${Math.round(share * 100)}% of the last hour waiting (${Math.round(hour.waiting)} of ${Math.round(hour.active)} agent-minutes), ${hour.locked ? `and were told ${hour.locked} times that another holds the lock` : 'with no word of a lock, so perhaps each for a build of its own'}. Most often in: ${hour.heads.map(([h, n]) => `${quoted(h, 110)} (${n} times)`).join('; ')}`
  }
  if (atWork(s.run)) {
    const landed = Math.max(was.landedAt ?? 0, was.seenAt ?? now)
    if (at.agents && now - landed > HOUR && s.run.state.stage !== 'Plan') flags.landing = `nothing finished for ${duration(now - landed)}, with ${at.agents} agent${at.agents > 1 ? 's' : ''} at work`
    if (at.agents <= 1 && at.todo) flags.thin = `${at.agents ? 'one agent' : 'no agent'} at work while ${at.todo} task${at.todo > 1 ? 's or waves wait' : ' or wave waits'}`
    if (at.round >= 4) flags[`round-${at.round}`] = `review round ${at.round}`
    for (const w of at.held) flags[`held-${w.n}-${w.why}`] = `wave ${w.n} waits: ${quoted(w.why, 200)}`
  }
  was.flagged ??= {}
  // long builds alone make no look due; they are said when there is something else to say
  const news = Object.keys(flags).some((k) => !was.flagged[k] && !k.startsWith('builds-'))
  was.flagged = Object.fromEntries(Object.keys(flags).map((k) => [k, was.flagged[k] ?? now]))
  return { lines: Object.values(flags), news }
}

/**
 * One session's part of the regular look, or '' when it did nothing to judge: the person's words alone are kept for the
 * next one, since what matters is what the session makes of them.
 */
export function lookPart(was, s, at, hour, repo, now) {
  const n = was.fresh ?? fresh()
  const { lines: flags, news } = flagsOf(was, s, at, hour, now)
  const odd = Object.entries(n.odd).map(([name, times]) => `${name}${times > 1 ? ` (${times} times)` : ''}`)
  if (!(n.decided.length || n.landed || odd.length || news || (n.published && repo.open))) return ''
  const clock = (t) => new Date(t).toTimeString().slice(0, 5)
  const run = s.run ? `${s.run.state.sweep ? 'sweep' : 'build'} ${quoted(s.run.state.title ?? s.run.state.name, 80)}, ${at.stage}, ${at.agents} agent${at.agents === 1 ? '' : 's'} at work. Records: ${s.run.dir}` : 'no LCW run'
  const lines = [
    `## ${quoted(s.name, 60)} (${s.id.slice(0, 8)}), ${repo.root ? `${path.basename(repo.root)}, ${repo.face}` : 'no repository'}: ${run}`,
    ...n.person.slice(-6).map((p) => `The person said, ${clock(p.at)}: ${quoted(p.text, 260)}`),
    n.told && `It last said: ${quoted(n.told, 300)}`,
    s.run?.state.health && `Its card says: ${quoted(s.run.state.health, 160)}`,
    ...n.decided.slice(-6).map((d) => `Its ledger: ${quoted(d, 220)}`),
    `Since the last look: ${n.done} task${n.done === 1 ? '' : 's'} done, ${n.landed} landed, ${n.published} published.`,
    odd.length && `Seen: ${odd.join('; ')}.`,
    flags.length && `Worth a thought: ${flags.join('. ')}.`,
  ]
  return lines.filter(Boolean).join('\n').slice(0, 2600)
}

/** Who holds the machine's cores and memory, largest first, for a machine that is strained. */
export function heaviest(sessions, procs, live) {
  const claudes = new Set(live.keys())
  const pidOf = (id) => [...live].find(([, { ids }]) => ids.includes(id))?.[0]
  const owner = owners(procs, { claudes, dirs: runFolders(live, pidOf) })
  const rss = new Map()
  try {
    for (const line of execFileSync('ps', ['-axo', 'pid=,rss='], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n')) {
      const [pid, kb] = line.trim().split(/\s+/).map(Number)
      if (pid) rss.set(pid, kb)
    }
  } catch {}
  const used = new Map()
  for (const p of procs) {
    const u = used.get(owner.get(p.pid)) ?? { cores: 0, kb: 0 }
    u.cores += p.cpu
    u.kb += rss.get(p.pid) ?? 0
    used.set(owner.get(p.pid), u)
  }
  return [...used].map(([pid, u]) => ({ ...u, name: sessions.find((s) => s.pid === pid)?.name ?? (pid === undefined ? 'no session' : 'this session') }))
    .sort((a, b) => b.cores - a.cores).slice(0, 5).map((u) => `${quoted(u.name, 40)} ${u.cores.toFixed(1)} cores, ${(u.kb / 1024 ** 2).toFixed(1)} GB`)
}
