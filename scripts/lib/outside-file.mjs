// The facts an outside reader is given about a run or a session, put together with no model.
export function buildFile({ run, sessionId, repoRoot, now = Date.now(), points = [] }) {
  return { text: '', about: { messages: 0, pressed: 0, leftOut: [] } }
}

export function findWords(repoRoot, quote) {
  return null
}

export function latestWords({ transcript, room }) {
  return ''
}
