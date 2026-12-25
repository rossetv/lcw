import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { cli, makeRepo, run, tmp, LIMIT_HOOK } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'
import { sessionFile } from '../../lib/key.mjs'
import { processStamp } from '../../scripts/lib/share.mjs'
import { stamp } from '../../lib/format.mjs'

const HOOK = path.join(path.dirname(LIMIT_HOOK), 'hook-message.mjs')
const children = []
after(() => children.forEach((c) => c.kill()))

const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value))
}

/** A machine with three open sessions, a and b on the goal "the team" and c on none. */
async function team() {
  const root = tmp('messages')
  const m = { home: `${root}/lcw`, env: { CLAUDE_CONFIG_DIR: `${root}/claude`, CLAUDE_CODE_ENTRYPOINT: 'cli', LCW_AUTH_STATUS_JSON: '{}', LCW_REPO_VISIBILITY: 'PRIVATE o/n' } }
  const cwd = makeRepo()
  const pids = {}
  for (const id of ['a', 'b', 'c']) {
    const child = spawn('sleep', ['600'], { stdio: 'ignore' })
    children.push(child)
    pids[id] = child.pid
    write(sessionFile(m.home, id), { claudePid: child.pid, claudeStart: processStamp(child.pid) })
    write(`${m.env.CLAUDE_CONFIG_DIR}/sessions/${child.pid}.json`, { pid: child.pid, sessionId: id, name: `name-${id}`, procStart: processStamp(child.pid), cwd, kind: 'interactive', entrypoint: 'cli', startedAt: Date.now() - 6e6, status: 'idle' })
    fs.mkdirSync(`${m.env.CLAUDE_CONFIG_DIR}/projects/p`, { recursive: true })
    fs.writeFileSync(`${m.env.CLAUDE_CONFIG_DIR}/projects/p/${id}.jsonl`, `${JSON.stringify({ timestamp: new Date().toISOString(), cwd, type: 'user', origin: { kind: 'human' }, message: { content: 'hello' } })}\n`)
  }
  const as = (id) => (...args) => cli(args, { home: m.home, cwd, session: id, env: m.env })
  assert.equal((await as('a')('goal', 'open', 'The team')).code, 0)
  assert.equal((await as('b')('goal', 'join', 'the-team')).code, 0)
  const sent = (from, to, message, more = {}) => ({ home: m.home, cwd, session: from, env: m.env, input: JSON.stringify({ session_id: from, cwd, hook_event_name: 'PostToolUse', tool_name: 'SendMessage', tool_input: { to, summary: 's', message }, tool_response: { success: true, msg_id: 'm1' }, ...more }) })
  const send = (...args) => hookIn(HOOK, sent(...args))
  /** Another open session, on no goal. */
  const open = (id, name) => {
    const child = spawn('sleep', ['600'], { stdio: 'ignore' })
    children.push(child)
    write(sessionFile(m.home, id), { claudePid: child.pid, claudeStart: processStamp(child.pid) })
    write(`${m.env.CLAUDE_CONFIG_DIR}/sessions/${child.pid}.json`, { pid: child.pid, sessionId: id, name, procStart: processStamp(child.pid) })
    return child.pid
  }
  const teamDir = `${m.home}/goals/${fs.readdirSync(`${m.home}/goals`).find((f) => f.startsWith('the-team_'))}`
  const file = `${teamDir}/messages.txt`
  const log = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')
  return { m, cwd, pids, as, sent, send, open, teamDir, file, log }
}

test('a message between two members is written whole, with its second, who sent it and to whom, by name or by the address a reply copies', async () => {
  const t = await team()
  const before = Date.now()
  const r = await t.send('a', 'name-b', 'first line\n\n2026-01-01 00:00:00 +00:00  name-b to name-a\nlast line')
  assert.equal(r.out, '', 'it prints nothing')
  await t.send('b', `uds:/tmp/cc-socks/${t.pids.a}.sock`, 'the answer')
  await t.send('a', 'name-b [3fa9c1]', 'x'.repeat(20000))
  assert.equal(t.log().match(/^\S.*$/gm).length, 3, 'a line of a message never passes for a heading')
  const [head, ...body] = t.log().split('\n')
  assert.match(head, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d [+-]\d\d:\d\d {2}name-a to name-b$/)
  assert.ok([stamp(before), stamp(Date.now())].some((s) => head.startsWith(s.slice(0, 16))), 'in local time')
  assert.deepEqual(body.slice(0, 4), ['    first line', '    ', '    2026-01-01 00:00:00 +00:00  name-b to name-a', '    last line'])
  assert.match(t.log(), /^\S+ \S+ \S+ {2}name-b to name-a\n {4}the answer\n$/m)
  assert.ok(t.log().includes('x'.repeat(20000)), 'never trimmed')
  assert.equal(fs.statSync(t.file).mode & 0o077, 0, 'only its owner reads it')
})

test('a message to or from a session that is not on the team, to an agent, or one that was not sent, is written nowhere', async () => {
  const t = await team()
  await t.send('a', 'name-c', 'to an outsider')
  await t.send('c', 'name-a', 'from an outsider')
  await t.send('a', 'a27f2207e45ec196c', 'to an agent of its own')
  await t.send('a', 'main', 'to the main conversation')
  await t.send('a', 'name-a', 'to itself')
  await t.send('a', 'name-b', 'refused', { tool_response: { success: false } })
  await t.send('a', 'name-b', 'another tool', { tool_name: 'Bash' })
  assert.equal(t.log(), '')
  assert.deepEqual(fs.readdirSync(t.teamDir).sort(), ['chatter.txt', 'team.json'])
})

test('a member is found where an outsider has its name, and after a /clear or a resume gave it a new id', async () => {
  const t = await team()
  // an outsider with b's name, whose record sorts before b's
  write(`${t.m.env.CLAUDE_CONFIG_DIR}/sessions/1.json`, { pid: 1, sessionId: 'twin', name: 'name-b' })
  await t.send('a', 'name-b [3fa9c1]', 'past the twin')
  assert.match(t.log(), / {2}name-a to name-b {2}\(2 open sessions have this name, not all on the team\)\n {4}past the twin\n/)
  fs.rmSync(`${t.m.env.CLAUDE_CONFIG_DIR}/sessions/1.json`)

  // b has run /clear: the same Claude Code, a new session id that is on no goal
  write(`${t.m.env.CLAUDE_CONFIG_DIR}/sessions/${t.pids.b}.json`, { pid: t.pids.b, sessionId: 'b2', name: 'name-b', procStart: processStamp(t.pids.b) })
  write(sessionFile(t.m.home, 'b2'), { claudePid: t.pids.b, claudeStart: processStamp(t.pids.b) })
  await t.send('a', `uds:/tmp/cc-socks/${t.pids.b}.sock`, 'to the cleared one')
  await t.send('b2', 'name-a', 'from the cleared one')
  assert.match(t.log(), / {2}name-a to name-b\n {4}to the cleared one\n/)
  assert.match(t.log(), / {2}name-b to name-a\n {4}from the cleared one\n/)

  // a was closed and resumed: a new Claude Code and a new id, which points at the one it joined with
  write(sessionFile(t.m.home, 'a'), { claudePid: 999999999, sessionCanonicalId: 'a' })
  write(sessionFile(t.m.home, 'a9'), { sessionCanonicalId: 'a' })
  await t.send('a9', 'name-b', 'from the resumed one')
  assert.match(t.log(), / {2}name-a to name-b\n {4}from the resumed one\n/)

  // a member whose record is gone is known by the name it joined under, but an agent of the sender's with that name is not
  fs.rmSync(`${t.m.env.CLAUDE_CONFIG_DIR}/sessions/${t.pids.b}.json`)
  await t.send('a', 'name-b', 'to an agent called name-b', { tool_response: { success: true } })
  assert.doesNotMatch(t.log(), /to an agent called/)
  await t.send('a', 'name-b', 'by the name alone')
  assert.match(t.log(), / {2}name-a to name-b\n {4}by the name alone\n/)
  assert.equal(t.log().match(/^\S.*$/gm).length, 5)
})

test('an outsider is never written down as a member whose name or process number it took over', async () => {
  const t = await team()
  // b has ended and is still on the goal; an outsider got its process number, another its name
  fs.rmSync(`${t.m.env.CLAUDE_CONFIG_DIR}/sessions/${t.pids.b}.json`)
  write(`${t.m.env.CLAUDE_CONFIG_DIR}/sessions/${t.pids.b}.json`, { pid: t.pids.b, sessionId: 'x', name: 'name-x', procStart: 'started later' })
  write(sessionFile(t.m.home, 'x'), { claudePid: t.pids.b, claudeStart: 'started later' })
  t.open('y', 'name-b')
  await t.send('a', 'name-x', 'to the one with its number')
  await t.send('a', `uds:/tmp/cc-socks/${t.pids.b}.sock`, 'a reply to the one with its number')
  await t.send('x', 'name-a', 'from the one with its number')
  await t.send('a', 'name-b', 'to the one with its name')
  assert.equal(t.log(), '')
})

test('a member that ran /clear and joined again is one member, under the name it has now', async () => {
  const t = await team()
  write(`${t.m.env.CLAUDE_CONFIG_DIR}/sessions/${t.pids.b}.json`, { pid: t.pids.b, sessionId: 'b2', name: 'name-b', procStart: processStamp(t.pids.b), kind: 'interactive', entrypoint: 'cli', cwd: t.cwd, startedAt: Date.now() - 6e6, status: 'idle' })
  write(sessionFile(t.m.home, 'b2'), { claudePid: t.pids.b, claudeStart: processStamp(t.pids.b) })
  assert.equal((await t.as('b2')('goal', 'join', 'the-team')).code, 0)
  await t.send('a', 'name-b', 'to the one that joined again')
  await t.send('b2', 'name-a', 'from the one that joined again')
  assert.deepEqual(t.log().match(/^\S.*$/gm).map((l) => l.split('  ').slice(1).join('  ')), ['name-a to name-b', 'name-b to name-a'])
})

test('a name two members share is written once, and the heading says so', async () => {
  const t = await team()
  const pid = t.open('d', 'name-b')
  assert.ok(pid)
  assert.equal((await t.as('d')('goal', 'join', 'the-team')).code, 0)
  await t.send('a', 'name-b', 'which of you')
  assert.match(t.log(), /^\S+ \S+ \S+ {2}name-a to name-b or name-b {2}\(2 members have the name it was sent to\)\n {4}which of you\n\n$/)
})

test('the chatter holds no direct message, and lcw goal show names the log once there is one', async () => {
  const t = await team()
  assert.match((await t.as('a')('goal', 'show')).out, /^Direct messages between its members, whole, for audit: none yet$/m)
  await t.send('a', 'name-b', 'a private matter')
  const shown = (await t.as('b')('goal', 'show')).out
  assert.ok(shown.includes(`for audit: ${t.file}\n`), shown)
  assert.doesNotMatch(shown, /a private matter/)
  assert.doesNotMatch(fs.readFileSync(`${t.teamDir}/team.json`, 'utf8'), /a private matter/)
})

test('the script itself exits 0 and prints nothing, on a message and on a broken input', async () => {
  const t = await team()
  const o = t.sent('a', 'name-b', 'through the real script')
  for (const input of [o.input, 'not json', '']) {
    const r = run(HOOK, [], { ...o, input })
    assert.deepEqual([r.code, r.out, r.err], [0, '', ''])
  }
  assert.match(t.log(), /through the real script/)
})
