import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp } from './helpers.mjs'
import { namesUnder } from '../../scripts/lib/store.mjs'

test('the files of subfolders and of linked folders are found where Node ignores the recursive option', (t) => {
  const dir = tmp('walk')
  const elsewhere = tmp('walk-linked')
  fs.mkdirSync(`${dir}/b/c`, { recursive: true })
  for (const file of [`${dir}/z`, `${dir}/b/1`, `${dir}/b/c/2`, `${elsewhere}/3`]) fs.writeFileSync(file, '')
  fs.symlinkSync(elsewhere, `${dir}/ln`)
  fs.symlinkSync(`${dir}/nowhere`, `${dir}/broken`)

  // Node 18.0 to 18.16 take the option and list one folder only
  const readdir = fs.readdirSync
  t.mock.method(fs, 'readdirSync', (at, { recursive, ...options } = {}) => readdir(at, options))

  assert.deepEqual(namesUnder(dir), ['b', 'broken', 'ln', 'z', 'b/1', 'b/c', 'ln/3', 'b/c/2'])
  assert.throws(() => namesUnder(`${dir}/missing`), { code: 'ENOENT' })
})
