import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmp, git, begin, makeRepo, cli, REVIEWER } from './helpers.mjs'
import { hunting, shipping, commit } from './sweep-kit.mjs'

/** A bare repository that takes t.repo's pushes, a pre-push hook that notes the folder it runs in, and a picture to push. */
function pictureKit(t) {
  const bare = tmp('bare')
  git(bare, 'init', '-q', '--bare')
  if (!git(t.repo, 'remote')) git(t.repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')
  git(t.repo, 'remote', 'set-url', '--push', 'origin', bare)
  const seen = `${tmp('hook')}/seen`
  fs.mkdirSync(`${t.repo}/.git/hooks`, { recursive: true })
  fs.writeFileSync(`${t.repo}/.git/hooks/pre-push`, `#!/bin/sh\ngit rev-parse --show-toplevel >> '${seen}'\n`, { mode: 0o755 })
  const file = `${tmp('pictures')}/what.svg`
  fs.writeFileSync(file, '<svg xmlns="http://www.w3.org/2000/svg"/>')
  const pushed = () => git(bare, 'for-each-ref', '--format=%(objectname)', 'refs/lcw/pictures').split('\n').filter(Boolean)
  return { bare, file, pushed, hookRanIn: () => fs.readFileSync(seen, 'utf8').trim().split('\n') }
}

test('pictures are pushed from the run\'s worktree, so the repository\'s pre-push hook judges the run\'s own files', async () => {
  const t = await begin('pics')
  const k = pictureKit(t)
  const wt = (await t.cli('worktree')).out.trim()
  const r = await t.cli('pictures', k.file)
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(k.hookRanIn(), [wt])
  git(t.repo, 'worktree', 'remove', wt)
  const later = await t.cli('pictures', k.file)
  assert.equal(later.code, 0, later.out)
  assert.deepEqual(k.hookRanIn(), [wt, t.repo], 'with the worktree gone, the main checkout')
})

test('every wave\'s pictures stay reachable, each pushed from its own wave\'s worktree', async () => {
  const t = await hunting('tidy')
  const k = pictureKit(t)
  await t.cli('wave', 'add', '2', '3')
  await t.start()
  const first = t.wt
  await t.start()
  assert.notEqual(t.wt, first)
  // a wave's branch is pushed from its merging step on
  t.edit((s) => { for (const w of s.sweep.waves) Object.assign(w, { stage: 'Ship', step: 'merging' }) })
  const linked = []
  for (const n of ['1', '2']) {
    fs.appendFileSync(k.file, `<!-- wave ${n} -->`)
    const r = await t.cli('pictures', k.file, '--wave', n)
    assert.equal(r.code, 0, r.out)
    linked.push(/^https:\/\/github\.com\/acme\/widgets\/raw\/(\w+)\/what\.svg\n$/.exec(r.out)[1])
  }
  assert.deepEqual(k.pushed().sort(), linked.sort())
  assert.deepEqual(k.hookRanIn(), [first, t.wt])
  assert.match(fs.readFileSync(`${t.dir}/waves/2/ledger.md`, 'utf8'), /pictures pushed/)
  assert.match((await t.cli('pictures', k.file)).out, /--wave <n>/, 'with several waves open, it says how to name one')
})

test('a wave at its merging step with a failing fix publishes no pictures, and is told which fix', async () => {
  const t = await hunting('tidy')
  const k = pictureKit(t)
  await t.cli('wave', 'add', '1')
  await t.start()
  t.edit((s) => { Object.assign(s.sweep.waves[0], { stage: 'Ship', step: 'merging', requirements: [{ id: 'F1', title: 'the 404', status: 'failing' }] }) })
  const r = await t.cli('pictures', k.file)
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /refused to push pictures: .*F1 failing/)
  assert.deepEqual(k.pushed(), [])
})

test('pictures of a sweep with no wave open are pushed from the last wave\'s worktree, which holds the sweep\'s work', async () => {
  const t = await shipping(1, 'tidy')
  const k = pictureKit(t)
  commit(t.wt, 'b.txt', 'two\n')
  await t.cli('req', 'add', 'F1', 'a fix')
  await t.cli('req', 'F1', 'pass', '--by', REVIEWER)
  await t.ship()
  assert.equal(t.state().sweep.waves[0].status, 'shipped')
  const r = await t.cli('pictures', k.file)
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(k.hookRanIn(), [t.wt])
})

test('one pull request at the end takes its pictures from the last wave that landed, never from one still being built', async () => {
  const t = await shipping(1, 'tidy')
  const k = pictureKit(t)
  await t.cli('set', 'sweep.prs=end')
  commit(t.wt, 'b.txt', 'two\n')
  await t.cli('req', 'add', 'F1', 'a fix')
  await t.cli('req', 'F1', 'pass', '--by', REVIEWER)
  await t.ship()
  const landed = t.wt
  await t.cli('wave', 'add', '2')
  await t.start()
  assert.notEqual(t.wt, landed)
  const r = await t.cli('pictures', k.file)
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(k.hookRanIn(), [landed])
  assert.doesNotMatch(r.out, /note:/)
})

test('with no run, pictures go out from the folder lcw runs in, named after its branch', async () => {
  const repo = makeRepo()
  const k = pictureKit({ repo })
  git(repo, 'checkout', '-q', '-b', 'fix/late-reminder')
  const lcw = (...args) => cli(args, { home: tmp('home'), cwd: repo, session: 'small' })
  const r = await lcw('pictures', k.file)
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /^https:\/\/github\.com\/acme\/widgets\/raw\/\w+\/what\.svg\n$/)
  assert.deepEqual(k.pushed(), [/raw\/(\w+)\//.exec(r.out)[1]])
  assert.match(git(k.bare, 'for-each-ref', '--format=%(refname)', 'refs/lcw/pictures'), /^refs\/lcw\/pictures\/fix\/late-reminder-\w{12}$/)
  assert.deepEqual(k.hookRanIn(), [repo])
  const wave = await lcw('pictures', k.file, '--wave', '1')
  assert.equal(wave.code, 1)
  assert.match(wave.out, /No LCW run/)
})

test('a run in another repository never gets the pictures of the one lcw runs in', async () => {
  const t = await begin('pics')
  const theirs = pictureKit(t)
  const repo = makeRepo()
  const k = pictureKit({ repo })
  const r = await cli(['pictures', k.file], { home: t.home, cwd: repo, session: 's1' })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /note: pushed to the repository you are in/)
  assert.equal(k.pushed().length, 1)
  assert.deepEqual(theirs.pushed(), [])
})

const keygen = spawnSync('ssh-keygen', ['-?']).error ? 'this machine has no ssh-keygen' : false
test('the pictures\' commit is signed where the repository signs its commits, and nothing is pushed when signing fails', { skip: keygen }, async () => {
  const t = await begin('pics')
  const k = pictureKit(t)
  const key = `${tmp('key')}/id`
  assert.equal(spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key]).status, 0)
  for (const [name, value] of [['gpg.format', 'ssh'], ['user.signingkey', key], ['commit.gpgsign', 'true']]) git(t.repo, 'config', name, value)
  const r = await t.cli('pictures', k.file)
  assert.equal(r.code, 0, r.out)
  const [signed] = k.pushed()
  assert.match(git(k.bare, 'cat-file', 'commit', signed), /^gpgsig -----BEGIN SSH SIGNATURE-----$/m)
  git(t.repo, 'config', 'user.signingkey', `${key}-gone`)
  fs.appendFileSync(k.file, '<!-- redrawn -->')
  const refused = await t.cli('pictures', k.file)
  assert.equal(refused.code, 1)
  assert.match(refused.out, /could not sign.*Nothing was pushed/s)
  assert.deepEqual(k.pushed(), [signed])
})

/** No run, in a clone of someone else's repository (origin) with the person's own fork as a second remote, each with a repository of its own behind it. */
function forked() {
  const repo = makeRepo()
  const k = pictureKit({ repo })
  const mine = tmp('fork')
  git(mine, 'init', '-q', '--bare')
  git(repo, 'remote', 'add', 'fork', 'https://github.com/me/widgets.git')
  git(repo, 'remote', 'set-url', '--push', 'fork', mine)
  const o = { home: tmp('home'), cwd: repo, session: 'small' }
  const refs = (at) => git(at, 'for-each-ref', 'refs/lcw/pictures').split('\n').filter(Boolean).length
  const lcw = (...args) => cli(['pictures', k.file, ...args], o)
  /** Pushes, and says which of the two got it, after checking that the link is to the same one. */
  const went = async (...args) => {
    const before = [refs(k.bare), refs(mine)]
    fs.appendFileSync(k.file, '<!-- redrawn -->')
    const r = await lcw(...args)
    assert.equal(r.code, 0, r.out)
    const to = refs(mine) > before[1] ? 'me' : 'acme'
    assert.deepEqual([refs(k.bare) - before[0], refs(mine) - before[1]], to === 'me' ? [0, 1] : [1, 0])
    assert.match(r.out, new RegExp(`^https://github\\.com/${to}/widgets/raw/`))
    return to
  }
  const refused = async (why, ...args) => {
    const before = [refs(k.bare), refs(mine)]
    const r = await lcw(...args)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, why)
    assert.match(r.out, /Nothing was pushed\./)
    assert.deepEqual([refs(k.bare), refs(mine)], before)
  }
  return { repo, went, refused }
}

test('with two GitHub remotes and no setting that says which, pictures are pushed only where --remote says', async () => {
  const t = forked()
  await t.refused(/fork and origin.*--remote <name>/)
  assert.equal(await t.went('--remote', 'fork'), 'me')
  assert.equal(await t.went('--remote', 'origin'), 'acme')
  await t.refused(/nowhere is no remote/, '--remote', 'nowhere')
  git(t.repo, 'remote', 'add', 'backup', '/srv/backup.git')
  await t.refused(/backup is not a remote on GitHub/, '--remote', 'backup')
  git(t.repo, 'remote', 'remove', 'fork')
  assert.equal(await t.went(), 'acme', 'the only GitHub remote')
})

test('pictures follow the remote git would push the branch to', async () => {
  const t = forked()
  git(t.repo, 'switch', '-q', '-c', 'kites')
  git(t.repo, 'config', 'branch.kites.remote', 'fork')
  git(t.repo, 'config', 'branch.kites.merge', 'refs/heads/kites')
  assert.equal(await t.went(), 'me')
  git(t.repo, 'config', 'remote.pushDefault', 'origin')
  assert.equal(await t.went(), 'acme')
  git(t.repo, 'config', 'branch.kites.pushRemote', 'fork')
  assert.equal(await t.went(), 'me')
  git(t.repo, 'checkout', '-q', '--detach')
  assert.equal(await t.went(), 'acme', 'a detached tree has no branch, so only remote.pushDefault says')
  git(t.repo, 'config', '--unset', 'remote.pushDefault')
  await t.refused(/--remote <name>/)
})

test('in a fork\'s clone, a branch that only tracks where it was cut from sends no pictures there', async () => {
  const t = forked()
  // what a clone sets for its default branch, and git for a branch cut from origin/main
  for (const branch of ['main', 'kites']) {
    if (branch !== 'main') git(t.repo, 'switch', '-q', '-c', branch)
    git(t.repo, 'config', `branch.${branch}.remote`, 'origin')
    git(t.repo, 'config', `branch.${branch}.merge`, 'refs/heads/main')
    await t.refused(/fork and origin.*--remote <name>/)
  }
  git(t.repo, 'remote', 'remove', 'fork')
  assert.equal(await t.went(), 'acme', 'with one GitHub remote there is nothing to tell apart')
})
