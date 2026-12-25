// An agent does not get what hook-session-start.mjs prints, so what it needs of that is told here: the rule on
// commands, in the same words, and the PRODUCT.md and DESIGN.md files that cover its work.
import fs from 'node:fs'

const RULE = 'Claude Code stops a command it cannot be sure it has read, and waits for a person to approve it, who may not be there, so use no expansion flag only zsh has, no `rm` of a relative path after a `cd`, and no two dollar signs together in a command, and write files with the Write and Edit tools, never by a script typed into one.'

const lines = [RULE]
try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}')
  const { agentLine, standingFiles, workDirs } = await import('./lib/standing.mjs')
  let run = null
  try {
    const { sessionIds } = await import('./lib/gate.mjs')
    const { open } = await import('./lib/runs.mjs')
    const { home, readJson } = await import('./lib/store.mjs')
    const { sessionFile } = await import('../lib/key.mjs')
    // the binding only, as looking the run up by folder would write it
    run = sessionIds(input).map((id) => open(readJson(sessionFile(home(), id))?.runDir)).find(Boolean)
  } catch {}
  lines.push(agentLine(standingFiles(workDirs(input.cwd, run)), input.agent_type))
} catch {}

console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: lines.filter(Boolean).join('\n') } }))
