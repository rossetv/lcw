import { expect } from 'claude-code/testing'
import { test } from './kit'

declare const setTimeout: (fn: (value?: unknown) => void, ms: number) => unknown

const NOW = Date.parse('2026-11-18T12:00:00Z')
const MIN = 60 * 1000
const RUN = '/lcw/repos/r/runs/x'
const BIND = { '/lcw/sessions/s1.json': JSON.stringify({ runDir: RUN }) }
const build = (over: object = {}) => JSON.stringify({ id: '20261118-x', name: 'x', status: 'running', pausedReason: null, stage: 'Review', stageSince: NOW, createdAt: NOW, driver: 's1', ...over })
const worker = { id: 'a1', description: 'Add date filters', type: 'lcw:worker', status: 'running', kind: 'local_agent', taskStatus: 'running', model: 'sonnet', startTime: NOW, tokenCount: 10 }

// The world beneath the mod, as tests/mod/stall.test.tsx builds it, with main turns that start and end. An agent's
// tokens move at every jump, so none is ever reported as stalled.
function engine(on: any, state: string, agents: { list: any[] }, drops = 0) {
  const files: Record<string, string> = { ...BIND, [RUN + '/state.json']: state, [RUN + '/mod-alive']: String(NOW) }
  const prompts: string[] = []
  const kept: Record<string, any> = {}
  let now = NOW
  // The mod's looks (clock.every) and its one-off waits (clock.after) are held apart, so a test can let it look
  // before a wait is over, as it does every two seconds in a session.
  let looks: (() => void)[] = []
  let waits: (() => void)[] = []
  on('clock.now', () => ({ value: now }))
  on('clock.every', () => new Promise((resolve) => looks.push(() => resolve({ value: undefined }))))
  on('clock.after', () => new Promise((resolve) => waits.push(() => resolve({ value: undefined }))))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'LCW_HOME' ? '/lcw' : undefined }))
  on('fs.read', (_: any, e: any) => {
    if (e.path in files) return { value: files[e.path] }
    throw new Error('ENOENT')
  })
  on('fs.exists', (_: any, e: any) => ({ value: e.path in files }))
  on('fs.write', (_: any, e: any) => { files[e.path] = e.text; return { value: undefined } })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  on('prompt.submit', (_: any, e: any) => {
    if (drops > 0) { drops--; return { drop: 'a Stop stands' } }
    prompts.push(e.text)
    return { text: e.text }
  })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('agent.list', () => ({ value: agents.list }))
  on('config.list', () => ({ value: [] }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('state.get', (_: any, e: any) => ({ value: { value: kept[e.key], version: e.key in kept ? 1 : 0 } }))
  on('state.set', (_: any, e: any) => { kept[e.key] = e.value; return { value: { isSet: true, version: 2 } } })
  const pass = async (minutes: number) => {
    now += minutes * MIN
    agents.list = agents.list.map((a) => ({ ...a, tokenCount: a.tokenCount + 1 }))
    for (let i = 0; i < 2; i++) {
      const due = [...looks, ...waits]
      looks = []
      waits = []
      due.forEach((fire) => fire())
      await new Promise((r) => setTimeout(r, 20))
    }
  }
  const look = async () => {
    const due = looks
    looks = []
    due.forEach((fire) => fire())
    await new Promise((r) => setTimeout(r, 20))
  }
  return { pass, look, agents, files, still: () => prompts.filter((p) => /this run is running and nothing in it is/.test(p)) }
}

const start = ($: any) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
const turnStarts = ($: any) => $.turn.start({ text: '', turnId: 't' } as any)
const turnEnds = ($: any) => $.turn.complete({ answer: '', durationMs: 5, isAborted: false, reason: 'answer', turnId: 't' } as any)

test('a Build with no agent listed and no turn running is told after ten minutes, and three times at most though each notice is a turn', async ($, on) => {
  const w = engine(on, build(), { list: [] })
  // Each notice is answered in a turn of the main session, which the mod sees start and end.
  const answered = async () => { await turnStarts($); await w.pass(1); await turnEnds($); await w.pass(0) }
  await start($)
  await w.pass(9)
  expect(w.still().length).toBe(0)
  await w.pass(2)
  expect(w.still().length).toBe(1)
  for (const fact of [/nothing has been at work for 1\d minutes/, /ListAgents/, /SendMessage/, /set health=/]) expect(w.still()[0]).toMatch(fact)
  await answered()
  await w.pass(20)
  expect(w.still().length).toBe(1)
  await w.pass(10)
  expect(w.still().length).toBe(2)
  await answered()
  await w.pass(31)
  expect(w.still().length).toBe(3)
  expect(w.still()[2]).toMatch(/not be told this again/)
  await answered()
  await w.pass(90)
  expect(w.still().length).toBe(3)
})

test('a Build with an agent listed is not told, and is once the agent has gone for ten minutes', async ($, on) => {
  const w = engine(on, build(), { list: [worker] })
  await start($)
  await turnEnds($)
  await w.pass(11)
  await w.pass(31)
  expect(w.still().length).toBe(0)
  w.agents.list = []
  await w.pass(1)
  await w.pass(9)
  expect(w.still().length).toBe(0)
  await w.pass(2)
  expect(w.still().length).toBe(1)
})

test('a Build whose main turn is running is not told, and its ten minutes start again when the turn ends', async ($, on) => {
  const w = engine(on, build(), { list: [] })
  await start($)
  await turnEnds($)
  await w.pass(8)
  await turnStarts($)
  await w.pass(30)
  expect(w.still().length).toBe(0)
  await turnEnds($)
  await w.pass(1)
  await w.pass(8)
  expect(w.still().length).toBe(0)
  await w.pass(3)
  expect(w.still().length).toBe(1)
})

test('a Build in Brainstorm, where the person is in the conversation, is not told', async ($, on) => {
  const w = engine(on, build({ stage: 'Brainstorm' }), { list: [] })
  await start($)
  await turnEnds($)
  await w.pass(11)
  await w.pass(31)
  expect(w.still().length).toBe(0)
})

test('a Build another session drives is not told from this one', async ($, on) => {
  const w = engine(on, build({ driver: 's2' }), { list: [] })
  await start($)
  await turnEnds($)
  await w.pass(11)
  await w.pass(31)
  expect(w.still().length).toBe(0)
})

test('a paused Build is not told', async ($, on) => {
  const w = engine(on, build({ status: 'paused', pausedReason: 'human' }), { list: [] })
  await start($)
  await turnEnds($)
  await w.pass(11)
  await w.pass(31)
  expect(w.still().length).toBe(0)
})

test('a notice to a still Build that was not sent is sent at a later look', async ($, on) => {
  const w = engine(on, build(), { list: [] }, 1)
  await start($)
  await w.pass(11)
  expect(w.still().length).toBe(0)
  await w.pass(1)
  await w.pass(1)
  expect(w.still().length).toBe(1)
})

test('a notice to a still Build that was not sent is not counted, though a turn starts before it is tried again', async ($, on) => {
  const w = engine(on, build(), { list: [] }, 1)
  await start($)
  await w.pass(11)
  expect(w.still().length).toBe(0)
  await turnStarts($)
  // the mod looks while the turn runs, before the unsent notice is taken off the count
  await w.look()
  await w.pass(1)
  await turnEnds($)
  await w.pass(0)
  await w.pass(11)
  expect(w.still().length).toBe(1)
  expect(/not be told this again/.test(w.still()[0]!)).toBe(false)
  // it was the first: two more follow, thirty minutes apart
  await turnStarts($)
  await w.pass(1)
  await turnEnds($)
  await w.pass(0)
  await w.pass(31)
  expect(w.still().length).toBe(2)
})

test('a Build with an ask open that work waits on is not told, and one whose ask holds nothing is', async ($, on) => {
  const w = engine(on, build({ asks: [{ n: 1, text: 'May I push to your fork?', at: NOW, waiting: 2 }] }), { list: [] })
  await start($)
  await w.pass(11)
  await w.pass(31)
  expect(w.still().length).toBe(0)
  w.files[RUN + '/state.json'] = build({ asks: [{ n: 1, text: 'Which name do you like?', at: NOW, waiting: 0, nowait: true }] })
  await w.pass(1)
  await w.pass(11)
  expect(w.still().length).toBe(1)
})

test('a Build held at its usage mark is not told, though its state still says running', async ($, on) => {
  const w = engine(on, build(), { list: [] })
  w.files[RUN + '/gate'] = JSON.stringify({ reason: 'mark', markPercent: 75, usedPercent: 80, resetsAt: new Date(NOW + 3 * 24 * 60 * MIN).toISOString(), at: NOW })
  await start($)
  await w.pass(11)
  await w.pass(31)
  expect(w.still().length).toBe(0)
})

test('a Build at its usage mark with no gate written yet is not told', async ($, on) => {
  const w = engine(on, build(), { list: [] })
  w.files['/lcw/usage.json'] = JSON.stringify({ at: NOW, sevenDay: { percentUsed: 80, resetsAt: new Date(NOW + 3 * 24 * 60 * MIN).toISOString() }, source: 'statusline' })
  await start($)
  await w.pass(11)
  await w.pass(31)
  expect(w.still().length).toBe(0)
})
