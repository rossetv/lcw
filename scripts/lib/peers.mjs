import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isOpenWave } from '../../lib/banner.mjs'
import { sessionFile } from '../../lib/key.mjs'
import { whipDir } from '../../lib/whip.mjs'
import { drivenElsewhere, listRuns } from './runs.mjs'
import { scrub, saidIn } from './outside-file.mjs'
import { areaSaid, howToShare, loadOf, quoted } from './scopes.mjs'
import { sessionRecord } from './session-record.mjs'
import { claudeStarts, currentRecord, processes } from './share.mjs'
import { home, readJson } from './store.mjs'
import { eachLine } from './transcript.mjs'
import { others } from './whip-watch.mjs'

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

const ROOM_EVERY_MS = 30 * 60000

/**
 * The line that says another open run of this repository has room for some of this one's work, or ''. It notes in
 * run.state when it was said, which the caller saves.
 */
export function roomHint({ run, sessionId, now }) {
  try {
    const mine = loadOf(run.state).total
    if (mine < 3 || now - run.state.roomSaidAt < ROOM_EVERY_MS) return ''
    const light = listRuns(path.dirname(run.dir))
      .map((other) => ({ ...other, load: loadOf(other.state) }))
      .filter(({ dir, state, load }) => path.basename(dir) !== path.basename(run.dir) && !['finished', 'stopped', 'paused'].includes(state.status)
        && load.total * 2 <= mine && drivenElsewhere(state, sessionId))
    if (!light.length) return ''
    const started = claudeStarts(processes())
    const room = light.sort((a, b) => a.load.total - b.load.total).flatMap(({ state, load }) => {
      const record = currentRecord(sessionFile(home(), state.driver), started)
      if (!record) return []
      return [`${quoted(sessionRecord(record.claudePid).name || state.sessionName || state.title)} has ${load.said.join(' and ')}`]
    }).slice(0, 2)
    if (!room.length) return ''
    run.state.roomSaidAt = now
    return `${room.join('; ')}. Offer what you cannot start soon (Colleagues, in the skill); if nobody has room, carry on.`
  } catch {
    return ''
  }
}

const plain = (text) => String(text).toLowerCase().replace(/['’‘`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Whether a message holds the words quoted; under three words only the whole message counts. */
function holds(quote) {
  const parts = String(quote).split(/\.{3,}|…/).map(plain).filter(Boolean)
  const short = parts.join(' ').split(' ').length < 3
  return (message) => {
    const text = ` ${plain(message)} `
    if (short) return !!parts.length && text.trim() === parts.join(' ')
    let from = 0
    return parts.every((p) => {
      const i = text.indexOf(` ${p} `, from)
      from = i + p.length + 1
      return i >= 0
    })
  }
}

/** The transcripts of the sessions named by id or name, or by a part of one: an open session first, else an ended one. */
function sessionsNamed(word) {
  const want = word.toLowerCase()
  const open = others('')?.sessions ?? [] // '' is nobody: a session asking finds its own words too
  const names = readJson(`${whipDir(home())}/names.json`) ?? {}
  const projects = `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/projects`
  const ended = () => {
    const found = []
    for (const dir of fs.readdirSync(projects)) {
      let files = []
      try { files = fs.readdirSync(`${projects}/${dir}`) } catch {}
      for (const file of files) if (file.endsWith('.jsonl')) found.push({ id: file.slice(0, -6), name: names[file.slice(0, -6)], file: `${projects}/${dir}/${file}` })
    }
    return found
  }
  const byId = (s) => s.id === word || (word.length >= 4 && s.id.startsWith(word))
  const whole = (s) => byId(s) || s.name === word
  let hits = open.filter(whole)
  if (hits.length) return hits
  const all = ended()
  hits = all.filter(whole)
  if (hits.length) return hits
  return [open, all].map((list) => list.filter((s) => String(s.name ?? '').toLowerCase().includes(want))).find((list) => list.length) ?? []
}

/** The person's own words in a transcript row. A plugin's prompt counts only where it is LCW's report of a press, and then only what was pressed. */
function ownWords(row) {
  const origin = (row.type === 'attachment' ? row.attachment : row)?.origin
  if (row.isSidechain) return []
  if (origin?.kind !== 'plugin') return saidIn(row)
  const content = row.message?.content
  const raw = typeof content === 'string' ? content : (content ?? []).map((b) => b?.text ?? '').join('\n')
  if (origin.name !== 'lcw' || !(origin.asUser || raw.startsWith('LCW: the person '))) return []
  // a press LCW's report cannot be taken apart for would bring the report's own words with it
  return saidIn(row).filter((s) => origin.asUser || !s.text.startsWith('LCW:'))
}

/**
 * The latest message the person typed or pressed in the session named that holds the quote:
 * { found: { at, text, pressed, question?, where, session } }, else { why }.
 */
export function wordsFrom(word, quote) {
  try {
    const sessions = sessionsNamed(word)
    if (sessions.length !== 1) return { why: sessions.length ? `more than one session is ${quoted(word)}: ${sessions.map((s) => s.id).join(', ')}` : `no session is ${quoted(word)}` }
    const [{ id, file }] = sessions
    const match = holds(quote)
    let found = null
    const read = eachLine(file, (line) => {
      try {
        const row = JSON.parse(line)
        const at = Date.parse(row.timestamp)
        for (const s of ownWords(row)) {
          if (at && match(s.text)) found = { at: new Date(at).toISOString(), text: scrub(s.text), pressed: !!s.pressed, ...(s.question ? { question: scrub(s.question) } : {}), where: file, session: id }
        }
      } catch {}
    })
    if (!read) return { why: 'its transcript could not be read to the end' }
    return found ? { found } : { why: `nothing the person typed or pressed there holds ${quoted(quote)}` }
  } catch {
    return { why: 'its transcript could not be read' }
  }
}
