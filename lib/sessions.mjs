// The list of every open session, as rows of spans for the mod's pane. Pure: no Node APIs, the mod imports it.
import { ageText, clip, len } from './format.mjs'
import { glyphs } from './theme.mjs'

const HOUR = 3600_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Escape sequences (colour, title, link), then whatever control and text-direction characters are left.
const ESCAPES = /\x1b(\][^\x07\x1b]*(\x07|\x1b\\)?|\[[0-?]*[ -\/]*[@-~]|.)?/g
const CONTROLS = /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g

const clean = (s) => String(s ?? '').replace(ESCAPES, '').replace(/\s/g, ' ').replace(CONTROLS, '').replace(/ {2,}/g, ' ').trim()
const widthOf = (spans) => spans.reduce((n, s) => n + len(s.t), 0)
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The spans cut to `width` columns, the one that crosses the edge clipped. */
function fit(spans, width) {
  const out = []
  let left = width
  for (const s of spans) {
    const t = clip(s.t, left)
    if (t) out.push({ ...s, t })
    if (t !== s.t) break
    left -= len(t)
  }
  return out
}

/** A time of today as 14:02, else the day. */
function when(at, now) {
  const d = new Date(at), today = new Date(now)
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / (24 * HOUR))
  if (days <= 0) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return days === 1 ? 'yesterday' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** Groups of spans set two or `gap` columns apart, going on to a further row, further in, where they do not fit. */
function flow(parts, cols, gap = 2, indent = 2) {
  const rows = []
  let row = null
  for (const part of parts) {
    if (row && widthOf(row) + gap + widthOf(part) <= cols) row.push({ t: ' '.repeat(gap) }, ...part)
    else rows.push(row = [{ t: ' '.repeat(indent) }, ...part])
  }
  return rows
}

/** The name, what stands beside it, and at the right edge since when. */
function head(line, me, cols, since = '') {
  const room = cols - (since ? len(since) + 2 : 0)
  const agents = line.agents > 0 ? count(line.agents, 'agent') : ''
  const shells = line.shells > 0 ? count(line.shells, 'shell session') : ''
  const run = line.run?.stage ? clean(`LCW · ${line.run.stage}${line.run.progress ? `, ${line.run.progress}` : ''}`) : ''
  const parts = [
    [{ t: clip(clean(line.name), room - 2), c: 'text', b: true }],
    ...[[line.id === me ? 'this tab' : '', 'dim'], [run, 'Opus'], [agents, 'dim'], [shells, 'dim']].filter(([t]) => t).map(([t, c]) => [{ t, c }]),
  ]
  const rows = flow(parts, room)
  if (since) rows[0].push({ t: ' '.repeat(Math.max(2, cols - widthOf(rows[0]) - len(since))) }, { t: since, c: 'dim' })
  return rows
}

/** What the person last said, in quotes, and under it what the session says it is on. */
function words(line, cols, now) {
  const rows = []
  const said = clean(line.words)
  if (said) rows.push([{ t: '  ' }, { t: `“${clip(said, cols - 4)}”`, c: 'mid' }])
  const on = clean(line.own?.on)
  if (on) {
    const age = now - line.own.at > HOUR ? `  ${ageText(now - line.own.at)} ago` : ''
    rows.push([{ t: '  ' }, { t: clip(on, cols - 2 - len(age)), c: 'text' }, { t: age, c: 'dim' }])
  }
  return rows
}

function asks(line) {
  const a = line.asks
  const tool = a?.kind === 'permission' ? clean(a.tool) : ''
  const text = clean(a ? a.text : line.own?.waits)
  const label = tool ? `wants to use ${tool}${text ? ':' : ''}` : text ? 'asks:' : 'waits for your answer'
  return [[{ t: '  ' }, { t: label, c: 'needsYou' }, { t: text ? ` ${text}` : '', c: 'text' }]]
}

/** As many file names as one row holds, the rest as a count. */
function fileNames(files, width) {
  const names = (files?.list ?? []).map((p) => clean(p).replace(/^.*\/(?=.)/, ''))
  const more = files?.more ?? 0
  const text = (n) => {
    const left = names.length - n + more
    return names.slice(0, n).join(', ') + (left ? `${n ? ' and ' : ''}${left}${n ? ' more' : ' files'}` : '')
  }
  let n = names.length
  while (n > 1 && len(text(n)) > width) n--
  return clip(text(n), width)
}

function atWork(line, me, cols, now) {
  const rows = [...head(line, me, cols), ...words(line, cols, now)]
  const names = fileNames(line.files, cols - 2)
  const planned = (line.own?.files ?? []).map(clean).join(', ')
  const waits = clean(line.own?.waits)
  const age = waits && now - line.own.at > HOUR ? ` (${ageText(now - line.own.at)} ago)` : ''
  const notes = [
    names && [{ t: names, c: 'dim' }],
    waits && [{ t: `waits for ${clip(waits, cols - 12 - len(age))}${age}`, c: 'caution' }],
    line.landing && [{ t: 'about to land', c: 'caution' }],
  ].filter(Boolean)
  if (planned) rows.push([{ t: '  ' }, { t: `about to change ${planned}`, c: 'dim' }])
  return [...rows, ...flow(notes, cols)]
}

function quietRows(lines, hidden, me, cols, now) {
  const parts = lines.map((line) => {
    const tail = `  ${line.id === me ? 'this tab  ' : ''}since ${when(line.since, now)}`
    return [{ t: clip(clean(line.name), cols - 2 - len(tail)), c: 'text', b: true }, { t: tail, c: 'dim' }]
  })
  if (hidden) parts.push([{ t: `and ${hidden} more`, c: 'dim' }])
  return flow(parts, cols, 3)
}

function goalRows(goal, cols, now) {
  const speaker = goal.speaker ? `${clean(goal.speaker)} speaks to you` : ''
  const who = [(goal.members ?? []).map(clean).join(', '), speaker].filter(Boolean).join(' · ')
  const title = [{ t: 'On one goal:', c: 'Fable' }, { t: ` ${clean(goal.title)}`, c: 'text' }]
  const rows = !who ? [title]
    : widthOf(title) + 3 + len(who) <= cols ? [[...title, { t: '   ' }, { t: who, c: 'dim' }]]
      : [title, [{ t: '  ' }, { t: who, c: 'dim' }]]
  for (const a of goal.announcements ?? []) rows.push([{ t: '  ' }, { t: when(a.at, now), c: 'dim' }, { t: '  ' }, { t: clean(a.text), c: 'text' }])
  return rows
}

/**
 * The open sessions in three groups, then each shared goal. `me` is the id of the session that looks. Where there is
 * more than `maxRows` holds, quiet ones are left out first, then those at work, then goals, and waiting ones last.
 */
export function sessionsRows({ lines = [], goals = [], me }, cols, now, maxRows = Infinity) {
  const mine = [...lines].sort((a, b) => (b.id === me) - (a.id === me))
  const group = (state) => mine.filter((l) => l.state === state)
  const waits = group('waits'), work = group('work'), quiet = group('quiet')
  const shown = { quiet: quiet.length, work: work.length, goals: goals.length, waits: waits.length }

  const draw = () => {
    const right = `${lines.length} open`
    const rows = [[{ t: `${glyphs.mark} `, c: 'Fable' }, { t: 'Sessions', c: 'Fable', b: true },
      { t: ' '.repeat(Math.max(1, cols - len(right) - 10)) }, { t: right, c: 'dim' }]]
    const section = (title, c, all, n, draws) => {
      if (!all.length) return
      rows.push([], [{ t: title, c }], ...draws(all.slice(0, n), all.length - n))
    }
    const entries = (one) => (some, hidden) => [
      ...some.flatMap((l, i) => [...(i ? [[]] : []), ...one(l)]),
      ...(hidden ? [[{ t: `  and ${hidden} more`, c: 'dim' }]] : []),
    ]
    section(`${glyphs.needsYou} Waits on you`, 'needsYou', waits, shown.waits,
      entries((l) => [...head(l, me, cols, `since ${when(l.since, now)}`), ...words(l, cols, now), ...asks(l)]))
    section(`${glyphs.running} At work`, 'ok', work, shown.work, entries((l) => atWork(l, me, cols, now)))
    section(`${glyphs.stageNext} Quiet`, 'dim', quiet, shown.quiet, (some, hidden) => quietRows(some, hidden, me, cols, now))
    for (const goal of goals.slice(0, shown.goals)) rows.push([], ...goalRows(goal, cols, now))
    if (!lines.some((l) => l.id !== me)) rows.push([], [{ t: 'No other session is open', c: 'dim' }])
    return rows
  }

  let rows = draw()
  while (rows.length > maxRows) {
    // The first waiting one is never counted away: what does not fit under it is cut instead.
    const next = ['quiet', 'work', 'goals', 'waits'].find((k) => shown[k] > (k === 'waits' ? 1 : 0))
    if (!next) break
    shown[next]--
    rows = draw()
  }
  return rows.slice(0, maxRows).map((row) => fit(row, cols))
}
