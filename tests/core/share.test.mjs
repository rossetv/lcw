import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { parsePs, owners, statTicks, envSession, noteText, trimmed, loadNote } from '../../scripts/lib/share.mjs'
import { sessionFile } from '../../lib/key.mjs'
import { fakeClaude, tmp } from './helpers.mjs'

const PS = [
  '  100     1  12.0 /usr/local/bin/claude --resume',
  '  101   100 250.0 node node_modules/.bin/vitest run',
  '  200     1   5.0 claude',
  '  201   200  50.0 /bin/zsh -c npm run build',
  '  300     1 180.0 /work/shop/.claude/worktrees/cart/server --port 1',
  '  301   300  90.0 /usr/bin/helper',
  '  400     1 100.0 /work/shop/.claude/worktrees/cart-2/server',
  '  500     1  70.0 /Applications/Browser.app/Contents/MacOS/Browser',
].join('\n')

test('a process counts to the session above it, else to the run folder it names, and its children with it', () => {
  const found = owners(parsePs(PS), { claudes: new Set([100, 200]), dirs: [{ dir: '/work/shop/.claude/worktrees/cart', pid: 200 }] })
  assert.deepEqual([...found].sort((a, b) => a[0] - b[0]), [[100, 100], [101, 100], [200, 200], [201, 200], [300, 200], [301, 200]])
})

test('a process placed by its environment or folder takes its children with it, and the tree comes first', () => {
  const found = owners(parsePs(PS), { claudes: new Set([100, 200]), marks: new Map([[300, 100], [101, 200]]) })
  assert.equal(found.get(301), 100)
  assert.equal(found.get(101), 100)
  assert.equal(found.has(500), false)
})

test('only the session id is read from an environment, and the last one, after the arguments', () => {
  assert.equal(envSession('tool CLAUDE_CODE_SESSION_ID=argument SECRET=x CLAUDE_CODE_SESSION_ID=abc-12 HOME=/h'), 'abc-12')
  assert.equal(envSession('tool OTHER_CLAUDE_CODE_SESSION_ID=abc'), null)
})

test('cpu time is read past a program name that holds spaces and brackets', () => {
  assert.equal(statTicks('7 (a (b) c) S 1 7 7 0 -1 4194304 10 0 0 0 250 50 3 4 20 0 1 0 99'), 300)
})

const names = new Map([[1, 'Payments'], [2, 'Export filters']])
const used = (...pairs) => new Map(pairs)
const note = (more) => noteText({ load: 31.2, cores: 14, me: 1, names, left: [], none: 2, ...more })

test('a session over its share is told what each uses and to start no testing agent', () => {
  const text = note({ used: used([1, 9], [2, 3], [3, 0.2]) })
  assert.match(text, /^machine busy: load 31 on 14 cores\. Cores in use: yours 9, Export filters 3, no session's 2\. A fair share between 2 sessions is about 7, and yours is over it: start no new agent/)
})

test('a session under its share hears nothing while another is over', () => {
  assert.equal(note({ me: 2, used: used([1, 9], [2, 3]) }), '')
})

test('when nobody is over a share, one session alone or several alike, the general note is given', () => {
  for (const u of [used([1, 13]), used([1, 6], [2, 6]), used()]) {
    assert.match(note({ used: u }), /no session is over a fair share.*until the load is under 14\.$/)
  }
})

test('a share is never under two cores, and idle sessions do not shrink it', () => {
  const ten = used(...Array.from({ length: 10 }, (_, i) => [i + 1, 1.9]))
  assert.match(note({ used: ten }), /no session is over/)
  assert.match(note({ used: used([1, 8], [2, 6], [3, 0.4], [4, 0]) }), /between 2 sessions is about 7, and yours is over/)
})

test('a quiet machine gives no note, and left-behind runs are named by pid', () => {
  assert.equal(note({ load: 21, used: used() }), '')
  assert.match(note({ used: used(), left: [41, 42] }), /Left behind.*pid 41, 42/)
})

test('the log keeps its newest whole lines once it is too long', () => {
  assert.equal(trimmed('aaaa\nbbbb\n', 100), null)
  assert.equal(trimmed('aaaa\nbbbb\ncccc\ndddd\n', 12), 'dddd\n')
})

test('a busy launch is noted and logged with each session by id; a quiet one is neither', (t) => {
  const home = tmp('share')
  const claude = fakeClaude()
  const { LCW_HOME, LCW_LOAD } = process.env
  t.after(() => {
    claude.kill()
    Object.assign(process.env, { LCW_HOME, LCW_LOAD })
    if (LCW_HOME === undefined) delete process.env.LCW_HOME
    if (LCW_LOAD === undefined) delete process.env.LCW_LOAD
  })
  Object.assign(process.env, { LCW_HOME: home, LCW_LOAD: '0' })
  fs.mkdirSync(`${home}/sessions`)
  fs.writeFileSync(sessionFile(home, 'mine'), JSON.stringify({ claudePid: claude.pid }))
  assert.equal(loadNote('mine', { launch: true }), '')
  assert.equal(fs.existsSync(`${home}/load.log`), false)
  process.env.LCW_LOAD = String(os.cpus().length * 10)
  assert.match(loadNote('mine', { launch: true }), /^machine busy: load/)
  loadNote('mine') // not a launch
  assert.match(fs.readFileSync(`${home}/load.log`, 'utf8'), /^\S+Z load=\d+ shown=1 mine=[\d.]+( \S+)*\n$/)
})
