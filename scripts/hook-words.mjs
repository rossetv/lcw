// After a compaction of a session that drives a run, or has none, its context gets the person's latest messages back,
// word for word, since a summary may lose or bend them. A session that works beside others or on a goal, run or not,
// gets back what it was told of that. It prints nothing when there is nothing to show or anything fails.
import fs from 'node:fs'

const ROOM = 9000 // Claude Code shows only a preview of a hook's output past 10,000 characters
const HEAD = 'These are the person\'s own latest messages to this session, word for word, put here by LCW: they outweigh any summary or note that says otherwise.'

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'))
  const { sessionIds } = await import('./lib/gate.mjs')
  const { open } = await import('./lib/runs.mjs')
  const { home, readJson } = await import('./lib/store.mjs')
  const { sessionFile } = await import('../lib/key.mjs')
  const { latestWords } = await import('./lib/outside-file.mjs')
  const ids = sessionIds(input)
  // the binding only: looking the run up by folder would write it, beside the other session-start hook
  const run = ids.map((id) => open(readJson(sessionFile(home(), id))?.runDir)).find(Boolean)
  let standing = ''
  try { standing = await (await import('./lib/news.mjs')).afterCompaction(input, ids, { runAsks: run?.state.asks }) } catch {}
  if (standing) console.log(standing)
  const driver = run?.state.driver
  // after /clear the driver is the same Claude Code under its old session id
  const drives = driver && (ids.includes(driver) || Number(process.env.CLAUDE_PID) === readJson(sessionFile(home(), driver))?.claudePid)
  // never to a subagent, which would take them for its own orders
  const words = !input.agent_id && (drives || !run) && input.transcript_path ? await latestWords({ transcript: input.transcript_path, room: ROOM - standing.length }) : ''
  if (words) console.log(`${HEAD}\n${words}`)
} catch {}
