import { expect, mock } from 'claude-code/testing'
import { test } from './kit'

// The outside checks as the mod runs them: when one is asked for, how its reading reaches the orchestrator, a point
// made twice, stuck work and the offer of a Whip, and that a session which drives no run does none of it.

const NOW = Date.parse('2026-12-01T12:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN
const RUN = '/lcw/repos/shop-1/runs/r1'
const OUT = RUN + '/outside'
const BAND = {
  plugin: 'lcw', surface: 'terminal', component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: 100, scroll: { offset: 0, bodyRows: 39 }, view: {} },
} as const
const iso = (ago: number) => new Date(NOW - ago).toISOString()
const json = JSON.stringify
const state = (over: object = {}) => json({
  id: 'r1', name: 'export-csv', status: 'running', stage: 'Build', stageSince: NOW - HOUR, createdAt: NOW - HOUR, driver: 's1', repoRoot: '/repo', asks: [], tasks: [], ...over,
})
const point = (id: string, over: object = {}) => ({ id, n: Number(id.slice(1)), text: `Point ${id}.`, again: null, person: null, answer: null, ...over })
const check = (n: number, ago: number, over: object = {}) => ({ n, kind: 'check', startedAt: iso(ago), endedAt: iso(ago - MIN), ok: true, ledgerBytes: 0, ...over })
const TWICE = { checks: [check(1, 3 * HOUR), check(2, HOUR)], points: [point('P1'), point('P2', { again: 'P1', text: 'Stop polishing the import screen.' })], ready: [] }
const WHIP = json({ session: 'w', pid: 77 })

type World = { files?: Record<string, string>; draft?: string; drop?: boolean; env?: Record<string, string>; fails?: (argv: string[]) => boolean; on?: (argv: string[], put: (path: string, text: string) => void) => string | void }

function engine(on: any, w: World = {}) {
  const clock = mock.clock(on, { now: NOW })
  const files: Record<string, string> = {
    '/lcw/sessions/s1.json': json({ runDir: RUN, billing: 'subscription' }),
    [RUN + '/state.json']: state(),
    [RUN + '/ledger.md']: `- ${iso(HOUR)} task T1: running\n`,
    [RUN + '/mod-alive']: String(NOW),
    ...w.files,
  }
  const times: Record<string, number> = {}
  let changes = 0
  const put = (path: string, text: string) => { files[path] = text; times[path] = clock.now() + ++changes / 1000 }
  const did = { runs: [] as string[][], prompts: [] as { text: string; asUser?: boolean }[], reads: [] as string[] }
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: 'macos' } }))
  on('env.get', (_: any, e: any) => ({ value: { LCW_HOME: '/lcw', TERM_PROGRAM: 'Apple_Terminal', ...w.env }[e.name as string] }))
  on('settings.read', () => ({ value: {} }))
  on('fs.read', (_: any, e: any) => { did.reads.push(e.path); if (e.path in files) return { value: files[e.path] }; throw new Error('ENOENT') })
  on('fs.write', (_: any, e: any) => { put(e.path, e.text); return { value: undefined } })
  on('fs.exists', (_: any, e: any) => ({ value: e.path in files }))
  on('fs.list', (_: any, e: any) => {
    const kids = new Map<string, string>()
    for (const p of Object.keys(files)) {
      if (!p.startsWith(e.path + '/')) continue
      const [name = '', ...more] = p.slice(e.path.length + 1).split('/')
      kids.set(name, more.length ? 'dir' : 'file')
    }
    if (!kids.size) throw new Error('ENOENT')
    return { value: [...kids].map(([name, kind]) => ({ name, kind, isLink: false, size: kind === 'dir' ? 0 : files[`${e.path}/${name}`]!.length, mtimeMs: times[`${e.path}/${name}`] ?? NOW })) }
  })
  on('process.run', (_: any, e: any) => {
    const argv: string[] = [...e.argv]
    did.runs.push(argv)
    if (w.fails?.(argv)) return { value: { exitCode: 1, stdout: '', stderr: 'no' } }
    const said = w.on?.(argv, put)
    if (said) return { value: { exitCode: 0, stdout: said, stderr: '' } }
    if (argv[0] === 'ps') return { value: { exitCode: 0, stdout: 'claude', stderr: '' } }
    if (argv.includes('handed')) {
      const record = JSON.parse(files[OUT + '/outside.json']!)
      put(OUT + '/outside.json', json({ ...record, ready: record.ready.filter((n: number) => String(n) !== argv[4]) }))
    }
    return { value: { exitCode: 0, stdout: '', stderr: '' } }
  })
  on('prompt.submit', (_: any, e: any) => { did.prompts.push({ text: String(e.text), asUser: e.origin?.asUser }); return w.drop ? { drop: 'a Stop stands' } : { text: e.text } })
  on('prompt.read', () => ({ value: { text: w.draft ?? '', cursor: 0 } }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('agent.list', () => ({ value: [] }))
  on('agent.limits', () => ({ value: { concurrent: 80, depth: 5 } }))
  on('config.list', () => ({ value: [] }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
  const calls = (...words: string[]) => did.runs.filter((a) => a[1]?.endsWith('/scripts/lcw.mjs') && words.every((x, i) => a[2 + i] === x))
  const kept = () => JSON.parse(files[OUT + '/worked.json'] ?? '{}')
  return { clock, did, files, put, calls, kept }
}
const start = ($: any) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
const turn = ($: any) => $.turn.start({ text: '', turnId: 't' } as any)
const endTurn = ($: any) => $.turn.complete({ answer: '', durationMs: 5, isAborted: false, reason: 'aborted', turnId: 't' } as any)
const type = ($: any, text: string, origin: object = { kind: 'composer' }) => $.prompt.submit({ text, wait: false, origin } as any)
const worked = (over: object) => ({ [OUT + '/worked.json']: json({ ms: 0, given: [], stuck: [], ...over }) })

// The clock and the check

test('two hours at work ask for a check once, and one that did not start is not asked for again at once', async ($, on) => {
  const e = engine(on, { files: worked({ ms: 2 * HOUR - 20_000 }) })
  await start($)
  await turn($)
  await e.clock.advance(10_000)
  expect(e.calls('outside', 'check')).toEqual([])
  await e.clock.advance(3 * MIN)
  expect(e.calls('outside', 'check').map((a) => a.slice(4))).toEqual([['--why', '2 hours at work', '--session', 's1']])
})

test('a check asked for before a restart is asked for again only when 20 minutes have gone by', async ($, on) => {
  const e = engine(on, { files: worked({ ms: 3 * HOUR, triedAt: NOW - 19 * MIN, complaintAt: NOW - 20 * MIN }) })
  await start($)
  await e.clock.advance(45_000)
  expect(e.calls('outside', 'check').length).toBe(0)
  await e.clock.advance(30_000)
  expect(e.calls('outside', 'check').length).toBe(1)
})

test('a complaint made after a check was asked for asks for one without waiting', async ($, on) => {
  const e = engine(on, { files: worked({ triedAt: NOW - 5 * MIN, complaintAt: NOW - MIN }) })
  await start($)
  await e.clock.advance(45_000)
  expect(e.calls('outside', 'check').length).toBe(1)
})

test('time counts only while a turn or an agent runs, is saved, and starts again at a check', async ($, on) => {
  const e = engine(on, { files: worked({ ms: HOUR }) })
  await start($)
  await e.clock.advance(MIN)
  expect(e.kept().ms).toBe(HOUR)
  await turn($)
  await e.clock.advance(MIN)
  expect(e.kept().ms).toBeGreaterThanOrEqual(HOUR + 25_000)
  expect(e.kept().ms).toBeLessThanOrEqual(HOUR + MIN)
  e.put(OUT + '/outside.json', json({ checks: [{ ...check(1, 0), startedAt: new Date(e.clock.now()).toISOString(), ledgerBytes: 1e6 }], points: [], ready: [] }))
  await e.clock.advance(5000)
  expect(e.kept().ms).toBe(0)
  expect(e.kept().n).toBe(1)
})

test('a paused run is not at work and gets no check, and a reading waits until it goes on', async ($, on) => {
  const e = engine(on, { files: { ...worked({ ms: 3 * HOUR }), [RUN + '/state.json']: state({ status: 'paused', pausedReason: 'human' }), [OUT + '/outside.json']: json({ checks: [], points: [], ready: [1] }), [OUT + '/1.reading.md']: 'Stop polishing.' } })
  await start($)
  await turn($)
  await e.clock.advance(MIN)
  expect(e.kept().ms).toBe(3 * HOUR)
  await endTurn($)
  await e.clock.advance(MIN)
  expect(e.calls('outside')).toEqual([])
  expect(e.did.prompts).toEqual([])
  e.put(RUN + '/state.json', state())
  await e.clock.advance(10_000)
  expect(e.did.prompts.length).toBe(1)
})

test('a complaint the person typed asks for a check; the same words from a plugin do not', async ($, on) => {
  const e = engine(on)
  await start($)
  await e.clock.advance(6000)
  await type($, 'why is this taking so long?', { kind: 'plugin', name: 'other', asUser: true })
  await type($, 'carry on')
  await e.clock.advance(10_000)
  expect(e.calls('outside', 'check')).toEqual([])
  await type($, 'why is this taking so long?')
  await e.clock.advance(10_000)
  expect(e.calls('outside', 'check').length).toBe(1)
  expect(e.kept().complaintAt).toBeGreaterThan(NOW)
})

test('where Claude Code was too old, a session tries one check at its start', async ($, on) => {
  const e = engine(on, { files: { [OUT + '/outside.json']: json({ checks: [], points: [], ready: [], off: 'too old' }), ...worked({ ms: 3 * HOUR }) } })
  await start($)
  await e.clock.advance(2 * MIN)
  expect(e.calls('outside', 'check').length).toBe(1)
})

test('a session that drives no run looks at nothing and starts nothing', async ($, on) => {
  const e = engine(on, { files: { ...worked({ ms: 3 * HOUR }), [OUT + '/outside.json']: json({ ...TWICE, ready: [1] }), [OUT + '/1.reading.md']: 'x', [RUN + '/state.json']: state({ driver: 'another', createdAt: NOW - 9 * HOUR }) } })
  await start($)
  await type($, 'why is this taking so long?')
  await turn($)
  await e.clock.advance(2 * MIN)
  expect(e.did.reads.filter((p) => p.includes('/outside') || p.includes('whip-offer') || p.includes('stuck.json'))).toEqual([])
  expect(e.did.runs.filter((a) => a.includes('outside') || a.includes('stuck') || a[0] === 'ps' && a.includes('77'))).toEqual([])
  expect(e.did.prompts.length).toBe(1)
})

// A reading

const READY = { checks: [check(1, 2 * MIN, { ledgerBytes: 1e6 })], points: [point('P1')], ready: [1] }
const READING = 'Stop polishing.\n\nThey said "just ship it" twice.'

test('a reading reaches the orchestrator once, word for word, when no turn runs', async ($, on) => {
  const e = engine(on, { files: { [OUT + '/outside.json']: json(READY), [OUT + '/1.reading.md']: READING } })
  await start($)
  await turn($)
  await e.clock.advance(20_000)
  expect(e.did.prompts).toEqual([])
  await endTurn($)
  await e.clock.advance(2 * MIN)
  expect(e.did.prompts.length).toBe(1)
  expect(e.did.prompts[0]!.text).toContain(READING)
  expect(e.did.prompts[0]!.text).toContain('P1: Point P1.')
  expect(e.did.prompts[0]!.asUser).toBeUndefined()
  expect(e.calls('outside', 'handed').map((a) => a[4])).toEqual(['1'])
})

test('a reading is not sent over what the person is typing', async ($, on) => {
  const e = engine(on, { draft: 'wait, how', files: { [OUT + '/outside.json']: json(READY), [OUT + '/1.reading.md']: READING } })
  await start($)
  await e.clock.advance(MIN)
  expect(e.did.prompts).toEqual([])
})

test('a reading whose handing over could not be recorded is not sent again', async ($, on) => {
  const e = engine(on, { fails: (a) => a.includes('handed'), files: { [OUT + '/outside.json']: json(READY), [OUT + '/1.reading.md']: READING } })
  await start($)
  await e.clock.advance(2 * MIN)
  expect(e.did.prompts.length).toBe(1)
  expect(e.kept().given).toEqual([1])
})

test('after a restart, a reading sent already is only recorded, and one not sent yet is sent', async ($, on) => {
  const e = engine(on, { files: { ...worked({ given: [1] }), [OUT + '/outside.json']: json({ ...READY, ready: [1, 2] }), [OUT + '/1.reading.md']: READING, [OUT + '/2.reading.md']: 'The second one.' } })
  await start($)
  await e.clock.advance(2 * MIN)
  expect(e.did.prompts.length).toBe(1)
  expect(e.did.prompts[0]!.text).toContain('The second one.')
  expect(e.calls('outside', 'handed').map((a) => a[4]).sort()).toEqual(['1', '2'])
})

test('two readings go one at a time: the second waits for the turn of the first to end', async ($, on) => {
  const e = engine(on, { files: { [OUT + '/outside.json']: json({ ...READY, ready: [1, 2] }), [OUT + '/1.reading.md']: READING, [OUT + '/2.reading.md']: 'The second one.' } })
  await start($)
  await e.clock.advance(6000)
  expect(e.did.prompts.length).toBe(1)
  await turn($)
  await e.clock.advance(MIN)
  expect(e.did.prompts.length).toBe(1)
  await endTurn($)
  await e.clock.advance(10_000)
  expect(e.did.prompts.length).toBe(2)
})

// A point made twice

test('a point made twice is put to the person, and stopping it goes to the session as their own reply', async ($, on) => {
  const e = engine(on, { files: { [OUT + '/outside.json']: json(TWICE) } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(10_000)
  expect(await band.find({ type: 'Text', text: /Stop polishing the import screen/ })).toBeDefined()
  await band.press({ key: 'banner:saidtwice:stop' })
  await e.clock.advance(1000)
  expect(e.calls('outside', 'settle').map((a) => a.slice(4, 7))).toEqual([['P2', 'stop', '--pressed']])
  expect(e.did.prompts.length).toBe(1)
  expect(e.did.prompts[0]!.asUser).toBe(true)
  await band.unmount()
})

test('a "Stop that work" that does not reach the session is not settled, and the box stays to be pressed again', async ($, on) => {
  const world: World = { files: { [OUT + '/outside.json']: json(TWICE) }, drop: true }
  const e = engine(on, world)
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(10_000)
  await band.press({ key: 'banner:saidtwice:stop' })
  await e.clock.advance(1000)
  expect(e.calls('outside', 'settle')).toEqual([])
  await turn($)
  await band.press({ key: 'banner:saidtwice:stop' })
  await e.clock.advance(1000)
  expect(e.calls('outside', 'settle')).toEqual([])
  world.drop = false
  await band.press({ key: 'banner:saidtwice:stop' })
  await e.clock.advance(1000)
  expect(e.calls('outside', 'settle').length).toBe(1)
  await band.unmount()
})

test('with a Whip open, a point made twice is left to it', async ($, on) => {
  const e = engine(on, { files: { '/lcw/whip.json': WHIP, [OUT + '/outside.json']: json(TWICE) } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(10_000)
  expect(await band.find({ type: 'Text', text: /Stop polishing/ })).toBeUndefined()
  await band.unmount()
})

// A Whip at its own usage mark wakes nobody, so nothing is left to it.
const RESTING = { '/lcw/whip.json': WHIP, '/lcw/whip/next.json': json({ card: { resting: true } }) }

test('with a resting Whip, a point made twice is shown here', async ($, on) => {
  const e = engine(on, { files: { ...RESTING, [OUT + '/outside.json']: json(TWICE) } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(10_000)
  expect(await band.find({ type: 'Text', text: /Stop polishing/ })).toBeDefined()
  await band.unmount()
})

test('the line of a long run is on its card', async ($, on) => {
  const e = engine(on, { files: { [OUT + '/outside.json']: json({ checks: [], points: [], ready: [], whole: { at: iso(HOUR), line: 'Day 3: good work, two pieces left.' } }) } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(10_000)
  expect(await band.find({ type: 'Text', text: /Day 3: good work/ })).toBeDefined()
  await band.unmount()
})

// Stuck work

const LONG = { [RUN + '/state.json']: state({ stageSince: NOW - 4 * HOUR, createdAt: NOW - 4 * HOUR }) }
const marked = (argv: string[], put: (path: string, text: string) => void) => {
  if (argv[2] !== 'stuck') return
  const key = `run:staying:Build:${NOW - 4 * HOUR}`
  put(RUN + '/stuck.json', json({ seen: { [key]: { at: iso(0), lasted: 4 * HOUR } }, marks: [{ key, kind: 'staying', wave: null, text: 'It has been in Build for 4 h.', at: iso(0) }] }))
  return 'It has been in Build for 4 h.\n'
}

test('a run found wandering is told so, and only then does its card say it was', async ($, on) => {
  const record = { ...READY, checks: [check(1, 2 * MIN, { ledgerBytes: 1e6, wandering: 'three rewrites of one screen' })],
    whole: { at: iso(MIN), n: 1, line: 'Day 3: wandering. I told it to finish.', wandering: 'three rewrites of one screen' } }
  const world: World = { files: { [OUT + '/outside.json']: json(record), [OUT + '/1.reading.md']: READING }, draft: 'half a sent' }
  const e = engine(on, world)
  await start($)
  const band = await $.ui.mount(BAND)
  const said = () => band.find({ type: 'Text', text: /I told it to finish/ })
  await e.clock.advance(10_000)
  expect(await said()).toBeUndefined()
  world.draft = ''
  await e.clock.advance(2 * MIN)
  expect(e.did.prompts[0]!.text).toContain('wandering: three rewrites of one screen')
  expect(await said()).toBeDefined()
  await band.unmount()
})

test('stuck work is looked at once and told to the orchestrator when no Whip is open', async ($, on) => {
  const e = engine(on, { files: LONG, on: marked })
  await start($)
  await e.clock.advance(3 * MIN)
  expect(e.calls('stuck').length).toBe(1)
  expect(e.did.prompts.length).toBe(1)
  expect(e.did.prompts[0]!.text).toContain('It has been in Build for 4 h.')
  expect(e.did.prompts[0]!.text).toContain('Ship now')
})

test('with a Whip open, stuck work is recorded and the orchestrator is told nothing', async ($, on) => {
  const e = engine(on, { files: { ...LONG, '/lcw/whip.json': WHIP }, on: marked })
  await start($)
  await e.clock.advance(3 * MIN)
  expect(e.calls('stuck').length).toBe(1)
  expect(e.did.prompts).toEqual([])
})

test('with a resting Whip, stuck work is told to the orchestrator', async ($, on) => {
  const e = engine(on, { files: { ...LONG, ...RESTING }, on: marked })
  await start($)
  await e.clock.advance(3 * MIN)
  expect(e.did.prompts.length).toBe(1)
  expect(e.did.prompts[0]!.text).toContain('It has been in Build for 4 h.')
})

test('a merge found on GitHub wakes nobody by itself', async ($, on) => {
  const e = engine(on, { files: LONG, on: (argv, put) => { if (marked(argv, put)) return 'Wave 2 was merged on GitHub.\n' } })
  await start($)
  await e.clock.advance(3 * MIN)
  expect(e.calls('stuck').length).toBe(1)
  expect(e.did.prompts).toEqual([])
})

test('a look at stuck work that fails is not tried every minute, and nothing is said', async ($, on) => {
  const e = engine(on, { files: LONG, fails: (a) => a[2] === 'stuck' })
  await start($)
  await e.clock.advance(4 * MIN)
  expect(e.calls('stuck').length).toBe(1)
  expect(e.did.prompts).toEqual([])
})

// The offer of a Whip

const OLD = { [RUN + '/state.json']: state({ createdAt: NOW - 6 * HOUR }), ...worked({ triedAt: NOW }), [RUN + '/stuck.json']: json({ seen: { old: { at: iso(0), lasted: 6 * HOUR } }, marks: [] }) }
const another = (n: number) => ({ [`/lcw/repos/other-${n}/runs/x/state.json`]: json({ id: 'x', status: 'running', driver: 'o' + n }), [`/lcw/repos/other-${n}/runs/x/mod-alive`]: String(NOW) })
const SHARED = '/lcw/whip-offer.json'
const offered = (band: any) => band.find({ type: 'Text', text: /No Whip is running/ })

test('a run past five hours is offered a Whip, and Not now holds for it over a restart', async ($, on) => {
  const e = engine(on, { files: OLD })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(20_000)
  expect(await offered(band)).toBeDefined()
  await band.press({ key: 'banner:whipoffer:later' })
  await e.clock.advance(2 * MIN)
  expect(await offered(band)).toBeUndefined()
  expect(e.kept().offered).toBe(true)
  expect(JSON.parse(e.files[SHARED]!).claim).toBe(null)
  expect(e.did.runs.some((a) => a[0] === 'osascript')).toBe(false)
  await band.unmount()
})

test('a run whose offer was answered before a restart is offered none', async ($, on) => {
  const e = engine(on, { files: { ...OLD, ...worked({ triedAt: NOW, offered: true }) } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(MIN)
  expect(await offered(band)).toBeUndefined()
  await band.unmount()
})

test('while another session shows the offer this one does not; once that session is gone, it does', async ($, on) => {
  const e = engine(on, { files: { ...OLD, [SHARED]: json({ claim: { session: 's2', at: NOW - MIN } }) } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(90_000)
  expect(await offered(band)).toBeUndefined()
  await e.clock.advance(2 * MIN)
  expect(await offered(band)).toBeDefined()
  await band.unmount()
})

test('with a Whip open, even one resting, none is offered', async ($, on) => {
  const e = engine(on, { files: { ...OLD, ...RESTING } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(30_000)
  expect(await offered(band)).toBeUndefined()
  await band.unmount()
})

test('three runs at work bring the offer, and Not now to it is kept for every session', async ($, on) => {
  const e = engine(on, { files: { ...another(1), ...another(2) } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(20_000)
  expect(await band.find({ type: 'Text', text: /You have 3 sessions working/ })).toBeDefined()
  await band.press({ key: 'banner:whipoffer:later' })
  expect(JSON.parse(e.files[SHARED]!).several).toBe(true)
  await band.unmount()
})

test('Not now to several runs lapses once fewer than three are at work', async ($, on) => {
  const e = engine(on, { files: { ...another(1), [SHARED]: json({ several: true }) } })
  await start($)
  await e.clock.advance(20_000)
  expect(JSON.parse(e.files[SHARED]!).several).toBe(false)
})

test('Start the Whip opens it in the repository, and only at the press', async ($, on) => {
  const e = engine(on, { files: OLD })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(20_000)
  const opened = () => e.did.runs.filter((a) => a[0] === 'osascript')
  expect(opened()).toEqual([])
  await band.press({ key: 'banner:whipoffer:start' })
  await e.clock.advance(5000)
  expect(opened().length).toBe(1)
  expect(opened()[0]!.at(-1)).toBe(`cd '/repo' && claude "/lcw:whip"`)
  expect(await offered(band)).toBeUndefined()
  // no other session offers a second one while this Whip is still opening
  await e.clock.advance(90_000)
  expect(JSON.parse(e.files[SHARED]!).claim?.session).toBe('s1')
  await band.unmount()
})

test('a Whip opened by hand while the offer shows is not opened a second time', async ($, on) => {
  const e = engine(on, { files: OLD })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(20_000)
  e.put('/lcw/whip.json', WHIP)
  await band.press({ key: 'banner:whipoffer:start' })
  await e.clock.advance(5000)
  expect(e.did.runs.filter((a) => a[0] === 'osascript')).toEqual([])
  expect(await offered(band)).toBeUndefined()
  await band.unmount()
})

test('where the Whip cannot be opened, the box says what to type', async ($, on) => {
  const e = engine(on, { files: OLD, fails: (a) => a[0] === 'osascript' })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(20_000)
  await band.press({ key: 'banner:whipoffer:start' })
  await e.clock.advance(5000)
  expect(await band.find({ type: 'Text', text: /type \/whip/ })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /Start the Whip/ })).toBeUndefined()
  await band.unmount()
})

test('a terminal LCW does not know is told what to type from the start', async ($, on) => {
  const e = engine(on, { files: OLD, env: { TERM_PROGRAM: 'vscode' } })
  await start($)
  const band = await $.ui.mount(BAND)
  await e.clock.advance(20_000)
  expect(await band.find({ type: 'Text', text: /type \/whip/ })).toBeDefined()
  await band.unmount()
})
