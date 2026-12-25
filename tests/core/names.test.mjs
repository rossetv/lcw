import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { hookIn } from './hook-inproc.mjs'
import { cli, fakeClaude, LIMIT_HOOK, readJson, tmp } from './helpers.mjs'
import { placeFile, repoKey } from '../../lib/key.mjs'
import { NAMES, projectName } from '../../scripts/lib/names.mjs'

const live = []
const open = () => { const c = fakeClaude(); live.push(c); return c.pid }
test.after(() => live.forEach((c) => c.kill()))
// every test's sessions use these two processes and one more for "another session"
const [mine, other, third] = [open(), open(), open()]

/** A scratch computer: LCW's home, Claude Code's records and the runs and sessions put on it. */
function computer() {
  const home = tmp('home')
  const config = tmp('claude')
  fs.mkdirSync(`${config}/sessions`)
  fs.mkdirSync(`${home}/sessions`)
  const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value))
  const root = '/made-up/shop'
  const runDir = (id, repoRoot = root) => `${home}/repos/${repoKey(repoRoot)}/runs/${id}`
  const api = {
    home,
    addRun(id, state = {}, repoRoot = root) {
      const dir = runDir(id, repoRoot)
      fs.mkdirSync(dir, { recursive: true })
      write(`${dir}/state.json`, { id, title: id, repoRoot, createdAt: 1, status: 'running', stage: 'Build', tasks: [], asks: [], ...state })
      fs.writeFileSync(`${dir}/ledger.md`, '')
      return dir
    },
    /** A session with its Claude Code's record, bound to a run when a folder is given. */
    session(id, pid, record, dir) {
      write(`${home}/sessions/${id}.json`, { claudePid: pid, ...(dir ? { runDir: dir } : {}) })
      if (record) write(`${config}/sessions/${pid}.json`, { pid, sessionId: id, ...record })
    },
    record: (pid, record) => write(`${config}/sessions/${pid}.json`, { pid, ...record }),
    name: async (session, cwd = config) => (await cli(['name', '--session', session], { home, cwd, env: { CLAUDE_CONFIG_DIR: config } })),
    kept: (session) => readJson(`${home}/sessions/${session}.json`),
    status: async (session) => (await cli(['status'], { home, cwd: config, session, env: { CLAUDE_CONFIG_DIR: config } })).out,
    state: (dir) => readJson(`${dir}/state.json`),
    ledger: (dir) => fs.readFileSync(`${dir}/ledger.md`, 'utf8'),
    config,
  }
  return api
}

const auto = { name: 'Fix the importer', nameSource: 'auto' }
const nameOf = (title) => title.trim().split(': ')[1]

test('a project is its folder with a capital, all capitals when it is three letters or fewer', () => {
  assert.equal(projectName('/made-up/shop'), 'Shop')
  assert.equal(projectName('/made-up/lcw'), 'LCW')
})

test('the home folder does not lend a session the person\'s own name', () => {
  assert.equal(projectName(os.homedir()), 'Home')
  assert.equal(projectName('/'), 'Home')
})

test('the names are single words, none twice', () => {
  assert.ok(NAMES.length >= 75)
  assert.equal(new Set(NAMES.map((n) => n.toLowerCase())).size, NAMES.length)
  assert.deepEqual(NAMES.filter((n) => !/^\p{Lu}\p{Ll}+$/u.test(n)), [])
})

test('a run\'s session is given a title, which the run keeps and its ledger tells', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's' })
  pc.session('s', mine, auto, dir)
  const { code, out } = await pc.name('s')
  assert.equal(code, 0)
  const title = out.trim()
  assert.match(title, /^Shop: \p{L}+$/u)
  assert.ok(NAMES.includes(nameOf(title)))
  assert.equal(pc.state(dir).sessionName, title)
  assert.match(pc.ledger(dir), new RegExp(`this session is now called ${title}`))
})

test('it prints the kept title until the session carries it, and nothing from then on', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's' })
  pc.session('s', mine, auto, dir)
  const title = (await pc.name('s')).out.trim()
  assert.equal((await pc.name('s')).out.trim(), title)
  pc.record(mine, { name: title, nameSource: 'user' })
  assert.equal((await pc.name('s')).out, '')
  assert.equal(pc.ledger(dir).split('\n').filter(Boolean).length, 1)
})

test('a name the person gave stays, and the run keeps it', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's' })
  pc.session('s', mine, { name: 'Night importer', nameSource: 'user' }, dir)
  assert.equal((await pc.name('s')).out, '')
  assert.equal(pc.state(dir).sessionName, 'Night importer')
})

test('no name is one an open session or an unfinished run of any project has, and a finished run frees its own', async () => {
  const pc = computer()
  const [held, spoken, freed] = NAMES.slice(-3)
  // every other name is taken by open sessions' and unfinished runs' titles
  pc.record(other, { name: `${spoken} and ${NAMES.slice(3, -3).join(' ')}`, nameSource: 'user' })
  pc.addRun('elsewhere', { sessionName: `Shop: ${held}` }, '/made-up/shop')
  pc.addRun('more', { sessionName: `Shop: ${NAMES.slice(0, 3).join(' ')}`, status: 'paused' }, '/made-up/shop')
  pc.addRun('done', { sessionName: `Shop: ${freed}`, status: 'finished' })
  const dir = pc.addRun('a', { driver: 's' })
  pc.session('s', mine, auto, dir)
  assert.equal((await pc.name('s')).out.trim(), `Shop: ${freed}`)
})

test('a session that has closed holds no name', async () => {
  const pc = computer()
  const last = NAMES.at(-1)
  pc.record(2 ** 22 + 1, { name: last, nameSource: 'user' })
  pc.record(other, { name: NAMES.slice(0, -1).join(' '), nameSource: 'user' })
  pc.session('s', mine, auto, pc.addRun('a', { driver: 's' }))
  assert.equal((await pc.name('s')).out.trim(), `Shop: ${last}`)
})

test('a session that takes a run over takes its name, unless another open session has it', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's', sessionName: 'Shop: Luke' })
  pc.session('s', mine, auto, dir)
  assert.equal((await pc.name('s')).out.trim(), 'Shop: Luke')
  pc.record(other, { name: 'Luke, the old one', nameSource: 'user' })
  const fresh = (await pc.name('s')).out.trim()
  assert.match(fresh, /^Shop: /)
  assert.notEqual(fresh, 'Shop: Luke')
  assert.equal(pc.state(dir).sessionName, fresh)
})

test('two sessions named one after the other differ, the choice and the record being made under one lock', async () => {
  const pc = computer()
  pc.session('s', mine, auto, pc.addRun('a', { driver: 's' }))
  pc.session('t', third, auto, pc.addRun('b', { driver: 't' }))
  const { nameSession } = await import('../../scripts/lib/names.mjs')
  const was = { ...process.env }
  Object.assign(process.env, { LCW_HOME: pc.home, CLAUDE_CONFIG_DIR: pc.config })
  try {
    const kept = []
    for (const [id, run] of [['s', 'a'], ['t', 'b']]) {
      const dir = `${pc.home}/repos/${repoKey('/made-up/shop')}/runs/${run}`
      nameSession({
        run: { dir, state: pc.state(dir) }, sessionId: id, random: () => 0,
        keep: (title) => {
          assert.ok(fs.existsSync(`${pc.home}/names.lock`))
          kept.push(title)
          fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ ...pc.state(dir), sessionName: title }))
        },
      })
    }
    assert.equal(new Set(kept).size, 2)
  } finally {
    Object.assign(process.env, was)
    for (const k of ['LCW_HOME', 'CLAUDE_CONFIG_DIR']) if (!(k in was)) delete process.env[k]
  }
})

/** A folder named shop, on no git repository. */
const shop = () => { const dir = `${tmp('work')}/shop`; fs.mkdirSync(dir); return dir }

test('a session with no run is named after its folder, and keeps the rest of its record', async () => {
  const pc = computer()
  pc.session('s', mine, auto)
  const title = (await pc.name('s', shop())).out.trim()
  assert.match(title, /^Shop: \p{L}+$/u)
  assert.deepEqual(pc.kept('s'), { claudePid: mine, givenNames: [title] })
})

test('its name stays the same until the session carries it, and through a run it starts later', async () => {
  const pc = computer()
  const cwd = shop()
  pc.session('s', mine, auto)
  const title = (await pc.name('s', cwd)).out.trim()
  assert.equal((await pc.name('s', cwd)).out.trim(), title)
  pc.record(mine, { sessionId: 's', name: title, nameSource: 'user' })
  assert.equal((await pc.name('s', cwd)).out, '')
  const dir = pc.addRun('a', { driver: 's' })
  fs.writeFileSync(`${pc.home}/sessions/s.json`, JSON.stringify({ ...pc.kept('s'), runDir: dir }))
  assert.equal((await pc.name('s', cwd)).out, '')
  assert.equal(pc.state(dir).sessionName, title)
})

test('a name picked for one session is not given to another before the first carries it', async () => {
  const pc = computer()
  const cwd = shop()
  const [one, two] = NAMES.slice(-2)
  pc.record(2 ** 22 + 1, { name: one, nameSource: 'user' })
  // every other name is taken by an open session's title
  pc.session('taken', other, { name: NAMES.slice(0, -2).join(' '), nameSource: 'user' })
  pc.session('s', mine, auto)
  pc.session('t', third, auto)
  const picked = [(await pc.name('s', cwd)).out.trim(), (await pc.name('t', cwd)).out.trim()]
  assert.deepEqual(picked.sort(), [`Shop: ${one}`, `Shop: ${two}`].sort())
})

/** A session LCW once named Shop: Luke, back while another open one goes by that name. */
function comeback(pc) {
  pc.session('back', mine, { name: 'Shop: Luke', nameSource: 'user' })
  fs.writeFileSync(`${pc.home}/sessions/back.json`, JSON.stringify({ claudePid: mine, givenNames: ['Shop: Luke'] }))
  return () => pc.session('newer', other, { name: 'Shop: Luke', nameSource: 'user' })
}

test('a session that comes back to find its name given to another takes a new one', async () => {
  const pc = computer()
  const cwd = shop()
  const lend = comeback(pc)
  assert.equal((await pc.name('back', cwd)).out, '')
  lend()
  const title = (await pc.name('back', cwd)).out.trim()
  assert.match(title, /^Shop: \p{L}+$/u)
  assert.notEqual(title, 'Shop: Luke')
})

test('a new name that did not reach the session is given again, and is told once it has', async () => {
  const pc = computer()
  const cwd = shop()
  comeback(pc)()
  const title = (await pc.name('back', cwd)).out.trim()
  assert.equal((await pc.name('back', cwd)).out.trim(), title)
  pc.record(mine, { sessionId: 'back', name: title, nameSource: 'user' })
  assert.equal((await pc.name('back', cwd)).out, '')
})

test('a session named while it drove a run is known by that name after the run', async () => {
  const pc = computer()
  const cwd = shop()
  const dir = pc.addRun('a', { driver: 's' })
  pc.session('s', mine, auto, dir)
  const title = (await pc.name('s', cwd)).out.trim()
  pc.addRun('a', { driver: 's', sessionName: title, status: 'finished' })
  pc.record(mine, { sessionId: 's', name: title, nameSource: 'user' })
  assert.equal((await pc.name('s', cwd)).out, '')
  pc.session('newer', other, { name: title, nameSource: 'user' })
  assert.notEqual((await pc.name('s', cwd)).out.trim(), title)
  assert.match((await pc.name('s', cwd)).out, /^Shop: /)
})

test('a name the person gave stays even when it looks like LCW\'s and another session has it', async () => {
  const pc = computer()
  const given = { name: 'Shop: Luke', nameSource: 'user' }
  const dir = pc.addRun('a', { driver: 's', sessionName: 'Shop: Luke' })
  pc.session('s', mine, given, dir)
  pc.session('newer', other, given)
  assert.equal((await pc.name('s', shop())).out, '')
  assert.equal(pc.state(dir).sessionName, 'Shop: Luke')
})

test('a session with no run keeps the name the person gave', async () => {
  const pc = computer()
  pc.session('s', mine, { name: 'Night importer', nameSource: 'user' })
  assert.equal((await pc.name('s', shop())).out, '')
  assert.equal(pc.kept('s').givenNames, undefined)
})

test('a session that looks at another\'s run gets a name of its own and leaves the run\'s alone', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's', sessionName: 'Shop: Luke' })
  pc.session('s', mine, { name: 'Shop: Luke', nameSource: 'user' }, dir)
  pc.session('visitor', third, auto, dir)
  const title = (await pc.name('visitor', shop())).out.trim()
  assert.match(title, /^Shop: /)
  assert.notEqual(title, 'Shop: Luke')
  assert.equal(pc.state(dir).sessionName, 'Shop: Luke')
  assert.equal(pc.ledger(dir), '')
})

test('naming a session with no run does not bind it to an unfinished run of its folder', async () => {
  const pc = computer()
  const cwd = shop()
  const dir = pc.addRun('a', {})
  fs.mkdirSync(`${pc.home}/places`)
  fs.writeFileSync(placeFile(pc.home, fs.realpathSync(cwd)), JSON.stringify({ runDir: dir }))
  pc.session('s', mine, auto)
  assert.match((await pc.name('s', fs.realpathSync(cwd))).out, /^Shop: /)
  assert.equal(pc.kept('s').runDir, undefined)
})

test('quiet, and nothing renamed, for the Whip, a session with no record and one LCW does not know', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's' })
  pc.session('s', mine, auto, dir)
  fs.writeFileSync(`${pc.home}/whip.json`, JSON.stringify({ session: 's', pid: mine }))
  pc.session('norecord', other, null, pc.addRun('b', { driver: 'norecord' }))
  for (const id of ['s', 'norecord', 'unknown']) assert.deepEqual(await pc.name(id), { code: 0, out: '', err: '' }, id)
  assert.equal(pc.state(dir).sessionName, undefined)
})

test('status shows the session\'s own name', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's', sessionName: 'Shop: Luke' })
  pc.session('s', mine, { name: 'Night importer', nameSource: 'user' }, dir)
  assert.match(await pc.status('s'), /^session: Night importer$/m)
  pc.session('s', mine, { name: '' }, dir)
  assert.match(await pc.status('s'), /^session: Shop: Luke$/m)
})

/** The title Claude Code is handed at a prompt of the session, if any. */
const prompted = async (pc, id, cwd) => {
  const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: id, cwd, prompt: 'hello' })
  const { out } = await hookIn(LIMIT_HOOK, { home: pc.home, cwd, input, env: { CLAUDE_CONFIG_DIR: pc.config } })
  return out ? JSON.parse(out).hookSpecificOutput.sessionTitle : undefined
}

test('the first prompt names the session, a later one does not, and the mod has nothing left to do', async () => {
  const pc = computer()
  const cwd = shop()
  pc.session('s', mine, { ...auto, kind: 'interactive', entrypoint: 'cli' })
  const title = await prompted(pc, 's', cwd)
  assert.match(title, /^Shop: \p{L}+$/u)
  assert.equal(await prompted(pc, 's', cwd), undefined)
  pc.record(mine, { sessionId: 's', name: title, nameSource: 'hook' })
  assert.equal((await pc.name('s', cwd)).out, '')
})

test('a session cleared under a new id gets another name, whichever way LCW gave the old one', async () => {
  for (const nameSource of ['hook', 'user']) {
    const pc = computer()
    const [old, free] = NAMES.slice(-2)
    // every other name is taken by an open session's title
    pc.record(other, { name: NAMES.slice(0, -2).join(' '), nameSource: 'user' })
    fs.writeFileSync(`${pc.home}/sessions/before.json`, JSON.stringify({ claudePid: mine, givenNames: [`Shop: ${old}`] }))
    pc.session('cleared', mine, { name: `Shop: ${old}`, nameSource })
    assert.equal(await prompted(pc, 'cleared', shop()), `Shop: ${free}`, nameSource)
  }
})

test('a driver cleared during its run keeps its name, also once the run is over', async () => {
  for (const nameSource of ['hook', 'user']) {
    const pc = computer()
    const run = { driver: 'cleared', sessionName: 'Shop: Luke' }
    const dir = pc.addRun('a', run)
    fs.writeFileSync(`${pc.home}/sessions/before.json`, JSON.stringify({ claudePid: mine, givenNames: ['Shop: Luke'] }))
    pc.session('cleared', mine, { name: 'Shop: Luke', nameSource }, dir)
    assert.equal((await pc.name('cleared')).out, '', nameSource)
    pc.addRun('a', { ...run, status: 'finished' })
    assert.equal((await pc.name('cleared')).out, '', nameSource)
  }
})

test('a prompt does not name over the name the person gave', async () => {
  const pc = computer()
  pc.session('s', mine, { name: 'Night importer', nameSource: 'user' })
  assert.equal(await prompted(pc, 's', shop()), undefined)
})

test('a prompt to a session nobody sits at uses up no name', async () => {
  const pc = computer()
  for (const record of [{ kind: 'interactive', entrypoint: 'sdk-cli' }, { kind: 'bg', entrypoint: 'cli' }]) {
    pc.session('s', mine, { ...auto, ...record })
    assert.equal(await prompted(pc, 's', shop()), undefined)
    assert.equal(pc.kept('s').givenNames, undefined)
  }
})

test('the driver of a run is left to the mod, which writes the name to the run', async () => {
  const pc = computer()
  const dir = pc.addRun('a', { driver: 's' })
  pc.session('s', mine, auto, dir)
  assert.equal(await prompted(pc, 's', shop()), undefined)
  assert.equal((await pc.name('s')).out.trim(), pc.state(dir).sessionName)
})
