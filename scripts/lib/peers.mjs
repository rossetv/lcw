import path from 'node:path'
import { isOpenWave } from '../../lib/banner.mjs'
import { sessionFile } from '../../lib/key.mjs'
import { drivenElsewhere, listRuns } from './runs.mjs'
import { home, readJson } from './store.mjs'

const ENDING = {
  plan: 'Read its plan. If you both need the same piece, write to that session now: the run that started first builds it unless you agree otherwise. Its files are not taken, and nothing waits on it.',
  landed: 'If this changes what it builds on, tell that session now, in one message.',
}

// Claude Code's own session record is undocumented, so anything unexpected in it leaves the session unnamed
function sessionName(driver) {
  const pid = readJson(sessionFile(home(), driver))?.claudePid
  const name = readJson(`${process.env.CLAUDE_CONFIG_DIR || `${process.env.HOME}/.claude`}/sessions/${pid}.json`)?.name
  return (typeof name === 'string' && name.replace(/[\s\p{Cc}]+/gu, ' ').trim()) || 'another session'
}

const place = (stage, branch, plan) => [stage, branch && `branch ${branch}`, plan && `plan ${plan}`].filter(Boolean).join(', ')

function line({ dir, state }) {
  const waves = (state.sweep?.waves ?? []).filter((w) => isOpenWave(state, w))
  const parts = [
    place(state.stage, state.branch, !state.sweep && `${dir}/plan.md`), // a sweep's plans are its waves'
    ...waves.map((w) => `wave ${w.n} ${place(w.stage ?? state.stage, w.branch, `${dir}/waves/${w.n}/plan.md`)}`),
  ]
  return `Also at work in this repository: ${sessionName(state.driver)}: ${state.title}, ${parts.join('; ')}.`
}

/**
 * One line for each unfinished run of this run's repository that another open session drives, then what to do about
 * it at this moment ('plan' or 'landed'); '' when there is none, or when anything fails.
 */
export function peers({ sessionId, run, moment }) {
  try {
    const lines = listRuns(path.dirname(run.dir))
      .filter(({ state }) => state.status !== 'finished' && state.status !== 'stopped' && drivenElsewhere(state, sessionId))
      .map(line)
    return lines.length ? [...lines, ENDING[moment]].join('\n') : ''
  } catch {
    return ''
  }
}
