#!/usr/bin/env node
// node picture.mjs build <page.html> <file.svg>            run a page that lays a picture out, in its repository's style if there is one, and save the SVG it leaves in #picture
// node picture.mjs check <file.svg>...                      measure every text against its box, the picture's edge and the other texts
// node picture.mjs render <file.svg> <folder> [seconds...]  draw it light and dark, whole and at rest; with seconds, also stopped at each
// Needs a Chromium-family browser. LCW_BROWSER names one that is installed somewhere else.
import { execFile, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const USAGE = 'usage: picture.mjs build <page.html> <file.svg> | check <file.svg>... | render <file.svg> <folder> [seconds...]'
const BROWSERS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge',
]

/**
 * The headless browser that comes with Playwright, newest first: it starts faster than an installed Chrome, which on
 * macOS copies itself, over a thousand files, at every start. Looked for in the real home, whatever HOME says.
 */
export function testBrowsers(env = process.env, home = os.userInfo().homedir) {
  const caches = [env.PLAYWRIGHT_BROWSERS_PATH, `${home}/Library/Caches/ms-playwright`, `${home}/.cache/ms-playwright`]
  const names = (dir) => { try { return fs.readdirSync(dir) } catch { return [] } }
  return caches.filter(Boolean).flatMap((cache) => names(cache).filter((n) => n.startsWith('chromium_headless_shell-'))
    .sort((a, b) => b.split('-')[1] - a.split('-')[1])
    .flatMap((n) => names(path.join(cache, n)).map((system) => path.join(cache, n, system, 'chrome-headless-shell'))))
    .filter((file) => fs.existsSync(file))
}

export function findBrowser(env = process.env, known = [...testBrowsers(env), ...BROWSERS]) {
  for (const name of [env.LCW_BROWSER, ...known]) {
    if (!name) continue
    if (name.includes(path.sep)) {
      if (fs.existsSync(name)) return name
      continue
    }
    for (const dir of (env.PATH || '').split(path.delimiter)) {
      if (dir && fs.existsSync(path.join(dir, name))) return path.join(dir, name)
    }
  }
  return null
}

// Room a text must keep to its box's side. A pill or a cell made to hug its text needs less than a card does.
const ROOM = { card: 8, small: 4, pictureEdge: 8 }
// How far a text may pass its box's bottom. What is measured ends where the tail of a g does, give or take a pixel by the font.
const BELOW = 1

/**
 * What is wrong with the measured texts, one line each. `wider` is the pass drawn with wider letters and no fixed
 * lengths, where a text may come close to its box but must not cross it.
 */
export function faults(measured, { wider = false } = {}) {
  const out = []
  for (const t of measured.texts) {
    const said = `"${t.text}"`
    if (t.box) {
      const need = wider ? 0 : t.box.small ? ROOM.small : ROOM.card
      if (t.box.right < need) out.push(t.box.right < 0 ? `${said} runs ${-t.box.right} px past the right of its box` : `${said} is ${t.box.right} px from the right of its box, and needs ${need}`)
      if (t.box.left < (wider ? 0 : ROOM.small)) out.push(`${said} starts ${t.box.left} px from the left of its box`)
      if (!wider && t.box.bottom < -BELOW) out.push(`${said} runs ${-t.box.bottom} px past the bottom of its box`)
    }
    const edge = wider ? 0 : ROOM.pictureEdge
    if (t.edge.right < edge || t.edge.left < edge) out.push(`${said} is ${Math.min(t.edge.right, t.edge.left)} px from the picture's edge, and needs ${edge}`)
  }
  if (!wider) for (const [a, b] of measured.overlaps) out.push(`"${a}" and "${b}" are drawn over each other`)
  return out
}

// Runs in the page: every text that is shown, with the room it has in the smallest box it starts in.
const MEASURE = `
const svg = document.querySelector('svg')
const shown = (el) => { for (let e = el; e && e !== document; e = e.parentNode) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false } return true }
const round = (n) => Math.round(n * 10) / 10
const page = svg.getBoundingClientRect()
const boxes = [...svg.querySelectorAll('rect')].map((r) => r.getBoundingClientRect()).filter((r) => r.width < page.width - 2 || r.height < page.height - 2)
const texts = [...svg.querySelectorAll('text')].filter((t) => t.textContent.trim()).map((t) => ({ t, b: t.getBoundingClientRect(), shown: shown(t) })).filter(({ b }) => b.width > 0)
const out = { texts: [], overlaps: [] }
for (const { t, b } of texts) {
  const x = b.left + Math.min(b.width, 4), y = b.top + b.height / 2
  const box = boxes.filter((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && r.height >= b.height - 2).sort((p, q) => p.width * p.height - q.width * q.height)[0]
  out.texts.push({
    text: t.textContent.trim().slice(0, 48),
    box: box ? { left: round(b.left - box.left), right: round(box.right - b.right), bottom: round(box.bottom - b.bottom), small: box.height <= 22 } : null,
    edge: { left: round(b.left - page.left), right: round(page.right - b.right) },
  })
}
for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
  const p = texts[i].b, q = texts[j].b
  if (!texts[i].shown || !texts[j].shown) continue
  if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3) out.overlaps.push([texts[i].t.textContent.trim().slice(0, 32), texts[j].t.textContent.trim().slice(0, 32)])
}
const pre = document.createElement('pre'); pre.id = 'measured'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre)
`

const LONGEST_LOOP = 10

/** The seconds of the longest animation in the file, or 0 when nothing in it plays. */
export const loopLength = (svg) => Math.max(0, ...[...svg.matchAll(/animation(?:-duration)?:([^;}"]*)/g)].flatMap(([, value]) => [...value.matchAll(/(?<![\w.-])([\d.]+)(m?)s\b/g)].map(([, n, milli]) => (milli ? n / 1000 : +n))))

function sayLoop(svg) {
  const loop = loopLength(svg)
  if (loop) console.log(`  Its loop takes ${loop} seconds${loop > LONGEST_LOOP ? `, too long to sit through: bring it to ${LONGEST_LOOP} or less, best 6 to 8, with fewer steps or faster ones` : ''}.`)
}

const unescape = (s) => s.replace(/&nbsp;/g, '\u00a0').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
// Extra rules go last in the picture's own style block, or in a new one when it has none.
const styled = (svg, css) => (svg.includes('</style>') ? svg.replace('</style>', `${css}</style>`) : svg.replace(/<svg[^>]*>/, (open) => `${open}<style>${css}</style>`))

async function inTemp(name, content, use) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lcw-picture-'))
  try {
    const file = path.join(dir, name)
    fs.writeFileSync(file, content)
    return await use(file)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// In seconds. A picture takes one or two, the largest that render takes about four: a browser still at work after this has hung.
const LIMIT = 60

// The browser at work, and whether this tool was told to stop. One handler for the whole run, so that a signal between two
// browsers or during a clean-up is not lost and does not end the tool before its temporary folders are gone.
let running = null, stopped = false
const stop = () => { stopped = true; running?.kill('SIGKILL') }

// Without its feature switch, Chrome on macOS copies itself at each start and leaves the copy when it is ended from outside.
// Never the person's own profile or keychain: under a throwaway HOME, macOS puts a "Keychain Not Found" box on their screen.
// Not with spawnSync, which holds this process until the browser ends: a signal then ends this one alone, and a browser that hangs lives on.
export async function browse(browser, args, doing, limit = LIMIT) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lcw-browser-'))
  try {
    const run = promisify(execFile)(browser, ['--headless=new', '--use-mock-keychain', '--no-first-run', '--disable-features=MacAppCodeSignClone', `--user-data-dir=${profile}`, ...args],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: limit * 1000, killSignal: 'SIGKILL' })
    running = run.child
    const { stdout } = await run
    if (stopped) throw new Error('stopped as the browser ended')
    return stdout
  } catch (err) {
    if (stopped) throw new Error(`Stopped while ${doing}, and the browser with it.`)
    if (err.killed && !err.code) throw new Error(`The browser hung while ${doing}, and was ended after ${limit} seconds.`)
    throw new Error(`The browser failed while ${doing} (${typeof err.code === 'string' ? err.message : err.signal || `exit code ${err.code}`}).`)
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {} // a file the browser still holds
  }
}

async function dump(browser, url, doing) {
  const dom = await browse(browser, ['--virtual-time-budget=2000', '--dump-dom', url], doing)
  if (!dom.trim()) throw new Error(`The browser gave nothing back while ${doing}.`)
  return dom
}

/** Why the browser cannot read the file as an SVG, or null when it can. GitHub shows such a file as a broken image. */
async function unreadable(browser, file) {
  const error = (await dump(browser, pathToFileURL(path.resolve(file)).href, `reading ${file}`)).match(/<parsererror[\s\S]*?<div[^>]*>([\s\S]*?)<\/div>/)
  return error ? unescape(error[1]).trim() : null
}

// The one look of a repository's pictures, and the shapes they share, which are drawn in that look.
const STYLE = 'docs/pictures/source/style.js', PARTS = 'docs/pictures/source/parts.js'

/**
 * The files that hold the look of a repository's pictures, the style and then the shapes if it has any, or none. The
 * repository is the one the page's folder is in, else the one this runs in: a pull request's page lives in a temporary folder.
 */
export function styleFiles(folder, cwd = process.cwd()) {
  const topOf = (dir) => spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' }).stdout?.trimEnd()
  const top = topOf(folder) || topOf(cwd)
  if (!top || !fs.existsSync(path.join(top, STYLE))) return []
  return [STYLE, PARTS].map((name) => path.join(top, name)).filter((file) => fs.existsSync(file))
}

/**
 * The page with what it leaves out, to be run from any folder, and whether that is a style. Null when it can run as written.
 * - The kit: a page kept in a repository asks for plain kit.js, since where the kit is differs on every machine. With no
 *   such file beside it, it gets the one beside this script.
 * - These files, right after the kit, unless it loads a style.js itself and so chose its own set.
 */
export function completed(html, folder, files) {
  const loaded = [...html.matchAll(/<script\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>[\s\S]*?<\/script\s*>/gi)]
    .map((tag) => ({ src: (tag[1] ?? tag[2] ?? tag[3]).replace(/[?#].*/, ''), from: tag.index, to: tag.index + tag[0].length }))
  const loading = (name) => loaded.find(({ src }) => src.split('/').at(-1) === name)
  const kit = loading('kit.js')
  if (!kit) return null
  const kitless = kit.src === 'kit.js' && !fs.existsSync(path.join(folder, 'kit.js'))
  const style = loading('style.js') ? [] : files.filter((file) => !loading(path.basename(file)))
  if (!kitless && !style.length) return null
  const load = (url) => `<script src="${url}"></script>`
  // After the doctype, since a page without one first is laid out by other rules, and with no line break, so that an error names the right line.
  const start = /^\s*(<!doctype[^>]*>)?/i.exec(html)[0].length
  const base = `<base href="${pathToFileURL(path.resolve(folder)).href}/">`
  return {
    html: html.slice(0, start) + base + html.slice(start, kit.from)
      + (kitless ? load(new URL('kit.js', import.meta.url).href) : html.slice(kit.from, kit.to))
      + style.map((file) => load(pathToFileURL(file).href)).join('') + html.slice(kit.to),
    styled: style.length > 0,
  }
}

// What may look like a colour and is none: an image written into the page, and an id, which can read like one (#add).
const NO_COLOR = /(["'`])data:[\w.+-]+\/[\s\S]*?\1|\bdata:[\w.+-]+\/[^\s"'`)>]*|\bhref\s*=\s*["']?#[\w-]+|\burl\(\s*["']?#[^)]*\)|\bquerySelector(?:All)?\([^)]*\)/gi
const HEX = '#(?:[\\da-f]{8}|[\\da-f]{6}|[\\da-f]{3,4})(?![\\w-])'
// A hex counts in the value of something that takes a colour, or alone between quotes. There, three or four digits
// without a letter do not: '#123' is more likely a pull request. The first (?=#) is for speed: it looks back only from a #.
const COLOR = new RegExp([
  `(?=#)(?<=(?:color|background|fill|stroke|border|outline|shadow|--)[\\w-]*\\s*[:=]\\s*["'\`]?[^;:=<>{}"'\`]*)${HEX}`,
  `(?<=["'\`])(?!#\\d{3,4}["'\`])${HEX}(?=["'\`])`,
  '\\b(?:rgb|hsl)a?\\([^)]*\\)',
].join('|'), 'gi')
// The kit's own { font: 'small' } is no setting: the short form counts only with a size in it.
const FONT = /(?<![\w-])font-(?:family|size)\s*[:=]\s*(?:"[^"<>]*"|'[^'<>]*'|(?:\$\{[^}]*\}|[^;"'`{}<>\\\n])+)|(?<![\w-])font\s*:\s*[^;"'`{}<>\\\n]*?\d(?:px|r?em|pt|%)[^;"'`{}<>\\\n]*/gi

/** The colours and the font settings that a page writes itself, each once. */
export function ownLook(html) {
  const text = html.replace(NO_COLOR, '')
  const each = (what) => (text.match(what) || []).map((found) => found.replace(/\s*([:=,(])\s*/g, '$1').trim())
  return { colors: [...new Set(each(COLOR).map((color) => color.toLowerCase()))], fonts: [...new Set(each(FONT))] }
}

function sayOwnLook(html) {
  const { colors, fonts } = ownLook(html), all = [...colors, ...fonts]
  if (!all.length) return
  const counts = [[colors.length, 'colour'], [fonts.length, 'font setting']].filter(([n]) => n).map(([n, what]) => `${n} ${what}${n > 1 ? 's' : ''}`)
  console.log(`  This page sets ${counts.join(' and ')} of its own (${all.slice(0, 4).join(', ')}${all.length > 4 ? ', ...' : ''}). The pictures of one repository share one look: use the kit's classes and colours, and name what is missing in your report. A mock of a screen keeps the product's own.`)
}

async function build(browser, page, file) {
  const source = fs.readFileSync(page, 'utf8'), folder = path.dirname(path.resolve(page))
  const files = styleFiles(folder), copy = completed(source, folder, files)
  const run = (html) => dump(browser, pathToFileURL(path.resolve(html)).href, `running ${page}`)
  // An older picture stays, since it may be the only copy. It is named, since the check would pass it as if it were this page's.
  const unwritten = `Nothing was written.${fs.existsSync(file) ? ` ${file} is still the old picture: it was not built again.` : ''}`
  const dom = await (copy ? inTemp('page.html', copy.html, run) : run(page)).catch((err) => { throw new Error(`${err.message} ${unwritten}`) })
  const wrong = dom.match(/<pre id="picture-error">([\s\S]*?)<\/pre>/)
  // The browser does not say which file failed, and the page's author may not know that a style was loaded.
  if (wrong) throw new Error(`${page}: ${unescape(wrong[1]).trim()}. ${copy?.styled ? `It was run with the style kept in ${files[0]}. ` : ''}${unwritten}`)
  const left = dom.match(/<(textarea|pre)[^>]*\bid="picture"[^>]*>([\s\S]*?)<\/\1>/)
  if (!left || !left[2].trim()) throw new Error(`${page} left no SVG in an element with the id "picture". ${unwritten}`)
  fs.writeFileSync(file, `${unescape(left[2]).trim()}\n`)
  const why = await unreadable(browser, file)
  if (why) throw new Error(`${file} was written, and is not a valid SVG file: ${why}`)
  console.log(file)
  // By its full path: a page outside every repository takes the style of the one this runs in, which may not be the one it is for.
  if (copy?.styled) console.log(`  Drawn in the style kept in ${files[0]}.`)
  sayLoop(fs.readFileSync(file, 'utf8'))
  sayOwnLook(source)
}

async function measure(browser, file, svg, wider) {
  // At rest, so that what an animation hides or moves does not change the answer.
  let drawn = styled(svg, '*{animation:none!important}')
  if (wider) drawn = styled(drawn.replace(/ textLength="[^"]*"/g, ''), 'text{font-family:Verdana,"DejaVu Sans",sans-serif!important}')
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0">${drawn}<script>${MEASURE}</script>`
  const dom = await inTemp('measure.html', html, (page) => dump(browser, pathToFileURL(page).href, `measuring ${file}`))
  const found = dom.match(/<pre id="measured">([\s\S]*?)<\/pre>/)
  if (!found) throw new Error(`the browser did not measure ${file}`)
  return JSON.parse(unescape(found[1]))
}

async function check(browser, files) {
  let bad = 0
  for (const file of files) {
    const svg = fs.readFileSync(file, 'utf8') // before the browser, which would be blamed for a file that is not there
    const why = await unreadable(browser, file)
    if (why) {
      console.log(`${path.basename(file)}: not a valid SVG file, so it would show as a broken image. ${why}`)
      bad += 1
      continue
    }
    const asDrawn = await measure(browser, file, svg, false)
    const found = [...faults(asDrawn), ...faults(await measure(browser, file, svg, true), { wider: true }).map((line) => `with wider letters, ${line}`)]
    const inBoxes = asDrawn.texts.filter((t) => t.box).length
    console.log(`${path.basename(file)}: ${asDrawn.texts.length} texts measured, ${inBoxes} of them in a box. ${found.length ? `${found.length} to fix:` : 'Nothing to fix.'}`)
    for (const line of found.slice(0, 20)) console.log(`  ${line}`)
    if (found.length > 20) console.log(`  and ${found.length - 20} more`)
    sayLoop(svg)
    bad += found.length
  }
  return bad
}

// A document shows a picture 830 wide: one wider or taller than this has a mistake in its page.
const LARGEST = 10000

/** The width and height to draw a file at. A browser asked for a size of 0 never ends, so a size that is none is refused here. */
function sizeOf(file, svg) {
  const box = svg.match(/viewBox="([^"]*)"/)?.[1]
  if (box === undefined) throw new Error(`${file} has no viewBox to take its size from`)
  const [, , width, height] = box.trim().split(/[\s,]+/).map(Number)
  if (![width, height].every((n) => n > 0 && n <= LARGEST)) throw new Error(`${file} cannot be drawn: its viewBox is "${box}", and the last two numbers there, its width and height, must be above 0 and at most ${LARGEST}.`)
  return [width, height].map(Math.ceil)
}

async function render(browser, file, folder, seconds) {
  const svg = fs.readFileSync(file, 'utf8')
  const size = sizeOf(file, svg)
  const out = path.resolve(folder)
  fs.mkdirSync(out, { recursive: true })
  const name = path.basename(file, path.extname(file))
  for (const at of [null, ...seconds]) { // null is the whole picture at rest
    // One loop length and no delays of its own: only then does a negative delay stop every part at the same moment.
    const still = at === null ? svg : styled(svg, `*{animation-play-state:paused!important;animation-delay:-${at}s!important}`)
    for (const [scheme, flag] of [['light', 1], ['dark', 0]]) {
      const png = path.join(out, `${name}${at === null ? '' : `-${at}s`}-${scheme}.png`)
      await inTemp(`${name}.svg`, still, async (tmp) => {
        await browse(browser, ['--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${size.join(',')}`,
          `--blink-settings=preferredColorScheme=${flag}`, `--screenshot=${tmp}.png`, pathToFileURL(tmp).href], `drawing ${png}`)
        // Drawn beside the copy, so that a PNG of an earlier run is not taken for one that was never drawn.
        if (!fs.existsSync(`${tmp}.png`)) throw new Error(`the browser did not draw ${png}`)
        fs.copyFileSync(`${tmp}.png`, png)
      })
      console.log(png)
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2)
  const refuse = (msg) => { console.log(msg); process.exit(2) }
  if (!['build', 'check', 'render'].includes(command) || !rest.length || (command !== 'check' && rest.length < 2) || (command === 'build' && rest.length > 2)) refuse(USAGE)
  const browser = findBrowser() || refuse('No Chromium-family browser was found (Playwright, Chrome, Chromium, Edge). Set LCW_BROWSER to one. Nothing was checked.')
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop)
  process.stdout.on('error', () => {}) // its reader has gone, as in `| head -1`: the work goes on, and the exit code still tells
  try {
    if (command === 'check') process.exit(await check(browser, rest) ? 1 : 0)
    if (command === 'build') await build(browser, rest[0], rest[1])
    else await render(browser, rest[0], rest[1], rest.slice(2))
  } catch (err) {
    refuse(err.message)
  }
}
