import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { git, makeRepo, tmp } from './helpers.mjs'
import { SENTENCE, bypassLine, everyBypass, failedLine, howTo, printBypasses, readBypass, readFailed, reasonIn } from '../../scripts/lib/bypass.mjs'
import { factsOf, held, holdsUnpassed, nextStep, passedReview } from '../../scripts/lib/stages.mjs'

const WHY = 'it merges a typo fix elsewhere'
const line = (text, at = '2026-12-26T14:03:00.000+00:00') => `- ${at} ${text}`

test('a bypass without its words, a reason or the sentence is none', () => {
  for (const wrong of [
    undefined, '', `${WHY}. ${SENTENCE}`, `false positive: ${SENTENCE}`, `false positive: two words. ${SENTENCE}`,
    `false positive: <why>. ${SENTENCE}`, `false positive: <why> goes here. ${SENTENCE}`, `false positive: ${WHY}.`, `false positive: ${WHY}. I understand that this run's work must pass its Review.`,
  ]) assert.equal(reasonIn(wrong), null, String(wrong))
})

test('a bypass is read in any case and spacing, with the reason before or after the sentence', () => {
  assert.equal(reasonIn(`false positive: ${WHY}. ${SENTENCE}`), `false positive: ${WHY}`)
  assert.equal(reasonIn(`FALSE  Positive - ${WHY}; ${SENTENCE.toUpperCase().replace('RUN\'S', 'RUNS')}`), `false positive: ${WHY}`)
  assert.equal(reasonIn(`false positive: ${SENTENCE} ${WHY}.`), `false positive: ${WHY}`)
})

test('the forms a refusal shows are accepted once a reason replaces <why>, and not as they stand', () => {
  for (const way of ['lcw', 'hook']) {
    const shown = howTo(way).at(-1).replace(/^.*?(?=false positive:)/, '').replace(/"$/, '')
    assert.equal(reasonIn(shown), null)
    assert.equal(reasonIn(shown.replace('<why>', WHY)), `false positive: ${WHY}`)
  }
})

test('a reason with characters outside the basic plane is read, not thrown on', () => {
  const why = 'it merges the 𠮷 page 𝐚𝐛𝐜 elsewhere'
  assert.equal(reasonIn(`false positive: ${why}. ${SENTENCE}`), `false positive: ${why}`)
  assert.equal(reasonIn(`false positive: ${SENTENCE} ${why}`), `false positive: ${why}`)
  assert.equal(reasonIn(`false positive: ${'𠮷 '.repeat(90)}`), null)
})

test('a long command is cut without splitting a character', () => {
  const list = [{ at: 0, run: 'r', stage: null, command: '𠮷'.repeat(300),reason: 'false positive: r' }]
  assert.equal(printBypasses(list).isWellFormed(), true)
})

test('the list shows the year only where it is not this year, and only the newest 50', () => {
  const entry = (at, n) => ({ at: Date.parse(at), run: `run-${n}`, stage: null, command: 'git push', reason: 'false positive: r' })
  const list = [entry('2026-06-15T12:00:00Z', 0), entry('2025-06-15T12:00:00Z', 1), ...Array.from({ length: 50 }, (_, i) => entry('2025-06-14T12:00:00Z', i + 2))]
  const out = printBypasses(list, Date.parse('2026-12-01T12:00:00Z')).split('\n')
  assert.match(out[0], /^15 Jun \d\d:/)
  assert.match(out[2], /^15 Jun 2025 \d\d:/)
  assert.ok(out[98].includes('run-49'))
  assert.deepEqual(out.slice(100), ['and 2 older'])
})

test('a bypass line reads back, with a semicolon and quotes in the command', () => {
  const command = 'cd /w; gh pr merge 12 --squash --body "a; b"'
  const written = bypassLine({ stage: 'wave 3, Build', command, reason: `false positive: ${WHY}`, past: 'LCW: refused.' })
  assert.deepEqual(readBypass(line(written)), { at: Date.parse('2026-12-26T14:03:00.000Z'), stage: 'wave 3, Build', command, reason: `false positive: ${WHY}` })
})

test('the older line reads back with no stage, and a note that quotes a line is no bypass', () => {
  const old = readBypass(line('BYPASS, not standard LCW: the person asked; went past: Only LCW agents run here.'))
  assert.equal(old.stage, null)
  assert.equal(old.command, 'Only LCW agents run here.')
  assert.equal(old.reason, 'the person asked')
  const quoted = `the other run wrote "BYPASS, not standard LCW: x; went past: y"`
  assert.equal(readBypass(line(quoted)), null)
  const whole = line(bypassLine({ stage: 'Build', command: 'c', reason: 'false positive: r', past: 'p' }))
  assert.equal(readBypass(line(`note: ${whole}`)), null)
  assert.equal(readBypass(line(`note: ${line('BYPASS, not standard LCW: x; went past: y')}`)), null)
})

test('the line for a check that failed reads back', () => {
  const written = failedLine({ stage: 'Build', why: 'git not found;\nno luck', command: 'git push; echo done' })
  assert.deepEqual(readFailed(line(written)), { at: Date.parse('2026-12-26T14:03:00.000Z'), stage: 'Build', why: 'git not found; no luck', command: 'git push; echo done' })
  assert.equal(readFailed(line(`note: ${line(written)}`)), null)
})

test('the bypasses of every run are listed newest first, from the runs\' own ledgers', (t) => {
  const before = process.env.LCW_HOME
  t.after(() => { if (before === undefined) delete process.env.LCW_HOME; else process.env.LCW_HOME = before })
  process.env.LCW_HOME = tmp('home')
  assert.equal(printBypasses(everyBypass()), 'no bypasses on this machine')
  const runs = `${process.env.LCW_HOME}/repos/r/runs`
  const put = (file, ...lines) => { fs.mkdirSync(file.replace(/\/[^/]+$/, ''), { recursive: true }); fs.writeFileSync(file, lines.join('\n') + '\n') }
  const entry = (command, at) => line(bypassLine({ stage: 'Build', command, reason: `false positive: ${WHY}`, past: 'p' }), at)
  put(`${runs}/1-older/ledger.md`, entry('git push', '2026-12-25T09:00:00.000+00:00'))
  put(`${runs}/2-newer/ledger.md`, entry('x'.repeat(400), '2026-12-26T09:00:00.000+00:00'))
  put(`${runs}/2-newer/state.json`, '{"name":"newer"}')
  put(`${runs}/2-newer/waves/1/ledger.md`, entry('again', '2026-12-26T09:00:00.000+00:00'))
  fs.mkdirSync(`${runs}/3-unreadable/ledger.md`, { recursive: true })
  const list = everyBypass()
  assert.deepEqual(list.map((b) => b.run), ['newer', '1-older'])
  const [first, second] = printBypasses(list).split('\n')
  assert.match(first, /newer, in Build {3}x+ \[\.\.\. 200 characters left out \.\.\.\] x+$/)
  assert.ok(first.length < 280)
  assert.equal(second.trim(), `false positive: ${WHY}`)
  assert.equal(second.indexOf('false'), first.indexOf('newer'))
})

const done = { id: 'T1', status: 'done' }
const passed = { id: 'R1', status: 'pass' }
const wave = (more) => ({ n: 1, status: 'running', stage: 'Review', tasks: [done], requirements: [passed], ...more })

test('a wave has passed its review in Ship, or in Review once it is at closures or its final checks', () => {
  for (const ok of [{ stage: 'Ship' }, { step: 'closures' }, { step: 'final checks' }]) assert.equal(passedReview(wave(ok)), true, JSON.stringify(ok))
  for (const no of [
    {}, { stage: 'Plan' }, { stage: 'Build', step: 'closures' }, { stage: 'Ship', tasks: [{ id: 'T2', status: 'running' }] },
    { stage: 'Ship', requirements: [{ id: 'F1', status: 'todo' }] }, { stage: 'Ship', requirements: [{ id: 'F1', status: 'failing' }] },
    { stage: 'Ship', forced: ['Ship'] }, { stage: 'Ship', requirements: [{ ...passed, forced: ['verdict'] }] },
  ]) assert.equal(passedReview(wave(no)), false, JSON.stringify(no))
  for (const status of ['todo', 'failing']) assert.equal(passedReview(wave({ status: 'shipped', stage: 'Ship', requirements: [{ id: 'F1', status }] })), false, status)
  assert.equal(passedReview(wave({ status: 'shipped', forced: ['merging'] })), false)
})

test('a wave not shipped has passed only with a fix or a closures item judged', () => {
  for (const requirements of [[], [{ id: 'F1', status: 'parked' }]]) {
    for (const more of [{ stage: 'Ship' }, { step: 'closures' }, { step: 'final checks' }]) assert.equal(passedReview(wave({ ...more, requirements })), false, JSON.stringify({ more, requirements }))
    assert.equal(passedReview(wave({ status: 'shipped', requirements })), true)
  }
  for (const item of [{ id: 'C1', status: 'pass' }, { id: 'F1', status: 'partial' }]) assert.equal(passedReview(wave({ stage: 'Ship', requirements: [item, { id: 'F2', status: 'parked' }] })), true, item.id)
})

test('a Build is held until Ship, and in Ship while a requirement is unsettled or anything went past a refusal', () => {
  const build = (more) => ({ shape: 'build', status: 'running', stage: 'Ship', requirements: [passed], ...more })
  for (const status of ['todo', 'failing']) assert.equal(held(build({ requirements: [passed, { id: 'R2', status }] })), true, status)
  assert.equal(held(build({ tasks: [{ id: 'L1', status: 'todo' }] })), false)
  assert.equal(held(build({ stage: 'Build' })), true)
  assert.equal(held(build({ stage: 'Review' })), true)
  assert.equal(held(build()), false)
  assert.equal(held(build({ requirements: [{ ...passed, forced: ['verdict'] }] })), true)
  assert.equal(held(build({ requirements: [{ ...passed, forced: ['name'] }] })), true)
  assert.equal(held(build({ forcedDrops: [{ id: 'R2', name: 'n' }] })), true)
  assert.equal(held(build({ forced: ['Ship'] })), true)
  assert.equal(held(build({ forced: [], forcedDrops: [] })), false)
  assert.equal(held(build({ stage: 'Brainstorm' })), false)
  assert.equal(held(build({ stage: 'Brainstorm', begun: true })), true)
  assert.equal(held(build({ stage: 'Build', status: 'stopped' })), false)
  assert.equal(held(build({ stage: 'Build', status: 'finished' })), false)
  assert.equal(held({ shape: 'sweep', status: 'running', stage: 'Ship' }), true)
})

test('the next step is an honest command for where the run stands', () => {
  const at = (stage, more) => nextStep({ shape: 'build', stage, ...more })
  assert.match(at('Spec'), /`lcw stage Plan`/)
  assert.match(at('Plan'), /`lcw stage Build`/)
  assert.match(at('Build'), /open tasks.*`lcw stage Review`/)
  assert.match(at('Review'), /fix every known fault.*`lcw req <id> pass --by .*run the whole suites.*`lcw stage Ship`/)
  assert.match(at('Ship', { requirements: [{ id: 'R4', status: 'pass', forced: ['verdict'] }] }), /`lcw req R4 pass\|failing --by/)
  assert.match(at('Ship', { forced: ['Ship'] }), /`lcw stage Review`.*`lcw stage Ship`/)
  assert.match(at('Ship', { forcedDrops: [{ id: 'R2' }] }), /`lcw req R2 drop --words/)
  const sweep = { shape: 'sweep', stage: 'Ship', sweep: { waves: [] } }
  assert.match(nextStep(sweep, wave({ n: 3 })), /final checks" --wave 3`.*`lcw stage Ship --wave 3`/)
  assert.match(nextStep(sweep, wave({ n: 3, stage: 'Ship' })), /`lcw wave step merging --wave 3`/)
  assert.match(nextStep(sweep, wave({ n: 3, stage: 'Plan' })), /`lcw stage Build --wave 3`/)
  assert.match(nextStep(sweep), /`lcw finish`.*another session/)
  assert.match(nextStep({ ...sweep, sweep: { waves: [wave({ n: 2, stage: 'Build' })] } }), /`lcw stage Review --wave 2`/)
})

test('in a sweep the next step is for a running wave, and a shipped one only when nothing runs and something was forced', () => {
  const shipped = (more) => wave({ n: 1, status: 'shipped', stage: 'Ship', ...more })
  const sweep = (...waves) => ({ shape: 'sweep', stage: 'Ship', sweep: { prs: 'merged', waves } })
  const running = wave({ n: 2, stage: 'Build' })
  assert.match(nextStep(sweep(shipped(), running)), /`lcw stage Review --wave 2`/)
  assert.match(nextStep(sweep(shipped({ forced: ['merging'], requirements: [{ ...passed, forced: ['verdict'] }] }), running)), /--wave 2/)
  assert.match(nextStep(sweep(shipped({ requirements: [{ ...passed, forced: ['verdict'] }] }))), /`lcw req R1 pass\|failing .* --wave 1`/)
  assert.doesNotMatch(nextStep(sweep(shipped())), /--wave/)
  assert.doesNotMatch(nextStep(sweep(), shipped()), /merging/)
  // a shipped wave enters no stage again, so only its verdict is asked for, past a refusal or not
  for (const more of [{}, { forced: ['merging'] }]) {
    const failing = nextStep(sweep(shipped({ ...more, requirements: [{ id: 'F1', status: 'failing' }] })))
    assert.match(failing, /F1 failing.*`lcw req <id> pass .* --wave 1`/)
    assert.doesNotMatch(failing, /lcw stage/)
  }
})

test('a wave at its merging step is told to open its pull request, and one in Review to record verdicts before its final checks', () => {
  const sweep = { shape: 'sweep', stage: 'Ship', sweep: { waves: [] } }
  const merging = nextStep(sweep, wave({ n: 3, stage: 'Ship', step: 'merging' }))
  assert.match(merging, /push .*pull request.*`lcw wave shipped --wave 3`/)
  assert.doesNotMatch(merging, /wave step merging/)
  assert.match(nextStep(sweep, wave({ n: 3 })), /`lcw req <id> pass .*`lcw wave step "final checks" --wave 3`.*`lcw stage Ship --wave 3`/)
})

test('the facts say how much is built and reviewed, per wave in a sweep', () => {
  const reqs = (...statuses) => statuses.map((status, i) => ({ id: `R${i + 1}`, status }))
  const tasks = [done, { id: 'T2', status: 'todo' }]
  assert.equal(factsOf({ shape: 'build', stage: 'Build', tasks, requirements: reqs('todo', 'todo') }), 'This session\'s run is in Build: 1 of 2 tasks done, no requirement reviewed.')
  assert.equal(factsOf({ shape: 'build', stage: 'Review', tasks, requirements: reqs('pass', 'failing', 'todo') }), 'This session\'s run is in Review: 1 of 2 tasks done, 1 of 3 requirements passed, R2 failing, R3 not judged.')
  const sweep = { shape: 'sweep', stage: 'Hunt', sweep: { waves: [wave({ n: 1, stage: 'Build', requirements: reqs('todo') }), wave({ n: 2, status: 'queued' })] } }
  assert.equal(factsOf(sweep), 'This session\'s run is a sweep in Hunt: wave 1 in Build, 1 of 1 tasks done, no fix reviewed.')
})

test('the sweep branch is held by a wave that has not passed once it holds a commit the wave made', () => {
  const repoRoot = makeRepo()
  git(repoRoot, 'branch', 'lcw/s')
  git(repoRoot, 'switch', '-q', '-c', 'lcw/s-1')
  git(repoRoot, 'config', 'core.logAllRefUpdates', 'true')
  fs.writeFileSync(`${repoRoot}/b.txt`, 'two\n')
  git(repoRoot, 'add', 'b.txt')
  git(repoRoot, 'commit', '-q', '-m', 'fix')
  const one = wave({ stage: 'Build', branch: 'lcw/s-1', base: git(repoRoot, 'rev-parse', 'main') })
  const state = { shape: 'sweep', repoRoot, branch: 'lcw/s', sweep: { waves: [{ n: 2, status: 'queued', branch: null }, one] } }
  assert.equal(holdsUnpassed(state), null)
  // git failing is no answer, so it is not read as "nothing landed"
  assert.throws(() => holdsUnpassed({ ...state, repoRoot: tmp('no-repo') }), /git/)
  git(repoRoot, 'branch', '-f', 'lcw/s', 'lcw/s-1')
  assert.equal(holdsUnpassed(state), one)
  Object.assign(one, { stage: 'Ship' })
  assert.equal(holdsUnpassed(state), null)
  Object.assign(one, { status: 'shipped', forced: ['merging'] })
  assert.equal(holdsUnpassed(state), one)
})

test('a commit a rebase rewrote counts as made on the wave\'s branch, and one the rebase only stood on does not', () => {
  const repoRoot = makeRepo()
  const add = (file) => {
    fs.writeFileSync(`${repoRoot}/${file}`, 'x\n')
    git(repoRoot, 'add', file)
    git(repoRoot, 'commit', '-q', '-m', file)
  }
  git(repoRoot, 'config', 'core.logAllRefUpdates', 'true')
  const base = git(repoRoot, 'rev-parse', 'main')
  git(repoRoot, 'branch', 'lcw/s-1')
  git(repoRoot, 'branch', 'lcw/s-2')
  git(repoRoot, 'switch', '-q', '-c', 'lcw/s')
  add('landed.txt')
  const [fixed, idle] = [1, 2].map((n) => wave({ n, stage: 'Build', branch: `lcw/s-${n}`, base }))
  git(repoRoot, 'switch', '-q', 'lcw/s-2')
  git(repoRoot, 'rebase', '-q', 'lcw/s')
  assert.equal(holdsUnpassed({ shape: 'sweep', repoRoot, branch: 'lcw/s', sweep: { waves: [idle] } }), null)

  git(repoRoot, 'switch', '-q', 'lcw/s-1')
  add('fix.txt')
  git(repoRoot, 'rebase', '-q', 'lcw/s')
  git(repoRoot, 'branch', '-f', 'lcw/s', 'lcw/s-1')
  assert.equal(holdsUnpassed({ shape: 'sweep', repoRoot, branch: 'lcw/s', sweep: { waves: [fixed] } }), fixed)
})

test('a password typed in a bypassed command or its reason is not printed', () => {
  const out = printBypasses([{ at: 0, run: 'r', stage: 'Build', command: 'DB_PASSWORD=made-up-kite-7 git push', reason: 'false positive: DB_PASSWORD=made-up-kite-8 is local' }])
  assert.doesNotMatch(out, /made-up-kite/)
  assert.match(out, /git push[\s\S]*is local/)
})
