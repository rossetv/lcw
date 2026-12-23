import test from 'node:test'
import assert from 'node:assert/strict'
import { begin } from './helpers.mjs'

test('a cloud job is recorded, listed and closed, and a finished run keeps none', async () => {
  const t = await begin()
  assert.match((await t.cli('cloud')).out, /no cloud job is open/)
  assert.equal((await t.cli('cloud', 'cse_1', 'Hunt the sign-in pages', '--model', 'sonnet')).code, 0)
  assert.match((await t.cli('status')).out, /cloud jobs[^\n]*\n {2}cse_1 Hunt the sign-in pages, since /)
  assert.deepEqual([t.state().cloud[0].what, t.state().cloud[0].model, t.state().cloud[0].wave], ['Hunt the sign-in pages', 'sonnet', null])
  for (const swapped of [['done', 'cse_1'], ['Hunt the pages', 'cse_1']]) assert.notEqual((await t.cli('cloud', ...swapped)).code, 0)
  assert.equal(t.state().cloud.length, 1)
  const twice = await t.cli('cloud', 'cse_1', 'Again')
  assert.notEqual(twice.code, 0)
  assert.match(twice.out + twice.err, /on the card already/)
  assert.notEqual((await t.cli('cloud', 'cse_2', 'done')).code, 0)
  assert.equal((await t.cli('cloud', 'cse_1', 'done')).code, 0)
  assert.deepEqual(t.state().cloud, [])
  await t.cli('cloud', 'cse_3', 'A long random test')
  await t.cli('finish')
  assert.equal(t.state().cloud, undefined)
})
