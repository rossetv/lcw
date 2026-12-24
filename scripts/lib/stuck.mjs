// The look at what is stuck, going round or very old: the marks of lib/stuck.mjs, after asking GitHub about a
// landing, kept in the run's stuck.json. It records no merge itself.
import { execFileSync } from 'node:child_process'
import { readJson, readText, writeJson, git } from './store.mjs'
import { holding, marks } from '../../lib/stuck.mjs'

const ghCli = (cwd, ...a) => execFileSync('gh', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 }).trim()

const quietly = (cwd, ...a) => { try { return git(cwd, ...a) } catch { return null } }

/** The number of the pull request that landed this wave (or, with no wave, this Build) as it now stands, or null. */
function landedPr(state, wave, gh) {
  try {
    const root = state.repoRoot
    const repo = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(quietly(root, 'remote', 'get-url', 'origin') ?? '')?.[1]
    const number = wave ? wave.pr : state.pr?.number
    const branch = wave ? wave.branch : state.pr?.branch ?? state.branch
    if (!repo || (!number && !branch)) return null
    const fields = 'number,state,baseRefName,headRefOid,mergeCommit'
    const views = number
      ? [JSON.parse(gh(root, 'pr', 'view', String(number), '-R', repo, '--json', fields))]
      : JSON.parse(gh(root, 'pr', 'list', '-R', repo, '--head', branch, '--state', 'merged', '--json', fields))
    const into = state.sweep?.into ?? quietly(root, 'symbolic-ref', '-q', '--short', 'HEAD')
      ?? JSON.parse(gh(root, 'repo', 'view', repo, '--json', 'defaultBranchRef')).defaultBranchRef.name
    // a branch that moved on since its merge still has work to land
    const tip = branch ? quietly(root, 'rev-parse', '-q', '--verify', `refs/heads/${branch}`) : null
    const holds = (v) => !tip || !v.headRefOid || tip === v.headRefOid || quietly(root, 'merge-base', '--is-ancestor', tip, v.mergeCommit?.oid ?? '') !== null
    return views.find((v) => v.state === 'MERGED' && v.baseRefName === into && holds(v))?.number ?? null
  } catch {
    return null
  }
}

/**
 * Works out what is due to be raised, keeps <run folder>/stuck.json, and gives { marks: the newly raised ones,
 * merged: [{ wave, pr }] for landing waves GitHub already shows merged, which the caller records }.
 */
export function look({ run, now = Date.now(), gh = ghCli }) {
  const file = `${run.dir}/stuck.json`
  const was = readJson(file)
  const seen = { ...was?.seen }
  const listed = Array.isArray(was?.marks) ? was.marks : []
  const input = { state: run.state, ledger: readText(run.paths.ledger) ?? '', now }
  const at = new Date(now).toISOString()
  const row = ({ lasted, ...mark }, raisedAt) => ({ ...mark, at: raisedAt })
  const raised = [], merged = [], landed = new Set()
  for (const mark of marks({ ...input, seen })) {
    seen[mark.key] = { at, lasted: mark.lasted }
    const wave = mark.wave === null ? null : run.state.sweep.waves.find((w) => w.n === mark.wave)
    const pr = mark.kind === 'landing' ? landedPr(run.state, wave, gh) : null
    if (pr === null) { raised.push(row(mark, at)); continue }
    landed.add(mark.key)
    if (wave) merged.push({ wave: wave.n, pr })
  }
  const kept = holding(input).flatMap((mark) => {
    const old = listed.find((m) => m?.key === mark.key)
    return old && !landed.has(mark.key) && !raised.some((m) => m.key === mark.key) ? [row(mark, old.at)] : []
  })
  try { writeJson(file, { seen, marks: [...kept, ...raised] }) } catch {}
  return { marks: raised, merged }
}
