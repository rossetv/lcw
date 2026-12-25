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
