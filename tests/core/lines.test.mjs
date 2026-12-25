import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { git, makeRepo, tmp } from './helpers.mjs'
import { sessionsLook } from '../../hooks/lcw-mod.mjs'
import { asksFile } from '../../lib/key.mjs'
import { lately, openLines as openLinesHere, repositoryOf, whoHolds, writeOwn } from '../../scripts/lib/lines.mjs'
import { processStamp } from '../../scripts/lib/share.mjs'

const NOW = Date.parse('2026-01-15T12:00:00Z')
const MIN = 60_000
const at = (minutesAgo) => new Date(NOW - minutesAgo * MIN).toISOString()

const children = []
after(() => children.forEach((c) => c.kill()))

/** The lines of a machine whose temporary folder is not the one these tests make their repositories in. */
function openLines(options) {
  const was = process.env.TMPDIR
  process.env.TMPDIR = '/nowhere'
  try { return openLinesHere(options) } finally { if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was }
}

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

/** The asks a session raised with no run, as lcw ask keeps them. */
const asked = (id, ...asks) => write(asksFile(process.env.LCW_HOME, id), asks)
const ask = (n, more) => ({ n, text: `Question ${n}?`, at: NOW - n * MIN, ...more })
/** A line's record as an older version of LCW leaves it, saying the session waits on the person. */
const olderWait = (id) => write(`${process.env.LCW_HOME}/lines/own/${id}.json`, { on: '', onAt: NOW, files: [], filesAt: NOW, waits: 'your go-ahead', forPerson: true, landing: false, at: NOW - 40 * MIN })

test('what a session wrote about itself shows, and expires', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'ship the page', 20)] })
  writeOwn('s1', { on: 'the landing page', waits: 'your go-ahead', landing: true, at: NOW - 10 * MIN })
  const line = only()
  assert.deepEqual([line.state, line.asks, line.own.waits, line.own.on, line.landing], ['idle', null, 'your go-ahead', 'the landing page', true])
  assert.equal(only({ want: ['files'] }).landing, false, 'nothing of it is left to land')
  assert.equal(openLines({ now: NOW + 3 * 60 * MIN })[0].landing, false, 'two hours have passed')
})

test('what was asked before a /clear makes the session wait no more', () => {
  machine()
  const repo = makeRepo()
  const pid = session('old', repo, { rows: [said(repo, 'fix it')] })
  asked('old', ask(1))
  assert.equal(only().state, 'waits')
  session('new', repo, { pid, rows: [said(repo, 'something else')] })
  assert.deepEqual([only().state, only().asks], ['idle', null])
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

test('a landing is over once main has moved, whatever is still left to land', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [edit(repo, 'x.txt', 1)] })
  fs.writeFileSync(`${repo}/x.txt`, 'new\n')
  const mark = { landing: true, at: NOW - 10 * MIN }
  writeOwn('s1', { ...mark, landingMain: { repo, tip: git(repo, 'rev-parse', 'main') } })
  assert.equal(only({ want: ['files'] }).landing, true)
  commit(repo, 'b.txt')
  assert.equal(only().landing, false)
  assert.equal(JSON.parse(fs.readFileSync(`${process.env.LCW_HOME}/lines/own/s1.json`, 'utf8')).landing, false)
  // a mark that kept no commit of main has only its age and what is left to go by
  writeOwn('s1', mark)
  assert.equal(only({ want: ['files'] }).landing, true)
})

test('the two hours of a landing count from the mark, not from the last writing of the line', () => {
  machine()
  session('s1', makeRepo())
  writeOwn('s1', { on: 'the page', landing: true, landingAt: NOW - 180 * MIN, at: NOW - MIN })
  assert.equal(only().landing, false)
})

test('a run shows its stage and progress, and waits on a question that holds work up', () => {
  const root = machine()
  const repo = makeRepo()
  const runDir = `${root}/lcw/repos/r/runs/one`
  const state = (asks) => ({
    driver: 's1', repoRoot: repo, stage: 'Ship', status: 'running', asks,
    tasks: [{ id: 'T1', status: 'done' }, { id: 'T2', status: 'todo' }, { id: 'T3', status: 'dropped' }], title: 'The new till',
  })
  write(`${runDir}/state.json`, state([{ n: 1, text: 'Which name?', at: NOW - 7 * MIN }]))
  session('s1', repo, { status: 'busy', lcw: { runDir } })
  let line = only()
  assert.deepEqual([line.run, line.landing], [{ stage: 'Ship', progress: '1 of 2', title: 'The new till' }, true])
  assert.deepEqual([line.state, line.since, line.asks.text], ['waits', NOW - 7 * MIN, 'Which name?'])
  write(`${runDir}/state.json`, state([{ n: 1, text: 'Look when you can', nowait: true, at: NOW }]))
  assert.equal(only().state, 'work')
})

test('a session whose records cannot be read still has a line, beside the others', () => {
  machine()
  const repo = makeRepo()
  session('broken', repo, { rows: [said(repo, 'sort the imports')], status: 'waiting', record: { waitingFor: 'input needed' } })
  session('fine', repo, { rows: [said(repo, 'write the guide')], status: 'busy' })
  openLines({ now: NOW })
  const saved = fs.readdirSync(`${process.env.LCW_HOME}/lines`, { recursive: true }).find((name) => name.endsWith('broken.json'))
  fs.rmSync(`${process.env.LCW_HOME}/lines/${saved}`)
  fs.mkdirSync(`${process.env.LCW_HOME}/lines/${saved}`) // its position cannot be saved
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
  const lines = `${process.env.LCW_HOME}/lines`
  const saved = fs.readdirSync(lines, { recursive: true }).filter((name) => name.endsWith('s1.json'))
  assert.equal(saved.length, 1)
  fs.rmSync(`${process.env.CLAUDE_CONFIG_DIR}/sessions/${pid}.json`)
  fs.rmSync(`${process.env.LCW_HOME}/sessions/s1.json`)
  openLines({ now: NOW })
  assert.equal(fs.existsSync(`${lines}/${saved[0]}`), false)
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

  asked('s1', ask(1, { nowait: true }), ask(2))
  assert.deepEqual([only().state, only().asks, only().since], ['waits', { kind: 'question', text: 'Question 2?', tool: null }, NOW - 2 * MIN])
  asked('s1', ask(1, { nowait: true }))
  assert.deepEqual([only().state, only().asks], ['idle', null], 'one that holds nothing makes nobody wait')
  asked('s1')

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

test('an ask of a session that is closed waits a month for it to be opened again', () => {
  machine()
  session('live', makeRepo())
  const file = (id) => `${process.env.LCW_HOME}/asks/${id}.json`
  for (const [id, days] of [['closed', 3], ['old', 31]]) {
    write(file(id), [{ n: 1, text: 'Which colour?', at: NOW }])
    const then = new Date(NOW - days * 24 * 60 * MIN)
    fs.utimesSync(file(id), then, then)
  }
  openLines({ now: NOW })
  assert.deepEqual(['closed', 'old'].filter((id) => fs.existsSync(file(id))), ['closed'])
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

test('another version of LCW that read a transcript first hides nothing of it', () => {
  machine()
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'tidy the changelog', 80), edit(repo, 'b.txt', 1)] })
  fs.writeFileSync(`${repo}/b.txt`, 'b\n')
  const file = transcriptFile('s1')
  write(`${process.env.LCW_HOME}/lines/pos/s1.json`, { v: 4, read: { [file]: fs.statSync(file).size }, edits: {}, made: {}, named: {} })
  assert.deepEqual([only().words, only({ want: ['files'] }).files.list], ['tidy the changelog', ['b.txt']])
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
    'a file it is about to change': () => writeOwn('s1', { files: ['till.js'], at: NOW - 40 * MIN }),
    'a question for the person that holds nothing': () => asked('s1', ask(1, { nowait: true })),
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
  closableSession()
  writeOwn('s1', { files: ['till.js'], at: NOW - 121 * MIN })
  assert.deepEqual([whole().close, whole().own.files], [true, []], 'files it named long ago, which a shell command may have changed')
  closableSession()
  olderWait('s1')
  assert.equal(whole().close, false, 'its words still say it waits')
  closableSession()
  write(`${process.env.LCW_HOME}/lines/own/s1.json`, { on: '', files: [], waits: '', forPerson: true, at: NOW - 40 * MIN })
  assert.deepEqual([whole().state, whole().close], ['idle', true], 'what an older version wrote of waiting on the person counts no more')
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

const link = (prNumber, prRepository = 'owner/thing', minutesAgo = 41) => ({ type: 'pr-link', prNumber, prRepository, timestamp: at(minutesAgo) })

test('the last pull request main holds no merge of is given, with or without files, and keeps the session', () => {
  machine()
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', 'https://example.test/owner/thing.git')
  session('s1', repo, { rows: [said(repo, 'go', 50), link(61, 'owner/thing', 45), link(62)] })
  const seen = () => { const { pr, close } = whole(); return [pr, close] }
  assert.deepEqual(seen(), [62, false])
  assert.equal(only().pr, null, 'a quick look does not say')

  git(repo, 'commit', '-q', '--allow-empty', '-m', 'docs: say more', '-m', 'as in (#62), see Merge pull request #620 ')
  assert.deepEqual(seen(), [62, false], 'a mention is no merge')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'feat: a thing (#62)')
  assert.deepEqual(seen(), [61, false], 'squashed, and the one before is still open')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'Merge pull request #61 from owner/side')
  assert.deepEqual(seen(), [null, true], 'both merged')

  append(transcriptFile('s1'), [link(7, 'someone/else')])
  assert.deepEqual(seen(), [null, null], 'of a repository that is not here')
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
  last.lines[0] = { ...last.lines[0], keep: 'it watches the other sessions' }
  assert.equal(after({}).keep, 'it watches the other sessions')
  assert.equal(after({ since: 9 }).keep, undefined)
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
const all = (now = NOW) => Object.fromEntries(openLines({ now, want: ['files', 'agents', 'shells'] }).map((l) => [l.id, l]))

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

/** Runs fn with what git commits in it dated so many minutes ago. */
function dated(minutesAgo, fn) {
  process.env.GIT_COMMITTER_DATE = process.env.GIT_AUTHOR_DATE = at(minutesAgo)
  try { return fn() } finally { delete process.env.GIT_COMMITTER_DATE; delete process.env.GIT_AUTHOR_DATE }
}
const wrote = (file, minutesAgo) => {
  fs.writeFileSync(file, `${file}\n`)
  fs.utimesSync(file, new Date(at(minutesAgo)), new Date(at(minutesAgo)))
}
const branched = (cwd, branch, name, minutesAgo) => dated(minutesAgo, () => { git(cwd, 'checkout', '-qb', branch); commit(cwd, name) })

/** A repository with a remote of its own to push to. */
function pushable() {
  const repo = makeRepo()
  const remote = tmp('remote')
  git(remote, 'init', '-q', '--bare')
  git(repo, 'remote', 'add', 'origin', remote)
  git(repo, 'push', '-q', 'origin', 'main')
  return repo
}

/** Whether a session that ran these commands 50 minutes ago and stopped 40 minutes ago can be closed. */
function closeAfter(cwd, commands, rows = []) {
  session('s1', cwd, { rows: [said(cwd, 'go', 55), ...commands.map((command, i) => bash(cwd, command, i)), ...rows, result(cwd, 'b0', 40)] })
  return all().s1.close
}

test('work in a second repository keeps a session from being called safe to close', () => {
  const works = {
    'a file it edited': (other) => { wrote(`${other}/x.txt`, 45); return ['ls', edit(other, 'x.txt', 1)] },
    'a worktree with a commit': (other) => {
      git(other, 'worktree', 'add', '-q', '-b', 'side', `${other}-w`)
      dated(45, () => commit(`${other}-w`, 'x.txt'))
      return [`cd ${other} && git worktree add -b side ../w && make`]
    },
    'a path up to what a shell fills in': (other) => { wrote(`${other}/x.txt`, 45); return [`for n in 1 2; do ./gen > ${path.dirname(other)}/$n/x.txt; done`] },
    'a path with a space, quoted': (other) => {
      fs.renameSync(other, `${other} b`)
      wrote(`${other} b/x.txt`, 45)
      return [`./gen "${other} b/x.txt"`]
    },
    'a script it wrote': (other) => { wrote(`${other}/x.txt`, 45); return ['sh go.sh', call('/', 'w', 'Write', { file_path: '/nowhere/go.sh', content: `cd ${other}\nmake` })] },
  }
  for (const [name, work] of Object.entries(works)) {
    const root = machine()
    fs.mkdirSync(`${root}/dev`)
    const other = `${root}/dev/other`
    fs.renameSync(makeRepo(), other)
    const [command, ...rows] = work(other)
    assert.equal(closeAfter(makeRepo(), [command], rows), null, name)
  }
  const root = machine()
  const [one, two] = [`${root}/dev/one`, `${root}/dev/two`]
  fs.mkdirSync(`${root}/dev`)
  for (const repo of [one, two]) fs.renameSync(makeRepo(), repo)
  wrote(`${two}/x.txt`, 45)
  assert.equal(closeAfter(`${root}/dev`, ['for r in *; do make -C $r; done']), null, 'started above the repositories')
})

test('work done by shell alone in its own repository keeps a session from being called safe to close', () => {
  const works = {
    'a branch pushed from the main checkout': (repo) => { branched(repo, 'feat', 'x.txt', 45); git(repo, 'push', '-q', 'origin', 'feat'); git(repo, 'checkout', '-q', 'main') },
    'a pushed branch deleted here': (repo) => {
      branched(repo, 'feat', 'x.txt', 45)
      git(repo, 'push', '-q', 'origin', 'feat')
      git(repo, 'checkout', '-q', 'main')
      git(repo, 'branch', '-qD', 'feat')
    },
    'files on a branch it stands on': (repo) => { git(repo, 'checkout', '-qb', 'feat'); wrote(`${repo}/x.txt`, 45) },
    'a file taken away': (repo) => { fs.rmSync(`${repo}/a.txt`); fs.utimesSync(repo, new Date(at(45)), new Date(at(45))) },
    'a stash': (repo) => { fs.writeFileSync(`${repo}/a.txt`, 'two\n'); dated(45, () => git(repo, 'stash', '-q')) },
    'a detached worktree': (repo) => { git(repo, 'worktree', 'add', '-q', '--detach', `${repo}-w`); dated(45, () => commit(`${repo}-w`, 'x.txt')) },
    'worktrees made in a loop': (repo) => { git(repo, 'worktree', 'add', '-q', '-b', 'n1', `${repo}-1`); dated(45, () => commit(`${repo}-1`, 'x.txt')) },
  }
  for (const [name, work] of Object.entries(works)) {
    machine()
    const repo = pushable()
    work(repo)
    assert.equal(closeAfter(repo, ['for n in 1 2; do git worktree add "../w-$n" -b "n$n"; done; sh do.sh']), null, name)
  }
  machine()
  const repo = pushable()
  git(repo, 'config', 'remote.origin.url', 'https://example.test/owner/thing.git')
  branched(repo, 'feat', 'x.txt', 45)
  git(repo, 'checkout', '-q', 'main')
  assert.equal(closeAfter(repo, ['sh do.sh'], [link(7)]), false, 'with its pull request')
})

test('a commit left behind on a detached head keeps a session from being called safe to close', () => {
  const left = (dir) => {
    const was = git(dir, 'branch', '--show-current').trim()
    git(dir, 'checkout', '-q', '--detach')
    dated(45, () => commit(dir, 'x.txt'))
    git(dir, 'checkout', '-q', was)
  }
  const works = {
    'in the main checkout': (repo) => { left(repo); return repo },
    'in the linked worktree it works in': (repo) => { git(repo, 'worktree', 'add', '-q', '-b', 'side', `${repo}-w`); left(`${repo}-w`); return `${repo}-w` },
  }
  for (const [name, work] of Object.entries(works)) {
    machine()
    assert.equal(closeAfter(work(makeRepo()), ['sh do.sh']), null, name)
  }
})

test('work from before a session was resumed is still its own', () => {
  machine()
  const repo = makeRepo()
  wrote(`${repo}/x.txt`, 200)
  session('s1', repo, { rows: [said(repo, 'go', 220), said(repo, 'and?', 40)] })
  assert.equal(all().s1.close, null)
})

test('what an agent did after the last turn of its session ended is still the session\'s', () => {
  machine()
  const repo = makeRepo()
  wrote(`${repo}/x.txt`, 34)
  const agent = `${transcriptFile('s1').replace('.jsonl', '/subagents')}/agent-a.jsonl`
  append(agent, [bash(repo, 'sh do.sh', 9, 34)])
  fs.utimesSync(agent, new Date(at(33)), new Date(at(33)))
  assert.equal(closeAfter(repo, ['ls']), null)
})

test('a folder that only holds an empty .git is no repository that could not be read', () => {
  const root = machine()
  fs.mkdirSync(`${root}/husk/.git`, { recursive: true })
  assert.equal(closeAfter(makeRepo(), [`ls ${root}/husk`]), true)
})

test('a repository cloned by a command that had not run when it was read is looked at', () => {
  const root = machine()
  const repo = makeRepo()
  const now = Date.now()
  const row = (r) => ({ ...r, timestamp: new Date(now).toISOString() })
  session('s1', repo, { rows: [row(said(repo, 'go')), row(bash(repo, `git clone u ${root}/new && cd ${root}/new && make`, 1))], record: { startedAt: now } })
  all(now)
  fs.renameSync(makeRepo(), `${root}/new`)
  fs.writeFileSync(`${root}/new/x.txt`, 'x\n')
  assert.equal(all(now + 40 * MIN).s1.close, null)
})

test('a worktree is traced to its maker by the names in the command, also once pushed and removed before anybody looked', () => {
  const adds = {
    'the branch after the path': (tree) => `git worktree add ../${path.basename(tree)} -b side`,
    'values it sets itself': (tree) => `WT=${tree}; B=side; git worktree add "$WT" -b "$B"; cd "$WT" && make`,
  }
  for (const gone of [false, true]) {
    for (const [name, add] of Object.entries({ ...adds, 'no branch named': (tree) => `git worktree add ../${path.basename(tree)}` })) {
      machine()
      const repo = pushable()
      const tree = `${repo}-w`
      git(repo, 'worktree', 'add', '-q', tree, '-b', name === 'no branch named' ? path.basename(tree) : 'side')
      commit(tree, 'x.txt')
      if (gone) {
        git(tree, 'push', '-q', 'origin', 'HEAD')
        git(repo, 'worktree', 'remove', tree)
      }
      assert.equal(closeAfter(repo, [add(tree)]), false, `${name}, ${gone ? 'removed' : 'standing'}`)
      assert.deepEqual(all().s1.files.list, ['x.txt'])
    }
  }
})

test('a worktree on a branch that was there before, or that a failed command named, is not its maker\'s work', () => {
  machine()
  const repo = pushable()
  dated(300, () => { git(repo, 'checkout', '-qb', 'theirs'); commit(repo, 'theirs.txt'); git(repo, 'push', '-q', 'origin', 'theirs'); git(repo, 'checkout', '-q', 'main') })
  const tree = `${repo}-w`
  git(repo, 'worktree', 'add', '-q', tree, 'theirs')
  session('s1', repo, { rows: [said(repo, 'go', 55), bash(repo, `git worktree add ${tree} theirs`, 1), bash(repo, 'git worktree add ../other -b theirs', 2)] })
  assert.deepEqual(all().s1.files.list, [])
  commit(tree, 'mine.txt')
  assert.deepEqual(all().s1.files.list, ['mine.txt'])

  // the call is written down once the shell has moved
  git(repo, 'branch', 'again', 'theirs~1')
  const inside = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', inside, 'again')
  append(transcriptFile('s1'), [bash(inside, 'git worktree add .claude/worktrees/w again && cd .claude/worktrees/w', 4)])
  fs.writeFileSync(`${inside}/half.txt`, 'h\n')
  assert.deepEqual(all().s1.files.list.sort(), ['half.txt', 'mine.txt'])
  fs.rmSync(`${inside}/half.txt`)

  const standing = `${repo}-theirs`
  dated(300, () => { git(repo, 'worktree', 'add', '-q', '-b', 'more', standing); commit(standing, 'more.txt') })
  fs.utimesSync(`${standing}/.git`, new Date(at(300)), new Date(at(300)))
  append(transcriptFile('s1'), [bash(repo, `git worktree add ${standing} -b mine`, 3)])
  assert.deepEqual(all().s1.files.list, ['mine.txt'])
})

test('a file a colleague edited once is not theirs when it was changed again long after', () => {
  machine()
  const repo = makeRepo()
  wrote(`${repo}/x.txt`, 45)
  session('s2', repo, { rows: [said(repo, 'go', 90), call(repo, 'e', 'Edit', { file_path: `${repo}/x.txt` }, 90)] })
  assert.equal(closeAfter(repo, ['sh do.sh']), null)
})

test('a file changed only in the commit that merged main in is listed', () => {
  machine()
  const repo = makeRepo()
  const tree = `${repo}/.claude/worktrees/w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  commit(repo, 'on-main.txt')
  git(tree, 'merge', '-q', '--no-ff', '--no-commit', 'main')
  fs.writeFileSync(`${tree}/a.txt`, 'merged\n')
  git(tree, 'commit', '-qam', 'take main in')
  session('s1', tree)
  assert.deepEqual(only({ want: ['files'] }).files.list, ['a.txt'])
})

test('what a tab did before a /clear is still its own', () => {
  machine()
  const repo = makeRepo()
  const tree = `${repo}-w`
  git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
  commit(tree, 'x.txt')
  const pid = session('before', repo, { rows: [said(repo, 'go', 55), bash(repo, `git worktree add -b side ${tree}`, 1)] })
  session('after', repo, { pid, rows: [said(repo, 'something else', 40)] })
  const { after } = all()
  assert.deepEqual([after.files.list, after.close], [['x.txt'], false])
})

test('a session can be closed beside work that is merged, a colleague\'s, older than it or made after it stopped', () => {
  const besides = {
    'merged': (repo) => { branched(repo, 'feat', 'x.txt', 45); git(repo, 'checkout', '-q', 'main'); git(repo, 'merge', '-q', '--no-ff', '-m', 'merged', 'feat') },
    'squashed onto a main branch that had moved on': (repo) => {
      const lines = [...'abcdefgh']
      const put = (n) => { lines[n] = 'new'; fs.writeFileSync(`${repo}/l.txt`, lines.join('\n')); git(repo, 'add', '.'); dated(45, () => git(repo, 'commit', '-qm', 'l')) }
      fs.writeFileSync(`${repo}/l.txt`, lines.join('\n'))
      git(repo, 'add', '.')
      git(repo, 'commit', '-qm', 'l')
      git(repo, 'checkout', '-qb', 'feat')
      put(0)
      git(repo, 'checkout', '-q', 'main')
      lines[0] = 'a'
      put(7)
      git(repo, 'merge', '-q', '--squash', 'feat')
      git(repo, 'commit', '-qm', 'squashed')
    },
    'a colleague\'s worktree and file': (repo) => {
      git(repo, 'worktree', 'add', '-q', '-b', 'side', `${repo}-w`)
      dated(45, () => commit(`${repo}-w`, 'x.txt'))
      wrote(`${repo}-w/half.txt`, 45)
      wrote(`${repo}/theirs.txt`, 45)
      session('s2', repo, { rows: [said(repo, 'go', 55), bash(repo, `git worktree add -b side ${repo}-w`, 1), call(repo, 'e', 'Edit', { file_path: `${repo}/theirs.txt` }, 45)] })
    },
    'older': (repo) => { branched(repo, 'feat', 'x.txt', 300); wrote(`${repo}/y.txt`, 300) },
    'made after': (repo) => { branched(repo, 'feat', 'x.txt', 20); wrote(`${repo}/y.txt`, 20) },
  }
  for (const [name, beside] of Object.entries(besides)) {
    machine()
    const repo = makeRepo()
    beside(repo)
    assert.equal(closeAfter(repo, [`cd ${repo} && ls`]), true, name)
  }
})

test('a repository tried out in a temporary folder is thrown away with it, unless it has somewhere to push to', () => {
  machine()
  const scratch = tmp('scratch')
  const other = `${scratch}/other`
  fs.renameSync(makeRepo(), other)
  wrote(`${other}/x.txt`, 45)
  const repo = makeRepo()
  session('s1', repo, { rows: [said(repo, 'go', 55), bash(repo, `cd ${other} && make`, 1), result(repo, 'b1', 40)] })
  const close = () => {
    const was = process.env.TMPDIR
    process.env.TMPDIR = scratch
    try { return openLinesHere({ now: NOW, want: ['files', 'agents', 'shells'] })[0].close } finally { if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was }
  }
  assert.equal(close(), true)
  git(other, 'remote', 'add', 'origin', 'https://example.test/owner/thing.git')
  assert.equal(close(), null)
})

test('a long unbroken text does not hold a look up', () => {
  machine()
  const repo = makeRepo()
  const long = 'x'.repeat(2_000_000)
  const text = { type: 'assistant', timestamp: at(41), cwd: repo, message: { content: [{ type: 'text', text: `${long}${'\n'.repeat(2_000_000)}Which?` }] } }
  session('s1', repo, { rows: [bash(repo, `echo ${long}`, 1), bash(repo, '\n'.repeat(2_000_000), 2), text] })
  assert.equal(only().asked, true)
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
  // a turn the person did not begin
  const notified = (cwd) => ({ type: 'user', timestamp: at(40), cwd, origin: { kind: 'task-notification' }, message: { content: '<task-notification>done</task-notification>' } })
  assert.deepEqual(after((tree) => [notified(tree), reply(tree, 'Shall I merge it?'), reply(tree, 'No response requested.', { model: '<synthetic>' })]), [true, false, false, 'idle'])
  const quoted = 'You said "why?". The `a ? b : c` is in [the page](https://x.test/p?q=1) and https://x.test/?a\n```\nwhat?\n```\n> really?\nDone.'
  assert.deepEqual(after((tree) => [reply(tree, quoted)]), [false, false, true, 'idle'])
  assert.deepEqual(after((tree) => [notified(tree), reply(tree, 'Which one?'), reply(tree, 'The build is done.')]), [false, false, true, 'idle'], 'a later message asks nothing')
  assert.deepEqual(after((tree) => [notified(tree), reply(tree, 'Which one?'), reply(tree, 'Looking.', { stop_reason: 'tool_use' })]), [true, false, false, 'idle'], 'nor is a question ended between its calls')
  assert.deepEqual(after((tree) => [reply(tree, 'Shall I build it?'), notified(tree), reply(tree, 'The check has finished.')]), [true, false, false, 'idle'], 'asked in a turn the person began')
  assert.deepEqual(after((tree) => [reply(tree, 'Shall I?'), said(tree, 'yes', 40), notified(tree), reply(tree, 'Which?'), reply(tree, 'Done.')]), [false, false, true, 'idle'], 'their words end it')
  assert.deepEqual(after((tree) => [reply(tree, 'Which one?'), said(tree, 'the second', 40), reply(tree, 'Done.')]), [false, false, true, 'idle'])
  assert.deepEqual(after((tree) => [reply(tree, 'Why does it fail?', { stop_reason: 'tool_use' }), reply(tree, 'Fixed.')]), [false, false, true, 'idle'], 'said between its calls')

  const wakeup = (tree, minutes) => [
    call(tree, 'w', 'ScheduleWakeup', { delaySeconds: 3600, prompt: 'go on' }, 40),
    { ...result(tree, 'w', 40), toolUseResult: { scheduledFor: NOW + minutes * MIN } },
  ]
  assert.deepEqual(after((tree) => wakeup(tree, 20)), [false, true, false, 'idle'])
  assert.deepEqual(after((tree) => wakeup(tree, -5)), [false, false, true, 'idle'])
  assert.deepEqual(after((tree) => [...wakeup(tree, 20), call(tree, 'x', 'ScheduleWakeup', { stop: true }, 39)]), [false, false, true, 'idle'])

  const cron = (tree, minutesAgo) => [
    call(tree, 'c', 'CronCreate', { cron: '0 9 * * *', prompt: 'look' }, minutesAgo),
    { ...result(tree, 'c', minutesAgo), toolUseResult: { id: '0123abcd' } },
  ]
  assert.deepEqual(after((tree) => cron(tree, 40)), [false, true, false, 'idle'])
  assert.deepEqual(after((tree) => [...cron(tree, 41), call(tree, 'd', 'CronDelete', { id: '0123abcd' }, 40)]), [false, false, true, 'idle'])
  assert.deepEqual(after((tree) => cron(tree, 90)), [false, false, true, 'idle'], 'set before the process started')
})

/** A repository with a remote that stands in `${root}/dev`, so that a command can name it. */
function placedRepo(root, name) {
  const dir = `${root}/dev/${name}`
  fs.mkdirSync(`${root}/dev`, { recursive: true })
  fs.renameSync(pushable(), dir)
  return dir
}

test('a commit of the local main that no remote has is not landed', () => {
  const works = {
    'in its own repository': (repo) => { dated(45, () => commit(repo, 'x.txt')); return 'ls' },
    'in a second one': (repo, other) => { dated(45, () => commit(other, 'x.txt')); return `make -C ${other}` },
    'in a worktree it made for the main branch': (repo) => {
      git(repo, 'checkout', '-qb', 'dev')
      git(repo, 'worktree', 'add', '-q', `${repo}-main`, 'main')
      dated(45, () => commit(`${repo}-main`, 'x.txt'))
      return `git worktree add ${repo}-main main`
    },
    'in the worktree of the main branch it was started in': (repo) => {
      git(repo, 'checkout', '-qb', 'dev')
      git(repo, 'worktree', 'add', '-q', `${repo}-main`, 'main')
      dated(45, () => commit(`${repo}-main`, 'x.txt'))
      return { cwd: `${repo}-main`, command: 'ls' }
    },
    'a branch merged there and deleted': (repo) => {
      branched(repo, 'feat', 'x.txt', 45)
      git(repo, 'checkout', '-q', 'main')
      dated(45, () => git(repo, 'merge', '-q', '--no-ff', '-m', 'merged', 'feat'))
      git(repo, 'branch', '-qd', 'feat')
      return 'sh do.sh'
    },
  }
  for (const [name, work] of Object.entries(works)) {
    const root = machine()
    const repo = placedRepo(root, 'own')
    const told = work(repo, placedRepo(root, 'other'))
    assert.equal(closeAfter(told.cwd ?? repo, [told.command ?? told]), null, name)
  }
})

/** Commits a flag turned on and then off again. */
function flagged(repo) {
  for (const value of ['on', 'off']) dated(200, () => {
    fs.writeFileSync(`${repo}/flag`, `${value}\n`)
    git(repo, 'add', 'flag')
    git(repo, 'commit', '-qm', value)
  })
  git(repo, 'push', '-q', 'origin', 'main')
}
const revert = (cwd) => dated(45, () => git(cwd, 'revert', '--no-edit', 'HEAD'))
function turnOn(repo) {
  fs.writeFileSync(`${repo}/flag`, 'on\n')
  fs.utimesSync(`${repo}/flag`, new Date(at(45)), new Date(at(45)))
}

test('work that puts a file back to an earlier version is not landed', () => {
  const works = {
    'an edit not committed': (repo) => { turnOn(repo); return ['ls'] },
    'a revert on a branch not pushed': (repo) => { git(repo, 'checkout', '-qb', 'undo'); revert(repo); return ['ls'] },
    'a revert on the local main': (repo) => { revert(repo); return ['ls'] },
    'a revert in a worktree it made': (repo) => {
      git(repo, 'worktree', 'add', '-q', '-b', 'undo', `${repo}-w`)
      revert(`${repo}-w`)
      return [`git worktree add -b undo ${repo}-w`]
    },
  }
  for (const [name, work] of Object.entries(works)) {
    const root = machine()
    const repo = placedRepo(root, 'own')
    flagged(repo)
    assert.notEqual(closeAfter(repo, work(repo)), true, name)
  }
  const root = machine()
  const other = placedRepo(root, 'other')
  flagged(other)
  turnOn(other)
  assert.equal(closeAfter(placedRepo(root, 'own'), [`sed -i '' s/off/on/ ${other}/flag`]), null, 'by shell in another repository')
})

test('work that landed and was changed again on the main branch afterwards stays landed', () => {
  for (const how of [['--squash'], ['--no-ff', '-m', 'merged'], ['--ff-only']]) {
    machine()
    const repo = makeRepo()
    const tree = `${repo}/.claude/worktrees/w`
    git(repo, 'worktree', 'add', '-q', '-b', 'side', tree)
    commit(tree, 'x.txt')
    session('s1', repo, { rows: [edit(tree, 'x.txt', 1)] })
    git(repo, 'merge', '-q', ...how, 'side')
    if (how[0] === '--squash') git(repo, 'commit', '-qm', 'squashed')
    fs.writeFileSync(`${repo}/x.txt`, 'later\n')
    git(repo, 'commit', '-qam', 'later')
    assert.deepEqual(only({ want: ['files'] }).files.list, [], how[0])
  }
})

test('a file reached through a symbolic link is work in the repository it leads to', () => {
  const works = {
    'a command, into a linked folder': (root) => ({ commands: [`./gen > ${root}/links/sub/x.txt`] }),
    'an edit of a link to the file itself': (root) => {
      fs.symlinkSync(`${root}/dev/other/sub/x.txt`, `${root}/links/x.txt`)
      return { rows: [edit(`${root}/links`, 'x.txt', 1)] }
    },
  }
  for (const [name, work] of Object.entries(works)) {
    const root = machine()
    const other = placedRepo(root, 'other')
    fs.mkdirSync(`${other}/sub`)
    wrote(`${other}/sub/x.txt`, 45)
    fs.mkdirSync(`${root}/links`)
    fs.symlinkSync(`${other}/sub`, `${root}/links/sub`)
    const { commands = ['ls'], rows } = work(root)
    assert.equal(closeAfter(placedRepo(root, 'own'), commands, rows), null, name)
  }
})

test('a branch gone from the remote and committed to again is not done with, while one squashed onto a moved main is', () => {
  machine()
  const repo = pushable()
  const lines = Array.from({ length: 9 }, (_, i) => `${i}\n`)
  const put = (name, change, message) => {
    fs.writeFileSync(`${repo}/${name}`, change.join(''))
    git(repo, 'add', name)
    dated(45, () => git(repo, 'commit', '-qm', message))
  }
  put('a.txt', lines, 'long')
  git(repo, 'checkout', '-qb', 'feat')
  put('a.txt', ['first\n', ...lines.slice(1)], 'first')
  git(repo, 'push', '-qu', 'origin', 'feat')
  git(repo, 'checkout', '-q', 'main')
  put('a.txt', [...lines.slice(0, 8), 'last\n'], 'last')
  git(repo, 'merge', '-q', '--squash', 'feat')
  dated(45, () => git(repo, 'commit', '-qm', 'squashed'))
  git(repo, 'push', '-q', 'origin', 'main', ':feat')
  // edited in a worktree of the branch, which is gone since
  const tree = `${repo}/.claude/worktrees/w`
  session('s1', repo, { rows: [edit(tree, 'a.txt', 1), edit(tree, 'b.txt', 2)] })
  git(repo, 'worktree', 'add', '-q', tree, 'feat')
  only()
  git(repo, 'worktree', 'remove', tree)
  assert.deepEqual(only({ want: ['files'] }).files.list, [], 'squashed')
  git(repo, 'checkout', '-q', 'feat')
  put('b.txt', ['more\n'], 'more')
  git(repo, 'checkout', '-q', 'main')
  assert.ok(only({ want: ['files'] }).files.list.includes('b.txt'), 'committed to again')
})

test('a pull request merged by rebase is merged once all its branch holds has landed', () => {
  machine()
  const repo = pushable()
  git(repo, 'branch', 'empty')
  branched(repo, 'feat', 'x.txt', 45)
  git(repo, 'push', '-q', 'origin', 'feat')
  git(repo, 'checkout', '-q', 'main')
  git(repo, 'config', 'remote.origin.pushurl', git(repo, 'config', 'remote.origin.url'))
  git(repo, 'config', 'remote.origin.url', 'https://example.test/owner/thing.git')
  session('s1', repo, { rows: [said(repo, 'go', 50), ...opened(repo, 7, 'gh pr create --head feat')] })
  session('s2', repo, { rows: [{ ...said(repo, 'go', 50), gitBranch: 'empty' }, link(8)] })
  const prs = () => { const { s1, s2 } = all(); return [s1.pr, s2.pr] }
  assert.deepEqual(prs(), [7, 8])
  commit(repo, 'first.txt')
  git(repo, 'cherry-pick', 'feat')
  git(repo, 'push', '-q', 'origin', 'main')
  fs.writeFileSync(`${repo}/x.txt`, 'later\n')
  git(repo, 'commit', '-qam', 'later')
  git(repo, 'push', '-q', 'origin', 'main')
  assert.deepEqual(prs(), [null, 8], 'a pull request nothing opened here waits for its number')
})

/** The rows of a command that opens a pull request: the link is written before the command is answered. */
const opened = (cwd, n, command) => [bash(cwd, command, n), link(n), result(cwd, `b${n}`)]

test('the branch a pull request is from is read in the command that opened it, and in nothing else', () => {
  machine()
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', 'https://example.test/owner/thing.git')
  git(repo, 'checkout', '-qb', 'work')
  commit(repo, 'x.txt')
  git(repo, 'update-ref', 'refs/remotes/fork/far', 'work')
  git(repo, 'checkout', '-q', 'main')
  const create = (command) => opened(repo, 1, command)
  // 'gone' is no branch here: its pull request counts as landed, so only one read as from it is not named
  const cases = {
    '--head': [create('gh pr create --fill --head gone'), null],
    '--head= with an owner': [create('gh pr create --head="someone:gone"'), null],
    '-H, standing elsewhere': [[{ ...said(repo, 'go', 50), gitBranch: 'gone' }, ...create('gh pr create -H work')], 1],
    'a head under another remote': [create('gh pr create --head far'), 1],
    'the push before it': [create(`cd ${repo}/.claude/worktrees/w && git push -q -u origin gone 2>&1 && gh pr create --title "not --head work" --body "$(cat <<'EOF'\ngit push origin work\nEOF\n)"`), null],
    'the destination of a push': [create('git push origin HEAD:refs/heads/gone && gh pr create'), null],
    'a push of HEAD': [create('git push -u origin HEAD && gh pr create'), 1],
    'a push that deletes': [create('git push origin --delete gone && gh pr create'), 1],
    'a bare push since': [create('git push origin gone && git push && gh pr create'), 1],
    'a move to another folder since': [create('git push origin gone && cd ../w2 && gh pr create --base gone'), 1],
    'a checkout since': [create('git push origin gone && git checkout other && gh pr create'), 1],
    'a switch since': [create('git push origin gone && git -C ../w2 switch other && gh pr create'), 1],
    'a push of @': [create('git push origin @ && gh pr create'), 1],
    'neither':[[{ ...said(repo, 'go', 50), gitBranch: 'gone' }, ...create('gh pr create --fill')], 1],
    'viewed once the command was answered': [[bash(repo, 'gh pr create --head gone', 1), result(repo, 'b1'), link(1)], 1],
    'written again during another command': [[...create('gh pr create --head work'), bash(repo, 'gh pr create --head gone', 2), link(1)], 1],
  }
  Object.values(cases).forEach(([rows], i) => session(`s${i}`, repo, { rows }))
  const lines = all()
  assert.deepEqual(Object.fromEntries(Object.keys(cases).map((name, i) => [name, lines[`s${i}`].pr])),
    Object.fromEntries(Object.entries(cases).map(([name, [, pr]]) => [name, pr])))
})

test('a pull request that landed inside another one is merged, whether its branch is still there or not', () => {
  machine()
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', 'https://example.test/owner/thing.git')
  git(repo, 'checkout', '-qb', 'joint')
  git(repo, 'checkout', '-qb', 'feat')
  commit(repo, 'x.txt')
  git(repo, 'checkout', '-q', 'joint')
  git(repo, 'merge', '-q', '--no-ff', '-m', 'docs: take in the other branch', 'feat')
  git(repo, 'checkout', '-q', 'main')
  session('s1', repo, { rows: [said(repo, 'go', 50), ...opened(repo, 82, `cd ${repo}/.claude/worktrees/w && git push -q -u origin feat && gh pr create --fill`)] })
  assert.equal(whole().pr, 82)
  git(repo, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #87 from owner/joint', 'joint')
  assert.equal(whole().pr, null, 'its branch is still there')
  git(repo, 'branch', '-qd', 'feat')
  assert.equal(whole().pr, null, 'its branch is deleted')
})

test('what an earlier form kept is read again: its question mark is dropped and its branches are remembered', () => {
  machine()
  const repo = makeRepo()
  git(repo, 'branch', 'side')
  git(repo, 'checkout', '-q', 'side')
  commit(repo, 'cart.txt')
  git(repo, 'checkout', '-q', 'main')
  const tree = `${repo}/.claude/worktrees/w`
  session('s1', repo, { rows: [edit(tree, 'cart.txt', 1), { type: 'assistant', timestamp: at(3), cwd: repo, message: { content: [{ type: 'text', text: 'Done.' }] } }] })
  const file = transcriptFile('s1')
  write(`${process.env.LCW_HOME}/lines/read-5/s1.json`, {
    read: { [file]: fs.statSync(file).size }, edits: { [`${tree}/cart.txt`]: NOW - 4 * MIN }, made: {}, entered: {}, created: {}, repos: {}, paths: {}, prs: {}, crons: {},
    asked: true, branches: { side: null },
  })
  const line = only({ want: ['files'] })
  assert.deepEqual([line.asked, line.files.list], [false, ['cart.txt']])
})
