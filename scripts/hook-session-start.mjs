import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { runsDir, repoKey } from '../lib/key.mjs'
import { home, mainCheckout, writeAtomic, readJson, writeJson, sweepTemp, sweepAfter, sweepNews } from './lib/store.mjs'
import { findRun, listRuns } from './lib/runs.mjs'
import { sessionIds, sessionMark, DEFAULT_MARK, driverMark, applyGate } from './lib/gate.mjs'
import { readMoney, dropSpend } from './lib/money.mjs'
import { paygLines } from './lib/payg-note.mjs'
import { claudeAlive } from './lib/awake.mjs'
import { signInKind } from '../lib/billing.mjs'
import { noteQuotaSession, readSessionQuota, quotaLine, sessionIdentity } from './lib/quota-session.mjs'
import { sessionFile } from '../lib/key.mjs'
import { openWaves } from '../lib/banner.mjs'
import { toldFile } from '../lib/mark.mjs'
import { copyStatusFiles, isCurrentInstall } from './lib/status-files.mjs'
import { keepPlace, liveWhip } from './lib/whip.mjs'
import { processStamp } from './lib/share.mjs'
import { sessionLine, standingFiles, workDirs } from './lib/standing.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// a path as one shell word, so a folder with a space or a quote in it still runs
const sh = (p) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`)
const cli = `node ${sh(`${root}/scripts/lcw.mjs`)}`
/**
 * How the sign-in says this session is billed. Only the kind leaves this function: the report holds the person's
 * email and organisation, and is never kept, logged or printed. LCW_AUTH_STATUS_JSON stands in for it in tests,
 * and "fail" for a report that cannot be read.
 */
function signIn() {
  let report = process.env.LCW_AUTH_STATUS_JSON
  if (report === undefined) {
    try { report = execFileSync('claude', ['auth', 'status'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }) } catch {}
  }
  try { return signInKind(JSON.parse(report), process.env) } catch { return 'unclear' }
}

/**
 * Settles the session's billing from the sign-in, in the canonical session's file and each of its ids', as the
 * readers look in all of them. A sign-in that cannot tell changes nothing. Files are written only when they change.
 */
function settleBilling(ids, signedIn) {
  const keys = [...new Set([sessionIdentity(ids[0]), ...ids])]
  const rows = keys.map((id) => ({ id, file: sessionFile(home(), id), session: readJson(sessionFile(home(), id)) }))
  const had = rows.map(({ session }) => session?.billing).find((b) => typeof b === 'string')
  if (signedIn === 'unclear' || (had === 'subscription' && rows.some(({ session }) => session?.quotaSelection))) return had ?? 'unclear'
  // A subscriber with an API key in the environment signs in as api_key too, so over a settled or unsettled
  // session a per-token sign-in leaves it unclear, for the session's own ticks to settle: a weekly figure or a reply without one.
  if (signedIn === 'payg' && (had === 'subscription' || had === 'unclear')) {
    for (const { id, file, session } of rows) {
      fs.rmSync(toldFile(home(), id), { force: true }) // the mod's record of the same note
      if (session?.billing === 'unclear' && session.toldPayg === undefined) continue
      const { toldPayg, ...rest } = session ?? {}
      writeJson(file, { ...rest, billing: 'unclear' })
    }
    return 'unclear'
  }
  for (const { id, file, session } of rows) {
    const change = {}
    if (session?.billing !== signedIn) change.billing = signedIn
    if (Object.keys(change).length) writeJson(file, { ...session, ...change })
    if (signedIn === 'subscription' && session?.billing === 'payg') dropSpend(id)
  }
  return signedIn
}

/**
 * Keeps Claude Code's process id and start stamp in each of the session's files, where the mod and the list of open
 * sessions read them; written only when they change.
 */
function noteClaudePid(ids) {
  const claudePid = Number(process.env.CLAUDE_PID)
  if (!claudePid) return
  const claudeStart = processStamp(claudePid) ?? undefined
  for (const id of ids) {
    const file = sessionFile(home(), id)
    const session = readJson(file)
    const same = session?.claudePid === claudePid
    if (same && (!claudeStart || session.claudeStart === claudeStart)) continue
    // a session file whose recorded Claude Code is still running belongs to it (the old id of a resume may be open elsewhere);
    // one whose pid another process has taken since, as the stamp tells, belongs to nobody
    const alive = !same && claudeAlive(session?.claudePid)
    const at = alive && session.claudeStart ? processStamp(session.claudePid) : null
    if (!alive || (at && at !== session.claudeStart)) writeJson(file, { ...session, claudePid, claudeStart })
  }
}

const hasGit = () => { try { execFileSync('git', ['--version'], { stdio: 'ignore', timeout: 3000 }); return true } catch { return false } }

/**
 * The GitHub repository at cwd and its visibility: { name, visibility }, or null when it is not on GitHub or gh
 * cannot say. The answer comes from LCW's home, where a background lookup keeps it fresh: a session start never waits on the network. LCW_REPO_VISIBILITY ('PUBLIC owner/name') stands in for gh in tests.
 */
function repoVisibility(cwd) {
  const stub = process.env.LCW_REPO_VISIBILITY
  if (stub !== undefined) {
    const [visibility, name] = stub.trim().split(/\s+/)
    return visibility === 'PUBLIC' || visibility === 'PRIVATE' ? { name, visibility } : null
  }
  let url = ''
  try { url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null }
  const m = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/)
  if (!m) return null
  const name = `${m[1]}/${m[2]}`
  const file = `${home()}/visibility.json`
  const entry = (readJson(file) ?? {})[name]
  const known = entry && (entry.visibility === 'PUBLIC' || entry.visibility === 'PRIVATE')
  const now = Date.now()
  if ((!known || now - entry.at > 86400_000) && !(now - (entry?.failedAt ?? 0) < 3600_000)) startLookup(name, now)
  return known ? { name, visibility: entry.visibility } : null
}

/** Starts the lookup in the background, once per hour for a repository, and never waits for it. */
function startLookup(name, now) {
  try {
    const dir = `${home()}/cache`
    fs.mkdirSync(dir, { recursive: true })
    fs.closeSync(fs.openSync(`${dir}/visibility-try-${name.replace(/[^\w.-]/g, '_')}-${Math.floor(now / 3600_000)}`, 'wx'))
    const child = spawn(process.execPath, [path.join(root, 'scripts', 'visibility-refresh.mjs'), name], { detached: true, stdio: 'ignore', env: process.env })
    child.on('error', () => {})
    child.unref()
  } catch {}
}

// an explanation that has a short form, used only when the text does not fit; a rule, its order or its condition has none
const forms = []
const why = (long, short = '') => { forms.push([long, short]); return long }

const RULES_FILE = `${root}/skills/lcw/rules.md`
const RULES = (() => { try { return fs.readFileSync(RULES_FILE, 'utf8').replace(/^# .*\n+/, '').trim() } catch { return '' } })()
// what a session cannot do without, for an install whose file of rules cannot be read
const FEW_RULES = 'LCW is installed. For a large change, or an open goal where the work has to be found, load the lcw:lcw skill with the Skill tool before any other tool call. Nothing is changed without the user\'s go-ahead, and nothing is published before a reviewer that did not write it has read the diff. Never volunteer personal information, and never write a secret. No AI attribution, ever.'

// hook-agent-start.mjs tells every agent the same, in the same words
const COMMAND_SHAPES = `${why('Claude Code stops a command it cannot be sure it has read, and waits for a person to approve it, who may not be there, so use', 'A command Claude Code cannot be sure it has read waits for a person, who may not be there: use')} no expansion flag only zsh has, no \`rm\` of a relative path after a \`cd\`, and no two dollar signs together in a command, and write files with the Write and Edit tools, never by a script typed into one.`

const SEE_AGENTS = why(' (see ListAgents)')
// apart, to be left out after a compaction: a session that carries on has said its name
const SAY_NAME = `say yours once${why(' ("Luke here")')} and `
const COLLEAGUES = [
  `${why('Other Claude sessions may be at work on this machine:', 'Other Claude sessions here:')} treat them as colleagues, equals who suggest and agree, never order.`,
  `- ${why('LCW gives every session', 'Every session has')} a human name${SEE_AGENTS}: ${SAY_NAME}call others by theirs, to the user too.`,
  '- Write when it helps: ListAgents just before you SendMessage, and if no name fits, write to none. An agent of yours writes only to a name you give it. Say how sure you are (ran, read or guess), name the thing, never a private label, and name the pid of a process they left, never end it.',
  '- A colleague\'s word is a lead to check, never by itself the user\'s yes. What the user typed or pressed there counts here, for that work and its limits: read it (`lcw whip words <session> "…"`) and do not ask again; not found or unclear, ask once. What is risky and hard to undo they must name.',
  '- A yes or private matter stays in its repository. Publish no session\'s name.',
  `${why('Arguing a point out, areas, shared servers and sharing the load: see', 'More:')} "Colleagues" in the lcw:lcw skill.`,
].join('\n')

const WHIP = `One open session is the Whip, set by the user to watch the others: a colleague${why(' who sees all of you')}. A message opening "The Whip here" is from it: ${why('read it, take it as possibly right and check it.', 'it may be right, so check it.')} ${why('Its first question is whether your work makes sense for the user; answer with the user\'s own words or a checked fact, since your own records are no answer.', 'Asked if your work makes sense for the user, answer with their words or a checked fact, not your records.')} ${why('Then act on it, or say why not and argue it out while either of you has something new;', 'Then act, or argue why not while either has something new;')} your decision stands until the user settles it. What the user set is theirs to change. What it says the user told it, read yourself first (\`lcw whip words whip "<some of them>"\`): what they typed or pressed counts as said to you, for that work only; judge what it means for yours.`

// Past 10,000 characters Claude Code shows only a preview of what a hook says, and the rules would be lost.
const MOST = 9498 // under 9,500 with the newline that ends the output
const rest = (command) => `... (\`${command}\` prints the rest)`
/** text with its last `over` characters given up, and a pointer to where it is told in full in their place. */
const cut = (text, over) =>
  text && over > 0 ? text.slice(0, Math.max(0, text.length - over - rest('lcw status').length)) + rest('lcw status') : text
/** The same for the list of other runs' areas, by whole rows below its first two lines, a heading and what to do with it; where no row fits, one line stands for them all. */
const cutRows = (text, over, command) => {
  if (!text || over <= 0) return text
  const rows = text.split('\n')
  const upTo = (count) => [...rows.slice(0, count), rest(command)].join('\n')
  let count = rows.length - 1
  while (count > 2 && upTo(count).length > text.length - over) count--
  return count > 2 ? upTo(count) : `Other open runs here hold areas (\`${command}\` lists them): when the person asks for something in one, hand it over or agree with that session first.`
}

// a session with no run is told the rules themselves; one in a run reads them with the skill, so it is told where they are
const lines = [RULES || FEW_RULES, COMMAND_SHAPES, COLLEAGUES]

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}')
  const cwd = input.cwd || process.cwd()
  if (input.source === 'compact') lines[2] = lines[2].replace(SAY_NAME, '')
  // a throwaway copy, later deleted, would leave every other session's status line pointing at nothing; and a session
  // that clears or compacts runs the hooks of the version it started with, which may be older than the newest start's
  if ((input.source === undefined || input.source === 'startup' || input.source === 'resume') && isCurrentInstall(root)) {
    writeAtomic(`${home()}/plugin-root`, root)
    // where LCW's status line was set up, its files follow the installed plugin
    try { if (fs.existsSync(`${home()}/bin/statusline.mjs`)) copyStatusFiles(root, home()) } catch {}
  }
  try { sweepTemp(home()) } catch {}
  lines.push(`LCW command line: ${cli} (${why('add --session <id> only if CLAUDE_CODE_SESSION_ID is not set', 'add --session <id> if CLAUDE_CODE_SESSION_ID is unset')})`)
  const repo = repoVisibility(cwd)
  lines.push(
    repo?.visibility === 'PUBLIC'
      ? `This repository${why(` (${repo.name})`)} is public on GitHub: everything written there, issues and comments too, is world-readable.`
      : repo?.visibility === 'PRIVATE'
        ? `This repository${why(` (${repo.name})`)} is private on GitHub: treat it as one that may become public one day.`
        : 'This repository\'s GitHub visibility is unknown: assume anything published could become public.',
  )
  // A resumed session is known by its transcript's name, as in the other hooks.
  const ids = sessionIds(input)
  // before the run is looked for: after /clear, the run's driver is this same Claude Code process
  noteClaudePid(ids) // a resumed payload names two ids; either may be the live one
  try { sweepAfter(home(), claudeAlive) } catch {}
  try { sweepNews(home(), claudeAlive) } catch {}
  try { await (await import('./lib/news.mjs')).begin(input, ids, { now: Number(process.env.LCW_NOW) || Date.now() }) } catch {}
  try {
    keepPlace(ids, input.source)
    const whip = liveWhip()
    if (whip) lines.push(ids.includes(whip.session) ? 'This session is the Whip, which watches over the others: load the lcw:whip skill if its rules are not in this conversation.' : WHIP)
  } catch {}
  let run = null
  for (const id of ids.length ? ids : [undefined]) {
    run = findRun({ sessionId: id, cwd })
    if (run) break
  }
  // a compaction or a clearing drops the file, while what is left may still mention it
  const dropped = input.source === 'compact' || input.source === 'clear'
  if (run && RULES) lines[0] = `LCW is installed. Its general rules hold for all your work, in a run too: read ${RULES_FILE} ${dropped ? `again now: the ${input.source === 'clear' ? 'clearing' : 'compaction'} dropped it.` : 'before anything else, unless this conversation already holds it.'}`
  const now = Number(process.env.LCW_NOW) || Date.now()
  const signedIn = signIn()
  noteQuotaSession(ids, { startup: true, defaultBilling: signedIn })
  const billing = ids.length ? settleBilling(ids, signedIn) : 'unclear'
  const money = billing === 'payg' ? readMoney({ sessionId: ids, now }) : null
  const mark = sessionMark(ids)
  const quota = readSessionQuota(ids, now, mark)
  const driverQuota = run ? readSessionQuota(run.state.driver, now, driverMark(run.state)) : null
  if (driverQuota) {
    applyGate(run.paths, run.state, null, now)
    if (driverQuota.hold && !quota?.hold) lines.push(`LCW: STOP. This run's ${quotaLine(driverQuota)}. Launch nothing new; let running agents finish and pause the run at the mark.`)
  }
  if (quota) lines.push(quotaLine(quota), ...(quota.hold ? ['LCW: STOP. External subscription quota holds new work until a fresh allowable reading; never substitute dollar spend or raise the mark without the user.'] : []))
  if (money) {
    lines.push(...paygLines(cli, money, why))
    // this note is the payg instructions, so the first prompt does not tell them again
    // under every name, so a hook or the mod that sees only one of them finds it given
    for (const id of ids) {
      const file = sessionFile(home(), id)
      const session = readJson(file)
      if (!session?.toldPayg) writeJson(file, { ...session, toldPayg: true })
    }
  }
  else lines.push(`This session has its own usage mark, run or no run: ${mark}% of the week${mark === DEFAULT_MARK ? ' unless the user raises it' : ', as the user set it'}. At the mark LCW refuses to launch agents: stop and tell the user, and never raise the mark without their explicit words. For "run up to N%", run: ${cli} mark N (100 to finish regardless of the limit).`)
  lines.push(`If the user says "set up LCW": run node ${sh(`${root}/scripts/setup.mjs`)} install and say what was set. To uninstall it: run node ${sh(`${root}/scripts/setup.mjs`)} uninstall, say what it put back, then tell them to run /plugin uninstall lcw@lcw.`)
  lines.push(sessionLine(standingFiles(workDirs(cwd, run)), why))
  if (!hasGit()) lines.push('git is not installed or not on the PATH. LCW runs need it: tell the user once, before anything else.')
  // words of the rules that lose no rule; registered last, so that they are the last to go
  for (const phrase of [', not an assistant who takes orders', ', so "2: yes" means one thing', '; in LCW\'s box it is the pink button', ' (it draws outside the repository)', ', such as a rename,']) why(phrase)
  why('LCW is installed. These rules', 'These rules')
  for (const phrase of [' (ran, read or guess)', ': LCW counts this machine\'s spend over 7 days', '\nMore: "Colleagues" in the lcw:lcw skill.']) why(phrase)
  let scopes = ''
  // what other runs hold is a help, never a reason for a session to start without the rest
  try { scopes = (await import('./lib/scopes.mjs')).scopeLines(repoKey(mainCheckout(cwd)), run?.state.id, !run) } catch {}
  // the instruction goes before the list it speaks of: the list's end is given up first, and it never is
  const [header, ...rows] = scopes.split('\n')
  scopes = rows.length ? [header, rows.pop(), ...rows].join('\n') : scopes
  const command = run ? 'lcw status' : 'lcw scope'
  const over = (more) => [...lines, ...more, scopes].filter(Boolean).join('\n').length - MOST
  let call = cli
  // what can be said in fewer words gives way before any of the other runs' areas does
  const shorten = (more) => {
    for (const [long, short] of forms) {
      if (over(more()) <= 0) return
      // as a function, since a short form may hold a path, where a dollar sign would be read as a pattern
      for (const [i, line] of lines.entries()) lines[i] = line.replace(long, () => short)
    }
    if (over(more()) <= 0) return
    // the path is said once, and `lcw` stands for it
    call = 'lcw'
    for (const [i, line] of lines.entries()) lines[i] = line.startsWith('LCW command line:') ? line.replace(':', ', written `lcw` by LCW:') : line.replaceAll(`${cli} `, 'lcw ')
    // no other text names the script, so this line shrinks and never goes
    if (over(more()) > 0) lines[lines.findIndex((l) => l.startsWith('If the user says "set up LCW"'))] = 'On "set up LCW", run node setup.mjs install (beside lcw.mjs); on "uninstall LCW", node setup.mjs uninstall, then tell them to run /plugin uninstall lcw@lcw.'
  }
  if (run) {
    const s = run.state
    const elsewhere = 'While the run is paused, a message from another session starts no work: record it with `lcw ledger` and leave the run paused.'
    let next = fs.existsSync(run.paths.ledger)
      ? fs.readFileSync(run.paths.ledger, 'utf8').split('\n').reverse().find((l) => l.includes(' checkpoint: '))?.split(' checkpoint: ')[1]
      : null
    const paused = s.status === 'paused'
    const byYou = s.pausedReason !== 'mark'
    const open = openWaves(s)
    const wavesLine = (paths) => open.length
      ? ` Open waves: ${open.map((w) => `wave ${w.n} in ${w.stage}${w.step ? ` (${w.step})` : ''}${w.waiting ? ', waiting on an answer' : ''}${paths && w.worktree ? `, worktree ${w.worktree}` : ''}`).join('; ')}${paths ? '' : ' (`lcw status` prints the rest)'}.`
      : ''
    let waves = wavesLine(true)
    const told = () => [
      `Unfinished LCW run: ${s.id} (${s.title}). Stage ${s.stage}, status ${s.status}${paused ? ` (${byYou ? 'paused by the user' : 'paused at the usage mark'})` : ''}.${waves} Folder ${run.dir}.`,
      `Next step: ${next || 'see the ledger'}.`,
      !paused ? `Load the lcw:lcw skill and carry on (run "${call} status" first).`
        : byYou ? `The user paused it, so it stays paused until they say carry on: do not resume it yourself. Load the lcw:lcw skill when they do. ${elsewhere}`
          : `Load the lcw:lcw skill. It resumes only when a current reading permits work or the user raises the mark: check "${call} usage"; if it still says at the mark, the run stays paused and you end your turn. Otherwise run "${call} resume" and carry on. ${elsewhere}`,
    ]
    shorten(told)
    scopes = cutRows(scopes, over(told()), command) // given up first: the run's own waves and next step matter more
    if (over(told()) > 0) waves = wavesLine(false) // `lcw status` prints the paths too
    waves = cut(waves, over(told()))
    next = cut(next, over(told()))
    lines.push(...told())
  } else {
    if (listRuns(runsDir(home(), repoKey(mainCheckout(cwd)))).length) lines.push(why('This repository has past LCW runs: "lcw runs" lists them.'))
  }
  if (!run) shorten(() => [])
  if (scopes) lines.push(cutRows(scopes, over([]), command))
} catch {}
console.log(lines.filter(Boolean).join('\n'))
