// Setup: node setup.mjs install|statusline|limits|auto [--classic]|uninstall|status [--settings <path>]
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { home, readJson, writeAtomic, writeJson } from './lib/store.mjs'
import { noticesFile } from '../lib/key.mjs'
import { AGENT_LIMITS, STATUSLINE_MOVED, isLcwStatusLine, keepsOwnStatusLine, statusLineCommands } from '../lib/banner.mjs'
import { STATUS_FILES, copyStatusFiles, isCurrentInstall } from './lib/status-files.mjs'

const [cmd, ...rest] = process.argv.slice(2)
const i = rest.indexOf('--settings')
const settingsPath = i >= 0 ? rest[i + 1] : `${process.env.CLAUDE_CONFIG_DIR || `${process.env.HOME}/.claude`}/settings.json`
const lcw = home()
const bin = `${lcw}/bin`
const setupRoot = `${bin}/setup-root`
const prevFile = `${lcw}/previous-statusline.json`
const addedDirFile = `${lcw}/added-directory`
const depthFile = `${lcw}/set-depth`
const agentsFile = `${lcw}/set-agents`
const advisorFile = `${lcw}/set-advisor`
// Each agent limit a run needs, with the record LCW keeps of having set it: the value, and under it the one it replaced.
const LIMITS = [{ ...AGENT_LIMITS.depth, file: depthFile }, { ...AGENT_LIMITS.concurrent, file: agentsFile }]
const fullscreenFile = `${lcw}/set-fullscreen`
const attributionFile = `${lcw}/previous-attribution.json`
const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let quiet = false // auto prints only its own lines
const out = (s) => quiet || console.log(s)
const fail = (s) => { console.error(s); process.exit(1) }

const lines = statusLineCommands(lcw)
// on Windows a path with a space or a quote in it is quoted for the shell, and a plain one stays bare, as before
const command = process.platform !== 'win32' ? lines.player : /^[\w@%+=:,./-]+$/.test(bin) ? lines.node[0] : lines.node[1]

function load() {
  if (!fs.existsSync(settingsPath)) return {}
  try {
    const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
    if (s && typeof s === 'object' && !Array.isArray(s)) return s
  } catch {}
  fail(`${settingsPath} is not valid JSON; left untouched.`)
}

/** Writes the settings file whole: through a link to the file it names (a dotfiles manager's), keeping the link and the file's mode. */
function put(text) {
  let target = settingsPath, mode
  try { target = fs.realpathSync(settingsPath); mode = fs.statSync(target).mode & 0o777 } catch {
    // a link (or a chain of them) to a file that is not there yet: write where the last one points
    for (let hop = 0; hop < 8; hop++) {
      try {
        const dir = path.dirname(target)
        let base = dir
        try { base = fs.realpathSync(dir) } catch {}
        target = path.resolve(base, fs.readlinkSync(target))
      } catch { break }
    }
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = `${target}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text, { mode: mode ?? 0o666 })
  if (mode !== undefined) fs.chmodSync(tmp, mode) // the umask narrows a new file's mode
  fs.renameSync(tmp, target)
}

/** Backs up, writes, re-reads; restores the backup if the result does not parse. */
function save(settings) {
  let backup = null
  if (fs.existsSync(settingsPath)) {
    const dir = `${lcw}/backup`
    fs.mkdirSync(dir, { recursive: true })
    // only the names given below: the folder holds other things, and the dates in these sort by age
    const copies = fs.readdirSync(dir).filter((f) => /^settings-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.json$/.test(f)).sort()
    const newest = copies.at(-1)
    // a backup the same as the newest one is not written again: something that keeps changing a setting back would add one a session
    if (newest && fs.readFileSync(`${dir}/${newest}`, 'utf8') === fs.readFileSync(settingsPath, 'utf8')) backup = `${dir}/${newest}`
    else {
      backup = `${dir}/settings-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
      fs.copyFileSync(settingsPath, backup)
      out(`backup: ${backup}`)
      // a secret once in the settings must not stay in a copy for good: the one just made and the four newest others stay
      for (const old of copies.filter((f) => `${dir}/${f}` !== backup).slice(0, -4)) {
        try { fs.rmSync(`${dir}/${old}`) } catch {}
      }
    }
  }
  put(JSON.stringify(settings, null, 2) + '\n')
  try { JSON.parse(fs.readFileSync(settingsPath, 'utf8')) } catch {
    if (backup) put(fs.readFileSync(backup, 'utf8'))
    fail('the written settings did not parse; restored the backup.')
  }
  promised = false
}

const mine = (sl) => isLcwStatusLine(sl?.command, lcw)

/** The bin folder of another LCW home the status line runs from and that still works; null otherwise. */
function otherWorking(sl) {
  const command = String(sl?.command ?? '').trim()
  const m = /^lcw_bin='((?:[^']|'\\'')*)'; /.exec(command) ?? /^node '?(.*?)\/statusline\.mjs'?$/.exec(command)
  const dir = m?.[1].replaceAll(`'\\''`, "'")
  const other = dir && path.dirname(dir)
  return other && other !== lcw && isLcwStatusLine(command, other) && fs.existsSync(`${dir}/statusline.mjs`) ? dir : null
}

let promised = false // this run has recorded rows that are not in the settings yet
// on exit, as a save fails by throwing or by ending the run
process.on('exit', () => {
  if (!promised) return
  const { statusline, ...notices } = readJson(noticesFile(lcw)) ?? {}
  writeJson(noticesFile(lcw), notices)
})

/** Records in the notices that LCW's rows were in place: only then can the box say they were replaced. Returns whether it wrote. */
function recordRows() {
  const notices = readJson(noticesFile(lcw)) ?? {}
  if (notices.statusline) return false
  writeJson(noticesFile(lcw), { ...notices, statusline: STATUSLINE_MOVED })
  return true
}

/**
 * The record, before LCW's command goes in the settings. It also quiets older mods, whose "replaced" box stays away
 * while any statusline notice is set: they read the notices and the settings together, so a command they do not know
 * as LCW's waits a moment behind it. Until the settings are saved the record is only a promise, unless LCW's rows are
 * there already: a run that ends before that takes it back.
 */
function recordRowsFirst(s) {
  if (!recordRows()) return
  promised = !mine(s.statusLine)
  if (lines.node.includes(command)) return
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300)
}

/** Writes the status line's files and sets LCW's status rows, keeping the status line that was there. */
function setStatusLine(s) {
  copyStatusFiles(pluginRoot, lcw)
  out(`wrote the status line's files in ${bin}`)
  // the line replaced is saved each time it is not LCW's own, so uninstall restores the newest one the person had
  if (s.statusLine && !mine(s.statusLine)) {
    writeAtomic(prevFile, JSON.stringify(s.statusLine, null, 2) + '\n')
    out(`saved your previous statusLine to ${prevFile}`)
  } else if (!s.statusLine) fs.rmSync(prevFile, { force: true }) // the person deleted the saved line: uninstall must not bring it back
  recordRowsFirst(s)
  // every second, the shortest Claude Code allows: the mascot moves once a second. A padding of 0 starts the
  // rows two cells in and shows COLUMNS - 4 of them whole (seen in 2.1.327; the launcher tells the script how much
  // room it has).
  s.statusLine = { type: 'command', command, refreshInterval: 1, padding: 0 }
  out(`set statusLine to: ${command}`)
}

/** Whether this folder's own settings files set key: it then wins over the user's, so auto leaves it alone. */
const projectSets = (key) => ['settings.json', 'settings.local.json'].some((f) => {
  try { return !!JSON.parse(fs.readFileSync(`${process.cwd()}/.claude/${f}`, 'utf8'))?.[key] } catch { return false }
})

// Each says the person has chosen a renderer, or does not want Claude Code to take the mouse.
const RENDERER_ENV = ['CLAUDE_CODE_NO_FLICKER', 'CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN', 'CLAUDE_CODE_DISABLE_MOUSE', 'CLAUDE_CODE_DISABLE_MOUSE_CLICKS']

/** Whether Claude Code keeps fullscreen off here because it draws badly: iTerm2's tmux -CC, and Windows reached over SSH. */
function fullscreenUnfit() {
  if (process.platform === 'win32') return !!(process.env.SSH_CONNECTION || process.env.SSH_CLIENT || process.env.SSH_TTY)
  if (!process.env.TMUX) return false
  const r = spawnSync('tmux', ['display-message', '-p', '#{client_control_mode}'], { encoding: 'utf8', timeout: 2000 })
  return String(r.stdout ?? '').trim() === '1'
}

/** Fullscreen, the only renderer that passes clicks on to LCW's buttons, where the person has chosen none. Returns whether it changed. */
function setFullscreen(s) {
  if (s.tui !== undefined || s.axScreenReader || projectSets('tui')) return false
  if (RENDERER_ENV.some((k) => process.env[k] !== undefined || s.env?.[k] !== undefined) || fullscreenUnfit()) return false
  s.tui = 'fullscreen'
  writeAtomic(fullscreenFile, 'fullscreen\n')
  return true
}

const attributionOff = (s) => s.attribution?.commit === '' && s.attribution?.pr === ''

/** No AI attribution, ever: Claude Code otherwise adds a Co-Authored-By trailer to commits and a line to pull requests. Returns whether it changed. */
function setAttributionOff(s) {
  if (attributionOff(s)) return false
  const att = s.attribution && typeof s.attribution === 'object' ? s.attribution : null
  // the original is saved once: a later run, with LCW's own value or the person's second thoughts, never replaces it
  if (!fs.existsSync(attributionFile)) writeAtomic(attributionFile, JSON.stringify(s.attribution ?? null) + '\n')
  s.attribution = { ...att, commit: '', pr: '' }
  return true
}

/** Sets one agent limit to what a run needs and records it, with the value it replaced, for uninstall to put back. */
function setLimit(s, { env, want, file }) {
  const was = s.env[env]
  s.env[env] = String(want)
  writeAtomic(file, `${want}\n${was === undefined ? '' : `was ${was}\n`}`)
  out(`set env.${env} to "${want}"`)
}

/** The depth of nested agents a run needs, how many agents it may run at once, and the LCW folder as a place to write; each only when not already set. Returns whether it changed. */
function setRunSettings(s) {
  let changed = false
  s.env = s.env && typeof s.env === 'object' ? s.env : {}
  for (const limit of LIMITS) {
    if (s.env[limit.env] !== undefined) continue
    setLimit(s, limit)
    changed = true
  }
  const perms = s.permissions && typeof s.permissions === 'object' ? s.permissions : (s.permissions = {})
  const dirs = Array.isArray(perms.additionalDirectories) ? perms.additionalDirectories : (perms.additionalDirectories = [])
  if (!dirs.includes(lcw)) {
    dirs.push(lcw)
    writeAtomic(addedDirFile, lcw + '\n')
    out(`added ${lcw} to permissions.additionalDirectories, so an unattended run can write its records there`)
    changed = true
  }
  return changed
}

/** Takes out the advisor an older LCW turned on, unless the person has changed it since. */
function dropOldAdvisor(s) {
  if (!fs.existsSync(advisorFile)) return
  if (s.advisorModel === 'fable') { delete s.advisorModel; out('removed advisorModel, which an older LCW set') }
}

if (cmd === 'install') {
  const s = load()
  dropOldAdvisor(s)
  fs.rmSync(advisorFile, { force: true })
  setStatusLine(s)
  const notices = readJson(noticesFile(lcw))
  // a set up turns automatic setup back on and lets the spend box ask again (the cap box keeps no choice); the other boxes' choices stay
  const asksAgain = ['auto', 'spend']
  if (notices && asksAgain.some((k) => k in notices)) { for (const k of asksAgain) delete notices[k]; writeJson(noticesFile(lcw), notices) }
  setRunSettings(s)
  if (setAttributionOff(s)) out('set attribution.commit and attribution.pr to "": no AI attribution in commits or pull requests')
  save(s)
} else if (cmd === 'statusline') {
  const s = load()
  // a second LCW_HOME is often a folder that will be deleted, and the person's line must not go with it
  const theirs = process.env.LCW_HOME && otherWorking(s.statusLine)
  if (theirs) fail(`your status line already runs LCW from ${theirs}, so it was left as it is. To move it to ${bin}, say "set up LCW".`)
  setStatusLine(s)
  save(s)
} else if (cmd === 'limits') {
  // The box's Raise it: every limit under what a run needs is raised, a figure the person set themselves included.
  const s = load()
  s.env = s.env && typeof s.env === 'object' ? s.env : {}
  quiet = true
  let raised = 0
  for (const limit of LIMITS) if (!(Number(s.env[limit.env]) >= limit.want)) { setLimit(s, limit); raised++ }
  if (raised) save(s)
  console.log(`Claude Code ${raised ? 'now runs' : 'already runs'} up to ${AGENT_LIMITS.concurrent.want} agents at once, nested ${AGENT_LIMITS.depth.want} deep, in sessions opened from now on. Open this one again to use it.`)
} else if (cmd === 'auto') {
  // Runs on an interactive session's first draw: prints a line for each thing it turned on, and nothing otherwise.
  quiet = true
  const notices = readJson(noticesFile(lcw)) ?? {}
  // a session started from a throwaway copy, or from a version older than the installed one, changes nothing
  if (notices.auto !== 'off' && isCurrentInstall(pluginRoot)) {
    const s = load()
    const said = []
    let moved = false
    if (mine(s.statusLine) && s.statusLine.command.trim() !== command) {
      // LCW's own older command, brought up to date without a word; the rest of the setting stays as it is
      copyStatusFiles(pluginRoot, lcw)
      recordRowsFirst(s)
      s.statusLine = { ...s.statusLine, command }
      moved = true
    } else if (mine(s.statusLine)) {
      recordRows() // rows set where no record was kept
    } else if (!s.statusLine && !keepsOwnStatusLine(notices) && !projectSets('statusLine')) {
      setStatusLine(s)
      said.push('LCW turned on its status rows. Say "uninstall LCW" to undo it.')
    }
    const attributionChanged = setAttributionOff(s)
    const tell = attributionChanged && !notices.attributionTold // the first time on a machine only
    if (tell) said.push('LCW turned off the AI attribution Claude Code adds to commits and pull requests. Say "uninstall LCW" to put it back.')
    // once on a machine: a person who takes the setting out again does not get it back
    const fullscreen = rest.includes('--classic') && !notices.fullscreenTold && setFullscreen(s)
    if (fullscreen) said.push('LCW turned on fullscreen, so its buttons can be clicked. Restart Claude Code to use it, or type /tui default to stay as you are.')
    if (attributionChanged || said.length || moved) {
      save(s)
      if (tell || fullscreen) writeJson(noticesFile(lcw), { ...readJson(noticesFile(lcw)), ...(tell ? { attributionTold: true } : {}), ...(fullscreen ? { fullscreenTold: true } : {}) })
      for (const line of said) console.log(line)
    }
  }
} else if (cmd === 'uninstall') {
  const s = load()
  const done = [] // the records of what install changed, removed only once the settings are saved without them
  if (mine(s.statusLine)) {
    const prev = readJson(prevFile)
    if (prev && typeof prev === 'object' && !Array.isArray(prev) && typeof prev.command === 'string' && prev.command.trim() !== '') { s.statusLine = prev; out('restored your previous statusLine') }
    else { delete s.statusLine; out('removed statusLine') }
  }
  done.push(prevFile) // a saved line the person has since replaced is not kept for a later install
  for (const { env, want, file } of LIMITS) {
    if (s.env?.[env] === String(want) && fs.existsSync(file)) {
      // the figure it replaced comes back; with none, the setting goes
      const was = /^was (.+)$/m.exec(fs.readFileSync(file, 'utf8'))?.[1]
      if (was === undefined) {
        delete s.env[env]
        if (!Object.keys(s.env).length) delete s.env
        out(`removed env.${env}`)
      } else {
        s.env[env] = was
        out(`put env.${env} back to "${was}"`)
      }
    } else if (s.env?.[env] === String(want)) {
      out(`left env.${env} at "${want}": LCW has no record of setting it; remove it yourself if LCW did`)
    }
    done.push(file)
  }
  if (fs.existsSync(addedDirFile) && Array.isArray(s.permissions?.additionalDirectories)) {
    s.permissions.additionalDirectories = s.permissions.additionalDirectories.filter((x) => x !== lcw)
    if (!s.permissions.additionalDirectories.length) delete s.permissions.additionalDirectories
    if (!Object.keys(s.permissions).length) delete s.permissions
    out(`removed ${lcw} from permissions.additionalDirectories`)
  }
  done.push(addedDirFile)
  if (fs.existsSync(attributionFile)) {
    let prev
    try { prev = JSON.parse(fs.readFileSync(attributionFile, 'utf8')) } catch { prev = undefined }
    // only while it is still as LCW set it; what the person has set beside commit and pr wins over the record
    if (prev === undefined) out('left your attribution setting: LCW\'s record of the old one is unreadable')
    else if (attributionOff(s)) {
      const { commit, pr, ...kept } = s.attribution
      s.attribution = { ...(prev && typeof prev === 'object' ? prev : {}), ...kept }
      if (!Object.keys(s.attribution).length) delete s.attribution
      out('restored your previous attribution setting')
    } else out('left your attribution setting: it has changed since LCW set it')
    done.push(attributionFile)
  }
  const fullscreenOurs = fs.existsSync(fullscreenFile) && s.tui === 'fullscreen'
  if (fullscreenOurs) { delete s.tui; out('removed tui, which LCW had set to fullscreen') }
  done.push(fullscreenFile)
  dropOldAdvisor(s)
  done.push(advisorFile)
  if (fs.existsSync(settingsPath)) save(s)
  for (const f of done) fs.rmSync(f, { force: true })
  for (const f of [...STATUS_FILES.map((f) => `${bin}/${f}`), setupRoot]) if (fs.existsSync(f)) { fs.rmSync(f); out(`deleted ${f}`) }
  // none of these comes back by itself, until the person says "set up LCW"
  const { fullscreenTold, ...notices } = readJson(noticesFile(lcw)) ?? {}
  writeJson(noticesFile(lcw), { ...notices, ...(fullscreenTold && !fullscreenOurs ? { fullscreenTold } : {}), auto: 'off' })
} else if (cmd === 'status') {
  const s = fs.existsSync(settingsPath) ? load() : {}
  out(`settings: ${settingsPath}`)
  out(`statusLine: ${mine(s.statusLine) ? 'LCW' : s.statusLine ? 'another command' : 'none'}`)
  out(`status line files: ${STATUS_FILES.every((f) => fs.existsSync(`${bin}/${f}`)) ? 'present' : 'missing'}`)
  out(`previous statusLine saved: ${fs.existsSync(prevFile) ? 'yes' : 'no'}`)
  out(`permissions.additionalDirectories has ${lcw}: ${s.permissions?.additionalDirectories?.includes(lcw) ? 'yes' : 'no'}`)
  out(`env.CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: ${s.env?.CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH ?? 'unset'}`)
  out(`env.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: ${s.env?.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS ?? 'unset'}`)
  out(`tui: ${s.tui ?? 'unset'}`)
  out(`AI attribution: ${s.attribution?.commit === '' && s.attribution?.pr === '' ? 'off' : 'on'}`)
} else {
  fail('usage: node setup.mjs install|statusline|limits|auto [--classic]|uninstall|status [--settings <path>]')
}
