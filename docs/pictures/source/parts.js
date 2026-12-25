// Shapes that several pictures share and the kit lacks. Loaded after kit.js and style.js. No colour, font or corner is
// written here: they are asked for by the names style.js gives them.
//
//   cornerMascot()                                  the small still mascot at the top right: once in every picture
//   mascot(x, y, width, { face })                   the mascot; its height is nine tenths of its width. Faces: '••' '^^' '--' '●●'
//   terminal([x, y], rows, { title, cols, padding })  a terminal window with LCW's rows in it, each a list of spans
//                                                   { t, c, bg, b, r }, as captures.js has them; returns its box, for
//                                                   story(). Without cols it is as wide as its widest row
//   terminalSize(count, { cols, padding })          [width, height] of a window with that many rows
//   terminalWindow([x, y, w, h], title, { padding })  the window alone; returns [x, y] where its first row goes
//   terminalRows(x, y, rows, { cols })              rows alone, in a window drawn by terminalWindow(); returns the y under them
//   pullRequest([x, y, w, h], { repo, title, state, sections })  a pull request's page. state: 'Draft' 'Open' 'Merged'.
//                                                   A section is { name, text } or { name, height }; returns each one's
//                                                   free box [x, y, w, h], to draw in
//   pill(x, y, 'Draft', { color, icon })            a small solid mark, 22 high; returns its width
//   usageBar([x, y, width], 42, { color })          how much of the week is used, 8 high, with the line at the mark; 0 is
//                                                   an empty, dashed one: nothing is known
//   pointer(x, y)                                   the mouse's arrow, its tip at [x, y]
//   sideLabel(x, y, 'words')                        words set upright into a line that runs up a side, centred on [x, y]
//
// A terminal cell is 8 wide and 18 high, so 92 columns are 736 wide, and 768 with the window's padding of 16.

// Kept to itself, so that a page may use any name but those of the calls above.
;(() => {
const CELL = 8, ROW = 18, TITLE_BAR = STYLE.window.bar, DOT = STYLE.window.dot

// ---- glyphs a reader's font may lack, drawn on a cell of 8 by 18. Only M L Q C Z, so that every number is an x or a y.
const disc = (x, y, r) => { const k = r * 0.5523; return `M${x} ${y - r}C${x + k} ${y - r} ${x + r} ${y - k} ${x + r} ${y}C${x + r} ${y + k} ${x + k} ${y + r} ${x} ${y + r}C${x - k} ${y + r} ${x - r} ${y + k} ${x - r} ${y}C${x - r} ${y - k} ${x - k} ${y - r} ${x} ${y - r}Z` }
const block = (x, y, a, b) => `M${x} ${y}L${a} ${y}L${a} ${b}L${x} ${b}Z`
const FILLED = {
  '▰': 'M2.1 5.4L7.7 5.4L6 12.6L.4 12.6Z', '◆': 'M4 4.8L7.8 9L4 13.2L.2 9Z', '●': disc(4, 9, 3), '•': disc(4, 9, 1.7),
  '★': 'M4 4.8L5.1 7.7L8 7.9L5.7 9.8L6.5 12.8L4 11.1L1.5 12.8L2.3 9.8L0 7.9L2.9 7.7Z', '▲': 'M4 5.4L7.6 12.2L.4 12.2Z',
  '▸': 'M2 5.2L6.8 9L2 12.8Z', '▾': 'M.8 6.8L7.2 6.8L4 11.8Z', '▼': 'M.4 6L7.6 6L4 12.6Z', '▮': block(2, 5, 6, 13),
  '⚑': 'M1 3.8L2.2 3.8L2.2 4.6L7.6 7.2L2.2 9.8L2.2 14L1 14Z', '♛': 'M.2 5.6L2.4 8.4L4 4.4L5.6 8.4L7.8 5.6L7 13L1 13Z',
  '▌': block(0, 0, 4, 18), '▐': block(4, 0, 8, 18), '▖': block(0, 9, 4, 18), '▗': block(4, 9, 8, 18),
  '▟': 'M4 0L8 0L8 18L0 18L0 9L4 9Z', '▙': 'M0 0L4 0L4 9L8 9L8 18L0 18Z',
  ...Object.fromEntries([...'▁▂▃▄▅▆▇█'].map((g, i) => [g, block(0.6, 15 - (i + 1) * 1.6, 7.4, 15)])),
}
const LINED = {
  '▱': 'M2.4 5.9L7.1 5.9L5.7 12.1L1 12.1Z', '○': disc(4, 9, 2.7), '◈': 'M4 4.8L7.8 9L4 13.2L.2 9ZM4 8L5 9L4 10L3 9Z',
  '✓': 'M.9 9.4L3.1 12L7.1 5.8', '›': 'M2.6 5.4L5.8 9L2.6 12.6', '→': 'M.5 9L7.4 9M4.7 6.2L7.4 9L4.7 11.8',
  '─': 'M0 9L8 9', '│': 'M4 0L4 18', '├': 'M4 0L4 18M4 9L8 9', '┤': 'M4 0L4 18M0 9L4 9',
  '╭': 'M8 9Q4 9 4 13L4 18', '╮': 'M0 9Q4 9 4 13L4 18', '╰': 'M8 9Q4 9 4 5L4 0', '╯': 'M0 9Q4 9 4 5L4 0',
}
// A creature's face, only where the cell is part of its body: elsewhere these are letters.
const FACE_LINED = {
  '-': 'M2.2 9L5.8 9', '^': 'M1.8 10.2L4 7.6L6.2 10.2', 'ω': 'M1 8Q1 10.8 2.5 10.8Q4 10.8 4 8.8Q4 10.8 5.5 10.8Q7 10.8 7 8',
  'o': disc(4, 9, 1.7), '>': 'M2.4 6.8L5.6 9L2.4 11.2', '<': 'M5.6 6.8L2.4 9L5.6 11.2', '*': 'M4 6.6L4 11.4M2 7.8L6 10.2M6 7.8L2 10.2',
  'T': 'M2 7L6 7M4 7L4 11.4', 'ó': 'M3.2 6.8L6 5.4M5.7 10Q5.7 11.7 4 11.7Q2.3 11.7 2.3 10Q2.3 8.3 4 8.3Q5.7 8.3 5.7 10',
  'ò': 'M4.8 6.8L2 5.4M5.7 10Q5.7 11.7 4 11.7Q2.3 11.7 2.3 10Q2.3 8.3 4 8.3Q5.7 8.3 5.7 10',
}
/** A path of the tables above, moved to [x, y] and scaled. */
const placed = (d, x, y, scale = 1) => { let i = 0; return d.replace(/-?[\d.]+/g, (n) => +((i++ % 2 ? y : x) + n * scale).toFixed(2)) }
const own = (name) => (name in STYLE.terminal || name in STYLE.mascot ? name : stop(`no colour "${name}" among LCW's own in style.js`))
/** Draws once in a colour, or twice for a mixed one: 'a@60/b' is 60% of a over b, and 'a@60' over what is behind it. */
function inOwn(colour, draw) {
  const [name, mix] = String(colour).split('@'), [level, under] = (mix ?? '').split('/')
  if (under) draw(own(under), '')
  draw(own(name), mix ? ` opacity="${level / 100}"` : '')
}

// ---- the terminal
const cellsOf = (spans) => spans.reduce((n, s) => n + [...s.t].length, 0)
function paintRow(x, y, spans) {
  let at = x
  const cells = spans.map((s) => { const from = at; at += [...s.t].length * CELL; return { ...s, x: from, w: at - from } })
  // Neighbours on one ground are one box, so that no seam shows and a text is measured against all of it.
  const grounds = []
  for (const s of cells) {
    if (!s.bg) continue
    const last = grounds.at(-1)
    if (last && last.bg === s.bg && last.x + last.w === s.x) last.w += s.w
    else grounds.push({ bg: s.bg, x: s.x, w: s.w })
  }
  for (const g of grounds) inOwn(g.bg, (name, seen) => put(`<rect x="${g.x}" y="${y}" width="${g.w}" height="${ROW}" class="t-${name}"${seen}/>`))
  for (const s of cells) {
    const onBody = s.bg in STYLE.mascot, filled = [], lined = []
    let words = [], from = 0
    const say = () => {
      const all = words.join('')
      words = []
      // A run of spaces would be drawn as one, so what stands between two of them is a text of its own.
      for (const m of all.matchAll(/\S+(?: \S+)*/g)) {
        const n = [...m[0]].length, start = s.x + (from + [...all.slice(0, m.index)].length) * CELL
        inOwn(s.c ?? 'text', (name, seen) => put(`<text x="${start}" y="${y + 13.4}" textLength="${n * CELL}" class="f-term${s.b ? 'bold' : ''} t-${name}"${seen}>${escaped(m[0])}</text>`))
      }
    };
    [...s.t].forEach((ch, i) => {
      const line = LINED[ch] ?? (onBody ? FACE_LINED[ch] : undefined)
      if (!line && !FILLED[ch]) { if (!words.length) from = i; words.push(ch); return }
      say()
      if (line) lined.push(placed(line, s.x + i * CELL, y))
      else filled.push(placed(FILLED[ch], s.x + i * CELL, y))
    })
    say()
    if (filled.length) inOwn(s.c ?? 'text', (name, seen) => put(`<path d="${filled.join('')}" class="t-${name}"${seen}/>`))
    // Neighbouring pieces of a frame are one line.
    if (lined.length) inOwn(s.c ?? 'text', (name, seen) => put(`<path d="${lined.join('').replace(/(?:M([\d.]+) ([\d.]+)L[\d.]+ \2)(?:M[\d.]+ \2L([\d.]+) \2)+/g, 'M$1 $2L$3 $2')}" class="ts-${name}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"${seen}/>`))
  }
}
const split = (row) => { const cut = row.findIndex((s) => s.r); return cut < 0 ? [row, []] : [row.slice(0, cut), row.slice(cut)] }
/** The cells a row takes: its two groups stand at least two apart, as LCW's own painter has them. */
const cellsOfRow = (row) => { const [left, right] = split(row); return cellsOf(left) + cellsOf(right) + (right.length ? 2 : 0) }
const widest = (rows) => Math.max(...rows.map(cellsOfRow))
function terminalRows(x, y, rows, { cols = widest(rows) } = {}) {
  rows.forEach((row, i) => {
    if (cellsOfRow(row) > cols) stop(`row ${i + 1} takes ${cellsOfRow(row)} columns, and its window has ${cols}`)
    const [left, right] = split(row)
    paintRow(x, y + i * ROW, left)
    if (right.length) paintRow(x + (cols - cellsOf(right)) * CELL, y + i * ROW, right)
  })
  const under = y + rows.length * ROW
  lowest = Math.max(lowest, under)
  return under
}
function terminalSize(count, { cols = 92, padding = 16 } = {}) { return [cols * CELL + 2 * padding, TITLE_BAR + count * ROW + 2 * padding - 6] }
function terminalWindow([x, y, w, h], title = '', { padding = 16 } = {}) {
  corners.set([x, y, w, h].join(), 'window')
  rect(x, y + 1.5, w, h, 'window', 'shade')
  rect(x, y, w, h, 'window', 't-bg ts-hairline')
  put(`<path d="M${x} ${y + TITLE_BAR}H${x + w}" class="ts-hairline"/>`)
  for (const i of [0, 1, 2]) rect(x + 18 + i * 14 - DOT / 2, y + (TITLE_BAR - DOT) / 2, DOT, DOT, 'dot', 't-hairline')
  if (title) put(`<text x="${x + w / 2}" y="${y + TITLE_BAR / 2 + 4.2}" text-anchor="middle" textLength="${round(measure(title, 'label'))}" class="f-label t-dim">${escaped(title)}</text>`)
  return [x + padding, y + TITLE_BAR + padding - 4]
}
function terminal([x, y], rows, { title, cols = widest(rows), padding = 16 } = {}) {
  const box = [x, y, ...terminalSize(rows.length, { cols, padding })]
  terminalRows(...terminalWindow(box, title, { padding }), rows, { cols })
  return box
}

// ---- the mascot: the mushroom of lib/mascot.mjs. Its shape never changes, only its face
function mascot(x, y, width = 40, { face = '••' } = {}) {
  const s = width / 40, eyes = [...face]
  const fill = (d, name, dx = 0, dy = 0) => put(`<path d="${placed(d, x + dx * s, y + dy * s, s)}" class="t-${name}"/>`)
  const draw = (d, dx) => put(`<path d="${placed(d, x + dx * s, y + 18 * s, s)}" class="ts-ink" stroke-width="${round(1.1 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`)
  fill('M4 0L36 0L36 9L40 9L40 18L0 18L0 9L4 9Z', 'cap')
  fill('M8 18L32 18L32 36L8 36Z', 'stem')
  fill(FILLED['•'], 'spot', 8)
  fill(FILLED['•'], 'spot', 24)
  if (eyes.length !== 2) stop('a face is two eyes, such as ••')
  eyes.forEach((eye, i) => {
    if (FILLED[eye]) fill(FILLED[eye], 'ink', 8 + 16 * i, 18)
    else draw(FACE_LINED[known(FACE_LINED, eye, 'eye')], 8 + 16 * i)
  })
  draw(FACE_LINED['ω'], 16)
  lowest = Math.max(lowest, y + 36 * s)
}
function cornerMascot() { on(masthead, () => mascot(WIDTH - 24 - 40, 24, 40)) } // beside the title, which stays where it is when the captions move the drawing down

// ---- a pull request
function pill(x, y, words, { color = 'grey', icon: name } = {}) {
  const lead = name ? 26 : 10, w = round(measure(words, 'label') * 1.12 + lead + 10)
  rect(x, y, w, 22, 'pill', `solid-${known(COLORS, color, 'color')}`)
  if (name) icon(x + 8, y + 4, 14, name, 'white')
  line(x + lead, y + 15.2, words, 'label', 'white')
  return w
}
const STATES = { Draft: 'grey', Open: 'green', Merged: 'purple' }
const pillWidth = (words) => round(measure(words, 'label') * 1.12 + 36)
function pullRequest([x, y, w, h], { repo = 'you/bakery', title, state = 'Draft', sections = [] }) {
  if (!title) stop('a pull request needs a title')
  const pad = 16, room = w - 2 * pad, mark = pillWidth(state)
  box([x, y, w, h], 'card')
  icon(x + pad, y + 13, 15, 'folder', 'quiet')
  line(x + pad + 21, y + 25, repo, 'file', 'quiet')
  pill(x + w - pad - mark, y + 10, state, { color: STATES[known(STATES, state, 'state')], icon: 'merge' })
  const heading = wrap(title, 'head', room)
  heading.forEach((l, i) => line(x + pad, y + 52 + i * 19.5, l, 'head'))
  let at = y + 64 + (heading.length - 1) * 19.5
  put(`<path d="M${x} ${round(at)}H${x + w}" class="line hair"/>`)
  const areas = sections.map(({ name, text, height }) => {
    line(x + pad, at + 22, name, 'bold')
    const lines = text ? wrap(text, 'small', room) : [], tall = height ?? lines.length * 16.5
    lines.forEach((l, i) => line(x + pad, at + 40 + i * 16.5, l, 'small', 'quiet'))
    const area = [x + pad, round(at + 30), room, tall]
    at += 34 + tall
    return area
  })
  if (at + 10 > y + h) stop(`the pull request needs a box ${Math.ceil(at + 10 - y)} tall, and has ${h}`)
  return areas
}

// ---- the week's usage, and the mouse
function usageBar([x, y, w], percent, { color = 'yellow' } = {}) {
  rect(x, y, w, 8, 'bar', percent ? 'tint-grey' : 'card dash')
  if (percent) rect(x, y, w * percent / 100, 8, 'bar', `solid-${known(COLORS, color, 'color')}`)
  put(`<path d="M${round(x + w * 75 / 100)} ${round(y - 4)}v16" class="line s-ink"/>`)
}
function pointer(x, y) { put(`<path transform="translate(${round(x)} ${round(y)})" d="M0 0V17L4 13.2L6.6 19L9.4 17.8L6.8 12.2H12Z" class="solid-blue s-white"/>`) }

// ---- words in a line that runs up a side
function sideLabel(x, y, words) {
  const long = measure(words, 'small') * 1.12 + 12
  on(labels, () => {
    put(`<path d="M${x} ${round(y - long / 2)}V${round(y + long / 2)}" class="gap"/>`)
    put(`<text transform="translate(${x + 4} ${y}) rotate(-90)" text-anchor="middle" textLength="${round(measure(words, 'small'))}" class="f-small c-quiet">${escaped(words)}</text>`)
  })
}

// As the kit does: a browser hides what went wrong inside a file it loaded, so each function tells it itself.
for (const f of [cornerMascot, mascot, terminal, terminalSize, terminalWindow, terminalRows, pullRequest, pill, usageBar, pointer, sideLabel]) {
  globalThis[f.name] = (...given) => { try { return f(...given) } catch (e) { report(`${f.name}(): ${e.message}`); throw e } }
}
})()
