// The conversation's size read from its transcript, where LCW's status line has not just saved it: the record is the one
// that status line saves, without the window, which a transcript does not hold.
import { contextFile } from '../../lib/key.mjs'
import { home, readJson, writeJson } from './store.mjs'
import { added } from './transcript.mjs'

const TAIL_BYTES = 256 * 1024
const FRESH_MS = 10 * 60000 // as long as lcw checkpoint trusts a record

/** Records what the main conversation's last request held, unless one of its ids has a fresh record with its window. */
export function keepSize(input, ids, now = Date.now()) {
  try {
    if (input.agent_id || !input.transcript_path) return
    const fresh = (id) => { const c = readJson(contextFile(home(), id)); return c?.window > 0 && now - c.at >= 0 && now - c.at < FRESH_MS }
    if (ids.some(fresh)) return
    const { lines } = added(input.transcript_path, 0, TAIL_BYTES)
    for (let i = lines.length - 1; i >= 0; i--) {
      let line
      try { line = JSON.parse(lines[i]) } catch { continue }
      if (!line || line.isSidechain) continue
      // what was answered before a compaction is no longer held
      if (line.subtype === 'compact_boundary') return
      const usage = line.type === 'assistant' ? line.message?.usage : null
      const tokens = Number(usage?.input_tokens ?? 0) + Number(usage?.cache_creation_input_tokens ?? 0) + Number(usage?.cache_read_input_tokens ?? 0)
      if (!(tokens > 0)) continue
      for (const id of ids) writeJson(contextFile(home(), id), { tokens, at: now })
      return
    }
  } catch {}
}
