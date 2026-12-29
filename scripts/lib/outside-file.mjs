// The facts an outside reader is given about a run or a session, put together with no model: the person's own words
// and the bare list of work, never why the run did anything.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { isoLocal } from '../../lib/format.mjs'
import { repoKey, runsDir, sessionFile, runPaths } from '../../lib/key.mjs'
import { home, readJson, readText, writeJson, mainCheckout, namesUnder } from './store.mjs'
import { listRuns } from './runs.mjs'
import { asPasted, eachLine, eachSaid, matcher, PASTE_STARTS, PASTES, resultsOf, saidOn } from './transcript.mjs'

const ROOM = 600_000 // characters, well under one reader's window
const LONG = 1500 // a message is never cut shorter than this to make room
const HOUR = 3600_000

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || `${process.env.HOME}/.claude`
const stamp = (at) => isoLocal(at).slice(0, 16)
const squash = (text) => String(text).replace(/\s+/g, ' ').trim()
const parse = (line) => { try { return JSON.parse(line) } catch { return null } }
const within = (dir, roots) => roots.some((r) => dir === r || dir.startsWith(`${r}/`))

// every expression here must take time in proportion to the text, since a paste may be any repeated shape: one that
// can fail after a long run starts only where the run starts, or is bounded
const SECRETS = [
  /-----BEGIN (?:[A-Z]{1,20} ){0,4}PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z]{1,20} ){0,4}PRIVATE KEY-----|$)/g,
  /(?<![\w-])eyJ[\w-]+(?:\.[\w-]*){2,4}/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g, /\bgithub_pat_\w{20,}/g, /\bsk-[\w-]{16,}/g, /\bxox[abeoprs]-[\w-]{10,}/g, /\bAKIA[A-Z0-9]{16}\b/g,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g, /\bglpat-[\w-]{16,}/g, /\bnpm_[A-Za-z0-9]{30,}/g, /\bAIza[\w-]{30,}/g,
  /\b[0-9a-f]{48,}\b/g,
  // long random strings of capitals and digits
  /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{14,}\b/g,
]
// long random strings of mixed case with digits; a long camelCase name has the same letters, but is made of words
const MIXED = /(?<![A-Za-z0-9+=_])(?=[A-Za-z0-9+=]*[a-z])(?=[A-Za-z0-9+=]*[A-Z])(?=(?:[A-Za-z+=]*\d){2})[A-Za-z0-9+=]{24,}/g
// each branch can end in one place only, or a long name that fails would be tried every way there is to split it
const WORDS = /^(?:[A-Z]?[a-z]{2,}(?![a-z])|[A-Z]+(?=[A-Z][a-z]{2}|\d|$)|\d+(?!\d))*$/
const BEARER = /(\bAuthorization["']?\s{0,20}[:=]\s{0,20}["']?(?:Bearer|Basic|token)\s{1,20}|\bBearer\s{1,20}(?=[\w.~+/=-]{0,500}\d))[\w.~+/=-]{8,}/gi
const LINK_PASSWORD = /(\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s/:@]{0,200}:)[^\s/]{1,500}(?=@)/gi

// a setting's name, then what follows it: the rest of the name, a closing quote, the separator and the value
const NAME = /password|passwd|passphrase|secrets?|token|api[_ -]?keys?|access[_ -]?keys?|private[_ -]?keys?|_(?:pass|pwd)(?![a-z])/gi
const AFTER = /([\w-]{0,80})(\\?["'])?(\s{0,20})(=>|=|:|(?<=\s)is\b)(\s{0,20})("(?:[^"\\\n]|\\.){0,2000}"|'[^'\n]{0,2000}'|\S{1,200})/iy
const REST = /\S*/y

/** The end of a value without the punctuation that closes the sentence or the structure round it. */
function trimmed(value, marks) {
  let end = value.length
  while (end && marks.includes(value[end - 1])) end--
  return value.slice(0, end)
}

/** The values of settings named for a secret taken out. Where in doubt the words stay: they are the person's. */
function hideNamed(text) {
  let out = ''
  let done = 0
  for (const found of text.matchAll(NAME)) {
    if (found.index < done) continue
    AFTER.lastIndex = found.index + found[0].length
    const after = AFTER.exec(text)
    if (!after) continue
    const [, more, quote, before, separator, behind, value] = after
    const name = found[0]
    // the name may carry on (SECRET_KEY, passwordHash), but not into another word (tokenizer)
    if (!/^(?:$|[_\-\d]|key|value|hash)/i.test(more)) continue
    // PASS and PWD mean a password only at the end of a name in capitals: PWD alone is a folder
    if (/^_(?:pass|pwd)$/i.test(name) && !(name === name.toUpperCase() && !more && separator === '=')) continue
    const quoted = value[0] === '"' || value[0] === "'"
    // a quoted key with a quoted value, or a NAME=value line, is a setting whatever it holds
    const setting = quote
      ? quoted && [':', '=', '=>'].includes(separator)
      : separator === '=' && name === name.toUpperCase() && (quoted || !(before || behind))
    const open = quoted ? value[0] : ''
    const inner = trimmed(value.slice(open.length), '"\',;.)]}')
    if (!inner || /^(?:[{[]|(?:\(removed|null|true|false|none|undefined)$)/i.test(inner)) continue
    // a count of tokens is not a token; a bot's token also starts with digits, but goes on after a colon
    if (/token/i.test(name) && /^~?\d[\d_.,]*[km]?(?:$|[+,;/|()\[\]{}"'<>=])/i.test(inner)) continue
    if (!setting) {
      const word = trimmed(inner, '!?:')
      if (!(word.length >= 6 && !/\s/.test(word) && /[\d!@#$%^&*]/.test(word))) continue
    }
    const at = AFTER.lastIndex - value.length
    let end = AFTER.lastIndex
    let shut = value.slice(open.length + inner.length)
    // an unquoted value longer than was read goes whole
    if (value.length === 200 && !(quoted && value.endsWith(open))) {
      REST.lastIndex = end
      end += REST.exec(text)[0].length
      shut = ''
    }
    out += `${text.slice(done, at)}${open}(removed)${shut}`
    done = end
  }
  return out + text.slice(done)
}

/** A text with the tokens, keys and passwords of the usual shapes taken out. */
export const scrub = (text) => hideNamed(SECRETS.reduce((t, rx) => t.replace(rx, '(removed)'), String(text))
  .replace(LINK_PASSWORD, '$1(removed)')
  .replace(BEARER, '$1(removed)'))
  .replace(MIXED, (found) => (found.split(/[+=]/).every((part) => WORDS.test(part)) ? found : '(removed)'))

/** The repository's main checkout, its worktrees, and those its runs used. */
function rootsOf(root, runs) {
  const roots = new Set([root])
  try {
    const listed = execFileSync('git', ['-C', root, 'worktree', 'list', '--porcelain'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] })
    for (const line of listed.split('\n')) if (line.startsWith('worktree ')) roots.add(line.slice(9))
  } catch {}
  for (const { state } of runs) for (const tree of [state.worktree, ...(state.sweep?.waves ?? []).map((w) => w.worktree)]) if (tree) roots.add(tree)
  return [...roots]
}

function inRepository(folder) {
  try { execFileSync('git', ['-C', folder, 'rev-parse', '--git-dir'], { timeout: 10_000, stdio: 'ignore' }); return true } catch { return false }
}

/** The transcripts that may be this repository's, whose folder's name only suggests it, and those of `mine` wherever they are: { file, session }. */
function transcripts(roots, mine) {
  const base = `${claudeDir()}/projects`
  const names = roots.map((r) => r.replace(/[^A-Za-z0-9]/g, '-'))
  let dirs = []
  try { dirs = fs.readdirSync(base) } catch {}
  return dirs.flatMap((dir) => {
    if (!names.some((n) => dir === n || dir.startsWith(`${n}-`))) {
      return [...mine.keys()].map((session) => ({ file: `${base}/${dir}/${session}.jsonl`, session })).filter((t) => fs.existsSync(t.file))
    }
    try { return fs.readdirSync(`${base}/${dir}`).filter((f) => f.endsWith('.jsonl')).map((f) => ({ file: `${base}/${dir}/${f}`, session: f.slice(0, -6) })) } catch { return [] }
  })
}

/**
 * The messages in the lines added to one transcript, and how far it was read. A session opened outside the roots is
 * read only where it is `wanted`, and its messages are marked `elsewhere`.
 */
function readWords(file, session, was, roots, wanted) {
  // one passed over before it was wanted has had none of its messages taken
  let next = was?.ours === false && wanted && !was.taken ? 0 : was?.next ?? 0
  try { if (fs.statSync(file).size < next) next = 0 } catch { return { words: [], was } }
  let ours = was?.ours
  const words = []
  eachLine(file, (line, end) => {
    next = end
    if (ours === undefined && line.includes('"cwd"')) {
      const cwd = parse(line)?.cwd
      if (typeof cwd === 'string') ours = within(cwd, roots)
    }
    if (ours === false && !wanted) return
    try { for (const s of saidOn(line)) words.push({ at: s.at, session, text: scrub(s.text), pressed: s.pressed, ...(s.question ? { question: scrub(s.question) } : {}) }) } catch {}
  }, next)
  // until a row says where the session ran, nothing is kept and the file is read again
  if (ours === undefined) return { words: [], was }
  if (ours) return { words, was: { next, ours } }
  return wanted ? { words: words.map((w) => ({ ...w, elsewhere: true })), was: { next, ours, taken: true } } : { words: [], was: { next, ours } }
}

/** What Claude Code's prompt history holds of this repository and of the sessions in `mine`: older than any transcript it has deleted. */
function historyWords(roots, mine) {
  const words = []
  eachLine(`${claudeDir()}/history.jsonl`, (line) => {
    const row = parse(line)
    if (!row || typeof row.display !== 'string' || typeof row.project !== 'string') return
    const here = within(row.project, roots)
    if (!here && !mine.has(row.sessionId)) return
    const text = row.display.replace(/\[Pasted text #(\d+)[^\][]{0,200}\]/g, (mark, id) => {
      const paste = row.pastedContents?.[id]?.content
      return typeof paste === 'string' ? asPasted(paste) : mark
    }).trim()
    if (!text || /^\/\S+$/.test(text) || !Number(row.timestamp)) return
    words.push({ at: Number(row.timestamp), session: row.sessionId ?? '', text: scrub(text), pressed: false, ...(here ? {} : { elsewhere: true }) })
  })
  return words
}

/** What was offered beside a question: the options' texts hold what each would cost. */
const choicesOf = (options, chosen) => (options?.length
  ? ` [choices: ${options.map((o) => `${o.label}: ${o.meaning}${chosen(o) ? ' (chosen)' : ''}`).join(' | ')}]`
  : '')

/** The answers to a sweep's questions, which only its run records: pressed on LCW's box, or else the builder's record. */
export const sweepWords = (runs) => runs.flatMap(({ state }) => (state.questions ?? []).flatMap((q) => {
  if (!q.answeredAt) return []
  const option = q.options?.find((o) => o.key === q.pick)
  const text = q.words ?? (q.pick === 'park' ? 'leave it parked' : option ? `${option.label}: ${option.meaning}` : null)
  if (!text) return []
  const choices = choicesOf(q.options, (o) => !q.words && o.key === q.pick)
  return [{ at: q.answeredAt, session: state.driver ?? '', text: scrub(text), pressed: !q.words && !!q.pressed, question: scrub(q.text), choices }]
}))

// a transcript may hold a paste unmarked, so the marks do not tell two messages apart
const unmarked = (text) => squash(text.replaceAll(PASTE_STARTS, '').replaceAll(' [end of pasted text]', ''))
const whole = (w) => `${squash(w.text)}\0${squash(w.question ?? '')}`

/**
 * The sessions a reading is of, each with the time until which it was at this work: the one named, those bound to the
 * run, and those that drove it before, until another took it over.
 */
function sessionsOf(run, sessionId) {
  const until = new Map()
  if (run) {
    try {
      for (const f of fs.readdirSync(`${home()}/sessions`)) {
        const id = f.slice(0, -5)
        if (readJson(sessionFile(home(), id))?.runDir === run.dir) until.set(id, Infinity)
      }
    } catch {}
    for (const [id, at] of Object.entries(run.state.leftAt ?? {})) until.set(id, at)
  }
  for (const id of [sessionId, run?.state.driver]) if (id) until.set(id, Infinity)
  return until
}

/**
 * Every message the person sent in this repository, oldest first. What is read is kept in words.jsonl, since Claude
 * Code deletes transcripts after 30 days, and each transcript is read on from where it was left.
 * A folder that is no repository may hold every project the person has: only the sessions in `mine` are read there.
 * Those are read wherever they were opened, and what they hold from another folder is given for them alone.
 */
function gather(repoRoot, mine) {
  const root = mainCheckout(repoRoot)
  const repo = `${home()}/repos/${repoKey(root)}`
  const runs = listRuns(runsDir(home(), repoKey(root)))
  const roots = rootsOf(root, runs)
  const all_of_it = inRepository(root)
  const ours = (w) => (all_of_it && !w.elsewhere) || mine.has(w.session)
  const store = `${repo}/words.jsonl`
  const readFile = `${repo}/words-read.json`
  const text = readText(store) ?? ''
  const kept = text.split('\n').map(parse).filter((w) => w && typeof w.text === 'string' && Number(w.at))

  const read = readJson(readFile) ?? {}
  const fresh = []
  for (const { file, session } of transcripts(roots, mine).filter(ours)) {
    try {
      const got = readWords(file, session, read[file], roots, mine.has(session))
      fresh.push(...got.words)
      if (got.was) read[file] = got.was
    } catch {}
  }
  // a session with a transcript has all its messages there, so history adds only what transcripts no longer hold
  const sessions = new Set([...kept, ...fresh].filter((w) => !w.history).map((w) => w.session))
  // by session, since a copy of a session may be shown where the first is not
  const keyOf = (w) => `${w.session}\0${!!w.elsewhere}\0${w.at}\0${whole(w)}`
  const known = new Set(kept.map(keyOf))
  const typed = new Set([...kept, ...fresh].filter(ours).map((w) => unmarked(w.text)))
  for (const w of historyWords(roots, mine).filter(ours)) if (w.session ? !sessions.has(w.session) : !typed.has(unmarked(w.text))) fresh.push({ ...w, history: true })
  const added = fresh.filter((w) => !known.has(keyOf(w)))
  try {
    fs.mkdirSync(repo, { recursive: true })
    if (added.length) fs.appendFileSync(store, `${text && !text.endsWith('\n') ? '\n' : ''}${added.map((w) => JSON.stringify(w)).join('\n')}\n`)
    writeJson(readFile, read) // after the words, so that a failed write is read again
  } catch {}

  // one message can stand in several transcripts (a resumed session copies it): the whole text the same, and at once
  const last = new Map()
  const all = []
  // only a press counts of what a run records: what the person typed is in the conversation
  const presses = sweepWords(runs).filter((w) => w.pressed).map(({ choices, ...w }) => ({ ...w, question: `${w.question}${choices}` }))
  for (const w of [...kept, ...added, ...presses].filter((w) => ours(w) && !(w.elsewhere && w.at >= mine.get(w.session))).sort((a, b) => a.at - b.at)) {
    const key = whole(w)
    const before = last.get(key)
    if (before && w.at - before.at < 10 * 60_000) {
      if (w.at < mine.get(w.session) && !(before.at < mine.get(before.session))) before.session = w.session
      continue
    }
    const one = { ...w }
    last.set(key, one)
    all.push(one)
  }
  return { words: all, runs, roots }
}

/** The latest message of the person that holds the quote, or null: { at, text, pressed, question? }. With `run`, it is looked for wherever that run's reader is given words from. */
export function findWords(repoRoot, quote, sessionId, { answers = true, run = null } = {}) {
  let words = []
  try { words = gather(repoRoot, sessionsOf(run, sessionId)).words } catch {}
  const found = words.findLast(matcher(quote, { answers }))
  return found ? { at: new Date(found.at).toISOString(), text: found.text, pressed: !!found.pressed, ...(found.question ? { question: found.question } : {}) } : null
}

const said = (w, text = w.text) => (w.pressed ? `(pressed) ${text}${w.question ? ` <- to the question: ${w.question}` : ''}` : w.question ? `${text} <- to the question: ${w.question}` : text)

const leftOutMark = (n) => ` [... ${n} characters left out ...] `

function bothEnds(text, room) {
  const keep = Math.max(0, room - leftOutMark(text.length).length)
  const head = Math.ceil(keep / 2)
  return `${text.slice(0, head)}${leftOutMark(text.length - keep)}${text.slice(text.length - (keep - head))}`.slice(0, room)
}

const PASTE_KEEPS = 600 // what a paste is never cut below

/** The line in at most `most` characters where that can be had: a marked paste gives way before the words typed round it. */
function squeeze(line, most) {
  if (line.length <= most) return line
  const less = line.replace(PASTES, (paste) => (paste.length > PASTE_KEEPS ? bothEnds(paste, Math.max(PASTE_KEEPS, paste.length - (line.length - most))) : paste))
  return less.length <= most ? less : bothEnds(less, most)
}

/**
 * The person's latest messages in one session, oldest first. The newest is whole unless it is longer than only a paste
 * makes one. When they do not all fit, the older pastes are shortened, the oldest first, and then the oldest messages left out.
 */
export function latestWords({ transcript, room }) {
  const lines = []
  eachSaid(transcript, (s) => lines.push(`- ${stamp(s.at)}: ${scrub(said(s))}`))
  if (!lines.length) return ''
  const most = Math.floor((room * 2) / 3) // longer than this is taken for a paste, marked or not
  lines.push(squeeze(lines.pop(), most))
  let over = lines.join('\n').length - room
  for (let i = 0; i < lines.length - 1 && over > 0; i++) {
    const line = lines[i]
    const marked = line.includes(PASTE_STARTS)
    if (!marked && line.length <= most) continue
    // words typed round a marked paste are not cut to make room: the message is left out whole first
    const words = marked ? Math.min(most, line.replace(PASTES, ' '.repeat(PASTE_KEEPS)).length) : 0
    lines[i] = squeeze(line, Math.max(PASTE_KEEPS, words, line.length - over))
    over -= line.length - lines[i].length
  }
  if (over <= 0) return lines.join('\n')
  const note = (n) => `[... ${n} older messages left out ...]`
  let from = lines.length
  for (let used = note(from).length; from && used + lines[from - 1].length + 1 <= room; from--) used += lines[from - 1].length + 1
  return [note(from), ...lines.slice(from)].join('\n')
}

/** A ledger's entries up to now, a line with no time of its own joined to the one before it. */
function entries(file, now) {
  const list = []
  for (const line of (readText(file) ?? '').split('\n')) {
    const m = /^- (\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)) (.*)/.exec(line)
    if (m) list.push({ at: Date.parse(m[1]), text: m[2] })
    else if (list.length && line.trim()) list.at(-1).text += ` ${line.trim()}`
  }
  // scrubbed whole, before anything is cut: half a secret no longer has the shape that gives it away
  return list.filter((e) => e.at <= now).map((e) => ({ at: e.at, text: scrub(e.text) }))
}

// "in case" and "as" open a reason only in these forms: "in case-insensitive order" and "as one list" are the decision
const REASON = new RegExp([
  String.raw`\b(?:because|since|so that)\b|;`,
  String.raw`(?<=\s)(?:for safety|to be safe(?! (?:to|rather|than)\b))\b`,
  String.raw`(?<=\s)(?:just in case\b|in case (?=(?:the|a|an|it|they|we|you|someone|something|anyone)\b))`,
  String.raw`(?<=, )(?:in case\b(?!-| of\b)|to avoid\b|as (?=(?:the|a|an|it|its|they|this|that|these|those|there|we|nobody|otherwise|each|every|both|neither)\b))`,
].join('|'), 'i')
const reasonless = (text) => text.split(REASON)[0].replace(/(?<![\s,:(–—-])[\s,:(–—-]+$/, '').trim()

/** A sweep's waves by their ledgers: the open ones, oldest first, and the titles of what landed in two days. */
function sweepPieces(run, now) {
  let waves = []
  try { waves = fs.readdirSync(`${run.paths.dir}/waves`).sort((a, b) => a - b) } catch {}
  const open = []
  const shipped = []
  for (const n of waves) {
    const w = entries(`${run.paths.dir}/waves/${n}/ledger.md`, now)
    if (!w.length) continue
    const texts = w.map((e) => e.text)
    // in order: a fix added again, or a task set running again, is the wave's work once more
    const fixes = new Map()
    const out = new Set() // dropped, or parked for the person: no longer the wave's work
    const added = new Map()
    const done = new Set()
    for (const t of texts) {
      let m
      if ((m = /req (\S+) added: (.*)/.exec(t))) { fixes.set(m[1], m[2].slice(0, 150)); out.delete(m[1]) }
      else if ((m = /^req (\S+) (?:dropped|parked)/.exec(t))) { fixes.delete(m[1]); out.add(m[1]) }
      if ((m = /task (\S+) added: (.*)/.exec(t))) added.set(m[1], m[2].slice(0, 90))
      else if ((m = /task (\S+?): (?:done|dropped|parked)/.exec(t))) done.add(m[1])
      else if ((m = /task (\S+?): running/.exec(t))) done.delete(m[1])
    }
    const titles = [...fixes.values()]
    const status = run.state.sweep?.waves?.find((x) => String(x.n) === n)?.status
    // the ledger alone would call a wave shipped that lcw wave unship has put back
    if (status ? status === 'shipped' || status === 'merged' : texts.some((t) => /wave \d+ (shipped|merged)/.test(t))) {
      if (titles.length && now - w.at(-1).at < 48 * HOUR) shipped.push(titles.join('; ').slice(0, 240))
      continue
    }
    const tasks = [...added].flatMap(([id, title]) => (done.has(id) ? [] : [title]))
    const failed = texts.filter((t) => { const m = /req (\S+?): failing/.exec(t); return m && !out.has(m[1]) }).length
    const round = Math.max(0, ...texts.map((t) => Number(/review round (\d+)/.exec(t)?.[1] ?? 0)))
    open.push({ since: w[0].at, failed, round, title: titles.join('; ') || '(no title)', tasks })
  }
  return { waves: waves.length, open: open.sort((a, b) => a.since - b.since), shipped }
}

/** A Build's tasks and requirements by its ledger. */
function buildPieces(ledger) {
  const names = new Map()
  const reqs = new Map()
  const fails = new Map()
  const failing = new Map()
  const started = new Map()
  const status = new Map()
  const doneAt = new Map()
  let stage = '?'
  for (const { at, text } of ledger) {
    let m
    if ((m = /^task (\S+) added: (.*)/.exec(text))) names.set(m[1], m[2].slice(0, 140))
    else if ((m = /^task (\S+?): (\w+)/.exec(text))) {
      if (m[2] === 'running' && !started.has(m[1])) started.set(m[1], at)
      status.set(m[1], m[2])
      // a task set running again after this counts its hours from then
      if (['done', 'dropped', 'parked'].includes(m[2])) started.delete(m[1])
      doneAt.set(m[1], at)
    } else if ((m = /^req (\S+) added: (.*)/.exec(text))) reqs.set(m[1], m[2].slice(0, 140))
    else if ((m = /^req (\S+) renamed: (.*)/.exec(text))) reqs.set(m[1], m[2].replace(/; on the person's words, \d{4}-\d\d-\d\dT[\d:.]+Z: .*$/, '').slice(0, 140))
    else if ((m = /^req (\S+) dropped:/.exec(text))) for (const map of [reqs, fails, failing]) map.delete(m[1])
    else if ((m = /^req (\S+?): failing/.exec(text))) {
      fails.set(m[1], (fails.get(m[1]) ?? 0) + 1)
      if (!failing.has(m[1])) failing.set(m[1], at)
    } else if ((m = /^req (\S+?): (?:pass|partial)/.exec(text))) failing.delete(m[1])
    else if ((m = /^stage:? (\w+)/.exec(text))) stage = m[1]
  }
  const closed = (s) => new Set([...status].filter(([, now]) => s.includes(now)).map(([id]) => id))
  return { names, reqs, fails, failing, started, done: closed(['done', 'dropped', 'parked']), finished: closed(['done']), doneAt, stage }
}

/** The pieces of a run's work still open, longest open first: { title, since (ms, or null), failed }. */
export function openPieces(run, now) {
  const sweep = sweepPieces(run, now)
  if (sweep.waves) return sweep.open
  const b = buildPieces(entries(run.paths.ledger, now))
  return [
    ...[...b.started].filter(([id]) => !b.done.has(id) && b.names.has(id)).map(([id, since]) => ({ title: b.names.get(id), since, failed: 0 })),
    ...[...b.failing].map(([id, since]) => ({ title: b.reqs.get(id) ?? id, since, failed: b.fails.get(id) })),
  ].sort((x, y) => x.since - y.since)
}

/** A ledger answer's question and words; ['', ''] where the line could be parted more than one way. */
function parted(line, asked) {
  const known = asked.map((a) => a.q).filter((q) => line.startsWith(`${q} A: `)).sort((a, b) => b.length - a.length)[0]
  if (known) return [known, line.slice(known.length + 4)]
  const parts = line.split(' A: ')
  return parts.length === 2 ? parts : ['', '']
}

const latest = (lines, n) => (lines.length > n ? [`- (${lines.length - n} older ones left out)`, ...lines.slice(-n)] : lines)

/** The blocks of the work part: [{ name, lines, cut }], the higher `cut` left out first when the room is short. */
function work(run, now, told) {
  const ledger = entries(run.paths.ledger, now)
  const hours = (at) => ((now - at) / HOUR).toFixed(1)
  const blocks = []
  const block = (name, cut, lines) => blocks.push({ name, cut, lines })
  const end = ledger.findLast((e) => /^finished\b/.test(e.text))
  if (end) block('the finish', 0, [`This run finished at ${stamp(end.at)}`])

  const sweep = sweepPieces(run, now)
  if (sweep.waves) {
    block('open pieces of work', 1, sweep.open.map((w) => `- open for ${hours(w.since)} h${w.failed ? `, failed its check ${w.failed} times` : ''}${w.round > 1 ? `, review round ${w.round}` : ''}: ${w.title}${w.tasks.length ? `. Still being done: ${w.tasks.join('; ')}` : ''}`))
    block('what landed', 4, ['', `Landed in the last two days: ${sweep.shipped.length > 25 ? `(${sweep.shipped.length - 25} older waves left out) | ` : ''}${sweep.shipped.slice(-25).join(' | ') || 'nothing'}`])
  } else {
    const { names, reqs, fails, started, done, finished, doneAt, stage } = buildPieces(ledger)
    const open = [...names].filter(([id]) => !done.has(id)).sort(([a], [b]) => (started.get(a) ?? Infinity) - (started.get(b) ?? Infinity))
    const failing = openPieces(run, now).filter((p) => p.failed).map((p) => `- open for ${hours(p.since)} h, failed its check ${p.failed} times: ${p.title}`)
    const round = Math.max(stage === 'Review' ? 1 : 0, ...ledger.map((e) => Number(/^(?:review (?:passed on )?)?round (\d+)/.exec(e.text)?.[1] ?? 0)))
    block('open pieces of work', 1, [`Stage now: ${stage}`, ...(round ? [`Round of review: ${round}`] : []), ...failing,
      ...open.map(([id, n]) => (started.has(id) ? `- open for ${hours(started.get(id))} h: ${n}` : `- not started: ${n}`))])
    block('what it must do', 3, ['', `What it must do, by its own list: ${[...reqs].map(([id, n]) => n + (fails.has(id) ? ` (failed its check ${fails.get(id)} times)` : '')).join(' | ')}`])
    block('what is finished', 4, ['', `Finished in the last two days: ${[...names].filter(([id]) => finished.has(id) && now - doneAt.get(id) < 48 * HOUR).map(([, n]) => n).join('; ') || 'nothing'}`])
  }

  const answered = []
  const asked = []
  // a record that is no press is the person's only where they typed those words, after being asked
  const theirs = (words, from, to) => told.filter((w) => !w.pressed && w.at >= from && w.at <= to).some(matcher(words, { answers: true }))
  const how = (pressed, typed) => (pressed ? 'answered (pressed) ' : typed() ? 'answered ' : "the builder's record of an answer: ")
  for (const { at, text } of ledger) {
    let m
    if ((m = /^answered( \(pressed\))?: (Q: ([\s\S]*))/.exec(text))) {
      const [q, a] = parted(m[3], asked)
      const since = asked.findLast((x) => x.q === q)?.at ?? 0
      const offered = choicesOf(run.state.answeredAsks?.findLast((x) => squash(x.text) === squash(q))?.options, (o) => [o.label, `${o.label}: ${o.meaning}`].includes(a))
      answered.push({ at, q, line: `- ${stamp(at)}: ${how(m[1], () => q && theirs(a, since, at))}${q ? `"${a}" to: ${q}${offered}` : m[2]}` })
    }
    else if ((m = /^ask(?:, nothing waits)?: ([\s\S]*)/.exec(text))) asked.push({ at, q: m[1] })
  }
  for (const q of run.state.questions ?? []) {
    if (q.status === 'open') { asked.push({ at: q.at, q: q.text }); continue }
    const [answer] = sweepWords([{ state: { questions: [q] } }])
    if (answer) answered.push({ at: answer.at, q: q.text, line: `- ${stamp(answer.at)}: ${how(answer.pressed, () => theirs(answer.text, q.at ?? 0, answer.at))}"${answer.text}" to: ${q.text}${answer.choices}` })
  }
  const settled = new Set(answered.map((a) => squash(a.q)))
  const still = asked.filter((a) => !settled.has(squash(a.q))).sort((a, b) => a.at - b.at)
  block('the questions put to the person', 2, ['', 'Questions it put to the person lately, each with the answer:',
    ...latest(answered.sort((a, b) => a.at - b.at).map((a) => a.line), 10),
    'Still open:', ...(still.length ? latest(still.map((a) => `- since ${stamp(a.at)}: ${a.q}`), 10) : ['- none'])])

  // a marker stands at the start or after the sentence before it; "milestone 2 check:" reports a review, no decision
  const decided = ledger.flatMap((e) => {
    if (now - e.at >= 24 * HOUR || /^(answered|ask|BYPASS)\b/.test(e.text)) return []
    return e.text.split(/(?:^|(?<=[.;!?)])\s+)check: /).slice(1)
      .filter((d) => !/^(went ahead:|BYPASS|another session says)/.test(d))
      .map((d) => reasonless(d))
      .map((d) => `- ${d.slice(0, 200)}${d.length > 200 ? ` [... ${d.length - 200} characters left out ...]` : ''}`)
  })
  block('what it decided by itself', 2, ['', 'What it decided by itself in the last day, without its reasons:', ...(decided.length ? latest(decided, 25) : ['- nothing on record'])])
  return blocks
}

const COMMANDING = /\b(never|must not|do not|don't|only|always|no [a-z]+ (?:may|is|are)|at most|not allowed|forbidden)\b/i
const sentences = (text) => text.split(/(?<=[.!?:])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 25 && s.length < 260)

/** The first prompt of an agent's transcript and when it was given; only the head of the file is read. */
function briefOf(file) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(512 * 1024)
    const got = fs.readSync(fd, head, 0, head.length, 0)
    for (const line of head.toString('utf8', 0, got).split('\n')) {
      const row = parse(line)
      if (row?.type !== 'user') continue
      const content = row.message?.content
      return { at: Date.parse(row.timestamp), text: typeof content === 'string' ? content : (content ?? []).map((b) => b?.text ?? '').join(' ') }
    }
  } catch {} finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
  return null
}

const filesUnder = (dir) => {
  try { return namesUnder(dir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f)) } catch { return [] }
}

/** The sentences of command that recur in what the run told its agents in the last two days, by the transcripts of its sessions: { file, until }. */
function commands(sessions, since) {
  const found = new Map()
  const named = new Map() // a file's path, to the number of briefs that name it
  let briefs = 0
  for (const { file, until } of sessions.flatMap((t) => filesUnder(`${t.file.slice(0, -6)}/subagents`).map((file) => ({ file, until: t.until })))) {
    // a transcript not written to in the window holds no brief given in it
    try { if (fs.statSync(file).mtimeMs < since) continue } catch { continue }
    const brief = briefOf(file)
    if (!brief || !(brief.at >= since && brief.at < until)) continue
    briefs++
    for (const p of new Set(brief.text.match(/\/[\w./-]+\.md/g))) if (p.includes('scratchpad')) named.set(p, (named.get(p) ?? 0) + 1)
    const seen = new Set()
    for (const s of sentences(scrub(brief.text))) {
      if (!COMMANDING.test(s)) continue
      const words = s.toLowerCase().replace(/\/\S+|`[^`]*`|\b[0-9a-f]{7,}\b|\d+/g, '').replace(/[^a-z ]/g, '').split(' ').filter(Boolean).slice(0, 14)
      const key = words.join(' ')
      if (words.length < 5 || seen.has(key)) continue
      seen.add(key)
      const rule = found.get(key) ?? { count: 0, text: s }
      rule.count++
      found.set(key, rule)
    }
  }
  for (const [p, count] of [...named].sort()) for (const s of sentences(scrub(readText(p) ?? ''))) if (COMMANDING.test(s)) found.set(`${p}\0${s}`, { count, text: `[in a file the briefs name] ${s}` })
  const rules = [...found.values()].filter((r) => r.count >= 6)
  const seen = new Set()
  return rules.sort((a, b) => b.count - a.count).flatMap((r) => {
    const text = reasonless(r.text)
    const key = text.toLowerCase().slice(0, 60)
    if (seen.has(key)) return []
    seen.add(key)
    return [{ count: r.count, text }]
  }).slice(0, 40).map((r, i) => `${i + 1}. (in ${r.count} of ${briefs} briefs) ${r.text}`)
}

/** The files a commit changed; none where it is not this repository's. */
function filesOf(root, hash) {
  try {
    return execFileSync('git', ['-C', root, '-c', 'core.quotepath=false', 'show', '--name-only', '--format=', hash, '--'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean)
  } catch { return [] }
}

/** What a session with no run did, from its transcript and its agents': time, commits and files. */
function deeds(files, roots, now) {
  let first = 0
  let lastAt = 0
  const commits = new Set()
  const changed = new Set()
  for (const file of files.flatMap((f) => [f, ...filesUnder(`${f.slice(0, -6)}/subagents`)])) {
    const committing = new Set()
    eachLine(file, (line) => {
      const row = parse(line)
      const at = Date.parse(row?.timestamp)
      if (!at || at > now) return
      if (!first || at < first) first = at
      lastAt = Math.max(lastAt, at)
      for (const b of row.type === 'assistant' && Array.isArray(row.message?.content) ? row.message.content : []) {
        if (b?.type !== 'tool_use') continue
        if (/\bgit\b.*\bcommit\b/.test(b.input?.command ?? '')) committing.add(b.id)
        const target = ['Edit', 'Write', 'NotebookEdit'].includes(b.name) ? b.input?.file_path ?? b.input?.notebook_path : null
        const root = target && roots.filter((r) => target.startsWith(`${r}/`)).sort((x, y) => y.length - x.length)[0]
        if (root) changed.add(target.slice(root.length + 1))
      }
      for (const r of resultsOf(row)) {
        if (committing.has(r.id)) for (const m of r.text.matchAll(/^\[[^\]\n]* ([0-9a-f]{7,})\] (.+)$/gm)) {
          commits.add(m[2])
          for (const f of filesOf(roots[0], m[1])) changed.add(f)
        }
      }
    })
  }
  const list = (name, cut, head, items) => ({ name, cut, lines: ['', head, ...(items.length ? items.map((i) => `- ${i}`) : ['- none'])] })
  return [
    { name: 'how long', cut: 0, lines: [first ? `From ${stamp(first)} to ${stamp(lastAt)}, ${((lastAt - first) / HOUR).toFixed(1)} h` : 'No record of this session was found'] },
    list('the commits', 2, 'Commits it made:', [...commits]),
    list('the files', 3, 'Files it changed:', [...changed]),
  ]
}

const ACTED = { acted: 'the builder says it acted on it' }
function answerLine(a) {
  if (ACTED[a?.how]) return ACTED[a.how]
  if (a?.how === 'words' && a.text) return `the person's words${a.at ? `, ${stamp(a.at)}` : ''}: ${said(a, `"${a.text}"`)}`
  if (a?.how === 'fact' && a.text && a.shown) return `a fact: ${a.text} (shown by: ${a.shown})`
  return "no answer from the person's words or a fact"
}

/**
 * Shortens what is `over` the room, in this order: the middle of long messages (what was pasted into them), the lists of
 * work, and only then the person's own sentences. Returns what was left out, in words.
 */
function fit(words, blocks, over) {
  const left = []
  const trim = (floor) => {
    let cut = 0
    for (const w of [...words].sort((a, b) => b.shown.length - a.shown.length)) {
      if (over <= 0 || w.shown.length <= floor + 60) break
      const keep = Math.max(floor, w.shown.length - over - 60)
      const head = Math.ceil(keep * 0.7)
      const shorter = `${w.shown.slice(0, head)}${leftOutMark(w.shown.length - keep)}${w.shown.slice(w.shown.length - (keep - head))}`
      over -= w.shown.length - shorter.length
      w.shown = shorter
      cut++
    }
    return cut
  }
  const pasted = trim(LONG)
  if (pasted) left.push(`the middle of ${pasted} long messages, such as pasted text`)
  for (const b of blocks.filter((x) => x.cut).sort((a, b) => b.cut - a.cut)) {
    if (over <= 0) break
    const shorter = ['', `(left out for room: ${b.name})`]
    over -= b.lines.join('\n').length - shorter.join('\n').length
    b.lines = shorter
    left.push(b.name)
  }
  const shortened = trim(300)
  if (shortened) left.push(`parts of ${shortened} of the person's messages`)
  let dropped = 0
  for (; over > 0 && dropped < words.length; dropped++) over -= words[dropped].line().length + 1
  if (dropped) { words.splice(0, dropped); left.push(`the ${dropped} oldest messages`) }
  return left
}

/**
 * The facts part of the file: the person's words, what the run (or the session) did, and the earlier points.
 * Returns { text, about: { messages, pressed, leftOut } }.
 */
export function buildFile({ run, sessionId, repoRoot, now = Date.now(), points = [] }) {
  const mine = sessionsOf(run, sessionId)
  let got = { words: [], runs: [], roots: [repoRoot] }
  try { got = gather(repoRoot, mine) } catch {}
  const files = transcripts(got.roots, mine).filter((t) => mine.has(t.session))

  const told = got.words.filter((w) => w.at <= now)
  const born = run ? new Date(run.state.createdAt).getTime() : told.find((w) => mine.has(w.session))?.at ?? 0
  const thing = run ? 'run' : 'session'
  const where = (w) => {
    if (!(w.at < mine.get(w.session))) return w.at < born ? `elsewhere, before this ${thing}` : 'to another session, meanwhile'
    return w.at < born ? `to this ${thing}'s session, before it started` : `to this ${thing}`
  }
  // an approval's press says only the button: the question is the one the run put on the box
  const approvals = got.runs.flatMap(({ state }) => (state.approval?.at ? [state.approval] : []))
  const words = told.map((w) => {
    const asked = w.pressed && !w.question && approvals.findLast((a) => a.at <= w.at && w.at - a.at < 24 * HOUR && a.go?.includes(w.text))
    // the press on an ask names its question only: what else was offered is in the run that asked it
    const offered = w.pressed && w.question && got.runs.flatMap(({ state }) => state.answeredAsks ?? []).findLast((a) => squash(a.text) === squash(w.question))
    const one = asked ? { ...w, question: `Is this what you want built? ${asked.meaning ?? ''}`.trim() }
      : offered ? { ...w, question: `${w.question}${choicesOf(offered.options, (o) => [o.label, `${o.label}: ${o.meaning}`].includes(w.text))}` } : w
    return { ...one, shown: scrub(said(one)), line() { return `- ${stamp(this.at)} [${where(this)}]: ${this.shown}` } }
  })

  let blocks = []
  try { blocks = run ? work(run, now, told) : deeds(files.map((t) => t.file), got.roots, now) } catch { blocks = [{ name: 'the work', cut: 0, lines: ['The records of the work could not be read.'] }] }
  if (run) {
    let rules = []
    try { rules = commands(files.map((t) => ({ file: t.file, until: mine.get(t.session) })), Math.max(born, now - 48 * HOUR)) } catch {}
    if (rules.length) blocks.push({ name: 'the recurring commands', cut: 5, lines: ['', '# Commands that recur in the instructions this run gave its agents', '', ...rules] })
  }
  const earlier = points.length ? ['', '# Points an earlier reading raised, each with what answered it', '',
    ...points.flatMap((p) => [`- ${p.id} (${stamp(p.at)}): ${p.text}`, `  Answer: ${answerLine(p.answer)}`])] : []

  for (const b of blocks) b.lines = b.lines.map(scrub)
  const render = (note) => [
    `# What the person said in this repository and to this ${thing}, in their own words (oldest first, local time)`, '',
    ...(note.length ? [`Too long for one reader, so left out: ${note.join('; ')}.`, ''] : []),
    ...words.map((w) => w.line()), '',
    `# What this ${thing} ${run ? 'is doing' : 'did'} (collected by a script; now is ${stamp(now)})`, '',
    ...blocks.flatMap((b) => b.lines), ...earlier.map(scrub),
  ].join('\n')
  // the note on what was left out takes a few hundred characters more
  const whole = render([]).length
  const leftOut = whole > ROOM ? fit(words, blocks, whole + 600 - ROOM) : []
  return { text: render(leftOut), about: { messages: words.length, pressed: words.filter((w) => w.pressed).length, leftOut } }
}
