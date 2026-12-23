// The facts an outside reader is given about a run or a session, put together with no model: the person's own words
// and the bare list of work, never why the run did anything.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { repoKey, runsDir, sessionFile, runPaths } from '../../lib/key.mjs'
import { home, readJson, readText, writeJson, mainCheckout } from './store.mjs'
import { listRuns } from './runs.mjs'
import { eachLine, personSaid, resultsOf } from './transcript.mjs'

const ROOM = 600_000 // characters, well under one reader's window
const LONG = 1500 // a message is never cut shorter than this to make room
const HOUR = 3600_000

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || `${process.env.HOME}/.claude`
const stamp = (at) => new Date(at).toISOString().slice(0, 16)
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

// the boxes' own sentences, each giving the button and the question in the parts that make them up
const BOXES = [
  /the person pressed "([\s\S]+)" on (the box for the run [\s\S]+?) \([\w-]+\)(, which was paused at the usage mark)/,
  /the person pressed (Resume) on (the box for the unfinished run [\s\S]+?) \([\w-]+\)( of this repository)/,
  /the person pressed (Fix it) on (the box saying their spend check is failing[\s\S]*? times in a row)/,
  /the person pressed (Discuss it) on (LCW's cleanup box for this repository)/,
]

/** What a press on LCW's box was, from the prompt LCW made of it: the button and the question it answered. */
function pressOf(text) {
  const answered = /answered ask \d+ of the run [\s\S]*?\), "([\s\S]*)", by pressing an option on LCW's box: "([\s\S]*)"\. LCW has recorded/.exec(text)
  if (answered) return { text: answered[2], question: answered[1] }
  for (const box of BOXES) {
    const found = box.exec(text)
    if (found) return { text: found[1], question: found.slice(2).join('') }
  }
  // a label or a question may hold `" on ` itself: with two of them nobody can say where the label ends
  const quoted = text.split('" on ').length === 2 && /the person pressed "([\s\S]+)" on ([\s\S]+?)\.?$/.exec(text)
  if (quoted) return { text: quoted[1], question: quoted[2] }
  return { text, question: '' }
}

/** The person's words in one transcript row, each as { text, pressed, question }; a dialog's also with what it offered. */
export function saidIn(row) {
  const sent = row.type === 'attachment' && row.attachment?.type === 'queued_command' ? row.attachment : null
  const origin = (sent ?? row).origin
  const content = sent ? sent.prompt : row.message?.content
  // a slash command with words after it is the person's own request, though it arrives wrapped in tags
  if (origin?.kind === 'human' || origin?.kind === 'bridge') {
    const raw = typeof content === 'string' ? content : (Array.isArray(content) ? content : []).map((b) => b?.text ?? '').join('\n')
    const name = /<command-name>([^<]*)<\/command-name>/.exec(raw)?.[1]
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(raw)?.[1].trim()
    if (name && args && raw.trimStart().startsWith('<command-')) return [{ text: `${name} ${args}`, pressed: false }]
  }
  const said = personSaid(row)
  if (!said.length) return []
  const answers = row.type === 'user' ? row.toolUseResult?.answers : null
  if (answers && typeof answers === 'object') {
    const asked = row.toolUseResult.questions ?? []
    return Object.entries(answers).map(([question, answer]) => {
      const options = asked.find((q) => q.question === question)?.options ?? []
      const labels = options.map((o) => o.label)
      // several picks come joined; words typed instead of a pick match no label
      const pressed = labels.includes(answer) || String(answer).split(', ').every((a) => labels.includes(a))
      return { text: String(answer), pressed, question, offered: options.map((o) => `${o.label} ${o.description ?? ''}`).join(' ') }
    })
  }
  if (origin?.kind !== 'plugin') return said.map((text) => ({ text, pressed: false }))
  if (origin.name === 'lcw' && origin.asUser) return said.map((text) => ({ text, pressed: true, question: '' }))
  return said.map((text) => ({ ...pressOf(text), pressed: true }))
}

const worth = (line) => line.includes('"human"') || line.includes('"bridge"') || line.includes('LCW: the person') || line.includes('"answers"') || line.includes('"asUser"')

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

/** The transcripts that may be this repository's: { file, session }. A folder's name only suggests it. */
function transcripts(roots) {
  const base = `${claudeDir()}/projects`
  const names = roots.map((r) => r.replace(/[^A-Za-z0-9]/g, '-'))
  let dirs = []
  try { dirs = fs.readdirSync(base).filter((d) => names.some((n) => d === n || d.startsWith(`${n}-`))) } catch {}
  return dirs.flatMap((dir) => {
    try { return fs.readdirSync(`${base}/${dir}`).filter((f) => f.endsWith('.jsonl')).map((f) => ({ file: `${base}/${dir}/${f}`, session: f.slice(0, -6) })) } catch { return [] }
  })
}

/** The messages in the lines added to one transcript, and how far it was read. */
function readWords(file, session, was, roots) {
  let next = was?.next ?? 0
  try { if (fs.statSync(file).size < next) next = 0 } catch { return { words: [], was } }
  let ours = was?.ours
  const words = []
  eachLine(file, (line, end) => {
    next = end
    if (ours === undefined && line.includes('"cwd"')) {
      const cwd = parse(line)?.cwd
      if (typeof cwd === 'string') ours = within(cwd, roots)
    }
    if (ours === false || !worth(line)) return
    const row = parse(line)
    const at = Date.parse(row?.timestamp)
    if (!at) return
    try { for (const s of saidIn(row)) words.push({ at, session, text: scrub(s.text), pressed: s.pressed, ...(s.question ? { question: scrub(s.question) } : {}) }) } catch {}
  }, next)
  // until a row says where the session ran, nothing is kept and the file is read again
  return ours === undefined ? { words: [], was } : { words: ours ? words : [], was: { next, ours } }
}

/** What Claude Code's prompt history holds of this repository: older than any transcript it has deleted. */
function historyWords(roots) {
  const words = []
  eachLine(`${claudeDir()}/history.jsonl`, (line) => {
    const row = parse(line)
    if (!row || typeof row.display !== 'string' || typeof row.project !== 'string' || !within(row.project, roots)) return
    const text = row.display.replace(/\[Pasted text #(\d+)[^\][]{0,200}\]/g, (mark, id) => row.pastedContents?.[id]?.content ?? mark).trim()
    if (!text || /^\/\S+$/.test(text) || !Number(row.timestamp)) return
    words.push({ at: Number(row.timestamp), session: row.sessionId ?? '', text: scrub(text), pressed: false })
  })
  return words
}

/** The person's answers to a sweep's questions, which only its run records. */
export const sweepWords = (runs) => runs.flatMap(({ state }) => (state.questions ?? []).flatMap((q) => {
  if (!q.answeredAt) return []
  const option = q.options?.find((o) => o.key === q.pick)
  const text = q.words ?? (q.pick === 'park' ? 'leave it parked' : option ? `${option.label}: ${option.meaning}` : null)
  return text ? [{ at: q.answeredAt, session: state.driver ?? '', text: scrub(text), pressed: !q.words, question: scrub(q.text) }] : []
}))

const whole = (w) => `${squash(w.text)}\0${squash(w.question ?? '')}`

/**
 * Every message the person sent in this repository, oldest first. What is read is kept in words.jsonl, since Claude
 * Code deletes transcripts after 30 days, and each transcript is read on from where it was left.
 */
function gather(repoRoot, mine = new Set()) {
  const root = mainCheckout(repoRoot)
  const repo = `${home()}/repos/${repoKey(root)}`
  const runs = listRuns(runsDir(home(), repoKey(root)))
  const roots = rootsOf(root, runs)
  const store = `${repo}/words.jsonl`
  const readFile = `${repo}/words-read.json`
  const text = readText(store) ?? ''
  const kept = text.split('\n').map(parse).filter((w) => w && typeof w.text === 'string' && Number(w.at))

  const read = readJson(readFile) ?? {}
  const fresh = []
  for (const { file, session } of transcripts(roots)) {
    try {
      const got = readWords(file, session, read[file], roots)
      fresh.push(...got.words)
      if (got.was) read[file] = got.was
    } catch {}
  }
  // a session with a transcript has all its messages there, so history adds only what transcripts no longer hold
  const sessions = new Set([...kept, ...fresh].filter((w) => !w.history).map((w) => w.session))
  const known = new Set(kept.map((w) => `${w.at}\0${whole(w)}`))
  const typed = new Set([...kept, ...fresh].map((w) => squash(w.text)))
  for (const w of historyWords(roots)) if (w.session ? !sessions.has(w.session) : !typed.has(squash(w.text))) fresh.push({ ...w, history: true })
  const added = fresh.filter((w) => !known.has(`${w.at}\0${whole(w)}`))
  try {
    fs.mkdirSync(repo, { recursive: true })
    if (added.length) fs.appendFileSync(store, `${text && !text.endsWith('\n') ? '\n' : ''}${added.map((w) => JSON.stringify(w)).join('\n')}\n`)
    writeJson(readFile, read) // after the words, so that a failed write is read again
  } catch {}

  // one message can stand in several transcripts (a resumed session copies it): the whole text the same, and at once
  const last = new Map()
  const all = []
  for (const w of [...kept, ...added, ...sweepWords(runs)].sort((a, b) => a.at - b.at)) {
    const key = whole(w)
    const before = last.get(key)
    if (before && w.at - before.at < 10 * 60_000) {
      if (mine.has(w.session) && !mine.has(before.session)) before.session = w.session
      continue
    }
    const one = { ...w }
    last.set(key, one)
    all.push(one)
  }
  return { words: all, runs, roots }
}

const bare = (text) => String(text).toLowerCase().replace(/['’‘`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The latest message of the person that holds the quote, or null: { at, text, pressed, question? }. */
export function findWords(repoRoot, quote) {
  const parts = String(quote).split(/\.{3,}|…/).map(bare).filter(Boolean)
  if (!parts.length) return null
  const short = parts.join(' ').split(' ').length < 3
  let words = []
  try { words = gather(repoRoot).words } catch {}
  const holds = (w) => {
    const text = ` ${bare(w.text)} `
    if (short) return text.trim() === parts.join(' ')
    let from = 0
    return parts.every((p) => {
      const i = text.indexOf(` ${p} `, from)
      from = i + p.length + 1
      return i >= 0
    })
  }
  const found = words.findLast(holds)
  return found ? { at: new Date(found.at).toISOString(), text: found.text, pressed: !!found.pressed, ...(found.question ? { question: found.question } : {}) } : null
}

const said = (w, text = w.text) => (w.pressed ? `(pressed) ${text}${w.question ? ` <- to the question: ${w.question}` : ''}` : w.question ? `${text} <- to the question: ${w.question}` : text)

const leftOutMark = (n) => ` [... ${n} characters left out ...] `

function bothEnds(text, room) {
  const keep = Math.max(0, room - leftOutMark(text.length).length)
  const head = Math.ceil(keep / 2)
  return `${text.slice(0, head)}${leftOutMark(text.length - keep)}${text.slice(text.length - (keep - head))}`.slice(0, room)
}

/** The person's latest messages in one session, oldest first, the newest kept when the room is short. */
export function latestWords({ transcript, room }) {
  const lines = []
  eachLine(transcript, (line) => {
    if (!worth(line)) return
    const row = parse(line)
    const at = Date.parse(row?.timestamp)
    if (!at) return
    try { for (const s of saidIn(row)) lines.push(`- ${stamp(at)}: ${scrub(said(s))}`) } catch {}
  })
  const kept = []
  let used = 0
  for (const line of lines.reverse()) {
    if (used + line.length + 1 > room) {
      // an instruction often ends a long paste, so the newest message keeps both ends
      if (!kept.length) kept.push(bothEnds(line, room))
      break
    }
    used += line.length + 1
    kept.unshift(line)
  }
  return kept.join('\n')
}

/** A ledger's entries up to now, a line with no time of its own joined to the one before it. */
function entries(file, now) {
  const list = []
  for (const line of (readText(file) ?? '').split('\n')) {
    const m = /^- (\d{4}-\d\d-\d\dT[\d:.]+Z) (.*)/.exec(line)
    if (m) list.push({ at: Date.parse(m[1]), text: m[2] })
    else if (list.length && line.trim()) list.at(-1).text += ` ${line.trim()}`
  }
  // scrubbed whole, before anything is cut: half a secret no longer has the shape that gives it away
  return list.filter((e) => e.at <= now).map((e) => ({ at: e.at, text: scrub(e.text) }))
}

const reasonless = (text) => text.split(/\b(?:because|since|so that)\b|;/i)[0].replace(/(?<![\s,:(–—-])[\s,:(–—-]+$/, '').trim()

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
    // a fix dropped, or parked for the person, is no longer the wave's work
    const out = new Set(texts.flatMap((t) => /^req (\S+) (?:dropped|parked)/.exec(t)?.[1] ?? []))
    const titles = texts.flatMap((t) => { const m = /req (\S+) added: (.*)/.exec(t); return m && !out.has(m[1]) ? [m[2].slice(0, 150)] : [] })
    const status = run.state.sweep?.waves?.find((x) => String(x.n) === n)?.status
    if (status === 'shipped' || status === 'merged' || texts.some((t) => /wave \d+ (shipped|merged)/.test(t))) {
      if (titles.length && now - w.at(-1).at < 48 * HOUR) shipped.push(titles.join('; ').slice(0, 240))
      continue
    }
    const done = new Set(texts.flatMap((t) => /task (\S+?): (?:done|dropped|parked)/.exec(t)?.[1] ?? []))
    const tasks = texts.flatMap((t) => { const m = /task (\S+) added: (.*)/.exec(t); return m && !done.has(m[1]) ? [m[2].slice(0, 90)] : [] })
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
  let stage = '?'
  for (const { at, text } of ledger) {
    let m
    if ((m = /^task (\S+) added: (.*)/.exec(text))) names.set(m[1], m[2].slice(0, 140))
    else if ((m = /^task (\S+?): (\w+)/.exec(text))) {
      if (m[2] === 'running' && !started.has(m[1])) started.set(m[1], at)
      status.set(m[1], m[2])
    } else if ((m = /^req (\S+) (?:added|renamed): (.*)/.exec(text))) reqs.set(m[1], m[2].slice(0, 140))
    else if ((m = /^req (\S+) dropped:/.exec(text))) for (const map of [reqs, fails, failing]) map.delete(m[1])
    else if ((m = /^req (\S+?): failing/.exec(text))) {
      fails.set(m[1], (fails.get(m[1]) ?? 0) + 1)
      if (!failing.has(m[1])) failing.set(m[1], at)
    } else if ((m = /^req (\S+?): (?:pass|partial)/.exec(text))) failing.delete(m[1])
    else if ((m = /^stage:? (\w+)/.exec(text))) stage = m[1]
  }
  const closed = (s) => new Set([...status].filter(([, now]) => s.includes(now)).map(([id]) => id))
  return { names, reqs, fails, failing, started, done: closed(['done', 'dropped', 'parked']), finished: closed(['done']), stage }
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

/** The blocks of the work part: [{ name, lines, cut }], the higher `cut` left out first when the room is short. */
function work(run, now) {
  const ledger = entries(run.paths.ledger, now)
  const hours = (at) => ((now - at) / HOUR).toFixed(1)
  const blocks = []
  const block = (name, cut, lines) => blocks.push({ name, cut, lines })
  const end = ledger.findLast((e) => /^finished\b/.test(e.text))
  if (end) block('the finish', 0, [`This run finished at ${stamp(end.at)}`])

  const sweep = sweepPieces(run, now)
  if (sweep.waves) {
    block('open pieces of work', 1, sweep.open.map((w) => `- open for ${hours(w.since)} h${w.failed ? `, failed its check ${w.failed} times` : ''}${w.round > 1 ? `, review round ${w.round}` : ''}: ${w.title}${w.tasks.length ? `. Still being done: ${w.tasks.join('; ')}` : ''}`))
    block('what landed', 4, ['', `Landed in the last two days: ${sweep.shipped.slice(-25).join(' | ') || 'nothing'}`])
  } else {
    const { names, reqs, fails, started, done, finished, stage } = buildPieces(ledger)
    const open = [...names].filter(([id]) => !done.has(id)).sort(([a], [b]) => (started.get(a) ?? Infinity) - (started.get(b) ?? Infinity))
    block('open pieces of work', 1, [`Stage now: ${stage}`, ...open.map(([id, n]) => (started.has(id) ? `- open for ${hours(started.get(id))} h: ${n}` : `- not started: ${n}`))])
    block('what it must do', 3, ['', `What it must do, by its own list: ${[...reqs].map(([id, n]) => n + (fails.has(id) ? ` (failed its check ${fails.get(id)} times)` : '')).join(' | ')}`])
    block('what is finished', 4, ['', `Finished so far: ${[...names].filter(([id]) => finished.has(id)).map(([, n]) => n).join('; ')}`])
  }

  const answered = []
  const asked = []
  for (const { at, text } of ledger) {
    let m
    if ((m = /^answered: (Q: ([\s\S]*))/.exec(text))) {
      const [q, a] = parted(m[2], asked)
      answered.push({ at, q, line: `- ${stamp(at)}: answered ${q ? `"${a}" to: ${q}` : m[1]}` })
    }
    else if ((m = /^ask(?:, nothing waits)?: ([\s\S]*)/.exec(text))) asked.push({ at, q: m[1] })
  }
  for (const q of run.state.questions ?? []) {
    if (q.status === 'open') { asked.push({ at: q.at, q: q.text }); continue }
    const [answer] = sweepWords([{ state: { questions: [q] } }])
    if (answer) answered.push({ at: answer.at, q: q.text, line: `- ${stamp(answer.at)}: answered "${answer.pressed ? '(pressed) ' : ''}${answer.text}" to: ${q.text}` })
  }
  const settled = new Set(answered.map((a) => squash(a.q)))
  const still = asked.filter((a) => !settled.has(squash(a.q))).sort((a, b) => a.at - b.at).slice(-10)
  block('the questions put to the person', 2, ['', 'Questions it put to the person lately, each with the answer:',
    ...answered.sort((a, b) => a.at - b.at).slice(-10).map((a) => a.line),
    'Still open:', ...(still.length ? still.map((a) => `- since ${stamp(a.at)}: ${a.q}`) : ['- none'])])

  const decided = ledger.flatMap((e) => {
    const m = /^check: ([\s\S]*)/.exec(e.text)
    if (!m || now - e.at >= 24 * HOUR || /^(went ahead:|BYPASS|another session says)/.test(m[1])) return []
    return [`- ${reasonless(m[1]).slice(0, 200)}`]
  })
  block('what it decided by itself', 2, ['', 'What it decided by itself in the last day, without its reasons:', ...(decided.length ? decided.slice(-25) : ['- nothing on record'])])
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
  try { return fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f)) } catch { return [] }
}

/** The sentences of command that recur in what the run told its agents in the last two days. */
function commands(files, since) {
  const found = new Map()
  const shared = new Set()
  let briefs = 0
  for (const file of files.flatMap((f) => filesUnder(`${f.slice(0, -6)}/subagents`))) {
    const brief = briefOf(file)
    if (!brief || !(brief.at >= since)) continue
    briefs++
    for (const [p] of brief.text.matchAll(/\/[\w./-]+\.md/g)) if (p.includes('scratchpad')) shared.add(p)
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
  const rules = [...found.values()].filter((r) => r.count >= 6)
  for (const p of [...shared].sort()) for (const s of sentences(scrub(readText(p) ?? ''))) if (COMMANDING.test(s)) rules.push({ count: briefs, text: `[shared file every agent reads] ${s}` })
  const seen = new Set()
  return rules.sort((a, b) => b.count - a.count).flatMap((r) => {
    const text = reasonless(r.text)
    const key = text.toLowerCase().slice(0, 60)
    if (seen.has(key)) return []
    seen.add(key)
    return [{ count: r.count, text }]
  }).slice(0, 40).map((r, i) => `${i + 1}. (in ${r.count} of ${briefs} briefs) ${r.text}`)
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
        if (committing.has(r.id)) for (const m of r.text.matchAll(/^\[[^\]\n]* [0-9a-f]{7,}\] (.+)$/gm)) commits.add(m[1])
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
  const mine = new Set([sessionId, run?.state.driver].filter(Boolean))
  if (run) {
    try {
      for (const f of fs.readdirSync(`${home()}/sessions`)) {
        const id = f.slice(0, -5)
        if (readJson(sessionFile(home(), id))?.runDir === run.dir) mine.add(id)
      }
    } catch {}
  }
  let got = { words: [], runs: [], roots: [repoRoot] }
  try { got = gather(repoRoot, mine) } catch {}
  const files = transcripts(got.roots).filter((t) => mine.has(t.session)).map((t) => t.file)

  const told = got.words.filter((w) => w.at <= now)
  const born = run ? new Date(run.state.createdAt).getTime() : told.find((w) => mine.has(w.session))?.at ?? 0
  const thing = run ? 'run' : 'session'
  const where = (w) => (w.at < born ? `elsewhere, before this ${thing}` : mine.has(w.session) ? `to this ${thing}` : 'to another session, meanwhile')
  // an approval's press says only the button: the question is the one the run put on the box
  const approvals = got.runs.flatMap(({ state }) => (state.approval?.at ? [state.approval] : []))
  const words = told.map((w) => {
    const asked = w.pressed && !w.question && approvals.findLast((a) => a.at <= w.at && w.at - a.at < 24 * HOUR && a.go?.includes(w.text))
    const one = asked ? { ...w, question: `Is this what you want built? ${asked.meaning ?? ''}`.trim() } : w
    return { ...one, shown: scrub(said(one)), line() { return `- ${stamp(this.at)} [${where(this)}]: ${this.shown}` } }
  })

  let blocks = []
  try { blocks = run ? work(run, now) : deeds(files, got.roots, now) } catch { blocks = [{ name: 'the work', cut: 0, lines: ['The records of the work could not be read.'] }] }
  if (run) {
    let rules = []
    try { rules = commands(files, Math.max(born, now - 48 * HOUR)) } catch {}
    if (rules.length) blocks.push({ name: 'the recurring commands', cut: 5, lines: ['', '# Commands that recur in the instructions this run gave its agents', '', ...rules] })
  }
  const earlier = points.length ? ['', '# Points an earlier reading raised, each with what answered it', '',
    ...points.flatMap((p) => [`- ${p.id} (${stamp(p.at)}): ${p.text}`, `  Answer: ${answerLine(p.answer)}`])] : []

  for (const b of blocks) b.lines = b.lines.map(scrub)
  const render = (note) => [
    '# What the person said in this repository, in their own words (oldest first, UTC)', '',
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
