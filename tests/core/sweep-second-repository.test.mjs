import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { git, makeRepo, tmp } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'
import { hunting, commit, passed } from './sweep-kit.mjs'

const HOOK = fileURLToPath(new URL('../../scripts/hook-publish.mjs', import.meta.url))

/** A sweep merged as it goes with a built wave in Review, and a second repository with a commit on `limits`, not on main. */
async function twoRepositories() {
  const t = await hunting()
  await t.cli('set', 'sweep.prs=merged')
  await t.cli('wave', 'add', '1')
  await t.start()
  commit(t.wt, 'fix.txt', 'fix\n')
  await t.cli('stage', 'Review')
  const bare = tmp('server-origin')
  git(bare, 'init', '-q', '--bare')
  const server = makeRepo()
  git(server, 'remote', 'add', 'origin', bare)
  git(server, 'checkout', '-q', '-b', 'limits')
  commit(server, 'cores.txt', '2\n')
  const ok = async (...a) => { const r = await t.cli(...a); assert.equal(r.code, 0, `${a.join(' ')}\n${r.out}`); return r }
  const also = (...more) => t.cli('wave', 'also', server, 'limits', '--to', 'main', '--wave', '1', ...more)
  const hook = async (command) => {
    const r = await hookIn(HOOK, { home: t.home, input: JSON.stringify({ session_id: 's1', cwd: t.repo, tool_name: 'Bash', tool_input: { command } }) })
    return r.code === 0 ? 'goes' : r.err
  }
  const land = async () => {
    await passed(t, 1)
    for (const step of ['final checks', 'merging']) await ok('wave', 'step', step)
  }
  return { ...t, server, ok, also, hook, land, push: `git -C ${server} push origin limits:main` }
}

test('a wave\'s work in a second repository goes out once the wave does, and stays free when it has shipped', async () => {
  const t = await twoRepositories()
  const unrecorded = await t.hook(t.push)
  assert.match(unrecorded, /another repository than the run's, and no wave has a branch of it on record/)
  assert.match(unrecorded, /^Next: .*`lcw wave also /m)
  assert.doesNotMatch(unrecorded, /This session's run is a sweep/)

  assert.match((await t.also('--by', 'a1')).out, /git -C \S+ push origin limits:main/)
  assert.match(await t.hook(t.push), /wave 1 is in Review/)
  await t.land()
  assert.equal(await t.hook(t.push), 'goes')
  await t.ok('wave', 'shipped', '--pr', '7')
  assert.equal(await t.hook(t.push), 'goes')
})

test('a branch recorded after the wave has shipped may go, though another wave is still being built', async () => {
  const t = await twoRepositories()
  await t.land()
  await t.ok('wave', 'shipped', '--pr', '7')
  await t.ok('wave', 'add', '1')
  await t.ok('wave', 'start')
  assert.notEqual(await t.hook(t.push), 'goes')
  assert.equal((await t.also('--by', 'a1')).code, 0)
  assert.equal(await t.hook(t.push), 'goes')
})

test('only the recorded commit goes, to the recorded branch of origin and without force', async () => {
  const t = await twoRepositories()
  await t.also('--by', 'a1')
  await t.land()
  const at = `git -C ${t.server} push`
  for (const command of [`${at} origin limits`, `${at} origin main`, `${at}`, `${at} --force origin limits:main`, `${at} -f origin limits:main`,
    `${at} --force-with-lease=main origin limits:main`, `${at} origin +limits:main`, `${at} --all origin`, `${at} --tags origin limits:main`,
    `${at} origin limits:main limits:other`, `${at} elsewhere limits:main`, `${at} origin :main`, `cd ${t.server} && npm publish`]) {
    assert.match(await t.hook(command), /^LCW: refused/, command)
  }
  commit(t.server, 'cores.txt', '4\n')
  assert.match(await t.hook(t.push), /on record at \w{8}, and this would send \w{8}/)
  await t.also('--by', 'a1')
  assert.equal(await t.hook(t.push), 'goes')
})

test('a pull request of the second repository\'s branch goes once the recorded commit is pushed, and is named by that branch', async () => {
  const t = await twoRepositories()
  await t.ok('wave', 'also', t.server, 'limits', '--by', 'a1', '--wave', '1')
  await t.land()
  const create = `cd ${t.server} && gh pr create --head limits`
  assert.match(await t.hook(create), /a commit that is not there/)
  git(t.server, 'push', '-q', 'origin', 'limits')
  assert.equal(await t.hook(create), 'goes')
  assert.equal(await t.hook(`cd ${t.server} && gh pr merge limits --merge`), 'goes')
  assert.match(await t.hook(`cd ${t.server} && gh pr merge 3 --merge`), /^LCW: refused/)
})

test('a branch is not recorded without a reviewer, from the run\'s own repository, or where it does not exist', async () => {
  const t = await twoRepositories()
  const before = t.state()
  for (const [args, why] of [[[t.server, 'limits'], /no reviewer is named/], [[t.repo, 'main', '--by', 'a1'], /the run's own repository/],
    [[t.server, 'none', '--by', 'a1'], /has no branch none/], [[tmp('plain'), 'main', '--by', 'a1'], /in no git repository/], [[t.server, '--by', 'a1'], /Usage/]]) {
    const r = await t.cli('wave', 'also', ...args, '--wave', '1')
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, why)
  }
  assert.deepEqual(t.state().sweep, before.sweep)
})
