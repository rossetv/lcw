// What was added to a session's transcript since it was last read, and what a watcher makes of it. Transcripts grow
// to a hundred megabytes and more, so only the new bytes are read.
import fs from 'node:fs'

const MOST_BYTES = 8 * 1024 * 1024 // of one file in one look; after a long pause the older part is passed over

/** The whole lines added to a file after byte `from`, its last `most` bytes at most, and the byte to read from next. A missing file gives none. */
export function added(file, from, most = MOST_BYTES) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const { size } = fs.fstatSync(fd)
    if (size < from) from = 0 // replaced by a shorter one
    const start = Math.max(from, size - most)
    if (size <= start) return { lines: [], next: size }
    const bytes = Buffer.alloc(size - start)
    const got = fs.readSync(fd, bytes, 0, bytes.length, start)
    const end = bytes.lastIndexOf(10, got - 1) + 1
    const lines = bytes.toString('utf8', 0, end).split('\n').filter(Boolean)
    return { lines: start > from ? lines.slice(1) : lines, next: start + end }
  } catch {
    return { lines: [], next: from }
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

/**
 * Gives every whole line of a file, from byte `from` on, to `each` with the byte after it, a few megabytes at a time:
 * a transcript can be longer than the longest string there is. False when the file could not be read to its end.
 */
export function eachLine(file, each, from = 0) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const chunk = Buffer.alloc(4 * 1024 * 1024)
    let rest = Buffer.alloc(0)
    let base = from // the file's byte at the start of `rest`
    for (let got, at = from; (got = fs.readSync(fd, chunk, 0, chunk.length, at)) > 0; at += got) {
      const bytes = Buffer.concat([rest, chunk.subarray(0, got)])
      let start = 0
      for (let end; (end = bytes.indexOf(10, start)) >= 0; start = end + 1) if (end > start) each(bytes.toString('utf8', start, end), base + end + 1)
      rest = Buffer.from(bytes.subarray(start))
      base += start
    }
    return true
  } catch {
    return false
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

const texts = (content) => (typeof content === 'string' ? [content] : (Array.isArray(content) ? content : []).filter((b) => b?.type === 'text').map((b) => String(b.text ?? '')))
const own = (text) => text.replace(/<system-reminder[\s\S]*?<\/system-reminder[^>]*>/g, '').trim()

/** The person's own words in a transcript row: typed, sent while Claude worked, picked in a dialog or pressed on LCW's box. */
export function personSaid(row) {
  const sent = row.type === 'attachment' && row.attachment?.type === 'queued_command' ? row.attachment : null
  const kind = (sent ?? row).origin?.kind
  if (row.type === 'user' && row.toolUseResult?.answers && typeof row.toolUseResult.answers === 'object') {
    return Object.entries(row.toolUseResult.answers).map(([asked, answer]) => `(asked "${asked}") ${answer}`)
  }
  if (kind === 'human' || kind === 'bridge') return texts(sent ? sent.prompt : row.message?.content).map(own).filter((t) => t && !t.startsWith('<'))
  if (kind === 'plugin' && row.type === 'user') {
    if (row.origin.name === 'lcw' && row.origin.asUser) return texts(row.message?.content).map(own).filter(Boolean)
    return texts(row.message?.content).map(own).filter((t) => /\bLCW: the person (answered|pressed)\b/.test(t)).map((t) => t.slice(t.indexOf('LCW: ')))
  }
  return []
}

/** What Claude told the person in a row of the main conversation. */
export const claudeSaid = (row) => (row.type === 'assistant' ? texts(row.message?.content).map((t) => t.trim()).filter(Boolean) : [])

/** The shell commands a row starts: [{ id, command }]. */
export const commandsOf = (row) => (row.type === 'assistant' && Array.isArray(row.message?.content) ? row.message.content : [])
  .filter((b) => b?.type === 'tool_use' && typeof b.input?.command === 'string').map((b) => ({ id: b.id, command: b.input.command }))

/** The tool results a row holds: [{ id, text }]. */
export const resultsOf = (row) => (row.type === 'user' && Array.isArray(row.message?.content) ? row.message.content : [])
  .filter((b) => b?.type === 'tool_result').map((b) => ({ id: b.tool_use_id, text: texts(b.content).join('\n') }))

/**
 * A command without its here-documents and quoted strings, whose words may only speak of a flag or a loop. What a
 * shell is given to run (bash -c '...') is a command itself, so it stays.
 */
export const bare = (command) => command
  .replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?(?:\n[ \t]*\2(?=\s|$)|$)/g, '$3')
  .replace(/\b((?:ba|z|da)?sh\s+-\w*c)\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)")/g, (_, shell, single, double) => `${shell} ; ${single ?? double.replace(/\\(["$`\\])/g, '$1')} ;`)
  .replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, '""')

/** Whether a command, as bare gives it, waits: it sleeps, or loops until something changes. */
export const waits = (command) => /(^|[\s;&|(])sleep\s+["$\d.]/.test(command) || /(^|[\s;&|(])until\s[\s\S]*\bdo\b/.test(command)
