import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import os from 'node:os'
import { parsePs, owners, statTicks, envSession, noteText, trimmed, loadNote, coresBetween, psEnvironments, lsofFolders, marksOf, processes, folders } from '../../scripts/lib/share.mjs'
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

const claudes = new Set([100, 200])
const dirs = [{ dir: '/work/shop', pid: 200 }, { dir: '/work/shop/.claude/worktrees/cart', pid: 100 }]
const claudeOf = (id) => ({ 'aa-1': 100, 'closed-9': 999 })[id]
const marked = (environments, folders) => [...marksOf([300, 400, 500, 600], { environments: () => environments, folders, claudeOf, claudes, dirs })].sort((a, b) => a[0] - b[0])

test('a heavy process goes to the session its environment names, else to the deepest run folder it works in', () => {
  const environments = psEnvironments([
    '  300 node server.js HOME=/h CLAUDE_CODE_SESSION_ID=aa-1 TOKEN=x',
    '  400 node other.js HOME=/h CLAUDE_CODE_SESSION_ID=closed-9',
    '  500 /usr/bin/browser',
  ].join('\n'))
  const lsof = lsofFolders('p400\nfcwd\nn/work/shop/.claude/worktrees/cart/web\np500\nfcwd\nn/work/shop-2\np600\nfcwd\nn/work/shop\n')
  let asked
  const found = marked(environments, (pids) => { asked = pids; return lsof })
  assert.deepEqual(found, [[300, 100], [400, 100], [600, 200]])
  assert.deepEqual(asked, [400, 500, 600]) // the folder is only read for those still unplaced
})

test('an environment read from /proc, its entries split by NUL, places a process too', () => {
  const environments = new Map([[300, envSession('HOME=/h\0CLAUDE_CODE_SESSION_ID=aa-1\0TOKEN=x\0')]])
  assert.deepEqual(marked(environments, () => new Map()), [[300, 100]])
})

test('two readings of /proc give each process the cores it used between them, and none to one that ended', () => {
  const stat = (name, utime, stime) => `7 (${name}) S 1 7 7 0 -1 4194304 10 0 0 0 ${utime} ${stime} 3 4 20 0 1 0 99`
  const before = new Map([[1, stat('Web (dev) 1', 100, 20)], [2, stat('node', 500, 0)], [3, stat('sh', 9, 9)]])
  const after = new Map([[1, stat('Web (dev) 1', 150, 30)], [2, ''], [3, stat('sh', 9, 9)]])
  assert.deepEqual([...coresBetween(before, after, 0.3)], [[1, 2], [2, 0], [3, 0]])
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

test('a folder with an accent is read as it is written, from command lines and working folders', { skip: process.platform === 'win32' }, async (t) => {
  const dir = `${fs.realpathSync(tmp('share'))}/café`
  fs.mkdirSync(dir)
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', `${dir}/x`], { cwd: dir, stdio: 'ignore' })
  t.after(() => child.kill())
  await once(child, 'spawn')
  assert.ok(processes().find((p) => p.pid === child.pid)?.command.includes(dir))
  assert.equal(folders([child.pid]).get(child.pid), dir)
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
