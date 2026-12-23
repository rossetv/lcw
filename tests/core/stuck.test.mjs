import test from 'node:test'
import assert from 'node:assert/strict'
import { runningFor } from '../../lib/stuck.mjs'

const T0 = Date.parse('2026-01-05T08:00:00Z')
const H = 3600e3
const at = (h) => new Date(T0 + h * H).toISOString()
const line = (h, text) => `- ${at(h)} ${text}\n`

test('the running time leaves out the time paused, past and present, and stops when the run finishes', () => {
  const ledger = line(0, 'run started: Made-up work') + line(1, 'paused (human)') + line(2, 'paused (mark)') + line(3, 'resumed') + line(4, 'asked nothing')
  assert.equal(runningFor({ createdAt: T0 }, ledger, T0 + 10 * H), 8 * H)
  const still = ledger + line(6, 'paused (human)')
  assert.equal(runningFor({ createdAt: T0, status: 'paused', pausedAt: at(6) }, still, T0 + 10 * H), 4 * H)
  assert.equal(runningFor({ createdAt: T0, status: 'finished', finishedAt: T0 + 5 * H }, ledger, T0 + 90 * H), 3 * H)
})
