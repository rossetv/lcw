import test from 'node:test'
import assert from 'node:assert/strict'
import { batteryOf, clearPlace, dockerSize, judgeMachine } from '../../scripts/lib/machine.mjs'

const MIN = 60_000
const GB = 1024 ** 3
const NOON = Date.parse('2026-12-01T12:00:00Z')
const fine = { load: 5, cores: 10, idle: 0.02, memory: 1, free: 200 * GB, battery: null }
/** Judges one reading a minute, `[minutes, figures]` after each other, and gives what was told and when. */
function play(...spells) {
  let keep
  let minute = 0
  const told = []
  for (const [minutes, figures] of spells) {
    for (let i = 0; i < minutes; i++, minute++) {
      const r = judgeMachine({ ...fine, ...figures }, keep, NOON + minute * MIN, true)
      keep = r.keep
      told.push(...r.trips.map((t) => `${minute} trip ${t.kind}`), ...r.calls.map((c) => `${minute} call ${c.kind}`))
    }
  }
  return told
}

test('a high load wakes the Whip after ten minutes and calls the person after half an hour, once each', () => {
  assert.deepEqual(play([9, { load: 40 }], [5, {}]), [])
  assert.deepEqual(play([60, { load: 40 }]), ['10 trip load', '30 call load-stays'])
})

test('a high load on half idle cores is no trouble, told by the time the cores spent since the last look', () => {
  assert.deepEqual(play([60, { load: 90, idle: 0.4 }]), [])
  const at = (minute, idle, was) => judgeMachine({ ...fine, idle: undefined, load: 90, cpu: { idle: 1000 + idle, spent: 5000 + minute * 600 } }, was, NOON + minute * MIN, true)
  assert.equal(at(1, 0, undefined).idle, null, 'the first look cannot tell')
  assert.deepEqual(Object.keys(at(1, 0, undefined).keep.since), [], 'and does not take the cores for busy')
  assert.equal(at(2, 300, at(1, 0, undefined).keep).idle, 0.5)
  assert.equal(at(2, 6, at(1, 0, undefined).keep).idle, 0.01)
})

test('a figure that hovers at its line is told once, and again only after ten clear minutes', () => {
  assert.deepEqual(play([12, { load: 40 }], [5, {}], [12, { load: 40 }]), ['10 trip load'])
  assert.deepEqual(play([12, { load: 40 }], [12, {}], [12, { load: 40 }]), ['10 trip load', '34 trip load'])
})

test('memory about to run out and a disk nearly full call the person at once', () => {
  assert.deepEqual(play([1, { memory: 4, free: 3 * GB }]), ['0 trip disk', '0 call memory-critical', '0 call disk-critical'])
  assert.deepEqual(play([4, { memory: 2, free: 15 * GB }]), ['0 trip disk', '2 trip memory'])
})

test('a low battery calls only while runs are at work', () => {
  const low = { ...fine, battery: 12 }
  assert.deepEqual(judgeMachine(low, null, NOON, true).calls.map((c) => c.kind), ['battery'])
  assert.deepEqual(judgeMachine(low, null, NOON, false).calls, [])
})

test('the system\'s own words are read', () => {
  assert.equal(batteryOf("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t17%; discharging; 1:02 remaining"), 17)
  assert.equal(batteryOf("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t17%; charging"), null)
  assert.equal(dockerSize('Images 5.299GB\nContainers 7.606MB\nLocal Volumes 0B\nBuild Cache 13.7GB\n'), 13.7e9)
})

test('nothing clears a place that has no command of its own', () => {
  assert.throws(() => clearPlace('transcripts'), /Claude Code clears those/)
  assert.throws(() => clearPlace('../../etc'), /No such place/)
})
