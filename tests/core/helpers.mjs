import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { AsyncLocalStorage } from 'node:async_hooks'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const CLI = `${root}/scripts/lcw.mjs`
export const START_HOOK = `${root}/scripts/hook-session-start.mjs`
export const AGENT_START_HOOK = `${root}/scripts/hook-agent-start.mjs`
export const GATE_HOOK = `${root}/scripts/hook-agent-gate.mjs`
export const LIMIT_HOOK = `${root}/scripts/hook-limit.mjs`
export const ACTIVITY_HOOK = `${root}/scripts/hook-activity.mjs`

const made = []
process.on('exit', () => { for (const dir of made) try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} })
/** A temporary folder that goes when this test file ends. */
export function tmp(label) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `lcw-${label}-`)))
  made.push(dir)
  return dir
}

// No test may reach the real home. Every process a test starts inherits this throwaway HOME, so code that
// loses LCW_HOME falls back to a temporary folder and not to the person's own ~/.lcw.
process.env.HOME = tmp('home-guard')
// nor Claude Code's real config folder, which would decide whether the plugin under test counts as installed
delete process.env.CLAUDE_CONFIG_DIR

// A commit starts git's maintenance in the background, which holds a lock file in .git/objects for a moment after
// the commit returns: a copy of the repository taken then fails when that file goes.
const gitEnv = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t',
  GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'maintenance.auto', GIT_CONFIG_VALUE_0: 'false' }

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...gitEnv } }).trim()
}

let template = null

/** A repository of its own on main with a.txt committed: a copy of one made once for this test process. */
export function makeRepo() {
  if (!template) {
    template = tmp('repo-template')
    git(template, 'init', '-q', '--template=', '-b', 'main') // without git's sample hooks, which every copy would hold
    fs.mkdirSync(`${template}/.git/info`)
    fs.writeFileSync(`${template}/a.txt`, 'one\n')
    git(template, 'add', '.')
    git(template, 'commit', '-q', '-m', 'init')
  }
  const dir = tmp('repo')
  fs.cpSync(template, dir, { recursive: true })
  // the copied index holds the template's file stats, which git would otherwise report as changed
  git(dir, 'update-index', '-q', '--refresh')
  return dir
}

/** An agent id that a verdict recorded through lcw() or cli() can name with --by: a reviewer of the calling session. */
export const REVIEWER = 'a11review'
let records = null
// only for a command that names the reviewer, so that no other test finds a Claude Code config folder of its own
function withReviewer(args, env, session, more) {
  if (!args.includes(REVIEWER) || more.CLAUDE_CONFIG_DIR) return
  records ??= tmp('reviewers')
  const dir = `${records}/projects/x/${session ?? 's1'}/subagents`
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(`${dir}/agent-${REVIEWER}.meta.json`, JSON.stringify({ agentType: 'lcw:requirements-reviewer' }))
  env.CLAUDE_CONFIG_DIR = records
}

export function run(script, args, { home, cwd, session, input, env: more = {} } = {}) {
  const env = { ...process.env, ...gitEnv, LCW_HOME: home, LCW_LOAD: '0' } // the machine's real load would add a line
  delete env.CLAUDE_CODE_SESSION_ID
  delete env.CLAUDE_PID // the hook would read the real Claude Code's command line
  if (session) env.CLAUDE_CODE_SESSION_ID = session
  Object.assign(env, more)
  withReviewer(args, env, session, more)
  const r = spawnSync('node', [script, ...args], { cwd, env, input, encoding: 'utf8' })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

export const lcw = (args, opts) => run(CLI, args, opts)

// One queue for everything that takes over the process's env or cwd while it runs, cli() and the status line's draws alike.
let queue = Promise.resolve()
const inside = new AsyncLocalStorage()

/** Runs fn once every takeover before it has ended. A takeover started from inside another one runs at once: it cannot wait for the one that holds it. */
export function oneAtATime(fn) {
  if (inside.getStore()) return Promise.resolve().then(fn)
  const call = queue.then(() => inside.run(true, fn))
  queue = call.catch(() => {})
  return call
}

/** lcw() run inside this process through the CLI's main(), with the same options and result; err is always ''. */
export function cli(args, { home, cwd, session, env: more = {} } = {}) {
  return oneAtATime(async () => {
    const env = { ...process.env, ...gitEnv, LCW_HOME: home, LCW_LOAD: '0' }
    delete env.CLAUDE_CODE_SESSION_ID
    delete env.CLAUDE_PID
    if (session) env.CLAUDE_CODE_SESSION_ID = session
    Object.assign(env, more)
    withReviewer(args, env, session, more)
    const { main } = await import(CLI)
    const { code, out } = await main(args, { cwd, env })
    return { code, out, err: '' }
  })
}

/** A live process whose program is named claude, as Claude Code's is: node under a link of that name. Kill it when done; it ends by itself after `life`. */
export function fakeClaude(life = 30000) {
  const bin = `${tmp('bin')}/claude`
  fs.symlinkSync(process.execPath, bin)
  const child = spawn(bin, ['-e', `setTimeout(() => {}, ${life})`], { stdio: 'ignore' })
  child.unref()
  for (let i = 0; i < 100 && !/claude/.test(execFileSync('ps', ['-o', 'args=', '-p', String(child.pid)], { encoding: 'utf8' })); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
  return child
}
export const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))

/** Puts the run in `dir` into Review by hand, for a test that wants its verdicts and not the way there. */
export function inReview(dir) {
  const f = `${dir}/state.json`
  fs.writeFileSync(f, JSON.stringify({ ...readJson(f), stage: 'Review', begun: true }))
}

/** A scratch Claude Code config folder whose records name `plugin` as the installed LCW; pass it as CLAUDE_CONFIG_DIR. */
export function installedConfig(plugin = root) {
  const dir = tmp('claude')
  fs.mkdirSync(`${dir}/plugins`)
  fs.writeFileSync(`${dir}/plugins/known_marketplaces.json`, JSON.stringify({ lcw: { source: { source: 'github', repo: 'owner/lcw' }, installLocation: `${dir}/plugins/marketplaces/lcw` } }))
  fs.writeFileSync(`${dir}/plugins/installed_plugins.json`, JSON.stringify({ version: 2, plugins: { 'lcw@lcw': [{ scope: 'user', installPath: plugin, version: '1.0.0' }] } }))
  return dir
}

/** A repo, a home and a started run; returns paths and a bound helper. */
export function started(name = 'demo') {
  const home = tmp('home')
  const repo = makeRepo()
  const o = { home, cwd: repo, session: 's1' }
  const r = lcw(['start', name, '--title', 'Demo run'], o)
  const dir = /^folder: (.+)$/m.exec(r.out)[1]
  return { home, repo, o, dir, state: () => readJson(`${dir}/state.json`), cli: (...a) => lcw(a, o) }
}

/** started() run in-process: the same, but its cli is async and goes through cli(); opts add to the options it passes. */
export async function begin(name = 'demo', opts = {}) {
  const home = tmp('home')
  const repo = makeRepo()
  const o = { home, cwd: repo, session: 's1', ...opts }
  const r = await cli(['start', name, '--title', 'Demo run'], o)
  const dir = /^folder: (.+)$/m.exec(r.out)[1]
  return { home, repo, o, dir, state: () => readJson(`${dir}/state.json`), cli: (...a) => cli(a, o) }
}
