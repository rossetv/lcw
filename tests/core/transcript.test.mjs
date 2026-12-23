import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp } from './helpers.mjs'
import { added, bare, eachLine, personSaid, waits } from '../../scripts/lib/transcript.mjs'

test('only whole lines added since the last look are read, and a half-written one is left for the next', () => {
  const file = `${tmp('log')}/a.jsonl`
  fs.writeFileSync(file, 'one\ntwo\n')
  const first = added(file, 0)
  assert.deepEqual(first.lines, ['one', 'two'])
  fs.appendFileSync(file, 'three\nfou')
  const second = added(file, first.next)
  assert.deepEqual(second.lines, ['three'])
  fs.appendFileSync(file, 'r\n')
  assert.deepEqual(added(file, second.next).lines, ['four'])
  assert.deepEqual(added(`${file}.gone`, 7), { lines: [], next: 7 })
})

test('after a long pause only the end of a large file is read, from a whole line on', () => {
  const file = `${tmp('log')}/a.jsonl`
  fs.writeFileSync(file, 'first line\nsecond line\nthird line\n')
  assert.deepEqual(added(file, 0, 15).lines, ['third line'])
})

test('a transcript of many megabytes is given line by line and whole, and one that cannot be read is no empty one', () => {
  const file = `${tmp('log')}/a.jsonl`
  const lines = Array.from({ length: 9 }, (_, i) => `${i}é${'x'.repeat(1024 * 1024)}`)
  fs.writeFileSync(file, `${lines.join('\n')}\n`)
  const got = []
  assert.equal(eachLine(file, (l) => got.push(l)), true)
  assert.ok(got.length === 9 && got.every((l, i) => l === lines[i]))
  assert.equal(eachLine(`${file}.gone`, () => {}), false)
})

test('the person\'s words are told from what LCW, another session or a command put in the conversation', () => {
  const user = (content, kind, more) => ({ type: 'user', message: { content }, origin: { kind }, ...more })
  const said = [
    user('no more than two browsers', 'bridge'),
    { type: 'attachment', attachment: { type: 'queued_command', prompt: 'and keep it quiet', origin: { kind: 'human' } } },
    user([{ type: 'text', text: '<system-reminder>be brief</system-reminder>ship it' }], 'human'),
    user('x', undefined, { origin: undefined, toolUseResult: { answers: { 'Which one?': 'The blue one' } } }),
    user('The lcw plugin sent a message:\nLCW: the person answered ask 1 of the run x, "Go?", by pressing', 'plugin'),
    user('Go (b)', 'plugin', { origin: { kind: 'plugin', name: 'lcw', asUser: true } }),
  ].flatMap(personSaid)
  assert.deepEqual(said, ['no more than two browsers', 'and keep it quiet', 'ship it', '(asked "Which one?") The blue one', 'LCW: the person answered ask 1 of the run x, "Go?", by pressing', 'Go (b)'])
  const others = [
    user('Tidy up', 'plugin', { origin: { kind: 'plugin', name: 'other', asUser: true } }),
    user('The lcw plugin sent a message:\nLCW: an agent has stalled', 'plugin'),
    user('Another Claude session sent a message: our user wants it faster', 'peer'),
    user('<command-name>/effort</command-name>', 'human'),
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } },
  ].flatMap(personSaid)
  assert.deepEqual(others, [])
})

for (const [command, waiting] of [
  ['timeout 170 bash -c \'until [ -e out/done ]; do sleep 3; done\'; cat out/log', true],
  ['D=/x; bash -c "until grep -q \\"^DONE\\" $D/t.log; do sleep 5; done"', true],
  ['sleep 25 && tail -3 test.log', true],
  ['while ! nc -z localhost 80; do sleep 1; done', true],
  ['git commit -m "fix: sleep 5 until the lock is free; do it once"', false],
  ['cat > brief.md <<\'EOF\'\nuntil it passes; do sleep 5\nEOF\ngo test ./...', false],
  ['go test ./internal/sleep', false],
]) {
  test(`${waiting ? 'waiting' : 'work'}: ${command.split('\n')[0].slice(0, 60)}`, () => assert.equal(waits(bare(command)), waiting))
}
