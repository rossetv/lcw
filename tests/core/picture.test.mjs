import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { browse, faults, findBrowser, loopLength, ownLook, testBrowsers } from '../../skills/visuals/picture.mjs'
import { git, tmp } from './helpers.mjs'

const roomy = { left: 40, right: 40 }
const inBox = (box, edge = roomy) => ({ texts: [{ text: 'written by the hooks,', box, edge }], overlaps: [] })

test('a text that crosses its box is a fault, and so is one that keeps too little room; one with room is not', () => {
  assert.match(faults(inBox({ left: 16, right: -11.4, small: false }))[0], /runs 11\.4 px past the right of its box/)
  assert.match(faults(inBox({ left: 16, right: 3.7, small: false }))[0], /3\.7 px from the right of its box, and needs 8/)
  assert.deepEqual(faults(inBox({ left: 16, right: 8, small: false })), [])
})

test('a pill made to hug its text needs less room than a card', () => {
  assert.deepEqual(faults(inBox({ left: 6, right: 6, small: true })), [])
  assert.equal(faults(inBox({ left: 6, right: 6, small: false })).length, 1)
})

test('with wider letters a text may come close to its box and must not cross it', () => {
  assert.deepEqual(faults(inBox({ left: 16, right: 1, small: false }), { wider: true }), [])
  assert.equal(faults(inBox({ left: 16, right: -2, small: false }), { wider: true }).length, 1)
})

test('a text that runs over the bottom of its box is a fault, told once; a hair over is only the space under its letters', () => {
  const low = (bottom) => inBox({ left: 16, right: 40, bottom, small: false })
  assert.deepEqual(faults(low(-4.2)), ['"written by the hooks," runs 4.2 px past the bottom of its box'])
  assert.deepEqual(faults(low(-1)), [])
  assert.deepEqual(faults(low(-4.2), { wider: true }), []) // wider letters are no lower
})

test('a text at the picture\'s edge is a fault, in a box or not', () => {
  assert.match(faults(inBox(null, { left: 40, right: 2 }))[0], /2 px from the picture's edge/)
  assert.deepEqual(faults(inBox(null)), [])
})

test('two texts drawn over each other are a fault as drawn, and are not counted twice with wider letters', () => {
  const measured = { texts: [], overlaps: [['their text,', 'the saved frame']] }
  assert.deepEqual(faults(measured), ['"their text," and "the saved frame" are drawn over each other'])
  assert.deepEqual(faults(measured, { wider: true }), [])
})

test('the browser is the one LCW_BROWSER names, else the first known one on the PATH, else none', () => {
  const bin = tmp('bin'), empty = tmp('empty')
  const own = path.join(bin, 'my-browser'), chromium = path.join(bin, 'chromium')
  fs.writeFileSync(own, '')
  fs.writeFileSync(chromium, '')
  assert.equal(findBrowser({ LCW_BROWSER: own, PATH: bin }, ['chromium']), own)
  assert.equal(findBrowser({ LCW_BROWSER: path.join(bin, 'gone'), PATH: bin }, ['chromium']), chromium)
  assert.equal(findBrowser({ PATH: bin }, ['edge', 'chromium']), chromium)
  assert.equal(findBrowser({ PATH: empty }, ['chromium']), null)
})

test('the newest of the test browsers comes before an installed one', () => {
  const cache = tmp('browsers')
  const [old, newer] = ['chromium_headless_shell-987', 'chromium_headless_shell-1259'].map((n) => path.join(cache, n, 'chrome-mac', 'chrome-headless-shell'))
  for (const file of [old, newer]) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '') }
  fs.mkdirSync(path.join(cache, 'chromium_headless_shell-1300')) // a download that never finished
  const env = { PLAYWRIGHT_BROWSERS_PATH: cache }
  assert.deepEqual(testBrowsers(env, '/nowhere'), [newer, old])
  assert.equal(findBrowser(env), newer)
})

const TOOL = path.resolve(import.meta.dirname, '../../skills/visuals/picture.mjs')

test('the browser never uses the person\'s keychain or profile, to read a picture or to draw one, and leaves no profile behind', () => {
  const dir = tmp('fake-browser'), log = path.join(dir, 'log'), fake = path.join(dir, 'browser')
  fs.writeFileSync(fake, `#!${process.execPath}
const fs = require('node:fs'), args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n')
const png = args.find((a) => a.startsWith('--screenshot='))
if (png) fs.writeFileSync(png.slice(13), '')
`, { mode: 0o755 })
  fs.writeFileSync(path.join(dir, 'a.svg'), '<svg viewBox="0 0 10 10"></svg>')
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env: { ...process.env, LCW_BROWSER: fake } })
  run('check', path.join(dir, 'a.svg'))
  assert.equal(run('render', path.join(dir, 'a.svg'), dir).status, 0)
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  assert.ok(calls.some((a) => a.includes('--dump-dom')) && calls.some((a) => a.some((x) => x.startsWith('--screenshot='))))
  for (const args of calls) {
    assert.ok(args.includes('--use-mock-keychain'), args.join(' '))
    assert.ok(args.includes('--disable-features=MacAppCodeSignClone'), args.join(' '))
    const profile = args.find((a) => a.startsWith('--user-data-dir='))?.slice(16)
    assert.ok(profile && !fs.existsSync(profile), args.join(' '))
  }
})

test('with seconds, the whole picture at rest is drawn first, under the names it has with no seconds, and then each still', () => {
  const dir = tmp('stills'), fake = path.join(dir, 'browser')
  fs.writeFileSync(fake, `#!${process.execPath}
const args = process.argv.slice(2), { fileURLToPath } = require('node:url')
require('node:fs').copyFileSync(fileURLToPath(args.at(-1)), args.find((a) => a.startsWith('--screenshot=')).slice(13))
`, { mode: 0o755 })
  fs.writeFileSync(`${dir}/a.svg`, '<svg viewBox="0 0 10 10"></svg>')
  const drawn = (...seconds) => spawnSync(process.execPath, [TOOL, 'render', `${dir}/a.svg`, dir, ...seconds], { encoding: 'utf8', env: { ...process.env, LCW_BROWSER: fake } }).stdout.trim().split('\n').map((file) => path.basename(file))
  const rest = ['a-light.png', 'a-dark.png']
  assert.deepEqual(drawn(), rest)
  assert.deepEqual(drawn('2', '4.5'), [...rest, 'a-2s-light.png', 'a-2s-dark.png', 'a-4.5s-light.png', 'a-4.5s-dark.png'])
  assert.doesNotMatch(fs.readFileSync(`${dir}/a-light.png`, 'utf8'), /paused/)
  assert.match(fs.readFileSync(`${dir}/a-2s-light.png`, 'utf8'), /paused.*-2s/)
})

/** A stand-in for the browser, in a folder of its own: a shell script. */
function standIn(script) {
  const dir = tmp('stand-in'), browser = `${dir}/browser`
  fs.writeFileSync(browser, `#!/bin/sh\n${script.replaceAll('DIR', dir)}\n`, { mode: 0o755 })
  return { dir, browser, use: (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env: { ...process.env, LCW_BROWSER: browser } }) }
}
// Deaf to a gentle signal, as a browser that hangs may be.
const HANGS = 'trap "" TERM; echo $$ > DIR/pid.part; mv DIR/pid.part DIR/pid; exec sleep 60'
const until = async (done, what) => {
  for (const end = Date.now() + 10_000; !done();) {
    assert.ok(Date.now() < end, what)
    await new Promise((later) => setTimeout(later, 20))
  }
}
const ended = (dir) => { try { process.kill(+fs.readFileSync(`${dir}/pid`, 'utf8'), 0); return false } catch (err) { return err.code === 'ESRCH' } }

test('a picture whose size is no size is refused before a browser starts, which would hang on it', () => {
  const { dir, use } = standIn('echo "$@" >> DIR/log; for a in "$@"; do case $a in --screenshot=*) : > "${a#--screenshot=}";; esac; done')
  const drawn = (box) => { fs.writeFileSync(`${dir}/a.svg`, `<svg viewBox="${box}"></svg>`); return use('render', `${dir}/a.svg`, dir) }
  for (const box of ['0 0 0 100', '0 0 100 undefined', '0 0 NaN 100', '0 0 100 1.2.3', '0 0 100 -5', '0 0 100', '0 0 10001 100']) {
    const r = drawn(box)
    assert.equal(r.status, 2, box)
    assert.ok(r.stdout.includes(`its viewBox is "${box}"`) && /above 0 and at most 10000/.test(r.stdout), r.stdout)
  }
  assert.ok(!fs.existsSync(`${dir}/log`))
  assert.equal(drawn('-5 -5 10000 99.5').status, 0)
  assert.match(fs.readFileSync(`${dir}/log`, 'utf8'), /--window-size=10000,100 /)
})

test('a browser that hangs is ended at the time limit, and what it was doing is said', async () => {
  const { dir, browser } = standIn(HANGS)
  // On a busy machine the stand-in may be ended before it has said who it is: then once more, with a longer limit.
  for (const limit of [1, 5, 25]) {
    await assert.rejects(browse(browser, [], 'reading a.svg', limit), new RegExp(`hung while reading a\\.svg, and was ended after ${limit} seconds`))
    if (fs.existsSync(`${dir}/pid`)) break
  }
  await until(() => ended(dir), 'the browser lives on')
})

test('stopping the tool ends its browser too, and leaves no temporary folder', async () => {
  const { dir, browser } = standIn(HANGS), temp = tmp('temp')
  fs.writeFileSync(`${dir}/a.svg`, '<svg viewBox="0 0 10 10"></svg>')
  const tool = spawn(process.execPath, [TOOL, 'render', `${dir}/a.svg`, dir], { env: { ...process.env, LCW_BROWSER: browser, TMPDIR: temp }, stdio: 'ignore' })
  const closed = new Promise((done) => tool.on('close', done))
  await until(() => fs.existsSync(`${dir}/pid`), 'the browser never started')
  tool.kill('SIGTERM')
  assert.notEqual(await closed, 0)
  await until(() => ended(dir), 'the browser lives on')
  assert.deepEqual(fs.readdirSync(temp), [])
})

test('a stop that comes just as a browser ends by itself is not lost', () => {
  const { dir, use } = standIn('for a in "$@"; do case $a in --screenshot=*) : > "${a#--screenshot=}";; esac; done; [ -e DIR/once ] || { : > DIR/once; kill -TERM $PPID; }')
  fs.writeFileSync(`${dir}/a.svg`, '<svg viewBox="0 0 10 10"></svg>')
  const r = use('render', `${dir}/a.svg`, dir)
  assert.equal(r.status, 2, r.stdout)
  assert.match(r.stdout, /^Stopped while drawing .*a-light\.png/)
})

test('when nobody reads what it says any more, the check still ends as it would have, and leaves no temporary folder', async () => {
  const { dir, browser } = standIn(`echo '<pre id="measured">{"texts":[],"overlaps":[]}</pre>'`), temp = tmp('temp')
  fs.writeFileSync(`${dir}/a.svg`, '<svg viewBox="0 0 10 10"></svg>')
  const tool = spawn(process.execPath, [TOOL, 'check', ...Array(3).fill(`${dir}/a.svg`)], { env: { ...process.env, LCW_BROWSER: browser, TMPDIR: temp } })
  tool.stdout.destroy()
  let said = ''
  tool.stderr.on('data', (data) => { said += data })
  assert.equal(await new Promise((done) => tool.on('close', done)), 0, said)
  assert.equal(said, '')
  assert.deepEqual(fs.readdirSync(temp), [])
})

test('a file that is not there is said to be missing, and no browser is blamed for it', () => {
  const { dir, use } = standIn('exit 1'), gone = `${dir}/nothere`
  for (const args of [['check', gone], ['build', gone, `${dir}/a.svg`], ['render', gone, dir]]) {
    const r = use(...args)
    assert.equal(r.status, 2, args[0])
    assert.match(r.stdout, /no such file.*nothere/)
    assert.doesNotMatch(r.stdout, /browser failed/)
  }
})

test('a browser that fails never leaves a command saying all is well', () => {
  const page = '<pre id="picture">&lt;svg/&gt;</pre><pre id="measured">{"texts":[],"overlaps":[]}</pre>'
  // It ends with an error though it gave an answer, it gives none, or it answers once, for the page, and fails at reading the picture.
  for (const script of [`echo '${page}'; exit 1`, 'exit 0', `[ -e DIR/once ] && exit 0; : > DIR/once; echo '${page}'`]) {
    for (const command of ['build', 'check', 'render']) {
      const { dir, use } = standIn(script)
      for (const name of ['page.html', 'a.svg']) fs.writeFileSync(`${dir}/${name}`, '<svg viewBox="0 0 10 10"></svg>')
      for (const name of ['a-light.png', 'a-dark.png']) fs.writeFileSync(`${dir}/${name}`, 'of an earlier run')
      const r = use(command, ...{ build: [`${dir}/page.html`, `${dir}/a.svg`], check: [`${dir}/a.svg`], render: [`${dir}/a.svg`, dir] }[command])
      assert.equal(r.status, 2, `${command} with ${script}: ${r.stdout}`)
    }
  }
})

test('when a page is refused, the older picture at its path is left as it is, and named as old, since the check would pass it', () => {
  const old = '<svg viewBox="0 0 10 10">the only copy</svg>\n'
  for (const script of [`echo '<pre id="picture-error">no icon "nope"</pre>'`, `echo '<p>no picture</p>'`, 'exit 1']) {
    const { dir, use } = standIn(script), file = `${dir}/a.svg`
    fs.writeFileSync(`${dir}/page.html`, '')
    const build = () => use('build', `${dir}/page.html`, file)
    const first = build()
    assert.equal(first.status, 2)
    assert.match(first.stdout, /Nothing was written\.\n$/)
    assert.ok(!fs.existsSync(file))
    fs.writeFileSync(file, old)
    const again = build()
    assert.equal(again.status, 2)
    assert.ok(again.stdout.endsWith(`Nothing was written. ${file} is still the old picture: it was not built again.\n`), again.stdout)
    assert.equal(fs.readFileSync(file, 'utf8'), old)
  }
})

const browserless = findBrowser() ? false : 'this machine has no browser to draw with'
// Run from outside any repository unless told, so that the style of the one these tests are in changes nothing.
const draw = (script, { dir = tmp('kit'), cwd = dir, env } = {}) => {
  fs.writeFileSync(`${dir}/page.html`, script.replace("<this skill's folder>", pathToFileURL(path.dirname(TOOL)).href))
  const built = spawnSync(process.execPath, [TOOL, 'build', `${dir}/page.html`, `${dir}/a.svg`], { encoding: 'utf8', cwd, env: { ...process.env, ...env } })
  return { ...built, file: `${dir}/a.svg` }
}

test('the page the visuals skill shows builds, passes the check, plays, and stands still for a reader who wants less motion', { skip: browserless }, () => {
  const skill = fs.readFileSync(path.join(path.dirname(TOOL), 'SKILL.md'), 'utf8')
  const r = draw(/```html\n([\s\S]*?)```/.exec(skill)[1])
  assert.equal(r.status, 0, r.stderr)
  const checked = spawnSync(process.execPath, [TOOL, 'check', r.file], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  const svg = fs.readFileSync(r.file, 'utf8')
  assert.match(svg, /@keyframes k0/)
  assert.match(svg, /prefers-reduced-motion:reduce\)\{\.play\{animation:none/)
  assert.doesNotMatch(svg, /[«»]|NaN|undefined/)
})

test('the check finds the line that runs over the bottom of its box, and leaves the one that ends inside it', { skip: browserless }, () => {
  const file = `${tmp('low')}/a.svg`
  fs.writeFileSync(file, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" font-family="sans-serif" font-size="13"><rect x="20" y="20" width="200" height="60"/><text x="40" y="60">ends inside</text><text x="40" y="82">runs over</text></svg>')
  const r = spawnSync(process.execPath, [TOOL, 'check', file], { encoding: 'utf8' })
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stdout, /1 to fix:\n  "runs over" runs [\d.]+ px past the bottom of its box/)
})

/** What the check says of a picture drawn by hand with these parts, and these style rules. */
function checkDrawn(parts, css = '') {
  const file = `${tmp('seen')}/a.svg`
  fs.writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200" font-family="sans-serif" font-size="13"><style>${css}</style>${parts}</svg>`)
  return spawnSync(process.execPath, [TOOL, 'check', file], { encoding: 'utf8' })
}
const refused = (r, lines) => {
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.deepEqual(r.stdout.split('\n').filter((line) => /cannot be seen|fainter/.test(line)), lines.map((line) => `  ${line}`))
  assert.match(r.stdout, /let the motion add a mark instead/)
}
const passed = (r) => {
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /Nothing to fix\./)
}

test('a text that fades out and in is refused, with the seconds it is gone for, though it is there at rest', { skip: browserless }, () => {
  // Two that go together share a line, and the one that only dips for a fifth of a second is not missed.
  refused(checkDrawn('<g class="a"><text x="40" y="40">first</text><text x="40" y="60">second</text></g><text class="b" x="40" y="90">third</text>',
    '.a{animation:a 4s linear infinite}.b{animation:b 4s linear infinite}@keyframes a{0%,24%{opacity:1}26%,49%{opacity:0}51%,100%{opacity:1}}@keyframes b{0%,75%{opacity:1}77.5%{opacity:.5}80%,100%{opacity:1}}'),
  ['"first" and "second" cannot be seen from 1 to 2.1 s', '"third" grows fainter from 3.1 to 3.2 s'])
})

const RING = '<rect class="ring" x="20" y="20" width="100" height="30" fill="none"/>'
const RINGS = '.ring{animation:ring 2s linear infinite}@keyframes ring{50%{opacity:0}}'

test('a text that is never seen at any moment, such as the words for dark mode in light, is no fault', { skip: browserless }, () => {
  passed(checkDrawn(`<text class="light" x="40" y="60">by day</text><text class="dark" x="40" y="60">by night</text><g opacity="0.1"><text x="40" y="90" fill-opacity="0.2">unseen</text></g><text x="40" y="120"><tspan visibility="hidden">part</tspan> of it</text>${RING}`,
    `.dark{display:none}@media (prefers-color-scheme:dark){.light{display:none}.dark{display:inline}}${RINGS}`))
})

test('a text that pops in from no size is refused for the time it has none', { skip: browserless }, () => {
  refused(checkDrawn('<text class="a" x="40" y="40">pops</text>', '.a{transform-box:fill-box;animation:a 2s steps(1,end) infinite}@keyframes a{0%{transform:scale(0)}50%{transform:none}}'),
    ['"pops" cannot be seen from 0 to 1 s'])
})

test('a text that slides in from off the picture is refused, and one that only shifts within it is not', { skip: browserless }, () => {
  refused(checkDrawn('<text class="a" x="40" y="40">slides</text><text class="b" x="40" y="80">shifts</text>',
    '.a{animation:a 2s steps(1,end) infinite}@keyframes a{0%{transform:translate(-900px,0)}50%{transform:none}}.b{animation:b 2s linear infinite}@keyframes b{50%{transform:translate(20px,0)}}'),
  ['"slides" cannot be seen from 0 to 1 s'])
})

test('a blink in a very long loop is not stepped over, and a text that blinks many times is told on a short line', { skip: browserless }, () => {
  refused(checkDrawn('<text class="a" x="40" y="40">once</text><text class="b" x="40" y="80">often</text>',
    '.a{animation:a 1000s steps(1,end) infinite}@keyframes a{0%{opacity:1}5.025%{opacity:0}5.045%{opacity:1}}.b{animation:b 2s steps(1,end) infinite}@keyframes b{50%{opacity:0}}'),
  ['"once" cannot be seen from 50.3 to 50.5 s', '"often" cannot be seen from 1 to 2 s and from 3 to 4 s and from 5 to 6 s and 47 more times'])
})

test('a quiet text that stays as faint as it is at rest is no fault', { skip: browserless }, () => {
  passed(checkDrawn(`<text x="40" y="40" opacity="0.6">quiet</text>${RING}`, RINGS))
})

test('a text that dims and comes back is said to grow fainter', { skip: browserless }, () => {
  refused(checkDrawn('<text class="a" x="40" y="40">dims</text><text class="a" x="40" y="70">too</text>', '.a{animation:a 2s linear infinite}@keyframes a{50%{opacity:.5}}'),
    ['"dims" and "too" grow fainter from 0.1 to 2 s'])
})

test('a text that only the loop brings in is refused for the rest and for the loop', { skip: browserless }, () => {
  refused(checkDrawn('<text class="a" x="40" y="40">late</text>', '.a{opacity:0;animation:a 2s steps(1,end) infinite}@keyframes a{50%{opacity:1}}'),
    ['"late" cannot be seen at rest, nor from 0 to 1 s'])
})

test('a text hidden by a SMIL set or animate is refused, also when another\'s end starts it', { skip: browserless }, () => {
  refused(checkDrawn(`<text x="40" y="40">set<set attributeName="visibility" to="hidden" begin="1s" end="2s"/></text>
    <g><animate id="fade" attributeName="opacity" values="1;0;1" dur="2s" begin="1s"/><text x="40" y="70">animated</text></g>
    <text x="40" y="100">chained<set attributeName="display" to="none" begin="fade.end+1s"/></text>`),
  ['"set" cannot be seen from 1 to 2 s', '"animated" cannot be seen from 1.1 to 3 s', '"chained" cannot be seen from 4 s to the end of its loop'])
})

test('marks that come and go, and a text that only moves, are not faults', { skip: browserless }, () => {
  passed(checkDrawn('<rect class="ring" x="20" y="20" width="100" height="30" fill="none"/><text class="move" x="40" y="40">moves</text><circle r="4"><set attributeName="display" to="none" begin="1s"/><animateMotion path="M0 0h50" dur="2s" repeatCount="indefinite"/></circle>',
    '.ring{opacity:0;animation:ring 2s linear infinite}@keyframes ring{50%{opacity:1}}.move{animation:move 2s linear infinite}@keyframes move{50%{transform:translate(20px,0)}}'))
})

test('a picture built by the kit with two stories is not refused for its marks', { skip: browserless }, () => {
  const r = draw(`<!doctype html><body><script src="<this skill's folder>/kit.js"></script><script>
    title('A', 'b'); const from = [24, 140, 200, 60], to = [400, 140, 200, 60]; node(from, { title: 'x' }); node(to, { title: 'y' }); arrow([[224, 170], [400, 170]])
    story('It works', 'green', [from, [[224, 170], [400, 170]], to]); story('It fails', 'red', [to]); finish(240, 'x')</script></body>`)
  assert.equal(r.status, 0, r.stderr)
  passed(spawnSync(process.execPath, [TOOL, 'check', r.file], { encoding: 'utf8' }))
})

test('a mistake in a page drawn with the kit is told, and no picture is written', { skip: browserless }, () => {
  const r = draw(`<!doctype html><body><script src="<this skill's folder>/kit.js"></script><script>title('A', 'b'); node([24, 90, 200, 60], { icon: 'nope', title: 'x' })</script></body>`)
  assert.notEqual(r.status, 0)
  assert.match(r.stdout + r.stderr, /no icon "nope"/)
  assert.ok(!fs.existsSync(r.file))
})

test('the loop of a picture is its longest animation, however the time is written', () => {
  assert.equal(loopLength('<svg><style>.a{animation:k0 8.5s linear infinite}.b{animation-duration:12s}.c{animation:blink 900ms steps(1) infinite;animation-delay:-20s}</style></svg>'), 12)
  assert.equal(loopLength('<svg><style>.a{animation:none}</style><text>30s</text></svg>'), 0)
})

test('a loop too long to sit through is said, and still builds', { skip: browserless }, () => {
  const page = (time) => `<!doctype html><body><script src="<this skill's folder>/kit.js"></script><script>title('A', 'b'); const at = [24, 90, 200, 60]; node(at, { title: 'x' }); story('It works', 'blue', [{ box: at, time: ${time} }]); finish(180, 'x')</script></body>`
  const [slow, brisk] = [draw(page(14)), draw(page(3))]
  assert.equal(slow.status, 0, slow.stderr)
  assert.match(slow.stdout, /too long to sit through/)
  assert.match(brisk.stdout, /Its loop takes/)
  assert.doesNotMatch(brisk.stdout, /too long/)
})

test('a page that brings a part in for a time is told what to do instead, and no picture is written', { skip: browserless }, () => {
  for (const [name, call] of [['enter', 'enter(3, () => note(24, 120, "x"))'], ['during', 'during(2, 3, () => note(24, 120, "x"))']]) {
    const r = draw(`<!doctype html><body><script src="<this skill's folder>/kit.js"></script><script>title('A', 'b'); ${call}; finish(180, 'x')</script></body>`)
    assert.notEqual(r.status, 0)
    assert.match(r.stdout + r.stderr, new RegExp(`${name}\\(\\) is gone, because everything a reader reads is in the picture the whole time.*let a story light its box.*give each its own`))
    assert.ok(!fs.existsSync(r.file))
  }
})

/** A repository whose picture style fills blue with this colour and has one shape beside it, or that has no style. */
function repository(blue) {
  const top = tmp('repository')
  git(top, 'init', '-q')
  if (blue) {
    fs.mkdirSync(`${top}/docs/pictures/source`, { recursive: true })
    fs.writeFileSync(`${top}/docs/pictures/source/style.js`, `const STYLE = { blue: '${blue}' }; COLORS.blue[3] = STYLE.blue; globalThis.times = (globalThis.times || 0) + 1`)
    fs.writeFileSync(`${top}/docs/pictures/source/parts.js`, 'const shape = STYLE.blue; function stamp() { put(`<path class="stamp" data-of="${shape}"/>`) }')
  }
  return top
}
// It knows nothing of a style. The stamp is there only where the shapes were loaded, and its words are in a file beside it.
const PLAIN = `<!doctype html><body><script src="<this skill's folder>/kit.js"></script><script src="words.js"></script><script>title('A', 'b'); node([24, 90, 200, 60], { icon: 'page', title: words }); globalThis.stamp?.(); finish(180, 'x')</script></body>`
const plain = (options) => {
  const dir = tmp('page')
  fs.writeFileSync(`${dir}/words.js`, "const words = 'its own words'")
  return draw(PLAIN, { dir, ...options })
}
const SAID = 'docs/pictures/source/style.js'

test('a page that knows nothing of the repository\'s style is drawn in it, with its shapes, and leaves no copy behind', { skip: browserless }, () => {
  const temp = tmp('temp'), top = repository('#123456')
  const r = plain({ cwd: top, env: { TMPDIR: temp } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const svg = fs.readFileSync(r.file, 'utf8')
  assert.match(svg, /--blue-solid:#123456/)
  assert.match(svg, /class="stamp" data-of="#123456"/)
  assert.match(svg, /its own words/)
  assert.ok(r.stdout.includes(` ${top}/${SAID}.\n`), r.stdout) // whole, or a build run from another repository would not show whose style it took
  assert.deepEqual(fs.readdirSync(temp).filter((name) => name.startsWith('lcw-picture-')), [])
})

test('in a repository with no style, a page keeps the kit\'s look and nothing is said about it', { skip: browserless }, () => {
  const r = plain({ cwd: repository() })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(fs.readFileSync(r.file, 'utf8'), /--blue-solid:#0969da/)
  assert.doesNotMatch(r.stdout, /style/)
})

test('a page that loads a style itself gets nothing added, neither the style again nor the shapes', { skip: browserless }, () => {
  const r = draw(PLAIN.replace('<script src="words.js">', `<script src="${SAID}">`).replace('title: words', 'title: `${times} ${typeof stamp}`'), { dir: repository('#123456') })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(fs.readFileSync(r.file, 'utf8'), />1 undefined</)
  assert.doesNotMatch(r.stdout, /style/)
})

test('the style is that of the repository the page is in, wherever the build is run from', { skip: browserless }, () => {
  const dir = `${repository('#123456')}/drafts`
  fs.mkdirSync(dir)
  const r = draw(PLAIN.replace('title: words', "title: 'x'"), { dir, cwd: repository('#654321') })
  assert.match(fs.readFileSync(r.file, 'utf8'), /--blue-solid:#123456/)
})

test('a page that loads a file whose name only ends like the style\'s still gets the repository\'s style', { skip: browserless }, () => {
  const r = draw(PLAIN.replace('words.js', 'my-style.js').replace('title: words', "title: 'x'"), { cwd: repository('#123456') })
  assert.match(fs.readFileSync(r.file, 'utf8'), /--blue-solid:#123456/)
})

test('a page that asks for plain kit.js gets the kit beside the tool, in the repository\'s style and in none', { skip: browserless }, () => {
  const page = PLAIN.replace("<this skill's folder>/", '').replace('title: words', "title: 'x'")
  for (const [cwd, blue, named] of [[repository('#123456'), '#123456', true], [repository(), '#0969da', false]]) {
    const r = draw(page, { cwd })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(fs.readFileSync(r.file, 'utf8').includes(`--blue-solid:${blue}`), blue)
    assert.equal(r.stdout.includes(SAID), named, r.stdout)
  }
})

test('a page with a kit.js of its own beside it is drawn with that one', { skip: browserless }, () => {
  const dir = tmp('own-kit')
  fs.writeFileSync(`${dir}/kit.js`, `document.getElementById('picture').textContent = '<svg xmlns="http://www.w3.org/2000/svg" aria-label="its own kit"/>'`)
  const r = draw('<!doctype html><body><textarea id="picture"></textarea><script src="kit.js"></script></body>', { dir })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(fs.readFileSync(r.file, 'utf8'), /its own kit/)
})

test('when a page fails with the repository\'s style, the error names the style file by its full path, since the author may not know of it', { skip: browserless }, () => {
  const top = repository('#123456')
  fs.writeFileSync(`${top}/${SAID}`, 'const STYLE = {')
  const r = plain({ cwd: top })
  assert.notEqual(r.status, 0)
  assert.ok(r.stdout.includes(` ${top}/${SAID}. `), r.stdout)
})

test('a page that sets a colour of its own is told so, not sent to the style file, and is built all the same', { skip: browserless }, () => {
  const r = draw(`<!doctype html><body><script src="<this skill's folder>/kit.js"></script><script>title('A', 'b'); put('<path fill="#ff0000"/>'); finish(180, 'x')</script></body>`, { cwd: repository('#123456') })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const advice = r.stdout.split('\n').find((line) => line.includes('1 colour of its own (#ff0000)'))
  assert.ok(advice, r.stdout)
  assert.doesNotMatch(advice, /style/) // a style changes only when the person asks for it
  assert.ok(fs.existsSync(r.file))
})

test('the colours and fonts a page writes itself are counted once each, wherever they are written', () => {
  const page = `<style>.a{border:1px solid #F00;font: 600 13px/1.4 Georgia}</style><script>
    put('<path fill="#f00" stroke="#00ff0080"/><text font-size="12" style="font-family:Georgia">x</text>')
    const own = ['#abcdef', 'rgba(0, 0, 0, .5)', "hsl(10 20% 30%)"], grey = { color: '#333' }</script>`
  assert.deepEqual(ownLook(page), {
    colors: ['#f00', '#00ff0080', '#abcdef', 'rgba(0,0,0,.5)', 'hsl(10 20% 30%)', '#333'],
    fonts: ['font:600 13px/1.4 Georgia', 'font-size="12"', 'font-family:Georgia'],
  })
})

test('an image in the page, an id, a pull request\'s number and the kit\'s own font names are no colours or fonts of its own', () => {
  const page = `<img src="data:image/svg+xml,<svg fill='#ff0000' font-size='3'/>"><a href="#add">x</a><script>
    put('<path fill="url(#fade)"/>'); document.querySelector('#bed')
    note(24, 90, 'Colour is said in #123, and closes #456789', { font: 'small', color: 'quiet', width: 90 }); chip(24, 120, '#123')</script>`
  assert.deepEqual(ownLook(page), { colors: [], fonts: [] })
})
