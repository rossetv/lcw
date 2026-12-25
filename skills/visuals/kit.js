// A drawing kit for animated SVG pictures. Runs in a page: a <script src> of this file, then a script of your own that
// calls the functions below and ends with finish(). picture.mjs build runs the page and saves the picture.
// Put all of your script in braces, { ... }: outside them, a const or let of yours with a name this file uses (line, box,
// head, icon, rect, title) stops the page with "has already been declared".
//
//   title('One clause', 'One quiet line')           the heading, there the whole time
//   panel([x, y, w, h], 'Label', { color, num })    a box that holds others, its label set into its border
//   node([x, y, w, h], { icon, color, title, text })  who acts and what it does; text wraps by itself. Also tint: true,
//                                                   dash: true (there only sometimes), mono: true, mark: 'new' | 'changed'
//   arrow([[x, y], [x, y], ...], { label, at, side, dash, both })  corners are rounded; a label sits beside the point `at`
//   bubble('left' | 'right', x, y, 'words', { icon, color })       a line of a talk, from the left or the right edge x;
//                                                   returns its box, for story()
//   chip(x, y, 'name.md', { icon })                 a file or folder; returns its width, so its box is [x, y, width, 24]
//   note(x, y, 'words', { width, font, color, anchor })            loose text, wrapped when it has a width
//   story('What happens: its caption', color, [box, path, ...])    plays the steps in turn over what is drawn: a ring
//                                                   round the box of a node, panel, bubble or chip, a coloured line and a
//                                                   dot along the path of an arrow. A step may be { box | path, color,
//                                                   time }; leave time out. The captions, about eight words each, stand
//                                                   under the heading the whole time, and the kit makes their room.
//                                                   Returns { from, to }, the seconds it plays between
//   finish(height, 'what the picture shows, for a reader who cannot see it')
//   put('<svg markup>')                             anything else, drawn by hand
//
// Colours: grey blue orange purple green yellow pink teal red; for text also ink, quiet and white.
// Fonts: title sub head bold text small label code file. Icons: person claude robot chat page folder list hammer pen eye
// search check cross question clock bell send gauge switches lock shield globe phone terminal blocks database image merge.
// Classes for put(), right in light and dark: card (a white box), tint-blue (a tinted one), solid-blue (a full fill),
// hot l-blue (a coloured line), line (a thin grey one), dash, f-small with c-ink, c-quiet or c-blue (a text).
// A repository's style file changes the tables below with Object.assign: COLORS, BASE, FONTS, FAMILIES (the typefaces)
// and CORNERS (how round a tile and the page are). The captions move the whole drawing down: what a style, its shapes or a
// page draws beside the title, such as a logo, stays there only when drawn with on(masthead, () => { ... }). A style that
// looks through the layers (still, playing, labels) for what a picture uses looks through masthead too.
//
// The picture is 830 wide, and as tall as finish() says and the captions need. The loop's length is worked out from what
// plays in it: 6 to 8 seconds is right. What you draw is there at every moment, and only the marks of a story come and go,
// so a reader who asked for less motion misses nothing.

const WIDTH = 830
const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace'
// what the fonts are drawn and measured in; SANS and MONO stay as they are for a page that reads them
const FAMILIES = { sans: SANS, mono: MONO }
// weight, size, and 1 for monospace
const FONTS = { title: [700, 22], sub: [500, 14], head: [650, 15], bold: [600, 13], text: [400, 13], small: [400, 12], label: [600, 12], code: [600, 13, 1], file: [500, 12, 1] }
// tint, edge, ink, solid: light, then dark
const COLORS = {
  grey: ['#f6f8fa', '#d1d9e0', '#59636e', '#6e7781', '#151b23', '#3d444d', '#9198a1', '#656c76'],
  blue: ['#ddf4ff', '#a5d8ff', '#0969da', '#0969da', '#121d2f', '#25487a', '#79c0ff', '#1f6feb'],
  orange: ['#fff1e5', '#ffcfa3', '#bc4c00', '#d4622a', '#241810', '#70401d', '#ffa657', '#bd561d'],
  purple: ['#fbefff', '#e2c5ff', '#8250df', '#8250df', '#1d1530', '#4b3480', '#d2a8ff', '#8957e5'],
  green: ['#e6fbeb', '#9fe3b0', '#1a7f37', '#1f883d', '#11231a', '#245c35', '#56d364', '#238636'],
  yellow: ['#fff8d6', '#ecd47e', '#7d4e00', '#bf8700', '#211b0c', '#5f4a14', '#e3b341', '#9e6a03'],
  pink: ['#ffeff7', '#ffadda', '#a8388c', '#bf3989', '#2a1322', '#6e2d53', '#f778ba', '#bf4b8a'],
  teal: ['#d9f5f1', '#8bd6cc', '#0b6660', '#0d857c', '#0b2321', '#1d5a54', '#5fd6c9', '#127a71'],
  red: ['#ffebe9', '#ffc1bc', '#cf222e', '#cf222e', '#2a1517', '#6e2b2e', '#f85149', '#da3633'],
}
const BASE = { page: ['#ffffff', '#0d1117'], edge: ['#d1d9e0', '#3d444d'], ink: ['#1f2328', '#f0f6fc'], quiet: ['#59636e', '#9198a1'], line: ['#6e7781', '#7d8590'], shade: ['#1f23280f', '#00000000'] }
// how round: a tile, as a share of its size, and the page
const CORNERS = { tile: 0.28, page: 14 }
// on a grid of 24, drawn as lines
const ICONS = {
  person: '<circle cx="12" cy="7.8" r="4"/><path d="M4.4 20.4a7.6 7.6 0 0 1 15.2 0"/>',
  claude: '<path d="M12 3.2v5M12 15.8v5M3.2 12h5M15.8 12h5M5.8 5.8l3.5 3.5M14.7 14.7l3.5 3.5M18.2 5.8l-3.5 3.5M9.3 14.7l-3.5 3.5"/>',
  robot: '<rect x="4.4" y="8" width="15.2" height="11" rx="2.8"/><path d="M12 8V4.4M9 12.6v1.6M15 12.6v1.6M2.4 12.4v3M21.6 12.4v3"/>',
  chat: '<path d="M4 5.4h16v10.8h-8.6L7 20v-3.8H4zM8 9.2h8M8 12.4h5"/>',
  page: '<path d="M6 3.4h8l4.4 4.4v12.8H6zM13.8 3.6V8h4.4M9 12.4h6.2M9 16h4.2"/>',
  folder: '<path d="M3.4 6h6l2 2.4h9.2v10.8H3.4z"/>',
  list: '<path d="M9.6 6.2H20M9.6 12H20M9.6 17.8H20M4 6.2l1.2 1.2L7.4 5M4 12l1.2 1.2 2.2-2.4M4 17.8L5.2 19l2.2-2.4"/>',
  hammer: '<path d="M12.6 8.8L4 17.4 6.6 20l8.6-8.6M10.4 6.6l3.2-3 6.8 6.8-3 3.2z"/>',
  pen: '<path d="M4 20l1-4.2L16.2 4.6l3.2 3.2L8.2 19zM14 6.8l3.2 3.2"/>',
  eye: '<path d="M2.8 12c4.6-7.2 13.8-7.2 18.4 0-4.6 7.2-13.8 7.2-18.4 0z"/><circle cx="12" cy="12" r="2.7"/>',
  search: '<circle cx="10.6" cy="10.6" r="6.4"/><path d="M15.4 15.4l5 5"/>',
  check: '<path d="M5.2 12.6l4.4 4.4 9.2-9.8"/>',
  cross: '<path d="M6.8 6.8l10.4 10.4M17.2 6.8L6.8 17.2"/>',
  question: '<path d="M8.6 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.6 1.2-1.6 2.5M12 18.4h.01"/>',
  clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7v5.2l3.4 2"/>',
  bell: '<path d="M6 16.6V11a6 6 0 0 1 12 0v5.6l1.6 1.6H4.4zM10 20.6h4"/>',
  send: '<path d="M20.6 3.4L3.4 10.2l6.8 3.6 3.6 6.8zM10.2 13.8l4.4-4.4"/>',
  gauge: '<path d="M4.6 18a8.8 8.8 0 1 1 14.8 0M12 14l4-5"/><circle cx="12" cy="14" r="1.4"/>',
  switches: '<path d="M3.6 8h16.8M3.6 16h16.8M7 5.4v5.2M15.4 13.4v5.2"/>',
  lock: '<rect x="5" y="10.8" width="14" height="9.6" rx="2.2"/><path d="M8.2 10.8V7.7a3.8 3.8 0 0 1 7.6 0v3.1M12 14.6v2.2"/>',
  shield: '<path d="M12 3l7.6 2.8v5.6c0 4.5-3.1 7.8-7.6 9.6-4.5-1.8-7.6-5.1-7.6-9.6V5.8zM8.6 12l2.5 2.5 4.4-4.7"/>',
  globe: '<circle cx="12" cy="12" r="8.8"/><path d="M3.2 12h17.6M12 3.2c5 5 5 12.6 0 17.6M12 3.2c-5 5-5 12.6 0 17.6"/>',
  phone: '<rect x="6.8" y="2.8" width="10.4" height="18.4" rx="2.4"/><path d="M10.8 18h2.4"/>',
  terminal: '<rect x="3.2" y="4.8" width="17.6" height="14.4" rx="2.2"/><path d="M7 9.4l3 2.8-3 2.8M12.6 15h4.4"/>',
  blocks: '<rect x="3.6" y="3.6" width="7" height="7" rx="1.6"/><rect x="13.4" y="3.6" width="7" height="7" rx="1.6"/><rect x="3.6" y="13.4" width="7" height="7" rx="1.6"/><rect x="13.4" y="13.4" width="7" height="7" rx="1.6"/>',
  database: '<ellipse cx="12" cy="6.4" rx="7.6" ry="2.9"/><path d="M4.4 6.4v11.2c0 1.6 3.4 2.9 7.6 2.9s7.6-1.3 7.6-2.9V6.4M4.4 12c0 1.6 3.4 2.9 7.6 2.9s7.6-1.3 7.6-2.9"/>',
  image: '<rect x="3.4" y="4.6" width="17.2" height="14.8" rx="2.2"/><circle cx="8.8" cy="9.6" r="1.6"/><path d="M4 17.4l4.8-4.2 3.2 2.8 3.8-4 4.6 4.6"/>',
  merge: '<circle cx="6.4" cy="5.8" r="2.4"/><circle cx="6.4" cy="18.2" r="2.4"/><circle cx="17.6" cy="18.2" r="2.4"/><path d="M6.4 8.2v7.6M17.6 15.8V9.4a3 3 0 0 0-3-3h-3M13.6 3.8L11 6.4 13.6 9"/>',
}

// What went wrong, left where picture.mjs build reads it.
function report(message) {
  if (document.getElementById('picture-error')) return
  const pre = document.createElement('pre')
  pre.id = 'picture-error'
  pre.textContent = message
  document.documentElement.append(pre)
}
function stop(message) { report(message); throw new Error(message) }
addEventListener('error', (e) => report(`${e.message} (line ${e.lineno})`))
const known = (table, name, what) => (name in table ? name : stop(`no ${what} "${name}". There are: ${Object.keys(table).join(', ')}`))

// ---- layers: the title and what stands beside it, the still picture, what moves over it, and the labels in borders,
// which nothing may strike through. All but the first are moved down by the room the stories' captions take.
const masthead = [], still = [], playing = [], labels = []
let lowest = 0, layer = still, clock = 0.5, longest = 0, heading = null
const keyframes = [], corners = new Map(), told = []
const put = (s) => layer.push(s)
function on(which, draw) { const before = layer; layer = which; draw(); layer = before }
const round = (n) => +n.toFixed(1)
const escaped = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

// ---- text, measured in the browser
const pencil = document.createElement('canvas').getContext('2d')
function measure(s, font) {
  const [weight, size, mono] = FONTS[known(FONTS, font, 'font')]
  pencil.font = `${weight} ${size}px ${mono ? FAMILIES.mono : FAMILIES.sans}`
  return pencil.measureText(s).width
}
/** The lines of s, each at most nine tenths of the room, since other systems draw the same letters wider. */
function wrap(s, font, room) {
  const lines = ['']
  for (const word of String(s).split(' ')) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word
    if (measure(longer, font) <= room * 0.9) lines[lines.length - 1] = longer
    else if (!lines.at(-1)) stop(`"${word}" is wider than its room`)
    else lines.push(word)
  }
  // no last line of one short word
  if (lines.length > 1 && !lines.at(-1).includes(' ')) {
    const words = lines.at(-2).split(' ')
    if (words.length > 2 && measure(`${words.at(-1)} ${lines.at(-1)}`, font) <= room * 0.9) lines.splice(-2, 2, words.slice(0, -1).join(' '), `${words.at(-1)} ${lines.at(-1)}`)
  }
  return lines
}
const ink = (color) => (['ink', 'quiet', 'white'].includes(color) ? color : known(COLORS, color, 'color'))
function line(x, y, s, font = 'text', color = 'ink', anchor = 'start') {
  lowest = Math.max(lowest, y + 4)
  put(`<text x="${round(x)}" y="${round(y)}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} textLength="${round(measure(s, font))}" class="f-${font} c-${ink(color)}">${escaped(s)}</text>`)
}
const leading = (font) => FONTS[known(FONTS, font, 'font')][1] + 4.5
function note(x, y, s, { width, font = 'small', color = 'quiet', anchor } = {}) {
  (width ? wrap(s, font, width) : [s]).forEach((l, i) => line(x, y + i * leading(font), l, font, color, anchor))
}

// ---- shapes
function rect(x, y, w, h, r, cls) {
  lowest = Math.max(lowest, y + h)
  put(`<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" rx="${r}" class="${cls}"/>`)
}
const icon = (x, y, size, name, color) => put(`<g transform="translate(${round(x)} ${round(y)}) scale(${+(size / 24).toFixed(3)})" class="icon s-${ink(color)}">${ICONS[known(ICONS, name, 'icon')]}</g>`)
function tile(x, y, size, name, color) {
  put(`<rect x="${round(x)}" y="${round(y)}" width="${size}" height="${size}" rx="${round(size * CORNERS.tile)}" class="solid-${known(COLORS, color, 'color')}"/>`)
  icon(x + size * 0.18, y + size * 0.18, size * 0.64, name, 'white')
}
function box([x, y, w, h], cls, r = 10) {
  corners.set([x, y, w, h].join(), r)
  if (!cls.includes('dash')) rect(x, y + 1.5, w, h, r, 'shade')
  rect(x, y, w, h, r, cls)
}
/** A word set into a border, x being where it starts, or ends with fromRight. */
function inBorder(x, y, s, color, { num, fromRight } = {}) {
  const room = measure(s, 'label') * 1.12 + (num ? 42 : 20)
  const left = fromRight ? x - room : x
  on(labels, () => {
    rect(left, y - 11, room, 22, 11, 'on-page')
    if (num) { put(`<circle cx="${left + 18}" cy="${y}" r="9" class="solid-${color}"/>`); line(left + 18, y + 4.2, String(num), 'label', 'white', 'middle') }
    line(left + (num ? 34 : 10), y + 4.2, s, 'label', color)
  })
}
function panel([x, y, w, h], label, { color = 'grey', num, tint = 'grey' } = {}) {
  corners.set([x, y, w, h].join(), 14)
  rect(x, y, w, h, 14, `tint-${known(COLORS, tint, 'color')}`)
  inBorder(x + 16, y, label, known(COLORS, color, 'color'), { num })
}
function node([x, y, w, h], { icon: name, color = 'grey', title: head, text = '', tint, dash, mono, mark } = {}) {
  if (!head) stop('a node needs a title')
  if (mark && mark !== 'new' && mark !== 'changed') stop(`mark is 'new' or 'changed', not "${mark}"`)
  const fill = mark === 'new' ? 'tint-blue marked' : mark ? 'card marked' : tint ? `tint-${known(COLORS, color, 'color')}` : 'card'
  box([x, y, w, h], dash ? `${fill} dash` : fill)
  const left = name ? 52 : 14, room = w - left - 12, font = mono ? 'code' : 'bold'
  if (measure(head, font) > room * 0.95) stop(`the title "${head}" is too long for its box`)
  const lines = text ? wrap(text, 'small', room) : []
  const tall = 16 + lines.length * 16.5
  if (tall + 14 > h) stop(`"${head}" needs a box ${Math.ceil(tall + 14)} tall, and has ${h}`)
  if (name) tile(x + 12, y + h / 2 - 15, 30, name, mark ? 'blue' : color)
  const first = y + (h - tall) / 2 + 12.5
  line(x + left, first, head, font)
  lines.forEach((l, i) => line(x + left, first + 16.5 * (i + 1), l, 'small', 'quiet'))
  if (mark) inBorder(x + w - 14, y, mark, 'blue', { fromRight: true })
}
function chip(x, y, name, { icon: shape = 'page', color = 'yellow' } = {}) {
  // The icon and, 19 from its start, the name sit in the middle. The name is held at its own middle, so that wider letters have the room of both sides.
  const long = measure(name, 'file'), w = round(long * 1.12 + 36), left = x + (w - 19 - long) / 2
  corners.set([x, y, w, 24].join(), 6)
  rect(x, y, w, 24, 6, `tint-${known(COLORS, color, 'color')}`)
  icon(left, y + 4.5, 15, shape, color)
  line(left + 19 + long / 2, y + 16.2, name, 'file', color, 'middle')
  return w
}
function bubble(side, x, y, words, { icon: name = 'person', color = 'grey' } = {}) {
  const w = round(measure(words, 'text') * 1.12 + 28), left = side === 'left' ? x + 34 : x - 34 - w, at = [left, y, w, 32]
  corners.set(at.join(), 12)
  tile(side === 'left' ? x : x - 26, y + 3, 26, name, color)
  rect(...at, 12, `tint-${color}`)
  line(left + w / 2, y + 20.5, words, 'text', 'ink', 'middle')
  return at
}

// ---- arrows
/** A path with rounded corners: its SVG data, and points along it for the dot that travels it. */
function curve(points) {
  const at = [points[0]]
  let d = `M${points[0].join(' ')}`
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i], [a, b] = points[i - 1], [e, f] = points[i + 1]
    const r = Math.min(9, Math.hypot(x - a, y - b) / 2, Math.hypot(e - x, f - y) / 2)
    const from = [x - Math.sign(x - a) * r, y - Math.sign(y - b) * r], to = [x + Math.sign(e - x) * r, y + Math.sign(f - y) * r]
    d += `L${from.join(' ')}Q${x} ${y} ${to.join(' ')}`
    for (const t of [0, 0.5, 1]) at.push([0, 1].map((k) => (1 - t) ** 2 * from[k] + 2 * t * (1 - t) * points[i][k] + t * t * to[k]))
  }
  at.push(points.at(-1))
  return { d: `${d}L${points.at(-1).join(' ')}`, at }
}
function head(points) {
  const [x, y] = points.at(-1), [a, b] = points.at(-2), u = Math.sign(x - a), v = Math.sign(y - b)
  put(`<path d="${u ? `M${x - 4.8 * u} ${y - 3.6}L${x} ${y}L${x - 4.8 * u} ${y + 3.6}` : `M${x - 3.6} ${y - 4.8 * v}L${x} ${y}L${x + 3.6} ${y - 4.8 * v}`}" class="line"/>`)
}
function arrow(points, { label, at, side = 'right', dash, both } = {}) {
  for (let i = 1; i < points.length; i++) if (points[i][0] !== points[i - 1][0] && points[i][1] !== points[i - 1][1]) stop(`an arrow runs straight across or straight down: ${JSON.stringify(points)}`)
  put(`<path d="${curve(points).d}" class="line${dash ? ' dash' : ''}"/>`)
  head(points)
  if (both) head([...points].reverse())
  if (!label) return
  const [[a, b], [c, d]] = points.slice(-2), [x, y] = at ?? [(a + c) / 2, (b + d) / 2]
  if (a === c || at) line(side === 'left' ? x - 12 : x + 12, y + 4, label, 'small', 'quiet', side === 'left' ? 'end' : 'start')
  else line(x, y - 9, label, 'small', 'quiet', 'middle')
}

// ---- motion: every animation has the loop's length and no delay; a time is written as a share of the loop at the end
const when = (t) => { longest = Math.max(longest, t); return `«${round(t * 100) / 100}»` }
function moving(frames) { let i = keyframes.indexOf(frames); if (i < 0) i = keyframes.push(frames) - 1; return `k${i}` }
/** A mark that is seen from a to b, over what is there. Nothing a reader reads goes in it: that is drawn the whole time. */
function over(a, b, draw) {
  put(`<g class="play" style="animation-name:${moving(`0%,${when(a)}{opacity:0}${when(a + 0.2)},${when(b - 0.2)}{opacity:1}${when(b)},100%{opacity:0}`)}">`)
  draw()
  put('</g>')
}
function light([x, y, w, h], color, a, b) {
  const r = corners.get([x, y, w, h].join())
  if (r === undefined) stop(`no box, panel, bubble or chip at ${[x, y, w, h].join(', ')} to light up`)
  on(playing, () => over(a, b, () => rect(x - 1, y - 1, w + 2, h + 2, r + 1, `ring l-${color}`)))
}
function travel(points, color, a, b) {
  const { d, at } = curve(points), far = [0]
  for (let i = 1; i < at.length; i++) far.push(far[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]))
  const whole = round(far.at(-1)), to = ([x, y]) => `transform:translate(${round(x)}px,${round(y)}px)`, gone = b + 0.3
  const drawn = moving(`0%,${when(a)}{opacity:0;stroke-dashoffset:${whole}}${when(a + 0.02)}{opacity:1;stroke-dashoffset:${whole}}${when(b)},${when(gone)}{opacity:1;stroke-dashoffset:0}${when(gone + 0.3)},100%{opacity:0;stroke-dashoffset:0}`)
  const dot = moving(`0%,${when(a)}{${to(at[0])};opacity:0}${at.map((p, i) => `${when(a + 0.03 + (b - a - 0.03) * far[i] / far.at(-1))}{${to(p)};opacity:1}`).join('')}${when(b + 0.2)},100%{${to(at.at(-1))};opacity:0}`)
  on(playing, () => {
    put(`<path d="${d}" stroke-dasharray="${whole}" class="play hot l-${color}" style="animation-name:${drawn}"/>`)
    put(`<g class="play" style="animation-name:${dot}"><circle r="9" class="solid-${color} halo"/><circle r="4.5" class="solid-${color}"/></g>`)
  })
}
function story(caption, color, steps) {
  known(COLORS, color, 'color')
  if (measure(caption, 'label') > (WIDTH - 62) * 0.9) stop(`the caption "${caption}" is too long for one line`)
  const from = clock
  for (const step of steps) {
    const { box: lit, path, color: own = color, time } = Array.isArray(step) ? (Array.isArray(step[0]) ? { path: step } : { box: step }) : step
    known(COLORS, own, 'color')
    if (path) {
      const long = path.slice(1).reduce((n, [x, y], i) => n + Math.abs(x - path[i][0]) + Math.abs(y - path[i][1]), 0)
      const t = time ?? Math.min(0.7, 0.2 + long / 900)
      travel(path, own, clock, clock + t)
      clock += t
    } else {
      const t = time ?? 0.6
      light(lit, own, clock, clock + t + 0.3)
      clock += t
    }
  }
  clock += 0.3
  told.push([from, clock, caption, color])
  const times = { from, to: clock }
  clock += 0.1
  return times
}
/** Every story's caption, there the whole time, under the line under the title. Returns the room they take. */
function legend() {
  let x = 24, y = 90
  for (const [from, to, caption, color] of told) {
    const long = measure(caption, 'label')
    if (x > 24 && x + 19 + long * 1.12 > WIDTH - 24) { x = 24; y += 20 }
    const dot = (r, cls) => put(`<circle cx="${round(x + 5)}" cy="${y - 4.2}" r="${r}" class="${cls}-${color}"/>`)
    dot(4, 'solid')
    over(from, to, () => dot(7.5, 'ring l'))
    line(x + 19, y, caption, 'label', color)
    x += long + 45
  }
  return told.length ? y - 62 : 0
}
function title(words, sub) {
  if (!words || !sub) stop('title takes two texts: the title, and the line under it')
  if (measure(words, 'title') > (WIDTH - 48) * 0.9 || measure(sub, 'sub') > (WIDTH - 48) * 0.9) stop('the title, or the line under it, is too long')
  heading = { words, sub }
}

function css() {
  const colors = (dark) => Object.entries(BASE).map(([k, v]) => `--${k}:${v[dark]}`)
    .concat(Object.entries(COLORS).flatMap(([k, v]) => ['tint', 'edge', 'ink', 'solid'].map((part, i) => `--${k}-${part}:${v[i + 4 * dark]}`))).join(';')
  const share = (t) => `${+(100 * t / (longest + 0.5)).toFixed(2)}%`
  return `:root{${colors(0)}}@media (prefers-color-scheme:dark){:root{${colors(1)}}}\n`
    + Object.entries(FONTS).map(([k, [weight, size, mono]]) => `.f-${k}{font:${weight} ${size}px ${mono ? FAMILIES.mono : FAMILIES.sans}}`).join('')
    + '\n.c-ink{fill:var(--ink)}.c-quiet{fill:var(--quiet)}.c-white{fill:#fff}.s-ink{stroke:var(--ink)}.s-quiet{stroke:var(--quiet)}.s-white{stroke:#fff}.page,.card{fill:var(--page);stroke:var(--edge)}.shade{fill:var(--shade)}.on-page{fill:var(--page)}\n'
    + Object.keys(COLORS).map((k) => `.tint-${k}{fill:var(--${k}-tint);stroke:var(--${k}-edge)}.c-${k}{fill:var(--${k}-ink)}.s-${k}{stroke:var(--${k}-ink)}.solid-${k}{fill:var(--${k}-solid)}.l-${k}{stroke:var(--${k}-solid)}`).join('')
    + '\n.marked{stroke:var(--blue-solid);stroke-width:1.5}.icon{fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.line{fill:none;stroke:var(--line);stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}.dash{stroke-dasharray:5 4}.hot{fill:none;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}.ring{fill:none;stroke-width:2.2}.halo{opacity:.2}'
    + (keyframes.length ? `.play{opacity:0;animation:${round(longest + 0.5)}s linear infinite}\n`
      + keyframes.map((k, i) => `@keyframes k${i}{${k.replace(/«([\d.]+)»/g, (_, t) => share(+t))}}`).join('')
      + '\n@media (prefers-reduced-motion:reduce){.play{animation:none}}' : '')
}
function finish(height, shows) {
  if (!heading) stop('a picture needs title(words, line)')
  if (!shows) stop('finish takes the height, and what the picture shows')
  if (lowest + 12 > height) stop(`the picture needs to be ${Math.ceil(lowest + 12)} tall or more, and is ${height}`)
  let room = 0
  on(masthead, () => {
    line(24, 40, heading.words, 'title')
    line(24, 63, heading.sub, 'sub', 'quiet')
    room = legend()
  })
  const tall = height + room, drawn = [...still, ...playing, ...labels].join('\n')
  const left = document.createElement('textarea')
  left.id = 'picture'
  left.textContent = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${tall}" viewBox="0 0 ${WIDTH} ${tall}" role="img" aria-label="${escaped(shows)}"><style>${css()}</style>\n<rect x=".5" y=".5" width="${WIDTH - 1}" height="${tall - 1}" rx="${CORNERS.page}" class="page"/>\n${masthead.join('\n')}\n${room ? `<g transform="translate(0 ${room})">\n${drawn}\n</g>` : drawn}\n</svg>\n`
  document.documentElement.append(left)
}

// Older pages call these two, which showed a part of the picture only for a time.
for (const name of ['enter', 'during']) {
  globalThis[name] = () => stop(`${name}() is gone, because everything a reader reads is in the picture the whole time: nobody waits for a part to come in. Draw what it held as you draw the rest, outside ${name}(), and let a story light its box or travel its arrow. Where two states shared one place, give each its own, side by side or in a row`)
}

// A browser hides what went wrong inside a file it loaded, so each function tells it itself.
for (const f of [title, panel, node, arrow, bubble, chip, note, story, finish]) {
  globalThis[f.name] = (...given) => { try { return f(...given) } catch (e) { report(`${f.name}(): ${e.message}`); throw e } }
}
