#!/usr/bin/env node
// Looks up a GitHub repository's visibility with gh and records it in LCW's home; started in the background by the
// session-start hook so a session never waits on the network. A failed lookup keeps the last answer and notes when it failed.
import { execFile } from 'node:child_process'
import { home, readJson, writeJson } from './lib/store.mjs'

const name = process.argv[2]
if (name) {
  execFile('gh', ['repo', 'view', name, '--json', 'visibility', '--jq', '.visibility'], { encoding: 'utf8', timeout: 10_000 }, (err, out) => {
    try {
      const file = `${home()}/visibility.json`
      const cache = readJson(file) ?? {}
      const visibility = err ? '' : String(out).trim().toUpperCase()
      const ok = visibility === 'PUBLIC' || visibility === 'PRIVATE'
      writeJson(file, { ...cache, [name]: ok ? { visibility, at: Date.now() } : { ...cache[name], failedAt: Date.now() } })
    } catch {}
  })
}
