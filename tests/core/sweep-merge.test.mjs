import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { tmp, makeRepo, git, cli, CLI, REVIEWER } from './helpers.mjs'
import { sweep, shipping, commit, fakeGh, shippedWaves, checks, waiting } from './sweep-kit.mjs'

/** A wave in Ship with a fix on record, passed by its review, so that what is committed to it may land. */
async function shippingFix() {
  const t = await shipping(1)
  await t.cli('req', 'add', 'F9', 'a fix')
  await t.cli('req', 'F9', 'pass', '--by', REVIEWER)
  return t
}

test('merge readies a draft, merges it with a merge commit on the GitHub remote, and records it', async () => {
  const t = await shippedWaves()
  const gh = fakeGh()
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(gh.calls(), [
    'pr view 12 -R acme/widgets --json state,isDraft,baseRefName,headRefName,headRefOid',
    'pr ready 12 -R acme/widgets',
    'pr merge 12 -R acme/widgets --merge --match-head-commit abc123',
    'pr view 12 -R acme/widgets --json state',
    'pr list -R acme/widgets --base lcw/tidy-wave-1 --state open --json number',
    'api -X DELETE repos/acme/widgets/git/refs/heads/lcw/tidy-wave-1',
  ])
  assert.deepEqual(t.state().sweep.waves.map((w) => w.merged), [true, false])
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1 merged/)
  assert.equal((await cli(['merge', '1'], { ...t.o, env: gh.env })).code, 1, 'merged already')
  assert.equal(gh.calls().length, 6)
  // a wave that lands says what is queued behind it, and why, or that nothing is
  assert.match(r.out, /nothing is queued/)
  t.edit((s) => s.sweep.waves.push({ n: 3, fixes: 1, status: 'queued', waits: 'needs the files of wave 2' }))
  const second = await cli(['merge', '2'], { ...t.o, env: fakeGh().env })
  assert.equal(second.code, 0, second.out)
  assert.match(second.out, /queued: wave 3 \(waits: needs the files of wave 2\)/)
})

/** Waits for a condition, failing with a message once the deadline passes, so a background lcw that died cannot hang the test. */
async function until(cond, what, ms = 30000) {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) assert.fail(`timed out after ${ms} ms waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 20))
  }
}

const wrote = (gh) => gh.calls().some((c) => c.startsWith('pr merge') || c.startsWith('pr ready'))

test('merge --wait waits while a check is pending, notes the wait in the ledger and merges once they pass', async () => {
  const t = await shippedWaves()
  const gh = waiting([checks('pass', 'pending'), checks('pass', 'skipping')].join('|'))
  const r = await cli(['merge', '1', '--wait', '60'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.equal(gh.calls().filter((c) => c.startsWith('pr checks')).length, 3, 'pending, then passed twice')
  assert.ok(gh.calls().includes('pr merge 12 -R acme/widgets --merge --match-head-commit abc123'), gh.calls().join('\n'))
  assert.equal(t.state().sweep.waves[0].merged, true)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1:.*60 minutes.*#12/)
})

test('merge --wait merges nothing once a check fails or is cancelled, whatever else still runs, or when every check was skipped', async () => {
  for (const [list, said] of [[checks('pending', 'fail'), /did not pass: job1/], [checks('pass', 'cancel'), /did not pass: job1/], [checks('skipping'), /all skipped/]]) {
    const t = await shippedWaves()
    const gh = waiting(list)
    await t.cli('set', 'waits=the tests on GitHub', '--wave', '1,2')
    const r = await cli(['merge', '1', '--wait', '5'], { ...t.o, env: gh.env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, said)
    assert.deepEqual(t.state().sweep.waves.map((w) => w.waits), [undefined, 'the tests on GitHub'], 'the wait is over for this wave alone')
    assert.equal(gh.calls().filter((c) => c.startsWith('pr checks')).length, 1, 'settled at the first look')
    assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1:.*#12.*no merge/)
    assert.ok(!wrote(gh), gh.calls().join('\n'))
    assert.equal(t.state().sweep.waves[0].merged, false)
  }
})

test('merge --wait gives up when GitHub shows no checks, or when they still run as its minutes end', async () => {
  for (const [list, said] of [['NONE', /reports no checks on #12/], [checks('pass', 'pending'), /still running after 1 minutes/]]) {
    const t = await shippedWaves()
    const gh = waiting(list)
    const r = await cli(['merge', '1', '--wait', '1'], { ...t.o, env: gh.env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, said)
    assert.ok(!wrote(gh), gh.calls().join('\n'))
  }
})

test('merge --wait rides out two failed reads of the checks and ends on the third in a row', async () => {
  const t = await shippedWaves()
  const twice = waiting(['ERR', 'ERR', checks('pass')].join('|'))
  const r = await cli(['merge', '1', '--wait', '60'], { ...t.o, env: twice.env })
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].merged, true)
  const u = await shippedWaves()
  const always = waiting('ERR')
  const lost = await cli(['merge', '1', '--wait', '60'], { ...u.o, env: always.env })
  assert.equal(lost.code, 1, lost.out)
  assert.match(lost.out, /#12.*three times.*connection reset by peer/s)
  assert.equal(always.calls().filter((c) => c.startsWith('pr checks')).length, 3)
  assert.ok(!wrote(always), always.calls().join('\n'))
})

test('merge --wait waits for nothing that lcw merge refuses anyway, and takes any whole number of minutes from 1', async () => {
  const t = await shippedWaves()
  const gh = waiting(checks('pending'))
  for (const m of ['0', '-5', '1.5', 'soon']) assert.equal((await cli(['merge', '1', '--wait', m], { ...t.o, env: gh.env })).code, 1, m)
  assert.ok(gh.calls().length === 0, gh.calls().join('\n'))
  const based = waiting(checks('pending'), { GH_BASE: 'lcw/tidy-wave-0' })
  const b = await cli(['merge', '1', '--wait', '180'], { ...t.o, env: based.env })
  assert.equal(b.code, 1, b.out)
  assert.match(b.out, /based on lcw\/tidy-wave-0.*gh pr edit 12/)
  assert.ok(!based.calls().some((c) => c.startsWith('pr checks')), based.calls().join('\n'))
  const o = { home: tmp('home'), cwd: makeRepo(), session: 'b1' }
  await cli(['start', 'x', '--title', 'X'], o)
  assert.match((await cli(['merge', '1', '--wait', '5'], { ...o, env: gh.env })).out, /^lcw merge is for a sweep/)
})

test('merge --wait ends, merging nothing, for a run paused before it or stopped while it waits', async () => {
  const t = await shippedWaves()
  await t.cli('pause', 'human')
  const quiet = waiting(checks('pending'))
  const held = await cli(['merge', '1', '--wait', '5'], { ...t.o, env: quiet.env })
  assert.equal(held.code, 1, held.out)
  assert.match(held.out, /paused.*#12/s)
  assert.match((await cli(['merge', '2', '--wait', '5'], { ...t.o, env: quiet.env })).out, /paused.*#13/s, 'checked again once the wait is over')
  assert.deepEqual(quiet.calls(), [])

  const u = await shippedWaves()
  const gh = waiting(checks('pending'), { LCW_CHECKS_MINUTE_MS: '200' })
  const p = spawn('node', [CLI, 'merge', '1', '--wait', '60'], { cwd: u.o.cwd, env: { ...process.env, ...gh.env, LCW_HOME: u.o.home, CLAUDE_CODE_SESSION_ID: u.o.session } })
  let out = ''
  p.stdout.on('data', (d) => { out += d })
  const done = new Promise((res) => p.on('close', (code) => res(code)))
  await until(() => gh.calls().some((c) => c.startsWith('pr checks')), 'lcw merge --wait to read the checks')
  assert.equal((await u.cli('stop')).code, 0)
  assert.equal(await done, 1, out)
  assert.match(out, /stopped.*#12/s)
  assert.match(fs.readFileSync(`${u.dir}/ledger.md`, 'utf8'), /wave 1:.*#12.*no merge.*stopped/)
  assert.ok(!wrote(gh), gh.calls().join('\n'))
  assert.equal(u.state().sweep.waves[0].merged, false)
})

test('a pull request the merge only queued is not recorded and keeps its branch, and a later merge records it once GitHub shows it merged', async () => {
  const t = await shippedWaves()
  const queued = fakeGh({ GH_STATE: 'OPEN' })
  const r = await cli(['merge', '1'], { ...t.o, env: queued.env })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /not merged yet/)
  assert.ok(queued.calls().includes('pr merge 12 -R acme/widgets --merge --match-head-commit abc123'), queued.calls().join('\n'))
  assert.ok(!queued.calls().some((c) => c.startsWith('api')), queued.calls().join('\n'))
  assert.ok(queued.calls().includes('pr ready 12 -R acme/widgets'), 'left ready')
  assert.ok(!queued.calls().some((c) => c.includes('--undo')), queued.calls().join('\n'))
  assert.equal(t.state().sweep.waves[0].merged, false)
  const later = fakeGh({ GH_STATE: 'MERGED' })
  assert.equal((await cli(['merge', '1'], { ...t.o, env: later.env })).code, 0)
  assert.ok(!later.calls().some((c) => c.startsWith('pr merge')), later.calls().join('\n'))
  assert.ok(later.calls().includes('api -X DELETE repos/acme/widgets/git/refs/heads/lcw/tidy-wave-1'))
  assert.equal(t.state().sweep.waves[0].merged, true)
})

for (const [name, env] of [['still open', {}], ['already merged by GitHub', { GH_STATE: 'MERGED' }]]) {
  test(`a pull request ${name} on a wave branch is refused and not recorded, with no write to GitHub`, async () => {
    const t = await shippedWaves()
    t.edit((s) => { s.sweep.waves[0].merged = true })
    const gh = fakeGh({ ...env, GH_BASE: 'lcw/tidy-wave-1' })
    const r = await cli(['merge', '2'], { ...t.o, env: gh.env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /lcw\/tidy-wave-1/)
    assert.match(r.out, /\bmain\b/)
    assert.ok(gh.calls().length > 0 && gh.calls().every((c) => c.startsWith('pr view') || c.startsWith('repo view')), gh.calls().join('\n'))
    assert.equal(t.state().sweep.waves[1].merged, false)
  })
}

test('merge deletes the remote wave branch through the api and leaves the local branch, its tracking ref and the worktree alone', async () => {
  const t = await shippedWaves()
  const wt = `${tmp('wt')}/w`
  git(t.repo, 'worktree', 'add', '-q', '-b', 'lcw/tidy-wave-1', wt)
  git(t.repo, 'update-ref', 'refs/remotes/origin/lcw/tidy-wave-1', 'HEAD')
  const before = git(t.repo, 'for-each-ref')
  const gh = fakeGh()
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.ok(gh.calls().includes('api -X DELETE repos/acme/widgets/git/refs/heads/lcw/tidy-wave-1'))
  assert.ok(!r.out.includes('is left'), r.out)
  assert.equal(git(t.repo, 'for-each-ref'), before)
  assert.equal(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), 'lcw/tidy-wave-1')
  assert.ok(fs.existsSync(wt))
  assert.equal(t.state().sweep.waves[0].merged, true)
})

test('merge moves a pull request based on the wave branch onto the default branch before deleting it, and keeps the branch when it cannot', async () => {
  const t = await shippedWaves()
  const gh = fakeGh({ GH_LIST: '[{"number":13}]' })
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  const calls = gh.calls()
  const edit = calls.indexOf('pr edit 13 -R acme/widgets --base main')
  assert.ok(edit > -1 && edit < calls.indexOf('api -X DELETE repos/acme/widgets/git/refs/heads/lcw/tidy-wave-1'), calls.join('\n'))
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1 merged.*#13 moved onto main, its remote branch deleted/)
  const u = await shippedWaves()
  const stuck = fakeGh({ GH_LIST: '[{"number":13}]', GH_FAIL: 'pr edit' })
  const kept = await cli(['merge', '1'], { ...u.o, env: stuck.env })
  assert.equal(kept.code, 0, kept.out)
  assert.match(kept.out, /lcw\/tidy-wave-1 is left.*main/s)
  assert.ok(!stuck.calls().some((c) => c.startsWith('api -X DELETE')), stuck.calls().join('\n'))
  assert.equal(u.state().sweep.waves[0].merged, true)
})

test('merge records a branch GitHub already deleted as deleted', async () => {
  for (const GH_API_ERROR of ['gh: Reference does not exist (HTTP 422)', 'gh: Not Found (HTTP 404)']) {
    const t = await shippedWaves()
    const r = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_API_ERROR }).env })
    assert.equal(r.code, 0, r.out)
    assert.ok(!r.out.includes('is left'), r.out)
    assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1 merged.*remote branch deleted/)
    assert.equal(t.state().sweep.waves[0].merged, true)
  }
})

test('merge is recorded when the remote branch cannot be deleted, and says it is left', async () => {
  const t = await shippedWaves()
  const r = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_API_ERROR: 'gh: Resource not accessible (HTTP 403)' }).env })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /remote branch lcw\/tidy-wave-1 is left/)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /wave 1 merged.*is left/)
  assert.equal(t.state().sweep.waves[0].merged, true)
})

test('merge records a pull request GitHub already shows merged without merging it again', async () => {
  const t = await shippedWaves()
  const gh = fakeGh({ GH_STATE: 'MERGED' })
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.ok(!gh.calls().some((c) => c.startsWith('pr merge') || c.startsWith('pr ready')), gh.calls().join('\n'))
  assert.ok(gh.calls().some((c) => c.startsWith('api -X DELETE')))
  assert.equal(t.state().sweep.waves[0].merged, true)
})

test('merge leaves a pull request that is no longer a draft as it is', async () => {
  const t = await shippedWaves()
  const gh = fakeGh({ GH_DRAFT: 'false' })
  assert.equal((await cli(['merge', '1'], { ...t.o, env: gh.env })).code, 0)
  assert.ok(!gh.calls().some((c) => c.startsWith('pr ready')))
})

test('merged as it goes, a later wave merges before an earlier one', async () => {
  const t = await shippedWaves()
  const r = await cli(['merge', '2'], { ...t.o, env: fakeGh().env })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(t.state().sweep.waves.map((w) => w.merged), [false, true])
})

test('merge is refused under another choice, and for a wave with no pull request, and writes nothing to GitHub', async () => {
  const t = await shippedWaves()
  const gh = fakeGh()
  t.edit((s) => { s.sweep.waves[0].pr = null })
  assert.equal((await cli(['merge', '1'], { ...t.o, env: gh.env })).code, 1, 'no pull request')
  const u = await shippedWaves('stacked')
  assert.equal((await cli(['merge', '1'], { ...u.o, env: gh.env })).code, 1, 'stacked')
  assert.ok(gh.calls().every((c) => c.startsWith('pr view') || c.startsWith('repo view')), gh.calls().join('\n'))
})

test('a pull request people merged into another branch is told apart from one not merged, and says how to land its work', async () => {
  for (const prs of ['stacked', 'merged']) {
    const t = await shippedWaves(prs)
    const gh = fakeGh({ GH_STATE: 'MERGED', GH_BASE: 'lcw/tidy-wave-1' })
    const r = await cli(['merge', '2'], { ...t.o, env: gh.env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /#13 was merged into lcw\/tidy-wave-1, not into main.*has not reached main.*Do not delete lcw\/tidy-wave-1.*pull request from lcw\/tidy-wave-1 into main.*Nothing was recorded/s)
    // merged as it goes, lcw merge takes no other number for a shipped wave, so none is offered
    assert.equal(r.out.includes('lcw merge 2 --pr <its number>'), prs === 'stacked', r.out)
    assert.doesNotMatch(r.out, /merges only a shipped wave/)
    assert.equal(t.state().sweep.waves[1].merged, false)
  }
  // the command the stacked answer names does record the wave, once its work has landed through another pull request
  const { t, merge } = await landedOutOfOrder()
  t.edit((s) => { s.sweep.prs = 'stacked' })
  const landed = await merge('2', '--pr', '14')
  assert.equal(landed.code, 0, landed.out)
  assert.deepEqual([t.state().sweep.waves[1].pr, t.state().sweep.waves[1].merged], [14, true])
})

test('a shipped wave whose named pull request is not merged is told what GitHub shows, not that it has not shipped', async () => {
  const t = await shippedWaves('stacked')
  t.edit((s) => { s.sweep.waves[1].pr = null })
  for (const [state, said] of [['OPEN', /GitHub shows #15 is not merged yet/], ['CLOSED', /GitHub shows #15 was closed without being merged/]]) {
    t.edit((s) => { s.sweep.prs = 'merged' })
    const r = await cli(['merge', '2', '--pr', '15'], { ...t.o, env: fakeGh({ GH_STATE: state }).env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, said)
    assert.doesNotMatch(r.out, /merges only a shipped wave/)
  }
})

/** Shipped waves 1 and 2, wave 2's branch in the repository, and a gh that shows its pull request merged into main at the given head. */
async function landedOutOfOrder(head) {
  const t = await shippedWaves()
  git(t.repo, 'branch', 'lcw/tidy-wave-2')
  const gh = fakeGh({ GH_STATE: 'MERGED', GH_HEAD: head ?? git(t.repo, 'rev-parse', 'lcw/tidy-wave-2') })
  return { t, gh, merge: async (...a) => await cli(['merge', ...a], { ...t.o, env: gh.env }) }
}

test('a pull request GitHub merged ahead of an earlier wave is recorded, with no bypass, and merged by nothing', async () => {
  const { t, gh, merge } = await landedOutOfOrder()
  const r = await merge('2')
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(t.state().sweep.waves.map((w) => w.merged), [false, true])
  const ledger = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  assert.match(ledger, /wave 2 merged: PR #13/)
  assert.ok(!ledger.includes('BYPASS'), ledger)
  assert.ok(!gh.calls().some((c) => c.startsWith('pr merge') || c.startsWith('pr ready')), gh.calls().join('\n'))
})

test('a wave that never shipped is recorded from the pull request --pr names, and counted', async () => {
  const { t, merge } = await landedOutOfOrder()
  t.edit((s) => {
    s.sweep.waves[0].merged = true
    Object.assign(s.sweep.waves[1], { status: 'running', stage: 'Ship', step: 'merging', pr: null, fixed: 0, requirements: [{ id: 'F1', status: 'pass' }, { id: 'F2', status: 'todo' }] })
  })
  const fixedBefore = t.state().sweep.fixed
  assert.match((await merge('2')).out, /lcw merge 2 --pr <number>/)
  const r = await merge('2', '--pr', '15')
  assert.equal(r.code, 0, r.out)
  const w2 = t.state().sweep.waves[1]
  assert.deepEqual([w2.status, w2.pr, w2.merged, w2.fixed], ['shipped', 15, true, 1])
  assert.equal(t.state().sweep.fixed, fixedBefore + 1)
  const ledger = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  assert.match(ledger, /PR #15 recorded as landed/)
  assert.match(ledger, /went ahead: no final checks are on record for wave 2\./)
  assert.match(ledger, /went ahead: .*condition of merging/)
  assert.equal(t.state().sweep.waves[1].unchecked, 'none')
  assert.match(ledger, /went ahead: Wave 2 landed with no verdict on F2 todo\./)
  assert.equal(t.state().sweep.waves[1].requirements[1].status, 'todo')
})

test('final checks run on a commit holding the merged head count as passed on it', async () => {
  const { t, merge } = await landedOutOfOrder()
  git(t.repo, 'commit', '-q', '--allow-empty', '-m', 'holds the wave')
  const checked = git(t.repo, 'rev-parse', 'HEAD')
  t.edit((s) => { Object.assign(s.sweep.waves[1], { status: 'running', stage: 'Ship', step: 'merging', checked, requirements: [] }) })
  const r = await merge('2', '--pr', '13')
  assert.equal(r.code, 0, r.out)
  assert.doesNotMatch(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /had not passed|no final checks/)
})

test('recording a wave merged before it shipped names the task still marked running', async () => {
  const { t, merge } = await landedOutOfOrder()
  t.edit((s) => { Object.assign(s.sweep.waves[1], { status: 'running', stage: 'Ship', step: 'merging', requirements: [], tasks: [{ id: 'T1', status: 'running' }] }) })
  const r = await merge('2', '--pr', '13')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^went ahead: Wave 2's task T1 is still marked running; what its agent commits later is not included\./m)
})

test('a merged pull request is recorded for a wave whose branch was deleted after the merge', async () => {
  const t = await shippedWaves()
  t.edit((s) => { s.sweep.waves[0].merged = true; s.sweep.waves[1].pr = null })
  const gh = fakeGh({ GH_STATE: 'MERGED' })
  const r = await cli(['merge', '2', '--pr', '13'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual([t.state().sweep.waves[1].pr, t.state().sweep.waves[1].merged], [13, true])
})

test('a merged pull request is not recorded when the wave holds commits beyond what GitHub merged', async () => {
  const { t, merge } = await landedOutOfOrder('0000000000000000000000000000000000000000')
  t.edit((s) => { Object.assign(s.sweep.waves[1], { status: 'running', stage: 'Ship', step: 'merging', pr: null }) })
  const r = await merge('2', '--pr', '13')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /has not landed/)
  assert.deepEqual([t.state().sweep.waves[1].merged, t.state().sweep.waves[1].pr], [false, null], 'nothing was recorded')
})

/** Starts lcw merge 1 in the background; once gh is in its pr merge, resolves to { done }, what the merge ends with. */
async function slowMerge(t, gh) {
  const p = spawn('node', [CLI, 'merge', '1'], { cwd: t.o.cwd, env: { ...process.env, ...gh.env, LCW_HOME: t.o.home, CLAUDE_CODE_SESSION_ID: t.o.session } })
  let out = ''
  p.stdout.on('data', (d) => { out += d })
  const done = new Promise((res) => p.on('close', (code) => res({ code, out })))
  await until(() => gh.calls().some((c) => c.startsWith('pr merge')), 'lcw merge to reach pr merge')
  return { done }
}

test('a command that waits on a slow lcw merge does not lose its change, however long the merge holds the lock', async () => {
  const t = await shippedWaves()
  const hold = `${tmp('hold')}/release`
  const gh = fakeGh({ GH_HOLD: hold })
  const { done: merging } = await slowMerge(t, gh)
  // a lock this old was once taken from its holder while the holder still ran
  const old = new Date(Date.now() - 60000)
  fs.utimesSync(`${t.dir}/lock`, old, old)
  // the question blocks this process until it has the lock, so a process of its own lets the merge go once the question has found the lock held
  const waiting = `${hold}.waiting`
  spawn('sh', ['-c', `n=0; while [ ! -e '${waiting}' ] && [ $n -lt 1200 ]; do sleep 0.05; n=$((n+1)); done; : > '${hold}'`], { stdio: 'ignore' }).unref()
  const mkdir = fs.mkdirSync
  fs.mkdirSync = (p, ...rest) => {
    try { return mkdir(p, ...rest) } catch (e) {
      if (p === `${t.dir}/lock` && e.code === 'EEXIST') fs.writeFileSync(waiting, '')
      throw e
    }
  }
  let q
  try { q = await t.cli('question', 'add', 'Q1', '--text', 'Allow a 422?', '--a', 'Yes: fix it', '--b', 'No: keep it', '--recommend', 'a') } finally { fs.mkdirSync = mkdir }
  assert.ok(fs.existsSync(waiting), 'the question never met the held lock')
  assert.equal(q.code, 0, q.out)
  const m = await merging
  assert.equal(m.code, 0, m.out)
  assert.deepEqual([t.state().sweep.waves[0].merged, t.state().questions.map((x) => x.id)], [true, ['Q1']])
})

test('a command whose lock was taken from it as hung saves nothing over the newer state, and says to run it again', async () => {
  const t = await shippedWaves()
  const hold = `${tmp('hold')}/release`
  const gh = fakeGh({ GH_HOLD: hold })
  const { done: merging } = await slowMerge(t, gh)
  await new Promise((r) => setTimeout(r, 200))
  const q = await cli(['question', 'add', 'Q1', '--text', 'Allow a 422?', '--a', 'Yes: fix it', '--b', 'No: keep it', '--recommend', 'a'], { ...t.o, env: { LCW_LOCK_HUNG_MS: '100' } })
  fs.writeFileSync(hold, '') // the merge goes on only once the question has taken the lock from it
  assert.equal(q.code, 0, q.out)
  const m = await merging
  assert.equal(m.code, 1, m.out)
  assert.match(m.out, /nothing was saved/)
  assert.deepEqual([t.state().sweep.waves[0].merged, t.state().questions.map((x) => x.id)], [false, ['Q1']])
  assert.ok(!fs.existsSync(`${t.dir}/lock`))
  const again = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_STATE: 'MERGED' }).env })
  assert.equal(again.code, 0, again.out)
  assert.deepEqual([t.state().sweep.waves[0].merged, t.state().questions.map((x) => x.id)], [true, ['Q1']])
})

test('a merge GitHub refuses puts the pull request it readied back to draft, and one that was not a draft is left alone', async () => {
  const t = await shippedWaves()
  const refused = fakeGh({ GH_FAIL: 'pr merge' })
  assert.equal((await cli(['merge', '1'], { ...t.o, env: refused.env })).code, 1)
  assert.equal(t.state().sweep.waves[0].merged, false)
  assert.deepEqual(refused.calls().slice(1), ['pr ready 12 -R acme/widgets', 'pr merge 12 -R acme/widgets --merge --match-head-commit abc123', 'pr ready 12 -R acme/widgets --undo'])
  const open = fakeGh({ GH_FAIL: 'pr merge', GH_DRAFT: 'false' })
  assert.equal((await cli(['merge', '1'], { ...t.o, env: open.env })).code, 1)
  assert.ok(!open.calls().some((c) => c.startsWith('pr ready')), open.calls().join('\n'))
})

test('merge of a pull request GitHub closed unmerged says to open a new one first, and to open it again only while its base branch exists', async () => {
  const t = await shippedWaves()
  const r = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_STATE: 'CLOSED', GH_BASE: 'lcw/tidy' }).env })
  assert.equal(r.code, 1)
  assert.match(r.out, /closed without being merged/)
  assert.match(r.out, /lcw wave pr 1 <number>/, 'a new pull request is recorded on the wave')
  assert.match(r.out, /base branch lcw\/tidy still exists.*reopen #12/, 'the old one is reopened only while its base exists')
  assert.match(r.out, /lcw merge 1 again/)
  assert.doesNotMatch(r.out, /retarget/)
  assert.equal(t.state().sweep.waves[0].merged, false)
})

test('merge given a pull request number says it takes a wave number, and names the wave that has that pull request', async () => {
  const t = await shippedWaves()
  const gh = fakeGh()
  const hit = await cli(['merge', '13'], { ...t.o, env: gh.env })
  assert.equal(hit.code, 1)
  assert.match(hit.out, /takes a wave number/)
  assert.match(hit.out, /13.*wave 2.*lcw merge 2/, 'it names the wave that has that pull request')
  const stateBefore = JSON.stringify(t.state())
  const ledgerBefore = fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  const miss = await cli(['merge', '99'], { ...t.o, env: gh.env })
  assert.equal(miss.code, 1, miss.out)
  assert.match(miss.out, /No wave 99.*1, 2/s)
  assert.equal(JSON.stringify(t.state()), stateBefore, 'a miss changes no state')
  assert.equal(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), ledgerBefore, 'a miss writes no ledger line')
  assert.doesNotMatch(miss.out, /pull request number|is wave/)
  t.edit((s) => s.sweep.waves.push({ n: 3, fixes: 1, status: 'shipped', branch: 'lcw/tidy-wave-3', pr: null, empty: true, dropped: 1, fixed: 0 }))
  assert.doesNotMatch((await cli(['merge', '0'], { ...t.o, env: gh.env })).out, /is wave/, 'a wave with no pull request has none numbered 0')
  assert.deepEqual(gh.calls(), [])
})

test('merge of a number that is neither a wave nor a wave\'s pull request says there is no such wave and lists the waves', async () => {
  const t = await sweep()
  await t.cli('set', 'sweep.prs=merged')
  const r = await t.cli('merge', '4')
  assert.equal(r.code, 1)
  assert.match(r.out, /No wave 4.*no waves/s)
})

test('merge --wait on a pull request GitHub closed unmerged says so at once and never waits for checks', async () => {
  const t = await shippedWaves()
  const gh = fakeGh({ GH_STATE: 'CLOSED', GH_BASE: 'main', GH_CHECKS: 'pending', LCW_CHECKS_MINUTE_MS: '5000' })
  const r = await cli(['merge', '1', '--wait', '5'], { ...t.o, env: gh.env })
  assert.equal(r.code, 1)
  assert.match(r.out, /closed without being merged/)
  assert.doesNotMatch(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /waiting up to/)
})

test('a merge GitHub refuses says so when the pull request could not be put back to draft', async () => {
  const t = await shippedWaves()
  const r = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_FAIL: 'pr merge', GH_UNDO_FAIL: '1' }).env })
  assert.equal(r.code, 1)
  assert.match(r.out, /still marked ready/)
})

test('a sweep branched from another branch than the default lands its waves there, and refuses a pull request based on the default branch', async () => {
  const t = await sweep()
  git(t.repo, 'checkout', '-q', '-b', 'dev')
  fs.writeFileSync(`${t.dir}/charter.md`, 'goals: fix the backlog\n')
  await t.cli('approval')
  await t.cli('stage', 'Hunt')
  await t.cli('worktree')
  // where the main checkout goes next does not move the target
  git(t.repo, 'checkout', '-q', 'main')
  assert.equal(t.state().sweep.into, 'dev')
  await t.cli('set', 'sweep.prs=merged')
  t.edit((s) => { s.sweep.waves = [1, 2].map((n) => ({ n, fixes: 1, status: 'shipped', branch: `lcw/tidy-wave-${n}`, pr: 11 + n, merged: false, dropped: 0, fixed: 1 })) })
  assert.match((await t.cli('status')).out, /into: dev/)

  const onDev = fakeGh({ GH_BASE: 'dev' })
  const r = await cli(['merge', '1'], { ...t.o, env: onDev.env })
  assert.equal(r.code, 0, r.out)
  assert.ok(onDev.calls().includes('pr merge 12 -R acme/widgets --merge --match-head-commit abc123'), onDev.calls().join('\n'))
  assert.ok(onDev.calls().some((c) => c === 'pr list -R acme/widgets --base lcw/tidy-wave-1 --state open --json number'))

  const onMain = fakeGh()
  const refused = await cli(['merge', '2'], { ...t.o, env: onMain.env })
  assert.equal(refused.code, 1, refused.out)
  assert.match(refused.out, /based on main, not the sweep's target branch dev/)
  assert.ok(!wrote(onMain), onMain.calls().join('\n'))
})

test('a sweep with no target recorded and a detached main checkout lands on the default branch', async () => {
  const t = await shippedWaves()
  git(t.repo, 'checkout', '-q', '--detach')
  const gh = fakeGh()
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.ok(gh.calls().includes('repo view acme/widgets --json defaultBranchRef'), gh.calls().join('\n'))
})

test('merge stamps the merge commit with the repository\'s own email, and leaves the flag off when it has none', async () => {
  const t = await shippedWaves()
  git(t.repo, 'config', 'user.email', 'me@example.com')
  const gh = fakeGh()
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(gh.calls().filter((c) => c.startsWith('pr merge')), ['pr merge 12 -R acme/widgets --merge --match-head-commit abc123 --author-email me@example.com'])
  git(t.repo, 'config', '--unset', 'user.email')
  const plain = fakeGh()
  assert.equal((await cli(['merge', '2'], { ...t.o, env: plain.env })).code, 0)
  assert.deepEqual(plain.calls().filter((c) => c.startsWith('pr merge')).map((c) => c.includes('--author-email')), [false])
})

test('a merge GitHub refuses for its author email merges on a retry without it, and any other refusal is not retried', async () => {
  const t = await shippedWaves()
  git(t.repo, 'config', 'user.email', 'me@example.com')
  const gh = fakeGh({ GH_EMAIL_FAIL: 'GraphQL: me@example.com is not a verified email of this account' })
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(gh.calls().filter((c) => c.startsWith('pr merge')), [
    'pr merge 12 -R acme/widgets --merge --match-head-commit abc123 --author-email me@example.com',
    'pr merge 12 -R acme/widgets --merge --match-head-commit abc123',
  ])
  assert.deepEqual(t.state().sweep.waves.map((w) => w.merged), [true, false])
  const refused = fakeGh({ GH_FAIL: 'pr merge' })
  assert.equal((await cli(['merge', '2'], { ...t.o, env: refused.env })).code, 1)
  assert.equal(refused.calls().filter((c) => c.startsWith('pr merge')).length, 1)
})

test('a sweep not merged as it goes records a pull request already merged on GitHub, and merges none itself', async () => {
  const t = await shippedWaves('stacked')
  const open = fakeGh({ GH_STATE: 'OPEN' })
  const refused = await cli(['merge', '1'], { ...t.o, env: open.env })
  assert.equal(refused.code, 1, refused.out)
  assert.match(refused.out, /the sweep merges nothing/)
  const merged = fakeGh({ GH_STATE: 'MERGED' })
  const r = await cli(['merge', '1'], { ...t.o, env: merged.env })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(t.state().sweep.waves.map((w) => w.merged), [true, false])
  assert.ok(![...open.calls(), ...merged.calls()].some((c) => /^(pr (merge|ready)|api )/.test(c)), merged.calls().join('\n'))
})

test('the refusal of a sweep not merged as it goes names two ways out, and both work on a stacked sweep', async () => {
  const t = await shippedWaves('stacked')
  const refused = await cli(['merge', '1'], { ...t.o, env: fakeGh().env })
  const gh = fakeGh() // a log of its own, so that its first look shows the pull request open
  assert.match(refused.out, /#12 is not merged yet.*lcw merge 1 records it.*lcw set sweep\.prs=merged.*lcw merge 1 again/)
  assert.equal((await t.cli('set', 'sweep.prs=merged')).code, 0)
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.ok(gh.calls().includes('pr merge 12 -R acme/widgets --merge --match-head-commit abc123'), gh.calls().join('\n'))
  const u = await shippedWaves('stacked')
  const byHand = fakeGh({ GH_STATE: 'MERGED' })
  const recorded = await cli(['merge', '1'], { ...u.o, env: byHand.env })
  assert.equal(recorded.code, 0, recorded.out)
  assert.equal(u.state().sweep.waves[0].merged, true)
})

/** A sweep merged as it goes whose shipped wave 1 has no passed final checks on record. */
async function uncheckedWave() {
  const t = await shippedWaves()
  t.edit((s) => { s.sweep.waves[0].unchecked = 'none' })
  return t
}
const merges = (gh) => gh.calls().filter((c) => c.startsWith('pr merge') || c.startsWith('pr ready'))

test('merging a wave with no final checks stops before GitHub is touched, since the charter says when Claude may merge', async () => {
  const t = await uncheckedWave()
  for (const more of [[], ['--bypass', 'it is fine']]) {
    const gh = fakeGh()
    const r = await cli(['merge', '1', ...more], { ...t.o, env: gh.env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /no passed final checks on record.*charter.*lcw set sweep\.checks=".*none.*lcw merge 1.*Nothing was merged\./s)
    assert.deepEqual(merges(gh), [])
  }
  assert.equal(t.state().sweep.waves[0].merged, false)
})

test('a charter that names no checks lets the merge through, with the note', async () => {
  const t = await uncheckedWave()
  for (const bad of ['none; lint', ' ; ', '["lint"]']) assert.equal((await t.cli('set', `sweep.checks=${bad}`)).code, 1, bad)
  assert.equal((await t.cli('set', 'sweep.checks=None')).code, 0)
  assert.match(fs.readFileSync(`${t.dir}/ledger.md`, 'utf8'), /sweep\.checks: None/)
  const r = await cli(['merge', '1'], { ...t.o, env: fakeGh().env })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /went ahead: no final checks are on record for wave 1\./)
  assert.match(r.out, /run them now/)
  assert.doesNotMatch(r.out, /run them first|condition of merging/)
  assert.equal(t.state().sweep.waves[0].merged, true)
})

test('GitHub checks passed while lcw merge waited meet the condition', async () => {
  const t = await uncheckedWave()
  const r = await cli(['merge', '1', '--wait', '5'], { ...t.o, env: waiting(checks('pass')).env })
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].merged, true)
})

test('final checks recorded after a wave was marked shipped meet the condition', async () => {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=merged')
  const head = commit(t.wt, 'b.txt', 'fix\n')
  await t.cli('wave', 'shipped', '--pr', '12')
  assert.equal((await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_HEAD: head }).env })).code, 1)
  await t.cli('wave', 'step', 'final checks', '--wave', '1')
  await t.cli('wave', 'step', 'merging', '--wave', '1')
  const r = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_HEAD: head }).env })
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].merged, true)
})

/** A shipped wave 1 whose charter names these checks, with the passes recorded for it on this machine. */
async function namedWave(names, passed) {
  const t = await shippedWaves()
  assert.equal((await t.cli('set', `sweep.checks=${names}`)).code, 0)
  if (passed) t.edit((s) => Object.assign(s.sweep.waves[0], { checked: 'abc123', passed }))
  return t
}
/** The checks gh shows on the pull request, by name. */
const shown = (byName) => JSON.stringify(Object.entries(byName).map(([name, bucket]) => ({ name, bucket })))
const merging = (t, list, ...more) => {
  const gh = list === undefined ? fakeGh() : waiting(list, more.includes('--wait') ? {} : { GH_STATE: 'OPEN,MERGED' })
  return cli(['merge', '1', ...more], { ...t.o, env: gh.env }).then((r) => ({ ...r, gh }))
}
async function stops(t, list, said, ...more) {
  const r = await merging(t, list, ...more)
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, said)
  assert.match(r.out, /charter.*Nothing was merged\./s)
  assert.deepEqual(merges(r.gh), [])
  assert.equal(t.state().sweep.waves[0].merged, false)
}
async function goes(t, list, ...more) {
  const r = await merging(t, list, ...more)
  assert.equal(r.code, 0, r.out)
  assert.ok(r.gh.calls().includes('pr merge 12 -R acme/widgets --merge --match-head-commit abc123'), r.gh.calls().join('\n'))
  assert.equal(t.state().sweep.waves[0].merged, true)
  return r
}

test('a check the charter names must have passed on the pull request, and no reason gets past that', async () => {
  const t = await namedWave('Core tests')
  for (const [list, why] of [
    [shown({ 'Core tests': 'fail' }), /Core tests \(failed/], [shown({ 'Core tests': 'cancel' }), /Core tests \(failed/],
    [shown({ 'Core tests': 'skipping' }), /Core tests \(.*skipped/], [shown({ 'Core tests': 'pending' }), /Core tests \(still running/],
    // a name GitHub does not show may be misspelt, so the names it does show are given
    [shown({ other: 'pass', lint: 'pass' }), /Core tests \(no pass recorded.*GitHub shows other, lint.*lcw set sweep\.checks="/s], ['NONE', /Core tests \(no pass recorded.*--passed "Core tests"/s],
  ]) await stops(t, list, why)
  await stops(t, shown({ 'Core tests': 'fail' }), /Core tests/, '--bypass', 'it is flaky')
  const unread = await merging(t, 'ERR')
  assert.match(unread.out, /could not read the checks of #12.*Nothing was merged\./s)
  assert.deepEqual(merges(unread.gh), [])
  await goes(t, shown({ ' core TESTS': 'pass', unrelated: 'fail' }))
})

test('a pass recorded on this machine meets a name, but not beside a GitHub check of that name that failed', async () => {
  await stops(await namedWave('make check; lint', ['make check']), 'NONE', /: lint \(no pass recorded/)
  await stops(await namedWave('lint', ['lint']), shown({ lint: 'fail' }), /lint \(failed/)
  await goes(await namedWave('Make Check; lint', ['make check', 'LINT']), 'NONE')
})

test('after any later change, the advice on running the checks again is what lcw merge will hold the wave to', async () => {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=merged')
  const checked = commit(t.wt, 'a.js', 'one\n')
  commit(t.wt, 'backlog.md', 'a row closed\n')
  const advice = async (names, ...step) => {
    await t.cli('set', `sweep.checks=${names}`)
    const r = await t.cli('wave', 'step', ...step)
    assert.equal(r.code, 0, r.out)
    return r.out
  }
  const needed = /lcw merge counts no pass.*run again those that run on this machine; .*GitHub runs.*lcw merge --wait/
  for (const names of ['make check', 'GitHub; make check', '']) {
    const said = await advice(names, 'final checks', '--at', checked)
    assert.match(said, /backlog\.md changed since/)
    assert.match(said, needed, names)
    assert.doesNotMatch(said, /is no reason/, names)
  }
  for (const names of ['GitHub', 'none']) assert.match(await advice(names, 'final checks', '--at', checked), /backlog\.md changed since.*is no reason/, names)
  t.edit((s) => { s.sweep.waves[0].checked = '0123456789012345678901234567890123456789' })
  assert.match(await advice('make check', 'merging'), new RegExp(`gone from the repository.*${needed.source}`))
})

test('a name stands for every job GitHub shows of it, and all of them have to pass, whatever was recorded here', async () => {
  for (const passed of [undefined, ['Core tests']]) {
    const t = await namedWave('Core tests', passed)
    await stops(t, shown({ 'Core tests (node 22)': 'pass', 'Core tests (node 24)': 'fail' }), /Core tests \(failed on GitHub: Core tests \(node 24\)\)/)
    await stops(t, shown({ 'Core tests': 'pass', 'Core tests (node 24)': 'pending' }), /Core tests \(still running/)
    await goes(t, shown({ 'Core tests (node 22)': 'pass', 'core tests (node 24)': 'pass', 'Core tests of the site': 'fail' }))
  }
})

test('a charter that says GitHub takes every check of the pull request, and at least one of them passed', async () => {
  const t = await namedWave('GitHub')
  for (const [list, why] of [
    [shown({ a: 'pass', b: 'fail' }), /GitHub \(failed: b/], [shown({ a: 'pass', b: 'pending' }), /GitHub \(still running/],
    [shown({ a: 'skipping' }), /GitHub \(.*skipped/], ['NONE', /no checks yet.*lcw merge 1 --wait/s],
  ]) await stops(t, list, why)
  await goes(t, shown({ a: 'pass', b: 'skipping' }))
})

test('GitHub showing no checks is believed only after ten minutes, so a shorter wait merges nothing', async () => {
  const t = await namedWave('github')
  // a minute long enough that the first look comes well before the wait ends
  const early = waiting('NONE', { LCW_CHECKS_MINUTE_MS: '1500' })
  const r = await cli(['merge', '1', '--wait', '1'], { ...t.o, env: early.env })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /no checks.*--wait 10 or more.*Nothing was merged\./s)
  assert.deepEqual(merges(early), [])
  const late = await goes(t, 'NONE', '--wait', '10')
  assert.match(late.out, /GitHub has no checks on #12, so none failed/)
})

test('where every check counts, a pass is believed only once two looks in a row show the same checks, with or without a wait', async () => {
  const late = [shown({ a: 'pass' }), shown({ a: 'pass', b: 'fail' })].join('|')
  await stops(await namedWave('GitHub'), late, /GitHub \(failed: b/)
  await stops(await namedWave('GitHub'), late, /GitHub \(failed: b/, '--wait', '60')
  const unnamed = await shippedWaves()
  const gh = waiting(late)
  const r = await cli(['merge', '1', '--wait', '60'], { ...unnamed.o, env: gh.env })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /did not pass: b/)
  assert.deepEqual(merges(gh), [])
  // checks first seen all passed as the minutes end still get their second look
  const same = await goes(await namedWave('GitHub'), shown({ a: 'pass' }), '--wait', '1')
  assert.equal(same.gh.calls().filter((c) => c.startsWith('pr checks')).length, 2)
})

test('a named check whose other job GitHub lists only on the second look is not passed on the first, with or without a wait', async () => {
  const late = [shown({ 'Core tests (node 22)': 'pass' }), shown({ 'Core tests (node 22)': 'pass', 'Core tests (node 24)': 'fail' })].join('|')
  await stops(await namedWave('Core tests'), late, /Core tests \(failed on GitHub: Core tests \(node 24\)\)/)
  await stops(await namedWave('Core tests'), late, /Core tests \(failed on GitHub: Core tests \(node 24\)\)/, '--wait', '60')
  // a name met only by a pass recorded on this machine, with no check of that name on GitHub, needs no second look
  const here = await goes(await namedWave('make check', ['make check']), shown({ other: 'pass' }))
  assert.equal(here.gh.calls().filter((c) => c.startsWith('pr checks')).length, 1)
})

test('merge --wait that could not read the pull request before waiting merges nothing and says to run it again', async () => {
  const t = await shippedWaves()
  const gh = waiting(checks('fail'))
  // the first pr view fails, as on a lost connection, and every later call reaches the stand-in
  const bin = tmp('flaky')
  fs.writeFileSync(`${bin}/gh`, `#!/bin/sh
if [ "$1 $2" = "pr view" ] && [ ! -e '${bin}/failed' ]; then : > '${bin}/failed'; echo "connection reset by peer" >&2; exit 1; fi
exec '${gh.env.PATH.split(':')[0]}/gh' "$@"
`, { mode: 0o755 })
  const env = { ...gh.env, PATH: `${bin}:${gh.env.PATH}` }
  const r = await cli(['merge', '1', '--wait', '60'], { ...t.o, env })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /checks of #12 were not read.*lcw merge 1 --wait 60 again.*Nothing was merged\./s)
  assert.deepEqual(merges(gh), [])
  assert.equal(t.state().sweep.waves[0].merged, false)
})

/** Wave 1 shipped with pull request 12, merged as it goes, with make check recorded as passed on its head as it shipped. */
async function passedAndShipped() {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=merged', 'sweep.checks=make check')
  const checked = commit(t.wt, 'a.js', 'one\n')
  await t.cli('wave', 'step', 'final checks')
  await t.cli('wave', 'step', 'merging', '--passed', 'make check')
  await t.cli('wave', 'shipped', '--pr', '12')
  // the pull request has no check on GitHub, and its head is the one given
  const merge = async (head, ...more) => {
    const gh = waiting('[]', { GH_HEAD: head, GH_STATE: more.length ? 'OPEN,OPEN,MERGED' : 'OPEN,MERGED' })
    return { ...(await cli(['merge', '1', ...more], { ...t.o, env: gh.env })), gh }
  }
  const step = (...a) => t.cli('wave', 'step', ...a, '--wave', '1')
  return { ...t, checked, merge, step }
}

test('a pass recorded on this machine stops counting once the pull request holds other code, until the checks are recorded again', async () => {
  const t = await passedAndShipped()
  const head = commit(t.wt, 'a.js', 'two\n')
  for (const more of [[], ['--wait', '1']]) {
    const r = await t.merge(head, ...more)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, new RegExp(`make check \\(passed on ${t.checked.slice(0, 9)}.*a\\.js changed since`))
    assert.match(r.out, /lcw wave step "final checks" --wave 1, then lcw wave step merging --wave 1 --passed "make check"/)
    assert.deepEqual(merges(r.gh), [])
  }
  t.edit((s) => { s.sweep.waves[0].passed = [] })
  const again = await t.step('merging', '--passed', 'make check')
  assert.equal(again.code, 0, again.out)
  assert.match(again.out, /left out.*a\.js.*lcw wave step "final checks" --wave 1.*--passed "make check"/s)
  assert.deepEqual(t.state().sweep.waves[0].passed, [], 'not recorded against the commit from before the change')
  const started = await t.step('final checks')
  assert.equal(started.code, 0, started.out)
  assert.equal(t.state().sweep.waves[0].passed, undefined, 'the old pass is gone')
  assert.equal((await t.step('merging', '--passed', 'make check')).code, 0)
  const r = await t.merge(head)
  assert.equal(r.code, 0, r.out)
  assert.ok(r.gh.calls().includes(`pr merge 12 -R acme/widgets --merge --match-head-commit ${head}`), r.gh.calls().join('\n'))
  assert.equal((await t.step('final checks')).code, 1, 'a merged wave takes no new step')
})

test('a pass recorded on this machine does not count for a head that is not here to compare, nor once a document changed', async () => {
  const t = await passedAndShipped()
  const gone = await t.merge('0123456789012345678901234567890123456789')
  assert.equal(gone.code, 1, gone.out)
  assert.match(gone.out, /not on this machine.*git fetch origin lcw\/tidy-wave-1.*lcw merge 1 again/s)
  assert.deepEqual(merges(gone.gh), [])
  const r = await t.merge(commit(t.wt, 'NOTES.md', 'a note\n'))
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /make check \(passed on .*NOTES\.md changed since/)
  assert.deepEqual(merges(r.gh), [])
})

/** The wave's branch pushed to an origin of its own on this machine; elsewhere(file) commits to it there, as another clone would, and gives the new head. */
function pushed(t) {
  const origin = `${tmp('origin')}/github.com/acme/widgets.git`
  git(t.repo, 'clone', '-q', '--bare', t.repo, origin)
  git(t.repo, 'remote', 'set-url', 'origin', origin)
  return (file) => {
    const other = `${tmp('clone')}/widgets`
    git(t.repo, 'clone', '-q', '-b', 'lcw/tidy-wave-1', origin, other)
    const head = commit(other, file, 'from elsewhere\n')
    git(other, 'push', '-q', 'origin', 'lcw/tidy-wave-1')
    return head
  }
}

test('a wave whose branch holds a commit its pull request lacks is not merged: the commit is named, and no check is read', async () => {
  const t = await passedAndShipped()
  const head = commit(t.wt, 'f1.js', 'a fix\n')
  for (const names of ['make check', 'GitHub', 'none', '']) {
    await t.cli('set', `sweep.checks=${names}`)
    for (const more of [[], ['--wait', '1']]) {
      const r = await t.merge(t.checked, ...more)
      assert.equal(r.code, 1, r.out)
      assert.match(r.out, new RegExp(`${head.slice(0, 7)}.*change f1\\.js.*[Pp]ush lcw/tidy-wave-1.*Nothing was merged\\.`, 's'))
      assert.doesNotMatch(r.out, /final checks/)
      assert.ok(!r.gh.calls().some((c) => /^pr (checks|merge|ready)/.test(c)), r.gh.calls().join('\n'))
    }
  }
  assert.equal(t.state().sweep.waves[0].merged, false)
  await t.cli('set', 'sweep.checks=none')
  const r = await t.merge(head)
  assert.equal(r.code, 0, r.out)
})

test('a head that moved on elsewhere is fetched and merged, and what it changed counts against a pass recorded here', async () => {
  const t = await passedAndShipped()
  const head = pushed(t)('d.js')
  const stale = await t.merge(head)
  assert.equal(stale.code, 1, stale.out)
  assert.match(stale.out, new RegExp(`d\\.js changed since.*--at ${head}`, 's'))
  // the branch here and the one there each hold a commit the other lacks
  const mine = commit(t.wt, 'mine.js', 'here\n')
  await t.cli('set', 'sweep.checks=none')
  const beside = await t.merge(head)
  assert.equal(beside.code, 1, beside.out)
  assert.match(beside.out, new RegExp(`${mine.slice(0, 7)} change mine\\.js.*git merge ${head.slice(0, 7)}`, 's'))
  // the same change under another commit, as a rebase makes, is no commit the head lacks
  git(t.wt, 'reset', '-q', '--hard', t.checked)
  git(t.wt, 'commit', '-q', '--amend', '-m', 'said another way')
  const r = await t.merge(head)
  assert.equal(r.code, 0, r.out)
  assert.doesNotMatch(r.out, /could not be compared/)
})

test('a pull request merged on GitHub at a head ahead of the branch here is recorded', async () => {
  const t = await passedAndShipped()
  const head = pushed(t)('d.js')
  t.edit((s) => { s.sweep.waves[0].pr = null })
  const r = await cli(['merge', '1', '--pr', '12'], { ...t.o, env: fakeGh({ GH_STATE: 'MERGED', GH_HEAD: head }).env })
  // the head is not on the branch waves land on in this origin, so it comes with the wave's own branch
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].merged, true)
})

test('a head that cannot be fetched is merged where the charter allows it, saying that it could not be compared', async () => {
  const t = await passedAndShipped()
  await t.cli('set', 'sweep.checks=GitHub')
  const gh = waiting(checks('pass'), { GH_HEAD: '0123456789012345678901234567890123456789', GH_STATE: 'OPEN,MERGED' })
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /went ahead: .*012345678.*could not be compared with lcw\/tidy-wave-1/)
})

test('a pull request merged on GitHub without the wave\'s last commit is recorded with that commit named, and its remote branch kept', async () => {
  const t = await passedAndShipped()
  const head = commit(t.wt, 'f1.js', 'a fix\n')
  const gh = fakeGh({ GH_STATE: 'MERGED', GH_HEAD: t.checked })
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, new RegExp(`went ahead: .*${head.slice(0, 7)} change f1\\.js.*not landed`))
  assert.ok(!gh.calls().some((c) => c.includes('DELETE')), gh.calls().join('\n'))
})

test('checks to record again for a head the wave branch here lacks are recorded on that head', async () => {
  const t = await passedAndShipped()
  const head = commit(t.wt, 'a.js', 'two\n')
  // pushed from elsewhere: the branch here still ends where the checks ran
  git(t.wt, 'reset', '-q', '--hard', t.checked)
  const r = await t.merge(head)
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, new RegExp(`lcw wave step "final checks" --wave 1 --at ${head}, then`))
  assert.equal((await t.step('final checks', '--at', head)).code, 0)
  assert.equal((await t.step('merging', '--passed', 'make check')).code, 0)
  const merged = await t.merge(head)
  assert.equal(merged.code, 0, merged.out)
})

test('a check run on this machine that the charter names beside GitHub still has to pass', async () => {
  await stops(await namedWave('GitHub; make check'), shown({ a: 'pass' }), /: make check \(no pass recorded/)
  await stops(await namedWave('GitHub; make check'), 'NONE', /make check \(no pass recorded/, '--wait', '1')
  await goes(await namedWave('GitHub; make check', ['make check']), shown({ a: 'pass' }))
})

test('merge --wait waits for the named checks only, and ends when one fails or never shows', async () => {
  const t = await namedWave('Core tests')
  const r = await goes(t, [shown({ 'Core tests': 'pending', other: 'fail' }), shown({ 'Core tests': 'pass', other: 'pending' })].join('|'), '--wait', '60')
  // pending, passed, and the look that agrees with it
  assert.equal(r.gh.calls().filter((c) => c.startsWith('pr checks')).length, 3)
  await stops(await namedWave('Core tests'), shown({ 'Core tests': 'fail' }), /Core tests \(failed/, '--wait', '60')
  await stops(await namedWave('Core tests'), shown({ other: 'pending' }), /Core tests \(no pass recorded/, '--wait', '1')
  await stops(await namedWave('Core tests'), shown({ 'Core tests': 'pending' }), /Core tests \(still running/, '--wait', '1')
})

test('merge --wait takes a pass recorded while it waits', async () => {
  const t = await namedWave('make check; Core tests')
  const gh = waiting([shown({ 'Core tests': 'pending' }), shown({ 'Core tests': 'pass' })].join('|'), { GH_STATE: 'OPEN,OPEN,MERGED', LCW_CHECKS_MINUTE_MS: '2000' })
  const p = cli(['merge', '1', '--wait', '60'], { ...t.o, env: gh.env })
  await until(() => gh.calls().some((c) => c.startsWith('pr checks')), 'the first look')
  t.edit((s) => Object.assign(s.sweep.waves[0], { checked: 'abc123', passed: ['make check'] }))
  const r = await p
  assert.equal(r.code, 0, r.out)
})

test('--passed records the charter\'s checks on the final checks\' commit, and new final checks drop them', async () => {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=merged', 'sweep.checks=GitHub; make check; lint')
  commit(t.wt, 'b.txt', 'fix\n')
  const wave = () => t.state().sweep.waves[0]
  const refused = async (said, ...a) => {
    const r = await t.cli('wave', 'step', ...a)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, said)
    assert.equal(wave().passed, undefined)
  }
  await t.cli('wave', 'step', 'final checks')
  await refused(/"tests".*make check; lint/s, 'merging', '--passed', 'lint; tests')
  await refused(/"GitHub"/, 'merging', '--passed', 'GitHub')
  await refused(/--passed goes with lcw wave step merging/, 'final checks', '--passed', 'lint')
  assert.equal(wave().step, 'final checks')
  assert.equal((await t.cli('wave', 'step', 'merging', '--passed', ' LINT ')).code, 0)
  assert.equal((await t.cli('wave', 'step', 'merging', '--passed', 'make check')).code, 0)
  assert.deepEqual(wave().passed, ['lint', 'make check'])
  await t.cli('stage', 'Review')
  assert.equal(wave().passed, undefined, 'sent back')
  await t.cli('wave', 'step', 'final checks')
  await t.cli('wave', 'step', 'merging', '--passed', 'lint')
  await t.cli('wave', 'step', 'final checks')
  assert.equal(wave().passed, undefined, 'run again')
})

test('merging is recorded without a pass that has no commit or no name in the charter, or whose code has moved on, and says how to record it', async () => {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=merged', 'sweep.checks=lint')
  const merging = async (said) => {
    const r = await t.cli('wave', 'step', 'merging', '--passed', 'lint')
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, said)
    const w = t.state().sweep.waves[0]
    assert.equal(w.step, 'merging')
    return w.passed
  }
  // final checks from before the wave held any work ran on none of it
  await t.cli('wave', 'step', 'final checks')
  commit(t.wt, 'b.txt', 'fix\n')
  assert.equal(await merging(/"lint" was left out/), undefined)
  await t.cli('set', 'sweep.checks=')
  await t.cli('wave', 'step', 'final checks')
  assert.equal(await merging(/"lint" was left out.*lcw set sweep\.checks=".*lcw wave step merging --wave 1 --passed "lint"/s), undefined)
  await t.cli('set', 'sweep.checks=lint')
  await t.cli('wave', 'step', 'none')
  assert.equal(await merging(/"lint" was left out.*lcw wave step "final checks" --wave 1.*lcw wave step merging --wave 1 --passed "lint"/s), undefined)
  await t.cli('wave', 'step', 'final checks')
  await t.cli('wave', 'step', 'merging')
  commit(t.wt, 'c.txt', 'more\n')
  assert.equal(await merging(/"lint" was left out.*c\.txt changed since.*lcw wave step "final checks" --wave 1/s), undefined)
})

test('a wave that has shipped takes --passed too, with or without its final checks on record', async () => {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=merged', 'sweep.checks=make check; lint')
  commit(t.wt, 'b.txt', 'fix\n')
  await t.cli('wave', 'shipped', '--pr', '12')
  const step = (...a) => t.cli('wave', 'step', ...a, '--wave', '1')
  assert.match((await step('merging', '--passed', 'lint')).out, /lcw wave step "final checks"/)
  await step('final checks')
  assert.equal((await step('merging', '--passed', 'make check')).code, 0)
  assert.equal((await step('merging', '--passed', 'lint')).code, 0)
  assert.deepEqual(t.state().sweep.waves[0].passed, ['make check', 'lint'])
  const r = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_CHECKS: '[]', GH_HEAD: git(t.wt, 'rev-parse', 'HEAD') }).env })
  assert.equal(r.code, 0, r.out)
})

test('an empty value takes the named checks away, and then nothing recorded stops a wave with no final checks', async () => {
  const t = await uncheckedWave()
  await t.cli('set', 'sweep.checks=lint')
  assert.equal((await t.cli('set', 'sweep.checks=')).code, 0)
  await stops(t, undefined, /no passed final checks.*lcw set sweep\.checks="/s)
})

test('a pull request of another branch than the wave\'s is not merged, and none of its checks are waited for', async () => {
  const t = await shippedWaves()
  // the stand-in prints GH_HEAD inside its answer, so this one adds the branch gh reports
  const gh = waiting(checks('pass'), { GH_STATE: 'OPEN', GH_HEAD: 'abc123","headRefName":"someone/else' })
  for (const more of [[], ['--wait', '5']]) {
    const r = await cli(['merge', '1', ...more], { ...t.o, env: gh.env })
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /someone\/else.*lcw\/tidy-wave-1.*lcw wave pr 1 <number>.*Nothing was merged\./s)
  }
  assert.ok(!gh.calls().some((c) => c.startsWith('pr checks')), gh.calls().join('\n'))
  assert.deepEqual(merges(gh), [])
  const own = fakeGh({ GH_HEAD: 'abc123","headRefName":"lcw/tidy-wave-1' })
  assert.equal((await cli(['merge', '1'], { ...t.o, env: own.env })).code, 0)
})

test('with one pull request at the end, a wave with no final checks is told nothing else tests it before then', async () => {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=end')
  commit(t.wt, 'b.txt', 'fix\n')
  const r = await t.cli('wave', 'step', 'merging')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /Nothing else tests this code until the pull request at the end of the sweep\./)
  assert.doesNotMatch(r.out, /go live/)
})


test('merge and wave pr take --wave for the wave\'s number, and two numbers that differ change nothing', async () => {
  const t = await shippedWaves()
  const gh = fakeGh()
  for (const a of [['merge', '1', '--wave', '2'], ['merge', '--wave', '2', '1'], ['wave', 'pr', '1', '57', '--wave', '2']]) {
    const r = await cli(a, { ...t.o, env: gh.env })
    assert.equal(r.code, 1, `${a.join(' ')}: ${r.out}`)
    assert.match(r.out, /Nothing was changed\./)
  }
  assert.deepEqual(gh.calls(), [])
  for (const a of [['wave', 'pr', '--wave', '2', '57'], ['wave', 'pr', '2', '58', '--wave', '2']]) {
    const r = await cli(a, { ...t.o, env: fakeGh({ GH_STATE: 'CLOSED' }).env })
    assert.equal(r.code, 0, `${a.join(' ')}: ${r.out}`)
  }
  assert.equal(t.state().sweep.waves[1].pr, 58)
  for (const [n, a] of [[1, ['merge', '--wave', '1']], [2, ['merge', '2', '--wave', '2']]]) {
    const r = await cli(a, { ...t.o, env: fakeGh().env })
    assert.equal(r.code, 0, `${a.join(' ')}: ${r.out}`)
    assert.equal(t.state().sweep.waves[n - 1].merged, true)
    assert.doesNotMatch(r.out, /ignored/)
  }
})

test('every plain way of saying every check is taken as GitHub, so a check that failed there stops the merge', async () => {
  for (const said of ['all', 'all checks', 'All GitHub checks', 'every check', 'GitHub checks', 'passing all checks']) {
    const t = await shippedWaves()
    const r = await t.cli('set', `sweep.checks=${said}`)
    assert.equal(t.state().sweep.checks, 'GitHub', said)
    assert.match(r.out, /taken as GitHub.*met where it has none: name the checks that have to run/, said)
  }
  const t = await namedWave('Core tests; all checks', ['Core tests', 'all checks'])
  assert.equal(t.state().sweep.checks, 'Core tests; GitHub')
  await stops(t, shown({ unit: 'fail' }), /GitHub \(failed: unit\)/)
})

test('set says which names are taken for one check each, and what GitHub means, so that words meant as every check are put right', async () => {
  const t = await shippedWaves()
  const set = async (names) => (await t.cli('set', `sweep.checks=${names}`)).out
  assert.match(await set('all checks must pass; GitHub; make check'), /one check each: "all checks must pass", "make check"\. GitHub means every check/)
  assert.equal(t.state().sweep.checks, 'all checks must pass; GitHub; make check', 'recorded as said')
  for (const names of ['GitHub', 'none', '']) assert.doesNotMatch(await set(names), /one check each/, names)
  assert.match(await set('github; make check'), /GitHub is met where the pull request has no checks: name the checks that have to run/)
  for (const names of ['make check', 'none', '']) assert.doesNotMatch(await set(names), /is met where/, names)
})

test('a wave shipped with no pull request on record is told the command that records one, which works', async () => {
  const t = await shippedWaves()
  t.edit((s) => { s.sweep.waves[0].pr = null })
  const unnamed = await cli(['merge', '1'], { ...t.o, env: fakeGh().env })
  assert.equal(unnamed.code, 1, unnamed.out)
  assert.match(unnamed.out, /lcw wave pr 1 <number>/)
  const open = await cli(['merge', '1', '--pr', '57'], { ...t.o, env: fakeGh({ GH_STATE: 'OPEN' }).env })
  assert.equal(open.code, 1, open.out)
  assert.match(open.out, /#57 is not merged yet.*lcw wave pr 1 57/)
  assert.equal((await t.cli('wave', 'pr', '1', '57')).code, 0)
  const r = await cli(['merge', '1'], { ...t.o, env: fakeGh().env })
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].merged, true)
})

test('with no checks ever named, a pass on what the head was before is no pass', async () => {
  const t = await shippingFix()
  await t.cli('set', 'sweep.prs=merged')
  commit(t.wt, 'b.txt', 'fix\n')
  await t.ship('--pr', '12')
  const gh = fakeGh({ GH_HEAD: commit(t.wt, 'b.js', 'pushed after the checks\n') })
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 1, r.out)
  assert.equal(t.state().sweep.waves[0].merged, false)
  assert.match(r.out, /b\.js changed since.*charter.*lcw set sweep\.checks=".*Nothing was merged\./s)
  assert.deepEqual(merges(gh), [])
})

test('merge leaves a wave the hook holds unmerged, and records one GitHub has merged', async () => {
  const t = await shippedWaves()
  t.edit((s) => { s.sweep.waves[0].requirements = [{ id: 'F1', name: 'a fix', status: 'todo' }] })
  const gh = fakeGh()
  const r = await cli(['merge', '1'], { ...t.o, env: gh.env })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /F1 todo[\s\S]*\nNext: /)
  assert.ok(!wrote(gh), gh.calls().join('\n'))
  const merged = await cli(['merge', '1'], { ...t.o, env: fakeGh({ GH_STATE: 'MERGED' }).env })
  assert.equal(merged.code, 0, merged.out)
  assert.equal(t.state().sweep.waves[0].merged, true)
})
