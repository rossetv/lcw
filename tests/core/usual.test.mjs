import test from 'node:test'
import assert from 'node:assert/strict'
import { cpuSeconds, judgeUsual, topMemory, usualLine } from '../../scripts/lib/usual.mjs'

const MIN = 60_000
const GB = 1024 ** 3
const NOON = Date.parse('2026-12-01T12:00:00Z')

/** A reading every five minutes; each spell is [hours, what one program holds]. Gives what stood out, and when. */
function play(...spells) {
  let keep = null
  let minute = 0
  let seconds = 100
  const seen = []
  let last
  for (const [hours, { bytes = 0.03 * GB, cores = 0.1, count = 1 }] of spells) {
    for (let i = 0; i < hours * 12; i++, minute += 5) {
      seconds += cores * 300
      const programs = Array.from({ length: count }, (_, n) => ({ pid: 50 + n, name: 'watcherd', bytes: n ? 0 : bytes, seconds: n ? 0 : seconds }))
      last = judgeUsual(programs, keep, NOON + minute * MIN)
      keep = last.keep
      for (const o of last.odd) if (!seen.some((s) => s.key === o.key)) seen.push({ ...o, minute })
    }
  }
  return { seen, last }
}

test('a program that grows far past its usual is odd within minutes, though nobody listed it', () => {
  const { seen } = play([10, {}], [1, { bytes: 1.6 * GB }])
  assert.deepEqual(seen.map((o) => [o.key, o.minute]), [['watcherd:memory', 610]])
  assert.match(seen[0].text, /watcherd process holds 1\.6 GB of memory, usually 0\.03 GB/)
})

test('a program that is always large is no trouble, nor one that is large for a moment', () => {
  assert.deepEqual(play([10, { bytes: 3 * GB }], [5, { bytes: 5 * GB }]).seen, [])
  assert.deepEqual(play([10, {}], [1 / 12, { bytes: 6 * GB }], [1, {}]).seen, [])
})

test('what is odd never becomes the usual, and is over once it is back', () => {
  const { last } = play([10, {}], [40, { bytes: 8 * GB }])
  assert.match(last.odd[0].text, /usually 0\.03 GB/)
  assert.equal(last.calm('watcherd:memory'), false)
  assert.equal(play([10, {}], [1, { bytes: 8 * GB }], [1, {}]).last.calm('watcherd:memory'), true)
})

test('a program already huge at the first reading is odd, with no usual to go by', () => {
  assert.match(play([1, { bytes: 22 * GB }]).seen[0].text, /holds 22 GB.*not watched it for long enough/)
})

test('a core kept busy for half an hour and a crowd of processes are odd too', () => {
  assert.deepEqual(play([10, {}], [1, { cores: 1 }]).seen.map((o) => [o.key, o.minute]), [['watcherd:cores', 630]])
  assert.deepEqual(play([10, { count: 5 }], [1, { count: 300 }]).seen.map((o) => o.key), ['watcherd:count'])
})

test('short-lived processes of one name, each large in its turn, are no lasting trouble', () => {
  let keep = play([10, {}]).last.keep
  for (let i = 1; i <= 12; i++) {
    const r = judgeUsual([{ pid: 900 + i, name: 'watcherd', bytes: 2 * GB, seconds: 3 }], keep, keep.at + 5 * MIN)
    keep = r.keep
    assert.deepEqual(r.odd, [])
  }
})

test('the hours a computer slept do not count as time a program stood out', () => {
  const huge = [{ pid: 5, name: 'shopd', bytes: 9 * GB, seconds: 3 }]
  const { keep } = judgeUsual(huge, null, NOON)
  assert.deepEqual(judgeUsual(huge, keep, NOON + 8 * 60 * MIN).odd, [])
})

test('what a program holds becomes its usual once its cause is known', () => {
  const huge = [{ pid: 5, name: 'vm', bytes: 9 * GB, seconds: 3 }]
  let r = null
  for (let h = 0; h < 4; h++) r = judgeUsual(huge, r?.keep, NOON + h * 60 * MIN, { explained: () => true })
  assert.equal(r.calm('vm:memory'), true)
})

test('the largest programs are shown beside their usual, with what lies in the temporary folder', () => {
  let keep = null
  for (let h = 0; h < 4; h++) keep = judgeUsual([{ pid: 5, name: 'shopd', bytes: 2 * GB, seconds: 9 }], keep, NOON + h * 60 * MIN, { temp: 100 + h * 50 }).keep
  assert.match(usualLine(keep), /shopd 2\.0 GB \(usually 2\.0 GB\)/)
  assert.match(usualLine(keep), /holds 250 things, and held 100 3h.* before/)
})

test('the system\'s own figures are read', () => {
  const memory = topMemory('PID    MEM\n353    22G+\n7      614M\n9*     416K-\n')
  assert.deepEqual([...memory], [[353, 22 * GB], [7, 614 * 1024 ** 2], [9, 416 * 1024]])
  assert.deepEqual(['1102:02.44', '2-01:00:10', '0:07.5'].map(cpuSeconds), [66122.44, 176410, 7.5])
})
