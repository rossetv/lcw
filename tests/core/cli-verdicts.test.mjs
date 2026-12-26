import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, git, begin, cli, REVIEWER } from './helpers.mjs'
import { shipping, commit } from './sweep-kit.mjs'
import { SENTENCE } from '../../scripts/lib/bypass.mjs'

const OK = `false positive: this run builds nothing here. ${SENTENCE}`
const WORKER = 'a22worker'

/** A Claude Code config folder where session s1 had a reviewer and a worker, and the person typed `typed`. */
function records(...typed) {
  const config = tmp('claude')
  const agents = `${config}/projects/p/s1/subagents`
  fs.mkdirSync(agents, { recursive: true })
  for (const [id, agentType] of [[REVIEWER, 'lcw:requirements-reviewer'], [WORKER, 'lcw:worker']]) fs.writeFileSync(`${agents}/agent-${id}.meta.json`, JSON.stringify({ agentType }))
  const say = (text, at) => fs.appendFileSync(`${config}/projects/p/s1.jsonl`, `${JSON.stringify({ type: 'user', timestamp: at, origin: { kind: 'human' }, message: { content: text } })}\n`)
  for (const [text, at] of typed) say(text, at)
  return { config, say }
}

/** A Build with requirements R1 and R2, taken up to `stage`. */
async function build(stage, config = records().config) {
  const t = await begin('demo', { env: { CLAUDE_CONFIG_DIR: config } })
  for (const id of ['R1', 'R2']) await t.cli('req', 'add', id, `thing ${id}`)
  for (const s of ['Spec', 'Plan', 'Build', 'Review', 'Ship']) {
    if (s === 'Ship' && stage === 'Ship') for (const id of ['R1', 'R2']) await t.cli('req', id, 'pass', '--by', REVIEWER)
    if (stage === 'Brainstorm') break
    assert.equal((await t.cli('stage', s)).code, 0)
    if (s === stage) break
  }
  const wt = (await t.cli('worktree')).out.trim()
  // another session finds the run from its worktree, and takes it over by changing something there
  t.other = async (...a) => { const r = await cli(a, { ...t.o, cwd: wt, session: 's2' }); assert.equal(r.code, 0, r.out) }
  t.req = (id) => t.state().requirements.find((r) => r.id === id)
  t.ledger = () => fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  t.ok = async (...a) => { const r = await t.cli(...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r.out }
  t.refused = async (said, ...a) => {
    const before = fs.readFileSync(`${t.dir}/state.json`, 'utf8')
    const r = await t.cli(...a)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, said)
    assert.match(r.out, /\nNext: /)
    assert.equal(fs.readFileSync(`${t.dir}/state.json`, 'utf8'), before)
    return r.out
  }
  return t
}

test('a verdict is refused before Review, with no reviewer and with a worker\'s id, and a reviewer\'s is recorded with its name', async () => {
  const t = await build('Build')
  await t.refused(/given from Review on, and the build is in Build/, 'req', 'R1', 'pass', '--by', REVIEWER)
  await t.ok('stage', 'Review')
  await t.refused(/no reviewer is named/, 'req', 'R1', 'pass')
  await t.refused(/is lcw:worker, not a reviewer/, 'req', 'R1', 'failing', '--by', WORKER)
  await t.refused(/no agent nobody is on record/, 'req', 'R1', 'pass', '--by', 'nobody')
  await t.ok('req', 'R1', 'pass', '--by', REVIEWER)
  await t.ok('req', 'R1', 'todo')
  assert.match(t.ledger(), new RegExp(`req R1: pass by ${REVIEWER}\\n`))
})

test('a verdict past a refusal marks the requirement through a clean entry into Ship, until it is recorded again', async () => {
  const t = await build('Build')
  const out = await t.ok('req', 'R1', 'pass', '--bypass', OK)
  assert.match(out, /Tell the person of this bypass now/)
  assert.match(t.ledger(), /BYPASS, not standard LCW, in Build: lcw req R1 pass; .*went past: LCW: refused to record R1 as pass: a verdict is given from Review on.*no reviewer is named/)
  await t.ok('stage', 'Review')
  await t.ok('req', 'R2', 'pass', '--by', REVIEWER)
  await t.ok('stage', 'Ship')
  assert.deepEqual(t.req('R1').forced, ['verdict'])
  await t.ok('req', 'R1', 'pass', '--by', REVIEWER)
  assert.equal(t.req('R1').forced, undefined)
})

test('after Review began a requirement is dropped or reworded only on words the person typed since', async () => {
  const r = records(['Go and build it all', '2026-01-02T10:00:00.000Z'])
  const t = await build('Review', r.config)
  await t.refused(/--words quotes none of them/, 'req', 'R1', 'drop')
  await t.refused(/holds "Go and build it all"/, 'req', 'R1', 'drop', '--words', 'Go and build it all')
  await t.refused(/only on the person's own words/, 'req', 'R1', 'rename', 'less than asked')
  r.say('take out the first thing please', new Date(Date.now() + 1000).toISOString())
  const out = await t.ok('req', 'R1', 'drop', '--words', 'take out the first thing')
  assert.match(out, /on the person's words, \S+Z: "take out the first thing please"/)
  await t.ok('req', 'R2', 'rename', 'the second, smaller', '--words', 'take out the first thing')
  assert.match(t.ledger(), /req R1 dropped: thing R1; on the person's words, \S+: "take out the first thing please"/)
  assert.deepEqual([t.state().requirements.map((x) => x.id), t.state().forcedDrops, t.req('R2').forced], [['R2'], undefined, undefined])
})

test('a drop and a rename past a refusal stay marked until each is made again on the person\'s words, or the requirement is added back', async () => {
  const r = records()
  const t = await build('Review', r.config)
  await t.ok('req', 'R1', 'drop', '--bypass', OK)
  await t.ok('req', 'R2', 'rename', 'smaller', '--bypass', OK)
  assert.deepEqual(t.state().forcedDrops, [{ id: 'R1', name: 'thing R1' }])
  assert.deepEqual(t.req('R2').forced, ['name'])
  await t.ok('stage', 'Ship', '--bypass', OK)
  await t.ok('stage', 'Review')
  await t.refused(/only on the person's own words/, 'req', 'R1', 'drop')
  r.say('yes drop the first one', new Date(Date.now() + 1000).toISOString())
  await t.ok('req', 'R1', 'drop', '--words', 'drop the first one')
  await t.ok('req', 'R2', 'rename', 'smaller', '--words', 'drop the first one')
  assert.deepEqual([t.state().forcedDrops, t.req('R2').forced], [[], undefined])
  await t.ok('req', 'R2', 'drop', '--bypass', OK)
  await t.ok('req', 'add', 'R2', 'back again')
  assert.deepEqual(t.state().forcedDrops, [])
})

test('a requirement added since the review began is dropped freely until it has had a verdict', async () => {
  const t = await build('Review')
  await t.ok('req', 'add', 'R3', 'added by mistake')
  await t.ok('req', 'R3', 'drop')
  await t.ok('req', 'add', 'R3', 'judged since')
  await t.ok('req', 'R3', 'failing', '--by', REVIEWER)
  await t.ok('req', 'R3', 'todo')
  await t.refused(/only on the person's own words/, 'req', 'R3', 'drop')
  // one that brings back a drop past a refusal is no way to make that drop without the person's words
  await t.ok('req', 'R1', 'drop', '--bypass', OK)
  await t.ok('req', 'add', 'R1', 'back again')
  await t.refused(/only on the person's own words/, 'req', 'R1', 'drop')
})

test('a Build from before the review\'s start was recorded, sent back from Ship, keeps what was said and reviewed then', async () => {
  const t = await build('Ship', records(['take out the first thing', '2026-01-02T10:00:00.000Z']).config)
  const s = t.state()
  delete s.firstReviewAt
  fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify(s))
  await t.ok('stage', 'Review')
  await t.ok('req', 'R1', 'drop', '--words', 'take out the first thing')
})

test('before its first Review a Build drops and rewords freely', async () => {
  const t = await build('Build')
  await t.ok('req', 'R1', 'rename', 'other words')
  await t.ok('req', 'R2', 'drop')
  assert.equal(t.state().forcedDrops, undefined)
})

test('lcw pictures is refused in a Build before Ship, and pushed past a bypass or in Ship', async () => {
  const bare = tmp('bare')
  git(bare, 'init', '-q', '--bare')
  const pictures = `${tmp('pictures')}/what.svg`
  fs.writeFileSync(pictures, '<svg xmlns="http://www.w3.org/2000/svg"/>')
  const remote = (t) => {
    git(t.repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')
    git(t.repo, 'remote', 'set-url', '--push', 'origin', bare)
  }
  const pushed = () => git(bare, 'for-each-ref', '--format=%(objectname)', 'refs/lcw/pictures').split('\n').filter(Boolean).length

  const t = await build('Build')
  remote(t)
  await t.refused(/nothing of a run is pushed before its Review has passed/, 'pictures', pictures)
  assert.equal(pushed(), 0)
  await t.ok('pictures', pictures, '--bypass', OK)
  assert.equal(pushed(), 1)
  assert.match(t.ledger(), /BYPASS, not standard LCW, in Build: lcw pictures /)
  assert.equal(t.state().bypasses, 1)

  const shipped = await build('Ship')
  remote(shipped)
  await shipped.ok('pictures', pictures)
  assert.doesNotMatch(shipped.ledger(), /BYPASS/)
})

test('a wave\'s pictures wait for its merging step, and its shipped fix with a mark takes a verdict again', async () => {
  const t = await shipping(1)
  const bare = tmp('bare')
  git(bare, 'init', '-q', '--bare')
  git(t.repo, 'remote', 'set-url', 'origin', 'https://github.com/acme/widgets.git')
  git(t.repo, 'remote', 'set-url', '--push', 'origin', bare)
  const picture = `${tmp('pictures')}/what.svg`
  fs.writeFileSync(picture, '<svg xmlns="http://www.w3.org/2000/svg"/>')
  const r = await t.cli('pictures', picture)
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /wave 1's branch is not pushed before .* merging step/)

  commit(t.wt, 'b.txt', 'fix\n')
  await t.cli('req', 'add', 'F1', 'a fix')
  await t.cli('req', 'F1', 'pass', '--bypass', OK)
  await t.ship()
  const wave = () => t.state().sweep.waves[0]
  assert.deepEqual(wave().requirements[0].forced, ['verdict'])
  assert.equal((await t.cli('req', 'F1', 'drop', '--wave', '1')).code, 1)
  const again = await t.cli('req', 'F1', 'pass', '--wave', '1', '--by', REVIEWER)
  assert.equal(again.code, 0, again.out)
  assert.equal(wave().requirements[0].forced, undefined)
})

test('a run from before drivers were kept takes a reviewer it cannot find, says so, and records no drivers on a take-over', async () => {
  const t = await build('Review', tmp('claude'))
  t.edit = (fn) => {
    const s = t.state()
    fn(s)
    fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify(s))
  }
  assert.deepEqual(t.state().drivers, [])
  t.edit((s) => { delete s.drivers; delete s.firstReviewAt; delete s.begun })
  await t.ok('req', 'R1', 'pass', '--by', 'a99gone')
  assert.match(t.ledger(), /req R1: pass by a99gone, reviewer not checked/)
  await t.other('task', 'add', 'T1', 'x')
  assert.deepEqual([t.state().driver, t.state().drivers], ['s2', undefined])
})

test('a run keeps the sessions that drove it, and a reviewer of one of them still counts', async () => {
  const t = await build('Review')
  await t.other('req', 'R1', 'pass', '--by', REVIEWER)
  assert.deepEqual([t.state().driver, t.state().drivers], ['s2', ['s1']])
  assert.doesNotMatch(t.ledger(), /not checked/)
})

test('lcw set reaches none of what a refusal reads', async () => {
  const t = await build('Review')
  const before = fs.readFileSync(`${t.dir}/state.json`, 'utf8')
  for (const pair of ['forced=[]', 'forced.0=', 'forcedDrops=[]', 'firstReviewAt=null', 'begun=false', 'drivers=[]', 'repoRoot=/elsewhere', 'branch=main', 'stageSince=0', 'worktree=/elsewhere', 'bypasses=0']) {
    const r = await t.cli('set', pair)
    assert.equal(r.code, 1, `${pair}\n${r.out}`)
  }
  assert.equal(fs.readFileSync(`${t.dir}/state.json`, 'utf8'), before)
})

test('a requirement reworded after its verdict is todo again, and holds the run until judged', async () => {
  const r = records()
  const t = await build('Ship', r.config)
  r.say('make it a blue thing', new Date(Date.now() + 1000).toISOString())
  await t.ok('req', 'R1', 'rename', 'thing R1')
  assert.equal(t.req('R1').status, 'pass')
  const out = await t.ok('req', 'R1', 'rename', 'a blue thing', '--words', 'make it a blue thing')
  assert.equal(t.req('R1').status, 'todo')
  assert.match(out, /R1 is todo again.*judges it as reworded.*\nNext: .*`lcw req R1 pass\|failing --by/s)
  assert.match(t.ledger(), /req R1 renamed: a blue thing;.*todo again/)
  await t.refused(/R1 todo/, 'finish')

  await t.ok('stage', 'Build')
  assert.match(await t.ok('req', 'R2', 'rename', 'a red thing', '--words', 'make it a blue thing'), /Next: .*`lcw stage Review`/)
  assert.equal(t.req('R2').status, 'todo')
})

test('before its first Review a rename leaves a status as it stands', async () => {
  const t = await build('Build')
  const s = t.state()
  s.requirements[0].status = 'pass'
  fs.writeFileSync(`${t.dir}/state.json`, JSON.stringify(s))
  await t.ok('req', 'R1', 'rename', 'other words')
  assert.equal(t.req('R1').status, 'pass')
})

test('with no requirement on record, a refusal in Review says to add each one before its verdict', async () => {
  const t = await begin()
  for (const s of ['Spec', 'Plan', 'Build', 'Review']) await t.cli('stage', s)
  const r = await t.cli('stage', 'Ship')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /\nNext: add each requirement of the spec, `lcw req add <id> "<name>"`.*`lcw req <id> pass --by/)
})

test('a wave\'s marks are past lcw set, and its fix reworded after a verdict waits for a new one', async () => {
  const t = await shipping(1)
  for (const pair of ['forced=[]', 'sweep.waves.0.forced=[]']) {
    const r = await t.cli('set', pair, '--wave', '1')
    assert.equal(r.code, 1, `${pair}\n${r.out}`)
  }
  await t.cli('req', 'add', 'F1', 'a fix')
  await t.cli('req', 'F1', 'pass', '--by', REVIEWER)
  const r = await t.cli('req', 'F1', 'rename', 'another fix')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.state().sweep.waves[0].requirements[0].status, 'todo')
  assert.match(r.out, /Next: .*`lcw req F1 pass\|partial\|failing --by <its reviewer's agent id> --wave 1`/)
  assert.equal((await t.cli('wave', 'step', 'merging')).code, 1)
})
