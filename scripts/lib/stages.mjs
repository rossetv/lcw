// What "passed" means for a Build and a wave, and what a refusal tells the session to do next.
import { isOpenWave } from '../../lib/banner.mjs'
import { gitWithin } from './store.mjs'

const BUILD_STAGES = ['Brainstorm', 'Spec', 'Plan', 'Build', 'Review', 'Ship']
const OUTSIDE = 'publishing outside the sweep\'s branches waits for `lcw finish`, or is for another session'
// the hook reads these, so none may hang it
const git = (repoRoot, ...args) => gitWithin(10_000, repoRoot, ...args)

export const openTasks = (of) => (of.tasks ?? []).filter((t) => t.status === 'todo' || t.status === 'running').map((t) => `${t.id} ${t.status}`)

/** The requirements or fixes with no verdict or a failing one, as "F1 todo". */
export const unsettled = (of) => (of.requirements ?? []).filter((r) => r.status === 'todo' || r.status === 'failing').map((r) => `${r.id} ${r.status}`)

/** A run from before `begun` was recorded has begun once it is past Brainstorm or Charter. */
export const begun = (state) => Boolean(state.begun) || !['Brainstorm', 'Charter'].includes(state.stage)

export const isClosures = (item) => /^C\d+$/.test(item.id)

/** Whether a Build or a wave, or anything in it, went past a refusal and has not been put right. */
export const anyForced = (of) => Boolean(of.forced?.length || of.forcedDrops?.length || (of.requirements ?? []).some((r) => r.forced?.length))

/** Whether a Build or a wave may not go out even in Ship: something past a refusal, or a requirement unsettled. */
export const notRight = (of) => anyForced(of) || unsettled(of).length > 0

// it went ahead while it had nothing to land, so what it has built since had no Review
const skippedReview = (wave) => Boolean(wave.noReview) && !wave.round

export function passedReview(wave) {
  if (wave.status === 'shipped') return !notRight(wave)
  if (skippedReview(wave)) return false
  const reviewed = wave.stage === 'Ship' || (wave.stage === 'Review' && (wave.step === 'closures' || wave.step === 'final checks'))
  // a wave with nothing on record, or only parked fixes, had nothing judged
  const judged = (wave.requirements ?? []).some((r) => r.status === 'pass' || r.status === 'partial')
  return reviewed && judged && !openTasks(wave).length && !unsettled(wave).length && !anyForced(wave)
}

/** Whether the run's publishing is checked at all. */
export function held(state) {
  if (state.status === 'finished' || state.status === 'stopped' || !begun(state)) return false
  return state.shape === 'sweep' || state.stage !== 'Ship' || notRight(state)
}

// the one line a branch's log gets for a rebase, or a pull that rebases
const REBASED = /^(?:rebase|pull)\b.*(?:\(finish\)| finished): refs\/heads\/\S+ onto ([0-9a-f]+)$/

/** The commits up to `commit` that were made on the wave's own branch since its base, by the branch's log. */
export function madeHere(repoRoot, wave, commit) {
  if (!wave.base || !wave.branch) return []
  const revs = (...args) => git(repoRoot, 'rev-list', ...args).split('\n').filter(Boolean)
  const since = new Set(revs(`${wave.base}..${commit}`))
  if (!since.size) return []
  const made = git(repoRoot, 'log', '-g', '--format=%H %gs', `refs/heads/${wave.branch}`, '--').split('\n').flatMap((line) => {
    const [, sha, what] = /^(\S+) (.*)$/.exec(line) ?? []
    const onto = REBASED.exec(what)?.[1]
    // what a rebase rewrote stands above the commit it moved onto; what it only stood on is that commit and beneath
    return onto ? revs('--first-parent', `${onto}..${sha}`) : /^(commit|cherry-pick|revert)/.test(what) ? [sha] : []
  })
  return [...new Set(made)].filter((sha) => since.has(sha))
}

/** Git's yes or no, told by exit status 0 or 1. Anything else is a failure and throws. */
function answers(repoRoot, ...args) {
  try {
    git(repoRoot, ...args)
    return true
  } catch (e) {
    if (e.status === 1) return false
    throw e
  }
}

// what the branches waves land on held when last fetched is published already
const published = (state) => [state.sweep?.into, 'HEAD', 'main', 'master'].filter(Boolean).map((name) => `refs/remotes/origin/${name}`)
  .filter((ref) => answers(state.repoRoot, 'rev-parse', '--verify', '-q', ref))

/**
 * The command that brings `branch`, which holds commits made on wave x's, to hold x's work as it now stands, so that what
 * was taken out there is out here too; null where it does already.
 */
export function bringIn(state, x, branch) {
  const { repoRoot } = state
  const tip = `refs/heads/${branch}`
  const ofX = `refs/heads/${x.branch}`
  const within = (sha, ref) => answers(repoRoot, 'merge-base', '--is-ancestor', sha, ref)
  // taken out by a reset or a rewrite, x's branch no longer holds them, so merging it leaves them where they are
  const gone = madeHere(repoRoot, x, tip).filter((sha) => !within(sha, ofX) && !published(state).some((ref) => within(sha, ref)))
  if (gone.length) return `git rebase --onto ${x.branch} ${git(repoRoot, 'merge-base', '--independent', ...gone).split('\n')[0]}`
  return within(ofX, tip) ? null : `git merge ${x.branch}`
}

/** As a next step: the command of bringIn, and where to run it. */
export const bringInStep = (x, wave, command) =>
  `bring what takes wave ${x.n}'s commits out into wave ${wave.n}: \`${command}\` in ${wave.worktree}`

/**
 * The first wave that keeps a branch from being pushed, or null: the sweep's own by default, else a wave's, which that
 * wave's own commits do not keep back.
 */
export function holdsUnpassed(state, branch = state.branch) {
  const { repoRoot } = state
  const own = branch === state.branch
  const there = (name) => answers(repoRoot, 'rev-parse', '--verify', '-q', `refs/heads/${name}`)
  let found
  return (state.sweep?.waves ?? []).find((wave) => {
    // one closed empty keeps back what holds its commits and not what took them out again
    const emptied = wave.status === 'shipped' && Boolean(wave.empty)
    if (!emptied && passedReview(wave)) return false
    // what a shipped wave left unreviewed is on the sweep's branch
    if (!emptied && wave.status === 'shipped' && own) return true
    // a queued wave has no branch, and one whose branch is gone has no log to tell by
    if ((!own && wave.branch === branch) || !wave.branch || !there(wave.branch) || !(found ??= there(branch))) return false
    const made = madeHere(repoRoot, wave, `refs/heads/${branch}`)
    if (!made.length || (emptied && !bringIn(state, wave, branch))) return false
    if (own) return true
    // what landed with another wave is on record
    const past = [...published(state), ...(wave.landed ?? []).map((l) => l.to)]
    const beyond = new Set(git(repoRoot, 'rev-list', `${wave.base}..refs/heads/${branch}`, ...past.map((ref) => `^${ref}`)).split('\n'))
    return made.some((sha) => beyond.has(sha))
  }) ?? null
}

/** Whether a wave shipped past a refusal may still come through that door again, `lcw wave shipped`, to settle it. */
export const settleable = (of) => of.status === 'shipped' && of.stage === 'Ship' && Boolean(of.forced?.length) && (of.requirements ?? []).some((r) => r.status !== 'parked')

/** What puts right whatever a Build or wave in Ship went past a refusal for. */
function redo(of, flag) {
  const steps = []
  // a shipped wave cannot enter a stage again, only have its verdicts recorded again
  const entered = of.status === 'shipped' && flag ? [] : of.forced ?? []
  // a move into Ship that is not refused settles a bypassed entry into Review too
  if (entered.length) {
    const again = entered.includes('merging') ? `lcw wave step merging${flag}` : `lcw stage Ship${flag}`
    steps.push(`go back with \`lcw stage Review${flag}\` and run \`${again}\` again`)
  }
  for (const r of of.requirements ?? []) {
    if (r.forced?.includes('verdict')) steps.push(`record ${r.id}'s verdict again, \`lcw req ${r.id} pass|failing --by <its reviewer's agent id>${flag}\``)
    if (r.forced?.includes('name')) steps.push(`rename ${r.id} again, \`lcw req ${r.id} rename "<name>" --words "..."${flag}\``)
  }
  for (const d of of.forcedDrops ?? []) steps.push(`drop ${d.id} again, \`lcw req ${d.id} drop --words "<the person's words>"${flag}\``)
  if (flag && settleable(of)) {
    const open = openTasks(of)
    if (open.length) steps.push(`close ${open.join(', ')}`)
    const waiting = unsettled(of)
    if (waiting.length) steps.push(`record what has not passed (${waiting.join(', ')}), \`lcw req <id> pass --by <its reviewer's agent id>${flag}\``)
    steps.push(`settle how it shipped with \`lcw wave shipped${flag}\``)
  }
  return steps.join('; ')
}

/** The next honest command, in one line, for the Build or the wave given. */
export function nextStep(state, wave) {
  if (state.shape === 'sweep' && !wave) {
    const waves = state.sweep?.waves ?? []
    const first = waves.find((w) => w.status === 'running' && w.stage) ?? waves.find((w) => w.status === 'shipped' && notRight(w))
    return first ? nextStep(state, first) : OUTSIDE
  }
  const of = wave ?? state
  const flag = wave ? ` --wave ${wave.n}` : ''
  // a verdict needs its requirement on record first
  const add = !of.requirements?.length && !of.dropped
    ? `add each ${wave ? 'fix it holds' : 'requirement of the spec'}, \`lcw req add <id> "<name>"${flag}\``
    : null
  if (of.stage === 'Ship' || wave?.status === 'shipped') {
    const steps = anyForced(of) ? redo(of, flag) : ''
    if (steps) return steps
    if (add && !wave) return `${add}, then record its reviewer's verdict, \`lcw req <id> pass --by <its reviewer's agent id>\``
    const open = unsettled(of)
    if (open.length || !wave) {
      const record = `record what has not passed${open.length ? ` (${open.join(', ')})` : ''}, \`lcw req <id> pass --by <its reviewer's agent id>${flag}\``
      return wave?.status === 'shipped' ? record : `${record}, or go back with \`lcw stage Review${flag}\``
    }
    if (wave?.status === 'shipped' && anyForced(wave)) return `tell the person: wave ${wave.n} shipped past a refusal and nothing recorded now puts that right, so how its commits go out is theirs to decide; \`lcw stop\` ends the sweep`
    if (anyForced(of) || wave?.status === 'shipped') return OUTSIDE
    if (wave && skippedReview(wave) && wave.requirements?.length) return `go back with \`lcw stage Review${flag}\`, then \`lcw stage Ship${flag}\``
    if (wave?.step === 'merging') return `push its branch and open its pull request, then \`lcw wave shipped${flag}\``
    return `run \`lcw wave step merging${flag}\``
  }
  if (of.stage === 'Review') {
    const verdicts = `record each verdict with \`lcw req <id> pass --by <its reviewer's agent id>${flag}\``
    const first = wave ? `${verdicts}, after its closures run the whole suites with \`lcw wave step "final checks"${flag}\`` : `run the whole suites on this computer, ${verdicts}`
    return `${openTasks(of).length ? 'close the open tasks, then ' : ''}${add ? `${add}, then ` : ''}${first}, then \`lcw stage Ship${flag}\`; the branch is pushed there`
  }
  if (of.stage === 'Build') return `close the open tasks, then \`lcw stage Review${flag}\`${wave ? '; what is partly fixed goes in the ledger, its verdict comes in Review' : ''}`
  const next = wave ? 'Build' : BUILD_STAGES[BUILD_STAGES.indexOf(of.stage) + 1]
  return `go on to the next stage, \`lcw stage ${next}${flag}\``
}

function progress(of, noun) {
  const tasks = of.tasks ?? []
  const done = tasks.length ? `${tasks.filter((t) => t.status === 'done').length} of ${tasks.length} tasks done` : 'no task on record'
  const items = (of.requirements ?? []).filter((r) => r.status !== 'parked')
  if (!items.length) return `${done}, no ${noun} on record`
  const named = (status) => items.filter((r) => r.status === status).map((r) => r.id)
  const passed = items.filter((r) => r.status === 'pass' || r.status === 'partial').length
  const failing = named('failing')
  const unjudged = named('todo')
  if (unjudged.length === items.length) return `${done}, no ${noun} reviewed`
  return [done, `${passed} of ${items.length} ${noun === 'fix' ? 'fixes' : 'requirements'} passed`,
    ...(failing.length ? [`${failing.join(', ')} failing`] : []), ...(unjudged.length ? [`${unjudged.join(', ')} not judged`] : [])].join(', ')
}

/** One sentence saying where the run stands and how much is built and reviewed. */
export function factsOf(state) {
  if (state.shape !== 'sweep') return `This session's run is in ${state.stage}: ${progress(state, 'requirement')}.`
  const waves = (state.sweep?.waves ?? []).filter((w) => isOpenWave(state, w) && w.stage)
  const each = waves.map((w) => `wave ${w.n} in ${w.stage}, ${progress(w, 'fix')}`)
  return `This session's run is a sweep in ${state.stage}${each.length ? `: ${each.join('; ')}` : ', with no wave open'}.`
}
