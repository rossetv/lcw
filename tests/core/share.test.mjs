import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import os from 'node:os'
import { parsePs, owners, statTicks, envSession, noteText, trimmed, loadNote, coresBetween, psEnvironments, lsofFolders, marksOf, processes, folders, procStamp, psStamps, processStamp, claudeStarts, currentRecord } from '../../scripts/lib/share.mjs'
import { sessionFile } from '../../lib/key.mjs'
import { claudeAlive } from '../../scripts/lib/awake.mjs'
import { fakeClaude, tmp } from './helpers.mjs'

const PS = [
  '  100     1  12.0 05:00 /usr/local/bin/claude --resume',
  '  101   100 250.0 05:00 node node_modules/.bin/vitest run',
  '  200     1   5.0 05:00 claude',
  '  201   200  50.0 05:00 /bin/zsh -c npm run build',
  '  300     1 180.0 05:00 /work/shop/.claude/worktrees/cart/server --port 1',
  '  301   300  90.0 05:00 /usr/bin/helper',
  '  400     1 100.0 05:00 /work/shop/.claude/worktrees/cart-2/server',
  '  500     1  70.0 05:00 /Applications/Browser.app/Contents/MacOS/Browser',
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

test('an app is no session\'s though it names a run folder, unless it is in the session\'s own tree', () => {
  const ps = [
    '  100     1  12.0 05:00 claude',
    '  101   100  90.0 05:00 /Applications/Browser.app/Contents/MacOS/Browser --headless',
    '  200     1  90.0 05:00 /Applications/Editor.app/Contents/MacOS/Editor /work/shop/.claude/worktrees/cart',
  ].join('\n')
  const found = owners(parsePs(ps), { claudes: new Set([100]), dirs: [{ dir: '/work/shop/.claude/worktrees/cart', pid: 100 }] })
  assert.equal(found.get(101), 100)
  assert.equal(found.has(200), false)
})

test('a program from the developer tools or run headless is not an app: it counts to the run folder it names', () => {
  const cart = '/work/shop/.claude/worktrees/cart'
  const ps = [
    `  200     1  90.0 05:00 /Applications/Xcode.app/Contents/Developer/Library/Frameworks/Python3.framework/Versions/3.9/Resources/Python.app/Contents/MacOS/Python ${cart}/run.py`,
    `  300     1  90.0 05:00 /Applications/Browser.app/Contents/MacOS/Browser --headless=new --user-data-dir=${cart}/tmp`,
    '  301   300  90.0 05:00 /Applications/Browser.app/Contents/Frameworks/Helper --type=renderer',
  ].join('\n')
  const found = owners(parsePs(ps), { claudes: new Set([100]), dirs: [{ dir: cart, pid: 100 }] })
  assert.deepEqual([...found.keys()].sort(), [200, 300, 301])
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

const used = (...pairs) => new Map(pairs)
const note = (more) => noteText({ load: 31.2, cores: 14, me: 1, left: [], busyLeft: [], partial: false, none: 2, ...more })

// advice the orchestrator weighs, never an order or a deadline
const advises = (text) => {
  assert.match(text, /recommended.*(hold|agents that test)|hold.*recommended/i)
  assert.match(text, /slow down and time out/)
  assert.match(text, /runaway process/)
  assert.doesNotMatch(text, /after an hour|start no |about ten minutes/i)
}

test('a session over its share is told what each uses and advised to hold its testing agents', () => {
  const text = note({ used: used([1, 9], [2, 3], [3, 0.2]) })
  assert.match(text, /^machine busy: load 31 on 14 cores\. Cores in use: yours 9, another session 3, no session's 2\. A fair share between 2 sessions is about 7, and yours is over it/)
  advises(text)
})

test('a session under its share hears nothing while another is over', () => {
  assert.equal(note({ me: 2, used: used([1, 9], [2, 3]) }), '')
})

test('when nobody is over a share, one session alone or several alike, the general note is given', () => {
  for (const u of [used([1, 13]), used([1, 6], [2, 6]), used()]) {
    assert.match(note({ used: u }), /no session is over a fair share/)
    advises(note({ used: u }))
  }
})

test('a session is over its share from one whole core above it, so no figure reads over that is not', () => {
  assert.match(note({ used: used([1, 7.6], [2, 6.4]) }), /no session is over/)
  assert.match(note({ used: used([1, 8], [2, 6]) }), /yours 8, another session 6.*about 7, and yours is over/)
})

test('a share is never under two cores, and idle sessions do not shrink it', () => {
  const ten = used(...Array.from({ length: 10 }, (_, i) => [i + 1, 1.9]))
  assert.match(note({ used: ten }), /no session is over/)
  assert.match(note({ used: used([1, 8], [2, 6], [3, 0.4], [4, 0]) }), /between 2 sessions is about 7, and yours is over/)
})

test('with part of the lookup missing the over-share note stands and the general one is withheld', () => {
  assert.match(note({ used: used([1, 9], [2, 3]), partial: true }), /yours is over/)
  assert.equal(note({ used: used([1, 6]), partial: true }), '')
})

test('a quiet machine gives no note, and left-behind runs are named by pid', () => {
  assert.equal(note({ load: 21, used: used() }), '')
  assert.match(note({ used: used(), left: [41, 42] }), /Left behind.*pid 41, 42/)
  assert.match(note({ used: used(), busyLeft: [43] }), /Possibly left running by you: pid 43\. End it only if you started it for this work and nothing else uses it\./)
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

test('how long a process has run is read with or without hours and days', () => {
  const rows = parsePs('1 0 0.0 00:07 a\n2 0 0.0 01:02:03 b\n3 0 0.0 2-00:00:05 c')
  assert.deepEqual(rows.map((p) => p.seconds), [7, 3723, 172805])
})

// pids above any real one, so nothing on this machine is read for them
const A = 5000100
const B = 5000200
const CORES = os.cpus().length
const row = (pid, ppid, cpu, command) => `${pid} ${ppid} ${cpu.toFixed(1)} 05:00 ${command}`
const TWO = [row(A, 1, 0, 'claude'), row(B, 1, 0, 'claude')]

// as they were before any test: one that makes two busy machines must not put the first one's back
const ENV = { LCW_HOME: process.env.LCW_HOME, LCW_LOAD: process.env.LCW_LOAD, PATH: process.env.PATH }

/** A busy machine whose ps and lsof are these shell scripts; returns a scratch LCW home with its sessions folder. */
function busyMachine(t, ps, lsof = 'exit 0') {
  const home = tmp('share')
  const bin = tmp('share-bin')
  for (const [name, script] of [['ps', ps], ['lsof', lsof]]) fs.writeFileSync(`${bin}/${name}`, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  t.after(() => {
    for (const [key, value] of Object.entries(ENV)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  Object.assign(process.env, { LCW_HOME: home, LCW_LOAD: String(CORES * 10), PATH: `${bin}:${ENV.PATH}` })
  fs.mkdirSync(`${home}/sessions`)
  return home
}

// the listing, and for the environments asked for with -E these lines: none, so nothing can be read
const listing = (rows, envs = []) => `case "$*" in *-E*) cat <<'END'\n${envs.join('\n')}\nEND\nexit 0;; esac\ncat <<'END'\n${rows.join('\n')}\nEND`

/** A process's -E line: its command, then an environment naming this session, when one is given. */
const environment = (line, id) => `${line.replace(/^(\d+) \S+ \S+ \S+ /, '$1 ')} HOME=/h${id ? ` CLAUDE_CODE_SESSION_ID=${id}` : ''}`

const record = (home, id, data) => fs.writeFileSync(sessionFile(home, id), JSON.stringify(data))

/** A session's record bound to an unfinished run of its own; returns the run's folder. */
function bound(home, id, claudePid) {
  const runDir = `${home}/run-${id}`
  fs.mkdirSync(runDir)
  fs.writeFileSync(`${runDir}/state.json`, JSON.stringify({ status: 'running', driver: id }))
  record(home, id, { claudePid, runDir })
  return runDir
}

const orphan = (pid, cpu, runDir) => row(pid, 1, cpu, `node ${runDir}/node_modules/.bin/vitest run`)

test('a listing of processes that failed, was cut off or is empty gives no note', { skip: process.platform === 'win32' }, (t) => {
  for (const ps of ['exit 1', `printf '%s\\n' '${TWO[0]}'; exit 1`, 'exit 0', 'echo garbled']) {
    record(busyMachine(t, ps), 'mine', { claudePid: A })
    assert.equal(loadNote('mine'), '', ps)
  }
})

// about 3 s: the time limit is what is under test
test('the commands share one time limit, past which there is no note', { skip: process.platform !== 'darwin' }, (t) => {
  const rows = [...TWO, row(5000900, 1, 300, 'server')]
  const home = busyMachine(t, `case "$*" in *-E*) exec sleep 2;; esac\nsleep 2\ncat <<'END'\n${rows.join('\n')}\nEND`)
  record(home, 'mine', { claudePid: A })
  assert.equal(loadNote('mine', { launch: true }), '')
  assert.match(fs.readFileSync(`${home}/load.log`, 'utf8'), / shown=[01] /)
})

test('a lookup that fails leaves an over-share note standing', { skip: process.platform !== 'darwin' }, (t) => {
  const rows = [row(A, 1, CORES * 100, 'claude'), row(B, 1, 100, 'claude'), row(5000900, 1, 300, 'server')]
  const home = busyMachine(t, `case "$*" in *-E*) kill -9 $$;; esac\ncat <<'END'\n${rows.join('\n')}\nEND`, 'kill -9 $$')
  record(home, 'mine', { claudePid: A })
  record(home, 'other', { claudePid: B })
  assert.match(loadNote('mine'), /yours is over/)
  const bin = process.env.PATH.split(':')[0]
  const alike = [row(A, 1, 100, 'claude'), row(B, 1, 100, 'claude'), rows[2]]
  fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\ncase "$*" in *-E*) kill -9 $$;; esac\ncat <<'END'\n${alike.join('\n')}\nEND\n`)
  assert.equal(loadNote('mine'), '') // nobody over, but a session may be: not said
})

test('a listing that failed or ran out of time still logs a launch, with why', { skip: process.platform === 'win32' }, (t) => {
  const home = busyMachine(t, 'exit 1')
  assert.equal(loadNote('mine', { launch: true }), '')
  assert.equal(loadNote('mine'), '')
  assert.match(fs.readFileSync(`${home}/load.log`, 'utf8'), /^\S+Z load=\d+ shown=0 listing=failed\n$/)
})

test('a small left-behind process is looked up too, and a busy one of this session\'s is named by pid', { skip: process.platform !== 'darwin' }, (t) => {
  const workers = Array.from({ length: 10 }, (_, i) => row(5000500 + i, 1, 30, 'worker'))
  const rows = [...TWO, ...workers, row(5000700, 1, 80, 'server'), row(5000701, 1, 4, 'idle')]
  const home = busyMachine(t, 'exit 1')
  const runA = bound(home, 'aa', A)
  record(home, 'bb', { claudePid: B })
  const bin = process.env.PATH.split(':')[0]
  fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\n${listing(rows, rows.map((r) => environment(r)))}\n`)
  const cwds = [...workers.map((w) => w.split(' ')[0]), '5000700', '5000701'].map((pid) => `p${pid}\nfcwd\nn${runA}`).join('\n')
  fs.writeFileSync(`${bin}/lsof`, `#!/bin/sh\ncat <<'END'\n${cwds}\nEND\n`)
  loadNote('aa', { launch: true })
  assert.match(fs.readFileSync(`${home}/load.log`, 'utf8'), / aa=3\.8 /)
  assert.match(loadNote('aa'), /Possibly left running by you: pid 5000700\./)
  assert.doesNotMatch(loadNote('aa'), /5000500|5000701/)
})

test('a Claude Code under a path with a space in Application Support is recognised', { skip: process.platform !== 'darwin' }, async (t) => {
  const dir = `${tmp('share')}/Library/Application Support/Claude/claude-code/1.0/claude.app/Contents/MacOS`
  fs.mkdirSync(dir, { recursive: true })
  fs.symlinkSync(process.execPath, `${dir}/claude`)
  const child = spawn(`${dir}/claude`, ['-e', 'console.log(); setInterval(() => {}, 1000)'], { stdio: ['ignore', 'pipe', 'ignore'] })
  t.after(() => child.kill())
  await once(child.stdout, 'data') // until then ps may show it as the process that is starting it
  assert.equal(claudeAlive(child.pid), true)
  const home = busyMachine(t, `case "$*" in *-E*) exit 0;; esac\ncat <<'END'\n${row(A, 1, 50, `${dir}/claude --resume`)}\nEND`)
  record(home, 'mine', { claudePid: A })
  loadNote('mine', { launch: true })
  assert.match(fs.readFileSync(`${home}/load.log`, 'utf8'), / mine=0\.5 /)
})

test('each session is told only of the runs its own ended agents left, and counts what runs in its run folder', { skip: process.platform === 'win32' }, (t) => {
  const home = busyMachine(t, 'exit 1')
  const runA = bound(home, 'aa', A)
  const runB = bound(home, 'bb', B)
  const rows = [...TWO, orphan(5000301, CORES * 100, runA), orphan(5000401, 200, runB)]
  const envs = [environment(rows[2], 'aa'), environment(rows[3], 'bb')]
  const bin = process.env.PATH.split(':')[0]
  fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\n${listing(rows, envs)}\n`)
  const a = loadNote('aa')
  // Linux reads environments from /proc, where these processes do not exist
  if (process.platform === 'darwin') assert.match(a, /pid 5000301\. /)
  assert.doesNotMatch(a, /5000401/)
  // Linux takes cpu from /proc, where these processes do not exist
  if (process.platform === 'darwin') {
    assert.ok(a.includes(`Cores in use: yours ${CORES}, another session 2, no session's 0.`), a)
    assert.equal(loadNote('bb'), '')
  }
})

test('a left-behind process is named only when its environment can be read and names no other session', { skip: process.platform !== 'darwin' }, (t) => {
  const home = busyMachine(t, 'exit 1')
  const runA = bound(home, 'aa', A)
  record(home, 'bb', { claudePid: B })
  const server = (pid) => row(pid, 1, 90, `server ${runA}/x`)
  const [theirs, ours, unmarked, unread] = [5000700, 5000701, 5000702, 5000703].map(server)
  const [theirRun, unreadRun, ourRun] = [5000301, 5000302, 5000303].map((pid) => orphan(pid, 100, runA))
  const rows = [...TWO, theirs, ours, unmarked, unread, theirRun, unreadRun, ourRun]
  const envs = [environment(theirs, 'bb'), environment(ours, 'aa'), environment(unmarked), unread.replace(/^(\d+) \S+ \S+ \S+ /, '$1 '), environment(theirRun, 'bb'), environment(ourRun, 'aa')]
  const bin = process.env.PATH.split(':')[0]
  fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\n${listing(rows, envs)}\n`)
  const note = loadNote('aa', { launch: true })
  assert.match(note, /Possibly left running by you: pid 5000701, 5000702\./)
  assert.match(note, /Left behind by an ended agent of yours: pid 5000303\./)
  assert.match(fs.readFileSync(`${home}/load.log`, 'utf8'), / aa=6\.6 /) // all still counted
})

// about 3 s: one case waits out the commands' time limit
test('a lookup of environments that fails or runs out of time names no left-behind test run', { skip: process.platform !== 'darwin' }, (t) => {
  for (const lookUp of ['exec sleep 5', 'exit 1']) {
    const home = busyMachine(t, 'exit 1')
    const run = orphan(5000301, 100, bound(home, 'aa', A)) // another session's, in this run's folder
    const bin = process.env.PATH.split(':')[0]
    fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\ncase "$*" in *-E*) ${lookUp};; esac\ncat <<'END'\n${TWO[0]}\n${run}\nEND\n`)
    const note = loadNote('aa', { launch: true })
    assert.match(note, /^machine busy/, lookUp)
    assert.doesNotMatch(note, /5000301/, lookUp)
    assert.match(fs.readFileSync(`${home}/load.log`, 'utf8'), / aa=1\.0 /, lookUp) // still counted
  }
})

/** The cores logged for a session and for no session, with a browser under launchd whose busy helper works in its run folder. */
function browser(t, flags) {
  const home = busyMachine(t, 'exit 1')
  const runA = bound(home, 'aa', A)
  const app = '/Applications/Browser.app/Contents'
  const rows = [...TWO, row(5000800, 1, 0, `${app}/MacOS/Browser${flags}`), row(5000801, 5000800, 92, `${app}/Frameworks/Helper --type=renderer`)]
  const bin = process.env.PATH.split(':')[0]
  fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\n${listing(rows)}\n`)
  fs.writeFileSync(`${bin}/lsof`, `#!/bin/sh\nprintf '%s\\n' p5000801 fcwd 'n${runA}'\n`)
  loadNote('aa', { launch: true })
  return fs.readFileSync(`${home}/load.log`, 'utf8').match(/ aa=.*/)[0]
}

test('the busy helper of a headless browser counts to the session whose run folder it works in', { skip: process.platform !== 'darwin' }, (t) => {
  assert.equal(browser(t, ' --headless=new'), ' aa=0.9 none=0.0')
})

test('the busy helper of a browser the person has open counts to no session', { skip: process.platform !== 'darwin' }, (t) => {
  assert.equal(browser(t, ''), ' aa=0.0 none=0.9')
})

test('a record is current however old or new its file is, and of an earlier process only when both stamps differ', () => {
  const home = tmp('share')
  fs.mkdirSync(`${home}/sessions`)
  const path = sessionFile(home, 'aa')
  const started = new Map([[A, 'boot:100'], [B, null]])
  const current = (data, age = 0) => {
    fs.writeFileSync(path, JSON.stringify(data))
    const at = new Date(Date.now() + age)
    fs.utimesSync(path, at, at)
    return currentRecord(path, started) !== null
  }
  for (const age of [-365 * 86400_000, 0, 365 * 86400_000]) assert.equal(current({ claudePid: A, claudeStart: 'boot:100' }, age), true, `${age}`)
  assert.equal(current({ claudePid: A, claudeStart: 'boot:99' }), false)
  assert.equal(current({ claudePid: B, claudeStart: 'boot:99' }), true) // the process's stamp cannot be had
  assert.equal(current({ claudePid: 7, claudeStart: 'boot:100' }), false) // not a running Claude Code
})

test('a record with no stamp is of an ended session when its file was last written before the process, or the computer, started', () => {
  const home = tmp('share')
  fs.mkdirSync(`${home}/sessions`)
  const path = sessionFile(home, 'aa')
  const HOUR = 3600_000
  const twoHoursAgo = new Date(Date.now() - 2 * HOUR).toUTCString().replace(/^(\w{3}), (\d\d) (\w{3}) (\d{4}) (\S+) GMT$/, '$1 $3 $2 $5 $4')
  const shown = (stamp, writtenAgo) => {
    fs.writeFileSync(path, JSON.stringify({ claudePid: A }))
    const at = new Date(Date.now() - writtenAgo)
    fs.utimesSync(path, at, at)
    return currentRecord(path, new Map([[A, stamp]])) !== null
  }
  assert.equal(shown(twoHoursAgo, 3 * HOUR), false)
  assert.equal(shown(twoHoursAgo, HOUR), true)
  assert.equal(shown(twoHoursAgo, 2 * HOUR), true) // written as it started
  // a stamp that holds no time, as on Linux, or none at all: the computer's own start tells
  for (const stamp of ['0f1e-boot:8812', null]) {
    assert.equal(shown(stamp, os.uptime() * 1000 + HOUR), false, `${stamp}`)
    assert.equal(shown(stamp, 0), true, `${stamp}`)
  }
})

test('a Linux stamp is the boot and field 22 of stat, past a command name with spaces and brackets', () => {
  const stat = '7 (a) b (c d) S 1 7 7 0 -1 4194304 10 0 0 0 250 50 3 4 20 0 1 0 8812 99 100'
  assert.equal(procStamp('0f1e-boot\n', stat), '0f1e-boot:8812')
  assert.equal(procStamp('', stat), null)
  assert.equal(procStamp('0f1e-boot', ''), null)
})

test('macOS stamps are read per pid from one ps, and a line that is no start time is left out', () => {
  const out = '    1 Thu Dec  3 10:36:05 2026    \n  200 Wed Dec 23 15:22:09 2026\n  300 /usr/bin/node x\n'
  assert.deepEqual([...psStamps(out)], [[1, 'Thu Dec  3 10:36:05 2026'], [200, 'Wed Dec 23 15:22:09 2026']])
})

test('a running process has one stamp however often it is asked, whatever the caller\'s time zone', { skip: process.platform === 'win32' }, (t) => {
  const { TZ } = process.env
  t.after(() => { if (TZ === undefined) delete process.env.TZ; else process.env.TZ = TZ })
  process.env.TZ = 'Pacific/Auckland'
  const first = processStamp(process.pid)
  process.env.TZ = 'America/Lima'
  assert.ok(first)
  assert.equal(processStamp(process.pid), first)
  assert.equal(processStamp(5000100), null)
})

test('the stamps of all running Claude Codes come from one listing, whatever else a caller passes', { skip: process.platform !== 'darwin' }, (t) => {
  const home = busyMachine(t, 'exit 1')
  const bin = process.env.PATH.split(':')[0]
  fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\necho x >> ${home}/calls\ncat <<'END'\n${A} Wed Dec 23 15:22:09 2026\nEND\n`)
  const starts = claudeStarts(parsePs(TWO.join('\n')), Date.now())
  assert.deepEqual([...starts], [[A, 'Wed Dec 23 15:22:09 2026'], [B, null]])
  assert.equal(fs.readFileSync(`${home}/calls`, 'utf8'), 'x\n')
})

test('a record stamped for an earlier process with the same pid is no session, and its run no one\'s', { skip: process.platform !== 'darwin' }, (t) => {
  const home = busyMachine(t, 'exit 1')
  const old = bound(home, 'aa-gone', A)
  record(home, 'aa-gone', { claudePid: A, claudeStart: 'Tue Dec 22 09:00:00 2026', runDir: old })
  record(home, 'mine', { claudePid: A, claudeStart: 'Wed Dec 23 15:22:09 2026' })
  record(home, 'other', { claudePid: B })
  const bin = process.env.PATH.split(':')[0]
  const left = orphan(5000301, 100, old)
  const rows = [row(A, 1, 50, 'claude'), row(B, 1, 50, 'claude'), left]
  fs.writeFileSync(`${bin}/ps`, `#!/bin/sh\ncase "$*" in *lstart*) echo '${A} Wed Dec 23 15:22:09 2026'; exit 0;; esac\n${listing(rows, [environment(left)])}\n`)
  for (const id of ['mine', 'aa-gone']) assert.doesNotMatch(loadNote(id), /5000301/, id)
  loadNote('other', { launch: true })
  const log = fs.readFileSync(`${home}/load.log`, 'utf8')
  assert.doesNotMatch(log, /aa-gone/)
  assert.match(log, / mine=0\.5 /)
})
