import fs from 'node:fs'
import { findRun } from './lib/runs.mjs'
import { sessionFile } from '../lib/key.mjs'
import { loadNote } from './lib/share.mjs'
import { gateHolds, atMark, readUsage, sessionIds, sessionMark, driverMark } from './lib/gate.mjs'
import { readMoney } from './lib/money.mjs'
import { dollars } from '../lib/format.mjs'
import { launchNote, foreignLaunch } from './lib/launch-note.mjs'
import { appendLedger, home, readJson } from './lib/store.mjs'
import { noteQuotaSession, readSessionQuota, quotaLine } from './lib/quota-session.mjs'

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'))
  const now = Number(process.env.LCW_NOW) || Date.now()
  const ids = sessionIds(input)
  noteQuotaSession(ids)
  const ownQuota = readSessionQuota(ids, now, sessionMark(ids))
  if (ownQuota?.hold) {
    process.stderr.write(`LCW: ${quotaLine(ownQuota)}. Launch no new agents. Let running agents finish; never raise the mark without the user.\n`)
    process.exit(2)
  }
  let run = null
  for (const id of ids.length ? ids : [undefined]) {
    run = findRun({ sessionId: id, cwd: input.cwd })
    if (run) break
  }
  if (run) {
    if (gateHolds(run.paths, run.state, now)) {
      // "lcw pause mark" would turn the user's own pause into one that ends by itself at the reset.
      const then = run.state.status === 'paused' ? 'Let the running agents finish and record the state in the ledger.' : 'Let the running agents finish, record the state in the ledger, then run "lcw pause mark".'
      const quota = readSessionQuota(run.state.driver, now, driverMark(run.state))
      if (quota) {
        process.stderr.write(`LCW: this run's ${quotaLine(quota)}. Launch no new agents. ${then}\n`)
        process.exit(2)
      }
      let view = null
      try { view = readMoney({ sessionId: run.state.driver, now, state: run.state }) } catch {}
      const money = view && atMark(null, null, now, view) ? view : null
      process.stderr.write(money
        ? `LCW: this run is at its usage mark: ${dollars(money.spentUsd)} was spent in the last 7 days and the mark is ${dollars(money.markUsd)}. Launch no new agents. ${then}\n`
        : `LCW: this run is at its usage mark. Launch no new agents. ${then}\n`)
      process.exit(2)
    }
  }
  if (!ownQuota) {
    const money = readMoney({ sessionId: ids, now })
    if (atMark(sessionMark(ids), readUsage(), now, money)) {
      process.stderr.write(money
        ? `LCW: this session is at its usage mark: ${dollars(money.spentUsd)} was spent in the last 7 days and the mark is ${dollars(money.markUsd)}. Launch no new agents. Finish the step you are on, stop, and tell the user. Only their explicit "run up to" a dollar figure or a percentage lifts it: lcw mark Xusd or lcw mark N.\n`
        : 'LCW: this session is at its usage mark. Launch no new agents. Finish the step you are on, stop, and tell the user. Only their explicit "run up to N%" lifts it: lcw mark N.\n')
      process.exit(2)
    }
  }
  const notes = [] // one JSON object is all a hook may print
  // The main session and LCW's orchestrators launch the run's agents; other agents' own helpers are theirs to pick.
  if (run && (!input.agent_id || input.agent_type === 'lcw:orchestrator')) {
    const foreign = foreignLaunch(input.tool_input)
    if (foreign && !foreign.why) {
      process.stderr.write(`LCW: this run launches LCW's agents only (lcw:spec-writer, lcw:planner, lcw:worker, lcw:ui-worker, lcw:visuals-worker, lcw:requirements-reviewer, lcw:probe, lcw:code-reviewer, lcw:feasibility-reviewer, lcw:spec-reviewer, lcw:designer, lcw:design-polisher, lcw:blind-designer, lcw:orchestrator, lcw:advisor), not a ${foreign.type} agent. Use one of them. If none of them can do this job, launch it again with --bypass "<why>" as the first line of its prompt, the reason in words the person understands: the launch goes ahead and the ledger keeps a BYPASS line naming the agent and the reason, for the person to review and for LCW to be fixed so it is not needed.\n`)
      process.exit(2)
    }
    if (foreign) {
      const refusal = `launching a ${foreign.type} agent in place of an LCW agent${foreign.description ? `: ${foreign.description}` : ''}`
      const line = `BYPASS, not standard LCW: ${foreign.why}; went past: ${refusal}`
      appendLedger(run.paths, line)
      notes.push(`LCW: ${line} (list it to the person at the end)`)
    }
  }
  notes.push(launchNote(input.tool_input))
  // any session, run or none; the one of its names with a Claude Code process on record is the one whose use is known
  const load = loadNote(ids.find((id) => readJson(sessionFile(home(), id))?.claudePid) ?? ids[0], { launch: true })
  if (load) notes.push(`LCW: ${load}`)
  const context = notes.filter(Boolean).join('\n')
  if (context) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: context } }))
} catch {}
process.exit(0)
