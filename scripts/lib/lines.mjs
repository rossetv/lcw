// One line for every open Claude Code session on this computer, read from what already exists at the moment somebody
// looks, so that a session nobody looks at pays nothing.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { activityFile, asksFile, idName, runPaths, sessionFile } from '../../lib/key.mjs'
import { openWaves, workOf } from '../../lib/banner.mjs'
import { unmarked } from '../../lib/format.mjs'
import { asksOf, waitsOn } from './asks.mjs'
import { projectName } from './names.mjs'
import { scrub } from './outside-file.mjs'
import { saysNothing } from './peers.mjs'
import { open } from './runs.mjs'
import { menuOpen } from './session-record.mjs'
import { claudeStarts, envSession, folders, liveSessions, marksOf, owners, processes, psEnvironments, runFolders } from './share.mjs'
import { home, loadState, readJson, readText, removeFile, writeJson } from './store.mjs'
import { added, bare, eachLine, PASTES, saidOn } from './transcript.mjs'

const MIN = 60_000
const LATELY_MS = 30 * MIN
const LANDING_MS = 120 * MIN
const PLANNED_MS = 120 * MIN
const TAIL = 2 * 1024 * 1024 // of a transcript, all that is read once the budget is spent
const END = 64 * 1024 // of an agent's transcript, to see how it ends
const MOST_FILES = 40
const MOST_LANDED = 2000 // files of one repository looked up in its main branch's history before a session is called closable
const CLOSE_MS = 8000 // for looking through the repositories of all sessions, past which nobody is called closable
const EDIT_LAG = 10 * MIN // an edit is recorded before the person allows it and a formatter runs
const WORDS_MOST = 120
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const ASKING_TOOLS = ['AskUserQuestion', 'ExitPlanMode']
const SOURCE = Symbol('what a line was made from')

const known = new Map()

/** What fn gives, or throws, worked out once in a look. */
function once(key, fn) {
  if (!known.has(key)) {
    try { known.set(key, { value: fn() }) } catch (error) { known.set(key, { error }) }
  }
  const { value, error } = known.get(key)
  if (error) throw error
  return value
}

/** Whether a line's session did something in the recent past, or has agents at work. */
export const lately = (line, now) => now - line.at <= LATELY_MS || line.agents > 0

const ownFile = (id) => `${home()}/lines/own/${idName(id)}.json`
// a folder for each form of what is kept, since another version of LCW may run beside this one
const [KEPT, BEFORE] = ['read-6', 'read-5']
const posFile = (id, form = KEPT) => `${home()}/lines/${form}/${idName(id)}.json`
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`

/**
 * What a session says of itself: { on, onAt, files, filesAt, waits, waitsAt, landing, landingAt, landingMain, at }.
 * Nothing to say removes it.
 */
export function writeOwn(id, own) {
  if (!own) return removeFile(ownFile(id))
  const { on = '', files = [], waits = '', waitsAt, landing = false, at = Date.now(), onAt = at, filesAt = at, landingAt = at, landingMain } = own
  writeJson(ownFile(id), { on, onAt, files, filesAt, waits, waitsAt, landing, landingAt: landing ? landingAt : undefined, landingMain: landing ? landingMain : undefined, at })
}

/**
 * Whether the landing a record marks still stands: set not too long ago, and main still at the commit it was at then,
 * `landingMain` { repo, tip }, where one was kept. `read` is mainAt, or what remembers it.
 */
export function landingStands(own, now, read = mainAt) {
  if (!own?.landing || now - (own.landingAt ?? own.at) >= LANDING_MS) return false
  const then = own.landingMain
  const tip = then && read(then.repo)?.tip
  return !tip || tip === then.tip
}

/** The newest of what was written under any of these ids of one session. */
export const ownOf = (ids) => ids.map((id) => readJson(ownFile(id))).filter(Boolean).sort((a, b) => b.at - a.at)[0]

// a path or a link standing alone, as a dragged file or a pasted address arrives
const POINTS = /^['"]?(?:[a-z]+:\/\/\S+|(?:~|\.{1,2})?\/\S+|[\w.-]+(?:\/[\w.-]+)+\/?)['"]?$/i

/** Whether a message names something: images, paths and links with no words beside them do not. */
export function saysSomething(text) {
  const rest = String(text).replace(/\[Image #\d+\]/g, ' ').replace(/\\ /g, '_').trim()
  return !rest.split(/\s+/).every((word) => POINTS.test(word)) && !saysNothing(rest)
}

const oneLine = (text, most = WORDS_MOST) => {
  const all = [...scrub(String(text).replace(PASTES, '[pasted]')).replace(/[\s\p{Cc}]+/gu, ' ').trim()]
  return all.length > most ? `${all.slice(0, most - 1).join('')}…` : all.join('')
}

const RECAP_MOST = 100

/** The first sentence of one of Claude Code's recaps, without its links and its note on turning recaps off. */
function recapText(content) {
  const bare = String(content).replace(/\([^()]*\/config[^()]*\)/g, ' ').replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1').replace(/<?\b[a-z]+:\/\/[^\s>)]*[^\s>).,;:!?]>?/gi, ' ')
  const text = oneLine(bare, Infinity).replace(/ +([.,;:!?])/g, '$1')
  const first = [.../^.*?(?:[.!?](?= |$)|$)/.exec(text)[0]]
  if (first.length <= RECAP_MOST) return first.join('')
  const some = first.slice(0, RECAP_MOST).join('')
  return `${some.slice(0, some.lastIndexOf(' ') > 0 ? some.lastIndexOf(' ') : -1)}…`
}

const parsed = (line) => { try { return JSON.parse(line) } catch { return null } }

/** The git folder of a checkout, and the one it shares with the repository's other worktrees; throws where it cannot be read. */
function gitDirs(checkout) {
  const dot = `${checkout}/.git`
  if (fs.statSync(dot).isDirectory()) return { own: dot, common: dot }
  const own = path.resolve(checkout, /^gitdir: (.*)$/m.exec(fs.readFileSync(dot, 'utf8'))[1])
  const common = readText(`${own}/commondir`)
  return { own, common: common ? path.resolve(own, common.trim()) : own }
}

// an empty .git folder is none to git either
const isCheckout = (dir) => fs.existsSync(`${dir}/.git`) && (fs.existsSync(`${dir}/.git/HEAD`) || !fs.statSync(`${dir}/.git`).isDirectory())

/** Where a folder is in git, without running it: { checkout, repo }, repo null outside any repository. */
function placeOf(dir) {
  for (let at = dir; ; at = path.dirname(at)) {
    if (isCheckout(at)) {
      let common = at
      try { ({ common } = gitDirs(at)) } catch {}
      return { checkout: at, repo: path.basename(common) === '.git' ? path.dirname(common) : at }
    }
    if (at === path.dirname(at)) return { checkout: dir, repo: null }
  }
}

const placed = (dir) => once(`place ${dir}`, () => placeOf(dir))

/** The repository a path is in, null for none. */
const repoAt = (at) => once(`repo ${at}`, () => {
  try {
    const up = path.dirname(at)
    return up === at || isCheckout(at) ? placeOf(at).repo : repoAt(up)
  } catch {
    return null // a name too long, or a folder closed to the person, is no place of theirs
  }
})

/** A path with its symbolic links followed, or its nearest parent that exists. */
const followed = (at) => once(`follow ${at}`, () => {
  try { return fs.realpathSync(at) } catch { return path.dirname(at) === at ? at : followed(path.dirname(at)) }
})

/** The repositories a path is in, as it is written and as its symbolic links lead. */
const reposAt = (at) => [...new Set([repoAt(at), repoAt(followed(at))])].filter(Boolean)

/** What a checkout has checked out, read without git: { branch } or { commit }. */
const headOf = (tree) => once(`head ${tree}`, () => {
  let head = ''
  try { head = readText(`${gitDirs(tree).own}/HEAD`)?.trim() ?? '' } catch {}
  const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1]
  return branch ? { branch } : { commit: head || undefined }
})

// ---- transcripts

function transcriptOf(current, ids) {
  let dirs = []
  try { dirs = fs.readdirSync(`${claudeDir()}/projects`) } catch {}
  const newest = (names) => names.flatMap((id) => dirs.map((dir) => `${claudeDir()}/projects/${dir}/${id}.jsonl`))
    .map((file) => ({ file, at: fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs }))
    .filter((f) => f.at)
    .sort((a, b) => b.at - a.at)[0]?.file
  return (current && newest([current])) || newest(ids) || null
}

// a command Claude Code runs itself, and a summary it makes of an idle conversation, write user rows no turn follows
const LOCAL = /<(?:command-(?:name|message)|local-command-|bash-)/

function localRow(line) {
  if (!line.includes('"isMeta":true') && !line.includes('"isCompactSummary":true') && !LOCAL.test(line)) return false
  const row = parsed(line)
  if (row?.type !== 'user') return false
  const content = row.message?.content
  const text = String((Array.isArray(content) ? content.find((b) => b?.type === 'text')?.text : content) ?? '')
  return row.isMeta === true || row.isCompactSummary === true || text.trimStart().search(LOCAL) === 0
}

const spot = (base, text) => {
  const bare = text.replace(/^(['"])([\s\S]*)\1$/, '$2').replace(/^~(?=\/|$)/, os.homedir())
  // what a shell would fill in cannot be told from here
  return bare.includes('$') || (!base && !path.isAbsolute(bare)) ? null : path.resolve(base ?? '/', bare)
}

const ARG = `(?:"[^"\\n]*"|'[^'\\n]*'|[^\\s;&|()<>]+)`
// a `cd`, or a `git worktree add` with what follows it
const MOVES = new RegExp(`(?:^|[;&|(\\n])[ \\t]*cd[ \\t]+(${ARG})|\\bgit(?:[ \\t]+-C[ \\t]+(${ARG}))?[ \\t]+worktree[ \\t]+add\\b([^;&|\\n]*)`, 'g')
const WITH_VALUE = ['-b', '-B', '--reason']

/** The command with the plain NAME=value it sets itself filled in. */
function filledIn(command) {
  const values = new Map([['HOME', os.homedir()]])
  const fill = (text) => text.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => values.get(a ?? b) ?? all)
  for (const [, name, value] of command.matchAll(/(?:^|[\s;&|(])([A-Za-z_]\w*)=("[^"\n]*"|'[^'\n]*'|[^\s;&|()<>]*)/g)) {
    const plain = fill(value.replace(/^(['"])(.*)\1$/, '$2'))
    // one set twice may be either
    values.set(name, values.has(name) && values.get(name) !== plain ? undefined : plain)
  }
  return fill(command)
}

/** Takes from one command, run in `cwd`, when each worktree it makes is made, into `made`, and each branch with one, into `created`. */
function commandTells(kept, command, cwd, at) {
  let base = cwd
  for (const [, cd, where, add] of command.matchAll(MOVES)) {
    if (cd) { base = spot(base, cd); continue }
    const words = (add.match(new RegExp(ARG, 'g')) ?? []).map((w) => w.replace(/^(['"])(.*)\1$/, '$2'))
    const flags = {}
    const rest = []
    for (let i = 0; i < words.length; i++) {
      if (!words[i].startsWith('-')) rest.push(words[i])
      else flags[words[i]] = WITH_VALUE.includes(words[i]) ? words[++i] : true
    }
    const tree = rest[0] && spot(where ? spot(base, where) : base, rest[0])
    if (!tree) continue
    // with no name and nothing to check out, git names a new branch after the folder
    const branch = flags['-b'] ?? flags['-B'] ?? (rest[1] || flags['-d'] || flags['--detach'] ? null : path.basename(tree))
    kept.made[tree] = { at, branch }
    if (branch) kept.created[branch] = at
  }
}

const isDir = (dir) => once(`dir ${dir}`, () => { try { return fs.statSync(dir).isDirectory() } catch { return false } })

/** The repositories a path that ends in `*` may mean. */
const beside = (place) => once(place, () => {
  const [dir, start] = [path.dirname(place), path.basename(place).slice(0, -1)]
  let names = []
  try { names = fs.readdirSync(dir) } catch {}
  return names.filter((name) => name.startsWith(start) && isCheckout(path.join(dir, name))).map((name) => repoAt(path.join(dir, name)))
})

/**
 * Keeps the repository of a place the session named. A command is read before it has run, and may clone what it names:
 * a place with no repository is kept itself for an hour. One that ends in `*` is filled in by a shell.
 */
function touch(kept, place, at) {
  const open = place.endsWith('*')
  const repos = reposAt(open ? path.dirname(place) : place)
  for (const found of repos.length ? repos : open ? beside(place) : []) kept.repos[found] = 1
  // a word that only looks like a path stands under no folder there is
  if (!repos.length && Date.now() - at < HOUR && isDir(`/${place.split('/')[1]}`)) kept.paths[place] = at
}

/** Keeps every place a text names in full, or up to what a shell fills in, and of a command those named from the folders it may be run in or moves to. */
function placesIn(kept, text, at, cwds = []) {
  const full = text.replace(/\$HOME\b|\$\{HOME\}|(?<![^\s"'=:(])~(?=\/)/g, os.homedir())
  const quoted = [...full.matchAll(/(["'])([^"'\n]*)\1/g)].map((m) => m[2]).filter((t) => t.includes(' ') && t.startsWith('/'))
  const words = full.replace(/\\ /g, '\0').split(/[\s"'`=:,;&|()<>]+/).map((w) => w.replaceAll('\0', ' '))
  const froms = new Set(cwds)
  let before = ''
  for (const said of [...words, ...quoted]) {
    const moves = ['cd', 'pushd', '-C'].includes(before)
    before = said
    const word = said.startsWith('-') ? /\/.*/.exec(said)?.[0] : said
    if (!word || word.startsWith('//')) continue
    const end = word.search(/[$*?[{]/)
    const plain = end < 0 ? word : word.slice(0, end)
    const from = (dir) => `${path.resolve(dir, plain)}${end < 0 ? '' : plain.endsWith('/') ? '/*' : '*'}`
    if (path.isAbsolute(plain)) touch(kept, from('/'), at)
    else if (moves || plain.startsWith('..') || plain.includes('/')) {
      for (const dir of froms) if (plain.startsWith('..') || isDir(path.join(dir, plain.split('/')[0]))) touch(kept, from(dir), at)
    }
    if (moves && end < 0) for (const dir of [...froms].slice(0, 4)) if (isDir(from(dir))) froms.add(from(dir))
  }
}

/** Takes what the calls of one row say of worktrees, places, wakeups and schedules. */
function callsTell(kept, row, at, main, cwds) {
  for (const { type, id, name, input } of row.message.content) {
    if (type !== 'tool_use' || !input) continue
    if (typeof input.command === 'string') {
      const command = filledIn(input.command)
      if (command.includes('worktree')) for (const cwd of cwds) commandTells(kept, command, cwd, at)
      placesIn(kept, command, at, cwds)
    }
    // a script it writes may work anywhere
    for (const text of [input.content, input.new_string]) if (typeof text === 'string') placesIn(kept, text, at)
    if (name === 'EnterWorktree') {
      const tree = input.path ? spot(row.cwd, input.path)
        : input.name && row.cwd && path.join(row.cwd.split('/.claude/worktrees/')[0], '.claude/worktrees', input.name)
      if (tree) kept.entered[tree] = 1
    }
    if (main && name === 'ScheduleWakeup' && input.stop) kept.wake = null
    if (name === 'CronCreate') kept.crons[id] = { at }
    if (name === 'CronDelete') for (const [call, { job }] of Object.entries(kept.crons)) if (job === input.id) delete kept.crons[call]
  }
}

/** Takes from the result of a schedule the id it is deleted by. */
function cronsTell(kept, row) {
  for (const b of [row?.message?.content].flat()) {
    if (b?.type !== 'tool_result' || !kept.crons[b.tool_use_id]) continue
    if (b.is_error) delete kept.crons[b.tool_use_id]
    else kept.crons[b.tool_use_id].job = row.toolUseResult?.id ?? /\b[0-9a-f]{8}\b/.exec(JSON.stringify(b.content))?.[0]
  }
}

// what quotes or points is not the session asking
const NOT_SAID = [/```[\s\S]*?(?:```|$)/g, /`[^`\n]*`/g, /^[ \t]*>.*$/gm, /!?\[[^\]\n]*\]\([^)\n]*\)/g, /\b[a-z]+:\/\/\S*[^\s?.,)]/gi, /"[^"\n]*"|“[^”\n]*”/g]
const asking = (text) => /[?？]/.test(NOT_SAID.reduce((rest, part) => rest.replace(part, ' '), text))

// what takes the next word as its value
const PUSH_VALUE = ['-o', '--push-option', '--repo', '--receive-pack', '--exec']

/** The branch a `git push` sends to, by its words after `push`; null where they name none. */
function pushed(words) {
  if (words.includes('--delete') || words.includes('-d')) return null
  const [, ...refs] = words.filter((word, i) => !word.startsWith('-') && !PUSH_VALUE.includes(words[i - 1]))
  if (refs.length !== 1 || refs[0].startsWith(':')) return null
  return refs[0].replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, '')
}

/**
 * The head of the pull request a command opens: what --head names, or else the push before it. null where neither
 * tells, undefined where the command opens none.
 */
function openedFrom(command) {
  // a quoted word is kept, as a branch may be written so; longer quoted text only speaks of commands
  const plain = bare(filledIn(command).replace(/\\\n/g, ' ').replace(/(["'])([\w./:@+-]+)\1/g, '$2'))
  let [head, push, creates] = [null, null, 0]
  for (const part of plain.split(/[;&|()\n]+/)) {
    const words = part.split(/\d*[<>]/)[0].trim().split(/\s+/)
    const run = words.join(' ')
    const sent = /(?:^| )git(?: -[Cc] \S+)* push(?: (.*))?$/.exec(run)
    if (sent) push = pushed((sent[1] ?? '').split(' '))
    // once the command moves on, the push before may be of another pull request's branch
    else if (/(^| )(cd|git(?: -[Cc] \S+)* (checkout|switch))( |$)/.test(run)) push = null
    if (!/(^| )gh pr create( |$)/.test(run)) continue
    const flag = words.findIndex((word) => /^(--head(=|$)|-H$)/.test(word))
    const named = flag < 0 ? push : words[flag].split('=')[1] ?? words[flag + 1]
    head = named?.split(':').pop() || null
    creates++
  }
  if (!creates) return undefined
  // of two, a link does not say which it is from; and what a shell fills in cannot be told from here
  return creates > 1 || !head || /[$"'`]|^(main|master|HEAD|@)$/.test(head) ? null : head
}

/** Takes one line of a transcript into what is kept of a session; `main` is its own conversation, not an agent's. */
function keep(kept, line, main, last) {
  if (main) {
    if (line.includes('"cwd":"')) last.cwd = line
    if (line.includes('"type":"assistant"') && line.includes('"type":"text"')) {
      const { type, message } = parsed(line) ?? {}
      const blocks = [message?.content].flat()
      // the last message to end a turn says whether it asks, as in a team most turns are begun by no person
      const ends = type === 'assistant' && message?.model !== '<synthetic>' && message?.stop_reason !== 'tool_use' && !blocks.some((b) => b?.type === 'tool_use')
      if (ends) {
        const asks = asking(blocks.filter((b) => b?.type === 'text').map((b) => b.text).join('\n'))
        // except one asked of the person in a turn they began, which stands until they speak
        kept.held ||= kept.theirs && asks
        kept.asked = kept.held || asks
      }
    }
    if (line.includes('"away_summary"')) {
      const row = parsed(line)
      const text = row?.type === 'system' && row.subtype === 'away_summary' && recapText(row.content ?? '')
      if (text) kept.recap = { text, at: Date.parse(row.timestamp) }
    }
    if (line.includes('"scheduledFor"')) {
      const row = parsed(line)
      const due = row?.type === 'user' && row.toolUseResult?.scheduledFor
      if (due) kept.wake = { due, at: Date.parse(row.timestamp) }
    }
    if ((line.includes('"type":"assistant"') || line.includes('"type":"user"')) && !localRow(line)) last.row = line
    const theirs = saidOn(line)
    for (const said of theirs) {
      kept.asked = kept.held = false
      // an answer or a press says what was chosen, not what the session is on
      if (!said.question && !said.pressed && saysSomething(said.text)) {
        kept.words = oneLine(said.text)
        kept.wordsAt = said.at
      }
    }
    if (theirs.length) kept.theirs = true
    // a colleague's message or a task's notice begins a turn that is not the person's
    else if (line.includes('"origin"') && line.includes('"type":"user"')) {
      const row = parsed(line)
      if (row?.type === 'user' && row.origin) kept.theirs = false
    }
  }
  if (!last.first) {
    last.first = /"timestamp":"([^"]+)"/.exec(line)?.[1]
    if (last.first) kept.began = Math.min(kept.began ?? Infinity, Date.parse(last.first) || Infinity)
  }
  const was = last.stood ?? kept.cwd
  const cwd = /"cwd":"([^"\\]+)"/.exec(line)?.[1]
  if (cwd && cwd !== last.stood) {
    last.stood = cwd
    const at = Date.parse(parsed(line)?.timestamp) || 0
    touch(kept, cwd, at)
    if (!repoAt(cwd)) touch(kept, `${cwd}/*`, at) // it stands above repositories
  }
  if (line.includes('"type":"pr-link"')) {
    const row = parsed(line)
    if (row?.type === 'pr-link' && Number.isInteger(row.prNumber)) {
      const key = `${row.prRepository}#${row.prNumber}`
      kept.prs[key] = Date.parse(row.timestamp) || 0
      kept.prOn ??= {}
      // only a number first seen while one command opening a pull request is unanswered is known to be that one's
      const heads = Object.values(kept.creating)
      if (main && !(key in kept.prOn)) kept.prOn[key] = heads.length === 1 ? heads[0] : null
    }
  }
  if (line.includes('"tool_result"')) for (const id of Object.keys(kept.creating)) if (line.includes(id)) delete kept.creating[id]
  if (line.includes('"tool_result"') && Object.keys(kept.crons).some((id) => line.includes(id))) cronsTell(kept, parsed(line))
  const calls = line.includes('"type":"tool_use"') && /"command":|"name":"(?:EnterWorktree|ScheduleWakeup|Cron)/.test(line)
  if (!calls && !line.includes('_path"') && !line.includes('"bashEditDiff"')) return
  const row = parsed(line)
  const at = Date.parse(row?.timestamp) || 0
  if (row?.type === 'assistant' && Array.isArray(row.message?.content)) {
    // a call may be written down only once it has moved the shell
    callsTell(kept, row, at, main, [...new Set([row.cwd, was].filter(Boolean))])
  }
  const content = row?.type === 'assistant' && Array.isArray(row.message?.content) ? row.message.content : []
  for (const b of main ? content : []) {
    const head = b?.name === 'Bash' && typeof b.input?.command === 'string' ? openedFrom(b.input.command) : undefined
    if (head !== undefined) kept.creating[b.id] = head
  }
  const edited = content.map((b) => ['Edit', 'Write', 'NotebookEdit'].includes(b?.name) && (b.input?.file_path ?? b.input?.notebook_path))
  const diff = row?.toolUseResult?.bashEditDiff?.files
  if (Array.isArray(diff)) edited.push(...diff.map((f) => f?.filePath))
  // an agent's transcript may be read after one with a later edit of the same file
  for (const file of edited) if (typeof file === 'string' && path.isAbsolute(file)) kept.edits[file] = Math.max(kept.edits[file] ?? 0, at)
}

/** Reads what a transcript gained since last time into `kept`; past the deadline only its tail. */
function readNew(kept, file, main, deadline) {
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size
  if (size === undefined) return
  let from = kept.read[file] ?? 0
  if (size < from) from = 0
  if (size === from) return
  const last = {}
  let next = from
  let lines = 0
  const whole = Date.now() < deadline && eachLine(file, (line, end) => {
    if (++lines % 500 === 0 && Date.now() >= deadline) throw new Error('out of time')
    keep(kept, line, main, last)
    next = end
  }, from)
  if (!whole) {
    const tail = added(file, next, TAIL)
    if (size - next > TAIL) kept.partial = true
    for (const line of tail.lines) keep(kept, line, main, last)
    next = tail.next
  }
  kept.read[file] = next
  const cwd = parsed(last.cwd ?? '')?.cwd
  if (cwd) kept.cwd = cwd
  const rowAt = Date.parse(parsed(last.row ?? '')?.timestamp)
  if (rowAt) kept.turnAt = rowAt
}

const agentDir = (transcript) => transcript.replace(/\.jsonl$/, '/subagents')

/** The transcripts of a session's agents, each with the path of its record. */
function agentFiles(transcript) {
  let names = []
  try { names = fs.readdirSync(agentDir(transcript), { recursive: true }) } catch {}
  return names.filter((n) => n.endsWith('.jsonl')).map((n) => {
    const file = `${agentDir(transcript)}/${n}`
    return { file, meta: file.replace(/\.jsonl$/, '.meta.json') }
  })
}

const mtime = (file) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0

/** Whether an agent's transcript ends in the row an interrupt or a stop writes. */
function interrupted(file) {
  for (const line of added(file, 0, END).lines.reverse()) {
    const row = parsed(line)
    if (row?.type === 'assistant') return false
    if (row?.type !== 'user') continue
    const content = row.message?.content
    const text = Array.isArray(content) ? content.find((b) => b?.type === 'text')?.text : content
    return String(text).startsWith('[Request interrupted by user')
  }
  return false
}

/** The agents at work: not finished or stopped, and written since this process of the session started. */
const agentsAtWork = (transcript, startedAt) => agentFiles(transcript).filter(({ file, meta }) => {
  const record = readJson(meta)
  return record && record.finished !== true && !record.isWholeTurn && Math.max(mtime(meta), mtime(file)) >= startedAt && !interrupted(file)
})

// ---- what a waiting session asks

/** The last call of a transcript that has no result yet. */
function unanswered(file) {
  const calls = new Map()
  const answered = new Set()
  for (const line of added(file, 0, 1024 * 1024).lines) {
    if (!line.includes('"tool_use')) continue
    const row = parsed(line)
    const content = row?.message?.content
    for (const b of Array.isArray(content) ? content : []) {
      // other rows (what was sent to the API, say) repeat a call after its result
      if (b?.type === 'tool_use' && row.type === 'assistant') calls.set(b.id, b)
      if (b?.type === 'tool_result') answered.add(b.tool_use_id)
    }
  }
  return [...calls.values()].filter((c) => !answered.has(c.id)).at(-1) ?? null
}

/** What the box of a waiting session holds; null when no call of it can be seen. */
function boxAsks(waitingFor, transcript, startedAt) {
  let call = transcript && unanswered(transcript)
  // a box raised by an agent leaves the session's own transcript waiting on the launch, or on nothing
  if (transcript && (!call || ['Agent', 'Task'].includes(call.name))) {
    call = agentsAtWork(transcript, startedAt).sort((a, b) => mtime(b.file) - mtime(a.file)).map((a) => unanswered(a.file)).find(Boolean) ?? call
  }
  // the call behind a permission box may be written only once it is answered
  if (!call) return waitingFor === 'permission prompt' ? { kind: 'permission', text: '', tool: null } : null
  const tool = call.name ?? null
  const input = call.input ?? {}
  if (tool === 'AskUserQuestion') return { kind: 'question', text: oneLine(input.questions?.[0]?.question ?? ''), tool }
  const what = input.command ?? (input.file_path && path.basename(input.file_path)) ?? input.description ?? input.url ?? ''
  return { kind: waitingFor === 'input needed' ? 'question' : 'permission', text: oneLine(what, 60), tool }
}

// ---- files

// Map.groupBy needs a newer Node than LCW asks for
const byTree = (files) => files.reduce((map, f) => map.set(f.tree, [...(map.get(f.tree) ?? []), f]), new Map())

let gitBy = Infinity

/** Runs fn with its git calls ending by `until`; past that they throw, and what they would have said stays unknown. */
function within(until, fn) {
  const was = gitBy
  gitBy = until ?? Infinity
  known.clear()
  try { return fn() } finally { gitBy = was }
}

const git = (cwd, args, input) => {
  const left = gitBy - Date.now()
  if (left <= 0) throw new Error('out of time')
  try {
    return execFileSync('git', ['--no-optional-locks', ...args], {
      cwd, input, encoding: 'utf8', timeout: Math.min(5000, Math.ceil(left)), killSignal: 'SIGKILL', maxBuffer: 1 << 26, stdio: ['pipe', 'pipe', 'ignore'],
    })
  } catch (e) {
    if (e.status === 1) return String(e.stdout ?? '') // check-ignore, when nothing is ignored
    throw e
  }
}

/** The main branch's refs this repository has; a merge made on a server shows once fetched. */
const mainRefs = (repo) => once(`main ${repo}`, () => git(repo, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/HEAD',
  'refs/remotes/origin/main', 'refs/remotes/origin/master', 'refs/heads/main', 'refs/heads/master']).split('\n').filter(Boolean))

// what was last fetched is newer than a local branch nobody pulled
const mainTip = (refs) => refs.find((r) => r.startsWith('refs/remotes/')) ?? refs[0]

/** The refs that say what has landed: a remote's main where there is one, as what only the local one has was never pushed. */
const landedRefs = (repo) => {
  const remote = mainRefs(repo).filter((ref) => ref.startsWith('refs/remotes/'))
  return remote.length ? remote : mainRefs(repo)
}

/** The refs that hold commits the main branch lacks, by name: { at, track }, the time of the last commit and how the branch stands to its remote's. */
const unmergedRefs = (repo) => once(`unmerged ${repo}`, () => new Map(git(repo, ['for-each-ref', ...mainRefs(repo).map((ref) => `--no-merged=${ref}`),
  '--format=%(refname)%00%(committerdate:unix)%00%(upstream:track)', 'refs/heads', 'refs/remotes', 'refs/stash']).split('\n').filter(Boolean)
  .map((l) => l.split('\0')).map(([ref, at, track]) => [ref, { at: at * 1000, track }])))

/**
 * The repository `dir` is in and the commit its main branch is at, the one `landedRefs` puts first: { repo, tip }, read
 * from git's own files so that asking at every step starts no process. null outside a repository. packed-refs can be
 * megabytes, so what was found in it is kept: `seen` is that, by repository, and `read` what to keep in its place.
 */
export function mainAt(dir, seen) {
  const { repo } = placeOf(dir)
  if (!repo) return null
  const { common } = gitDirs(repo)
  const file = `${common}/packed-refs`
  let kept, lines, read
  const packed = (ref) => {
    if (!kept) {
      const stat = fs.statSync(file, { throwIfNoEntry: false })
      const at = stat ? `${stat.mtimeMs} ${stat.size}` : ''
      kept = seen?.[repo]?.at === at ? seen[repo] : { at, refs: {} }
    }
    if (kept.at && !(ref in kept.refs)) {
      lines ??= (readText(file) ?? '').split('\n')
      read = kept = { at: kept.at, refs: { ...kept.refs, [ref]: lines.find((line) => line.endsWith(` ${ref}`))?.split(' ')[0] ?? '' } }
    }
    return kept.refs[ref]
  }
  const at = (ref) => {
    const own = readText(`${common}/${ref}`)?.trim()
    if (own?.startsWith('ref: ')) return at(own.slice('ref: '.length))
    return own || packed(ref)
  }
  let tip
  for (const ref of ['remotes/origin/HEAD', 'remotes/origin/main', 'remotes/origin/master', 'heads/main', 'heads/master']) {
    tip = at(`refs/${ref}`)
    if (tip) break
  }
  return { repo, tip, read: read && kept }
}

/**
 * What the main branch gained from one commit to another, { commits, files }; nothing where git no longer has one of
 * them, and it throws where git gives no answer by `until`.
 */
export function mainSince(repo, from, to, { until } = {}) {
  return within(until, () => {
    try {
      const commits = Number(git(repo, ['rev-list', '--count', `${from}..${to}`]))
      return { commits, files: git(repo, ['diff', '--name-only', '--no-renames', '-z', from, to]).split('\0').filter(Boolean) }
    } catch (e) {
      if (e.status === 128) return { commits: 0, files: [] } // a rewritten main, its old commit since pruned
      throw e
    }
  })
}

/** The files that main's commit is still to reach in these places of work; throws where git does not say. */
export const behindMain = (places, tip, { until } = {}) => within(until, () => places.flatMap((place) => filesBehind(place, tip)))

/** Where work at `from` parted from the main branch; '' where they share nothing or nothing is committed. */
const forkOf = (cwd, from, refs) => once(`fork ${cwd} ${from} ${refs}`, () => {
  try { return git(cwd, ['merge-base', from, ...refs]).trim() } catch { return '' }
})

// a command line holds only so much
const inParts = (list, fn) => Array.from({ length: Math.ceil(list.length / 500) }, (_, i) => fn(list.slice(i * 500, (i + 1) * 500))).flat()

/** Of each path, the contents the main branch has been given since `fork`. */
function gained(repo, refs, fork, rels) {
  const seen = new Map()
  inParts(rels, (part) => {
    const raw = git(repo, ['--literal-pathspecs', 'log', ...refs, '--not', fork, '-m', '--full-history', '--no-renames', '--no-abbrev', '--format=', '--raw', '-z', '--', ...part])
    const tokens = raw.split('\0')
    for (let i = 0; i < tokens.length - 1; i++) {
      const meta = /:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) \w+\s*$/.exec(tokens[i])
      if (meta) seen.set(tokens[i + 1], (seen.get(tokens[i + 1]) ?? new Set()).add(meta[1]))
    }
    return []
  })
  return seen
}

/**
 * Of the files, each { rel, tree } or { rel, ref } for one read from a branch, those the main branch may not have. It has
 * what it holds now and what it was given since the work parted from it: a file put back to an older version is neither.
 */
function unlanded(repo, files, refs = files.length ? mainRefs(repo) : []) {
  if (!files.length || !refs.length) return files
  const tip = mainTip(refs)
  const blobs = new Map() // null for a file that is gone
  const present = files.filter((f) => !f.ref && fs.statSync(`${f.tree}/${f.rel}`, { throwIfNoEntry: false })?.isFile())
  for (const [tree, here] of byTree(present)) {
    const hashes = git(tree, ['hash-object', '--stdin-paths'], here.map((f) => `${f.rel}\n`).join('')).split('\n')
    here.forEach((f, i) => blobs.set(f, hashes[i]))
  }
  const asked = files.filter((f) => f.ref || blobs.has(f) || !fs.existsSync(`${f.tree}/${f.rel}`))
  const found = git(repo, ['cat-file', '--batch-check'], asked.map((f) => `${tip}:${f.rel}\n${f.ref ?? tip}:${f.rel}\n`).join('')).split('\n')
  const blobIn = (line) => (line.endsWith(' missing') ? null : line.split(' ')[0])
  const landed = new Set(asked.filter((f, i) => {
    if (f.ref) blobs.set(f, blobIn(found[2 * i + 1]))
    return (blobs.get(f) ?? null) === blobIn(found[2 * i])
  }))

  const forks = new Map()
  for (const f of asked.filter((f) => !landed.has(f))) {
    const fork = forkOf(f.ref ? repo : f.tree, f.ref ?? 'HEAD', refs)
    if (fork) forks.set(fork, [...(forks.get(fork) ?? []), f])
  }
  for (const [fork, here] of forks) {
    const seen = gained(repo, refs, fork, [...new Set(here.map((f) => f.rel))])
    for (const f of here) if (seen.get(f.rel)?.has(blobs.get(f))) landed.add(f)
    // a file that neither the work's commits nor its checkout changed is the main branch's own, however old
    for (const [tree, idle] of byTree(here.filter((f) => !f.ref && !landed.has(f)))) {
      const changed = new Set([...inParts(idle.map((f) => f.rel), (part) => statusOf(tree, ['--', ...part])), ...committedIn(tree, 'HEAD', undefined, [fork], [])])
      for (const f of idle) if (!changed.has(f.rel)) landed.add(f)
    }
  }
  return files.filter((f) => !landed.has(f))
}

/** The numbers of the pull requests a repository's main branch holds a merge of; null where it has none to look at. */
const mergedPrs = (repo) => once(`merged ${repo}`, () => {
  const tip = mainTip(mainRefs(repo))
  if (!tip) return null
  const subjects = git(repo, ['log', tip, '-E', '--grep=^Merge pull request #[0-9]+ ', '--grep=\\(#[0-9]+\\)$', '--format=%s']).split('\n')
  // --grep looks at the whole message
  return new Set(subjects.map((subject) => /^Merge pull request #(\d+) |\(#(\d+)\)$/.exec(subject)).filter(Boolean).map((m) => Number(m[1] ?? m[2])))
})

const remotesOf = (repo) => once(`remotes ${repo}`, () => [...(readText(`${gitDirs(repo).common}/config`) ?? '').matchAll(/^\s*url\s*=\s*(\S+)/gm)]
  .map((m) => m[1].toLowerCase().replace(/(\.git)?\/?$/, '')))

/** Whether merging a ref now would change nothing: squashed onto a main branch that had moved on, no file is as it was. */
function addsNothing(repo, ref, refs) {
  const tip = mainTip(refs)
  if (!tip) return false
  try { return mergesAway(repo, tip, ref) } catch { return false }
}

/** Whether merging `from` into `tip` gives the tree `tip` already has; throws where git gives no answer. */
const mergesAway = (cwd, tip, from) => git(cwd, ['merge-tree', '--write-tree', tip, from]).split('\n')[0] === git(cwd, ['rev-parse', `${tip}^{tree}`]).trim()

/**
 * The files of a place of work, [folder, commit, files], that main's commit is still to reach: none where it is held
 * there, and only the uncommitted ones where main already has all the place would merge, as after a squash or a
 * rebase. Throws where git gives no answer in time.
 */
function filesBehind([dir, from, rels], tip) {
  const fork = git(dir, ['merge-base', tip, from]).trim()
  if (fork === tip) return []
  let landed = false
  try { landed = !!fork && mergesAway(dir, tip, from) } catch (e) {
    if (e.status == null) throw e // any exit code is a git that cannot try the merge, so the place counts as behind
  }
  if (!landed) return rels
  const dirty = from === 'HEAD' ? uncommitted(dir) : []
  return rels.filter((rel) => dirty.includes(rel))
}

/** Whether a branch still holds work main lacks: it may have landed under another number, or by a rebase. */
function holdsWork(repo, branch) {
  // under any remote, as a branch may have been pushed to a fork
  const refs = [...unmergedRefs(repo).keys()].filter((ref) => ref === `refs/heads/${branch}` || (ref.startsWith('refs/remotes/') && ref.split('/').slice(3).join('/') === branch))
  return refs.some((ref) => {
    const files = committedIn(repo, ref, undefined, mainRefs(repo), []).map((rel) => ({ rel, ref }))
    return unlanded(repo, files, landedRefs(repo)).length > 0
  })
}

/** Of the pull requests the session linked, the last that these repositories hold no merge of, and whether one is of none of them. */
function unmergedPr(s, repos) {
  let [pr, untold] = [null, false]
  for (const [key] of Object.entries(s.kept.prs).sort((a, b) => b[1] - a[1])) {
    const [slug, number] = key.toLowerCase().split('#')
    const repo = repos.find((r) => remotesOf(r).some((url) => url.endsWith(`/${slug}`) || url.endsWith(`:${slug}`)))
    const merged = repo && mergedPrs(repo)
    const branch = s.kept.prOn?.[key]
    if (!merged) untold = true
    else if (!merged.has(Number(number)) && (!branch || holdsWork(repo, branch))) pr ??= Number(number)
  }
  return { pr, untold }
}

/** The files of the commits `tip` has that the main branch lacks; after a `base`, only what is not a merge's or below it. */
function committedIn(cwd, tip, base, refs, paths) {
  // -c names of a merge what neither side had
  const its = base ? ['--first-parent', '--no-merges', '--ignore-missing'] : ['-c']
  const not = [...(base ? [base] : []), ...refs]
  if (!not.length) return []
  const log = ['--literal-pathspecs', 'log', ...its, tip, '--not', ...not, '--no-renames', '--full-history', '--format=', '--name-only', '-z', ...paths]
  return git(cwd, log).split('\0').map((l) => l.replace(/^\n+/, '')).filter(Boolean)
}

const statusOf = (tree, paths = []) => git(tree, ['--literal-pathspecs', 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', ...paths])
  .split('\0').filter(Boolean).map((l) => l.slice(3))
const uncommitted = (tree) => once(`status ${tree}`, () => statusOf(tree))

/**
 * What a worktree holds that the main branch may not: uncommitted files, and those of commits it lacks; `only` asks of
 * one file. A run's worktree gives the commit it started from as `base`: what that holds, or a merge brought, is not its.
 * Unless `all` of it is its maker's, only commits on no other branch count.
 */
function changedIn(tree, repo, only, base, all) {
  const paths = only ? ['--', only] : []
  const dirty = only ? statusOf(tree, paths) : uncommitted(tree)
  const { branch } = headOf(tree)
  const not = all ? mainRefs(repo) : [...mainRefs(repo), ...(branch ? [`--exclude=${branch}`] : []), '--branches', '--remotes']
  const committed = only && dirty.length ? [] : committedIn(tree, 'HEAD', all ? base : undefined, not, paths)
  return [...new Set([...dirty, ...committed])].map((rel) => ({ rel, tree }))
}

/**
 * What the session's branches hold that the main branch lacks, each { rel, ref }, leaving out those of the worktrees
 * git is already asked in. A run's branch, the one with a base, is all its session's; of another only what it edited.
 */
function branchFiles(s, standing, only) {
  const { repo } = s
  const edits = Object.keys(s.kept.edits)
  const edited = (rel) => edits.some((file) => file.endsWith(`/${rel}`))
  const wanted = Object.entries(s.kept.branches ?? {}).filter(([name, base]) => !standing.has(name) && (base || !only || edited(only)))
  if (!repo || !wanted.length) return []
  const refs = unmergedRefs(repo)
  return wanted.flatMap(([name, base]) => {
    const local = refs.get(`refs/heads/${name}`)?.track
    const ref = local === undefined ? `refs/remotes/origin/${name}` : `refs/heads/${name}`
    if (local === undefined && !refs.has(ref)) return []
    // gone from the remote once merged, or committed to again since: its content says which
    if (local === '[gone]' && addsNothing(repo, ref, mainRefs(repo))) return []
    // true marks a branch of a worktree it made: all of it is the session's, from wherever it was started
    const files = committedIn(repo, ref, typeof base === 'string' ? base : undefined, mainRefs(repo), only ? ['--', only] : [])
    return files.filter((rel) => base || edited(rel)).map((rel) => ({ rel, ref }))
  })
}

/** The recorded edits as files of the repository, newest first; those of another one, or ignored, are left out. */
function editedFiles(edits, repo, cwd, skip, only) {
  const files = []
  for (const [file] of Object.entries(edits).sort((a, b) => b[1] - a[1])) {
    if (only && !file.endsWith(`/${only}`)) continue
    const at = placed(path.dirname(file))
    const tree = repo ? at.checkout : cwd
    const rel = path.relative(tree, file)
    if (at.repo !== repo || rel.startsWith('..') || path.isAbsolute(rel) || rel.startsWith('.claude/worktrees/') || skip.includes(tree) || (only && rel !== only)) continue
    files.push({ rel, tree })
  }
  if (!repo) return files
  const ignored = new Set()
  for (const [tree, here] of byTree(files)) {
    for (const rel of git(tree, ['check-ignore', '-z', '--stdin'], here.map((f) => `${f.rel}\0`).join('')).split('\0')) ignored.add(`${tree}/${rel}`)
  }
  return files.filter((f) => !ignored.has(`${f.tree}/${f.rel}`))
}

/** The linked worktrees of a repository, read without git. */
const linkedTrees = (repo) => once(`trees ${repo}`, () => {
  const { common } = gitDirs(repo)
  let names = []
  try { names = fs.readdirSync(`${common}/worktrees`) } catch {}
  return names.map((name) => `${common}/worktrees/${name}`)
    .map((dir) => path.dirname(path.resolve(dir, readText(`${dir}/gitdir`)?.trim() ?? ''))).filter((tree) => fs.existsSync(`${tree}/.git`))
})

/** Whether a branch was made new by a command of this time, as its own log and that of its pushes have it. */
const bornWith = (repo, branch, at) => once(`born ${repo} ${branch} ${at}`, () => [`heads/${branch}`, `remotes/origin/${branch}`].every((ref) => {
  const first = (readText(`${gitDirs(repo).common}/logs/refs/${ref}`) ?? '').split('\n', 1)[0]
  const time = />\s(\d+)\s/.exec(first)?.[1]
  return !time || (time * 1000 >= at - MIN && !first.endsWith(`Created from origin/${branch}`))
}))

/**
 * The worktrees that are a session's, each { tree, all }: those it was started in, its run works in, or it or its
 * agents entered or made. `all` is false for one made on a branch that was there before, which may be another's.
 */
function heldTrees(s, repo = s.repo) {
  if (!repo) return []
  const run = s.run?.state
  const started = typeof s.record?.cwd === 'string' ? placed(s.record.cwd).checkout : null
  const own = new Set([started, run?.worktree, ...openWaves(run).map((w) => w.worktree), ...Object.keys(s.kept.entered)].filter(Boolean).map(real))
  const made = new Map(Object.entries(s.kept.made).map(([dir, how]) => [real(dir), how]))
  return linkedTrees(repo).flatMap((tree) => {
    const now = headOf(tree).branch
    const how = made.get(real(tree))
    // one older than the command is not of its making: it failed
    const its = how && mtime(`${tree}/.git`) >= how.at - MIN
    const fresh = (branch, at) => !!branch && at !== undefined && bornWith(repo, branch, at)
    const all = own.has(real(tree)) || (its && fresh(how.branch, how.at)) || fresh(now, s.kept.created[now])
    return all || its ? [{ tree, all }] : []
  })
}

/** The files a session has changed and not landed, `left`, newest edits first, and `on`, the [folder, commit, files] they were found at; `only` asks of one file. */
function filesOf(s, only) {
  const { repo, run } = s
  const bases = new Map((run ? [run.state, ...(run.state.sweep?.waves ?? [])] : []).map((w) => [w.worktree, w.base]))
  const trees = heldTrees(s)
  const whole = trees.filter((t) => t.all).map((t) => t.tree)
  const all = editedFiles(s.kept.edits, repo, s.cwd, whole, only)
  for (const { tree, all: its } of trees) all.push(...changedIn(tree, repo, only, bases.get(tree) ?? [...bases].find(([t]) => t && real(t) === real(tree))?.[1], its))
  const gone = branchFiles(s, new Set(whole.map((tree) => headOf(tree).branch)), only)
  all.push(...gone)
  const open = repo ? unlanded(repo, all) : all
  const left = [...new Set(open.map((f) => f.rel))]
  const places = new Map()
  for (const f of open) {
    const [dir, from] = f.ref ? [repo, f.ref] : [f.tree, 'HEAD']
    const key = `${dir}\0${from}`
    if (!places.has(key)) places.set(key, [dir, from, []])
    places.get(key)[2].push(f.rel)
  }
  const on = [...places.values()]
  return { left, on, from: trees.length || gone.length ? 'git' : 'edits' }
}

/**
 * Remembers the branches the session's work is on, by name with the commit a run started it from, since the worktree
 * and the run's binding may both be gone while the branch still waits to be merged.
 */
function remember(s) {
  if (!s.repo) return
  const branches = (s.kept.branches ??= {})
  for (const dir of s.runDirs) {
    const state = loadState(runPaths(dir))
    if (!state || !s.ids.includes(state.driver) || state.repoRoot !== s.repo) continue
    for (const { branch, base } of [state, ...(state.sweep?.waves ?? [])]) if (branch && base) branches[branch] = base
  }
  for (const [branch, at] of Object.entries(s.kept.created)) if (!branches[branch] && bornWith(s.repo, branch, at)) branches[branch] = true
  for (const { tree, all } of heldTrees(s)) {
    const { branch } = headOf(tree)
    if (all && branch && typeof branches[branch] !== 'string') branches[branch] = true
  }
  for (const dir of new Set(Object.keys(s.kept.edits).map((file) => path.dirname(file)))) {
    const at = placed(dir)
    const { branch } = at.repo === s.repo && at.checkout !== at.repo ? headOf(at.checkout) : {}
    if (branch) branches[branch] ??= null
  }
}

/** The edits of a session's agents are in transcripts of their own, and so is what its tab did before a /clear. */
function readAgents(s, deadline) {
  for (const file of s.earlier ?? []) readNew(s.kept, file, false, deadline)
  for (const own of [s.transcript, ...(s.earlier ?? [])]) if (own) for (const { file } of agentFiles(own)) readNew(s.kept, file, false, deadline)
  remember(s)
  save(s)
}

// ---- whether a session can be closed

// a copy to try something on, in a temporary folder and with nowhere outside one to push to, is thrown away with it
const TEMPORARY = /^(?:\/private)?\/tmp\/claude-\d+\//
const passing = (dir) => [dir, real(dir)].some((d) => TEMPORARY.test(d) || d.toLowerCase().startsWith(`${real(os.tmpdir()).toLowerCase()}/`))
const thrownAway = (repo) => passing(repo) && remotesOf(repo).every(passing)

/** The repositories a session, its agents and the commands of both touched. */
function reposOf(s) {
  const waiting = Object.entries(s.kept.paths)
  s.kept.paths = {}
  for (const [place, at] of waiting) touch(s.kept, place, at)
  save(s)
  const all = [...Object.keys(s.kept.edits).flatMap(reposAt), ...Object.keys(s.kept.repos), s.repo]
  return [...new Map(all.filter((repo) => repo && isCheckout(repo) && (repo === s.repo || !thrownAway(repo))).map((repo) => [real(repo), repo])).values()]
}

/** When a file was last changed, moved and made; for one that is gone, when its folder changed. */
function timesOf(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (stat) return [stat.mtimeMs, stat.ctimeMs, stat.birthtimeMs]
  let dir = path.dirname(file)
  while (!fs.existsSync(dir)) dir = path.dirname(dir)
  return [mtime(dir)]
}

/** The commits HEAD stood on, detached, when it was moved elsewhere: its log names such a place by its hash. */
const leftBehind = (tree, since) => new Set((readText(`${gitDirs(tree).own}/logs/HEAD`) ?? '').split('\n')
  .map((line) => /^([0-9a-f]{40,}) .*> (\d+) [+-]\d{4}\tcheckout: moving from \1 to /.exec(line))
  .filter((m) => m && m[2] * 1000 >= since).map((m) => m[1]))

/**
 * All unmerged work of a repository since a time, whoever made it, each { times } and, unless a stash, { rel } with the
 * { tree } it lies in or the { branch } it is on: uncommitted files of every worktree, and commits the main branch lacks.
 */
const workIn = (repo, since) => once(`work ${repo}`, () => {
  const main = mainRefs(repo)
  const committed = (ref, not, where) => {
    const files = new Map()
    let times = []
    for (const part of git(repo, ['log', ref, '--not', ...not, '-c', '--no-renames', '--name-only', '-z', '--format=%x01%ct %at']).split('\0')) {
      const text = part.replace(/^\n+/, '')
      if (text.startsWith('\x01')) times = text.slice(1).split(' ').map((t) => t * 1000)
      else if (text) files.set(text, [...(files.get(text) ?? []), ...times])
    }
    return [...files].map(([rel, at]) => ({ rel, ref, times: at, ...where }))
  }
  const work = []
  const landedIn = landedRefs(repo)
  // a commit of the local main that no remote has was never pushed
  for (const ref of main.filter((ref) => !landedIn.includes(ref))) work.push(...committed(ref, landedIn, { branch: ref.slice('refs/heads/'.length) }))
  const trees = [...new Map([repo, ...linkedTrees(repo)].map((tree) => [real(tree), tree])).values()]
  const standing = new Set(trees.map(real))
  for (const tree of trees) {
    for (const rel of uncommitted(tree)) if (!rel.endsWith('/') || !standing.has(real(`${tree}/${rel.slice(0, -1)}`))) work.push({ rel, tree, times: timesOf(`${tree}/${rel}`) })
    const { commit } = headOf(tree)
    if (commit) work.push(...committed(commit, [...main, '--branches', '--remotes'], { tree }))
    for (const left of leftBehind(tree, since)) work.push(...committed(left, [...main, '--branches', '--remotes'], { tree, loose: true }))
  }
  const refs = unmergedRefs(repo)
  for (const [ref, { at }] of refs) {
    const branch = /^refs\/(?:heads|remotes\/[^/]+)\/(.+)$/.exec(ref)?.[1]
    // a branch may be gone here once pushed; what others pushed is no work of this computer
    const here = ref.startsWith('refs/heads/') || (!refs.has(`refs/heads/${branch}`) && readText(`${gitDirs(repo).common}/logs/${ref}`)?.includes('update by push'))
    if (branch && here && at >= since) work.push(...committed(ref, main, { branch }))
  }
  const recent = work.filter(({ times }) => times.some((t) => t >= since))
  const left = recent.length > MOST_LANDED ? recent : unlanded(repo, recent, landedIn)
  const landed = new Set([...new Set(left.map((w) => w.branch && w.ref).filter(Boolean))].filter((ref) => addsNothing(repo, ref, landedIn)))
  const stashes = !refs.has('refs/stash') ? [] : git(repo, ['stash', 'list', '--format=%ct']).split('\n').filter(Boolean).map((t) => ({ times: [t * 1000] }))
  return [...left.filter((w) => !landed.has(w.ref)), ...stashes]
})

/** Whether the trace of a session has this piece of a repository's work as its own. */
function holds(s, repo, { rel, tree, branch, times }) {
  // the files listed as a session's take the local main as landed, so what waits there to be pushed is said by nobody's list
  if (!rel || branch === 'main' || branch === 'master') return false
  const trees = once(`held ${s.pid} ${repo}`, () => heldTrees(s, repo).map((t) => ({ ...t, at: real(t.tree), branch: headOf(t.tree).branch })))
  const edits = Object.entries(s.kept.edits).filter(([file]) => file.endsWith(`/${rel}`))
  if (branch) {
    const base = s.repo === repo ? s.kept.branches?.[branch] : undefined
    return !!base || trees.some((t) => t.all && t.branch === branch) || (base === null && edits.length > 0)
  }
  // a file changed again long after its edit was changed by something else
  return trees.some((t) => t.at === real(tree)) || edits.some(([file, at]) => real(path.dirname(file)) === real(path.dirname(`${tree}/${rel}`)) && times[0] <= at + EDIT_LAG)
}

const startOf = (s) => Math.min(Number(s.record?.startedAt) || 0, s.kept.began ?? Infinity) - MIN

/** Whether a repository the session touched holds unmerged work made while it was active that no other open session holds. */
function mayHold(s, line, { peers, deadline, closeBy }) {
  const was = gitBy
  gitBy = Math.min(was, closeBy)
  try {
    for (const p of peers) once(`agents ${p.pid}`, () => { try { readAgents(p, deadline) } catch {} })
    const since = Math.min(...peers.map(startOf))
    // an agent may go on after the last turn
    const last = Math.max(line.since, ...[s.transcript, ...s.earlier].flatMap(agentFiles).map(({ file }) => mtime(file))) + MIN
    return reposOf(s).some((repo) => workIn(repo, since).some((work) => {
      if (!work.times.some((t) => t >= startOf(s) && t <= last)) return false
      // what it holds of its own repository is in its list of files; of another, it is only known here
      // one left behind is on no such list
      if (holds(s, repo, work)) return repo !== s.repo || !!work.loose
      return !peers.some((p) => p !== s && holds(p, repo, work))
    }))
  } finally {
    gitBy = was
  }
}

// ---- the sessions

/** Claude Code's own records of its sessions, by process id. */
function claudeRecords() {
  const records = new Map()
  let names = []
  try { names = fs.readdirSync(`${claudeDir()}/sessions`) } catch {}
  for (const name of names) {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1])
    const record = pid && readJson(`${claudeDir()}/sessions/${name}`)
    if (record) records.set(pid, record)
  }
  return records
}

// claudeAlive runs a command for each pid; which process it is now, the start stamps tell
const running = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

/** LCW's records of sessions that name a process, as { id, pid }. */
function recorded() {
  let names = []
  try { names = fs.readdirSync(`${home()}/sessions`) } catch {}
  return names.map((n) => ({ id: n.replace(/\.json$/, ''), pid: readJson(`${home()}/sessions/${n}`)?.claudePid })).filter((r) => r.pid > 0)
}

/** Whether a recorded session other than the one with these ids may be open, found out without starting a process. */
export function othersRunning(ids) {
  const mine = new Set(ids.filter(Boolean).map(idName))
  const records = recorded()
  const own = new Set(records.filter((r) => mine.has(r.id)).map((r) => r.pid))
  return records.some((r) => !own.has(r.pid) && running(r.pid))
}

/** The live sessions LCW has on record, without listing the machine's processes. */
function live(until) {
  const pids = new Set(recorded().map((r) => r.pid).filter(running))
  // only the stamps of these pids are wanted of claudeStarts, which asks for processes
  return liveSessions(claudeStarts([...pids].map((pid) => ({ pid, command: 'claude' })), { until }))
}

/** Claude Code pid -> how many further sessions started from its shell are running. */
function shellCounts(listed, records, sessions) {
  const procs = processes()
  const claudes = new Set(listed.map((s) => s.pid))
  const pids = new Map([...sessions].flatMap(([pid, { ids }]) => ids.map((id) => [id, pid])))
  const claudeOf = (id) => pids.get(idName(id))
  const dirs = runFolders(sessions, claudeOf)
  const others = new Set(procs.filter((p) => records.has(p.pid) && !claudes.has(p.pid)).map((p) => p.pid))
  let found = owners(procs, { claudes, dirs })
  const unplaced = [...others].filter((pid) => !found.has(pid))
  if (unplaced.length) {
    const environments = (ids) => {
      if (process.platform !== 'linux') {
        try { return psEnvironments(execFileSync('ps', ['-Eww', '-o', 'pid=,command=', '-p', ids.join(',')], { encoding: 'utf8', timeout: 3000, maxBuffer: 1 << 24 })) } catch { return new Map() }
      }
      return new Map(ids.flatMap((pid) => { try { return [[pid, envSession(fs.readFileSync(`/proc/${pid}/environ`, 'utf8'))]] } catch { return [] } }))
    }
    found = owners(procs, { claudes, dirs, marks: marksOf(unplaced, { environments, folders, claudeOf, claudes, dirs }) })
  }
  const counts = new Map()
  for (const pid of others) if (found.has(pid)) counts.set(found.get(pid), (counts.get(found.get(pid)) ?? 0) + 1)
  return counts
}

/**
 * The repository a session is of: its run's, else the one it was started in, which is that of its line wherever its
 * shell has moved since. null where its records name none. Starts no process.
 */
export function repositoryOf(id) {
  if (!id) return null
  const own = readJson(sessionFile(home(), id))
  const pid = own?.claudePid
  const run = typeof own?.runDir === 'string' ? open(own.runDir) : null
  const driver = run?.state.driver
  if (driver && (driver === id || readJson(sessionFile(home(), driver))?.claudePid === pid) && run.state.repoRoot) return run.state.repoRoot
  const record = pid > 0 ? readJson(`${claudeDir()}/sessions/${pid}.json`) : null
  return record?.sessionId === id && typeof record.cwd === 'string' ? placeOf(record.cwd).repo : null
}

/** What is known of one session without its transcript. */
function session(pid, { ids, runDirs }, record) {
  const current = typeof record?.sessionId === 'string' && /^[\w-]+$/.test(record.sessionId) ? record.sessionId : null
  const id = current ?? ids[0]
  const name = typeof record?.name === 'string' ? unmarked(record.name).replace(/[\s\p{Cc}]+/gu, ' ').trim() : ''
  return { pid, id, current, ids: [...new Set([id, ...ids])], runDirs, record, name: name || id.slice(0, 8), cwd: typeof record?.cwd === 'string' ? record.cwd : null, kept: { read: {}, edits: {}, made: {}, entered: {}, created: {}, repos: {}, paths: {}, prs: {}, crons: {}, creating: {} }, earlier: [] }
}

/** Fills in what the session's records, run and transcript say. */
function look(s, deadline, full) {
  const saved = readJson(posFile(s.id))
  // a read cut short by the budget is done again by a caller that has all the time it needs
  if (saved && !(saved.partial && full)) s.kept = saved
  // reading again cannot tell which branches a worktree that is gone since was on
  else s.kept.branches = (saved ?? readJson(posFile(s.id, BEFORE)))?.branches
  s.saved = saved ? JSON.stringify(saved) : ''
  s.transcript = transcriptOf(s.current, s.ids)
  s.earlier = s.ids.length > 1 ? s.ids.map((id) => transcriptOf(id, [])).filter((file) => file && file !== s.transcript) : []
  if (s.transcript) fs.accessSync(s.transcript, fs.constants.R_OK)
  if (s.transcript) readNew(s.kept, s.transcript, true, deadline)
  s.run = [...s.runDirs].map((dir) => open(dir)).find((r) => r && s.ids.includes(r.state.driver)) ?? null
  // the shell may be anywhere: it says which checkout, never which repository, unless the session started in none
  const started = s.cwd ? placeOf(s.cwd).repo : null
  const repo = s.run?.state.repoRoot ?? started
  const moved = s.kept.cwd
  if (moved && (!repo || placeOf(moved).repo === repo)) s.cwd = moved
  else if (repo && started !== repo) s.cwd = repo
  const place = s.cwd ? placeOf(s.cwd) : { checkout: null, repo: null }
  s.checkout = place.checkout
  s.repo = repo ?? place.repo
  remember(s)
  save(s)
}

function save(s) {
  const text = JSON.stringify(s.kept)
  if (text !== s.saved) writeJson(posFile(s.id), s.kept)
  s.saved = text
}

const real = (dir) => once(`real ${dir}`, () => { try { return fs.realpathSync(dir) } catch { return dir } })

/** Of the files a session named, those neither it nor its agents have edited since; none after a while, as an edit made by a shell command is not seen. */
function stillPlanned(s, files, since, deadline, now) {
  if (!files.length || now - since >= PLANNED_MS) return []
  try { readAgents(s, deadline) } catch {}
  const later = Object.entries(s.kept.edits).filter(([, at]) => at > since).map(([file]) => file)
  const repo = s.repo && real(s.repo)
  return files.filter((rel) => !later.some((file) => {
    if (!file.endsWith(`/${rel}`)) return false
    // by the path alone: a task's worktree is gone once its work has landed
    const [main, tree] = file.slice(0, -rel.length - 1).split('/.claude/worktrees/')
    if (tree !== undefined && !tree.includes('/')) return real(main) === repo
    const at = placeOf(path.dirname(file))
    return (at.repo && real(at.repo)) === repo && path.relative(s.repo ? at.checkout : s.cwd, file) === rel
  }))
}

/** Whether every record that could say a session holds something can be read. */
function readable(s) {
  if (s.unread || !s.record?.status || !s.transcript || s.kept.partial) return false
  if (s.ids.some((id) => [ownFile(id), asksFile(home(), id)].some((file) => fs.existsSync(file) && !readJson(file)))) return false
  return [...s.runDirs].every((dir) => { const { state } = runPaths(dir); return !fs.existsSync(state) || !!readJson(state) })
}

/** true when closing the session loses nothing, false when it holds something, null where that cannot be told. */
function closable(s, line, untold, context, asks) {
  if (!line.files || line.agents === null || line.shells === null || !readable(s)) return null
  const free = line.state === 'idle' && context.now - line.since >= LATELY_MS && !line.agents && !line.shells && !line.asks
    && !line.asked && !line.wakes && !asks.length && !line.own?.waits && !line.own?.files?.length && !line.files.list.length && !line.pr && !s.run
  return free && (untold || mayHold(s, line, context)) ? null : free
}

function lineOf(s, context) {
  const { now, want, deadline, shells } = context
  const line = {
    id: s.id, name: s.name, repo: s.repo ?? null, checkout: s.checkout ?? null, project: s.repo || s.cwd ? projectName(s.repo ?? s.cwd) : null,
    state: 'idle', since: null, at: 0, words: s.kept.words ?? null, asks: null, own: null, files: null, agents: null, shells: null, run: null, landing: false,
    pr: null, close: null, asked: null, wakes: null, recap: null, unsure: false,
  }
  // a recap says nothing of work the person asked for after it was written
  const { recap } = s.kept
  if (recap && !(s.kept.wordsAt > recap.at)) line.recap = recap
  const record = s.record ?? {}
  const startedAt = Number(record.startedAt) || 0
  const everything = ['files', 'agents', 'shells'].every((part) => want.includes(part))
  const part = (fill) => { try { fill() } catch {} } // what cannot be read is left unsaid

  part(() => {
    if (!s.run) return
    const tasks = workOf(s.run.state).tasks.filter((t) => t.status !== 'dropped')
    const { stage, title } = s.run.state
    line.run = { stage, progress: tasks.length ? `${tasks.filter((t) => t.status === 'done').length} of ${tasks.length}` : null, title: title ? unmarked(oneLine(title)) : null }
  })
  part(() => { if (want.includes('agents')) line.agents = s.transcript ? agentsAtWork(s.transcript, startedAt).length : 0 })
  // 'shell' is Claude Code's word for a command left running in the background
  if (shells) line.shells = Math.max(shells.get(s.pid) ?? 0, record.status === 'shell' ? 1 : 0)
  part(() => {
    if (!want.includes('files')) return
    readAgents(s, deadline)
    const { left, on, from } = filesOf(s)
    line.files = { list: left.slice(0, MOST_FILES), more: Math.max(0, left.length - MOST_FILES), from }
    // the uncut list, for comparing; not part of what is shown or handed on
    Object.defineProperty(line, 'changed', { value: left })
    Object.defineProperty(line, 'on', { value: on })
  })
  let untold = true
  part(() => {
    if (!line.files || !(line.files.list.length || everything)) return
    ({ pr: line.pr, untold } = unmergedPr(s, everything ? reposOf(s) : [s.repo].filter(Boolean)))
  })
  part(() => {
    const [id, own] = s.ids.map((id) => [id, readJson(ownFile(id))]).filter(([, o]) => o).sort((a, b) => b[1].at - a[1].at)[0] ?? []
    if (!own) return
    const nothingLeft = line.files && !line.files.list.length
    const stands = landingStands(own, now, (repo) => once(`tip ${repo}`, () => mainAt(repo)))
    // written down, or the next file it changes would bring back a landing that is over; a part-read transcript cannot
    // say that nothing is left
    if (own.landing && (!stands || (nothingLeft && !s.kept.partial))) writeOwn(id, { ...own, landing: false })
    // an older version may still write that the line waits on the person, which no longer counts;
    // where main was is a path, which other sessions are not to be shown
    const { forPerson, landingMain, ...said } = own
    line.own = {
      ...said,
      onAt: own.onAt ?? own.at,
      files: stillPlanned(s, own.files ?? [], own.filesAt ?? own.at, deadline, now),
      landing: stands && !nothingLeft,
    }
  })
  part(() => { line.landing = !!line.own?.landing || s.run?.state.stage === 'Ship' || openWaves(s.run?.state).some((w) => w.stage === 'Ship') })

  const activity = record.status ? null : s.ids.map((id) => readJson(activityFile(home(), id))).filter(Boolean).sort((a, b) => b.at - a.at)[0]
  let box = null
  if (record.status === 'waiting' || activity?.state === 'needs') part(() => { box = boxAsks(record.waitingFor, s.transcript, startedAt) })
  const boxed = menuOpen(record) ? ASKING_TOOLS.includes(box?.tool) : record.status === 'waiting' || activity?.state === 'needs'
  // a background command, a dev server say, may run for days and is no turn
  const busy = record.status ? !['idle', 'waiting', 'shell'].includes(record.status) : activity?.state === 'working'
  const changed = Number(record.statusUpdatedAt) || activity?.at || 0
  line.at = busy ? now : Math.max(s.kept.turnAt ?? 0, boxed ? changed : 0) || activity?.at || startedAt
  // of the id it has now alone: what was asked before a /clear is out of its box and its reach
  let asks = []
  part(() => { asks = asksOf([s.id]) })
  let wait = null
  part(() => { wait = waitsOn({ prompt: boxed, run: s.run?.state.asks, own: asks }) })
  if (boxed) line.asks = box
  if (!line.asks && wait?.ask) line.asks = { kind: 'question', text: oneLine(wait.ask.text), tool: null }

  if (wait) {
    line.state = 'waits'
    line.since = (boxed && changed) || Number(wait.ask?.at) || line.at
  } else {
    line.state = busy || line.agents > 0 ? 'work' : 'idle'
    // Claude Code's record also moves on a reload, so it does not say when an idle session stopped
    line.since = busy ? changed || line.at : line.at
  }
  // part of a transcript cannot say that nothing was asked or set
  const whole = !!s.transcript && !s.unread && !s.kept.partial
  line.asked = s.kept.asked || (whole ? false : null)
  const { wake, crons } = s.kept
  // a wakeup, and a schedule, ends with the process that set it
  line.wakes = (!!wake && wake.due > now && wake.at >= startedAt) || Object.values(crons).some((c) => c.at >= startedAt) || (whole ? false : null)
  part(() => { line.close = closable(s, line, untold, context, asks) })
  // a quick look leaves close unknown only because it did not look
  line.unsure = line.close === null && everything
  return Object.defineProperty(line, SOURCE, { value: { ...context, s } })
}

/** Saved positions of sessions that have ended are of no more use, nor, after a day, is what they wrote of themselves. An ask waits a month for its session to be opened again. */
function forget(sessions, listed, now) {
  const alive = new Set([...[...sessions.values()].flatMap(({ ids }) => ids), ...listed.map((s) => s.id)].map(idName))
  for (const [folder, age] of [['lines/pos', 0], [`lines/${BEFORE}`, 0], [`lines/${KEPT}`, 0], ['lines/own', DAY], ['asks', 30 * DAY]]) {
    let names = []
    try { names = fs.readdirSync(`${home()}/${folder}`) } catch {}
    for (const name of names) {
      const file = `${home()}/${folder}/${name}`
      if (name.endsWith('.json') && !alive.has(name.slice(0, -'.json'.length)) && (!age || now - mtime(file) >= age)) removeFile(file)
    }
  }
}

/**
 * A line for each open interactive session: { id, name, repo, checkout, project, state: 'waits'|'work'|'idle', since,
 * at, words, asks, own, files, agents, shells, run, landing, pr, close,
 * asked, wakes, recap, unsure }. repo keeps those of that repository. want names the dear
 * parts to work out ('files', 'agents', 'shells'), each null unless named. budget (ms) is what reading transcripts
 * may take before only their ends are read, `until` the time past which nothing more is asked of another program.
 */
export function openLines({ now = Date.now(), repo, want = [], budget, until } = {}) {
  const deadline = budget === undefined ? Infinity : Date.now() + budget
  known.clear()
  const sessions = live(until)
  const records = claudeRecords()
  const listed = []
  for (const [pid, entry] of sessions) {
    const record = records.get(pid)
    // `claude -p` calls itself interactive; its entry point tells it apart
    if ((record?.kind && record.kind !== 'interactive') || String(record?.entrypoint).startsWith('sdk-')) continue
    const s = session(pid, entry, record)
    try { look(s, deadline, budget === undefined) } catch { s.unread = true }
    listed.push(s)
  }
  forget(sessions, listed, now)

  let shells = null
  if (want.includes('shells')) try { shells = shellCounts(listed, records, sessions) } catch {}
  const wanted = repo && (placeOf(repo).repo ?? repo)
  const closeBy = Date.now() + CLOSE_MS
  return within(until, () => listed.filter((s) => !wanted || s.repo === wanted).map((s) => lineOf(s, { now, want, deadline, peers: listed, shells, closeBy })))
}

/** These lines of openLines with their files worked out too; `files` stays null where there was no time for it. */
export function withFiles(lines, { until } = {}) {
  return within(until, () => lines.map((line) => {
    const { s, want, ...rest } = line[SOURCE]
    return lineOf(s, { ...rest, want: [...want, 'files'] })
  }))
}

/**
 * Which of these lines' sessions have changed this file (a path from the repository's root) and not landed it:
 * { holders, missed }, missed those that could not be looked at by `until`. git is asked about this file alone.
 */
export function whoHolds(file, { lines, until } = {}) {
  return within(until, () => {
    const looks = lines.map((line) => {
      const { s, deadline } = line[SOURCE]
      try { readAgents(s, deadline) } catch {}
      return { line, s, recorded: Object.keys(s.kept.edits).some((f) => f.endsWith(`/${file}`)) }
    })
    const holders = []
    const missed = []
    // those that recorded an edit of it first, so that time runs out on the less likely
    for (const { line, s } of looks.sort((a, b) => b.recorded - a.recorded)) {
      try { if (filesOf(s, file).left.includes(file)) holders.push(line) } catch { missed.push(line) }
    }
    return { holders, missed }
  })
}
