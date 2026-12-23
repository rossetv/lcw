// Work that is stuck, going round or very old, noticed from the run's own records. Pure: the mod imports it.

import { isOpenWave } from './banner.mjs'

const HOUR = 36e5
const NAME = 60

// A time given as milliseconds or as an ISO string, or NaN.
const ms = (v) => (typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN)

/** The stretches [from, to] the run was paused, up to `end`. */
function pauses(state, ledgerText, end) {
  const out = []
  let since = null
  for (const [, at, resumed] of String(ledgerText ?? '').matchAll(/^- (\S+) (?:paused \((?:human|mark)\)|(resumed))$/gm)) {
    const t = Date.parse(at)
    if (!Number.isFinite(t)) continue
    if (!resumed) since ??= t
    else if (since !== null) { out.push([since, t]); since = null }
  }
  // only pausedAt says a pause is still going: a ledger line alone may be left over
  if (state.pausedAt) out.push([since ?? ms(state.pausedAt), end])
  return out
}

/** The time from `from` to `to` in which the run was not paused. */
const unpaused = (from, to, paused) => Math.max(0, paused.reduce((left, [a, b]) => left - Math.max(0, Math.min(b, to) - Math.max(a, from)), to - from))

const endOf = (state, now) => (state.status === 'finished' && Number.isFinite(ms(state.finishedAt)) ? ms(state.finishedAt) : now)

// The approval, or for a run that records none, the stage that followed it: the night before it is not work.
function beganAt(state, text) {
  const found = [ms(state.approved?.at), ms(/^- (\S+) stage: (?!Brainstorm\b|Charter\b)/m.exec(text)?.[1])].filter(Number.isFinite)
  if (found.length) return Math.min(...found)
  return ['Brainstorm', 'Charter'].includes(state.stage) ? NaN : ms(state.createdAt)
}

/** How long the run has been running since its approval, the time paused left out. */
export function runningFor(state, ledgerText, now = Date.now()) {
  const end = endOf(state, now)
  const from = beganAt(state, String(ledgerText ?? ''))
  return Number.isFinite(from) ? unpaused(from, end, pauses(state, ledgerText, end)) : 0
}

const LANDING = HOUR
const STAYING = 3 * HOUR
const ROUNDS = 5

// 0 before five hours, then the last step passed: 5 h, 20 h and each further 24 h.
const oldStep = (ran) => (ran < 5 * HOUR ? 0 : ran < 20 * HOUR ? 5 * HOUR : 20 * HOUR + Math.floor((ran - 20 * HOUR) / (24 * HOUR)) * 24 * HOUR)

const span = (t) => {
  const minutes = Math.floor(t / 6e4), h = Math.floor(minutes / 60), m = minutes % 60
  return !h ? `${m} min` : m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`
}

const nth = (n) => ({ 5: 'fifth', 6: 'sixth', 7: 'seventh', 8: 'eighth', 9: 'ninth', 10: 'tenth' })[n]
  ?? n + ([11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')

/** When another wave than `n` last moved, by the run's ledger. */
function movedBesides(ledgerText, n) {
  let last = -Infinity
  for (const [, at, wave] of ledgerText.matchAll(/^- (\S+) wave (\d+)(?: (?:stage|step):| shipped| merged| started|: review round)/gm)) {
    if (Number(wave) !== n) last = Math.max(last, Date.parse(at) || -Infinity)
  }
  return last
}

/** Whether a wave (or, with n null, a Build) has a question open, or has said what it waits for and no other wave has moved since. */
function waiting(state, wave, ledgerText) {
  const n = wave?.n ?? null
  if ((state.asks ?? []).some((a) => !a.nowait && (a.wave ?? null) === n)) return true
  if (!(wave ?? state).waits) return false
  // a Build has no other wave to move
  if (n === null) return true
  const lines = [...ledgerText.matchAll(new RegExp(`^- (\\S+) wave ${n} waits: `, 'gm'))]
  return !(movedBesides(ledgerText, n) > (lines.length ? Date.parse(lines.at(-1)[1]) : Infinity))
}

/** "Wave 3 (its first fix, and 4 more)": people know a wave by what it holds, not by its number. */
function called(wave) {
  const names = (wave.requirements ?? []).map((r) => r.name).filter(Boolean)
  if (!names.length) return `Wave ${wave.n}`
  const [first] = names
  const short = first.length <= NAME ? first : `${first.slice(0, NAME + 1).replace(/\s+\S*$/, '').slice(0, NAME)}…`
  return `Wave ${wave.n} (${short}${names.length > 1 ? `, and ${names.length - 1} more` : ''})`
}

/** When a shipped wave entered Ship: its own record, else its ledger lines. The run's own stage is a later wave's. */
function shippedSince(wave, ledgerText) {
  const own = ms(wave.stageSince)
  if (Number.isFinite(own)) return own
  const last = (what) => [...ledgerText.matchAll(new RegExp(`^- (\\S+) wave ${wave.n} ${what}`, 'gm'))].at(-1)?.[1]
  return Date.parse(last('stage: Ship') ?? last('shipped'))
}

/** Every mark that holds now, raised before or not, each with how long (for rounds, how many) it has lasted. */
export function holding({ state, ledger = '', now = Date.now() }) {
  if (!state || ['paused', 'stopped', 'finished', 'with-you'].includes(state.status) || ['Brainstorm', 'Charter'].includes(state.stage)) return []
  const text = String(ledger ?? '')
  const paused = pauses(state, text, now)
  const out = []
  const waves = state.shape === 'sweep' ? (state.sweep?.waves ?? []).filter((w) => isOpenWave(state, w)) : [null]
  for (const wave of waves) {
    if (waiting(state, wave, text)) continue
    const shipped = wave?.status === 'shipped'
    const own = wave?.stage ? wave : state
    const stage = shipped ? 'Ship' : own.stage
    const from = shipped ? shippedSince(wave, text) : ms(own.stageSince)
    const n = wave?.n ?? null
    const who = wave ? called(wave) : 'This run'
    const lasted = Number.isFinite(from) ? unpaused(from, now, paused) : 0
    const mark = (kind, key, value, said) => out.push({
      key: `${n ?? 'run'}:${key}`, kind, wave: n, since: Number.isFinite(from) ? new Date(from).toISOString() : null, text: `${who} ${said}.`, lasted: value,
    })
    const landing = stage === 'Ship' || (wave ?? state).step === 'merging'
    if (landing) {
      if (lasted >= LANDING) mark('landing', `landing:${from}`, lasted, `has been landing for ${span(lasted)}`)
      continue
    }
    if (stage !== 'Build' && stage !== 'Review') continue
    if (lasted >= STAYING) mark('staying', `staying:${stage}:${from}`, lasted, `has been in ${stage} for ${span(lasted)}`)
    const round = Number((wave ?? state).round)
    if (round >= ROUNDS) mark('rounds', 'rounds', round, `is on its ${nth(round)} review round`)
  }
  const ran = runningFor(state, text, now)
  if (oldStep(ran)) {
    out.push({ key: 'old', kind: 'old', wave: null, since: new Date(beganAt(state, text)).toISOString(), text: `This run has been going for ${Math.floor(ran / HOUR)} hours.`, lasted: ran })
  }
  return out
}

/** Of the marks that hold, those not yet raised, or now lasting twice as long as when they were (old: a further step on). */
export function marks({ state, ledger, seen, now }) {
  return holding({ state, ledger, now }).filter((m) => {
    const was = seen?.[m.key]?.lasted
    if (!Number.isFinite(was)) return true
    return m.kind === 'old' ? oldStep(m.lasted) > oldStep(was) : m.lasted >= 2 * was
  })
}
