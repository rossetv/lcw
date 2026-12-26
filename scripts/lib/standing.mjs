// The PRODUCT.md and DESIGN.md files of a checkout, and what a session and an agent are told of them.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const NAMES = ['PRODUCT.md', 'DESIGN.md']

/** The folder holding dir's .git, or null where there is none. */
function checkoutRoot(dir) {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (fs.existsSync(`${at}/.git`)) return at
    if (at === path.dirname(at)) return null
  }
}

function isHome(dir) {
  try { return fs.realpathSync(dir) === fs.realpathSync(os.homedir()) } catch { return false }
}

/** The files git knows of under root: the untracked too, or the index alone where that is too slow. */
function listedByGit(root) {
  // a home folder kept in git holds everything else the person has: walking it is slow and names other projects' files
  for (const scope of isHome(root) ? ['-c'] : ['-co', '-c']) {
    try {
      return execFileSync('git', ['ls-files', '-z', scope, '--exclude-standard', '--', ...NAMES.map((n) => `:(glob)**/${n}`)], { cwd: root, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean)
    } catch {}
  }
  return []
}

/** The checkouts where work happens: cwd's, and those a run writes in, where a file it writes is first. */
export const workDirs = (cwd, run) => [cwd, run?.state.worktree, ...(run?.state.sweep?.waves ?? []).filter((w) => w.status === 'running').map((w) => w.worktree)].filter(Boolean)

/** Which of the two dir holds under exactly these names: a disk that ignores case answers to others too. */
function ownNames(dir) {
  try {
    const entries = fs.readdirSync(dir)
    return NAMES.filter((name) => entries.includes(name))
  } catch { return [] }
}

/**
 * { product, design }: paths from each checkout's root, joined over dirs, those nearest the root first.
 * unlisted, where there are any: the root files git leaves out of a list it gives, so no command would print them.
 */
export function standingFiles(dirs) {
  const found = new Set()
  const unlisted = new Set()
  for (const root of new Set(dirs.map((dir) => checkoutRoot(dir) ?? path.resolve(dir)))) {
    // the root's own two are looked at whatever git says: one it ignores, or no git at all, still counts
    const inGit = fs.existsSync(`${root}/.git`) ? listedByGit(root) : []
    const own = ownNames(root)
    for (const file of [...own, ...inGit]) if (fs.existsSync(`${root}/${file}`)) found.add(file)
    if (inGit.length) for (const name of own) if (!inGit.includes(name) && found.has(name)) unlisted.add(name)
  }
  const depth = (file) => file.split('/').length
  const all = [...found].sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1))
  const [product, design] = NAMES.map((name) => all.filter((file) => path.posix.basename(file) === name))
  return { product, design, ...(unlisted.size && { unlisted: [...unlisted] }) }
}

/** The files named in a phrase, or, past `most` characters, the command that lists them. */
export function listed({ product, design, unlisted }, most = 160) {
  // a path is outside text: nothing in it may start a line or close the quoting around it
  const names = [...product, ...design].map((file) => file.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}`]/gu, '?'))
  const said = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  if (said.length <= most) return said
  const kinds = NAMES.filter((_, i) => [product, design][i].length)
  return `${kinds.join(' and ')} files (\`git ls-files -co --exclude-standard ${kinds.map((n) => `':(top,glob)**/${n}'`).join(' ')}\`)${unlisted ? `, and ${unlisted.join(' and ')} at the root` : ''}`
}

const BOTH = 'Where the two disagree, PRODUCT.md wins.'

/** What a session is told of the files, on one line, or '' where there are none. why(long, short) picks the form. */
export function sessionLine(files, why) {
  const product = files.product.length > 0
  const design = files.design.length > 0
  if (!product && !design) return ''
  const long = [
    `This repository has ${listed(files)}. Each holds for its folder and everything below it: every one from the files you change up to the root counts, wherever the session was opened, and where two contradict each other the closer wins.`,
    product && 'PRODUCT.md says what the product is and must never do. Read it before you plan or change anything it covers, and obey what it means, not only its letter; what it does not mention is open. It limits work and never orders any. Work that goes against it, the user\'s own request included, is not built until you have shown them the line as it is and as it would become, changed no more than the work needs and keeping the rest of its limit, and they have said yes; then the line changes first. The same holds for work in shared code that makes a service go against its own PRODUCT.md. Only their yes changes the file: their own words on how it is to change are that yes, so do not ask again, while a request that merely goes against it is not.',
    design && 'DESIGN.md is the user\'s word on the product\'s look. Read and follow it before you draw or change anything the product\'s users see, however small, and give its path to any agent that does, except lcw:blind-designer, which it does not bind. Only the user\'s yes changes it; their pick of a blind redesign is such a yes, once you have told them which of its rules it changes. Where a request goes against it, ask.',
    product && design && BOTH,
  ]
  const short = [
    `This repository has ${listed(files, 100)}, each for its folder and all below, with those above; the closer wins${product && design ? ', and PRODUCT.md over DESIGN.md' : ' a contradiction'}.`,
    product && 'Before you plan or change anything, read PRODUCT.md and obey its meaning, in shared code a service uses too; it only limits.',
    design && 'Before you draw or change what users see, however small, follow DESIGN.md, and give agents that do its path, except lcw:blind-designer.',
    product && 'Work against PRODUCT.md, the user\'s wish too, waits: show them the line before and after, changed only as needed. Only their yes changes it, before the work; their words on how to change it are one.',
    design && 'Where a request goes against DESIGN.md, ask; only their yes changes it, their pick of a blind redesign too, once told which rules it changes.',
  ]
  return why(long.filter(Boolean).join(' '), short.filter(Boolean).join(' '))
}

/** What an agent is told of the files, or '' where nothing is for it. */
export function agentLine(files, type) {
  const product = files.product.length > 0
  const design = files.design.length > 0
  // the blind designer hears nothing of the look there is today, not even where it is written down
  if (type === 'lcw:blind-designer') return product ? 'This repository\'s PRODUCT.md binds you too: it says what the product is and must never do. Do not open it, since it may describe today\'s screens; your brief quotes the lines that count. Draw nothing that goes against them, and put first in your report anything the brief asks for that would.' : ''
  if (!product && !design) return ''
  return [
    `This repository has ${listed(files)}. Each holds for its folder and everything below it: for any file you work on, every one from its folder up to the root counts, and where two contradict each other the closer wins. Read them in the checkout or at the commit your brief names (\`git show <commit>:<path>\`).`,
    product && 'PRODUCT.md says what the product is and must never do. Before you plan, design, change or review anything it covers, read it, and obey what it means, not only its letter; what it does not mention is open. It limits work and never orders any. A change in shared code that makes a service go against its own PRODUCT.md goes against that file too. Build nothing that goes against one: leave that part out, put it first in your report with the line as it is and as it would have to become, and go on with the rest. Write, change, move or delete a PRODUCT.md only where your brief says the person approved that very change. When you review work, whatever else you were asked to check, what goes against a PRODUCT.md fails, and so does a change to one that the person did not approve; where you cannot tell whether they did, raise it.',
    design && 'DESIGN.md says how the product looks. Read and follow it before you draw or change anything its users see; go against it, or change it, only where your brief says the person approved that.',
    product && design && BOTH,
  ].filter(Boolean).join(' ')
}
