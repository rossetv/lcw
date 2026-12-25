// One line for every open Claude Code session on this computer, read from what already exists at the moment somebody
// looks, so that a session nobody looks at pays nothing.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { activityFile, idName, runPaths, sessionFile } from '../../lib/key.mjs'
import { openWaves, workOf } from '../../lib/banner.mjs'
import { projectName } from './names.mjs'
import { scrub } from './outside-file.mjs'
import { saysNothing } from './peers.mjs'
import { open } from './runs.mjs'
import { menuOpen } from './session-record.mjs'
import { claudeStarts, envSession, folders, liveSessions, marksOf, owners, processes, psEnvironments, runFolders } from './share.mjs'
import { home, loadState, readJson, readText, removeFile, writeJson } from './store.mjs'
import { added, eachLine, PASTES, saidOn } from './transcript.mjs'

const MIN = 60_000
const LATELY_MS = 30 * MIN
const LANDING_MS = 120 * MIN
const TAIL = 2 * 1024 * 1024 // of a transcript, all that is read once the budget is spent
const END = 64 * 1024 // of an agent's transcript, to see how it ends
const MOST_FILES = 40
const WORDS_MOST = 120
const DAY = 1440 * MIN
const ASKING_TOOLS = ['AskUserQuestion', 'ExitPlanMode']
const SOURCE = Symbol('what a line was made from')

/** Whether a line's session did something in the recent past, or has agents at work. */
export const lately = (line, now) => now - line.at <= LATELY_MS || line.agents > 0

const ownFile = (id) => `${home()}/lines/own/${idName(id)}.json`
const posFile = (id) => `${home()}/lines/pos/${idName(id)}.json`
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`

/** What a session says of itself: { on, onAt, files, filesAt, waits, forPerson, landing, landingAt, at }. Nothing to say removes it. */
export function writeOwn(id, own) {
  if (!own) return removeFile(ownFile(id))
  const { on = '', files = [], waits = '', forPerson = false, landing = false, at = Date.now(), onAt = at, filesAt = at, landingAt = at } = own
  writeJson(ownFile(id), { on, onAt, files, filesAt, waits, forPerson, landing, landingAt: landing ? landingAt : undefined, at })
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

/** Where a folder is in git, without running it: { checkout, repo }, repo null outside any repository. */
function placeOf(dir) {
  for (let at = dir; ; at = path.dirname(at)) {
    const dot = fs.statSync(`${at}/.git`, { throwIfNoEntry: false })
    if (dot?.isDirectory()) return { checkout: at, repo: at }
    if (dot) {
      try {
        const gitDir = path.resolve(at, /^gitdir: (.*)$/m.exec(fs.readFileSync(`${at}/.git`, 'utf8'))[1])
        let common = gitDir
        try { common = path.resolve(gitDir, fs.readFileSync(`${gitDir}/commondir`, 'utf8').trim()) } catch {}
        return { checkout: at, repo: path.basename(common) === '.git' ? path.dirname(common) : at }
      } catch {
        return { checkout: at, repo: at }
      }
    }
    if (at === path.dirname(at)) return { checkout: dir, repo: null }
  }
}

/** The branch a linked worktree has checked out, read without git. */
function headOf(tree) {
  const gitDir = /^gitdir: (.*)$/m.exec(readText(`${tree}/.git`) ?? '')?.[1]
  return gitDir ? /^ref: refs\/heads\/(.+)$/m.exec(readText(`${path.resolve(tree, gitDir)}/HEAD`) ?? '')?.[1] : undefined
}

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
// a `cd`, a `git worktree add` with what follows it, or a `-C`
const MOVES = new RegExp(`(?:^|[;&|(\\n])\\s*cd\\s+(${ARG})|\\bgit(?:\\s+-C\\s+(${ARG}))?\\s+worktree\\s+add\\b([^;&|\\n]*)|\\s-C\\s+(${ARG})`, 'g')

/** Takes from one command the worktrees it makes, into `made` with their new branch, and the folders it names, into `named`. */
function commandTells(kept, command, cwd) {
  let base = cwd
  const name = (dir) => { if (dir) kept.named[dir] = 1 }
  for (const [, cd, at, add, other] of command.matchAll(MOVES)) {
    if (cd) name(base = spot(base, cd))
    else if (other) name(spot(base, other))
    else {
      const words = add.match(new RegExp(ARG, 'g')) ?? []
      let branch = null
      let i = 0
      for (; words[i]?.startsWith('-'); i++) if (['-b', '-B', '--reason'].includes(words[i])) { if (words[i++] !== '--reason') branch = words[i] }
      const tree = words[i] && spot(at ? spot(base, at) : base, words[i])
      if (tree) kept.made[tree] = branch
    }
  }
  for (const [found] of command.matchAll(/[^\s"'`=;&|()<>]*\.claude\/worktrees\/[^\s"'`\/;&|()<>]+/g)) name(spot(base, found))
}

/** Takes what the calls of one row say of worktrees and of wakeups. */
function callsTell(kept, row, main) {
  if (row?.type !== 'assistant' || !Array.isArray(row.message?.content)) return
  for (const { type, name, input } of row.message.content) {
    if (type !== 'tool_use') continue
    if (name === 'Bash' && typeof input?.command === 'string') commandTells(kept, input.command, row.cwd)
    if (name === 'EnterWorktree') {
      const tree = input?.path ? spot(row.cwd, input.path)
        : input?.name && row.cwd && path.join(row.cwd.split('/.claude/worktrees/')[0], '.claude/worktrees', input.name)
      if (tree) kept.made[tree] = null
    }
    if (main && name === 'ScheduleWakeup' && input?.stop) kept.wake = null
  }
}

// what quotes or points is not the session asking
const NOT_SAID = [/```[\s\S]*?(?:```|$)/g, /`[^`\n]*`/g, /^\s*>.*$/gm, /!?\[[^\]\n]*\]\([^)\n]*\)/g, /[a-z]+:\/\/\S*[^\s?.,)]/gi, /"[^"\n]*"|“[^”\n]*”/g]
const asking = (text) => /[?？]/.test(NOT_SAID.reduce((rest, part) => rest.replace(part, ' '), text))

/** Takes one line of a transcript into what is kept of a session; `main` is its own conversation, not an agent's. */
function keep(kept, line, main, last) {
  if (main) {
    if (line.includes('"cwd":"')) last.cwd = line
    if (line.includes('"type":"assistant"') && line.includes('"type":"text"')) {
      const row = parsed(line)
      // Claude Code writes rows of its own, such as "No response requested.", which answer no question
      if (row?.type === 'assistant' && row.message?.model !== '<synthetic>') {
        const texts = [row.message?.content].flat().filter((b) => b?.type === 'text').map((b) => b.text)
        if (texts.length) kept.asked = asking(texts.join('\n'))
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
    if (line.includes('"type":"pr-link"')) {
      const row = parsed(line)
      if (row?.type === 'pr-link' && Number.isInteger(row.prNumber)) kept.pr = { number: row.prNumber, repository: String(row.prRepository) }
    }
    for (const said of saidOn(line)) {
      kept.personAt = Math.max(kept.personAt ?? 0, said.at)
      // an answer or a press says what was chosen, not what the session is on
      if (!said.question && !said.pressed && saysSomething(said.text)) {
        kept.words = oneLine(said.text)
        kept.wordsAt = said.at
      }
    }
  }
  // an agent may stand in a worktree without a command that names it
  const stands = !main && /"cwd":"([^"\\]*\/\.claude\/worktrees\/[^"\\]*)"/.exec(line)?.[1]
  if (stands) kept.named[stands] = 1
  const calls = /"name":"(?:EnterWorktree|ScheduleWakeup)"/.test(line) || (line.includes('"name":"Bash"') && /worktree|cd | -C /.test(line))
  if (!calls && !line.includes('_path"') && !line.includes('"bashEditDiff"')) return
  const row = parsed(line)
  if (calls) callsTell(kept, row, main)
  const at = Date.parse(row?.timestamp) || 0
  const content = row?.type === 'assistant' && Array.isArray(row.message?.content) ? row.message.content : []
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
const refsSeen = new Map()

/** Runs fn with its git calls ending by `until`; past that they throw, and what they would have said stays unknown. */
function within(until, fn) {
  const was = gitBy
  gitBy = until ?? Infinity
  refsSeen.clear()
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
function mainRefs(repo) {
  if (!refsSeen.has(repo)) {
    refsSeen.set(repo, git(repo, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main',
      'refs/remotes/origin/master', 'refs/heads/main', 'refs/heads/master']).split('\n').filter(Boolean))
  }
  return refsSeen.get(repo)
}

/** Of the files, each { rel, tree } or { rel, ref } for one read from a branch, those whose present content is nowhere in the main branch's history of that path. */
function unlanded(repo, files) {
  const refs = files.length ? mainRefs(repo) : []
  if (!refs.length) return files
  const seen = new Map()
  const rels = [...new Set(files.map((f) => f.rel))]
  for (let from = 0; from < rels.length; from += 500) { // a command line holds only so much
    const raw = git(repo, ['--literal-pathspecs', 'log', ...refs, '-m', '--full-history', '--no-renames', '--no-abbrev', '--format=', '--raw', '-z', '--', ...rels.slice(from, from + 500)])
    const tokens = raw.split('\0')
    for (let i = 0; i < tokens.length - 1; i++) {
      const meta = /:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) \w+\s*$/.exec(tokens[i])
      if (meta) seen.set(tokens[i + 1], (seen.get(tokens[i + 1]) ?? new Set()).add(meta[1]))
    }
  }
  const isFile = (f) => f.tree && fs.statSync(`${f.tree}/${f.rel}`, { throwIfNoEntry: false })?.isFile()
  const landed = new Set()
  for (const [tree, here] of byTree(files.filter(isFile))) {
    const hashes = git(tree, ['hash-object', '--stdin-paths'], here.map((f) => `${f.rel}\n`).join('')).split('\n')
    here.forEach((f, i) => { if (seen.get(f.rel)?.has(hashes[i])) landed.add(f) })
  }
  // a file that is gone has landed once the main branch has it no longer either
  const asked = files.filter((f) => f.ref || !fs.existsSync(`${f.tree}/${f.rel}`))
  if (asked.length) {
    // what was last fetched is newer than a local branch nobody pulled
    const tip = refs.find((r) => r.startsWith('refs/remotes/')) ?? refs[0]
    const found = git(repo, ['cat-file', '--batch-check'], asked.map((f) => `${tip}:${f.rel}\n${f.ref ?? tip}:${f.rel}\n`).join('')).split('\n')
    asked.forEach((f, i) => {
      const [onMain, here] = [found[2 * i], found[2 * i + 1]]
      if (here.endsWith(' missing') ? onMain.endsWith(' missing') : f.ref && seen.get(f.rel)?.has(here.split(' ')[0])) landed.add(f)
    })
  }
  return files.filter((f) => !landed.has(f))
}

/** The number of the session's last pull request while the main branch holds no merge of it; null where that cannot be told. */
function unmergedPr(repo, pr) {
  if (!repo || !pr) return null
  // one of another repository says nothing of the files here
  const slug = pr.repository.toLowerCase()
  const urls = [...(readText(`${repo}/.git/config`) ?? '').matchAll(/^\s*url\s*=\s*(\S+)/gm)].map((m) => m[1].toLowerCase().replace(/(\.git)?\/?$/, ''))
  if (!urls.some((url) => url.endsWith(`/${slug}`) || url.endsWith(`:${slug}`))) return null
  const refs = mainRefs(repo)
  const tip = refs.find((r) => r.startsWith('refs/remotes/')) ?? refs[0]
  if (!tip) return null
  const merged = [`^Merge pull request #${pr.number} `, `\\(#${pr.number}\\)$`]
  const subjects = git(repo, ['log', tip, '-E', ...merged.map((m) => `--grep=${m}`), '--format=%s']).split('\n')
  // --grep looks at the whole message
  return subjects.some((subject) => merged.some((m) => new RegExp(m).test(subject))) ? null : pr.number
}

/** The files of the commits `tip` has that the main branch lacks; after a `base`, only what is not a merge's or below it. */
function committedIn(cwd, tip, base, refs, paths) {
  const its = base ? ['--first-parent', '--no-merges', '--ignore-missing'] : []
  const not = [...(base ? [base] : []), ...refs]
  if (!not.length) return []
  const log = ['--literal-pathspecs', 'log', ...its, tip, '--not', ...not, '--no-renames', '--full-history', '--format=', '--name-only', '-z', ...paths]
  return git(cwd, log).split('\0').map((l) => l.replace(/^\n+/, '')).filter(Boolean)
}

/**
 * What a worktree holds that the main branch may not: uncommitted files, and those of commits it lacks; `only` asks of
 * one file. A run's worktree gives the commit it started from as `base`: what that holds, or a merge brought, is not its.
 */
function changedIn(tree, repo, only, base) {
  const refs = mainRefs(repo)
  const paths = only ? ['--', only] : []
  const dirty = git(tree, ['--literal-pathspecs', 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', ...paths]).split('\0').filter(Boolean).map((l) => l.slice(3))
  const committed = only && dirty.length ? [] : committedIn(tree, 'HEAD', base, refs, paths)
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
  const found = git(repo, ['for-each-ref', '--format=%(refname)%00%(upstream:track)',
    ...wanted.flatMap(([name]) => [`refs/heads/${name}`, `refs/remotes/origin/${name}`])])
  const refs = new Map(found.split('\n').filter(Boolean).map((l) => l.split('\0')))
  return wanted.flatMap(([name, base]) => {
    const local = refs.get(`refs/heads/${name}`)
    // pushed and then gone from the remote is done with
    if (local === '[gone]') return []
    const ref = local === undefined ? `refs/remotes/origin/${name}` : `refs/heads/${name}`
    if (local === undefined && !refs.has(ref)) return []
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
    const at = placeOf(path.dirname(file))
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
function linkedTrees(repo) {
  let names = []
  try { names = fs.readdirSync(`${repo}/.git/worktrees`) } catch {}
  return names.map((name) => `${repo}/.git/worktrees/${name}`)
    .map((dir) => path.dirname(path.resolve(dir, readText(`${dir}/gitdir`)?.trim() ?? ''))).filter((tree) => fs.existsSync(`${tree}/.git`))
}

const realOf = (dirs) => new Set(dirs.filter(Boolean).map(real))

/** The worktrees that are a session's: those it or its agents made or entered, it was started in, or its run works in. */
function heldTrees(s) {
  if (!s.repo) return []
  const run = s.run?.state
  const started = typeof s.record?.cwd === 'string' ? placeOf(s.record.cwd).checkout : null
  const own = realOf([...Object.keys(s.kept.made), started, run?.worktree, ...openWaves(run).map((w) => w.worktree)])
  return linkedTrees(s.repo).filter((tree) => own.has(real(tree)))
}

/**
 * Whether there is unmerged work that no open session holds and this one may have made: in a worktree its commands or
 * its agents' name or that it stands in, or uncommitted where it stands.
 */
function unclaimed(s, peers, deadline) {
  if (!s.repo) return false
  const held = realOf(peers.filter((p) => p.repo === s.repo).flatMap((p) => {
    if (p !== s) readAgents(p, deadline)
    return heldTrees(p)
  }))
  const named = [...realOf([...Object.keys(s.kept.named), s.checkout])]
  const may = linkedTrees(s.repo).filter((tree) => !held.has(real(tree)) && named.some((dir) => dir === real(tree) || dir.startsWith(`${real(tree)}/`)))
  if (may.some((tree) => unlanded(s.repo, changedIn(tree, s.repo)).length)) return true
  if (s.checkout !== s.repo) return false
  const dirty = git(s.repo, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']).split('\0').filter(Boolean)
  return unlanded(s.repo, dirty.map((l) => ({ rel: l.slice(3), tree: s.repo })).filter((f) => !f.rel.startsWith('.claude/worktrees/'))).length > 0
}

/** The files a session has changed and not landed, `left`, newest edits first; `only` asks of one file. */
function filesOf(s, only) {
  const { repo, run } = s
  const bases = new Map((run ? [run.state, ...(run.state.sweep?.waves ?? [])] : []).map((w) => [w.worktree, w.base]))
  const trees = heldTrees(s)
  const all = editedFiles(s.kept.edits, repo, s.cwd, trees, only)
  for (const tree of trees) all.push(...changedIn(tree, repo, only, bases.get(tree) ?? [...bases].find(([t]) => t && real(t) === real(tree))?.[1]))
  const gone = branchFiles(s, new Set(trees.map(headOf)), only)
  all.push(...gone)
  const left = [...new Set((repo ? unlanded(repo, all) : all).map((f) => f.rel))]
  return { left, from: trees.length || gone.length ? 'git' : 'edits' }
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
  const made = Object.entries(s.kept.made).filter(([tree]) => !fs.existsSync(`${tree}/.git`)).map(([, branch]) => branch)
  for (const branch of [...heldTrees(s).map(headOf), ...made]) if (branch && typeof branches[branch] !== 'string') branches[branch] = true
  for (const dir of new Set(Object.keys(s.kept.edits).map((file) => path.dirname(file)))) {
    const at = placeOf(dir)
    const branch = at.repo === s.repo && at.checkout !== at.repo && headOf(at.checkout)
    if (branch) branches[branch] ??= null
  }
}

/** The edits of a session's agents are in transcripts of their own. */
function readAgents(s, deadline) {
  if (s.transcript) for (const { file } of agentFiles(s.transcript)) readNew(s.kept, file, false, deadline)
  remember(s)
  save(s)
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

const holdsWork = (run) => (run?.state.asks ?? []).find((a) => !a.nowait)

/** What is known of one session without its transcript. */
function session(pid, { ids, runDirs }, record) {
  const current = typeof record?.sessionId === 'string' && /^[\w-]+$/.test(record.sessionId) ? record.sessionId : null
  const id = current ?? ids[0]
  const name = typeof record?.name === 'string' ? record.name.replace(/[\s\p{Cc}]+/gu, ' ').trim() : ''
  return { pid, id, current, ids: [...new Set([id, ...ids])], runDirs, record, name: name || id.slice(0, 8), cwd: typeof record?.cwd === 'string' ? record.cwd : null, kept: { v: 4, read: {}, edits: {}, made: {}, named: {} } }
}

/** Fills in what the session's records, run and transcript say. */
function look(s, deadline, full) {
  const saved = readJson(posFile(s.id))
  // a read cut short by the budget is done again by a caller that has all the time it needs
  // one saved in an older form is read anew: it lacks what is looked for now
  if (saved?.v === 4 && saved.rowAt === undefined && !(saved.partial && full)) s.kept = saved
  else if (saved?.branches) s.kept.branches = saved.branches
  s.saved = saved ? JSON.stringify(saved) : ''
  s.transcript = transcriptOf(s.current, s.ids)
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

const real = (dir) => { try { return fs.realpathSync(dir) } catch { return dir } }

/** Of the files a session named, those neither it nor its agents have edited since. */
function stillPlanned(s, files, since, deadline) {
  if (!files.length) return files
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
  if (s.ids.some((id) => fs.existsSync(ownFile(id)) && !readJson(ownFile(id)))) return false
  return [...s.runDirs].every((dir) => { const { state } = runPaths(dir); return !fs.existsSync(state) || !!readJson(state) })
}

/** true when closing the session loses nothing, false when it holds something, null where that cannot be told. */
function closable(s, line, { now, peers, deadline }) {
  if (!line.files || line.agents === null || line.shells === null || !readable(s)) return null
  const free = line.state === 'idle' && now - line.since >= LATELY_MS && !line.agents && !line.shells && !line.asks
    && !line.asked && !line.wakes && !line.own?.forPerson && !line.own?.waits && !line.files.list.length && !s.run
  return free && unclaimed(s, peers, deadline) ? null : free
}

function lineOf(s, { now, want, deadline, peers, shells }) {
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
  const part = (fill) => { try { fill() } catch {} } // what cannot be read is left unsaid

  part(() => {
    if (!s.run) return
    const tasks = workOf(s.run.state).tasks.filter((t) => t.status !== 'dropped')
    line.run = { stage: s.run.state.stage, progress: tasks.length ? `${tasks.filter((t) => t.status === 'done').length} of ${tasks.length}` : null }
  })
  part(() => { if (want.includes('agents')) line.agents = s.transcript ? agentsAtWork(s.transcript, startedAt).length : 0 })
  // 'shell' is Claude Code's word for a command left running in the background
  if (shells) line.shells = Math.max(shells.get(s.pid) ?? 0, record.status === 'shell' ? 1 : 0)
  part(() => {
    if (!want.includes('files')) return
    readAgents(s, deadline)
    const { left, from } = filesOf(s)
    line.files = { list: left.slice(0, MOST_FILES), more: Math.max(0, left.length - MOST_FILES), from }
    // the uncut list, for comparing; not part of what is shown or handed on
    Object.defineProperty(line, 'changed', { value: left })
  })
  part(() => { if (line.files?.list.length) line.pr = unmergedPr(s.repo, s.kept.pr) })
  part(() => {
    const [id, own] = s.ids.map((id) => [id, readJson(ownFile(id))]).filter(([, o]) => o).sort((a, b) => b[1].at - a[1].at)[0] ?? []
    if (!own) return
    const nothingLeft = line.files && !line.files.list.length
    // kept, or the next file it changes would bring back a landing that is over; a part-read transcript proves nothing
    if (nothingLeft && own.landing && !s.kept.partial) writeOwn(id, { ...own, landing: false })
    line.own = {
      ...own,
      onAt: own.onAt ?? own.at,
      files: stillPlanned(s, own.files ?? [], own.filesAt ?? own.at, deadline),
      forPerson: !!own.forPerson && !(s.kept.personAt > own.at),
      landing: !!own.landing && now - own.at < LANDING_MS && !nothingLeft,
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
  let ask
  part(() => { ask = holdsWork(s.run) })
  if (boxed) line.asks = box
  if (!line.asks && ask) line.asks = { kind: 'question', text: oneLine(ask.text), tool: null }
  if (!line.asks && line.own?.forPerson) line.asks = { kind: 'question', text: oneLine(line.own.waits), tool: null }

  if (boxed || ask || line.own?.forPerson) {
    line.state = 'waits'
    line.since = (boxed && changed) || (ask && Number(ask.at)) || line.own?.at || line.at
  } else {
    line.state = busy || line.agents > 0 ? 'work' : 'idle'
    // Claude Code's record also moves on a reload, so it does not say when an idle session stopped
    line.since = busy ? changed || line.at : line.at
  }
  // part of a transcript cannot say that nothing was asked or set
  const whole = !!s.transcript && !s.unread && !s.kept.partial
  line.asked = s.kept.asked || (whole ? false : null)
  const { wake } = s.kept
  // a wakeup ends with the process that set it
  line.wakes = (!!wake && wake.due > now && wake.at >= startedAt) || (whole ? false : null)
  part(() => { line.close = closable(s, line, { now, peers, deadline }) })
  // a quick look leaves close unknown only because it did not look
  line.unsure = line.close === null && ['files', 'agents', 'shells'].every((part) => want.includes(part))
  return Object.defineProperty(line, SOURCE, { value: { s, now, want, deadline, peers, shells } })
}

/** Saved positions of sessions that have ended are of no more use, nor, after a day, is what they wrote of themselves. */
function forget(sessions, listed, now) {
  const alive = new Set([...[...sessions.values()].flatMap(({ ids }) => ids), ...listed.map((s) => s.id)].map(idName))
  for (const [folder, age] of [['pos', 0], ['own', DAY]]) {
    let names = []
    try { names = fs.readdirSync(`${home()}/lines/${folder}`) } catch {}
    for (const name of names) {
      const file = `${home()}/lines/${folder}/${name}`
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
  return within(until, () => listed.filter((s) => !wanted || s.repo === wanted).map((s) => lineOf(s, { now, want, deadline, peers: listed, shells })))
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
