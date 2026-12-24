#!/usr/bin/env node
// The detached process of an outside reading: it outlives the command, and the session, that started it.
//   reader.mjs read <run folder or ''> <session id> <n> <kill ms>
//   reader.mjs judge <run folder or ''> <session id> <point> <when it was answered> <kill ms>
import { judgePoint, readNow, runAt } from '../lib/outside.mjs'

const [what, dir, sessionId, ...rest] = process.argv.slice(2)
const who = { run: dir ? runAt(dir) : null, sessionId }
try {
  if (what === 'read') await readNow({ ...who, n: Number(rest[0]), killMs: Number(rest[1]) })
  else if (what === 'judge') await judgePoint({ ...who, id: rest[0], at: rest[1], killMs: Number(rest[2]) })
} catch {} // the next command that looks finds its process gone, and records that
