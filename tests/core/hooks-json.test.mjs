import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const { hooks } = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../hooks/hooks.json', import.meta.url)), 'utf8'))
const scripts = (event, matcher) => hooks[event].filter((group) => group.matcher === matcher).flatMap((group) => group.hooks.map((h) => /scripts\/([\w-]+\.mjs)/.exec(h.command)[1]))

test('a prompt starts one LCW process', () => {
  assert.deepEqual(hooks.UserPromptSubmit.flatMap((group) => group.hooks.map((h) => h.command)), ['node "${CLAUDE_PLUGIN_ROOT}/scripts/hook-limit.mjs"'])
})

test('before a shell command the publishing check runs, and ends long before Claude Code would give up on it', () => {
  const [group, ...others] = hooks.PreToolUse.filter((g) => g.matcher === 'Bash|Monitor')
  assert.equal(others.length, 0)
  assert.match(group.hooks[0].command, /hook-publish\.sh/)
  assert.equal(group.hooks[0].timeout, 60)
})

test('before a tool call the agent gate and the question hook stay', () => {
  assert.deepEqual(scripts('PreToolUse', 'Agent|Task'), ['hook-agent-gate.mjs'])
  assert.deepEqual(scripts('PreToolUse', 'AskUserQuestion'), ['hook-activity.mjs'])
})

test('after a tool call a shell gate starts Node only when something is to be told, and a failed call is counted', () => {
  const [post] = hooks.PostToolUse
  assert.equal(post.matcher, '*')
  assert.deepEqual(scripts('PostToolUse', '*'), ['hook-limit.mjs'])
  assert.deepEqual(scripts('PostToolUse', 'Edit|Write|NotebookEdit'), ['hook-limit.mjs'])
  // only a message sent starts the script that writes it down
  assert.deepEqual(scripts('PostToolUse', 'SendMessage'), ['hook-message.mjs'])
  assert.deepEqual(hooks.PostToolUseFailure.flatMap((group) => group.hooks.map((h) => h.command)), ['node "${CLAUDE_PLUGIN_ROOT}/scripts/hook-activity.mjs"'])
})

test('an agent of any type is told something at its start', () => {
  assert.deepEqual(scripts('SubagentStart', undefined), ['hook-agent-start.mjs'])
})

test('the person\'s words come back by a hook of their own, only after a compaction', () => {
  assert.deepEqual(scripts('SessionStart', 'compact'), ['hook-words.mjs'])
})
