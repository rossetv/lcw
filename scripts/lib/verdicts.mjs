// Who gave a verdict, from Claude Code's records of its agents, and what the person said, from the transcripts of
// the sessions that drove a run.
import fs from 'node:fs'
import os from 'node:os'
import { messageHolding, transcript, underThreeWords } from './said.mjs'

const REVIEWERS = ['lcw:requirements-reviewer', 'lcw:code-reviewer']

const sessionsOf = (state, sessionId) => [...new Set([sessionId, state.driver, ...(state.drivers ?? [])].filter(Boolean))]

/** The folders of the agents' records of these sessions. An agent an agent launched has its record there too. */
function agentFolders(sessions) {
  const projects = `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/projects`
  let dirs = []
  try { dirs = fs.readdirSync(projects) } catch {}
  return dirs.flatMap((dir) => sessions.map((id) => `${projects}/${dir}/${id}/subagents`))
}

// the format is Claude Code's own and undocumented, so a record that cannot be read is not there
function typeIn(meta) {
  try {
    const { agentType } = JSON.parse(fs.readFileSync(meta, 'utf8'))
    return typeof agentType === 'string' && agentType ? agentType : null
  } catch {
    return null
  }
}

const anyRecord = (folders) => folders.some((folder) => {
  try {
    return fs.readdirSync(folder).some((name) => /^agent-.*\.meta\.json$/.test(name) && typeIn(`${folder}/${name}`))
  } catch {
    return false
  }
})

/**
 * Whether `id` names a reviewer of this run that has worked at or after `since`: { ok, type }, { ok: false, why },
 * or { ok: true, unchecked: true } where that cannot be told.
 */
export function reviewerOf(state, id, { sessionId, since, what = 'the review began' } = {}) {
  const name = String(id).replace(/^agent-/, '')
  if (!/^[\w-]+$/.test(name)) return { ok: false, why: `"${id}" is no agent's id` }
  const folders = agentFolders(sessionsOf(state, sessionId))
  for (const folder of folders) {
    const type = typeIn(`${folder}/agent-${name}.meta.json`)
    if (!type) continue
    if (!REVIEWERS.includes(type)) return { ok: false, why: `agent ${name} is ${type}, not a reviewer` }
    let wrote
    try { wrote = fs.statSync(`${folder}/agent-${name}.jsonl`).mtimeMs } catch {}
    return wrote < since ? { ok: false, why: `reviewer ${name} has not worked since ${what}` } : { ok: true, type }
  }
  // without the earlier drivers a reviewer of theirs cannot be found
  if (state.drivers && anyRecord(folders)) return { ok: false, why: `no agent ${name} is on record for this run` }
  return { ok: true, unchecked: true }
}

/**
 * The person's word for a change: the newest message at or after `since` in which they typed or pressed `quote`, as
 * { ok: true, said }, or { ok: false, why }. Under three words only a press on LCW's box counts.
 */
export function saidSince(state, quote, since, sessionId) {
  let said, whole
  let unread = false
  for (const id of sessionsOf(state, sessionId)) {
    const file = transcript(id)
    if (!file) continue
    const found = messageHolding(file, quote, { since, theirWord: true })
    if (found === null) unread = true
    else if (found?.whole) whole = found.whole
    else if (found && !(said?.at >= found.at)) said = found
  }
  if (said) return { ok: true, said }
  const why = [`nothing the person typed or pressed since then holds "${quote}"`]
  if (underThreeWords(quote)) why.push('under three words only a press on LCW\'s box counts, so quote three words or more of what they typed')
  if (whole) why.push(`a button's reply counts only as a whole: "${whole}"`)
  if (unread) why.push('a transcript could not be read to its end')
  return { ok: false, why: why.join('; ') }
}
