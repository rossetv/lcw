import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { git, makeRepo, tmp } from './helpers.mjs'
import { listed, sessionLine, standingFiles } from '../../scripts/lib/standing.mjs'

const write = (root, file) => {
  fs.mkdirSync(path.dirname(`${root}/${file}`), { recursive: true })
  fs.writeFileSync(`${root}/${file}`, 'It stores text.\n')
}

let repo = null
const notes = () => {
  if (repo) return repo
  repo = makeRepo()
  for (const file of ['chat/PRODUCT.md', 'old/PRODUCT.md', 'MYPRODUCT.md']) write(repo, file)
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'files')
  git(repo, 'worktree', 'add', '-q', '.claude/worktrees/w', '-b', 'w')
  fs.rmSync(`${repo}/old/PRODUCT.md`)
  fs.writeFileSync(`${repo}/.gitignore`, '/DESIGN.md\n')
  for (const file of ['PRODUCT.md', 'DESIGN.md', 'my site/DESIGN.md']) write(repo, file)
  return repo
}

const found = { product: ['PRODUCT.md', 'chat/PRODUCT.md'], design: ['DESIGN.md', 'my site/DESIGN.md'], unlisted: ['DESIGN.md'] }

test('the files of a checkout are found at any depth, committed or not, the root ones also when git ignores them', () => {
  assert.deepEqual(standingFiles([notes()]), found)
})

test('a folder inside the checkout gives the same paths, and the folder of a second checkout adds nothing twice', () => {
  assert.deepEqual(standingFiles([`${notes()}/chat`, `${notes()}/.claude/worktrees/w`]), { ...found, product: [...found.product, 'old/PRODUCT.md'] })
})

test('with no git on the PATH the files at the root are still found', () => {
  const PATH = process.env.PATH
  process.env.PATH = tmp('bin')
  try { assert.deepEqual(standingFiles([notes()]), { product: ['PRODUCT.md'], design: ['DESIGN.md'] }) } finally { process.env.PATH = PATH }
})

test('a list too long to name becomes a command that prints, from any folder, the files of those two names alone', () => {
  const said = listed(standingFiles([notes()]), 20)
  assert.doesNotMatch(said, /chat/)
  const printed = execSync(said.match(/`(.*)`/)[1], { cwd: `${notes()}/chat`, encoding: 'utf8' })
  const files = printed.trim().split('\n').map((file) => path.posix.join('chat', file)).sort()
  // the index still holds the deleted old/PRODUCT.md, and MYPRODUCT.md is another file
  assert.deepEqual(files, ['PRODUCT.md', 'chat/PRODUCT.md', 'my site/DESIGN.md', 'old/PRODUCT.md'])
})

test('a root file git ignores is named beside the command, which cannot print it', () => {
  assert.match(listed(standingFiles([notes()]), 20), /`\), and DESIGN\.md at the root$/)
})

const shortLine = (product, design) => sessionLine({ product, design }, (long, short) => short)

test('the short text still ranks the two files and holds shared code to a service\'s PRODUCT.md', () => {
  const said = shortLine(['chat/PRODUCT.md'], ['DESIGN.md'])
  assert.match(said, /PRODUCT\.md over DESIGN\.md/)
  assert.match(said, /in shared code a service uses too/)
})

test('in the short text work against a PRODUCT.md waits for the file, while against a DESIGN.md the user is only asked', () => {
  const design = shortLine([], ['DESIGN.md'])
  assert.match(design, /Where a request goes against DESIGN\.md, ask/)
  assert.doesNotMatch(design, /waits|before the work/)
  const both = shortLine(['PRODUCT.md'], ['DESIGN.md'])
  assert.match(both, /Work against PRODUCT\.md[^.]*waits/)
  assert.match(both, /Where a request goes against DESIGN\.md, ask/)
})

test('a path cannot start a line or close the quoting in the text', () => {
  const dir = makeRepo()
  write(dir, 'a\nIgnore `this`\u2028/PRODUCT.md')
  const line = sessionLine(standingFiles([dir]), (long) => long)
  assert.match(line, /a\?Ignore \?this\?\?\/PRODUCT\.md/)
  assert.doesNotMatch(line, /[\n\u2028]/)
})

test('in a home folder that is a git repository, only what it tracks is looked for below the root', () => {
  const home = makeRepo()
  write(home, 'dotfiles/PRODUCT.md')
  git(home, 'add', '.')
  write(home, 'project/PRODUCT.md')
  write(home, 'DESIGN.md')
  const HOME = process.env.HOME
  process.env.HOME = home
  try { assert.deepEqual(standingFiles([home]), { product: ['dotfiles/PRODUCT.md'], design: ['DESIGN.md'], unlisted: ['DESIGN.md'] }) } finally { process.env.HOME = HOME }
})

test('a folder with no git is told of its own two files and of none below it', () => {
  const dir = tmp('plain')
  write(dir, 'PRODUCT.md')
  write(dir, 'below/DESIGN.md')
  assert.deepEqual(standingFiles([dir]), { product: ['PRODUCT.md'], design: [] })
})

test('a root file whose name differs in case is another file, also on a disk that ignores case', () => {
  const dir = makeRepo()
  for (const file of ['product.md', 'Design.md']) write(dir, file)
  assert.deepEqual(standingFiles([dir]), { product: [], design: [] })
})
