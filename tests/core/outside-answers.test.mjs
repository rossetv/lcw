import test from 'node:test'
import assert from 'node:assert/strict'
import { tmp } from './helpers.mjs'
import { until, world } from './outside-kit.mjs'
import { answer, settle, show } from '../../scripts/lib/outside.mjs'

test('an answer in the person\'s words is looked up, and one they never said counts as the builder\'s own', async () => {
  const w = world()
  w.typed('please keep the long tails, they fly better')
  await w.reading('POINT: Drop the long tails.')
  const kept = answer({ ...w.who, id: 'p1', how: 'words', text: 'Keep the long tails' })
  assert.deepEqual([kept.second, kept.point.answer.how, kept.point.answer.found.text], [false, 'words', 'please keep the long tails, they fly better'])
  w.says('The reader is right.')
  const not = answer({ ...w.who, id: 'P1', how: 'words', text: 'tails are sacred to me' })
  assert.deepEqual([not.second, not.point.answer.how, not.point.answer.text], [true, 'own', 'tails are sacred to me'])
  assert.match(not.note, /did not find[\s\S]*outside answer P1 words/)
  await until(() => w.record().ready.length)
})

test('a fact counts with what shows it, and without that as the builder\'s own', async () => {
  const w = world()
  await w.reading('POINT: Drop the long tails.')
  const fact = answer({ ...w.who, id: 'P1', how: 'fact', text: 'short tails fall', shown: 'wind.log' })
  assert.deepEqual([fact.second, fact.point.answer.how, fact.point.answer.shown], [false, 'fact', 'wind.log'])
  const bare = answer({ ...w.who, id: 'P1', how: 'fact', text: 'short tails fall' })
  assert.deepEqual([bare.second, bare.point.answer.how], [true, 'own'])
  assert.match(bare.note, /--shown/)
  await until(() => w.record().ready.length)
})

test('a point turned down for an own reason goes to a second reader, with the first reading and that reason whole', async () => {
  const w = world()
  await w.reading('The tails are your rule.\n\nPOINT: Drop the long tails.')
  w.says('The builder is wrong.')
  const reason = `we settled on tails: ${'a long reason. '.repeat(60)}the end`
  assert.equal(answer({ ...w.who, id: 'P1', how: 'own', text: reason }).second, true)
  await until(() => w.record().ready.length)
  const { checks, ready, points } = w.record()
  assert.deepEqual([checks[1].kind, checks[1].point, ready, points.length], ['judge', 'P1', [2], 1])
  assert.equal(show({ ...w.who, n: 2 }), 'The builder is wrong.')
  assert.ok(w.file(2).includes('The tails are your rule.') && w.file(2).includes(reason))
  assert.ok(w.ledger().some((l) => l.endsWith('the end')))
})

test('the next reader is given earlier points with the words or fact that answered them, never the builder\'s sentences', async () => {
  const w = world()
  w.typed('please keep the long tails, they fly better')
  await w.reading('POINT: Drop the tails.\nPOINT: Drop the glue.\nPOINT: Drop the paint.')
  answer({ ...w.who, id: 'P1', how: 'words', text: 'keep the long tails' })
  answer({ ...w.who, id: 'P2', how: 'acted', text: 'BUILDER SAYS glue is gone' })
  await w.reading('POINT: Drop the string.')
  w.says('No.')
  answer({ ...w.who, id: 'P3', how: 'own', text: 'BUILDER SAYS paint is needed' })
  await until(() => w.record().ready.length)
  answer({ ...w.who, id: 'P4', how: 'fact', text: 'string holds the kite', shown: 'knot.txt' })
  await w.reading('Fine.')
  const { n } = w.record().checks.at(-1)
  const earlier = w.file(n).slice(w.file(n).indexOf('- P1 ('))
  assert.match(earlier, /P1 .*Drop the tails\.\n.*they fly better/)
  assert.match(earlier, /P4 .*Drop the string\.\n.*string holds the kite.*knot\.txt/)
  assert.doesNotMatch(w.file(n), /BUILDER SAYS/)
})

test('a point made again says of which one, and one the person let carry on is not raised again', async () => {
  const w = world()
  await w.reading('POINT: Drop the glue.')
  await w.reading('POINT: The glue is still there.\nAGAIN: P1\nPOINT: Drop the paint.\nAGAIN: P77')
  assert.deepEqual(w.record().points.map((p) => [p.id, p.again]), [['P1', null], ['P2', 'P1'], ['P3', null]])
  settle({ ...w.who, id: 'P2', how: 'carry', pressed: true })
  await w.reading('POINT: Glue!\nAGAIN: P1\nPOINT: Drop the string.')
  assert.deepEqual(w.record().points.map((p) => p.text).slice(3), ['Drop the string.'])
  assert.match(w.file(3), /do not make them again: P2, P1/)
})

test('what the person decided is kept in their words and shown, and an unknown point changes nothing', async () => {
  const w = world()
  await w.reading('POINT: Drop the glue.')
  assert.match(show(w.who), /P1 .*Drop the glue\.\n +open[\s\S]*outside answer/)
  w.typed('glue only the red ones, please', { at: new Date().toISOString() })
  settle({ ...w.who, id: 'P1', how: 'words', text: 'glue only the red ones' })
  assert.match(show(w.who), /the person: answered: glue only the red ones/)
  const before = w.record()
  assert.equal(answer({ ...w.who, id: 'P9', how: 'acted', text: 'x' }).point, null)
  assert.equal(settle({ ...w.who, id: 'P9', how: 'stop' }).point, null)
  assert.deepEqual(w.record(), before)
  await w.reading('Fine.')
  assert.match(w.file(2), /glue only the red ones/)
})

test('a decision counts as the person\'s only by their press or their words, and else the point stays open', async () => {
  const w = world()
  w.typed('yes')
  await w.reading('POINT: Drop the glue.')
  const told = [['carry'], ['stop', 'stop the glue'], ['words', 'MADE UP: glue is lovely'], ['words', 'yes']]
  for (const [how, text] of told) {
    const { point, note } = settle({ ...w.who, id: 'P1', how, text })
    assert.equal(point.person, null, how)
    assert.match(note, /settle P1 words/)
  }
  assert.match(show(w.who), /\n +open/)
  await w.reading('POINT: Glue again.\nAGAIN: P1')
  assert.equal(w.record().points.length, 2)
  assert.doesNotMatch(w.file(2), /MADE UP|The person was shown/)
})

test('a short answer the person wrote after LCW\'s own opening is found, with its date', async () => {
  const w = world()
  await w.reading('POINT: Drop the glue.')
  const at = new Date().toISOString()
  w.typed('Your call on P1 of the outside check: keep it', { at })
  assert.deepEqual(settle({ ...w.who, id: 'P1', how: 'words', text: 'keep it' }).point.person, { how: 'words', text: 'keep it', at })
})

test('words the person wrote in the session that passes them on are found, whatever its folder', async () => {
  const w = world()
  await w.reading('POINT: Drop the glue.\nPOINT: Drop the paint.')
  w.typed('tell them the glue must stay on', { at: new Date().toISOString(), session: 'watcher', cwd: tmp('elsewhere') })
  const pass = () => [settle({ ...w.who, id: 'P1', how: 'words', text: 'the glue must stay' }).point.person?.how, answer({ ...w.who, id: 'P2', how: 'words', text: 'The glue ... stay on' }).point.answer.how]
  const before = process.env.CLAUDE_CODE_SESSION_ID
  process.env.CLAUDE_CODE_SESSION_ID = 'watcher'
  try { assert.deepEqual(pass(), ['words', 'words']) } finally { delete process.env.CLAUDE_CODE_SESSION_ID; if (before) process.env.CLAUDE_CODE_SESSION_ID = before }
})
