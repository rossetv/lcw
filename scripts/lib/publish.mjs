// Which parts of a shell command would publish work that a held run may not publish yet, and the words of the refusal.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { readCommands, actsIn } from './shell-words.mjs'
import { bringIn, bringInStep, factsOf, holdsUnpassed, nextStep, notRight, openTasks, passedReview, unsettled } from './stages.mjs'
import { howTo } from './bypass.mjs'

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

const commonDir = (dir) => {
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

/** The remote a push with none named goes to. */
function remoteName(dir, branch) {
  const config = (key) => ask(dir, 'config', '--get', key)
  return config(`branch.${branch}.pushRemote`) ?? config('remote.pushDefault') ?? config(`branch.${branch}.remote`) ?? 'origin'
}

// what on a line can change where a later push of it goes, or is not read from the command itself
const REPOINTS = /\bGIT_\w+=|\b(?:HOME|XDG_CONFIG_HOME)=|--git-dir|--config-env|--recurse-submodules|(?:^|\s)(?:-c|remote|config|pushd|popd|gh)\s/

/** Whether a push goes to a folder on this disk, which publishes nothing; no where that cannot be told. */
function staysHere(act, command) {
  // with no remote named, a switch of branch earlier on the line changes where it goes
  if (act.act !== 'push' || !act.folder || (act.after && !act.remote) || REPOINTS.test(command)) return false
  try {
    const dir = act.folder
    const remote = act.remote ?? remoteName(dir, currentBranch(dir))
    if (/[$`]/.test(remote) || ask(dir, 'config', '--get-regexp', '^(push\\.recursesubmodules|submodule\\.recurse)$') !== null) return false
    let urls = ask(dir, 'remote', 'get-url', '--push', '--all', remote)?.split('\n')
    if (!urls) {
      // a path or URL written out, which git may still rewrite
      const rewrites = ask(dir, 'config', '--get-regexp', '^url\\..*insteadof$')?.split('\n') ?? []
      if (rewrites.some((line) => remote.startsWith(line.slice(line.lastIndexOf(' ') + 1)))) return false
      urls = [remote]
    }
    const top = ask(dir, 'rev-parse', '--show-toplevel') ?? dir
    return urls.every((url) => {
      // a colon before the first slash is a URL or a host
      const at = /^[^/]*:/.test(url) ? null : folder(url, top)
      return at !== null && Boolean(fs.statSync(at, { throwIfNoEntry: false })?.isDirectory())
    })
  } catch {
    return false
  }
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
  const remote = act.remote ?? remoteName(dir, branch)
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
// a wave shipped empty has nothing of its own to publish, and its branch may hold another's unreviewed commits
const waveFree = (wave) => (wave.step === 'merging' || wave.status === 'shipped') && !wave.empty && passedReview(wave)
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
    if (!sameRepo(act.folder, state) || notOrigins(act.remote, state)) return no()
    const names = pushed(act)
    if (names === null) return no([], 'branch')
    // a plain push names its branch twice, and each look at it costs git calls
    const free = !act.all && !act.tags && names.length && [...new Set(names)].every((name) => branchFree(state, name))
    return free ? null : no(names)
  }
  if (act.repo) {
    if (!namesOrigin(act.repo, state)) return no()
  } else if (!act.folder) return no([], 'path')
  else if (!sameRepo(act.folder, state)) return no()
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
  let moved = false
  return actsIn(readCommands(command).commands).flatMap((one) => {
    const act = { ...one, folder: folder(one.dir, cwd), ...(moved && { after: one.after ?? 'git push' }) }
    // a push into a repository here still moves its branches, which what follows on the line would then publish
    if (staysHere(act, command)) { moved = true; return [] }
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
  // one closed empty has no Review left to pass, only what took its commits out to hand on
  const undone = carrying?.held.status === 'shipped' && carrying.held.empty
    ? bringInStep(carrying.held, carrying.wave, bringIn(state, carrying.held, carrying.wave.branch))
    : null
  return [
    ...(chained
      ? [`LCW: refused, because this line runs \`${chained.after}\` before ${WHAT[chained.act]}: run ${WHAT[chained.act]} as a command of its own, after the rest. The line is checked before it runs, so what would then be published cannot be told. Run alone, it is judged on that, with no bypass needed to split the line.`, factsOf(state)]
      : [`LCW: refused. ${factsOf(state)}`]),
    ...(past.length ? [`Still held, since ${past.join('; ')}.`] : []),
    ...(refused.some((r) => r.capitals) ? [CAPITALS] : []),
    ...(refused.some((r) => r.act === 'push' || r.act === 'pr')
      ? [`Nothing of a run is pushed, or opened as a pull request, before its Review has passed and it is ${sweep ? 'at its merging step' : 'in Ship'}.`]
      : []),
    ...(carrying ? [`Wave ${carrying.wave.n} holds commits of wave ${carrying.held.n}${undone ? ' without what took them out again' : ', whose Review has not passed'}; nothing unreviewed goes to GitHub.`] : []),
    ...[...new Set(refused.map((r) => r.cannot).filter(Boolean))].map((what) => SPELL[what]),
    undone ? `Next: ${undone}.` : carrying
      ? `Next: get wave ${carrying.held.n} through its Review first: ${nextStep(state, carrying.held)}. One that changes nothing of its own is closed with \`lcw wave shipped --wave ${carrying.held.n}\` instead.`
      : other ? `Next: ${wayOn(state, other.wave)}.` : 'Next: run what comes before first, then the rest as a command of its own.',
    'Another route (a script, ssh, an API) is the same breach. The person\'s leave to merge, urgency, a small or ready piece, or a piece with its own reviewers is no reason: tell the person.',
    ...(agent
      ? ['An agent cannot bypass this: report it to your orchestrator.']
      : [...howTo('hook'), 'It goes into the ledger, where the person and the Whip read it.']),
  ].join('\n')
}
