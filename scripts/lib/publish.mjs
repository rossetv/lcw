// Which parts of a shell command would publish work that a held run may not publish yet, and the words of the refusal.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { readCommands, actsIn } from './shell-words.mjs'
import { bringIn, bringInStep, factsOf, holdsUnpassed, nextStep, notRight, openTasks, passedReview, unsettled } from './stages.mjs'
import { howTo } from './bypass.mjs'
import { shellWord } from './scopes.mjs'

/** git's answer, or null where git ran and said no. Not found or too slow throws: that is a failure of the check. */
function ask(dir, ...args) {
  if (!fs.existsSync(dir)) return null
  try {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (e) {
    if (typeof e.status === 'number') return null
    throw e
  }
}

export const commonDir = (dir) => {
  const found = ask(dir, 'rev-parse', '--git-common-dir')
  return found === null ? null : fs.realpathSync(path.resolve(fs.realpathSync(dir), found))
}
const sameRepo = (dir, state) => {
  const here = commonDir(dir)
  return here !== null && here === commonDir(state.repoRoot)
}
const github = (dir) => {
  const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(ask(dir, 'remote', 'get-url', 'origin') ?? '')
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null
}
const namesOrigin = (repo, state) => repo.replace(/^(https?:\/\/)?github\.com\//i, '').toLowerCase() === github(state.repoRoot)

const URL_ON_GITHUB = /^(?:(?:https?|ssh|git):\/\/(?:[^@/]*@)?github\.com(?::\d+)?\/|(?:[^@/]+@)?github\.com:)([^/]+\/[^/]+?)(?:\.git)?\/?$/i
const repoAt = (url) => URL_ON_GITHUB.exec(url)?.[1].toLowerCase()

/** Whether a push's remote is written as a URL, or a variable, that is not known to be origin's. */
function notOrigins(remote, state) {
  if (!remote || !/[:$`]/.test(remote)) return false
  const own = [ask(state.repoRoot, 'config', '--get', 'remote.origin.url'),
    ...ask(state.repoRoot, 'remote', 'get-url', '--push', '--all', 'origin')?.split('\n') ?? []]
  return !own.includes(remote) && !(repoAt(remote) && own.some((url) => url && repoAt(url) === repoAt(remote)))
}

const currentBranch = (dir) => ask(dir, 'symbolic-ref', '-q', '--short', 'HEAD')

/** The folder an act runs in, or null where the text does not tell which it is. */
function folder(dir, cwd) {
  if (dir === null) return cwd
  if (dir === undefined || /[$`]/.test(dir) || /^~[^/]/.test(dir)) return null
  return path.resolve(cwd, dir.replace(/^~/, process.env.HOME))
}

/** The branches a push names, from and to, or null where they cannot be told. */
function pushed(act) {
  const { folder: dir, refs, tags, all } = act
  if (refs.some((ref) => /[$`]/.test(`${ref.from} ${ref.to}`))) return null
  if (refs.length) {
    const named = refs.flatMap((ref) => [ref.from, ref.to]).filter((name) => name !== null)
    if (!named.includes('HEAD')) return named
    const branch = dir && currentBranch(dir)
    return branch ? named.map((name) => (name === 'HEAD' ? branch : name)) : null
  }
  if (all || tags) return []
  const branch = dir && currentBranch(dir)
  if (!branch) return null
  const config = (key) => ask(dir, 'config', '--get', key)
  const remote = act.remote ?? config(`branch.${branch}.pushRemote`) ?? config('remote.pushDefault') ?? config(`branch.${branch}.remote`) ?? 'origin'
  if (config(`remote.${remote}.push`) !== null || config(`remote.${remote}.mirror`) === 'true') return null
  const how = config('push.default') ?? 'simple'
  if (how === 'matching' || how === 'nothing') return null
  if (how !== 'upstream' && how !== 'tracking') return [branch]
  const merge = config(`branch.${branch}.merge`)
  return merge ? [branch, merge.replace(/^refs\/heads\//, '')] : null
}

/** Whether a push may reach the repository's default branch, for the person's own words; yes where that cannot be told. */
function reachesDefault(act) {
  try {
    const names = pushed(act)
    if (names === null || act.all) return true
    const head = act.folder && ask(act.folder, 'symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD')
    const defaults = ['main', 'master', head?.replace(/^origin\//, '')]
    return names.some((name) => defaults.includes(name))
  } catch {
    return true
  }
}

const waves = (state) => state.sweep?.waves ?? []
const goesOut = (wave) => (wave.step === 'merging' || wave.status === 'shipped') && passedReview(wave)
// a wave shipped empty has nothing of its own to publish, and its branch may hold another's unreviewed commits
const waveFree = (wave) => !wave.empty && goesOut(wave)
// a wave may have taken in another's commits since the door to its merging step let it through, or since it shipped
const branchFree = (state, name) => waves(state).some((w) => w.branch === name && waveFree(w) && !holdsUnpassed(state, w.branch))
  || (name === state.branch && !holdsUnpassed(state))

/** A release or a workflow goes out from the default branch or the sweep's, once a wave has shipped. */
function releaseFree({ ref }, state) {
  if (!waves(state).some((w) => w.status === 'shipped' && !w.empty) || holdsUnpassed(state)) return false
  if (ref === null) return true
  const head = ask(state.repoRoot, 'symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD')
  const from = String(ref).replace(/^refs\/heads\//, '')
  return from === state.branch || (head ? [head.replace(/^origin\//, '')] : ['main', 'master']).includes(from)
}

/**
 * An act in another repository than the run's: free for the commit a wave has on record there (`lcw wave also`), on the
 * one branch named for it, once that wave may go out itself; else why not, and the way on.
 */
function apart(act, state) {
  const record = '`lcw wave also <its folder> <branch> [--to <branch it is pushed to>] --by <agent id of who reviewed that commit> --wave <n>`'
  if (act.act === 'release') return { apart: 'This publishes from another repository than the run\'s, which waits for `lcw finish`.', next: 'leave it until the sweep has finished, or to another session' }
  if (act.repo) return { apart: 'This names another repository than the run\'s, and what a wave has on record is looked up by the folder a command runs in.', next: `run it in that repository's folder, without -R; what is not on record there yet is reviewed and recorded first, ${record}` }
  const home = commonDir(act.folder)
  const there = home ? waves(state).flatMap((wave) => (wave.also ?? []).filter((one) => one.repo === home).map((one) => ({ wave, one }))) : []
  if (!there.length) {
    return { apart: 'This is another repository than the run\'s, and no wave has a branch of it on record.', next: `if it is a wave's work, have it reviewed and record it, ${record}; it may go once that wave is at its merging step or shipped` }
  }
  if (act.made) return { apart: `This line runs \`${act.made}\` before ${WHAT[act.act]}, and the line is checked before it runs.`, next: `have what it commits reviewed and recorded, ${record}, then run ${WHAT[act.act]} as a command of its own` }
  const push = act.act === 'push'
  const branch = (name) => (name === 'HEAD' ? currentBranch(act.folder) : name)
  const to = push ? branch(act.refs[0]?.to) : act.act === 'pr' ? act.head : act.ref
  const named = there.filter(({ one }) => one.to === to)
  const pushOf = ({ one }) => `\`git -C ${shellWord(act.folder)} push origin ${shellWord(`${one.branch}:${one.to}`)}\``
  if (!named.length || (push && (act.remote !== 'origin' || act.refs.length !== 1 || act.all || act.tags || act.delete || act.force))) {
    const list = (named.length ? named : there)
    return {
      apart: `Of this other repository, what is on record is ${list.map(({ wave, one }) => `${one.branch}, to go to ${one.to} on origin (wave ${wave.n})`).join('; ')}: one branch at a time, with no force.`,
      next: push ? `push just that, ${[...new Set(list.map(pushOf))].join(' or ')}` : 'a pull request is named by the branch the work is pushed to, `gh pr create --head <branch>` or `gh pr merge <branch>`; work recorded to go straight to the default branch has none, unless it is recorded again with a branch of its own in --to',
    }
  }
  // a wave shipped empty may never have had a Review, so something of it has to have been judged
  const judged = (wave) => (wave.requirements ?? []).some((r) => r.status === 'pass' || r.status === 'partial')
  const free = ({ wave }) => goesOut(wave) && judged(wave)
  const waits = ({ wave }) => (wave.status === 'shipped' && !judged(wave)
    ? { apart: `This is wave ${wave.n}'s work in another repository, and that wave shipped with nothing of it judged.`, next: 'record it on a wave whose Review covers it, or leave it until the sweep has finished' }
    : { apart: `This is wave ${wave.n}'s work in another repository, and goes out with it: wave ${wave.n} is in ${wave.stage}.`, next: wayOn(state, wave) })
  // a pull request is of what was pushed
  const at = ask(act.folder, 'rev-parse', '-q', '--verify', `${push ? act.refs[0].from : `refs/remotes/origin/${to}`}^{commit}`)
  const same = named.filter(({ one }) => one.commit === at)
  if (!same.length) {
    const latest = named.at(-1)
    if (!at && !push) return free(latest) ? { apart: `${to} of this other repository is not on origin yet.`, next: `push it first, ${pushOf(latest)}` } : waits(latest)
    return { apart: `Wave ${latest.wave.n} has ${latest.one.branch} of this other repository on record at ${latest.one.commit.slice(0, 8)}, and this would send ${at?.slice(0, 8) ?? 'what git does not find'}.`, next: `have what is new reviewed, then record it again, ${record}` }
  }
  if (!same.some(free)) return waits(same.at(-1))
  // what a wave that may not go out has on record there goes along where the commit is built on it
  const within = (commit, of) => ask(act.folder, 'merge-base', '--is-ancestor', commit, of) !== null
  const carried = there.find((x) => !free(x) && (x.one.commit !== at || x.wave.status !== 'shipped') && within(x.one.commit, at) && (!push || !within(x.one.commit, `refs/remotes/origin/${to}`)))
  return carried ? { apart: `This would take wave ${carried.wave.n}'s commits along, which may not go out yet.`, next: carried.wave.status === 'shipped' && !judged(carried.wave) ? `take those commits off the branch, have the result reviewed and record it, ${record}, or leave it until the sweep has finished` : waits(carried).next } : null
}

/** Why a sweep may not do this act now, or null where it may. `cannot` names what the command has to spell out. */
function sweepRefuses(act, state) {
  const no = (names = [], cannot) => {
    const named = waves(state).filter((w) => names.includes(w.branch))
    for (const wave of named.filter(waveFree)) {
      const held = holdsUnpassed(state, wave.branch)
      if (held) return { cannot, wave, held }
    }
    // the sweep's own branch is no wave's, so what holds it is looked up; one closed empty has no next step of its own
    const holds = names.includes(state.branch) ? holdsUnpassed(state) : null
    return { cannot, wave: named.find((w) => !waveFree(w)) ?? (holds?.empty ? null : holds) ?? named[0] }
  }
  // the repository is read as it stands before the line runs; a merge that names its pull request does not depend on it
  if (act.after && !(act.act === 'merge' && act.ref) && (act.act !== 'release' || act.packaged)) return { after: act.after }
  if (act.act === 'push') {
    if (!act.folder) return no([], 'path')
    if (!sameRepo(act.folder, state)) return apart(act, state)
    if (notOrigins(act.remote, state)) return no()
    const names = pushed(act)
    if (names === null) return no([], 'branch')
    // a plain push names its branch twice, and each look at it costs git calls
    const free = !act.all && !act.tags && names.length && [...new Set(names)].every((name) => branchFree(state, name))
    return free ? null : no(names)
  }
  if (act.repo) {
    if (!namesOrigin(act.repo, state)) return apart(act, state)
  } else if (!act.folder) return no([], 'path')
  else if (!sameRepo(act.folder, state)) return apart(act, state)
  if (act.act === 'release') {
    // a package goes out from what is checked out, and a detached head is no branch a release may leave from
    return releaseFree(act.packaged ? { ref: currentBranch(act.folder) ?? '' } : act, state) ? null : no()
  }
  if (act.act === 'pr') {
    let head = act.head
    if (!head) {
      if (!act.folder) return no([], 'path')
      head = currentBranch(act.folder)
    }
    if (!head || /[$`]/.test(head)) return no([], 'branch')
    const [owner, branch] = head.includes(':') ? head.split(':') : [null, head]
    if (owner && owner.toLowerCase() !== github(state.repoRoot)?.split('/')[0]) return no()
    return branchFree(state, branch) ? null : no([branch])
  }
  let ref = act.ref
  if (!ref) {
    if (!act.folder) return no([], 'path')
    ref = currentBranch(act.folder)
  }
  const url = /^https?:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i.exec(ref ?? '')
  if (url && !namesOrigin(url[1], state)) return no()
  const number = url?.[2] ?? /^#?(\d+)$/.exec(ref ?? '')?.[1]
  const wave = waves(state).find((w) => w.pr && (number ? Number(w.pr) === Number(number) : w.branch === ref))
  return wave?.status === 'shipped' && waveFree(wave) ? null : { wave }
}

/** The acts of the command this held run may not do now. */
export function judge({ command, cwd, state }) {
  return actsIn(readCommands(command).commands).flatMap((one) => {
    const act = { ...one, folder: folder(one.dir, cwd) }
    const why = state.shape === 'sweep' ? sweepRefuses(act, state) : {}
    if (!why) return []
    const capitals = act.act === 'merge' || act.act === 'release' || (act.act === 'push' && reachesDefault(act))
    return [{ act: act.act, folder: act.folder, capitals, ...why }]
  })
}

const CAPITALS = 'YOU ARE NOT ALLOWED TO MERGE WORK TO MAIN OR DEPLOY BEFORE A REVIEW PHASE.'

/** What of the run, or of its waves, went past a refusal and still counts, and what a shipped wave has unsettled. */
function stillHeld(state) {
  const all = state.shape === 'sweep' ? waves(state).filter(notRight).map((w) => [`wave ${w.n}: `, w]) : [['', state]]
  return all.flatMap(([which, of]) => [
    ...(of.status === 'shipped' ? unsettled(of).map((item) => `${which}${item}`) : []),
    ...(of.forced?.length ? [`${which}${of.forced.join(' and ')} was entered by a bypass`] : []),
    ...(of.requirements ?? []).filter((r) => r.forced?.length).map((r) => `${which}${r.id}'s ${r.forced.join(' and ')} went past a refusal`),
    ...(of.forcedDrops ?? []).map((d) => `${which}${d.id} was dropped past a refusal`),
  ])
}

const WHAT = { push: 'the push', pr: 'the pull request', merge: 'the merge', release: 'the publish' }
const SPELL = { path: 'The command does not tell which folder it acts in: write the path out.', branch: 'The command does not tell which branch it acts on: write the branch out.' }

/** The way on for a refused wave; the usual next step of a merging one is the very push refused where nothing of it was judged. */
function wayOn(state, wave) {
  if (wave?.step !== 'merging' || wave.stage !== 'Ship' || notRight(wave) || passedReview(wave)) return nextStep(state, wave)
  const open = openTasks(wave)
  if (open.length) return `close the open tasks of wave ${wave.n} (${open.join(', ')}), \`lcw task <id> done|dropped --wave ${wave.n}\``
  return `no fix of wave ${wave.n} has passed a Review: put each fix on record, \`lcw req add <id> "<name>" --wave ${wave.n}\`, and go back with \`lcw stage Review --wave ${wave.n}\` for their verdicts`
}

/** The words of a refusal of the acts `judge` gave. */
export function refusal(state, refused, { agent = false } = {}) {
  const [first] = refused
  const sweep = state.shape === 'sweep'
  const past = stillHeld(state)
  const carrying = refused.find((r) => r.held)
  const chained = refused.find((r) => r.after)
  const other = refused.find((r) => !r.after)
  const elsewhere = other?.apart ? other : null
  // one closed empty has no Review left to pass, only what took its commits out to hand on
  const undone = carrying?.held.status === 'shipped' && carrying.held.empty
    ? bringInStep(carrying.held, carrying.wave, bringIn(state, carrying.held, carrying.wave.branch))
    : null
  return [
    ...(chained
      ? [`LCW: refused, because this line runs \`${chained.after}\` before ${WHAT[chained.act]}: run ${WHAT[chained.act]} as a command of its own, after the rest. The line is checked before it runs, so what would then be published cannot be told. Run alone, it is judged on that, with no bypass needed to split the line.`, factsOf(state)]
      : [`LCW: refused. ${elsewhere ? elsewhere.apart : factsOf(state)}`]),
    ...(past.length ? [`Still held, since ${past.join('; ')}.`] : []),
    ...(refused.some((r) => r.capitals) ? [CAPITALS] : []),
    ...(refused.some((r) => r.act === 'push' || r.act === 'pr')
      ? [`Nothing of a run is pushed, or opened as a pull request, before its Review has passed and it is ${sweep ? 'at its merging step' : 'in Ship'}.`]
      : []),
    ...(carrying ? [`Wave ${carrying.wave.n} holds commits of wave ${carrying.held.n}${undone ? ' without what took them out again' : ', whose Review has not passed'}; nothing unreviewed goes to GitHub.`] : []),
    ...[...new Set(refused.map((r) => r.cannot).filter(Boolean))].map((what) => SPELL[what]),
    undone ? `Next: ${undone}.` : carrying
      ? `Next: get wave ${carrying.held.n} through its Review first: ${nextStep(state, carrying.held)}. One that changes nothing of its own is closed with \`lcw wave shipped --wave ${carrying.held.n}\` instead.`
      : elsewhere ? `Next: ${elsewhere.next}.` : other ? `Next: ${wayOn(state, other.wave)}.` : 'Next: run what comes before first, then the rest as a command of its own.',
    'Another route (a script, ssh, an API) is the same breach. The person\'s leave to merge, urgency, a small or ready piece, or a piece with its own reviewers is no reason: tell the person.',
    ...(agent
      ? ['An agent cannot bypass this: report it to your orchestrator.']
      : [...howTo('hook'), 'It goes into the ledger, where the person and the Whip read it.']),
  ].join('\n')
}
