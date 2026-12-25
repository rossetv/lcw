import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { contextFile } from '../../lib/key.mjs'
import { keepSize } from '../../scripts/lib/context.mjs'
import { LIMIT_HOOK, tmp } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'

const NOW = Date.parse('2026-11-19T12:00:00Z')
const answer = (tokens, more = {}) => JSON.stringify({ type: 'assistant', isSidechain: false, ...more,
  message: { usage: { input_tokens: 2, cache_creation_input_tokens: 8, cache_read_input_tokens: tokens - 10, output_tokens: 700 } } })

/** A home of its own with a transcript of these lines, and what keepSize leaves in the record of session s1. */
function keep(lines, { stored, input = {}, at = NOW } = {}) {
  const home = tmp('context')
  const transcript = `${home}/s1.jsonl`
  if (lines) fs.writeFileSync(transcript, lines.map((l) => l + '\n').join(''))
  const file = contextFile(home, 's1')
  if (stored) {
    fs.mkdirSync(`${home}/cache`, { recursive: true })
    fs.writeFileSync(file, JSON.stringify(stored))
  }
  const was = process.env.LCW_HOME
  process.env.LCW_HOME = home
  try {
    keepSize({ session_id: 's1', transcript_path: transcript, ...input }, ['s1'], at)
  } finally {
    if (was === undefined) delete process.env.LCW_HOME
    else process.env.LCW_HOME = was
  }
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}

test('with no record the size is what the last answer in the transcript held', () => {
  assert.deepEqual(keep([answer(90_000), answer(240_000), '{"type":"user"}']), { tokens: 240_000, at: NOW })
})

test('only the end of a long transcript is needed', () => {
  const filler = JSON.stringify({ type: 'user', text: 'x'.repeat(100_000) })
  assert.equal(keep([answer(90_000), filler, filler, filler, answer(240_000), filler]).tokens, 240_000)
})

test('a fresh record with a window is kept; a stale one and one with no window are read again', () => {
  const stored = { tokens: 5000, window: 1_000_000, at: NOW - 9 * 60000 }
  assert.deepEqual(keep([answer(240_000)], { stored }), stored)
  assert.deepEqual(keep([answer(240_000)], { stored: { ...stored, at: NOW - 11 * 60000 } }), { tokens: 240_000, at: NOW })
  assert.deepEqual(keep([answer(240_000)], { stored: { tokens: 5000, at: NOW - 60000 } }), { tokens: 240_000, at: NOW })
})

test("a side chain's answer is not the conversation's size", () => {
  assert.equal(keep([answer(240_000), answer(30_000, { isSidechain: true })]).tokens, 240_000)
})

test("an agent's hook writes nothing", () => {
  assert.equal(keep([answer(240_000)], { input: { agent_id: 'a1' } }), null)
})

test('a missing or broken transcript, or one compacted since its last answer, writes nothing', () => {
  assert.equal(keep(null), null)
  assert.equal(keep(['{not json', 'null', '{"type":"assistant"}']), null)
  assert.equal(keep([answer(400_000), '{"type":"system","subtype":"compact_boundary","isSidechain":false}']), null)
})

test('a session with no status line of LCW is told its size at the prompt that reads it', async () => {
  const home = tmp('context-hook')
  const transcript = `${home}/s1.jsonl`
  fs.writeFileSync(transcript, answer(240_000) + '\n')
  const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', transcript_path: transcript, cwd: home, prompt: 'carry on' })
  const { out } = await hookIn(LIMIT_HOOK, { home, cwd: home, session: 's1', input })
  assert.match(out, /about 240,000 tokens/)
})
