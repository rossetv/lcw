import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmp } from './helpers.mjs'

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/memory-notes.mjs')

// A scratch machine with made-up notes: LCW home, and Claude Code's config folder with one memory folder per project.
function machine() {
  const lcw = tmp('lcw')
  const claude = tmp('claude')
  const memory = (project) => `${claude}/projects/${project}/memory`
  const note = (project, name, text) => {
    fs.mkdirSync(memory(project), { recursive: true })
    fs.writeFileSync(`${memory(project)}/${name}`, text)
    return `${memory(project)}/${name}`
  }
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, LCW_HOME: lcw, CLAUDE_CONFIG_DIR: claude } })
  const list = () => {
    const r = run('list')
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  return { lcw, claude, memory, note, run, list }
}
const front = (type, body) => `---\nname: made-up-note\nmetadata:\n  type: ${type}\n---\n\n${body}\n`

test('notes that read as a rule are listed from every project, each with what gave it away', () => {
  const m = machine()
  const how = m.note('one', 'how.md', '# Blue build\n\nThe build box is blue.\n\n**How to apply:** paint it.\n')
  const must = m.note('one', 'must.md', 'Lamp note\n\nThe lamp is old. You must dust it\nevery week. It hums.\n')
  const fed = m.note('two', 'fed.md', front('feedback', 'The person likes green.'))
  m.note('two', 'fact.md', front('project', 'The shed is mustard yellow, nevertheless dry. Found by looking.'))
  m.note('two', 'MEMORY.md', '- [never](x.md) - always\n')
  const found = m.list()
  assert.deepEqual(found.map((n) => n.file), [fed, how, must])
  assert.equal(found[0].title, 'made-up-note')
  assert.match(found[0].gave, /type: feedback/)
  assert.equal(found[1].title, 'Blue build')
  assert.match(found[1].gave, /How to apply/)
  assert.equal(found[2].title, 'Lamp note')
  assert.equal(found[2].gave, 'You must dust it every week.')
})

test('a note worded as do not, does not want, should, ask before or prefer is listed, quoting the words that gave it away', () => {
  const m = machine()
  const said = ['Do not open the shutters.', "The keeper doesn't want the lamp lit.", 'Lamps should be dusted.', 'Stop and ask before painting.', 'Prefer the green ladder.', "Don’t ring twice.", `${'The long wall of the old shed '.repeat(10)}should be painted.`]
  said.forEach((text, i) => m.note('one', `${i}.md`, `Heading\n\nThe shed stands. ${text}\n`))
  m.note('one', 'fact.md', 'The token does not expire, as found by looking.\n')
  const gave = m.list().map((n) => [path.basename(n.file), n.gave]).sort()
  assert.deepEqual(gave.map(([file]) => file), said.map((_, i) => `${i}.md`))
  gave.slice(0, -1).forEach(([, words], i) => assert.equal(words, said[i]))
  assert.match(gave.at(-1)[1], /should be painted/)
})

test('notes about how sessions work come first, ten at a time', () => {
  const m = machine()
  for (let i = 10; i < 21; i++) m.note('one', `a${i}.md`, 'The shed should be green.\n')
  m.note('one', 'z-two.md', 'You should always ring.\n')
  m.note('one', 'z-topic.md', 'Agents should have a review before each commit.\n')
  const notes = m.list()
  assert.deepEqual(notes.slice(0, 3).map((n) => path.basename(n.file)), ['z-topic.md', 'z-two.md', 'a10.md'])
  assert.equal(notes.length, 10)
})

test('feedback notes come first, and then the sentence that gave a note away counts, never the length of the note', () => {
  const m = machine()
  m.note('one', 'a-long.md', 'The shed must be dry.\n\nAgents, sessions, reviews, commits and tests were seen near it. It is never locked, always open. ' + 'It hums. '.repeat(50) + '\n')
  m.note('one', 'b-short.md', 'Agents should not paint it.\n')
  m.note('one', 'c-fed.md', front('feedback', 'The person likes green.'))
  assert.deepEqual(m.list().map((n) => path.basename(n.file)), ['c-fed.md', 'b-short.md', 'a-long.md'])
})

test('a kept note comes back when a sentence that reads as a rule changes, not when its facts do', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'The shed is green. Always ring twice.\n')
  assert.equal(m.run('keep', file).status, 0)
  fs.writeFileSync(file, 'The shed is yellow now. Always ring twice.\n\nThe bell is brass.\n')
  assert.deepEqual(m.list(), [])
  fs.writeFileSync(file, 'The shed is yellow now. Always ring three times.\n')
  assert.equal(m.list().length, 1)
})

test('a kept note is not listed again until it changes', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  m.note('one', 'b.md', 'Never knock.\n')
  assert.equal(m.run('keep', file).status, 0)
  assert.deepEqual(m.list().map((n) => path.basename(n.file)), ['b.md'])
  fs.writeFileSync(file, 'Always ring three times.\n')
  assert.deepEqual(m.list().map((n) => path.basename(n.file)), ['a.md', 'b.md'])
})

test('a struck note goes with its index line, and both are copied to the backup first', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  m.note('one', 'b.md', 'Never knock.\n')
  const index = '# Index\n- [A](a.md) - rings\n- [B](b.md) - see also [A](a.md)\n- [AA](aa.md) - other\n'
  m.note('one', 'MEMORY.md', index)
  const r = m.run('strike', file)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(fs.existsSync(file), false)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '# Index\n- [B](b.md) - see also [A](a.md)\n- [AA](aa.md) - other\n')
  const [dated] = fs.readdirSync(`${m.lcw}/backup`)
  assert.match(dated, /\d{4}-\d\d-\d\d/)
  assert.ok(r.stdout.includes(`${m.lcw}/backup/${dated}/one/a.md`), r.stdout)
  assert.equal(fs.readFileSync(`${m.lcw}/backup/${dated}/one/a.md`, 'utf8'), 'Always ring twice.\n')
  assert.equal(fs.readFileSync(`${m.lcw}/backup/${dated}/one/MEMORY.md`, 'utf8'), index)
})

test('a struck note that is put back is never listed again, even when its rules change', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  m.note('one', 'b.md', 'Never knock.\n')
  assert.equal(m.run('strike', file).status, 0)
  fs.writeFileSync(file, 'Always ring three times. Never knock.\n')
  assert.deepEqual(m.list().map((n) => path.basename(n.file)), ['b.md'])
})

test('strike and keep refuse what is not a note, and then touch nothing', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  const index = m.note('one', 'MEMORY.md', '- [A](a.md)\n')
  const outside = `${tmp('elsewhere')}/memory/x.md`
  fs.mkdirSync(path.dirname(outside), { recursive: true })
  fs.writeFileSync(outside, 'must\n')
  const beside = `${m.claude}/projects/one/x.md`
  fs.writeFileSync(beside, 'must\n')
  const link = `${m.memory('one')}/link.md`
  fs.symlinkSync(outside, link)
  for (const bad of [index, outside, beside, link, `${m.memory('one')}/missing.md`, `${m.memory('one')}/../x.md`]) {
    for (const cmd of ['strike', 'keep']) {
      const r = m.run(cmd, file, bad)
      assert.equal(r.status, 1, `${cmd} ${bad}: ${r.stdout}`)
    }
  }
  for (const f of [file, index, outside, beside, link]) assert.equal(fs.existsSync(f), true, f)
  assert.equal(fs.existsSync(`${m.lcw}/backup`), false)
  assert.equal(m.list().length, 1)
})

test('a note that cannot be copied is not removed', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  fs.writeFileSync(`${m.lcw}/backup`, 'in the way')
  assert.equal(m.run('strike', file).status, 1)
  assert.equal(fs.existsSync(file), true)
})

test('striking a note keeps the other notes of its index line, whether it is linked first or second', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  m.note('one', 'b.md', 'Never knock.\n')
  m.note('one', 'c.md', 'Never shout.\n')
  m.note('one', 'MEMORY.md', '- [A](a.md), [C](c.md): two builds\n- [B](b.md) and [A](a.md) - bells\n- [C](c.md), [A](a.md), [B](b.md)\n- [A](a.md), [gone](gone.md)\n')
  assert.equal(m.run('strike', file).status, 0)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '- [C](c.md): two builds\n- [B](b.md) - bells\n- [C](c.md), [B](b.md)\n')
})

test('a line whose links cannot be cut apart is left whole and reported, and goes once all its notes are struck', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  const other = m.note('one', 'b.md', 'Never knock.\n')
  const index = '- [B](b.md) - see also [A](a.md)\n'
  m.note('one', 'MEMORY.md', index)
  const r = m.run('strike', file)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), index)
  assert.ok(r.stdout.includes('- [B](b.md) - see also [A](a.md)'), r.stdout)
  m.note('one', 'a.md', 'Always ring twice.\n')
  assert.equal(m.run('strike', file, other).status, 0)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '')
})

test('a link written with %20, ./ or an anchor is the struck note too', () => {
  const m = machine()
  const file = m.note('one', 'my note.md', 'Always ring twice.\n')
  m.note('one', 'MEMORY.md', '- [A](my%20note.md)\n- [B](./my%20note.md#bells)\n- [C](my note.md#bells)\n- [kept](https://example.com/my%20note.md)\n')
  assert.equal(m.run('strike', file).status, 0)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '- [kept](https://example.com/my%20note.md)\n')
})

test('a symlinked index stays a link, is written where it points, and its copy is named', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  const real = `${tmp('dotfiles')}/index.md`
  fs.writeFileSync(real, '- [A](a.md)\n- other\n')
  fs.symlinkSync(real, `${m.memory('one')}/MEMORY.md`)
  const r = m.run('strike', file)
  assert.equal(r.status, 0, r.stderr)
  assert.equal(fs.lstatSync(`${m.memory('one')}/MEMORY.md`).isSymbolicLink(), true)
  assert.equal(fs.readFileSync(real, 'utf8'), '- other\n')
  const [dated] = fs.readdirSync(`${m.lcw}/backup`)
  assert.ok(r.stdout.includes(`${m.lcw}/backup/${dated}/one/MEMORY.md`), r.stdout)
  assert.equal(fs.readFileSync(`${m.lcw}/backup/${dated}/one/MEMORY.md`, 'utf8'), '- [A](a.md)\n- other\n')
})
