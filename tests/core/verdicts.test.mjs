import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tmp } from './helpers.mjs'
import { reviewerOf, saidSince } from '../../scripts/lib/verdicts.mjs'

const config = tmp('verdicts')
process.env.CLAUDE_CONFIG_DIR = config

const AT = Date.parse('2026-03-02T12:00:00Z')

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
  return file
}

function agent(session, id, type, { wrote, depth = 1 } = {}) {
  const dir = `${config}/projects/p/${session}/subagents`
  write(`${dir}/agent-${id}.meta.json`, JSON.stringify({ agentType: type, spawnDepth: depth }))
  if (wrote !== undefined) fs.utimesSync(write(`${dir}/agent-${id}.jsonl`, '{}\n'), wrote / 1000, wrote / 1000)
}

agent('now', 'req1', 'lcw:requirements-reviewer', { wrote: AT + 1000 })
agent('now', 'code1', 'lcw:code-reviewer', { depth: 2 })
agent('now', 'work1', 'lcw:worker')
agent('now', 'old1', 'lcw:code-reviewer', { wrote: AT - 1000 })
agent('before', 'early1', 'lcw:requirements-reviewer')
write(`${config}/projects/p/now/subagents/agent-torn.meta.json`, '{"agentType":')

const state = { driver: 'now', drivers: ['before'] }
const review = { sessionId: 'now', since: AT }

test('a reviewer of this session, of an earlier driver and one an orchestrator launched are accepted', () => {
  for (const [id, type] of [['req1', 'lcw:requirements-reviewer'], ['agent-early1', 'lcw:requirements-reviewer'], ['code1', 'lcw:code-reviewer']]) {
    assert.deepEqual(reviewerOf(state, id, review), { ok: true, type })
  }
})

test('an agent that is no reviewer is refused by its kind, also where earlier drivers cannot be told', () => {
  for (const run of [state, { driver: 'now' }]) {
    const got = reviewerOf(run, 'work1', review)
    assert.equal(got.ok, false)
    assert.match(got.why, /lcw:worker/)
  }
})

test('a reviewer that last wrote before the review began is refused', () => {
  assert.equal(reviewerOf(state, 'old1', review).ok, false)
  assert.equal(reviewerOf(state, 'old1', { sessionId: 'now' }).ok, true)
})

test('an unknown id is refused while records of agents can be read', () => {
  assert.equal(reviewerOf(state, 'nobody', review).ok, false)
  assert.equal(reviewerOf(state, 'torn', review).ok, false)
})

test('an unknown id is taken unchecked with no record to read, or in a run that does not say who drove it', () => {
  assert.deepEqual(reviewerOf({ driver: 'gone', drivers: [] }, 'nobody', { sessionId: 'gone' }), { ok: true, unchecked: true })
  assert.deepEqual(reviewerOf({ driver: 'now' }, 'nobody', review), { ok: true, unchecked: true })
})

test('a path in place of an id is refused', () => {
  // with such a folder there, this leads from the session's records to a reviewer's elsewhere
  fs.mkdirSync(`${config}/projects/p/now/subagents/agent-x`)
  const got = reviewerOf({ driver: 'now' }, 'x/../../../before/subagents/agent-early1', review)
  assert.equal(got.ok, false)
})

const row = (at, origin, content) => JSON.stringify({ type: 'user', timestamp: new Date(at).toISOString(), origin, message: { content } })
const typed = (at, text) => row(at, { kind: 'human' }, text)
const press = (at, label) => row(at, { kind: 'plugin', name: 'lcw' }, `LCW: the person pressed "${label}" on the box for the run.`)

write(`${config}/projects/p/talk.jsonl`, [
  typed(AT - 5000, 'go ahead and build it'),
  typed(AT + 1000, 'please drop the export button'),
  typed(AT + 2000, 'drop it'),
  press(AT + 3000, 'Leave out'),
  typed(AT + 4000, '<pasted_content id="1">remove the sync feature</pasted_content id="1">'),
].join('\n') + '\n')

const talk = { driver: 'talk', drivers: [] }
const said = (quote, since = AT) => saidSince(talk, quote, since, 'talk')

test('three typed words are found, two are not and the answer says why', () => {
  assert.equal(said('drop the export').said.at, AT + 1000)
  const two = said('drop it')
  assert.equal(two.ok, false)
  assert.match(two.why, /three words/)
})

test('a short press on the box of LCW is found', () => {
  assert.equal(said('leave out').said.at, AT + 3000)
})

test('words from before the review and pasted words count for nothing', () => {
  assert.equal(said('go ahead and build').ok, false)
  assert.equal(said('go ahead and build', 0).ok, true)
  assert.equal(said('remove the sync feature').ok, false)
})

test('the words of an earlier driver are found, the newest of them', () => {
  write(`${config}/projects/p/first.jsonl`, `${typed(AT + 9000, 'yes drop the export now')}\n`)
  const got = saidSince({ driver: 'talk', drivers: ['first'] }, 'drop the export', AT, 'talk')
  assert.equal(got.said.at, AT + 9000)
})
