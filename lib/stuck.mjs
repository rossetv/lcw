// Work that is stuck, going round or very old, noticed from the run's own records. Pure: the mod imports it.

const HOUR = 36e5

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

/** How long the run has been running since it began, the time paused left out. */
export function runningFor(state, ledgerText, now = Date.now()) {
  const end = endOf(state, now)
  const from = ms(state.createdAt)
  return Number.isFinite(from) ? unpaused(from, end, pauses(state, ledgerText, end)) : 0
}
