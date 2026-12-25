import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmp } from './helpers.mjs'

const notes = await import('../../scripts/lib/memory-notes.mjs')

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
  const inside = (fn) => { process.env.CLAUDE_CONFIG_DIR = claude; return fn() }
  const keep = (...files) => inside(() => notes.keep(lcw, files))
  const strike = (...files) => inside(() => notes.strike(lcw, files))
  const putBack = (file, copies) => inside(() => notes.putBack(lcw, file, copies))
  const isNote = (file) => inside(() => notes.isNote(file))
  const list = () => inside(() => notes.list(lcw)).map((f) => path.basename(f))
  return { lcw, claude, memory, note, keep, strike, putBack, isNote, list }
}
const front = (type, body) => `---\nname: made-up-note\nmetadata:\n  type: ${type}\n---\n\n${body}\n`

test('notes that read as a rule are listed from every project', () => {
  const m = machine()
  m.note('one', 'how.md', '# Blue build\n\nThe build box is blue.\n\n**How to apply:** paint it.\n')
  m.note('one', 'must.md', 'Lamp note\n\nThe lamp is old. You must dust it\nevery week. It hums.\n')
  m.note('two', 'fed.md', front('feedback', 'The person likes green.'))
  m.note('two', 'fact.md', front('project', 'The shed is mustard yellow, nevertheless dry. Found by looking.'))
  m.note('two', 'MEMORY.md', '- [never](x.md) - always\n')
  assert.deepEqual(m.list(), ['fed.md', 'how.md', 'must.md'])
})

test('a note worded as do not, does not want, should, ask before or prefer is listed', () => {
  const m = machine()
  const said = ['Do not open the shutters.', "The keeper doesn't want the lamp lit.", 'Lamps should be dusted.', 'Stop and ask before painting.', 'Prefer the green ladder.', "Don’t ring twice."]
  said.forEach((text, i) => m.note('one', `${i}.md`, `Heading\n\nThe shed stands. ${text}\n`))
  m.note('one', 'fact.md', 'The token does not expire, as found by looking.\n')
  assert.deepEqual(m.list().sort(), said.map((_, i) => `${i}.md`))
})

test('notes about how sessions work come first', () => {
  const m = machine()
  m.note('one', 'a.md', 'The shed should be green.\n')
  m.note('one', 'z-two.md', 'You should always ring.\n')
  m.note('one', 'z-topic.md', 'Agents should have a review before each commit.\n')
  assert.deepEqual(m.list(), ['z-topic.md', 'z-two.md', 'a.md'])
})

test('feedback notes come first, and then the sentence that gave a note away counts, never the length of the note', () => {
  const m = machine()
  m.note('one', 'a-long.md', 'The shed must be dry.\n\nAgents, sessions, reviews, commits and tests were seen near it. It is never locked, always open. ' + 'It hums. '.repeat(50) + '\n')
  m.note('one', 'b-short.md', 'Agents should not paint it.\n')
  m.note('one', 'c-fed.md', front('feedback', 'The person likes green.'))
  assert.deepEqual(m.list(), ['c-fed.md', 'b-short.md', 'a-long.md'])
})

test('a kept note comes back when a sentence that reads as a rule changes, not when its facts do', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'The shed is green. Always ring twice.\n')
  m.keep(file)
  fs.writeFileSync(file, 'The shed is yellow now. Always ring twice.\n\nThe bell is brass.\n')
  assert.deepEqual(m.list(), [])
  fs.writeFileSync(file, 'The shed is yellow now. Always ring three times.\n')
  assert.equal(m.list().length, 1)
})

test('a kept note is not listed again until it changes', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  m.note('one', 'b.md', 'Never knock.\n')
  m.keep(file)
  assert.deepEqual(m.list(), ['b.md'])
  fs.writeFileSync(file, 'Always ring three times.\n')
  assert.deepEqual(m.list(), ['a.md', 'b.md'])
})

test('a struck note goes with its index line, and both are copied to the backup first', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  m.note('one', 'b.md', 'Never knock.\n')
  const index = '# Index\n- [A](a.md) - rings\n- [B](b.md) - see also [A](a.md)\n- [AA](aa.md) - other\n'
  m.note('one', 'MEMORY.md', index)
  const said = m.strike(file).said.join('\n')
  assert.equal(fs.existsSync(file), false)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '# Index\n- [B](b.md) - see also [A](a.md)\n- [AA](aa.md) - other\n')
  const [dated] = fs.readdirSync(`${m.lcw}/backup`)
  assert.match(dated, /\d{4}-\d\d-\d\d/)
  assert.ok(said.includes(`${m.lcw}/backup/${dated}/one/a.md`), said)
  assert.equal(fs.readFileSync(`${m.lcw}/backup/${dated}/one/a.md`, 'utf8'), 'Always ring twice.\n')
  assert.equal(fs.readFileSync(`${m.lcw}/backup/${dated}/one/MEMORY.md`, 'utf8'), index)
})

test('a struck note put back stays, whatever it says later, and its index line is back; a new note under a struck name is read', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  const index = m.note('one', 'MEMORY.md', '- [A](a.md)\n- [B](b.md)\n')
  const { copies } = m.strike(file)
  m.note('one', 'a.md', 'Never ring.\n')
  assert.deepEqual(m.list(), ['a.md'])
  fs.rmSync(file)
  m.putBack(file, copies)
  assert.equal(fs.readFileSync(file, 'utf8'), 'Always ring twice.\n')
  assert.equal(fs.readFileSync(index, 'utf8'), '- [B](b.md)\n- [A](a.md)\n')
  fs.writeFileSync(file, 'Always ring three times.\n')
  assert.deepEqual(m.list(), [])
})

test('a note put back takes its place in the line it shared, whatever else of it was struck, and no note is listed twice', () => {
  const [all, some] = ['- [A](a.md), [B](b.md), [C](c.md): the bells\n', '- [B](b.md), [C](c.md): the bells\n']
  const m = machine()
  const [a, b] = ['a.md', 'b.md', 'c.md'].map((name) => m.note('one', name, 'Always ring twice.\n'))
  const index = m.note('one', 'MEMORY.md', all)
  const listed = () => fs.readFileSync(index, 'utf8')
  const alone = m.strike(a).copies
  assert.equal(listed(), some)
  m.putBack(a, alone)
  assert.equal(listed(), all)

  const both = m.strike(a, b).copies
  assert.equal(listed(), '- [C](c.md): the bells\n')
  m.putBack(a, both)
  assert.equal(listed(), '- [A](a.md), [C](c.md): the bells\n')
  m.putBack(b, both)
  assert.equal(listed(), all)

  const again = m.strike(a).copies
  fs.writeFileSync(index, '- [B](b.md)\n- [C](c.md): rewritten\n')
  m.putBack(a, again)
  assert.equal(listed(), '- [B](b.md)\n- [C](c.md): rewritten\n- [A](a.md): the bells\n')
})

test('a note put back is listed again where the link escapes its name', () => {
  const m = machine()
  const [a, b] = ['a b.md', 'b c.md'].map((name) => m.note('one', name, 'Always ring twice.\n'))
  const whole = '- [A](a%20b.md), [B](b%20c.md): both\n- [D](d.md)\n'
  const index = m.note('one', 'MEMORY.md', whole)
  m.putBack(a, m.strike(a).copies)
  assert.equal(fs.readFileSync(index, 'utf8'), whole)
  const { copies } = m.strike(a, b)
  m.putBack(a, copies)
  assert.equal(fs.readFileSync(index, 'utf8'), '- [D](d.md)\n- [A](a%20b.md): both\n')
})

test('only a real file in a memory folder of a project is a note', () => {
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
  assert.equal(m.isNote(file), true)
  for (const bad of [index, outside, beside, link, `${m.memory('one')}/missing.md`, `${m.memory('one')}/../x.md`]) assert.equal(m.isNote(bad), false, bad)
})

test('a note that cannot be copied is not removed', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  fs.writeFileSync(`${m.lcw}/backup`, 'in the way')
  assert.throws(() => m.strike(file))
  assert.equal(fs.existsSync(file), true)
})

test('striking a note keeps the other notes of its index line, whether it is linked first or second', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  m.note('one', 'b.md', 'Never knock.\n')
  m.note('one', 'c.md', 'Never shout.\n')
  m.note('one', 'MEMORY.md', '- [A](a.md), [C](c.md): two builds\n- [B](b.md) and [A](a.md) - bells\n- [C](c.md), [A](a.md), [B](b.md)\n- [A](a.md), [gone](gone.md)\n')
  m.strike(file)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '- [C](c.md): two builds\n- [B](b.md) - bells\n- [C](c.md), [B](b.md)\n')
})

test('a line whose links cannot be cut apart is left whole and reported, and goes once all its notes are struck', async () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  const other = m.note('one', 'b.md', 'Never knock.\n')
  const index = '- [B](b.md) - see also [A](a.md)\n'
  m.note('one', 'MEMORY.md', index)
  const said = m.strike(file).said.join('\n')
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), index)
  assert.ok(said.includes('- [B](b.md) - see also [A](a.md)'), said)
  m.note('one', 'a.md', 'Always ring twice.\n')
  await new Promise((r) => setTimeout(r, 5)) // the folder of copies is named by the millisecond
  m.strike(file, other)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '')
})

test('a link written with %20, ./ or an anchor is the struck note too', () => {
  const m = machine()
  const file = m.note('one', 'my note.md', 'Always ring twice.\n')
  m.note('one', 'MEMORY.md', '- [A](my%20note.md)\n- [B](./my%20note.md#bells)\n- [C](my note.md#bells)\n- [kept](https://example.com/my%20note.md)\n')
  m.strike(file)
  assert.equal(fs.readFileSync(`${m.memory('one')}/MEMORY.md`, 'utf8'), '- [kept](https://example.com/my%20note.md)\n')
})

test('a symlinked index stays a link, is written where it points, and its copy is named', () => {
  const m = machine()
  const file = m.note('one', 'a.md', 'Always ring twice.\n')
  const real = `${tmp('dotfiles')}/index.md`
  fs.writeFileSync(real, '- [A](a.md)\n- other\n')
  fs.symlinkSync(real, `${m.memory('one')}/MEMORY.md`)
  const said = m.strike(file).said.join('\n')
  assert.equal(fs.lstatSync(`${m.memory('one')}/MEMORY.md`).isSymbolicLink(), true)
  assert.equal(fs.readFileSync(real, 'utf8'), '- other\n')
  const [dated] = fs.readdirSync(`${m.lcw}/backup`)
  assert.ok(said.includes(`${m.lcw}/backup/${dated}/one/MEMORY.md`), said)
  assert.equal(fs.readFileSync(`${m.lcw}/backup/${dated}/one/MEMORY.md`, 'utf8'), '- [A](a.md)\n- other\n')
})
