// The list of every open session, as rows of spans for the mod's pane. Pure: no Node APIs, the mod imports it.
import { clip, len, padStart, unmarked } from './format.mjs'
import { glyphs } from './theme.mjs'

const HOUR = 3600_000
const MORE = 'More in a taller window'
const CLOSE = 'You can close these'
const UNSAID = 'has not said what it is on'
const CROWN = { t: ` ${glyphs.crown}`, c: 'caution' }
export const CANNOT_TELL = 'cannot tell whether it holds work'
// idle for this long, a session is one that would be listed to close
export const SETTLED = HOUR / 2
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Escape sequences (colour, title, link), then whatever control and text-direction characters are left.
const ESCAPES = /\x1b(\][^\x07\x1b]*(\x07|\x1b\\)?|\[[0-?]*[ -\/]*[@-~]|.)?/g
const CONTROLS = /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g
const STATES = {
  waits: { glyph: glyphs.needsYou, c: 'needsYou', word: 'waits on you' },
  work: { glyph: glyphs.running, c: 'ok', word: 'working' },
  idle: { glyph: glyphs.stageNext, c: 'dim', word: 'idle' },
}
// What a list too long for the pane gives up, smallest first; rows with no rank stay.
const PATH = 1, OLDER = 2, LATEST = 3, SECOND = 4, GAP = 5, BREAK = 6, IDLE = 400, WORK = 500, ASKING = 600

const clean = (s) => unmarked(s).replace(ESCAPES, '').replace(/\s/g, ' ').replace(CONTROLS, '').replace(/ {2,}/g, ' ').trim()
// the data gives a session with no name the start of its id
const named = (l) => (l.name === l.id.slice(0, 8) && clean(l.project) ? `${clean(l.project)}, no name` : clean(l.name))
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)
export const teamTitle = (title) => capital(clean(title))
const widthOf = (spans) => spans.reduce((n, s) => n + len(s.t), 0)
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
const dim = (t) => ({ t, c: 'dim' })
const plain = (t) => ({ t, c: 'text' })
const bold = (t) => ({ t, c: 'text', b: true })
const closable = (l) => l.state === 'idle' && l.close === true

/** A path whole, over rows of at most `width` columns: each ends after a "/" where it holds one, and joined they are the path. */
function pathRows(file, width) {
  const rows = []
  let rest = [...file]
  while (len(rest.join('')) > width) {
    let n = 1
    while (len(rest.slice(0, n + 1).join('')) <= width) n++
    const slash = rest.lastIndexOf('/', n - 1)
    rows.push(rest.splice(0, slash > 0 ? slash + 1 : n).join(''))
  }
  return [...rows, rest.join('')]
}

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

/** `left`, and `right` at the right edge, two columns apart at least. */
function edges(left, right, cols) {
  const some = fit(left, cols - widthOf(right) - 2)
  return [...some, { t: ' '.repeat(Math.max(2, cols - widthOf(some) - widthOf(right))) }, ...right]
}

/** The parts set `sep` apart on as many rows as they need, each further row indented. */
function wrap(parts, cols, sep, indent = 2) {
  const rows = []
  for (const part of parts) {
    // a part may be several spans that stay together
    const spans = [part].flat()
    const row = rows.at(-1)
    if (row && widthOf(row) + len(sep) + widthOf(spans) <= cols) row.push(dim(sep), ...spans)
    else {
      // the separator's mark stays at the end of the row it leaves
      if (row && sep.trim() && widthOf(row) + len(sep.trimEnd()) <= cols) row.push(dim(sep.trimEnd()))
      rows.push(row ? [{ t: ' '.repeat(indent) }, ...spans] : spans)
    }
  }
  return rows
}

const andList = (names) => (names.length > 1 ? [...names.slice(0, -2).map((n) => `${n},`), names.at(-2), 'and', names.at(-1)] : names)

/** A time of today as 14:02, else the day. */
function when(at, now) {
  const d = new Date(at), today = new Date(now)
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / (24 * HOUR))
  if (days <= 0) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return days === 1 ? 'yesterday' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

export function lasted(ms) {
  const min = Math.max(1, Math.floor(ms / 60_000))
  if (min < 60) return `${min} min`
  return min < 24 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} d`
}

function asks(line) {
  const a = line.asks
  const tool = a?.kind === 'permission' ? clean(a.tool) : ''
  const text = clean(a?.text)
  const label = tool ? `wants to use ${tool}${text ? ':' : ''}` : text ? 'asks:' : 'waits for your answer'
  return { label: { t: label, c: 'needsYou' }, text: text ? ` ${text}` : '', c: 'text' }
}

/** What a session is on; its own note and Claude Code's recap with their age once old. A stopped one's words are not its task. */
function onWhat(line, now, unsaid = UNSAID) {
  const on = clean(line.own?.on), recap = clean(line.recap?.text), said = line.state === 'idle' ? '' : clean(line.words)
  const aged = (at) => (now - at > HOUR ? `  ${lasted(now - at)} ago` : '')
  if (on) return { text: on, c: 'text', age: aged(line.own.onAt ?? line.own.at) }
  const title = clean(line.run?.title)
  if (title) return { text: title, c: 'text' }
  if (recap) return { text: recap, c: 'text', age: aged(line.recap.at) }
  return said ? { text: `“${said}”`, c: 'mid' } : { text: unsaid, c: 'dim' }
}

/** The start of `text` that fits `width`, ended between two words. */
function start(text, width) {
  const some = clip(text, width + 1)
  if (some === text) return text
  const cut = some.slice(0, -1)
  const space = cut.lastIndexOf(' ')
  return text[cut.length] !== ' ' && space > 0 ? cut.slice(0, space) : cut
}

/** `text` clipped, a quotation still closed. */
const shut = (text, width) => (len(text) > width && text.endsWith('”') ? `${clip(text, width - 1)}”` : clip(text, width))

/**
 * Words broken onto a second row where one does not hold them, `age` staying at their end: { rows, one }, `one` being
 * the single row for a pane with no room for two.
 */
function broken(width, { label, text, c, age = '' }) {
  const whole = (label?.t ?? '') + text
  const marked = (t) => (label ? [{ t: t.slice(0, label.t.length), c: label.c }, { t: t.slice(label.t.length), c }] : [{ t, c }]).filter((s) => s.t)
  const aged = (spans) => (age ? [...spans, dim(age)] : spans)
  const one = aged(marked(shut(whole, width - len(age))))
  // too narrow for two rows to read as anything
  if (len(whole) + len(age) <= width || width < 8) return { rows: [one], one }
  let first = start(whole, width)
  // the age is not left alone on a row
  if (first === whole) first = start(whole, len(whole) - 1)
  const rest = shut(whole.slice(first.length).trimStart(), width - len(age))
  return { rows: [marked(first.trimEnd()), aged([{ t: rest, c }])], one }
}

/** What an idle session would lose by closing, else ''. */
function holds(line) {
  if (line.asked) return 'its question to you is unanswered'
  if (line.pr) return `#${line.pr} is not merged yet`
  const changed = (line.files?.list?.length ?? 0) + (line.files?.more ?? 0)
  if (changed) return `${count(changed, 'changed file')} ${changed === 1 ? 'is' : 'are'} not on main`
  if (line.wakes) return 'it wakes by itself later'
  if (line.shells > 0) return 'a command is still running'
  const planned = line.own?.files?.length
  if (planned) return `it is about to change ${count(planned, 'file')}`
  return line.keep || (line.run ? 'its run is not finished' : '')
}

/** Whether a settled session is kept from those to close only because that could not be told. */
export const cannotTell = (line, now) => line.state === 'idle' && !!line.unsure && now - line.since >= SETTLED && !holds(line)

function head(line, name, me, cols, now, speaks) {
  const state = STATES[line.state] ?? STATES.idle
  const right = [{ t: state.word, c: state.c }, dim(`  ${padStart(lasted(now - line.since), 6)}`)]
  let room = cols - widthOf(right) - 6
  const least = Math.min(len(name), 12)
  const tab = line.id === me && room - 10 >= least ? '  this tab' : ''
  const agents = line.agents > 0 ? `${count(line.agents, 'agent')}   ` : ''
  // the count of agents gives way before "this tab" does
  if (agents && (tab || line.id !== me) && room - len(tab) - len(agents) >= least) {
    right.unshift(dim(agents))
    room -= len(agents)
  }
  const crown = speaks && len(name) + len(CROWN.t) <= room - len(tab) ? [CROWN] : []
  return edges([{ t: '  ' }, { t: `${state.glyph} `, c: state.c }, bold(clip(name, room - len(tab))), ...crown, ...(tab ? [dim(tab)] : [])], right, cols)
}

/** The rows of words that may take two, the second one droppable. */
function rowsOf(indent, width, words, rank, again = SECOND) {
  const { rows: [first, second], one } = broken(width, words)
  const top = { row: [{ t: indent }, ...first], rank }
  return second ? [top, { row: [{ t: indent }, ...second], rank: again, short: { of: top, row: [{ t: indent }, ...one] } }] : [top]
}

/** A session's rows, the name's first. */
function entry(line, name, me, cols, now, speaks) {
  const run = clean(line.run?.stage) && clean(`LCW · ${line.run.stage}${line.run.progress ? `, ${line.run.progress}` : ''}`)
  const waits = line.state !== 'waits' && clean(line.own?.waits)
  const kept = line.state === 'idle' ? holds(line) : line.pr ? `#${line.pr} is not merged yet` : ''
  // sooner than that it would not be offered for closing, so there is nothing to keep it from
  const held = kept && line.state === 'idle' && now - line.since >= SETTLED ? `keep it: ${kept}` : kept
  const under = [
    onWhat(line, now),
    line.state === 'waits' && asks(line),
    line.landing && { text: 'about to land', c: 'caution' },
    waits && { text: `waits for ${waits}`, c: 'caution' },
    run && { text: run, c: 'Opus' },
    held && { text: held, c: 'caution' },
    cannotTell(line, now) && { text: CANNOT_TELL, c: 'dim' },
  ].filter(Boolean)
  const tier = { work: WORK, idle: IDLE }[line.state]
  return [
    { row: head(line, name, me, cols, now, speaks) },
    // a question is the last to be cut
    ...under.flatMap((words, i) => rowsOf('    ', cols - 4, words, tier && tier - i, line.state === 'waits' ? ASKING : SECOND)),
  ]
}

/** A waiting session in one row: its name, what it asks, and how long. */
function waitsRow(line, name, speaks, cols, since) {
  const most = Math.min(cols - 14, Math.max(12, Math.floor(cols / 3)))
  const crown = speaks && len(name) <= most ? [CROWN] : []
  const left = [{ t: '  ' }, { t: `${glyphs.needsYou} `, c: 'needsYou' }, bold(clip(name, most)), ...crown, { t: '  ' }, ...broken(Infinity, asks(line)).one]
  return since ? edges(left, [dim(since)], cols) : left
}

/**
 * The teams and their members, those on no team, then those that can be closed, each as its sessions. `short` gives a
 * member's name without a prefix all of its team share.
 */
function sorted(lines, goals, me) {
  const mine = [...lines].sort((a, b) => (b.id === me) - (a.id === me))
  const byId = new Map(mine.map((l) => [l.id, l]))
  const names = new Map(mine.map((l) => [l.id, named(l)]))
  const placed = new Set()
  const order = Object.keys(STATES)
  const teams = []
  for (const goal of goals) {
    const members = (goal.members ?? []).map((m) => byId.get(m.id)).filter(Boolean)
    if (!members.length) continue
    const prefix = /^.*?: (?=.)/.exec(named(members[0]))?.[0] ?? ''
    const shared = members.every((l) => named(l).startsWith(prefix) && named(l).length > prefix.length)
    const short = (name) => (shared && name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name)
    const first = members.filter((l) => !placed.has(l.id))
    const elsewhere = members.filter((l) => placed.has(l.id)).map((l) => short(named(l)))
    for (const l of first) { placed.add(l.id); names.set(l.id, short(names.get(l.id))) }
    teams.push({
      // the goal gives its speaker by name
      lead: (goal.members ?? []).find((m) => m.name === goal.speaker)?.id,
      title: teamTitle(goal.title), size: members.length, speaker: short(clean(goal.speaker)),
      file: goal.chatterFile, chatter: (goal.chatter ?? []).map((c) => ({ ...c, by: short(clean(c.by)) })),
      members: first, all: members.map((l) => ({ l, name: short(named(l)) })), elsewhere,
      above: first.filter((l) => !closable(l)).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)),
    })
  }
  const alone = mine.filter((l) => !placed.has(l.id))
  return {
    mine, teams, alone, name: (l) => names.get(l.id), speakers: new Set(teams.map((t) => t.lead)),
    // the idle one that stopped last comes first among the idle
    own: alone.filter((l) => !closable(l)).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.state === 'idle' ? b.since - a.since : 0)),
    done: lines.filter(closable),
  }
}

/** The whole list; with `oneRow`, only a row for each session under its heading. */
function listed({ teams, own, done, name, speakers }, me, cols, now, oneRow) {
  const out = []
  const add = (row, rank) => out.push({ row, rank })
  const gap = (rank = GAP) => { if (!oneRow) add([], rank) }
  const sessions = (some, lead) => some.forEach((l, i) => {
    const speaks = l.id === lead
    if (i) gap()
    if (!oneRow) out.push(...entry(l, name(l), me, cols, now, speaks))
    else add(l.state === 'waits' ? waitsRow(l, name(l), speaks, cols, lasted(now - l.since)) : head(l, name(l), me, cols, now, speaks))
  })
  for (const team of teams) {
    gap(BREAK)
    const size = count(team.size, 'member')
    add(edges([dim('Team  '), { t: team.title, c: 'Fable', b: true }], [dim(size)], cols))
    if (team.speaker && !oneRow) add([{ t: `${glyphs.crown} `, c: 'caution' }, dim(`${team.speaker} speaks to you`)])
    if (team.above.length) { gap(); sessions(team.above, team.lead) }
    const gone = team.members.filter(closable).map(name)
    const sentence = (words) => wrap(words.join(' ').split(' ').map(dim), cols - 2, ' ', 0).forEach((r) => add([{ t: '  ' }, ...r]))
    if (gone.length) { gap(); sentence([...andList(gone), gone.length > 1 ? 'are' : 'is', `done: see "${CLOSE}"`]) }
    if (team.elsewhere.length) { gap(); sentence([...andList(team.elsewhere), team.elsewhere.length > 1 ? 'are' : 'is', 'also on it, listed above']) }
    if (team.chatter.length && !oneRow) {
      gap(LATEST)
      add([{ t: '  ' }, dim('Latest from the team')], LATEST)
      team.chatter.forEach((c, i) => {
        const at = `${when(c.at, now)}  `
        // a writer who begins with its own name is not named twice
        const said = clean(c.text), named = `${c.by}: `
        const { rows } = broken(cols - 4 - len(at), { text: said.startsWith(named) ? said : named + said, c: 'text' })
        rows.forEach((row, n) => add([{ t: '    ' }, n ? { t: ' '.repeat(len(at)) } : dim(at), ...row], i ? OLDER : LATEST))
      })
      if (team.file) for (const t of ['All of it:', ...pathRows(team.file, Math.max(1, cols - 4))]) add([dim(`    ${t}`)], PATH)
    }
  }
  if (own.length) {
    gap(BREAK)
    if (teams.length) {
      add(edges([bold('On their own')], [dim(count(own.length, 'session'))], cols))
      gap()
    }
    sessions(own)
  }
  if (done.length) {
    gap(BREAK)
    add(edges([{ t: '✓ ', c: 'insight' }, { t: CLOSE, c: 'insight', b: true }], [dim('no open work found')], cols))
    gap()
    const crownWidth = (l) => (speakers.has(l.id) ? len(CROWN.t) : 0)
    const widest = Math.min(16, Math.max(...done.map((l) => len(name(l)) + crownWidth(l))))
    const times = done.map((l) => lasted(now - l.since))
    const time = Math.max(...times.map(len))
    done.forEach((l, i) => {
      const right = [dim(`idle  ${padStart(times[i], time)}`)]
      const who = clip(name(l), cols - widthOf(right) - 4)
      const crown = speakers.has(l.id) && len(name(l)) + len(CROWN.t) <= cols - widthOf(right) - 4 ? [CROWN] : []
      const left = [{ t: '  ' }, bold(who), ...crown, { t: ' '.repeat(Math.max(2, widest + 2 - len(who) - widthOf(crown))) }]
      const at = widthOf(left)
      // one to close shows no age, and never the person's words
      const words = { ...onWhat({ ...l, words: null }, now, 'has not said what it was on'), age: '' }
      const { rows: [first, second], one } = broken(cols - at - widthOf(right) - 2, words)
      const row = (spans) => edges([...left, ...spans], right, cols)
      const top = { row: row(oneRow || !second ? one : first) }
      out.push(top)
      if (second && !oneRow) out.push({ row: [{ t: ' '.repeat(at) }, ...second], rank: SECOND, short: { of: top, row: row(one) } })
    })
  }
  return out
}

/** The list as names only; `tight` marks those that can be closed where they stand, for a pane with no row for their own. */
function packed({ mine, teams, alone, done, name, speakers }, cols, tight) {
  const rows = mine.filter((l) => l.state === 'waits').map((l) => waitsRow(l, name(l), speakers.has(l.id), cols))
  const named = (label, people, speaks) => {
    if (!people.length) return
    const parts = people.map(({ l, name: n }) => {
      const who = (tight && closable(l) ? '✓' : '') + n
      const crown = speaks(l.id) && len(who) + len(CROWN.t) <= cols - 4 ? [CROWN] : []
      return [bold(clip(who, cols - 4)), ...crown]
    })
    const found = wrap([...label, ...parts], cols, ', ')
    // the label runs into the first name, with no comma
    if (found[0].length > 1) found[0].splice(1, 1, { t: ' ' })
    rows.push(...found)
  }
  const any = (id) => speakers.has(id)
  for (const t of teams) named([{ t: `Team ${clip(t.title, tight ? 16 : cols - 7)}:`, c: 'Fable' }], t.all, (id) => id === t.lead)
  const people = (some) => some.map((l) => ({ l, name: name(l) }))
  named([dim(teams.length ? 'On their own:' : 'Open:')], people(tight ? alone : alone.filter((l) => !closable(l))), any)
  if (!tight) named([{ t: `✓ ${CLOSE}:`, c: 'insight' }], people(done), any)
  return rows
}

/** Drops rows by rank until `max` hold them, the lowest first; true where more than space between them went. */
function shorten(rows, max) {
  let lost = false
  for (const rank of [...new Set(rows.map((r) => r.rank).filter(Boolean))].sort((a, b) => a - b)) {
    for (let i = rows.length - 1; i >= 0 && rows.length > max; i--) {
      if (rows[i].rank !== rank) continue
      // the chatter goes by the whole block, so no heading is left without one
      if (rank <= LATEST) rows.splice(0, rows.length, ...rows.filter((r) => r.rank !== rank))
      else {
        const [{ short }] = rows.splice(i, 1)
        // the row above then says that it was cut
        if (short) short.of.row = short.row
      }
      lost ||= rank !== GAP && rank !== BREAK
      if (rank <= LATEST) break
    }
  }
  return lost
}

/**
 * The open sessions by team, then those on their own, then those that can be closed. `me` is the id of the session
 * that looks. Where there is more than `maxRows` holds, the list gives up detail, and last keeps only the names.
 */
export function sessionsRows({ lines = [], goals = [], me }, cols, now, maxRows = Infinity) {
  const list = sorted(lines, goals, me)
  const top = edges([{ t: `${glyphs.mark} `, c: 'Fable' }, { t: 'Sessions', c: 'Fable', b: true }], [dim(`${lines.length} open`)], cols)
  const of = (state) => lines.filter((l) => l.state === state && !closable(l)).length
  const counts = [
    [of('waits'), of('waits') === 1 ? 'waits on you' : 'wait on you', 'needsYou'], [of('work'), 'working', 'ok'],
    [of('idle'), 'idle', 'text'], [list.done.length, 'you can close', 'insight'],
  ].filter(([n]) => n).map(([n, word, c]) => ({ t: `${n} ${word}`, c }))
  const alone = lines.some((l) => l.id !== me) ? [] : [{ row: [], rank: GAP }, { row: [dim('No other session is open')] }]

  const full = (oneRow) => [
    { row: top }, ...wrap(counts, cols, ' · ', 0).map((row) => ({ row })),
    ...listed(list, me, cols, now, oneRow), ...alone,
  ]
  let found = full(false)
  let lost = shorten(found, maxRows)
  let rows = found.map((r) => r.row)
  if (rows.length > maxRows) {
    lost = true
    rows = full(true).map((r) => r.row)
    if (rows.length > maxRows) rows = [top, ...packed(list, cols, false)]
    if (rows.length > maxRows) {
      rows = packed(list, cols, true)
      if (rows.length < maxRows) rows.unshift(top)
    }
  }
  if (lost && rows.length < maxRows) rows.push([dim(MORE)])
  return rows.slice(0, maxRows).map((row) => fit(row, cols))
}
