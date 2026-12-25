// The memory notes of every project on this computer: which may be a rule, and keeping or striking those the Whip names.
// Which is a rule takes a reader: no model in it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { home, readJson, writeJson, writeAtomic } from './store.mjs'
import { memoryKeptFile } from '../../lib/key.mjs'

const INDEX = 'MEMORY.md'
const WORDS = [/\bhow to apply\b/i, /\bmust\b/i, /\bnever\b/i, /\balways\b/i, /\bshould(?:n['’]t)?\b/i, /\bdo not\b|\bdon['’]t\b/i,
  /\b(?:doesn['’]t|does not) want\b/i, /\bask(?:s|ing)? before\b/i, /\bprefer/i]
// what a rule about how sessions should work speaks of
const TOPICS = [/\bsessions?\b/i, /\bagents?\b/i, /\breview/i, /\bcommit/i, /\bpull requests?\b|\bPRs?\b/i, /\btest(?:s|ing)?\b/i, /\bask(?:s|ed|ing)?\b/i]
// remembered of a note the person took back: it stays, whatever it says
const PUT_BACK = 'put back'
const projects = () => path.resolve(process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`, 'projects')
const hash = (text) => createHash('sha256').update(text).digest('hex')
const names = (dir) => { try { return fs.readdirSync(dir).sort() } catch { return [] } }

// a link or a path that only passes through a memory folder is not a note: strike removes what this accepts
export function isNote(file) {
  const dir = path.dirname(file)
  if (!file.endsWith('.md') || path.basename(file) === INDEX || path.basename(dir) !== 'memory' || path.dirname(path.dirname(dir)) !== projects()) return false
  try { return fs.lstatSync(file).isFile() } catch { return false }
}

// wrapped lines are one sentence; a blank line, a heading or a list item ends it
const sentences = (text) => text.split(/\n\s*\n|\n(?=\s*(?:[-*+#]|\d+\.)\s)|(?<=^#.*)\n/m)
  .flatMap((block) => block.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/))

function parsed(text) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const meta = front?.[1] ?? ''
  const body = text.slice(front?.[0].length ?? 0)
  const feedback = /^\s*type:\s*feedback\s*$/m.test(meta)
  const rules = [...sentences(body), ...meta.split('\n')].filter((s) => WORDS.some((w) => w.test(s)))
  return { feedback, rules }
}

// what a kept note is remembered by: its sentences that read as rules, so that a change of its facts does not bring it back
const mark = (text) => {
  const { rules } = parsed(text)
  return hash(rules.length ? rules.join('\n') : text)
}

function reading(file, text) {
  const { feedback, rules } = parsed(text)
  const gave = rules[0] ?? (feedback ? 'type: feedback' : null)
  if (!gave) return null
  // one sentence is scored, so that the length of a note never counts
  const score = [...WORDS, ...TOPICS].filter((w) => w.test(gave)).length
  return { file, feedback, score }
}

/** The files of the notes that may be a rule and were not read as they stand, the likeliest rules first. */
export function list(lcwHome) {
  const kept = readJson(memoryKeptFile(lcwHome)) || {}
  const found = []
  for (const project of names(projects())) {
    const dir = path.join(projects(), project, 'memory')
    for (const name of names(dir)) {
      const file = path.join(dir, name)
      if (!isNote(file) || kept[file] === PUT_BACK) continue
      let text
      try { text = fs.readFileSync(file, 'utf8') } catch { continue }
      if (kept[file] === mark(text)) continue
      const note = reading(file, text)
      if (note) found.push(note)
    }
  }
  return found.sort((a, b) => b.feedback - a.feedback || b.score - a.score).map((note) => note.file)
}

/** Remembers the notes as read, and says so. */
export function keep(lcwHome, files) {
  const kept = readJson(memoryKeptFile(lcwHome)) || {}
  for (const file of files) kept[file] = mark(fs.readFileSync(file, 'utf8'))
  writeJson(memoryKeptFile(lcwHome), kept)
  return [`kept ${files.length}`]
}

function copy(file, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL)
}

const LINK = /\[(?:[^[\]]|\[[^[\]]*\])*\]\(([^)]*)\)/g
// what may stand between two links that can be cut apart
const BETWEEN = /^\s*(?:[,;&+/·]\s*(?:and\s)?|and\s)\s*$/

// the note a link's target stands for: as written, or without its anchor and %-escapes
function noteOf(dir, target, is = isNote) {
  let plain = target.replace(/#.*$/, '')
  try { plain = decodeURIComponent(plain) } catch {}
  const files = [target, plain].map((t) => path.resolve(dir, t))
  // of a name that is no file any more, the escaped form is only how the link wrote it
  return files.find(isNote) ?? files.reverse().find(is)
}

/** The line without its links to the struck notes; null when it keeps no other note, undefined when they cannot be cut out. */
function without(line, dir, struck, is = isNote) {
  const links = (text) => [...text.matchAll(LINK)].map((m) => ({ from: m.index, to: m.index + m[0].length, note: noteOf(dir, m[1], is) }))
  const before = links(line)
  if (!before.some((l) => struck.includes(l.note))) return line
  if (!before.some((l) => l.note && !struck.includes(l.note))) return null
  for (;;) {
    const all = links(line)
    const i = all.findIndex((l) => struck.includes(l.note))
    if (i < 0) return line
    const [prev, link, next] = [all[i - 1], all[i], all[i + 1]]
    if (next && BETWEEN.test(line.slice(link.to, next.from))) line = line.slice(0, link.from) + line.slice(next.from)
    else if (prev && BETWEEN.test(line.slice(prev.to, link.from))) line = line.slice(0, prev.to) + line.slice(link.to)
    else return undefined
  }
}

function unindex(index, struck, copyAt) {
  const said = []
  const text = fs.readFileSync(index, 'utf8')
  const left = []
  for (const line of text.split('\n')) {
    const cut = without(line, path.dirname(index), struck)
    if (cut === undefined) said.push(`left in ${index}, as the struck link cannot be cut out of it: ${line.trim()}`)
    if (cut !== null) left.push(cut ?? line)
  }
  // a symlinked index is written where it points, so that it stays a link
  if (left.join('\n') !== text) writeAtomic(fs.realpathSync(index), left.join('\n'))
  return [...said, `copy of ${index} at ${copyAt}`]
}

/** Removes the notes and their lines in the index, once all are copied: { said, copies }, the folder of the copies. */
export function strike(lcwHome, files) {
  const dated = path.join(lcwHome, 'backup', `memory-notes-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  const to = (file) => path.join(dated, path.basename(path.dirname(path.dirname(file))), path.basename(file))
  const indexes = [...new Set(files.map((f) => path.join(path.dirname(f), INDEX)))].filter((f) => fs.existsSync(f))
  // every copy is made before anything goes
  for (const file of [...files, ...indexes]) copy(file, to(file))
  // the lines go first, while every note they link is still there to be told apart
  const said = indexes.flatMap((index) => unindex(index, files.filter((f) => path.join(path.dirname(f), INDEX) === index), to(index)))
  for (const file of files) {
    fs.rmSync(file)
    said.push(`struck ${file}, copy at ${to(file)}`)
  }
  return { said, copies: dated }
}

/** The index with the note listed as its `old` lines had it: in the line it shared with others, where that is still there. */
function relisted(text, old, file) {
  const dir = path.dirname(file)
  // the others of a line may be struck too, and are then no files
  const is = (f) => f.endsWith('.md') && path.dirname(f) === dir && path.basename(f) !== INDEX
  const lines = text.split('\n')
  const added = []
  for (const whole of old) {
    const on = [...whole.matchAll(LINK)].map((m) => noteOf(dir, m[1], is)).filter(Boolean)
    if (!on.includes(file) || lines.includes(whole)) continue
    const gone = on.filter((f) => !isNote(f))
    const line = without(whole, dir, gone, is) ?? whole
    const shared = without(whole, dir, [...gone, file], is)
    const at = shared ? lines.indexOf(shared) : -1
    if (at >= 0) lines[at] = line
    // the others are listed elsewhere by now
    else added.push(without(whole, dir, on.filter((f) => f !== file), is) ?? line)
  }
  const kept = lines.join('\n')
  return added.length ? `${kept}${kept && !kept.endsWith('\n') ? '\n' : ''}${added.join('\n')}\n` : kept
}

/** Puts a struck note and its lines of the index back from the folder of its copies, for good. */
export function putBack(lcwHome, file, copies) {
  const from = path.join(copies, path.basename(path.dirname(path.dirname(file))))
  copy(path.join(from, path.basename(file)), file)
  const index = path.join(path.dirname(file), INDEX)
  const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
  const now = read(index)
  const back = relisted(now, read(path.join(from, INDEX)).split('\n'), file)
  if (back !== now) writeAtomic(fs.existsSync(index) ? fs.realpathSync(index) : index, back)
  const kept = readJson(memoryKeptFile(lcwHome)) || {}
  writeJson(memoryKeptFile(lcwHome), { ...kept, [file]: PUT_BACK })
}
