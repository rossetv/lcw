// What each program on this machine holds and uses, against its own usual. No list of known troubles: whatever is far
// from what it was in the last day is odd, whoever started it, and the Whip finds out why.
import fs from 'node:fs'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { duration } from '../../lib/format.mjs'

const MIN = 60_000
const HOUR = 60 * MIN
const GB = 1024 ** 3
export const READ_EVERY_MS = 5 * MIN
const SAMPLES = 24 // one an hour: a day is the usual, so a leak that began last night still stands out
const KNOWN_AFTER = 3
const FORGET_MS = 7 * 24 * HOUR
const TIMES = 4

const gb = (bytes) => `${bytes >= 10 * GB ? Math.round(bytes / GB) : (bytes / GB).toFixed(bytes >= GB / 10 ? 1 : 2)} GB`
const cores = (n) => `${n.toFixed(1)} cores`

// floor: under it nothing is odd. alone: odd with no usual known. standsMs: how long it has to stay so.
const MEASURES = {
  memory: { floor: GB, alone: 4 * GB, standsMs: 10 * MIN, show: gb, say: (name, v) => `one ${name} process holds ${gb(v)} of memory` },
  cores: { floor: 0.8, alone: Infinity, standsMs: 30 * MIN, show: cores, say: (name, v) => `one ${name} process has kept ${cores(v)} busy for half an hour` },
  count: { floor: 100, alone: Infinity, standsMs: 10 * MIN, show: String, say: (name, v) => `${v} ${name} processes are running` },
}

const print = (program, args) => {
  try { return execFileSync(program, args, { encoding: 'utf8', timeout: 10_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return '' }
}

const UNITS = { B: 1, K: 1024, M: 1024 ** 2, G: GB, T: 1024 * GB }
/** The memory of each process in the lines of `top -l 1 -stats pid,mem`. */
export function topMemory(text) {
  return new Map([...text.matchAll(/^(\d+)\*?\s+([\d.]+)([BKMGT])[+-]?\s*$/gm)].map(([, pid, n, unit]) => [Number(pid), Number(n) * UNITS[unit]]))
}

/**
 * What each process holds, in bytes. macOS squeezes memory that is not in use and ps leaves that part out, so a
 * process of 22 GB can show as 9; top counts it.
 */
export function footprints() {
  const top = process.platform === 'darwin' ? topMemory(print('top', ['-l', '1', '-stats', 'pid,mem'])) : new Map()
  if (top.size) return top
  return new Map(print('ps', ['-axo', 'pid=,rss=']).split('\n').map((l) => l.trim().split(/\s+/).map(Number)).filter(([pid]) => pid).map(([pid, kb]) => [pid, kb * 1024]))
}

/** The processor time ps prints, [[days-]hours:]minutes:seconds, in seconds. */
export function cpuSeconds(text) {
  const [, days, clock] = /^(?:(\d+)-)?([\d:.]+)$/.exec(text) ?? [null, 0, '0']
  return Number(days ?? 0) * 86400 + clock.split(':').reduce((n, part) => n * 60 + Number(part), 0)
}

/** Every process: [{ pid, name, bytes, seconds }], or none when the machine is too busy to say: that is no reading. */
export function readPrograms() {
  if (process.env.LCW_MACHINE) return JSON.parse(process.env.LCW_MACHINE).programs ?? [] // set by tests
  const held = process.platform === 'darwin' ? topMemory(print('top', ['-l', '1', '-stats', 'pid,mem'])) : footprints()
  if (!held.size) return []
  return print('ps', ['-axo', 'pid=,time=,comm=']).split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line)
    return m ? [{ pid: Number(m[1]), name: m[3].split('/').at(-1), bytes: held.get(Number(m[1])) ?? 0, seconds: cpuSeconds(m[2]) }] : []
  })
}

/** How many things lie in the temporary folder: what tests and tools leave there is seen nowhere else. */
export function tempItems() {
  if (process.env.LCW_MACHINE) return JSON.parse(process.env.LCW_MACHINE).temp ?? null // set by tests
  try { return fs.readdirSync(os.tmpdir()).length } catch { return null }
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const usualOf = (past) => (past?.length >= KNOWN_AFTER ? median(past) : null)

/**
 * Judges one reading against those before it: { keep, odd: [{ key, value, text }], calm }. keep is what the next
 * reading needs. odd is everything out of line now, whether told before or not. calm(key) says whether that is over.
 * explained(key): its cause is known, so what it holds may become its usual; what nobody has explained never does.
 */
export function judgeUsual(programs, was, now, { temp = null, explained = () => false } = {}) {
  const sampling = now - (was?.sampledAt ?? 0) >= HOUR
  const keep = { at: now, sampledAt: sampling ? now : was.sampledAt, cpu: {}, programs: {}, temp: was?.temp ?? [] }
  if (temp !== null) keep.temp = [...keep.temp, { at: now, n: temp }].slice(-SAMPLES - 1)
  const byName = new Map()
  for (const p of programs) {
    if (p.seconds >= 1) keep.cpu[p.pid] = p.seconds
    const spent = Math.max(0, p.seconds - (was?.cpu?.[p.pid] ?? Infinity))
    const list = byName.get(p.name) ?? byName.set(p.name, []).get(p.name)
    list.push({ pid: p.pid, memory: p.bytes, cores: spent && Math.round(spent / ((now - was.at) / 1000) * 100) / 100 })
  }
  // a computer that slept, or a Whip that was off, saw nothing in between: how long a thing has stood starts anew
  const followed = now - (was?.at ?? 0) <= 3 * READ_EVERY_MS
  const odd = []
  const over = new Set()
  for (const [name, list] of byName) {
    const before = was?.programs?.[name]
    const figures = { memory: list.map((p) => [p.pid, p.memory]), cores: list.map((p) => [p.pid, p.cores]), count: [['all', list.length]] }
    const record = keep.programs[name] = { seen: now, now: {}, past: { ...before?.past }, since: {} }
    for (const [measure, m] of Object.entries(MEASURES)) {
      const key = `${name}:${measure}`
      const usual = usualOf(record.past[measure])
      const out = figures[measure].filter(([, value]) => (usual === null ? value >= m.alone : value >= m.floor && value >= usual * TIMES))
      const most = record.now[measure] = Math.max(...figures[measure].map(([, value]) => value))
      if (out.length) {
        over.add(key)
        // each process has its own clock: many short ones, one after another, are no long one
        const since = record.since[measure] = Object.fromEntries(out.map(([id]) => [id, (followed && before?.since?.[measure]?.[id]) || now]))
        const stood = out.filter(([id]) => now - since[id] >= m.standsMs).map(([, value]) => value)
        if (stood.length) odd.push({ key, value: Math.max(...stood), text: `${m.say(name, Math.max(...stood))}, ${usual === null ? 'and LCW has not watched it for long enough to know its usual' : `usually ${m.show(usual)}`}` })
      }
      if (sampling && (measure !== 'cores' || was) && (!out.length || explained(key))) record.past[measure] = [...(record.past[measure] ?? []), most].slice(-SAMPLES)
    }
  }
  for (const [name, p] of Object.entries(was?.programs ?? {})) if (!keep.programs[name] && now - p.seen < FORGET_MS) keep.programs[name] = { ...p, now: null, since: {} }
  return { keep, odd, calm: (key) => !over.has(key) }
}

/** The largest programs of the last reading beside their usual, for the Whip to judge what LCW has no line for. */
export function usualLine(kept) {
  if (!kept?.programs) return ''
  const list = Object.entries(kept.programs).filter(([, p]) => p.now)
  const top = (measure, n) => [...list].sort(([, a], [, b]) => b.now[measure] - a.now[measure]).slice(0, n)
  const say = (measure) => ([name, p]) => {
    const usual = usualOf(p.past[measure])
    const { show } = MEASURES[measure]
    return `${name} ${show(p.now[measure])} (${usual === null ? 'usual not known yet' : `usually ${show(usual)}`})`
  }
  const temp = kept.temp ?? []
  return [
    `The largest process of each program, against its usual. Memory: ${top('memory', 5).map(say('memory')).join(', ')}.`,
    `Processor: ${top('cores', 4).map(say('cores')).join(', ')}.`,
    `Most processes: ${top('count', 3).map(say('count')).join(', ')}.`,
    temp.length ? `The temporary folder holds ${temp.at(-1).n} things${temp.length > 1 ? `, and held ${temp[0].n} ${duration(temp.at(-1).at - temp[0].at)} before` : ''}.` : '',
  ].filter(Boolean).join(' ')
}
