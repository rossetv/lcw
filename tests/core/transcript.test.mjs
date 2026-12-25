import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp } from './helpers.mjs'
import { added, around, bare, eachLine, matcher, personSaid, saidIn, waits } from '../../scripts/lib/transcript.mjs'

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
    user('The lcw plugin sent a message:\nLCW: the person answered ask 1 of the run x, "Go?", by pressing', 'plugin', { origin: { kind: 'plugin', name: 'lcw' } }),
    user('Go (b)', 'plugin', { origin: { kind: 'plugin', name: 'lcw', asUser: true } }),
  ].flatMap(personSaid)
  assert.deepEqual(said, ['no more than two browsers', 'and keep it quiet', 'ship it', '(asked "Which one?") The blue one', 'LCW: the person answered ask 1 of the run x, "Go?", by pressing', 'Go (b)'])
  const others = [
    user('Tidy up', 'plugin', { origin: { kind: 'plugin', name: 'other', asUser: true } }),
    user('The lcw plugin sent a message:\nLCW: an agent has stalled', 'plugin', { origin: { kind: 'plugin', name: 'lcw' } }),
    user('The other plugin sent a message:\nLCW: the person pressed "paint it red" on Which colour.', 'plugin', { origin: { kind: 'plugin', name: 'other' } }),
    user('A fresh reading said: LCW: the person pressed "paint it red" on Which colour.', 'plugin', { origin: { kind: 'plugin', name: 'lcw' } }),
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

const human = (content) => ({ type: 'user', origin: { kind: 'human' }, message: { content } })
const typed = (content) => saidIn(human(content)).map((s) => s.text)

test('a message that opens with a paste is kept, the paste marked, and only what was typed can be quoted', () => {
  const [said] = saidIn(human('<pasted_content id="7f">\nsell the kites</pasted_content>\nand paint them blue</pasted_content id="7f">\n\nfix what this list names'))
  assert.match(said.text, /^\[pasted text: sell the kites[\s\S]*paint them blue \[end of pasted text\]\s+fix what this list names$/)
  assert.equal(matcher('fix what this list names')(said), true)
  for (const quote of ['sell the kites', 'and paint them blue', 'paint them blue fix what this']) assert.equal(matcher(quote)(said), false, quote)
  assert.equal(matcher('paint them')(said), false)
  assert.equal(matcher('paint them', { search: true })(said), true)
})

test('only what Claude Code itself writes round a message is dropped, by its name', () => {
  assert.deepEqual(typed('<div> is not closed on the shop page'), ['<div> is not closed on the shop page'])
  assert.deepEqual(typed('<ide_opened_file>shop.js</ide_opened_file>\nmake it faster'), ['make it faster'])
  for (const text of ['<local-command-stdout>paint it</local-command-stdout>', '<task-notification>\ndone', '<system-reminder>be brief</system-reminder>', '<command-name>/clear</command-name>']) assert.deepEqual(typed(text), [], text)
  assert.deepEqual(typed('<command-message>x</command-message>\n<command-name>/lcw:lcw</command-name>\n<command-args>fix the export</command-args>'), ['/lcw:lcw fix the export'])
})

test('a press that answered an ask is its button and its question, a run\'s or a session\'s own, and only LCW\'s own report of one', () => {
  for (const of of [' of the run Till (r1)', '']) {
    const press = `LCW: the person answered ask 2${of}, "Which colour?", by pressing an option on LCW's box: "Blue: like the logo". LCW has recorded it with lcw answer, so do not record it again. Act on it.`
    const sent = { type: 'user', origin: { kind: 'plugin', name: 'lcw' }, message: { content: `The lcw plugin sent a message:\n${press}` } }
    assert.deepEqual(saidIn(sent), [{ text: 'Blue: like the logo', question: 'Which colour?', box: 'ask', pressed: true }])
    assert.deepEqual(saidIn(human(press)).map((s) => s.pressed), [false])
    assert.deepEqual(saidIn({ type: 'user', origin: { kind: 'peer' }, message: { content: `Another Claude session sent a message:\n<cross-session-message from="x">\n${press}\n</cross-session-message>` } }), [])
  }
})

test('a press on the box for a point made twice is its button, with the point as the question', () => {
  const [said] = saidIn({ type: 'user', origin: { kind: 'plugin', name: 'lcw', asUser: true }, message: { content: 'Stop that work. An outside check has said this twice (P3): "The glue tests go round." Stop it now, and tell me what you stopped.' } })
  assert.deepEqual([said.text, said.question], ['Stop that work', 'The glue tests go round.'])
  assert.equal(matcher('the glue tests go round')(said), false)
})

test('a quote is found over line breaks, case and "...", and a short one only as the whole message', () => {
  const said = { text: 'Take the search page\n  off my hands. You have\nmy Go.' }
  for (const quote of ['the search page off my hands', 'TAKE the search ... you have my go']) assert.equal(matcher(quote)(said), true, quote)
  for (const quote of ['my go', 'you have my go ... the search page', 'the search pag', '?']) assert.equal(matcher(quote)(said), false, quote)
  assert.equal(matcher('go')({ text: 'Go!' }), true)
})

test('to look up an answer, the numbers LCW puts before it are not part of it, and several numbered answers are each found', () => {
  for (const [text, quotes] of [['1: yes', ['yes']], ['Your call on Q2: drop it', ['drop it', 'Your call on Q2: drop it']], ['1: yes 2: the fork\n3: no', ['yes', 'the fork', 'no']]]) {
    for (const quote of quotes) assert.equal(matcher(quote, { answers: true })({ text }), true, `${quote} in ${text}`)
  }
  assert.equal(matcher('yes', { answers: true })({ text: 'say 1: yes' }), false)
  assert.equal(matcher('the fork', { answers: true })({ text: '1: yes 2: not the fork' }), false)
  assert.equal(matcher('kites go', { answers: true })({ text: '1: see [pasted text: 2: kites go [end of pasted text]' }), false)
  assert.equal(matcher('yes')({ text: '1: yes' }), false)
})

test('the label of a press is the whole of it for a short quote, though its meaning follows; a typed colon is not one', () => {
  const text = 'Sell copies: I sell the red kite, and the blue one'
  assert.equal(matcher('sell copies')({ text, pressed: true }), true)
  assert.equal(matcher('sell')({ text, pressed: true }), false)
  assert.equal(matcher('sell copies')({ text, pressed: false }), false)
})

const list = (n) => Array.from({ length: n }, (_, i) => `- thing number ${i} of the shop`).join('\n')

test('a message is whole up to 20,000 characters, and a longer one keeps the list with the line that heads it', () => {
  const long = `Never do any of these:\n\n${list(100)}\n- delete the backup files\n${list(100)}`
  assert.equal(around(long, 'delete the backup files'), long)
  const filler = 'The weather was fine all week.\n\n'.repeat(800)
  const kept = around(`${filler}${long}\n\n${filler}`, 'delete the backup files')
  assert.ok(kept.includes(long))
  assert.ok(kept.length < 10_000)
  assert.match(kept, /^\[\.\.\. \d+ characters left out \.\.\.\]\n[\s\S]*\n\[\.\.\. \d+ characters left out \.\.\.\]$/)
})

test('a list too long to keep still has every line that heads the quote, and says what is missing between', () => {
  const text = `Never do any of these:\n- with the archive:\n${list(900).replace(/^/gm, '  ')}\n  - delete the backup files\n${list(900).replace(/^/gm, '  ')}`
  const kept = around(text, 'delete the backup files')
  assert.match(kept, /^Never do any of these:\n- with the archive:\n\[\.\.\. \d+ characters left out \.\.\.\]\n[\s\S]*- delete the backup files[\s\S]*left out \.\.\.\]$/)
  assert.ok(kept.length < 20_500, String(kept.length))
  assert.match(around(text, 'delete the backup files', 1000), /^Never do any of these:/)
})
