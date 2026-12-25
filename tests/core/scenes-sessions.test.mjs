// Scenes of several sessions on one computer, each played from start to end through the lcw command and the hooks.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { cli, makeRepo, run, tmp, LIMIT_HOOK, START_HOOK } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'
import { sessionFile } from '../../lib/key.mjs'
import { processStamp } from '../../scripts/lib/share.mjs'

const STATUSLINE = path.join(path.dirname(START_HOOK), 'statusline.mjs')
const MIN = 60_000

const children = []
after(() => children.forEach((c) => c.kill()))

const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

/** A scratch computer, with what its sessions can do. */
function machine() {
  const root = tmp('scene')
  const home = `${root}/lcw`
  const claude = `${root}/claude`
  const env = { CLAUDE_CONFIG_DIR: claude, CLAUDE_CODE_ENTRYPOINT: 'cli', LCW_AUTH_STATUS_JSON: '{}', LCW_REPO_VISIBILITY: 'PRIVATE o/n', LCW_LOOK_MS: '60000' }
  const transcript = (id) => `${claude}/projects/p/${id}.jsonl`

  /** An open session named name-<id> in `cwd`, asked `words` this many minutes ago. */
  function open(id, cwd, { words = 'tidy the changelog', ago = 2 } = {}) {
    const child = spawn('sleep', ['600'], { stdio: 'ignore' })
    children.push(child)
    const at = new Date(Date.now() - ago * MIN).toISOString()
    write(sessionFile(home, id), { claudePid: child.pid, claudeStart: processStamp(child.pid) ?? undefined })
    write(`${claude}/sessions/${child.pid}.json`,
      { pid: child.pid, sessionId: id, name: `name-${id}`, cwd, kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 100 * MIN })
    write(transcript(id), `${JSON.stringify({ type: 'user', timestamp: at, cwd, origin: { kind: 'human' }, message: { content: words } })}\n`)

    const hook = async (script, input) => {
      const r = await hookIn(script, { home, cwd, env, input: JSON.stringify({ session_id: id, cwd, ...input }) })
      assert.equal(r.code, 0, r.err)
      return r.out
    }
    /** What the session is told beside a message or after a step of its own. */
    const told = async (input) => {
      const out = await hook(LIMIT_HOOK, input)
      return out ? JSON.parse(out).hookSpecificOutput.additionalContext : ''
    }
    const step = (tool, file) => told({ hook_event_name: 'PostToolUse', tool_name: tool, tool_input: { file_path: `${cwd}/${file}` } })
    return {
      start: () => hook(START_HOOK, { source: 'startup' }),
      prompt: (text = 'carry on') => told({ hook_event_name: 'UserPromptSubmit', prompt: text }),
      read: () => step('Read', 'a.txt'),
      /** Changes a file with the edit tool, and gives what the session is told after that step. */
      edit(file) {
        fs.writeFileSync(`${cwd}/${file}`, `by ${id}\n`)
        const call = { type: 'assistant', timestamp: at, cwd, message: { content: [{ type: 'tool_use', id: file, name: 'Edit', input: { file_path: `${cwd}/${file}` } }] } }
        fs.appendFileSync(transcript(id), `${JSON.stringify(call)}\n`)
        return step('Edit', file)
      },
      async lcw(...args) {
        const r = await cli(args, { home, cwd, session: id, env })
        assert.equal(r.code, 0, `${args.join(' ')}: ${r.out}`)
        return r.out
      },
      /** What the status line does at a reply: it keeps the conversation's size. */
      reply(tokens) {
        const input = { session_id: id, cwd, context_window: { context_window_size: 1_000_000, used_percentage: tokens / 10_000, current_usage: { cache_read_input_tokens: tokens } } }
        const r = run(STATUSLINE, [], { home, cwd, env, input: JSON.stringify(input) })
        assert.equal(r.code, 0, r.err)
      },
      async close() {
        const gone = new Promise((done) => child.on('exit', done))
        child.kill()
        await gone
      },
    }
  }
  return { open }
}

test('one session alone, beside yesterday\'s tab, fixes a typo and is shown nothing of lines, boards or size', async () => {
  const m = machine()
  const repo = makeRepo()
  const far = makeRepo()
  await m.open('yesterday', repo, { ago: 24 * 60 }).edit('a.txt')
  await m.open('elsewhere', far).lcw('goal', 'open', 'another matter')
  const mine = m.open('mine', repo, { words: 'fix the typo' })

  assert.doesNotMatch(await mine.start(), /Working beside other sessions|lcw (sessions|line|goal)\b|another matter|name-yesterday/)
  assert.equal(await mine.prompt('fix the typo'), '')
  assert.equal(await mine.edit('a.txt'), '', 'the file yesterday\'s tab changed too')
  assert.equal(await mine.prompt('thanks'), '')
})

test('two sessions with different goals see each other, hear once of a shared file and in one line of a landing', async () => {
  const m = machine()
  const repo = makeRepo()
  const first = m.open('first', repo, { words: 'fix the login test' })
  await first.start()
  await first.edit('a.txt')
  const second = m.open('second', repo, { words: 'write the release notes' })
  await second.start()
  assert.match(await second.prompt(), /name-first: .*"fix the login test".*changed, not on main: a\.txt/)

  assert.match(await second.edit('a.txt'), /name-first has changed a\.txt too/)
  assert.equal(await second.edit('a.txt'), '')

  await first.lcw('line', '--landing')
  assert.equal(await second.read(), 'name-first is about to land on main.')
  assert.equal(await second.read(), '')
  assert.doesNotMatch(await second.lcw('sessions'), /Open goals/)
})

test('a run sees what a session with no run holds, though that one wrote nothing', async () => {
  const m = machine()
  const repo = makeRepo()
  const plain = m.open('plain', repo, { words: 'rename the config key' })
  await plain.edit('config.txt')
  const driver = m.open('driver', repo, { words: 'add shared lists' })
  await driver.lcw('start', 'shared-lists', '--title', 'Shared lists')
  await driver.start()

  assert.match(await driver.prompt(), /name-plain: .*"rename the config key".*changed, not on main: config\.txt/)
  assert.match(await driver.lcw('sessions'), /name-plain,[^\n]*\n(?: {4}[^\n]*\n)*? {4}changed, not on main: config\.txt/)
})

test('a goal opened in one repository is found by name from another, and each one\'s announcement reaches the other', async () => {
  const m = machine()
  const here = m.open('here', makeRepo())
  const there = m.open('there', makeRepo())
  await here.lcw('goal', 'open', 'New Login')

  const [, name] = /Open goals[^\n]*\n- (\S+):/.exec(await there.lcw('sessions'))
  await there.lcw('goal', 'join', name)
  await here.lcw('goal', 'announce', 'the token is a header')
  assert.match(await there.prompt(), /name-here announced: "the token is a header"/)
  await there.lcw('goal', 'announce', 'the client sends it')
  assert.match(await here.prompt(), /name-there announced: "the client sends it"/)
})

test('a late member is shown who has what and which announcements hold, not the struck one', async () => {
  const m = machine()
  const repo = makeRepo()
  const api = m.open('api', repo, { words: 'the server half', ago: 60 })
  const web = m.open('web', repo, { words: 'the browser half', ago: 60 })
  await api.lcw('goal', 'open', 'Sharing')
  await web.lcw('goal', 'join', 'sharing')
  await api.lcw('line', 'the endpoints')
  await web.lcw('line', 'the buttons')
  await api.lcw('goal', 'announce', 'lists are shared by link')
  await web.lcw('goal', 'announce', 'links never expire')
  await web.lcw('goal', 'strike', '2')
  await api.lcw('goal', 'speak')

  const shown = await m.open('late', makeRepo()).lcw('goal', 'join', 'sharing')
  assert.match(shown, /name-api: "lists are shared by link"/)
  assert.match(shown, /name-api speaks to the person/)
  assert.match(shown, /- name-api, [\s\S]*"the server half"[\s\S]*on: the endpoints/)
  assert.match(shown, /- name-web, [\s\S]*"the browser half"[\s\S]*on: the buttons/)
  assert.doesNotMatch(shown, /never expire/)
})

test('when the one who speaks to the person is killed, the announcements stand and another takes over', async () => {
  const m = machine()
  const repo = makeRepo()
  const speaker = m.open('speaker', repo)
  const other = m.open('other', repo)
  await speaker.lcw('goal', 'open', 'Move')
  await other.lcw('goal', 'join', 'move')
  await speaker.lcw('goal', 'announce', 'the old store stays read only')
  await speaker.lcw('goal', 'speak')
  await speaker.close()

  assert.doesNotMatch(await other.lcw('sessions'), /name-speaker,|speaker speaks/)
  const board = await other.lcw('goal', 'show')
  assert.match(board, /nobody speaks to the person/)
  assert.match(board, /"the old store stays read only"/)
  await other.lcw('goal', 'speak')
  assert.match(await other.lcw('goal', 'show'), /name-other speaks to the person/)
})

test('a chatter line written while a member is idle is shown at its next message, and not again', async () => {
  const m = machine()
  const writer = m.open('writer', makeRepo())
  const idle = m.open('idle', makeRepo(), { ago: 60 })
  await writer.lcw('goal', 'open', 'Docs')
  await idle.lcw('goal', 'join', 'docs')
  await writer.lcw('goal', 'say', 'the glossary is mine')

  assert.match(await idle.prompt(), /name-writer: "the glossary is mine"/)
  assert.doesNotMatch(await idle.prompt(), /glossary/)
})

// what the members then do is theirs: only what they are told can be checked
test('a member handed a decision is told to carry it out and to object once, through the one who speaks', async () => {
  const m = machine()
  const lead = m.open('lead', makeRepo())
  const member = m.open('member', makeRepo())
  await lead.lcw('goal', 'open', 'Cut Over')
  await member.lcw('goal', 'join', 'cut-over')
  await lead.lcw('goal', 'speak')
  await lead.lcw('goal', 'announce', 'the person decided: cut over tonight')

  const told = await member.prompt()
  assert.match(told, /cut over tonight/)
  assert.match(told, /Carry out what the person decided\. If you disagree, tell them, through the one who speaks to them, without gathering others first/)
  assert.match(told, /what one has said is not said again by each/)
})

test('a session with no run that passes 200,000 tokens is told, and not again at its next message', async () => {
  const m = machine()
  const mine = m.open('mine', makeRepo())
  mine.reply(190_000)
  assert.equal(await mine.prompt(), '')
  mine.reply(215_000)
  assert.match(await mine.prompt(), /about 215,000 tokens/)
  mine.reply(230_000)
  assert.equal(await mine.prompt(), '')
})
