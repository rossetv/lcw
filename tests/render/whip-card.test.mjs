import test from 'node:test'
import assert from 'node:assert/strict'
import { len } from '../../lib/format.mjs'
import { bannerFor, bannerRows } from '../../lib/banner.mjs'
import { phoneText, resetDue, whipRows } from '../../lib/whip.mjs'

const NOW = Date.parse('2026-12-01T12:00:00Z')
const MIN = 60_000
const sessions = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `Session number ${i} with quite a long name for one`, stage: 'Review', tone: ['ok', 'watch', 'bad'][i % 3], says: 'agents waiting 64% of the time, and more words than there is room for' }))
const text = (rows) => rows.map((r) => r.map((s) => s.t).join(''))

test('every row of the card is as wide as the band, whatever it says', () => {
  for (const cols of [44, 80, 126]) {
    const rows = text(whipRows({ at: NOW - 2 * MIN, sessions: sessions(4), machine: 'the machine is strained: load 31 on 14 cores' }, {}, cols, NOW))
    assert.deepEqual([...new Set(rows.map(len))], [cols])
  }
})

test('with more sessions than there is room for, the card keeps to its rows and says how many are left out', () => {
  const rows = text(whipRows({ at: NOW, sessions: sessions(12) }, {}, 100, NOW, 9))
  assert.equal(rows.length <= 9, true)
  assert.match(rows.join('\n'), /and 8 more/)
})

test('the foot tells the day\'s nudges and how many wakes were for something', () => {
  const whip = { nudges: [{ at: NOW - MIN, outcome: 'worked' }, { at: NOW - MIN }, { at: NOW - 30 * 60 * MIN }], wakes: [{ at: NOW - MIN, useful: true }, { at: NOW - MIN }] }
  assert.match(text(whipRows({ at: NOW - 2 * MIN, sessions: [] }, whip, 100, NOW)).join('\n'), /looked 2m ago · today 2 nudges, 1 worked · woke 2 times, 1 for something/)
})

test('a call stands before every other box, with two ways to answer it', () => {
  const box = bannerFor({ now: NOW, calls: [{ n: 4, name: 'Shop importer', text: 'It is publishing a customer list.' }, { n: 5, text: 'x' }], usage: { atMark: true, usedPercent: 80, markPercent: 75 } })
  assert.equal(box.kind, 'whip')
  assert.deepEqual(box.options.map(([id]) => id), ['got', 'leave'])
  assert.match(text(bannerRows(box, 100)).join('\n'), /The Whip calls you about "Shop importer"[\s\S]*It is publishing a customer list\.[\s\S]*1 more after this one/)
})

test('the phone gets one short line, and the words kept for it where there are any', () => {
  assert.equal(phoneText({ name: 'Shop', text: 'Work waits on your answer: "Is 12 Elm Street right?"', phone: 'Work waits on your answer.' }), 'Shop: Work waits on your answer.')
  assert.equal(len(phoneText({ text: 'word '.repeat(90) })) <= 190, true)
})

test('its context is reset when it is large, or cold and middling, never while the person talks to it nor right after a reset', () => {
  const due = (over) => resetDue({ tokens: 90_000, warm: true, floor: 40_000, repliedAt: NOW - 60 * MIN, now: NOW, ...over })
  assert.equal(due(), true)
  assert.equal(due({ tokens: 75_000 }), false)
  assert.equal(due({ tokens: 75_000, warm: false }), true)
  assert.equal(due({ repliedAt: NOW - 5 * MIN }), false)
  assert.equal(due({ floor: 70_000 }), false)
  assert.equal(due({ tokens: undefined }), false)
})
