// When an outside check is due, what the orchestrator is told of one, and what reaches the person. Pure: no Node APIs,
// the mod imports it.

const MIN = 60000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const EVERY = 2 * HOUR
const APART = 20 * MIN
const A_DAY = 12
const LONG = 5 * HOUR
/** From this many runs at work a Whip is worth offering. */
export const SEVERAL = 3

const ms = (t) => (typeof t === 'number' ? t : Date.parse(t))
const list = (v) => (Array.isArray(v) ? v : [])

const ASKED = 'the person asked about the work'

/** Why a check of the run is due now, else null. state is outside.json's. */
export function outsideDue(state, facts) {
  const { now = Date.now(), status, stage, atMark, workedMs, ledgerBytes, complaint, failedTwice: failed } = facts
  if (atMark || ['with-you', 'paused', 'stopped', 'finished'].includes(status) || ['Brainstorm', 'Spec', 'Charter'].includes(stage)) return null
  // a reader still marked as running after an hour has died, and check() clears it
  if (state?.off || (state?.running && now - ms(state.running.at) < HOUR)) return null
  const checks = list(state?.checks)
  if (checks.filter((c) => now - ms(c.startedAt) < DAY).length >= A_DAY) return null
  const last = checks.filter((c) => c.kind === 'check').at(-1)
  const since = last ? ms(last.startedAt) : -Infinity
  const grown = ledgerBytes > (last?.ledgerBytes ?? 0)
  const complained = !!complaint && ms(complaint.at) > since
  // a complaint does not wait out the 20 minutes, unless the last check was already made for one
  const apart = complained && last?.why !== ASKED ? 0 : APART
  if ((complained || failed) && (grown || complained) && now - since > apart) {
    return { why: complained ? ASKED : `${failed} failed its check twice` }
  }
  return grown && workedMs >= EVERY ? { why: '2 hours at work' } : null
}

const CURSE = /\b(fuck\w*|shit\w*|wtf|ffs|damn\w*|bloody|hell|crap)\b/i
const ASKING = /^\W*(?:(?:and|so|but|ok|okay|hey)\W+)?(why|how|what|is|are|was|were|has|have|did|do|does|will|can)\b/i
const GRIPES = [
  /\bwhy\b.*\b(so long|taking|takes so|so slow|stuck|still (running|going|working|not|waiting|building|reviewing)|not (yet )?(done|finished|ready|merged|shipped))\b/,
  /\bwhy\b.*\b(is|are) (this|it|that|everything|you)( \w+)? slow\b/,
  /\b(is|are) (this|it|you)( still)? stuck\b/,
  /\bhow much longer(\?|$| (will|is|does|do|are|until|till)\b)/,
  /\bhow long\s*\?/,
  /\bhow long (will|is|has|does|have) (this|it|that|you)( \w+)? (take|taking|going to|been|running|going)\b/,
  /\bhow long (until|till)\b/,
  /\bwhy (have|has|is|are)(n't|nt) (you|it|this|that|everything)( \w+)? (finished|done|ready|merged|shipped)\b/,
  /\bwhy (have|has) (you|it|this|that|everything) not( yet| been)? (finished|done|merged|shipped)\b/,
  /\bwhy (are|is) (you|it|this|that) still (at it|on (it|this|that))\b/,
  /\bwhat('?s| is) (taking (you |it |this )?(so|this) long|holding (you|it|this) up)\b/,
  /\bstill not (done|finished|ready|merged|shipped|there|working)\b/,
  /\bwhat('?s| is) (still )?left( to (do|go))?\s*\??$/,
  /\b(wasting|waste of|a (\w+ )?waste)\b/,
  /\b(nobody|no one) asked\b/,
]

// plain statements, heard without a question mark or a curse; they name the work by a pronoun, so that "the page takes forever to load" is not one
const PLAINTS = [
  /(?:^|[,;:] *|\b(?:and|so|but|ok|okay|hey|man|ugh) )(this|it|that|you)('s|'re| is| are| has been| have been)? (taking|takes|taken) (forever|ages|so long|too long)\b(?! to (?!finish|get|do|complete|build|fix|ship))/,
  /\b(you|we)('re| are| keep)( \w+)? (going (a?round )?in circles|going round and round)\b/,
  /\b(this|it)('s| is)( \w+)? going (a?round )?in circles\b/,
  /\bstop wasting (my |our |your |the )?(time|tokens|money)\b/,
  /\byou('re| are) wasting (my |our |the )?(time|tokens|money|week|day)\b/,
]

/** Whether what the person typed complains about, or asks after, the time or sense of the work. A miss only waits for the next check. */
export function isComplaint(text) {
  const sentences = String(text ?? '').replace(/’/g, "'").match(/[^.!?\n]+[?]*/g) ?? []
  return sentences.some((raw) => {
    const s = raw.trim().toLowerCase()
    return PLAINTS.some((g) => g.test(s)) || ((s.endsWith('?') || CURSE.test(s) || ASKING.test(s)) && GRIPES.some((g) => g.test(s)))
  })
}

/** The requirement that failed its check a second time, or more, after since; else null. */
export function failedTwice(ledgerText, since = 0) {
  const times = {}
  let found = null
  for (const line of String(ledgerText ?? '').split('\n')) {
    const m = /^- (\S+) req (\S+): failing\s*$/.exec(line)
    if (!m) continue
    times[m[2]] = (times[m[2]] ?? 0) + 1
    if (times[m[2]] > 1 && ms(m[1]) > since) found = m[2]
  }
  return found
}

/** What a session is told when the reader finds the work as a whole wandering; the card says it was told. */
export function wanderingNote(reason) {
  const why = reason && `: ${reason.replace(/[\s.;,]+$/, '')}`
  return `The reader also finds that the work as a whole is wandering${why}. Start nothing new, finish what is open and end the run, unless the person's own words ask for more: then say which words, and do what they ask. This is a lead, not an order: never drop work the person asked for because of it.`
}

/** Whether the whole run's line says something its session has not been handed yet. */
export const untold = (state) => state?.whole?.wandering != null && list(state.ready).includes(state.whole.n)

/** What the orchestrator is told of reading n, word for word, and of the points it raised. */
export function readingPrompt({ root, n, text, points, kind, wandering }) {
  const cli = `node "${root}/scripts/lcw.mjs"`
  const of = list(points)
  const head = kind === 'ask'
    ? "LCW: a fresh reader who knows only the person's own words and the list of work has answered the question you put to it. Its answer follows word for word. It is a lead and is sometimes wrong."
    : kind === 'judge'
    ? 'LCW: a second fresh reader has weighed the answer to a point of the outside check. What it says follows word for word. It is a lead and is sometimes wrong.'
    : "LCW: a reader who knows only the person's own words and the list of work has read this run. Its reading follows word for word. It is a lead and is sometimes wrong, so drop nothing only because nobody said words for it. Take the first point seriously: act on it, or answer it with the person's own words and their date, or with a fact you have checked. Your own reasons are no answer."
  const judged = kind === 'judge'
  const how = of.length && [
    judged ? 'A judged point needs no new answer unless what you do changes; then record it:' : 'For each point, record what you did, with the point\'s id:',
    ...['acted "<what was done>"', 'words "<the person\'s words>"', 'fact "<what is true>" --shown "<the command, file or page that shows it>"', ...(judged ? [] : ['own "<the reason>"'])]
      .map((form) => `  ${cli} outside answer ${of[0].id} ${form}`),
    `If the person writes "Your call on P<n> of the outside check: ...", record it: ${cli} outside settle P<n> words "<their words>"`,
  ].join('\n')
  return [head, wandering != null && wanderingNote(wandering), how, `Reading ${n}:\n${text}`, of.length && 'Points:\n' + of.map((p) => `${p.id}: ${p.text}`).join('\n')].filter(Boolean).join('\n\n')
}

/** The point and its repeats, and the id it was first made under. */
export function chainOf(points, point) {
  const byId = new Map(list(points).map((p) => [p.id, p]))
  const firstId = (p) => {
    const seen = new Set()
    while (p.again && byId.has(p.again) && !seen.has(p.id)) { seen.add(p.id); p = byId.get(p.again) }
    return p.again && !byId.has(p.again) ? p.again : p.id
  }
  const first = firstId(point)
  return { first, same: list(points).filter((p) => firstId(p) === first) }
}

/**
 * The point to put to the person: one the latest check made again after the check before it, that they never settled. An
 * `acted` hides it only when none came before that repeat, or acting each time would hide it for good. first is what they
 * are told of it by, ids every id they may have been told it by, acted whether the builder ever said it acted, did the last thing it said it did.
 */
export function saidTwice(state) {
  const points = list(state?.points)
  const [before, latest] = [undefined, ...list(state?.checks).filter((c) => c.kind === 'check' && c.ok).map((c) => c.n)].slice(-2)
  for (const p of [...points].reverse()) {
    if (!p.again || p.n !== latest) continue
    const { first, same } = chainOf(points, p)
    const acted = same.map((q) => q.actedAt ?? (q.answer?.how === 'acted' ? q.answer.at : null)).filter(Boolean)
    const stopped = acted.length > 0 && acted.every((at) => at >= p.raisedAt)
    if (stopped || same.some((q) => q.person) || !same.some((q) => q.n === before)) continue
    const did = same.map((q) => q.answer).filter((a) => a?.how === 'acted' && a.text).sort((a, b) => ms(a.at) - ms(b.at)).at(-1)?.text
    return { ...p, first, ids: same.map((q) => q.id), acted: acted.length > 0, ...(did && { did }) }
  }
  return null
}

/** Why to offer a Whip now, else null. dismissed: 'run' once this run's offer was turned down, 'several' for every offer until fewer than three are at work. */
export function offerDue({ whipLive, shape, stage, approvedAt, expectLong, runningMs, runsAtWork, dismissed }) {
  const no = list(dismissed)
  if (whipLive || no.includes('run')) return null
  if (runsAtWork >= SEVERAL) return no.includes('several') ? null : 'several'
  // approvedAt is stamped when the charter is put to the person, so the stage says they have answered
  const approved = shape === 'sweep' && !!approvedAt && !!stage && stage !== 'Charter'
  return (approved && expectLong) || runningMs >= LONG ? 'long' : null
}

/** The whole run's line while it is under a day old, else null. */
export function longRunLine(state, now = Date.now()) {
  const whole = state?.whole
  return whole?.line && now - ms(whole.at) < DAY && !untold(state) ? whole.line : null
}
