// Who is using the cores while the machine is busy, and what to tell one session about its share of them.
import fs from 'node:fs'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { isClaude } from '../../lib/claude.mjs'
import { idName } from '../../lib/key.mjs'
import { testRuns } from './busy.mjs'
import { open } from './runs.mjs'
import { sessionRecord } from './session-record.mjs'
import { home, readJson, writeAtomic } from './store.mjs'

const AT_WORK = 0.5 // cores
const LOOKED_UP = 0.05 // cores: a pool of test workers on a loaded machine gets little each
const LOG_MAX = 256 * 1024
const COMMANDS_MS = 3000 // for all of a note's commands together: an agent launch waits for them
const busy = (load, cores) => cores > 0 && load > cores * 1.5

/** The processes in `ps -axo pid=,ppid=,pcpu=,etime=,command=` output: cpu in cores, seconds since each started. */
export function parsePs(text) {
  const procs = []
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+([\d:-]+)\s+(.*)$/)
    if (!m) continue
    const [clock, days = 0] = m[4].split('-').reverse() // [[days-]hours:]minutes:seconds
    const seconds = days * 86400 + clock.split(':').reduce((sum, n) => sum * 60 + Number(n), 0)
    procs.push({ pid: Number(m[1]), ppid: Number(m[2]), cpu: Number(m[3]) / 100, seconds, command: m[5] })
  }
  return procs
}

// a headless browser's helpers carry no flag of their own, so what is above them says it too
const headless = (p, byPid, seen = new Set()) => !!p && !seen.has(p.pid) &&
  (/\s--headless(?![\w-])/.test(p.command) || headless(byPid.get(p.ppid), byPid, seen.add(p.pid)))

// an app the person has open keeps running by itself, so only the process tree gives it to a session; the
// developer tools' programs and a headless browser are run by commands, not opened
const isApp = (p, byPid) => p.command.startsWith('/Applications/') && !p.command.includes('/Contents/Developer/') && !headless(p, byPid)

const names = (command, dir) => {
  for (let i = command.indexOf(dir); i >= 0; i = command.indexOf(dir, i + 1)) {
    if (/^$|^[/\s'":]/.test(command.charAt(i + dir.length))) return true
  }
  return false
}

/**
 * pid -> the Claude Code process its work belongs to. In order: the nearest one above it in the process tree; a run
 * folder named in its command line, or in one above it; a mark (pid -> owner) on it or above it. Others are left out.
 * An app is not placed by a folder it names.
 */
export function owners(procs, { claudes, dirs = [], marks = new Map() }) {
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const longest = [...dirs].sort((a, b) => b.dir.length - a.dir.length)
  const found = new Map()
  const rules = [
    (p) => (claudes.has(p.pid) ? p.pid : undefined),
    (p) => (isApp(p, byPid) ? undefined : longest.find((d) => names(p.command, d.dir))?.pid),
    (p) => marks.get(p.pid),
  ]
  for (const rule of rules) {
    for (const proc of procs) {
      if (found.has(proc.pid)) continue
      const seen = new Set()
      for (let p = proc; p && !seen.has(p.pid); p = byPid.get(p.ppid)) {
        seen.add(p.pid)
        const owner = found.get(p.pid) ?? rule(p)
        if (owner !== undefined) { found.set(proc.pid, owner); break }
      }
    }
  }
  return found
}

/** The session id in a process's command line with its environment; nothing else of it is kept. */
export const envSession = (text) => [...text.matchAll(/(?:^|[\s\0])CLAUDE_CODE_SESSION_ID=([\w-]+)/g)].pop()?.[1] ?? null

/** utime + stime from /proc/<pid>/stat; the program name before them may hold anything. */
export function statTicks(text) {
  const fields = text.slice(text.lastIndexOf(')') + 2).split(' ')
  return Number(fields[11]) + Number(fields[12])
}

/**
 * The note for the session whose Claude Code is `me`. used: Claude Code pid -> cores; none: cores no session uses;
 * left: pids of test runs an ended agent of this session left behind; busyLeft: its other busy left-behind processes;
 * partial: some processes could not be looked up, so use is only undercounted.
 */
export function noteText({ load, cores, used, none, me, left, busyLeft, partial }) {
  if (!busy(load, cores)) return ''
  const working = [...used].filter(([, n]) => n >= AT_WORK)
  const share = Math.max(2, cores / Math.max(1, working.length))
  // a whole core above it, so the rounded figures never call a session over when they look level
  const over = working.length > 1 ? working.filter(([, n]) => n - share >= 1).map(([pid]) => pid) : []
  if (over.length ? !over.includes(me) : partial) return ''
  const head = `machine busy: load ${Math.round(load)} on ${cores} cores`
  const why = 'while it lasts: tests that fight for cores all slow down and time out.'
  const runaway = ' A runaway process can hold the cores for ever, so waiting without end is no answer.'
  const orphans = (left.length ? ` Left behind by an ended agent of yours: pid ${left.join(', ')}. End it by that pid.` : '') +
    (busyLeft.length ? ` Possibly left running by you: pid ${busyLeft.join(', ')}. End it only if you started it for this work and nothing else uses it.` : '')
  if (!over.length) return `${head}, and no session is over a fair share. Recommended: hold agents that test or drive a browser ${why}${runaway}${orphans}`
  const list = [
    `yours ${Math.round(used.get(me))}`,
    ...working.filter(([pid]) => pid !== me).sort((a, b) => b[1] - a[1]).map(([, n]) => `another session ${Math.round(n)}`),
    `no session's ${Math.round(none)}`,
  ].join(', ')
  return `${head}. Cores in use: ${list}. A fair share between ${working.length} sessions is about ${Math.round(share)}, and yours is over it. Recommended: hold your agents that test or drive a browser ${why} A single named test, and agents that only read or write, carry on.${runaway}${orphans}`
}

/** A log longer than max characters cut to the whole lines of its newer half; null when it is short enough. */
export function trimmed(text, max) {
  if (text.length <= max) return null
  const tail = text.slice(-Math.floor(max / 2) - 1)
  return tail.slice(tail.indexOf('\n') + 1)
}

// UTF-8, or ps and lsof escape accents and no run folder matches; a point for decimals either way
const LOCALE = process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8'

// Past the time limit a command throws. One that fails for a pid that has ended still prints the others, which
// is worth having except from the listing of processes, where a part would read as the whole.
const read = (program, args, until = Date.now() + COMMANDS_MS, partial = true, env = { LC_ALL: LOCALE }) => {
  try {
    return execFileSync(program, args, { encoding: 'utf8', timeout: Math.max(1, until - Date.now()), killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ...env } })
  } catch (e) {
    if (!partial || e.status === null || e.code) throw e // it never ran, was killed or ran out of time
    return String(e.stdout || '')
  }
}

const file = (path) => { try { return fs.readFileSync(path, 'utf8') } catch { return '' } }

/** pid -> cores, from two readings of each /proc/<pid>/stat; a process missing from either reading used none. */
export function coresBetween(before, after, seconds) {
  return new Map([...before].map(([pid, first]) => {
    const last = after.get(pid)
    return [pid, first && last ? Math.max(0, statTicks(last) - statTicks(first)) / 100 / seconds : 0]
  }))
}

export const processes = (until) => parsePs(read('ps', ['-axww', '-o', 'pid=,ppid=,pcpu=,etime=,command='], until, false))

// Linux's ps averages a process over its whole life, so take two readings of its cpu time
function sample(procs) {
  const readings = () => new Map(procs.map((p) => [p.pid, file(`/proc/${p.pid}/stat`)]))
  const before = readings()
  const from = Date.now()
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300)
  const cores = coresBetween(before, readings(), (Date.now() - from) / 1000)
  for (const p of procs) p.cpu = cores.get(p.pid)
}

/**
 * pid -> the session id in its environment, null when it names none, from `ps -Eww -o pid=,command=` output.
 * A line holding no more than the process's command shows no environment, so given commands it is left out.
 */
export function psEnvironments(text, commands) {
  const found = new Map()
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/)
    if (m && commands?.get(Number(m[1]))?.trimEnd() !== m[2].trimEnd()) found.set(Number(m[1]), envSession(m[2]))
  }
  return found
}

/** pid -> its working folder, from `lsof -d cwd -Fn` output. */
export function lsofFolders(text) {
  const found = new Map()
  let pid
  for (const line of text.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1))
    else if (line[0] === 'n') found.set(pid, line.slice(1))
  }
  return found
}

/** pid -> the session id in its environment; with commands (pid -> command line), one that cannot be read is left out. */
function environments(pids, until, commands) {
  if (process.platform !== 'linux') return psEnvironments(read('ps', ['-Eww', '-o', 'pid=,command=', '-p', pids.join(',')], until), commands)
  return new Map(pids.map((pid) => [pid, file(`/proc/${pid}/environ`)]).filter(([, text]) => text).map(([pid, text]) => [pid, envSession(text)]))
}

/** pid -> its working folder. */
export function folders(pids, until) {
  if (process.platform !== 'linux') return lsofFolders(read('lsof', ['-a', '-w', '-n', '-P', '-d', 'cwd', '-Fn', '-p', pids.join(',')], until))
  const found = new Map()
  for (const pid of pids) try { found.set(pid, fs.readlinkSync(`/proc/${pid}/cwd`)) } catch {}
  return found
}

/**
 * pid -> Claude Code pid for processes the tree and command lines did not place: by the session id in the
 * environment, else by a working folder inside a run's. claudeOf gives a session id's Claude Code pid.
 */
export function marksOf(pids, { environments, folders, claudeOf, claudes, dirs }) {
  const marks = new Map()
  for (const [pid, id] of environments(pids)) {
    const claudePid = id && claudeOf(id)
    if (claudes.has(claudePid)) marks.set(pid, claudePid)
  }
  const rest = pids.filter((pid) => !marks.has(pid))
  if (rest.length && dirs.length) {
    for (const [pid, cwd] of folders(rest)) {
      const dir = dirs.filter((d) => cwd === d.dir || cwd.startsWith(`${d.dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0]
      if (dir) marks.set(pid, dir.pid)
    }
  }
  return marks
}

/** <boot id>:<start time in ticks>, from /proc; null when either is missing. */
export function procStamp(bootId, stat) {
  const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] // field 22; the name before ')' may hold spaces
  return bootId.trim() && /^\d+$/.test(start) ? `${bootId.trim()}:${start}` : null
}

/** pid -> start time as written, from `ps -o pid=,lstart=` output in the C locale. */
export const psStamps = (text) => new Map(
  [...text.matchAll(/^\s*(\d+)\s+(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s*$/gm)].map((m) => [Number(m[1]), m[2]]))

/**
 * pid -> a stamp of when the process started that stays the same while it lives, sleep and clock changes included;
 * one it cannot be had for is left out.
 */
function processStamps(pids, until) {
  if (process.platform === 'linux') {
    const boot = file('/proc/sys/kernel/random/boot_id')
    return new Map(pids.map((pid) => [pid, procStamp(boot, file(`/proc/${pid}/stat`))]).filter(([, stamp]) => stamp))
  }
  if (process.platform !== 'darwin' || !pids.length) return new Map()
  try { return psStamps(read('ps', ['-o', 'pid=,lstart=', '-p', pids.join(',')], until, true, { LC_ALL: 'C', TZ: 'UTC0' })) } catch { return new Map() }
}

export const processStamp = (pid) => processStamps([pid]).get(pid) ?? null

/** pid -> its stamp (null when it cannot be had), for each running Claude Code. */
export function claudeStarts(procs, { until } = {}) {
  const pids = procs.filter((p) => isClaude(p.command)).map((p) => p.pid)
  const stamps = processStamps(pids, until)
  return new Map(pids.map((pid) => [pid, stamps.get(pid) ?? null]))
}

/** When the process with this stamp started, or, where the stamp holds no time, when the computer did. */
const startedAt = (stamp) => (/^\w{3} \w{3} [ \d]\d /.test(stamp ?? '') ? Date.parse(`${stamp} UTC`) : Date.now() - os.uptime() * 1000)

/**
 * LCW's record of a session, when the process it names is a running Claude Code; null when there is none. A record
 * with another stamp than that process's is of an earlier one that had the same pid, and so is one with no stamp whose
 * file was last written before that process started. A record with a stamp is never judged by its file's time.
 */
export function currentRecord(path, started) {
  const row = readJson(path)
  if (!started.has(row?.claudePid)) return null
  const stamp = started.get(row.claudePid)
  if (row.claudeStart) return stamp && row.claudeStart !== stamp ? null : row
  // a session writes its file soon after it starts; the minute is for a clock set back between the two
  return fs.statSync(path, { throwIfNoEntry: false })?.mtimeMs < startedAt(stamp) - 60_000 ? null : row
}

/**
 * The live sessions LCW has on record: Claude Code pid -> its session ids and the runs they are bound to.
 * started: as claudeStarts gives it.
 */
export function liveSessions(started) {
  const live = new Map()
  let entries = []
  try { entries = fs.readdirSync(`${home()}/sessions`) } catch {}
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    const row = currentRecord(`${home()}/sessions/${entry}`, started)
    if (!row) continue
    const session = live.get(row.claudePid) ?? { ids: [], runDirs: new Set() }
    session.ids.push(entry.slice(0, -'.json'.length))
    if (row.runDir) session.runDirs.add(row.runDir)
    live.set(row.claudePid, session)
  }
  return live
}

/** The folders of the live sessions' unfinished runs; a run another live session drives is that one's. */
export function runFolders(live, pidOf) {
  const dirs = []
  for (const [pid, { runDirs }] of live) {
    for (const runDir of runDirs) {
      const run = open(runDir)
      if (!run) continue
      const driver = pidOf(run.state.driver ?? '')
      if (driver !== undefined && driver !== pid) continue
      const own = [run.dir, run.state.worktree, run.state.sweep?.latest, ...(run.state.sweep?.waves ?? []).map((w) => w.worktree)]
      for (const dir of own) if (dir) dirs.push({ dir, pid })
    }
  }
  return dirs
}

function writeLog(line) {
  const path = `${home()}/load.log`
  fs.mkdirSync(home(), { recursive: true })
  fs.appendFileSync(path, `${line}\n`) // one short append, so lines from several processes do not mix
  const short = trimmed(file(path), LOG_MAX)
  if (short !== null) writeAtomic(path, short)
}

/**
 * The note on the machine's load for one session, '' when there is nothing to say or anything fails. A launch of
 * an agent on a busy machine is also logged, with why when the processes could not be listed.
 */
export function loadNote(sessionId, { launch = false } = {}) {
  try {
    if (process.platform === 'win32') return ''
    const load = process.env.LCW_LOAD ? Number(process.env.LCW_LOAD) : os.loadavg()[0] // set by tests
    const cores = os.cpus().length
    if (!busy(load, cores)) return ''

    const log = (shown, ...rest) => {
      if (launch) try { writeLog([new Date().toISOString(), `load=${Math.round(load)}`, `shown=${shown}`, ...rest].join(' ')) } catch {}
    }
    const until = Date.now() + COMMANDS_MS
    let procs = []
    let listing = 'failed'
    try { procs = processes(until) } catch (e) { if (e.code === 'ETIMEDOUT') listing = 'slow' }
    if (!procs.length) { log(0, `listing=${listing}`); return '' }
    if (process.platform === 'linux') sample(procs)
    const live = liveSessions(claudeStarts(procs, { until }))
    const pids = new Map([...live].flatMap(([pid, { ids }]) => ids.map((id) => [id, pid])))
    const pidOf = (id) => pids.get(idName(id))
    const me = pidOf(sessionId ?? '')
    const claudes = new Set(live.keys())
    const dirs = runFolders(live, pidOf)
    let found = owners(procs, { claudes, dirs })

    let partial = false
    const byPid = new Map(procs.map((p) => [p.pid, p]))
    const unplaced = procs.filter((p) => !found.has(p.pid) && p.cpu >= LOOKED_UP && !isApp(p, byPid) && p.pid !== process.pid).map((p) => p.pid)
    if (unplaced.length) {
      const optional = (lookUp) => (ids) => { try { return lookUp(ids, until) } catch { partial = true; return new Map() } }
      const commands = { environments: optional(environments), folders: optional(folders) }
      found = owners(procs, { claudes, dirs, marks: marksOf(unplaced, { ...commands, claudeOf: pidOf, claudes, dirs }) })
    }

    const used = new Map([...claudes].map((pid) => [pid, 0]))
    let none = 0
    for (const p of procs) {
      const owner = found.get(p.pid)
      if (owner === undefined) none += p.cpu
      else used.set(owner, used.get(owner) + p.cpu)
    }
    const records = new Map([...claudes].map((pid) => [pid, sessionRecord(pid)]))
    const orphans = new Set(testRuns(procs.map((p) => `${p.pid} ${p.ppid} ${p.command}`).join('\n')).filter((r) => r.orphan).map((r) => r.pid))
    const mine = me === undefined ? [] : procs.filter((p) => found.get(p.pid) === me && (orphans.has(p.pid) || p.ppid === 1 && p.cpu >= AT_WORK && !claudes.has(p.pid)))
    let envs = new Map()
    if (mine.length) try { envs = environments(mine.map((p) => p.pid), until, new Map(mine.map((p) => [p.pid, p.command]))) } catch {}
    // a run folder named in its command line places a process another session may have started: one is named only
    // once its environment has been read and names no other
    const named = mine.filter((p) => envs.has(p.pid) && (!envs.get(p.pid) || pidOf(envs.get(p.pid)) === me))
    const left = named.filter((p) => orphans.has(p.pid)).map((p) => p.pid)
    const busyLeft = named.filter((p) => !orphans.has(p.pid)).map((p) => p.pid)
    const note = noteText({ load, cores, used, none, me, left, busyLeft, partial })

    if (launch) {
      const each = [...used].filter(([pid, n]) => n >= 0.1 || pid === me)
        .map(([pid, n]) => `${pid === me ? sessionId : records.get(pid).id ?? live.get(pid).ids[0]}=${n.toFixed(1)}`)
      log(note ? 1 : 0, ...each, `none=${none.toFixed(1)}`)
    }
    return note
  } catch {
    return ''
  }
}
