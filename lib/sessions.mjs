// The list of every open session, as rows of spans for the mod's pane. Pure: no Node APIs, the mod imports it.
import { ageText, clip, len } from './format.mjs'
import { glyphs } from './theme.mjs'

const HOUR = 3600_000
const MORE = 'More in a taller window'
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
function words(line, cols, now, keep = () => true) {
  const rows = []
  const said = keep('words') ? clean(line.words) : ''
  if (said) rows.push([{ t: '  ' }, { t: `“${clip(said, cols - 4)}”`, c: 'mid' }])
  const on = keep('own') ? clean(line.own?.on) : ''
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

/** A session at work in one row: its name, then its stage and agents, or where it has none the start of the words. */
function atWorkShort(line, me, cols) {
  const [row] = head(line, me, Infinity)
  const said = clean(line.words)
  const room = cols - widthOf(row) - 2
  if (row.length === (line.id === me ? 4 : 2) && said && room > 8) row.push({ t: '  ' }, { t: `“${clip(said, room - 2)}”`, c: 'mid' })
  return [row]
}

function atWork(line, me, cols, now, keep) {
  if (!keep('words')) return atWorkShort(line, me, cols)
  const rows = [...head(line, me, cols), ...words(line, cols, now, keep)]
  const names = keep('files') ? fileNames(line.files, cols - 2) : ''
  const planned = keep('own') ? (line.own?.files ?? []).map(clean).join(', ') : ''
  const waits = keep('own') ? clean(line.own?.waits) : ''
  const age = waits && now - line.own.at > HOUR ? ` (${ageText(now - line.own.at)} ago)` : ''
  const notes = [
    names && [{ t: names, c: 'dim' }],
    waits && [{ t: `waits for ${clip(waits, cols - 12 - len(age))}${age}`, c: 'caution' }],
    line.landing && [{ t: 'about to land', c: 'caution' }],
  ].filter(Boolean)
  if (planned) rows.push([{ t: '  ' }, { t: `about to change ${planned}`, c: 'dim' }])
  return [...rows, ...flow(notes, cols)]
}

function quietRows(lines, me, cols, now) {
  const parts = lines.map((line) => {
    const tail = `  ${line.id === me ? 'this tab  ' : ''}since ${when(line.since, now)}`
    return [{ t: clip(clean(line.name), cols - 2 - len(tail)), c: 'text', b: true }, { t: tail, c: 'dim' }]
  })
  return flow(parts, cols, 3)
}

/** Gives a name without its repository, unless another of `names` would then read the same. */
function shortener(names) {
  const bare = (name) => name.replace(/^.*?: (?=.)/, '')
  const all = [...new Set(names)]
  return (name) => (all.some((other) => other !== name && bare(other) === bare(name)) ? name : bare(name))
}

function goalRows(goal, cols, now, oneRow) {
  const members = (goal.members ?? []).map(clean), spoken = clean(goal.speaker)
  const short = shortener([...members, spoken].filter(Boolean))
  const speaker = spoken ? `${short(spoken)} speaks to you` : ''
  const who = [members.map(short).join(', '), speaker].filter(Boolean).join(' · ')
  const title = [{ t: 'On one goal:', c: 'Fable' }, { t: ` ${clean(goal.title)}`, c: 'text' }]
  const rows = !who ? [title]
    : oneRow || widthOf(title) + 3 + len(who) <= cols ? [[...title, { t: '   ' }, { t: who, c: 'dim' }]]
      : [title, [{ t: '  ' }, { t: who, c: 'dim' }]]
  for (const a of goal.announcements ?? []) rows.push([{ t: '  ' }, { t: when(a.at, now), c: 'dim' }, { t: '  ' }, { t: clean(a.text), c: 'text' }])
  return rows
}

/** A waiting session in one row: its name, what it asks, and at the right edge since when. */
function waitsShort(line, cols, since) {
  const name = { t: clip(clean(line.name), cols - len(since) - 4), c: 'text', b: true }
  const row = fit([{ t: '  ' }, name, ...asks(line)[0]], cols - len(since) - 2)
  return [[...row, { t: ' '.repeat(Math.max(2, cols - widthOf(row) - len(since))) }, { t: since, c: 'dim' }]]
}

/** A group's heading and its names on one row, going on to further rows where they do not fit. */
function namedRows(title, c, names, hidden, cols) {
  const rows = [[{ t: `${title}:`, c }]]
  const parts = hidden ? [...names, { t: `and ${hidden} more`, c: 'dim' }] : names
  parts.forEach((part, i) => {
    let row = rows.at(-1)
    const comma = i && !(hidden && i === names.length)
    const sep = !i ? ' ' : comma ? ', ' : ' '
    // the last cell is kept for the comma that stays behind when the next name wraps
    if (i && widthOf(row) + len(sep) + len(part.t) + 1 > cols) {
      if (comma) row.push({ t: ',', c: 'dim' })
      rows.push(row = [{ t: '  ' }])
    } else row.push({ t: sep, c: 'dim' })
    row.push(part)
  })
  return rows
}

/**
 * The open sessions in three groups, then each shared goal. `me` is the id of the session that looks. Where there is
 * more than `maxRows` holds, the entries get shorter first; then each group is only its names.
 */
export function sessionsRows({ lines = [], goals = [], me }, cols, now, maxRows = Infinity) {
  const mine = [...lines].sort((a, b) => (b.id === me) - (a.id === me))
  const group = (state) => mine.filter((l) => l.state === state)
  const waits = group('waits'), work = group('work'), quiet = group('quiet')
  const short = { announcements: Infinity, entryGaps: false, goals: false, sectionGaps: false, waits: false }
  const cut = new Set()
  const keeps = (line) => (part) => !cut.has(`${part} ${line.id}`)
  const gap = () => (short.sectionGaps ? [] : [[]])

  const right = `${lines.length} open`
  const top = [{ t: `${glyphs.mark} `, c: 'Fable' }, { t: 'Sessions', c: 'Fable', b: true },
    { t: ' '.repeat(Math.max(1, cols - len(right) - 10)) }, { t: right, c: 'dim' }]
  const alone = lines.some((l) => l.id !== me) ? null : [{ t: 'No other session is open', c: 'dim' }]
  const titles = { waits: [`${glyphs.needsYou} Waits on you`, 'needsYou'], work: [`${glyphs.running} At work`, 'ok'], quiet: [`${glyphs.stageNext} Quiet`, 'dim'] }

  const draw = () => {
    const rows = [top]
    const section = ([title, c], some, draws) => {
      if (some.length) rows.push(...gap(), [{ t: title, c }], ...draws(some))
    }
    const entries = (one) => (some) => some.flatMap((l, i) => [...(i && !short.entryGaps ? [[]] : []), ...one(l)])
    section(titles.waits, waits, entries((l) => {
      const since = `since ${when(l.since, now)}`
      return short.waits ? waitsShort(l, cols, since) : [...head(l, me, cols, since), ...words(l, cols, now, keeps(l)), ...asks(l)]
    }))
    section(titles.work, work, entries((l) => atWork(l, me, cols, now, keeps(l))))
    section(titles.quiet, quiet, (some) => quietRows(some, me, cols, now))
    goals.forEach((goal, i) => {
      const some = { ...goal, announcements: (goal.announcements ?? []).slice(0, short.announcements) }
      rows.push(...(i && short.goals ? [] : gap()), ...goalRows(some, cols, now, short.goals))
    })
    if (alone) rows.push(...gap(), alone)
    return rows
  }

  // What a list too long for the pane gives up, in this order and no further than the room needs.
  const idlest = [...work].sort((a, b) => a.since - b.since)
  const drop = (part, some) => some.map((l) => () => cut.add(`${part} ${l.id}`))
  const steps = [
    () => { short.announcements = 1 },
    () => { short.announcements = 0 },
    ...drop('files', idlest),
    ...drop('own', [...idlest, ...waits]),
    ...drop('words', [...idlest, ...waits]),
    () => { short.entryGaps = true },
    () => { short.goals = true },
    () => { short.sectionGaps = true },
    () => { short.waits = true },
  ]
  let rows = draw()
  while (rows.length > maxRows && steps.length) {
    steps.shift()()
    rows = draw()
  }

  // The last form: every session by name, then whatever the rows left over still hold.
  const byName = () => {
    const shorten = shortener(lines.map((l) => clean(l.name)))
    const named = (l) => {
      const tab = l.id === me ? ' (this tab)' : ''
      return { t: clip(shorten(clean(l.name)), cols - 18 - len(tab)) + tab, c: 'text', b: true }
    }
    const groups = Object.entries({ waits, work, quiet }).filter(([, some]) => some.length)
    const kept = groups.map(([, some]) => some.length)
    const blocks = () => groups.map(([state, some], i) => namedRows(...titles[state], some.slice(0, kept[i]).map(named), some.length - kept[i], cols))
    let found = blocks()
    while (1 + found.flat().length > maxRows) {
      const i = kept.findLastIndex((n) => n > 1)
      if (i < 0) break
      kept[i]--
      found = blocks()
    }
    let free = maxRows - 1 - found.flat().length
    const asked = waits.slice(0, waits.length ? Math.max(0, Math.min(kept[0], free)) : 0).map((l) =>
      [{ t: '  ' }, ...(waits.length > 1 ? [{ t: `${shorten(clean(l.name))} `, c: 'text' }] : []), ...asks(l)[0].slice(1)])
    free -= asked.length
    if (waits.length) found[0].push(...asked)
    const rows = [top, ...found.flat()]
    if (alone && free > 0) { rows.push(alone); free-- }
    // the last free row says how many goals are not shown
    const room = goals.length > free ? free - 1 : goals.length
    const some = goals.slice(0, Math.max(0, room)).flatMap((goal) => goalRows({ ...goal, announcements: [] }, cols, now, true))
    rows.push(...some)
    const missing = goals.length - some.length
    if (free > some.length) {
      if (missing) rows.push([{ t: `${count(missing, 'goal')} more: make the window taller`, c: 'dim' }])
      else if (detail) rows.push([{ t: MORE, c: 'dim' }])
    }
    return rows
  }

  const has = { files: (l) => l.files?.list?.length || l.files?.more, own: (l) => l.own?.on || l.own?.files?.length, words: (l) => clean(l.words) }
  const lost = () => goals.some((g) => (g.announcements?.length ?? 0) > short.announcements)
    || [...work, ...waits].some((l) => Object.keys(has).some((part) => cut.has(`${part} ${l.id}`) && has[part](l)))
  const detail = goals.some((g) => g.announcements?.length) || lines.some((l) => Object.values(has).some((of) => of(l)))
  if (rows.length > maxRows) rows = byName()
  else if (rows.length < maxRows && lost()) rows.push([{ t: MORE, c: 'dim' }])
  return rows.slice(0, maxRows).map((row) => fit(row, cols))
}
