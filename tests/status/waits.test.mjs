import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { tmp } from '../core/helpers.mjs'
import { drawIn, withEnv } from './golden/draw.mjs'
import { ahead } from '../../scripts/statusline.mjs'
import { renderStatusRows } from '../../lib/status.mjs'
import { toAnsi } from '../../lib/paint.mjs'

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')

// Processes that stay up, to be the other sessions' Claude Code.
const others = [0, 1, 2].map(() => spawn('sleep', ['120'], { stdio: 'ignore' }))
after(() => others.forEach((p) => p.kill()))
const [A, B, C] = others.map((p) => p.pid)

const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

function world() {
  const t = tmp('waits')
  const w = { t, home: `${t}/lcw`, user: `${t}/user`, cwd: `${t}/shop` }
  fs.mkdirSync(w.cwd)
  return w
}

/** Claude Code's record of a session and LCW's own, as both stand for an open one. */
function session(w, pid, id, { title = 'Shop: Priya', status = 'waiting', kind = 'interactive', waitingFor, lcw = {} } = {}) {
  write(`${w.user}/.claude/sessions/${pid}.json`, { pid, sessionId: id, kind, status, waitingFor, name: title })
  if (lcw) write(`${w.home}/sessions/${id}.json`, { claudePid: pid, ...lcw })
}

const input = (w) => JSON.stringify({
  session_id: 'me', cwd: w.cwd, model: { display_name: 'Opus 5' }, context_window: { used_percentage: 42, context_window_size: 1000000 },
})
// one moment for every drawing: the mascot moves with the clock
const NOW = String(Date.now())
const env = (w) => ({ PATH: process.env.PATH, HOME: w.user, LCW_HOME: w.home, COLUMNS: '120', LCW_NOW: NOW })
const bytes = (w) => drawIn(ROOT, input(w), env(w))
const plain = async (w) => (await bytes(w)).replace(/\x1b\[[0-9;]*m/g, '')

test('while no other session waits, the line is byte for byte as with no sessions at all', async () => {
  const w = world()
  const before = await bytes(w)
  session(w, A, 'busy', { status: 'busy' })
  session(w, B, 'background', { kind: 'bg' })
  session(w, C, 'unrecorded', { lcw: null })
  assert.equal(await bytes(w), before)
})

test('one waiting session is named by the last part of its title, before the repo, which stays in its place', async () => {
  const w = world()
  const first = async () => (await plain(w)).split('\n')[0]
  const before = await first()
  session(w, A, 'a')
  const after = await first()
  assert.match(after, /⚑ Priya waits on you {3}shop$/)
  assert.equal(after.lastIndexOf('shop'), before.lastIndexOf('shop'))
})

test('with a branch and lines changed too, the repo and branch keep their place whoever waits', () => {
  const state = { model: 'Opus 5', effort: 'high', contextPercent: 42, contextWindow: '1M', repo: 'shop', branch: 'main', diff: { added: 120, removed: 8 } }
  const row = (waits) => toAnsi(renderStatusRows({ ...state, waits }, { width: 140 }), 'dark', 140).split('\n')[0].replace(/\x1b\[[0-9;]*m/g, '')
  const at = row([]).indexOf('shop · main')
  assert.ok(at > 0)
  for (const waits of [['Priya'], ['Priya', 'Ada']]) assert.equal(row(waits).indexOf('shop · main'), at)
  assert.match(row(['Priya']), /⚑ Priya waits on you {3}shop · main .*\+120$/)
})

test('several are counted, whichever way each one waits', async () => {
  const w = world()
  session(w, A, 'a')
  session(w, B, 'b', { status: 'idle' })
  write(`${w.home}/lines/own/b.json`, { forPerson: true })
  const runDir = `${w.t}/run`
  write(`${runDir}/state.json`, { status: 'open', driver: 'c', asks: [{ n: 1, text: 'which one?' }] })
  session(w, C, 'c', { status: 'idle', lcw: { runDir } })
  assert.match(await plain(w), /⚑ 3 sessions wait on you/)
})

test('a question that holds no task, and one of a run another session drives, are not waited on', async () => {
  const w = world()
  const runDir = `${w.t}/run`
  write(`${runDir}/state.json`, { status: 'open', driver: 'a', asks: [{ n: 1, nowait: true }] })
  session(w, A, 'a', { status: 'idle', lcw: { runDir } })
  const other = `${w.t}/other`
  write(`${other}/state.json`, { status: 'open', driver: 'gone', asks: [{ n: 1 }] })
  session(w, B, 'b', { status: 'idle', lcw: { runDir: other } })
  assert.doesNotMatch(await plain(w), /⚑/)
})

test('the tab never counts itself', async () => {
  const w = world()
  session(w, A, 'me')
  assert.doesNotMatch(await plain(w), /⚑/)
})

test('a session whose process has ended is left out', async () => {
  const w = world()
  session(w, spawnSync('true').pid, 'gone')
  assert.doesNotMatch(await plain(w), /⚑/)
})

test('a broken or odd record is skipped and the others are still told', async () => {
  const w = world()
  write(`${w.user}/.claude/sessions/${B}.json`, '{"pid":')
  write(`${w.user}/.claude/sessions/${C}.json`, 'null')
  session(w, A, 'a')
  assert.match(await plain(w), /⚑ Priya waits on you/)
})

test('on a narrow terminal the words outlast the repo, the window size and the effort, and no row grows past its width', () => {
  const state = { model: 'Opus 5', effort: 'high', contextPercent: 42, contextWindow: '1M', repo: 'a-long-repository-name', branch: 'feature/long-branch', waits: ['Priya'] }
  const row = (width) => toAnsi(renderStatusRows(state, { width }), 'dark', width).split('\n')[0].replace(/\x1b\[[0-9;]*m/g, '')
  for (let width = 24; width <= 120; width++) assert.ok([...row(width)].length <= width, `width ${width}: ${row(width)}`)
  assert.match(row(50), /⚑ Priya waits on you/)
  assert.doesNotMatch(row(50), /of 1M|high|repository/)
  assert.match(row(30), /⚑/)
})

test('another session moving does not draw this tab\'s saved frames again', async () => {
  const w = world()
  session(w, A, 'a')
  const run = `${w.t}/run`
  write(`${run}/state.json`, { status: 'open', driver: 'a', asks: [] })
  write(`${w.home}/sessions/a.json`, { claudePid: A, runDir: run })
  write(`${w.home}/lines/own/a.json`, { forPerson: false })
  const now = Date.UTC(2026, 2, 10, 12)
  await withEnv({ ...env(w), LCW_NOW: String(now) }, () => ahead(input(w), { at: `${now / 1000}+0000` }))
  // the key lists every file whose change draws the rows again
  const key = fs.readFileSync(`${w.home}/frames/me/key`, 'utf8')
  for (const theirs of [`${w.user}/.claude/sessions`, `${w.home}/sessions/a.json`, `${w.home}/lines/`, run]) assert.ok(!key.includes(theirs), theirs)
  const tag = key.split('\n')[2]
  assert.match(fs.readFileSync(`${w.home}/frames/me/${tag}/${now / 1000}`, 'utf8'), /Priya waits on you/)
})

test('a menu the person opened is not waiting on them, though what the session wrote or its run asks still is', async () => {
  const w = world()
  const menu = (title) => ({ title, waitingFor: 'dialog open', status: 'waiting' })
  session(w, A, 'a', menu('Shop: Priya'))
  assert.doesNotMatch(await plain(w), /⚑/)
  write(`${w.home}/lines/own/a.json`, { forPerson: true })
  assert.match(await plain(w), /⚑ Priya waits on you/)
  const runDir = `${w.t}/run`
  write(`${runDir}/state.json`, { status: 'open', driver: 'b', asks: [{ n: 1 }] })
  session(w, B, 'b', { ...menu('Shop: Ada'), lcw: { runDir } })
  session(w, C, 'c', { title: 'Shop: Luke', waitingFor: 'permission prompt' })
  assert.match(await plain(w), /⚑ 3 sessions wait on you/)
})
