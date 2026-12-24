import { expect, mock } from 'claude-code/testing'
import { test } from './kit'

// A session takes the name `lcw name` gives it, run or no run, at a quiet moment and over no draft.

const NOW = Date.parse('2026-12-01T12:00:00Z')
const MIN = 60_000
const json = JSON.stringify
const state = (over: object = {}) => json({
  id: 'r1', name: 'export-csv', status: 'running', stage: 'Build', stageSince: NOW, createdAt: NOW, driver: 's1', repoRoot: '/repo', asks: [], tasks: [], ...over,
})

type World = { run?: object; draft?: string; title?: string; files?: Record<string, string>; nameFails?: boolean; renameFails?: boolean; whileNaming?: () => void }

function engine(on: any, w: World = {}) {
  const clock = mock.clock(on, { now: NOW })
  const files: Record<string, string> = {
    '/lcw/sessions/s1.json': json({ runDir: '/lcw/runs/r1', billing: 'subscription' }),
    '/lcw/runs/r1/state.json': state(w.run),
    '/lcw/runs/r1/mod-alive': String(NOW),
    ...w.files,
  }
  const did = { asked: 0, renames: [] as string[], prompts: 0 }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('session.info', () => ({ value: { transcriptPath: '/talk/s1.jsonl', platform: 'macos' } }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'LCW_HOME' ? '/lcw' : undefined }))
  on('settings.read', () => ({ value: {} }))
  on('fs.read', (_: any, e: any) => { if (e.path in files) return { value: files[e.path] }; throw new Error('ENOENT') })
  on('fs.write', (_: any, e: any) => { files[e.path] = e.text; return { value: undefined } })
  on('fs.exists', (_: any, e: any) => ({ value: e.path in files }))
  on('fs.list', () => { throw new Error('ENOENT') })
  on('process.run', (_: any, e: any) => {
    if (e.argv[2] !== 'name') return { value: { exitCode: 0, stdout: '', stderr: '' } }
    did.asked++
    w.whileNaming?.()
    return { value: { exitCode: w.nameFails ? 1 : 0, stdout: w.title === undefined ? 'Shop: Luke\n' : w.title, stderr: '' } }
  })
  on('command.run', (_: any, e: any) => {
    if (w.renameFails) throw new Error('no')
    if (e.command === 'rename') did.renames.push(e.args)
    return { text: '' }
  })
  on('prompt.submit', (_: any, e: any) => { did.prompts++; return { text: e.text } })
  on('prompt.read', () => ({ value: { text: w.draft ?? '', cursor: 0 } }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('agent.list', () => ({ value: [] }))
  on('agent.limits', () => ({ value: { concurrent: 80, depth: 5 } }))
  on('config.list', () => ({ value: [] }))
  on('ui.toast', () => ({ value: undefined }))
  return { clock, did, files }
}
const start = ($: any) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

test('the name is taken once, and not while a turn runs', async ($, on) => {
  const e = engine(on)
  await $.turn.start({ text: '', turnId: 't' } as any)
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.asked).toBe(0)
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: true, reason: 'aborted', turnId: 't' } as any)
  await e.clock.advance(2 * MIN)
  expect(e.did.renames).toEqual(['Shop: Luke'])
  expect(e.did.asked).toBe(1)
  expect(e.did.prompts).toBe(0)
})

test('a paused run waits for the typed draft to go before it is named', async ($, on) => {
  const w: World = { draft: 'half a sent', run: { status: 'paused', pausedReason: 'human' } }
  const e = engine(on, w)
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.asked).toBe(0)
  w.draft = ''
  await e.clock.advance(10_000)
  expect(e.did.renames).toEqual(['Shop: Luke'])
})

test('a draft begun while the name is picked is not renamed over, and is asked again later', async ($, on) => {
  const w: World = {}
  w.whileNaming = () => { w.draft = 'wait' }
  const e = engine(on, w)
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.asked).toBe(1)
  expect(e.did.renames).toEqual([])
  w.whileNaming = undefined
  w.draft = ''
  await e.clock.advance(10_000)
  expect(e.did.renames).toEqual(['Shop: Luke'])
})

test('an empty answer renames nothing and is not asked again until the session drives another run', async ($, on) => {
  const w: World = { title: '' }
  const e = engine(on, w)
  await start($)
  await e.clock.advance(2 * MIN)
  expect(e.did.asked).toBe(1)
  expect(e.did.renames).toEqual([])
  w.title = 'Shop: Nadia\n'
  e.files['/lcw/runs/r2/state.json'] = state({ id: 'r2' })
  e.files['/lcw/sessions/s1.json'] = json({ runDir: '/lcw/runs/r2', billing: 'subscription' })
  await e.clock.advance(MIN)
  expect(e.did.renames).toEqual(['Shop: Nadia'])
  expect(e.did.asked).toBe(2)
})

test('the Whip takes no name', async ($, on) => {
  const e = engine(on, { files: { '/lcw/whip.json': json({ session: 's1' }) } })
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.asked).toBe(0)
})

const loose = { '/lcw/sessions/s1.json': json({ billing: 'subscription' }) }

test('a session with no run is named once its conversation has begun', async ($, on) => {
  const e = engine(on, { files: loose })
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.asked).toBe(0)
  e.files['/talk/s1.jsonl'] = '{}'
  await e.clock.advance(MIN)
  expect(e.did.renames).toEqual(['Shop: Luke'])
  expect(e.did.asked).toBe(1)
})

test('a session that does not drive the run it shows is named too', async ($, on) => {
  const e = engine(on, { run: { driver: 'other' }, files: { '/talk/s1.jsonl': '{}' } })
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.renames).toEqual(['Shop: Luke'])
})

test('a session nobody sits at takes no name', async ($, on) => {
  const e = engine(on, { files: { ...loose, '/talk/s1.jsonl': '{}' } })
  await $.session.start({ cwd: '/repo', isInteractive: false } as any)
  await e.clock.advance(MIN)
  expect(e.did.asked).toBe(0)
})

// One advance takes only so many timer waits, so a long wait is made in steps.
const pass = async (clock: { advance: (ms: number) => Promise<unknown> }, minutes: number) => {
  for (let left = minutes; left > 0; left -= 5) await clock.advance(Math.min(left, 5) * MIN)
}

// An hour of the mod's ticks outlasts the usual limit on a busy machine.
const SLOW = { timeoutMs: 240000 }

test('a failing command is tried again after 20 minutes, three times in all', SLOW, async ($, on) => {
  const e = engine(on, { nameFails: true })
  await start($)
  await pass(e.clock, 19)
  expect(e.did.asked).toBe(1)
  await pass(e.clock, 2)
  expect(e.did.asked).toBe(2)
  await pass(e.clock, 41)
  expect(e.did.asked).toBe(3)
})

test('a failing rename is tried again after 20 minutes', SLOW, async ($, on) => {
  const e = engine(on, { renameFails: true })
  await start($)
  await pass(e.clock, 19)
  expect(e.did.asked).toBe(1)
  await pass(e.clock, 2)
  expect(e.did.asked).toBe(2)
})

test('a run waiting on the person is named too', async ($, on) => {
  const e = engine(on, { run: { status: 'with-you' } })
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.renames).toEqual(['Shop: Luke'])
})
