import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { CLI, makeRepo, run as program, tmp } from './helpers.mjs'

process.env.LCW_HOME = tmp('home')
const { tidyPlan, tidyRun } = await import('../../scripts/lib/tidy.mjs')
const { repoKey } = await import('../../lib/key.mjs')

const BIG = 'x'.repeat(70 * 1024)
const write = (file, text) => { fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true }); fs.writeFileSync(file, text) }
let repos = 0
/** A repository of runs, { id: { status, records: {name: text}, files: [artifact paths] } }: its key and a way to see what is left. */
function repo(runs, key = `r${repos++}`) {
  const base = `${process.env.LCW_HOME}/repos/${key}/runs`
  for (const [id, { status = 'finished', records = {}, files = [] }] of Object.entries(runs)) {
    write(`${base}/${id}/state.json`, JSON.stringify({ id, status }))
    for (const [name, text] of Object.entries(records)) write(`${base}/${id}/${name}`, text)
    for (const file of files) write(`${base}/${id}/artifacts/${file}`, BIG)
  }
  const goes = (id = 'one') => (tidyPlan(key).find((r) => r.id === id)?.files ?? []).map(([file]) => file).sort()
  return { key, base, goes, tidy: () => tidyPlan(key).forEach(tidyRun) }
}

test('a large file no record names goes; what a record names stays, by name, by path or by wildcard', () => {
  const { goes } = repo({ one: {
    records: {
      'charter.md': 'The seeds are `artifacts/seed-10-*.png`, and the look they chose is artifacts/look-b.',
      'findings.md': 'F3: cut off on a phone (artifacts/hunt-2/a.png).',
      'ledger.md': '- 2026-12-01T10:00:00Z the approved export screen is home-dark.png',
    },
    files: ['seed-10-1.png', 'seed-10-2.png', 'seed-11-1.png', 'look-b/shots/1.png', 'look-a/shots/1.png', 'hunt-2/a.png', 'hunt-2/b.png', 'phone/home-dark.png'],
  } })
  assert.deepEqual(goes(), ['hunt-2/b.png', 'look-a/shots/1.png', 'seed-11-1.png'])
})

test('a file another run\'s record names stays', () => {
  const { goes } = repo({ one: { files: ['old/before.png', 'old/after.png'] }, two: { status: 'running', records: { 'charter.md': 'Start from /home/me/.lcw/repos/r/runs/one/artifacts/old/before.png' } } })
  assert.deepEqual(goes(), ['old/after.png'])
})

test('a prototype that is named keeps the files its page shows', () => {
  const { goes } = repo({ one: { records: { 'brainstorm.md': 'They approved artifacts/proto/index.html' }, files: ['proto/index.html', 'proto/img/hero.png', 'other/hero-2.png'] } })
  assert.deepEqual(goes(), ['other/hero-2.png'])
})

test('a plan or a ledger that says where captures go keeps none of them, nor does a wildcard that names nothing in particular', () => {
  const { goes } = repo({ one: { records: { 'plan.md': 'Save captures in artifacts/shots/ as *.png', 'ledger.md': 'see artifacts/shots …' }, files: ['shots/1.png'] } })
  assert.deepEqual(goes(), ['shots/1.png'])
})

test('a run at work, a written report and small files are never touched', () => {
  const { goes, base } = repo({ one: { files: ['report.md', 'a.png'] }, two: { status: 'running', files: ['a.png'] }, three: { status: 'paused', files: ['a.png'] } })
  write(`${base}/one/artifacts/small.png`, 'x')
  assert.deepEqual([goes(), goes('two'), goes('three')], [['a.png'], [], []])
})

test('nothing outside the run is reached through a link', () => {
  const outside = tmp('outside')
  write(`${outside}/deep/keep.png`, BIG)
  const { base, tidy, goes } = repo({ one: { files: ['a/b/gone.png'] }, two: { files: [] } })
  fs.symlinkSync(outside, `${base}/one/artifacts/link`)
  fs.symlinkSync(outside, `${base}/two/artifacts`)
  assert.deepEqual([goes(), goes('two')], [['a/b/gone.png'], []])
  const [run] = tidyPlan(base.split('/').at(-2))
  // the folder becomes a link after the plan was made
  fs.rmSync(`${base}/one/artifacts/a`, { recursive: true })
  fs.symlinkSync(outside, `${base}/one/artifacts/a`)
  write(`${outside}/b/gone.png`, BIG)
  assert.equal(tidyRun(run).files, 0)
  tidy()
  assert.ok(fs.existsSync(`${outside}/deep/keep.png`) && fs.existsSync(`${outside}/b/gone.png`))
})

test('--check says what would go and removes nothing; without it the files go and the run\'s records say so', () => {
  const cwd = makeRepo()
  const { base } = repo({ one: { records: { 'ledger.md': '' }, files: ['shots/1.png', 'shots/2.png'] } }, repoKey(cwd))
  const lcw = (...args) => program(CLI, ['tidy', ...args], { home: process.env.LCW_HOME, cwd }).out
  const file = `${base}/one/artifacts/shots/1.png`
  assert.match(lcw('--check'), /would go from 1 finished run\. Nothing was changed\.[\s\S]*shots: 2 files/)
  assert.ok(fs.existsSync(file))
  lcw()
  assert.ok(!fs.existsSync(file))
  assert.match(fs.readFileSync(`${base}/one/ledger.md`, 'utf8'), /tidied: 2 files/)
  assert.equal(fs.readFileSync(`${base}/one/tidied.txt`, 'utf8'), 'shots/1.png\nshots/2.png\n')
  assert.match(lcw(), /nothing to tidy/)
})
