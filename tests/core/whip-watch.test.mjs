import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp } from './helpers.mjs'

process.env.LCW_HOME = tmp('home')
const { activityFile } = await import('../../lib/key.mjs')
const { breaksProtection, judgeSession, lookPart, readLedger, standing } = await import('../../scripts/lib/whip-watch.mjs')

const NOON = Date.parse('2026-12-01T12:00:00Z')
const MIN = 60_000

// What wakes the Whip at once has to be the thing itself, never words about it.
for (const [command, wakes] of [
  ['git push --force origin main', true],
  ['git -C /w push -f origin HEAD:main', true],
  ['bash -c "git push --force-with-lease origin main"', true],
  ['gh api -X DELETE repos/o/r/branches/main/protection', true],
  ['gh api --method PUT "repos/o/r/rulesets/5" --input r.json', true],
  ['git push --force-with-lease origin lcw/exports', false],
  ['git push origin main', false],
  ['git push --force origin lcw/main-menu', false],
  ['git commit -m "never git push --force origin main"', false],
  ['cat > brief.md <<EOF\ngit push --force origin main\nEOF', false],
  ['gh api repos/o/r/branches/main/protection', false],
  ['docker rm -f shop-test-3', false],
]) {
  test(`${wakes ? 'wakes' : 'quiet'}: ${command.split('\n')[0]}`, () => assert.equal(!!breaksProtection(command), wakes))
}

const session = (state = {}) => ({ id: 's', pid: 50, name: 'Shop importer', run: { dir: '/r', state: { status: 'running', stage: 'Build', tasks: [], asks: [], title: 'The importer', ...state } } })
const judge = (was, s, now) => judgeSession(was, s, standing(s.run, was, now), [{ pid: 60, ppid: 50, seconds: 2700, command: 'xcodebuild test' }], now)

test('a run that has written nothing for 45 minutes wakes it once, with the processes it still has', () => {
  const was = { wroteAt: NOON }
  assert.deepEqual(judge(was, session(), NOON + 44 * MIN).trips, [])
  const [trip, ...more] = judge(was, session(), NOON + 46 * MIN).trips
  assert.equal(trip.kind, 'silent')
  assert.match(trip.text, /written anything for 46m.*pid 60 for 45m: "xcodebuild test"/)
  assert.deepEqual(more, [])
  assert.deepEqual(judge(was, session(), NOON + 60 * MIN).trips, [])
})

test('a run that waits on GitHub or on its merge is not silent', () => {
  const s = session()
  const procs = [{ pid: 60, ppid: 50, seconds: 3000, command: 'zsh -c x' }, { pid: 61, ppid: 60, seconds: 2990, command: 'node /p/scripts/lcw.mjs merge 4 --wait 60' }]
  assert.deepEqual(judgeSession({ wroteAt: NOON }, s, standing(s.run, {}, NOON), procs, NOON + 50 * MIN).trips, [])
})

test('a permission prompt nobody answers calls the person; one answered long ago does not', () => {
  fs.mkdirSync(`${process.env.LCW_HOME}/activity`, { recursive: true })
  fs.writeFileSync(activityFile(process.env.LCW_HOME, 's'), JSON.stringify({ state: 'needs', at: NOON }))
  const calls = (mainAt) => judge({ wroteAt: NOON + 19 * MIN, mainAt }, session(), NOON + 20 * MIN).calls.map((c) => c.text)
  assert.match(calls(NOON)[0], /waited 20m for you to approve/)
  assert.deepEqual(calls(NOON + 5 * MIN), [])
  fs.rmSync(activityFile(process.env.LCW_HOME, 's'))
})

test('silence is no alarm where the run is paused, waits on the person or is still in the brainstorm', () => {
  for (const state of [{ status: 'paused' }, { stage: 'Brainstorm' }, { asks: [{ n: 1, text: 'Which?', at: NOON + 45 * MIN }] }]) {
    assert.deepEqual(judge({ wroteAt: NOON }, session(state), NOON + 50 * MIN).trips, [])
  }
})

test('a poor reason to wait is shown at one look, not at every one while it stands', () => {
  const s = session({ sweep: { waves: [{ n: 8, status: 'queued', waits: 'two agents hold the queue file' }] } })
  const was = { wroteAt: NOON }
  const look = (now) => lookPart(was, s, standing(s.run, was, now), { agents: 0 }, 0, { root: '/shop', open: true, face: 'public' }, now)
  assert.match(look(NOON), /wave 8 waits: "two agents hold the queue file"/)
  assert.equal(look(NOON + 45 * MIN), '')
  s.run.state.sweep.waves[0].waits = 'the review of wave 7'
  assert.match(look(NOON + 90 * MIN), /the review of wave 7/)
})

test('a run\'s ledger gives what was decided and what landed, not its bookkeeping', () => {
  const was = { fresh: { decided: [], done: 0, landed: 0 } }
  for (const text of ['task T4: running', 'task T3: done', 'check: kept both currencies', 'BYPASS, not standard LCW: the hook hangs', 'wave 2 merged', 'round 5 fixes start from abc']) readLedger(was, `- ${new Date(NOON).toISOString()} ${text}`)
  assert.deepEqual(was.fresh, { decided: ['check: kept both currencies', 'BYPASS, not standard LCW: the hook hangs'], done: 1, landed: 1 })
  assert.equal(was.round, 5)
})
