import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { hookIn } from './hook-inproc.mjs'
import { tmp, makeRepo, GATE_HOOK } from './helpers.mjs'

process.env.LCW_AUTH_STATUS_JSON = 'fail' // no test runs the real `claude auth status`

const home = tmp('home')
const repo = makeRepo()
const launch = (tool_input) => hookIn(GATE_HOOK, { home, cwd: repo, input: JSON.stringify({ session_id: 'x', cwd: repo, tool_input }) })
const note = async (tool_input) => {
  const r = await launch(tool_input)
  assert.equal(r.code, 0, 'a note never refuses a launch')
  return r.out ? JSON.parse(r.out).hookSpecificOutput.additionalContext : ''
}
const worker = (more) => ({ subagent_type: 'lcw:worker', prompt: 'Build T1.', ...more })

test('a launch on the defaults, or outside LCW, says nothing', async () => {
  assert.equal(await note(worker({})), '')
  assert.equal(await note(worker({ model: 'sonnet', effort: 'medium' })), '')
  assert.equal(await note({ subagent_type: 'lcw:reviewer', model: 'opus', effort: 'high', prompt: 'Review.' }), '')
  assert.equal(await note({ subagent_type: 'general-purpose', model: 'opus', prompt: 'Design it.' }), '')
  assert.equal(await note(undefined), '')
})

test('a worker on Opus is asked what is still open, unless its brief says', async () => {
  assert.match(await note(worker({ model: 'opus', effort: 'medium' })), /What is still open/)
  assert.match(await note(worker({ model: 'opus', effort: 'medium', prompt: 'Why Opus:\n' })), /What is still open/)
  assert.equal(await note(worker({ model: 'claude-opus-5-5', effort: 'medium', prompt: 'Build T1.\nWhy Opus: nobody has found the cause' })), '')
})

test('a worker on Fable is told Fable never implements, whatever its brief says', async () => {
  assert.match(await note(worker({ model: 'fable', effort: 'high', prompt: 'Why Opus: x' })), /Fable never implements/)
})

test('a model named with no effort is told the effort the agent will get', async () => {
  assert.match(await note({ subagent_type: 'lcw:probe', model: 'opus', prompt: 'Hunt.' }), /no effort, so the agent gets medium/)
})

test('at the mark the launch is refused and no note is added', async () => {
  fs.writeFileSync(`${home}/usage.json`, JSON.stringify({ at: 1, sevenDay: { percentUsed: 80, resetsAt: new Date(Date.now() + 86400000).toISOString() } }))
  const r = await launch(worker({ model: 'opus' }))
  fs.rmSync(`${home}/usage.json`)
  assert.equal(r.code, 2)
  assert.equal(r.out, '')
})
