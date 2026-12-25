import { expect, mock } from 'claude-code/testing'
import { test } from './kit'

// The answer box of a session's own asks, raised with no run, as the mod wires it.

const NOW = Date.parse('2026-11-20T12:00:00Z')
const RUN = '/lcw/repos/repo-1/runs/r1'
const BAND = {
  plugin: 'lcw', surface: 'terminal', component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: 100, scroll: { offset: 0, bodyRows: 39 }, view: {} },
} as const

const COLOUR = { n: 1, text: 'Which colour?', at: NOW - 1000, options: [{ key: 'a', label: 'Blue', meaning: 'like the logo' }, { key: 'b', label: 'Red', meaning: 'as before' }] }
const asking = (over: Record<string, string> = {}): Record<string, string> => ({
  '/lcw/sessions/s1.json': JSON.stringify({ billing: 'subscription' }),
  '/lcw/asks/s1.json': JSON.stringify([COLOUR]),
  '/home/.claude/sessions/4242.json': JSON.stringify({ pid: 4242, sessionId: 's1', name: 'LCW: Ada' }),
  ...over,
})

function engine(on: any, files: Record<string, string>, opts: { drops?: boolean } = {}) {
  const clock = mock.clock(on, { now: NOW })
  const runs: string[][] = []
  const prompts: string[] = []
  const toasts: string[] = []
  const notified: string[] = []
  const kept: Record<string, any> = {}
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: 'linux' } }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'LCW_HOME' ? '/lcw' : e.name === 'HOME' ? '/home' : undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '4242' } }))
  on('settings.read', () => ({ value: {} }))
  on('fs.read', (_: any, e: any) => {
    if (e.path in files) return { value: files[e.path] }
    throw new Error('ENOENT')
  })
  on('fs.exists', (_: any, e: any) => ({ value: e.path in files }))
  on('fs.write', (_: any, e: any) => { files[e.path] = e.text; return { value: undefined } })
  on('fs.list', () => { throw new Error('ENOENT') })
  on('process.run', (_: any, e: any) => { runs.push([...e.argv]); return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } })
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('prompt.submit', (_: any, e: any) => { if (opts.drops) return { drop: 'a Stop stands' }; prompts.push(String(e.text)); return { text: e.text } })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('ui.toast', (_: any, e: any) => { toasts.push(e.text); return { value: undefined } })
  on('ui.notify', (_: any, e: any) => { notified.push(e.text); return { value: { isSent: true, channel: 'terminal_bell' } } })
  on('agent.list', () => ({ value: [] }))
  on('config.list', () => ({ value: [] }))
  on('state.get', (_: any, e: any) => ({ value: { value: kept[e.key], version: e.key in kept ? 1 : 0 } }))
  on('state.set', (_: any, e: any) => { kept[e.key] = e.value; return { value: { isSet: true, version: 2 } } })
  return { clock, runs, prompts, toasts, notified, files }
}

const start = ($: any) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
const lcwRuns = (runs: string[][]) => runs.filter((a) => a.includes('answer')).map((a) => a.slice(2))

test("a session's own ask raises the box under its name, and Later holds it only until the session next stops, with no second ring", async ($, on) => {
  const w = engine(on, asking())
  await start($)
  await w.clock.advance(2000)
  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: /LCW · Ada needs your answer/ })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /Which colour\?/ })).toBeDefined()
  await band.press({ key: 'banner:answer:later' })
  await w.clock.advance(4000)
  expect(await band.find({ type: 'Text', text: /Which colour\?/ })).toBeUndefined()

  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, reason: 'answer', turnId: 't1' } as any)
  await w.clock.advance(2000)
  expect(await band.find({ type: 'Text', text: /Which colour\?/ })).toBeDefined()
  expect(w.notified).toEqual(['Which colour?'])
  await band.unmount()
})

test('in a low window the session\'s box takes its short form, the question and its buttons without what each means', async ($, on) => {
  const w = engine(on, asking())
  await start($)
  await w.clock.advance(2000)
  const full = await $.ui.mount(BAND)
  expect(await full.find({ type: 'Text', text: /like the logo/ })).toBeDefined()
  await full.unmount()
  const low = await $.ui.mount({ ...BAND, props: { ...BAND.props, maxRows: 8 } })
  expect(await low.find({ type: 'Text', text: /Which colour\?/ })).toBeDefined()
  expect(await low.find({ type: 'Text', text: /like the logo/ })).toBeUndefined()
  await low.press({ key: 'banner:answer:a' })
  expect(lcwRuns(w.runs)).toEqual([['answer', '1', 'Blue: like the logo', '--pressed', '--own', '--session', 's1']])
  await low.unmount()
})

test('in a window with 3 rows for the box the question stands in its border, over buttons that do what they did', async ($, on) => {
  const { options, ...bare } = COLOUR
  const w = engine(on, asking({ '/lcw/asks/s1.json': JSON.stringify([bare, { last: 4 }]) }))
  await start($)
  await w.clock.advance(2000)
  const low = await $.ui.mount({ ...BAND, props: { ...BAND.props, maxRows: 4, bodyColumns: 80 } })
  expect(await low.find({ type: 'Text', text: /◆ LCW · Which colour\?/ })).toBeDefined()
  await low.press({ key: 'banner:answer:later' })
  await w.clock.advance(4000)
  expect(await low.find({ type: 'Text', text: /Which colour\?/ })).toBeUndefined()
  await low.unmount()
})

test('a press records the answer for the session and tells it which ask was answered, with what', async ($, on) => {
  const w = engine(on, asking())
  await start($)
  await w.clock.advance(2000)
  const band = await $.ui.mount(BAND)
  await band.press({ key: 'banner:answer:a' })
  expect(lcwRuns(w.runs)).toEqual([['answer', '1', 'Blue: like the logo', '--pressed', '--own', '--session', 's1']])
  expect(w.prompts.length).toBe(1)
  expect(w.prompts[0]).toContain('answered ask 1, "Which colour?"')
  expect(w.prompts[0]).toContain('"Blue: like the logo"')
  await band.unmount()
})

test('a press that sends the session a prompt drops the compaction it had asked for', async ($, on) => {
  const w = engine(on, asking({ '/lcw/compact/s1.json': JSON.stringify({ step: 'do X', at: NOW - 1000 }) }))
  let compacts = 0
  on('session.compact', () => { compacts++; return { messages: [] } })
  await start($)
  await w.clock.advance(2000)
  const band = await $.ui.mount(BAND)
  await band.press({ key: 'banner:answer:a' })
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, reason: 'answer', turnId: 't1' } as any)
  await w.clock.advance(1000)
  expect(compacts).toBe(0)
  await band.unmount()
})

test('where the session cannot be told of a press, a toast says what to type', async ($, on) => {
  const w = engine(on, asking(), { drops: true })
  await start($)
  await w.clock.advance(2000)
  const band = await $.ui.mount(BAND)
  await band.press({ key: 'banner:answer:a' })
  expect(w.toasts.join('\n')).toMatch(/Type "[^"]*ask 1[^"]*Blue: like the logo[^"]*"/)
  await band.unmount()
})

test("the session's box over a run's card leaves the card naming the run's ask of the same number", async ($, on) => {
  const w = engine(on, asking({
    '/lcw/sessions/s1.json': JSON.stringify({ runDir: RUN, billing: 'subscription' }),
    [RUN + '/state.json']: JSON.stringify({ id: 'r1', name: 'export-csv', status: 'running', stage: 'Build', stageSince: NOW - 60000, driver: 's1', tasks: [], asks: [{ n: 1, text: 'Which remote?', at: NOW - 5000 }] }),
  }))
  await start($)
  await w.clock.advance(2000)
  const band = await $.ui.mount(BAND)
  await band.press({ key: 'banner:answer:later' })
  await w.clock.advance(2000)
  expect(await band.find({ type: 'Text', text: /Which colour\?/ })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /Which remote\?/ })).toBeDefined()
  await band.unmount()
})
