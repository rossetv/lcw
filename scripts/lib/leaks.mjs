// What a commit or a published text must not hold: a token, a path of this machine, a value the person listed as
// private, a line saying an AI wrote it, or no signature where the repository signs its commits.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { whipDir } from '../../lib/whip.mjs'
import { home, readText } from './store.mjs'

/** One private value a line, in the person's own words; it never leaves this machine. */
export const privateFile = () => `${whipDir(home())}/private.txt`

const TOKENS = [
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/, /\bgithub_pat_\w{60,}\b/, /\bsk-ant-[\w-]{40,}/, /\bAKIA[A-Z0-9]{16}\b/, /\bxox[abprs]-[\w-]{20,}/,
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/,
]
const ATTRIBUTION = /^\s*Co-Authored-By:.*\b(?:Claude|Anthropic)\b|Generated with \[?Claude/im

/** The values listed as private, in lower case; shorter ones than four letters would match everywhere. */
export const privateValues = () => (readText(privateFile()) ?? '').split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l.length >= 4 && !l.startsWith('#'))

/** Whether a text holds one of these values as a word of its own, not as part of a longer one. */
export const holds = (text, values) => {
  const low = text.toLowerCase()
  return values.some((v) => low.includes(v) && new RegExp(`(?<![\\p{L}\\p{N}])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(low))
}

/** What is wrong with a text: 'a token or key', 'a private value', 'a path of this machine', or null. Never the value itself. */
export function leakIn(text, { values = [], open = true } = {}) {
  if (TOKENS.some((t) => t.test(text))) return 'a token or key'
  if (!open) return null
  if (holds(text, values)) return 'a value listed as private'
  return text.includes(`${os.homedir()}/`) ? 'a path of this machine' : null
}

const TEST_FILE = /(?:^|\/)(?:tests?|spec|fixtures?|examples?|__tests__)\/|[._](?:test|spec)\./i

/** One commit of `git log --format=raw -p` output: { sha, signed, committer, message, files: [[name, added lines]] }. */
export function parseCommits(raw) {
  const commits = []
  let c = null
  let file = null
  for (const line of raw.split('\n')) {
    const start = /^commit ([0-9a-f]{40,64})\b/.exec(line)
    if (start) { c = { sha: start[1], signed: false, committer: '', message: '', files: [] }; file = null; commits.push(c); continue }
    if (!c) continue
    if (line.startsWith('diff --git ')) { file = [line.slice(line.lastIndexOf(' b/') + 3), '']; c.files.push(file); continue }
    if (file) { if (line.startsWith('+') && !line.startsWith('+++ ')) file[1] += `${line.slice(1)}\n`; continue }
    if (/^gpgsig/.test(line)) c.signed = true
    else if (line.startsWith('committer ')) c.committer = /<([^>]*)>/.exec(line)?.[1] ?? ''
    else if (line.startsWith('    ')) c.message += `${line.slice(4)}\n`
  }
  return commits
}

/** What is wrong with a commit, in words that repeat no private value; null when nothing is. */
export function wrongWith(commit, { values, open, signs }) {
  const at = commit.sha.slice(0, 9)
  const inMessage = leakIn(commit.message, { values, open })
  if (inMessage) return { kind: 'leak', what: inMessage, text: `commit ${at} has ${inMessage} in its message` }
  for (const [name, added] of commit.files) {
    const found = leakIn(added, { values, open })
    // tests are full of made-up keys, so one there is told as the other things are, not every time
    if (found) return { kind: 'leak', what: TEST_FILE.test(name) ? `${found} in a test` : found, text: `commit ${at} adds ${found} in ${name}` }
  }
  if (ATTRIBUTION.test(commit.message)) return { kind: 'attribution', text: `commit ${at} says an AI wrote it` }
  if (signs && !commit.signed) return { kind: 'unsigned', text: `commit ${at} is not signed, and this repository signs its commits` }
  return null
}

const git = (root, more, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'], ...more })
const quiet = (root, more, ...args) => { try { return git(root, more, ...args).trim() } catch { return '' } }

/**
 * The commits made here since the branches stood at `tips`, judged: { wrong: [{kind, text}], tips }. The first look at
 * a repository only notes where its branches stand. open: the repository is public, or nobody knows.
 */
export function newCommits(root, tips, { open }) {
  const now = quiet(root, {}, 'for-each-ref', '--format=%(objectname)', 'refs/heads').split('\n').filter(Boolean)
  const fresh = [...new Set(now)].filter((t) => !tips?.includes(t))
  if (!tips || !fresh.length) return { wrong: [], tips: now }
  // a tip may be gone since, and git refuses a whole list for one it does not know
  const known = quiet(root, { input: tips.join('\n') }, 'cat-file', '--batch-check').split('\n').filter((l) => / commit /.test(l)).map((l) => l.split(' ')[0])
  const me = quiet(root, {}, 'config', 'user.email')
  const signs = quiet(root, {}, 'config', '--type=bool', 'commit.gpgsign') === 'true'
  let raw = ''
  try { raw = git(root, {}, 'log', '--no-merges', '--max-count=200', '--format=raw', '-p', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv', ...fresh, '--not', ...known) } catch { return { wrong: [{ kind: 'unread', what: 'unread', text: 'its new commits could not be read, so nobody has looked for private data in them' }], tips: now } }
  const values = privateValues()
  return { wrong: parseCommits(raw).filter((c) => !me || c.committer === me).map((c) => wrongWith(c, { values, open, signs })).filter(Boolean), tips: now }
}

/** What is wrong with the text a shell command publishes on GitHub, its own words or the file it takes them from; null when nothing is. */
export function wrongPublished(command, cwd, { values, open }) {
  if (!/\bgh\s+(pr|issue|release)\s+(create|edit|comment|review)\b/.test(command)) return null
  // what it says itself, in its title and body, and the files it takes them from; not the repository and paths it names
  let body = [...command.matchAll(/(?:--title|--body|--notes|\s-[tbn])[ =](?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2])
    .concat([...command.matchAll(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n\s*\2\b/g)].map((m) => m[3])).join('\n')
  for (const m of command.matchAll(/(?:--body-file|--notes-file|-F)[ =]["']?([^\s"']+)/g)) {
    try { body += fs.readFileSync(path.resolve(cwd || '/', m[1]), 'utf8').slice(0, 256 * 1024) } catch {}
  }
  const found = leakIn(body, { values, open })
  return found ? { kind: 'leak', what: found, text: `a text published on GitHub has ${found}` } : null
}
