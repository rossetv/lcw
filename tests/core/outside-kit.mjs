// What the tests of the outside check share: a run of their own and a stand-in for claude.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmp, makeRepo } from './helpers.mjs'
import { check, placeOf, runAt } from '../../scripts/lib/outside.mjs'

export const HOUR = 3600_000
const read = (file) => fs.readFileSync(file, 'utf8')
export const until = async (what) => {
  for (let i = 0; i < 500; i++) { if (what()) return; await new Promise((done) => setTimeout(done, 20)) }
  assert.fail('it did not happen in time')
}

// Stands in for claude: keeps what it was given, and prints what it was told to. A shell script starts far faster than Node.
const CLAUDE = `#!/bin/sh
D=$(dirname "$0")
[ "$1" = --version ] && exec cat "$D/version"
G="$D/got.$(ls "$D" | grep -c '^got')"
mkdir "$G"; for a in "$@"; do printf '%s\\0' "$a"; done > "$G/args"; env > "$G/env"; ls -A > "$G/files"; cat > "$G/input"
. "$D/reply.sh"
cat "$D/reply"
exit $CODE
`

/** A run at work with an LCW home, a Claude folder and a stand-in for claude of its own; the tests of one file run one after another. */
export function world(state = {}) {
  const repo = makeRepo()
  const home = `${tmp('lcw')}/.lcw`
  const bin = tmp('claude-bin')
  fs.writeFileSync(`${bin}/claude`, CLAUDE, { mode: 0o755 })
  Object.assign(process.env, { LCW_HOME: home, CLAUDE_CONFIG_DIR: tmp('claude'), CLAUDE_CODE_EXECPATH: `${bin}/claude` })
  const dir = `${home}/repos/kites/runs/r1`
  fs.mkdirSync(dir, { recursive: true })
  const save = (more) => fs.writeFileSync(`${dir}/state.json`, JSON.stringify({ id: 'r1', status: 'running', repoRoot: repo, driver: 's1', createdAt: Date.now() - HOUR, ...state, ...more }))
  save()
  const work = (text) => fs.appendFileSync(`${dir}/ledger.md`, `- ${new Date().toISOString()} ${text}\n`)
  work('run started: Kites')
  const run = runAt(dir)
  const place = placeOf({ run })
  const says = (reply) => {
    const { text, error, raw, code = 0, ms = 0, version = '2.1.353' } = typeof reply === 'string' ? { text: reply } : reply
    fs.writeFileSync(`${bin}/version`, `${version} (Claude Code)\n`)
    fs.writeFileSync(`${bin}/reply`, raw ?? JSON.stringify({ type: 'result', subtype: 'success', is_error: !!error, result: text, total_cost_usd: 0.25 }))
    fs.writeFileSync(`${bin}/reply.sh`, `CODE=${code}\n${ms ? `sleep ${ms / 1000}` : ''}\n`)
  }
  says('It all makes sense.')
  return {
    run, repo, home, save, work, says, who: { run, sessionId: 's1' },
    got: () => fs.readdirSync(bin).filter((f) => f.startsWith('got.')).sort((a, b) => a.slice(4) - b.slice(4)).map((f) => ({
      args: read(`${bin}/${f}/args`).split('\0').slice(0, -1), env: read(`${bin}/${f}/env`).match(/^\w+(?==)/gm), files: read(`${bin}/${f}/files`), input: read(`${bin}/${f}/input`),
    })),
    record: () => JSON.parse(read(`${place}/outside.json`)),
    keep: (record) => { fs.mkdirSync(place, { recursive: true }); fs.writeFileSync(`${place}/outside.json`, JSON.stringify(record)) },
    ledger: () => read(`${dir}/ledger.md`).split('\n').filter((l) => /^- \S+ (outside|no outside)/.test(l)),
    file: (n) => read(`${place}/${n}.file.md`),
    /** A check that ends with these words, after some new work. */
    reading: async (text) => { work('task 1: done'); says(text); return check({ run, sessionId: 's1', wait: true }) },
    /** The person writes this, in a session of this repository or of another folder. */
    typed: (text, { at = '2026-03-01T10:00:00Z', session = 's1', cwd = repo, origin = { kind: 'human' } } = {}) => {
      const project = `${process.env.CLAUDE_CONFIG_DIR}/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}`
      fs.mkdirSync(project, { recursive: true })
      fs.appendFileSync(`${project}/${session}.jsonl`, `${JSON.stringify({ type: 'user', cwd, timestamp: at, origin, message: { content: text } })}\n`)
    },
  }
}
