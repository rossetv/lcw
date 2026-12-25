import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { hookIn } from './hook-inproc.mjs'
import { tmp, makeRepo, begin, GATE_HOOK } from './helpers.mjs'
import { foreignLaunch } from '../../scripts/lib/launch-note.mjs'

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
  assert.equal(await note({ subagent_type: 'lcw:requirements-reviewer', model: 'opus', effort: 'high', prompt: 'Review.' }), '')
  assert.equal(await note({ subagent_type: 'general-purpose', model: 'opus', prompt: 'Design it.' }), '')
  assert.equal(await note(undefined), '')
})

test('a worker on Opus is asked what is still open, unless its brief says', async () => {
  assert.match(await note(worker({ model: 'opus', effort: 'medium' })), /What is still open/)
  assert.match(await note(worker({ model: 'opus', effort: 'medium', prompt: 'Why Opus:\n' })), /What is still open/)
  assert.equal(await note(worker({ model: 'claude-opus-5-5', effort: 'medium', prompt: 'Build T1.\nWhy Opus: nobody has found the cause' })), '')
})

test('the worker for screens owes the same reason for Opus, and the one for pictures, on Opus by its own file, owes none', async () => {
  assert.match(await note(worker({ subagent_type: 'lcw:ui-worker', model: 'opus', effort: 'medium' })), /What is still open/)
  assert.equal(await note(worker({ subagent_type: 'lcw:ui-worker' })), '')
  assert.equal(await note(worker({ subagent_type: 'lcw:visuals-worker' })), '')
  assert.equal(await note(worker({ subagent_type: 'lcw:visuals-worker', model: 'opus', effort: 'medium' })), '')
})

test('a worker of any kind on Fable is told Fable never implements, whatever its brief says', async () => {
  for (const [type, instead] of [['worker', 'Sonnet'], ['ui-worker', 'Sonnet'], ['visuals-worker', 'Opus']]) {
    assert.match(await note(worker({ subagent_type: `lcw:${type}`, model: 'fable', effort: 'high', prompt: 'Why Opus: x' })), new RegExp(`Fable never implements.*launch the task on ${instead}, medium`), type)
  }
})

test('a launch that asks for a cloud agent is told to drop that unless the person asked, and that it may run on this machine, whatever kind of agent it is', async () => {
  assert.match(await note({ subagent_type: 'general-purpose', isolation: 'remote', prompt: 'Hunt.' }), /^LCW: This launch asks for a cloud agent.*Unless the person asked.*runs the agent on this machine/)
  assert.match(await note(worker({ model: 'opus', effort: 'medium', isolation: 'remote' })), /cloud agent.*What is still open/)
  assert.equal(await note(worker({ isolation: 'worktree' })), '')
})

test('a launch of a blind designer names the redesign file, in a run and out of one, and no other design agent\'s does', async () => {
  const designer = (name) => ({ subagent_type: `lcw:${name}`, prompt: 'Draw it.' })
  const redesign = /^LCW: Read: (\S+skills\/lcw\/redesign\.md) if this conversation does not hold it, and if the brief was written without it, stop this designer and launch it again with one as that file says\.$/
  const said = await note(designer('blind-designer'))
  assert.match(said, redesign)
  assert.ok(fs.existsSync(redesign.exec(said)[1]), said)
  const t = await begin('redesign')
  const inRun = await hookIn(GATE_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo, tool_input: designer('blind-designer') }) })
  assert.match(JSON.parse(inRun.out).hookSpecificOutput.additionalContext, redesign)
  for (const other of ['designer', 'design-polisher']) assert.equal(await note(designer(other)), '', other)
})

test('a design agent off Opus is sent back to Opus, and one on it is left alone', async () => {
  for (const name of ['designer', 'design-polisher', 'blind-designer']) {
    const design = (more) => note({ subagent_type: `lcw:${name}`, prompt: 'Draw it.', effort: 'medium', ...more })
    for (const model of ['sonnet', 'haiku', 'fable']) assert.match(await design({ model }), /launch it again on Opus, medium/, `${name} on ${model}`)
    assert.doesNotMatch(await design({ model: 'opus' }), /not on Opus/, name)
  }
})

test('a model named with no effort is told the effort the agent will get', async () => {
  assert.match(await note({ subagent_type: 'lcw:probe', model: 'opus', prompt: 'Hunt.' }), /no effort, so the agent gets medium/)
})

test('an agent\'s old name is read from the file that has its new one', async () => {
  for (const old of ['reviewer', 'milestone-reviewer', 'blind-reviewer']) {
    assert.match(await note({ subagent_type: `lcw:${old}`, model: 'haiku', prompt: 'Review.' }), /no effort, so the agent gets \w+, from its own file/, old)
  }
})

test('at the mark the launch is refused and no note is added', async () => {
  fs.writeFileSync(`${home}/usage.json`, JSON.stringify({ at: 1, sevenDay: { percentUsed: 80, resetsAt: new Date(Date.now() + 86400000).toISOString() } }))
  const r = await launch(worker({ model: 'opus' }))
  fs.rmSync(`${home}/usage.json`)
  assert.equal(r.code, 2)
  assert.equal(r.out, '')
})

test('foreignLaunch reads a reason from the prompt\'s first line only, and lets LCW agents and the WebFetch helper pass', () => {
  assert.equal(foreignLaunch(worker({})), null)
  assert.equal(foreignLaunch({ subagent_type: 'web-fetch', prompt: 'Read.' }), null)
  assert.equal(foreignLaunch(undefined), null)
  assert.equal(foreignLaunch({}), null)
  assert.equal(foreignLaunch({ subagent_type: 'Plan', prompt: '' }).type, 'Plan')
  assert.equal(foreignLaunch({ prompt: '' }).type, 'general-purpose')
  assert.deepEqual(foreignLaunch({ description: 'x', prompt: 'Do it.' }), { type: 'general-purpose', description: 'x', why: '' })
  assert.equal(foreignLaunch({ subagent_type: '', prompt: '--bypass "reason"\nDo it.' }).why, 'reason')
  assert.deepEqual(foreignLaunch({ subagent_type: 'general-purpose', description: 'Design  it', prompt: 'Design it.' }), { type: 'general-purpose', description: 'Design it', why: '' })
  assert.equal(foreignLaunch({ subagent_type: 'Plan', prompt: '--bypass "no LCW agent plans"\nPlan it.' }).why, 'no LCW agent plans')
  assert.equal(foreignLaunch({ subagent_type: 'Plan', prompt: '--bypass \'second reason\'\nPlan it.' }).why, 'second reason')
  assert.equal(foreignLaunch({ subagent_type: 'Plan', prompt: 'Plan it.\n--bypass "not the first line"' }).why, '')
})

test('a run refuses another kind of agent until the launch gives --bypass and a reason', async () => {
  const t = await begin()
  const inRun = (tool_input, extra = {}) => hookIn(GATE_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo, tool_input, ...extra }) })
  const gp = (prompt) => ({ subagent_type: 'general-purpose', description: 'Design the page', model: 'opus', effort: 'medium', prompt })
  const ledger = () => fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')

  const refused = await inRun(gp('Design it.'))
  assert.equal(refused.code, 2)
  assert.match(refused.err, /LCW's agents only/)
  assert.match(refused.err, /--bypass "<why>" as the first line/)
  assert.equal((await inRun(gp('--bypass ""\nDesign it.'))).code, 2)
  assert.equal((await inRun(gp('Design it.\n--bypass "later"'))).code, 2)
  assert.doesNotMatch(ledger(), /BYPASS/)

  const ok = await inRun(gp('--bypass "no LCW agent draws new directions"\nDesign it.'))
  assert.equal(ok.code, 0)
  const line = 'BYPASS, not standard LCW: no LCW agent draws new directions; went past: launching a general-purpose agent in place of an LCW agent: Design the page'
  assert.ok(ledger().includes(line))
  assert.match(ok.out, /list it to the person/)
  assert.match((await t.cli('status')).out, /bypasses: 1/)

  assert.equal((await inRun({ subagent_type: 'lcw:worker', model: 'sonnet', effort: 'medium', prompt: 'Build T1.' })).code, 0)
  assert.equal((await inRun({ subagent_type: 'lcw:orchestrator', model: 'opus', effort: 'medium', prompt: 'Drive the milestone.' })).code, 0)
  assert.equal((await inRun({ subagent_type: 'web-fetch', prompt: 'Read the docs.' })).code, 0)
  for (const old of ['reviewer', 'milestone-reviewer', 'blind-reviewer']) assert.equal((await inRun({ subagent_type: `lcw:${old}`, prompt: 'Review.' })).code, 0, old)
})

test('only the main session and LCW orchestrators are held to LCW\'s agents', async () => {
  const t = await begin()
  const from = (agent_id, agent_type, tool_input) => hookIn(GATE_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo, agent_id, agent_type, tool_input }) })
  const gp = { subagent_type: 'general-purpose', description: 'Answer one', prompt: 'Answer it.' }
  assert.equal((await from('a1', 'lcw:orchestrator', gp)).code, 2)
  assert.equal((await from('a2', 'lcw:worker', gp)).code, 0)
  assert.equal((await from('a3', 'general-purpose', gp)).code, 0)
})

test('the refusal names every agent LCW has, and no other', async () => {
  const t = await begin('names')
  const r = await hookIn(GATE_HOOK, { home: t.home, cwd: t.repo, input: JSON.stringify({ session_id: 's1', cwd: t.repo, tool_input: { subagent_type: 'general-purpose', prompt: 'Design it.' } }) })
  const files = fs.readdirSync(new URL('../../agents/', import.meta.url)).map((f) => `lcw:${f.replace(/\.md$/, '')}`)
  assert.deepEqual(/only \(([^)]*)\)/.exec(r.err)[1].split(', ').sort(), files.sort())
})

test('every file and skill of the plugin that an agent is sent to is there', () => {
  const root = new URL('../../', import.meta.url)
  const sent = fs.readdirSync(new URL('agents/', root)).flatMap((f) => {
    const text = fs.readFileSync(new URL(`agents/${f}`, root), 'utf8')
    return [...[...text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+\w)/g)].map((m) => m[1]), ...[...text.split('\n---')[0].matchAll(/^ +- lcw:([\w-]+)$/gm)].map((m) => `skills/${m[1]}/SKILL.md`)]
  })
  assert.ok(sent.includes('agents/worker.md') && sent.includes('skills/visuals/SKILL.md'))
  for (const file of sent) assert.ok(fs.existsSync(new URL(file, root)), file)
})

test('every design agent is asked for better visuals, whoever launches them and with whatever brief', () => {
  for (const name of ['designer', 'design-polisher', 'blind-designer']) {
    assert.match(fs.readFileSync(new URL(`../../agents/${name}.md`, import.meta.url), 'utf8'), /Make visuals look better\./, name)
  }
})
