import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isOpenWave } from '../../lib/banner.mjs'
import { repoKey, runsDir, sessionFile } from '../../lib/key.mjs'
import { whipDir } from '../../lib/whip.mjs'
import { drivenElsewhere, listRuns } from './runs.mjs'
import { scrub } from './outside-file.mjs'
import { areaSaid, howToShare, loadOf, quoted } from './scopes.mjs'
import { sessionRecord } from './session-record.mjs'
import { claudeStarts, currentRecord, processes } from './share.mjs'
import { home, mainCheckout, readJson, readText } from './store.mjs'
import { added, eachSaid, matcher, PASTES, PASTE_STARTS } from './transcript.mjs'
import { others } from './whip-watch.mjs'

const SKILL = fileURLToPath(new URL('../../skills/lcw/SKILL.md', import.meta.url))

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
        // a run waiting on the person, or with nothing listed before its Build, is only not planned yet
        && state.status !== 'with-you' && (load.total > 0 || ['Build', 'Review', 'Ship'].includes(state.stage))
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
    return `${room.join('; ')}. Offer what you cannot start soon (colleagues: ${SKILL}); if nobody has room, carry on.`
  } catch {
    return ''
  }
}

/** Whether a session in this folder works in the repository; a folder that is gone is told by the nearest one above it. */
function inRepository(root) {
  const known = new Map()
  const trees = listRuns(runsDir(home(), repoKey(root))).flatMap(({ state }) => [state.worktree, ...(state.sweep?.waves ?? []).map((w) => w.worktree)]).filter(Boolean)
  const look = (cwd) => {
    let dir = cwd
    while (!fs.existsSync(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir)
    if (dir !== cwd && trees.some((tree) => cwd === tree || cwd.startsWith(`${tree}/`))) return true
    return mainCheckout(dir) === root
  }
  return (cwd) => {
    if (typeof cwd !== 'string' || !cwd) return false
    if (!known.has(cwd)) known.set(cwd, look(cwd))
    return known.get(cwd)
  }
}

/** The folder a session last worked in, from the end of its transcript. */
function folderOf(file) {
  for (const line of added(file, 0, 1024 * 1024).lines.reverse()) {
    if (line.includes('"cwd"')) try { const { cwd } = JSON.parse(line); if (cwd) return cwd } catch {}
  }
  return null
}

/**
 * The transcripts of the sessions named by id or name, or by a part of one: an open session first, else an ended one.
 * Of several that fit, those of this repository; one of the sessions that ask (`mine`) only when no other fits.
 */
function sessionsNamed(word, mine, here) {
  const want = word.toLowerCase()
  const open = others('')?.sessions ?? [] // '' is nobody: the session that asks is told when it names itself
  const names = readJson(`${whipDir(home())}/names.json`) ?? {}
  const projects = `${process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`}/projects`
  const all = []
  for (const dir of fs.readdirSync(projects)) {
    let files = []
    try { files = fs.readdirSync(`${projects}/${dir}`) } catch {}
    for (const file of files) if (file.endsWith('.jsonl')) all.push({ id: file.slice(0, -6), name: names[file.slice(0, -6)], file: `${projects}/${dir}/${file}` })
  }
  const whole = (s) => s.id === word || (word.length >= 4 && s.id.startsWith(word)) || s.name === word
  const part = (s) => String(s.name ?? '').toLowerCase().includes(want)
  for (const fits of [whole, part]) {
    const found = [open, all].map((list) => list.filter(fits))
    const theirs = found.map((list) => list.filter((s) => !mine.includes(s.id)))
    const several = new Set(theirs.flat().map((s) => s.id)).size > 1
    const hits = (several ? theirs.map((list) => list.filter((s) => here(folderOf(s.file)))) : []).concat(theirs, found).find((list) => list.length)
    if (hits) return hits
  }
  return []
}

// words that agree, or answer, without saying to what
const BARE = new Set(('yes yeah yep yup y ye no nope nah n ok okay okey k kk sure please go goes ahead do does it its that thats this these those them so all both good fine great perfect '
  + 'right correct exactly agreed agree approve approved approval lgtm proceed continue carry on start begin thanks thank you now then nice cool sounds looks is are and just very well yours i we im me my to with have '
  + 'can may let lets the a b c d option number one two three first second third course of absolutely definitely indeed done for ill allow allowed confirm confirmed accept accepted').split(' '))
/** Whether a message only agrees or answers, naming nothing. */
export const saysNothing = (text) => {
  const words = String(text).replace(PASTES, ' ').replace(/^\s*\/\S+/, '').toLowerCase().replace(/['’‘`]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []
  return (words.length < 2 && words.join('').length < 12) || words.every((w) => BARE.has(w) || /^\d+$/.test(w))
}
const REFUSED = /^\s*(?:(?:no|nope|nah)(?:\s+thanks?(?:\s+you)?)?|not (?:now|yet)|never|cancel|stop|wait|later|something else|none of (?:these|them|those))\s*[.!]*\s*$/i
const refused = ({ text, pressed }) => REFUSED.test(text) || (pressed && /^\s*(?:no|nope|nah)\s*[,.:;!(–—-]/i.test(text))

/**
 * The approval box that held this button when the session pressed it, as { title, asked }, from the ledgers of the runs
 * that session drives or is still bound to, as after a /clear; null when that cannot be told.
 */
function approvalBox(root, session, said) {
  const bound = readJson(sessionFile(home(), session))?.runDir
  const held = []
  for (const { dir, state } of listRuns(runsDir(home(), repoKey(root)))) {
    if (state.driver !== session && !(bound && path.resolve(bound) === path.resolve(dir))) continue
    let asked = null
    for (const line of (readText(`${dir}/ledger.md`) ?? '').split('\n')) {
      const [, at, what] = /^- (\S+) (approval asked.*|approved by the person's own words.*|stage: .*|(?:stopped|finished|abandoned)\b.*)$/.exec(line) ?? []
      if (!at || Date.parse(at) > said.at) continue
      asked = what.startsWith('approval asked') ? what.slice('approval asked'.length).replace(/^: /, '').trim() : null
    }
    // with no labels given the box has one button, Go
    if (asked !== null && (asked && !asked.startsWith('(') ? asked.includes(said.text) : said.text === 'Go')) held.push({ title: String(state.title ?? state.id), asked })
  }
  return held.length === 1 ? held[0] : null
}

/** What keeps words of the person from approving work, or null; a press on an approval box gets the question of that box. */
function against(said, { root, session, here }) {
  if (!here(said.cwd)) return { why: 'those words are another repository\'s, and are not taken for work in this one', hidden: true }
  if (said.pressed && said.box === 'reply') {
    const box = refused(said) ? null : approvalBox(root, session, said)
    if (!box) return { why: `that is the button ${quoted(said.text)} on a box of LCW's, and no approval box that offered it as a yes can be found, so it approves no work` }
    said.question = `Is this what you want built? The approval box of the run ${quoted(box.title, 200)}${box.asked ? `, which offered: ${box.asked}` : ''}`
    return null
  }
  if (said.box === 'other') return { why: `that is the button ${quoted(said.text)} on a box of LCW's that approves no work` }
  if (said.question) return refused(said) ? { why: `they answered ${quoted(said.text)}, which says no, to the question ${quoted(said.question, 300)}` } : null
  return saysNothing(said.text) ? { why: `${quoted(said.text)} says nothing on its own, and no question or box shows what it answered; give words of theirs that name the work` } : null
}

/**
 * The latest message the person typed or pressed in the session named that holds the quote and can approve work of
 * this run's repository: { found: { at, text, pressed, later, question?, where } }, else { why }. later counts
 * the person's messages of this repository there after that one.
 */
export function wordsFrom(word, quote, { repoRoot, mine }) {
  try {
    const root = mainCheckout(repoRoot)
    const here = inRepository(root)
    const sessions = sessionsNamed(word, mine, here)
    if (sessions.length !== 1) return { why: sessions.length ? `more than one session is ${quoted(word)}: ${sessions.map((s) => s.id).join(', ')}` : `no session is ${quoted(word)}` }
    const [{ id, file }] = sessions
    if (mine.includes(id)) return { why: `${quoted(word)} is this session itself, whose approval is asked with lcw approval` }
    const [holds, near] = [matcher(quote), matcher(quote, { search: true })]
    const all = []
    let pasted = false, total = 0
    if (!eachSaid(file, (s) => {
      if (here(s.cwd)) total++
      if (holds(s)) all.push({ ...s, upTo: total })
      else pasted ||= s.text.includes(PASTE_STARTS) && here(s.cwd) && near(s)
    })) return { why: 'its transcript could not be read to the end' }
    let last = null, passed = 0
    for (const said of all.reverse()) {
      const no = against(said, { root, session: id, here })
      if (!no) return { found: { at: new Date(said.at).toISOString(), text: scrub(said.text), pressed: !!said.pressed, later: total - said.upTo, ...(said.question ? { question: scrub(said.question) } : {}), where: file }, ...(last ? { passed: { count: passed, why: last.hidden ? last.why : scrub(last.why) } } : {}) }
      last ??= no
      passed++
    }
    if (last) return { why: last.hidden ? last.why : scrub(last.why) }
    return { why: `${pasted ? 'only text the person pasted there holds' : 'nothing the person typed or pressed there holds'} ${quoted(quote)}` }
  } catch {
    return { why: 'its transcript could not be read' }
  }
}
