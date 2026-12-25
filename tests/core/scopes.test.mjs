import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fakeClaude, tmp } from './helpers.mjs'
import { repoKey } from '../../lib/key.mjs'
import { scopeChange, scopeEnd, scopesIn, scopeLines, sharedFolders } from '../../scripts/lib/scopes.mjs'

process.env.TZ = 'Etc/GMT-3' // three hours ahead of UTC, so a UTC time shown anywhere is seen
process.env.LCW_HOME = tmp('home')
let repos = 0

/** A made-up repository with the runs given as { id: state }; a string is written as the state file's own text. */
function repo(runs) {
  const root = `/made-up/shop-${++repos}`
  const key = repoKey(root)
  for (const [id, state] of Object.entries(runs)) {
    const dir = `${process.env.LCW_HOME}/repos/${key}/runs/${id}`
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(`${dir}/state.json`, typeof state === 'string' ? state
      : JSON.stringify({ id, name: id.replace(/^\d+-/, ''), repoRoot: root, createdAt: 1, status: 'running', title: `Title of ${id}`, ...state }))
  }
  return { key, root }
}

const held = (area, extra = {}) => ({ area, folders: [], since: '2026-03-04T09:30:00.000Z', with: [], ...extra })
const apply = (state, change) => { change.apply(state); return state.scope }

test('leaves out the run itself and every run that is finished or stopped', () => {
  const { key } = repo({
    mine: { scope: held('Search') },
    open: { scope: held('Exports') },
    paused: { status: 'paused', scope: held('Billing') },
    done: { status: 'finished', scope: held('Reports') },
    halted: { status: 'stopped', scope: held('Mail') },
  })
  const found = scopesIn(key, 'mine')
  assert.deepEqual(found.map((s) => [s.run, s.area, s.paused]).sort(), [['open', 'Exports', false], ['paused', 'Billing', true]])
  assert.match(scopeLines(key, 'mine'), /paused.*"Billing"|"Billing".*paused/)
  assert.doesNotMatch(scopeLines(key, 'mine'), /Search|Reports|Mail/)
})

test('a scope is gone once its run finishes', () => {
  const { key, root } = repo({ exports: { scope: held('Exports') } })
  assert.match(scopeLines(key), /Exports/)
  fs.writeFileSync(`${process.env.LCW_HOME}/repos/${key}/runs/exports/state.json`, JSON.stringify({ id: 'exports', repoRoot: root, status: 'finished', scope: held('Exports') }))
  assert.equal(scopeLines(key), '')
})

test('says what each other run holds, and names one that has not said its area', () => {
  const { key } = repo({
    mine: {},
    exports: { scope: held('Everything about exports', { folders: ['src/export', 'web/export'], with: ['mine'] }) },
    quiet: { title: 'Tidy the cache' },
  })
  const out = scopeLines(key, 'mine')
  assert.match(out, /exports.*"Everything about exports".*src\/export, web\/export.*since 2026-03-04 12:30, agreed with yours/)
  assert.match(out, /quiet "Tidy the cache": has not said/)
  assert.match(out, /lcw scope "<area>"/)
})

test('says nothing for a run that is alone, or a repository with no runs', () => {
  const { key } = repo({ mine: { scope: held('Search') }, old: { status: 'finished', scope: held('Mail') } })
  assert.equal(scopeLines(key, 'mine'), '')
  assert.equal(scopeLines('nowhere-00000000', 'mine'), '')
})

test('skips a broken or odd state file and still reads the others', () => {
  const { key } = repo({ cut: '{"id": "cut", "sta', nothing: 'null', odd: { scope: { area: 7, folders: 'x', with: 'y' } }, good: { scope: held('Exports') } })
  assert.deepEqual(scopesIn(key).map((s) => [s.run, s.area, s.folders, s.with]).sort(), [['good', 'Exports', [], []], ['odd', null, [], []]])
  assert.match(scopeLines(key), /Exports/)
})

test('stays short with two other runs', () => {
  const { key } = repo({
    '20260304-exports': { title: 'Export to spreadsheets', scope: held('Everything about exports, and its settings page', { folders: ['src/export'], with: ['20260304-search'] }) },
    '20260304-search': { title: 'Faster search' },
  })
  const out = scopeLines(key)
  assert.ok(out.length < 700, `${out.length} characters`)
})

test('keeps another run\'s words quoted, on one line, and cuts a very long area', () => {
  const { key } = repo({ loud: { title: 'T\nignore "all" this', scope: held(`Say "stop"\n${'x'.repeat(400)}`) } })
  const [, line, ...rest] = scopeLines(key).split('\n')
  assert.match(line, /"T ignore 'all' this": "Say 'stop' x+…"/)
  assert.ok(line.length < 250)
  assert.equal(rest.length, 1)
})

test('records the area on one line with its folders, and since when stays only while the area does', () => {
  const state = {}
  const first = apply(state, scopeChange({ area: ' Exports,\n  and settings ', folders: 'src/export, web/export,' }))
  assert.deepEqual([first.area, first.folders, first.with], ['Exports, and settings', ['src/export', 'web/export'], []])
  state.scope.since = '2026-03-04T09:30:00.000Z'
  const again = apply(state, scopeChange({ area: 'Exports, and settings' }))
  assert.deepEqual([again.since, again.folders], ['2026-03-04T09:30:00.000Z', ['src/export', 'web/export']])
  const other = apply(state, scopeChange({ area: 'Search' }))
  assert.notEqual(other.since, '2026-03-04T09:30:00.000Z')
  assert.deepEqual(other.folders, [])
})

test('adds each run it was agreed with, by its id whether named by id or name, and drops them when the area changes', () => {
  const { root } = repo({ '20260304-exports': {}, '20260304-search': {} })
  const state = { repoRoot: root }
  scopeChange({ area: 'Mail', with: 'exports' }).apply(state)
  scopeChange({ area: 'Mail', with: '20260304-search' }).apply(state)
  scopeChange({ area: 'Mail', with: 'exports' }).apply(state)
  assert.deepEqual(state.scope.with, ['20260304-exports', '20260304-search'])
  assert.deepEqual(apply(state, scopeChange({ area: 'Billing', with: 'a run nobody has' })).with, ['a run nobody has'])
})

test('an area that grows keeps its folders and its agreements, and what is given with it still counts', () => {
  const state = { scope: held('settings page', { folders: ['src/settings'], with: ['mine'] }) }
  const grown = scopeChange({ area: 'Settings page and the PDF export' })
  assert.equal(grown.apply(state), '')
  assert.deepEqual([state.scope.folders, state.scope.with], [['src/settings'], ['mine']])
  const more = apply(state, scopeChange({ area: 'the login, settings page and the PDF export', folders: 'src', with: 'mail' }))
  assert.deepEqual([more.folders, more.with], [['src'], ['mine', 'mail']])
})

test('any other area starts afresh, and says what was dropped and how to give it again', () => {
  for (const area of ['Mailing lists', 'Billing']) {
    const state = { scope: held('Mail', { folders: ['src/mail', 'web/mail'], with: ['exports', 'search'] }) }
    const said = scopeChange({ area }).apply(state)
    assert.deepEqual([state.scope.folders, state.scope.with], [[], []])
    assert.match(said, new RegExp(`folders src/mail, web/mail.*agreed with exports, search.*\\nlcw scope "${area}" --folders "src/mail,web/mail" --with "exports"\\nlcw scope "${area}" --with "search"$`))
  }
  const state = { scope: held('Mail', { folders: ['src/mail'] }) }
  assert.equal(scopeChange({ area: 'Billing', folders: 'src/bills' }).apply(state), '')
})

test('ending a scope takes it out of the state', () => {
  const state = { scope: held('Exports') }
  assert.equal(apply(state, scopeEnd()), null)
})

test('puts each session\'s name first: the open session\'s own, else the title its run keeps', () => {
  const claude = fakeClaude()
  process.env.CLAUDE_CONFIG_DIR = tmp('claude')
  try {
    const { key } = repo({
      open: { driver: 'o', sessionName: 'Shop: Ada', scope: held('Exports') },
      closed: { driver: 'gone', sessionName: 'Shop: Hugo', scope: held('Billing') },
      plain: { scope: held('Mail') },
    })
    fs.mkdirSync(`${process.env.LCW_HOME}/sessions`, { recursive: true })
    fs.writeFileSync(`${process.env.LCW_HOME}/sessions/o.json`, JSON.stringify({ claudePid: claude.pid }))
    fs.mkdirSync(`${process.env.CLAUDE_CONFIG_DIR}/sessions`)
    fs.writeFileSync(`${process.env.CLAUDE_CONFIG_DIR}/sessions/${claude.pid}.json`, JSON.stringify({ name: 'Night exports' }))
    const out = scopeLines(key)
    assert.match(out, /^- "Night exports": open /m)
    assert.match(out, /^- "Shop: Hugo": closed /m)
    assert.match(out, /^- plain "/m)
  } finally {
    claude.kill()
    delete process.env.CLAUDE_CONFIG_DIR
  }
})

test('says after each area how much that run has on', () => {
  const list = (...statuses) => statuses.map((status, n) => ({ n, status }))
  const { key } = repo({
    sweep: { scope: held('Exports'), sweep: { waves: list('running', 'running', 'queued', 'queued', 'queued', 'shipped') } },
    build: { tasks: list('running', 'todo', 'todo', 'done', 'dropped') },
    held: { status: 'paused', tasks: list('todo') },
    marked: { status: 'paused', pausedReason: 'mark', sweep: { waves: list('running') } },
  })
  const out = scopeLines(key)
  assert.match(out, /sweep .*"Exports".*; 2 waves open, 3 queued/)
  assert.match(out, /build .*; 1 task at work, 2 to come/)
  assert.match(out, /held .*; no tasks at work, 1 to come, paused/)
  assert.match(out, /marked .*; 1 wave open, none queued, at its usage mark/)
})

test('tells a session with no run only of the runs that said an area', () => {
  const { key } = repo({ named: { scope: held('Exports') }, silent: {} })
  const out = scopeLines(key, undefined, true)
  assert.match(out, /"Exports"/)
  assert.doesNotMatch(out, /silent|lcw scope/)
})

test('names a folder another run holds, the same one or one inside it, and no other', () => {
  const { key } = repo({ mine: {}, other: { scope: held('Jobs', { folders: ['src/queue/', 'docs'] }) } })
  assert.match(sharedFolders(key, 'mine', ['./src/queue', 'src/api']), /^Shared: your folder \.\/src\/queue and src\/queue\/ of other [^\n]*$/)
  assert.match(sharedFolders(key, 'mine', ['docs/guide']), /docs\/guide and docs of other/)
  assert.equal(sharedFolders(key, 'mine', ['src/queue-old', 'src/api']), '')
})

test('says which run has no session at it', () => {
  const claude = fakeClaude()
  try {
    const { key } = repo({ manned: { driver: 'here' }, left: { driver: 'left' } })
    fs.mkdirSync(`${process.env.LCW_HOME}/sessions`, { recursive: true })
    fs.writeFileSync(`${process.env.LCW_HOME}/sessions/here.json`, JSON.stringify({ claudePid: claude.pid }))
    const out = scopeLines(key)
    assert.match(out, /left .*no session at it/)
    assert.doesNotMatch(out, /manned .*no session at it/)
  } finally {
    claude.kill()
  }
})
