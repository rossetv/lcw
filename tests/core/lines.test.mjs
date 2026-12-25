import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { git, makeRepo, tmp } from './helpers.mjs'
import { sessionsLook } from '../../hooks/lcw-mod.mjs'
import { lately, openLines, repositoryOf, whoHolds, writeOwn } from '../../scripts/lib/lines.mjs'
import { processStamp } from '../../scripts/lib/share.mjs'

const NOW = Date.parse('2026-01-15T12:00:00Z')
const MIN = 60_000
const at = (minutesAgo) => new Date(NOW - minutesAgo * MIN).toISOString()

const children = []
after(() => children.forEach((c) => c.kill()))

/** A scratch machine of its own: LCW's home and Claude Code's config folder. */
function machine() {
  const root = tmp('lines')
  process.env.LCW_HOME = `${root}/lcw`
  process.env.CLAUDE_CONFIG_DIR = `${root}/claude`
  return root
}

const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

const transcriptFile = (id) => `${process.env.CLAUDE_CONFIG_DIR}/projects/p/${id}.jsonl`
const append = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, rows.map((r) => `${JSON.stringify(r)}\n`).join(''))
}

const said = (cwd, text, minutesAgo = 5) => ({ type: 'user', timestamp: at(minutesAgo), cwd, origin: { kind: 'human' }, message: { content: text } })
const call = (cwd, id, name, input, minutesAgo = 4) => ({ type: 'assistant', timestamp: at(minutesAgo), cwd, message: { content: [{ type: 'tool_use', id, name, input }] } })
const result = (cwd, id, minutesAgo = 3) => ({ type: 'user', timestamp: at(minutesAgo), cwd, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
const edit = (cwd, file, n) => call(cwd, `e${n}`, 'Edit', { file_path: `${cwd}/${file}` })

/** An open session: a process of its own, LCW's record of it, Claude Code's, and its transcript. */
function session(id, cwd, { rows = [], status = 'idle', record = {}, lcw = {}, pid } = {}) {
  if (!pid) {
    const child = spawn('sleep', ['600'], { stdio: 'ignore' })
    children.push(child)
    pid = child.pid
  }
  write(`${process.env.LCW_HOME}/sessions/${id}.json`, { claudePid: pid, claudeStart: processStamp(pid) ?? undefined, ...lcw })
  write(`${process.env.CLAUDE_CONFIG_DIR}/sessions/${pid}.json`, {
    pid, sessionId: id, name: `name-${id}`, cwd, kind: 'interactive', entrypoint: 'cli', status, startedAt: NOW - 60 * MIN, statusUpdatedAt: NOW - 2 * MIN, ...record,
  })
  append(transcriptFile(id), rows)
  return pid
}

/** A row Claude Code writes for a command it runs itself. */
const local = (cwd, content, minutesAgo, more) => ({ type: 'user', timestamp: at(minutesAgo), cwd, message: { role: 'user', content }, ...more })

const only = (options) => {
  const lines = openLines({ now: NOW, ...options })
  assert.equal(lines.length, 1)
  return lines[0]
}

test('a session with no run has a line with its name, project and the words that say what it is on', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'fix the flaky login test'), said(repo, 'yes please'), said(repo, '2')], status: 'busy' })
  const line = only()
  assert.deepEqual(
    [line.name, line.repo, line.checkout, line.state, line.words, line.run, line.files, line.agents, line.shells],
    ['name-s1', repo, repo, 'work', 'fix the flaky login test', null, null, null, null])
  assert.equal(line.project.toLowerCase(), path.basename(repo).toLowerCase())
})

test('a session is idle from the end of its turn, and lately for half an hour more', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'tidy the changelog', 90)] })
  const line = only()
  assert.equal(line.state, 'idle')
  assert.equal(line.since, NOW - 90 * MIN)
  assert.equal(lately(line, NOW), false)
  append(transcriptFile('s1'), [said(repo, 'now tidy the readme', 1)])
  assert.deepEqual([only().state, only().since, lately(only(), NOW)], ['idle', NOW - MIN, true])
})

test('a permission box and a question box make a session wait, and the answer puts it back to work', () => {
  machine()
  const repo = makeRepo()
  const pid = session('s1', repo, {
    rows: [said(repo, 'push the release'), call(repo, 't1', 'Bash', { command: 'git push origin main' })],
    status: 'waiting', record: { waitingFor: 'permission prompt' },
  })
  assert.deepEqual(only().asks, { kind: 'permission', text: 'git push origin main', tool: 'Bash' })
  assert.equal(only().state, 'waits')
  assert.equal(only().since, NOW - 2 * MIN)

  const record = `${process.env.CLAUDE_CONFIG_DIR}/sessions/${pid}.json`
  const rewrite = (change) => write(record, { ...JSON.parse(fs.readFileSync(record, 'utf8')), ...change })
  append(transcriptFile('s1'), [result(repo, 't1'), call(repo, 't2', 'AskUserQuestion', { questions: [{ question: 'Which colour?' }] })])
  rewrite({ waitingFor: 'input needed' })
  assert.deepEqual(only().asks, { kind: 'question', text: 'Which colour?', tool: 'AskUserQuestion' })

  append(transcriptFile('s1'), [result(repo, 't2')])
  rewrite({ status: 'busy', waitingFor: undefined })
  assert.deepEqual([only().state, only().asks], ['work', null])
})

test('an ended session is gone although another process has its pid', () => {
  machine()
  const repo = makeRepo()
  session('live', repo)
  session('ended', repo, { pid: process.pid, lcw: { claudeStart: 'Mon Jan  1 00:00:00 2001' } })
  assert.deepEqual(openLines({ now: NOW }).map((l) => l.id), ['live'])
})

test('a claude -p session is not listed', () => {
  machine()
  const repo = makeRepo()
  session('headless', repo, { record: { entrypoint: 'sdk-cli' } })
  assert.deepEqual(openLines({ now: NOW }), [])
})

test('a session started from a shell is counted in the one that started it', () => {
  const root = machine()
  const repo = makeRepo()
  session('s1', repo, { pid: process.pid })
  write(`${root}/claude.mjs`, 'setTimeout(() => {}, 600_000)')
  const child = spawn(process.execPath, [`${root}/claude.mjs`], { stdio: 'ignore' })
  children.push(child)
  session('headless', repo, { pid: child.pid, record: { entrypoint: 'sdk-cli' } })
  assert.equal(only({ want: ['shells'] }).shells, 1)
})

test('a file whose content reached main by a squash merge is no longer listed', () => {
  machine()
  const repo = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  fs.writeFileSync(`${tree}/landed.txt`, 'l\n')
  git(tree, 'add', 'landed.txt')
  git(tree, 'commit', '-q', '-m', 'add')
  fs.writeFileSync(`${tree}/a.txt`, 'two\n')
  session('s1', tree, { rows: [said(tree, 'add a landing page')] })
  assert.deepEqual(only({ want: ['files'] }).files, { list: ['a.txt', 'landed.txt'], more: 0, from: 'git' })

  git(repo, 'merge', '-q', '--squash', 'side')
  git(repo, 'commit', '-q', '-m', 'squashed')
  assert.deepEqual(only({ want: ['files'] }).files.list, ['a.txt'])
})

test('a long list of changed files is cut at 40 and counted, and the rest can still be asked about', () => {
  machine()
  const repo = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  for (let i = 10; i < 70; i++) fs.writeFileSync(`${tree}/f${i}.txt`, `${i}\n`)
  session('s1', tree)
  const line = only({ want: ['files'] })
  assert.deepEqual([line.files.list.length, line.files.more], [40, 20])
  assert.deepEqual(whoHolds('f69.txt', { lines: [line] }), { holders: [line], missed: [] })
  assert.deepEqual(whoHolds('a.txt', { lines: [line] }), { holders: [], missed: [] })
  assert.deepEqual(whoHolds('f69.txt', { lines: [line], until: 0 }), { holders: [], missed: [line] })
})

test('two sessions in one checkout list only the files each recorded editing', () => {
  machine()
  const repo = makeRepo()
  for (const name of ['one.txt', 'two.txt', 'bash.txt', 'mine.txt', 'ignored.log']) fs.writeFileSync(`${repo}/${name}`, `${name}\n`)
  fs.writeFileSync(`${repo}/.git/info/exclude`, '*.log\n')
  const diffed = { ...result(repo, 'b'), toolUseResult: { bashEditDiff: { files: [{ filePath: `${repo}/bash.txt` }] } } }
  session('s1', repo, { rows: [edit(repo, 'one.txt', 1), diffed, edit(repo, 'ignored.log', 2), edit(repo, 'a.txt', 3)] })
  session('s2', repo, { rows: [edit(repo, 'two.txt', 1)] })
  const files = Object.fromEntries(openLines({ now: NOW, want: ['files'] }).map((l) => [l.id, l.files]))
  // a.txt is as main has it, and mine.txt is the person's own
  assert.deepEqual([...files.s1.list].sort(), ['bash.txt', 'one.txt'])
  assert.deepEqual(files.s2, { list: ['two.txt'], more: 0, from: 'edits' })
})

test('only agents that are unfinished and written since the session started are at work', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'look everywhere', 90)], record: { startedAt: Date.now() - MIN } })
  const agents = transcriptFile('s1').replace('.jsonl', '/subagents')
  write(`${agents}/agent-a.meta.json`, {})
  write(`${agents}/agent-b.meta.json`, { finished: true })
  write(`${agents}/agent-c.meta.json`, { isWholeTurn: true })
  write(`${agents}/agent-d.meta.json`, {})
  const old = new Date(Date.now() - 10 * MIN)
  fs.utimesSync(`${agents}/agent-d.meta.json`, old, old)
  for (const n of 'abcd') write(`${agents}/agent-${n}.jsonl`, '')
  fs.utimesSync(`${agents}/agent-d.jsonl`, old, old)
  const line = only({ want: ['agents'] })
  assert.equal(line.agents, 1)
  assert.equal(lately(line, NOW), true)
})

test('a spent budget reads only the end of a long transcript, and a later caller with time reads it all', () => {
  machine()
  const repo = makeRepo()
  const padding = Array.from({ length: 3000 }, (_, i) => call(repo, `p${i}`, 'Read', { file_path: 'x'.repeat(1000) }))
  session('s1', repo, { rows: [said(repo, 'rework the whole parser'), ...padding] })
  assert.equal(only({ budget: 0 }).words, null)
  assert.equal(only({ budget: 0 }).words, null)
  assert.equal(only().words, 'rework the whole parser')
})

test('what a session wrote about itself shows, and expires', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'ship the page', 20)] })
  writeOwn('s1', { on: 'the landing page', waits: 'your go-ahead', forPerson: true, landing: true, at: NOW - 10 * MIN })
  let line = only()
  assert.deepEqual([line.state, line.asks.text, line.own.on, line.landing], ['waits', 'your go-ahead', 'the landing page', true])

  append(transcriptFile('s1'), [said(repo, 'go', 1)])
  line = only()
  assert.deepEqual([line.state, line.own.forPerson], ['idle', false])
  assert.equal(only({ want: ['files'] }).landing, false, 'nothing of it is left to land')
  assert.equal(openLines({ now: NOW + 3 * 60 * MIN })[0].landing, false, 'two hours have passed')
})

test('a landing seen landed stays over when the session changes a file again', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [edit(repo, 'x.txt', 1)] })
  fs.writeFileSync(`${repo}/x.txt`, 'new\n')
  writeOwn('s1', { landing: true, at: NOW - 10 * MIN })
  assert.equal(only({ want: ['files'] }).landing, true)
  git(repo, 'add', 'x.txt')
  git(repo, 'commit', '-qm', 'x')
  assert.equal(only({ want: ['files'] }).landing, false)
  fs.writeFileSync(`${repo}/x.txt`, 'newer\n')
  assert.equal(only({ want: ['files'] }).landing, false)
})

test('a run shows its stage and progress, and waits on a question that holds work up', () => {
  const root = machine()
  const repo = makeRepo()
  const runDir = `${root}/lcw/repos/r/runs/one`
  const state = (asks) => ({
    driver: 's1', repoRoot: repo, stage: 'Ship', status: 'running', asks,
    tasks: [{ id: 'T1', status: 'done' }, { id: 'T2', status: 'todo' }, { id: 'T3', status: 'dropped' }],
  })
  write(`${runDir}/state.json`, state([{ n: 1, text: 'Which name?', at: NOW - 7 * MIN }]))
  session('s1', repo, { status: 'busy', lcw: { runDir } })
  let line = only()
  assert.deepEqual([line.run, line.landing], [{ stage: 'Ship', progress: '1 of 2' }, true])
  assert.deepEqual([line.state, line.since, line.asks.text], ['waits', NOW - 7 * MIN, 'Which name?'])
  write(`${runDir}/state.json`, state([{ n: 1, text: 'Look when you can', nowait: true, at: NOW }]))
  assert.equal(only().state, 'work')
})

test('a session whose records cannot be read still has a line, beside the others', () => {
  machine()
  const repo = makeRepo()
  session('broken', repo, { rows: [said(repo, 'sort the imports')], status: 'waiting', record: { waitingFor: 'input needed' } })
  session('fine', repo, { rows: [said(repo, 'write the guide')], status: 'busy' })
  fs.mkdirSync(`${process.env.LCW_HOME}/lines/pos/broken.json`, { recursive: true }) // its position cannot be saved
  const lines = Object.fromEntries(openLines({ now: NOW }).map((l) => [l.id, l]))
  assert.deepEqual([lines.broken.name, lines.broken.state, lines.fine.words], ['name-broken', 'waits', 'write the guide'])
})

test('saved positions of an ended session are removed, and repo keeps only its sessions', () => {
  machine()
  const repo = makeRepo()
  const other = makeRepo()
  const pid = session('s1', repo, { rows: [said(repo, 'count the words')] })
  session('s2', other, { rows: [said(other, 'count the lines')] })
  assert.deepEqual(openLines({ now: NOW, repo }).map((l) => l.id), ['s1'])
  const saved = `${process.env.LCW_HOME}/lines/pos/s1.json`
  assert.ok(fs.existsSync(saved))
  fs.rmSync(`${process.env.CLAUDE_CONFIG_DIR}/sessions/${pid}.json`)
  fs.rmSync(`${process.env.LCW_HOME}/sessions/s1.json`)
  openLines({ now: NOW })
  assert.equal(fs.existsSync(saved), false)
})

test('a menu the person opened does not make a session wait, unless something is asking them', () => {
  const root = machine()
  const repo = makeRepo()
  const menu = { status: 'waiting', record: { waitingFor: 'dialog open' } }
  session('s1', repo, { ...menu, rows: [said(repo, 'run the build'), call(repo, 't1', 'Bash', { command: 'npm run build' })] })
  assert.deepEqual([only().state, only().asks], ['idle', null])

  append(transcriptFile('s1'), [result(repo, 't1'), call(repo, 't2', 'AskUserQuestion', { questions: [{ question: 'Which colour?' }] })])
  assert.deepEqual([only().state, only().asks.text], ['waits', 'Which colour?'])
  append(transcriptFile('s1'), [result(repo, 't2')])

  writeOwn('s1', { waits: 'your go-ahead', forPerson: true, at: NOW })
  assert.deepEqual([only().state, only().asks.text], ['waits', 'your go-ahead'])
  writeOwn('s1', null)

  const runDir = `${root}/lcw/repos/r/runs/one`
  write(`${runDir}/state.json`, { driver: 's1', repoRoot: repo, stage: 'Build', status: 'running', tasks: [], asks: [{ n: 1, text: 'Which name?', at: NOW }] })
  write(`${process.env.LCW_HOME}/sessions/s1.json`, { ...JSON.parse(fs.readFileSync(`${process.env.LCW_HOME}/sessions/s1.json`, 'utf8')), runDir })
  assert.deepEqual([only().state, only().asks.text], ['waits', 'Which name?'])
})

test('a waiting session with no call to show claims no permission', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'sort the imports')], status: 'waiting' })
  assert.deepEqual([only().state, only().asks], ['waits', null])
})

test('what an ended session wrote about itself is removed once it is a day old', () => {
  machine()
  const repo = makeRepo()
  session('live', repo)
  const file = (id) => `${process.env.LCW_HOME}/lines/own/${id}.json`
  const written = { live: 25, gone: 25, fresh: 23 }
  for (const [id, hoursAgo] of Object.entries(written)) {
    writeOwn(id, { on: 'x' })
    const then = new Date(NOW - hoursAgo * 60 * MIN)
    fs.utimesSync(file(id), then, then)
  }
  openLines({ now: NOW })
  assert.deepEqual(Object.keys(written).filter((id) => fs.existsSync(file(id))), ['live', 'fresh'])
})

test('a session keeps the repository it started in wherever its shell has moved, and a worktree of it stays its checkout', () => {
  const root = machine()
  const repo = makeRepo()
  const other = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  fs.writeFileSync(`${repo}/mine.txt`, 'm\n')
  fs.writeFileSync(`${other}/theirs.txt`, 't\n')
  session('s1', repo, { rows: [edit(repo, 'mine.txt', 1), edit(other, 'theirs.txt', 2), said(root, 'read my notes', 1)] })
  let line = only({ want: ['files'] })
  assert.deepEqual([line.repo, line.checkout, line.files.list, repositoryOf('s1')], [repo, repo, ['mine.txt'], repo])
  append(transcriptFile('s1'), [said(other, 'look next door', 1)])
  line = only({ want: ['files'] })
  assert.deepEqual([line.repo, line.checkout, line.files.list], [repo, repo, ['mine.txt']])
  append(transcriptFile('s1'), [said(tree, 'now the worktree', 1)])
  assert.deepEqual([only().repo, only().checkout], [repo, tree])

  session('s2', root, { rows: [said(repo, 'work from outside')] })
  assert.deepEqual([openLines({ now: NOW }).find((l) => l.id === 's2').repo, repositoryOf('s2')], [repo, null])
})

test('an agent that was interrupted or stopped is not at work, until it writes again', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'look everywhere', 90)], record: { startedAt: Date.now() - MIN } })
  const agents = transcriptFile('s1').replace('.jsonl', '/subagents')
  const stop = (content, more) => ({ type: 'user', ...more, message: { role: 'user', content } })
  const ends = {
    pressed: [stop([{ type: 'text', text: '[Request interrupted by user]' }])],
    midTool: [call(repo, 't1', 'Bash', { command: 'sleep 1' }), stop('[Request interrupted by user for tool use]', { interruptedBySystem: true }), { type: 'api-request' }],
    running: [call(repo, 't2', 'Bash', { command: 'npm run build' })],
  }
  for (const [name, rows] of Object.entries(ends)) {
    write(`${agents}/agent-${name}.meta.json`, {})
    append(`${agents}/agent-${name}.jsonl`, rows)
  }
  assert.equal(only({ want: ['agents'] }).agents, 1)
  append(`${agents}/agent-pressed.jsonl`, [call(repo, 't3', 'Read', {})])
  assert.equal(only({ want: ['agents'] }).agents, 2)
})

test('a run on a stacked branch lists only its own files, also after it merged the lower branch and main', () => {
  const root = machine()
  const repo = makeRepo()
  const commit = (cwd, name) => {
    fs.writeFileSync(`${cwd}/${name}`, `${name}\n`)
    git(cwd, 'add', name)
    git(cwd, 'commit', '-qm', name)
  }
  const main = git(repo, 'branch', '--show-current').trim()
  git(repo, 'checkout', '-qb', 'lower')
  commit(repo, 'lower.txt')
  const base = git(repo, 'rev-parse', 'HEAD').trim()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'upper', tree)
  commit(tree, 'own.txt')
  commit(repo, 'lower-later.txt')
  git(repo, 'checkout', '-q', main)
  commit(repo, 'on-main.txt')
  git(tree, 'merge', '-q', '--no-edit', 'lower')
  git(tree, 'merge', '-q', '--no-edit', main)
  const runDir = `${root}/lcw/repos/r/runs/one`
  const state = (where) => write(`${runDir}/state.json`, { driver: 's1', repoRoot: repo, stage: 'Build', status: 'running', tasks: [], ...where })
  state({ worktree: tree, base })
  session('s1', repo, { lcw: { runDir } })
  let line = only({ want: ['files'] })
  assert.deepEqual(line.files.list, ['own.txt'])
  assert.deepEqual(whoHolds('lower.txt', { lines: [line] }).holders, [])
  state({ shape: 'sweep', sweep: { waves: [{ n: 1, status: 'running', stage: 'Build', worktree: tree, base }] } })
  assert.deepEqual(only({ want: ['files'] }).files.list, ['own.txt'])
})

test('a command left running in the background does not keep an idle session at work', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'start the dev server', 90)], status: 'shell', record: { statusUpdatedAt: NOW - 90 * MIN } })
  const line = only()
  assert.deepEqual([line.state, line.since, lately(line, NOW)], ['idle', NOW - 90 * MIN, false])
})

test('a permission box never shows a call that was answered, although a later row repeats it', () => {
  machine()
  const repo = makeRepo()
  const resent = (id, name, input) => ({ type: 'api-request-blob', sessionId: 's1', hash: id, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } })
  session('s1', repo, {
    rows: [
      said(repo, 'make the demo'), call(repo, 't1', 'Edit', { file_path: `${repo}/app.js` }), result(repo, 't1'),
      resent('t1', 'Edit', { file_path: `${repo}/app.js` }),
    ],
    status: 'waiting', record: { waitingFor: 'permission prompt' },
  })
  assert.deepEqual(only().asks, { kind: 'permission', text: '', tool: null })

  const agents = transcriptFile('s1').replace('.jsonl', '/subagents')
  write(`${agents}/agent-a.meta.json`, {})
  append(`${agents}/agent-a.jsonl`, [call(repo, 'a1', 'Bash', { command: 'touch demo.flag' })])
  const record = { startedAt: Date.now() - MIN }
  const file = `${process.env.CLAUDE_CONFIG_DIR}/sessions`
  const name = `${file}/${fs.readdirSync(file)[0]}`
  write(name, { ...JSON.parse(fs.readFileSync(name, 'utf8')), ...record })
  assert.deepEqual(only().asks, { kind: 'permission', text: 'touch demo.flag', tool: 'Bash' })
})

const commit = (cwd, name) => {
  fs.writeFileSync(`${cwd}/${name}`, `${name}\n`)
  git(cwd, 'add', name)
  git(cwd, 'commit', '-qm', name)
}

test('files stay on the line after their worktree is removed, until their branch is merged or gone', () => {
  machine()
  const repo = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  session('s1', repo, { rows: [edit(tree, 'cart.txt', 1)] })
  commit(tree, 'cart.txt')
  commit(tree, 'unedited.txt')
  const files = () => only({ want: ['files'] }).files.list
  only()
  git(repo, 'worktree', 'remove', tree)
  assert.deepEqual(files(), ['cart.txt'])
  assert.equal(whoHolds('cart.txt', { lines: [only()] }).holders.length, 1)

  git(repo, 'update-ref', 'refs/remotes/origin/side', 'side')
  git(repo, 'branch', '-qD', 'side')
  assert.deepEqual(files(), ['cart.txt'])

  git(repo, 'merge', '-q', '--squash', 'origin/side')
  git(repo, 'commit', '-qm', 'squashed')
  assert.deepEqual(files(), [])
  git(repo, 'reset', '-q', '--hard', 'HEAD~1')
  assert.deepEqual(files(), ['cart.txt'])
  git(repo, 'merge', '-q', '--no-ff', '-m', 'merged', 'origin/side')
  assert.deepEqual(files(), [])
  git(repo, 'reset', '-q', '--hard', 'HEAD~1')
  git(repo, 'update-ref', '-d', 'refs/remotes/origin/side')
  assert.deepEqual(files(), [])
})

test('a finished run keeps its whole branch on the line, stacked as it was, though its worktree and local branch are gone', () => {
  const root = machine()
  const repo = makeRepo()
  git(repo, 'checkout', '-qb', 'lower')
  commit(repo, 'lower.txt')
  const base = git(repo, 'rev-parse', 'HEAD').trim()
  git(repo, 'checkout', '-q', '-')
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'upper', tree, base)
  commit(tree, 'own.txt')
  const runDir = `${root}/lcw/repos/r/runs/one`
  write(`${runDir}/state.json`, { driver: 's1', repoRoot: repo, stage: 'Ship', status: 'finished', tasks: [], branch: 'upper', base })
  session('s1', repo, { lcw: { runDir } })
  assert.deepEqual(only({ want: ['files'] }).files.list, ['own.txt'], 'its worktree still stands')
  git(repo, 'worktree', 'remove', tree)
  git(repo, 'update-ref', 'refs/remotes/origin/upper', 'upper')
  git(repo, 'branch', '-qD', 'upper')
  assert.deepEqual(only({ want: ['files'] }).files.list, ['own.txt'])
})

test('a command Claude Code runs itself moves neither what a session does nor since when', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, {
    rows: [said(repo, 'tidy the changelog', 90), call(repo, 't1', 'Read', {}, 80)],
    record: { statusUpdatedAt: NOW - MIN },
  })
  append(transcriptFile('s1'), [
    local(repo, '<local-command-caveat>Run in Claude Code, not sent to you.</local-command-caveat>', 1, { isMeta: true }),
    local(repo, '<command-name>/reload-plugins</command-name>\n<command-args></command-args>', 1),
    local(repo, [{ type: 'text', text: '<local-command-stdout>Reloaded</local-command-stdout>' }], 1),
    local(repo, 'The summarized conversation so far', 1, { isCompactSummary: true }),
  ])
  const line = only()
  assert.deepEqual([line.state, line.since, lately(line, NOW)], ['idle', NOW - 80 * MIN, false])
  append(transcriptFile('s1'), [call(repo, 't2', 'Read', {}, 1)])
  assert.equal(only().since, NOW - MIN, 'a command that starts a turn is seen by the turn')
})

test('a position saved before a local command was told apart is read anew', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'tidy the changelog', 80), local(repo, '<command-name>/reload-plugins</command-name>', 1)] })
  const file = transcriptFile('s1')
  write(`${process.env.LCW_HOME}/lines/pos/s1.json`, { read: { [file]: fs.statSync(file).size }, edits: {}, rowAt: NOW - MIN })
  assert.equal(only().since, NOW - 80 * MIN)
})

/** An idle session that holds nothing, its last turn 40 minutes ago, with all a whole look asks for. */
function closableSession({ edits = [], ...options } = {}) {
  const root = machine()
  const repo = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  session('s1', tree, { rows: [said(tree, 'tidy the changelog', 40)], ...options })
  return { root, repo, tree }
}
const whole = () => only({ want: ['files', 'agents', 'shells'] })

test('a session idle for half an hour that holds nothing can be closed, and a quick look does not say', () => {
  closableSession()
  assert.equal(whole().close, true)
  assert.equal(only().close, null)
  assert.equal(only({ want: ['files', 'agents'] }).close, null)
})

test('each thing a session holds keeps it from being closed', () => {
  const holds = {
    'idle for less than half an hour': ({ tree }) => append(transcriptFile('s1'), [said(tree, 'one more thing', 29)]),
    'a changed file': ({ tree }) => fs.writeFileSync(`${tree}/new.txt`, 'x\n'),
    'a wait it wrote': () => writeOwn('s1', { waits: 'the build', at: NOW - 40 * MIN }),
    'a question for the person': () => writeOwn('s1', { forPerson: true, at: NOW - MIN }),
    'an agent at work': () => {
      const agents = transcriptFile('s1').replace('.jsonl', '/subagents')
      write(`${agents}/agent-a.meta.json`, {})
      write(`${agents}/agent-a.jsonl`, '')
    },
    'a run that is not finished': ({ root, repo }) => {
      const runDir = `${root}/lcw/repos/r/runs/one`
      write(`${runDir}/state.json`, { driver: 's1', repoRoot: repo, stage: 'Build', status: 'paused', tasks: [], asks: [] })
      write(`${process.env.LCW_HOME}/sessions/s1.json`, { ...JSON.parse(fs.readFileSync(`${process.env.LCW_HOME}/sessions/s1.json`, 'utf8')), runDir })
    },
  }
  for (const [name, hold] of Object.entries(holds)) {
    const made = closableSession()
    hold(made)
    assert.equal(whole().close, false, name)
  }
  closableSession({ status: 'shell' })
  assert.deepEqual([whole().close, whole().shells], [false, 1], 'a command still running')
})

test('where a part of what a session holds cannot be read, whether it can be closed is not told', () => {
  const unread = {
    'its files': ({ repo }) => fs.writeFileSync(`${repo}/.git/worktrees/w/index`, 'broken'),
    'what it wrote': () => write(`${process.env.LCW_HOME}/lines/own/s1.json`, '{'),
    'its run': ({ root }) => {
      const runDir = `${root}/lcw/repos/r/runs/one`
      write(`${runDir}/state.json`, '{')
      write(`${process.env.LCW_HOME}/sessions/s1.json`, { ...JSON.parse(fs.readFileSync(`${process.env.LCW_HOME}/sessions/s1.json`, 'utf8')), runDir })
    },
    'its transcript': () => fs.rmSync(transcriptFile('s1')),
  }
  for (const [name, spoil] of Object.entries(unread)) {
    const made = closableSession()
    spoil(made)
    assert.equal(whole().close, null, name)
  }
  closableSession({ status: null })
  assert.equal(whole().close, null, 'what runs in it')
})

test('a pull request is given while files are not on main and main holds no merge of it', () => {
  machine()
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', 'https://example.test/owner/thing.git')
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  const link = (prNumber, prRepository = 'owner/thing') => ({ type: 'pr-link', prNumber, prRepository, timestamp: at(3) })
  session('s1', tree, { rows: [link(61), link(62)] })
  const pr = () => only({ want: ['files'] }).pr
  assert.equal(pr(), null, 'nothing is left to merge')
  fs.writeFileSync(`${tree}/new.txt`, 'x\n')
  assert.equal(pr(), 62)
  assert.equal(only().pr, null, 'no files were asked for')

  git(repo, 'commit', '-q', '--allow-empty', '-m', 'docs: say more', '-m', 'as in (#62), see Merge pull request #620 ')
  assert.equal(pr(), 62, 'a mention is no merge')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'feat: a thing (#62)')
  assert.equal(pr(), null, 'squashed')
  git(repo, 'reset', '-q', '--hard', 'HEAD~1')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'Merge pull request #62 from owner/side')
  assert.equal(pr(), null, 'merged')

  append(transcriptFile('s1'), [link(7, 'someone/else')])
  assert.equal(pr(), null, 'of another repository')
})

test('a pasted image, a path or a link alone does not replace what a session is on', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, {
    rows: ['fix the flaky login test', '[Image #1]', '[Image #1] [Image #2]', '/tmp/shots/one.png', 'https://example.test/a/b', '~/notes/plan.md [Image #3]']
      .map((text) => said(repo, text)),
  })
  assert.equal(only().words, 'fix the flaky login test')
  append(transcriptFile('s1'), [said(repo, 'now the second parser [Image #4]', 1)])
  assert.equal(only().words, 'now the second parser [Image #4]')
})

test('a quick look keeps what only a whole one tells, and whether it can be closed only while no turn came between', () => {
  const line = (more) => ({ id: 's1', state: 'idle', since: 5, files: null, agents: null, shells: null, pr: null, close: null, ...more })
  const last = { lines: [line({ files: { list: ['a'], more: 0 }, agents: 0, shells: 0, pr: 62, close: false })], goals: [] }
  const after = (more) => sessionsLook(JSON.stringify({ lines: [line(more)], goals: [] }), last, false).lines[0]
  assert.deepEqual([after({}).close, after({}).pr, after({}).files.list], [false, 62, ['a']])
  assert.equal(after({ since: 9 }).close, null)
  assert.equal(after({ state: 'work' }).close, null)
  assert.equal(sessionsLook(JSON.stringify({ lines: [line({})], goals: [] }), null, false).lines[0].close, null)
  assert.equal(sessionsLook(JSON.stringify({ lines: [line({})], goals: [] }), { lines: [line({ unsure: true })], goals: [] }, false).lines[0].unsure, true)
  last.lines[0] = { ...last.lines[0], asked: true, wakes: false }
  assert.deepEqual([after({ asked: null, wakes: null }).asked, after({ asked: null, wakes: null }).wakes, after({ asked: false }).asked], [true, false, false])
})

const recap = (content, minutesAgo) => ({ type: 'system', subtype: 'away_summary', content, timestamp: at(minutesAgo) })

test('the last recap is kept in its first sentence, moves no time and ends when the person asks for something new', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'make it fast', 50), recap('An older one.', 45)] })
  const before = only()
  append(transcriptFile('s1'), [recap('Goal: make [the importer](https://x.test/a) faster, see https://x.test/b; it is a finished draft. Next: merge it. (turn off recaps in /config)', 20)])
  const line = only()
  assert.deepEqual(line.recap, { text: 'Goal: make the importer faster, see; it is a finished draft.', at: NOW - 20 * MIN })
  assert.deepEqual([line.at, line.since], [before.at, before.since])
  append(transcriptFile('s1'), [recap(`${'word '.repeat(40)}end.`, 10)])
  const cut = only().recap.text
  assert.equal(cut.length <= 100 && cut.endsWith('word…'), true, cut)
  append(transcriptFile('s1'), [said(repo, 'https://example.test/a', 5)])
  assert.notEqual(only().recap, null)
  append(transcriptFile('s1'), [said(repo, 'now the parser', 4)])
  assert.equal(only().recap, null)
})

test('only a whole look says it could not tell whether a session holds work', () => {
  closableSession()
  assert.deepEqual([whole().unsure, only().unsure], [false, false])
  // a note that cannot be read may say it waits for something
  write(`${process.env.LCW_HOME}/lines/own/s1.json`, '{')
  assert.deepEqual([whole().close, whole().unsure, only().unsure], [null, true, false])
})

const bash = (cwd, command, n, minutesAgo = 50) => call(cwd, `b${n}`, 'Bash', { command }, minutesAgo)
const all = () => Object.fromEntries(openLines({ now: NOW, want: ['files', 'agents', 'shells'] }).map((l) => [l.id, l]))

test('a worktree is held by the session that made it, however its files changed, not by one that only stands in it', () => {
  machine()
  const repo = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  session('maker', repo, { rows: [said(repo, 'build it', 50), bash(repo, `cd ${repo}/.claude && git worktree add -q -b side worktrees/w`, 1)] })
  session('reader', repo, { rows: [said(tree, 'look at it', 40), bash(tree, `cd ${tree} && ls`, 2, 40)] })
  // what an agent does by shell leaves no edit in any transcript
  commit(tree, 'built.txt')
  fs.writeFileSync(`${tree}/half.txt`, 'h\n')
  let lines = all()
  assert.deepEqual([lines.maker.files.list, lines.maker.close], [['half.txt', 'built.txt'], false])
  assert.deepEqual([lines.reader.files.list, lines.reader.close], [[], true])

  fs.rmSync(`${tree}/half.txt`)
  git(repo, 'worktree', 'remove', tree)
  assert.deepEqual(all().maker.files.list, ['built.txt'], 'the worktree is gone and its branch is not merged')
  git(repo, 'merge', '-q', '--no-ff', '-m', 'merged', 'side')
  lines = all()
  assert.deepEqual([lines.maker.files.list, lines.maker.close], [[], true])
})

test('a worktree an agent of the session made or it entered is its own', () => {
  machine()
  const repo = makeRepo()
  for (const name of ['agents', 'entered']) {
    git(repo, 'worktree', 'add', '-q', '-b', name, `${repo}/.claude/worktrees/${name}`)
    fs.writeFileSync(`${repo}/.claude/worktrees/${name}/${name}.txt`, 'x\n')
  }
  session('s1', repo, { rows: [said(repo, 'go', 50), call(repo, 't1', 'EnterWorktree', { name: 'entered' }, 45)] })
  append(`${transcriptFile('s1').replace('.jsonl', '/subagents')}/agent-a.jsonl`, [bash(repo, 'git worktree add .claude/worktrees/agents', 1)])
  assert.deepEqual(all().s1.files.list.sort(), ['agents.txt', 'entered.txt'])
})

test('unmerged work nobody holds that a session may have made leaves it untold whether it can be closed', () => {
  machine()
  const repo = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  fs.writeFileSync(`${tree}/left.txt`, 'x\n')
  session('named', repo, { rows: [said(repo, 'go', 50), bash(repo, `python3 - <<'X'\nopen('.claude/worktrees/w/left.txt', 'w')\nX`, 1)] })
  session('other', repo, { rows: [said(repo, 'go', 50)] })
  let lines = all()
  assert.deepEqual([lines.named.close, lines.other.close], [null, true])

  fs.rmSync(`${tree}/left.txt`)
  assert.equal(all().named.close, true, 'named, but nothing in it is unmerged')
  fs.writeFileSync(`${repo}/stray.txt`, 'x\n')
  lines = all()
  assert.deepEqual([lines.named.close, lines.other.close, lines.other.files.list], [null, null, []], 'uncommitted where they stand')
})

test('a session whose last message asks something, or that will wake by itself, is not offered for closing', () => {
  const reply = (cwd, text, more) => ({ type: 'assistant', timestamp: at(40), cwd, message: { content: [{ type: 'text', text }], ...more } })
  const after = (rows) => {
    const { tree } = closableSession()
    append(transcriptFile('s1'), rows(tree))
    const { asked, wakes, close, state } = whole()
    return [asked, wakes, close, state]
  }
  assert.deepEqual(after((tree) => [reply(tree, 'Done. Shall I merge it?')]), [true, false, false, 'idle'])
  assert.deepEqual(after((tree) => [reply(tree, 'Shall I merge it?'), reply(tree, 'No response requested.', { model: '<synthetic>' })]), [true, false, false, 'idle'])
  const quoted = 'You said "why?". The `a ? b : c` is in [the page](https://x.test/p?q=1) and https://x.test/?a\n```\nwhat?\n```\n> really?\nDone.'
  assert.deepEqual(after((tree) => [reply(tree, 'Which one?'), reply(tree, quoted)]), [false, false, true, 'idle'])

  const wakeup = (tree, minutes) => [
    call(tree, 'w', 'ScheduleWakeup', { delaySeconds: 3600, prompt: 'go on' }, 40),
    { ...result(tree, 'w', 40), toolUseResult: { scheduledFor: NOW + minutes * MIN } },
  ]
  assert.deepEqual(after((tree) => wakeup(tree, 20)), [false, true, false, 'idle'])
  assert.deepEqual(after((tree) => wakeup(tree, -5)), [false, false, true, 'idle'])
  assert.deepEqual(after((tree) => [...wakeup(tree, 20), call(tree, 'x', 'ScheduleWakeup', { stop: true }, 39)]), [false, false, true, 'idle'])
})
