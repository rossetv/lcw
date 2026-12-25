import test from 'node:test'
import assert from 'node:assert/strict'
import { buildView, renderCard } from '../../lib/card.mjs'
import { toPlain } from '../../lib/paint.mjs'

const NOW = Date.parse('2026-01-15T12:00:00Z')
const wave = (n, more) => ({ n, fixes: 1, status: 'running', stage: 'Ship', step: 'merging', stageSince: NOW - 60000, round: 1, tasks: [], requirements: [], ...more })
const view = (waves, prs = 'end') => buildView({ state: { id: 'r', name: 'tidy', shape: 'sweep', stage: 'Ship', status: 'running', sweep: { prs, round: 1, fixed: 0, parked: 0, dropped: 0, waves } }, now: NOW })
const drawn = (v, width) => toPlain(renderCard(v, { width }))
const times = (text, words) => text.split(words).length - 1

test('a wave landing with no final checks says so on its lane, also where the card is narrow', () => {
  for (const width of [126, 90, 60]) {
    const text = drawn(view([wave(1, { unchecked: 'none' })]), width)
    assert.match(text, /no final checks/, `at ${width}`)
    assert.doesNotMatch(drawn(view([wave(1)]), width), /no final checks/, `at ${width}`)
  }
})

test('waves that wait together share a lane only when both have their checks or neither has', () => {
  const lanes = (a, b) => view([wave(1, a), wave(2, b)]).sweep.lanes.filter((l) => l.waves).length
  assert.equal(lanes({ unchecked: 'none' }, {}), 0)
  assert.equal(lanes({}, {}), 1)
  const both = view([wave(1, { unchecked: 'none' }), wave(2, { unchecked: 'unfinished' })])
  assert.equal(both.sweep.lanes.filter((l) => l.waves).length, 1)
  assert.equal(times(drawn(both, 126), 'no final checks'), 1)
})

test('once landed, the waves with no final checks are counted in the sweep\'s totals', () => {
  const landed = (n, more) => wave(n, { status: 'shipped', ...more })
  const v = view([landed(1, { unchecked: 'none' }), landed(2, { unchecked: 'unfinished' }), landed(3), wave(4, { stage: 'Build', step: null })])
  assert.match(drawn(v, 160), /2 with no final checks/)
  assert.doesNotMatch(drawn(view([landed(1), wave(2)]), 160), /with no final checks/)
})

test('a closures item of a wave in Ship is not counted among the fixes about to ship', () => {
  const requirements = [{ id: 'F1', status: 'pass' }, { id: 'C1', status: 'pass' }]
  assert.equal(view([wave(1, { requirements })]).sweep.fixed, 1)
})

test('a wave held for its merge keeps its words on its lane and is not counted as landed', () => {
  const v = view([wave(1, { status: 'shipped', pr: 7, unchecked: 'none' })], 'merged')
  assert.match(drawn(v, 126), /no final checks/)
  assert.equal(v.sweep.unchecked, 0)
})

test('a finished sweep still counts the waves with no final checks, and on a short row they give way last', () => {
  const done = (waves, parked = 0, dropped = 0) => buildView({ state: { id: 'r', name: 'tidy', shape: 'sweep', stage: 'Ship', status: 'finished', sweep: { prs: 'end', round: 1, fixed: 4, parked, dropped, waves } }, now: NOW })
  const landed = (n, more) => wave(n, { status: 'shipped', ...more })
  const two = [landed(1, { unchecked: 'none' }), landed(2, { unchecked: 'unfinished' })]
  assert.match(drawn(done(two, 1, 3), 126), /4 fixed · 1 parked for you, in parked\.md · 3 dropped · 2 with no final checks/)
  assert.match(drawn(done(two, 1, 3), 72), /4 fixed .*… · 2 with no final checks/)
  assert.doesNotMatch(drawn(done([landed(1)], 1, 3), 126), /final checks/)
})
