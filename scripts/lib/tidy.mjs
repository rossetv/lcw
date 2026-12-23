// What a finished run may lose: the large files in its artifacts folder that no record of any run in the repository
// names. A record is read by later runs and by the person, so what one names stays, and in doubt a file stays.
import fs from 'node:fs'
import path from 'node:path'
import { runPaths } from '../../lib/key.mjs'
import { appendLedger, home, readJson } from './store.mjs'

const SMALL = 64 * 1024 // small files are worth more than the room they take
const PAGES = /\.(html?|md)$/i // a page shows the files beside it, so naming it keeps its folder

const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] } }
const text = (file) => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }

const EXTENSION = /\.[A-Za-z0-9]{2,5}$/
const GLOB = /[*?{[<…]|\.\.\./
/** Whether a name with wildcards says which files it means: "*.png" or "…" alone names nothing in particular. */
const says = (name) => /[A-Za-z0-9]{3}/.test(name.replace(/\{[^{}]*\}|<[^<>]*>/g, '').replace(EXTENSION, ''))

/**
 * The files and folders a record names, as they lie in an artifacts folder. A file is named by its name alone; a folder
 * only with a path. asked: the record says what the person asked, saw or decided, so a folder it names is one they
 * mean; a plan or a ledger names folders to say where captures go, which asks for none of them to be kept.
 */
export function namesIn(record, asked) {
  const names = new Set()
  for (const [word] of record.matchAll(/[^\s`"'()[\],;|]+/g)) {
    const own = /(?:^|\/)artifacts\//.test(word)
    const name = word.replace(/^.*?(?:^|\/)artifacts\//, '').replace(/^\.\//, '').replace(/[.,:;…]+$/, '').replace(/\/+$/, '')
    if (name.length < 3 || GLOB.test(name) && !says(name)) continue
    if (EXTENSION.test(name) || asked && (own || name.includes('/'))) names.add(name)
  }
  return names
}

/** A name with wildcards as a pattern. One that cannot be read stands for whatever may be there. */
function pattern(name) {
  const body = name.replace(/\{([^{}]*)\}|<[^<>]*>|\*\*|\*|\?|…|\.\.\.|[^*?{<…]/g, (part, choices) => {
    if (choices !== undefined) return `(?:${choices.split(',').map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`
    if (part === '**' || part[0] === '<' || part === '…' || part === '...') return '.*'
    return part === '*' ? '[^/]*' : part === '?' ? '[^/]' : part.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  })
  try { return new RegExp(`(?:^|/)${body}$`) } catch { return /(?:)/ }
}

/** What the records of a repository's runs, [{ text, asked }], name: whole names, and patterns for those with wildcards. */
export function namedBy(records) {
  const exact = new Set()
  const patterns = []
  for (const { text: record, asked } of records) {
    for (const name of namesIn(record, asked)) {
      const all = PAGES.test(name) && name.includes('/') ? [name, name.slice(0, name.lastIndexOf('/'))] : [name]
      for (const n of all) if (!GLOB.test(n)) exact.add(n); else if (says(n)) patterns.push(pattern(n))
    }
  }
  return { exact, patterns }
}

/** Whether a file at this path in an artifacts folder, or a folder it is in, is named. */
export function isNamed(file, { exact, patterns }) {
  const parts = file.split('/')
  for (let end = parts.length; end > 0; end--) {
    for (let from = end - 1; from >= 0; from--) if (exact.has(parts.slice(from, end).join('/'))) return true
    const at = parts.slice(0, end).join('/')
    if (patterns.some((p) => p.test(at))) return true
  }
  return false
}

const ASKED = ['brainstorm.md', 'charter.md', 'spec.md', 'findings.md', 'parked.md']
const recordsIn = (dir) => list(dir).filter((f) => f.isFile() && f.name.endsWith('.md')).map((f) => ({ text: text(`${dir}/${f.name}`), asked: ASKED.includes(f.name) }))
const recordsOf = (runDir) => [...recordsIn(runDir), ...list(`${runDir}/waves`).flatMap((w) => recordsIn(`${runDir}/waves/${w.name}`))]

/** Every file under a folder, as [path from it, bytes]; links are listed, never followed. */
function* filesIn(dir, from = '') {
  for (const f of list(dir)) {
    const at = from ? `${from}/${f.name}` : f.name
    if (f.isDirectory()) yield* filesIn(`${dir}/${f.name}`, at)
    else yield [at, fs.lstatSync(`${dir}/${f.name}`, { throwIfNoEntry: false })?.size ?? 0]
  }
}

/** What each finished run of a repository could lose: [{ id, dir, total, bytes, files }], those with something first. */
export function tidyPlan(repoKey) {
  const runs = `${home()}/repos/${repoKey}/runs`
  const dirs = list(runs).filter((d) => d.isDirectory()).map((d) => `${runs}/${d.name}`)
  const named = namedBy(dirs.flatMap(recordsOf))
  const plan = []
  for (const dir of dirs) {
    if (!['finished', 'stopped'].includes(readJson(runPaths(dir).state)?.status)) continue
    const own = runPaths(dir).artifacts
    // a folder that is itself a link leads out of the run
    if (!fs.lstatSync(own, { throwIfNoEntry: false })?.isDirectory()) continue
    let total = 0
    const files = []
    for (const [file, bytes] of filesIn(own)) {
      total += bytes
      if (bytes >= SMALL && !file.toLowerCase().endsWith('.md') && !isNamed(file, named)) files.push([file, bytes])
    }
    plan.push({ id: path.basename(dir), dir, total, bytes: files.reduce((n, [, b]) => n + b, 0), files })
  }
  return plan.sort((a, b) => b.bytes - a.bytes)
}

/** Removes what the plan names from one run, writes it in the run's records, and gives what went: { files, bytes }. */
export function tidyRun({ dir, files }) {
  const own = fs.realpathSync(runPaths(dir).artifacts)
  const gone = []
  for (const [file, bytes] of files) {
    const at = path.join(own, file)
    // judged again at the moment it goes: a folder on the way may have become a link since
    try {
      if (fs.realpathSync(path.dirname(at)) !== path.dirname(at)) continue
      fs.unlinkSync(at)
      gone.push([file, bytes])
      for (let up = path.dirname(at); up !== own && !fs.readdirSync(up).length; up = path.dirname(up)) fs.rmdirSync(up)
    } catch {}
  }
  const bytes = gone.reduce((n, [, b]) => n + b, 0)
  if (gone.length) {
    fs.appendFileSync(`${dir}/tidied.txt`, gone.map(([file]) => `${file}\n`).join(''))
    appendLedger(runPaths(dir), `tidied: ${gone.length} files of artifacts that no record names removed, ${size(bytes)}; tidied.txt lists them`)
  }
  return { files: gone.length, bytes }
}

export const size = (bytes) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`)

/** The folders a run would lose the most from, for the person to read before it happens. */
export function heavy({ files }, most = 6) {
  const folders = new Map()
  for (const [file, bytes] of files) {
    const folder = file.includes('/') ? file.split('/').slice(0, 2).join('/').replace(/\/[^/]*\.[^/]*$/, '') : '.'
    const f = folders.get(folder) ?? [0, 0]
    folders.set(folder, [f[0] + 1, f[1] + bytes])
  }
  return [...folders].sort((a, b) => b[1][1] - a[1][1]).slice(0, most).map(([name, [n, bytes]]) => `${name}: ${n} files, ${size(bytes)}`)
}
