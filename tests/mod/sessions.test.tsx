import { expect, mock } from 'claude-code/testing'
import { test } from './kit'

// The list of open sessions: the command that shows and hides its pane, the looks while it is up, and none while it is not.

declare const setTimeout: (fn: (value?: unknown) => void, ms: number) => unknown

const NOW = Date.parse('2026-12-01T12:00:00Z')
const PANE = {
  plugin: 'lcw', surface: 'terminal', component: 'Pane', requestId: 'sessions',
  props: { title: 'Sessions', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const line = (more: Record<string, unknown> = {}) => ({ id: 's1', name: 'Shop: Luke', state: 'work', since: NOW, words: 'make the importer fast', files: null, agents: null, shells: null, ...more })

type World = { kept?: Record<string, any>; noRegister?: boolean; noOpen?: boolean; unplaced?: boolean; up?: boolean }

function engine(on: any, w: World = {}) {
  const clock = mock.clock(on, { now: NOW })
  const kept = w.kept ?? {}
  const did = { looks: [] as { at: number; quick: boolean }[], prompts: [] as string[], opened: [] as any[], commands: [] as string[], redraws: 0 }
  const pane = { up: !!w.up }
  // What the next look prints: null for a failed one; `slow` holds it until the test lets it go.
  const answer = { whole: { me: 's1', goals: [], lines: [line({ files: { list: ['src/importer.js'], more: 0 }, agents: 2, shells: 0 })] } as any, quick: { me: 's1', goals: [], lines: [line()] } as any, slow: false, go: [] as (() => void)[] }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: 's1' }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: 'linux' } }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'LCW_HOME' ? '/lcw' : undefined }))
  on('settings.read', () => ({ value: {} }))
  on('fs.read', () => { throw new Error('ENOENT') })
  on('fs.write', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: false }))
  on('fs.list', () => { throw new Error('ENOENT') })
  on('process.run', async (_: any, e: any) => {
    if (!e.argv.includes('sessions')) return { value: { exitCode: 0, stdout: '', stderr: '' } }
    const quick = e.argv.includes('--quick')
    did.looks.push({ at: clock.now() - NOW, quick })
    const seen = quick ? answer.quick : answer.whole
    if (answer.slow) await new Promise((r) => answer.go.push(() => r(undefined)))
    return { value: seen ? { exitCode: 0, stdout: JSON.stringify(seen), stderr: '' } : { exitCode: 1, stdout: '', stderr: 'no' } }
  })
  on('prompt.submit', (_: any, e: any) => { did.prompts.push(String(e.text)); return { text: e.text } })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('command.register', (_: any, e: any) => { if (w.noRegister) throw new Error('no commands here'); return { value: { command: e.name } } })
  on('command.run', (_: any, e: any) => { did.commands.push(e.command); return { text: 'the engine ran it' } })
  on('ui.open', (_: any, e: any) => { if (w.noOpen) throw new Error('no panes here'); did.opened.push(e); pane.up = true; return { value: w.unplaced ? { isPlaced: false, reason: 'no surface' } : { isPlaced: true } } })
  on('ui.close', () => { pane.up = false; return { value: undefined } })
  on('ui.panes', () => ({ value: pane.up ? [{ id: 'sessions', title: 'Sessions', isShown: true, isFocused: false, isPlaced: true }] : [] }))
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>the engine draws</Text> })
  on('ui.invalidate', () => { did.redraws++; return { value: undefined } })
  on('ui.toast', () => ({ value: undefined }))
  on('agent.list', () => ({ value: [] }))
  on('config.list', () => ({ value: [] }))
  on('state.get', (_: any, e: any) => ({ value: { value: kept[e.key], version: e.key in kept ? 1 : 0 } }))
  on('state.set', (_: any, e: any) => { kept[e.key] = e.value; return { value: { isSet: true, version: 2 } } })
  return { clock, did, pane, answer, kept }
}

const start = ($: any) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
const type = ($: any, command = 'sessions') => $.command.run({ command, args: '', origin: { kind: 'composer' } } as any)
async function shown($: any) {
  const ui = await $.ui.mount(PANE)
  const texts = await ui.findAll({ type: 'Text' })
  await ui.unmount()
  return texts.map((t: any) => t.text).join('\n')
}

test('the command opens the list and a second one closes it, with no turn and the keyboard left alone', async ($, on) => {
  const e = engine(on)
  await start($)
  expect((await type($)).text).toBe(undefined)
  expect(e.pane.up).toBe(true)
  expect(e.did.opened[0].focus).toBe(undefined)
  await e.clock.advance(100)
  expect(await shown($)).toContain('Shop: Luke')
  expect((await type($)).text).toBe(undefined)
  expect(e.pane.up).toBe(false)
  expect(await shown($)).toContain('the engine draws')
  expect(e.did.prompts).toEqual([])
  expect(e.did.commands).toEqual([])
})

test('while the list is closed nothing looks, however it was closed', async ($, on) => {
  const e = engine(on)
  await start($)
  await e.clock.advance(60_000)
  expect(e.did.looks).toEqual([])
  const closers = [
    () => type($),
    // a pane dropped with no word to the mod
    async () => { e.pane.up = false; await e.clock.advance(3000) },
    () => $.session.end({ reason: 'clear', sessionId: 's1' } as any),
  ]
  for (const close of closers) {
    await type($)
    await e.clock.advance(3000)
    await close()
    const before = e.did.looks.length
    await e.clock.advance(60_000)
    expect(e.did.looks.length).toBe(before)
    expect(e.pane.up).toBe(false)
  }
})

test('quick looks come every 3 s and a whole one every 20 s, the changed files kept between', async ($, on) => {
  const e = engine(on)
  e.answer.whole = { me: 's1', goals: [], lines: [line({ state: 'idle', files: { list: ['src/importer.js'], more: 0 }, agents: 0, shells: 0 })] }
  e.answer.quick = { me: 's1', goals: [], lines: [line({ state: 'idle' })] }
  await start($)
  await type($)
  await e.clock.advance(18_000)
  expect(e.did.looks.map((l) => l.quick)).toEqual([false, true, true, true, true, true, true])
  expect(await shown($)).toContain('1 changed file is not on main')
  await e.clock.advance(3000)
  expect(e.did.looks.at(-1)).toEqual({ at: 21_000, quick: false })
})

test('a session with agents at work stays at work through a quick look, which counts none', async ($, on) => {
  const e = engine(on)
  e.answer.quick = { me: 's1', goals: [], lines: [line({ state: 'idle' })] }
  await start($)
  await type($)
  await e.clock.advance(3000)
  const seen = await shown($)
  expect(seen).toContain('1 working')
  expect(seen).not.toContain('idle')
})

test('a look still out is not joined by another', async ($, on) => {
  const e = engine(on)
  await start($)
  e.answer.slow = true
  await type($)
  await e.clock.advance(9000)
  expect(e.did.looks.length).toBe(1)
  e.answer.slow = false
  e.answer.go.forEach((go) => go())
  await new Promise((r) => setTimeout(r, 20))
  await e.clock.advance(3000)
  expect(e.did.looks.length).toBe(2)
})

test('a look that fails keeps the last list and says it is older; a first one that fails says so', async ($, on) => {
  const e = engine(on)
  await start($)
  const { whole, quick } = e.answer
  e.answer.whole = e.answer.quick = null
  await type($)
  await e.clock.advance(100)
  const first = await shown($)
  expect(first).toMatch(/could not be read/)
  expect(first).not.toContain('Shop: Luke')
  Object.assign(e.answer, { whole, quick })
  await e.clock.advance(21_000)
  expect(await shown($)).not.toMatch(/earlier moment/)
  e.answer.quick = { lines: 'not a list' }
  await e.clock.advance(3000)
  const stale = await shown($)
  expect(stale).toMatch(/earlier moment/)
  expect(stale).toContain('Shop: Luke')
})

test('the pane is redrawn only when its rows change', async ($, on) => {
  const e = engine(on)
  await start($)
  await type($)
  await e.clock.advance(100)
  await shown($)
  const before = e.did.redraws
  await e.clock.advance(12_000)
  expect(e.did.redraws).toBe(before)
  e.answer.quick = { me: 's1', goals: [], lines: [line({ words: 'now the tests' })] }
  await e.clock.advance(3000)
  expect(e.did.redraws).toBe(before + 1)
})

test('a reload finds the pane still up and looks again', async ($, on) => {
  const e = engine(on, { up: true })
  await start($)
  await e.clock.advance(3000)
  expect(e.did.looks.length).toBe(2)
})

const pending = () => ({ carry: { shape: 'kept-1', value: { session: 's1', carry: { firstAt: NOW, kind: 'server_error', tries: 0, dueAt: NOW + 60_000 } } } })

test('looking at the list leaves a pending carry-on to be made', async ($, on) => {
  const e = engine(on, { kept: pending() })
  await start($)
  await type($)
  await $.prompt.submit({ text: '/sessions', wait: false, origin: { kind: 'composer' }, command: { name: 'sessions', args: '' } } as any)
  e.did.prompts.length = 0
  await e.clock.advance(120_000)
  expect(e.did.prompts.filter((p) => /connection was lost|server/i.test(p)).length).toBe(1)
})

test('another command of the person still takes over from a carry-on', async ($, on) => {
  const e = engine(on, { kept: pending() })
  await start($)
  await type($, 'model')
  await e.clock.advance(120_000)
  expect(e.did.prompts).toEqual([])
})

test('without command registration a command of that name is left to whoever has it', async ($, on) => {
  const e = engine(on, { noRegister: true })
  await start($)
  expect((await type($)).text).toBe('the engine ran it')
  expect(e.did.opened).toEqual([])
})

test('where no pane can be had the command says so and nothing looks', async ($, on) => {
  const e = engine(on, { noOpen: true })
  await start($)
  expect((await type($)).text).toMatch(/cannot be shown/)
  await e.clock.advance(60_000)
  expect(e.did.looks).toEqual([])
})

test('a pane that no surface draws is closed again', async ($, on) => {
  const e = engine(on, { unplaced: true })
  await start($)
  expect((await type($)).text).toMatch(/no surface/)
  expect(e.pane.up).toBe(false)
  await e.clock.advance(60_000)
  expect(e.did.looks).toEqual([])
})
