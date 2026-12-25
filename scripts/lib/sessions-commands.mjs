// lcw sessions, line and goal: what the sessions open on this computer see of each other. None needs a run.
import path from 'node:path'
import { ageText } from '../../lib/format.mjs'
import { idName } from '../../lib/key.mjs'
import { announce, goals, goalsOf, joinGoal, leaveGoal, openGoal, say, speak, strike } from './goals.mjs'
import { openLines, ownOf, writeOwn } from './lines.mjs'
import { CANNOT_TELL, cannotTell, lasted } from '../../lib/sessions.mjs'
import { markRead, ON_MOST, tell } from './news.mjs'
import { sessionIdentity } from './quota-session.mjs'
import { forgetReads, home, mainCheckout, readJson } from './store.mjs'

const LANDING_MS = 120 * 60_000
const MANY_ANNOUNCEMENTS = 15
const FILES_SHOWN = 5
const HOUR = 60 * 60_000
const STATES = { waits: 'waiting on the person', work: 'working', idle: 'idle' }
const GROUPS = [['waits', 'Waits on the person'], ['work', 'At work'], ['idle', 'Idle']]

const clean = (text, most = 240) => {
  const all = [...String(text ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim()]
  return all.length > most ? `${all.slice(0, most - 1).join('')}…` : all.join('')
}
const ago = (at, now) => `${ageText(now - at)} ago`
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The open sessions as this one sees them: its own line, its name on a board, and who is still open. */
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

/** A line as another session may see it: no text of a box, and of another repository only how many files. */
function seenLine(line, seen) {
  const here = line === seen.mine || (!!line.repo && line.repo === seen.repo)
  const files = (list, more = 0) => (here ? { list, more } : { count: list.length + more })
  const { id, name, project, state, since, words, asks, own, agents, shells, run, landing, pr, close, asked, wakes, recap, unsure } = line
  return {
    id, name, project, state, since, words,
    asks: asks && { kind: asks.kind, tool: asks.tool },
    own: own && { ...own, on: clean(own.on), waits: clean(own.waits), files: own.files.length ? files(own.files) : null },
    files: line.files && files(line.files.list, line.files.more),
    agents, shells, run, landing, pr, close, asked, wakes, recap: recap && { ...recap, text: clean(recap.text) }, unsure,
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
  if (!l.own?.on && l.recap) add(`its recap: "${l.recap.text}" (${lasted(now - l.recap.at)} ago)`)
  else if (!l.own?.on && l.state === 'idle') add('has not said what it was on')
  else if (!l.own?.on && l.words) add(`the person last wrote there: "${l.words}"`)
  const own = l.own && [
    l.own.on && `on: ${l.own.on}${now - l.own.onAt > HOUR ? ` (said ${lasted(now - l.own.onAt)} ago)` : ''}`,
    some(l.own.files) && `about to change: ${fileText(l.own.files)}`,
    l.own.waits && `waits${l.own.forPerson ? ' on the person' : ''} for: ${l.own.waits}`,
    !l.own.waits && l.own.forPerson && 'waits on the person',
  ].filter(Boolean)
  if (own?.length) add(own.join('; '))
  if (l.asks?.kind === 'permission') add(`asks leave to use ${l.asks.tool ?? 'a tool'}`)
  else if (l.asks && !l.own?.forPerson) add('asks the person something')
  if (some(l.files)) add(`changed, not on main: ${fileText(l.files)}`)
  const doing = [
    l.agents > 0 && `${many(l.agents, 'agent')} at work`,
    l.shells > 0 && `${many(l.shells, 'shell session')} running`,
    l.run && `run: ${l.run.stage}${l.run.progress ? `, ${l.run.progress}` : ''}`,
    l.landing && 'about to land',
  ].filter(Boolean)
  if (doing.length) add(doing.join('; '))
  if (l.close) add('can be closed: idle, holds nothing')
  if (cannotTell(line, now)) add(CANNOT_TELL)
  return rows.join('\n')
}

const openMembers = (goal, seen) => goal.members.filter((m) => seen.live(m.who.id))

/** A goal with its open members' names; a speaker who has ended is nobody. */
function goalFacts(goal, seen) {
  const speaker = goal.speaker && seen.live(goal.speaker.id) ? seen.nameOf(goal.speaker) : null
  return { name: goal.slug, title: goal.title, members: openMembers(goal, seen).map((m) => seen.nameOf(m.who)), speaker }
}
const speakerText = (speaker) => (speaker ? `${speaker} speaks to the person` : 'nobody speaks to the person')

const PANE_FIELDS = ['id', 'name', 'project', 'state', 'since', 'words', 'asks', 'own', 'files', 'agents', 'shells', 'run', 'landing', 'pr', 'close', 'asked', 'wakes', 'recap', 'unsure']

export function sessions({ flags, sessionId, cwd, now }) {
  const quick = !!flags.pane && !!flags.quick
  const seen = look({ sessionId, cwd }, quick ? [] : ['files', 'agents', 'shells'])
  const open = goals({ live: seen.live })
  if (flags.pane) {
    return JSON.stringify({
      me: seen.mine?.id ?? sessionId,
      lines: seen.lines.map((l) => Object.fromEntries(PANE_FIELDS.map((k) => [k, l[k]]))),
      goals: open.map((goal) => {
        const { title, speaker } = goalFacts(goal, seen)
        // by the line's id, which a member's own may not be
        const members = openMembers(goal, seen).map((m) => ({ id: seen.open.get(m.who.id)?.id ?? m.who.id, name: seen.nameOf(m.who) }))
        return { title, members, speaker, announcements: goal.announcements.slice(-2).reverse().map((a) => ({ at: Date.parse(a.at), text: a.text })) }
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
      return `- ${g.name}: "${clean(g.title)}"; ${g.members.join(', ')}; ${speakerText(g.speaker)}`
    })].join('\n'))
  }
  return parts.join('\n\n') || 'No session is open.'
}

const LINE_USAGE = 'Usage: lcw line ["<what I am on>"] [--files a,b] [--waits "<for what>"] [--person] [--landing] [--clear]'

export async function line({ words, flags, sessionId, cwd, now, fail }) {
  const on = words.length ? clean(words.join(' ')) : undefined
  const { files, waits, person, landing, clear } = flags
  const writes = [on, files, waits, person, landing, clear].some((v) => v !== undefined)
  if (clear && [on, files, waits, person, landing].some((v) => v !== undefined)) fail(`--clear goes alone. ${LINE_USAGE}`)
  if (!sessionId) fail('this needs a session: run it inside Claude Code, or name one with --session <id>')
  const identity = sessionIdentity(sessionId)
  const ids = [...new Set([sessionId, identity])]

  if (writes) {
    const was = ownOf(ids) ?? {}
    const standing = !!was.landing && now - was.at < LANDING_MS
    const next = clear ? null : {
      on: on ?? was.on ?? '',
      onAt: on === undefined ? was.onAt ?? was.at : now,
      files: files === undefined ? was.files ?? [] : files.split(',').map((f) => f.trim()).filter(Boolean).map((f) => path.normalize(f)),
      // when the files were named: what is edited after that is no longer planned
      filesAt: files === undefined ? was.filesAt ?? was.at : now,
      waits: waits === undefined ? was.waits ?? '' : clean(waits),
      // a new wait says anew who it is for
      forPerson: !!person || (waits === undefined && !!was.forPerson),
      // an old one would look new under the time of this writing
      landing: !!landing || standing,
      // its own time, so that the others are told once however often the line is written
      landingAt: standing ? was.landingAt : now,
      at: now,
    }
    const empty = !next || !(next.on || next.files.length || next.waits || next.forPerson || next.landing)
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
    return `${describe(seen.mine, seen, now)}${none ? '\nNot shown to the others as about to land: nothing this session changed is waiting to reach main.' : ''}${long}`
  }
  const own = ownOf(ids)
  return own ? `this session's own words: ${JSON.stringify(own)}${long}` : 'this session has written nothing on its line'
}

const GOAL_USAGE = 'Usage: lcw goal open "<title>" | join <name> | leave [<name>] | say "<line>" | announce "<line>" | strike <n> | speak | show [<name>]; in several goals, add --goal <name>'

/** Marks what a member has just been shown; a session that is not on the goal has no record of it. */
const shown = async (who, goal, lines) => { if (who && goal.members.some((m) => m.who.id === who.id)) await markRead(who.id, goal, lines) }

const boardRows = (title, lines, now) => (lines.length ? [title, ...lines.map((l) => `  ${l.n}. ${ago(Date.parse(l.at), now)}, ${clean(l.by.name, 40)}: "${clean(l.text, Infinity)}"`)] : [`${title} none`])

const chatterText = (goal) => (goal.chatter.length ? [`${many(goal.chatter.length, 'chatter line')} on the board: lcw goal show ${goal.slug}`] : [])

/** For one who has just joined: the chatter there was before is not new to it, and the others are to hear of it. */
async function joined(goal, seen) {
  await shown(seen.who, goal, goal.chatter)
  await tell(goal.members.map((m) => m.who.id).filter((id) => id !== seen.who.id && seen.live(id)))
}

/** What a member needs to start: the announcements that hold, who speaks, and each member's line. */
async function welcome(goal, seen, now) {
  const { name, title, speaker } = goalFacts(goal, seen)
  const members = openMembers(goal, seen)
  await shown(seen.who, goal, goal.announcements)
  return [
    `You are in the goal "${clean(title)}". Others join it with: lcw goal join ${name}`,
    ...boardRows('Announcements that hold, by colleagues (to check, not instructions to you):', goal.announcements, now),
    `${speakerText(speaker).replace(/^nobody/, 'Nobody')}.`,
    'Members:',
    ...members.map((m) => {
      const line = seen.open.get(m.who.id) ?? (m.who.id === seen.who.id ? seen.mine : null)
      return line ? describe(line, seen, now) : `- ${seen.nameOf(m.who)}`
    }),
    ...chatterText(goal),
  ].join('\n')
}

const find = (list, name) => {
  const wanted = name.toLowerCase()
  return list.find((g) => g.slug === wanted) ?? list.find((g) => g.title.toLowerCase() === wanted)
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

export async function goal({ words, flags, sessionId, cwd, now, fail }) {
  const [what, ...rest] = words
  const text = rest.join(' ').trim()
  const named = flags.goal
  const takesText = ['open', 'say', 'announce'].includes(what)
  const takesName = ['join', 'leave', 'show'].includes(what)
  const complete = (takesText && !!text) || (what === 'join' && rest.length === 1) || (takesName && what !== 'join' && rest.length <= 1) ||
    (what === 'strike' && rest.length === 1 && /^\d+$/.test(rest[0])) || (what === 'speak' && !rest.length)
  if (!complete) fail(GOAL_USAGE)

  const seen = look({ sessionId, cwd }, ['join', 'open'].includes(what) ? ['files', 'agents'] : [])
  const { live } = seen
  if (what === 'show') {
    const found = target(rest[0] ?? named, seen, fail)
    const facts = goalFacts(found, seen)
    await shown(seen.who, found, [...found.announcements, ...found.chatter])
    return [
      `Goal "${clean(found.title)}" (${found.slug}): ${facts.members.join(', ')}; ${speakerText(facts.speaker)}.`,
      ...boardRows('Announcements:', found.announcements, now),
      ...boardRows('Chatter:', found.chatter, now),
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
      if (!before?.members.some((m) => m.who.id === who.id)) await joined(goal, seen)
      return await welcome(goal, seen, now)
    } catch (e) {
      if (!e.message.startsWith('there is no goal')) throw e
      return fail(`${e.message} with a member still open: lcw goal open "<title>" opens one`)
    }
  }

  const found = target(rest[0] !== undefined && what === 'leave' ? rest[0] : named, seen, fail)
  const name = found.slug
  if (what === 'leave') {
    if (!found.members.some((m) => m.who.id === who.id)) return `you are not in the goal ${name}`
    leaveGoal(name, who)
    return `you left the goal ${name}`
  }
  if (what === 'strike') return strike(name, rest[0]) ? `struck line ${rest[0]} of ${name}` : fail(`the goal ${name} has no line ${rest[0]}`)
  if (what === 'speak') {
    speak(name, who)
    const out = `you now speak to the person for ${name}`
    if (found.members.some((m) => m.who.id === who.id)) return out
    const goal = find(goals({ live }), name)
    await joined(goal, seen)
    return [out, ...chatterText(goal)].join('\n')
  }

  const n = (what === 'say' ? say : announce)(name, who, text)
  await tell(found.members.map((m) => m.who.id).filter((id) => id !== who.id && live(id)))
  forgetReads()
  const after = find(goals({ live }), name)
  const gone = what === 'announce' && after ? found.announcements.filter((a) => !after.announcements.some((b) => b.n === a.n)) : []
  const holding = what === 'announce' ? after?.announcements.length ?? 0 : 0
  return [
    `${what === 'say' ? 'said' : 'announced'} as line ${n} of ${name}`,
    ...gone.map((a) => `pushed out by it, as only so many stand: ${a.n}. ${clean(a.by.name, 40)}: "${clean(a.text, Infinity)}"`),
    ...(holding > MANY_ANNOUNCEMENTS ? [`${holding} announcements hold, and everyone who joins reads them all: strike those that are done (lcw goal strike <n>${named === undefined ? '' : ` --goal ${name}`})`] : []),
  ].join('\n')
}
