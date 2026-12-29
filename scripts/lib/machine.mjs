// The machine's health, in figures that cost next to nothing to read, and what sessions leave behind on its disk.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { home } from './store.mjs'
import { tidyPlan } from './tidy.mjs'

const GB = 1024 ** 3
const say = (program, args, ms = 2000) => {
  try { return execFileSync(program, args, { encoding: 'utf8', timeout: ms, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'ignore'] }) } catch (e) { return typeof e.status === 'number' ? String(e.stdout ?? '') : '' }
}

/** Memory as macOS judges it (1 fine, 2 warning, 4 critical); on Linux the same steps from the share still available. */
function pressure() {
  if (process.platform === 'darwin') return Number(say('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'])) || 1
  let text = ''
  try { text = fs.readFileSync('/proc/meminfo', 'utf8') } catch { return 1 }
  const kb = (name) => Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(text)?.[1])
  const share = kb('MemAvailable') / kb('MemTotal')
  return share < 0.04 ? 4 : share < 0.1 ? 2 : 1
}

/** The battery's percent while the machine runs on it, else null. */
export function batteryOf(text) {
  const m = /Now drawing from 'Battery Power'[\s\S]*?(\d+)%/.exec(text)
  return m ? Number(m[1]) : null
}
function battery() {
  if (process.platform === 'darwin') return batteryOf(say('pmset', ['-g', 'batt']))
  try {
    const dir = '/sys/class/power_supply'
    const bat = fs.readdirSync(dir).find((n) => n.startsWith('BAT'))
    const of = (name) => fs.readFileSync(`${dir}/${bat}/${name}`, 'utf8').trim()
    return bat && of('status') === 'Discharging' ? Number(of('capacity')) : null
  } catch { return null }
}

/** What the machine's figures are now: load against cores, the cores' time so far, memory's step, the disk's free bytes, the battery. */
export function readMachine() {
  if (process.env.LCW_MACHINE) return { free: Infinity, battery: null, ...JSON.parse(process.env.LCW_MACHINE) } // set by tests
  let free = Infinity
  try { const s = fs.statfsSync(os.homedir()); free = s.bavail * s.bsize } catch {}
  const cpus = os.cpus()
  const spent = cpus.map((c) => Object.values(c.times).reduce((a, b) => a + b, 0)).reduce((a, b) => a + b, 0)
  // the load of the last five minutes: a peak of seconds is no trouble
  return { load: os.loadavg()[1], cores: cpus.length, cpu: { idle: cpus.reduce((n, c) => n + c.times.idle, 0), spent }, memory: pressure(), free, battery: battery() }
}

export const LOAD_FOR_MS = 10 * 60_000
const CLEAR_FOR_MS = 10 * 60_000
const BUSY = 0.1 // idle share under which the cores are taken: many small processes in line make a high load on half idle cores
const LOW_DISK = 20 * GB
const NO_DISK = 5 * GB
const LOW_BATTERY = 20

/**
 * What the figures call for, with what has to be kept until the next look. A line is told once, and again only after
 * it has been clear for ten minutes. trips wake the Whip; calls go to the person, with no judgment needed.
 * was: { since: {kind: ms}, told: {kind: ms}, clear: {kind: ms} }. working: whether a run is at work.
 */
export function judgeMachine(m, was, now, working) {
  const keep = { since: {}, told: { ...was?.told }, clear: {}, cpu: m.cpu }
  const passed = (m.cpu?.spent ?? 0) - (was?.cpu?.spent ?? Infinity)
  const idle = m.idle ?? (passed > 0 ? (m.cpu.idle - was.cpu.idle) / passed : null) // null: with no look before this one it cannot be told
  const trips = []
  const calls = []
  const over = (kind, on, forMs, out, say) => {
    if (!on) {
      if (keep.told[kind]) {
        keep.clear[kind] = was?.clear?.[kind] ?? now
        if (now - keep.clear[kind] >= CLEAR_FOR_MS) { delete keep.told[kind]; delete keep.clear[kind] }
      }
      return
    }
    keep.since[kind] = was?.since?.[kind] ?? now
    if (keep.told[kind] || now - keep.since[kind] < forMs) return
    keep.told[kind] = now
    out.push({ kind, text: say() })
  }
  const gb = `${Math.round(m.free / GB)} GB of disk left`
  const load = `load ${Math.round(m.load)} on ${m.cores} cores, ${Math.round(idle * 100)}% idle`
  const hot = m.cores > 0 && m.load > m.cores * 1.5 && idle !== null && idle < BUSY
  over('load', hot, LOAD_FOR_MS, trips, () => `${load} for over ten minutes`)
  over('load-stays', hot, LOAD_FOR_MS + 20 * 60_000, calls, () => `The computer has been overloaded for half an hour (${load}) and it is not coming down.`)
  over('memory', m.memory >= 2, 2 * 60_000, trips, () => 'memory is short, by the system\'s own measure')
  over('memory-critical', m.memory >= 4, 0, calls, () => 'The computer is almost out of memory. Sessions may start to fail.')
  over('disk', m.free < LOW_DISK, 0, trips, () => gb)
  over('disk-critical', m.free < NO_DISK, 0, calls, () => `Only ${gb}. Sessions will fail when it runs out.`)
  over('battery', working && m.battery !== null && m.battery < LOW_BATTERY, 0, calls, () => `The computer is on battery at ${m.battery}%, and runs are still at work. They stop when it does.`)
  return { trips, calls, keep, idle }
}

const LCW = fileURLToPath(new URL('../lcw.mjs', import.meta.url))

// Where sessions leave the most behind. clear: the tool's own command for it, never a delete of ours; without one the
// place is only shown. note: why, or who clears it. see: what shows first what would go.
const PLACES = [
  { id: 'go', name: 'Go build cache', dir: () => (process.platform === 'darwin' ? '~/Library/Caches/go-build' : '~/.cache/go-build'), clear: ['go', 'clean', '-cache'] },
  { id: 'docker', name: 'Docker build cache', size: dockerCache, clear: ['docker', 'builder', 'prune', '--force'] },
  { id: 'npm', name: 'npm cache', dir: () => '~/.npm/_cacache', clear: ['npm', 'cache', 'clean', '--force'] },
  { id: 'uv', name: 'uv cache', dir: () => (process.platform === 'darwin' ? '~/Library/Caches/uv' : '~/.cache/uv'), clear: ['uv', 'cache', 'clean'] },
  { id: 'pip', name: 'pip cache', dir: () => (process.platform === 'darwin' ? '~/Library/Caches/pip' : '~/.cache/pip'), clear: ['pip3', 'cache', 'purge'] },
  { id: 'xcode', name: 'Xcode build data', dir: () => '~/Library/Developer/Xcode/DerivedData', note: 'Xcode makes it again; cleared in Xcode\'s settings, Locations' },
  { id: 'runs', name: 'files of finished LCW runs that no record names', size: () => finishedRuns(), clear: [process.execPath, LCW, 'tidy', '--all'], see: 'lcw tidy --all --check' },
  { id: 'transcripts', name: 'Claude Code transcripts', dir: () => '~/.claude/projects', note: 'Claude Code clears those older than its cleanupPeriodDays' },
  { id: 'scratch', name: 'sessions\' scratch folders', dir: () => (process.getuid ? `/private/tmp/claude-${process.getuid()}` : ''), note: 'open sessions use them; a restart of the computer clears them' },
]
export const placeOf = (id) => PLACES.find((p) => p.id === id)

const DU_MS = 60_000
const sizeOf = (dir) => {
  const at = dir.replace(/^~(?=\/)/, os.homedir())
  if (!at || !fs.existsSync(at)) return 0
  // du still gives its total when it could not read a folder; with no figure at all it ran out of time
  const kb = Number(say('du', ['-sk', at], DU_MS).split(/\s/)[0])
  return kb ? kb * 1024 : null
}

/** The size docker gives its build cache, from `docker system df --format`. */
export function dockerSize(text) {
  const m = /^Build Cache\s+([\d.]+)\s*([kMGT]?)B/m.exec(text)
  return m ? Number(m[1]) * { '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12 }[m[2]] : 0
}
function dockerCache() { return dockerSize(say('docker', ['system', 'df', '--format', '{{.Type}} {{.Size}}'], 20_000)) }

/** What tidying every repository's finished runs would free. */
const finishedRuns = () => dirsIn(`${home()}/repos`).flatMap(tidyPlan).reduce((n, r) => n + r.bytes, 0)
const dirsIn = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch { return [] } }

/** The places holding a gigabyte or more, largest first: [{ id, name, bytes, clears, note }]. It can take a minute. */
export function measureLeftovers() {
  return PLACES.map((p) => ({ id: p.id, name: p.name, bytes: p.size ? p.size() : sizeOf(p.dir()), clears: !!p.clear, ...(p.note ? { note: p.note } : {}), ...(p.see ? { see: p.see } : {}) }))
    .filter((p) => p.bytes === null || p.bytes >= GB).sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
}

export const leftoverLines = (list) => (list ?? []).map((p) =>
  `${p.bytes === null ? 'Too much to size in a minute:' : `${Math.round(p.bytes / GB)} GB`} ${p.name}: ${p.clears ? `${p.see ? `see what would go with \`${p.see}\`, then ` : ''}\`lcw whip clear ${p.id}\`, on the person's yes` : p.note}`)

/** Clears one place with its own tool, and gives what it said. Throws when there is no such command or it fails. */
export function clearPlace(id) {
  const place = placeOf(id)
  if (!place?.clear) throw new Error(place ? `Nothing here clears ${place.name}: ${place.note}.` : `No such place. These can be cleared: ${PLACES.filter((p) => p.clear).map((p) => p.id).join(', ')}.`)
  const [program, ...args] = place.clear
  return execFileSync(program, args, { cwd: path.resolve('/'), encoding: 'utf8', timeout: 5 * 60_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').slice(-2).join(' ')
}
