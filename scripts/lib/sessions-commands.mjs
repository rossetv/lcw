// lcw sessions, line and goal: what the sessions open on this computer see of each other. None needs a run.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ageText, calledBy, stamp, unmarked, unsigned } from '../../lib/format.mjs'
import { idName } from '../../lib/key.mjs'
import { isWhip, whipFile } from '../../lib/whip.mjs'
import { chatterFile, decisions, endedGoal, entry, everyLine, everyTeam, goals, goalsOf, joinGoal, leaveGoal, openGoal, say, speak, strike } from './goals.mjs'
import { messagesFile } from './message-log.mjs'
import { landingStands, mainAt, openLines, ownOf, repositoryOf, writeOwn } from './lines.mjs'
import { CANNOT_TELL, cannotTell, lasted, SETTLED } from '../../lib/sessions.mjs'
import { inView, latest, mark, markRead, newest, ON_MOST, standing, tell } from './news.mjs'
import { messageHolding, namesFile, sessionsNamed, transcript } from './said.mjs'
import { sessionIdentity } from './quota-session.mjs'
import { forgetReads, home, mainCheckout, readJson } from './store.mjs'

const SHOW_MOST = 20
const HOLDS_MOST = 60
const TEAMS_MOST = 20
const FILES_SHOWN = 5
const HOUR = 60 * 60_000
const STATES = { waits: 'waiting on the person', work: 'working', idle: 'idle' }
const GROUPS = [['waits', 'Waits on the person'], ['work', 'At work'], ['idle', 'Idle']]

const clean = (text, most = 240) => {
  const all = [...unmarked(text).replace(/[\s\p{Cc}]+/gu, ' ').trim()]
  return all.length > most ? `${all.slice(0, most - 1).join('')}…` : all.join('')
}
const ago = (at, now) => `${ageText(now - at)} ago`
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
// a goal no line was said in since its text began to be written has none yet
const written = (file) => (fs.existsSync(file) ? file : null)
const chatterKept = (file) => (file ? [`Chatter between its members, whole, to read: ${file}`] : [])
const homeShort = (file) => (file?.startsWith(os.homedir() + path.sep) ? `~${file.slice(os.homedir().length)}` : file)

/** The open sessions as this one sees them: its own line, its name in a goal, and who is still open. */
function look({ sessionId, cwd }, want = []) {
  const lines = openLines({ want })
  const identity = sessionId ? sessionIdentity(sessionId) : null
  const identities = new Map(lines.map((l) => [l.id, sessionIdentity(l.id)]))
  const mine = lines.find((l) => l.id === sessionId) ?? lines.find((l) => identity && identities.get(l.id) === identity)
  const open = new Map(lines.flatMap((l) => [[l.id, l], [identities.get(l.id), l]]))
  let repo = mine?.repo
  if (!repo) try { repo = mainCheckout(cwd) } catch {}
  const who = identity ? { id: identity, name: mine?.name ?? sessionId.slice(0, 8) } : null
  const live = (id) => id === identity || open.has(id)
  const nameOf = (member) => open.get(member.id)?.name ?? clean(member.name, 40)
  return { lines, mine, repo, who, live, open, nameOf }
}

const needWho = (seen, fail) => seen.who ?? fail('this needs a session: run it inside Claude Code, or name one with --session <id>')

/** A line as another session may see it: no text of a box, and of another repository only how many files, and no recap. */
function seenLine(line, seen) {
  const here = line === seen.mine || (!!line.repo && line.repo === seen.repo)
  const files = (list, more = 0) => (here ? { list, more } : { count: list.length + more })
  const { id, name, project, state, since, words, asks, own, agents, shells, run, landing, pr, close, keep, asked, wakes, recap, unsure } = line
  return {
    id, name, project, state, since, words,
    asks: asks && { kind: asks.kind, tool: asks.tool },
    own: own && { ...own, on: clean(own.on), waits: clean(own.waits), files: own.files.length ? files(own.files) : null },
    files: line.files && files(line.files.list, line.files.more),
    agents, shells, run, landing, pr, close, keep, asked, wakes, recap: here && recap ? { ...recap, text: clean(recap.text) } : null, unsure,
  }
}

const fileText = (files) => {
  if (files.count !== undefined) return many(files.count, 'file')
  const more = Math.max(0, files.list.length - FILES_SHOWN) + files.more
  return `${files.list.slice(0, FILES_SHOWN).map((f) => clean(f)).join(', ')}${more ? ` and ${more} more` : ''}`
}
const some = (files) => files && (files.count ?? files.list.length + files.more) > 0

/** One session's line as text. */
function describe(line, seen, now) {
  const l = seenLine(line, seen)
  const project = l.project && !l.name.toLowerCase().startsWith(l.project.toLowerCase()) ? `, ${l.project}` : ''
  const rows = [`- ${l.name}${line === seen.mine ? ' (this session)' : ''}${project}: ${STATES[l.state]} for ${lasted(now - l.since)}`]
  const add = (text) => rows.push(`    ${text}`)
  // the person's first words say little of a session once it has stopped, or once it says itself what it is on
  if (!l.own?.on && l.run?.title) add(`its run is titled: "${l.run.title}"`)
  else if (!l.own?.on && l.recap) add(`its recap: "${l.recap.text}" (${lasted(now - l.recap.at)} ago)`)
  else if (!l.own?.on && l.state === 'idle') add('has not said what it was on')
  else if (!l.own?.on && l.words) add(`the person last wrote there: "${l.words}"`)
  const own = l.own && [
    l.own.on && `on: ${l.own.on}${now - l.own.onAt > HOUR ? ` (said ${lasted(now - l.own.onAt)} ago)` : ''}`,
    some(l.own.files) && `about to change: ${fileText(l.own.files)}`,
    l.own.waits && `waits for: ${l.own.waits}`,
  ].filter(Boolean)
  if (own?.length) add(own.join('; '))
  if (l.asks?.kind === 'permission') add(`asks leave to use ${l.asks.tool ?? 'a tool'}`)
  else if (l.asks) add('asks the person something')
  if (some(l.files)) add(`changed, not on main: ${fileText(l.files)}`)
  const doing = [
    l.agents > 0 && `${many(l.agents, 'agent')} at work`,
    l.shells > 0 && 'a command is still running',
    l.run && `run: ${l.run.stage}${l.run.progress ? `, ${l.run.progress}` : ''}`,
    l.landing && 'about to land',
  ].filter(Boolean)
  if (doing.length) add(doing.join('; '))
  if (l.close) add('can be closed: idle, holds nothing')
  if (l.keep) add(now - l.since >= SETTLED ? `keep it: ${l.keep}` : l.keep)
  if (cannotTell(line, now)) add(CANNOT_TELL)
  return rows.join('\n')
}

const openMembers = (goal, seen) => goal.members.filter((m) => seen.live(m.who.id))

/** A goal with its open members' names; a speaker who has ended is nobody. */
function goalFacts(goal, seen) {
  const speaker = goal.speaker && seen.live(goal.speaker.id) ? seen.nameOf(goal.speaker) : null
  return { name: goal.slug, title: unmarked(goal.title), members: openMembers(goal, seen).map((m) => seen.nameOf(m.who)), speaker }
}
const speakerText = (speaker) => (speaker ? `${speaker} speaks to the person` : 'nobody speaks to the person')

const PANE_FIELDS = ['id', 'name', 'project', 'state', 'since', 'words', 'asks', 'own', 'files', 'agents', 'shells', 'run', 'landing', 'pr', 'close', 'keep', 'asked', 'wakes', 'recap', 'unsure']

const shortName = (name) => name.replace(/^.*?: (?=.)/, '')

/** Whether a text names a session, by its whole name or the part after its project's, as a whole word. */
function namesIt(text, name) {
  const either = [name, shortName(name)].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return new RegExp(`(?<![\\p{L}\\p{N}_])(${either})(?![\\p{L}\\p{N}_])`, 'iu').test(text)
}

/** Gives each idle session that others still need `keep`, why, and takes it off those to close. */
function keepNeeded(seen, open) {
  const whip = readJson(whipFile(home()))
  const keep = (line, why) => { if (line.state === 'idle' && !line.keep) Object.assign(line, { keep: why, close: false }) }
  for (const line of seen.lines) {
    if (isWhip(whip, line.id)) keep(line, 'it watches the other sessions')
    const waiter = seen.lines.find((l) => l !== line && l.own?.waits && namesIt(l.own.waits, line.name))
    if (waiter) keep(line, `${shortName(waiter.name)} waits for it`)
  }
  // one kept here may in turn keep the speaker of another goal
  for (let more = true; more;) {
    more = false
    for (const goal of open) {
      const speaker = goal.speaker && seen.open.get(goal.speaker.id)
      if (!speaker || speaker.state !== 'idle' || speaker.keep) continue
      const needed = openMembers(goal, seen).some((m) => {
        const member = seen.open.get(m.who.id)
        return !!member && member !== speaker && member.close !== true && !isWhip(whip, member.id)
      })
      if (needed) {
        keep(speaker, 'it speaks to you for its team')
        more = true
      }
    }
  }
}

export function sessions({ flags, sessionId, cwd, now }) {
  const quick = !!flags.pane && !!flags.quick
  const seen = look({ sessionId, cwd }, quick ? [] : ['files', 'agents', 'shells'])
  const open = goals({ live: seen.live })
  // a quick look cannot tell who could be closed: the mod keeps what the last whole one told
  if (!quick) keepNeeded(seen, open)
  if (flags.pane) {
    return JSON.stringify({
      me: seen.mine?.id ?? sessionId,
      lines: seen.lines.map((l) => Object.fromEntries(PANE_FIELDS.map((k) => [k, l[k]]))),
      goals: open.map((goal) => {
        const { title, speaker } = goalFacts(goal, seen)
        // by the line's id, which a member's own may not be
        const members = openMembers(goal, seen).map((m) => ({ id: seen.open.get(m.who.id)?.id ?? m.who.id, name: seen.nameOf(m.who) }))
        return { title, members, speaker, chatterFile: homeShort(written(chatterFile(goal))), chatter: standing(goal).slice(-2).reverse().map((l) => ({ at: Date.parse(l.at), by: seen.nameOf(l.by), text: l.text })) }
      }),
    })
  }
  if (flags.json) {
    return JSON.stringify({ me: seen.mine?.id ?? sessionId, lines: seen.lines.map((l) => seenLine(l, seen)), goals: open.map((g) => goalFacts(g, seen)) })
  }
  const mineFirst = [...seen.lines].sort((a, b) => (b === seen.mine) - (a === seen.mine))
  const parts = GROUPS.flatMap(([state, title]) => {
    const of = mineFirst.filter((l) => l.state === state)
    return of.length ? [[title, ...of.map((l) => describe(l, seen, now))].join('\n')] : []
  })
  if (open.length) {
    parts.push(['Open goals (lcw goal join <name>)', ...open.map((goal) => {
      const g = goalFacts(goal, seen)
      const file = written(chatterFile(goal))
      return `- ${g.name}: "${clean(g.title)}"; ${g.members.join(', ')}; ${speakerText(g.speaker)}${file ? `; all of it: ${file}` : ''}`
    })].join('\n'))
  }
  return parts.join('\n\n') || 'No session is open.'
}

const LINE_USAGE = 'Usage: lcw line ["<what I am on>"] [--files a,b] [--waits "<for what>"] [--person] [--landing] [--clear]'

export async function line({ words, flags, sessionId, cwd, now, fail }) {
  const on = words.length ? clean(words.join(' ')) : undefined
  const { files, waits, person, landing, clear } = flags
  const writes = [on, files, waits, landing, clear].some((v) => v !== undefined)
  if (clear && [on, files, waits, landing].some((v) => v !== undefined)) fail(`--clear goes alone. ${LINE_USAGE}`)
  // --person is still taken, so that no call fails on it, and marks nothing
  const hint = person ? '\nTo put it to the person: lcw ask "<question>"' : ''
  if (!sessionId) fail('this needs a session: run it inside Claude Code, or name one with --session <id>')
  const identity = sessionIdentity(sessionId)
  const ids = [...new Set([sessionId, identity])]

  if (writes) {
    const was = ownOf(ids) ?? {}
    const standing = landingStands(was, now)
    // of the session's own repository wherever its shell is, or of the shell's where it started in none
    const main = landing && !standing ? mainAt(repositoryOf(sessionId) ?? cwd) : null
    const next = clear ? null : {
      on: on ?? was.on ?? '',
      onAt: on === undefined ? was.onAt ?? was.at : now,
      files: files === undefined ? was.files ?? [] : files.split(',').map((f) => f.trim()).filter(Boolean).map((f) => path.normalize(f)),
      // when the files were named: what is edited after that is no longer planned
      filesAt: files === undefined ? was.filesAt ?? was.at : now,
      waits: waits === undefined ? was.waits ?? '' : clean(waits),
      // an old one would look new under the time of this writing
      landing: !!landing || standing,
      // its own time, so that the others are told once however often the line is written
      landingAt: standing ? was.landingAt ?? was.at : now,
      // never read again while the mark stands, or a move of main would pass unseen
      landingMain: standing ? was.landingMain : main?.tip && { repo: main.repo, tip: main.tip },
      at: now,
    }
    // a wait keeps the time it began while the line is written again
    if (next?.waits) next.waitsAt = next.waits === was.waits ? was.waitsAt ?? was.at : now
    const empty = !next || !(next.on || next.files.length || next.waits || next.landing)
    // one record: an older one under the other id would come back once this is cleared
    for (const id of ids) writeOwn(id, null)
    if (!empty) writeOwn(sessionId, next)
    forgetReads()
  }

  const seen = look({ sessionId, cwd }, ['files', 'agents'])
  if (landing && seen.repo) await tell(seen.lines.filter((l) => l !== seen.mine && l.repo === seen.repo).map((l) => l.id))
  const long = on && [...on].length > ON_MOST ? `\nSaved, but the others see it cut at ${ON_MOST} characters: write a shorter one.` : ''
  if (seen.mine) {
    const { landing: shows, files: changed } = seen.mine
    const none = landing && !shows && changed && !changed.list.length
    return `${describe(seen.mine, seen, now)}${none ? '\nNot shown to the others as about to land: nothing this session changed is waiting to reach main.' : ''}${long}${hint}`
  }
  const own = ownOf(ids)
  return `${own ? `this session's own words: ${unmarked(JSON.stringify(own))}${long}` : 'this session has written nothing on its line'}${hint}`
}

const GOAL_USAGE = 'Usage: lcw goal open "<title>" | join <name> | leave [<name>] | say [<name>] [--words "<some of the person\'s words>" [--from <session>] [--holds "<whom it binds>"]] "<line>" | strike <n> | speak | show [<name>] [--all | --holding | --line <n>] | list [--all]; in several goals, add --goal <name>'

/** The session `--from` names, as `lcw whip words` takes one: by the start of its id, its name or "whip". */
function namedSession(from, seen, fail, without) {
  const names = readJson(namesFile()) ?? {}
  const whip = from === 'whip' ? readJson(whipFile(home()))?.session : null
  const { open, ended } = sessionsNamed(whip ?? from, { open: seen.lines, names })
  const hits = [...open, ...ended.map(([id]) => ({ id, name: names[id] ?? id.slice(0, 8) }))]
  if (hits.length !== 1) fail(`not said: ${hits.length ? 'more than one session is' : 'no session is'} "${clean(from, 60)}"${hits.length ? `: ${hits.map((s) => s.id).join(', ')}` : ''}. Name it by more of its id, or say the line ${without}.`)
  return hits[0]
}

/** The person's message that holds `quote`, as it is kept with a line: from this session, or the one `from` names. */
function personsMessage(quote, from, { seen, sessionId, fail, holds }) {
  const without = holds ? 'without --words and --holds' : 'without --words'
  const session = from === undefined ? { id: sessionId, name: seen.who.name } : namedSession(from, seen, fail, without)
  const found = messageHolding(transcript(session.id), quote)
  if (found?.whole) fail(`not said: a button the person pressed is found only by its whole text, so quote all of it, --words "${clean(found.whole, Infinity)}", or say the line ${without}.`)
  const where = from === undefined ? 'this session' : clean(session.name, 60)
  const no = found === null ? `the transcript of ${where} could not be read to its end` : `no message the person typed or pressed in ${where} holds "${clean(quote, 60)}"`
  if (!found) fail(`not said: ${no}, so give other words, name the session they typed it in with --from <session>, or say the line ${without}.`)
  const { at, text, pressed, question } = found
  return { at: new Date(at).toISOString(), text, session: { name: session.name, id: session.id }, pressed, ...(question ? { question } : {}) }
}

/** Marks what a member has just been shown, or told how to read; a session not on the goal has no record of it. */
const shown = async (who, goal) => { if (who && goal.members.some((m) => m.who.id === who.id)) await markRead(who.id, goal) }

/** The others on a goal hear at their next step of what is new in it. */
const others = (goal, seen) => tell(goal.members.map((m) => m.who.id).filter((id) => id !== seen.who.id && seen.live(id)))

/** What a member needs to start: who speaks, each member's line, and the end of the chatter. */
async function welcome(goal, seen, now) {
  const { name, title, speaker } = goalFacts(goal, seen)
  const members = openMembers(goal, seen)
  await shown(seen.who, goal)
  const file = written(chatterFile(goal))
  return [
    `You are in the goal "${clean(title)}". Others join it with: lcw goal join ${name}`,
    ...chatterKept(file),
    `${speakerText(speaker).replace(/^nobody/, 'Nobody')}.`,
    'Members:',
    ...members.map((m) => {
      const line = seen.open.get(m.who.id) ?? (m.who.id === seen.who.id ? seen.mine : null)
      if (!line) return `- ${seen.nameOf(m.who)}`
      // unasked, so of another repository without the person's words
      const here = line === seen.mine || (!!line.repo && line.repo === seen.repo)
      return describe(here ? line : { ...line, words: null, run: line.run && { ...line.run, title: null } }, seen, now)
    }),
    ...latest(goal, now, { holding: decisions(goal) }),
  ].join('\n')
}

const find = (list, name) => {
  const wanted = name.toLowerCase()
  return list.find((g) => g.slug === wanted) ?? list.find((g) => g.title.toLowerCase() === wanted)
}

const MOVED = /\b(?:merged|landed|main (?:is now at|is at|now at|has moved|moved)|(?:is|are) on main)\b/i
const VERSION_OR_COMMIT = /\d+\.\d+\.\d+|\b(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{7,40}\b/i
const OWN_STATE = /^(?:I am|I['’]m|I will|I['’]ll|Now on|Working on|Starting|Next for me|Nothing open)\b/i

/** The one member a line is said to, of `names`; '' where it is said to none, or to more than one. */
function saidTo(text, names) {
  const end = '(?![\\p{L}\\p{N}_])'
  // the longest match, as one member's name may begin another's
  const [name, start] = names.map((n) => [n, new RegExp(`^(?:(?:for |@)(?:${calledBy(n)})${end}|(?:${calledBy(n)})[:,])`, 'iu').exec(text)?.[0] ?? ''])
    .reduce((best, one) => (one[1].length > best[1].length ? one : best), ['', ''])
  const others = names.filter((n) => n !== name).map(calledBy).join('|')
  // after a colon another's name is what the line is about, not a second one it is said to
  const second = start && others && !start.endsWith(':') && new RegExp(`^\\s*(?:(?:[,&]|and )\\s*)?(?:for |@)?(?:${others})${end}`, 'iu').test(text.slice(start.length))
  return second ? '' : name
}

/** What LCW saw in a line that belongs somewhere else, as one sentence; the first that fits, or ''. */
function nudge(line, { writer, members, kept }) {
  if (!kept && line.includes('lcw whip words')) return 'It holds a check written by hand: with --words "<some of their words>", LCW keeps the person\'s message with the line, so readers need no command.'
  const body = unsigned(line, writer)
  const one = saidTo(body, members)
  if (one) return `It reads as said to ${one} alone, and a chatter line wakes nobody: what they must act on now goes to them as a message too.`
  if (MOVED.test(line) && VERSION_OR_COMMIT.test(line)) return 'If it only reports that main moved: LCW tells each member with work not landed, with the commit, so a line is needed only for what they cannot see from that, or for one who waits for it.'
  return OWN_STATE.test(body) ? 'If it only says what you are on: that belongs on your line (`lcw line "..."`), which replaces itself.' : ''
}

/** Why a title another open goal has opened nothing: whose that goal is, so that the caller can tell whether it is the same work. */
function inUse(goal, seen, now) {
  const open = goal.members.map((m) => seen.open.get(m.who.id)).filter(Boolean)
  const last = Math.max(...open.map((l) => l.at))
  return [
    `the name ${goal.slug} is in use: that goal was opened ${ago(Date.parse(goal.openedAt), now)}, and in it are ${open.map((l) => `${l.name} (${l.project ?? 'no repository'})`).join(', ')}; last activity ${ago(last, now)}. Nothing was opened or joined.`,
    `If it is the same piece of work: lcw goal join ${goal.slug}`,
    'If it is a new one: lcw goal open "<another title>"',
  ].join('\n')
}

/** The goal a command is about: the one named, else the only one this session is in. */
function target(name, seen, fail) {
  if (name !== undefined) {
    return find(goals({ live: seen.live }), name) ?? fail(`there is no goal named ${clean(name)}`)
  }
  const mine = seen.who ? goalsOf(seen.who) : []
  if (mine.length === 1) return mine[0]
  if (mine.length) fail(`you are in several goals (${mine.map((g) => g.slug).join(', ')}): say which with --goal <name>`)
  const open = goals({ live: seen.live }).map((g) => g.slug)
  return fail(`you are in no goal: lcw goal open "<title>" opens one${open.length ? `, lcw goal join <name> joins one of ${open.join(', ')}` : ''}`)
}

/** A team as the list of all of them shows it. */
function teamRows({ dir, slug, record, open, openedAt, writtenAt }) {
  if (!record) return [`${dir.slice(dir.lastIndexOf('/') + 1)}: its record could not be read`, `  ${dir}`]
  const minute = (ms) => stamp(ms).slice(0, 16)
  const state = open ? `open, opened ${minute(openedAt)}` : `ended, opened ${minute(openedAt)}, last written to ${minute(writtenAt)}`
  return [
    `${slug} "${clean(record.title)}": ${state}; ${many(record.count, 'line')}, ${many(record.members.length, 'member')}`,
    ...[chatterFile({ dir }), messagesFile({ dir })].filter(written).map((file) => `  ${file}`),
  ]
}

function teamList(all, live) {
  const teams = everyTeam({ live })
  if (!teams.length) return 'No team is kept on this computer.'
  const shown = all ? teams : teams.slice(0, TEAMS_MOST)
  const more = teams.length - shown.length
  return [
    ...shown.flatMap(teamRows),
    ...(more ? [`${many(more, 'more team')}: lcw goal list --all`] : []),
    "These files are on this computer only; a line said with --words keeps the person's own message with it.",
  ].join('\n')
}

export async function goal({ words, flags, sessionId, cwd, now, fail }) {
  const [what, ...rest] = words
  const text = rest.join(' ').trim()
  const named = flags.goal
  const takesText = ['open', 'say'].includes(what)
  const takesName = ['join', 'leave', 'show'].includes(what)
  const complete = (takesText && !!text) || (what === 'join' && rest.length === 1) || (takesName && what !== 'join' && rest.length <= 1) ||
    (what === 'strike' && rest.length === 1 && /^\d+$/.test(rest[0])) || (['speak', 'list'].includes(what) && !rest.length)
  const fits = (flags.words === undefined || (what === 'say' && !!flags.words.trim())) && (flags.from === undefined || (flags.words !== undefined && !!flags.from.trim())) &&
    (flags.line === undefined || (what === 'show' && !flags.all && /^\d+$/.test(flags.line))) &&
    (flags.holds === undefined || (what === 'say' && !!flags.holds.trim())) && (!flags.holding || (what === 'show' && !flags.all && flags.line === undefined))
  if (!complete || !fits) fail(GOAL_USAGE)
  if (flags.holds !== undefined && flags.words === undefined) fail('not said: a decision that goes on holding needs the person\'s own words under it: lcw goal say --words "<some of their words>" --holds "<whom it binds>" "<the line>".')
  if (flags.holds !== undefined && [...clean(flags.holds, Infinity)].length > HOLDS_MOST) fail(`not said: --holds names whom the decision binds, in ${HOLDS_MOST} characters at most.`)

  const seen = look({ sessionId, cwd }, ['join', 'open'].includes(what) ? ['files', 'agents'] : [])
  const { live } = seen
  if (what === 'list') return teamList(flags.all, live)
  if (what === 'show') {
    const wanted = rest[0] ?? named
    const over = wanted !== undefined && !find(goals({ live }), wanted) ? endedGoal(wanted, { live }) : null
    const found = over ?? target(wanted, seen, fail)
    if (flags.line !== undefined) {
      const lines = everyLine(found).filter((l) => l.n === Number(flags.line))
      if (!lines.length) fail(`the goal ${found.slug} has no line ${flags.line}`)
      return lines.map((l) => `${entry(l)}${l.words ? '' : 'No words of the person are stored with it.\n'}`).join('\n').trimEnd()
    }
    const held = inView(found, decisions(found)).rows
    if (flags.holding) return held.join('\n') || `no decision is holding in ${found.slug}`
    const facts = goalFacts(found, seen)
    if (!over) await shown(seen.who, found)
    const { rows, older } = flags.all ? newest(found, Infinity, Infinity, everyLine(found)) : newest(found, SHOW_MOST)
    const file = written(chatterFile(found))
    const messages = messagesFile(found)
    return [
      `Goal "${clean(found.title)}" (${found.slug}): ${over ? 'it has ended, no member is still open' : `${facts.members.join(', ')}; ${speakerText(facts.speaker)}`}.`,
      ...chatterKept(file),
      `Direct messages between its members, whole, for audit: ${fs.existsSync(messages) ? messages : over ? 'none' : 'none yet'}`,
      ...held,
      rows.length ? `Chatter. Now ${stamp(now)}.` : 'Chatter: none',
      ...(older ? [`  ${many(older, 'older line')}: lcw goal show ${found.slug} --all`] : []),
      ...rows,
    ].join('\n')
  }

  const who = needWho(seen, fail)
  if (what === 'open') {
    const opened = openGoal(text, who, { live })
    return opened.taken ? fail(inUse(opened, seen, now)) : await welcome(opened, seen, now)
  }
  if (what === 'join') {
    const before = find(goals({ live }), rest[0])
    const name = before?.slug ?? rest[0]
    try {
      const goal = joinGoal(name, who, { live })
      if (!before?.members.some((m) => m.who.id === who.id)) await others(goal, seen)
      return await welcome(goal, seen, now)
    } catch (e) {
      if (!e.message.startsWith('there is no goal')) throw e
      return fail(`${e.message} with a member still open: lcw goal open "<title>" opens one`)
    }
  }

  // a first argument that names a goal of its own is the goal, not the first word
  const meant = what === 'say' && named === undefined && rest.length > 1 ? find(goalsOf(who), rest[0]) : undefined
  const found = meant ?? target(rest[0] !== undefined && what === 'leave' ? rest[0] : named, seen, fail)
  const name = found.slug
  if (what === 'leave') {
    if (!found.members.some((m) => m.who.id === who.id)) return `you are not in the goal ${name}`
    leaveGoal(name, who)
    return `you left the goal ${name}`
  }
  if (what === 'strike') return strike(name, rest[0], who) ? `struck line ${rest[0]} of ${name}` : fail(`the goal ${name} has no line ${rest[0]}`)
  if (what === 'speak') {
    const took = speak(name, who)
    const goal = find(goals({ live }), name)
    if (took) await others(goal, seen)
    const out = `you now speak to the person for ${name}`
    return found.members.some((m) => m.who.id === who.id) ? out : `${out}\n${await welcome(goal, seen, now)}`
  }

  const said = meant ? rest.slice(1).join(' ').trim() : text
  if (!said) fail(GOAL_USAGE)
  const message = flags.words === undefined ? undefined : personsMessage(flags.words.trim(), flags.from, { seen, sessionId, fail, holds: flags.holds !== undefined })
  const n = say(name, who, said, { now, words: message, holds: flags.holds })
  await others(found, seen)
  const proof = message ? `, with the person's message from ${flags.from === undefined ? 'this session' : clean(message.session.name, 60)} kept with it:${mark({ at: new Date(now).toISOString(), words: message })}` : ''
  const members = openMembers(found, seen).filter((m) => m.who.id !== who.id).map((m) => seen.nameOf(m.who))
  const seenIn = nudge(clean(said, Infinity), { writer: who.name, members, kept: !!message })
  const after = find(goals({ live }), name)
  const mine = after ? standing(after).filter((l) => l.by.id === who.id && l.n !== n).map((l) => l.n) : []
  const yours = mine.length ? `\nYours still shown: ${mine.join(', ')}; strike one that no longer holds with lcw goal strike <n>.` : ''
  const held = flags.holds === undefined ? '' : `\nKept in view for ${clean(flags.holds, HOLDS_MOST)} until someone strikes it: lcw goal strike ${n}.`
  return `said as line ${n} of ${name}${proof}${held}${seenIn && `\n${seenIn}`}${yours}`
}
