import fs from 'node:fs'
import path from 'node:path'
import { isOpenWave } from '../../lib/banner.mjs'
import { sessionFile } from '../../lib/key.mjs'
import { drivenElsewhere, listRuns } from './runs.mjs'
import { areaSaid, howToShare, quoted } from './scopes.mjs'
import { sessionRecord } from './session-record.mjs'
import { claudeStarts, currentRecord, processes } from './share.mjs'
import { home } from './store.mjs'

const ENDING = {
  start: 'These runs are at work here: look at them again at planning, when you know what you need.',
  plan: 'Read its plan, or its spec, if there is one. If you both need the same piece, talk it over with that session for as long as each message brings something new: the run that started first builds it unless you agree otherwise. Its files are not taken, and nothing waits on it.',
  landed: 'If this changes what it builds on, tell that session now.',
}

const hasText = (file) => { try { return fs.readFileSync(file, 'utf8').trim() !== '' } catch { return false } }
const written = (dir) => (hasText(`${dir}/plan.md`) ? `plan ${dir}/plan.md` : hasText(`${dir}/spec.md`) ? `spec ${dir}/spec.md` : 'no plan yet')

const place = (stage, standing, branch, plan) => [stage, standing, branch && `branch ${branch}`, plan].filter(Boolean).join(', ')

const area = (scope, mine) => (scope?.area ? `Its area: ${areaSaid(scope, mine)}.` : 'It has not said its area.')

function line({ dir, state }, mine, name, mineId) {
  const waves = (state.sweep?.waves ?? []).filter((w) => isOpenWave(state, w))
  const waiting = state.status === 'with-you' || (state.asks ?? []).some((a) => !a.nowait && !a.wave)
  const standing = state.status === 'paused' ? 'paused' : waiting && 'waiting on the person'
  const parts = [
    place(state.stage, standing, state.branch, !state.sweep && written(dir)), // a sweep's plans are its waves'
    ...waves.map((w) => `wave ${w.n} ${place(w.stage ?? state.stage, w.waiting && 'waiting on the person', w.branch, written(`${dir}/waves/${w.n}`))}`),
  ]
  const age = `started ${state.createdAt < mine.createdAt ? 'before' : 'after'} yours`
  return `Also at work in this repository: ${name ? quoted(name) : 'another session'}: ${quoted(state.title)}, ${age}, ${parts.join('; ')}. ${area(state.scope, mineId)}`
}

/**
 * One line for each unfinished run of this run's repository that another open session drives, with its area, and one
 * for each other that holds an area with no session at it; then what to do about them at this moment ('start', 'plan'
 * or 'landed'). '' when there is none, or when anything fails.
 */
export function peers({ sessionId, run, moment }) {
  try {
    const mine = path.basename(run.dir)
    const others = listRuns(path.dirname(run.dir))
      .filter(({ dir, state }) => path.basename(dir) !== mine && state.status !== 'finished' && state.status !== 'stopped')
    const driven = others.filter(({ state }) => drivenElsewhere(state, sessionId))
    const started = driven.length && claudeStarts(processes())
    const listed = new Set()
    const lines = driven.flatMap((other) => {
      const record = currentRecord(sessionFile(home(), other.state.driver), started)
      if (!record) return []
      listed.add(other)
      return [line(other, run.state, sessionRecord(record.claudePid).name, mine)]
    })
    const left = others.filter((other) => !listed.has(other) && other.state.scope?.area).map(({ state }) =>
      `Also open in this repository: ${quoted(state.title)}, ${state.status === 'paused' ? 'paused, ' : ''}no session at it now. ${area(state.scope, mine)}`)
    if (!lines.length && !left.length) return ''
    const share = moment !== 'landed' && howToShare(!(lines.length && moment === 'plan'))
    return [...lines, ...left, [lines.length && ENDING[moment], share].filter(Boolean).join(' ')].filter(Boolean).join('\n')
  } catch {
    return ''
  }
}
