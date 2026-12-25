import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmp } from './helpers.mjs'

const { hooks } = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../hooks/hooks.json', import.meta.url)), 'utf8'))
const [command, editCommand] = hooks.PostToolUse.map((group) => group.hooks[0].command)

// A plugin root whose hook-limit script records its stdin, and a home to run in.
function setup() {
  const dir = tmp('post-tool-gate')
  const root = path.join(dir, 'root')
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  const ran = path.join(dir, 'ran')
  fs.writeFileSync(path.join(root, 'scripts/hook-limit.mjs'),
    `import fs from 'node:fs'\nfs.writeFileSync(${JSON.stringify(ran)}, fs.readFileSync(0, 'utf8'))\nprocess.stdout.write(process.env.STUB_OUT ?? 'stub-out')\n`)
  const home = path.join(dir, 'home')
  fs.mkdirSync(home)
  const env = { PATH: process.env.PATH, HOME: home, LCW_HOME: path.join(home, 'lcw'), CLAUDE_PLUGIN_ROOT: root }
  return { dir, home, env, ran, stubRan: () => (fs.existsSync(ran) ? fs.readFileSync(ran, 'utf8') : null) }
}
const sh = (env, input = '{"tool":"x"}', cmd = command) => spawnSync('/bin/sh', ['-c', cmd], { env, input, encoding: 'utf8' })
const silentSkip = (r) => { assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.equal(r.stderr, '') }

for (const [name, prepare] of [
  ['no after folder', () => {}],
  ['an empty after folder', (after) => fs.mkdirSync(after, { recursive: true })],
  ['only an empty marker (down)', (after) => { fs.mkdirSync(after, { recursive: true }); fs.writeFileSync(path.join(after, 's1'), '') }],
]) {
  test(`with ${name} the gate exits 0 silently and starts no Node`, () => {
    const t = setup()
    prepare(path.join(t.env.LCW_HOME, 'after'))
    silentSkip(sh(t.env))
    assert.equal(t.stubRan(), null)
  })
}

test('a marker that is not empty starts the check and passes stdin through', () => {
  const t = setup()
  const after = path.join(t.env.LCW_HOME, 'after')
  fs.mkdirSync(after, { recursive: true })
  fs.writeFileSync(path.join(after, 'a-empty'), '')
  fs.writeFileSync(path.join(after, 'b-up'), '1')
  const r = sh(t.env, '{"tool":"Bash"}')
  assert.equal(r.status, 0)
  assert.equal(r.stdout, 'stub-out')
  assert.equal(t.stubRan(), '{"tool":"Bash"}')
})

test('on Windows under bash the check always runs', () => {
  const t = setup()
  const r = sh({ ...t.env, OS: 'Windows_NT' }, 'in')
  assert.equal(r.status, 0)
  assert.equal(t.stubRan(), 'in')
})

test('with LCW_HOME unset the gate looks in $HOME/.lcw', () => {
  const t = setup()
  const env = { ...t.env }
  delete env.LCW_HOME
  fs.mkdirSync(path.join(t.home, '.lcw/after'), { recursive: true })
  silentSkip(sh(env))
  assert.equal(t.stubRan(), null)
  fs.writeFileSync(path.join(t.home, '.lcw/after/s1'), '1')
  sh(env, 'fallback')
  assert.equal(t.stubRan(), 'fallback')
})

function marked(...files) {
  const t = setup()
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(t.env.LCW_HOME, file)), { recursive: true })
    fs.writeFileSync(path.join(t.env.LCW_HOME, file), '1')
  }
  return { ...t, env: { ...t.env, CLAUDE_CODE_SESSION_ID: 'me' } }
}
const starts = (t, cmd) => { const r = sh(t.env, 'in', cmd); assert.equal(r.status, 0); assert.equal(r.stderr, ''); return t.stubRan() === 'in' }

test('a session that has its id starts the check for its own markers only', () => {
  assert.equal(starts(marked('after/other', 'tell/other', 'company/me'), command), false)
  assert.equal(starts(marked('after/me'), command), true)
  assert.equal(starts(marked('tell/me'), command), true)
})

test('after an edit the check starts only with company, and never beside the other gate', () => {
  assert.equal(starts(marked('company/other'), editCommand), false)
  assert.equal(starts(marked('company/me'), editCommand), true)
  for (const up of ['after/me', 'tell/me']) assert.equal(starts(marked('company/me', up), editCommand), false, up)
})

test('without a session id, or on Windows, the gate after an edit starts nothing', () => {
  const t = marked('company/me')
  delete t.env.CLAUDE_CODE_SESSION_ID
  assert.equal(starts(t, editCommand), false)
  const w = marked('company/me')
  w.env.OS = 'Windows_NT'
  assert.equal(starts(w, editCommand), false)
})

const written = (file_path, content = 'x') => JSON.stringify({ hook_event_name: 'PostToolUse', tool_input: { file_path, content } })
const told = (r) => {
  assert.equal(r.status, 0)
  assert.equal(r.stderr, '')
  return JSON.parse(r.stdout).hookSpecificOutput.additionalContext
}

test('writing a memory note gets a word from the shell alone', () => {
  const t = setup()
  const out = told(sh(t.env, written(`${t.home}/.claude/projects/p/memory/a note.md`), editCommand))
  assert.match(out, /you wrote a memory note/)
  assert.match(out, /"How to apply"/)
  const config = `${t.dir}/other config`
  assert.match(told(sh({ ...t.env, CLAUDE_CONFIG_DIR: `${config}/` }, written(`${config}/projects/p/memory/a.md`), editCommand)), /memory note/)
  assert.equal(t.stubRan(), null)
})

test('the word on a memory note takes back only what was just added, in every shell, and leaves older notes to the Whip', () => {
  const t = setup()
  const input = written(`${t.home}/.claude/projects/p/memory/a.md`)
  const said = ['/bin/sh', '/bin/bash', '/bin/dash', '/bin/zsh'].filter((shell) => fs.existsSync(shell))
    .map((shell) => told(spawnSync(shell, ['-c', editCommand], { env: t.env, input, encoding: 'utf8' })))
  assert.equal(new Set(said).size, 1, said.join('\n'))
  assert.match(said[0], /what you have just added is a rule about how sessions should work, take that out again and tell the user it belongs in LCW or/)
  assert.match(said[0], /leave an older note alone[^.]*the Whip/)
  assert.doesNotMatch(said[0], /with its line in the index/)
})

test('an edit of anything but a note gets nothing, whatever its content says', () => {
  const t = setup()
  const memory = `${t.home}/.claude/projects/p/memory`
  for (const input of [
    written(`${memory}/MEMORY.md`),
    written(`${memory}/a.txt`),
    written(`${t.home}/repo/memory/a.md`),
    written(`${t.home}/.claude/projects/p/a.md`),
    written('/repo/src/a.js', `"file_path":"${memory}/a.md"`),
    written('/repo/README.md', `see ${memory}/a.md`),
  ]) silentSkip(sh(t.env, input, editCommand))
  assert.equal(t.stubRan(), null)
  silentSkip(sh({ ...t.env, OS: 'Windows_NT' }, written(`${memory}/a.md`), editCommand))
})

test('a note written in company gets one answer that holds both, and the check reads the same input', () => {
  const t = marked('company/me')
  const input = written(`${t.home}/.claude/projects/p/memory/a.md`, 'two\nlines \\ %s')
  const news = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'news "quoted" \\n' } })
  const out = told(sh({ ...t.env, STUB_OUT: `${news}\n` }, input, editCommand))
  assert.match(out, /memory note/)
  assert.ok(out.endsWith('\nnews "quoted" \\n'), out)
  assert.equal(t.stubRan(), input)
  assert.match(told(sh({ ...t.env, STUB_OUT: '' }, input, editCommand)), /memory note/)
})

const edited = (file_path) => JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path, old_string: 'a', new_string: 'b' } })

test('writing or editing a PRODUCT.md, at the root or below, gets the same word in every shell', () => {
  const t = setup()
  const shells = ['/bin/sh', '/bin/bash', '/bin/dash', '/bin/zsh'].filter((shell) => fs.existsSync(shell))
  const said = [written('/repo/PRODUCT.md'), edited('/repo/chat/voice/PRODUCT.md')].flatMap((input) =>
    shells.map((shell) => told(spawnSync(shell, ['-c', editCommand], { env: t.env, input, encoding: 'utf8' }))))
  assert.equal(new Set(said).size, 1, said.join('\n'))
  assert.match(said[0], /only the user's yes changes a PRODUCT\.md/)
  assert.match(said[0], /If not, put it back as it was and ask/)
  assert.match(said[0], /does not say they approved it, put it back and report/)
  assert.match(said[0], /add it only on their yes/)
  assert.match(said[0], /new file, it holds only what they said or approved/)
  assert.equal(t.stubRan(), null)
})

test('a file that only looks like or names a PRODUCT.md gets nothing', () => {
  const t = setup()
  for (const input of [
    written('/repo/MYPRODUCT.md'),
    written('/repo/PRODUCT.md.bak'),
    written('/repo/README.md', 'see /repo/PRODUCT.md'),
    written('/repo/src/a.js', '"file_path":"/repo/PRODUCT.md"'),
  ]) silentSkip(sh(t.env, input, editCommand))
})

test('a PRODUCT.md edited in company gets one answer that holds both', () => {
  const t = marked('company/me')
  const news = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'news' } })
  const out = told(sh({ ...t.env, STUB_OUT: `${news}\n` }, edited('/repo/PRODUCT.md'), editCommand))
  assert.match(out, /PRODUCT\.md/)
  assert.ok(out.endsWith('\nnews'), out)
})

const pwsh = spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0']).error ? null : 'pwsh'

test('PowerShell runs the stub once, prints only its output and exits 0', { skip: !pwsh && 'pwsh not installed' }, () => {
  const t = setup()
  // What Claude Code does to a hook command under PowerShell.
  const ps = command.replaceAll('${CLAUDE_PLUGIN_ROOT}', '${env:CLAUDE_PLUGIN_ROOT}') + '\n; if (-not $?) { if ($LASTEXITCODE -eq 2) { exit 2 } }'
  const r = spawnSync(pwsh, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { env: t.env, input: 'ps-in', encoding: 'utf8' })
  assert.equal(r.status, 0)
  assert.equal(r.stdout, 'stub-out')
  assert.equal(t.stubRan(), 'ps-in')
})
