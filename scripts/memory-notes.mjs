#!/usr/bin/env node
// node scripts/memory-notes.mjs list | keep <file>... | strike <file>...
// Finds the memory notes of every project on this computer that may be a rule, and keeps or strikes the ones it is given.
// Which is which takes a reader: no model in it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { home, readJson, writeJson, writeAtomic } from './lib/store.mjs'
import { memoryKeptFile } from '../lib/key.mjs'

const USAGE = 'usage: memory-notes.mjs list | keep <file>... | strike <file>...'
const INDEX = 'MEMORY.md'
const WORDS = [/\bhow to apply\b/i, /\bmust\b/i, /\bnever\b/i, /\balways\b/i, /\bshould(?:n['’]t)?\b/i, /\bdo not\b|\bdon['’]t\b/i,
  /\b(?:doesn['’]t|does not) want\b/i, /\bask(?:s|ing)? before\b/i, /\bprefer/i]
// what a rule about how sessions should work speaks of
const TOPICS = [/\bsessions?\b/i, /\bagents?\b/i, /\breview/i, /\bcommit/i, /\bpull requests?\b|\bPRs?\b/i, /\btest(?:s|ing)?\b/i, /\bask(?:s|ed|ing)?\b/i]
const SHOWN = 10
// remembered of a struck note: one that stands there again was put back, and stays whatever it says
const PUT_BACK = 'struck'
const projects = () => path.resolve(process.env.CLAUDE_CONFIG_DIR || `${os.homedir()}/.claude`, 'projects')
const hash = (text) => createHash('sha256').update(text).digest('hex')
const names = (dir) => { try { return fs.readdirSync(dir).sort() } catch { return [] } }

// a link or a path that only passes through a memory folder is not a note: strike removes what this accepts
function isNote(file) {
  const dir = path.dirname(file)
  if (!file.endsWith('.md') || path.basename(file) === INDEX || path.basename(dir) !== 'memory' || path.dirname(path.dirname(dir)) !== projects()) return false
  try { return fs.lstatSync(file).isFile() } catch { return false }
}

// wrapped lines are one sentence; a blank line, a heading or a list item ends it
const sentences = (text) => text.split(/\n\s*\n|\n(?=\s*(?:[-*+#]|\d+\.)\s)|(?<=^#.*)\n/m)
  .flatMap((block) => block.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/))

// at most 200 characters of a sentence, holding the word that gave it away
function quote(sentence) {
  const at = Math.min(...WORDS.map((w) => w.exec(sentence)?.index).filter((i) => i !== undefined))
  const from = Number.isFinite(at) && at > 150 ? at - 100 : 0
  return `${from ? '…' : ''}${sentence.slice(from, from + 200)}`
}

function parsed(text) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const meta = front?.[1] ?? ''
  const body = text.slice(front?.[0].length ?? 0)
  const feedback = /^\s*type:\s*feedback\s*$/m.test(meta)
  const rules = [...sentences(body), ...meta.split('\n')].filter((s) => WORDS.some((w) => w.test(s)))
  return { meta, body, feedback, rules }
}

// what a kept note is remembered by: its sentences that read as rules, so that a change of its facts does not bring it back
const mark = (text) => {
  const { rules } = parsed(text)
  return hash(rules.length ? rules.join('\n') : text)
}

function reading(file, text) {
  const { meta, body, feedback, rules } = parsed(text)
  const gave = rules[0] ?? (feedback ? 'type: feedback' : null)
  if (!gave) return null
  const title = /^(?:title|name):\s*(.+)$/m.exec(meta)?.[1] ?? body.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') ?? path.basename(file)
  // one sentence is scored, so that the length of a note never counts
  const score = [...WORDS, ...TOPICS].filter((w) => w.test(gave)).length
  return { file, title: title.trim().slice(0, 100), gave: quote(gave.trim()), feedback, score }
}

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
  // the likeliest rules first
  return found.sort((a, b) => b.feedback - a.feedback || b.score - a.score).map(({ feedback, score, ...note }) => note)
}

function keep(lcwHome, files) {
  const kept = readJson(memoryKeptFile(lcwHome)) || {}
  for (const file of files) kept[file] = mark(fs.readFileSync(file, 'utf8'))
  writeJson(memoryKeptFile(lcwHome), kept)
  console.log(`kept ${files.length}`)
}

function copy(file, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL)
}

const LINK = /\[(?:[^[\]]|\[[^[\]]*\])*\]\(([^)]*)\)/g
// what may stand between two links that can be cut apart
const BETWEEN = /^\s*(?:[,;&+/·]\s*(?:and\s)?|and\s)\s*$/

// the note a link's target stands for: as written, or without its anchor and %-escapes
function noteOf(dir, target) {
  let plain = target.replace(/#.*$/, '')
  try { plain = decodeURIComponent(plain) } catch {}
  return [target, plain].map((t) => path.resolve(dir, t)).find(isNote)
}

/** The line without its links to the struck notes; null when it keeps no other note, undefined when they cannot be cut out. */
function without(line, dir, struck) {
  const links = (text) => [...text.matchAll(LINK)].map((m) => ({ from: m.index, to: m.index + m[0].length, note: noteOf(dir, m[1]) }))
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
  const text = fs.readFileSync(index, 'utf8')
  const left = []
  for (const line of text.split('\n')) {
    const cut = without(line, path.dirname(index), struck)
    if (cut === undefined) console.log(`left in ${index}, as the struck link cannot be cut out of it: ${line.trim()}`)
    if (cut !== null) left.push(cut ?? line)
  }
  // a symlinked index is written where it points, so that it stays a link
  if (left.join('\n') !== text) writeAtomic(fs.realpathSync(index), left.join('\n'))
  console.log(`copy of ${index} at ${copyAt}`)
}

function strike(lcwHome, files) {
  const dated = path.join(lcwHome, 'backup', `memory-notes-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  const to = (file) => path.join(dated, path.basename(path.dirname(path.dirname(file))), path.basename(file))
  const indexes = [...new Set(files.map((f) => path.join(path.dirname(f), INDEX)))].filter((f) => fs.existsSync(f))
  // every copy is made before anything goes
  for (const file of [...files, ...indexes]) copy(file, to(file))
  // the lines go first, while every note they link is still there to be told apart
  for (const index of indexes) unindex(index, files.filter((f) => path.join(path.dirname(f), INDEX) === index), to(index))
  for (const file of files) {
    fs.rmSync(file)
    console.log(`struck ${file}, copy at ${to(file)}`)
  }
  const kept = readJson(memoryKeptFile(lcwHome)) || {}
  for (const file of files) kept[file] = PUT_BACK
  writeJson(memoryKeptFile(lcwHome), kept)
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const [command, ...args] = process.argv.slice(2)
  const files = [...new Set(args.map((f) => path.resolve(f)))]
  const refuse = (msg) => { console.log(msg); process.exit(1) }
  try {
    if (command === 'list' && !args.length) {
      console.log(JSON.stringify(list(home()).slice(0, SHOWN), null, 2))
    }
    else if ((command === 'keep' || command === 'strike') && files.length) {
      const bad = files.find((f) => !isNote(f))
      if (bad) refuse(`Not a memory note: ${bad}. Nothing was changed.`)
      ;(command === 'keep' ? keep : strike)(home(), files)
    } else refuse(USAGE)
  } catch (e) {
    refuse(e.message)
  }
}
