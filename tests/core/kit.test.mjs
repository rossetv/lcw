import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { findBrowser } from '../../skills/visuals/picture.mjs'
import { tmp } from './helpers.mjs'

const TOOL = path.resolve(import.meta.dirname, '../../skills/visuals/picture.mjs')
const browserless = findBrowser() ? false : 'this machine has no browser to draw with'

/** The tool's run of a page that draws this script with the kit. Run outside any repository, so in no style. */
function build(script) {
  const dir = tmp('kit')
  fs.writeFileSync(`${dir}/page.html`, `<!doctype html><meta charset="utf-8"><body><script src="kit.js"></script><script>{ title('A', 'b'); ${script}; finish(200, 'x') }</script></body>`)
  return { ...spawnSync(process.execPath, [TOOL, 'build', `${dir}/page.html`, `${dir}/a.svg`], { encoding: 'utf8', cwd: dir }), file: `${dir}/a.svg` }
}

/** The picture this script draws, and what the tool says of it. */
function draw(script) {
  const built = build(script)
  assert.equal(built.status, 0, built.stdout + built.stderr)
  return { svg: fs.readFileSync(built.file, 'utf8'), said: built.stdout }
}

test('a picture in which nothing plays holds no animation, and no loop is told of it', { skip: browserless }, () => {
  const { svg, said } = draw("node([24, 90, 200, 60], { title: 'x' })")
  assert.deepEqual(svg.match(/animation|\.play|\.off/g) ?? [], [])
  assert.doesNotMatch(said, /loop/)
})

test('a chip has as much room before its icon as after its name, however long the name is', { skip: browserless }, () => {
  const { svg } = draw("chip(24, 90, 'a.md'); chip(24, 130, 'a-much-longer-name-of-a-file.test.mjs')")
  const chips = [...svg.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"[^>]*class="tint-yellow"\/>\n<g transform="translate\(([\d.]+) [^\n]*\n<text x="([\d.]+)" y="[\d.]+" text-anchor="middle" textLength="([\d.]+)"/g)]
  assert.equal(chips.length, 2)
  for (const [x, width, icon, middle, long] of chips.map((found) => found.slice(1).map(Number))) {
    const before = icon - x, after = x + width - middle - long / 2
    assert.ok(Math.abs(before - after) < 0.5, `${before} before and ${after} after`)
  }
})

test('a style that sets a typeface has its texts drawn in it and measured in it', { skip: browserless }, () => {
  const { svg } = draw("Object.assign(FAMILIES, { sans: 'monospace' }); note(24, 100, 'iiiiiiii'); note(24, 120, 'MMMMMMMM')")
  assert.match(svg, /\.f-small\{font:400 12px monospace\}/)
  const [thin, wide] = ['iiiiiiii', 'MMMMMMMM'].map((words) => new RegExp(`textLength="([\\d.]+)"[^>]*>${words}<`).exec(svg)[1])
  assert.equal(thin, wide) // as only a monospace has them
})

test('a style that sets how round a tile and the page are has both drawn so', { skip: browserless }, () => {
  const { svg } = draw("Object.assign(CORNERS, { tile: 0.5, page: 3 }); node([24, 90, 200, 60], { icon: 'page', title: 'x' })")
  const tile = /width="([\d.]+)" height="[\d.]+" rx="([\d.]+)" class="solid-/.exec(svg)
  assert.equal(+tile[2], tile[1] / 2)
  assert.match(svg, /rx="3" class="page"/)
})

const BOX = "const at = [24, 90, 200, 60]; node(at, { title: 'x' })"
/** What is left of a picture when all that plays is taken out of it. */
const still = (svg) => svg.replace(/<g class="play"[^>]*>[\s\S]*?<\/g>\n?/g, '').replace(/<path [^>]*class="play[^>]*>\n?/g, '')

test('no text is in anything that plays: the line under the title and every caption are there the whole time', { skip: browserless }, () => {
  const { svg } = draw(`${BOX}; story('The usual case', 'blue', [at, [[24, 160], [224, 160]]]); story('It fails', 'red', [at])`)
  assert.match(svg, /class="play"/)
  for (const words of ['A', 'b', 'x', 'The usual case', 'It fails']) assert.ok(still(svg).includes(`>${words}</text>`), words)
  assert.equal(still(svg).match(/<text/g).length, svg.match(/<text/g).length)
})

test('an older page that times a part by a story\'s seconds is still told that such parts are gone', { skip: browserless }, () => {
  for (const [gone, script] of [['during', "const { from, to } = story('Short', 'blue', [at]); during(from, to, () => {})"], ['enter', "enter(story('Short', 'blue', [at]).from + 0.5, () => {})"]]) {
    const { status, stdout } = build(`${BOX}; ${script}`)
    assert.notEqual(status, 0)
    assert.match(stdout, new RegExp(`${gone}\\(\\) is gone`))
  }
})

test('the captions make their own room: the drawing moves down and the picture grows by as much, more for a second row', { skip: browserless }, () => {
  const size = (captions) => {
    const { svg } = draw(`${BOX}; ${captions.map((words) => `story('${words}', 'blue', [at])`).join(';')}`)
    return { tall: +/viewBox="0 0 830 ([\d.]+)"/.exec(svg)[1], down: +(/translate\(0 ([\d.]+)\)/.exec(svg)?.[1] ?? 0) }
  }
  const long = 'A caption that takes up about half of the whole row'
  const [none, one, two] = [[], ['Short'], [long, long, long]].map(size)
  assert.deepEqual(none, { tall: 200, down: 0 })
  assert.ok(one.down > 0 && two.down > one.down, `${one.down} and ${two.down}`)
  for (const { tall, down } of [one, two]) assert.equal(tall, 200 + down)
})

test('what a style draws beside the title stays there when the captions move the drawing down', { skip: browserless }, () => {
  const { svg } = draw(`on(masthead, () => put('<path id="logo"/>')); put('<path id="drawing"/>'); ${BOX}; story('Short', 'blue', [at])`)
  const [logo, moved, drawing] = ['id="logo"', '<g transform="translate(0 28)">', 'id="drawing"'].map((what) => svg.indexOf(what))
  assert.ok(logo > 0 && logo < moved && moved < drawing, `${logo}, ${moved} and ${drawing}`)
})

test('a story lights a bubble and a chip as it does a box, a ring one outside each', { skip: browserless }, () => {
  const { svg } = draw("const said = bubble('left', 24, 90, 'Hello', { color: 'blue' }); const file = [24, 130, chip(24, 130, 'a.md'), 24]; story('A talk', 'blue', [said, file])")
  const sizes = (cls) => [...svg.matchAll(new RegExp(`<rect x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)" rx="[\\d.]+" class="${cls}"`, 'g'))].map((found) => found.slice(1).map(Number))
  const drawn = [...sizes('tint-blue'), ...sizes('tint-yellow')], rings = sizes('ring l-blue')
  assert.equal(drawn.length, 2)
  assert.deepEqual(rings.map(([x, y, w, h]) => [x + 1, y + 1, w - 2, h - 2].map((n) => +n.toFixed(1))), drawn)
})
