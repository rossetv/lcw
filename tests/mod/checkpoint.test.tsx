import { expect, mock } from 'claude-code/testing'
import { test } from './kit'

declare const setTimeout: (fn: (value?: unknown) => void, ms: number) => unknown

const NOW = Date.parse('2026-11-18T12:00:00Z')
const RUN = '/lcw/repos/r/runs/x'
const STEP = 'launch milestone 2: T4 and T5'
const files = (more: Record<string, string> = {}) => ({
  '/lcw/sessions/s1.json': JSON.stringify({ runDir: RUN }),
  [RUN + '/state.json']: JSON.stringify({ id: '20261118-x', name: 'x', status: 'running', stage: 'Build', stageSince: NOW - 60000, createdAt: NOW - 60000 }),
  [RUN + '/mod-alive']: String(NOW - 1000), // a plugin reload, not a reopened session: no prompt of its own
  ...more,
})

// The world beneath the mod: files in memory, a clock the test moves, compactions that can be refused, and the prompts sent.
function engine(on: any, files: Record<string, string>, opts: { refuse?: number; veto?: number; drops?: number; slowWrites?: boolean; kept?: Record<string, any>; slowRead?: Promise<void>; hold?: Promise<void>; compacting?: Promise<void>; pid?: number; unheard?: boolean } = {}) {
  const kept = opts.kept ?? {}
  const clock = mock.clock(on, { now: NOW })
  const prompts: string[] = []
  const compacts: unknown[] = []
  let refusals = opts.refuse ?? 0
  let vetoes = opts.veto ?? 0
  let drops = opts.drops ?? 0
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'LCW_HOME' ? '/lcw' : undefined }))
  on('fs.read', async (_: any, e: any) => {
    if (opts.slowRead && e.path === '/lcw/sessions/s1.json') await opts.slowRead
    if (e.path in files) return { value: files[e.path] }
    throw new Error('ENOENT')
  })
  on('fs.exists', (_: any, e: any) => ({ value: e.path in files }))
  on('fs.write', async (_: any, e: any) => {
    if (opts.slowWrites) await new Promise((r) => setTimeout(r, 10))
    files[e.path] = e.text
    return { value: undefined }
  })
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('session.compact', async (_: any, e: any) => {
    compacts.push(e)
    await opts.compacting
    if (refusals-- > 0) throw new Error('a turn is running')
    if (vetoes-- > 0) return { skip: 'a PreCompact hook blocked it' }
    return { messages: [{ role: 'user', text: 'the summary', toolUses: [] }] }
  })
  on('prompt.submit', async (_: any, e: any) => {
    if (String(e.text).startsWith('held:')) await opts.hold
    if (drops > 0) { drops--; return { drop: 'a Stop stands' } }
    prompts.push(e.text)
    // the engine holds it until the session is idle
    if (opts.unheard) return new Promise(() => {})
    return { text: e.text }
  })
  // A machine with no rm, as native Windows is.
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: 'no such command', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('command.run', () => ({}))
  on('process.hookEnv', () => ({ value: opts.pid ? { CLAUDE_PID: String(opts.pid) } : {} }))
  on('agent.list', () => ({ value: [] }))
  on('config.list', () => ({ value: [] }))
  on('ui.invalidate', () => ({ value: undefined }))
  // $.state as a reload of the mod's code finds it: what the test put there, and what the mod writes.
  on('state.get', (_: any, e: any) => ({ value: { value: kept[e.key], version: e.key in kept ? 1 : 0 } }))
  on('state.set', (_: any, e: any) => { kept[e.key] = e.value; return { value: { isSet: true, version: 2 } } })
  return { clock, compacts, files, resumes: () => prompts.filter((p) => /LCW checkpoint/.test(p)) }
}

const start = ($: any) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
const turnEnds = ($: any, more: Record<string, unknown> = {}) =>
  $.turn.complete({ answer: '', durationMs: 5, isAborted: false, reason: 'answer', turnId: 't', ...more })

test('a checkpoint compacts the session when the turn ends, then empties its file and sends for the status, naming no step', async ($, on) => {
  const w = engine(on, files({ [RUN + '/checkpoint']: STEP }))
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  expect(w.files[RUN + '/checkpoint']).toBe('')
  expect(w.resumes().length).toBe(1)
  expect(w.resumes()[0]).toContain('lcw.mjs" status')
  expect(w.resumes()[0]).not.toContain(STEP)
})

test('a compaction refused because a turn has started keeps the checkpoint, and the next turn to end tries again', async ($, on) => {
  const w = engine(on, files({ [RUN + '/checkpoint']: STEP }), { refuse: 1 })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  expect(w.files[RUN + '/checkpoint']).toBe(STEP)
  expect(w.resumes().length).toBe(0)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(2)
  expect(w.files[RUN + '/checkpoint']).toBe('')
  expect(w.resumes().length).toBe(1)
})

test('a compaction a hook vetoes keeps the checkpoint and sends nothing, is not tried again by itself, and the next turn to end tries again', async ($, on) => {
  const w = engine(on, files({ [RUN + '/checkpoint']: STEP }), { veto: 1 })
  await start($)
  await turnEnds($)
  await w.clock.advance(60000)
  expect(w.compacts.length).toBe(1)
  expect(w.files[RUN + '/checkpoint']).toBe(STEP)
  expect(w.resumes().length).toBe(0)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(2)
  expect(w.files[RUN + '/checkpoint']).toBe('')
  expect(w.resumes().length).toBe(1)
})

test('a resume the engine drops after the compaction is sent later, with no second compaction', async ($, on) => {
  const w = engine(on, files({ [RUN + '/checkpoint']: STEP }), { drops: 1 })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  expect(w.resumes().length).toBe(0)
  await turnEnds($)
  await w.clock.advance(40000)
  expect(w.compacts.length).toBe(1)
  expect(w.resumes().length).toBe(1)
  await w.clock.advance(60000)
  expect(w.resumes().length).toBe(1)
})

test('a resume the engine drops is not sent once the run has finished, though the card still shows it, nor after a reload', async ($, on) => {
  const w = engine(on, files({ [RUN + '/checkpoint']: STEP }), { drops: 1 })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  expect(w.resumes().length).toBe(0)
  w.files[RUN + '/state.json'] = JSON.stringify({ id: '20261118-x', name: 'x', status: 'finished', finishedAt: NOW, stage: 'Ship', stageSince: NOW - 60000, createdAt: NOW - 60000 })
  await w.clock.advance(40000)
  expect(w.resumes().length).toBe(0)
  await start($)
  await w.clock.advance(60000)
  expect(w.resumes().length).toBe(0)
})

test('a resume not yet sent when the mod reloads is sent by the reloaded mod, once', async ($, on) => {
  const w = engine(on, files({ [RUN + '/checkpoint']: STEP }), { drops: 1 })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.resumes().length).toBe(0)
  await start($)
  await w.clock.advance(120000)
  expect(w.compacts.length).toBe(1)
  expect(w.resumes().length).toBe(1)
})

test('a resume kept before a reload is sent once, though the first look at the run takes longer than the wait before it', async ($, on) => {
  let read!: () => void
  const slowRead = new Promise<void>((r) => { read = r })
  const owed = { session: 's1', runDir: RUN, text: 'LCW checkpoint: carry on with ' + STEP }
  const w = engine(on, files(), { kept: { owed: { shape: 'kept-1', value: owed } }, slowRead })
  const started = start($)
  await new Promise((r) => setTimeout(r, 10))
  await w.clock.advance(2000)
  read()
  await started
  await w.clock.advance(60000)
  expect(w.resumes()).toEqual([owed.text])
})

test('a resume the engine already holds is not handed to it again by a reloaded mod', async ($, on) => {
  const w = engine(on, files({ [RUN + '/checkpoint']: STEP }), { pid: 4242, unheard: true })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.resumes().length).toBe(1)
  await start($)
  await w.clock.advance(120000)
  expect(w.resumes().length).toBe(1)
})

test('a resume handed over by a Claude Code that has since restarted is sent again', async ($, on) => {
  const owed = { session: 's1', runDir: RUN, text: 'LCW checkpoint: carry on', by: 4141 }
  const w = engine(on, files(), { pid: 4242, kept: { owed: { shape: 'kept-1', value: owed } } })
  await start($)
  await w.clock.advance(60000)
  expect(w.resumes()).toEqual([owed.text])
})

test('two agents that finish at the same moment both count in the run\'s totals', async ($, on) => {
  const w = engine(on, files({ [RUN + '/totals.json']: JSON.stringify({ agents: 0, tokens: 0, seen: {}, used: { main: 0, agents: 0 } }) }), { slowWrites: true })
  await start($)
  await w.clock.advance(1000)
  const usage = { input_tokens: 100, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'm' }
  await Promise.all([turnEnds($, { agentId: 'a1', turnId: 't1', usage }), turnEnds($, { agentId: 'a2', turnId: 't2', usage })])
  expect(JSON.parse(w.files[RUN + '/totals.json']!).used.agents).toBe(200)
})

// A session with no run, which asked for its own compaction with lcw checkpoint --compact.
const OWN = '/lcw/compact/s1.json'
const asked = (step: string, ago = 1000) => ({ [OWN]: JSON.stringify({ step, at: NOW - ago }) })

test('a session with no run is compacted from its own request when the turn ends, then prompted with the step', async ($, on) => {
  const w = engine(on, asked(STEP))
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  expect(JSON.stringify(w.compacts[0])).toContain(STEP)
  expect(w.files[OWN]).toBe('')
  expect(w.resumes()).toEqual([`LCW checkpoint: the context was compacted. Carry on with the next step: ${STEP}`])
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
})

test('a request with no step compacts and prompts nothing', async ($, on) => {
  const w = engine(on, asked(''))
  await start($)
  await turnEnds($)
  await w.clock.advance(60000)
  expect(w.compacts.length).toBe(1)
  expect(w.files[OWN]).toBe('')
  expect(w.resumes().length).toBe(0)
})

test('a request over an hour old is removed and nothing is compacted', async ($, on) => {
  const w = engine(on, asked(STEP, 2 * 3600_000))
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(0)
  expect(w.files[OWN]).toBe('')
})

test('a request whose compaction is skipped stays, and the next turn to end tries again', async ($, on) => {
  const w = engine(on, asked(STEP), { veto: 1 })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.files[OWN]).not.toBe('')
  expect(w.resumes().length).toBe(0)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(2)
  expect(w.files[OWN]).toBe('')
  expect(w.resumes().length).toBe(1)
})

test('a request kept under the identity a session has across ids is its own, and a dropped prompt is sent later, even across a reload', async ($, on) => {
  const w = engine(on, {
    '/lcw/sessions/s1.json': JSON.stringify({ sessionCanonicalId: 'c1' }),
    '/lcw/sessions/c1.json': JSON.stringify({ sessionCanonicalId: 'c1' }),
    '/lcw/compact/c1.json': JSON.stringify({ step: STEP, at: NOW - 1000 }),
  }, { drops: 1 })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  expect(w.resumes().length).toBe(0)
  await start($)
  await w.clock.advance(120000)
  expect(w.resumes().length).toBe(1)
})

test('a step with no run that the engine already holds is not handed to it again by a reloaded mod', async ($, on) => {
  const w = engine(on, asked(STEP), { pid: 4242, unheard: true })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.resumes().length).toBe(1)
  await start($)
  await w.clock.advance(120000)
  expect(w.resumes().length).toBe(1)
})

const type = ($: any, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } } as any)

test('a message the person sends after a request, a resumed session\'s first one too, drops it', async ($, on) => {
  const w = engine(on, asked(STEP))
  await start($)
  await type($, 'something else')
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(0)
  expect(w.files[OWN]).toBe('')
  expect(w.resumes().length).toBe(0)
})

test('a message sent before the request leaves it standing', async ($, on) => {
  const w = engine(on, {})
  await start($)
  await type($, 'do the next one and compact')
  await w.clock.advance(5000)
  w.files[OWN] = JSON.stringify({ step: STEP, at: NOW + 4000 })
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  expect(w.resumes().length).toBe(1)
})

test('a message sent during the turn drops the request, though the engine answers for it only later', async ($, on) => {
  let answer!: () => void
  const hold = new Promise<void>((r) => { answer = r })
  const w = engine(on, asked(STEP), { hold })
  await start($)
  const sent = type($, 'held: stop, do Y')
  await new Promise((r) => setTimeout(r, 10))
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(0)
  answer()
  await sent
})

test('a message sent in the moment before the compaction starts stops it', async ($, on) => {
  const w = engine(on, asked(STEP))
  await start($)
  await turnEnds($)
  await type($, 'wait, do Y')
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(0)
  expect(w.files[OWN]).toBe('')
})

test('a message sent while the session is being compacted stops the step from being prompted', async ($, on) => {
  let finish!: () => void
  const compacting = new Promise<void>((r) => { finish = r })
  const w = engine(on, asked(STEP), { compacting })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(1)
  await type($, 'do Y instead')
  finish()
  await w.clock.advance(60000)
  expect(w.resumes().length).toBe(0)
  expect(w.files[OWN]).toBe('')
})

test('a message sent while the step still waits to be prompted takes it back', async ($, on) => {
  const w = engine(on, asked(STEP), { drops: 1, hold: new Promise<void>(() => {}) })
  await start($)
  await turnEnds($)
  await w.clock.advance(1000)
  void type($, 'held: do Y instead')
  await new Promise((r) => setTimeout(r, 10))
  await w.clock.advance(120000)
  expect(w.resumes().length).toBe(0)
})

test('a command of the person\'s drops the request too', async ($, on) => {
  const w = engine(on, asked(STEP))
  await start($)
  await $.command.run({ command: 'model', args: '', origin: { kind: 'composer' } } as any)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(0)
})

test('a turn the person stops drops the request: a later turn from a colleague compacts and prompts nothing', async ($, on) => {
  const w = engine(on, asked(STEP))
  await start($)
  await turnEnds($, { isAborted: true, reason: 'aborted' })
  expect(w.files[OWN]).toBe('')
  await $.prompt.submit({ text: 'a colleague says hello', wait: false, origin: { kind: 'peer' } } as any)
  await turnEnds($)
  await w.clock.advance(1000)
  expect(w.compacts.length).toBe(0)
  expect(w.resumes().length).toBe(0)
})
