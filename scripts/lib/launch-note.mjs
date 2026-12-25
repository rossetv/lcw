import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

// A session opened before these agents were renamed may still name them by their old names.
const RENAMED = { 'blind-reviewer': 'spec-reviewer', 'milestone-reviewer': 'code-reviewer', reviewer: 'requirements-reviewer' }

// What an agent file sets when a launch does not: its model and effort.
function defaults(type) {
  try {
    const head = fs.readFileSync(new URL(`../../agents/${RENAMED[type] ?? type}.md`, import.meta.url), 'utf8').split('\n---')[0]
    const field = (key) => new RegExp(`^${key}: *(\\S+)`, 'm').exec(head)?.[1]
    return { model: field('model'), effort: field('effort') }
  } catch { return {} }
}

const family = (model) => /fable|opus|sonnet|haiku/i.exec(String(model ?? ''))?.[0].toLowerCase()

// Claude Code's own helpers that its tools launch (WebFetch's reader), not agents a launch picks.
const HARNESS_AGENTS = new Set(['web-fetch'])

/**
 * A launch of an agent that is not one of LCW's: { type, description, why }, where why is the reason on the prompt's
 * first line (--bypass "<why>") and '' when there is none. null for an LCW agent, a helper, or no agent launch.
 */
export function foreignLaunch(input) {
  // Nothing to launch: no type and no prompt.
  if (!input || (!input.subagent_type && !('prompt' in input))) return null
  // A launch that names no type runs as general-purpose.
  const type = typeof input.subagent_type === 'string' && input.subagent_type ? input.subagent_type : 'general-purpose'
  if (/^lcw:[\w-]+$/.test(type) || HARNESS_AGENTS.has(type)) return null
  const first = String(input.prompt ?? '').split('\n').find((line) => line.trim()) ?? ''
  const m = /^\s*--bypass(?:=|\s+)(?:"([^"]*)"|'([^']*)'|(.+?))\s*$/.exec(first)
  return {
    type,
    description: String(input.description ?? '').replace(/\s+/g, ' ').trim(),
    why: (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim(),
  }
}

// Claude Code takes "remote" from any launch and, where cloud agents are not turned on, runs the agent here in silence.
const REMOTE = 'This launch asks for a cloud agent (isolation "remote"). Unless the person asked for one, launch it again without isolation. Where cloud agents are not turned on, Claude Code runs the agent on this machine and reports no error, so count this one as an agent here until it ends.'

// The types that build. visuals-worker is on Opus by its own file, so it owes no reason for it.
const BUILDERS = new Set(['worker', 'ui-worker', 'visuals-worker'])
const DESIGNERS = new Set(['designer', 'design-polisher', 'blind-designer'])

/** What to say about a launch: a cloud agent that may run here, an LCW agent's model and effort, and a file the launch calls for. '' when there is nothing to say. It never refuses one. */
export function launchNote(input) {
  const notes = []
  if (input?.isolation === 'remote') notes.push(REMOTE)
  const type = /^lcw:([\w-]+)$/.exec(input?.subagent_type ?? '')?.[1]
  // a redesign is rare, so its rules are named when its blind designer is launched
  if (type === 'blind-designer') notes.push(`Read: ${fileURLToPath(new URL('../../skills/lcw/redesign.md', import.meta.url))} if this conversation does not hold it, and if the brief was written without it, stop this designer and launch it again with one as that file says.`)
  if (type) {
    const own = defaults(type)
    const model = family(input.model) ?? own.model
    if (BUILDERS.has(type) && model === 'fable') {
      notes.push(`This worker is on Fable, and Fable never implements: it advises. Stop it and launch the task on ${type === 'visuals-worker' ? 'Opus, medium' : 'Sonnet, medium, or on Opus where models.md gives it one'}.`)
    } else if (BUILDERS.has(type) && own.model !== 'opus' && model === 'opus' && !/why opus:\s*\S/i.test(input.prompt ?? '')) {
      notes.push('This worker is on Opus with no "Why Opus:" line in its brief. What is still open that a better brief would not settle? If nothing, stop it and give the settled task to Sonnet, medium. If something is, let it run and write the reason beside the task in plan.md.')
    }
    if (DESIGNERS.has(type) && model !== 'opus') {
      notes.push('This design agent is not on Opus, and design agents always are: stop it and launch it again on Opus, medium.')
    }
    if (!input.effort && own.effort && model !== own.model) {
      notes.push(`This launch names a model and no effort, so the agent gets ${own.effort}, from its own file. Name both (models.md).`)
    }
  }
  return notes.length ? `LCW: ${notes.join(' ')}` : ''
}

/** What to say when a run starts in a session on a model that builds well and drives less well: one line, '' for any other. It refuses nothing. */
export function driverNote(model) {
  const on = family(model)
  if (on !== 'sonnet' && on !== 'haiku') return ''
  return `note: this session is on ${on[0].toUpperCase()}${on.slice(1)}, and a run is better driven from Opus or Fable: its driver settles the intent, the plan and every brief, and judges what review finds. The run has started all the same. Tell the person once: /model changes it, and it is theirs to type.`
}
