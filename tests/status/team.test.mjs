import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp } from '../core/helpers.mjs'
import { drawIn } from './golden/draw.mjs'
import { renderStatusRows } from '../../lib/status.mjs'

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const TEAM = 'Fitting the shop to the new tills'
const state = { model: 'Opus 5', effort: 'high', contextPercent: 42, contextWindow: '1M', repo: 'shop', branch: 'main', diff: { added: 120, removed: 8 } }
const first = (width, more) => renderStatusRows({ ...state, ...more }, { width })[0].map((s) => s.t).join('')

test('the team is named whole while it fits, then by whole words ending in "…", never fewer than two', () => {
  const said = new Set()
  for (let width = 130; width >= 24; width--) {
    const found = /(Fitting[\w ]*…?) {3}shop/.exec(first(width, { team: { name: TEAM } }))
    said.add(found ? found[1].trimEnd() : '')
  }
  assert.deepEqual([...said], [
    TEAM, 'Fitting the shop to the new…', 'Fitting the shop to the…', 'Fitting the shop to…', 'Fitting the shop…', 'Fitting the…', '',
  ])
})

test('the team takes nothing from the repo, the window size, the effort or the lines changed, at any width', () => {
  for (const speaks of [false, true]) {
    for (let width = 24; width <= 130; width++) {
      const bare = first(width), named = first(width, { team: { name: TEAM, speaks } })
      assert.ok([...named].length <= width, `width ${width}: ${named}`)
      // all that may differ is the bar's length and the words before the repo
      const rest = (row) => row.replace(/(♛ )?Fitting[\w ]*…? {3}/, '').replace(/ +/g, ' ')
      assert.equal(rest(named), rest(bare), `width ${width}`)
    }
  }
})

test('a name of one word is whole or not there', () => {
  assert.match(first(100, { team: { name: 'Refunds' } }), /Refunds {3}shop/)
  for (let width = 24; width <= 100; width++) assert.doesNotMatch(first(width, { team: { name: 'Refunds' } }), /Ref…|Refu…/)
})

test('the narrow layout names no team', () => {
  assert.doesNotMatch(first(43, { team: { name: 'a b' } }), /a b/)
})

/** A scratch home where the session `me` is on the given goals; a string is written as the file's text. */
function draw(goals) {
  const t = tmp('team')
  fs.mkdirSync(`${t}/shop`)
  fs.mkdirSync(`${t}/lcw/goals`, { recursive: true })
  goals.forEach((g, i) => fs.writeFileSync(`${t}/lcw/goals/g${i}.json`, typeof g === 'string' ? g : JSON.stringify(g)))
  const input = JSON.stringify({ session_id: 'me', cwd: `${t}/shop`, model: { display_name: 'Opus 5' }, context_window: { used_percentage: 42, context_window_size: 1000000 } })
  return drawIn(ROOT, input, { PATH: process.env.PATH, HOME: `${t}/user`, LCW_HOME: `${t}/lcw`, COLUMNS: '140' })
    .then((out) => out.replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0])
}
const goal = (title, joinedAt, speaker = 'other', who = 'me') => ({
  title, speaker: { id: speaker }, chatter: [], members: [{ who: { id: who }, joinedAt }],
})

test('the session is named the team it joined last, with a crown only where it speaks for that one', async () => {
  const older = goal('the older team', '2026-03-01T09:00:00Z', 'me'), newer = goal('the newer team', '2026-03-02T09:00:00Z')
  const row = await draw([newer, older])
  assert.match(row, /The newer team {3}shop/)
  assert.doesNotMatch(row, /older|♛/)
  assert.match(await draw([older]), /♛ The older team {3}shop/)
})

test('a goal the session is not on is not named, and a broken file does not break the row', async () => {
  assert.doesNotMatch(await draw([goal('another team', '2026-03-01T09:00:00Z', 'x', 'x')]), /another|Another/)
  assert.match(await draw(['{"title":', 'null', goal('the newer team', '2026-03-02T09:00:00Z')]), /Opus 5 .*The newer team {3}shop/)
  assert.match(await draw([{ title: 'odd', members: [null], chatter: [] }]), /Opus 5 .*shop$/)
})

test('control characters in a title never reach the terminal', async () => {
  assert.match(await draw([goal('red\u001b[31m team\u0007 here', '2026-03-02T09:00:00Z')]), /Red team here {3}shop/)
})
