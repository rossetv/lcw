// After a session sends another one a message: where both are on a goal, the message goes into that goal's log of
// direct messages. It prints nothing and stops nothing, whatever fails.
import fs from 'node:fs'

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'))
  const { logMessage } = await import('./lib/message-log.mjs')
  logMessage(input)
} catch {}
