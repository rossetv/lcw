import fs from 'node:fs'

// What an agent file sets when a launch does not: its model and effort.
function defaults(type) {
  try {
    const head = fs.readFileSync(new URL(`../../agents/${type}.md`, import.meta.url), 'utf8').split('\n---')[0]
    const field = (key) => new RegExp(`^${key}: *(\\S+)`, 'm').exec(head)?.[1]
    return { model: field('model'), effort: field('effort') }
  } catch { return {} }
}

const family = (model) => /fable|opus|sonnet|haiku/i.exec(String(model ?? ''))?.[0].toLowerCase()

/** What to say about the model and effort of an LCW agent's launch, or '' when there is nothing to say. It never refuses one. */
export function launchNote(input) {
  const type = /^lcw:([\w-]+)$/.exec(input?.subagent_type ?? '')?.[1]
  if (!type) return ''
  const own = defaults(type)
  const model = family(input.model) ?? own.model
  const notes = []
  if (type === 'worker' && model === 'fable') {
    notes.push('This worker is on Fable, and Fable never implements: it advises. Stop it and launch the task on Sonnet, medium, or on Opus where models.md gives it one.')
  } else if (type === 'worker' && model === 'opus' && !/why opus:\s*\S/i.test(input.prompt ?? '')) {
    notes.push('This worker is on Opus with no "Why Opus:" line in its brief. What is still open that a better brief would not settle? If nothing, stop it and give the settled task to Sonnet, medium. If something is, let it run and write the reason beside the task in plan.md.')
  }
  if (!input.effort && own.effort && model !== own.model) {
    notes.push(`This launch names a model and no effort, so the agent gets ${own.effort}, from its own file. Name both (models.md).`)
  }
  return notes.length ? `LCW: ${notes.join(' ')}` : ''
}
