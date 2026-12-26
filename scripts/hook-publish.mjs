// Before a shell command: refuses one that would publish a run's work before its Review has passed. A failure of its
// own lets the command through and says so.
import fs from 'node:fs'
import { sessionFile, runPaths } from '../lib/key.mjs'
import { appendLedger, home, loadState, readJson, saveState, writeJson } from './lib/store.mjs'
import { sessionIds } from './lib/gate.mjs'
import { claudeAlive } from './lib/awake.mjs'
import { held, factsOf } from './lib/stages.mjs'
import { judge, refusal } from './lib/publish.mjs'
import { readCommands, bypassed } from './lib/shell-words.mjs'
import { reasonIn, bypassLine, failedLine } from './lib/bypass.mjs'

/** The words hook-publish.sh looks for too: a command without them publishes nothing. */
function mentions(raw) {
  const from = raw.indexOf('"command":')
  const text = from < 0 ? raw : raw.slice(from)
  return /push|release|workflow|publish|type=registry|--bypass/.test(text) || (text.includes('gh') && text.includes('pr'))
}

const context = (text) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: text } })

/**
 * Whether the run is driven by another session in a Claude Code that is still open. A new session id after /clear is the
 * same process, and where this session's process is not known, the run counts as its own.
 */
function anothers({ driver }, ids) {
  if (!driver || ids.includes(driver)) return false
  const pidOf = (id) => readJson(sessionFile(home(), id))?.claudePid
  const mine = [process.env.CLAUDE_PID, ...ids.map(pidOf)].map(Number).filter(Boolean)
  const theirs = Number(pidOf(driver))
  return mine.length > 0 && !mine.includes(theirs) && claudeAlive(theirs)
}

/**
 * One more bypass on the run's own count, for the card, under the lock lcw takes to change the state. Where that cannot
 * be had, the count is left: the ledger has the bypass all the same.
 */
function countBypass(paths) {
  const lock = `${paths.dir}/lock`
  const until = Date.now() + (Number(process.env.LCW_LOCK_WAIT_MS) || 2000)
  try {
    for (;;) {
      try { fs.mkdirSync(lock); break } catch (e) {
        if (e.code !== 'EEXIST' || Date.now() >= until) return
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
      }
    }
    try {
      writeJson(`${lock}/holder.json`, { pid: process.pid, token: `${process.pid}-hook`, at: Date.now() })
      const state = loadState(paths)
      state.bypasses = (Number(state.bypasses) || 0) + 1
      saveState(paths, state)
    } finally {
      fs.rmSync(lock, { recursive: true, force: true })
    }
  } catch {}
}

function check(raw) {
  let paths, state, command
  try {
    const input = JSON.parse(raw)
    command = String(input.tool_input?.command ?? '')
    const ids = sessionIds(input)
    for (const id of ids) {
      const dir = readJson(sessionFile(home(), id))?.runDir
      if (!dir) continue
      paths = runPaths(dir)
      let text
      try { text = fs.readFileSync(paths.state, 'utf8') } catch (e) { if (e.code === 'ENOENT') { paths = undefined; continue } throw e }
      const found = JSON.parse(text)
      if (found.status === 'finished' || found.status === 'stopped') { paths = undefined; continue }
      state = found
      break
    }
    if (!state) return {}
    const agent = Boolean(input.agent_id)
    const { commands, comment } = readCommands(command)
    if (agent && commands.some(bypassed)) return { refuse: 'LCW: refused. An agent cannot bypass a refusal: report it to your orchestrator.' }
    if (!held(state) || anothers(state, ids)) return {}
    const refused = judge({ command, cwd: input.cwd || process.cwd(), state })
    if (!refused.length) return {}
    const reason = comment && /^lcw-bypass:/i.test(comment) ? reasonIn(comment.replace(/^lcw-bypass:\s*/i, '')) : null
    if (agent || !reason) return { refuse: refusal(state, refused, { agent }) }
    if (refused.length > 1) return { refuse: `${refusal(state, refused)}\nOne bypass covers one command: run each alone.` }
    const { wave, folder } = refused[0]
    const marker = [...command.matchAll(/#+[ \t]*lcw-bypass:/gi)].at(-1)
    const line = bypassLine({
      stage: wave ? `wave ${wave.n}, ${wave.stage}` : state.stage,
      // in front, so that a long command cut in the list keeps it
      command: `${folder ? `(in ${folder}) ` : ''}${command.slice(0, marker?.index)}`,
      reason,
      past: factsOf(state),
    })
    appendLedger(paths, line)
    countBypass(paths)
    return { tell: `LCW: this command goes past a refusal by your bypass. Tell the person now, not at the end. In the ledger: ${line}` }
  } catch (error) {
    if (!paths) return {}
    const why = String(error?.message ?? error).split('\n')[0]
    try { appendLedger(paths, failedLine({ stage: state?.stage ?? 'an unknown stage', why, command })) } catch {}
    return { tell: `LCW's check before publishing failed (${why}) and let this command through. The rule holds all the same: if it publishes this run's work before its Review has passed, stop and undo what can be undone. Tell the person.` }
  }
}

const raw = fs.readFileSync(0, 'utf8')
const { refuse, tell } = mentions(raw) ? check(raw) : {}
if (tell) process.stdout.write(context(tell))
if (refuse) process.stderr.write(`${refuse}\n`)
process.exit(refuse ? 2 : 0)
