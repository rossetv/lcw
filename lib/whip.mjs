// The Whip: one session that watches the others. What the mod and the scripts share: where its records are, when it
// is woken, its card and the box of a call. Pure: no Node APIs, the mod imports it.
import { clip, duration, len } from './format.mjs'

export const whipDir = (lcwHome) => `${lcwHome}/whip`
/**
 * Who the Whip is, its nudges, its calls to the person and its wakes. Written by lcw whip alone, under its lock. Not in
 * the Whip's folder but beside the files every session's mod lists anyway, so the sessions it watches pay nothing for it.
 */
export const whipFile = (lcwHome) => `${lcwHome}/whip.json`
/** What the last look left for the mod: the prompt to wake Claude with, and the card's rows. */
export const nextFile = (lcwHome) => `${lcwHome}/whip/next.json`

export const LOOK_MS = 60_000
/** What /compact is given to reset the Whip: the mod answers it with the Whip's own memory, and no model is called. */
export const RESET = 'lcw-whip-reset'

/** Whether this session is the Whip as the record stands. */
export const isWhip = (whip, sessionId) => !!whip?.session && !whip.stoppedAt && whip.session === sessionId

export const openCalls = (whip) => (whip?.calls ?? []).filter((c) => c.state === 'open')

/** A call as the phone shows it: one short line. */
export const phoneText = (c) => clip(`${c.name ? `${c.name}: ` : 'The Whip: '}${c.phone ?? c.text}`.replace(/\s+/g, ' '), 190)

/** How long after the person's last words here the context may be reset: they may be mid-conversation. */
const TALKING_MS = 10 * 60_000
const FULL = 80_000
const COLD = 55_000
const ROOM = 30_000 // above what the session holds right after a reset, or it would be reset at every wake

/**
 * Whether to reset the Whip's context before it is woken: it is large, or the prompt cache has gone cold and the wake
 * would pay to write all of it again. floor: the tokens it held after its last reset, 0 when not known.
 */
export function resetDue({ tokens, warm, floor = 0, repliedAt = 0, now }) {
  if (!Number.isFinite(tokens) || now - repliedAt < TALKING_MS) return false
  return tokens > Math.max(warm ? FULL : COLD, floor + ROOM)
}

/** The box of the oldest open call, as lib/banner.mjs draws its boxes. */
export function callBox(calls) {
  const c = calls?.[0]
  if (!c) return null
  return {
    kind: 'whip', key: String(c.n), title: c.name ? `The Whip calls you about "${c.name}".` : 'The Whip calls you.',
    lines: [c.text, calls.length > 1 ? `${calls.length - 1} more after this one.` : ''].filter(Boolean), bullets: [],
    options: [['got', 'Got it'], ['leave', 'Leave it']], tag: ' ◆ LCW · The Whip needs you ',
  }
}

const cell = (text, width) => { const t = clip(String(text ?? ''), width); return t + ' '.repeat(Math.max(0, width - len(t))) }
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Today's figures at the foot of the card. */
function tally(card, whip, now) {
  const day = now - 24 * 3600_000
  const nudges = (whip.nudges ?? []).filter((n) => n.at >= day)
  const worked = nudges.filter((n) => n.outcome === 'worked').length
  const wakes = (whip.wakes ?? []).filter((w) => w.at >= day)
  const useful = wakes.filter((w) => w.useful).length
  return [
    card?.at ? `looked ${duration(Math.max(0, now - card.at))} ago` : 'first look in a minute',
    `today ${count(nudges.length, 'nudge')}${nudges.length ? `, ${worked} worked` : ''}`,
    `woke ${wakes.length === 1 ? 'once' : `${wakes.length} times`}${wakes.length ? `, ${useful} for something` : ''}`,
  ].join(' · ')
}

/**
 * The Whip's card, as rows of spans: one row for each session it watches, the machine when it is strained, and the
 * day's figures. card: what the last look left. Drawn above the prompt in the Whip's own session.
 */
export function whipRows(card, whip, cols, now, maxRows = 40, held = false) {
  const inner = cols - 2
  if (inner < 40) return []
  const edge = (t) => ({ t, c: 'Fable' })
  const row = (spans) => {
    const used = spans.reduce((n, s) => n + len(s.t), 0)
    return [edge('│'), ...spans, { t: ' '.repeat(Math.max(0, inner - used)) }, edge('│')]
  }
  const sessions = card?.sessions ?? []
  const shown = sessions.length > maxRows - 4 ? sessions.slice(0, Math.max(1, maxRows - 5)) : sessions
  const tag = ' ◆ LCW · The Whip '
  const right = card?.resting ? ' resting at the usage mark ' : ` watching ${count(sessions.length, 'session')} `
  const rows = [[edge('╭─'), { t: tag, c: 'Fable', b: true }, edge('─'.repeat(Math.max(0, inner - 2 - len(tag) - len(right)))), { t: right, c: 'dim' }, edge('─╮')]]
  const nameW = Math.min(28, Math.floor(inner * 0.3)), stageW = Math.min(20, Math.floor(inner * 0.2))
  for (const s of shown) {
    const mark = s.tone === 'bad' ? { t: '  ▲ ', c: 'needsYou' } : s.tone === 'watch' ? { t: '  ● ', c: 'caution' } : { t: '  ● ', c: 'ok' }
    rows.push(row([mark, { t: cell(s.name, nameW), c: 'text' }, { t: '  ' }, { t: cell(s.stage, stageW), c: 'mid' }, { t: '  ' },
      { t: clip(s.says, inner - 4 - nameW - stageW - 6), c: s.tone === 'ok' ? 'dim' : 'text' }]))
  }
  if (shown.length < sessions.length) rows.push(row([{ t: `    and ${sessions.length - shown.length} more`, c: 'dim' }]))
  if (!sessions.length) rows.push(row([{ t: '  No other session is open. It keeps looking.', c: 'dim' }]))
  if (card?.machine) rows.push(row([{ t: '  ▲ ', c: 'caution' }, { t: clip(card.machine, inner - 6), c: 'text' }]))
  if (held) rows.push(row([{ t: '  ▲ ', c: 'caution' }, { t: clip('something is waiting to wake it: send or clear what you typed below', inner - 6), c: 'text' }]))
  rows.push(row([{ t: '  ' + clip(tally(card, whip, now), inner - 4), c: 'dim' }]))
  rows.push([edge('╰' + '─'.repeat(inner) + '╯')])
  return rows
}
