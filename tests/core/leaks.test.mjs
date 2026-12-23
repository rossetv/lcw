import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { git, makeRepo, tmp } from './helpers.mjs'

process.env.LCW_HOME = tmp('home')
const { newCommits, privateFile, wrongPublished } = await import('../../scripts/lib/leaks.mjs')
fs.mkdirSync(`${process.env.LCW_HOME}/whip`)
fs.writeFileSync(privateFile(), '# my own\nElm Street 12\nabc\n')

const TOKEN = `ghp_${'a1B2'.repeat(9)}`
/** A repository, its branches noted, then one commit of `text` with `message`: what is wrong with it. */
function commit(text, { message = 'add a file', open = true, signs = false, by = 't@t' } = {}) {
  const repo = makeRepo()
  git(repo, 'config', 'user.email', by)
  if (signs) git(repo, 'config', 'commit.gpgsign', 'true')
  const { tips } = newCommits(repo, undefined, { open })
  fs.writeFileSync(`${repo}/b.txt`, text)
  git(repo, 'add', '.')
  git(repo, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message)
  return newCommits(repo, tips, { open }).wrong
}

test('a private value in a new commit of a public repository is told, without the value', () => {
  const [wrong, ...more] = commit('Ship to ELM street 12, please\n')
  assert.equal(wrong.kind, 'leak')
  assert.match(wrong.text, /adds a value listed as private in b\.txt/)
  assert.doesNotMatch(wrong.text, /elm/i)
  assert.deepEqual(more, [])
  assert.match(commit('x\n', { message: 'move to Elm Street 12' })[0].text, /in its message/)
  assert.match(commit(`cat ${os.homedir()}/notes\n`)[0].text, /a path of this machine/)
})

test('a private repository may hold private values, but no repository may hold a token', () => {
  assert.deepEqual(commit('Elm Street 12\n', { open: false }), [])
  assert.equal(commit(`key=${TOKEN}\n`, { open: false })[0].what, 'a token or key')
})

test('a line saying an AI wrote it, and a missing signature where the repository signs, are told', () => {
  assert.equal(commit('x\n', { message: 'add\n\nCo-Authored-By: Claude <a@b.c>' })[0].kind, 'attribution')
  assert.equal(commit('x\n', { signs: true })[0].kind, 'unsigned')
  assert.deepEqual(commit('x\n'), [])
})

test('commits that were there before, and those of others, are not judged', () => {
  const repo = makeRepo()
  assert.deepEqual(newCommits(repo, undefined, { open: true }).wrong, [])
  assert.deepEqual(commit('Elm Street 12\n', { by: 'someone@else' }), [])
})

test('a pull request\'s text is judged by its words and its body file, not by where that file lies', () => {
  const dir = tmp('body')
  const say = (text) => { fs.writeFileSync(`${dir}/body.md`, text); return wrongPublished(`cd ${os.homedir()}/x && gh pr create --title "New" --body-file ${dir}/body.md -R elm/shop`, dir, { values: ['elm street 12', 'elm'], open: true })?.text ?? null }
  assert.equal(say('All good'), null, 'the repository it names is no part of what it publishes')
  assert.equal(say('The helmet and the realm'), null, 'a value inside a longer word is another word')
  assert.match(say('Tested at Elm Street 12'), /a value listed as private/)
  assert.match(say(`See ${os.homedir()}/notes.md`), /a path of this machine/)
  const heredoc = 'gh pr comment 5 --body "$(cat <<\'EOF\'\nIt says "Elm Street 12" there\nEOF\n)"'
  assert.match(wrongPublished(heredoc, dir, { values: ['elm street 12'], open: true }).text, /a value listed as private/)
  assert.equal(wrongPublished('gh pr view 5 # Elm Street 12', dir, { values: ['elm street 12'], open: true }), null)
})
