import { expect, mock } from 'claude-code/testing'
import { test } from './kit'

// The Whip as the mod runs it: the look once a minute, the wake, the nudge, the push and the reset, and that a session
// which is not the Whip does none of it.

const NOW = Date.parse('2026-12-01T12:00:00Z')
const BAND = {
  plugin: 'lcw', surface: 'terminal', component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: 100, scroll: { offset: 0, bodyRows: 39 }, view: {} },
} as const
const WAKE = { id: 7, kinds: ['waiting'], text: 'LCW Whip, 12:00. Something.' }
const CARD = { at: NOW, sessions: [{ id: 'a', name: 'Shop importer', stage: 'Review', tone: 'ok', says: '3 agents at work' }] }

type World = { whip?: Record<string, unknown>; next?: Record<string, unknown>; draft?: string; agents?: Record<string, unknown>[]; memory?: string; onCompact?: (instructions: string) => Promise<void> }

function engine(on: any, w: World = {}) {
  const clock = mock.clock(on, { now: NOW })
  const files: Record<string, string> = {
    '/lcw/sessions/s1.json': JSON.stringify({ billing: 'subscription' }),
    ...(w.whip ? { '/lcw/whip.json': JSON.stringify({ session: 's1', ...w.whip }) } : {}),
    '/lcw/whip/next.json': JSON.stringify({ card: CARD, ...w.next }),
  }
  const times: Record<string, number> = {}
  const did = { runs: [] as string[], prompts: [] as string[], sent: [] as any[], pushes: [] as string[], commands: [] as string[], compacted: [] as any[] }
  const put = (path: string, value: unknown) => { files[path] = JSON.stringify(value); times[path] = clock.now() + Object.keys(times).length + 1 }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: 'macos' } }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'LCW_HOME' ? '/lcw' : undefined }))
  on('settings.read', () => ({ value: {} }))
  on('fs.read', (_: any, e: any) => { if (e.path in files) return { value: files[e.path] }; throw new Error('ENOENT') })
  on('fs.write', (_: any, e: any) => { files[e.path] = e.text; return { value: undefined } })
  on('fs.exists', (_: any, e: any) => ({ value: e.path in files }))
  on('fs.list', (_: any, e: any) => {
    const own = Object.keys(files).filter((p) => p.startsWith(e.path + '/') && !p.slice(e.path.length + 1).includes('/'))
    if (!own.length) throw new Error('ENOENT')
    return { value: own.map((p) => ({ name: p.slice(e.path.length + 1), kind: 'file', size: files[p]!.length, isLink: false, mtimeMs: times[p] ?? NOW - 1000 })) }
  })
  on('process.run', (_: any, e: any) => {
    const at = e.argv.indexOf('whip')
    if (at > 0) {
      const [name, ...args] = e.argv.slice(at + 1, e.argv.indexOf('--session'))
      did.runs.push([name, ...args].join(' '))
      const record = JSON.parse(files['/lcw/whip.json'] ?? '{}')
      if (name === 'woke') put('/lcw/whip/next.json', { card: CARD, wake: null })
      if (name === 'mark') put('/lcw/whip.json', { ...record, nudges: record.nudges.map((n: any) => (String(n.n) === args[0] ? { ...n, state: args[1] } : n)) })
      if (name === 'pushed') put('/lcw/whip.json', { ...record, calls: record.calls.map((c: any) => ({ ...c, pushedAt: 1 })) })
      if (name === 'memory') return { value: { exitCode: 0, stdout: w.memory ?? 'You are the Whip.', stderr: '' } }
    }
    return { value: { exitCode: 0, stdout: e.argv.includes('where') ? JSON.stringify({ key: 'r' }) : '', stderr: '' } }
  })
  on('prompt.submit', (_: any, e: any) => { did.prompts.push(String(e.text)); return { text: e.text } })
  on('prompt.read', () => ({ value: { text: w.draft ?? '', cursor: 0 } }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('agent.list', () => ({ value: w.agents ?? [] }))
  on('agent.limits', () => ({ value: { concurrent: 80, depth: 5 } }))
  on('config.list', () => ({ value: [] }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
  on('session.send', (_: any, e: any) => { did.sent.push({ to: e.to, text: e.text }); return { isDelivered: true } })
  on('session.compact', (_: any, e: any) => { did.compacted.push(e.instructions); return { messages: [{ role: 'user', text: 'a summary', toolUses: [] }] } })
  on('tool.call', { tool: 'PushNotification' }, (_: any, e: any) => { did.pushes.push(e.message); return { result: { message: e.message, pushSent: true } } })
  on('command.run', async (_: any, e: any) => { did.commands.push(`${e.command} ${e.args ?? ''}`.trim()); if (e.command === 'compact') await w.onCompact?.(e.args); return { text: '' } })
  return { clock, did, files, put }
}
const start = ($: any) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
const looks = (did: { runs: string[] }) => did.runs.filter((r) => r === 'look').length

test('a session that is not the Whip runs no look and is left as it is', async ($, on) => {
  const e = engine(on, { next: { wake: WAKE } })
  await start($)
  await e.clock.advance(180_000)
  e.put('/lcw/whip.json', { session: 'another', nudges: [{ n: 1, session: 'x', text: 'hi', state: 'queued' }] })
  await e.clock.advance(180_000)
  expect(e.did.runs).toEqual([])
  expect(e.did.sent).toEqual([])
  expect(e.did.prompts).toEqual([])
})

test('the Whip looks once a minute, with no turn of Claude\'s while nothing is new', async ($, on) => {
  const e = engine(on, { whip: {} })
  await start($)
  await e.clock.advance(300_000)
  expect(looks(e.did)).toBeGreaterThanOrEqual(5)
  expect(looks(e.did)).toBeLessThanOrEqual(6)
  expect(e.did.prompts).toEqual([])
  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: /Shop importer/ })).toBeDefined()
  await band.unmount()
})

test('what the look leaves wakes Claude once, when no turn runs', async ($, on) => {
  const e = engine(on, { whip: {}, next: { wake: WAKE } })
  await start($)
  await $.turn.start({ text: '', turnId: 't' } as any)
  await e.clock.advance(20_000)
  expect(e.did.prompts).toEqual([])
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, reason: 'answer', turnId: 't' } as any)
  await e.clock.advance(60_000)
  expect(e.did.prompts).toEqual([WAKE.text])
  expect(e.did.runs.filter((r) => r === 'woke 7').length).toBe(1)
})

test('nothing is sent over what the person is typing', async ($, on) => {
  const e = engine(on, { whip: {}, next: { wake: WAKE }, draft: 'how is' })
  await start($)
  await e.clock.advance(60_000)
  expect(e.did.prompts).toEqual([])
})

test('a nudge goes to its session by id, once, marked before it is sent', async ($, on) => {
  const e = engine(on, { whip: { nudges: [{ n: 3, session: 'shop', text: 'The Whip here.', state: 'queued', at: NOW }] } })
  await start($)
  await e.clock.advance(60_000)
  expect(e.did.sent.length).toBe(1)
  expect(e.did.sent[0].text).toBe('The Whip here.')
  expect(e.did.runs.filter((r) => r.startsWith('mark'))).toEqual(['mark 3 sending', 'mark 3 sent'])
})

test('the Whip\'s Claude writes to another session as any session can', async ($, on) => {
  const e = engine(on, { whip: {} })
  await start($)
  await e.clock.advance(10_000)
  expect((await $.session.send({ to: 'Shop importer', text: 'hello', origin: { kind: 'model' } } as any)).isDelivered).toBe(true)
  expect(e.did.sent).toEqual([{ to: 'Shop importer', text: 'hello' }])
})

test('a call shows its box and goes to the phone once', async ($, on) => {
  const e = engine(on, { whip: { calls: [{ n: 2, name: 'Shop importer', text: 'It is publishing a customer list.', state: 'open', push: true }] } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(60_000)
  expect(e.did.pushes).toEqual(['Shop importer: It is publishing a customer list.'])
  expect(await band.find({ type: 'Text', text: /The Whip calls you about/ })).toBeDefined()
  await band.press({ key: 'banner:whip:leave' })
  expect(e.did.runs.includes('answer 2 leave')).toBe(true)
  await band.unmount()
})

test('every wake starts from the Whip\'s memory, by no model; an ordinary compaction is left alone', async ($, on) => {
  let reset: any
  // as the engine does it: /compact raises session.compact through every hook
  const onCompact = async (instructions: string) => { reset = await $.session.compact({ instructions }) }
  const e = engine(on, { onCompact, whip: {}, next: { wake: WAKE }, memory: 'You are the Whip. Your rules.' })
  await start($)
  await e.clock.advance(30_000)
  expect(reset.messages[0].text).toBe('You are the Whip. Your rules.')
  expect(e.did.compacted).toEqual([])
  expect(e.did.prompts).toEqual([WAKE.text])
  const own = await $.session.compact({ instructions: 'lcw-whip-reset' })
  expect(own.messages![0]!.text).toBe('a summary')
  // the turn of that wake said something, so the next wake starts afresh too
  await $.turn.start({ text: '', turnId: 't' } as any)
  await $.turn.complete({ answer: '', durationMs: 5, isAborted: false, reason: 'answer', turnId: 't' } as any)
  e.put('/lcw/whip/next.json', { card: CARD, wake: { ...WAKE, id: 8, text: 'Again.' } })
  await e.clock.advance(30_000)
  expect(e.did.prompts).toEqual([WAKE.text, 'Again.'])
  expect(e.did.commands.filter((c) => c.startsWith('compact')).length).toBe(2)
})

test('a wake while an agent of the Whip\'s own is out keeps the conversation', async ($, on) => {
  const e = engine(on, { whip: {}, next: { wake: WAKE }, agents: [{ id: 'a1', description: 'why is it stuck', type: 'general-purpose', status: 'running', startTime: NOW, tokenCount: 5 }] })
  await start($)
  await e.clock.advance(30_000)
  expect(e.did.prompts).toEqual([WAKE.text])
  expect(e.did.commands.filter((c) => c.startsWith('compact'))).toEqual([])
})

test('a wake while the person is talking to the Whip keeps the conversation', async ($, on) => {
  const e = engine(on, { whip: {} })
  await start($)
  await $.prompt.submit({ text: 'leave the importer alone tonight', wait: false, origin: { kind: 'composer' } } as any)
  e.put('/lcw/whip/next.json', { card: CARD, wake: WAKE })
  await e.clock.advance(30_000)
  expect(e.did.prompts.at(-1)).toBe(WAKE.text)
  expect(e.did.commands.filter((c) => c.startsWith('compact'))).toEqual([])
})
