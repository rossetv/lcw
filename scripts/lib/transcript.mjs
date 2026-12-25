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

// what Claude Code itself writes into a message, by name: anything else in angle brackets is the person's
const WRAPPERS = 'system-reminder|task-notification|local-command-(?:stdout|stderr|caveat)|bash-(?:input|stdout|stderr)|command-(?:name|message|args)|user-prompt-submit-hook|ide_\\w+|(?:cross-session|agent|teammate)-message'
const WRAPPED = new RegExp(`^\\s*<(${WRAPPERS})\\b[^>]*>(?:[\\s\\S]*?</\\1\\b[^>]*>|[\\s\\S]*$)`)
export const PASTE_STARTS = '[pasted text: '
const PASTE_ENDS = '[end of pasted text]'
export const PASTES = /\[pasted text: [\s\S]*? \[end of pasted text\]/g

/** A paste marked as one, so that no quote is found in it. */
export const asPasted = (text) => `${PASTE_STARTS}${text.trim().replaceAll(PASTE_ENDS, '(end of pasted text)')} ${PASTE_ENDS}`

/** A message without what Claude Code wrote into it, with each paste marked as one: it is theirs, but not proof that they said it. */
function own(text) {
  let out = ''
  let rest = text
  const typed = (part) => {
    let t = part.replace(/<system-reminder[\s\S]*?<\/system-reminder[^>]*>/g, '')
    while (!out.trim() && WRAPPED.test(t)) t = t.replace(WRAPPED, '')
    out += t
  }
  for (let open; (open = /<pasted_content id="([^"]*)">/.exec(rest));) {
    typed(rest.slice(0, open.index))
    rest = rest.slice(open.index + open[0].length)
    // the end that names this paste comes first: the paste may hold such a tag itself
    const end = [`</pasted_content id="${open[1]}">`, '</pasted_content>'].find((e) => rest.includes(e))
    const at = end ? rest.indexOf(end) : rest.length
    out += asPasted(rest.slice(0, at))
    rest = rest.slice(at + (end?.length ?? 0))
  }
  typed(rest)
  return out.trim()
}

// the boxes' own sentences, each giving the button and the question in the parts that make them up
const BOXES = [
  /the person pressed "([\s\S]+)" on (the box for the run [\s\S]+?) \([\w-]+\)(, which was paused at the usage mark)/,
  /the person pressed (Resume) on (the box for the unfinished run [\s\S]+?) \([\w-]+\)( of this repository)/,
  /the person pressed (Fix it) on (the box saying their spend check is failing[\s\S]*? times in a row)/,
  /the person pressed (Discuss it) on (LCW's cleanup box for this repository)/,
]
const STOPPED = /^(Stop that work)\. An outside check has said this twice \([\w-]+\): "([\s\S]*)" Stop it now, and tell me what you stopped\.$/

/** What a press on LCW's box was, from the prompt LCW made of it: the button, the question it answered and the kind of box. */
function pressOf(text) {
  const answered = /answered ask \d+(?: of the run [\s\S]*?\))?, "([\s\S]*)", by pressing an option on LCW's box: "([\s\S]*)"\. LCW has recorded/.exec(text)
  if (answered) return { text: answered[2], question: answered[1], box: 'ask' }
  for (const box of BOXES) {
    const found = box.exec(text)
    if (found) return { text: found[1], question: found.slice(2).join(''), box: 'other' }
  }
  // a label or a question may hold `" on ` itself: with two of them nobody can say where the label ends
  const quoted = text.split('" on ').length === 2 && /the person pressed "([\s\S]+)" on ([\s\S]+?)\.?$/.exec(text)
  if (quoted) return { text: quoted[1], question: quoted[2], box: 'other' }
  return { text, question: '', box: 'other' }
}

/**
 * The person's own words in one transcript row, typed, sent while Claude worked, picked in a dialog or pressed on LCW's
 * box, each as { text, pressed, question }, what they pasted marked in the text. A dialog's come with what it offered, a press on LCW's box with the kind of
 * box: 'ask', 'other', or 'reply' where the row holds only the button. A plugin's prompt counts only as LCW's own report of a press.
 */
export function saidIn(row) {
  if (row.isSidechain) return []
  const answers = row.type === 'user' ? row.toolUseResult?.answers : null
  if (answers && typeof answers === 'object') {
    const asked = Array.isArray(row.toolUseResult.questions) ? row.toolUseResult.questions : []
    return Object.entries(answers).map(([question, answer]) => {
      const options = asked.find((q) => q.question === question)?.options ?? []
      const labels = options.map((o) => o.label)
      // several picks come joined; words typed instead of a pick match no label
      const pressed = labels.includes(answer) || String(answer).split(', ').every((a) => labels.includes(a))
      return { text: String(answer), pressed, question, offered: options.map((o) => `${o.label} ${o.description ?? ''}`).join(' ') }
    })
  }
  const sent = row.type === 'attachment' && row.attachment?.type === 'queued_command' ? row.attachment : null
  if (!sent && row.type !== 'user') return []
  const origin = (sent ?? row).origin
  const parts = texts(sent ? sent.prompt : row.message?.content)
  if (origin?.kind === 'human' || origin?.kind === 'bridge') {
    // a slash command with words after it is the person's own request, though it arrives wrapped in tags
    const raw = parts.join('\n')
    const name = /<command-name>([^<]*)<\/command-name>/.exec(raw)?.[1]
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(raw)?.[1].trim()
    if (name && args && raw.trimStart().startsWith('<command-')) return [{ text: `${name} ${own(args)}`, pressed: false }]
    return parts.map(own).filter(Boolean).map((text) => ({ text, pressed: false }))
  }
  if (origin?.kind !== 'plugin' || origin.name !== 'lcw') return []
  if (origin.asUser) {
    return parts.map(own).filter(Boolean).map((text) => {
      const [, button, question] = STOPPED.exec(text) ?? []
      return button ? { text: button, pressed: true, question, box: 'other' } : { text, pressed: true, question: '', box: 'reply' }
    })
  }
  // Claude Code puts a line of its own above a plugin's prompt; anywhere else the words only speak of a press
  return parts.map((t) => own(t).replace(/^The lcw plugin sent a message:\s*/, '')).filter((t) => /^LCW: the person (answered|pressed)\b/.test(t)).map((t) => ({ ...pressOf(t), pressed: true }))
}

/** The same as texts alone, an answer with the question it was given to. */
export const personSaid = (row) => saidIn(row).map(withQuestion)
export const withQuestion = ({ text, question }) => (question ? `(asked "${question}") ${text}` : text)

/** What the person said in one line of a transcript, as saidIn gives it, each with its time (epoch ms) and the folder the session was in. */
export function saidOn(line) {
  if (!line.includes('"origin"') && !line.includes('"answers"')) return []
  try {
    const row = JSON.parse(line)
    const at = Date.parse(row.timestamp)
    return at ? saidIn(row).map((s) => ({ ...s, at, cwd: row.cwd })) : []
  } catch {
    return []
  }
}

/** Gives everything the person said in a transcript to `each`, oldest first. False when the file could not be read to its end. */
export const eachSaid = (file, each) => eachLine(file, (line) => { for (const s of saidOn(line)) each(s) })

const plain = (text) => String(text).toLowerCase().replace(/['’‘`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** The same length as the text, with each paste one long word that no quote holds. */
export const typedOnly = (text) => text.replace(PASTES, (paste) => ` ${'x'.repeat(paste.length - 2)} `)
const partsOf = (quote) => String(quote).split(/\.{3,}|…/).map(plain).filter(Boolean)
// LCW's box starts an answer with the ask's number, and a sweep asks for one behind its question's: neither is a word of it
const NUMBERED = /^\s*(?:your call on q\d+|\d+):\s+/i
const answersIn = (text) => (NUMBERED.test(text) ? text.split(/\s+(?=\d+:\s)/).map((part) => part.replace(NUMBERED, '')) : [])

/**
 * A test of what the person said (as saidIn gives it) for a quote, whatever its case, spaces, line breaks and
 * punctuation, with "..." for words left out. Under three words only the whole message, or the label of a press, counts, since a "yes" or "go"
 * stands in many, and never words the person only pasted. With `answers`, to look up an answer and never an approval,
 * an answer behind its number counts as a whole message. To `search`, any part of the message or its question will do.
 */
export function matcher(quote, { search = false, answers = false } = {}) {
  const parts = partsOf(quote)
  const short = parts.join(' ').split(' ').length < 3
  const inOrder = (text, edge) => {
    let from = 0
    return parts.every((p) => {
      const i = text.indexOf(`${edge}${p}${edge}`, from)
      from = i + p.length + edge.length
      return i >= 0
    })
  }
  if (search) {
    const even = (text) => String(text).toLowerCase().replace(/\s+/g, ' ')
    const asked = even(quote).trim()
    return ({ text, question = '' }) => [text, question].some((t) => even(t).includes(asked) || (parts.length > 0 && inOrder(plain(t), '')))
  }
  return ({ text, pressed }) => {
    // a report of a press that could not be taken apart holds LCW's words beside the button
    if (!parts.length || (pressed && text.startsWith('LCW: the person '))) return false
    // a press is its label, with what it means after a colon
    if (short) {
      const typed = text.replace(PASTES, ' ')
      return [typed, ...(answers ? answersIn(typed) : []), ...(pressed ? [text.split(': ')[0]] : [])].some((t) => plain(t) === parts.join(' '))
    }
    return inOrder(` ${plain(typedOnly(text))} `, ' ')
  }
}

/** The most of one message that is kept with an answer. */
export const LONGEST = 20_000
const ITEM = /^(?:\s*(?:[-*+•]|\w{1,3}[.)])\s|\s{2,}\S|\t)/
const leftOut = (n) => `[... ${n} characters left out ...]`

/**
 * A message, whole up to `most` characters. Of a longer one, the paragraph or list round each place the quote stands,
 * with the lines that head it, since "never do any of these:" turns round what stands under it; what is left out is said.
 */
export function around(text, quote, most = LONGEST) {
  if (text.length <= most) return text
  const lines = []
  for (let from = 0; from <= text.length;) {
    const end = text.indexOf('\n', from)
    const to = end < 0 ? text.length : end
    const line = text.slice(from, to)
    lines.push({ from, to, empty: !line.trim(), item: ITEM.test(line), indent: line.search(/\S|$/), heads: /:\s*$|^#/.test(line) })
    from = to + 1
  }
  const at = (i) => lines.findLastIndex((l) => l.from <= i)
  const ranges = []
  const found = placesOf(typedOnly(text), partsOf(quote)).slice(-4)
  if (!found.length) ranges.push([0, most / 2], [text.length - most / 2, text.length])
  for (const [from, to] of found) {
    const [first, last] = [at(from), at(to - 1)]
    const heads = headsOf(lines, first)
    let [a, b] = [heads.at(-1) ?? first, last]
    // the whole paragraph, and one more on each side
    const next = (i, step) => { while (lines[i + step] && !lines[i + step].empty) i += step; return i }
    const over = (i, step) => { let j = i; while (lines[j + step]?.empty) j += step; return lines[j + step] ? next(j + step, step) : i }
    a = over(next(a, -1), -1)
    b = next(b, 1)
    for (let more = over(b, 1); more !== b && lines[last].item && lines[more].item; more = over(b, 1)) b = more
    b = over(b, 1)
    const room = most / found.length
    if (lines[b].to - lines[a].from <= room) { ranges.push([lines[a].from, lines[b].to]); continue }
    // too long itself: the heads, and as much round the quote as there is room for
    let left = room
    for (const h of heads) {
      const head = [Math.max(lines[h].from, lines[h].to - room / 8), lines[h].to]
      ranges.push(head)
      left -= head[1] - head[0]
      if (left < room / 2) break
    }
    const start = Math.round(from - left * 0.6)
    const cut = [start > lines[a].from && text.slice(start, from).search(/\s\S/), text.slice(to, start + left).search(/\s\S*$/)] // between words
    ranges.push([Math.max(lines[a].from, start + Math.max(cut[0], 0)), start + left < lines[b].to && cut[1] >= 0 ? to + cut[1] : Math.min(lines[b].to, Math.max(start, 0) + left)])
  }
  let [out, done] = ['', 0]
  for (const [from, to] of ranges.map((r) => r.map(Math.round)).sort((x, y) => x[0] - y[0])) {
    if (to <= done) continue
    const gap = text.slice(done, Math.max(from, done))
    out += gap.trim() ? `${out && '\n'}${leftOut(gap.length)}\n` : gap
    out += text.slice(Math.max(from, done), to)
    done = to
  }
  return done < text.length ? `${out}\n${leftOut(text.length - done)}` : out
}

/** Where the parts of a quote stand in a text, one after another: [[from, to]]. */
function placesOf(text, parts) {
  const words = [...text.matchAll(/[\p{L}\p{N}'’‘`]+/gu)].map((m) => ({ word: plain(m[0]), from: m.index, to: m.index + m[0].length })).filter((w) => w.word)
  const wanted = parts.map((p) => p.split(' '))
  const places = []
  for (let i = 0; wanted.length && i < words.length; i++) {
    let [k, start] = [i, -1]
    const whole = wanted.every((part, n) => {
      const here = (j) => part.every((w, x) => words[j + x]?.word === w)
      if (n) while (k < words.length && !here(k)) k++
      if (!here(k)) return false
      if (!n) start = k
      k += part.length
      return true
    })
    if (whole) { places.push([words[start].from, words[k - 1].to]); i = k - 1 }
  }
  return places
}

/** The lines above one that head it, the nearest first: a list's opening line, a line it is set in under, a title or one that ends in a colon. */
function headsOf(lines, i) {
  const heads = []
  let { indent, item } = lines[i]
  for (let above = i - 1, near = true; above >= 0 && heads.length < 6; above--) {
    const l = lines[above]
    if (l.empty) continue
    if (l.indent < indent || (item && !l.item) || (near && l.heads && !item)) {
      heads.push(above)
      ;({ indent, item } = l)
      near = true
    } else if (!item) near = false
    if (!indent && !item && !near) break
  }
  return heads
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
