import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hookIn } from './hook-inproc.mjs'
import { tmp, run } from './helpers.mjs'

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/hook-words.mjs')

const said = (at, text) => JSON.stringify({ type: 'user', timestamp: at, origin: { kind: 'human' }, message: { role: 'user', content: text } })

/** A home where session s1 is bound to a run that `driver` drives, and a transcript holding these messages. */
function scene({ driver = 's1', status = 'running', messages = [said('2026-03-02T10:00:00Z', 'keep the old export')] } = {}) {
  const home = tmp('words')
  const dir = `${home}/run`
  fs.mkdirSync(dir)
  fs.mkdirSync(`${home}/sessions`)
  fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ id: 'r', status, driver }))
  fs.writeFileSync(`${home}/sessions/s1.json`, JSON.stringify({ runDir: dir }))
  const transcript = `${home}/s1.jsonl`
  fs.writeFileSync(transcript, `${messages.join('\n')}\n`)
  return { home, input: JSON.stringify({ session_id: 's1', transcript_path: transcript, source: 'compact' }) }
}
const told = async ({ home, input }, env) => {
  const r = await hookIn(HOOK, { home, cwd: home, input, env: { TZ: 'UTC', ...env } })
  assert.equal(r.code, 0, r.err)
  assert.equal(r.err, '')
  return r.out
}

test('after a compaction the driving session gets the person\'s latest messages back, under a line saying they outweigh summaries', async () => {
  const out = await told(scene())
  const [head, ...rest] = out.split('\n')
  assert.match(head, /person's own latest messages.*outweigh.*summary/)
  assert.match(rest.join('\n'), /2026-03-02T10:00: keep the old export/)
})

test('the newest words are kept and the whole stays well under what Claude Code cuts', async () => {
  const messages = Array.from({ length: 60 }, (_, i) => said(`2026-03-02T10:${String(i).padStart(2, '0')}:00Z`, `message ${i} ${'x'.repeat(500)}`))
  const out = await told(scene({ messages }))
  assert.match(out, /message 59 /)
  assert.doesNotMatch(out, /message 0 /)
  assert.ok(out.length < 10000, `${out.length} characters`)
})

test('after a compaction a session with no unfinished run gets them back too', async () => {
  const none = scene()
  fs.rmSync(`${none.home}/sessions/s1.json`)
  for (const s of [none, scene({ status: 'finished' })]) assert.match(await told(s), /keep the old export/)
})

test('another session\'s run or nothing said prints nothing', async () => {
  for (const [name, s] of [['not the driver', scene({ driver: 'other' })], ['nothing said', scene({ messages: [] })]]) {
    assert.equal(await told(s), '', name)
  }
})

test('after /clear the same Claude Code still drives its run under its new session id', async () => {
  const s = scene({ driver: 'before-clear' })
  const row = JSON.parse(fs.readFileSync(`${s.home}/sessions/s1.json`, 'utf8'))
  fs.writeFileSync(`${s.home}/sessions/before-clear.json`, JSON.stringify({ claudePid: 4242 }))
  fs.writeFileSync(`${s.home}/sessions/s1.json`, JSON.stringify({ ...row, claudePid: 4242 }))
  assert.match(await told(s, { CLAUDE_PID: '4242' }), /keep the old export/)
})

test('broken input prints nothing and exits 0', () => {
  const r = run(HOOK, [], { home: tmp('words'), cwd: tmp('words'), input: 'garbage' })
  assert.deepEqual([r.code, r.out, r.err], [0, '', ''])
})

test('a subagent\'s compaction is given none of the person\'s messages', async () => {
  const s = scene()
  assert.equal(await told({ ...s, input: JSON.stringify({ ...JSON.parse(s.input), agent_id: 'a1' }) }), '')
})
