import path from 'node:path'
import { isOpenWave } from '../../lib/banner.mjs'
import { stampOf } from '../../lib/format.mjs'
import { repoKey, runsDir, sessionFile } from '../../lib/key.mjs'
import { listRuns } from './runs.mjs'
import { sessionRecord } from './session-record.mjs'
import { claudeStarts, currentRecord, processes } from './share.mjs'
import { home } from './store.mjs'

/** What to do about the others' areas; `settle` is false where the words around it already say how to settle an overlap. */
export const howToShare = (settle = true) => `Say your own area before you build (lcw scope "<area>"),${settle ? ' settle an overlap by talking to that session,' : ''} and hand over or agree when the person asks you for something in another's area.`

/** Another session's words, quoted and cut so that they cannot read as LCW's own. */
export const quoted = (text, max = 60) => {
  const all = [...String(text).replace(/[\s\p{Cc}]+/gu, ' ').replaceAll('"', "'").trim()]
  return `"${all.length > max ? `${all.slice(0, max - 1).join('')}…` : all.join('')}"`
}

/** A value as one word of a shell command that is printed to be run. */
export const shellWord = (text) => `"${String(text).replace(/["\\$`]/g, '\\$&')}"`

const oneLine = (text) => String(text ?? '').replace(/[\s\p{Cc}]+/gu, ' ').trim()
const strings = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [])

/** The id of the run of this repository named by id or name, else the words as given. */
const runNamed = (repoRoot, said) => {
  if (!repoRoot) return said
  const runs = listRuns(runsDir(home(), repoKey(repoRoot))).map((r) => ({ id: path.basename(r.dir), ...r.state }))
  const open = (r) => r.status !== 'finished' && r.status !== 'stopped'
  const named = runs.find((r) => r.id === said) ?? runs.find((r) => r.name === said && open(r)) ?? runs.find((r) => r.name === said)
  return named?.id ?? said
}

const words = (text) => ` ${String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

/** For lcw's change(): the ledger's words, and the run's area set in its state; apply gives what that dropped and the commands that give it back, or ''. */
export function scopeChange({ area, folders, with: agreed }) {
  const said = oneLine(area)
  const dirs = String(folders ?? '').split(',').map(oneLine).filter(Boolean)
  const other = oneLine(agreed)
  return {
    note: `scope: ${said}${dirs.length ? ` (folders ${dirs.join(', ')})` : ''}${other ? `, agreed with ${other}` : ''}`,
    apply(state) {
      // folders and agreements were about the area they were given for: one that grew still holds it, any other starts afresh
      const old = state.scope
      const same = old?.area === said ? old : null
      const kept = same || (words(old?.area).trim() && words(said).includes(words(old.area))) ? old : null
      const before = strings(kept?.with)
      const run = other && runNamed(state.repoRoot, other)
      state.scope = {
        area: said,
        folders: dirs.length ? dirs : strings(kept?.folders),
        since: same?.since ?? new Date().toISOString(),
        with: run && !before.includes(run) ? [...before, run] : before,
      }
      const lostDirs = kept || dirs.length ? [] : strings(old?.folders)
      const lostRuns = kept ? [] : strings(old?.with).filter((id) => id !== run)
      const lost = [lostDirs.length && `folders ${lostDirs.join(', ')}`, lostRuns.length && `agreed with ${lostRuns.join(', ')}`].filter(Boolean)
      if (!lost.length) return ''
      // --with takes one run, so each agreement has a line of its own
      const again = (lostRuns.length ? lostRuns : [null]).map((id, i) => [`lcw scope ${shellWord(said)}`,
        !i && lostDirs.length && `--folders ${shellWord(lostDirs.join(','))}`, id !== null && `--with ${shellWord(id)}`].filter(Boolean).join(' '))
      return `This is another area, so what was said of the last one no longer stands: ${lost.join('; ')}. If it does:\n${again.join('\n')}`
    },
  }
}

export function scopeEnd() {
  return { note: 'scope done', apply(state) { state.scope = null } }
}

/** One run's area in words, for a line about it; `mine` is the id of the run that reads it. */
export function areaSaid(scope, mine) {
  if (!scope?.area) return 'has not said its area'
  const { area, folders, since, with: agreed } = scope
  return [
    `${quoted(area, 120)}${strings(folders).length ? ` (folders ${quoted(strings(folders).join(', '), 80).slice(1, -1)})` : ''}`,
    typeof since === 'string' && `since ${stampOf(since, 16)}`,
    strings(agreed).length && `agreed with ${strings(agreed).map((id) => (id === mine ? 'yours' : id)).join(', ')}`,
  ].filter(Boolean).join(', ')
}

const count = (n, what) => `${n || 'no'} ${what}${n === 1 ? '' : 's'}`

/** How much a run has on: the waves or tasks open or queued (total), and the same in words, as [now, later]. */
export function loadOf(state) {
  const sweep = state.shape === 'sweep' || !!state.sweep
  const list = (sweep ? state.sweep?.waves : state.tasks) ?? []
  const now = list.filter((x) => (sweep ? isOpenWave(state, x) : x?.status === 'running')).length
  const later = list.filter((x) => x?.status === (sweep ? 'queued' : 'todo')).length
  const said = sweep ? [`${count(now, 'wave')} open`, `${later || 'none'} queued`] : [`${count(now, 'task')} at work`, `${later || 'none'} to come`]
  return { total: now + later, said }
}

const held = (state) => (state.status !== 'paused' ? '' : state.pausedReason === 'mark' ? ', at its usage mark' : ', paused')

/** The open runs of a repository and what each holds (area null where it has not said). */
export function scopesIn(key, exceptRunId) {
  return listRuns(runsDir(home(), key)).flatMap(({ dir, state }) => {
    const run = path.basename(dir)
    if (run === exceptRunId || state.status === 'finished' || state.status === 'stopped') return []
    const scope = typeof state.scope?.area === 'string' && oneLine(state.scope.area) ? state.scope : null
    return [{
      run, title: String(state.title ?? run), paused: state.status === 'paused', load: `${loadOf(state).said.join(', ')}${held(state)}`,
      driver: state.driver ?? null, sessionName: oneLine(state.sessionName),
      area: scope?.area ?? null, folders: strings(scope?.folders), since: scope?.since ?? null, with: strings(scope?.with),
    }]
  })
}

/** A line for each of these folders that another open run's area already names, or holds, or lies in; '' when none. */
export function sharedFolders(key, runId, folders) {
  const under = (folder) => `${folder.replace(/^\.\//, '').replace(/\/+$/, '')}/`
  return scopesIn(key, runId).flatMap((other) => folders.flatMap((folder) => {
    const theirs = other.folders.find((f) => under(f).startsWith(under(folder)) || under(folder).startsWith(under(f)))
    return theirs ? [`Shared: your folder ${folder} and ${theirs} of ${other.run} ${quoted(other.title, 40)}. Settle with that session who does what there.`] : []
  })).join('\n')
}

/** A function giving a run's session's name: the open session's own, else the title the run keeps, else ''. */
export function sessionNames() {
  let started = new Map()
  try { started = claudeStarts(processes()) } catch {}
  const record = (driver) => driver && currentRecord(sessionFile(home(), driver), started)
  const nameOf = ({ driver, sessionName }) => {
    const found = record(driver)
    return (found && sessionRecord(found.claudePid).name) || oneLine(sessionName)
  }
  // without a list of processes nothing is known of who is there
  nameOf.gone = ({ driver }) => started.size > 0 && !record(driver)
  return nameOf
}

/** What a session is told about the other open runs' areas; '' when there is no other. `bystander`: it has no run. */
export function scopeLines(key, exceptRunId, bystander = false) {
  try {
    // a session with no run has no area to set or settle, so a run that named none tells it nothing
    const others = scopesIn(key, exceptRunId).filter((s) => !bystander || s.area)
    if (!others.length) return ''
    const nameOf = sessionNames()
    const lead = (s) => { const name = nameOf(s); return name ? `${quoted(name)}: ` : '' }
    return [
      'Areas of the other open runs in this repository (agreements, not locks):',
      ...others.map((s) => `- ${lead(s)}${s.run} ${quoted(s.title, 40)}: ${areaSaid(s, exceptRunId)}; ${s.load}${nameOf.gone(s) ? ', no session at it now' : ''}`),
      bystander ? 'When the person asks you for something in one of these, hand it over or agree with that session first.' : howToShare(),
    ].join('\n')
  } catch {
    return ''
  }
}
