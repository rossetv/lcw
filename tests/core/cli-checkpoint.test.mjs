import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { begin, cli, makeRepo, tmp } from './helpers.mjs'
import { compactChoice } from '../../lib/checkpoint.mjs'

/** A run whose session's status line last saw a context of this many tokens in a 1M window. */
async function at(tokens, { window = 1_000_000, age = 0 } = {}) {
  const t = await begin()
  fs.mkdirSync(`${t.home}/cache`, { recursive: true })
  fs.writeFileSync(`${t.home}/cache/context-s1.json`, JSON.stringify({ tokens, window, at: Date.now() - age }))
  const ledger = () => fs.readFileSync(`${t.dir}/ledger.md`, 'utf8')
  const file = () => (fs.existsSync(`${t.dir}/checkpoint`) ? fs.readFileSync(`${t.dir}/checkpoint`, 'utf8') : '')
  return { ...t, ledger, file }
}

test('under 200K a checkpoint records the step and compacts nothing, and the orchestrator carries on', async () => {
  const t = await at(150_000)
  const r = await t.cli('checkpoint', 'launch milestone 2')
  assert.equal(r.code, 0)
  assert.match(r.out, /150K/)
  assert.match(r.out, /nothing compacts/)
  assert.match(r.out, /carry on/i)
  assert.equal(t.file(), '')
  assert.match(t.ledger(), /checkpoint: launch milestone 2/)
  assert.match((await t.cli('status')).out, /next step: launch milestone 2/)
})

test('from 200K a checkpoint compacts nothing until the orchestrator chooses, and either choice is recorded', async () => {
  const t = await at(320_000)
  const r = await t.cli('checkpoint', 'start the review')
  assert.match(r.out, /320K/)
  assert.match(r.out, /checkpoint --compact/)
  assert.match(r.out, /checkpoint --keep/)
  assert.equal(t.file(), '')
  assert.equal((await t.cli('checkpoint', '--compact')).code, 0)
  assert.equal(t.file(), 'start the review', 'the step comes from the ledger')

  const k = await at(320_000)
  await k.cli('checkpoint', 'start the review')
  const kept = await k.cli('checkpoint', '--keep', 'the fix round needs these findings')
  assert.equal(kept.code, 0)
  assert.equal(k.file(), '')
  assert.match(k.ledger(), /context 320K kept: the fix round needs these findings/)
})

test('--keep takes the next step too and records it as the plain form does', async () => {
  const t = await at(320_000)
  const r = await t.cli('checkpoint', '--keep', 'the fix round needs these findings', 'start the review')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.file(), '')
  assert.match(t.ledger(), /context 320K kept: the fix round needs these findings/)
  assert.match((await t.cli('status')).out, /next step: start the review/)
  assert.equal((await t.cli('checkpoint', '--keep', 'why', '--compact')).code, 1, '--keep and --compact together are still refused')
})

test('--keep with an unquoted reason is refused and records nothing, so its words are not split into a reason and a step', async () => {
  const t = await at(320_000)
  const r = await t.cli('checkpoint', '--keep', 'the', 'fix', 'round', 'needs', 'these', 'findings')
  assert.equal(r.code, 1)
  assert.match(r.out, /--keep "<why>" "<next step>"/)
  assert.doesNotMatch(t.ledger(), /kept|checkpoint:/)
})

test('near the end of the window, or with no fresh reading, a checkpoint compacts and cannot be kept', async () => {
  for (const t of [await at(850_000), await at(150_000, { age: 11 * 60000 })]) {
    assert.match((await t.cli('checkpoint', 'go on')).out, /compaction.*end your turn/)
    assert.equal(t.file(), 'go on')
    const r = await t.cli('checkpoint', '--keep', 'still need it')
    assert.equal(r.code, 1)
    assert.match(r.out, /checkpoint --compact/)
  }
})

test('--compact with a step compacts at any size', async () => {
  const t = await at(90_000)
  await t.cli('checkpoint', '--compact', 'plan wave 2')
  assert.equal(t.file(), 'plan wave 2')
})

test('above 200K, stage, set and status remind the orchestrator of the size; below it they say nothing', async () => {
  const big = await at(260_000)
  assert.match((await big.cli('set', 'health=on track')).out, /context 260K.*compact/)
  const small = await at(120_000)
  assert.doesNotMatch((await small.cli('set', 'health=on track')).out, /context/)
})

test('a smaller window compacts at 80% of it, before 200K', async () => {
  assert.equal(compactChoice({ tokens: 170_000, window: 200_000 }), 'compact')
  assert.equal(compactChoice({ tokens: 150_000, window: 200_000 }), 'keep')
})

test('with no record, a checkpoint reads the size from the session\'s transcript', async () => {
  const config = tmp('claude')
  const t = await begin('demo', { env: { CLAUDE_CONFIG_DIR: config } })
  fs.mkdirSync(`${config}/projects/p`, { recursive: true })
  fs.writeFileSync(`${config}/projects/p/s1.jsonl`, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 2, cache_read_input_tokens: 119_998 } } }) + '\n')
  const r = await t.cli('checkpoint', 'launch\n  milestone 2')
  assert.match(r.out, /context 120K.*nothing compacts/)
  assert.match((await t.cli('status')).out, /next step: launch milestone 2$/m)
})

test('with no window known, the choice is put from 160K, before a 200K window fills', () => {
  assert.equal(compactChoice({ tokens: 159_000 }), 'keep')
  assert.equal(compactChoice({ tokens: 160_000 }), 'ask')
  assert.equal(compactChoice({ tokens: 170_000, window: 1_000_000 }), 'keep')
})

test('--keep refused for no context reading still records the step, so --compact finds it', async () => {
  const t = await begin()
  const r = await t.cli('checkpoint', '--keep', 'why', 'start the review')
  assert.equal(r.code, 1)
  assert.match(r.out, /checkpoint --compact/)
  assert.equal((await t.cli('checkpoint', '--compact')).code, 0)
  assert.equal(fs.readFileSync(`${t.dir}/checkpoint`, 'utf8'), 'start the review')
})

/** A session with no run, whose status line last saw a context of this many tokens (none: no reading). */
function alone(tokens) {
  const home = tmp('home')
  if (tokens) {
    fs.mkdirSync(`${home}/cache`, { recursive: true })
    fs.writeFileSync(`${home}/cache/context-s1.json`, JSON.stringify({ tokens, window: 1_000_000, at: Date.now() }))
  }
  const o = { home, cwd: makeRepo(), session: 's1' }
  const asked = () => (fs.existsSync(`${home}/compact/s1.json`) ? JSON.parse(fs.readFileSync(`${home}/compact/s1.json`, 'utf8')) : null)
  return { asked, cli: (...a) => cli(a, o) }
}

test('with no run, --compact records the step in the session\'s own file and says to end the turn and tell the person', async () => {
  const t = alone(320_000)
  const before = Date.now()
  const r = await t.cli('checkpoint', '--compact', 'write the migration')
  assert.equal(r.code, 0, r.out)
  assert.equal(t.asked().step, 'write the migration')
  assert.ok(t.asked().at >= before)
  assert.match(r.out, /320K.*end your turn now.*last message/s)
  assert.match(r.out, /message from the person.*stopping the turn.*cancels/)
  assert.doesNotMatch(r.out, /saves little/)
})

test('with no run, --compact without a step records an empty one', async () => {
  const t = alone()
  assert.equal((await t.cli('checkpoint', '--compact')).code, 0)
  assert.equal(t.asked().step, '')
})

test('under 100K a compaction with no run is said to save little, and still done', async () => {
  const t = alone(60_000)
  const r = await t.cli('checkpoint', '--compact')
  assert.equal(r.code, 0)
  assert.match(r.out, /saves little/)
  assert.ok(t.asked())
})

test('with no run, a plain checkpoint and --keep are refused with the form that works, and record nothing', async () => {
  const t = alone(320_000)
  for (const args of [['a step'], ['--keep', 'why'], ['--keep', 'why', '--compact'], []]) {
    const r = await t.cli('checkpoint', ...args)
    assert.equal(r.code, 1, args.join(' '))
    assert.match(r.out, /no run.*lcw checkpoint --compact \["<next step>"\]/s, args.join(' '))
  }
  assert.equal(t.asked(), null)
})
