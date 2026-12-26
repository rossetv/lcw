// The one form of a bypass, the ledger lines it leaves and the list of them. LCW checks the form, not the truth.
import fs from 'node:fs'
import { scrub } from './outside-file.mjs'
import { home, readJson } from './store.mjs'

export const SENTENCE = 'I understand that this run\'s work must pass its Review before it is pushed, merged to main or deployed.'

const HEAD = 'false positive:'

/** The letters and digits of a text, lower case, each with where it stands in the text. */
function plain(text) {
  let letters = ''
  const spans = []
  for (const m of text.matchAll(/[\p{L}\p{N}]/gu)) {
    const lower = m[0].toLowerCase()
    letters += lower
    // one span for each unit indexOf counts, and a character can take two
    for (let i = 0; i < lower.length; i++) spans.push([m.index, m.index + m[0].length])
  }
  return { letters, spans }
}

const head = plain(HEAD).letters
const sentence = plain(SENTENCE).letters

/** The reason of a well-formed bypass, "false positive: <why>" with the sentence left out, or null where the form is wrong. */
export function reasonIn(text) {
  const said = String(text ?? '')
  const { letters, spans } = plain(said)
  if (!letters.startsWith(head)) return null
  const from = letters.indexOf(sentence, head.length)
  if (from < 0) return null
  const why = [said.slice(spans[head.length - 1][1], spans[from][0]), said.slice(spans[from + sentence.length - 1][1])]
    .map((part) => part.replace(/<why>/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s:;,.-]+|[\s:;,.-]+$/g, ''))
    .filter(Boolean).join(' ')
  if (why.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length < 3) return null
  return `${HEAD} ${why}`
}

/** The lines of a refusal that say what a bypass must hold, for lcw's flag or for the hook's comment. */
export function howTo(way) {
  const only = 'Only if this is a false positive, because the command ships nothing of this run\'s work,'
  const own = 'with <why> your own reason in three words or more'
  return way === 'hook'
    ? [`${only} run it again ending in this comment, ${own}:`, `  # lcw-bypass: ${HEAD} <why>. ${SENTENCE}`]
    : [`${only} add this, ${own}:`, `  --bypass "${HEAD} <why>. ${SENTENCE}"`]
}

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim()

export const bypassLine = ({ stage, command, reason, past }) =>
  `BYPASS, not standard LCW, in ${oneLine(stage)}: ${oneLine(command)}; reason: ${oneLine(reason)}; went past: ${oneLine(past)}`

// the words stand right after the line's time, so a note that only quotes such a line is none
const NEW = /^- (\S+) BYPASS, not standard LCW, in ([^:]*): (.*?); reason: (false positive:.*); went past: /
const OLD = /^- (\S+) BYPASS, not standard LCW: (.*); went past: (.*)$/

/** A ledger line as { at, stage, command, reason }, or null. The older line has no stage, and its command is the refusal it went past. */
export function readBypass(line) {
  const text = String(line).trimEnd()
  const now = NEW.exec(text)
  const old = now ? null : OLD.exec(text)
  const at = Date.parse((now ?? old)?.[1])
  if (Number.isNaN(at)) return null
  return now ? { at, stage: now[2], command: now[3], reason: now[4] } : { at, stage: null, command: old[3], reason: old[2] }
}

export const failedLine = ({ stage, why, command }) =>
  `The check before publishing failed, in ${oneLine(stage)}: ${oneLine(why)}; let through unchecked: ${oneLine(command)}`

const FAILED = /^- (\S+) The check before publishing failed, in ([^:]*): (.*?); let through unchecked: (.*)$/

export function readFailed(line) {
  const m = FAILED.exec(String(line).trimEnd())
  const at = Date.parse(m?.[1])
  return Number.isNaN(at) ? null : { at, stage: m[2], why: m[3], command: m[4] }
}

const entries = (dir) => { try { return fs.readdirSync(dir) } catch { return [] } }

/** The bypasses of every run on this machine, newest first, each with its run's name. A wave's ledger repeats the run's, so it is not read. */
export function everyBypass() {
  const all = []
  for (const repo of entries(`${home()}/repos`)) {
    for (const id of entries(`${home()}/repos/${repo}/runs`)) {
      const dir = `${home()}/repos/${repo}/runs/${id}`
      let ledger
      try { ledger = fs.readFileSync(`${dir}/ledger.md`, 'utf8') } catch { continue }
      const found = ledger.split('\n').map(readBypass).filter(Boolean)
      if (!found.length) continue
      const run = readJson(`${dir}/state.json`)?.name ?? id
      all.push(...found.map((b) => ({ ...b, run })))
    }
  }
  return all.sort((a, b) => b.at - a.at)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n) => String(n).padStart(2, '0')

/** A long text as its beginning and its end, saying how much is left out between them. */
export function bothEnds(text, most) {
  const all = [...String(text)]
  if (all.length <= most) return String(text)
  const head = Math.ceil(most / 2)
  return `${all.slice(0, head).join('')} [... ${all.length - most} characters left out ...] ${all.slice(head - most).join('')}`
}

const SHOWN = 50

/** The newest of the list as text: the time, run and command, and the reason under the command. Local time. */
export function printBypasses(list, now = Date.now()) {
  if (!list.length) return 'no bypasses on this machine'
  const year = new Date(now).getFullYear()
  const lines = list.slice(0, SHOWN).map(({ at, run, stage, command, reason }) => {
    const d = new Date(at)
    const day = `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === year ? '' : ` ${d.getFullYear()}`}`
    const when = `${day} ${two(d.getHours())}:${two(d.getMinutes())}  `
    // cleaned before the cut, which could leave half a token unrecognised
    const clean = (text) => bothEnds(scrub(text), 200)
    return `${when}${scrub(run)}${stage ? `, in ${scrub(stage)}` : ''}   ${clean(command)}\n${' '.repeat(when.length)}${clean(reason)}`
  })
  if (list.length > SHOWN) lines.push(`and ${list.length - SHOWN} older`)
  return lines.join('\n')
}
