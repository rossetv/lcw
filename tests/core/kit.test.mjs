import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { findBrowser } from '../../skills/visuals/picture.mjs'
import { tmp } from './helpers.mjs'

const TOOL = path.resolve(import.meta.dirname, '../../skills/visuals/picture.mjs')
const browserless = findBrowser() ? false : 'this machine has no browser to draw with'

/** The picture this script draws with the kit, and what the tool says of it. Run outside any repository, so in no style. */
function draw(script) {
  const dir = tmp('kit')
  fs.writeFileSync(`${dir}/page.html`, `<!doctype html><meta charset="utf-8"><body><script src="kit.js"></script><script>{ title('A', 'b'); ${script}; finish(200, 'x') }</script></body>`)
  const built = spawnSync(process.execPath, [TOOL, 'build', `${dir}/page.html`, `${dir}/a.svg`], { encoding: 'utf8', cwd: dir })
  assert.equal(built.status, 0, built.stdout + built.stderr)
  return { svg: fs.readFileSync(`${dir}/a.svg`, 'utf8'), said: built.stdout }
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

test('a story tells its times, so that what a page plays with it comes and goes with its caption', { skip: browserless }, () => {
  const { svg } = draw(`const at = [24, 90, 200, 60]; node(at, { title: 'x' }); story('The first', 'blue', [at])
    const { from, to } = story('The second', 'green', [at]); during(from, to, () => note(300, 120, 'beside it'))`)
  const [caption, beside] = ['The second', 'beside it'].map((words) => new RegExp(`animation-name:(k\\d+)">\\n<text [^>]*>${words}<`).exec(svg)[1])
  assert.equal(beside, caption)
})
