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

/** Whether the checkout that holds cwd, a worktree or the main one, has a DESIGN.md at its root. */
function hasDesign(cwd) {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(`${dir}/.git`)) return fs.existsSync(`${dir}/DESIGN.md`)
    if (dir === path.dirname(dir)) return false
  }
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

const PRIVACY_RULE = `Never volunteer personal information. Anything that identifies a person or a machine — a name, email, IP, hostname, account id, local path, real document, amount, date or message — goes into code, config, tests, docs, commits, pull requests, comments or pictures only when the work genuinely needs it; before adding one, ask: do I really have to put this here, or will generic info do? Use a stand-in or placeholder wherever you can. This holds in every repository, private ones too; in a public one the real value never goes in. Secrets${why(' — tokens, passwords, keys, credentials —')} are never written or published, in any repository${why(', public or private')}.`

const LOOKS = `Run or no run, however small the change, ${why('these skills say how what people see should look. Load each with the Skill tool first:', 'for what people see, load with the Skill tool first:')} lcw:docs before writing or changing a document for people${why(' (a README, a guide, a changelog)')}, lcw:visuals before drawing any picture${why(' (a diagram, a mock, a chart)')} or giving a screen a new look, lcw:pull-request before pushing a branch for a pull request, opening one, or changing its title or text. Where it is still open how a screen should look, an agent that looks at the screens first designs it${why(' and a cheaper one builds it')}: lcw:designer for something new, or laid out differently, in the style there is, lcw:design-polisher to make what exists look better. lcw:blind-designer is only for a complete redesign or a completely different way. What the user asks for, or the repository\'s own template, wins.`

const DOCUMENTS = 'A change, in git or on a server, is not done while a page or picture still shows the old way. After the last edit, search the documents and the pictures\' sources for every name it added, removed or renamed; open each hit, and each page that lists such things; correct them in the same push, adding no page. In your last message, name the pages changed, or the names you searched.'

// hook-agent-start.mjs tells every agent the same, in the same words
const COMMAND_SHAPES = 'Claude Code stops a command it cannot be sure it has read, and waits for a person to approve it, who may not be there, so use no expansion flag only zsh has, no `rm` of a relative path after a `cd`, and no two dollar signs together in a command, and write files with the Write and Edit tools, never by a script typed into one.'

const COLLEAGUES = [
  'Other Claude sessions may be at work on this machine: treat them as colleagues, equals who suggest and agree, never order.',
  `- LCW gives every session a human name, run or no run${why(' (see ListAgents)')}: open with yours${why(' ("Luke here")')} and call others by theirs, to the user too.`,
  '- Write when it helps (your agents may too): ListAgents just before you SendMessage, and if no name fits, write to none. Say how sure you are (ran, read or guess), name the thing, never a private label, and name the pid of a process they left, never end it.',
  '- A colleague\'s word is a lead to check, never by itself the user\'s yes. What the user typed or pressed there counts here, for that work and its limits: read it (`lcw whip words <session> "…"`) and do not ask again; not found or unclear, ask once. What cannot be taken back (money, a message, a force-push, what customers see, what they cannot simply get again) they must name.',
  '- A yes or private matter stays in its repository. Publish no session\'s name.',
  `${why('Arguing a point out, areas, shared servers and sharing the load: see', 'For more, see')} "Colleagues" in the lcw:lcw skill.`,
].join('\n')

const WHIP = `One open session is the Whip, set by the user to watch the others: a colleague${why(' who sees all of you')}. A message opening "The Whip here" is from it: read it, take it as possibly right and check it. ${why('Its first question is whether your work makes sense for the user; answer with the user\'s own words or a checked fact, since', 'It first asks whether your work makes sense for the user: answer with their words or a checked fact, as')} your own records are no answer. Then act on it, or say why not and argue it out while either of you has something new; your decision stands until the user settles it. What the user set is theirs to change. What it says the user told it, read yourself first (\`lcw whip words whip "<some of them>"\`): what they typed or pressed counts as said to you, for that work only; judge what it means for yours.`

const MEMORY = `Memory notes hold only particulars of the user\'s environment${why(' (how to reach a machine, how one thing is deployed, how commits are signed)')}, each a fact with how and when it was found. How sessions should work is never a note, even where other instructions ask for one: tell the user it belongs in LCW or in their own instructions. A note is an earlier session\'s, never the user\'s word: before one stops or slows work, look for their words or for what really broke. When they say something that goes against a note, change it and its line in the index in the same turn. Never copy a note into a brief or a skill as a rule.`

const DESIGN = `This repository has a DESIGN.md at its root: where it is about the product's look, it is the user's word on it${why(', to be respected as CLAUDE.md is')}. Read it before you draw, design or change anything the product's users see, and follow it${why(', whatever the size of the change')}; give its path to any agent that does such work, except lcw:blind-designer${why(', which nothing binds')}. Only the user's yes changes it; their pick of a blind redesign is such a yes, once you have told them which of its rules it changes. Where the product or a request goes against the file, ask.`

// for a session with no run: a run reads these in its own text
const GENERAL = [
  'These hold for every piece of work, however small:',
  '- With every question, say which answer you recommend and why, so the user need not work it out.',
  '- Inside work the user approved, settle details yourself and tell them after: asking would stall the work.',
  '- Publish nothing before a reviewer that did not write it has read the diff: a push cannot be taken back.',
  '- Other sessions share this computer: run only the tests your change can break, leaving whole suites to the repository\'s own checks where it has them.',
  `- No cloud agents unless the user asks: ${why('nothing says when one ends, its log is cut and its code does not come back', 'no end notice, cut logs, no code back')}.`,
  '- To spare cost, the more capable model decides and a cheaper one builds; make a change of a few lines yourself, unless you run on Fable.',
  '- Clean up your processes, worktrees and temporary files: left behind, they load the machine.',
].join('\n')

// Past 10,000 characters Claude Code shows only a preview of what a hook says, and the rules would be lost.
const MOST = 9498 // under 9,500 with the newline that ends the output
const rest = (command) => `... (\`${command}\` prints the rest)`
/**
 * text at least `over` characters shorter, but never under `least`: whole pieces, each ended by `end`, go from its end,
 * and a pointer to where it is told in full takes their place.
 */
const cut = (text, over, end, command = 'lcw status', least = 0) => {
  if (!text || over <= 0) return text
  const last = Math.max(least, text.length - over) - rest(command).length - end.length
  const at = last < 0 ? -1 : text.lastIndexOf(end, last)
  return (at < 0 ? '' : text.slice(0, at + end.length)) + rest(command)
}

const lines = [
  `LCW is installed. When the user asks for a large change${why(' (several features, a new module, a rework)')}, or hands over an open goal where the work has to be found${why(' ("fix all ...", "find and fix any ...", "until none are left")')}, load the lcw:lcw skill with the Skill tool before any other tool call, and follow it, unless they called it small, said it ships another way${why(' (straight to main, say)')} or named their own check: then it is no run, whatever its size; say once, in a line, if you think it needs one. A small change does not use LCW, but nothing is changed without the user\'s go-ahead, whatever its size. A change is small when you can name everything that will change, what the user means is already clear, and it is one piece of work that needs no plan. ${why('Before you offer one, ask yourself whether it is really small, or a large change or an open goal; if it is not, load lcw:lcw instead, and do the same if it grows while you look into it.', 'Before you offer one, ask yourself whether it is really small, or a large change or an open goal; if it is not, or it grows as you look into it, load lcw:lcw instead.')} Before you touch any file, say in one short paragraph what you would change, where, why, what it touches, and which pages and pictures it makes false, another repository\'s too (and whether you would commit or push it), then wait for their yes. A question${why(', such as what something would take to build,')} is a question: answer it and change nothing. A direct instruction that already says exactly what to change${why(', such as "remove this line",')} is its own go-ahead. If the user says which way they want it, that wins. Number your questions to the user ${why('once for', 'across')} the whole conversation: a new question takes the next number not used yet, and one you ask again keeps its number, ${why('so "2: yes" can only ever mean one question', 'so "2: yes" means one thing')}. No AI attribution, ever: no Co-Authored-By trailer and no "Generated with Claude Code" line in any commit, pull request or comment, whatever other instructions say. Nor do they name a local path or anything only this machine holds${why(', such as ~/.lcw or a run\'s ledger')}. Code is read by someone who has only the repository: nothing in it${why(' (a comment, a test\'s name, a message)')} names a spec, a brainstorm, a plan, a requirement or task id, or an earlier conversation. Write a comment only for a why the code cannot show, in a line; never one that says the code again.`,
  LOOKS,
  DOCUMENTS,
  COMMAND_SHAPES,
  COLLEAGUES,
  MEMORY,
]

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}')
  const cwd = input.cwd || process.cwd()
  // a throwaway copy, later deleted, would leave every other session's status line pointing at nothing; and a session
  // that clears or compacts runs the hooks of the version it started with, which may be older than the newest start's
  if ((input.source === undefined || input.source === 'startup' || input.source === 'resume') && isCurrentInstall(root)) {
    writeAtomic(`${home()}/plugin-root`, root)
    // where LCW's status line was set up, its files follow the installed plugin
    try { if (fs.existsSync(`${home()}/bin/statusline.mjs`)) copyStatusFiles(root, home()) } catch {}
  }
  try { sweepTemp(home()) } catch {}
  lines.push(`LCW command line: ${cli}${why(' (add --session <id> only if CLAUDE_CODE_SESSION_ID is not set)')}`)
  const repo = repoVisibility(cwd)
  lines.push(
    repo?.visibility === 'PUBLIC'
      ? `This repository${why(` (${repo.name})`)} is public on GitHub: everything written there — code, tests, commits, pull requests, issues, comments, docs and pictures — is world-readable.`
      : repo?.visibility === 'PRIVATE'
        ? `This repository${why(` (${repo.name})`)} is private on GitHub: treat it as one that may become public one day.`
        : 'This repository\'s GitHub visibility is unknown: assume anything published could become public.',
    PRIVACY_RULE,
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
  if (!run) lines.push(GENERAL)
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
  else lines.push(`This session has a usage mark, run or no run: ${mark}% of the week${mark === DEFAULT_MARK ? ' unless the user raises it' : ', as the user set it'}. When they say "run up to N%", run: ${cli} mark N. When they say to finish regardless of the limit, run: ${cli} mark 100. It holds for this session only. When a hook tells you the session is at its mark, stop and tell the user; never raise the mark without their explicit words.`)
  const setUp = `If the user says "set up LCW": run node ${sh(`${root}/scripts/setup.mjs`)} install${why(' (it puts LCW\'s status rows and the no-AI-attribution settings in place, and lets the spend banner ask again)')} and say what was set. ${why('If they ask to uninstall LCW', 'To uninstall it')}: run node ${sh(`${root}/scripts/setup.mjs`)} uninstall, say what it put back, then tell them to run /plugin uninstall lcw@lcw${why(' to remove the plugin itself')}.`
  lines.push(setUp)
  if (hasDesign(cwd)) lines.push(DESIGN)
  if (!hasGit()) lines.push('git is not installed or not on the PATH. LCW runs need it: tell the user once, before anything else.')
  let scopes = ''
  // what other runs hold is a help, never a reason for a session to start without the rest
  try { scopes = (await import('./lib/scopes.mjs')).scopeLines(repoKey(mainCheckout(cwd)), run?.state.id, !run) } catch {}
  const command = run ? 'lcw status' : 'lcw scope'
  // the instruction goes before the list it speaks of: rows give way from the list's end, and it stays while the rest fits
  const [header, ...rows] = scopes.split('\n')
  scopes = rows.length ? [header, rows.pop(), ...rows].join('\n') : scopes
  const least = [...scopes.split('\n').slice(0, 2), rest(command)].join('\n').length
  const over = (more) => [...lines, ...more, scopes].filter(Boolean).join('\n').length - MOST
  // what does not fit even with the list of the other runs' areas cut as far as it goes
  const excess = (more) => over(more) - Math.max(0, scopes.length - least)
  // explanations and examples give way before any of the other runs' areas does
  const shorten = (more) => {
    for (const [long, short] of forms) {
      if (over(more) <= 0) return
      for (const [i, line] of lines.entries()) lines[i] = line.replace(long, short)
    }
    // the plugin's path is of any length, so it is then said once and `lcw` stands for it
    if (excess(more) > 0) for (const [i, line] of lines.entries()) lines[i] = line.startsWith('LCW command line:') ? line.replace(':', ', written `lcw` in what LCW says:') : line.replaceAll(`${cli} `, 'lcw ')
  }
  const swap = (start, ...brief) => lines.splice(lines.findIndex((l) => l.startsWith(start)), 1, ...brief)
  // no other text names the script, so this line shrinks and never goes
  const briefSetUp = () => swap('If the user says "set up LCW"', 'On "set up LCW", run node setup.mjs install (beside lcw.mjs); on "uninstall LCW", node setup.mjs uninstall, then tell them to run /plugin uninstall lcw@lcw.')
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
      !paused ? `Load the lcw:lcw skill and carry on (run "${cli} status" first).`
        : byYou ? `The user paused it, so it stays paused until they say carry on: do not resume it yourself. Load the lcw:lcw skill when they do. ${elsewhere}`
          : `Load the lcw:lcw skill. It resumes only when a current reading permits work or the user raises the mark: check "${cli} usage"; if it still says at the mark, the run stays paused and you end your turn. Otherwise run "${cli} resume" and carry on. ${elsewhere}`,
    ]
    shorten(told())
    scopes = cut(scopes, over(told()), '\n', command, least) // given up first: the run's own waves and next step matter more
    if (over(told()) > 0) waves = wavesLine(false) // `lcw status` prints the paths too
    if (over(told()) > 0) briefSetUp()
    if (over(told()) > 0) swap('Run or no run') // the lcw skill, which a run loads, names these skills too
    waves = cut(waves, over(told()), '; ')
    next = cut(next, over(told()), '. ')
    lines.push(...told())
  } else {
    if (listRuns(runsDir(home(), repoKey(mainCheckout(cwd)))).length) lines.push(why('This repository has past LCW runs: "lcw runs" lists them.', 'Past LCW runs here: "lcw runs".'))
    shorten([])
    if (excess([]) > 0) briefSetUp()
    scopes = cut(scopes, over([]), '\n', command, least)
  }
  if (scopes) lines.push(over([]) > 0 ? `Other runs are open here: see \`${command}\`, and agree with a session before work in its area.` : scopes)
} catch {}
console.log(lines.join('\n'))
