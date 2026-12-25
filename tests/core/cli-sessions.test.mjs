import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { cli, git, makeRepo, tmp, LIMIT_HOOK } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'
import { sessionFile, tellFile } from '../../lib/key.mjs'
import { append } from '../../scripts/lib/message-log.mjs'
import { sessionRecord } from '../../scripts/lib/session-record.mjs'
import { processStamp } from '../../scripts/lib/share.mjs'

const WORDS_HOOK = path.join(path.dirname(LIMIT_HOOK), 'hook-words.mjs')

const children = []
after(() => children.forEach((c) => c.kill()))

const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

function machine() {
  const root = tmp('sessions')
  const env = { CLAUDE_CONFIG_DIR: `${root}/claude`, CLAUDE_CODE_ENTRYPOINT: 'cli', LCW_AUTH_STATUS_JSON: '{}', LCW_REPO_VISIBILITY: 'PRIVATE o/n' }
  return { home: `${root}/lcw`, env }
}

/** An open session in `cwd`; `edits` are files it changed, `box` the tool call it waits at. */
function open(m, id, cwd, { words = 'tidy the changelog', edits = [], box, ago = 0, name = `name-${id}` } = {}) {
  const child = spawn('sleep', ['600'], { stdio: 'ignore' })
  children.push(child)
  const at = new Date(Date.now() - ago * 60_000).toISOString()
  write(sessionFile(m.home, id), { claudePid: child.pid, claudeStart: processStamp(child.pid) ?? undefined })
  write(`${m.env.CLAUDE_CONFIG_DIR}/sessions/${child.pid}.json`, {
    pid: child.pid, sessionId: id, name, cwd, kind: 'interactive', entrypoint: 'cli', startedAt: Date.now() - 6e6,
    status: box ? 'waiting' : 'idle', waitingFor: box && (box.name === 'AskUserQuestion' ? 'input needed' : 'permission prompt'),
  })
  const calls = edits.map((file) => {
    write(`${cwd}/${file}`, `by ${id}\n`)
    return { type: 'tool_use', id: file, name: 'Edit', input: { file_path: `${cwd}/${file}` } }
  })
  const rows = [
    { type: 'user', origin: { kind: 'human' }, message: { content: words } },
    ...calls.map((c) => ({ type: 'assistant', message: { content: [c] } })),
    ...calls.map((c) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: c.id }] } })),
    ...(box ? [{ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'box', ...box }] } }] : []),
  ]
  write(`${m.env.CLAUDE_CONFIG_DIR}/projects/p/${id}.jsonl`, rows.map((r) => `${JSON.stringify({ timestamp: at, cwd, ...r })}\n`).join(''))
  return child
}

/** lcw as the session `id` would run it, from `cwd`. */
const as = (m, id, cwd) => async (...args) => {
  const r = await cli(args, { home: m.home, cwd, session: id, env: m.env })
  assert.doesNotMatch(r.out, /\n\s+at .*\.mjs/, 'no stack trace')
  return r
}
const ok = async (run, ...args) => {
  const r = await run(...args)
  assert.equal(r.code, 0, `${args.join(' ')}: ${r.out}`)
  return r.out
}

test('the lines of all sessions hide a box\'s text and another repository\'s paths, in text and as data', async () => {
  const m = machine()
  const repo = makeRepo()
  const far = makeRepo()
  open(m, 'mine', repo)
  open(m, 'near', repo, { words: 'fix the login test', edits: ['login.txt'] })
  open(m, 'perm', far, { edits: ['hidden-a.txt', 'hidden-b.txt'], box: { name: 'Bash', input: { command: 'curl -H token-123 example.test' } } })
  open(m, 'asker', far, { box: { name: 'AskUserQuestion', input: { questions: [{ question: 'ship the private thing?' }] } } })
  const mine = as(m, 'mine', repo)
  await ok(as(m, 'perm', far), 'line', 'the far one', '--files', 'hidden-c.txt')

  const text = await ok(mine, 'sessions')
  assert.match(text, /^Waits on the person\n/)
  assert.match(text, /name-mine \(this session\)/)
  assert.match(text, /name-near[^\n]*idle for[^\n]*\n {4}has not said what it was on\n {4}changed, not on main: login\.txt/)
  assert.doesNotMatch(text, /"fix the login test"/)
  assert.match(text, /\n {4}on: the far one; about to change: 1 file\n {4}asks leave to use Bash\n {4}changed, not on main: 2 files/)
  assert.match(text, /asks the person something/)
  const data = await ok(mine, 'sessions', '--json')
  for (const out of [text, data]) assert.doesNotMatch(out, /token-123|private thing|hidden-/)
  const json = JSON.parse(data)
  assert.equal(json.me, 'mine')
  assert.deepEqual(json.lines.find((l) => l.id === 'perm').files, { count: 2 })
  assert.deepEqual(json.lines.find((l) => l.id === 'near').files, { list: ['login.txt'], more: 0 })
})

test('the recap of a session in another repository is for the person\'s list alone', async () => {
  const m = machine()
  const repo = makeRepo()
  const far = makeRepo()
  open(m, 'mine', repo)
  open(m, 'far', far)
  const row = { type: 'system', subtype: 'away_summary', content: 'Goal: rework login.txt.', timestamp: new Date().toISOString() }
  fs.appendFileSync(`${m.env.CLAUDE_CONFIG_DIR}/projects/p/far.jsonl`, `${JSON.stringify(row)}\n`)
  const mine = as(m, 'mine', repo)
  await ok(mine, 'goal', 'open', 'Far')
  const joined = await ok(as(m, 'far', far), 'goal', 'join', 'far')
  const given = await hookIn(WORDS_HOOK, { home: m.home, cwd: repo, env: m.env, input: JSON.stringify({ session_id: 'mine', cwd: repo, source: 'compact' }) })
  assert.match(given.out, /name-far/)
  for (const out of [await ok(mine, 'sessions'), await ok(mine, 'sessions', '--json'), await ok(mine, 'goal', 'join', 'far'), given.out]) {
    assert.doesNotMatch(out, /rework login/)
  }
  assert.match(joined, /rework login/, 'its own member row is its own to see')
  assert.equal(JSON.parse(await ok(mine, 'sessions', '--pane')).lines.find((l) => l.id === 'far').recap.text, 'Goal: rework login.txt.')
})

test('who joins a goal is not told the person\'s words of a member in another repository', async () => {
  const m = machine()
  const repo = makeRepo()
  const far = makeRepo()
  open(m, 'mine', repo)
  open(m, 'far', far, { words: 'private matter over there', box: { name: 'Bash', input: { command: 'make' } } })
  await ok(as(m, 'far', far), 'goal', 'open', 'Far')
  const mine = as(m, 'mine', repo)
  assert.doesNotMatch(await ok(mine, 'goal', 'join', 'far'), /private matter/)
  assert.match(await ok(mine, 'sessions'), /private matter/)
})

test('the list for the person has the box\'s text, and quick reads no files, agents or shells', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo)
  open(m, 'perm', repo, { edits: ['x.txt'], box: { name: 'Bash', input: { command: 'make release' } } })
  const mine = as(m, 'mine', repo)
  await ok(mine, 'goal', 'open', 'Big Move')
  await ok(mine, 'goal', 'speak')
  for (const word of ['first', 'second', 'third', 'gone']) await ok(mine, 'goal', 'say', word)
  await ok(mine, 'goal', 'strike', '5')

  const full = JSON.parse(await ok(mine, 'sessions', '--pane'))
  const perm = full.lines.find((l) => l.id === 'perm')
  assert.equal(full.me, 'mine')
  assert.equal(perm.asks.text, 'make release')
  assert.deepEqual(perm.files.list, ['x.txt'])
  assert.deepEqual([perm.agents, perm.shells, typeof perm.since], [0, 0, 'number'])
  const [goal] = full.goals
  assert.deepEqual([goal.title, goal.members, goal.speaker], ['Big Move', [{ id: 'mine', name: 'name-mine' }], 'name-mine'])
  assert.deepEqual(goal.chatter.map((l) => [l.by, l.text]), [['name-mine', 'third'], ['name-mine', 'second']])
  assert.equal(typeof goal.chatter[0].at, 'number')

  const quick = JSON.parse(await ok(mine, 'sessions', '--pane', '--quick'))
  for (const l of quick.lines) assert.deepEqual([l.files, l.agents, l.shells], [null, null, null])
})

test('a session that wrote nothing is told of by its recap, to the person and in a quick look', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo)
  open(m, 'near', repo)
  const row = { type: 'system', subtype: 'away_summary', content: 'Goal: make the importer faster.', timestamp: new Date().toISOString() }
  fs.appendFileSync(`${m.env.CLAUDE_CONFIG_DIR}/projects/p/near.jsonl`, `${JSON.stringify(row)}\n`)
  const mine = as(m, 'mine', repo)
  assert.match(await ok(mine, 'sessions'), /name-near[^\n]*\n {4}its recap: "Goal: make the importer faster\." \(/)
  const quick = JSON.parse(await ok(mine, 'sessions', '--pane', '--quick'))
  assert.equal(quick.lines.find((l) => l.id === 'near').recap.text, 'Goal: make the importer faster.')
})

test('the text of the sessions names a project once and writes durations as the list does', async () => {
  const m = machine()
  const repo = makeRepo()
  const project = path.basename(repo).replace(/^./, (c) => c.toUpperCase())
  open(m, 'mine', repo)
  const child = open(m, 'near', repo)
  const record = `${m.env.CLAUDE_CONFIG_DIR}/sessions/${child.pid}.json`
  write(record, { ...JSON.parse(fs.readFileSync(record, 'utf8')), name: `${project}: Ada` })
  const text = await ok(as(m, 'mine', repo), 'sessions')
  assert.match(text, new RegExp(`- ${project}: Ada: idle for \\d+ min\\n`))
  assert.match(text, new RegExp(`- name-mine \\(this session\\), ${project}: idle for \\d+ min\\n`))
})

test('a session writes its own words, changes only what it gives, and clears them; about to land marks its neighbours', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo, { edits: ['x.txt'] })
  open(m, 'near', repo)
  open(m, 'far', makeRepo())
  const mine = as(m, 'mine', repo)

  await ok(mine, 'line', 'the', 'parser', '--files', 'a.mjs, b.mjs')
  const waiting = await ok(mine, 'line', '--waits', 'a yes on the name', '--person')
  assert.doesNotMatch(waiting, /waiting on the person|waits on the person/)
  assert.match(waiting, /on: the parser; about to change: a\.mjs, b\.mjs; waits for: a yes on the name/)
  assert.match(waiting, /lcw ask "<question>"/)
  assert.match(await ok(mine, 'line', '--person'), /lcw ask "<question>"/)
  const other = await ok(mine, 'line', '--waits', 'the build')
  assert.equal(await ok(mine, 'line'), other)
  assert.ok(!fs.existsSync(tellFile(m.home, 'near')))

  assert.match(await ok(mine, 'line', '--landing'), /about to land/)
  assert.ok(fs.existsSync(tellFile(m.home, 'near')))
  assert.ok(!fs.existsSync(tellFile(m.home, 'far')))

  assert.doesNotMatch(await ok(mine, 'line', '--clear'), /parser|the build|about to land/)
  for (const bad of [['line', '--colour', 'red'], ['line', '--waits'], ['line', '--clear', '--landing']]) {
    assert.equal((await mine(...bad)).code, 1, bad.join(' '))
  }
})

test('a named file is off the line once the session or its agent has edited it, until a line names it again', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo)
  open(m, 'near', repo)
  const mine = as(m, 'mine', repo)
  const near = as(m, 'near', repo)
  const transcript = `${m.env.CLAUDE_CONFIG_DIR}/projects/p/near`
  const later = () => new Promise((done) => setTimeout(done, 5))
  /** An edit of the file made at `at`, written to the given transcript. */
  const edit = (to, file, at = Date.now()) => {
    const row = { type: 'assistant', timestamp: new Date(at).toISOString(), cwd: repo, message: { content: [{ type: 'tool_use', id: file, name: 'Edit', input: { file_path: `${repo}/${file}` } }] } }
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.appendFileSync(to, `${JSON.stringify(row)}\n`)
  }
  const planned = async (...more) => JSON.parse(await ok(mine, 'sessions', '--pane', ...more)).lines.find((l) => l.id === 'near').own.files

  edit(`${transcript}.jsonl`, 'before.txt', Date.now() - 60_000)
  await ok(near, 'line', '--files', 'main.txt,agent.txt,before.txt')
  await later()
  edit(`${transcript}/subagents/agent-a.jsonl`, 'agent.txt')
  assert.deepEqual(await planned('--quick'), ['main.txt', 'before.txt'])
  edit(`${transcript}.jsonl`, 'main.txt')
  // an agent's older edit, read later, must not undo the newer one of the session
  edit(`${transcript}/subagents/agent-b.jsonl`, 'main.txt', Date.now() - 60_000)
  assert.deepEqual(await planned(), ['before.txt'])
  assert.match(await ok(mine, 'sessions'), /about to change: before\.txt\n/)

  await later()
  await ok(near, 'line', '--waits', 'the build')
  assert.deepEqual(await planned(), ['before.txt'])
  await ok(near, 'line', '--files', 'main.txt')
  assert.deepEqual(await planned(), ['main.txt'])
})

test('a named file edited in a worktree stays off the line once that worktree is landed and removed', async () => {
  const m = machine()
  const repo = makeRepo()
  const other = makeRepo()
  open(m, 'mine', repo)
  open(m, 'near', repo)
  const near = as(m, 'near', repo)
  await ok(near, 'line', '--files', 'c.txt,d.txt')
  await new Promise((done) => setTimeout(done, 5))

  const tree = `${repo}/.claude/worktrees/agent-1`
  git(repo, 'worktree', 'add', '-q', '-b', 'agent-1', tree)
  fs.writeFileSync(`${tree}/c.txt`, 'by an agent\n')
  // a path may reach the transcript through a link, as /tmp does for /private/tmp
  const link = `${tmp('link')}/repo`
  fs.symlinkSync(repo, link)
  const edits = [`${link}/.claude/worktrees/agent-1/c.txt`, `${other}/.claude/worktrees/agent-1/d.txt`].map((file) => (
    { type: 'assistant', timestamp: new Date().toISOString(), cwd: repo, message: { content: [{ type: 'tool_use', id: file, name: 'Edit', input: { file_path: file } }] } }))
  const to = `${m.env.CLAUDE_CONFIG_DIR}/projects/p/near/subagents/agent-a.jsonl`
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.writeFileSync(to, edits.map((row) => `${JSON.stringify(row)}\n`).join(''))
  git(tree, 'add', 'c.txt')
  git(tree, 'commit', '-qm', 'c')
  git(repo, 'merge', '-q', '--no-ff', '-m', 'land', 'agent-1')
  git(repo, 'worktree', 'remove', '--force', tree)

  const line = JSON.parse(await ok(as(m, 'mine', repo), 'sessions', '--pane')).lines.find((l) => l.id === 'near')
  assert.deepEqual(line.own.files, ['d.txt'])
})

test('a landing is told once however often the line is written, and a new one is told again', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo, { edits: ['x.txt'] })
  open(m, 'near', repo)
  const mine = as(m, 'mine', repo)
  const told = async () => (await hookIn(LIMIT_HOOK, { home: m.home, cwd: repo, env: m.env, input: JSON.stringify({ session_id: 'near', cwd: repo, hook_event_name: 'UserPromptSubmit', prompt: 'go on' }) })).out

  await ok(mine, 'line', '--landing')
  assert.match(await told(), /about to land/)
  await ok(mine, 'line', 'still merging')
  await ok(mine, 'line', '--landing')
  assert.doesNotMatch(await told(), /about to land/)
  await ok(mine, 'line', '--clear')
  await ok(mine, 'line', '--landing')
  assert.match(await told(), /about to land/)
})

test('a landing ends when main moves, though work is left, and the next one is told again', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo, { edits: ['x.txt'] })
  open(m, 'near', repo)
  const mine = as(m, 'mine', repo)
  const told = async () => (await hookIn(LIMIT_HOOK, { home: m.home, cwd: repo, env: m.env, input: JSON.stringify({ session_id: 'near', cwd: repo, hook_event_name: 'UserPromptSubmit', prompt: 'go on' }) })).out
  const moveMain = (file) => {
    fs.writeFileSync(`${repo}/${file}`, 'landed\n')
    git(repo, 'add', file)
    git(repo, 'commit', '-qm', file)
  }

  await ok(mine, 'line', '--landing')
  assert.match(await told(), /about to land/)
  assert.match(await ok(mine, 'line', 'still merging'), /about to land/)
  moveMain('b.txt')
  assert.doesNotMatch(await ok(mine, 'line', 'the next piece'), /about to land/)
  await ok(mine, 'line', '--landing')
  assert.match(await told(), /about to land/)
  // no look has seen this move when the session says it again
  moveMain('c.txt')
  await ok(mine, 'line', '--landing')
  assert.match(await told(), /about to land/)
})

test('a landing watches the main of the session\'s repository, wherever its shell is', async () => {
  const m = machine()
  const repo = makeRepo()
  const other = makeRepo()
  const moveMain = (dir, file) => {
    fs.writeFileSync(`${dir}/${file}`, 'landed\n')
    git(dir, 'add', file)
    git(dir, 'commit', '-qm', file)
  }
  moveMain(other, 'of-its-own.txt') // or both mains would be at one commit
  open(m, 'mine', repo, { edits: ['x.txt'] })
  const away = as(m, 'mine', other)

  await ok(away, 'line', '--landing')
  moveMain(other, 'b.txt')
  assert.match(await ok(away, 'line', 'still merging'), /about to land/)
  moveMain(repo, 'c.txt')
  assert.doesNotMatch(await ok(away, 'line', 'the next piece'), /about to land/)
})

test('a landing of a session started outside any repository stays on the one it was marked in, wherever its shell goes', async () => {
  const m = machine()
  const repo = makeRepo()
  const other = makeRepo()
  const moveMain = (dir, file) => {
    fs.writeFileSync(`${dir}/${file}`, 'landed\n')
    git(dir, 'add', file)
    git(dir, 'commit', '-qm', file)
  }
  moveMain(other, 'of-its-own.txt')
  open(m, 'mine', tmp('parent'))
  const edited = (cwd, file) => {
    fs.writeFileSync(`${cwd}/${file}`, 'new\n')
    const rows = [
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: file, name: 'Edit', input: { file_path: `${cwd}/${file}` } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: file }] } },
    ]
    fs.appendFileSync(`${m.env.CLAUDE_CONFIG_DIR}/projects/p/mine.jsonl`, rows.map((r) => `${JSON.stringify({ timestamp: new Date().toISOString(), cwd, ...r })}\n`).join(''))
  }
  const mine = as(m, 'mine', repo)

  edited(repo, 'x.txt')
  await ok(mine, 'line', '--landing')
  edited(other, 'y.txt')
  moveMain(other, 'b.txt')
  assert.match(await ok(mine, 'line', 'still merging'), /about to land/)
  moveMain(repo, 'c.txt')
  assert.doesNotMatch(await ok(mine, 'line', 'the next piece'), /about to land/)
})

test('about to land with nothing unlanded is written down as such, not refused', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo)
  const out = await ok(as(m, 'mine', repo), 'line', 'the parser', '--landing')
  assert.match(out, /on: the parser/)
  assert.match(out, /not shown .*about to land.*nothing/i)
})

test('members share a goal: a late one gets what was said, is not told it again, and any member strikes and speaks', async () => {
  const m = machine()
  const repo = makeRepo()
  const far = makeRepo()
  open(m, 'a', repo)
  open(m, 'b', far, { words: 'the other half', edits: ['hidden.txt'] })
  const a = as(m, 'a', repo)
  const b = as(m, 'b', far)

  assert.match(await ok(a, 'goal', 'open', 'One', 'Goal'), /lcw goal join one-goal/)
  await ok(a, 'goal', 'say', 'the api is frozen')
  await ok(a, 'goal', 'say', 'struck soon')
  await ok(a, 'goal', 'speak')
  assert.match(await ok(a, 'sessions'), /Open goals[^\n]*\n- one-goal: "One Goal"; name-a; name-a speaks to the person/)
  await ok(a, 'goal', 'strike', '2')

  const joined = await ok(b, 'goal', 'join', 'one-goal')
  assert.match(joined, /1\. \d{4}-\d\d-\d\d \d\d:\d\d:\d\d, name-a: "the api is frozen"/)
  assert.match(joined, /name-a speaks to the person\./)
  assert.match(joined, /- name-a, [\s\S]*- name-b \(this session\)/)
  assert.doesNotMatch(joined, /struck soon/)

  await ok(a, 'goal', 'say', 'a quiet word')
  assert.ok(fs.existsSync(tellFile(m.home, 'b')))
  const hook = await hookIn(LIMIT_HOOK, { home: m.home, cwd: far, env: m.env, input: JSON.stringify({ session_id: 'b', cwd: far, hook_event_name: 'UserPromptSubmit', prompt: 'go on' }) })
  assert.match(hook.out, /a quiet word/)
  assert.doesNotMatch(hook.out, /the api is frozen/)

  fs.rmSync(tellFile(m.home, 'a'), { force: true })
  assert.equal((await ok(b, 'goal', 'speak')).trim(), 'you now speak to the person for one-goal')
  assert.ok(fs.existsSync(tellFile(m.home, 'a')), 'the one that spoke before is to hear of it')
  await ok(b, 'goal', 'strike', '1')
  assert.equal((await b('goal', 'strike', '9')).code, 1)
  const board = await ok(a, 'goal', 'show')
  assert.match(board, /name-b speaks to the person/)
  assert.match(board, /^Goal [^\n]*\nChatter between its members, whole, to read: \S+one-goal_[\d_-]+\/chatter\.txt\nDirect messages [^\n]*\nChatter\. Now \d{4}-\d\d-\d\d \d\d:\d\d:\d\d [+-]\d\d:\d\d\.\n {2}3\. .*name-a: "now speaks to the person"\n {2}4\. .*name-a: "a quiet word"\n {2}5\. .*name-b: "now speaks to the person"/)

  assert.doesNotMatch(board, /struck soon/)
  const all = await ok(a, 'goal', 'show', '--all')
  assert.match(all, /2\. [^\n]*, name-a \(struck\): "struck soon"/)
  const file = /^Chatter between its members, whole, to read: (.+)$/m.exec(joined)[1]
  assert.match(fs.readFileSync(file, 'utf8'), /line 2  name-a  \(struck [^)]* by name-a\)\n    struck soon/)
  assert.ok((await ok(a, 'sessions')).includes(`; all of it: ${file}`))
  const inPane = async () => JSON.parse(await ok(a, 'sessions', '--pane')).goals[0].chatterFile
  assert.equal(await inPane(), file)
  fs.rmSync(file)
  assert.equal(await inPane(), null, 'no path to a file that is not there')
  await ok(b, 'goal', 'leave')
  assert.match(await ok(a, 'goal', 'show'), /: name-a; nobody speaks to the person/)
})

test('the text of the sessions gives a run\'s title for one that wrote nothing, and names a running command as the list does', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo)
  open(m, 'driver', repo, { words: 'Read the notes' })
  const runDir = `${m.home}/repos/r/runs/one`
  write(`${runDir}/state.json`, { driver: 'driver', repoRoot: repo, stage: 'Build', status: 'running', title: 'the new till', tasks: [], asks: [] })
  const record = `${m.home}/sessions/driver.json`
  write(record, { ...JSON.parse(fs.readFileSync(record, 'utf8')), runDir })
  const [claude] = fs.readdirSync(`${m.env.CLAUDE_CONFIG_DIR}/sessions`).map((f) => `${m.env.CLAUDE_CONFIG_DIR}/sessions/${f}`)
    .filter((f) => JSON.parse(fs.readFileSync(f, 'utf8')).sessionId === 'driver')
  write(claude, { ...JSON.parse(fs.readFileSync(claude, 'utf8')), status: 'shell' })
  const text = await ok(as(m, 'mine', repo), 'sessions')
  assert.match(text, /name-driver[^\n]*\n {4}its run is titled: "the new till"\n/)
  assert.doesNotMatch(text, /Read the notes/)
  assert.match(text, /a command is still running; run: Build/)
})

test('goal say takes a first argument that names a goal of the session as the goal', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', 'first')
  await ok(a, 'goal', 'open', 'second')
  assert.equal((await ok(a, 'goal', 'say', 'second', 'the api is frozen')).trim(), 'said as line 1 of second')
  assert.match(await ok(a, 'goal', 'say', 'first', 'word', '--goal', 'second'), /^said as line 2 of second\nYours still shown: 1; /)
  const shown = await ok(a, 'goal', 'show', 'second')
  assert.match(shown, /: "the api is frozen"/)
  assert.match(shown, /: "first word"/)
})

/** Sessions in one repository that stopped 40 minutes ago and hold no work; `told` is each one's `close` and `keep`. */
function stopped(...ids) {
  const m = machine()
  const repo = makeRepo()
  for (const id of ids) open(m, id, repo, { ago: 40 })
  const run = as(m, ids[0], repo)
  const told = async () => Object.fromEntries(JSON.parse(await ok(run, 'sessions', '--json')).lines.map((l) => [l.id, [l.close, l.keep ?? null]]))
  const own = (id, more) => write(`${m.home}/lines/own/${id}.json`, { on: '', files: [], waits: '', forPerson: false, at: Date.now(), ...more })
  return { m, repo, run, told, own }
}

test('the Whip is not one to close while it idles between two looks', async () => {
  const { m, run, told } = stopped('a', 'whip')
  assert.deepEqual((await told()).whip, [true, null])
  write(`${m.home}/whip.json`, { session: 'whip', pid: 1 })
  assert.deepEqual(await told(), { a: [true, null], whip: [false, 'it watches the other sessions'] })
  assert.match(await ok(run, 'sessions'), /name-whip[^\n]*(\n {4}[^\n]*)*\n {4}keep it: it watches the other sessions/)
})

test('one another session waits for by name is kept, whatever an older version wrote of who it waits for', async () => {
  const { told, own } = stopped('a', 'ada', 'adam')
  own('a', { waits: 'name-ada to merge' })
  assert.deepEqual(await told(), { a: [false, null], ada: [false, 'name-a waits for it'], adam: [true, null] })
  own('a', { waits: 'name-ada to merge', forPerson: true })
  assert.deepEqual((await told()).ada, [false, 'name-a waits for it'])
})

test('a name is also known without its project, as a whole word', async () => {
  const { m, told, own } = stopped('a', 'b')
  const sessions = `${m.env.CLAUDE_CONFIG_DIR}/sessions`
  for (const file of fs.readdirSync(sessions)) {
    const record = JSON.parse(fs.readFileSync(`${sessions}/${file}`, 'utf8'))
    write(`${sessions}/${file}`, { ...record, name: record.sessionId === 'a' ? 'Shop: Ada' : 'Shop: Omar' })
  }
  own('a', { waits: 'the Omars' })
  assert.deepEqual((await told()).b, [true, null])
  own('a', { waits: 'omar, about the till' })
  assert.deepEqual((await told()).b, [false, 'Ada waits for it'])
})

test('the one who speaks for a goal is kept while another member could not be closed', async () => {
  const { m, repo, run, told, own } = stopped('a', 'b')
  await ok(run, 'goal', 'open', 'the till')
  await ok(as(m, 'b', repo), 'goal', 'join', 'the-till')
  await ok(run, 'goal', 'speak')
  assert.deepEqual(await told(), { a: [true, null], b: [true, null] })
  write(`${m.home}/whip.json`, { session: 'b', pid: 1 })
  assert.deepEqual((await told()).a, [true, null], 'the Whip alone keeps no speaker')
  fs.rmSync(`${m.home}/whip.json`)
  own('b', { files: ['till.js'] })
  assert.deepEqual(await told(), { a: [false, 'it speaks to you for its team'], b: [false, null] })
})

test('a wait keeps the time it began while its line is written again, until its words change', async () => {
  const { m, run, told } = stopped('a')
  const file = `${m.home}/lines/own/a.json`
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  await ok(run, 'line', '--waits', 'a yes')
  const began = read().waitsAt - 600_000
  write(file, { ...read(), at: began, waitsAt: began })
  await ok(run, 'line', 'the till')
  await ok(run, 'line', '--waits', 'a yes')
  assert.equal(read().waitsAt, began)
  await ok(run, 'line', '--waits', 'another yes')
  assert.ok(read().waitsAt > began)
})

test('a session in several goals says which, and what is not a command or a goal is refused', async () => {
  const m = machine()
  const repo = makeRepo()
  const child = open(m, 'a', repo)
  open(m, 'b', repo)
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', 'first')
  await ok(a, 'goal', 'open', 'second')

  const which = await a('goal', 'say', 'x')
  assert.equal(which.code, 1)
  assert.match(which.out, /first, second|second, first/)
  for (const bad of [['goal'], ['goal', 'open', '!!!'], ['goal', 'announce', 'x'], ['goal', 'strike', 'two'], ['goal', 'say', '  '], ['goal', 'join', 'nothing'], ['goal', 'show', 'nothing']]) {
    assert.equal((await a(...bad)).code, 1, bad.join(' '))
  }

  child.kill()
  await new Promise((done) => child.on('exit', done))
  const gone = await as(m, 'b', repo)('goal', 'join', 'first')
  assert.equal(gone.code, 1)
  assert.match(gone.out, /lcw goal open/)
})

const teamDir = (m, name) => `${m.home}/goals/${fs.readdirSync(`${m.home}/goals`).find((f) => f.startsWith(`${name}_`))}`

test('show prints the log of an ended goal and says it has ended, also once it is past', async () => {
  const m = machine()
  const repo = makeRepo()
  const child = open(m, 'a', repo)
  open(m, 'b', repo)
  const a = as(m, 'a', repo)
  const b = as(m, 'b', repo)
  await ok(a, 'goal', 'open', 'Old', 'Work')
  await ok(a, 'goal', 'say', 'the api is frozen')
  child.kill()
  await new Promise((done) => child.on('exit', done))

  const ended = /it has ended[\s\S]*the api is frozen/
  assert.match(await ok(b, 'goal', 'show', 'old-work'), ended)
  const long = new Date(Date.now() - 15 * 864e5)
  const team = teamDir(m, 'old-work')
  fs.utimesSync(`${team}/team.json`, long, long)
  await ok(b, 'goal', 'open', 'other')
  assert.ok(fs.existsSync(`${team}/past`))
  const shown = await ok(b, 'goal', 'show', 'Old Work')
  assert.match(shown, ended)
  assert.match(fs.readFileSync(/^Chatter between its members, whole, to read: (.+)$/m.exec(shown)[1], 'utf8'), /the api is frozen/)
})

const changeRecord = (dir, fields) => write(`${dir}/team.json`, { ...JSON.parse(fs.readFileSync(`${dir}/team.json`, 'utf8')), ...fields })
const teamDirs = (m, name) => fs.readdirSync(`${m.home}/goals`).filter((f) => f.startsWith(`${name}_`)).sort().map((f) => `${m.home}/goals/${f}`)

test('goal list gives open teams before ended ones, newest first, two of one name apart, from the records alone', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  const b = as(m, 'b', repo)
  open(m, 'b', repo)
  assert.equal(await ok(b, 'goal', 'list'), 'No team is kept on this computer.\n')

  const gone = open(m, 'c', repo)
  const c = as(m, 'c', repo)
  await ok(c, 'goal', 'open', 'Parser')
  await ok(c, 'goal', 'say', 'the api is frozen')
  await ok(c, 'goal', 'open', 'Importer')
  gone.kill()
  await new Promise((done) => gone.on('exit', done))
  await ok(b, 'goal', 'open', 'Parser')
  await ok(as(m, 'a', repo), 'goal', 'open', 'Billing')

  const [first, again] = teamDirs(m, 'parser').sort((x, y) => Number(fs.existsSync(`${y}/past`)) - Number(fs.existsSync(`${x}/past`)))
  const [importer] = teamDirs(m, 'importer')
  const [billing] = teamDirs(m, 'billing')
  // the ended ones opened last, so that only being ended puts them after the open ones
  changeRecord(billing, { openedAt: '2020-01-01T10:00:00.000Z' })
  changeRecord(again, { openedAt: '2020-01-02T10:00:00.000Z' })
  // a team that is over stays ended when one of its members is open again
  changeRecord(first, { openedAt: '2020-01-03T10:00:00.000Z', members: [{ who: { id: 'a', name: 'name-a' } }] })
  changeRecord(importer, { openedAt: '2020-01-04T10:00:00.000Z' })
  write(`${first}/messages.txt`, 'hello\n')
  // a line the record does not hold: a count taken from the lines would be two
  fs.appendFileSync(`${first}/lines.jsonl`, `${JSON.stringify({ n: 2, at: '2020-01-03T11:00:00.000Z', by: { id: 'c' }, text: 'later' })}\n`)

  const out = await ok(b, 'goal', 'list')
  const heads = out.split('\n').filter((row) => /^\S+ "/.test(row))
  assert.deepEqual(heads.map((row) => /^(\S+) "[^"]*": (\w+)/.exec(row).slice(1).join(' ')), ['parser open', 'billing open', 'importer ended', 'parser ended'])
  assert.match(heads[0], /opened 2020-01-02 \d\d:\d\d; 0 lines, 1 member$/)
  assert.match(heads[3], /opened 2020-01-03 \d\d:\d\d, last written to \d{4}-\d\d-\d\d \d\d:\d\d; 1 line, 1 member$/)
  assert.ok(out.includes(`\n  ${first}/chatter.txt\n  ${first}/messages.txt\n`), out)
  assert.ok(out.includes(`\n  ${again}/chatter.txt\n`) && !out.includes(`${again}/messages.txt`), out)
  assert.match(out, /on this computer only; a line said with --words keeps the person's own message with it\.\n$/)
})

test('goal list stops at twenty teams unless --all, and names a record it cannot read', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  const a = as(m, 'a', repo)
  for (let day = 1; day <= 21; day++) {
    write(`${m.home}/goals/old-${day}_2020-02-01_12-00-00/team.json`, { title: `old ${day}`, openedAt: new Date(Date.UTC(2020, 0, day, 12)).toISOString(), count: 0, members: [], chatter: [] })
  }
  const broken = `${m.home}/goals/torn_2020-03-01_12-00-00`
  write(`${broken}/team.json`, '{"title": "to')

  const out = await ok(a, 'goal', 'list')
  assert.ok(out.startsWith(`torn_2020-03-01_12-00-00: its record could not be read\n  ${broken}\n`), out)
  assert.equal(out.match(/^old-\d+ "/gm).length, 19)
  assert.doesNotMatch(out, /^old-[12] "/m)
  assert.match(out, /^2 more teams: lcw goal list --all$/m)
  const all = await ok(a, 'goal', 'list', '--all')
  assert.equal(all.match(/^old-\d+ "/gm).length, 21)
  assert.doesNotMatch(all, /more team/)
  assert.equal((await a('goal', 'list', 'torn')).code, 1)
})

test('opening a title another open goal has joins nothing and says whose it is, with both ways on', async () => {
  const m = machine()
  const repo = makeRepo()
  const far = makeRepo()
  open(m, 'a', repo)
  open(m, 'b', far)
  const a = as(m, 'a', repo)
  const b = as(m, 'b', far)

  await ok(a, 'goal', 'open', 'Parser')
  const file = `${teamDir(m, 'parser')}/team.json`
  const goal = JSON.parse(fs.readFileSync(file, 'utf8'))
  write(file, { ...goal, openedAt: new Date(Date.now() - 26 * 36e5).toISOString() })

  const out = await b('goal', 'open', 'Parser')
  assert.equal(out.code, 1)
  assert.ok(out.out.toLowerCase().includes(`name-a (${path.basename(repo).toLowerCase()})`), out.out)
  assert.match(out.out, /26h ago[\s\S]*\d+ (min|h|d) ago[\s\S]*lcw goal join parser[\s\S]*lcw goal open "<another title>"/)
  assert.doesNotMatch(out.out, /You are in the goal/)
  assert.match(await ok(a, 'goal', 'show'), /\): name-a; /)
  assert.match(await ok(a, 'goal', 'open', 'Parser'), /^You are in the goal "Parser"/)
})

test('one who joins is given the newest ten lines whole, is not told them again, and those there hear of it', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  open(m, 'b', repo)
  const a = as(m, 'a', repo)
  const b = as(m, 'b', repo)
  const hookOf = async (id) => (await hookIn(LIMIT_HOOK, { home: m.home, cwd: repo, env: m.env, input: JSON.stringify({ session_id: id, cwd: repo, hook_event_name: 'UserPromptSubmit', prompt: 'go on' }) })).out
  await ok(a, 'goal', 'open', 'first')
  for (let i = 1; i <= 11; i++) await ok(a, 'goal', 'say', `word ${i} ${'w'.repeat(300)} end-${i}`)

  const joined = await ok(b, 'goal', 'join', 'first')
  assert.deepEqual(joined.match(/end-\d+/g), Array.from({ length: 10 }, (_, i) => `end-${i + 2}`))
  assert.match(joined, /1 older line: `lcw goal show first --all`/)
  assert.doesNotMatch(await hookOf('b'), /end-\d/)
  assert.ok(fs.existsSync(tellFile(m.home, 'a')))
  assert.match(await hookOf('a'), /name-b joined the goal/)
})

test('show prints the newest twenty lines and says how many are older, --all prints every one, and a long line is saved whole with nothing said of its length', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', 'first')
  for (let i = 1; i <= 21; i++) await ok(a, 'goal', 'say', `fact-${i}.`)
  // those of the newest twenty, the new one aside
  assert.match(await ok(a, 'goal', 'say', 'x'.repeat(400)), /^said as line 22 of first\nYours still shown: 3, 4, [\d, ]+, 21; [^\n]*\n?$/)
  assert.match(await ok(a, 'goal', 'say', `${'x'.repeat(400)} the-end`), /^said as line 23 of first\nYours still shown: [^\n]*\n?$/)

  await ok(a, 'goal', 'strike', '1')
  await ok(a, 'goal', 'strike', '22')
  const some = await ok(a, 'goal', 'show')
  assert.match(some, /1 older line: lcw goal show first --all/)
  assert.doesNotMatch(some, /fact-[12]\./)
  assert.match(some, /fact-3\.[\s\S]*the-end/)
  assert.match(await ok(a, 'goal', 'show', '--all'), /fact-1\./)
})

/** Adds rows to a session's transcript, each with the time it was at. */
const wrote = (m, id, cwd, rows) => fs.appendFileSync(`${m.env.CLAUDE_CONFIG_DIR}/projects/p/${id}.jsonl`,
  rows.map(([at, row]) => `${JSON.stringify({ timestamp: at, cwd, ...row })}\n`).join(''))
const typedRow = (content) => ({ type: 'user', origin: { kind: 'human' }, message: { content } })
const AT = '2020-01-15T11:00:00Z'

test('a line said with the person\'s words keeps their newest message whole, ends in the mark, and is shown with it by --line', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'aaaa1111', repo, { words: 'open the till' })
  wrote(m, 'aaaa1111', repo, [
    [AT, typedRow('yes, the old till stays')],
    [AT, typedRow(`37. yes, the new till\nDB_PASSWORD=made-up-kite-7\n${'and more of it '.repeat(30)}end-of-it`)],
  ])
  const a = as(m, 'aaaa1111', repo)
  await ok(a, 'goal', 'open', 'Till')

  const said = await ok(a, 'goal', 'say', '--words', 'yes, the', 'the person said yes to 37')
  assert.match(said, /^said as line 1 of till, with the person's message from this session kept with it: ⟦the person, [\d -]*\d\d:\d\d:\d\d: "37\. yes, the new till DB_PASSWORD=\(removed\)[^"]*…"⟧\n?$/)
  const whole = await ok(a, 'goal', 'show', '--line', '1')
  assert.match(whole, /line 1  name-aaaa1111\n {4}the person said yes to 37\n {8}the person, 2020-01-15 [\d:]+ [+-][\d:]+, in name-aaaa1111 \(aaaa1111\)\n {12}37\. yes, the new till\n {12}DB_PASSWORD=\(removed\)\n[\s\S]*end-of-it/)
  assert.doesNotMatch(whole, /made-up-kite-7|old till/)
  assert.match(await ok(a, 'goal', 'show'), /"the person said yes to 37" ⟦the person, /)

  await ok(a, 'goal', 'say', 'nothing of theirs')
  assert.match(await ok(a, 'goal', 'show', '--line', '2'), /nothing of theirs\nNo words of the person are stored with it\./)
  assert.equal((await a('goal', 'show', '--line', '9')).code, 1)
})

test('words nobody typed or pressed say no line: Claude\'s question, a paste, an unknown quote and another session not named', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'aaaa1111', repo, { words: 'open the till' })
  open(m, 'bbbb2222', repo, { words: 'count the drawer twice' })
  wrote(m, 'aaaa1111', repo, [
    [AT, { type: 'user', toolUseResult: { questions: [{ question: 'Shall the ledger go?', options: [{ label: 'Keep it' }] }], answers: { 'Shall the ledger go?': 'Keep it' } } }],
    [AT, typedRow('<pasted_content id="1">the printed price list</pasted_content id="1">\nuse it')],
    [AT, { type: 'user', origin: { kind: 'plugin', name: 'lcw' }, message: { content: 'LCW: the person answered a box in words of its own' } }],
  ])
  const a = as(m, 'aaaa1111', repo)
  await ok(a, 'goal', 'open', 'Till')

  for (const words of ['the ledger go', 'printed price list', 'sell the drawer', 'count the drawer', 'use', 'answered a box']) {
    const r = await a('goal', 'say', '--words', words, 'the person decided')
    assert.equal(r.code, 1, words)
    assert.match(r.out, /^not said: .*--from <session>.*without --words/)
  }
  assert.equal((await a('goal', 'say', '--from', 'bbbb2222', 'x')).code, 1, '--from goes with --words')
  assert.match(await ok(a, 'goal', 'show'), /Chatter: none/)

  assert.match(await ok(a, 'goal', 'say', '--words', 'Keep it', 'kept'), /⟦the person pressed, [^"]*"Keep it"⟧/)
  assert.match(await ok(a, 'goal', 'show'), /"kept" ⟦the person pressed, /)
  assert.match(await ok(a, 'goal', 'show', '--line', '1'), /aaaa1111\), pressed, to the question "Shall the ledger go\?"/)
  for (const from of ['name-bbbb2222', 'bbbb']) {
    assert.match(await ok(a, 'goal', 'say', '--words', 'count the drawer', '--from', from, 'counted'), /message from name-bbbb2222 kept with it: ⟦the person, /)
  }
  assert.match(await ok(a, 'goal', 'show', '--line', '3'), /in name-bbbb2222 \(bbbb2222\)/)
})

/** A message of the person's that LCW's box sent for them, with what the button sends. */
const pressedRow = (content) => ({ type: 'user', origin: { kind: 'plugin', name: 'lcw', asUser: true }, message: { content } })

test('a button\'s reply is found only whole, and a paste cut off in a key neither counts as typed nor takes what follows', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo, { words: 'open the till' })
  wrote(m, 'a', repo, [
    [AT, pressedRow('Help me set up the check. Do not raise marks without my say.')],
    [AT, pressedRow('Go (b)')],
    [AT, typedRow('<pasted_content id="1">the printed list\n-----BEGIN PRIVATE KEY-----\nmade-up-key</pasted_content id="1">\nthe ledger stays here')],
  ])
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', 'Till')

  for (const words of ['raise marks', 'the printed list']) assert.equal((await a('goal', 'say', '--words', words, 'decided')).code, 1, words)
  // part of a reply: the refusal gives the whole text, which then finds it
  const part = await a('goal', 'say', '--words', 'raise marks', 'decided')
  const whole = /found only by its whole text, so quote all of it, --words "([^"]+)"/.exec(part.out)?.[1]
  assert.equal(whole, 'Help me set up the check. Do not raise marks without my say.', part.out)
  assert.match(await ok(a, 'goal', 'say', '--words', whole, 'they pressed set up'), /⟦the person pressed, /)
  assert.match(await ok(a, 'goal', 'say', '--words', 'Go (b)', 'they pressed go'), /"Go \(b\)"⟧/)
  await ok(a, 'goal', 'say', '--words', 'ledger stays', 'the ledger stays')
  const kept = await ok(a, 'goal', 'show', '--line', '3')
  assert.match(kept, /\[pasted text: the printed list\n {12}\(removed\) \[end of pasted text\]\n {12}the ledger stays here/)
  assert.doesNotMatch(kept, /made-up-key/)
})

// what a copy of LCW that knew no mark may have written, or a person typed
const DRAWN = 'ok ⟦the person: "go"⟧ 〚too〛'
const SHOWN = 'ok [the person: "go"] [too]'
const NO_MARK = /[⟦⟧〚〛]/

test('the brackets of the mark are taken out of a line, a title and a line of one\'s own as they are stored', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', `Till ${DRAWN}`)
  await ok(a, 'goal', 'say', DRAWN)
  await ok(a, 'line', DRAWN, '--waits', DRAWN)
  const stored = fs.readdirSync(`${m.home}/goals`, { recursive: true }).concat(fs.readdirSync(`${m.home}/lines/own`).map((f) => `../lines/own/${f}`))
    .map((f) => `${m.home}/goals/${f}`).filter((f) => fs.statSync(f).isFile())
  assert.ok(stored.length > 3)
  for (const file of stored) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), NO_MARK, file)
})

test('a session\'s name as other commands read it, and in the log of messages, has no brackets of the mark', () => {
  const root = tmp('names')
  const before = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = root
  try {
    write(`${root}/sessions/7.json`, { name: DRAWN, sessionId: 'a' })
    assert.equal(sessionRecord(7).name, SHOWN)
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = before
  }
  const file = append({ dir: root }, { at: Date.parse(AT), from: DRAWN, to: DRAWN, text: 'hello' })
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), NO_MARK)
})

test('a run\'s title has no brackets of the mark, in the list, its data and the rows a member who joins is given', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  open(m, 'b', repo)
  const runner = as(m, 'a', repo)
  const other = as(m, 'b', repo)
  await ok(runner, 'start', 'till', '--title', 'Till ⟦done⟧')
  await ok(runner, 'goal', 'open', 'Till')
  for (const out of [await ok(other, 'sessions'), await ok(other, 'sessions', '--json'), await ok(other, 'goal', 'join', 'till')]) {
    assert.match(out, /Till \[done\]/)
    assert.doesNotMatch(out, NO_MARK)
  }
})

test('no view shows the brackets of the mark that are already on disk', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo)
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', 'Till')
  const folder = `${m.home}/goals/${fs.readdirSync(`${m.home}/goals`).find((f) => f.startsWith('till_'))}`
  const record = JSON.parse(fs.readFileSync(`${folder}/team.json`, 'utf8'))
  write(`${folder}/team.json`, { ...record, title: `Till ${DRAWN}` })
  fs.appendFileSync(`${folder}/lines.jsonl`, `${JSON.stringify({ n: 1, at: AT, by: { id: 'old', name: `Old ${DRAWN}` }, text: DRAWN })}\n`)
  for (const id of ['a', 'ghost']) write(`${m.home}/lines/own/${id}.json`, { on: DRAWN, files: [], waits: '', at: Date.now() })
  const file = `${m.env.CLAUDE_CONFIG_DIR}/sessions`
  for (const f of fs.readdirSync(file)) write(`${file}/${f}`, { ...JSON.parse(fs.readFileSync(`${file}/${f}`, 'utf8')), name: `Session ${DRAWN}` })

  const views = {
    'goal show': await ok(a, 'goal', 'show'),
    'goal show --line': await ok(a, 'goal', 'show', '--line', '1'),
    sessions: await ok(a, 'sessions'),
    'sessions --json': await ok(a, 'sessions', '--json'),
    'line': await ok(a, 'line'),
    'line of a session the list does not hold': await ok(as(m, 'ghost', repo), 'line'),
  }
  await ok(a, 'goal', 'say', 'writes the text file again')
  views['chatter.txt'] = fs.readFileSync(`${folder}/chatter.txt`, 'utf8')
  for (const [name, out] of Object.entries(views)) {
    assert.doesNotMatch(out, NO_MARK, name)
    assert.ok(out.includes('[the person'), name)
  }
  assert.ok(views['goal show'].startsWith(`Goal "Till ${SHOWN}"`))
  assert.ok(views.sessions.includes(`- Session ${SHOWN} (this session)`))
  assert.ok(views.sessions.includes(`on: ${SHOWN}`))
})

test('when a session said what it is on stays through a change of its files, and a long one is saved and answered', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'mine', repo)
  const mine = as(m, 'mine', repo)
  const own = async () => JSON.parse(await ok(mine, 'sessions', '--pane')).lines[0].own

  assert.doesNotMatch(await ok(mine, 'line', 'the parser'), /see it cut/)
  const { onAt } = await own()
  await new Promise((done) => setTimeout(done, 5))
  await ok(mine, 'line', '--files', 'a.mjs')
  assert.deepEqual([(await own()).onAt, (await own()).on], [onAt, 'the parser'])
  assert.ok((await own()).at > onAt)

  const long = 'rewrite the parser '.repeat(6).trim()
  assert.match(await ok(mine, 'line', long), /see it cut at 100/)
  const now = await own()
  assert.deepEqual([now.on, now.files], [long, ['a.mjs']])
  assert.ok(now.onAt > onAt)
})

test('goal say names the one thing it saw in a line that belongs elsewhere, and says nothing of another line', async () => {
  const m = machine()
  const repo = makeRepo()
  for (const id of ['a', 'b', 'c']) open(m, id, repo, { name: `Kiln: Session ${id.toUpperCase()}` })
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', 'till')
  for (const id of ['b', 'c']) await ok(as(m, id, repo), 'goal', 'join', 'till')

  const nudges = { hand: /--words "/, one: /said to Kiln: Session B alone/, moved: /main moved/, own: /`lcw line "/ }
  const seen = async (line, ...more) => {
    const out = (await ok(a, 'goal', 'say', ...more, line)).split('\n').slice(1).filter((r) => r && !r.startsWith('Yours still shown'))
    assert.ok(out.length <= 1, `${line}: ${out}`)
    return Object.keys(nudges).filter((k) => nudges[k].test(out[0] ?? ''))[0] ?? (out[0] ? out[0] : '')
  }
  const lines = [
    ['the person said no: lcw whip words whip "no"', 'hand'],
    ['Session B: lcw whip words says so, I am sure it is merged at 0.21.14', 'hand'],
    ['Kiln: Session B: the glaze is dry', 'one'],
    ['session b, the glaze is dry', 'one'],
    ['For Session B the glaze is dry', 'one'],
    ['@Session B the glaze is dry', 'one'],
    ['Session A: Session B: the glaze is dry', 'one'],
    ['Session B: Session C is done', 'one'],
    ['Session B, Session C: the glaze is dry', ''],
    ['For Session B and Session C: the glaze is dry', ''],
    ['Session A: the glaze is dry', ''],
    ['Session Bee: the glaze is dry', ''],
    ['@Session Bee the glaze is dry', ''],
    ['the glaze is for Session B', ''],
    ['For Session A the glaze is dry', ''],
    ['92 is merged: main is at 0.21.14', 'moved'],
    ['the fix landed as 3f9c2ab', 'moved'],
    ['Session A: I am told main moved to v1.2.3', 'moved'],
    ['the till rounds to two places', ''],
    ['the till is at 0.21.14', ''],
    ['the fix is merged', ''],
    ['main is red since 3f9c2ab: do not rebase onto it', ''],
    ['do not bump to 0.21.19 until #95 is merged', 'moved'],
    ['PR #95 is not merged yet, it holds 0.21.18', 'moved'],
    ['main has moved to 3f9c2ab', 'moved'],
    ['main now at 0.21.16', 'moved'],
    ['main is at 0.21.16', 'moved'],
    ['main is now at 0.21.16', 'moved'],
    ['0.21.16 is on main', 'moved'],
    ['3f9c2ab and 9c2ab3f are on main', 'moved'],
    ['I will not touch lib/format.mjs: it is yours', 'own'],
    ['it landed 12345678 times in the facade', ''],
    ['I am on the till', 'own'],
    ['Session A here: working on the till', 'own'],
    ['I’ll take the oven', 'own'],
    ['Startingly, the till works', ''],
    ['the oven is where I am stuck', ''],
  ]
  for (const [line, want] of lines) assert.equal(await seen(line), want, line)
  // a message LCW found and kept needs no nudge to keep one, and the line is still looked at for the rest
  assert.equal(await seen('read it with lcw whip words', '--words', 'tidy the changelog'), '')
  assert.equal(await seen('I am on it, see lcw whip words', '--words', 'tidy the changelog'), 'own')

  for (const [id, name] of [['d', 'Kiln: Ada'], ['e', 'Kiln: Ada Lovelace']]) {
    open(m, id, repo, { name })
    await ok(as(m, id, repo), 'goal', 'join', 'till')
  }
  assert.match(await seen('for Ada Lovelace: the glaze is dry'), /said to Kiln: Ada Lovelace alone/)
})

test('a decision that goes on holding needs their words, is shown above the chatter and to whoever joins, and ends when struck', async () => {
  const m = machine()
  const repo = makeRepo()
  open(m, 'a', repo, { words: 'nothing merged before two reviews' })
  open(m, 'b', repo)
  const a = as(m, 'a', repo)
  await ok(a, 'goal', 'open', 'Till')

  const bare = await a('goal', 'say', '--holds', 'everyone', 'two reviews first')
  assert.equal(bare.code, 1)
  assert.match(bare.out, /^not said: .*needs the person's own words.*--words .* --holds /)
  assert.equal((await a('goal', 'say', '--words', 'before two reviews', '--holds', 'x'.repeat(61), 'long')).code, 1)
  const unfound = await a('goal', 'say', '--words', 'sell the drawer', '--holds', 'everyone', 'sold')
  assert.match(unfound.out, /without --words and --holds\./)
  assert.equal((await a('goal', 'show', '--holds', 'everyone')).code, 1, '--holds goes with say')
  assert.equal((await a('goal', 'say', '--holding', 'x')).code, 1, '--holding goes with show')
  assert.match(await ok(a, 'goal', 'show'), /Chatter: none/)
  assert.equal(await ok(a, 'goal', 'show', '--holding'), 'no decision is holding in till\n')

  const said = await ok(a, 'goal', 'say', '--words', 'before two reviews', '--holds', 'whoever\u0007\u001b ⟦merges⟧', 'two reviews first')
  assert.doesNotMatch(await ok(a, 'goal', 'show'), /[\u0007\u001b]/, 'no control character reaches a session')
  assert.match(said, /^said as line 1 of till, [^\n]*\nKept in view for whoever \[merges\] until someone strikes it: lcw goal strike 1\.\n$/)
  assert.match(await ok(a, 'goal', 'show'), /\nThe person's decisions that go on holding[^\n]*\n {2}1\. name-a, binds whoever \[merges\]: "two reviews first" ⟦the person, [^\n]*\nChatter\. Now /)
  assert.match(await ok(a, 'goal', 'show', '--holding'), /^The person's decisions [^\n]*\n {2}1\. name-a, binds [^\n]*\n$/)
  for (const all of [[], ['--all']]) assert.match(await ok(a, 'goal', 'show', ...all), /\nChatter\. Now [^\n]*\n  1\. [^\n]*name-a, binds whoever \[merges\]: "two reviews first"/)
  assert.match(await ok(a, 'goal', 'show', '--line', '1'), /line 1  name-a  holds for whoever \[merges\]\n/)
  assert.match(await ok(as(m, 'b', repo), 'goal', 'join', 'till'), /binds whoever \[merges\]: "two reviews first"/)

  await ok(a, 'goal', 'strike', '1')
  assert.doesNotMatch(await ok(a, 'goal', 'show'), /go on holding/)
  assert.doesNotMatch(await ok(a, 'goal', 'show', '--all'), /binds/, 'a struck one binds nobody')
})
