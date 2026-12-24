#!/usr/bin/env node
// node scripts/memory-notes.mjs list | keep <file>... | strike <file>...
// Finds the memory notes of every project on this computer that read as a rule, and keeps or strikes the ones the person
// names. No model in it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { home, readJson, writeJson, writeAtomic } from './lib/store.mjs'
import { memoryKeptFile } from '../lib/key.mjs'

const USAGE = 'usage: memory-notes.mjs list | keep <file>... | strike <file>...'
const INDEX = 'MEMORY.md'
const RULE = /\bhow to apply\b|\b(?:must|never|always)\b/i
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

function reading(file, text) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const meta = front?.[1] ?? ''
  const body = text.slice(front?.[0].length ?? 0)
  const gave = [...sentences(body), ...meta.split('\n')].find((s) => RULE.test(s))
    ?? (/^\s*type:\s*feedback\s*$/m.test(meta) ? 'type: feedback' : null)
  if (!gave) return null
  const title = /^(?:title|name):\s*(.+)$/m.exec(meta)?.[1] ?? body.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') ?? path.basename(file)
  return { file, title: title.trim().slice(0, 100), gave: gave.trim().slice(0, 200) }
}

export function list(lcwHome) {
  const kept = readJson(memoryKeptFile(lcwHome)) || {}
  const found = []
  for (const project of names(projects())) {
    const dir = path.join(projects(), project, 'memory')
    for (const name of names(dir)) {
      const file = path.join(dir, name)
      if (!isNote(file)) continue
      let text
      try { text = fs.readFileSync(file, 'utf8') } catch { continue }
      if (kept[file] === hash(text)) continue
      const note = reading(file, text)
      if (note) found.push({ number: found.length + 1, ...note })
    }
  }
  return found
}

function keep(lcwHome, files) {
  const kept = readJson(memoryKeptFile(lcwHome)) || {}
  for (const file of files) kept[file] = hash(fs.readFileSync(file, 'utf8'))
  writeJson(memoryKeptFile(lcwHome), kept)
  console.log(`kept ${files.length}`)
}

function copy(file, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL)
}

function strike(lcwHome, files) {
  const dated = path.join(lcwHome, 'backup', `memory-notes-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  const to = (file) => path.join(dated, path.basename(path.dirname(path.dirname(file))), path.basename(file))
  const indexes = [...new Set(files.map((f) => path.join(path.dirname(f), INDEX)))].filter((f) => fs.existsSync(f))
  // every copy is made before anything goes
  for (const file of [...files, ...indexes]) copy(file, to(file))
  for (const file of files) {
    const index = path.join(path.dirname(file), INDEX)
    if (indexes.includes(index)) {
      const lines = fs.readFileSync(index, 'utf8').split('\n')
      // the first link of a line is the note it stands for; a later one only points at another
      const left = lines.filter((line) => /\]\((?:\.\/)?([^)]*)\)/.exec(line)?.[1] !== path.basename(file))
      if (left.length !== lines.length) writeAtomic(index, left.join('\n'))
    }
    fs.rmSync(file)
    console.log(`struck ${file}, copy at ${to(file)}`)
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const [command, ...args] = process.argv.slice(2)
  const files = [...new Set(args.map((f) => path.resolve(f)))]
  const refuse = (msg) => { console.log(msg); process.exit(1) }
  try {
    if (command === 'list' && !args.length) console.log(JSON.stringify(list(home()), null, 2))
    else if ((command === 'keep' || command === 'strike') && files.length) {
      const bad = files.find((f) => !isNote(f))
      if (bad) refuse(`Not a memory note: ${bad}. Nothing was changed.`)
      ;(command === 'keep' ? keep : strike)(home(), files)
    } else refuse(USAGE)
  } catch (e) {
    refuse(e.message)
  }
}
