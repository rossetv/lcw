import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { cli, begin, inReview, REVIEWER } from './helpers.mjs'

const listed = (out) => /^lcw commands: (.+)$/m.exec(out)[1].split(' ')

test('help lists the commands, each command\'s own help is the same in every form, and none of it changes anything', async () => {
  const t = await begin()
  const before = fs.readFileSync(`${t.dir}/state.json`, 'utf8')
  const help = await t.cli('help')
  assert.equal(help.code, 0)
  const commands = listed(help.out)
  assert.ok(commands.includes('start') && commands.includes('wave'))
  const full = (await t.cli('help', 'all')).out
  assert.ok(help.out.length < full.length / 8, 'the list is short')
  for (const c of commands) {
    const own = await t.cli('help', c)
    assert.equal(own.code, 0, c)
    assert.ok(own.out.startsWith(`lcw ${c}: `), own.out.slice(0, 60))
    assert.equal((await t.cli(c, '--help')).out, own.out, `${c} --help`)
    assert.equal((await t.cli(c, '-h')).out, own.out, `${c} -h`)
  }
  assert.equal(fs.readFileSync(`${t.dir}/state.json`, 'utf8'), before)
  const none = await t.cli('frobnicate')
  assert.ok(commands.every((c) => none.out.includes(c)), 'a refused command lists the ones there are')
})

test('every sentence of the full help is in the help of some command', async () => {
  const t = await begin()
  const full = (await t.cli('help', 'all')).out
  const each = []
  for (const c of listed(full)) each.push((await t.cli('help', c)).out)
  const sentences = full.split('\n').slice(1).flatMap((line) => line.split(/(?<=[.;]) /)).filter(Boolean)
  assert.ok(sentences.length > 100)
  assert.deepEqual(sentences.filter((s) => !each.some((text) => text.includes(s))), [])
})

test('--help never runs the command, not even where it stands as another option\'s value', async () => {
  const t = await begin()
  const before = fs.readFileSync(`${t.dir}/state.json`, 'utf8')
  for (const a of [['ask', 'why', '--waiting', '--help'], ['ledger', 'a note', '--wave', '-h'], ['task', 'add', 'T1', 'x', '--help']]) {
    const r = await t.cli(...a)
    assert.equal(r.code, 0, a.join(' '))
    assert.ok(r.out.startsWith(`lcw ${a[0]}: `), r.out)
  }
  assert.equal(fs.readFileSync(`${t.dir}/state.json`, 'utf8'), before)
})

test('a task or a requirement typed in another plain way is taken for what it means', async () => {
  const t = await begin()
  for (const id of ['T1', 'T2', 'T3']) await t.cli('task', 'add', id, 'x')
  await t.cli('task', 'T3', 'add', 'no second one')
  assert.equal((await t.cli('task', 'T4', 'add', 'Build', 'it')).code, 0)
  await t.cli('req', 'add', 'R1', 'rows')
  await t.cli('req', 'add', 'R2', 'columns')
  // before the run is in Review, where a drop needs the person's words
  assert.equal((await t.cli('req', 'R2', 'dropped')).code, 0)
  inReview(t.dir)
  const status = async (...a) => {
    const r = await t.cli(...a, ...(a[0] === 'req' ? ['--by', REVIEWER] : []))
    assert.equal(r.code, 0, `${a.join(' ')}: ${r.out}`)
    const s = t.state()
    return [...s.tasks, ...s.requirements].find((x) => a.join(' ').includes(x.id))?.status
  }
  assert.equal(await status('task', 'T1', 'doing'), 'running')
  assert.equal(await status('task', 'T1 done'), 'done')
  assert.equal(await status('task', 'done', 'T2'), 'done')
  assert.equal(await status('task', 'T3', 'park'), 'parked')
  assert.equal(await status('task', 'T3', 'drop'), 'dropped')
  assert.equal(await status('req', 'R1 fail'), 'failing')
  assert.equal(await status('req', 'passes', 'R1'), 'pass')
  assert.equal(await status('req', 'R1 failed'), 'failing')
  assert.deepEqual(t.state().requirements.map((r) => r.id), ['R1'])
  assert.equal(t.state().tasks.find((x) => x.id === 'T4').title, 'Build it')
})

test('a task or a requirement is shown when asked for by its id, bare or with list, and looking does not take the run over', async () => {
  const t = await begin()
  await t.cli('task', 'add', 'T1', 'Build it')
  await t.cli('task', 'add', 'T2', 'Test it')
  await t.cli('task', 'T2', 'done')
  assert.equal((await t.cli('task', 'T1')).out, 'T1 [todo] Build it\n')
  for (const a of [['task'], ['task', 'list']]) assert.equal((await t.cli(...a)).out, 'T1 [todo] Build it\nT2 [done] Test it\n', a.join(' '))
  assert.equal((await t.cli('req')).out, 'no requirements\n')
  assert.equal((await t.cli('task', 'T9')).code, 1)
  // from the run's worktree a session finds it, and one that wrote there would take it over
  const wt = (await t.cli('worktree')).out.trim().split('\n')[0]
  const looked = await cli(['task', 'T1'], { ...t.o, cwd: wt, session: 's2' })
  assert.equal(looked.code, 0, looked.out)
  assert.equal(t.state().driver, 's1')
})

test('a title with no add, which could mean two things, is answered with both ways to say it', async () => {
  const t = await begin()
  const r = await t.cli('task', 'T1', 'Build the thing')
  assert.equal(r.code, 1)
  assert.match(r.out, /lcw task <id> <.*lcw task add <id> "<title>"/)
  assert.deepEqual(t.state().tasks, [])
})

test('milestone typed as a command is set', async () => {
  const t = await begin()
  await t.cli('stage', 'Build')
  assert.equal((await t.cli('milestone', '2', 'of', '3')).code, 0)
  assert.equal(t.state().milestone, '2 of 3')
})

test('a command that records names the options and words it ignored, and says nothing when it used them all', async () => {
  const t = await begin()
  await t.cli('task', 'add', 'T1', 'x')
  await t.cli('req', 'add', 'R1', 'rows')
  await t.cli('ask', 'which?')
  inReview(t.dir)
  const ignored = async (...a) => {
    const r = await t.cli(...a)
    assert.equal(r.code, 0, `${a.join(' ')}: ${r.out}`)
    return /^ignored, with nothing done with it: (.*)$/m.exec(r.out)?.[1]
  }
  assert.equal(await ignored('req', 'R1', 'pass', 'and', 'a note', '--by', REVIEWER), '"and a note"')
  assert.equal(await ignored('task', 'T1', 'done', '--model', 'opus', '--effort', 'high'), '--model, --effort')
  assert.equal(await ignored('set', 'health=ok', '--wave', '9'), '--wave')
  assert.equal(await ignored('stage', 'Spec', 'Build'), '"Build"')
  assert.equal(await ignored('answer', '1', 'the first', '--wave', '2'), '--wave')
  assert.equal(await ignored('resume', 'please'), '"please"')
  assert.equal(await ignored('task', 'add', 'T2', 'many', 'words', 'of', 'a', 'title', '--model', 'opus'), undefined)
  assert.equal(await ignored('ledger', 'a', 'line', 'of', 'words'), undefined)
  assert.equal(await ignored('checkpoint', 'write', 'the', 'plan'), undefined)
  assert.equal(await ignored('ask', 'two?', '--waiting', '1'), undefined)
  assert.equal(await ignored('set', 'health=ok', 'spec.requirements=2'), undefined)
  assert.equal(await ignored('tidy', '--check'), undefined)
})
