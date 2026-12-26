import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { describe } from 'node:test'
import { tmp, makeRepo, git, cli, CLI } from './helpers.mjs'
import { SENTENCE } from '../../scripts/lib/bypass.mjs'

// Each family's calls run twice in the same folders, once through the real program and once in-process through
// cli(), and must print the same, exit the same and leave the same files. The families run side by side, each in
// folders of its own; their in-process passes take turns, as cli() calls share the process's env and cwd.

// The program runs without blocking, from the env this file started with: a cli() call in another family swaps process.env while it runs.
const BASE = { ...process.env }
const IDENTITY = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
function program(args, { home, cwd, session, env: more = {} }) {
  const env = { ...BASE, ...IDENTITY, LCW_HOME: home, LCW_LOAD: '0' }
  delete env.CLAUDE_CODE_SESSION_ID
  delete env.CLAUDE_PID
  if (session) env.CLAUDE_CODE_SESSION_ID = session
  Object.assign(env, more)
  return new Promise((resolve) => {
    const kid = spawn('node', [CLI, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    kid.stdout.on('data', (d) => { out += d })
    kid.on('close', (code) => resolve({ code, out }))
  })
}
let turn = Promise.resolve()
const inTurn = (fn) => { const r = turn.then(fn); turn = r.catch(() => {}); return r }

const okQuota = JSON.stringify({ v: 1, status: 'ok', accountKey: 'a'.repeat(64), weekly: { percentUsed: 42, resetsAt: '2027-01-02T12:00:00.000Z' }, blocked: false })
const quotaCmd = `${JSON.stringify(process.execPath)} -e ${JSON.stringify(`process.stdout.write(${JSON.stringify(okQuota)})`)}`
const GH = `#!/bin/sh
case "$1 $2" in
  "pr view") echo '{"state":"OPEN","isDraft":true,"baseRefName":"main","headRefOid":"abc123"}';;
  "repo view") echo '{"defaultBranchRef":{"name":"main"}}';;
  "pr list") echo '[]';;
  "pr checks") echo '[{"name":"ci","bucket":"fail"}]';;
esac
`

const runDir = (w) => {
  const repos = `${w.home}/repos`
  for (const r of fs.readdirSync(repos)) for (const id of fs.readdirSync(`${repos}/${r}/runs`)) return `${repos}/${r}/runs/${id}`
}
const editState = (w, fn) => {
  const file = `${runDir(w)}/state.json`
  const s = JSON.parse(fs.readFileSync(file, 'utf8'))
  fn(s)
  fs.writeFileSync(file, JSON.stringify(s))
}
// no session has shown the run for 20 minutes, so another may take it over or abandon it
const leftAlone = (w) => {
  const dir = runDir(w)
  const old = new Date(Date.now() - 20 * 60000)
  fs.writeFileSync(`${dir}/mod-alive`, String(old.getTime()))
  for (const f of ['state.json', 'ledger.md', 'mod-alive']) fs.utimesSync(`${dir}/${f}`, old, old)
}
const sweep = ['start', 'tidy', '--title', 'Tidy the backlog', '--shape', 'sweep']

// a call is its arguments, { args, session, cwd }, where cwd gives the folder it runs in from the world's folders, or a change to the files made between calls; ID stands for the run's id
const families = [
  ['help and argument errors', [[], ['help'], ['nonsense'], ['status', '--frob'], ['--session'], ['ledger', '-x'], ['status', '--bypass', ' '], ['status']]],
  ['run', [['start', 'demo', '--title', 'Demo run'], ['status'], ['stage', 'Spec'], ['task', 'add', 'T1', 'Build it'], ['task', 'T1', 'nope'], ['ledger', 'picked', 'it'],
    ['stage', 'Build', '--bypass', 'testing'], ['stage', 'Spec'], ['worktree'], ['where', '--json'], { args: ['start', 'two', '--title', 'Two'], session: 's2' }, ['runs']]],
  ['sweep', [sweep, ['approval'], ['stage', 'Hunt'], ['stage', 'Hunt', '--bypass', 'charter settled by hand'], ['worktree'], ['wave', 'add', '2', '1'], ['wave', 'start'],
    ['wave', 'start'], ['stage', 'Review'], ['stage', 'Review', '--wave', '1'], ['status']]],
  ['merge', [sweep, ['merge', '1'], ['set', 'sweep.prs=merged'],
    (w) => editState(w, (s) => { s.sweep.waves = [1, 2].map((n) => ({ n, fixes: 1, status: 'shipped', branch: `lcw/tidy-wave-${n}`, pr: 11 + n, merged: false, dropped: 0, fixed: 1 })) }),
    ['merge', '1'], ['merge', '1'], ['merge', '2', '--wait', '0']]],
  // a refusal passed with --bypass in a call that changes nothing must not be written to the ledger by a later call
  ['a bypass is not carried into later calls', [sweep, ['worktree'], ['wave', 'add', '1'], ['wave', 'start'], ['wave', 'step', 'merging', '--bypass', `false positive: merged by hand already. ${SENTENCE}`],
    ['wave', 'step', 'merging', '--bypass', `false positive: merged by hand already. ${SENTENCE}`], ['wave', 'step', 'none']]],
  // a wait noted by one call must not be taken for the next call's: it ends on a paused run, having never begun
  ['a wait is not carried into later calls', [sweep, ['set', 'sweep.prs=merged'],
    (w) => editState(w, (s) => { s.sweep.waves = [{ n: 1, fixes: 1, status: 'shipped', branch: 'lcw/tidy-wave-1', pr: 12, merged: false, dropped: 0, fixed: 1 }] }),
    ['merge', '1', '--wait', '1'], (w) => editState(w, (s) => { s.sweep.waves[0].merged = true; s.status = 'paused' }), ['merge', '1', '--wait', '1']]],
  ['usage and mark', [['mark', '60'], ['cap', '4000'], ['usage'], ['start', 'demo', '--title', 'Demo run'], ['mark', '3000usd'], ['mark', '101'], ['usage'], ['status']]],
  // the clock is pinned, so the one-minute window that names the spend-try file is the same in both passes
  ['spend', [['spend-command'], ['spend-command', 'echo', '1240'], ['spend-command'], ['spend-command', 'true'], ['spend-command', 'off'], ['spend-command', 'off']], { LCW_NOW: String(Date.parse('2026-01-01T12:00:00Z')) }],
  ['quota', [['quota-command'], ['quota-command', 'http://localhost:8080/v1', 'printf secret'], ['quota-command', 'http://localhost:8080/v1', quotaCmd], ['quota-command'], ['quota-command', 'off']]],
  ['cleanup', [['start', 'demo', '--title', 'Demo run'], ['worktree'], { args: ['abandon', 'ID'], session: 's2' }, leftAlone,
    (w) => fs.writeFileSync(`${w.repo}/.claude/worktrees/demo/b.txt`, 'wip\n'), (w) => fs.rmSync(`${w.repo}/.claude/worktrees/demo/b.txt`),
    { args: ['abandon', 'ID'], session: 's2' }, ['runs']]],
  // a run is found from where the call runs: through a symlink to its worktree it must read the real folder, as the program does
  ['abandon from a folder reached through a symlink', [['start', 'demo', '--title', 'Demo run'], ['worktree'],
    (w) => fs.symlinkSync(`${w.repo}/.claude/worktrees/demo`, `${w.home}/../link`),
    { args: ['where', '--json'], session: 's3', cwd: (w) => `${w.home}/../link` }, leftAlone,
    { args: ['abandon', 'ID'], session: 's2', cwd: (w) => `${w.home}/../link` }, ['runs']]],
]
// abandon asks where the call runs: a relative path to the run's own worktree must read as the program's does. A relative
// cwd is taken from this process's cwd, which a cli() call in another family would move, so this family runs on its own.
const standing = ['working folders: a relative path', [['start', 'demo', '--title', 'Demo run'], ['worktree'], leftAlone,
  { args: ['abandon', 'ID'], session: 's2', cwd: (w) => path.relative(process.cwd(), `${w.repo}/.claude/worktrees/demo`) }, ['runs']]]

function files(dir, base = dir) {
  return fs.readdirSync(dir).sort().flatMap((name) => {
    const p = `${dir}/${name}`
    if (fs.lstatSync(p).isSymbolicLink()) return [`${path.relative(base, p)} -> ${fs.readlinkSync(p)}`]
    if (name === '.git') return [path.relative(base, p)]
    return fs.lstatSync(p).isDirectory() ? [`${path.relative(base, p)}/`, ...files(p, base)] : [`${path.relative(base, p)}\n${fs.readFileSync(p, 'utf8')}`]
  })
}
// the two passes run a moment apart, so their clocks differ, and each new quota setting gets a random id
const timeless = (text) => text.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})/g, '<iso>').replace(/\b1[6-9]\d{11}\b/g, '<ms>')
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<uuid>')

async function pass(pristine, world, door, calls, extraEnv) {
  fs.rmSync(world, { recursive: true, force: true })
  fs.cpSync(pristine, world, { recursive: true })
  const w = { home: `${world}/home`, repo: `${world}/repo` }
  const env = { PATH: `${world}/bin:${BASE.PATH}`, GIT_AUTHOR_DATE: '2026-01-01T12:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T12:00:00Z', ...extraEnv }
  const seen = []
  for (const call of calls) {
    if (typeof call === 'function') { call(w); continue }
    const { args, session = 's1', cwd = () => w.repo } = Array.isArray(call) ? { args: call } : call
    const r = await door(args.map((a) => (a === 'ID' ? path.basename(runDir(w)) : a)), { home: w.home, cwd: cwd(w), session, env })
    seen.push({ args, code: r.code, out: r.out })
  }
  const refs = git(w.repo, 'for-each-ref', '--format=%(refname) %(objectname)')
  return timeless([...seen.map((r) => `$ lcw ${JSON.stringify(r.args)}\nexit ${r.code}\n${r.out}`), ...files(world), refs].join('\n'))
}

async function same(calls, extraEnv) {
  const root = tmp('same')
  const pristine = `${root}/pristine`
  fs.mkdirSync(`${pristine}/bin`, { recursive: true })
  fs.writeFileSync(`${pristine}/bin/gh`, GH, { mode: 0o755 })
  fs.renameSync(makeRepo(), `${pristine}/repo`)
  git(`${pristine}/repo`, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')
  fs.mkdirSync(`${pristine}/home`)
  const world = `${root}/world`
  const ran = await pass(pristine, world, program, calls, extraEnv)
  const inProcess = await inTurn(() => pass(pristine, world, cli, calls, extraEnv))
  assert.equal(inProcess, ran)
}

describe('the program and cli() print, exit and leave files the same', { concurrency: true }, () => {
  for (const [family, calls, env] of families) test(family, () => same(calls, env))
})
test(`${standing[0]}: the program and cli() print, exit and leave files the same`, () => same(standing[1]))
