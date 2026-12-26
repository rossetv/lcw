import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tmp, makeRepo, git, fakeClaude } from './helpers.mjs'
import { hookIn } from './hook-inproc.mjs'
import { sessionFile, runPaths } from '../../lib/key.mjs'
import { SENTENCE, readBypass, readFailed } from '../../scripts/lib/bypass.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const HOOK = path.join(root, 'scripts/hook-publish.mjs')
const { hooks } = JSON.parse(fs.readFileSync(path.join(root, 'hooks/hooks.json'), 'utf8'))
const [{ command: COMMAND }] = hooks.PreToolUse.find((g) => g.matcher === 'Bash|Monitor').hooks

const plainRepo = makeRepo()
git(plainRepo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')

/** A home whose session s1 drives a run with this state; say() runs the hook on a command. */
function run(state, repo = plainRepo) {
  const home = tmp('home')
  const dir = `${home}/repos/r/runs/one`
  const paths = runPaths(dir)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(paths.state, JSON.stringify({ status: 'running', name: 'demo', repoRoot: repo, ...state }))
  fs.mkdirSync(`${home}/sessions`)
  fs.writeFileSync(sessionFile(home, 's1'), JSON.stringify({ runDir: dir }))
  const ledger = () => { try { return fs.readFileSync(paths.ledger, 'utf8') } catch { return '' } }
  const say = async (command, { cwd = repo, session = 's1', env, ...input } = {}) => {
    const r = await hookIn(HOOK, { home, env, input: JSON.stringify({ session_id: session, cwd, tool_name: 'Bash', tool_input: { command }, ...input }) })
    return { ...r, told: r.out ? JSON.parse(r.out).hookSpecificOutput.additionalContext : '' }
  }
  const refused = async (command, more) => {
    const r = await say(command, more)
    assert.equal(r.code, 2, `${command}: ${r.err}${r.told}`)
    return r.err
  }
  const passes = async (command, more) => {
    const r = await say(command, more)
    assert.deepEqual([r.code, r.err, r.told], [0, '', ''], command)
  }
  return { home, paths, ledger, say, refused, passes }
}

const tasks = [{ id: 'T1', status: 'done' }, { id: 'T2', status: 'todo' }]
const build = (stage, more = {}) => ({ shape: 'build', stage, begun: true, tasks, requirements: [{ id: 'R1', status: 'todo' }], ...more })
const marked = (command, why = 'the person asked for this typo fix elsewhere') => `${command} # lcw-bypass: false positive: ${why}. ${SENTENCE}`

const EVERY = ['git push', 'git push origin x', 'gh pr create --draft', 'gh pr merge 12 --squash', 'gh release create v1', 'gh workflow run deploy.yml',
  'gh repo create acme/new --source=. --push', 'npm publish', 'cargo publish',
  'docker push ghcr.io/acme/w', 'docker buildx build -t ghcr.io/acme/w --push .']

test('a Build is held in every stage before Ship, in Ship when something was forced, and back in Review', async () => {
  for (const state of [...['Spec', 'Plan', 'Build', 'Review'].map((s) => build(s)), build('Ship', { forced: ['Ship'] }),
    { shape: 'build', stage: 'Plan' }]) {
    const t = run(state)
    for (const command of EVERY) await t.refused(command, { cwd: tmp('elsewhere') })
  }
})

test('a Build in Ship, one stopped or finished, one not yet begun, and a session with no run are not held', async () => {
  const settled = [{ id: 'R1', status: 'pass' }, { id: 'R2', status: 'partial' }, { id: 'R3', status: 'parked' }]
  for (const state of [build('Ship', { requirements: settled }), build('Build', { status: 'stopped' }), build('Build', { status: 'finished' }),
    { shape: 'build', stage: 'Brainstorm' }]) {
    const t = run(state)
    for (const command of EVERY) await t.passes(command)
  }
  await run(build('Build')).passes('git push', { session: 'other' })
})

test('a Build in Ship is held while a requirement is failing or unjudged, and says which', async () => {
  for (const status of ['failing', 'todo']) {
    const t = run(build('Ship', { requirements: [{ id: 'R1', status: 'pass' }, { id: 'R2', status }] }))
    for (const command of EVERY) assert.match(await t.refused(command), new RegExp(`^Next: .*R2 ${status}.*\`lcw stage Review\``, 'm'))
  }
})

test('a forced verdict keeps a Build in Ship held until it is recorded again', async () => {
  const t = run(build('Ship', { requirements: [{ id: 'R1', status: 'pass', forced: ['verdict'] }] }))
  assert.match(await t.refused('git push'), /R1's verdict went past a refusal/)
})

test('commands that only mention publishing pass', async () => {
  const t = run(build('Build'))
  for (const command of ['grep -rn "git push" .', 'git commit -m "feat: gh pr merge"', 'echo release', 'git push --dry-run', 'gh pr view 3', 'lcw merge 1', 'git status',
    'gh repo create acme/new --source=.', 'npm publish --dry-run', 'npm run publish-docs', 'npm view x', 'git commit -m "docs: how to publish"',
    'docker build -t acme/w .', 'docker compose build', 'docker push localhost:5000/w']) await t.passes(command)
})

test('the refusal gives the facts, the capitals where main or a deploy is at stake, the next command and the bypass', async () => {
  const t = run(build('Build'))
  const merge = await t.refused('gh pr merge 12 --squash')
  assert.match(merge, /^LCW: refused\. This session's run is in Build: 1 of 2 tasks done, no requirement reviewed\.\nYOU ARE NOT ALLOWED TO MERGE WORK TO MAIN OR DEPLOY BEFORE A REVIEW PHASE\./)
  assert.match(merge, /^Next: .*`lcw /m)
  assert.match(merge, /ssh, an API/)
  assert.ok(merge.includes(`# lcw-bypass: false positive: <why>. ${SENTENCE}`))
  for (const command of ['git push origin HEAD:main', 'gh release create v1', 'git push --all']) assert.match(await t.refused(command), /YOU ARE NOT ALLOWED/, command)
  const branch = await t.refused('git push origin topic')
  assert.doesNotMatch(branch, /YOU ARE NOT/)
  assert.match(branch, /before its Review has passed and it is in Ship\./)
  const next = (text) => /^Next: .*`lcw .*$/m.exec(text)?.[0]
  const review = next(await run(build('Review')).refused('git push origin topic'))
  assert.ok(review && review !== next(branch), review)
})

test('one well-formed bypass lets one command through, writes the ledger and tells the session', async () => {
  const t = run(build('Build'))
  const r = await t.say(marked('gh pr merge 12 --squash'))
  assert.equal(r.code, 0, r.err)
  assert.match(r.told, /Tell the person now/)
  const [entry] = t.ledger().split('\n').map(readBypass).filter(Boolean)
  assert.deepEqual([entry.stage, entry.command, entry.reason], ['Build', `(in ${plainRepo}) gh pr merge 12 --squash`, 'false positive: the person asked for this typo fix elsewhere'])
  assert.match(t.ledger(), /went past: This session's run is in Build/)
  await t.refused('gh pr merge 12 --squash')
})

test('a bypass without its parts, on two acts, or from an agent is refused', async () => {
  const t = run(build('Build'))
  await t.refused('git push # lcw-bypass: false positive: <why>. ' + SENTENCE)
  await t.refused('git push # lcw-bypass: false positive: the person asked for it')
  assert.match(await t.refused(marked('git push && gh pr create')), /run each alone/)
  const agent = await t.refused(marked('git push'), { agent_id: 'a1' })
  assert.match(agent, /report it to your orchestrator/)
  assert.doesNotMatch(agent, /lcw-bypass/)
  await run(build('Ship')).refused('node /p/scripts/lcw.mjs stage Ship --bypass "x"', { agent_id: 'a1' })
  assert.equal(t.ledger(), '')
})

// a sweep with its branch and two waves, wave 1 built on its own branch and landed on the sweep's
const sweepRepo = makeRepo()
git(sweepRepo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')
const base = git(sweepRepo, 'rev-parse', 'HEAD')
git(sweepRepo, 'branch', 'lcw/tidy')
git(sweepRepo, 'checkout', '-q', '-b', 'lcw/tidy-w1')
fs.writeFileSync(`${sweepRepo}/fix.txt`, 'x\n')
git(sweepRepo, 'add', 'fix.txt')
git(sweepRepo, 'commit', '-q', '-m', 'fix')
git(sweepRepo, 'branch', '-f', 'lcw/tidy', 'HEAD')

const wave = (more) => ({ n: 1, status: 'running', stage: 'Build', branch: 'lcw/tidy-w1', base, tasks, requirements: [{ id: 'F1', status: 'todo' }], ...more })
const passed = { stage: 'Ship', step: 'merging', tasks: [], requirements: [{ id: 'F1', status: 'pass' }] }
const sweep = (...waves) => run({ shape: 'sweep', stage: 'Ship', begun: true, branch: 'lcw/tidy', sweep: { prs: 'merged', waves } }, sweepRepo)

test('a wave\'s branch and its pull request wait for its merging step', async () => {
  for (const state of [{ stage: 'Plan' }, { stage: 'Build' }, { stage: 'Review' }, { stage: 'Ship', step: null, ...{ requirements: [] } }, { ...passed, forced: ['merging'] }]) {
    const t = sweep(wave(state))
    for (const command of ['git push -u origin lcw/tidy-w1', 'gh pr create --draft --head lcw/tidy-w1', 'git push', 'gh pr create']) {
      assert.match(await t.refused(command), /wave 1/, `${command} ${state.stage}`)
    }
  }
  const t = sweep(wave(passed))
  for (const command of ['git push -u origin lcw/tidy-w1', 'git push origin HEAD', 'gh pr create --draft --head lcw/tidy-w1', 'git push', 'gh pr create',
    `git -C ${sweepRepo} push origin lcw/tidy-w1`, 'gh pr create --repo acme/widgets --head lcw/tidy-w1']) await t.passes(command)
})

test('the sweep\'s branch is free only while it holds no wave short of its Review', async () => {
  await sweep(wave()).refused('git push origin lcw/tidy')
  await sweep(wave()).refused('gh pr create --head lcw/tidy')
  await sweep(wave(passed)).passes('git push origin lcw/tidy')
  await sweep(wave({ base: git(sweepRepo, 'rev-parse', 'HEAD') })).passes('git push origin lcw/tidy')
})

test('a sweep refuses a publish that follows, on the same line, what may change what it publishes', async () => {
  const t = sweep(wave(passed))
  for (const command of ['git switch lcw/tidy-w2 && git push', 'git merge other && git push origin lcw/tidy-w1',
    'git switch lcw/tidy && git merge other && git push origin lcw/tidy', 'git checkout other && gh pr create --fill', 'git reset --hard other && git push']) {
    const said = await t.refused(command)
    assert.match(said, /^LCW: refused, because this line runs `git \w+` before .*as a command of its own/, command)
    assert.doesNotMatch(said, /^Next: .*`lcw /m, command)
  }
  for (const command of ['git fetch && git push', 'git status && git push', 'git add fix.txt && git commit -m x && git push',
    'git branch --show-current && git push', 'git checkout -- fix.txt && git push', 'git push && git switch lcw/tidy']) await t.passes(command)
  // the merge of the current branch's pull request is read from the same repository
  const shipped = sweep(wave({ ...passed, status: 'shipped', pr: 7 }))
  await shipped.refused('git switch other && gh pr merge')
  await shipped.passes('git switch other && gh pr merge 7')
})

test('a repository made and pushed in one command is never one of a sweep\'s own', async () => {
  const t = sweep(wave({ ...passed, status: 'shipped' }))
  assert.match(await t.refused('gh repo create acme/new --source=. --push'), /YOU ARE NOT ALLOWED/)
})

test('a package is published after a wave has shipped, and from the default or the sweep\'s branch', async () => {
  const shipped = sweep(wave({ ...passed, status: 'shipped' }), wave({ n: 2, branch: 'lcw/tidy-w2' }))
  const own = `${tmp('own')}/tree`
  git(sweepRepo, 'worktree', 'add', '-q', own, 'lcw/tidy')
  try {
    await shipped.passes('npm publish', { cwd: own })
    await sweep(wave(passed)).refused('npm publish', { cwd: own })
    await shipped.passes('docker push acme/w', { cwd: own })
  } finally {
    git(sweepRepo, 'worktree', 'remove', '--force', own)
  }
  // the repository itself has wave 1's branch checked out
  for (const cwd of [sweepRepo, detached(), plainRepo]) await shipped.refused('npm publish', { cwd })
  await shipped.refused('docker push acme/w')
})

test('a sweep refuses what is not one of its own branches in its own repository', async () => {
  const t = sweep(wave(passed))
  for (const command of ['git push origin main', 'git push origin lcw/tidy-w1:main', 'git push origin other', 'git push origin v1', 'git push --tags',
    'git push --tags origin lcw/tidy-w1', 'git push --all', 'git push --mirror','gh release create v1', 'gh workflow run x.yml', 'gh pr create --repo acme/other --head lcw/tidy-w1',
    'gh pr create --head someone:lcw/tidy-w1']) await t.refused(command)
  await t.refused('git push origin lcw/tidy-w1', { cwd: plainRepo })
})

test('a sweep asks for the folder or branch to be written out where the line does not tell it', async () => {
  const t = sweep(wave(passed))
  await t.passes('git push')
  for (const command of ['cd "$W" && git push', 'cd - && git push', 'cd "$TREE" && git push origin lcw/tidy-w1','cd - && git push origin lcw/tidy-w1', 'git -C "$TREE" push origin lcw/tidy-w1']) {
    assert.match(await t.refused(command), /write the path out/, command)
  }
  assert.match(await t.refused('git push origin "$BRANCH"'), /write the branch out/)
  assert.match(await t.refused('git push origin HEAD', { cwd: detached() }), /write the branch out/)
})

test('a sweep\'s bypass is written down with the wave and its stage', async () => {
  const t = sweep(wave())
  assert.equal((await t.say(marked('git push origin lcw/tidy-w1'))).code, 0)
  assert.equal(readBypass(t.ledger()).stage, 'wave 1, Build')
})

function detached() {
  const dir = `${tmp('detached')}/tree`
  git(sweepRepo, 'worktree', 'add', '-q', '--detach', dir)
  return dir
}

test('a merge by hand is free only for a shipped wave\'s own pull request', async () => {
  const shipped = { ...passed, status: 'shipped', pr: 7 }
  const t = sweep(wave(shipped))
  for (const command of ['gh pr merge 7 --squash', 'gh pr merge https://github.com/acme/widgets/pull/7', 'gh pr merge lcw/tidy-w1', 'gh pr merge']) await t.passes(command)
  for (const command of ['gh pr merge 8', 'gh pr merge https://github.com/acme/other/pull/7', 'gh pr merge 7 --repo acme/other']) {
    assert.match(await t.refused(command), /YOU ARE NOT ALLOWED/, command)
  }
  await sweep(wave({ ...shipped, forced: ['merging'] })).refused('gh pr merge 7')
  await sweep(wave({ ...passed, pr: 7 })).refused('gh pr merge 7')
})

test('a wave shipped empty frees neither a push nor a pull request of its branch, which may hold another\'s unreviewed commits', async () => {
  const t = sweep(wave({ ...passed, status: 'shipped', empty: true, requirements: [] }), wave({ n: 2, branch: 'lcw/tidy-w2' }))
  for (const command of ['git push origin lcw/tidy-w1', 'git push', 'gh pr create --head lcw/tidy-w1']) await t.refused(command)
})

/** A sweep's repository with a commit made on each of two waves' branches, side by side. */
function twoBranches() {
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')
  const from = git(repo, 'rev-parse', 'HEAD')
  git(repo, 'branch', 'lcw/tidy')
  for (const n of [1, 2]) {
    git(repo, 'checkout', '-q', '-b', `lcw/tidy-w${n}`, from)
    fs.writeFileSync(`${repo}/w${n}.txt`, 'x\n')
    git(repo, 'add', `w${n}.txt`)
    git(repo, 'commit', '-q', '-m', `fix ${n}`)
  }
  /** Wave 2 at its merging step unless told otherwise, with wave 1 as given. */
  const hook = (one, two) => run({ shape: 'sweep', stage: 'Ship', begun: true, branch: 'lcw/tidy', sweep: { prs: 'merged', into: 'main', waves: [
    wave({ base: from, ...one }), wave({ n: 2, branch: 'lcw/tidy-w2', base: from, ...passed, ...two }),
  ] } }, repo)
  return { repo, hook }
}

const OWN = ['git push origin lcw/tidy-w2', 'git push', 'gh pr create --head lcw/tidy-w2']

test('a wave at its merging step that has since taken in another\'s unreviewed commits is held until that one passes', async () => {
  const { repo, hook } = twoBranches()
  git(repo, 'merge', '-q', '--no-edit', 'lcw/tidy-w1')
  const held = hook({})
  for (const command of OWN) {
    const said = await held.refused(command)
    assert.match(said, /Wave 2 holds commits of wave 1, whose Review has not passed/, command)
    assert.match(said, /^Next: get wave 1 through its Review first: .*--wave 1.*lcw wave shipped --wave 1/m, command)
  }
  for (const command of OWN) await hook(passed).passes(command)
  // what landed with another wave is on record, whatever became of the wave that made it
  await hook({ landed: [{ to: git(repo, 'rev-parse', 'lcw/tidy-w1') }] }).passes('git push')
})

test('a shipped wave that has since taken in another\'s unreviewed commits is not pushed again until that one passes', async () => {
  const { repo, hook } = twoBranches()
  const shipped = { status: 'shipped', pr: 7 }
  await hook({}, shipped).passes('git push')
  git(repo, 'merge', '-q', '--no-edit', 'lcw/tidy-w1')
  for (const command of OWN) assert.match(await hook({}, shipped).refused(command), /Wave 2 holds commits of wave 1/, command)
  for (const command of OWN) await hook(passed, shipped).passes(command)
})

test('a wave at its merging step is pushed only where something of it was judged', async () => {
  for (const requirements of [[], [{ id: 'F1', status: 'parked' }]]) {
    const t = sweep(wave({ ...passed, requirements }))
    for (const command of ['git push origin lcw/tidy-w1', 'gh pr create --head lcw/tidy-w1']) assert.match(await t.refused(command), /^Next: .*`lcw stage Review --wave 1`/m, command)
  }
  await sweep(wave({ ...passed, requirements: [{ id: 'C1', status: 'pass' }] })).passes('git push origin lcw/tidy-w1')
})

test('a wave at its merging step still pushes what the target branch already holds of an unreviewed wave', async () => {
  const { repo, hook } = twoBranches()
  git(repo, 'checkout', '-q', 'main')
  git(repo, 'merge', '-q', '--no-ff', '--no-edit', 'lcw/tidy-w1')
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'main')
  git(repo, 'checkout', '-q', 'lcw/tidy-w2')
  git(repo, 'merge', '-q', '--no-edit', 'origin/main')
  for (const command of OWN) await hook({}).passes(command)
})

test('a wave with a fix failing or unjudged is held at its merging step and after shipping, and says which', async () => {
  for (const status of ['failing', 'todo']) {
    const requirements = [{ id: 'F1', status: 'pass' }, { id: 'F2', status }]
    const merging = sweep(wave({ ...passed, requirements }))
    for (const command of ['git push origin lcw/tidy-w1', 'gh pr create --head lcw/tidy-w1', 'git push origin lcw/tidy']) await merging.refused(command)
    assert.match(await merging.refused('git push origin lcw/tidy-w1'), new RegExp(`^Next: .*F2 ${status}.*--wave 1`, 'm'))
    const shipped = sweep(wave({ ...passed, status: 'shipped', pr: 7, requirements }), wave({ n: 2, branch: 'lcw/tidy-w2' }))
    for (const command of ['git push origin lcw/tidy-w1', 'gh pr merge 7', 'git push origin lcw/tidy', 'gh release create v1']) {
      assert.match(await shipped.refused(command), new RegExp(`wave 1.*F2 ${status}`), command)
    }
  }
})

test('a release or a workflow waits for a shipped wave, and goes out from the default or the sweep\'s branch', async () => {
  const releases = ['gh workflow run deploy.yml', 'gh workflow run deploy.yml --ref main', 'gh workflow run -r lcw/tidy deploy.yml', 'gh release create v1 --target lcw/tidy']
  const shipped = { ...passed, status: 'shipped' }
  const free = sweep(wave(shipped), wave({ n: 2, branch: 'lcw/tidy-w2' }))
  for (const command of releases) await free.passes(command)
  for (const command of ['gh workflow run x.yml --ref lcw/tidy-w1', 'gh release create v1 --target abc123', 'gh workflow run x.yml --ref "$REF"',
    'gh workflow run x.yml -R acme/other']) await free.refused(command)
  await free.refused('gh workflow run x.yml', { cwd: plainRepo })
  for (const held of [sweep(wave(passed)), sweep(wave({ ...shipped, forced: ['merging'] })), sweep(wave({ ...shipped, requirements: [], empty: true })),
    sweep(wave({ requirements: [], tasks }), wave({ ...shipped, n: 2, branch: 'gone' }))]) {
    for (const command of releases) await held.refused(command)
  }
  await run(build('Review')).refused('gh workflow run deploy.yml --ref main')
})

test('a failure of its own lets the command through and says so, in the ledger too', async () => {
  const noGit = sweep(wave())
  const r = await noGit.say('git push', { env: { PATH: tmp('empty') } })
  assert.equal(r.code, 0)
  assert.match(r.told, /check before publishing failed.*let this command through/s)
  assert.equal(noGit.ledger().split('\n').map(readFailed).filter(Boolean)[0].command, 'git push')

  const bad = run(build('Build'))
  fs.writeFileSync(bad.paths.state, '{ not json')
  const unread = await bad.say('git push')
  assert.equal(unread.code, 0)
  assert.match(unread.told, /let this command through/)
  assert.match(bad.ledger(), /in an unknown stage/)

  const locked = run(build('Build'))
  fs.mkdirSync(locked.paths.ledger)
  const unwritten = await locked.say(marked('git push'))
  assert.equal(unwritten.code, 0)
  assert.match(unwritten.told, /let this command through/)

  await bad.passes('git push', { session: 'other' })
})

test('a push to a folder on this disk is no act, by its path or by a remote set to one', async () => {
  const bare = tmp('bare')
  git(bare, 'init', '-q', '--bare')
  const repo = makeRepo()
  git(repo, 'remote', 'add', 'origin', bare)
  git(repo, 'remote', 'add', 'hub', 'https://github.com/acme/widgets.git')
  const t = run(build('Build'), repo)
  for (const command of [`git push ${bare} main`, `git -C ${repo} push origin main`, 'git push', `git add a.txt && git push ${bare} HEAD:main`]) await t.passes(command)
  for (const command of ['git push hub main', 'git push /nowhere/at/all main', 'git push https://github.com/acme/widgets.git main',
    'git push git@github.com:acme/widgets.git main', 'git push "$R" main', `git push file://${bare} main`, `git push ${bare} main && git push hub main`,
    'git remote set-url origin https://github.com/acme/widgets.git && git push', `git -c remote.origin.pushurl=https://github.com/acme/widgets.git push`,
    'GIT_DIR=/x/.git git push origin main', 'pushd /elsewhere && git push origin main', 'git switch topic && git push',
    'gh repo create acme/new --source=. --push']) await t.refused(command)
  git(repo, 'config', 'url.https://github.com/acme/.insteadOf', bare)
  for (const command of [`git push ${bare} main`, 'git push origin main']) await t.refused(command)
  git(repo, 'config', '--unset', 'url.https://github.com/acme/.insteadOf')
  git(repo, 'config', 'remote.origin.pushurl', 'https://github.com/acme/widgets.git')
  await t.refused('git push')
})

test('a push that moves a sweep\'s branch here leaves what follows it on the line to be run alone', async () => {
  const t = sweep(wave(passed))
  await t.passes('git push . lcw/tidy-w1:lcw/tidy')
  assert.match(await t.refused('git push . lcw/tidy-w1:lcw/tidy && git push origin lcw/tidy'), /because this line runs `git push`/)
})

test('only a session that is not the driver\'s, while the driver is open, goes unheld', async () => {
  const open = fakeClaude()
  const own = fakeClaude()
  try {
    const t = run(build('Build', { driver: 'd' }))
    const session = (id, claudePid) => fs.writeFileSync(sessionFile(t.home, id), JSON.stringify({ runDir: path.dirname(t.paths.state), claudePid }))
    const env = { CLAUDE_PID: String(own.pid) }
    session('d', open.pid)
    session('s1', own.pid)
    await t.passes('git push', { env })
    // an agent cannot bypass in any session
    await t.refused('node /p/scripts/lcw.mjs stage Ship --bypass "x"', { agent_id: 'a1', env })
    // the driver and its agents
    session('d', own.pid)
    await t.refused('git push', { session: 'd', env })
    await t.refused('git push', { session: 'd', agent_id: 'a1', env })
    // the driver after /clear: a new session id in the same Claude Code
    await t.refused('git push', { env })
    // nothing tells which process this session is
    session('d', open.pid)
    session('s1', undefined)
    await t.refused('git push')
    // the driver's Claude Code is closed, as when the run was resumed elsewhere
    session('d', 2 ** 30)
    await t.refused('git push', { env })
  } finally {
    open.kill()
    own.kill()
  }
})

test('a refused push of the sweep\'s branch names the wave that holds it, not the first one running', async () => {
  const { repo, hook } = twoBranches()
  git(repo, 'branch', '-f', 'lcw/tidy', 'lcw/tidy-w2')
  // wave 1 comes first and holds nothing of the branch; wave 2's commit is on it
  const said = await hook(passed, { stage: 'Build', step: null, tasks, requirements: [{ id: 'F1', status: 'todo' }] }).refused('git push origin lcw/tidy')
  assert.match(said, /^Next: .*--wave 2/m)
})

test('a sweep refuses a push to a URL that is not origin\'s', async () => {
  const t = sweep(wave(passed))
  for (const url of ['https://github.com/acme/widgets.git', 'git@github.com:Acme/widgets', 'ssh://git@github.com/acme/widgets.git/']) {
    await t.passes(`git push ${url} lcw/tidy-w1`)
  }
  for (const url of ['https://github.com/acme/other.git', 'git@github.com:acme/other', 'https://example.com/github.com/acme/widgets', '"$REMOTE"']) {
    await t.refused(`git push ${url} lcw/tidy-w1`)
  }
  await t.refused('git push --repo=https://github.com/acme/other.git')
})

test('a bypass at the hook is counted on the run, and lets through where the run\'s lock is held', async () => {
  const t = run(build('Build'))
  const count = () => JSON.parse(fs.readFileSync(t.paths.state, 'utf8')).bypasses
  for (const times of [1, 2]) {
    assert.equal((await t.say(marked('git push'))).code, 0)
    assert.equal(count(), times)
  }
  assert.equal(fs.existsSync(`${t.paths.dir}/lock`), false)
  fs.mkdirSync(`${t.paths.dir}/lock`)
  const r = await t.say(marked('git push'), { env: { LCW_LOCK_WAIT_MS: '30' } })
  assert.equal(r.code, 0)
  assert.match(r.told, /Tell the person now/)
  assert.equal(count(), 2)
  assert.equal(t.ledger().split('\n').map(readBypass).filter(Boolean).length, 3)
  assert.equal(fs.existsSync(`${t.paths.dir}/lock`), true)
})

test('a wave at its merging step with an open task is told to close it', async () => {
  const t = sweep(wave({ ...passed, tasks }))
  const said = await t.refused('git push origin lcw/tidy-w1')
  assert.match(said, /^Next: close .*T2 todo.*`lcw task <id> done\|dropped --wave 1`/m)
  assert.doesNotMatch(said, /no fix of wave 1 has passed/)
})

test('a bypass keeps the folder the act runs in, where the line tells it', async () => {
  const t = run(build('Build'))
  for (const command of ['cd /srv/other && gh pr merge 12', 'cd "$W" && git push']) assert.equal((await t.say(marked(command))).code, 0)
  assert.deepEqual(t.ledger().split('\n').map(readBypass).filter(Boolean).map((b) => b.command), ['(in /srv/other) cd /srv/other && gh pr merge 12', 'cd "$W" && git push'])
})

/** The command of hooks.json under a shell, against a plugin root of our own where given. */
function shell(t, command, { plugin = root, env = {}, exe = '/bin/sh', args } = {}) {
  const input = JSON.stringify({ session_id: 's1', cwd: plainRepo, tool_input: { command } })
  return spawnSync(exe, args ?? ['-c', COMMAND], { input, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, LCW_HOME: t.home, CLAUDE_PLUGIN_ROOT: plugin, ...env } })
}
const wiring = (r, refusedCode) => {
  assert.equal(r.status, refusedCode, r.stderr)
  if (refusedCode === 2) assert.match(r.stderr, /LCW: refused/)
  else assert.deepEqual([r.stdout, r.stderr], ['', ''])
}

for (const [name, env] of [['a POSIX shell', {}], ['Git\'s bash on Windows', { OS: 'Windows_NT' }]]) {
  test(`the hook's command refuses and lets a plain command through under ${name}`, () => {
    const t = run(build('Build'))
    wiring(shell(t, 'git push', { env }), 2)
    wiring(shell(t, 'ls', { env }), 0)
  })
}

const pwsh = spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0']).error ? null : 'pwsh'
test('the hook\'s command refuses and lets a plain command through under PowerShell', { skip: !pwsh && 'pwsh not installed' }, () => {
  const t = run(build('Build'))
  const ps = COMMAND.replaceAll('${CLAUDE_PLUGIN_ROOT}', '${env:CLAUDE_PLUGIN_ROOT}') + '\n; if (-not $?) { if ($LASTEXITCODE -eq 2) { exit 2 } }'
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps]
  wiring(shell(t, 'git push', { exe: pwsh, args }), 2)
  wiring(shell(t, 'ls', { exe: pwsh, args }), 0)
})

test('the shell file lets a build that sends its image to a registry reach the check', () => {
  wiring(shell(run(build('Build')), 'docker buildx build -o type=registry .'), 2)
})

test('the shell file starts Node only for a command that may publish, and says so when it cannot run', () => {
  const t = run(build('Build'))
  const plugin = tmp('plugin')
  fs.mkdirSync(`${plugin}/scripts`)
  fs.copyFileSync(path.join(root, 'scripts/hook-publish.sh'), `${plugin}/scripts/hook-publish.sh`)
  fs.writeFileSync(`${plugin}/scripts/hook-publish.mjs`, 'import "./gone.mjs"\n')
  for (const command of ['ls -la', 'gh issue list', 'git status', 'npm view x']) wiring(shell(t, command, { plugin }), 0)
  for (const command of ['git push', 'gh pr create', 'gh release create v1', 'gh workflow run x', 'npm publish', 'lcw stage Ship --bypass x']) {
    const r = shell(t, command, { plugin })
    assert.equal(r.status, 0, command)
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /If this session drives an LCW run/, command)
  }
})
