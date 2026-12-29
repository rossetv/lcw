#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { format } from 'node:util'
import { runsDir, repoKey, runPaths, placeFile, slug, sessionFile, spendFile, contextFile, compactFile } from '../lib/key.mjs'
import { compactChoice, tokensText, KEEP_UNDER } from '../lib/checkpoint.mjs'
import { home, readJson, writeJson, writeAtomic, git, mainCheckout, saveState, appendLedger as appendRunLedger, loadState } from './lib/store.mjs'
import { asksOf, changeAsks } from './lib/asks.mjs'
import { findRun, bindSession, unbindSession, listRuns, open, runOf, lastShown, machineRunCount, finishedRun } from './lib/runs.mjs'
import { around } from './lib/transcript.mjs'
import { keepSize } from './lib/context.mjs'
import { sessionFolders, hiddenEdit } from './lib/cleanup.mjs'
import { loadNote } from './lib/share.mjs'
import { driverNote } from './lib/launch-note.mjs'
import { peers, roomHint, wordsFrom } from './lib/peers.mjs'
import { canHold, inWsl, heldByOther, keptHold, startHold, releaseHold, alive, claudeAlive } from './lib/awake.mjs'
import { readUsage, applyGate, atMark, sessionMark, setSessionMark, DEFAULT_MARK, driverMark } from './lib/gate.mjs'
import { readMoney, readCap, writeCap, spendRecords } from './lib/money.mjs'
import { gateExpired } from '../lib/usage.mjs'
import { weekOf, weekShare } from '../lib/card.mjs'
import { moneyFrom, runSpend, markUsdOf, machineSpend, readingOf, SPEND_COMMAND_FAILS, DEFAULT_CAP_USD } from '../lib/spend.mjs'
import { runCommand, readSetting, writeSetting, clearSetting, readReading, recordResult, claimWindow } from './lib/spend-command.mjs'
import { configureQuota, disableQuota, readQuotaState } from './lib/quota-command.mjs'
import { QUOTA_SOURCE_ID, evaluateQuota, quotaOff } from '../lib/quota.mjs'
import { dollars, ageText, stampOf } from '../lib/format.mjs'
import { isOpenWave } from '../lib/banner.mjs'
import { noteQuotaSession, readSessionQuota, quotaUsage, quotaLine, sessionBilling, sessionIdentity } from './lib/quota-session.mjs'

import * as outside from './lib/outside.mjs'
import { scopeChange, scopeEnd, scopeLines, sharedFolders, areaSaid, sessionNames, quoted, shellWord } from './lib/scopes.mjs'
import { nameSession } from './lib/names.mjs'
import { look } from './lib/stuck.mjs'
import { COMMANDS, helpFor } from './lib/help.mjs'
import { reasonIn, howTo, bypassLine, readBypass, readFailed, everyBypass, printBypasses } from './lib/bypass.mjs'
import { openTasks, unsettled, anyForced, notRight, isClosures, passedReview, madeHere, bringIn, bringInStep, nextStep, held as heldBack } from './lib/stages.mjs'
import { reviewerOf, saidSince } from './lib/verdicts.mjs'
import { commonDir } from './lib/publish.mjs'
import { others } from './lib/whip-watch.mjs'

class Fail extends Error {}
const fail = (msg) => { throw new Fail(msg) }
// the refusals a bypass went past in this call, which change() writes to the ledger
let passed = []
// whether this call's --bypass went past a refusal
let bypassed = false
// this call's command line without its --bypass, as the ledger keeps it
let commandLine = ''
const asTyped = (argv) => ['lcw', ...argv.filter((a, i) => !/^--bypass(=|\s|$)/.test(a) && argv[i - 1] !== '--bypass')]
  .map((w) => (/^[\w@%+=:,./<>-]+$/.test(w) ? w : shellWord(w))).join(' ')
/**
 * A refusal of LCW's process, not of what cannot work: with a well-formed --bypass it is recorded and the command goes on.
 * next names the way on where the refusal knows it better than the stage does.
 */
const block = (msg, state, { wave, next = `Next: ${nextStep(state, wave)}.` } = {}) => {
  const reason = flags.bypass === undefined ? null : reasonIn(flags.bypass)
  if (!reason) fail([msg, next, 'If this looks wrong, tell the person.', ...howTo('lcw')].join('\n'))
  bypassed = true
  passed.push({ stage: wave ? `wave ${wave.n}, ${wave.stage}` : state.stage, reason, past: msg.split(/(?<=\.)\s/)[0] })
}
// what this call goes past that LCW advises against: no refusal and no reason, only said and written by change()
let ahead = []
// printed after all a command says, and only where it was not refused
let closing = null
const goAhead = (msg) => { ahead.push(msg) }
// "now" is LCW_NOW (epoch ms) when it is set, else the clock, so tests can fix midnight and 08:00
const now = () => (Number.isFinite(Number(process.env.LCW_NOW)) && process.env.LCW_NOW !== '' ? Number(process.env.LCW_NOW) : Date.now())

// flags each command takes (all take a value); --session and --bypass are accepted everywhere
const COMMAND_FLAGS = {
  start: ['title', 'shape'], status: ['wave'], answer: ['wave'], milestone: ['wave'], task: ['model', 'effort', 'wave'], req: ['wave', 'by', 'words'], set: ['wave'], stage: ['wave'], ledger: ['wave'], ask: ['waiting', 'wave', 'a', 'b', 'c', 'recommend', 'keep'],
  approval: ['meaning', 'recommend', 'from', 'for'], finish: ['pr', 'branch'], stop: ['pr'], worktree: ['in'],
  hunt: ['areas', 'hunted', 'running', 'findings', 'fix', 'park', 'drop'], wave: ['pr', 'wave', 'in', 'at', 'passed', 'to', 'by'], pictures: ['wave', 'remote'], checkpoint: ['keep'], question: ['text', 'why', 'a', 'b', 'c', 'recommend', 'fix'], merge: ['wait', 'pr', 'wave'],
  outside: ['shown', 'why'], scope: ['folders', 'with'],
}
// flags that take no value
const SWITCHES = { where: ['json'], awake: ['check'], checkpoint: ['compact'], ask: ['no-wait'], tidy: ['check', 'all'], outside: ['wait', 'pressed'], answer: ['pressed', 'own'], question: ['pressed'] }
const MUTATING = ['stage', 'set', 'task', 'req', 'ask', 'answer', 'question', 'approval', 'mark', 'pause', 'resume', 'stop', 'finish', 'worktree', 'take', 'abandon', 'hunt', 'wave', 'merge', 'scope']
// commands that name their run by its id, rather than acting on the run this session drives
const BY_ID = ['take', 'abandon']
// a run no session has shown for this long is no longer open anywhere
const SHOWN_WITHIN_MS = 15 * 60000
// What the card's two rows have room for after "running" at the usual widths.
const HEALTH_CELLS = 160
const STAGES = ['Brainstorm', 'Spec', 'Plan', 'Build', 'Review', 'Ship']
const SWEEP_STAGES = ['Charter', 'Hunt', 'Plan', 'Build', 'Review', 'Ship']
const PROTECTED = ['id', 'version', 'tasks', 'asks', 'requirements', 'driver', 'approval', 'approved', 'roomSaidAt', 'shape', 'questions', 'forced', 'forcedDrops', 'firstReviewAt', 'begun', 'drivers', 'leftAt', 'repoRoot', 'branch', 'stageSince', 'worktree', 'bypasses']
const PR_CHOICES = { stacked: 'stacked, one draft for each wave', merged: 'merged as it goes', end: 'one at the end' }
const HUNT_COUNTS = ['areas', 'hunted', 'running', 'findings', 'fix', 'park', 'drop']

let flags = {}
let args = []
// where the output goes: the terminal when lcw runs as a program, a buffer when main() runs it
let print = console.log
// refuse() and help() end the call with this, carrying its exit code
class Exit { constructor(code) { this.code = code } }
const refuse = (msg) => { print(msg); throw new Exit(1) }
// an error says what went wrong in a line; the whole help is for lcw help
const SEE_HELP = 'Nothing was changed. "lcw help" prints every command.'
// milestone is a set key typed as a command
const help = (name) => { print(helpFor(name === 'milestone' ? 'set' : name)); throw new Exit(0) }
let spendWords, quotaWords, command, rest, sessionId, cwd

/** A person's or a session's words after `outside ask` and the like may start with "-". */
const isOutsideText = (a) => args[0] === 'outside' && args.length >= ({ ask: 2, judge: 2, answer: 4, settle: 4 }[args[1]] ?? Infinity)
  && !/^(--(session|bypass|shown|why|wait|pressed)(=|$)|-h$|--help$)/.test(a)

/** Reads the command line into flags, args, command and rest; refuses what it cannot take. */
function parse(argv) {
  // --wave typed before the command means what it means after it
  let at = 0
  while (/^--wave(=|\s|$)/.test(argv[at] ?? '')) at += argv[at] === '--wave' ? 2 : 1
  if (at && at < argv.length && !['spend-command', 'quota-command'].includes(argv[at])) argv = [...argv.slice(at), ...argv.slice(0, at)]
  const allowed = COMMAND_FLAGS[argv[0]] || []
  const switches = SWITCHES[argv[0]] || []
  // Shell commands preserve their words and flags; only a final --session <id> pair is not part of them.
  spendWords = null
  quotaWords = null
  if (argv[0] === 'spend-command' || argv[0] === 'quota-command') {
    let words = argv.slice(1)
    if (words.length >= 2 && words.at(-2) === '--session') { flags.session = words.at(-1); words = words.slice(0, -2) }
    if (words.length === 1 && (words[0] === '-h' || words[0] === '--help')) help(argv[0])
    if (argv[0] === 'quota-command') quotaWords = words
    else spendWords = words
  }
  // before any flag is read, so that asking for help never runs the command, not even as another flag's value
  if (!spendWords && !quotaWords && argv.some((a) => a === '-h' || a === '--help')) help(argv[0])
  for (let i = 0; i < (spendWords || quotaWords ? 0 : argv.length); i++) {
    const a = argv[i]
    if (!a.startsWith('-') || isOutsideText(a)) { args.push(a); continue }
    // a flag may come with its value in the same word, as --wave=2, or as "--wave 2" from a shell variable that was not split
    const [, name, joined] = /^--([a-z]+(?:-[a-z]+)*)(?:[=\s]\s*([\s\S]*))?$/.exec(a) ?? []
    if (name && switches.includes(name) && joined === undefined) flags[name] = true
    else if (name && (name === 'session' || name === 'bypass' || allowed.includes(name))) {
      const next = /^--([a-z]+(?:-[a-z]+)*)(?:=|$)/.exec(argv[i + 1] ?? '')?.[1]
      if (joined === undefined && (i + 1 >= argv.length || (next && (next === 'session' || next === 'bypass' || allowed.includes(next) || switches.includes(next))))) refuse(`${a} needs a value`)
      const value = joined === undefined ? argv[++i] : joined.trim()
      flags[name] = value
    } else {
      const own = [...allowed.map((n) => `--${n} <value>`), ...switches.map((n) => `--${n}`), '--session <id>']
      // a line of text that starts with "-" lands here too
      const text = !name || joined !== undefined ? ' Text such as a ledger line must not start with "-".' : ''
      refuse(`Unknown flag or argument starting with "-": ${a}.${COMMANDS.split(' ').includes(argv[0]) ? ` lcw ${argv[0]} takes ${own.join(', ')}.` : ''}${text} ${SEE_HELP}`)
    }
  }
  ;[command, ...rest] = quotaWords ? ['quota-command', ...quotaWords] : spendWords ? ['spend-command', ...spendWords] : args
  if (command === 'help') help(rest[0])
  if (argv[0] !== command && argv.length) refuse(`The command must come first, as in "lcw status --session <id>". ${SEE_HELP}`)
  if (command === 'milestone' && rest.length) [command, rest] = ['set', [`milestone=${rest.join(' ')}`]]
  // lcw merge <n> and lcw wave pr <n> <pr> name their wave as a word, so --wave <n> there says the same
  const place = command === 'merge' ? 0 : command === 'wave' && rest[0] === 'pr' ? 1 : null
  if (place === null || flags.wave === undefined) return
  // one word alone after wave pr is the pull request's number, unless it repeats the wave's
  const written = rest.length >= (place ? 3 : 1)
  if (written && Number(rest[place]) !== Number(flags.wave)) refuse(`--wave ${flags.wave} and ${rest[place]} name two different waves. Nothing was changed.`)
  if (!written && Number(rest[place]) !== Number(flags.wave)) rest.splice(place, 0, flags.wave)
  delete flags.wave
}

let held = null // the run, locked and freshly read, for commands that change state
const NO_RUN = 'No LCW run for this session. Use "lcw start <name> --title ..." or "lcw runs".'
const need = () => held || findRun({ sessionId, cwd }) || fail(NO_RUN)
const mySession = () => sessionId ?? fail('this needs a session: run it inside Claude Code, or name one with --session <id>')
const SMALL_CONTEXT = 100_000
const NO_WAVE = 'This session has no open run, so --waiting and --wave mean nothing here. Nothing was changed.'
const out = (...lines) => print(lines.join('\n'))
// The other open sessions' runs in this repository, at a moment their news can be acted on: 'start', 'plan' or 'landed'
const tellPeers = (run, moment) => {
  const text = peers({ sessionId: sessionId ?? run.state.driver, run, moment })
  if (text) out(text)
}
// after work is added: whether another open session in this repository has room for some of it
const offerRoom = (run) => {
  const text = roomHint({ run, sessionId: sessionId ?? run.state.driver, now: now() })
  if (!text) return
  save(run.paths, run.state)
  out(text)
}
/** Shows what the person typed or pressed in another session; with --for, records it as the Brainstorm's or Charter's approval. */
function approvedElsewhere(run) {
  const quote = rest.join(' ').trim()
  if (!quote) fail('Usage: lcw approval --from <session> "<some of the person\'s words>" [--for "<the share of the work, as you understand it>"]')
  const { found, why, passed: skipped } = wordsFrom(flags.from, quote, { repoRoot: run.state.repoRoot, mine: [sessionId, run.state.driver].filter(Boolean) })
  if (!found) fail(`approval not taken: ${why}. Nothing was recorded. Ask the person (lcw approval).`)
  const share = String(flags.for ?? '').replace(/\s+/g, ' ').trim()
  const { later, ...words } = found
  const said = { ...words, text: around(found.text, quote) }
  const where = `${said.pressed ? 'pressed' : 'typed'} in another session`
  const shown = [`${stampOf(said.at, 16)}, ${where}:`,
    ...said.text.split('\n').map((line) => `  > ${line}`),
    ...(said.question ? [`  to the question: ${quoted(said.question, Infinity)}`] : []),
    ...(later ? [`After it they typed or pressed ${later} more there, not shown here: one of them may take this back or change it, so if in doubt ask them (lcw approval).`] : []),
    ...(skipped ? [`Newer messages of theirs holding these words were passed over (${skipped.count}), so this may be about something else. The newest of them: ${skipped.why}.`] : [])]
  if (!share) {
    return out(`the person's words of ${shown[0]}`, ...shown.slice(1), 'Nothing is recorded yet.',
      `If these words cover this work: lcw approval --from ${shellWord(flags.from)} ${shellWord(quote)} --for "<the share, as you understand it>"`,
      'If not, put it to the person: lcw approval')
  }
  const part = around(said.text, quote, 1000)
  const cut = part !== found.text || (said.question?.length ?? 0) > 600
  change(run, `approved by the person's own words of ${stampOf(said.at, 10)}, ${where}: ${quoted(part, Infinity)}${said.question ? `, to the question ${quoted(said.question, 600)}` : ''}${cut ? ' (shortened)' : ''}, for: ${quoted(share, Infinity)}`, (s) => {
    s.approval = null
    s.approved = { at: new Date(now()).toISOString(), for: share, said }
    if (s.sweep) s.sweep.approvedAt = now()
  })
  out(`approval recorded, for ${quoted(share, Infinity)}, from the person's own words of ${shown[0]}`, ...shown.slice(1),
    `Carry on with that share, no further. If the words do not cover it, take it back: lcw approval asks the person and clears this record, and so does lcw stage ${run.state.stage}.`)
}
const TAKEN_BACK = 'the approval recorded from their words in another session is taken back'
const samePr = (a, b) => !!a && !!b && (a.number ?? a.url) === (b.number ?? b.url)
const prSaid = (pr) => pr.url ?? (pr.number ? `#${pr.number}` : pr.branch ?? pr)
const weekLine = (usage) => (usage?.sevenDay ? `week: ${usage.sevenDay.percentUsed}% used` : 'week: unknown')

/**
 * Change the state, save it atomically, note it in the ledger. A run that starts running notes since when; one that
 * stops being 'running' (pauses, goes back to the person, finishes or stops) lets the computer sleep again.
 * Each refusal a bypass went past gets a BYPASS line beside the note, for the person to review, and each thing
 * gone ahead past a "went ahead" line.
 */
function change(run, note, fn, wave) {
  mustHoldLock()
  const was = run.state.status
  fn(run.state)
  const s = run.state
  if (s.status === 'running' && was !== 'running') s.runningSince = new Date(now()).toISOString()
  if (s.status !== 'running') releaseHold(run.dir)
  // kept beside the ledger's lines, for the card, which reads no ledger
  if (passed.length) s.bypasses = (Number(s.bypasses) || 0) + passed.length
  save(run.paths, s)
  const about = wave === undefined ? ledgerWave(s) : wave
  appendLedger(run.paths, note, about)
  for (const went of passed.splice(0)) {
    const line = bypassLine({ ...went, command: commandLine })
    appendLedger(run.paths, line, about)
    out(line, 'Tell the person of this bypass now, in your next words to them.')
  }
  for (const msg of ahead.splice(0)) {
    const line = `went ahead: ${msg}`
    appendLedger(run.paths, line, about)
    out(line)
  }
}

const find = (list, key, value) => list.find((x) => x[key] === value) || fail(`No such item: ${value}`)

const isSweep = (s) => s.shape === 'sweep'
const stagesOf = (s) => (isSweep(s) ? SWEEP_STAGES : STAGES)
const withYou = (stage) => stage === 'Brainstorm' || stage === 'Charter'
const WAVE_STAGES = ['Plan', 'Build', 'Review', 'Ship']
/** The run's own branch and, in a sweep, its waves' branches. */
const branchesOf = (s) => [s.branch, ...(s.sweep?.waves ?? []).map((w) => w.branch)].filter(Boolean)
const waveDir = (dir, n) => `${dir}/waves/${n}`
const sweepOnly = (run) => (isSweep(run.state) ? run.state.sweep : fail(`lcw ${command} is for a sweep; run ${run.state.id} is a build. Nothing was changed.`))
const freshPlan = () => ({ tasks: 0, atOnce: 0, models: {} })

const openWaves = (s) => (s.sweep?.waves ?? []).filter((w) => isOpenWave(s, w))
const inside = (p, dir) => p === dir || p.startsWith(`${dir}/`)
/**
 * The open wave whose worktree this is run in, else the only running wave, else null; with several running, a list of them.
 * With `own` (ask, ledger), outside a worktree only a lone open wave counts, and none while the run hunts: the note is the run's.
 */
function waveHere(s, own = false) {
  const open = openWaves(s)
  let here = cwd
  try { here = fs.realpathSync(cwd) } catch {}
  const mine = open.find((w) => w.worktree && inside(here, w.worktree))
  if (mine) return mine
  if (own && (open.length > 1 || s.stage === 'Hunt')) return null
  const running = open.filter((w) => w.status === 'running')
  return running.length < 2 ? running[0] ?? null : running
}
/** The wave a ledger line with no --wave is about, or null: a held wave, one of several, or one the hunt runs beside is never assumed. */
const ledgerWave = (s) => { const w = waveHere(s, s.stage === 'Hunt'); return Array.isArray(w) ? null : w }

/** The wave an ask or ledger line with no --wave is about: as ledgerWave, but with several open and outside their worktrees, the run's own. */
const ownWave = (s) => { const w = waveHere(s, true); return Array.isArray(w) ? null : w }

/**
 * The wave a command acts on: the one --wave names, else the open wave whose worktree this is run in, else the only
 * running wave; null when none runs, so the run's own lists and stage apply. A shipped wave held for its merge is
 * reached only by --wave or from its worktree, so it never takes a command meant for the run. With several running and none of these,
 * a command refuses, or gets null when `several` is 'run'. `shipped` lets --wave name a wave that has shipped.
 */
function waveOf(s, { several = 'refuse', shipped = false, queued = false, named = flags.wave } = {}) {
  if (!isSweep(s)) return flags.wave === undefined ? null : fail(`--wave is for a sweep; run ${s.id} is a build. Nothing was changed.`)
  if (named !== undefined) {
    const n = wholeNumber(named, '--wave')
    const w = s.sweep.waves.find((x) => x.n === n) || fail(`No wave ${n}. Nothing was changed.`)
    if (w.status === 'queued') return queued ? w : fail(`Wave ${n} is queued and has not started. Nothing was changed.`)
    if (!shipped && !isOpenWave(s, w)) fail(`Wave ${n} has shipped. Nothing was changed.`)
    return w
  }
  const w = waveHere(s)
  if (!Array.isArray(w) || several === 'run') return Array.isArray(w) ? null : w
  fail(`Waves ${w.map((x) => x.n).join(' and ')} are open: pass --wave <n>. Nothing was changed.`)
}

const isNumber = (word) => /^\d+$/.test(word)

/** Where a bare number among the words can only be a wave's, reads it as --wave <n> and gives the other words. */
function bareWave(words, write) {
  const numbers = words.filter(isNumber)
  if (!numbers.length) return words
  if (new Set([...numbers, flags.wave ?? numbers[0]].map(Number)).size > 1) unsureWave(write)
  flags.wave = numbers[0]
  return words.filter((x) => !isNumber(x))
}
const unsureWave = (write) => fail(`Which number is the wave cannot be told: write ${write}. Nothing was changed.`)

// an open wave in these stages is being built or reviewed; one in Ship holds
const BUSY = ['Plan', 'Build', 'Review']
// a wave back in Build for its review's fixes has been built once: its round shows it reached Review
const isBuilt = (w) => w.stage === 'Review' || w.stage === 'Ship' || (w.stage === 'Build' && !!w.round)
/** The open waves at the end of the line that are still being planned or built, oldest first. */
function unbuiltTail(open) {
  const tail = []
  for (const x of [...open].reverse()) { if (x.status === 'running' && !isBuilt(x)) tail.unshift(x); else break }
  return tail
}
// each step of a wave and the stage it belongs to: 'final checks', its tests on this machine, ends its Review and is repeated in Ship where it took in landed code;
// 'merging' says it is landing, the checks passed unless wave.unchecked says otherwise
const STEPS = { closures: ['Review'], 'final checks': ['Review', 'Ship'], merging: ['Ship'], none: true }
/** Every choice but stacked, and one never recorded, which acts as one at the end: no wave is built on another, so they land in no fixed order. */
const independent = (s) => s.sweep?.prs !== 'stacked'
/** Merged as it goes: a wave lands through its own pull request to the sweep's target branch; otherwise it lands by moving the sweep's branch. */
const merges = (s) => s.sweep?.prs === 'merged'
const atEnd = (s) => independent(s) && !merges(s)
const TEXT = fileURLToPath(new URL('../skills/lcw/', import.meta.url))
/** The line that names the instruction files to read, in the order to read them. */
const readLine = (files) => `Read: ${files.map((f) => `${TEXT}${f}`).join(', ')}`
/** A stage's instruction files: what both shapes need, then the run's shape's own. */
const stageFiles = (s, stage) => {
  const name = `${stage.toLowerCase()}.md`
  return [...(WAVE_STAGES.includes(stage) ? [`stages/${name}`] : []), `${isSweep(s) ? 'sweep' : 'build'}/${name}`]
}
const choiceFiles = (s) => (s.sweep?.prs ? [`sweep/${s.sweep.prs}.md`] : [])
const choiceRules = (s, when = 'read it now') => choiceFiles(s).map((f) => `this sweep's pull request choice has rules of its own, in ${TEXT}${f}: ${when}, and again after a compaction.`)
/** What a session on the run reads where it stands now: with waves open, the stage each of them is in. */
function runFiles(s) {
  const waves = openWaves(s).map((w) => w.stage).filter(Boolean)
  // a sweep's own stage mirrors its newest open wave's, except in the stages no wave has
  const at = waves.length && WAVE_STAGES.includes(s.stage) ? waves : [s.stage, ...waves]
  const stages = stagesOf(s).filter((x) => at.includes(x))
  return [...(isSweep(s) ? ['sweep/sweep.md', ...choiceFiles(s)] : []), ...stages.flatMap((x) => stageFiles(s, x))]
}
/** The number a new wave takes: after the last one there is, since a wave taken off the queue leaves a gap. */
const nextWave = (w) => (w.waves.at(-1)?.n ?? 0) + 1
/**
 * The branch a sweep's work lands on: the one the main checkout was on when the sweep branched from it. A sweep from
 * before that was recorded takes the one the main checkout is on now; null when it is detached, for the default branch.
 */
function sweepTarget(s) {
  if (s.sweep?.into) return s.sweep.into
  try { return git(s.repoRoot, 'symbolic-ref', '-q', '--short', 'HEAD') } catch { return null }
}
/** The sweep's target branch, else the GitHub repository's default branch. */
const landsOn = (s, root, repo) => sweepTarget(s) ?? JSON.parse(gh(root, 'repo', 'view', repo, '--json', 'defaultBranchRef')).defaultBranchRef.name
/** The ref that holds the sweep's target branch as last fetched, or undefined where none can be told. */
function targetRef(s) {
  const into = sweepTarget(s)
  if (into) return `refs/remotes/origin/${into}`
  try { return git(s.repoRoot, 'symbolic-ref', '-q', 'refs/remotes/origin/HEAD') } catch {
    return ['main', 'master'].map((b) => `refs/remotes/origin/${b}`).find((r) => hasCommit(s, r))
  }
}
/** Fetches one branch from origin, where it can. */
function fetchBranch(s, branch) {
  try { execFileSync('git', ['fetch', '-q', 'origin', branch], { cwd: s.repoRoot, stdio: 'ignore', timeout: 30000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }) } catch {}
}
/** Merged as it goes, the sweep's branch follows its target branch, which holds every merged wave: moves it to the fetched target where it can fast-forward. */
function followDefault(s) {
  if (!merges(s) || !s.branch) return
  const root = s.repoRoot
  const ref = targetRef(s)
  if (!ref) return
  fetchBranch(s, ref.replace('refs/remotes/origin/', ''))
  try {
    git(root, 'merge-base', '--is-ancestor', `refs/heads/${s.branch}`, ref)
    git(root, 'branch', '-f', s.branch, ref)
  } catch {}
}
/** Where wave start cuts the next wave: from the newest open wave, or beside waves still being planned or built, where the first of them was cut, so half-built work stays out of it until it takes them in; from the sweep's branch once that holds something landed since. Independent waves are cut from the sweep's branch, which follows the default branch. */
function cutFrom(s, open) {
  if (independent(s)) return s.branch
  const beside = unbuiltTail(open)
  if (!beside.length) return takesFrom(s, open.at(-1)?.branch ?? s.branch)
  const { base } = beside[0]
  return base && !isAncestor(s, `refs/heads/${s.branch}`, base) ? s.branch : base
}
/** What a wave cut after `after` takes in: that open wave's branch, or the sweep's own once that wave has shipped onto it. */
function takesFrom(s, after) {
  const before = s.sweep.waves.find((x) => x.branch === after)
  return before?.status === 'running' ? after : s.branch
}

/**
 * What a wave's review range is measured from: the latest of its commits that the sweep's branch or an earlier open wave
 * holds too, so the range shows the wave's own work and no other's. takesFrom's branch is named where that is the one.
 * Where the wave holds two such commits, neither under the other, a commit made of both, which only two dots can diff.
 * at: the commit of the wave to measure to.
 */
function rangeFrom(s, w, at = `refs/heads/${w.branch}`) {
  const own = takesFrom(s, w.after)
  const branch = (b) => ({ rev: `refs/heads/${b}`, said: b, dots: '...' })
  if (merges(s)) return branch(own)
  // one at the end, only a wave cut from another before the sweep's waves stopped being built on each other holds another's work
  const others = [own, s.branch, ...(independent(s) ? [] : openWaves(s)).filter((x) => x.n < w.n && x.status === 'running').map((x) => x.branch)]
  let held
  // a branch that is gone leaves nothing to work out
  try { held = new Map(others.map((b) => [b, git(s.repoRoot, 'merge-base', '--all', `refs/heads/${b}`, at).split('\n')])) } catch { return branch(own) }
  const latest = git(s.repoRoot, 'merge-base', '--independent', ...[...held.values()].flat()).split('\n')
  if (latest.length === 1) {
    const named = [...held].find(([, x]) => x.length === 1 && x[0] === latest[0])
    return named ? branch(named[0]) : { rev: latest[0], said: latest[0], dots: '...' }
  }
  const both = latest.reduce((a, b) => joined(s, a, b))
  return { rev: both, said: both, dots: '..' }
}

/** A commit holding what two commits hold, on no branch; a where git cannot make one, so a range then shows more, never less. */
function joined(s, a, b) {
  let tree
  // a conflict still writes a tree, and the wave's resolution of it then shows as its own
  try { tree = git(s.repoRoot, 'merge-tree', '--write-tree', a, b) } catch (e) { if (e.status !== 1) return a; tree = String(e.stdout) }
  // a fixed date, so the same two commits are named the same each time
  const env = { ...process.env, GIT_AUTHOR_DATE: '@0 +0000', GIT_COMMITTER_DATE: '@0 +0000' }
  return execFileSync('git', ['-c', 'user.name=LCW', '-c', 'user.email=lcw@localhost', 'commit-tree', tree.split('\n')[0], '-p', a, '-p', b, '-m', 'lcw: the start of a review range'], { cwd: s.repoRoot, env, encoding: 'utf8' }).trim()
}

/**
 * The commits made on wave y that its passed review answers for, where `tip` holds all of what was reviewed: a part of it
 * may hold what a later commit there took out. Where that cannot be told there are none.
 */
function reviewedOn(s, y, tip) {
  if (!y.branch || !passedReview(y) || !branchExists(s.repoRoot, y.branch)) return []
  // what is committed on a shipped wave afterwards had no review, and its final checks may have run on less or on more
  const read = y.status === 'shipped' ? y.shippedAt : `refs/heads/${y.branch}`
  if (![y.base, read].every((c) => c && hasCommit(s, c)) || !isAncestor(s, read, tip)) return []
  return madeHere(s.repoRoot, y, read, true)
}

/** Whether a merge holds anything but what git makes of its parents; one git cannot make again counts as holding something. */
function resolvedMerge(s, sha) {
  const [tree, ...parents] = git(s.repoRoot, 'show', '-s', '--format=%T %P', sha).split(' ')
  if (parents.length !== 2) return true
  try { return git(s.repoRoot, 'merge-tree', '--write-tree', ...parents).split('\n')[0] !== tree } catch { return true }
}

/**
 * The commits of earlier open waves that landing `tip` for wave w takes along: for each, the two ends of the part of its
 * review range that lands, which stay fixed however the branches move afterwards. work: they hold more than clean merges.
 */
function carriedBy(s, w, tip) {
  // what w made, or what is published already, another wave holds only by having merged it in: none of it is that wave's
  const mine = new Set(madeHere(s.repoRoot, w, tip))
  // nor is what a third wave made and its own review passed. Where x has passed too this only says what goes out, so a
  // wave that gets no line of its own is counted with x
  const listed = (y) => y.status === 'running' && (independent(s) || y.n < w.n)
  const reviewed = new Map()
  const answered = (x) => (sha) => s.sweep.waves.some((y) => {
    if (y === x || y === w || (passedReview(x) && !listed(y))) return false
    if (!reviewed.has(y)) reviewed.set(y, new Set(reviewedOn(s, y, tip)))
    return reviewed.get(y).has(sha)
  })
  const target = targetRef(s)
  const published = target && hasCommit(s, target) ? [`^${target}`] : []
  // independent waves have no order, so one holds another's work only where it was merged in by hand, whichever their numbers
  return openWaves(s).filter((x) => x !== w && x.status === 'running' && (independent(s) || x.n < w.n)).map((x) => {
    const to = git(s.repoRoot, 'merge-base', tip, `refs/heads/${x.branch}`)
    const start = rangeFrom(s, x, to)
    const from = git(s.repoRoot, 'rev-parse', start.rev)
    const revs = (...more) => git(s.repoRoot, 'rev-list', ...more, `${from}..${to}`, ...published).split('\n').filter(Boolean)
    // where take-in merges are all there is, they count: one may hold a resolution that lands nowhere else
    const plain = revs('--no-merges')
    const held = (plain.length ? plain : revs()).filter((sha) => !mine.has(sha))
    const elsewhere = answered(x)
    let own = plain.length ? held.filter((sha) => !elsewhere(sha)) : held
    // where all of it is another wave's, what x settled in taking that in is still its own
    if (held.length && !own.length) own = revs('--merges').filter((sha) => !mine.has(sha) && !elsewhere(sha) && resolvedMerge(s, sha))
    return { x, from, to, two: start.dots === '..', work: plain.length > 0, count: own.length }
  }).filter((p) => p.count)
}

const reviewSaid = (x) => (passedReview(x) ? 'has passed its review' : `has not passed its review (it is in ${x.stage})`)

const mustRun = (w) => (w.status === 'running' ? w : fail(`Wave ${w.n} has shipped. Nothing was changed.`))

/** The run's stage follows its newest open wave, except while a hunt round runs alongside the waves. */
function mirror(s) {
  const newest = openWaves(s).at(-1)
  if (newest && s.stage !== 'Hunt') { s.stage = newest.stage; s.stageSince = newest.stageSince }
}

/**
 * A sweep from before waves kept their own records holds its running wave's stage, lists, plan, milestone,
 * worktree and base at the run's level. Moves them onto that wave; returns whether it did.
 */
function moveOldWave(s) {
  const w = isSweep(s) ? s.sweep.waves.find((x) => x.status === 'running' && x.stage == null) : null
  if (!w) return false
  const stage = WAVE_STAGES.includes(s.stage) ? s.stage : 'Plan'
  Object.assign(w, {
    stage, stageSince: s.stageSince ?? now(), step: null, round: stage === 'Review' ? 1 : 0, waiting: false,
    tasks: s.tasks ?? [], requirements: s.requirements ?? [], plan: s.plan ?? freshPlan(), milestone: s.milestone ?? null,
    worktree: s.worktree ?? null, after: s.branch, base: s.base ?? null, checked: null,
  })
  Object.assign(s, { tasks: [], requirements: [], plan: freshPlan(), milestone: null, worktree: null, base: null })
  return true
}

/** A run's ledger line; a line about one of a sweep's waves goes to that wave's own ledger too. */
function appendLedger(paths, text, wave = null) {
  appendRunLedger(paths, text)
  if (!wave) return
  fs.mkdirSync(waveDir(paths.dir, wave.n), { recursive: true })
  appendRunLedger({ ledger: `${waveDir(paths.dir, wave.n)}/ledger.md` }, text)
}

/** owner/name of the repository's GitHub remote, origin unless another is named, or null. */
function githubRepo(root, name = 'origin', ...which) {
  let remote = ''
  try { remote = git(root, 'remote', 'get-url', ...which, name) } catch {}
  const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(remote)
  return m ? `${m[1]}/${m[2]}` : null
}

const gh = (cwd, ...a) => execFileSync('gh', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const firstLine = (e) => String(e.stderr || e.message).trim().split('\n')[0]
/** "; PR n is wave k's: lcw merge k" when a wave has that pull request number, else "". */
const wavesOf = (w, n) => {
  const x = w.waves.find((v) => v.pr && Number(v.pr) === n)
  if (x) return `lcw merge takes a wave number, not a pull request number; PR ${n} is wave ${x.n}'s: lcw merge ${x.n}.`
  return w.waves.length ? `The waves are ${w.waves.map((v) => v.n).join(', ')}.` : 'The sweep has no waves yet.'
}
const wholeNumber = (text, what) => (/^\d+$/.test(String(text)) ? Number(text) : fail(`${what} takes a whole number, not ${text}. Nothing was changed.`))

const QUESTION_KEYS = ['a', 'b', 'c']

// The options --a, --b and --c give, each "<label>: <what it means>", at least two, and the one --recommend names;
// a refusal says how to write them, with usage.
function optionsOf(usage, cmd) {
  const options = QUESTION_KEYS.filter((k) => flags[k] !== undefined).map((key) => {
    const [label, ...meaning] = String(flags[key]).split(': ')
    return { key, label: label.trim(), meaning: meaning.join(': ').trim() }
  })
  const bad = options.find((o) => !o.label || !o.meaning)
  if (options.length < 2 || bad) fail(`${cmd} needs at least two of --a, --b and --c, each "<label>: <what it means>"${bad ? `; --${bad.key} is "${flags[bad.key]}", with no ": " and meaning after the label` : `; ${options.length ? `only --${options[0].key} was given` : 'none was given'}`}. Nothing was changed.\n${usage}`)
  const keys = options.map((o) => o.key)
  if (!keys.includes(flags.recommend)) fail(`${cmd} needs --recommend <${keys.join('|')}>: the option you recommend, which the box draws in pink. Nothing was changed.`)
  return options
}
/** "  Q82 [answered: a, Answer 422] Trade the friendly 409 for a generic 422?" */
function questionLine(q) {
  const picked = q.options.find((o) => o.key === q.pick)
  const said = q.status === 'open' ? (q.recommend ? `, recommended ${q.recommend}` : '') : q.words ? `: ${q.words}` : q.pick === 'park' ? ': leave it parked' : picked ? `: ${q.pick}, ${picked.label}` : ''
  return `  ${q.id} [${q.status}${said}] ${q.text}`
}

/** The answered questions not yet acted on (lcw question <id> used), which the next wave's plan takes in. */
function unusedAnswers(s) {
  const left = (s.questions ?? []).filter((q) => q.status === 'answered')
  return left.length ? ['answered and not used yet, for a wave\'s plan to take in (sweep/plan.md, step 4):', ...left.map(questionLine)] : []
}

/** The context last recorded for this session, { tokens, window }, or null when there is no fresh reading. */
function contextOf(id) {
  const c = id ? readJson(contextFile(home(), id)) : null
  return c && Number(c.tokens) > 0 && now() - Number(c.at) < 10 * 60000 ? c : null
}

/** This session's context read for a checkpoint: the hooks' reading may be turns old, and a compaction removes it. */
function contextNow() {
  if (sessionId) try { keepSize({ transcript_path: outside.transcriptOf(sessionId)?.file }, [sessionId], now()) } catch {}
  return contextOf(sessionId)
}

function nextStepOf(run) {
  const line = fs.readFileSync(run.paths.ledger, 'utf8').split('\n').reverse().find((l) => l.includes(' checkpoint: '))
  return line ? line.split(' checkpoint: ').slice(1).join(' checkpoint: ') : null
}

/** What a session has spent so far, from its spend record (its highest cost seen), or null. */
function cumOf(id) {
  const max = id ? readJson(spendFile(home(), id))?.max : null
  return Number.isFinite(max) ? max : null
}

const billingOf = (id) => (id ? sessionBilling(readJson(sessionFile(home(), id))) : null)
const usageFor = (id, at = now(), mark = sessionMark(id)) => {
  const quota = readSessionQuota(id, at, mark)
  return quota ? quotaUsage(quota, at) : readUsage()
}

// "5500usd", "$5500", "5,500 USD" and a bare "5000" read as dollars; only a bare number is not marked as such
function parseMoney(text) {
  const m = /^(\$)?\s*(\d[\d,]*(?:\.\d+)?)\s*(usd)?$/i.exec(String(text).trim())
  const usd = m ? Number(m[2].replace(/,/g, '')) : NaN
  return Number.isFinite(usd) && usd > 0 ? { usd, marked: !!(m[1] || m[3]) } : null
}

const capNow = () => readCap()?.usd ?? DEFAULT_CAP_USD
const markWord = (cap, mark) => {
  if (mark.usd !== undefined) return `This session runs up to ${dollars(mark.usd)}${mark.usd > cap ? `, past your ${dollars(cap)} weekly cap` : ''}.`
  if (mark.percent === 100) return `This session runs up to your full weekly cap, ${dollars(cap)}.`
  return `This session runs up to ${dollars(cap * mark.percent / 100)} (${mark.percent}% of ${dollars(cap)}).`
}

/** The spend command's reading, or null when none is set or it has not given a figure yet. Only reads files. */
const spendReading = () => readingOf(readSetting(home()), readReading(home()))

const pad2 = (n) => String(n).padStart(2, '0')
const hhmmOf = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}` }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A local time of day, with its date in front when it is not on the same local day as `at`. */
function sinceText(ms, at) {
  const d = new Date(ms)
  return d.toDateString() === new Date(at).toDateString() ? hhmmOf(ms) : `${d.getDate()} ${MONTHS[d.getMonth()]} ${hhmmOf(ms)}`
}

/** The machine's money view with no session to say whose mark it is: the default mark on the stated or assumed cap. */
function machineMoney(at) {
  const records = spendRecords(at)
  const cap = readCap()
  if (!cap && !records.length) return null
  return moneyFrom({ records, cap, session: null, state: null, now: at, reading: spendReading() })
}

function parseValue(text) {
  try { return JSON.parse(text) } catch { return text }
}

function setDotted(obj, key, value) {
  const parts = key.split('.')
  let o = obj
  for (const p of parts.slice(0, -1)) {
    if (typeof o[p] !== 'object' || o[p] === null) o[p] = {}
    o = o[p]
  }
  o[parts.at(-1)] = value
}


/**
 * The remote the pictures go to from the tree `from`, and its owner/name: the one --remote names, else the one git's
 * settings push its branch to, else origin where no other remote is on GitHub. A push cannot be taken back, so never a guess.
 */
function picturesRemote(from) {
  const setting = (key) => { try { return git(from, 'config', '--get', key) } catch { return '' } }
  // where a remote pushes to a URL that is not GitHub's, the links still follow what it fetches from
  const repoOf = (remote) => githubRepo(from, remote, '--push') || githubRepo(from, remote)
  const remotes = git(from, 'remote').split('\n').filter(Boolean)
  const onGitHub = remotes.filter(repoOf)
  const branch = git(from, 'branch', '--show-current')
  // a branch cut from origin/main tracks that one, and a clone's default branch its origin: in a fork's clone neither says where work goes
  let head = ''
  try { head = git(from, 'symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '') } catch {}
  const tracksOwn = setting(`branch.${branch}.merge`) === `refs/heads/${branch}` && !['main', 'master', head].includes(branch)
  // "." is a branch that tracks another of this repository's, which says nothing of where it is pushed
  const set = [branch && `branch.${branch}.pushRemote`, 'remote.pushDefault', branch && (tracksOwn || onGitHub.length < 2) && `branch.${branch}.remote`]
    .filter(Boolean).map((key) => ({ key, remote: setting(key) })).find((x) => x.remote && x.remote !== '.')
  const named = flags.remote ?? set?.remote
  if (named !== undefined) {
    const said = flags.remote === undefined ? `git's ${set.key} names ${named}, which` : `${named}`
    if (!remotes.includes(named)) fail(`${said} is no remote of this repository. Nothing was pushed.`)
    return { remote: named, repo: repoOf(named) || fail(`${said} is not a remote on GitHub. Nothing was pushed.`) }
  }
  if (onGitHub.length > 1) fail(`${onGitHub.join(' and ')} are all GitHub remotes: add --remote <name> to say which the pictures go to. Nothing was pushed.`)
  if (onGitHub[0] !== 'origin') fail('lcw pictures needs a GitHub remote named origin, or --remote <name>. Nothing was pushed.')
  return { remote: 'origin', repo: repoOf('origin') }
}

/** Pushes the files as one commit on a ref of its own, from the tree `from`; their names and a URL for each. */
function pushPictures(root, from, name) {
  const { remote, repo } = picturesRemote(from)
  const names = rest.map((f) => path.basename(f))
  if (new Set(names).size !== names.length) fail('Two of the pictures have the same file name.')
  for (const f of rest) if (!fs.existsSync(f)) fail(`No such file: ${f}`)
  const entries = rest.map((f, i) => `100644 blob ${git(root, 'hash-object', '-w', path.resolve(f))}\t${names[i]}\n`).join('')
  const tree = execFileSync('git', ['mktree'], { cwd: root, input: entries, encoding: 'utf8' }).trim()
  // git commit-tree does not read commit.gpgsign by itself
  let sign = false
  try { sign = git(from, 'config', '--type=bool', '--get', 'commit.gpgsign') === 'true' } catch {}
  let commit
  try { commit = git(from, 'commit-tree', tree, ...(sign ? ['-S'] : []), '-m', `docs: pictures for the pull request of ${name}`) } catch (e) {
    if (!sign) throw e
    fail(`git could not sign the pictures' commit: ${firstLine(e)}. Nothing was pushed.`)
  }
  // a ref for each push: on one they shared, a later push would leave the links of an earlier one to nothing
  git(from, 'push', '-q', remote, `${commit}:refs/lcw/pictures/${name}-${commit.slice(0, 12)}`)
  return { names, urls: names.map((n) => `https://github.com/${repo}/raw/${commit}/${encodeURIComponent(n)}`) }
}
/** lcw pictures pushes from inside lcw, where no hook sees it, so it asks here what the hook would. */
function mayPushPictures(run, wave) {
  const s = run.state
  if (!heldBack(s)) return
  if (isSweep(s)) {
    if (!wave || ((wave.status === 'shipped' || wave.step === 'merging') && !notRight(wave))) return
    block(`LCW: refused to push pictures: wave ${wave.n}'s branch is not pushed before its Review has passed and it is at its merging step, and it is in ${wave.stage}${notRight(wave) ? `, with ${holding(wave)}` : ''}.`, s, { wave })
  } else {
    block(`LCW: refused to push pictures: nothing of a run is pushed before its Review has passed and it is in Ship, and it is in ${s.stage}${notRight(s) ? `, with ${holding(s)}` : ''}.`, s)
  }
  if (!passed.length) return
  // pictures is no command of change(), which writes these for the others
  withLock(run.dir, () => {
    const state = loadState(run.paths)
    state.bypasses = (Number(state.bypasses) || 0) + passed.length
    save(run.paths, state)
  })
  for (const went of passed.splice(0)) {
    const line = bypassLine({ ...went, command: commandLine })
    appendLedger(run.paths, line, wave)
    out(line, 'Tell the person of this bypass now, in your next words to them.')
  }
}
/** Whether cwd is in a git repository other than the one at root. */
function inOtherRepo(root) {
  try { git(cwd, 'rev-parse', '--show-toplevel') } catch { return false }
  return fs.realpathSync(mainCheckout(cwd)) !== fs.realpathSync(mainCheckout(root))
}
const topLevel = () => { try { return git(cwd, 'rev-parse', '--show-toplevel') } catch { return fail('lcw pictures runs inside a git repository. Nothing was pushed.') } }
const currentBranch = () => git(topLevel(), 'branch', '--show-current') || 'a-small-change'

// With no run a session can still compact itself: the mod reads what this writes when the turn ends.
function ownCheckpoint(step) {
  if (!flags.compact || flags.keep !== undefined) fail('This session has no run, so a checkpoint only compacts it: lcw checkpoint --compact ["<next step>"]. Nothing was changed.')
  mySession()
  const ctx = contextNow()
  writeJson(compactFile(home(), sessionIdentity(sessionId)), { step, at: now() })
  out(`${ctx ? `context ${tokensText(ctx.tokens)}` : 'context size unknown'}: the compaction happens when this turn ends, so end your turn now, and say in your last message that you are compacting yourself and what comes next. A message from the person, or their stopping the turn, before then cancels it; run this again if you still want it.`,
    ...(ctx && ctx.tokens < SMALL_CONTEXT ? ['A compaction this small saves little and loses detail.'] : []))
}

function ownAsk(text, nowait, choice) {
  mySession()
  if (flags.waiting !== undefined || flags.wave !== undefined) fail(NO_WAVE)
  let n
  changeAsks([sessionId], (asks, last) => {
    n = last + 1
    return [...asks, { n, text, at: now(), ...(nowait ? { nowait: true } : {}), ...choice }]
  })
  out(nowait ? `ask ${n}: nothing waits on it` : `ask ${n}`)
}

/** Says that an ask of the session's own still stands, after the person wrote here. */
function keepAsk(text) {
  if (text || ['waiting', 'wave', 'no-wait', ...QUESTION_KEYS, 'recommend'].some((k) => flags[k] !== undefined)) fail('--keep goes alone: lcw ask --keep <n>. Nothing was changed.')
  const n = wholeNumber(flags.keep, '--keep')
  mySession()
  let found = false
  if (asksOf([sessionId]).length) changeAsks([sessionId], (asks) => asks.map((a) => {
    if (a.n !== n) return a
    found = true
    const { due, ...kept } = a
    return kept
  }))
  if (!found) fail(`No open ask ${n} of this session's own; a run's ask stands until it is answered.`)
  out(`ask ${n} stands`)
}

function ownAnswer(n) {
  if (!held) {
    mySession()
    if (flags.wave !== undefined) fail(NO_WAVE)
  }
  if (!asksOf([sessionId]).some((a) => a.n === n)) fail(`No open ask ${rest[0]}`)
  if (rest[1] === undefined) fail('Usage: lcw answer <n> "<answer>"')
  // the box says --pressed; an ask of the session's own has no ledger to mark it in
  void flags.pressed
  const left = changeAsks([sessionId], (asks) => asks.filter((a) => a.n !== n))
  out(`answered ${n}; ${left.length} open`)
}

const commands = {
  start() {
    const [name] = rest
    if (!name || !flags.title) fail('Usage: lcw start <name> --title "<one line>"')
    const shape = flags.shape ?? 'build'
    if (shape !== 'build' && shape !== 'sweep') fail(`--shape is build or sweep, not ${shape}. Nothing was changed.`)
    const sweep = shape === 'sweep'
    const driving = sessionId ? open(readJson(sessionFile(home(), sessionId))?.runDir) : null
    if (driving) fail(`This session already drives run ${driving.state.id} (${driving.state.title}). A second change needs another session, which the person opens; this run carries on here. Nothing was started.`)
    const key = repoKey(mainCheckout(cwd))
    const d = new Date(now())
    const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
    const base = `${date}-${slug(name)}`
    const main = mainCheckout(cwd)
    // a wave's branch is lcw/<name>-wave-<n>, so a name whose first wave branch is left behind is taken too; outside a repository none is
    const branchTaken = (nm) => { try { return git(main, 'for-each-ref', '--format=%(refname)', `refs/heads/lcw/${nm}`, `refs/heads/lcw/${nm}-wave-*`) !== '' } catch { return false } }
    let id = base, runName = slug(name), n = 1
    const before = machineRunCount()
    fs.mkdirSync(runsDir(home(), key), { recursive: true })
    // mkdir without recursive is the claim: of two starts at one instant, only one makes the folder
    for (;;) {
      if (!branchTaken(runName)) {
        try { fs.mkdirSync(`${runsDir(home(), key)}/${id}`); break } catch (e) { if (e.code !== 'EEXIST') throw e }
      }
      n++
      id = `${base}-${n}`
      runName = `${slug(name)}-${n}`
    }
    const dir = `${runsDir(home(), key)}/${id}`
    const paths = runPaths(dir)
    fs.mkdirSync(paths.artifacts, { recursive: true })
    const files = sweep
      ? { charter: `${dir}/charter.md`, findings: `${dir}/findings.md`, parked: `${dir}/parked.md`, ledger: paths.ledger }
      : { brainstorm: paths.brainstorm, spec: paths.spec, plan: paths.plan, ledger: paths.ledger }
    for (const f of Object.values(files)) fs.writeFileSync(f, '')
    const at = now()
    const sevenDay = usageFor(sessionId, at)?.sevenDay
    const week = sevenDay?.percentUsed
    const state = {
      version: 1, id, name: runName, title: flags.title, repoRoot: mainCheckout(cwd), worktree: null, branch: null,
      createdAt: at, updatedAt: at, finishedAt: null, stage: sweep ? 'Charter' : 'Brainstorm', stageSince: at, status: 'with-you',
      pausedReason: null, health: sweep ? 'agreeing the charter with you' : 'working out what you want', markPercent: sessionMark(sessionId), driver: sessionId, drivers: [], weekAtStart: week ?? null,
      shareBefore: 0, usdBefore: 0, usdAtStart: cumOf(sessionId) ?? 0, weekResetsAt: sevenDay?.resetsAt ?? null, weekUsed: week ?? null,
      ...(sweep ? {
        shape: 'sweep',
        sweep: {
          prs: null, charter: 0, open: 0, approvedAt: null, round: 0, hunt: Object.fromEntries(HUNT_COUNTS.map((k) => [k, 0])),
          fixed: 0, parked: 0, dropped: 0, waves: [],
        },
      } : {
        intent: { settled: [], now: '', next: [], questionsOpen: 0 },
        blindReview: { done: [], now: null, passed: false }, feasibility: { status: 'pending', limits: 0 },
        spec: { requirements: 0, scenarios: 0 },
      }),
      plan: { tasks: 0, atOnce: 0, models: {} },
      tasks: [], requirements: [], asks: [], pr: null, closing: { decisionsToCheck: 0, parked: 0 }, totals: { agents: 0, tokens: 0 },
      // the first runs on a machine explain themselves: the card's stage line and the first-run box
      ...(before < 3 ? { guide: true } : {}), ...(before === 0 ? { firstOnMachine: true } : {}),
    }
    saveState(paths, state)
    appendLedger(paths, `run started: ${flags.title}`)
    bindSession(sessionId, dir)
    if (readSessionQuota(sessionId, at, state.markPercent)) applyGate(paths, state, null, at)
    const lines = [`Run ${id}`, `folder: ${dir}`, ...Object.entries(files).map(([k, f]) => `${k}: ${f}`), `artifacts: ${paths.artifacts}`]
    if (!sessionId) lines.push('note: no session id (CLAUDE_CODE_SESSION_ID or --session), so this session is not bound to the run')
    const onModel = driverNote(outside.modelOf(sessionId))
    if (onModel) lines.push(onModel)
    try { if (!git(cwd, 'remote')) lines.push('note: this repository has no remote; the run will end on a local branch, not a pull request') } catch {}
    out(...lines, readLine(runFiles(state)))
    tellPeers({ dir, state }, 'start')
  },

  status() {
    // a session with no run has no other place to look again, as the note on a busy machine asks it to
    const run = held || findRun({ sessionId, cwd }) || fail([NO_RUN, loadNote(sessionId)].filter(Boolean).join('\n'))
    moveOldWave(run.state) // shown as it will be saved by the next command that changes the run
    const s = run.state
    const p = run.paths
    const named = flags.wave ?? (rest.length === 1 && s.sweep?.waves.some((x) => String(x.n) === rest[0]) ? rest[0] : undefined)
    if (named !== undefined) return showWave(run, waveOf(s, { shipped: true, queued: true, named }))
    const lines = fs.readFileSync(p.ledger, 'utf8').split('\n').filter(Boolean)
    const ledger = lines.slice(-15)
    const bypasses = lines.filter(readBypass).length
    const unchecked = lines.filter(readFailed).length
    const money = readMoney({ sessionId: s.driver ?? sessionId, now: now() })
    const quota = readSessionQuota(s.driver ?? sessionId, now(), driverMark(s))
    const name = sessionNames()(s)
    out(
      `Run ${s.id}: ${s.title}`,
      `stage: ${s.stage}  status: ${s.status}${s.pausedReason ? ` (${s.pausedReason})` : ''}  health: ${s.health}`,
      `mark: ${money ? moneyMark(money) : `${driverMark(s)}%`}${s.worktree ? `  worktree: ${s.worktree}  branch: ${s.branch}` : ''}${s.base ? `  base: ${s.base}` : ''}`,
      ...(quota ? [quotaLine(quota), ...(quota.hold ? ['new work held'] : [])] : []),
      ...(bypasses ? [`bypasses: ${bypasses}`] : []),
      ...(unchecked ? [`the check before publishing failed and let a command through: ${unchecked} time${unchecked > 1 ? 's' : ''}`] : []),
      ...(name ? [`session: ${name}`] : []),
      ...(s.pr ? [`pull request: ${prSaid(s.pr)}`] : []),
      ...(s.waits ? [`waits: ${s.waits}`] : []),
      ...(s.scope?.area ? [`your area: ${areaSaid(s.scope)}`] : []),
      ...[scopeLines(repoKey(s.repoRoot), s.id)].filter(Boolean),
      'tasks:', ...(s.tasks.length ? s.tasks.map((t) => `  ${itemLine(t)}`) : ['  none']),
      'asks:', ...(s.asks.length ? s.asks.map((a) => `  ${a.n}. ${a.text}${a.wave ? ` (wave ${a.wave})` : ''}${a.nowait ? ' (nothing waits on it)' : ''}`) : ['  none']),
      ...((s.questions ?? []).length ? ['questions (lcw question):', ...s.questions.map(questionLine)] : []),
      ...unusedAnswers(s),
      ...(isSweep(s) ? sweepStatus(run) : [`folder: ${run.dir}`, `brainstorm: ${p.brainstorm}`, `spec: ${p.spec}`, `plan: ${p.plan}`, `ledger: ${p.ledger}`]),
      readLine(runFiles(s)),
      `next step: ${nextStepOf(run) || 'none recorded'}`,
      'ledger (last 15):', ...ledger,
    )
  },

  stage() {
    const run = need()
    const stages = stagesOf(run.state)
    const stage = stages.find((s) => s.toLowerCase() === String(rest[0]).toLowerCase()) || fail(`Stage is one of: ${stages.join(', ')}`)
    if (isSweep(run.state) && WAVE_STAGES.includes(stage)) {
      rest = [rest[0], ...bareWave(rest.slice(1), `lcw stage ${stage} --wave <n>`)]
      const wave = waveOf(run.state)
      if (wave) {
        waveStage(run, mustRun(wave), stage)
        closing = readLine(stageFiles(run.state, stage))
        if (stage === 'Plan') tellPeers(run, 'plan')
        return
      }
    } else if (flags.wave !== undefined) fail(`--wave is for a wave's stages, ${WAVE_STAGES.join(', ')}. Nothing was changed.`)
    closing = readLine(stageFiles(run.state, stage))
    if (run.state.sweep && run.state.stage === 'Charter' && stage === 'Charter' && !run.state.approved) return out('stage Charter')
    const build = !isSweep(run.state)
    // a repeat of Review or Ship is no move, so it cannot settle how the stage was first entered
    if (build && stage === run.state.stage && (stage === 'Review' || stage === 'Ship')) {
      const back = STAGES[STAGES.indexOf(stage) - 1]
      return out(`stage ${stage}`, ...((run.state.forced ?? []).includes(stage) ? [`It was entered by a bypass, so the hook still holds this run: go back with \`lcw stage ${back}\`, then \`lcw stage ${stage}\` again.`] : []))
    }
    const stands = build && run.state.stage === 'Ship' && stage !== 'Ship' ? [verdictsStand()] : []
    const lacks = build ? moveLacks(run.state, stage) : []
    if (lacks.length) block(`The run cannot move from ${run.state.stage} to ${stage}: ${lacks.join('; ')}. Nothing was changed.`, run.state)
    if (stage === 'Hunt') {
      // a repeat changes nothing, except after an early round that was sorted and found nothing to fix: once every
      // open wave holds in Ship, the round that follows it starts
      const sw = run.state.sweep
      // each repeat that starts nothing says so, so it is never taken for a new round to hunt and record
      // a wave of this round that started before the sorting left the run in Hunt, so once sorted the round is over like any other
      // a wave queued before the round and started ahead of its sorting left the run in Hunt, so a round with nothing to fix gives way to the next
      const ahead = sw.waves.some((x) => x.queuedAtRound === sw.round && x.status !== 'queued')
      // where a wave queued before the round took the fixes, no later move of the run's stage marks them built: nothing left to build does
      const built = !sw.waves.some((x) => x.status === 'queued' || (x.status === 'running' && !isBuilt(x)))
      const over = sw.hunt.fix ? sw.during?.length || (ahead && built) : ahead
      if (run.state.stage === 'Hunt' && !(sw.sorted && over)) {
        const stands = `stage Hunt: round ${sw.round} stands`
        if (sw.during && !sw.sorted) return out(`${stands}; no new round was started. A wave started during it: sort its findings and record its counts, that wave's fixes included (lcw hunt --fix <n> --park <n> --drop <n>).`)
        const fix = sw.hunt.fix
        if (fix) return out(`${stands}; no new round was started. It found ${fix} to fix, ${fix > 1 ? 'which go to waves' : 'which goes to a wave'}; the next round can start once ${ahead ? 'a queued wave is started, or once none is queued and every open wave is built' : fix > 1 ? 'one of those waves has started' : 'that wave has started'}.`)
        const waiting = sw.waves.filter((x) => x.status === 'queued' || (x.status === 'running' && !isBuilt(x)))
        if (!sw.early?.length && waiting.length) return out(`${stands}; no new round was started. ${waiting.length > 1 ? 'Waves' : 'Wave'} ${waiting.map((x) => x.n).join(', ')} ${waiting.length > 1 ? 'are' : 'is'} queued or still being planned or built: ${waiting.length > 1 ? 'they are' : 'it is'} built first, and the sweep does not end before.`)
        if (!sw.early?.length) return out(`${stands}; no new round was started. It is not an early round, so if it finds nothing to fix the sweep ends as the stop line says.`)
        if (!sw.sorted) return out(`${stands}, an early one; no new round was started. Once it is sorted, record its counts (lcw hunt --fix <n> --park <n> --drop <n>); with nothing to fix, the round that follows it starts here`)
        const still = openWaves(run.state).filter((x) => x.status === 'running' && x.stage !== 'Ship')
        const queuedToo = sw.waves.some((x) => x.status === 'queued') ? ', or once a queued wave is started' : ''
        if (still.length) return out(`${stands}; no new round was started. The round that follows this early one can start once ${still.length > 1 ? 'waves' : 'wave'} ${still.map((x) => x.n).join(', ')} ${still.length > 1 ? 'hold' : 'holds'} in Ship${queuedToo}`)
      }
      if (!run.state.sweep.approvedAt) fail('The charter has not been put to the person yet: ask with lcw approval in Charter first. Nothing was changed.')
      const queued = run.state.sweep.waves.filter((x) => x.status === 'queued')
      if (queued.length) goAhead(`${queued.length > 1 ? 'Waves' : 'Wave'} ${queued.map((x) => x.n).join(', ')} ${queued.length > 1 ? 'are' : 'is'} queued and not started; the hunt may find ${queued.length > 1 ? 'their' : 'its'} problems again.`)
      const unbuilt = openWaves(run.state).filter((x) => x.status === 'running' && !isBuilt(x))
      if (unbuilt.length) goAhead(`${unbuilt.length > 1 ? 'Waves' : 'Wave'} ${unbuilt.map((x) => `${x.n} (${x.stage})`).join(', ')} ${unbuilt.length > 1 ? 'are' : 'is'} still being planned or built; the hunt may find ${unbuilt.length > 1 ? 'their' : 'its'} problems again.`)
      // whichever wave took them; a round begun before the total was noted says nothing
      const grown = sw.atRound === undefined ? sw.hunt.fix : Math.max(0, fixesHeld(sw) - sw.atRound)
      const rest = sw.hunt.fix - grown
      if (rest > 0) goAhead(`Round ${sw.round} found ${sw.hunt.fix} to fix and the waves have grown by ${grown} since it began: check in findings.md that the other ${rest} ${rest > 1 ? 'are' : 'is'} in a wave (lcw wave add).`)
      const charter = `${run.dir}/charter.md`
      if (!fs.existsSync(charter) || !fs.readFileSync(charter, 'utf8').trim()) goAhead('charter.md is empty, so the hunt and its waves have no agreed charter to work from: write it there.')
    }
    const latest = stage === 'Hunt' ? freshLatest(run.state, run.state.sweep.round + 1) : null
    // a round that starts while a wave is short of Ship reads code that wave's review may still change
    const short = stage === 'Hunt' ? openWaves(run.state).filter((x) => x.status === 'running' && x.stage !== 'Ship') : []
    const early = short.length ? `early round: ${short.length > 1 ? 'waves' : 'wave'} ${short.map((x) => `${x.n} (${x.stage})`).join(', ')} ${short.length > 1 ? 'are' : 'is'} short of Ship, so if this round finds nothing to fix the sweep does not end on it: one more round follows once every open wave holds in Ship` : null
    const taken = withYou(stage) && run.state.approved ? TAKEN_BACK : ''
    change(run, `stage: ${stage}${latest ? `; ${latest.note}` : ''}${early ? `; ${early}` : ''}${taken ? `; ${taken}` : ''}`, (s) => {
      if (withYou(stage)) delete s.approved
      if (stage === 'Hunt') {
        s.sweep.latest = latest?.dir ?? null
        s.sweep.early = short.map((x) => x.n)
        s.sweep.sorted = false
        delete s.sweep.during
        s.sweep.round++
        for (const x of s.sweep.waves) {
          if (x.status === 'queued') x.queuedAtRound = s.sweep.round
          x.beforeRound = s.sweep.round // a wave without this round's number was queued after the round began
        }
        s.sweep.atRound = fixesHeld(s.sweep)
        s.sweep.hunt = Object.fromEntries(HUNT_COUNTS.map((k) => [k, 0]))
      }
      // the brainstorm's checklist is settled once the intent is approved; left as it was, it shows a question still open
      if (s.stage === 'Brainstorm' && stage !== 'Brainstorm' && s.intent) {
        const now = s.intent.now ? [s.intent.now] : []
        s.intent = { ...s.intent, settled: [...(s.intent.settled ?? []), ...now], now: '', next: [], questionsOpen: 0 }
      }
      if (stage === 'Charter' && s.sweep) s.sweep.approvedAt = null // the charter is put to the person again before Hunt
      if (build) recordEntry(s, stage, lacks.length > 0)
      enterStage(s, stage)
    })
    out(`stage ${stage}`, ...(latest ? [latest.note] : []), ...(early ? [early] : []), ...(taken ? [taken] : []), ...stands,
      ...(build && stage === 'Ship' && notRight(run.state) ? [`The hook still holds this run, for ${holding(run.state)}: ${nextStep(run.state)}.`] : []))
    if (stage === 'Plan') tellPeers(run, 'plan')
  },

  set() {
    const run = need()
    if (!rest.length) fail('Usage: lcw set <key>=<value> ...')
    const taken = []
    const pairs = rest.map((a) => {
      const i = a.indexOf('=')
      if (i < 1) fail(`Not key=value: ${a}`)
      const key = a.slice(0, i)
      const top = key.split('.')[0]
      if (top === 'status' || top === 'stage') fail(`Cannot set ${key}; use lcw stage, lcw pause, lcw resume, lcw stop or lcw finish`)
      if (top === 'markPercent') fail('Cannot set markPercent; the usage mark moves only on the human\'s words, with lcw mark <percent>')
      if (PROTECTED.includes(top)) fail(`Cannot set ${key} here`)
      // a build's draft pull request, opened before the run is finished, is recorded as finish --pr records one
      const raw = a.slice(i + 1)
      if (key === 'hours') {
        if (raw && !(Number(raw) > 0 && Number.isFinite(Number(raw)))) fail(`hours= takes how long the run is expected to take, a number over 0, not "${raw}". Nothing was changed.`)
        return ['expectHours', raw ? Number(raw) : undefined]
      }
      let value = key === 'pr' && !isSweep(run.state) ? (raw && raw !== 'null' ? prOf(raw, run.state.repoRoot) : null) : parseValue(raw)
      const every = key === 'sweep.checks' ? checkNames(value).filter((x) => EVERY_CHECK.test(x)) : []
      if (every.length) {
        value = checkNames(checkNames(value).map((x) => (EVERY_CHECK.test(x) ? 'GitHub' : x)).join(';')).join('; ')
        taken.push(`"${every.join('", "')}" is taken as GitHub, which means every check the pull request has there, and is met where it has none: name the checks that have to run`)
      }
      else if (key === 'sweep.checks' && everyCheck(checkNames(value))) taken.push('GitHub is met where the pull request has no checks: name the checks that have to run')
      const single = key === 'sweep.checks' ? oneByOne(checkNames(value)) : []
      if (single.length) taken.push(`recorded as the name of one check each: "${single.join('", "')}". GitHub means every check the pull request has there`)
      if (top === 'sweep') checkSweepSetting(run.state, key, value)
      return [key, value]
    })
    // a wave keeps its own plan and milestone, and what it waits for while it has no agent
    const ofWave = (k) => ['plan', 'milestone', 'waits'].includes(k.split('.')[0])
    // a queued wave has no plan or milestone yet, but it can say why it has not started
    const onlyWaits = pairs.every(([k]) => !ofWave(k) || k === 'waits')
    const waits = pairs.find(([k]) => k === 'waits')
    // several waves often wait for one thing, such as a pull request that holds them all
    const several = () => (waits && onlyWaits && String(flags.wave ?? '').includes(',') ? [...new Set(flags.wave.split(',').map((n) => n.trim()))] : [flags.wave])
    const waves = pairs.some(([k]) => ofWave(k)) ? several().map((named) => waveOf(run.state, { queued: onlyWaits, named })).filter(Boolean) : []
    const [wave = null] = waves
    // a shipped wave held for its merge has nothing left to plan, but it still waits for something
    if (wave && !onlyWaits) mustRun(wave)
    if (waits) {
      if (!wave && isSweep(run.state)) fail('waits is a wave\'s own: it says why an open wave of a sweep has no agent at work, or why a queued one has not started. Nothing was changed.')
      waits[1] = String(waits[1] ?? '').replace(/\s+/g, ' ').trim()
    }
    const waiters = wave ? waves : [run.state] // a build waits for itself
    const fresh = waits?.[1] ? waiters.filter((x) => x.waits !== waits[1]) : []
    const had = run.state.pr
    // no ledger line: set is called often and would drown the ledger
    for (const [k, v] of pairs) if (k !== 'waits') setDotted(wave && ofWave(k) ? wave : run.state, k, v)
    // but this one says whether merging waits for checks, so the person can read when it was set
    for (const [k, v] of pairs) if (k === 'sweep.checks') appendLedger(run.paths, `${k}: ${v === '' ? 'taken away' : v}`)
    if (waits) for (const x of waiters) { if (waits[1]) x.waits = waits[1]; else delete x.waits }
    for (const x of fresh) x.waitsAt = now()
    save(run.paths, run.state)
    // but why a wave sat is set seldom, and is worth keeping once the wave has moved and the reason is gone; the same reason given again is not a new line
    for (const x of fresh) appendLedger(run.paths, `${wave ? `wave ${x.n} ` : ''}waits: ${waits[1]}`, wave ? x : null)
    out(`set ${pairs.map(([k]) => k).join(', ')}`, ...taken, ...(pairs.some(([k]) => k === 'sweep.prs') ? choiceRules(run.state) : []))
    if (!isSweep(run.state) && run.state.pr && !samePr(had, run.state.pr) && pairs.some(([k]) => k === 'pr')) {
      appendLedger(run.paths, `pull request recorded: ${prSaid(run.state.pr)}`)
      tellPeers(run, 'landed')
    }
    const health = pairs.find(([k]) => k === 'health')?.[1]
    if (health !== undefined) {
      // the words are for the person, who reads every wave's stage and tasks off the card already
      const cells = [...String(health)].length
      const faults = [cells > HEALTH_CELLS && `is ${cells} characters, and the card cuts it at about ${HEALTH_CELLS}`,
        /\bwaves? \d/i.test(String(health)) && 'names waves by number, which the card already shows with their stages and tasks'].filter(Boolean)
      if (faults.length) out(`health ${faults.join('; it ')}. Set it again as one or two short sentences that say what the card cannot: what the work is in the person's words, what is holding it up or what a review found, what goes live next, and what is coming their way.`)
    }
  },

  task() {
    listItem('task', 'tasks', ['todo', 'running', 'done', 'parked', 'dropped'], (id, title) => ({ id, title, status: 'todo', model: flags.model ?? null, effort: flags.effort ?? null }))
    if (rest[0] === 'add') offerRoom(need())
  },
  req() {
    listItem('req', 'requirements', ['todo', 'pass', 'failing', ...(isSweep(need().state) ? ['partial'] : [])], (id, name) => ({ id, name, status: 'todo' }))
    if (rest[0] === 'add') offerRoom(need())
  },

  ask() {
    const text = rest.join(' ')
    const usage = 'Usage: lcw ask "<question>" [--waiting N | --no-wait] [--wave N] [--a "<label>: <what it means>" --b "<label>: <what it means>" [--c ...] --recommend <a|b|c>]\n       lcw ask --keep <n>'
    if (flags.keep !== undefined) return keepAsk(text)
    if (!text) fail(usage)
    // nothing waits on the answer: the box puts it to the person, and no wave and no task is held for it
    const nowait = flags['no-wait'] === true
    if (nowait && Number(flags.waiting) > 0) fail('--no-wait says nothing waits on the answer, so it takes no --waiting. Nothing was changed.')
    const choice = [...QUESTION_KEYS, 'recommend'].some((k) => flags[k] !== undefined) ? { options: optionsOf(usage, 'lcw ask with options'), recommend: flags.recommend } : {}
    // with no run, the ask is the session's own
    if (!held) return ownAsk(text, nowait, choice)
    const run = held
    const wave = flags.wave === undefined ? ownWave(run.state) : waveOf(run.state)
    let n
    change(run, `${nowait ? 'ask, nothing waits' : 'ask'}: ${text}`, (s) => {
      // a number given is never given again, by the run or by this session after it, so the numbers the human sees mean one thing
      changeAsks([sessionId], (asks, last) => {
        n = Math.max(last, s.lastAsk ?? 0, ...s.asks.map((a) => a.n)) + 1
        return [...asks, { last: n }]
      })
      s.lastAsk = n
      s.asks.push({ n, text, at: now(), waiting: Number(flags.waiting) || 0, ...(wave ? { wave: wave.n } : {}), ...(nowait ? { nowait: true } : {}), ...choice })
      if (wave && !nowait) wave.waiting = true
    }, wave)
    out(nowait ? `ask ${n}: nothing waits on it` : `ask ${n}`)
  },

  answer() {
    const n = Number(rest[0])
    // --own is for LCW's box: a run's ask may have the same number
    const ask = !flags.own && held?.state.asks.find((a) => a.n === n)
    if (!ask) return ownAnswer(n)
    const run = held
    if (rest[1] === undefined) fail('Usage: lcw answer <n> "<answer>"')
    const wave = run.state.sweep?.waves.find((w) => w.n === ask.wave) ?? null
    // --pressed is LCW's box's own: an outside reader takes any other record for the builder's, not the person's words
    change(run, `answered${flags.pressed ? ' (pressed)' : ''}: Q: ${ask.text} A: ${rest.slice(1).join(' ')}`, (s) => {
      s.asks = s.asks.filter((a) => a.n !== n)
      if (ask.options) (s.answeredAsks ??= []).push({ text: ask.text, options: ask.options })
      if (wave) wave.waiting = s.asks.some((a) => a.wave === wave.n && !a.nowait)
    }, wave ?? undefined)
    out(`answered ${n}; ${run.state.asks.length} open`)
  },

  approval() {
    const run = need()
    const asks = isSweep(run.state) ? 'Charter' : 'Brainstorm'
    if (run.state.stage !== asks) fail(`approval is the ${asks}'s question; this run is in ${run.state.stage}`)
    if (flags.from !== undefined) return approvedElsewhere(run)
    const go = rest.map((g) => g.replace(/\s+/g, ' ').trim()).filter(Boolean)
    if (go.length > 3) fail('At most 3 Go labels, such as "Go (a)" "Go (b)"')
    if (go.some((g) => [...g].length > 20)) fail('A Go label is at most 20 characters, such as "Go (a)"; say what it builds with --meaning')
    const meaning = String(flags.meaning ?? '').replace(/\s+/g, ' ').trim()
    // of several Go labels the box draws one in pink: the one Claude recommends
    const several = go.length > 1
    const recommend = /^\d+$/.test(String(flags.recommend ?? '')) ? Number(flags.recommend) : 0
    if ((several || flags.recommend !== undefined) && (recommend < 1 || recommend > Math.max(1, go.length))) fail(`lcw approval ${several ? 'with several Go labels needs' : 'takes'} --recommend <${several ? `1-${go.length}` : '1'}>: the Go label you recommend, which the box draws in pink. Nothing was changed.`)
    const taken = run.state.approved ? TAKEN_BACK : ''
    change(run, `approval asked${go.length ? ': ' + go.join(' / ') : ''}${several ? `, recommending ${go[recommend - 1]}` : ''}${meaning ? ' (' + meaning + ')' : ''}`, (s) => {
      delete s.approved
      s.approval = { go, meaning, at: now(), ...(several ? { recommend } : {}) }
      if (s.sweep) s.sweep.approvedAt = s.approval.at
    })
    if (taken) appendLedger(run.paths, taken)
    out('approval: the box shows above the prompt until the person replies', ...(taken ? [taken] : []))
  },

  ledger() {
    const run = need()
    const text = rest.join(' ')
    if (!text) fail('Usage: lcw ledger "<text>"')
    appendLedger(run.paths, text, flags.wave === undefined ? ownWave(run.state) : waveOf(run.state, { shipped: true, queued: true }))
    out('ledger: written')
  },

  checkpoint() {
    const run = held || findRun({ sessionId, cwd })
    // one line: the ledger holds the step on one, and `status` shows it from there
    const step = rest.join(' ').replace(/\s+/g, ' ').trim()
    if (!run) return ownCheckpoint(step)
    const usage = 'Usage: lcw checkpoint "<next step>" | checkpoint --compact ["<next step>"] | checkpoint --keep "<why>" ["<next step>"]'
    const ctx = contextNow()
    const size = ctx ? `context ${tokensText(ctx.tokens)}` : 'context size unknown'
    const compact = (s) => {
      writeAtomic(run.paths.checkpoint, s)
      out(`${size}: checkpoint written; compaction happens when this turn ends, so end your turn now`)
    }
    if (flags.keep !== undefined) {
      if (flags.compact) fail(usage)
      // unquoted, the reason's first word would be read as the reason and the rest as the next step
      if (rest.length > 1) fail(`lcw checkpoint --keep takes the reason and the next step as two quoted words: --keep "<why>" "<next step>". Nothing was changed.`)
      if (step) appendLedger(run.paths, `checkpoint: ${step}`, ledgerWave(run.state))
      if (compactChoice(ctx) === 'compact') fail(`${size}${ctx ? ", too near the window's end to keep" : ', so it cannot be kept'}: run lcw checkpoint --compact${step ? ' (the next step is recorded)' : ''}.`)
      appendLedger(run.paths, `${size} kept: ${flags.keep}`, ledgerWave(run.state))
      return out(`${size} kept; carry on with the next step now, and end your turn only to wait for agents' reports`)
    }
    const next = step || (flags.compact ? nextStepOf(run) : null)
    if (!next) fail(usage)
    if (step) appendLedger(run.paths, `checkpoint: ${step}`, ledgerWave(run.state))
    if (flags.compact) return compact(next)
    const choice = compactChoice(ctx)
    if (choice === 'compact') return compact(next)
    if (choice === 'keep') return out(`${size}, under ${tokensText(KEEP_UNDER)}: nothing compacts. Carry on with the next step now, and end your turn only to wait for agents' reports.`)
    out(`${size}: yours to decide.`,
      '  lcw checkpoint --compact          compacts when this turn ends, then you are prompted to carry on from `lcw status`',
      '  lcw checkpoint --keep "<why>"     carries on with this context; end your turn only to wait for agents',
      `Every turn re-reads the whole context, so keeping it costs more on each one; a compaction keeps only what the records hold. Choose what serves the next step.`)
  },

  // A short question for the person, shown one at a time in LCW's box; their press is saved with no turn. A sweep's own.
  question() {
    const run = need()
    sweepOnly(run)
    const list = (run.state.questions ??= [])
    const [first, ...more] = rest
    if (!first) return out(...(list.length ? list.map(questionLine) : ['no questions']))
    if (first === 'add') {
      const [id] = more
      const usage = 'Usage: lcw question add <id> --text "<question>" [--why "<line>"] --a "<label>: <what it means>" --b "<label>: <what it means>" [--c ...] --recommend <a|b|c> [--fix <id>]'
      if (!id || !flags.text) fail(usage)
      const options = optionsOf(usage, 'lcw question add')
      if (list.some((q) => q.id === id)) fail(`Question ${id} exists. Nothing was changed.`)
      if (flags.fix && !hasParked(run.state, flags.fix)) goAhead(noParked(flags.fix, id))
      change(run, `question ${id} added: ${flags.text}`, (s) => { s.questions.push({ id, text: flags.text, why: flags.why ?? '', options, recommend: flags.recommend, status: 'open', pick: null, at: now(), ...(flags.fix ? { fix: flags.fix } : {}) }) })
      return out(`${id} added; LCW's box puts it to the person`)
    }
    const q = list.find((x) => x.id === first) || fail(`No question ${first}. Nothing was changed.`)
    const [verb, ...words] = more
    if (verb === 'pick') {
      const pick = words[0]
      if (![...q.options.map((o) => o.key), 'park'].includes(pick)) fail(`Usage: lcw question ${q.id} pick <${[...q.options.map((o) => o.key), 'park'].join('|')}>`)
      if (q.status !== 'open') return out(`${q.id} is ${q.status} already`)
      change(run, `question ${q.id} picked: ${pick}`, () => { Object.assign(q, { status: 'answered', pick, answeredAt: now(), ...(flags.pressed ? { pressed: true } : {}) }) })
      return out(`${q.id}: saved`)
    }
    if (verb === 'answer') {
      const text = words.join(' ')
      if (!text) fail(`Usage: lcw question ${q.id} answer "<their words>"`)
      change(run, `question ${q.id} answered: ${text}`, () => { Object.assign(q, { status: 'answered', pick: 'other', words: text, answeredAt: now() }) })
      return out(`${q.id}: answered`)
    }
    if (verb === 'used') {
      if (q.status !== 'answered') fail(`${q.id} is ${q.status}; only an answered question is used. Nothing was changed.`)
      // each question stands for one item the hunt parked: an answer other than park settles it
      const settled = Boolean(q.fix) && run.state.sweep.unparked?.includes(q.fix)
      const unknown = q.pick !== 'park' && Boolean(q.fix) && !settled && !hasParked(run.state, q.fix)
      if (unknown) goAhead(noParked(q.fix, q.id))
      const settles = q.pick !== 'park' && run.state.sweep.parked > 0 && !settled && !unknown
      change(run, `question ${q.id} used${settles ? `; parked down to ${run.state.sweep.parked - 1}` : ''}`, (s) => {
        q.status = 'used'
        if (!settles) return
        if (q.fix) unpark(s, q.fix)
        else s.sweep.parked--
      })
      return out(`${q.id}: used`)
    }
    fail(`Usage: lcw question [add ... | <id> pick <option> | <id> answer "<words>" | <id> used]`)
  },

  // The mark belongs to the session it is said in, run or no run; a run uses the mark of the session that drives it.
  // "80" or "80%" is a share of the week (of the weekly cap on pay-per-token billing); "5500usd", "$5500" and "5,500 USD" are dollars.
  mark() {
    const text = rest.join(' ')
    const money = parseMoney(text)
    const share = /^(\d+(?:\.\d+)?)\s*%?$/.exec(text.trim())
    const pct = share ? Number(share[1]) : NaN
    const given = money?.marked ? { usd: money.usd } : { percent: pct }
    if (!money?.marked && !(pct >= 1 && pct <= 100)) fail('Usage: lcw mark <1-100 | 80% | 5500usd>')
    const run = held
    if (!run && !sessionId) fail('lcw mark needs a session: add --session <id>.')
    if (given.usd !== undefined) {
      if (!sessionId) fail('lcw mark needs a session: add --session <id>.')
      const billing = billingOf(run?.state.driver ?? sessionId)
      if (billing !== 'subscription' && billing !== 'payg') fail('This session\'s billing isn\'t known yet, so the mark is still a share of the week.\nSay a percentage, such as “run up to 80%”, or set a dollar mark after the first reply.')
      if (billing === 'subscription') fail('This account is on a subscription, so the mark is a share of the week.\nSay a percentage, such as “run up to 80%”.')
      setSessionMark(sessionId, { usd: given.usd })
    } else if (sessionId) setSessionMark(sessionId, pct)
    const at = now()
    const view = readMoney({ sessionId: run?.state.driver ?? sessionId, now: at })
    const quota = readSessionQuota(run?.state.driver ?? sessionId, at, given.usd !== undefined ? DEFAULT_MARK : pct)
    const usage = quota ? quotaUsage(quota, at) : readUsage()
    const mark = given.usd !== undefined ? dollars(given.usd) : `${pct}%`
    const confirm = given.usd !== undefined || view ? markWord(capNow(), given) : null
    if (!run && quota) return out(`mark ${pct}%`, quotaLine(quota), quota.hold ? 'new work held' : 'ok')
    if (!run) return out(...(confirm ? [confirm, ...(view && atMark(null, null, at, view) ? ['at the mark'] : [])] : [`mark ${pct}%`, weekLine(usage), atMark(pct, usage, at) ? 'at the mark' : 'ok']))
    change(run, `mark set to ${mark}`, (s) => { s.markPercent = given.usd !== undefined ? DEFAULT_MARK : pct })
    if (quota) {
      const on = applyGate(run.paths, run.state, null, at)
      return out(`mark ${pct}%`, quotaLine(quota), on ? 'new work held' : 'ok')
    }
    const on = applyGate(run.paths, run.state, usage, at, view, 'mark')
    if (confirm) return out(confirm, ...(on ? ['at the mark'] : []))
    out(`mark ${pct}%`, weekLine(usage), on ? 'at the mark' : 'ok')
  },

  cap() {
    const cap = parseMoney(rest.join(' '))
    if (!cap) fail('Usage: lcw cap <usd>')
    writeCap(cap.usd, now())
    const line = `Weekly cap ${dollars(cap.usd)}.`
    if (!sessionId || billingOf(sessionId) === 'subscription') return out(line)
    const session = readJson(sessionFile(home(), sessionId))
    if (session?.markUsd != null) return out(`${line} This session's mark stays ${dollars(session.markUsd)}.`)
    const share = session?.markPercent ?? DEFAULT_MARK
    out(`${line} This session's mark is now ${dollars(markUsdOf(session, cap.usd))} (${share}%).`)
  },

  // The command belongs to the machine, as the cap does: no run or session needed. Only this command ever runs it.
  async 'spend-command'() {
    const line = rest.join(' ').trim()
    const at = now()
    if (line === 'off') {
      const had = readSetting(home())
      clearSetting(home())
      const week = dollars(machineSpend(spendRecords(at), at).week)
      return out(had ? `Spend command off. LCW counts the spend itself again: ${week} in the last 7 days.` : `No spend command was set. LCW counts the spend itself: ${week} in the last 7 days.`)
    }
    const setting = readSetting(home())
    if (!line) {
      if (!setting) return out('No spend command set.')
      const r = readingOf(setting, readReading(home()))
      const parts = [`Spend command: ${setting.command}.`, r ? `Last reading: ${dollars(r.usd)}, ${ageText(at - r.at)} ago.` : 'No reading yet.']
      if (r && r.fails >= SPEND_COMMAND_FAILS) parts.push(`Failing since ${r.failingSince == null ? 'a while' : sinceText(r.failingSince, at)}${r.lastError ? `, it ${r.lastError}` : ''}.`)
      return out(parts.join(' '))
    }
    const result = await runCommand(line)
    if (!result.ok) {
      const clause = result.error + (/^printed ".*"$/s.test(result.error) ? ', not a dollar figure' : '')
      fail(`Not set: the command ${clause}. ${setting ? 'Your spend command stays as it was.' : 'LCW keeps its own count.'}`)
    }
    writeSetting(home(), line, at)
    recordResult(home(), line, result, at)
    claimWindow(home(), at)
    out(`Spend command set. It says ${dollars(result.usd)} for the last 7 days; LCW now takes the figure from it.`)
  },

  async 'quota-command'() {
    if (rest.length === 1 && rest[0] === 'off') {
      const result = await disableQuota(home())
      if (!result.ok) fail(`Not disabled: ${result.code}.`)
      return out('External quota command off. Default session selection restored.')
    }
    if (!rest.length) {
      const state = readQuotaState(home())
      if (!state || quotaOff(state) || !(state.endpoint || state.command)) return out('No external quota command set.')
      const view = evaluateQuota({ sourceId: QUOTA_SOURCE_ID, endpoint: state.endpoint }, state, now(), sessionMark(sessionId))
      const label = `External quota for ${state.endpoint ?? 'an unset endpoint'}`
      return out(view.status === 'ok'
        ? `${label}: ${view.percentUsed}% used; resets ${stampOf(view.resetsAt)}${view.blocked ? '; provider blocked' : ''}.`
        : `${label}: ${view.status} (${view.code}); new work held.`)
    }
    if (rest.length < 2 || rest[0] === 'off') fail('Usage: lcw quota-command <endpoint> <command line>, quota-command, or quota-command off.')
    const result = await configureQuota(home(), rest[0], rest.slice(1).join(' '), { now })
    if (!result.ok) fail(`Not set: ${result.code}. The prior quota setting stays as it was.`)
    out(`External quota command set: ${result.result.weekly.percentUsed}% used${result.result.blocked ? '; provider blocked' : ''}.`)
  },

  bypasses() {
    out(printBypasses(everyBypass()))
  },

  usage() {
    const run = findRun({ sessionId, cwd })
    const at = now()
    const usage = readUsage()
    const driver = run?.state.driver ?? sessionId
    const mark = run ? driverMark(run.state) : sessionMark(driver)
    const quota = readSessionQuota(driver, at, mark)
    if (quota) {
      const on = run ? applyGate(run.paths, run.state, null, at) : quota.hold
      return out(quotaLine(quota), `resets: ${stampOf(quota.resetsAt ?? 'unknown')}`, `mark: ${mark}%`, on ? 'new work held' : 'ok')
    }
    const view = driver ? readMoney({ sessionId: driver, now: at }) : machineMoney(at)
    if (view) {
      const reached = run ? applyGate(run.paths, run.state, usage, at, view) : atMark(null, null, at, view)
      const cmd = view.command
      const cap = `of a ${dollars(view.capUsd)} cap${view.capAssumed ? ' (assumed)' : ''}`
      const todayLine = `today: ${dollars(view.todayUsd)} by ${hhmmOf(at)}, a rate of ${dollars(view.ratePerDay)} a day`
      const markLine = `mark: ${moneyMark(view)} · ${reached ? 'at the mark' : 'ok'}`
      if (cmd?.failing) {
        const total = Math.round(view.spentUsd)
        const reading = Math.round(cmd.readingUsd)
        // the reading's oldest days drop out of the 7 days as it ages, so less of it counts than it said
        const left = total < reading ? `${dollars(total)} of the ${dollars(reading)}` : dollars(reading)
        return out(
          `last 7 days: ${dollars(total)} spent (${left} from your spend command ${ageText(at - cmd.at)} ago, its oldest days dropping out) ${cap}`,
          `spend command: failing${cmd.failingSince ? ` since ${sinceText(cmd.failingSince, at)}` : ''}${cmd.lastError ? `, it ${cmd.lastError}` : ''}`,
          markLine)
      }
      if (cmd) {
        return out(
          `last 7 days: ${dollars(view.spentUsd)} spent (from your spend command, ${ageText(at - cmd.at)} ago) ${cap}`,
          `rolling 7d: ${dollars(view.pace.usd)} ${view.pace.short ? 'short' : 'spare'}`,
          markLine)
      }
      return out(
        `last 7 days: ${dollars(view.spentUsd)} spent on this machine (estimate) ${cap}`,
        `${todayLine} · rolling 7d ${dollars(view.pace.usd)} ${view.pace.short ? 'short' : 'spare'}`,
        markLine)
    }
    const w = usage?.sevenDay
    const lines = [weekLine(usage), `resets: ${stampOf(w?.resetsAt ?? 'unknown')}`]
    if (run) {
      const on = applyGate(run.paths, run.state, usage, at)
      lines.push(`mark: ${driverMark(run.state)}%`)
      // An expired gate stays for the mod to wake the session, but the new week may be at the mark already.
      if (gateExpired(readJson(run.paths.gate), at)) lines.push(atMark(driverMark(run.state), usage, at) ? 'at the mark' : 'the limit has reset')
      else lines.push(on ? 'at the mark' : 'ok')
    } else if (sessionId) {
      const mark = sessionMark(sessionId)
      lines.push(`mark: ${mark}%`, atMark(mark, usage, at) ? 'at the mark' : 'ok')
    }
    out(...lines)
  },

  pause() {
    const run = need()
    const why = rest[0] || 'human'
    if (why !== 'human' && why !== 'mark') fail('Usage: lcw pause [human|mark]')
    change(run, `paused (${why})`, (s) => { s.status = 'paused'; s.pausedReason = why; s.pausedAt = new Date(now()).toISOString() })
    // that file is about the person's pause: following it after a pause at the mark would end the resume at the reset
    out(`paused (${why})`, ...(why === 'human' ? [readLine(['when/stopped.md'])] : []))
  },

  resume() {
    const run = need()
    const quota = readSessionQuota(run.state.driver ?? sessionId, now(), driverMark(run.state))
    const ownQuota = readSessionQuota(sessionId, now(), sessionMark(sessionId))
    const heldQuota = quota?.hold ? quota : ownQuota?.hold ? ownQuota : null
    if (heldQuota) {
      applyGate(run.paths, run.state, null, now())
      fail(`${quotaLine(heldQuota)}. The run stays paused.`)
    }
    if (applyGate(run.paths, run.state, readUsage(), now(), readMoney({ sessionId: run.state.driver, now: now(), state: run.state }), 'resume')) fail('Usage control is unavailable or holds new work; the run stays paused.')
    change(run, 'resumed', (s) => { s.status = withYou(s.stage) ? 'with-you' : 'running'; s.pausedReason = null; s.pausedAt = null })
    out('resumed')
  },

  stop() {
    const run = need()
    if (flags.pr && !isSweep(run.state)) fail('stop --pr is for a sweep that opened its pull request; a build records it with lcw finish --pr. Nothing was changed.')
    const dropped = isSweep(run.state) ? endHunts(run.state) : null
    change(run, `stopped${flags.pr ? `, pull request ${flags.pr}` : ''}${dropped ? `; ${dropped}` : ''}`, (s) => {
      s.status = 'stopped'
      if (s.sweep) s.sweep.latest = null
      if (flags.pr) s.pr = prOf(flags.pr, s.repoRoot)
    })
    // that pull request is opened before the stop, and a stopped run takes no record of it
    const owed = run.state.sweep?.prs === 'end' && !flags.pr
      ? [`If a wave landed, ${TEXT}sweep/end.md says what is still owed for it ("When the person stops"). lcw stop --pr can no longer record the pull request, so give the person its address.`]
      : []
    out('stopped', ...(dropped ? [dropped] : []), ...owed, readLine(['when/stopped.md']))
    if (flags.pr) tellPeers(run, 'landed')
  },

  finish() {
    const run = need()
    const unreviewed = isSweep(run.state) ? unreviewedOpen(run.state) : []
    if (unreviewed.length) {
      const each = unreviewed.map((w) => `wave ${w.n} holds work whose Review has not passed (it is in ${w.stage}${unsettled(w).length ? `: ${unsettled(w).join(', ')}` : ''})`)
      const ways = unreviewed.map((w) => `take wave ${w.n} through its Review and land it (${nextStep(run.state, w)}), or take its work out (drop its fixes, git revert their commits in its worktree) and close it with \`lcw wave shipped --wave ${w.n}\``)
      block(`The run cannot finish: ${each.join('; ')}. A finished run is held by nothing. Nothing was changed.`, run.state,
        { next: `Next: ${ways.join('; ')}; or, where the person ends the sweep early, \`lcw stop\`.` })
    }
    const lacks = isSweep(run.state) ? [] : finishLacks(run.state)
    if (lacks.length) {
      const close = run.state.stage === 'Ship' && !unsettled(run.state).length
      block(`The run cannot finish: ${lacks.join('; ')}. Nothing was changed.`, run.state,
        close ? { next: 'Next: close each open task with `lcw task <id> done|dropped`, then `lcw finish`.' } : {})
    }
    const written = readJson(`${run.dir}/totals.json`)
    const share = readSessionQuota(run.state.driver, now(), driverMark(run.state)) ? null : weekShare(run.state, readUsage()?.sevenDay)
    const spent = readMoney({ sessionId: run.state.driver ?? sessionId, now: now(), state: run.state })?.runUsd
    const dropped = isSweep(run.state) ? endHunts(run.state) : null
    const had = run.state.pr
    change(run, `finished${dropped ? `; ${dropped}` : ''}`, (s) => {
      if (s.sweep) s.sweep.latest = null
      if (written) s.totals = { ...s.totals, agents: written.agents, tokens: written.tokens }
      if (share !== null) s.totals.sharePercent = share
      if (Number.isFinite(spent)) s.totals.usd = spent
      s.stage = 'Ship'
      s.status = 'finished'
      s.health = ''
      s.pausedReason = null
      s.finishedAt = now()
      if (flags.pr) s.pr = prOf(flags.pr, s.repoRoot)
      else if (flags.branch) s.pr = { branch: flags.branch }
    })
    out(`finished ${run.state.id}`, ...(dropped ? [dropped] : []), ...(isSweep(run.state) ? leftOpen(run.state) : []))
    if ((flags.pr || flags.branch) && !samePr(had, run.state.pr)) tellPeers(run, 'landed')
  },

  worktree() {
    const run = need()
    const s = run.state
    const branch = `lcw/${s.name}`
    // a sweep's session stays in the main checkout and each wave gets its own worktree, so the sweep has only its branch
    if (isSweep(s)) {
      const trees = treesFor(s)
      if (s.branch) {
        if (trees !== treesDir(s)) change(run, `worktrees go in ${trees}`, (st) => keepTrees(st, trees))
        return out(s.branch)
      }
      const caughtUp = catchUp(s.repoRoot)
      try { git(s.repoRoot, 'branch', branch) } catch (e) { fail(worktreeRefused(s.repoRoot, e)) }
      const base = git(s.repoRoot, 'rev-parse', `refs/heads/${branch}`)
      let into = null
      try { into = git(s.repoRoot, 'symbolic-ref', '-q', '--short', 'HEAD') } catch {}
      change(run, `branch ${branch} from ${base}${into ? ` on ${into}, where its work lands` : ''}`, (st) => { st.branch = branch; st.base = base; if (into) st.sweep.into = into; keepTrees(st, trees) })
      return out(branch, ...(caughtUp ? [`note: ${caughtUp}`] : []))
    }
    if (s.worktree && flags.in !== undefined) fail(`This run's worktree is already at ${s.worktree}, and --in names only where a new one goes. Nothing was changed.`)
    if (s.worktree) return out(s.worktree)
    const trees = treesFor(s)
    const caughtUp = catchUp(s.repoRoot)
    let real
    try { real = addWorktree(run, `${trees}/${s.name}`, branch) } catch (e) { fail(worktreeRefused(s.repoRoot, e, `${trees}/${s.name}`)) }
    const base = git(real, 'rev-parse', 'HEAD') // the commit the run branched from: reviewers read the change from it
    change(run, `worktree ${real} on ${branch} from ${base}`, (st) => { st.worktree = real; st.branch = branch; st.base = base; keepTrees(st, trees) })
    out(real, ...(caughtUp ? [`note: ${caughtUp}`] : []))
  },

  // Pictures for the pull request, put where GitHub can show them without adding them to the change:
  // one commit that holds only these files, pushed to a ref outside every branch. Prints a URL for each.
  // It goes out from the worktree of the run, or of the wave: a pre-push hook judges the files of the tree it runs in.
  // With no run, the pictures are for a small change's pull request, and go out from the folder lcw runs in.
  pictures() {
    const mine = held || findRun({ sessionId, cwd })
    // a run elsewhere is not this change's: its repository may be public and this one private
    const elsewhere = mine && inOtherRepo(mine.state.repoRoot)
    const run = flags.wave !== undefined ? need() : elsewhere ? null : mine
    if (!rest.length) fail('Usage: lcw pictures <file>... [--remote <name>] [--wave <n>]')
    if (!run) {
      const { urls } = pushPictures(topLevel(), topLevel(), currentBranch())
      return out(...urls, ...(elsewhere ? [`note: pushed to the repository you are in, not to that of the run ${mine.state.name}`] : []))
    }
    const s = run.state
    const root = s.repoRoot
    // the pictures of one pull request for the whole sweep: its work is what has landed, in the last wave to ship
    const whole = isSweep(s) && flags.wave === undefined && (atEnd(s) || !openWaves(s).length)
    const wave = flags.wave !== undefined ? waveOf(s, { shipped: true }) : whole ? null : ledgerWave(s)
    // the wave that landed last holds the most, whatever its number
    const last = (w) => w.n === s.sweep.lastLanded
    const landed = () => s.sweep.waves.filter((w) => w.status === 'shipped').reverse().sort((a, b) => last(b) - last(a)).map((w) => w.worktree)
    const own = whole ? landed() : [wave ? wave.worktree : s.worktree]
    const from = own.find((wt) => wt && fs.existsSync(wt)) ?? root
    mayPushPictures(run, wave)
    const { names, urls } = pushPictures(root, from, s.name)
    appendLedger(run.paths, `pictures pushed for the pull request: ${names.join(', ')}`, wave)
    const unnamed = isSweep(s) && !wave && !whole
    out(...urls, ...(unnamed ? ["note: pushed from the main checkout, which holds no wave's work; for a wave's pull request, pass --wave <n>"] : []))
  },

  runs() {
    const list = listRuns(runsDir(home(), repoKey(mainCheckout(cwd))))
    out(...(list.length ? list.map((r) => `${r.state.id}  ${r.state.title}  ${r.state.stage}  ${r.state.status}  ${r.dir}`) : ['no runs']))
  },

  where() {
    if (!flags.json) return out(need().dir)
    const main = mainCheckout(cwd)
    out(JSON.stringify({ main, key: repoKey(main), run: findRun({ sessionId, cwd })?.dir ?? null }))
  },

  async whip() {
    const { whip } = await import('./lib/whip.mjs')
    const [name, ...words] = rest
    const reads = (['nudge', 'settle', 'odd', 'cause', 'call'].includes(name) || (name === 'notes' && words[0] === 'strike')) && !process.stdin.isTTY
    const { code, out: said } = whip(name, { sessionId, args: words, input: reads ? fs.readFileSync(0, 'utf8') : '', now: now() })
    if (code) fail(said)
    if (said) out(said)
  },

  async tidy() {
    const { heavy, size, tidyPlan, tidyRun } = await import('./lib/tidy.mjs')
    const keys = flags.all ? fs.readdirSync(`${home()}/repos`) : [repoKey(mainCheckout(cwd))]
    const plan = keys.flatMap(tidyPlan).filter((r) => r.files.length && (!rest[0] || r.id === rest[0])).sort((a, b) => b.bytes - a.bytes)
    const check = flags.check // read before the early return, or it is said to be ignored
    if (!plan.length) return out('nothing to tidy: every large file of the finished runs here is named in a record')
    const sum = (runs) => size(runs.reduce((n, r) => n + r.bytes, 0))
    if (check) {
      return out(`${sum(plan)} would go from ${plan.length} finished run${plan.length > 1 ? 's' : ''}. Nothing was changed.`,
        ...plan.flatMap((r) => [`${r.id}: ${size(r.bytes)} of ${size(r.total)}, ${r.files.length} files`, ...heavy(r, rest[0] ? Infinity : 3).map((l) => `  ${l}`)]))
    }
    const done = plan.map((r) => ({ ...r, ...tidyRun(r) }))
    out(`${sum(done)} removed from ${done.length} finished run${done.length > 1 ? 's' : ''}; each one's ledger says so and its tidied.txt lists the files`)
  },

  // Resume on the unfinished-run box: this session takes the run over and carries on from its next step.
  take() {
    const run = need()
    bindSession(sessionId, run.dir)
    if (run.from !== sessionId) unbindSession(run.from, run.dir) // the session that drove it no longer does, even if it comes back
    change(run, 'taken over by this session (Resume)', () => {})
    applyGate(run.paths, run.state, readUsage(), now(), readMoney({ sessionId, now: now(), state: run.state }))
    out(`took over ${run.state.id}`)
    commands.status()
    const open = openWaves(run.state)
    if (open.length) out(...open.map((x) => `worktree of wave ${x.n}: ${x.worktree ?? 'none'}`))
    else out(`worktree: ${run.state.worktree ?? 'none yet'}`)
  },

  // Abandon on the unfinished-run box: stopped for good; its worktree goes only when nothing in it would be lost.
  abandon() {
    const run = need()
    const s = run.state
    const latest = isSweep(s) ? endHunts(s) : null
    change(run, 'abandoned', (st) => { st.status = 'stopped'; if (st.sweep) st.sweep.latest = null })
    const wts = worktreesOf(s)
    const lines = [`abandoned ${s.id}: stopped for good`]
    if (!wts.length && !latest) lines.push('no worktree to remove')
    for (const wt of wts) {
      lines.push(dropWorktree(s, wt))
      fs.rmSync(placeFile(home(), wt), { force: true })
    }
    if (latest) lines.push(latest)
    if (s.branch) lines.push(`${branchesOf(s).length > 1 ? 'branches' : 'branch'} kept: ${branchesOf(s).join(', ')}`)
    appendLedger(run.paths, lines.slice(1).join('; '), ledgerWave(run.state))
    out(...lines)
  },

  awake() {
    if (flags.check) {
      const run = findRun({ sessionId, cwd })
      const hold = run ? keptHold(run.dir) : null
      const can = canHold()
      return out(JSON.stringify({ canHold: can, heldByOther: can && heldByOther(hold?.pid ?? null), kept: !!hold }))
    }
    const run = need()
    withLock(run.dir, () => {
      const s = loadState(run.paths)
      if (s.status !== 'running') fail(`Run ${s.id} is ${s.status}, not running; nothing was kept awake.`)
      if (!canHold()) fail(inWsl(process.env) ? 'LCW cannot keep this computer awake from WSL: it can hold only the Linux side, and Windows would still sleep.' : 'LCW cannot keep this computer awake: it needs caffeinate on macOS, or systemd-inhibit on Linux.')
      if (keptHold(run.dir)) return out('already kept awake')
      const pid = Number(sessionId ? readJson(sessionFile(home(), sessionId))?.claudePid : NaN)
      if (!claudeAlive(pid)) fail('This session has no Claude Code process on record (claudePid in its session file), so a hold could not end with it. Nothing was kept awake.')
      if (!startHold(run.dir, pid, `LCW run ${s.name}`, now())) fail('The hold did not start. Nothing was kept awake.')
      appendLedger(run.paths, 'kept awake until the run pauses, finishes or stops, or Claude Code exits', ledgerWave(run.state))
      out('kept awake')
    })
  },

  // A repeat gives the same counts, so park and drop move the sweep's totals by what changed since the last call.
  hunt() {
    const run = need()
    sweepOnly(run)
    // a round's counts may come in after a wave has started and moved the sweep on
    if (!run.state.sweep.round) fail(`lcw hunt records a hunt round, and this sweep has not hunted yet: lcw stage Hunt starts its first. Nothing was changed.`)
    const given = HUNT_COUNTS.filter((k) => flags[k] !== undefined).map((k) => [k, wholeNumber(flags[k], `--${k}`)])
    if (!given.length) fail(`Usage: lcw hunt ${HUNT_COUNTS.map((k) => `[--${k} N]`).join(' ')}`)
    const sorted = given.some(([k]) => ['fix', 'park', 'drop'].includes(k))
    const apply = (s) => {
      const w = s.sweep
      for (const [k, n] of given) {
        if (k === 'park') w.parked = Math.max(0, w.parked + n - w.hunt.park)
        if (k === 'drop') w.dropped = Math.max(0, w.dropped + n - w.hunt.drop)
        w.hunt[k] = n
      }
      if (sorted) w.sorted = true
    }
    const line = given.map(([k, n]) => `${k} ${n}`).join(', ')
    // progress is reported often and would drown the ledger; the sorting is noted
    if (sorted) change(run, `hunt, round ${run.state.sweep.round}: ${line}`, apply)
    else { apply(run.state); save(run.paths, run.state) }
    out(`hunt: ${line}`)
  },

  wave() {
    const run = need()
    const w = sweepOnly(run)
    const s = run.state
    let [sub, ...words] = rest
    if (showsWave(rest)) {
      const named = /^\d+$/.test(sub ?? '') ? sub : flags.wave
      if (named !== undefined) return showWave(run, waveOf(s, { shipped: true, queued: true, named }))
      return out(...(w.waves.length ? ['waves:', ...w.waves.map((x) => `  ${waveLine(x)}`)] : ['no waves']))
    }
    // acting on another wave than the one meant cannot be taken back
    if (['start', 'take', 'shipped', 'step'].includes(sub)) {
      words = bareWave(words, `lcw wave ${sub}${sub === 'step' ? ' <step>' : ''} --wave <n>`)
      rest = [sub, ...words]
    }
    // the first number after these says something else, so a second could be either
    if (['round', 'defer'].includes(sub) && words.filter(isNumber).length > 1) unsureWave(`lcw wave ${sub} <${sub === 'round' ? 'r' : 'k'}> --wave <n>`)
    if (flags.at !== undefined && !(sub === 'step' && words.join(' ') === 'final checks')) fail('--at goes with lcw wave step "final checks": the commit the checks ran on. Nothing was changed.')
    if (flags.passed !== undefined && !(sub === 'step' && words.join(' ') === 'merging')) fail('--passed goes with lcw wave step merging: the checks that passed on this machine. Nothing was changed.')
    if ((flags.to !== undefined || flags.by !== undefined) && sub !== 'also') fail('--to and --by go with lcw wave also. Nothing was changed.')
    if (sub === 'also') {
      const usage = 'Usage: lcw wave also <folder of the other repository> <branch> [--to <branch it is pushed to>] --by <agent id of who reviewed it> --wave <n>'
      const [folder, branch] = words
      if (words.length !== 2) fail(`${usage}. Nothing was changed.`)
      const wave = waveOf(s, { shipped: true }) || fail('No wave is open: pass --wave <n>. Nothing was changed.')
      const root = path.resolve(cwd, folder)
      const repo = commonDir(root) || fail(`${root} is in no git repository. Nothing was changed.`)
      if (repo === commonDir(s.repoRoot)) fail(`${root} is the run's own repository, where a wave's work goes on its own branch. ${usage}. Nothing was changed.`)
      if (!branchExists(root, branch)) fail(`${root} has no branch ${branch}. Nothing was changed.`)
      const commit = git(root, 'rev-parse', `refs/heads/${branch}^{commit}`)
      // the author's date, which a rebase of what was read keeps
      const written = Number(git(root, 'log', '-1', '--format=%at', commit)) * 1000
      const to = (flags.to ?? branch).replace(/^refs\/heads\//, '')
      if (!to) fail(`--to takes the name of the branch it is pushed to. Nothing was changed.`)
      const who = flags.by === undefined ? { why: 'no reviewer is named, with --by <agent id of who reviewed it>' } : reviewerOf(s, flags.by, { sessionId, since: Math.max(wave.firstReviewAt ?? 0, written), ...(written > (wave.firstReviewAt ?? 0) ? { what: `${branch} was last committed to` } : {}) })
      if (!who.ok) fail(`${branch} is recorded once it has been reviewed: ${who.why}. Nothing was changed.`)
      const note = `wave ${wave.n} also has ${branch} of ${root} at ${commit}, to go to ${to} on origin; reviewed by ${flags.by}${who.unchecked ? ', reviewer not checked' : ''}`
      change(run, note, () => {
        wave.also = [...(wave.also ?? []).filter((x) => x.repo !== repo || x.branch !== branch), { repo, branch, commit, to }]
      }, wave)
      return out(note, `Once wave ${wave.n} is at its merging step or shipped: git -C ${shellWord(root)} push origin ${shellWord(`${branch}:${to}`)}`)
    }
    if (sub === 'add') {
      if (!words.length) fail('Usage: lcw wave add <fixes> [<fixes> ...]')
      if (!words.every((x) => /^\d+$/.test(x))) fail(`lcw wave add takes how many fixes each wave holds, not "${words.join(' ')}": "lcw wave add 2" queues one wave of 2, "lcw wave add 1 1" two waves of 1. A fix is named once its wave has started: lcw req add <id> "<name>". Nothing was changed.`)
      const sizes = words.map((x) => wholeNumber(x, 'A wave'))
      if (sizes.includes(0)) fail('A wave holds at least one fix. Nothing was changed.')
      const queued = w.waves.filter((x) => x.status === 'queued')
      const first = nextWave(w)
      // the number of the wave it would make, given where its size goes, is a wave number, not a count of fixes
      const numbered = sizes.length === 1 && first >= 10 && sizes[0] === first
      if (numbered) sizes[0] = 1
      change(run, `waves queued: ${sizes.map((f, i) => `${first + i} (${f} fixes)`).join(', ')}`, (st) => {
        sizes.forEach((fixes, i) => st.sweep.waves.push({ n: first + i, fixes, status: 'queued', branch: null, pr: null, merged: false, dropped: 0 }))
      })
      const note = numbered ? [`lcw wave add takes how many fixes each wave holds, not its number, so wave ${first} is queued with 1 fix; its count grows with the fixes recorded in it (lcw req add).`] : []
      // after a compaction the same waves may be queued twice, so what was there already is said
      if (queued.length) note.push(`queued before ${sizes.length > 1 ? 'them' : 'it'}: ${queued.map((x) => `wave ${x.n} (${x.fixes} fixes)`).join(', ')}. ${independent(s) ? 'lcw wave start --wave <n> starts any of them' : 'They start in order'}; lcw wave size 0 --wave <n> takes one queued by mistake off.`)
      out(`queued waves ${first}${sizes.length > 1 ? `-${first + sizes.length - 1}` : ''}`, ...note)
      return offerRoom(run)
    }
    if (sub === 'size') {
      if (flags.wave === undefined || words.length !== 1) fail('Usage: lcw wave size <fixes> --wave <n>, for a queued wave; 0 takes it off the queue. Nothing was changed.')
      const wave = waveOf(s, { queued: true, shipped: true })
      if (wave.status !== 'queued') fail(`Wave ${wave.n} has started, so its fixes are its requirements: lcw req add adds one and lcw wave defer moves some to a later wave. Nothing was changed.`)
      const k = wholeNumber(words[0], 'lcw wave size')
      const note = k ? `wave ${wave.n}: ${k} fixes, was ${wave.fixes}` : `wave ${wave.n} taken off the queue`
      change(run, note, (st) => {
        // fixes taken out of a wave the round found there are no growth lost
        if (st.sweep.atRound !== undefined && wave.beforeRound === st.sweep.round) st.sweep.atRound -= Math.max(0, wave.fixes - k)
        if (k) wave.fixes = k
        else st.sweep.waves = st.sweep.waves.filter((x) => x.n !== wave.n)
      })
      return out(note)
    }
    if (sub === 'start') {
      if (!s.branch) fail('The sweep has no branch yet: run lcw worktree first. Nothing was changed.')
      const open = openWaves(s)
      const newest = open.at(-1)
      const front = w.waves.find((x) => x.status === 'queued') || fail('No wave is queued: queue one with lcw wave add. Nothing was changed.')
      const next = flags.wave === undefined ? front : waveOf(s, { queued: true, shipped: true })
      if (next.status !== 'queued') fail(`Wave ${next.n} has started already. Nothing was changed.`)
      if (next !== front && !independent(s)) fail(`Wave ${front.n} is queued before wave ${next.n}, and in a stacked sweep each wave is cut from the one before it, so they start in order. To start wave ${next.n} first: ${w.waves.filter((x) => x.status === 'queued' && x.n < next.n).map((x) => `lcw wave size 0 --wave ${x.n}`).join(', ')}, lcw wave start, then lcw wave add <their fixes, as counts>, which queues them again under new numbers. Nothing was changed.`)
      const trees = treesFor(s)
      followDefault(s)
      const after = independent(s) ? s.branch : newest?.branch ?? s.branch
      const beside = independent(s) ? [] : unbuiltTail(open)
      if (beside.length && !beside[0].base) fail(`Wave ${beside[0].n} is in ${beside[0].stage} and has no recorded start, so no wave can be cut beside it; the next wave starts once it is built and in Review. Nothing was changed.`)
      const from = cutFrom(s, open)
      const branch = `${s.branch}-wave-${next.n}`
      const wanted = `${trees}/${s.name}-wave-${next.n}`
      let worktree
      try { worktree = addWorktree(run, wanted, branch, from) } catch (e) { fail(`git could not make the worktree ${wanted} on ${branch} from ${from}: ${firstLine(e)}. Nothing was changed.${ELSEWHERE}`) }
      const base = git(s.repoRoot, 'rev-parse', `refs/heads/${branch}`)
      const dir = waveDir(run.dir, next.n)
      fs.mkdirSync(dir, { recursive: true })
      for (const f of ['plan.md', 'ledger.md']) if (!fs.existsSync(`${dir}/${f}`)) fs.writeFileSync(`${dir}/${f}`, '')
      const besideNames = `wave${beside.length > 1 ? 's' : ''} ${beside.map((x) => x.n).join(', ')}`
      const cut = from === beside[0]?.base ? `cut from where wave ${beside[0].n} was cut,` : `cut from ${s.branch}, not where wave ${beside[0]?.n} was cut,`
      change(run, `wave ${next.n} started in ${worktree} on ${branch} ${beside.length ? `beside ${besideNames}, still being built, ${cut}` : `from ${after}`} at ${base}`, (st) => {
        Object.assign(next, {
          status: 'running', branch, stage: 'Plan', stageSince: now(), step: null, round: 0, waiting: false,
          tasks: [], requirements: [], plan: freshPlan(), milestone: null, worktree, after, base, checked: null,
        })
        delete next.waits // why it had not started no longer holds
        Object.assign(st, { tasks: [], requirements: [], plan: freshPlan(), milestone: null })
        keepTrees(st, trees)
        // a wave that starts before the round is sorted leaves the run in its hunt, whose probes still read its worktree
        if (st.stage !== 'Hunt' || st.sweep.sorted) enterStage(st, 'Plan')
        // that round never read its work, so it is an early one, unless the wave was waiting before the round began
        else if (next.queuedAtRound !== st.sweep.round) {
          (st.sweep.during ??= []).push(next.n);
          (st.sweep.early ??= []).push(next.n)
        }
      }, next)
      // cut from the sweep's branch, it leaves behind what the earlier waves under the unbuilt one have not landed
      const left = from === s.branch && beside.length ? open.filter((x) => x.status === 'running' && !beside.includes(x) && !isAncestor(s, git(s.repoRoot, 'merge-base', `refs/heads/${x.branch}`, beside[0].base), `refs/heads/${s.branch}`)) : []
      const besideLines = beside.length ? [`beside ${besideNames}, still being built: this wave holds none of ${beside.length > 1 ? 'their' : 'its'} work, and takes it in once ${beside.length > 1 ? 'each is' : 'it is'} built (lcw wave take --wave ${next.n}). The list below shows only what ${beside.length > 1 ? 'they have' : 'it has'} changed so far: ${beside.length > 1 ? 'their plans name' : 'its plan names'} the files ${beside.length > 1 ? 'their' : 'its'} tasks own, which this wave's fixes had better not need either, since a conflict costs time.`] : []
      // beside unbuilt waves the lines above say what it holds
      const behind = independent(s) || beside.length ? null : lagging(s, next)
      out(`wave ${next.n} on ${branch}`, `worktree: ${worktree}`, `plan: ${dir}/plan.md`, ...besideLines, ...(left.length ? [`nor what ${left.map((x) => `wave ${x.n}`).join(' and ')} ${left.length > 1 ? 'have' : 'has'} not landed, though wave ${beside[0].n} holds it: that comes with wave ${beside[0].n} once it is built.`] : []), ...(behind ? [`${behind.why}, so wave ${next.n}, cut from it, lacks that too. ${behind.how}, then lcw wave take --wave ${next.n}.`] : []), ...changedFiles(s, open), ...unusedAnswers(s), ...choiceRules(s, 'read it if you have not'), readLine(stageFiles(s, 'Plan')))
      tellPeers(run, 'plan')
      return offerRoom(run)
    }
    if (sub === 'files') return out(...changedFiles(s, openWaves(s)))
    if (sub === 'round') {
      const wave = mustRun(waveOf(s) || fail('No wave is open. Nothing was changed.'))
      const to = words.length ? wholeNumber(words[0], 'lcw wave round') : (wave.round ?? 0) + 1
      if (to < 1) fail('A review round is 1 or more. Nothing was changed.')
      // a number at or under the round it is at puts a mistaken raise right, and starts no round
      const raised = to > (wave.round ?? 0)
      const moving = raised && wave.stage !== 'Review'
      const move = moving ? stageMove(run, wave, 'Review', intoReview(s, wave)) : null
      const stands = moving && wave.stage === 'Ship' ? [verdictsStand(wave)] : []
      if (wave.stage !== 'Review') goAhead(`Wave ${wave.n} was in ${wave.stage} and a review round is raised in Review${move ? ', so it is in Review now' : ''}.`)
      if (raised) adviseRange(s, wave)
      change(run, `wave ${wave.n}: review round ${to}${move?.early ? `; ${move.early}` : ''}`, (st) => {
        move?.apply(st)
        wave.round = to
        delete wave.waits
      }, wave)
      return out(...(move ? [`wave ${wave.n} stage Review`] : []), `wave ${wave.n}: round ${wave.round}`, ...(move?.early ? [move.early] : []), ...stands)
    }
    if (sub === 'step') {
      const step = words.join(' ')
      if (!STEPS[step]) fail(`Usage: lcw wave step <${Object.keys(STEPS).join('|')}> [--wave n] [--at <commit>] [--passed "<names>"]`)
      const wave = waveOf(s, { shipped: true }) || fail('No wave is open. Nothing was changed.')
      let { passing, leftOut } = flags.passed === undefined ? {} : passingNow(s, wave)
      // a shipped wave with its final checks on record has only a pass left to take
      if (wave.status === 'shipped' && !wave.unchecked && flags.passed !== undefined) {
        if (leftOut) return out(leftOut)
        change(run, `wave ${wave.n}: passed on this machine at ${wave.checked}: ${passing.join('; ')}`, () => keepPassed(wave, passing), wave)
        return out(`wave ${wave.n} passed: ${wave.passed.join('; ')}`)
      }
      // checks that run after a wave was marked shipped, the first time or again for code pushed since, can still be put on record
      const again = wave.checked && !wave.merged && step === 'final checks'
      if (wave.status === 'shipped' && (again || (wave.unchecked && (step === 'final checks' || step === 'merging')))) return checksAfterShipping(run, wave, step, passing, leftOut)
      mustRun(wave)
      // merging enters Ship, by Ship's own rules
      const entering = step === 'merging' && wave.stage !== 'Ship'
      // nothing of its own to check or to land, such as a wave whose work a later one landed
      const nothing = step === 'merging' && landsNothing(s, wave)
      const lost = step === 'merging' && wave.step === 'merging' && unrecorded(s, wave)
      // at merging already with nothing new is no way through
      const repeat = step === 'merging' && wave.step === 'merging' && !lost
      if (entering && !nothing) adviseRange(s, wave, wave.checked, true)
      const past = step === 'merging' && !repeat && throughDoor(s, wave, 'merging')
      if (!entering && STEPS[step] !== true && !STEPS[step].includes(wave.stage)) goAhead(`The step ${step} is in ${STEPS[step].join(' or ')}; wave ${wave.n} is in ${wave.stage}.`)
      // covered: the wave's own commit the checks ran on, which the checked commit may hold among others
      let checked = null, covered = null, unchecked = null
      const earlier = merges(s) ? [] : openWaves(s).filter((x) => x.n < wave.n && x.status === 'running')
      // an empty wave on one at merging is never pushed: that one lands the commits itself
      const onPassed = (parts) => !merges(s) && parts.every((p) => p.x.step === 'merging') && parts.some((p) => tipOf(s, p.x) === tipOf(s, wave))
      // stacked, only reviewed work is pushed: not another wave's before its review has passed, nor as it stood before its review's fixes
      const has = (branch) => isAncestor(s, `refs/heads/${branch}`, tipOf(s, wave))
      const takeIn = `lcw wave take --wave ${wave.n}, then the final checks again if code changed`
      const holdFor = (x) => (s.sweep.prs !== 'stacked' || !passedReview(x) || has(x.branch) ? '' : ` Hold the push: wave ${x.n} has later commits this one lacks. Take them in first: ${takeIn}.`)
      const lacks = () => (nothing || s.sweep.prs !== 'stacked' || has(s.branch) ? [] : [`Hold the push: ${s.branch} holds landed commits this wave lacks. Take them in first: ${takeIn}.`])
      const published = () => (nothing ? [] : carriedBy(s, wave, tipOf(s, wave))).filter((p, i, parts) => !onPassed(parts)).map(({ x, count }) => `Wave ${wave.n} carries ${count} commit${count > 1 ? 's' : ''} of wave ${x.n}, which ${reviewSaid(x)}: ${atEnd(s) ? '' : `pushing its branch publishes ${count > 1 ? 'them' : 'it'}, and `}landing wave ${wave.n} lands ${count > 1 ? 'them' : 'it'}.${holdFor(x)}`).concat(lacks())
      const inOrder = (what, at) => {
        if (merges(s)) return
        for (const { x } of carriedBy(s, wave, tipOf(s, wave))) {
          // one run recorded for both waves covered the two of them
          if (at && x.checked === at && !sinceChecks(s, x)) continue
          const late = passedFinal(x) || (x.step === 'merging' && !x.unchecked) ? sinceChecks(s, x) : `Wave ${x.n}'s final checks have not passed yet (it is in ${x.stage}${x.step ? `, ${x.step}` : ''}); wave ${wave.n}'s ${what} ahead of them, and wave ${wave.n} is built on work that has not passed.`
          if (late) goAhead(late)
        }
      }
      // checks recorded while an earlier wave stood in Ship say nothing of what it does once sent back
      const sentBack = () => {
        if (merges(s)) return
        for (const { x } of carriedBy(s, wave, tipOf(s, wave))) {
          if (x.stage !== 'Ship' && !(x.checked && !sinceChecks(s, x))) goAhead(`Wave ${x.n} is in ${x.stage} now, so its later fixes are not in what was checked of wave ${wave.n}.`)
        }
      }
      // what a commit named with --at lacks of the wave, said while the checks can still be run again
      let missing = null
      if (step === 'final checks') {
        checked = flags.at === undefined ? tipOf(s, wave) : ranOn(s, wave, flags.at)
        covered = coveredBy(s, wave, checked)
        missing = sinceChecks(s, { ...wave, checked, covered })
        inOrder('final checks go', checked)
        adviseRange(s, wave, checked, true)
        goAheadPastRunning(wave, notIncluded('in what is checked'))
      }
      if (step === 'merging') {
        if (repeat) {
          const late = sinceChecks(s, wave)
          if (passing) change(run, `wave ${wave.n}: passed on this machine at ${wave.checked}: ${passing.join('; ')}`, () => keepPassed(wave, passing), wave)
          return out(`wave ${wave.n} is at merging already${wave.checked ? `, at ${wave.checked}` : ''}`, ...(leftOut ? [leftOut] : []), ...(wave.unchecked ? [noChecks(s, wave.n, wave.unchecked)] : []), ...(late ? [late] : []), ...published(), ...stillHeld(s, wave))
        }
        // the commit final checks recorded stays on record while the wave's closures are checked, which comes after them when they started in Review
        if (wave.checked && (nothing || ranOnItsWork(s, wave, wave.checked))) {
          ({ checked, covered = null } = wave)
          sentBack()
        }
        else if (!nothing) {
          inOrder('merge goes')
          unchecked = 'none'
        }
        else if (!nothingLeft(s, wave)) {
          // a wave with nothing of its own sits on what another wave's checks ran on, and takes that commit only where they passed
          const tip = tipOf(s, wave)
          const prev = earlier.findLast(isBuilt)
          const landed = !merges(s) && isAncestor(s, tip, `refs/heads/${s.branch}`)
          if (prev && !landed && tip === tipOf(s, prev)) checked = passedFinal(prev) ? prev.checked : null
          // of the waves whose branch holds the sweep's, the one that landed last
          else if (!merges(s) && (landed || tip === git(s.repoRoot, 'rev-parse', `refs/heads/${s.branch}`))) checked = [...w.waves, ...w.waves.filter((x) => x.n === w.lastLanded)].findLast((x) => x.status === 'shipped' && passedFinal(x) && contains(s, s.branch, x.branch))?.checked ?? null
          if (checked && hasCommit(s, checked)) covered = coveredBy(s, wave, checked)
        }
        // the final checks on record may have run before the wave held any work
        if (passing && !checked) ({ passing, leftOut } = noCommitFor(wave, passing))
        if (leftOut) goAhead(leftOut)
        const late = !nothingLeft(s, wave) && sinceChecks(s, { ...wave, checked, covered })
        if (late) goAhead(late)
        if (unchecked) goAhead(noChecks(s, wave.n, unchecked))
        // entering Ship has said this already
        if (!entering && !nothing) adviseRange(s, wave, checked, true)
      }
      if (entering) appendLedger(run.paths, `wave ${wave.n} stage: Ship`, wave)
      // the ledger's merging line always names a head, also where no checks ran on one
      const at = checked ?? (step === 'merging' ? tipOf(s, wave) : null)
      change(run, `wave ${wave.n} step: ${step}${at ? ` at ${at}` : ''}${passing ? `; passed on this machine: ${passing.join('; ')}` : ''}`, (st) => {
        if (step === 'merging') recordWaveEntry(wave, 'merging', past)
        if (entering) {
          Object.assign(wave, { stage: 'Ship', stageSince: now(), milestone: null })
          followWave(st, 'Ship')
        }
        // closures are checked against the commit the final checks recorded, so it stays
        Object.assign(wave, { step: step === 'none' ? null : step, checked: step === 'closures' ? wave.checked ?? null : checked, covered: step === 'closures' ? wave.covered ?? null : covered })
        if (unchecked) wave.unchecked = unchecked
        else delete wave.unchecked
        // a pass belongs to one run of the final checks
        if (step === 'final checks' || !wave.checked) delete wave.passed
        if (passing) keepPassed(wave, passing)
        // the head that got to merging with no checks on record, so that only later work is asked about again
        if (step === 'merging' && !checked) wave.mergingAt = tipOf(st, wave)
        else delete wave.mergingAt
        delete wave.waits
      }, wave)
      return out(...(entering ? [`wave ${wave.n} stage Ship`] : []), `wave ${wave.n} step ${step}${checked ? ` at ${checked}` : ''}`, ...(missing ? [missing] : []), ...(step === 'merging' ? [...published(), ...stillHeld(s, wave)] : []))
    }
    if (sub === 'take') {
      const wave = mustRun(waveOf(s) || fail('No wave is open. Nothing was changed.'))
      const wt = wave.worktree && fs.existsSync(wave.worktree) ? wave.worktree : fail(`Wave ${wave.n} has no worktree to merge in. Nothing was changed.`)
      // with its .git file gone, git takes the folder for the main checkout's, and the merge would land on the branch there
      let head = null
      try { head = git(wt, 'symbolic-ref', '-q', 'HEAD') } catch {}
      if (head !== `refs/heads/${wave.branch}`) fail(`${wt}, wave ${wave.n}'s worktree, is not on ${wave.branch}: git finds ${head?.replace('refs/heads/', '') ?? 'no branch'} there, so a merge would land in the wrong place. Its .git file may be missing. Nothing was changed.`)
      // the merge --abort below would throw away a resolution nobody has committed yet
      let merging = true
      try { git(wt, 'rev-parse', '-q', '--verify', 'MERGE_HEAD') } catch { merging = false }
      if (merging) fail(`A merge is not finished in ${wt}, wave ${wave.n}'s worktree. Whoever is settling it commits it first, then lcw wave take --wave ${wave.n} again. Nothing was changed.`)
      const running = (wave.tasks ?? []).filter((t) => t.status === 'running')
      // only the wave just before, once it holds everything beneath it, so work reaches each wave through the one before
      followDefault(s)
      const prev = independent(s) ? null : openWaves(s).filter((x) => x.n < wave.n && x.status === 'running').at(-1)
      // what has landed does not come through a wave still being built, whose own branch is never taken in
      const unbuilt = prev && !isBuilt(prev)
      if (unbuilt && contains(s, s.branch, wave.branch)) {
        const shared = git(s.repoRoot, 'merge-base', `refs/heads/${prev.branch}`, `refs/heads/${wave.branch}`)
        // past where it was cut and not yet landed: work of its own that this wave holds, from before it was sent back
        const held = prev.base && !isAncestor(s, shared, prev.base) && !isAncestor(s, shared, `refs/heads/${s.branch}`)
        return out(`Wave ${wave.n} has ${s.branch} already; wave ${prev.n} is still being ${prev.stage === 'Plan' ? 'planned' : 'built'}, and its ${held ? 'later ' : ''}work comes once it is built. Nothing was changed.`)
      }
      const behind = independent(s) ? null : lagging(s, wave)
      const from = unbuilt ? s.branch : prev?.branch ?? s.branch
      const had = tipOf(s, wave)
      if (!contains(s, from, wave.branch)) {
        goAheadPastRunning(wave, (many) => `${from} is merged into the worktree ${many ? 'their agents work' : 'its agent works'} in`)
        // a wave with no commits of its own fast-forwards, so it still ships empty
        let own = true
        try { git(wt, 'merge-base', '--is-ancestor', 'HEAD', from); own = false } catch {}
        try { git(wt, 'merge', own ? '--no-ff' : '--ff-only', '--no-edit', '-q', from) } catch (e) {
          let conflicted = ''
          try { git(wt, 'rev-parse', '-q', '--verify', 'MERGE_HEAD'); conflicted = git(wt, 'diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean).join(', ') } catch {}
          try { git(wt, 'merge', '--abort') } catch {}
          if (!conflicted) fail(`git could not merge ${from} into ${wave.branch}: ${firstLine(e)}. Nothing was changed.`)
          // the resolution is new work no round's range shows, so the ledger keeps that it waits for review
          appendLedger(run.paths, `wave ${wave.n}: taking ${from} conflicts in ${conflicted}; a worker resolves it, and its resolution waits for review`, wave)
          fail(`Taking ${from} into ${wave.branch} conflicts in ${conflicted}, so the merge was undone, and wave ${wave.n}'s ledger records the conflict. A worker runs git merge --no-ff ${from} in ${wt}, on ${wave.branch}, resolves it and commits; then lcw wave take --wave ${wave.n} again.`)
        }
      }
      // said after the merge, of what this wave itself still lacks
      if (behind && missingFrom(s, wave).length) goAhead(`Wave ${wave.n} still lacks the latest of ${lackedBy(s, wave)}, which wave ${behind.prev.n} has not taken in. Run lcw wave take --wave ${behind.first.n}${behind.first === behind.prev ? '' : ', then each later wave in turn'}, then lcw wave take --wave ${wave.n}: that brings it.`)
      const tip = tipOf(s, wave)
      const note = tip === had ? `wave ${wave.n} had ${from} already` : `wave ${wave.n} took in ${from}: ${wave.branch} now at ${tip}`
      change(run, note, () => {}, wave)
      return out(note)
    }
    if (sub === 'defer') {
      const wave = mustRun(waveOf(s) || fail('No wave is open. Nothing was changed.'))
      const k = wholeNumber(words[0], 'lcw wave defer')
      if (k < 1 || k > wave.fixes) fail(`Wave ${wave.n} holds ${wave.fixes} fixes, so it defers 1 to ${wave.fixes} of them. Nothing was changed.`)
      const later = w.waves.find((x) => x.status === 'queued')
      const n = later?.n ?? nextWave(w)
      change(run, `wave ${wave.n}: ${k} fixes deferred to wave ${n}`, (st) => {
        wave.fixes -= k
        if (later) later.fixes += k
        else st.sweep.waves.push({ n, fixes: k, status: 'queued', branch: null, pr: null, merged: false, dropped: 0 })
      }, wave)
      return out(`wave ${wave.n}: ${wave.fixes} fixes; wave ${n} queued with ${later?.fixes ?? k}`)
    }
    if (sub === 'shipped') {
      const wave = mustRun(waveOf(s) || fail('No wave is running. Nothing was changed.'))
      const past = throughDoor(s, wave, 'shipped')
      if (flags.pr !== undefined && s.sweep.prs === 'end') fail('The charter chose one pull request at the end, so a wave has no pull request of its own. Nothing was changed.')
      const pr = flags.pr === undefined ? null : prOf(flags.pr).number || fail(`--pr takes the pull request's number, not ${flags.pr}. Nothing was changed.`)
      const root = s.repoRoot
      const tip = tipOf(s, wave)
      // every fix dropped or parked: nothing to land, so no pull request and nothing for the waves after it to wait on
      const nothing = landsNothing(s, wave)
      // the later wave that landed the last of its work, where nothing is left: such a wave is not one with no commits
      const landedWith = !merges(s) && nothing ? wave.landed?.at(-1).with : undefined
      const empty = nothing && !landedWith
      // nothing by content, where there are commits that a revert or a merge of the default branch left
      const none = empty && ownCount(s, wave, tip) > 0 ? 'changes nothing of its own' : 'has no commits of its own'
      if (nothing && pr) fail(`${landedWith ? `Wave ${wave.n} has nothing left to land, since its work landed with wave ${landedWith}` : `${wave.branch} ${none}`}, so there is no pull request to record. Nothing was changed.`)
      if (!merges(s) && !nothing) try { git(root, 'merge-base', '--is-ancestor', s.branch, tip) } catch { fail(`${s.branch} has commits ${wave.branch} does not${atEnd(s) ? ` (the latest of ${lackedBy(s, wave)})` : ''}, so it cannot fast-forward to the wave: lcw wave take --wave ${wave.n} takes them in. Nothing was changed.`) }
      let unchecked = null
      if (!nothing) {
        const recorded = wave.checked && ranOnItsWork(s, wave, wave.checked)
        unchecked = !recorded ? 'none' : passedFinal(wave) ? null : wave.unchecked ?? 'unfinished'
        if (unchecked) goAhead(noChecks(s, wave.n, unchecked))
        const late = recorded && sinceChecks(s, wave)
        if (late) goAhead(late)
        const together = recorded && ranTogether(s, wave, wave.checked, tip)
        if (together) goAhead(together)
      }
      const carried = merges(s) || nothing ? [] : carriedBy(s, wave, tip)
      for (const { x, from, to, count } of carried) {
        const later = Number(git(root, 'rev-list', '--count', '--no-merges', `refs/heads/${x.branch}`, `^${to}`, `^${from}`))
        goAhead(`Wave ${x.n} ${reviewSaid(x)}; ${count} of its commits ${count > 1 ? 'land' : 'lands'} with wave ${wave.n}.${later ? ' It has later commits, which do not go along.' : ''}`)
      }
      // a sweep from before waves had worktrees of their own may keep one on its branch, and git moves a checked-out branch only there
      let oldOnBranch = false
      try { oldOnBranch = Boolean(s.worktree) && git(s.worktree, 'symbolic-ref', '-q', 'HEAD') === `refs/heads/${s.branch}` } catch {}
      // merged as it goes, waves land on the sweep's target branch through their own pull requests, and the sweep's branch follows it
      if (!merges(s) && !nothing) try {
        if (oldOnBranch) git(s.worktree, 'merge', '--ff-only', '-q', tip)
        else git(root, 'branch', '-f', s.branch, tip)
      } catch (e) { fail(`git could not move ${s.branch} to ${tip}: ${firstLine(e)}. Nothing was changed.`) }
      const fixed = fixesOf(wave).filter((r) => r.status === 'pass').length
      const partial = fixesOf(wave).filter((r) => r.status === 'partial').length
      // the worktree of the wave that landed last holds the sweep's latest work; another shipped one's goes once nothing in it would be lost
      const latest = nothing ? w.lastLanded : wave.n
      const cleared = w.waves.filter((x) => x.n !== latest && (x.status === 'shipped' || x === wave) && x.worktree).map((x) => {
        // an agent may still be working in it
        const busy = runningTasks(x)
        const said = busy.length ? `worktree kept: ${x.worktree}, because ${busy.join(', ')} of its wave ${busy.length > 1 ? 'are' : 'is'} still marked running`
          // a check that fails there is fixed in it
          : x.pr && !x.merged && fs.existsSync(x.worktree) ? `worktree kept: ${x.worktree}, until #${x.pr} is recorded as merged` : dropWorktree(s, x.worktree)
        const gone = !fs.existsSync(x.worktree)
        if (gone) fs.rmSync(placeFile(home(), x.worktree), { force: true })
        return { x, said, gone }
      })
      const note = `wave ${wave.n} shipped${empty ? ` empty: it ${none}` : ''}: ${merges(s) ? `${wave.branch} at ${tip}` : `${s.branch} now at ${nothing ? git(root, 'rev-parse', `refs/heads/${s.branch}`) : tip}`}; ${fixed} fixed, ${partial ? `${partial} partly fixed, ` : ''}${wave.dropped} dropped${landedWith ? `; its work landed with wave ${landedWith}` : ''}${pr ? `; PR #${pr}` : ''}${cleared.map((c) => `; ${c.said}`).join('')}`
      // a commit made for a range is on no branch, so a ref keeps it while the range is on record
      for (const p of carried.filter((c) => c.two)) git(root, 'update-ref', `refs/lcw/${s.name}/range-${p.from}`, p.from)
      change(run, note, (st) => {
        for (const c of cleared) if (c.gone) c.x.worktree = null
        for (const { x, from, to, two } of carried) (x.landed ??= []).push({ from, to, with: wave.n, ...(two ? { two } : {}) })
        // what shipping writes over, for lcw wave unship
        const { checked, step, unchecked: was, forced, firstReviewAt, noReview } = wave
        wave.beforeShipped = { checked, step, unchecked: was, forced, firstReviewAt, noReview }
        recordWaveEntry(wave, 'shipped', past)
        Object.assign(wave, { status: 'shipped', shippedAt: tip, pr, fixed, ...(partial ? { partial } : {}), ...(empty ? { empty: true } : {}), ...(landedWith ? { landedWith } : {}) })
        if (!nothing) st.sweep.lastLanded = wave.n
        if (unchecked) wave.unchecked = unchecked
        else delete wave.unchecked
        delete wave.waits // what it waited for before its pull request opened
        st.sweep.fixed += fixed
        st.sweep.partial = (st.sweep.partial ?? 0) + partial
        st.sweep.dropped += wave.dropped
      }, wave)
      // said once, as something lands; each wave named hears it again at its final checks and at landing
      const lack = atEnd(s) && !nothing ? openWaves(s).filter((x) => x.status === 'running' && !contains(s, wave.branch, x.branch) && !willLandNothing(s, x)).map((x) => `wave ${x.n}`) : []
      const lacking = lack.length ? [`${lack.join(' and ').replace(/^w/, 'W')} now ${lack.length > 1 ? 'lack' : 'lacks'} what wave ${wave.n} landed: each takes it in before it lands, lcw wave take --wave <n>.`] : []
      // merged as it goes, a wave lands when its pull request merges, and lcw merge says this then
      out(note, ...lacking, ...(merges(s) ? [] : [queuedLine(s, wave.n)]), ...stillHeld(s, wave))
      if (pr) tellPeers(run, 'landed') // with no pull request only a local branch has moved
      return
    }
    if (sub === 'unship') {
      const usage = 'Usage: lcw wave unship --wave <n> "<why>"'
      const why = words[0]?.trim()
      if (flags.wave === undefined || words.length !== 1 || !why) fail(`${usage}. Nothing was changed.`)
      const wave = waveOf(s, { shipped: true })
      const n = wave.n
      if (wave.status !== 'shipped') fail(`Wave ${n} has not shipped, so there is nothing to put back. Nothing was changed.`)
      if (!merges(s)) fail(`Only a sweep merged as it goes can put a wave back: in this one lcw wave shipped moved ${s.branch}, which holds the wave's work now. Nothing was changed.`)
      const merged = `Wave ${n}'s pull request #${wave.pr} is merged`
      if (wave.merged) fail(`${merged} already, so it stays shipped. Nothing was changed.`)
      let state = null
      if (wave.pr) {
        const repo = githubRepo(s.repoRoot) || fail(`GitHub cannot be asked whether #${wave.pr} is merged: there is no GitHub remote named origin. Nothing was changed.`)
        try { state = JSON.parse(gh(s.repoRoot, 'pr', 'view', String(wave.pr), '-R', repo, '--json', 'state')).state } catch (e) { fail(`gh could not read #${wave.pr}: ${firstLine(e)}. Nothing was changed.`) }
        if (state === 'MERGED') fail(`${merged} on GitHub, so it stays shipped: lcw merge ${n} records it. Nothing was changed.`)
      }
      let worktree = wave.worktree && fs.existsSync(wave.worktree) ? wave.worktree : null
      const trees = worktree ? null : treesFor(s)
      if (!worktree) {
        if (!branchExists(s.repoRoot, wave.branch)) fail(`Wave ${n}'s branch ${wave.branch} is gone, so it cannot be worked on again. Nothing was changed.`)
        const wanted = `${trees}/${s.name}-wave-${n}`
        try { worktree = addWorktree(run, wanted, wave.branch, undefined, true) } catch (e) { fail(`git could not make the worktree ${wanted} on ${wave.branch}: ${firstLine(e)}. Nothing was changed.${ELSEWHERE}`) }
      }
      const pr = wave.pr
      // the wave that landed latest before this one, by the ledger's lines
      const lines = fs.readFileSync(run.paths.ledger, 'utf8').split('\n')
      const landedAt = (x) => ['shipped', 'merged on GitHub'].map((how) => lines.findLastIndex((l) => new RegExp(`^- \\S+ wave ${x.n} ${how}\\b`).test(l))).find((i) => i >= 0) ?? -1
      const before = w.waves.filter((x) => x !== wave && x.status === 'shipped' && !x.empty).sort((a, b) => landedAt(a) - landedAt(b)).at(-1)
      change(run, `wave ${n} put back: ${why}${pr ? ` (PR #${pr})` : ''}`, (st) => {
        if (trees) keepTrees(st, trees)
        st.sweep.fixed -= wave.fixed ?? 0
        st.sweep.partial = (st.sweep.partial ?? 0) - (wave.partial ?? 0)
        st.sweep.dropped -= wave.dropped ?? 0
        if (st.sweep.lastLanded === n) {
          if (before) st.sweep.lastLanded = before.n
          else delete st.sweep.lastLanded
        }
        const was = wave.beforeShipped
        if (was) {
          for (const k of ['forced', 'firstReviewAt', 'noReview']) if (was[k] === undefined) delete wave[k]; else wave[k] = was[k]
          // final checks run again since it shipped say for themselves whether they passed
          if (wave.checked === was.checked && wave.step === was.step) {
            if (was.unchecked === undefined) delete wave.unchecked
            else wave.unchecked = was.unchecked
          }
        }
        for (const k of ['beforeShipped', 'shippedAt', 'fixed', 'partial', 'empty', 'landedWith']) delete wave[k]
        Object.assign(wave, { status: 'running', pr: null, worktree })
      }, wave)
      return out(`wave ${n} put back: running, in ${wave.stage}${wave.step ? `, at ${wave.step}` : ''}`, `worktree: ${worktree}`,
        pr ? `PR #${pr} is ${state === 'CLOSED' ? 'closed' : 'still open'} on GitHub: lcw wave shipped --wave ${n} --pr ${pr} records it again.` : `lcw wave shipped --wave ${n} records it again.`)
    }
    if (sub === 'pr') {
      const [n, ref] = words
      if (words.length !== 2) fail('Usage: lcw wave pr <n> <number|url>')
      const wave = w.waves.find((x) => x.n === wholeNumber(n, 'lcw wave pr')) || fail(`No wave ${n}. Nothing was changed.`)
      if (wave.status !== 'shipped') fail(`Wave ${wave.n} is ${wave.status}; a pull request is recorded once it has shipped. Nothing was changed.`)
      if (wave.empty) fail(`Wave ${wave.n} shipped with no commits, so it has no pull request. Nothing was changed.`)
      if (w.prs === 'end') fail('The charter chose one pull request at the end, so a wave has no pull request of its own. Nothing was changed.')
      if (wave.landedWith) fail(`Wave ${wave.n}'s work landed with wave ${wave.landedWith}, so it has no pull request of its own. Nothing was changed.`)
      const pr = prOf(ref).number || fail(`A pull request is its number or its URL, not ${ref}. Nothing was changed.`)
      if (wave.merged) fail(`Wave ${wave.n}'s pull request #${wave.pr} is merged already. Nothing was changed.`)
      let note = `wave ${wave.n}: PR #${pr}`
      if (wave.pr) {
        // a pull request GitHub closed unmerged, as when the branch it was based on went, is opened again under a new number
        const repo = githubRepo(s.repoRoot)
        let state = null
        try { if (repo) state = JSON.parse(gh(s.repoRoot, 'pr', 'view', String(wave.pr), '-R', repo, '--json', 'state')).state } catch {}
        if (state === 'MERGED') fail(`Wave ${wave.n}'s pull request #${wave.pr} is merged on GitHub, so another cannot take its place. Nothing was changed.`)
        if (state !== 'CLOSED') goAhead(`Wave ${wave.n}'s pull request #${wave.pr} ${state ? `is still ${state.toLowerCase()} on GitHub` : 'may still be open, since GitHub could not be read'}; close it there if #${pr} replaces it.`)
        note += `, in place of #${wave.pr}, ${state === 'CLOSED' ? 'which GitHub closed unmerged' : state ? `which GitHub shows ${state.toLowerCase()}` : 'whose state could not be read from GitHub'}`
      }
      change(run, note, () => { wave.pr = pr }, wave)
      out(note)
      return tellPeers(run, 'landed')
    }
    fail('Usage: lcw wave add <fixes> ... | wave size <fixes> --wave <n> | wave start | wave files | wave defer <k> | wave take | wave round | wave step <closures|final checks|merging|none> [--at <commit>] [--passed "<names>"] | wave shipped [--pr <number>] | wave unship --wave <n> "<why>" | wave also <folder> <branch> [--to <branch>] --by <agent id> --wave <n> | wave pr <n> <number|url>, each acting on one wave taking [--wave <n>]')
  },

  merge() {
    const run = need()
    const w = sweepOnly(run)
    const n = wholeNumber(rest[0], 'lcw merge')
    // the run may have been paused or stopped while the wait went on
    const waited = flags.wait !== undefined && w.waves.find((x) => x.n === n)
    try { if (flags.wait !== undefined) stillOn(run, waitedFor?.pr ?? waited?.pr, waitedFor?.n) } catch (e) {
      if (waitedFor && e instanceof Fail) noteNoMerge(run, waitedFor, e)
      throw e
    }
    if (w.prs !== 'merged') {
      // LCW merges nothing in such a sweep, but what was merged on GitHub has landed and is recorded
      const landed = w.waves.find((x) => x.n === n && !x.empty && !x.merged)
      const state = landed ? stateOnGitHub(run, landed) : null
      if (state === 'MERGED') return recordLanded(run, w, landed)
      const merging = 'lcw set sweep.prs=merged'
      const choice = `The charter's pull request choice is ${PR_CHOICES[w.prs] ?? 'not made yet'}, not merged as it goes, so the sweep merges nothing.`
      if (state === 'OPEN') {
        const pr = flags.pr === undefined ? landed.pr : prOf(String(flags.pr)).number
        fail(`GitHub shows #${pr} is not merged yet: once people have merged it, lcw merge ${n}${pr === landed.pr ? '' : ` --pr ${pr}`} records it. ${choice} If the person asked to merge as it goes: ${merging}, then lcw merge ${n} again. Nothing was changed.`)
      }
      fail(`${choice} If the person asked to merge as it goes: ${merging}, then lcw merge ${n} again; a pull request merged by hand on GitHub is recorded with lcw merge ${n} --pr <number>. Nothing was changed.`)
    }
    const wave = w.waves.find((x) => x.n === n) || fail(`No wave ${n}. ${wavesOf(w, n)} Nothing was changed.`)
    if (wave.empty) fail(`Wave ${n} shipped with no commits, so it has no pull request to merge. Nothing was changed.`)
    if (wave.merged) fail(`Wave ${n}'s pull request #${wave.pr} is merged already. Nothing was changed.`)
    if (wave.status !== 'shipped' || !wave.pr) return recordLanded(run, w, wave)
    const root = run.state.repoRoot
    const repo = githubRepo(root) || fail('lcw merge needs a GitHub remote named origin. Nothing was merged.')
    const pr = String(wave.pr)
    let view, main
    try {
      view = JSON.parse(gh(root, 'pr', 'view', pr, '-R', repo, '--json', 'state,isDraft,baseRefName,headRefName,headRefOid'))
      main = landsOn(run.state, root, repo)
    } catch (e) { fail(`gh could not read #${pr}: ${firstLine(e)}. Nothing was recorded.`) }
    // merged into an earlier wave's branch whose delete failed, so GitHub never retargeted it
    if (view.state === 'MERGED' && view.baseRefName !== main) fail(mergedAside(run.state, wave, pr, view.baseRefName, main))
    // merged earlier but never recorded: go on to the branch, do not merge twice
    if (view.state !== 'MERGED') {
      if (view.state === 'CLOSED') fail(`#${pr} was closed without being merged. Open a new pull request for ${wave.branch} and record it with lcw wave pr ${n} <number>. Or, only if its base branch ${view.baseRefName} still exists, reopen #${pr} and run lcw merge ${n} again; there is nothing to record then. Nothing was merged or recorded.`)
      // the next wave's pull request is opened on this wave's branch, and GitHub retargets it only when that branch is deleted
      if (view.baseRefName !== main) fail(`#${pr} is based on ${view.baseRefName}, not the sweep's target branch ${main}; retarget it to ${main} first (gh pr edit ${pr} -R ${repo} --base ${main}). Nothing was merged or recorded.`)
      if (view.headRefName && view.headRefName !== wave.branch) fail(`#${pr} is the pull request of branch ${view.headRefName}, not of wave ${n}'s ${wave.branch}. Record the wave's own: lcw wave pr ${n} <number>. Nothing was merged.`)
      if (notRight(wave)) block(`Wave ${n}'s pull request #${pr} is not merged: the hook holds the wave, for ${holding(wave)}. Nothing was merged or recorded.`, run.state, { wave })
      const unpushed = commitsBeyond(run.state, wave, view.headRefOid)
      if (unpushed?.length) fail(unpushedSaid(run.state, wave, pr, view.headRefOid, unpushed))
      if (!unpushed) goAhead(notCompared(wave, pr, view.headRefOid))
      // whatever ended the wait early, a merge asked to wait never goes on without having seen the checks pass
      if (flags.wait !== undefined && !passedHead) fail(`The checks of #${pr} were not read, so there was no wait: run lcw merge ${n} --wait ${flags.wait} again. Nothing was merged.`)
      // what the person agreed to for merging never gives way: no reason gets past these
      const names = checkNames(w.checks)
      if (!names.length) {
        const { stale } = passesOf(run.state, wave, view.headRefOid)
        if ((wave.unchecked || stale) && !passedHead) {
          const why = wave.unchecked ? `Wave ${n} has no passed final checks on record` : `Wave ${n}'s final checks ran on ${stale}, so they are no pass for this head`
          const fetch = view.headRefOid && !hasCommit(run.state, view.headRefOid) ? `git fetch origin ${wave.branch} brings the head here. ` : ''
          fail(`${why}, and the person's charter decides when Claude may merge. ${fetch}Record what it names as conditions for merging, for example lcw set sweep.checks="Core tests; make check" (GitHub where it says all checks, none only where it names none), then lcw merge ${n} again. Nothing was merged.`)
        }
      } else if (!namesNone(names) && !passedHead) {
        for (let last = null; !passedHead;) {
          const look = lookAtChecks(root, repo, pr)
          if (!look.checks || !look.head) fail(`gh could not read the checks of #${pr}${look.error ? `: ${firstLine(look.error)}` : ''}. Nothing was merged.`)
          const missing = unmet(names, look.checks, passesOf(run.state, wave, look.head), false)
          if (missing.length) fail(unmetSaid(run.state, wave, pr, look, missing))
          const seen = seenIn(look)
          if (seen === last || !listDecides(names, look.checks)) passedHead = look.head
          else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, checksMinute() / 6)
          last = seen
        }
      }
      let state, readied = false, back = ''
      try {
        if (view.isDraft) { gh(root, 'pr', 'ready', pr, '-R', repo); readied = true }
        // only the head whose checks passed: a commit pushed since would land on checks that never ran on it
        const head = passedHead || view.headRefOid
        const merge = (...more) => gh(root, 'pr', 'merge', pr, '-R', repo, '--merge', ...(head ? ['--match-head-commit', head] : []), ...more)
        let email = ''
        try { email = git(root, 'config', 'user.email') } catch {}
        try {
          // GitHub would otherwise stamp the merge commit with the account's primary email, not the one this repository commits as
          if (!email) merge()
          else try { merge('--author-email', email) } catch (e) {
            if (!/email|author/i.test(String(e.stderr ?? '')) && !String(e.stderr ?? '').includes(email)) throw e
            merge()
          }
        } catch (e) {
          // a refused merge leaves it as it was; a queued one exits 0 and is not undone
          if (readied) try { gh(root, 'pr', 'ready', pr, '-R', repo, '--undo'); back = ' It is a draft again.' } catch { back = ' It is still marked ready for review, not a draft.' }
          throw e
        }
        state = JSON.parse(gh(root, 'pr', 'view', pr, '-R', repo, '--json', 'state')).state
      } catch (e) { fail(`gh could not merge #${pr}: ${firstLine(e)}. Nothing was recorded.${back}`) }
      // a merge queue or required checks: gh returns once the merge is queued, and deleting the branch now would close it unmerged
      if (state !== 'MERGED') fail(`#${pr} is not merged yet: GitHub shows it ${state}, queued or waiting on checks. Nothing was recorded and its branch is kept; run lcw merge ${n} again once it is merged.`)
    }
    // GitHub closes, not retargets, a pull request based on a branch deleted through the api, and a closed one cannot be retargeted
    let left = ''
    // merged on GitHub: what landed is recorded, and what did not is said
    const beyond = view.state === 'MERGED' ? commitsBeyond(run.state, wave, view.headRefOid, true) : []
    if (beyond?.length) goAhead(`#${pr} was merged at ${view.headRefOid.slice(0, 9)} without ${commitsSaid(beyond)}, which ${wave.branch} holds, so that has not landed through it: open another pull request for it.`)
    if (!beyond) goAhead(notCompared(wave, pr, view.headRefOid))
    let moved = []
    try {
      moved = JSON.parse(gh(root, 'pr', 'list', '-R', repo, '--base', wave.branch, '--state', 'open', '--json', 'number') || '[]').map((p) => p.number)
      for (const p of moved) gh(root, 'pr', 'edit', String(p), '-R', repo, '--base', main)
    } catch (e) { left = `, its remote branch ${wave.branch} is left: a pull request based on it could not be moved onto ${main} (${firstLine(e)})` }
    // gh's --delete-branch and git's push --delete would touch local refs, and the wave's branch is checked out in the sweep's worktree
    if (!left && beyond?.length) left = `, its remote branch ${wave.branch} is left, for what has not landed`
    if (!left) try { gh(root, 'api', '-X', 'DELETE', `repos/${repo}/git/refs/heads/${wave.branch}`) } catch (e) {
      if (!/Reference does not exist|HTTP 404/.test(String(e.stderr || e.message))) left = `, its remote branch ${wave.branch} is left (${firstLine(e)})`
    }
    if (!left && moved.length) left = `, ${moved.map((p) => `#${p}`).join(', ')} moved onto ${main}, its remote branch deleted`
    if (wave.unchecked) goAhead(noChecks(run.state, n, wave.unchecked, 'merged'))
    change(run, `wave ${n} merged: PR #${pr} with a merge commit${left || ', its remote branch deleted'}`, () => { wave.merged = true }, wave)
    out(`merged wave ${n}: #${pr}${left}`, ...(noneOnGitHub ? [`GitHub has no checks on #${pr}, so none failed.`] : []), queuedLine(run.state, n))
    tellPeers(run, 'landed')
  },
}

/**
 * A wave whose pull request GitHub merged before LCW did (by hand, or before the wave shipped): records what GitHub
 * says, so LCW's record does not drift from what landed. Only when GitHub merged it into the sweep's target branch at the
 * wave's own tip, so no later commit is recorded as landed. What has landed is recorded, never refused; the ledger notes
 * a wave with no passed final checks on record, or whose checks ran on less than that head.
 */
function recordLanded(run, w, wave) {
  const n = wave.n
  const said = `Wave ${n} is ${wave.status}${wave.pr ? '' : ' with no pull request'}; LCW merges only a shipped wave's pull request.`
  const shipped = wave.status === 'shipped'
  const ref = flags.pr === undefined ? wave.pr : prOf(String(flags.pr)).number || fail(`--pr takes the pull request's number, not ${flags.pr}. Nothing was changed.`)
  if (!ref && shipped) fail(`Wave ${n} shipped with no pull request on record. Record it with lcw wave pr ${n} <number>, then lcw merge ${n} again. Nothing was changed.`)
  if (!ref) fail(`${said} If GitHub has merged its pull request already, name it: lcw merge ${n} --pr <number>. Nothing was changed.`)
  const root = run.state.repoRoot
  const repo = githubRepo(root) || fail(`${said} Nothing was changed.`)
  const pr = String(ref)
  let view, main
  try {
    view = JSON.parse(gh(root, 'pr', 'view', pr, '-R', repo, '--json', 'state,baseRefName,headRefOid'))
    main = landsOn(run.state, root, repo)
  } catch (e) { fail(`gh could not read #${pr}: ${firstLine(e)}. Nothing was recorded.`) }
  if (view.state !== 'MERGED') {
    if (!shipped) fail(`${said} Nothing was changed.`)
    const record = wave.pr ? '' : ` Record it on the wave with lcw wave pr ${n} ${view.state === 'CLOSED' ? '<a new number>' : pr}, then lcw merge ${n}.`
    fail(`GitHub shows #${pr} ${view.state === 'CLOSED' ? 'was closed without being merged' : 'is not merged yet'}, so there is nothing to record.${record} Nothing was changed.`)
  }
  if (view.baseRefName !== main) fail(mergedAside(run.state, wave, pr, view.baseRefName, main))
  // a wave branch deleted after its merge holds nothing more; one moved on since must hold nothing the merge lacks
  let tip = null
  try { tip = tipOf(run.state, wave) } catch {}
  const unlanded = tip && view.headRefOid ? commitsBeyond(run.state, wave, view.headRefOid, true) : []
  if (unlanded?.length !== 0) fail(`#${pr} was merged at ${view.headRefOid}, but ${wave.branch} is at ${tip}: what it holds beyond that${unlanded ? `, ${commitsSaid(unlanded)},` : ''} has not landed.${unlanded ? '' : ` That head could not be fetched to compare: git fetch origin ${main}, then lcw merge ${n} again.`} Nothing was recorded.`)
  const head = view.headRefOid ?? tip
  let unchecked = wave.unchecked ?? null, beyond = ''
  if (wave.status !== 'shipped') {
    if (!passedFinal(wave)) unchecked = wave.checked && wave.step !== 'merging' ? 'unfinished' : 'none'
    else if (!(head && isAncestor(run.state, head, wave.checked) && (!wave.covered || isAncestor(run.state, wave.covered, head)))) beyond = `; its final checks had not passed on that head`
    goAheadPastRunning(wave, notIncluded('included'))
    const open = unsettled(wave)
    if (open.length) goAhead(`Wave ${n} landed with no verdict on ${open.join(', ')}.`)
  }
  if (unchecked) goAhead(noChecks(run.state, n, unchecked, 'recorded'))
  const fixed = fixesOf(wave).filter((r) => r.status === 'pass').length
  const partial = fixesOf(wave).filter((r) => r.status === 'partial').length
  change(run, `wave ${n} merged on GitHub: PR #${pr} recorded as landed at ${head}${beyond}`, (st) => {
    if (wave.status !== 'shipped') {
      Object.assign(wave, { status: 'shipped', fixed, ...(partial ? { partial } : {}) })
      st.sweep.fixed += fixed
      st.sweep.partial = (st.sweep.partial ?? 0) + partial
      st.sweep.dropped += wave.dropped ?? 0
      st.sweep.lastLanded = wave.n
    }
    Object.assign(wave, { pr: Number(pr), merged: true, ...(unchecked ? { unchecked } : {}) })
  }, wave)
  out(`recorded wave ${n} as merged: #${pr}`, queuedLine(run.state, n))
  tellPeers(run, 'landed')
}

/**
 * The commits a wave's branch here holds that neither `head`, its pull request's, nor the branch waves land on does, each
 * as "<short sha> <subject>"; one rebased into the head is in it. None where the wave's branch is gone, null where the head
 * cannot be had here. merged: the pull request is merged, so what it landed is fetched, and not the wave's branch.
 */
function commitsBeyond(s, wave, head, merged = false) {
  let tip
  try { tip = tipOf(s, wave) } catch { return [] }
  if (tip === head) return []
  const target = targetRef(s)
  if (merged && target) fetchBranch(s, target.replace('refs/remotes/origin/', ''))
  const here = Boolean(head) && broughtHere(s, head, wave.branch)
  const landed = target && hasCommit(s, target) ? [`^${target}`] : []
  const left = git(s.repoRoot, 'log', '--format=%h %s', ...(here ? ['--cherry-pick', '--right-only', `${head}...${tip}`] : [tip]), ...landed, '--').split('\n').filter(Boolean)
  return left.length && !here ? null : left
}

const commitsSaid = (commits) => `${commits.slice(0, 5).join(', ')}${commits.length > 5 ? ` and ${commits.length - 5} more` : ''}`

function unpushedSaid(s, wave, pr, head, commits) {
  // each side holds what the other lacks, so a push alone would be refused
  const first = isAncestor(s, head, `refs/heads/${wave.branch}`) ? '' : `merge what #${pr} holds into it first, git merge ${head.slice(0, 9)}, then `
  return `${wave.branch} holds ${commits.length > 1 ? `${commits.length} commits` : 'a commit'} that #${pr} does not: ${commitsSaid(commits)}. Merged now, wave ${wave.n} would land without ${commits.length > 1 ? 'them' : 'it'}. ${first ? `On ${wave.branch}, ${first}push it` : `Push ${wave.branch}`}, then lcw merge ${wave.n} again. Nothing was merged.`
}

const notCompared = (wave, pr, head) => `#${pr}'s head${head ? ` ${head.slice(0, 9)}` : ''} could not be compared with ${wave.branch}, so a commit of that branch it lacks would not be known.`

/** A pull request GitHub shows merged, into another branch than the sweep lands on: GitHub says "Merged", so what has not landed and how to land it are said. */
function mergedAside(s, wave, pr, base, main) {
  // merged as it goes, lcw merge reads only the pull request on record for a shipped wave, so there is no other to name
  const then = s.sweep.prs === 'merged' ? '' : ` Once that is merged, git fetch origin, then lcw merge ${wave.n} --pr <its number> records it.`
  return `#${pr} was merged into ${base}, not into ${main}, so wave ${wave.n}'s work has not reached ${main} through it. Do not delete ${base}: to land the work, open a pull request from ${base} into ${main}, or use the one already open for it.${then} Nothing was recorded.`
}

let passedHead = null // the pull request's head when its checks were read and passed, for lcw merge to pin
let noneOnGitHub = false // the charter says GitHub, and the wait saw the pull request has no check at all

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** The names in a list separated by ";", each once. */
const checkNames = (text) => String(text ?? '').split(';').map((x) => x.trim()).filter((x, i, all) => x && all.findIndex((y) => sameName(x, y)) === i)
const namesNone = (names) => names.length === 1 && sameName(names[0], 'none')
/** The names that stand for one check each, on GitHub or on this machine. */
const oneByOne = (names) => names.filter((x) => !sameName(x, 'GitHub') && !sameName(x, 'none'))
// kept as said, lcw merge would look for one check of that name and take a pass recorded for it over one that failed
const EVERY_CHECK = /^(all|github checks?|(passing )?(all|every)( github)? checks?)$/i
/** Whether lcw merge looks for a pass recorded on this machine: of a check the charter names, or, with none recorded, of the final checks. */
function mergeNeedsPass(s) {
  const names = checkNames(s.sweep.checks)
  return merges(s) && (!names.length || oneByOne(names).length > 0)
}
/** The passes recorded on this machine, which count only beside the final checks they belong to, and why they are not of `head`, or null. */
const passesOf = (s, wave, head) => (wave.checked ? { names: wave.passed ?? [], stale: passStale(s, wave, head) } : { names: [], stale: null })
const keepPassed = (wave, passing) => { wave.passed = checkNames([...(wave.passed ?? []), ...passing].join(';')) }
const everyCheck = (names) => names.some((x) => sameName(x, 'GitHub'))
/** Whether GitHub's own list decides a name: every check, or a named one it shows, whose other jobs it may list a moment later. */
const listDecides = (names, checks) => everyCheck(names) || names.some((x) => checks.some((c) => isCheckOf(c.name, x)))
/** Whether a check on GitHub is the one a name stands for, or a job of its matrix, which GitHub shows as "<name> (<values>)". */
const isCheckOf = (shown, name) => sameName(shown, name) || (shown.trim().toLowerCase().startsWith(`${name.trim().toLowerCase()} (`) && shown.trim().endsWith(')'))
/** What a look showed, as one text: GitHub may list the first check, passed, before the others, so where its list decides two looks must agree. */
const seenIn = ({ head, checks }) => checks && JSON.stringify([head, checks.map((c) => `${c.name} ${c.bucket}`).sort()])
const checksMinute = () => Number(process.env.LCW_CHECKS_MINUTE_MS) || 60000

/** The passes --passed gives for wave step merging, or, where they can be recorded on no commit or under no name, the line that says why and how to record them. */
function passingNow(s, wave) {
  const n = wave.n
  const names = checkNames(flags.passed)
  if (names.length && !checkNames(s.sweep.checks).length) return leftOutOf(names, `no check of the charter's is on record. To record it: lcw set sweep.checks="<the checks the charter names for merging>", then lcw wave step merging --wave ${n} --passed "${names.join('; ')}"`)
  const passing = passingNames(s)
  // a wave marked shipped with its checks unfinished takes a pass only from the final checks step
  if (!wave.checked || (wave.status === 'shipped' && wave.unchecked && wave.step !== 'final checks')) return noCommitFor(wave, passing)
  // a second pass is of checks run again, which the commit on record is not the one for once the code has moved on
  const moved = !wave.merged && (wave.step === 'merging' || wave.passed?.length) && passStale(s, wave, tipOf(s, wave))
  return moved ? leftOutOf(passing, `wave ${n}'s final checks ran on ${moved}. ${recordAgain(wave, passing)}`) : { passing }
}
const recordAgain = ({ n, branch }, names) => `To record it on the commit it ran on: lcw wave step "final checks" --wave ${n} (with --at <commit> where that is not ${branch}'s head), then lcw wave step merging --wave ${n} --passed "${names.join('; ')}"`
const noCommitFor = (wave, names) => leftOutOf(names, `no final checks on record say which commit of wave ${wave.n} it ran on. ${recordAgain(wave, names)}`)
const leftOutOf = (names, why) => ({ passing: null, leftOut: `the pass of "${names.join('; ')}" was left out: ${why}.` })

/** The names --passed gives, as the charter spells them; one it does not have is a mistake. */
function passingNames(s) {
  const named = checkNames(s.sweep.checks)
  const here = oneByOne(named)
  const given = checkNames(flags.passed)
  const unknown = given.find((g) => !here.some((x) => sameName(x, g)))
  if (!given.length || unknown !== undefined) fail(`--passed takes the charter's checks run on this machine, and "${unknown ?? flags.passed}" is not one: the charter names ${named.join('; ') || 'nothing on record (lcw set sweep.checks="<names>")'}. Nothing was changed.`)
  return given.map((g) => here.find((x) => sameName(x, g)))
}

/**
 * Which of the charter's named checks have not passed. checks: the pull request's; here: passesOf the wave;
 * noneBelieved: a pull request showing no check has none. ended: it will not pass as it stands. absent: a pass on
 * this machine would meet it. stale: one is on record and is not of the head.
 */
function unmet(names, checks, here, noneBelieved) {
  const inBuckets = (list, ...buckets) => list.filter((c) => buckets.includes(c.bucket))
  return names.flatMap((name) => {
    if (sameName(name, 'GitHub')) {
      const failed = inBuckets(checks, 'fail', 'cancel')
      if (failed.length) return { name, why: `failed: ${failed.map((c) => c.name).join(', ')}`, ended: true }
      if (inBuckets(checks, 'pending').length) return { name, why: 'still running' }
      if (!checks.length) return noneBelieved ? [] : { name, why: 'GitHub shows no checks yet', none: true }
      return inBuckets(checks, 'pass').length ? [] : { name, why: 'every check was skipped', ended: true }
    }
    const own = checks.filter((c) => isCheckOf(c.name, name))
    const which = (...buckets) => { const jobs = inBuckets(own, ...buckets).map((c) => c.name).filter((x) => !sameName(x, name)); return jobs.length ? `: ${jobs.join(', ')}` : '' }
    if (!own.length) {
      if (!here.names.some((x) => sameName(x, name))) return { name, why: 'no pass recorded', absent: true, stale: here.stale }
      return here.stale ? { name, why: `passed on ${here.stale}`, absent: true, stale: here.stale } : []
    }
    if (inBuckets(own, 'fail', 'cancel').length) return { name, why: `failed on GitHub${which('fail', 'cancel')}`, ended: true }
    if (inBuckets(own, 'skipping').length) return { name, why: `skipped on GitHub${which('skipping')}`, ended: true }
    return inBuckets(own, 'pass').length === own.length ? [] : { name, why: 'still running' }
  })
}

function unmetSaid(s, wave, pr, { head, checks }, missing) {
  const n = wave.n
  const local = missing.filter((m) => m.absent).map((m) => m.name)
  // without the head's commit there is nothing to say of the checks until it is fetched
  const unfetched = missing.some((m) => m.stale) && head && !hasCommit(s, head)
  // new final checks are needed where none are on record or they ran on other code; --at where the branch here lacks the head
  const again = !wave.checked || missing.some((m) => m.stale)
  const at = again && head && head !== wave.checked && hasCommit(s, head) && tipOf(s, wave) !== head ? ` --at ${head}` : ''
  const record = unfetched ? `git fetch origin ${wave.branch}, then lcw merge ${n} again; `
    : local.length ? `run what runs on this machine and record it (${again ? `lcw wave step "final checks" --wave ${n}${at}, then ` : ''}lcw wave step merging --wave ${n} --passed "${local.join('; ')}"); ` : ''
  const none = missing.some((m) => m.none) ? ' A pull request that shows none is taken as having none only after ten minutes of waiting: --wait 10 or more.' : ''
  const others = [...new Set(checks.map((c) => c.name))]
  const shown = local.length && others.length ? ` GitHub shows ${others.slice(0, 20).join(', ')}${others.length > 20 ? ` and ${others.length - 20} more` : ''}: where the charter means one of these, lcw set sweep.checks="…" with every name corrects it.` : ''
  return `Not passed on #${pr}: ${missing.map((m) => `${m.name} (${m.why})`).join(', ')}. That is the person's condition for merging, from the charter. To meet it: ${record}for GitHub's checks, once they pass, lcw merge ${n} --wait <minutes>.${none}${shown} Nothing was merged.`
}

/** One look at a pull request's checks, the head read first so a pass is a pass of that head. checks: null when gh could not read them, [] when GitHub shows none. */
function lookAtChecks(root, repo, pr) {
  let head = null, checks = null, error = null
  try { head = JSON.parse(gh(root, 'pr', 'view', pr, '-R', repo, '--json', 'headRefOid')).headRefOid || null } catch {}
  try { checks = JSON.parse(gh(root, 'pr', 'checks', pr, '-R', repo, '--json', 'name,bucket')) } catch (e) {
    error = e
    // gh exits non-zero while checks are pending or failed, with the list still on stdout
    try { checks = JSON.parse(String(e.stdout || '')) } catch {}
    // GitHub may take a few minutes to report the checks of a pull request just opened
    if (!checks && /no checks reported/i.test(String(e.stderr || e.message))) checks = []
  }
  return { head, checks: Array.isArray(checks) ? checks : null, error }
}

/**
 * For lcw merge --wait: waits, outside the run's lock, until GitHub has settled the wave's pull request's checks, and
 * fails unless they passed. Whatever lcw merge refuses without them (a build, a pull request
 * merged already or still based on another wave's branch, whose checks never start) is left for it to say, at once.
 */
async function waitForChecks() {
  const limit = Number(flags.wait)
  if (!Number.isInteger(limit) || limit < 1) fail(`--wait takes a whole number of minutes, 1 or more, not "${flags.wait}". ${SEE_HELP}`)
  const run = findRun({ sessionId, cwd }) || fail('No LCW run for this session. Use "lcw start <name> --title ..." or "lcw runs".')
  const s = run.state
  const wave = s.sweep?.waves?.find((x) => x.n === Number(rest[0]))
  const root = s.repoRoot
  const repo = githubRepo(root)
  if (!wave?.pr || s.sweep.prs !== 'merged' || wave.status !== 'shipped' || wave.merged || wave.empty || !repo) return
  const pr = String(wave.pr)
  stillOn(run, pr)
  try {
    const view = JSON.parse(gh(root, 'pr', 'view', pr, '-R', repo, '--json', 'state,baseRefName,headRefName,headRefOid'))
    if (view.state !== 'OPEN' || view.baseRefName !== landsOn(s, root, repo) || (view.headRefName && view.headRefName !== wave.branch)) return
    if (commitsBeyond(s, wave, view.headRefOid)?.length) return
  } catch { return }
  // the ledger holds a wait's start and, when it merges nothing, its end: a session compacted meanwhile reads both
  appendLedger(run.paths, `wave ${wave.n}: waiting up to ${limit} minutes for the checks of #${pr}, to merge it once they pass`, wave)
  waitedFor = wave
  try { await checksPass(run, wave.n, pr, limit) } catch (e) {
    if (e instanceof Fail) noteNoMerge(run, wave, e)
    throw e
  }
}

let waitedFor = null // the wave, as it was when this call wrote the ledger line that says a wait for it began

/** The ledger's other half of a wait that began: it ended, nothing was merged, and why. */
function noteNoMerge(run, wave, e) {
  // what the wave waited for is over too: left on record it would keep a wave nobody is landing from being raised as stuck
  const over = (s) => {
    const x = s.sweep.waves.find((y) => y.n === wave.n)
    if (!x?.waits) return
    delete x.waits
    save(run.paths, s)
  }
  // a lock another call holds must not hide why the wait ended
  try { if (held) over(run.state); else withLock(run.dir, () => over(loadState(run.paths))) } catch {}
  appendLedger(run.paths, `wave ${wave.n}: the wait for the checks of #${wave.pr} ended with no merge: ${e.message.replace(/ Nothing was merged\.$/, '')}`, wave)
}

/**
 * Looks at the pull request's checks twice a minute until what must pass has passed: the charter's named checks, or,
 * with none named or GitHub among them, every check of the pull request. Fails when it cannot, or not within the limit.
 */
async function checksPass(run, n, pr, limit) {
  const root = run.state.repoRoot
  const repo = githubRepo(root)
  const minute = checksMinute()
  const start = Date.now()
  let unread = 0, last = null, over = false
  for (;;) {
    stillOn(run, pr, n)
    const look = lookAtChecks(root, repo, pr)
    const { head, checks, error } = look
    // a lost connection or a rate limit passes: only the third failed read in a row ends the wait
    if (checks) unread = 0
    else if (error && ++unread === 3) fail(`gh could not read the checks of #${pr}, three times running: ${firstLine(error)}. Nothing was merged.`)
    const waited = (Date.now() - start) / minute
    const looked = waited >= Math.min(10, limit)
    const seen = seenIn(look)
    const same = seen === last
    last = seen
    let first = false
    // read afresh: a pass may be recorded, or the names set, while this waits
    const s = loadState(run.paths)
    const names = namesNone(checkNames(s.sweep.checks)) ? [] : checkNames(s.sweep.checks)
    const wave = s.sweep.waves.find((x) => x.n === n)
    // a failed check settles it, whatever else still runs
    const failed = !names.length ? (checks ?? []).filter((c) => c.bucket === 'fail' || c.bucket === 'cancel').map((c) => c.name) : []
    if (failed.length) fail(`#${pr}'s checks did not pass: ${failed.join(', ')}. Nothing was merged.`)
    if (names.length) {
      // GitHub may take minutes to list a pull request's checks, so that it has none is believed only after ten
      const missing = checks ? unmet(names, checks, passesOf(s, wave, head), waited >= 10) : null
      if (missing && !missing.length && head) {
        if (same || !listDecides(names, checks)) {
          passedHead = head
          noneOnGitHub = !checks.length && everyCheck(names)
          return
        }
        first = true
      }
      if (missing?.length && (missing.some((m) => m.ended) || (looked && missing.some((m) => m.absent)) || waited >= limit)) fail(unmetSaid(s, wave, pr, look, missing))
    } else if (checks?.length && !checks.some((c) => c.bucket === 'pending')) {
      if (!checks.some((c) => c.bucket === 'pass')) fail(`#${pr}'s checks were all skipped, so none passed. Nothing was merged.`)
      if (head && same) {
        passedHead = head
        return
      }
      first = Boolean(head)
    } else if (checks?.length === 0 && looked) fail(`GitHub reports no checks on #${pr} after ${Math.round(waited)} minutes. Nothing was merged.`)
    // checks first seen all passed as the minutes end get one more look
    if (waited >= limit && (!first || over)) fail(`#${pr}'s checks are still running after ${limit} minutes. Nothing was merged.`)
    over = waited >= limit
    await new Promise((r) => setTimeout(r, minute / 2))
  }
}

/** A wait for checks ends, and merges nothing, once its run is paused, stopped or finished, or the wave it waits for (n) is put back. */
function stillOn(run, pr, n) {
  const state = loadState(run.paths)
  const status = state?.status
  if (['paused', 'stopped', 'finished'].includes(status)) fail(`Run ${run.state.id} is ${status}, so lcw merge --wait ends here${pr ? ` for #${pr}` : ''}. Nothing was merged.`)
  if (n && state.sweep.waves.find((x) => x.n === n)?.status !== 'shipped') fail(`Wave ${n} is no longer shipped, so lcw merge --wait ends here for #${pr}. Nothing was merged.`)
}

/** A pull request given as a number or a URL; a bare number gets its URL when the repository's remote is on GitHub. */
function prOf(text, root) {
  const bare = /^\d+$/.test(text)
  const number = Number(bare ? text : /\/pull\/(\d+)/.exec(text)?.[1]) || null
  const repo = bare && root ? githubRepo(root) : null
  return { number, url: bare ? (repo ? `https://github.com/${repo}/pull/${text}` : null) : text }
}

/** Only the charter's own settings can be set in a sweep, each within its range; the rest move with lcw hunt and lcw wave. */
function checkSweepSetting(s, key, value) {
  if (!isSweep(s)) fail(`Cannot set ${key}: run ${s.id} is a build. Nothing was changed.`)
  const ok = {
    'sweep.charter': Number.isInteger(value) && value >= 0 && value <= 10,
    'sweep.open': Number.isInteger(value) && value >= 0,
    'sweep.prs': Object.hasOwn(PR_CHOICES, value),
    'sweep.checks': ['string', 'number'].includes(typeof value) && (value === '' || (checkNames(value).length > 0 && (namesNone(checkNames(value)) || !checkNames(value).some((x) => sameName(x, 'none'))))),
  }
  if (!(key in ok)) fail(`Cannot set ${key}; set only sweep.charter, sweep.open, sweep.prs and sweep.checks. Nothing was changed.`)
  if (!ok[key]) fail(`${key} is ${{ 'sweep.charter': 'a whole number from 0 to 10', 'sweep.open': 'a whole number', 'sweep.prs': 'stacked, merged or end', 'sweep.checks': 'the checks the charter names, separated by ";", or none alone' }[key]}, not ${JSON.stringify(value)}. Nothing was changed.`)
}

/** Forgets the worktree git still has on record at dir when its folder was deleted outside git, which would refuse a new one there; no other worktree's record is touched. */
function forgetMissing(root, dir) {
  if (fs.existsSync(dir)) return
  try { git(root, 'worktree', 'remove', '--force', dir) } catch {}
}

const ownTrees = (s) => `${s.repoRoot}/.claude/worktrees`
/** The folder the run's next worktree goes in: the repository's own, unless the run named another. A worktree already made stays where its record says. */
const treesDir = (s) => s.worktreesIn || ownTrees(s)
const keepTrees = (st, dir) => { if (dir === ownTrees(st)) delete st.worktreesIn; else st.worktreesIn = dir }
// the git refusal is all an open session reads of this, so it names the way out and which folder to try first
const ELSEWHERE = ' If git cannot make a worktree in that folder on this machine, name another for this run\'s worktrees: run this again with --in <folder>. Give the folder\'s full path, and try a new dot-folder inside the repository first, where agents write without asking the person.'

/** The folder this command's worktree goes in. --in names another for the rest of the run: a machine where git cannot use the repository's own must not stop the run. */
function treesFor(s) {
  if (flags.in === undefined) return treesDir(s)
  // a "~" the shell left alone, or a path relative to wherever lcw was run, would land the worktrees somewhere nobody meant
  if (!path.isAbsolute(flags.in)) fail(`--in takes a folder's full path, not ${JSON.stringify(flags.in)}. Nothing was changed.`)
  const dir = path.resolve(flags.in)
  if (dir !== treesDir(s) && dir !== ownTrees(s)) goAhead(`This run's worktrees go in ${dir} from now on, not ${ownTrees(s)}; --in is meant for where git cannot make one there.`)
  return dir
}

const worktreeRefused = (root, e, dir) => {
  try { git(root, 'rev-parse', '--git-dir') } catch { return 'lcw worktree needs a git repository, and this folder is not in one: run git init, or work in a repository. Nothing was changed.' }
  return `git could not make the worktree${dir ? ` ${dir}` : ''}: ${firstLine(e)}. Nothing was changed.${dir ? ELSEWHERE : ''}`
}
const branchExists = (root, branch) => { try { git(root, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`); return true } catch { return false } }

/** Keeps a worktree inside the main checkout out of its git status. */
function excludeTree(root, real) {
  const rel = path.relative(fs.realpathSync(root), path.dirname(real)).split(path.sep).join('/')
  if (rel.startsWith('..') || path.isAbsolute(rel)) return
  const line = rel ? `${rel}/` : `/${path.basename(real)}/`
  const exclude = path.resolve(root, git(root, 'rev-parse', '--git-path', 'info/exclude'))
  fs.mkdirSync(path.dirname(exclude), { recursive: true })
  const text = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : ''
  if (!text.split('\n').includes(line)) fs.appendFileSync(exclude, `${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`)
}

/** A new worktree on a new branch, or again on one there is, kept out of the main checkout's git status, where lcw finds this run. Returns its real path. */
function addWorktree(run, dir, branch, from, again = false) {
  const root = run.state.repoRoot
  forgetMissing(root, dir)
  const had = branchExists(root, branch)
  try { git(root, 'worktree', 'add', '-q', ...(again ? [dir, branch] : ['-b', branch, dir, ...(from ? [from] : [])])) } catch (e) {
    // git makes the branch before it finds the folder unusable; one that was there already is not lcw's to delete
    if (!had && branchExists(root, branch)) try { git(root, 'branch', '-D', branch) } catch {}
    throw e
  }
  const real = fs.realpathSync(dir)
  excludeTree(root, real)
  writeJson(placeFile(home(), real), { runDir: run.dir })
  return real
}

/**
 * The files the given waves have changed, each over its review range, so not what it took in: a fix planned in a later
 * wave had better not need one. A wave at merging, or shipped and held for its merge, counts only for what the next wave's cut
 * lacks of it: its head is settled, and a shipped one's review range is empty once the sweep's branch has moved to it.
 */
function changedFiles(s, waves) {
  const cut = cutFrom(s, waves)
  const by = new Map()
  for (const w of waves) {
    if (!w.after || !w.branch) continue
    const { rev, dots } = (w.step === 'merging' || w.status === 'shipped') && cut ? { rev: cut, dots: '...' } : rangeFrom(s, w)
    for (const f of git(s.repoRoot, 'diff', '--name-only', `${rev}${dots}refs/heads/${w.branch}`).split('\n').filter(Boolean)) by.set(f, [...(by.get(f) ?? []), w.n])
  }
  const files = [...by].sort(([a], [b]) => a.localeCompare(b)).map(([f, ns]) => `  ${f} (wave ${ns.join(', ')})`)
  return [files.length ? 'files the open waves have changed:' : 'files the open waves have changed: none', ...files]
}

/** What a Build's move to a later stage lacks; a move back lacks nothing. */
function moveLacks(s, stage) {
  const from = STAGES.indexOf(s.stage)
  const to = STAGES.indexOf(stage)
  if (to <= from) return []
  const lacks = to > from + 1 ? [`a Build goes one stage at a time, and ${STAGES[from + 1]} is next`] : []
  if (stage !== 'Review' && stage !== 'Ship') return lacks
  const open = openTasks(s)
  if (open.length) lacks.push(`tasks still open: ${open.join(', ')}`)
  if (stage !== 'Ship') return lacks
  const failed = unsettled(s)
  if (failed.length) lacks.push(`requirements not passed: ${failed.join(', ')}`)
  if (!s.requirements.length) lacks.push('no requirement is on record, so nothing was judged')
  return lacks
}

function finishLacks(s) {
  const open = openTasks(s)
  const failed = unsettled(s)
  return [
    ...(s.stage === 'Ship' ? [] : [`it is in ${s.stage}, and a Build finishes only from Ship`]),
    ...(open.length ? [`tasks still open: ${open.join(', ')}`] : []),
    ...(failed.length ? [`requirements not passed: ${failed.join(', ')}`] : []),
  ]
}

/** What a Build's move leaves on record: a stage entered by a bypass, until it is entered without one, and when it first got to Review. */
function recordEntry(s, stage, bypass) {
  // a run from before this was recorded may stand in Review or Ship already, reviewed at a time nothing tells: as for a wave
  const reviewed = s.stage === 'Review' || s.stage === 'Ship'
  if (reviewed || STAGES.indexOf(stage) >= STAGES.indexOf('Review')) s.firstReviewAt ??= reviewed ? 0 : now()
  if (stage !== 'Review' && stage !== 'Ship') return
  const others = (s.forced ?? []).filter((x) => x !== stage)
  if (bypass) s.forced = [...others, stage]
  // a move into Ship that is not refused settles a bypassed entry into Review too
  else if (s.forced) s.forced = stage === 'Ship' ? [] : others
}

/** What entering a stage does to the run itself. */
function enterStage(s, stage) {
  if (!withYou(stage) || !withYou(s.stage)) s.begun = true
  s.stage = stage
  s.stageSince = now()
  s.approval = null // asked for the playback of this Brainstorm only
  s.milestone = null // the build sets it again for each milestone it launches
  delete s.waits
  if (s.status === 'paused') return // a pause holds until resume, whatever the stage
  if (withYou(stage)) s.status = 'with-you'
  else s.status = 'running'
  s.pausedReason = null
  s.pausedAt = null
}

/** lcw stage for one of a sweep's open waves: its own stage, and the run's stage follows the newest open wave. */
function waveStage(run, wave, stage) {
  // already there: a repeat must not clear its step or checked head, and is no way to settle how the stage was entered
  if (wave.stage === stage) {
    const again = stage === 'Ship' ? stillHeld(run.state, wave)
      : stage === 'Review' && wave.forced?.includes('Review') ? [`It was entered by a bypass, so the hook still holds this wave: go back with \`lcw stage Build --wave ${wave.n}\`, then \`lcw stage Review --wave ${wave.n}\` again.`] : []
    return out(`wave ${wave.n} stage ${stage}`, ...again)
  }
  if (stage === 'Review' || stage === 'Ship') adviseRange(run.state, wave)
  const past = stage === 'Review' ? intoReview(run.state, wave) : stage === 'Ship' && throughDoor(run.state, wave, 'Ship')
  const { early, apply, checked } = stageMove(run, wave, stage, past)
  if (stage === 'Ship' && !checked && !landsNothing(run.state, wave)) goAhead(`No final checks are on record for wave ${wave.n}. The whole suites run in Review, before anything is pushed: lcw stage Review --wave ${wave.n}, then lcw wave step "final checks" --wave ${wave.n}.`)
  const passedOn = stage === 'Ship' && checked ? [`wave ${wave.n}'s final checks passed at ${checked}`] : []
  const stands = wave.stage === 'Ship' ? [verdictsStand(wave)] : []
  const noFix = stage === 'Build' && wave.stage === 'Plan' && !(wave.requirements ?? []).length && !wave.dropped
    ? `note: wave ${wave.n} has no fix recorded. Record each fix it builds (lcw req add F<id> "<recipe in a line>" --wave ${wave.n}), or the sweep counts it as 0 fixed and its review has nothing to give a verdict on. A wave that only writes closures records them as an item for a reviewer to judge: lcw req add C1 "<the closures>" --wave ${wave.n}.`
    : null
  change(run, `wave ${wave.n} stage: ${stage}${early ? `; ${early}` : ''}`, apply, wave)
  out(`wave ${wave.n} stage ${stage}`, ...passedOn, ...(early ? [early] : []), ...(noFix ? [noFix] : []), ...stands, ...(stage === 'Ship' ? stillHeld(run.state, wave) : []))
}

/** Moving an open wave to another stage: apply() makes the move, and early says what it does to a hunt round that is running. */
function stageMove(run, wave, stage, past = false) {
  // the round running now may read code this wave's review will change again, as a round started with it short of Ship would
  const sw = run.state.sweep
  const early = run.state.stage === 'Hunt' && wave.stage === 'Ship' && BUSY.includes(stage) && !(sw.early ?? []).includes(wave.n) && wave.queuedAtRound !== sw.round
    ? `round ${sw.round} is now an early one: wave ${wave.n} left Ship during it, so if it finds nothing to fix the sweep does not end on it: one more round follows once every open wave holds in Ship`
    : null
  // recorded checks count as the wave moves on, since the head they ran on is the one merging compares; a move back ends them.
  // Entering Ship says they passed, so no step is left running there
  const onward = WAVE_STAGES.indexOf(stage) > WAVE_STAGES.indexOf(wave.stage)
  const counts = onward && wave.checked && (wave.step === 'final checks' || wave.step === 'closures') && (stage !== 'Ship' || ranOnItsWork(run.state, wave, wave.checked))
  const kept = counts ? { step: stage === 'Ship' ? null : 'final checks', checked: wave.checked, covered: wave.covered } : { step: null, checked: null, covered: null }
  const apply = (s) => {
    recordWaveEntry(wave, stage, past)
    if (early) (s.sweep.early ??= []).push(wave.n)
    if (stage === 'Review' && !wave.round) wave.round = 1 // a later round is raised by lcw wave round
    Object.assign(wave, { stage, stageSince: now(), milestone: null, ...kept })
    delete wave.unchecked
    if (!kept.checked) delete wave.passed
    delete wave.waits
    followWave(s, stage)
  }
  return { early, apply, checked: kept.checked }
}

/** The run's stage follows the wave that moved, except during a hunt round, which keeps Hunt. */
function followWave(s, stage) {
  const { stage: was, stageSince: since } = s
  enterStage(s, stage)
  if (was === 'Hunt') Object.assign(s, { stage: was, stageSince: since })
  mirror(s)
}

/** A wave goes forward into Review only with its tasks closed; from Ship it goes back freely. Says whether a bypass went past. */
function intoReview(s, wave) {
  const open = wave.stage === 'Plan' || wave.stage === 'Build' ? openTasks(wave) : []
  if (open.length) block(`Wave ${wave.n} cannot enter Review with tasks still open: ${open.join(', ')}. Nothing was changed.`, s, { wave, next: `Next: close them, then \`lcw stage Review --wave ${wave.n}\`.` })
  return open.length > 0
}

/**
 * The three ways on to landing, stage Ship, the merging step and wave shipped, ask the same, all in one refusal.
 * A wave with nothing to land is owed no review, so it goes from any stage. Says whether a bypass went past.
 */
function throughDoor(s, wave, door) {
  // a git that cannot say is not taken for nothing to land
  let answer
  const lands = () => (answer ??= (() => { try { return !landsNothing(s, wave) } catch { return true } })())
  const outside = door === 'shipped' ? wave.stage !== 'Ship' : wave.stage === 'Plan' || wave.stage === 'Build'
  const recorded = (wave.requirements ?? []).some((r) => r.status !== 'parked')
  const owed = (outside || !recorded) && lands()
  const open = openTasks(wave)
  const failed = unsettled(wave)
  // stage Ship publishes nothing yet, so only the two doors that land ask what would go along
  const left = door === 'Ship' ? [] : leftBehind(s, wave)
  // marking a wave with nothing to land shipped lands nothing, while merging is where its branch is pushed
  const carried = door === 'Ship' || (door === 'shipped' && !lands()) ? [] : carriedUnreviewed(s, wave)
  // said instead where every fix was taken out and its work is still there
  const unjudged = !recorded && owed && !left.length
  // what a wave builds after going ahead while it had nothing to land had no Review
  const skipped = door !== 'Ship' && !outside && wave.noReview && !wave.round && lands()
  const lacks = [
    ...(outside && owed ? [door === 'shipped' ? `a wave ships from Ship, and it is in ${wave.stage}` : `it is in ${wave.stage}, so it has not had its review`] : []),
    ...(skipped ? ['it has never been in Review'] : []),
    ...(open.length ? [`tasks still open: ${open.join(', ')}`] : []),
    ...(failed.length ? [`fixes not passed: ${failed.join(', ')}`] : []),
    ...(unjudged ? ['no fix is on record, so nothing was judged'] : []),
    ...(left.length ? [`every fix of it is parked or dropped, and it still changes ${left.slice(0, 5).join(', ')}${left.length > 5 ? ` and ${left.length - 5} more` : ''}`] : []),
    ...[false, true].flatMap((gone) => {
      const of = carried.filter((x) => emptied(x) === gone).map((x) => `wave ${x.n}`).join(' and ')
      return of ? [`it holds commits of ${of}${gone ? ' without what took them out again' : ', whose Review has not passed'}`] : []
    }),
  ]
  if (!lacks.length) return false
  const fix = failed.length ? ` Record each fix as its review found it, lcw req <id> pass|partial --by <its reviewer's agent id> --wave ${wave.n}, or take it out with lcw req <id> park|drop --wave ${wave.n}.` : ''
  const closures = unjudged ? ` A wave that only writes closures records them for a reviewer to judge: lcw req add C1 "<the closures>" --wave ${wave.n}.` : ''
  const taken = left.length ? ` A built fix is parked or dropped only once its commits are taken out (git revert) and that is read. Closures left over go on record as an item, lcw req add C1 "<the closures>" --wave ${wave.n}, for a reviewer to judge.` : ''
  const way = door === 'shipped' ? 'be marked shipped' : door === 'merging' ? 'go to merging' : 'enter Ship'
  const next = carried.length ? `Next: ${lands() ? carriedNext(s, wave, carried[0]) :`it has nothing to land, so close it with \`lcw wave shipped --wave ${wave.n}\`: nothing of it is pushed`}.`
    : left.length ? `Next: take those fixes' commits out in its worktree; closures that are left go on record for a reviewer, \`lcw stage Review --wave ${wave.n}\` then \`lcw req add C1 "<the closures>" --wave ${wave.n}\`.`
      : wave.stage === 'Ship' ? `Next: put that right, or go back with \`lcw stage Review --wave ${wave.n}\`.` : undefined
  block(`Wave ${wave.n} cannot ${way}: ${lacks.join('; ')}; nothing unreviewed goes to GitHub.${fix}${closures}${taken} Nothing was changed.`, s, { wave, next })
  return true
}

/** A sweep's open waves with work of their own whose Review has not passed; one git cannot tell of counts, as at the doors. */
const unreviewedOpen = (s) => (s.sweep.waves ?? []).filter((w) => {
  // at its final checks a wave may be carried, but no suite of its own is known to have passed until it enters Ship
  if (w.status !== 'running' || (w.stage === 'Ship' && passedReview(w))) return false
  try { return !landsNothing(s, w) } catch { return true }
})

/** The files a wave still changes although every fix it had is parked or dropped, with no passed closures to answer for them. */
function leftBehind(s, w) {
  const fixes = fixesOf(w)
  if ((!fixes.length && !w.dropped) || fixes.some((r) => r.status !== 'parked')) return []
  // the closures' reviewer read all the wave changes, and fails them for anything but closures and pages
  if ((w.requirements ?? []).some((r) => isClosures(r) && (r.status === 'pass' || r.status === 'partial') && !r.forced?.length)) return []
  return ownFiles(s, w)
}

/**
 * The open waves whose commits w holds before their Review has passed: told by their review ranges, and by their branches'
 * own logs for what a range leaves out, a later wave merged in or one merged into the sweep's branch by hand. What the
 * target branch holds is published already, and what landed with a wave is on record.
 */
function carriedUnreviewed(s, w) {
  const tip = tipOf(s, w)
  const target = targetRef(s)
  const published = target && hasCommit(s, target) ? [`^${target}`] : []
  // where merges are all there is, a clean one holds nothing, and logged() reads a resolved one
  const ranged = carriedBy(s, w, tip).filter((p) => p.work).map((p) => p.x)
  const logged = (x) => {
    if (!x.base || !branchExists(s.repoRoot, x.branch)) return false
    const beyond = new Set(git(s.repoRoot, 'rev-list', tip, `^${x.base}`, ...published, ...(x.landed ?? []).map((l) => `^${l.to}`)).split('\n'))
    return madeHere(s.repoRoot, x, tip).some((sha) => beyond.has(sha))
  }
  return s.sweep.waves.filter((x) => x !== w && x.status !== 'queued' && (emptied(x)
    // one closed empty has nothing left to judge, only to be held whole
    ? logged(x) && bringIn(s, x, w.branch) !== null
    : !passedReview(x) && (ranged.includes(x) || logged(x))))
}

const emptied = (x) => x.status === 'shipped' && Boolean(x.empty)

/** What gets a carried wave out of the way. One that changes nothing is owed no review, and has none to pass. */
function carriedNext(s, w, x) {
  const command = bringIn(s, x, w.branch)
  const takeIn = command && bringInStep(x, w, command)
  if (emptied(x)) return takeIn
  if (x.status === 'shipped') {
    // a shipped wave takes verdicts and nothing else
    return unsettled(x).length || x.requirements?.some((r) => r.forced?.includes('verdict'))
      ? `put wave ${x.n} right first: ${nextStep(s, x)}`
      : `tell the person: wave ${x.n} shipped past a refusal and nothing recorded now puts that right, so how its commits go out is theirs to decide; \`lcw stop\` ends the sweep`
  }
  if (!landsNothing(s, x)) return `get wave ${x.n} through its Review first: ${nextStep(s, x)}`
  const close = `close wave ${x.n}, which changes nothing of its own: \`lcw wave shipped --wave ${x.n}\``
  return takeIn ? `${takeIn}; then ${close}` : close
}

/**
 * As recordEntry, for a wave, called before its stage changes. way: the stage it moves to, or merging or shipped;
 * past: whether that went past a refusal.
 */
function recordWaveEntry(wave, way, past) {
  // a wave from before this was recorded may have been reviewed already, at a time nothing tells: its reviewers all count
  if (wave.stage === 'Review' || wave.stage === 'Ship' || wave.round) wave.firstReviewAt ??= 0
  else if (way === 'Review' || past) wave.firstReviewAt ??= now()
  // only a wave with nothing to land gets from here to Ship unrefused
  else if ((wave.stage === 'Plan' || wave.stage === 'Build') && (way === 'Ship' || way === 'merging')) wave.noReview = true
  const names = way === 'merging' ? [...(wave.stage === 'Ship' ? [] : ['Ship']), 'merging'] : way === 'shipped' ? ['merging'] : way === 'Review' || way === 'Ship' ? [way] : []
  if (!names.length) return
  const others = (wave.forced ?? []).filter((x) => !names.includes(x))
  if (past) wave.forced = [...others, ...names]
  // as for a Build, a clean entry into Ship settles a bypassed entry into Review too
  // shipping asks all the other two doors do, so passing it unrefused puts right whatever got past them
  else if (wave.forced) wave.forced = way === 'shipped' || names.includes('Ship') ? [] : others
}

/** Said on a move back out of Ship: work added now would otherwise enter it again on the earlier verdicts. */
const verdictsStand = (wave) => (wave ? `The verdicts stand: \`lcw req <id> todo --wave ${wave.n}\` for each fix this work changes.` : 'The verdicts stand: `lcw req <id> todo` for each requirement this work changes.')

/** What a wave the hook still holds is told, with the way to clear it. */
const stillHeld = (s, wave) => (notRight(wave) ? [`The hook still holds wave ${wave.n}, for ${holding(wave)}: ${nextStep(s, wave)}.`] : [])

/** What of a Build or a wave keeps the hook holding it. */
const holding = (of) => [...(anyForced(of) ? ['what went past a refusal'] : []), ...unsettled(of)].join(', ')

/** What finish says of the requirements still todo or failing, in the run's list and in each wave's. */
function leftOpen(s) {
  const lists = [s, ...(s.sweep?.waves ?? [])].map((w) => [w, unsettled(w)]).filter(([, ids]) => ids.length)
  if (!lists.length) return []
  const line = ([w, ids]) => w === s ? `  ${ids.join(', ')}`
    : w.status === 'running' ? `  wave ${w.n}, with --wave ${w.n}: ${ids.join(', ')}`
    : `  wave ${w.n}, shipped, so these stay as they are: ${ids.join(', ')}`
  return ['Still todo or failing, so the run\'s record does not show the person got these; tell them about each:', ...lists.map(line),
    ...(lists.some(([w]) => w === s || w.status === 'running') ? ['Record each one you have checked: lcw req <id> pass|failing, from this session, before it takes up another run.'] : [])]
}

/**
 * The branches a wave must hold, directly or through the wave before it: the sweep's own, which holds the shipped waves, and, stacked, every earlier
 * open wave's. Past an earlier wave still being planned or built, only the waves after it: everything beneath reaches w through that wave, once it is built.
 */
function takeIns(s, w) {
  if (merges(s)) return []
  if (independent(s)) return [s.branch]
  const earlier = openWaves(s).filter((x) => x.n < w.n && x.status === 'running')
  return [s.branch, ...earlier.slice(earlier.findLastIndex((x) => !isBuilt(x)) + 1).map((x) => x.branch)]
}
const isAncestor = (s, a, b) => { try { git(s.repoRoot, 'merge-base', '--is-ancestor', a, b); return true } catch { return false } }
const contains = (s, from, branch) => isAncestor(s, `refs/heads/${from}`, `refs/heads/${branch}`)
const missingFrom = (s, w) => takeIns(s, w).filter((b) => !contains(s, b, w.branch))
/** Whether a wave's branch holds all the work now on the branches it takes in. */
const hasTakenIn = (s, w) => missingFrom(s, w).length === 0
/** When the wave just before w does not itself hold everything beneath it, w must not take in or merge anything until it does: why, and which take-ins to run first. */
function lagging(s, w) {
  const earlier = openWaves(s).filter((x) => x.n < w.n && x.status === 'running')
  const prev = earlier.at(-1)
  if (!prev || !isBuilt(prev) || hasTakenIn(s, prev)) return null
  const first = earlier.slice(earlier.findLastIndex((x) => !isBuilt(x)) + 1).find((x) => !hasTakenIn(s, x))
  return { prev, first, why: `Wave ${prev.n}, the wave before wave ${w.n}, has not taken in the latest of ${lackedBy(s, prev)}`, how: `Run lcw wave take --wave ${first.n} first${first === prev ? '' : ', then each later wave in turn'}` }
}
/** The waves whose latest work w lacks, by number; the sweep's own branch stands for those that landed on it. */
function lackedBy(s, w) {
  const names = missingFrom(s, w).flatMap((b) => {
    const waves = s.sweep.waves.filter((x) => b === s.branch ? x.status === 'shipped' && contains(s, x.branch, b) && !contains(s, x.branch, w.branch) : x.branch === b)
    return waves.length ? waves.map((x) => `wave ${x.n}`) : [b]
  })
  return [...new Set(names)].join(' and ')
}
/** Whether a later wave has landed all of w's work, so nothing of it is left to check or to land. */
const nothingLeft = (s, w) => !merges(s) && Boolean(w.landed?.length) && contains(s, w.branch, s.branch)
/**
 * Says where w lacks work it takes in. on: the commit its final checks ran on, which may hold what w lacks. landing: at its final checks
 * or as it lands, the only times this is said of a wave built on no other, and only where it holds work of its own.
 */
function adviseRange(s, w, on = w.checked, landing = false) {
  if (nothingLeft(s, w) || (atEnd(s) && (!landing || contains(s, w.branch, s.branch)))) return
  const missing = missingFrom(s, w)
  if (missing.length) {
    const said = on && missing.every((b) => isAncestor(s, `refs/heads/${b}`, on)) ? 'reviewed' : 'reviewed or checked'
    goAhead(`Wave ${w.n} has not taken in the latest of ${lackedBy(s, w)}, so the later fixes there are not in what is ${said}; lcw wave take --wave ${w.n} takes them in.`)
  }
}

/** What a landing wave frees, said at the moment a hold on its files lifts: the queued waves and why each waits, or that nothing is queued. */
function queuedLine(s, n) {
  const queued = (s.sweep?.waves ?? []).filter((x) => x.status === 'queued')
  if (!queued.length) return `nothing is queued: a fix kept back to stay off wave ${n}'s files can be queued and started now (lcw wave add, lcw wave start)`
  return `queued: ${queued.map((x) => `wave ${x.n}${x.waits ? ` (waits: ${x.waits})` : ''}`).join(', ')}. Wave ${n} has landed: see whether ${independent(s) && queued.length > 1 ? 'any of them can start now (lcw wave start --wave <n>)' : `wave ${queued[0].n} can start now (lcw wave start)`}`
}

const runningTasks = (w) => (w.tasks ?? []).filter((t) => t.status === 'running').map((t) => t.id)
const notIncluded = (where) => (many) => `what ${many ? 'their agents commit' : 'its agent commits'} later is not ${where}`
function goAheadPastRunning(w, then) {
  const ids = runningTasks(w)
  const many = ids.length > 1
  if (ids.length) goAhead(`Wave ${w.n}'s ${many ? 'tasks' : 'task'} ${ids.join(', ')} ${many ? 'are' : 'is'} still marked running; ${then(many)}.`)
}
const tipOf = (s, w) => git(s.repoRoot, 'rev-parse', `refs/heads/${w.branch}`)

/**
 * How many commits `commit` holds that are a wave's own: outside the sweep's branch and where it was cut, and, for a wave
 * built on the ones before it (stacked, or cut from another wave before they stopped being), outside every earlier open wave.
 */
function ownCount(s, w, commit) {
  const built = !independent(s) || (!merges(s) && w.after !== s.branch)
  const earlier = built ? openWaves(s).filter((x) => x.n < w.n && x.status === 'running').map((x) => `refs/heads/${x.branch}`) : []
  const others = [`refs/heads/${s.branch}`, ...(independent(s) && w.base ? [w.base] : []), ...earlier]
  return Number(git(s.repoRoot, 'rev-list', '--count', commit, ...others.map((o) => `^${o}`))) || landedUnrecorded(s, w, commit)
}

/**
 * The commits up to `commit` that the wave made and the sweep's branch already holds with no record of a landing, as after a merge
 * by hand: the branch's log knows which ones were made on it, so a wave is not taken for empty because its work has landed.
 */
function landedUnrecorded(s, w, commit) {
  return w.landed?.length ? 0 : madeHere(s.repoRoot, w, commit).filter((sha) => isAncestor(s, sha, `refs/heads/${s.branch}`)).length
}

/**
 * The files a wave changes of its own, by content, so that commits a revert took out leave nothing: what differs between
 * its tip and what it stands on, which is where it parts from each branch beneath it, never that branch's tip. A later wave
 * is not beneath, since one holding this wave would leave it nothing: so a later wave merged into this one by hand counts
 * as this one's work, though it is not.
 */
function ownFiles(s, w) {
  const tip = tipOf(s, w)
  const later = s.sweep.waves.filter((x) => x.n > w.n).map((x) => x.branch)
  const beneath = [w.after, s.branch, ...earlierOpen(s, w)].filter((b) => b && !later.includes(b)).map((b) => `refs/heads/${b}`)
  const refs = [...beneath, targetRef(s)].filter((ref) => ref && hasCommit(s, ref))
  const parts = [...new Set(refs.flatMap((ref) => git(s.repoRoot, 'merge-base', '--all', ref, tip).split('\n')))]
  const stands = git(s.repoRoot, 'merge-base', '--independent', ...parts).split('\n').reduce((a, b) => joined(s, a, b))
  return git(s.repoRoot, 'diff', '--name-only', '--no-renames', stands, tip).split('\n').filter(Boolean)
}

/** Whether a wave has nothing to land: no commit of its own, or, by content, no change of its own. */
function landsNothing(s, w) {
  const tip = tipOf(s, w)
  const made = madeHere(s.repoRoot, w, tip)
  const landedOn = [`refs/heads/${s.branch}`, targetRef(s)].filter((ref) => ref && hasCommit(s, ref))
  const unlanded = made.length ? new Set(git(s.repoRoot, 'rev-list', `${w.base}..${tip}`, ...landedOn.map((ref) => `^${ref}`)).split('\n')) : new Set()
  // work an earlier wave has taken into its own branch before it landed is still this wave's, though the count leaves it out
  const taken = (sha) => unlanded.has(sha) && earlierOpen(s, w).some((b) => isAncestor(s, sha, `refs/heads/${b}`))
  if (made.some(taken)) return false
  if (ownCount(s, w, tip) === 0) return true
  // without the branch's log, work that has landed cannot be told from work taken out again
  if (!w.base) return false
  // landed work leaves no difference either, and is not nothing
  return made.every((sha) => unlanded.has(sha)) && !ownFiles(s, w).length
}

const earlierOpen = (s, w) => openWaves(s).filter((x) => x.n < w.n && x.status === 'running').map((x) => x.branch)

/** A wave with every fix dropped or parked and nothing of its own, which has nothing to land however long it stays open. */
const willLandNothing = (s, w) => (w.dropped ?? 0) + fixesOf(w).filter((r) => r.status === 'parked').length >= fixesIn(w) && landsNothing(s, w)

/** Whether a wave that was empty when it got to merging holds work now, which no checks on its record ran on. */
const unrecorded = (s, w) => tipOf(s, w) !== w.mergingAt && !landsNothing(s, w) && !(w.checked && ranOnItsWork(s, w, w.checked))

/** Whether checks run on `commit` ran on any of the wave's work; a commit gone from the repository cannot say, and sinceChecks reports it. */
const ranOnItsWork = (s, w, commit) => !hasCommit(s, commit) || ownCount(s, w, commit) > 0

/** Whether the commit checks ran on holds work of wave x that is in neither the branch waves land on, as known here, nor `landing`. */
function ranWith(s, checked, x, landing) {
  if (!hasCommit(s, checked)) return false
  const target = merges(s) ? targetRef(s) : null
  const landed = [`refs/heads/${s.branch}`, ...(target && hasCommit(s, target) ? [target] : [])]
  return Number(git(s.repoRoot, 'rev-list', '--count', git(s.repoRoot, 'merge-base', checked, `refs/heads/${x.branch}`), `^${landing}`, ...landed.map((r) => `^${r}`))) > 0
}

/** What a wave that lands is told where its final checks ran on other waves too, which have not landed: one run may cover several, which then land one at a time. */
function ranTogether(s, wave, checked, landing) {
  if (s.sweep.prs === 'stacked') return null
  // merged as it goes, a shipped wave lands only once its pull request merges
  const others = openWaves(s).filter((x) => x !== wave && (merges(s) ? branchExists(s.repoRoot, x.branch) : x.status === 'running') && ranWith(s, checked, x, landing)).map((x) => `wave ${x.n}`)
  if (!others.length) return null
  const many = others.length > 1
  const then = merges(s) ? `wave ${wave.n} lands without ${many ? 'them' : 'it'} unless ${many ? 'they land' : 'it lands'} first, and no test ran on that code as it stands`
    : `until ${many ? 'they have' : 'it has'}, ${s.branch} holds code no test ran on as it stands`
  return `Wave ${wave.n}'s final checks ran with ${others.join(' and ')} merged in, which ${many ? 'have' : 'has'} not landed: ${then}.`
}

const passedFinal = (w) => (w.step === 'merging' || (w.stage === 'Ship' && !w.step)) && Boolean(w.checked) && !w.unchecked

/** What each command on the way to landing says of a wave with no passed final checks on record. unchecked: 'none' or 'unfinished'. */
function noChecks(s, n, unchecked, landed) {
  const found = unchecked === 'unfinished' ? `final checks were started for wave ${n} and no pass is on record` : `no final checks are on record for wave ${n}`
  const then = atEnd(s) ? 'Nothing else tests this code until the pull request at the end of the sweep.'
    : landed ? 'It has landed and may be live: if no test has run on this code, run them now.' : 'What lands may go live, so if no test has run on this code, run them first.'
  // LCW's own merge has just held the charter's conditions, so only a merge found on GitHub is reminded of them
  return `${found}. ${then}${landed !== 'merged' && s.sweep.prs === 'merged' && !namesNone(checkNames(s.sweep.checks)) ? ' Checks your charter makes a condition of merging still bind you.' : ''}`
}

/** lcw wave step for a wave marked shipped with no passed checks: they can still be recorded, and its status and stage stay. */
function checksAfterShipping(run, wave, step, passing, leftOut) {
  const s = run.state
  if (step === 'final checks') {
    const checked = flags.at === undefined ? tipOf(s, wave) : ranOn(s, wave, flags.at)
    const covered = coveredBy(s, wave, checked)
    const missing = sinceChecks(s, { ...wave, checked, covered })
    const together = ranTogether(s, wave, checked, tipOf(s, wave))
    if (together) goAhead(together)
    change(run, `wave ${wave.n} step: final checks at ${checked}`, () => {
      Object.assign(wave, { step, checked, covered, unchecked: 'unfinished' })
      delete wave.passed
    }, wave)
    return out(`wave ${wave.n} step final checks at ${checked}`, ...(missing ? [missing] : []))
  }
  const started = wave.step === 'final checks' && wave.checked
  if (leftOut) goAhead(leftOut)
  const late = started && sinceChecks(s, wave)
  if (late) goAhead(late)
  if (!started) goAhead(noChecks(s, wave.n, wave.unchecked))
  change(run, `wave ${wave.n} step: merging${started ? ` at ${wave.checked}` : ', still with no final checks'}${passing ? `; passed on this machine: ${passing.join('; ')}` : ''}`, () => {
    if (!started) return
    wave.step = 'merging'
    delete wave.unchecked
    if (passing) keepPassed(wave, passing)
  }, wave)
  out(`wave ${wave.n} step merging${started ? ` at ${wave.checked}` : ''}`)
}

const hasCommit = (s, commit) => { try { git(s.repoRoot, 'rev-parse', '-q', '--verify', `${commit}^{commit}`); return true } catch { return false } }

/** Whether a commit is on this machine, or is once `branch` has been fetched. */
function broughtHere(s, commit, branch) {
  if (hasCommit(s, commit)) return true
  fetchBranch(s, branch)
  return hasCommit(s, commit)
}

/** The wave's own commit that checks run on `commit` covered: where the two part. */
const coveredBy = (s, w, commit) => git(s.repoRoot, 'merge-base', commit, `refs/heads/${w.branch}`)

const DOCUMENT = /\.(md|mdx|markdown|txt|rst|adoc)$/i
// dependencies and builds, for all their extension
const isDocument = (file) => DOCUMENT.test(file) && !/(^|\/)(requirements|CMakeLists)\.txt$/.test(file)

/**
 * The advice where a wave's tip holds changes its final checks did not run on, else null: also where none are on record.
 * A file is named when the tip differs in it both from the wave's commit the checks covered, so that what a combined run
 * held of other waves is not, and from the checked commit, so that what that already held is not either.
 */
function sinceChecks(s, w) {
  if (!w.checked) return null
  const again = mergeNeedsPass(s) ? 'lcw merge counts no pass recorded here for them now, whatever changed: run again those that run on this machine; those GitHub runs are read from the pull request by lcw merge --wait.'
    : 'Run them again if code changed; a comment, or a merge that needed no hand, is no reason.'
  // a commit only a throwaway worktree held goes once git prunes it
  if (![w.checked, w.covered].filter(Boolean).every((c) => hasCommit(s, c))) return `Wave ${w.n}'s final checks ran on ${w.checked}, which is gone from the repository, so what changed since cannot be listed. ${again}`
  const tip = tipOf(s, w)
  const files = changedSince(s, w, tip)
  if (!files.length) return null
  return `Wave ${w.n}'s final checks ran on ${w.checked}, and ${listed(s, w, files, tip)} changed since. ${again}`
}

/** The files `tip` holds changes of that wave w's final checks did not run on, as sinceChecks says, code first: five documents named must not hide the one code file behind them. */
function changedSince(s, w, tip) {
  const differ = (from) => git(s.repoRoot, 'diff', '--name-only', '--no-renames', from, tip).split('\n').filter(Boolean)
  const unchecked = new Set(differ(w.checked))
  return differ(w.covered ?? w.checked).filter((f) => unchecked.has(f)).sort((a, b) => isDocument(a) - isDocument(b))
}

function listed(s, w, files, tip) {
  const short = (c) => git(s.repoRoot, 'rev-parse', '--short', c)
  return `${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more (git diff --name-only ${short(w.covered ?? w.checked)}..${short(tip)})` : ''}`
}

/** Why the wave's final checks are not checks of `head`: a file changed since, a document too, since tests may read it, or the two cannot be compared. Else null. */
function passStale(s, w, head) {
  if (head === w.checked) return null
  const on = w.checked.slice(0, 9)
  if (!head) return `${on}, and gh did not give the head to compare with it`
  if (![w.checked, w.covered].filter(Boolean).every((c) => hasCommit(s, c))) return `${on}, which is gone from the repository, so what changed since cannot be listed`
  if (!broughtHere(s, head, w.branch)) return `${on}, and the head ${head.slice(0, 9)} is not on this machine to compare with it`
  const files = changedSince(s, w, head)
  return files.length ? `${on}, and ${listed(s, w, files, head)} changed since` : null
}

/** The commit lcw wave step "final checks" --at names, which must hold some of the wave's own work. */
function ranOn(s, w, at) {
  let commit
  // HEAD typed in a worktree means that worktree's head; a folder outside the repository has no say
  let where = s.repoRoot
  const gitDir = (d) => git(d, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  try { if (gitDir(cwd) === gitDir(s.repoRoot)) where = cwd } catch {}
  try { commit = git(where, 'rev-parse', '-q', '--verify', `${at}^{commit}`) } catch { fail(`No commit ${at} in this repository. Nothing was changed.`) }
  if (isAncestor(s, tipOf(s, w), commit)) return commit
  // the wave's own: past where it was cut, and past what its review range is measured from
  const before = [rangeFrom(s, w).rev, w.base].filter(Boolean).map((b) => `^${b}`)
  if (!Number(git(s.repoRoot, 'rev-list', '--count', '--no-merges', coveredBy(s, w, commit), ...before))) fail(`${commit} holds none of wave ${w.n}'s commits, so checks run on it did not cover the wave. Nothing was changed.`)
  return commit
}

/** A wave's items that are fixes: its closures are judged like them and counted as none. */
const fixesOf = (w) => (w.requirements ?? []).filter((r) => !isClosures(r))

/** The fixes a wave holds: the count it was queued with, or more once findings joined it on the way. */
const fixesIn = (x) => Math.max(x.fixes ?? 0, fixesOf(x).length + (x.dropped ?? 0))

const fixesHeld = (sw) => sw.waves.reduce((n, x) => n + fixesIn(x), 0)

const itemLine = (x) => `${x.id} [${x.status}] ${x.title ?? x.name}`
// a shipped wave's worktree is named here alone, and the clean-up at the sweep's end goes by it
const waveLine = (x) => `${x.n} [${x.status}] ${fixesIn(x)} fixes  branch: ${x.branch ?? 'none yet'}  ${x.pr ? `PR #${x.pr} ${x.merged ? 'merged' : 'not merged'}` : x.empty ? 'empty, no PR' : x.landedWith ? `landed with wave ${x.landedWith}, no PR` : 'no PR'}${x.status === 'queued' && x.waits ? `  waits: ${x.waits}` : ''}${x.unchecked ? '  no final checks' : ''}${x.status === 'shipped' && x.worktree && fs.existsSync(x.worktree) ? `  worktree: ${x.worktree}` : ''}`

/** Whether the words after lcw wave only ask to see: nothing, list, or a wave's number. */
const showsWave = ([sub, ...more]) => !more.length && (sub === undefined || sub === 'list' || /^\d+$/.test(sub))
const showWave = (run, x) => out('waves:', `  ${waveLine(x)}`, ...(isOpenWave(run.state, x) ? waveStatus(run, x) : []))

/** A sweep's part of lcw status: the pull request choice, the round, each wave, each open wave's own records and its files. */
function sweepStatus(run) {
  const s = run.state
  const w = s.sweep
  return [
    `pull requests: ${PR_CHOICES[w.prs] ?? 'not chosen yet'}${s.branch ? `  into: ${sweepTarget(s) ?? 'the default branch'}` : ''}  round: ${w.round}${s.stage === 'Hunt' && w.early?.length ? ` (early: wave ${w.early.join(', ')} was short of Ship during it, so it cannot end the sweep)` : ''}  fixed: ${w.fixed}  ${w.partial ? `partly fixed: ${w.partial}  ` : ''}parked: ${w.parked}  dropped: ${w.dropped}`,
    'waves:', ...(w.waves.length ? w.waves.map((x) => `  ${waveLine(x)}`) : ['  none queued']),
    ...landedLast(w),
    ...openWaves(s).flatMap((x) => waveStatus(run, x)),
    // a hunt round reads its own worktree of every open wave's work; otherwise see latestWave
    ...(s.worktreesIn ? [`worktrees in: ${s.worktreesIn}`] : []),
    `latest work: ${s.stage === 'Hunt' && w.latest && fs.existsSync(w.latest) ? w.latest : latestWave(w)?.worktree ?? s.repoRoot}`,
    `folder: ${run.dir}`, `charter: ${run.dir}/charter.md`, `findings: ${run.dir}/findings.md`, `parked: ${run.dir}/parked.md`, `ledger: ${run.paths.ledger}`,
  ]
}

/** Stacked, the next pull request is based on the branch of the wave that landed last: said only where that is not the highest shipped. */
function landedLast(w) {
  const last = w.waves.find((x) => x.n === w.lastLanded)
  if (w.prs !== 'stacked' || !last || last.empty || !w.waves.some((x) => x.status === 'shipped' && x.n > last.n)) return []
  return [`landed last: wave ${last.n} (${last.branch}), the base of a stacked pull request`]
}

/** The wave whose worktree holds the latest work: the newest while it is open, else the one that landed last. */
function latestWave(w) {
  const held = w.waves.filter((x) => x.worktree && fs.existsSync(x.worktree))
  const newest = held.at(-1)
  return newest?.status === 'running' ? newest : held.find((x) => x.n === w.lastLanded) ?? newest
}

/** One open wave in lcw status: where it stands, where its work is, what its review reads, and its own lists. */
function waveStatus(run, x) {
  const where = [x.stage, x.step, x.round ? `round ${x.round}` : '', x.waiting ? 'waits on an answer' : '', x.waits ? `waits: ${x.waits}` : ''].filter(Boolean).join(', ')
  const dir = waveDir(run.dir, x.n)
  const { said, dots } = rangeFrom(run.state, x)
  return [
    `wave ${x.n}: ${where}  branch: ${x.branch}  worktree: ${x.worktree ?? 'none'}${x.checked && !x.unchecked ? `  final checks on: ${x.checked}` : ''}`,
    ...(x.landed ?? []).map((p) => `  review range, the part landed with wave ${p.with}: git diff ${p.from}${p.two ? '..' : '...'}${p.to}`),
    `  review range: git diff ${said}${dots}${x.branch}`,
    ...(x.also ?? []).map((one) => `  also, in another repository: ${one.branch} at ${one.commit}, to ${one.to} (${one.repo})`),
    `  plan: ${dir}/plan.md`, `  ledger: ${dir}/ledger.md`,
    '  tasks:', ...((x.tasks ?? []).length ? x.tasks.map((t) => `    ${itemLine(t)}`) : ['    none']),
    '  requirements:', ...((x.requirements ?? []).length ? x.requirements.map((r) => `    ${itemLine(r)}`) : ['    none']),
  ]
}

// where the hunt's worktree is, which a folder named since does not move, else where the next one goes
const latestDir = (s) => (s.sweep?.latest && fs.existsSync(s.sweep.latest) ? s.sweep.latest : `${treesDir(s)}/${s.name}-latest`)

/**
 * Removes the hunt's throwaway worktree, if there is one; says what became of it. It holds nothing of its own to lose,
 * but a build run or a session named <name>-latest may live at the same path: only a worktree detached at a commit the
 * hunt made (`also` is one it has just checked out) is removed.
 */
function dropLatest(s, also) {
  const dir = latestDir(s)
  if (!fs.existsSync(dir)) return null
  let commits
  try { commits = [...huntRefs(s).map((r) => git(s.repoRoot, 'rev-parse', r)), also].filter(Boolean) } catch (e) { return `worktree kept: ${dir}, because git could not read the repository's refs: ${firstLine(e)}` }
  let own = false
  try {
    let attached = true
    try { git(dir, 'symbolic-ref', '-q', 'HEAD') } catch { attached = false }
    own = !attached && commits.includes(git(dir, 'rev-parse', 'HEAD'))
  } catch (e) { return `worktree kept: ${dir}, because git could not read it: ${firstLine(e)}` }
  if (!own) return `worktree kept: ${dir}, because it is not the hunt's own worktree (detached at a commit of the hunt)`
  try { git(s.repoRoot, 'worktree', 'remove', '--force', dir) } catch (e) { return `worktree kept: ${dir}, because git would not remove it: ${firstLine(e)}` }
  return `worktree removed: ${dir}`
}

const huntRefs = (s) => git(s.repoRoot, 'for-each-ref', '--format=%(refname)', `refs/lcw/${s.name}/hunt-*`).split('\n').filter(Boolean)

/** Ends the sweep's hunts: removes the hunt's worktree and the refs that kept each round's commit; says what became of the worktree. */
function endHunts(s) {
  // a deleted repo folder has no hunt left to clear, and must not stop the run from being marked
  if (!fs.existsSync(s.repoRoot)) return null
  const said = dropLatest(s)
  try { for (const ref of git(s.repoRoot, 'for-each-ref', '--format=%(refname)', `refs/lcw/${s.name}/`).split('\n').filter(Boolean)) git(s.repoRoot, 'update-ref', '-d', ref) } catch {}
  return said
}

/**
 * A fresh detached worktree for hunt round `round` while waves are open: the newest open wave's tip with each earlier open
 * wave's merged in, committed only there, so probes read every wave's latest fixes and closures. On a conflict it
 * holds the newest wave's tip alone. Independent waves hold none of each other's work, so there it starts from the sweep's
 * branch, where the merged ones are, with no wave open too, and leaves out only a wave that conflicts. Its head is kept under refs/lcw/<name>/hunt-<round>, since the next round diffs
 * against it after this worktree is gone; the round before's ref stays too, for this round's own diff. Returns { dir, note }, or null when there is no such work yet.
 */
function freshLatest(s, round) {
  const was = dropLatest(s)
  if (was?.startsWith('worktree kept')) {
    if (was.includes('because git could not read it')) fail(`The folder at ${latestDir(s)} could not be read, so it is not known whether it is the hunt's worktree: ${was.split('because git could not read it: ')[1]}. Move or remove it, then try again. Nothing was changed.`)
    if (was.includes("not the hunt's own")) fail(`A folder that is not the hunt's sits at ${latestDir(s)}, where the hunt's worktree goes. Move or remove it, then try again. Nothing was changed.`)
    fail(`The hunt's worktree from the last round could not be refreshed: ${was}. Nothing was changed.`)
  }
  const open = openWaves(s)
  const newest = open.at(-1)
  // in a stacked sweep, only where a later wave landed ahead of an open one does the sweep's branch hold work the newest lacks
  const landed = independent(s)
    ? s.sweep.waves.some((x) => x.branch)
    : s.sweep.waves.some((x) => x.status === 'shipped' && open.some((o) => o.n < x.n) && !contains(s, x.branch, newest.branch))
  if (!open.length && !landed) return null
  if (landed) followDefault(s)
  const dir = latestDir(s)
  forgetMissing(s.repoRoot, dir)
  try { git(s.repoRoot, 'worktree', 'add', '-q', '--detach', dir, `refs/heads/${landed ? s.branch : newest.branch}`) } catch (e) { fail(`git could not make the worktree ${dir}: ${firstLine(e)}. Nothing was changed.`) }
  const real = fs.realpathSync(dir)
  excludeTree(s.repoRoot, real)
  const tip = git(real, 'rev-parse', 'HEAD')
  // this round diffs against the last round's commit, which may exist only there, so the two newest refs stay
  const kept = () => {
    const head = git(real, 'rev-parse', 'HEAD')
    const ref = `refs/lcw/${s.name}/hunt-${round}`
    git(s.repoRoot, 'update-ref', ref, head)
    for (const old of huntRefs(s)) if (old !== ref && old !== `refs/lcw/${s.name}/hunt-${round - 1}`) git(s.repoRoot, 'update-ref', '-d', old)
    return head
  }
  const lacks = []
  for (const x of landed ? open : open.slice(0, -1)) {
    try { git(real, 'merge-base', '--is-ancestor', `refs/heads/${x.branch}`, 'HEAD'); continue } catch {}
    try { git(real, '-c', 'user.name=LCW', '-c', 'user.email=lcw@localhost', 'merge', '--no-ff', '--no-edit', '--no-verify', '-q', `refs/heads/${x.branch}`) } catch (e) {
      let conflicted = ''
      try { conflicted = git(real, 'diff', '--name-only', '--diff-filter=U') } catch {}
      try { git(real, 'merge', '--abort') } catch {}
      if (!conflicted) {
        let head = tip
        try { head = git(real, 'rev-parse', 'HEAD') } catch {}
        const gone = dropLatest(s, head) ?? `worktree ${real} was already gone`
        fail(`git could not merge ${x.branch} into the hunt's worktree: ${firstLine(e)}. The stage was not changed; ${gone}.`)
      }
      if (landed) { lacks.push(x.n); continue }
      git(real, 'reset', '-q', '--hard', tip)
      kept()
      return { dir: real, note: `latest work: ${real}, with only wave ${newest.n}'s tip ${tip}, because merging wave ${x.n} into it conflicts; it lacks wave ${x.n}'s later work` }
    }
  }
  return { dir: real, note: `latest work: ${real}, at ${kept()}, holding ${landed ? `${s.branch} and ` : ''}every open wave's work${lacks.length ? ` but wave ${lacks.join(' and ')}'s, which conflicts` : ''}` }
}

/** A run's worktrees: a build's own, and in a sweep each wave's that is still there to remove. */
const worktreesOf = (s) => [...new Set([s.worktree, ...(s.sweep?.waves ?? []).map((w) => w.worktree)].filter(Boolean))]

/** Removes one of a run's worktrees when nothing in it would be lost, keeping its branch; says what became of it. */
function dropWorktree(s, wt) {
  if (!fs.existsSync(wt)) return `worktree ${wt} was already gone`
  const why = keepWorktree(s, wt)
  if (why) return `worktree kept: ${wt}, because ${why}`
  try { git(s.repoRoot, 'worktree', 'remove', wt) } catch (e) { return `worktree kept: ${wt}, because git would not remove it: ${firstLine(e)}` }
  return `worktree removed: ${wt}`
}

/** Why one of a run's worktrees must stay, or null when removing it loses nothing. */
function keepWorktree(s, wt) {
  const here = fs.realpathSync(cwd)
  if (inside(here, wt)) return 'this session is in it'
  if (sessionFolders().some((p) => inside(p, wt))) return 'an open Claude Code session is in it'
  try {
    // every untracked file, whatever status.showUntrackedFiles says: git worktree remove would delete them
    if (git(wt, 'status', '--porcelain', '--untracked-files=all')) return 'it has uncommitted or untracked files'
    const hidden = hiddenEdit(wt)
    if (hidden) return `git is told to ignore edits to ${hidden}, so removing it could lose them`
    // git worktree remove deletes ignored files, such as a .env, without asking. A wave's worktree is the sweep's own:
    // only its agents wrote there, so what it ignores (an environment, caches) can be made again and does not hold it
    const ofWave = (s.sweep?.waves ?? []).some((w) => w.worktree === wt)
    const ignored = ofWave ? [] : git(wt, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory').split('\n').filter(Boolean)
    if (ignored.length) return `it holds ignored files such as ${ignored.slice(0, 2).join(', ')}, so it is left for you`
    if (!branchesOf(s).map((b) => `refs/heads/${b}`).includes(git(wt, 'symbolic-ref', '-q', 'HEAD'))) return `it is not on the run's branch ${s.branch}`
  } catch (e) { return `git could not read it: ${String(e.stderr || e.message).trim().split('\n')[0]}` }
  return null
}

/**
 * The run a take or abandon names, re-checked at the click, in its lock: it must be of this repository, neither
 * finished nor stopped, shown by no session for 15 minutes, and its driving session's Claude Code no longer running;
 * take also needs a session that drives no other run.
 */
function namedRun() {
  const id = rest[0] || fail(`Usage: lcw ${command} <runId>`)
  if (command === 'take' && !sessionId) fail('lcw take needs a session: add --session <id>.')
  return runOf(runsDir(home(), repoKey(mainCheckout(cwd))), id) || fail(`No run ${id} in this repository. Nothing was changed.`)
}

function checkClaim(run) {
  const s = run.state
  if (s.status === 'finished' || s.status === 'stopped') fail(`Run ${s.id} is ${s.status}. Nothing was changed.`)
  const driverPid = readJson(sessionFile(home(), s.driver ?? ''))?.claudePid
  const driverAlive = claudeAlive(driverPid)
  // /clear or an account switch starts a new session id in the same Claude Code process: that process is this session's own, not another's
  const sameClaude = driverAlive && driverPid === readJson(sessionFile(home(), sessionId))?.claudePid
  const ago = now() - lastShown(run.paths)
  if (!sameClaude && ago < SHOWN_WITHIN_MS) fail(`Run ${s.id} was shown by a session ${ageText(ago)} ago, so it may still be open there. Nothing was changed.`)
  if (s.driver && s.driver !== sessionId && driverAlive && !sameClaude) fail(`Run ${s.id} is driven by a Claude Code session that is still open. Nothing was changed.`)
  run.from = s.driver // before adopt makes this session the driver
  const mine = command === 'take' ? open(readJson(sessionFile(home(), sessionId))?.runDir) : null
  if (mine && mine.dir !== run.dir) fail(`This session drives run ${mine.state.id}. Nothing was changed.`)
}

const WHOLE_SUITE = /\b(full|whole|entire)\s+(test\s+)?suites?\b|\ball\s+(the\s+)?(tests|suites)\b/i
const WHOLE_SUITE_NOTE = 'note: the whole suites run once, at the end of Review (stages/review.md); a milestone check runs the tests of the packages it touched (stages/plan.md). Keep this task only if it makes them faster, or nothing smaller can check it.'

// a parked fix leaves the parked count once, whether its question is used or it is taken up or dropped first
function unpark(s, id) {
  const gone = (s.sweep.unparked ??= [])
  if (gone.includes(id)) return
  s.sweep.parked = Math.max(0, s.sweep.parked - 1)
  gone.push(id)
}

/** Whether some wave holds this fix parked for the person, not taken up by a later one. */
const hasParked = (s, id) => s.sweep.waves.some((w) => w.requirements?.some((r) => r.id === id && r.status === 'parked' && !r.takenBy))
const noParked = (id, q) => `No wave has a parked fix ${id}, so using question ${q} takes nothing off the parked count.`

/** The shipped wave whose worktree this is run in: a late worker there names no --wave, and its task must not land in another wave's list. */
function shippedHere(s) {
  let here = cwd
  try { here = fs.realpathSync(cwd) } catch {}
  return s.sweep?.waves.find((w) => w.status === 'shipped' && w.worktree && inside(here, w.worktree)) ?? null
}

// the words lcw task and lcw req take for a state, and the other plain forms of each, which have one meaning there
const STATE_WORDS = { task: ['todo', 'running', 'done', 'parked', 'dropped'], req: ['todo', 'pass', 'failing', 'partial', 'park', 'drop', 'rename'] }
const OTHER_WORDS = {
  task: { doing: 'running', 'in-progress': 'running', drop: 'dropped', park: 'parked' },
  req: { fail: 'failing', failed: 'failing', fails: 'failing', passed: 'pass', passes: 'pass', dropped: 'drop', parked: 'park' },
}
const isState = (cmd, word) => STATE_WORDS[cmd].includes(word) || Object.hasOwn(OTHER_WORDS[cmd], word)

/** The words after task or req as lcw takes them, from "T1 done" typed as one word, "done T1", "T1 add <title>" or another form of a state. */
function listWords(cmd, typed) {
  let words = typed
  // zsh does not split a variable that holds both
  const pair = /^(\S+)\s+(\S+)$/.exec(words[0] ?? '')
  if (pair && (isState(cmd, pair[1]) || isState(cmd, pair[2]))) words = [pair[1], pair[2], ...words.slice(1)]
  if (words.length === 2 && isState(cmd, words[0]) && !isState(cmd, words[1])) words = [words[1], words[0]]
  if (words[1] === 'add' && words[0] !== 'add') words = ['add', words[0], ...words.slice(2)]
  if (words.length < 2 || words[0] === 'add' || !Object.hasOwn(OTHER_WORDS[cmd], words[1])) return words
  return [words[0], OTHER_WORDS[cmd][words[1]], ...words.slice(2)]
}

/** Whether those words only ask to see: none, list, or one id. */
const showsItems = (cmd, [first, ...more]) => !more.length && (first === undefined || (first !== 'add' && !isState(cmd, first) && !/\s/.test(first)))

function showItems(run, cmd, field, id) {
  const s = run.state
  moveOldWave(s)
  const here = flags.wave === undefined && isSweep(s) ? waveHere(s) : null
  const waves = Array.isArray(here) ? here : [waveOf(s, { shipped: true })]
  const linesOf = (of, named) => of.flatMap((w) => ((w ?? s)[field] ?? []).filter((x) => id === undefined || x.id === id)
    .map((x) => `${named ? `wave ${w.n}: ` : ''}${itemLine(x)}`))
  let lines = linesOf(waves, waves.length > 1)
  // a shipped wave is no longer among the open ones, and its lists are still asked for
  if (!lines.length && flags.wave === undefined && isSweep(s)) lines = linesOf(s.sweep.waves.filter((w) => w.status === 'shipped'), true)
  if (!lines.length && id !== undefined) fail(`No such item: ${id}`)
  out(...(lines.length ? lines : [`no ${field}`]))
}

const VERDICTS = ['pass', 'failing', 'partial']

/** Puts or takes off the mark that something of this item went past a refusal. */
function markForced(item, what, on) {
  const rest = (item.forced ?? []).filter((x) => x !== what)
  if (on) item.forced = [...rest, what]
  else if (rest.length) item.forced = rest
  else delete item.forced
}

/** A verdict is a reviewer's, given from Review on. What the ledger's line adds, and whether a bypass went past. */
function asReviewed(s, wave, id, status) {
  const of = wave ?? s
  const early = of.status !== 'shipped' && of.stage !== 'Review' && of.stage !== 'Ship'
  const who = flags.by === undefined ? null : reviewerOf(s, flags.by, { sessionId, since: of.firstReviewAt })
  const lacks = [
    ...(early ? [`a verdict is given from Review on, and ${wave ? `wave ${wave.n}` : isSweep(s) ? 'the sweep' : 'the build'} is in ${of.stage}`] : []),
    ...(!who ? ['no reviewer is named, with --by <its reviewer\'s agent id>'] : who.ok ? [] : [who.why]),
  ]
  // too early, the way on is the stage's; else it is the reviewer this command lacks
  const next = early ? undefined : `Next: \`lcw req ${id} ${status} --by <its reviewer's agent id>${wave ? ` --wave ${wave.n}` : ''}\`.`
  if (lacks.length) block(`LCW: refused to record ${id} as ${status}: ${lacks.join('; ')}.`, s, { wave, next })
  return { by: who?.ok ? ` by ${flags.by}${who.unchecked ? ', reviewer not checked' : ''}` : '', forced: lacks.length > 0 }
}

/** Since a Build's first Review, a requirement is dropped or reworded only on the person's own words. */
function onTheirWord(s, id, verb) {
  const since = s.firstReviewAt ?? (s.stage === 'Review' || s.stage === 'Ship' ? s.stageSince : undefined)
  // in a wave a drop or a rewording is never refused
  if (isSweep(s) || since === undefined) return { note: '', forced: false }
  const found = flags.words ? saidSince(s, flags.words, since, sessionId) : { ok: false, why: '--words quotes none of them' }
  if (!found.ok) {
    block(`LCW: refused to ${verb} ${id}: since its review began, a requirement is dropped or reworded only on the person's own words, and ${found.why}.`, s,
      { next: `Next: \`lcw req ${id} ${verb}${verb === 'rename' ? ' "<name>"' : ''} --words "<their words>"\`, once they have said it.` })
    return { note: '', forced: true }
  }
  // the person and the Whip judge whether these words ask for this
  const text = found.said.text.replace(/\s+/g, ' ').trim()
  return { note: `; on the person's words, ${new Date(found.said.at).toISOString()}: "${text.length > 300 ? `${text.slice(0, 300)}...` : text}"`, forced: false }
}

function listItem(cmd, field, statuses, make) {
  const run = need()
  rest = listWords(cmd, rest)
  if (showsItems(cmd, rest)) return showItems(run, cmd, field, rest[0] === 'list' ? undefined : rest[0])
  const queued = rest[0] === 'add' && flags.wave !== undefined && run.state.sweep?.waves.find((w) => w.status === 'queued' && String(w.n) === flags.wave)
  if (queued) fail(`Wave ${queued.n} is queued and has not started, so it has no ${field} yet: once lcw wave start has started it, lcw ${cmd} add ... --wave ${queued.n}${cmd === 'req' ? `; lcw wave size <fixes> --wave ${queued.n} changes how many fixes it holds` : ''}. Nothing was changed.`)
  // each started wave keeps its own lists; --wave may name a shipped one, whose parked fixes can be dropped and late tasks closed
  const closing = cmd === 'task' && rest[0] !== 'add' && ['done', 'dropped'].includes(rest[1])
  const wave = (closing && flags.wave === undefined && shippedHere(run.state)) || waveOf(run.state, { shipped: true })
  const list = wave ? (wave[field] ??= []) : run.state[field]
  const of = wave ?? undefined
  // a shipped wave still takes the verdict that holds it: none, a failing one, or one that went past a refusal
  const judging = cmd === 'req' && VERDICTS.includes(rest[1]) ? list.find((x) => x.id === rest[0]) : null
  const again = judging && (judging.forced?.includes('verdict') || judging.status === 'todo' || judging.status === 'failing')
  if (wave && wave.status !== 'running' && !closing && !again && !(cmd === 'req' && rest[1] === 'drop')) {
    const parked = cmd === 'req' && list.find((x) => x.id === rest[0] && x.status === 'parked' && !x.takenBy)
    fail(`Wave ${wave.n} has shipped, so its ${cmd === 'task' ? 'tasks can only be marked done or dropped' : 'requirements stay as they are'}.${parked ? ` ${parked.id} is parked there: lcw req add ${parked.id} "<name>" --wave <a later wave> takes it up.` : ''} Nothing was changed.`)
  }
  if (rest[0] === 'add') {
    const [, id, ...words] = rest
    const label = words.join(' ')
    if (!id || !label) fail(`Usage: lcw ${cmd} add <id> "<title>"`)
    if (list.some((x) => x.id === id)) fail(`${id} exists`)
    if (cmd === 'task' && wave?.requirements?.some((r) => r.id === id)) fail(`${id} is one of wave ${wave.n}'s fixes; its tasks are T1, T2 and on, and its fix tasks X1, X2 and on. Nothing was changed.`)
    const parkedIn = cmd === 'req' && wave ? run.state.sweep.waves.find((w) => w !== wave && w.requirements?.some((r) => r.id === id && r.status === 'parked' && !r.takenBy)) : null
    if (parkedIn) goAhead(`${id} was parked for the person in wave ${parkedIn.n}; wave ${wave.n} takes it up, and it no longer counts as parked.`)
    change(run, `${cmd} ${id} added: ${label}`, (s) => {
      list.push(make(id, label))
      if (cmd === 'req' && s.forcedDrops) s.forcedDrops = s.forcedDrops.filter((d) => d.id !== id)
      if (!parkedIn) return
      unpark(s, id)
      const old = parkedIn.requirements.find((r) => r.id === id)
      // a shipped wave's lists stay as they shipped; an open one gives the fix up
      if (parkedIn.status === 'shipped') old.takenBy = wave.n
      else parkedIn.requirements.splice(parkedIn.requirements.indexOf(old), 1)
    }, of)
    if (cmd === 'task' && WHOLE_SUITE.test(label)) return out(`${id} added`, WHOLE_SUITE_NOTE)
    return out(`${id} added`)
  }
  const [id, status, ...words] = rest
  if (cmd === 'req' && status === 'rename') {
    const name = words.join(' ')
    if (!name) fail('Usage: lcw req <id> rename "<name>"')
    const item = find(list, 'id', id)
    const same = name === item.name
    // made again, the same name still settles a rewording that went past a refusal
    if (same && !item.forced?.includes('name')) return out(`${id} is named that already`)
    const word = onTheirWord(run.state, id, 'rename')
    const judged = wave ?? run.state
    const reviewing = judged.stage === 'Review' || judged.stage === 'Ship'
    // a verdict was on the old wording
    const reopened = !same && (reviewing || judged.firstReviewAt !== undefined || judged.round > 0) && VERDICTS.includes(item.status) ? item.status : null
    change(run, `req ${id} renamed: ${name}${word.note}${reopened ? '; todo again' : ''}`, () => {
      item.name = name
      markForced(item, 'name', word.forced)
      if (!reopened) return
      item.status = 'todo'
      markForced(item, 'verdict', false)
    }, of)
    const flag = wave ? ` --wave ${wave.n}` : ''
    const record = `\`lcw req ${id} ${isSweep(run.state) ? 'pass|partial|failing' : 'pass|failing'} --by <its reviewer's agent id>${flag}\``
    return out(`${id} renamed${word.note}`, ...(reopened ? [`${id} is todo again: its ${reopened} was on the old wording, and its reviewer judges it as reworded.`,
      reviewing ? `Next: once its reviewer has judged the new wording, ${record}.` : `Next: go back to Review with \`lcw stage Review${flag}\`, and once its reviewer has judged the new wording there, ${record}.`] : []))
  }
  if (cmd === 'req' && status === 'park') {
    if (!isSweep(run.state)) fail(`req park is for a sweep; run ${run.state.id} is a build. Nothing was changed.`)
    if (!wave) fail('No wave is running, so there is no fix to park. Nothing was changed.')
    const item = find(list, 'id', id)
    // a used question takes it off the count and leaves it parked here
    if (item.status === 'parked' && !run.state.sweep.unparked?.includes(id)) return out(`${id} is parked already`)
    change(run, `req ${id} parked in wave ${wave.n}: ${item.name}`, (s) => {
      item.status = 'parked'
      markForced(item, 'verdict', false)
      s.sweep.parked++
      s.sweep.unparked = s.sweep.unparked?.filter((x) => x !== id)
    }, of)
    return out(`${id} parked`)
  }
  if (cmd === 'req' && status === 'drop') {
    const shippedIn = flags.wave === undefined && !list.some((x) => x.id === id) ? (run.state.sweep?.waves ?? []).find((x) => x.status === 'shipped' && (x.requirements ?? []).some((r) => r.id === id)) : null
    if (shippedIn) fail(`${id} is a fix of wave ${shippedIn.n}, which has shipped: lcw req ${id} drop --wave ${shippedIn.n}. Nothing was changed.`)
    // one dropped past a refusal is off the list already, and is dropped again to settle it
    const gone = !wave && !list.some((x) => x.id === id) ? run.state.forcedDrops?.find((d) => d.id === id) : null
    if (gone) {
      const word = onTheirWord(run.state, id, 'drop')
      change(run, `req ${id} dropped: ${gone.name}${word.note}`, (s) => {
        if (!word.forced) s.forcedDrops = s.forcedDrops.filter((d) => d.id !== id)
      }, of)
      return out(`${id} dropped${word.note}`)
    }
    const item = find(list, 'id', id)
    // a running wave counts its dropped fixes when it ships; a shipped wave has counted its own already
    const running = wave?.status === 'running'
    if (wave && !running && item.status !== 'parked') fail(`${id} is ${item.status} in wave ${wave.n}, which has shipped; a shipped wave drops only its parked fixes. Nothing was changed.`)
    const word = onTheirWord(run.state, id, 'drop')
    change(run, `req ${id} dropped: ${item.name}${word.note}`, (s) => {
      if (word.forced) s.forcedDrops = [...(s.forcedDrops ?? []), { id, name: item.name }]
      if (item.status === 'parked') {
        // one a later wave took up may be parked again there, under the same id
        if (!item.takenBy) unpark(s, id)
        // one a later wave took up is that wave's now, not dropped
        if (!running && !item.takenBy && !isClosures(item)) s.sweep.dropped++
      }
      list.splice(list.indexOf(item), 1)
      if (running && !isClosures(item)) wave.dropped++
    }, of)
    return out(`${id} dropped${word.note}`)
  }
  if (!statuses.includes(status)) fail(`Usage: lcw ${cmd} <id> <${statuses.join('|')}>, or lcw ${cmd} add <id> "<title>" to add one. Nothing was changed.`)
  const leftIn = cmd === 'req' && flags.wave === undefined && !list.some((x) => x.id === id) ? (run.state.sweep?.waves ?? []).find((w) => w.status === 'shipped' && w.requirements?.some((r) => r.id === id && r.status === 'parked' && !r.takenBy)) : null
  if (leftIn) fail(`${id} is parked in wave ${leftIn.n}, which has shipped: lcw req add ${id} "<name>" --wave <a later wave> takes it up. Nothing was changed.`)
  const item = find(list, 'id', id)
  const takenUp = cmd === 'req' && item.status === 'parked' && status !== 'parked'
  if (takenUp) goAhead(`${id} was parked for the person; it is taken up again, and no longer counts as parked.`)
  const verdict = cmd === 'req' && VERDICTS.includes(status) ? asReviewed(run.state, wave, id, status) : null
  // work has started for the wave, so what it was waiting for is over
  change(run, `${cmd} ${id}: ${status}${verdict?.by ?? ''}`, (s) => {
    if (takenUp) unpark(s, id)
    // a shipped wave was counted as it shipped, so a verdict given since moves those totals too
    if (cmd === 'req' && wave?.status === 'shipped' && !isClosures(item)) for (const [total, verdictOf] of [['fixed', 'pass'], ['partial', 'partial']]) {
      const by = (status === verdictOf) - (item.status === verdictOf)
      if (!by) continue
      wave[total] = (wave[total] ?? 0) + by
      s.sweep[total] = (s.sweep[total] ?? 0) + by
    }
    item.status = status
    if (verdict) markForced(item, 'verdict', verdict.forced)
    if (cmd === 'task' && status === 'running') delete (wave ?? s).waits
  }, of)
  out(`${id} ${status}`)
}

/**
 * Before a run branches from the main checkout, bring that checkout up to date with what it tracks, so a run
 * never starts from a stale copy of a branch someone has since merged into. Only a clean checkout that is
 * strictly behind is moved, and only by a fast-forward; anything else is left as it is and named.
 * Returns a line for the orchestrator, or null when there was nothing to say.
 */
function catchUp(root) {
  let upstream, remote
  try {
    upstream = git(root, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')
    remote = git(root, 'config', '--get', `branch.${git(root, 'symbolic-ref', '--short', 'HEAD')}.remote`)
  } catch { return null }
  if (remote !== '.') try {
    execFileSync('git', ['fetch', '-q', remote], {
      cwd: root, stdio: 'ignore', timeout: 20000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes' },
    })
  } catch { return `could not fetch ${remote}; the run branches from the main checkout as it is` }

  const behind = Number(git(root, 'rev-list', '--count', `HEAD..${upstream}`))
  if (!behind) return null
  const ahead = Number(git(root, 'rev-list', '--count', `${upstream}..HEAD`))
  const dirty = git(root, 'status', '--porcelain', '--untracked-files=no') !== ''
  const why = ahead ? `it has ${ahead} commits ${upstream} does not` : dirty ? 'it has uncommitted changes' : null
  if (!why) {
    try { git(root, 'merge', '--ff-only', '-q', upstream) } catch { return `the main checkout is ${behind} commits behind ${upstream} and could not fast-forward; the run branches from it as it is` }
    return `the main checkout was ${behind} commits behind ${upstream} and is now up to date`
  }
  return `the main checkout is ${behind} commits behind ${upstream} and was left as it is, because ${why}; the run branches from it`
}

/**
 * A mark is granted to one session. When another session starts to drive the run, its own mark applies
 * (the default unless the human raised it there). A run from before runs remembered their session keeps its mark.
 */
function moneyMark(view) {
  return view.markShare == null ? dollars(view.markUsd) : `${dollars(view.markUsd)} (${view.markShare}%)`
}

function adopt(run) {
  const s = run.state
  if (!sessionId || s.driver === sessionId) return
  const known = s.driver !== undefined && s.driver !== null
  const fromQuota = readSessionQuota(s.driver, now(), driverMark(s))
  const toQuota = readSessionQuota(sessionId, now(), sessionMark(sessionId))
  if (fromQuota || toQuota) {
    const week = usageFor(sessionId)?.sevenDay
    Object.assign(s, { shareBefore: 0, weekAtStart: week?.percentUsed ?? null, weekResetsAt: week?.resetsAt ?? null, weekUsed: week?.percentUsed ?? null })
  }
  // what the run has spent so far stays with it; the new session counts from where its own meter stands
  s.usdBefore = runSpend(s, (known ? cumOf(s.driver) : null) ?? s.usdAtStart ?? 0)
  s.usdAtStart = cumOf(sessionId) ?? 0
  // a run from before drivers were kept cannot say who drove it, so the field stays absent there
  if (s.drivers && known && !s.drivers.includes(s.driver)) s.drivers.push(s.driver)
  // what is said to a session after this is no longer said to the run
  if (known) s.leftAt = { ...s.leftAt, [s.driver]: now() }
  if (s.leftAt) delete s.leftAt[sessionId]
  s.driver = sessionId
  const mark = sessionMark(sessionId)
  if (known && mark !== s.markPercent) {
    s.markPercent = mark
    const money = readMoney({ sessionId, now: now() })
    appendLedger(run.paths, `another session took over the run: its own usage mark applies, ${money ? moneyMark(money) : `${mark}%`}`, ledgerWave(s))
  }
  save(run.paths, s)
}

// the lock's limits are LCW_LOCK_WAIT_MS and LCW_LOCK_HUNG_MS when they are set, so tests need not wait on the clock
const msFrom = (name, ms) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : ms)
// how long a call waits for the lock before it gives up: longer than a fetch or a merge holds it, since a slow holder is no longer robbed
let LOCK_WAIT_MS
// a holder that still runs is never robbed for being slow, only once it has held the lock this long, far past any real command
let LOCK_HUNG_MS
// a lock with no holder on record was taken by an older lcw, which itself takes one this old
const LOCK_UNOWNED_MS = 30000
const holderOf = (lock) => readJson(`${lock}/holder.json`)
let lockHeld = null // { lock, token } while this call holds a run's lock

function lockStale(lock) {
  const h = holderOf(lock)
  if (!h) return Date.now() - fs.statSync(lock).mtimeMs > LOCK_UNOWNED_MS
  return !alive(h.pid) || !(Date.now() - h.at < LOCK_HUNG_MS)
}

/** Fails before anything is saved when another call has taken this call's lock, so a stale copy never overwrites its change. */
function mustHoldLock() {
  if (lockHeld && holderOf(lockHeld.lock)?.token !== lockHeld.token) fail('Another lcw call took the run lock while this one ran, so nothing was saved to the run. Run this command again.')
}

/** Changes the run's state through this alone, so a call whose lock was taken saves nothing. */
function save(paths, s) {
  mustHoldLock()
  saveState(paths, s)
}

function withLock(dir, fn) {
  const lock = `${dir}/lock`
  const token = `${process.pid}-${randomUUID()}`
  const until = Date.now() + LOCK_WAIT_MS
  for (;;) {
    try { fs.mkdirSync(lock); break } catch (e) {
      if (e.code !== 'EEXIST') throw e
      try {
        if (lockStale(lock)) {
          // moved aside in one step, so no call sees it half removed; a fresh lock moved aside by a race fails its holder's save
          const aside = `${lock}.${token}.stale`
          fs.renameSync(lock, aside)
          fs.rmSync(aside, { recursive: true, force: true })
          continue
        }
      } catch {}
      if (Date.now() > until) fail('Another lcw call holds the run lock; try again.')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 + Math.random() * 30)
    }
  }
  try {
    writeJson(`${lock}/holder.json`, { pid: process.pid, token, at: Date.now() })
    lockHeld = { lock, token }
    fn()
  } finally {
    // a lock taken from this call is the new holder's, and stays
    if (holderOf(lock)?.token === token || !lockHeld) try { fs.rmSync(lock, { recursive: true, force: true }) } catch {}
    lockHeld = null
  }
}

// The outside check, the areas of open runs, and stuck work

const OUTSIDE_USAGE = `Usage: lcw outside check [--why "<why>"] [--wait]
  lcw outside ask "<a bare question and the facts>"
  lcw outside judge "<what the two sides say>"
  lcw outside answer <point> acted|words|fact|own "<what>" [--shown "<the command, file or page that shows it>"]
  lcw outside settle <point> stop|carry|words ["<their words>"]
  lcw outside show [<n>]`

/** The run a session has on record, whatever its status: an ended run's points can still be answered. */
function boundRun(id) {
  const dir = id && readJson(sessionFile(home(), id))?.runDir
  const run = dir ? outside.runAt(dir) : null
  return run?.state.id && [undefined, null, id].includes(run.state.driver) ? run : null
}

function wholeSessionId(said, mine) {
  if (!/^[0-9a-f]{8}$/i.test(said)) return said
  if (mine?.startsWith(said)) return mine
  const found = others(mine)?.sessions.filter((s) => s.id.startsWith(said)) ?? []
  if (found.length === 1) return found[0].id
  return fail(found.length ? `Several open sessions start with ${said}: give the whole id. Nothing was done.` : `No open session starts with ${said}. Nothing was done.`)
}

/**
 * Whose records an outside command acts on: the session, its open run, and the ended run it may still have on record.
 * Another session's run is never looked for from the folder lcw runs in.
 */
function outsideTarget() {
  const mine = process.env.CLAUDE_CODE_SESSION_ID
  const another = !!flags.session && flags.session !== mine
  const id = another ? wholeSessionId(flags.session, mine) : sessionId
  const bound = boundRun(id)
  const over = ['finished', 'stopped'].includes(bound?.state.status)
  const run = (another ? null : findRun({ sessionId, cwd })) ?? (over ? null : bound)
  return { run, ended: over ? bound : null, sessionId: id, another }
}

async function checkNow({ another, ...who }) {
  // a reading this call waited for is not handed to the run's orchestrator, so for another session's run it watches instead
  const watch = flags.wait && another && who.run
  const r = await outside.check({ ...who, why: flags.why, wait: !!flags.wait && !watch })
  if (!r.started) return out(`No check was started: ${r.why}.`)
  if (!flags.wait) return out(`Check ${r.n} has started and runs by itself: lcw outside show ${r.n} gives it once it has ended.`)
  if (watch) {
    // read once each time round: the record can lose its reader between two reads
    const reading = () => { const now = readJson(`${outside.placeOf(who)}/outside.json`)?.running; return now?.n === r.n && alive(now.pid) }
    for (const end = Date.now() + 8 * 60_000; reading() && Date.now() < end;) await new Promise((done) => setTimeout(done, 100))
  }
  const said = watch ? outside.show({ ...who, n: r.n }) : r.why ? `Check ${r.n} gave no reading: ${r.why}.` : r.text
  out(said, '', outside.show(who), readLine(['when/outside.md']))
}

/** Records a merge the look found on GitHub. Nobody asked for that look, so it retargets no pull request and deletes no branch. */
function recordMerge(run, { wave, pr }) {
  try {
    withLock(run.dir, () => {
      run.state = loadState(run.paths)
      held = run
      flags.pr = String(pr)
      const w = sweepOnly(run)
      const landed = w.waves.find((x) => x.n === wave && !x.merged)
      if (!landed) return
      recordLanded(run, w, landed)
      if (w.prs === 'merged') out(`The remote branch ${landed.branch} is left; a pull request based on it has to be moved onto the target branch by hand (gh pr edit <number> --base <branch>).`)
    })
  } catch (e) {
    out(`wave ${wave}: GitHub shows #${pr} merged, and it could not be recorded: ${e.message}`)
  } finally {
    held = null
  }
}

/** What GitHub shows of a wave's pull request, or the one --pr names; null when it cannot be asked. */
function stateOnGitHub(run, wave) {
  const pr = flags.pr === undefined ? wave.pr : prOf(String(flags.pr)).number
  const root = run.state.repoRoot
  const repo = pr && githubRepo(root)
  if (!repo) return null
  try { return JSON.parse(gh(root, 'pr', 'view', String(pr), '-R', repo, '--json', 'state')).state } catch { return null }
}

Object.assign(commands, {
  async outside() {
    const [what, ...words] = rest
    const text = (from) => words.slice(from).join(' ').trim()
    const [id, how] = words
    const complete = {
      check: true, show: true, handed: !!id, ask: !!text(0), judge: !!text(0),
      answer: !!(id && how && text(2)), settle: !!(id && how) && (how !== 'words' || !!text(2)),
    }
    if (!Object.hasOwn(complete, what ?? '') || !complete[what]) fail(OUTSIDE_USAGE)
    const { ended, ...who } = outsideTarget()
    // a new reading is of the open run or of the session; what is already recorded is found wherever it is
    const where = (wanted) => ({ ...who, run: outside.holderOf({ run: who.run, ended, sessionId: who.sessionId }, wanted) })
    if (!who.run && !who.sessionId) fail(NO_RUN)
    if (what === 'check') return checkNow(who)
    if (what === 'ask' || what === 'judge') {
      const r = await outside[what]({ ...who, [what === 'ask' ? 'question' : 'sides']: text(0) })
      return out(r.ok ? r.text : `No answer: ${r.why}.`, readLine(['when/outside.md']))
    }
    if (what === 'show') return out(outside.show({ ...where({ n: id }), n: id }))
    if (what === 'handed') return outside.handed({ ...where({ ready: id }), n: id })
    const r = outside[what]({ ...where({ point: id }), id, how, text: text(2), shown: flags.shown, pressed: !!flags.pressed })
    if (!r.point) fail(r.note)
    out(r.note)
  },

  scope() {
    const area = rest.join(' ').trim()
    if (!area) {
      if (flags.folders !== undefined || flags.with !== undefined) fail('Usage: lcw scope "<area>" [--folders a,b] [--with <run>] | lcw scope done | lcw scope')
      const mine = held || findRun({ sessionId, cwd })
      return out(scopeLines(repoKey(mainCheckout(mine?.state.repoRoot ?? cwd)), mine?.state.id) || 'No other run is open in this repository.')
    }
    const run = need()
    const done = area === 'done'
    const c = done ? scopeEnd() : scopeChange({ area, folders: flags.folders, with: flags.with })
    let dropped = ''
    change(run, c.note, (s) => { dropped = c.apply(s) })
    const key = repoKey(run.state.repoRoot)
    out(...[c.note, dropped, !done && scopeLines(key, run.state.id), !done && sharedFolders(key, run.state.id, run.state.scope.folders)].filter(Boolean))
  },

  // one line or nothing, and never a failure: the mod runs it unasked
  name() {
    try {
      if (!sessionId) return
      // the binding alone: findRun would bind a session with no run to one it finds in the folder
      const run = open(readJson(sessionFile(home(), sessionId))?.runDir)
      const keep = (title, note) => withLock(run.dir, () => {
        run.state = loadState(run.paths)
        change(run, note, (s) => { s.sessionName = title }, null)
      })
      const title = nameSession({ run, root: mainCheckout(cwd), sessionId, keep })
      if (title) out(title)
    } catch {}
  },

  stuck() {
    const run = findRun({ sessionId, cwd })
    if (!run) return
    const { marks, merged } = look({ run, now: now() })
    for (const one of merged) recordMerge(run, one)
    if (marks.length) out(...marks.map((m) => m.text))
  },
})

// how many words a command that records takes after its name, where it does not take them all
const TAKES = {
  start: 1, stage: 1, pause: 1, resume: 0, stop: 0, finish: 0, worktree: 0, take: 1, abandon: 1, hunt: 0, merge: 1, awake: 0, bypasses: 0, tidy: 1, task: 2, req: 2,
  'wave start': 1, 'wave files': 1, 'wave take': 1, 'wave shipped': 1, 'wave unship': 2, 'wave round': 2, 'wave defer': 2, 'question add': 2, 'question pick': 3, 'question used': 2, 'outside check': 1,
}

// the commands for the sessions open on this computer: loaded only when typed, and none needs a run
Object.assign(COMMAND_FLAGS, { line: ['files', 'waits'], goal: ['goal', 'words', 'from', 'line', 'holds'] })
Object.assign(SWITCHES, { sessions: ['json', 'pane', 'quick'], line: ['person', 'landing', 'clear'], goal: ['all', 'holding'] })
TAKES.sessions = 0
for (const name of ['sessions', 'line', 'goal']) {
  commands[name] = async () => {
    const all = await import('./lib/sessions-commands.mjs')
    out(await all[name]({ words: rest, flags, sessionId, cwd, now: now(), fail }))
  }
}

/** The words this command line holds that nothing was done with. */
function extraWords() {
  const [a, b] = rest
  const key = command === 'wave' || command === 'outside' ? `${command} ${a}`
    : command === 'question' ? `question ${a === 'add' ? a : b}`
    // a title or a name is all the words that follow
    : (command === 'task' || command === 'req') && (a === 'add' || b === 'rename') ? '' : command
  return rest.slice(TAKES[key] ?? rest.length)
}

/** Runs one lcw command line in cwd and gives its exit code; what it prints goes through print. */
async function exec(argv, dir) {
  flags = {}
  args = []
  passed = []
  bypassed = false
  commandLine = asTyped(argv)
  ahead = []
  closing = null
  held = null
  lockHeld = null
  passedHead = null
  noneOnGitHub = false
  waitedFor = null
  LOCK_WAIT_MS = msFrom('LCW_LOCK_WAIT_MS', 30000)
  LOCK_HUNG_MS = msFrom('LCW_LOCK_HUNG_MS', 10 * 60000)
  try { parse(argv) } catch (e) {
    if (e instanceof Exit) return e.code
    throw e
  }
  sessionId = flags.session || process.env.CLAUDE_CODE_SESSION_ID || null
  cwd = dir
  // which flags the command reads, so that one it never looked at is said to be ignored
  const typed = Object.keys(flags).filter((k) => k !== 'session' && k !== 'bypass')
  const read = new Set()
  flags = new Proxy(flags, { get: (all, k) => { read.add(k); return all[k] } })
  try {
    if (!command) fail(helpFor())
    if (!commands[command]) fail(`No lcw command "${command}". The commands are: ${COMMANDS}. ${SEE_HELP}`)
    noteQuotaSession(sessionId)
    const byId = BY_ID.includes(command)
    // looking changes nothing: no lock, and the run stays with the session that drives it
    const looks = command === 'wave' ? showsWave(rest) : (command === 'task' || command === 'req') && showsItems(command, listWords(command, rest))
    let run = byId ? namedRun() : MUTATING.includes(command) && !looks ? findRun({ sessionId, cwd }) : null
    // a verdict still reaches the run this session has just finished, whose week figures and driver stay as they ended
    const late = !run && command === 'req' && VERDICTS.includes(listWords(command, rest)[1])
    if (late) run = finishedRun(sessionId)
    if (command === 'merge' && flags.wait !== undefined) await waitForChecks()
    if (run) withLock(run.dir, () => {
      run.state = loadState(run.paths)
      if (byId) checkClaim(run) // before anything is saved, which would make the run look shown
      if (moveOldWave(run.state)) save(run.paths, run.state)
      if (!late) Object.assign(run.state, weekOf(run.state, usageFor(run.state.driver ?? sessionId, now(), driverMark(run.state))?.sevenDay))
      if (command !== 'abandon' && !late) adopt(run)
      held = run
      commands[command]()
    })
    else await commands[command]()
    if (closing) out(closing)
    // a reason that nothing asked for is a habit forming: say so, so that the flag is kept for a refusal that names it
    if (flags.bypass !== undefined && !bypassed) out('--bypass was not needed: this command met no refusal. Leave it off until a refusal names it.')
    const ignored = [...typed.filter((k) => !read.has(k)).map((k) => `--${k}`), ...(extraWords().length ? [`"${extraWords().join(' ')}"`] : [])]
    if (ignored.length) out(`ignored, with nothing done with it: ${ignored.join(', ')}`)
    // A reminder above the line, on the commands the orchestrator runs; workers' lcw calls never see it.
    if (['stage', 'set', 'status'].includes(command)) {
      const ctx = contextOf(sessionId)
      if (compactChoice(ctx) === 'ask') out(`context ${tokensText(ctx.tokens)}: compact at your next checkpoint unless the work needs this context`)
      const load = loadNote(sessionId)
      if (load) out(load)
    }
  } catch (e) {
    if (e instanceof Fail) print(e.message)
    else print(String(e.stderr || e.message).trim())
    return 1
  }
  return 0
}

// in place, since process.env is no plain object; a name set to undefined is left out, as a child process's env leaves it
const putEnv = (env) => {
  for (const k of Object.keys(process.env)) if (env[k] === undefined) delete process.env[k]
  for (const [k, v] of Object.entries(env)) if (v !== undefined) process.env[k] = v
}

/**
 * Runs lcw with these arguments inside this process, as `node lcw.mjs ...argv` would run in cwd with env, and gives
 * its exit code and what it would print. Calls must not overlap: they share the process's env, cwd and this module.
 */
export async function main(argv, { cwd: dir = process.cwd(), env = process.env } = {}) {
  const was = { cwd: process.cwd(), env: { ...process.env } }
  const chunks = []
  print = (...a) => { chunks.push(`${format(...a)}\n`) }
  if (env !== process.env) putEnv(env)
  try {
    process.chdir(dir)
    const code = await exec(argv, process.cwd())
    return { code, out: chunks.join('') }
  } finally {
    print = console.log
    process.chdir(was.cwd)
    if (env !== process.env) putEnv(was.env)
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const code = await exec(process.argv.slice(2), process.cwd())
  // detached children and timers would keep a failed call alive
  if (code) process.exit(code)
}
