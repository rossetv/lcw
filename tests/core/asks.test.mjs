// The asks a session raises with no run: the command line that keeps them and the hooks that tell of and end them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ACTIVITY_HOOK, LIMIT_HOOK, begin, cli, makeRepo, tmp } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'
import { asksFile } from '../../lib/key.mjs'
import { changeAsks } from '../../scripts/lib/asks.mjs'

const WORDS_HOOK = path.join(path.dirname(LIMIT_HOOK), 'hook-words.mjs')
const env = { CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CONFIG_DIR: tmp('claude') }

/** A session with no run, in a repository of its own: its command line, its hooks and its open asks. */
function session(id = 'mine', { home = tmp('asks'), cwd = makeRepo(), transcript, file = transcript && `/t/${transcript}.jsonl` } = {}) {
  const run = (...args) => cli(args, { home, cwd, session: id, env })
  const ok = async (...args) => {
    const r = await run(...args)
    assert.equal(r.code, 0, `${args.join(' ')}: ${r.out}`)
    return r.out
  }
  const hook = async (script, more) => {
    const input = { session_id: id, cwd, ...(file ? { transcript_path: file } : {}), ...more }
    const r = await hookIn(script, { home, cwd, env, input: JSON.stringify(input) })
    assert.deepEqual([r.code, r.err], [0, ''])
    return r.out
  }
  const context = async (prompt) => {
    const out = await hook(LIMIT_HOOK, { hook_event_name: 'UserPromptSubmit', prompt })
    return out ? JSON.parse(out).hookSpecificOutput.additionalContext : ''
  }
  const asks = (name = id) => {
    try { return JSON.parse(fs.readFileSync(asksFile(home, name), 'utf8')).filter((a) => a.n) } catch { return [] }
  }
  return {
    home, cwd, run, ok, asks,
    says: context,
    stop: (more) => hook(ACTIVITY_HOOK, { hook_event_name: 'Stop', ...more }),
    fails: () => hook(ACTIVITY_HOOK, { hook_event_name: 'StopFailure', error: 'overloaded' }),
    compacted: () => hook(WORDS_HOOK, { hook_event_name: 'SessionStart', source: 'compact' }),
  }
}
const texts = (s) => s.asks().map((a) => a.text)
// a hook gets a prompt bare; the line that says who sent it is only in the transcript
const colleague = '<cross-session-message from="x">the build is done</cross-session-message>'
const headed = (text, name = 'lcw') => `The ${name} plugin sent a message:\n${text}`

/** A transcript that grows as Claude Code's does. */
function talk() {
  const file = path.join(tmp('talk'), 'mine.jsonl')
  const row = (type, more) => fs.appendFileSync(file, `${JSON.stringify({ type, timestamp: new Date().toISOString(), ...more })}\n`)
  row('assistant', { message: { content: [{ type: 'text', text: 'Which one?' }] } })
  return { file, row, human: (content, more) => row('user', { origin: { kind: 'human' }, message: { content }, ...more }) }
}
const TOLD = /the person wrote while you had/

test('with no run, ask keeps the question in the session\'s own file and answer closes it', async () => {
  const s = session()
  assert.equal(await s.ok('ask', 'Which', 'colour?'), 'ask 1\n')
  await s.ok('ask', 'Look at the mock', '--no-wait')
  await s.ok('ask', 'Which size?', '--a', 'Big: fills it', '--b', 'Small: fits', '--recommend', 'b')
  const [first, look, size] = s.asks()
  assert.deepEqual([first.n, first.text, first.nowait, typeof first.at], [1, 'Which colour?', undefined, 'number'])
  assert.deepEqual([look.n, look.nowait], [2, true])
  assert.deepEqual([size.recommend, size.options.map((o) => o.label)], ['b', ['Big', 'Small']])

  assert.equal(await s.ok('answer', '1', 'blue', '--pressed'), 'answered 1; 2 open\n')
  assert.deepEqual(s.asks().map((a) => a.n), [2, 3])
  assert.equal((await s.run('answer', '1', 'blue')).code, 1, 'no such ask')
  await s.ok('answer', '2', 'fine')
  await s.ok('answer', '3', 'big')
  assert.deepEqual(s.asks(), [])
  assert.ok(!fs.existsSync(`${s.home}/repos`), 'no run was made')
})

test('a number once given to a session is not given again, with no run, in a run or after it', async () => {
  const home = tmp('asks')
  const cwd = makeRepo()
  const s = session('s1', { home, cwd })
  fs.mkdirSync(`${home}/asks`, { recursive: true })
  fs.writeFileSync(asksFile(home, 's1'), JSON.stringify([{ n: 2, text: 'Kept by an older LCW?', at: 5 }]))
  await s.ok('answer', '2', 'yes')
  assert.equal(await s.ok('ask', 'Which colour?'), 'ask 3\n')
  await s.ok('answer', '3', 'blue')
  assert.doesNotMatch(await s.ok('sessions'), /waiting on the person/i, 'the file left behind holds no open ask')

  await begin('demo', { home, cwd })
  assert.equal(await s.ok('ask', 'Which name?'), 'ask 4\n')
  await s.ok('answer', '4', 'the till')
  assert.equal(await s.ok('ask', 'Which size?'), 'ask 5\n')
  await s.ok('answer', '5', 'big')
  await s.ok('stop')
  assert.equal(await s.ok('ask', 'And now?'), 'ask 6\n')
})

test('a run keeps the highest number it gave for the next session on it, and one kept by an older LCW counts from its open asks', async () => {
  const home = tmp('asks')
  const run = await begin('demo', { home, cwd: makeRepo() })
  const file = `${run.dir}/state.json`
  const put = (change) => { fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8'))))); fs.rmSync(`${home}/asks`, { recursive: true, force: true }) }
  put(({ lastAsk, ...s }) => ({ ...s, asks: [{ n: 4, text: 'Which name?', at: 5, waiting: 0 }] }))
  await run.cli('ask', 'Which size?')
  await run.cli('answer', '4', 'the till')
  await run.cli('answer', '5', 'big')
  put((s) => s)
  await run.cli('ask', 'Which shape?')
  assert.deepEqual(run.state().asks.map((a) => a.n), [6])
})

test('a session known by several names keeps the highest number of them all in the one file left', () => {
  const was = process.env.LCW_HOME
  process.env.LCW_HOME = tmp('asks')
  try {
    fs.mkdirSync(`${process.env.LCW_HOME}/asks`)
    fs.writeFileSync(asksFile(process.env.LCW_HOME, 'one'), JSON.stringify([{ n: 1, text: 'a' }, { last: 2 }]))
    fs.writeFileSync(asksFile(process.env.LCW_HOME, 'two'), JSON.stringify([{ last: 7 }]))
    assert.deepEqual(changeAsks(['one', 'two'], () => []), [])
    assert.deepEqual(JSON.parse(fs.readFileSync(asksFile(process.env.LCW_HOME, 'one'), 'utf8')), [{ last: 7 }])
    assert.ok(!fs.existsSync(asksFile(process.env.LCW_HOME, 'two')))
  } finally {
    if (was === undefined) delete process.env.LCW_HOME
    else process.env.LCW_HOME = was
  }
})

test('with no run, --waiting and --wave are refused and nothing is kept', async () => {
  const s = session()
  for (const flag of ['--waiting', '--wave']) {
    const r = await s.run('ask', 'Go?', flag, '1')
    assert.equal(r.code, 1)
    assert.match(r.out, /--waiting and --wave mean nothing here/)
  }
  assert.deepEqual(s.asks(), [])
  await s.ok('ask', 'Go?')
  assert.equal((await s.run('answer', '1', 'yes', '--wave', '1')).code, 1)
  assert.equal(s.asks().length, 1)
})

test('an ask raised before a run started is closed by its number, and the run numbers its own past it', async () => {
  const home = tmp('asks')
  const cwd = makeRepo()
  const s = session('s1', { home, cwd })
  await s.ok('ask', 'Which colour?')
  const run = await begin('demo', { home, cwd })
  await run.cli('ask', 'Which name?')
  assert.deepEqual([run.state().asks.map((a) => a.n), s.asks().map((a) => a.n)], [[2], [1]])
  await s.ok('answer', '1', 'blue')
  assert.deepEqual([run.state().asks.length, s.asks().length], [1, 0])
})

test('--own answers the session\'s ask where the run has one of the same number', async () => {
  const home = tmp('asks')
  const cwd = makeRepo()
  const run = await begin('demo', { home, cwd })
  await run.cli('ask', 'Which name?')
  fs.mkdirSync(`${home}/asks`, { recursive: true })
  fs.writeFileSync(asksFile(home, 's1'), JSON.stringify([{ n: 1, text: 'Which colour?', at: 5 }]))
  const s = session('s1', { home, cwd })
  await s.ok('answer', '1', 'blue', '--pressed', '--own')
  assert.deepEqual([run.state().asks.map((a) => a.text), s.asks()], [['Which name?'], []])
  await s.ok('answer', '1', 'the till')
  assert.deepEqual(run.state().asks, [])
})

test('after the person writes, an ask neither kept nor asked anew counts as answered when the turn ends', async () => {
  const s = session()
  await s.ok('ask', 'Which colour?')
  await s.ok('ask', 'Which size?')
  const told = await s.says('the blue one')
  assert.match(told, TOLD)
  assert.match(told, /lcw answer <n> "<their words>"[\s\S]*lcw ask --keep <n>[\s\S]*ask 1: "Which colour\?"\n- ask 2: "Which size\?"/)
  assert.deepEqual(texts(s), ['Which colour?', 'Which size?'], 'nothing goes before the turn ends')
  await s.ok('ask', '--keep', '2')
  await s.ok('ask', 'Which shape?')
  await s.stop()
  assert.deepEqual(texts(s), ['Which size?', 'Which shape?'])

  await s.stop()
  assert.equal(s.asks().length, 2, 'a turn with no word from the person ends nothing')
  await s.says('and the shape is round')
  await s.stop()
  assert.deepEqual(s.asks(), [], 'kept until the person wrote again')
})

test('a turn stopped by an error loses no ask, which lapses at the next turn that completes', async () => {
  const s = session()
  await s.ok('ask', 'Which colour?')
  await s.says('blue')
  await s.fails()
  assert.equal(s.asks().length, 1)
  await s.stop()
  assert.deepEqual(s.asks(), [])
})

test('a message sent while the last words are written ends no ask before the turn that reads it', async () => {
  const { file, human } = talk()
  const s = session('mine', { file })
  human('an earlier word of theirs')
  await s.ok('ask', 'Which colour?')
  await s.says('blue')
  await s.stop()
  await s.stop()
  assert.deepEqual(texts(s), ['Which colour?'], 'not read yet, however many turns end')
  human('blue')
  await s.stop()
  assert.deepEqual(s.asks(), [])
})

test('a message sent during a long command ends the ask in that turn, though its row carries the earlier time', async () => {
  const { file, row } = talk()
  const s = session('mine', { file })
  await s.ok('ask', 'Which colour?')
  await s.says('blue')
  row('attachment', { timestamp: new Date(Date.now() - 600_000).toISOString(), attachment: { type: 'queued_command', prompt: 'blue', origin: { kind: 'human' } } })
  await s.stop()
  assert.deepEqual(s.asks(), [])
})

test('what the transcript shows to be no message of the person ends no ask', async () => {
  const { file, row, human } = talk()
  const s = session('mine', { file })
  await s.ok('ask', 'Which colour?')
  await s.says('a prompt of some other plugin, which the hook cannot tell from typing')
  row('user', { origin: { kind: 'plugin', name: 'other' }, message: { content: headed('a prompt of some other plugin', 'other') } })
  row('user', { origin: { kind: 'plugin', name: 'lcw' }, message: { content: headed('LCW: the person answered ask 2, "Which size?", by pressing an option on LCW\'s box: "Big". LCW has recorded it.') } })
  human('<command-name>/some:skill</command-name>\n<command-args>look at it</command-args>')
  row('user', { toolUseResult: { questions: [{ question: 'Go?', options: [{ label: 'Yes' }] }], answers: { 'Go?': 'Yes' } }, message: { content: [] } })
  await s.stop()
  assert.deepEqual(texts(s), ['Which colour?'])
  human('blue')
  await s.stop()
  assert.deepEqual(s.asks(), [])
})

test('only the person\'s words, typed or pressed, set an ask to lapse', async () => {
  const s = session()
  await s.ok('ask', 'Which colour?')
  for (const prompt of [
    '/compact',
    '/lcw:whip and watch them',
    '<task-notification><status>completed</status></task-notification>',
    colleague,
    `Another Claude session sent a message:\n${colleague}`,
    'LCW: an agent has stalled',
    headed('LCW: an agent has stalled'),
    'LCW weekly check: run the cleanup check.',
    'LCW checkpoint: the context was compacted. Carry on.',
    'LCW Whip, 14:02: two sessions wait.',
    '(This wake grew while it waited: three more.)',
    headed('LCW: the person pressed "Go" on a box.', 'other'),
    'LCW: the person answered ask 2, "Which size?", by pressing an option on LCW\'s box: "Big". LCW has recorded it.',
  ]) {
    assert.doesNotMatch(await s.says(prompt), TOLD, prompt)
    await s.stop()
    assert.equal(s.asks().length, 1, prompt)
  }
  assert.match(await s.says('LCW: the person pressed "Run up to 90%" on the box for the run Till (r1).'), TOLD)
  await s.ok('ask', '--keep', '1')
  assert.match(await s.says('/srv/notes.txt says blue'), TOLD, 'a path is no slash command')
})

test('--keep goes alone and names an ask of the session\'s own', async () => {
  const s = session()
  await s.ok('ask', 'Which colour?')
  for (const bad of [['ask', 'and this?', '--keep', '1'], ['ask', '--keep', '2'], ['ask', '--keep', 'one']]) assert.equal((await s.run(...bad)).code, 1, bad.join(' '))
  assert.deepEqual(texts(s), ['Which colour?'])
})

test('a colleague\'s message reminds of each open ask once, and ends none', async () => {
  const s = session()
  await s.ok('ask', 'Which colour?')
  assert.match(await s.says(colleague), /ask 1 to the person is still open: "Which colour\?"[\s\S]*lcw answer 1/)
  assert.doesNotMatch(await s.says(colleague), /still open/)
  await s.ok('ask', 'Which size?')
  const again = await s.says(colleague)
  assert.match(again, /Which size\?/)
  assert.doesNotMatch(again, /Which colour\?/)
  await s.stop()
  assert.equal(s.asks().length, 2)
})

test('after a compaction a session on no goal is told its own open asks', async () => {
  const s = session()
  assert.equal(await s.compacted(), '')
  await s.ok('ask', 'Which colour?')
  await s.ok('ask', 'Look at the mock', '--no-wait')
  assert.match(await s.compacted(), /ask 1: "Which colour\?"\n- ask 2: "Look at the mock"/)
})

test('a compaction in the turn that reads the person\'s message says again which asks lapse, and which need --own', async () => {
  const home = tmp('asks')
  const cwd = makeRepo()
  const run = await begin('demo', { home, cwd })
  await run.cli('ask', 'Which name?')
  fs.mkdirSync(`${home}/asks`, { recursive: true })
  fs.writeFileSync(asksFile(home, 's1'), JSON.stringify([{ n: 1, text: 'Which colour?', at: 5 }]))
  const s = session('s1', { home, cwd })
  await s.says('blue')
  await s.ok('ask', 'Which size?')
  const told = await s.compacted()
  assert.match(told, TOLD)
  assert.match(told, /ask 1 \(with --own[^\n]*"Which colour\?"/)
})

test('a resumed conversation keeps its asks under the new session id', async () => {
  const home = tmp('asks')
  const cwd = makeRepo()
  const resumed = session('second', { home, cwd, transcript: 'first' })
  // the hook names the two ids as one conversation's before the session asks anything
  await resumed.says('carry on')
  await resumed.ok('ask', 'Which colour?')
  assert.deepEqual(resumed.asks('first').map((a) => a.n), [1], 'kept under the name the conversation keeps')
  const later = session('third', { home, cwd, transcript: 'first' })
  assert.match(await later.says('blue'), TOLD)
  await later.stop()
  assert.deepEqual(resumed.asks('first'), [])
})
