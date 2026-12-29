// What a shell command line runs, and what of it publishes work, read from its text alone.

const posixName = (word) => word.slice(word.lastIndexOf('/') + 1)
const ASSIGNMENT = /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/
const SHELL_WORDS = ['if', 'then', 'else', 'elif', 'while', 'until', 'do', '!', 'command', 'exec', 'time', 'nohup']
// programs that run the rest of their line: the options of each that take a value
const WRAPPERS = {
  env: ['-u', '--unset', '-C', '--chdir'],
  sudo: ['-u', '-g', '-h', '-p', '-C', '-D', '-r', '-t', '-U'],
  timeout: ['-s', '--signal', '-k', '--kill-after'],
  nice: ['-n', '--adjustment'],
  stdbuf: ['-i', '--input', '-o', '--output', '-e', '--error'],
  xargs: ['-a', '--arg-file', '-d', '--delimiter', '-E', '-I', '-J', '-L', '-n', '--max-args', '-P', '--max-procs', '-R',
    '-S', '-s', '--max-chars'],
  caffeinate: ['-t', '-w'],
  gtimeout: ['-s', '--signal', '-k', '--kill-after'],
  xcrun: ['--sdk', '-sdk', '--toolchain', '-toolchain'],
}

const SHELLS = ['bash', 'sh', 'zsh']

/** The words without what only says how to run the command that follows. */
function stripped(words) {
  let i = 0
  while (i < words.length) {
    const word = words[i]
    if (ASSIGNMENT.test(word) || SHELL_WORDS.includes(word)) {
      i++
      if ((word === 'time' || word === 'command') && words[i] === '-p') i++
    } else if (Object.hasOwn(WRAPPERS, posixName(word))) {
      const withValue = WRAPPERS[posixName(word)]
      for (i++; words[i]?.startsWith('-'); i++) if (withValue.includes(words[i])) i++
      if (posixName(word).endsWith('timeout')) i++
    } else break
  }
  return words.slice(i)
}

const rooted = (dir) => /^([A-Za-z]:|\/|~|\$)/.test(dir)
/** Where `to` leads from `from`; undefined is a folder the text does not tell, null the one the line starts in. */
function moved(from, to) {
  if (rooted(to)) return to
  if (from === undefined) return undefined
  if (from === null) return to
  const parts = from.split('/')
  for (const part of to.split('/')) {
    if (part === '..' && parts.length > 1 && parts.at(-1) !== '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/') || '/'
}

/** The text a `bash -c` or an `eval` is given to run, or null. */
function given(words) {
  const name = posixName(words[0])
  if (name === 'eval') return words.slice(1).join(' ')
  if (!SHELLS.includes(name)) return null
  const flag = words.findIndex((word) => /^-[a-z]*c[a-z]*$/.test(word))
  return flag < 0 ? null : words.slice(flag + 1).find((word) => !/^[-+]/.test(word)) ?? null
}

/** Whether a command is a shell that reads what it runs from its input, as `bash <<EOF` does. */
function readsInput(words) {
  if (!SHELLS.includes(posixName(words[0]))) return false
  const args = words.slice(1).filter((word, i) => !/^[-+][a-z]*o$/.test(words[i]))
  // -c runs the text it is given instead, and -n runs nothing
  if (args.some((arg) => /^-[a-z]*[cn]/.test(arg))) return false
  return args.some((arg) => /^-[a-z]*s/.test(arg)) || args.every((arg) => /^[-+]/.test(arg))
}

/** The index of the `)` or `}` that closes the one opened at `open`, or -1. */
function closing(text, open) {
  const [start, end] = [text[open], text[open] === '(' ? ')' : '}']
  for (let i = open, depth = 0; i < text.length; i++) {
    if (text[i] === start) depth++
    else if (text[i] === end && --depth === 0) return i
  }
  return -1
}

/**
 * Reads commands from `start` into `out.commands`, up to the end of the text or, where `nested`, the `)` that closes
 * the substitution. Gives the position after what it read.
 */
function scan(text, start, out, startDir, nested) {
  let [dir, cur, words, redirected, i] = [startDir, null, [], false, start]
  // up to here `<<` is a shift, not a heredoc
  let arithmetic = 0
  const heredocs = []
  const subshells = []
  const add = (part) => { cur = (cur ?? '') + part }
  const endWord = () => {
    if (cur === null) return
    if (redirected) redirected = false
    else {
      words.push(cur)
      // a comment with words after it is not the one the line ends with
      if (!nested) out.trailing.length = 0
    }
    cur = null
  }
  const endCommand = () => {
    endWord()
    redirected = false
    const run = stripped(words)
    // DOCKER_HOST set before this command, or exported for the ones that follow
    const set = (list) => list.some((word) => /^DOCKER_HOST=./.test(word))
    if (run[0] === 'export' && set(run)) out.dockerHost = true
    const dockerHost = out.dockerHost || set(words.slice(0, words.length - run.length))
    words = []
    const script = run.length && readsInput(run) ? { dir } : false
    for (const heredoc of heredocs) heredoc.script ??= script
    if (!run.length) return
    out.commands.push(dockerHost ? { words: run, dir, dockerHost } : { words: run, dir })
    if (run[0] === 'cd') {
      const to = run.slice(1).find((word) => word === '-' || !word.startsWith('-'))
      dir = !to || to === '-' || /[$`]/.test(to) ? undefined : moved(dir, to)
    }
    const inner = given(run)
    if (inner !== null) scan(inner, 0, out, dir, true)
  }
  /** `$(...)`, `$((...))`, `${...}` or a backtick at `i`, kept in the word as written; false where there is none. */
  const substitution = () => {
    const from = i
    if (text[i] === '`') {
      let end = i + 1
      while (end < text.length && text[end] !== '`') end += text[end] === '\\' ? 2 : 1
      scan(text.slice(i + 1, end).replace(/\\([\\`$])/g, '$1'), 0, out, dir, true)
      i = end + 1
    } else if (text.startsWith('$((', i) && text[closing(text, i + 1) - 1] === ')') i = closing(text, i + 1) + 1
    else if (text.startsWith('$(', i)) i = scan(text, i + 2, out, dir, true)
    else if (text.startsWith('${', i) && closing(text, i + 1) > 0) i = closing(text, i + 1) + 1
    else return false
    add(text.slice(from, i))
    return true
  }
  const skipHeredocs = () => {
    for (const { end, tabs, script } of heredocs.splice(0)) {
      const body = []
      let closed = false
      while (i < text.length) {
        const stop = text.indexOf('\n', i)
        const raw = text.slice(i, stop < 0 ? text.length : stop)
        const line = tabs ? raw.replace(/^\t+/, '') : raw
        // inside a substitution the closing bracket may follow the last line
        closed = nested && line.startsWith(`${end})`)
        if (closed) { i += raw.length - line.length + end.length; break }
        i += raw.length + 1
        if (line === end) break
        body.push(line)
      }
      if (script) scan(body.join('\n'), 0, out, script.dir, true)
      if (closed) return
    }
  }

  while (i < text.length) {
    const c = text[i]
    if (c === ' ' || c === '\t' || c === '\r') { endWord(); i++ }
    else if (c === '#' && cur === null) {
      const stop = text.indexOf('\n', i)
      const end = stop < 0 ? text.length : stop
      if (!nested) out.trailing.push(text.slice(i, end).replace(/^#+/, '').trim())
      i = end
    } else if (c === '\n') { endCommand(); i++; skipHeredocs() }
    else if (c === '\\') {
      if (text[i + 1] !== '\n') add(text[i + 1] ?? '')
      i += 2
    } else if (c === "'" || text.startsWith("$'", i)) {
      const ansi = c === '$'
      let end = i + (ansi ? 2 : 1)
      const from = end
      while (end < text.length && text[end] !== "'") end += ansi && text[end] === '\\' ? 2 : 1
      add(text.slice(from, end))
      i = end + 1
    } else if (c === '"') {
      add('')
      for (i++; i < text.length && text[i] !== '"';) {
        if (text[i] === '\\' && '"\\$`\n'.includes(text[i + 1])) {
          if (text[i + 1] !== '\n') add(text[i + 1])
          i += 2
        } else if (!substitution()) add(text[i++])
      }
      i++
    } else if (substitution()) continue
    else if (c === '<' || c === '>' || text.startsWith('&>', i)) {
      if (/^\d+$/.test(cur ?? '')) cur = null
      endWord()
      const heredoc = /^<<(?!<)(-?)[ \t]*(\\?)(?:'([^'\n]*)'|"([^"\n]*)"|([A-Za-z_][\w.-]*))/.exec(text.slice(i, i + 200))
      if (heredoc && text[i - 1] !== '<' && i >= arithmetic && stripped(words)[0] !== 'let') {
        heredocs.push({ tabs: heredoc[1] === '-', end: heredoc[3] ?? heredoc[4] ?? heredoc[5] })
        i += heredoc[0].length
      } else if (text[i + 1] === '(') {
        i = scan(text, i + 2, out, dir, true)
        add('<()')
      } else {
        i += /^[<>&|]+/.exec(text.slice(i, i + 4))[0].length
        redirected = true
      }
    } else if (c === ';' || c === '&' || c === '|') { endCommand(); i++ }
    else if (c === '(') {
      if (text[i + 1] === '(' && closing(text, i + 1) === closing(text, i) - 1) arithmetic = closing(text, i)
      endCommand()
      subshells.push(dir)
      i++
    }
    else if (c === ')') {
      endCommand()
      i++
      if (subshells.length) dir = subshells.pop()
      else if (nested) return i
    } else if ((c === '{' || c === '}') && cur === null && /^($|[\s;&|()<>])/.test(text.charAt(i + 1))) { endCommand(); i++ }
    else { add(c); i++ }
  }
  endCommand()
  return i
}

/**
 * The simple commands of a line, those inside substitutions and `bash -c` included, each with the folder a `cd` before
 * it moved to (null where none did, undefined where it cannot be told), and the comment the line ends with.
 */
export function readCommands(text) {
  const out = { commands: [], trailing: [] }
  try { scan(String(text), 0, out, null, false) } catch {}
  return { commands: out.commands, comment: out.trailing.join(' ').trim() || null }
}

/**
 * The words after a program's name as its options and the rest. `withValue` names the options that take the next word;
 * a bundle of short ones is taken apart, and a value joined to its option is split from it.
 */
function parsed(words, withValue) {
  const options = new Map()
  const rest = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (word === '--') { rest.push(...words.slice(i + 1)); break }
    if (word.startsWith('--')) {
      const eq = word.indexOf('=')
      const name = eq < 0 ? word : word.slice(0, eq)
      options.set(name, eq >= 0 ? word.slice(eq + 1) : withValue.includes(name) ? words[++i] ?? null : true)
    } else if (word.length > 1 && word.startsWith('-')) {
      for (let j = 1; j < word.length; j++) {
        const name = `-${word[j]}`
        if (!withValue.includes(name)) { options.set(name, true); continue }
        options.set(name, word.slice(j + 1).replace(/^=/, '') || (words[++i] ?? null))
        break
      }
    } else rest.push(word)
  }
  return { options, rest, has: (...names) => names.some((name) => options.has(name)), of: (...names) => names.map((name) => options.get(name)).find((v) => v !== undefined) ?? null }
}

const GIT_WITH_VALUE = ['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']
const PUSH_WITH_VALUE = ['-o', '--push-option', '--repo', '--receive-pack', '--exec']

/** git's own command, after the options that precede it, and the folder it runs in. */
function gitVerb(words, from) {
  let [i, dir] = [1, from]
  for (; words[i]?.startsWith('-'); i++) {
    if (words[i] === '-C' && words[i + 1] !== undefined) dir = moved(dir, words[i + 1])
    if (GIT_WITH_VALUE.includes(words[i])) i++
  }
  return { verb: words[i], args: words.slice(i + 1), dir }
}

const SUBTREE_WITH_VALUE = ['-P', '--prefix', '-b', '--branch', '-m', '--message', '--annotate', '--onto']

/** `git subtree push` sends what is split from the current branch to the branch it names. */
function subtreeAct(args, dir) {
  const line = parsed(args, SUBTREE_WITH_VALUE)
  const [command, remote, spec = ''] = line.rest
  if (command !== 'push' || line.has('-h', '--help')) return null
  const to = spec.slice(spec.indexOf(':') + 1).replace(/^\+?(refs\/heads\/)?/, '')
  return { act: 'push', dir, remote, refs: to ? [{ from: 'HEAD', to }] : [], all: false, tags: false, delete: false }
}

function gitAct(words, from) {
  const { verb, args, dir } = gitVerb(words, from)
  if (verb === 'subtree') return subtreeAct(args, dir)
  if (verb !== 'push') return null
  const push = parsed(args, PUSH_WITH_VALUE)
  if (push.has('-n', '--dry-run', '-h', '--help')) return null
  const [remote = push.of('--repo'), ...specs] = push.rest
  let all = push.has('--all', '--branches', '--mirror')
  let tags = push.has('--tags', '--follow-tags', '--mirror')
  let deletes = push.has('-d', '--delete')
  const force = push.has('-f', '--force', '--force-with-lease') || specs.some((spec) => spec.startsWith('+'))
  const refs = []
  const name = (ref) => (ref === '@' ? 'HEAD' : ref.replace(/^refs\/heads\//, ''))
  for (let j = 0; j < specs.length; j++) {
    const spec = specs[j].replace(/^\+/, '')
    if (spec === 'tag' && specs[j + 1]) {
      const tag = `refs/tags/${specs[++j]}`
      refs.push({ from: tag, to: tag })
      tags = true
    } else if (spec === ':') all = true
    else {
      const colon = spec.indexOf(':')
      const source = colon < 0 ? spec : spec.slice(0, colon)
      const target = colon < 0 ? spec : spec.slice(colon + 1) || source
      if (!source) deletes = true
      refs.push({ from: !source || (push.has('-d', '--delete') && colon < 0) ? null : name(source), to: name(target) })
    }
  }
  return { act: 'push', dir, remote, refs, all, tags, delete: deletes, ...(force ? { force } : {}) }
}

const GH_WITH_VALUE = {
  create: ['-t', '--title', '-b', '--body', '-F', '--body-file', '-B', '--base', '-H', '--head', '-a', '--assignee',
    '-l', '--label', '-m', '--milestone', '-p', '--project', '-r', '--reviewer', '-T', '--template', '--recover'],
  merge: ['-b', '--body', '-F', '--body-file', '-t', '--subject', '-A', '--author-email', '--match-head-commit'],
}
const RELEASE_WITH_VALUE = {
  release: ['--target', '-n', '--notes', '-F', '--notes-file', '-t', '--title', '--discussion-category', '--notes-start-tag', '--tag'],
  workflow: ['-r', '--ref', '-f', '--raw-field', '-F', '--field'],
}
const GH_REPO = ['-R', '--repo']
const NEW_REPO_WITH_VALUE = ['-d', '--description', '-g', '--gitignore', '-h', '--homepage', '-l', '--license', '-r', '--remote',
  '-s', '--source', '-t', '--team', '-p', '--template']

function ghAct(words, from) {
  const [group, verb] = parsed(words.slice(1), [...GH_REPO, '--hostname']).rest
  const action = verb === 'new' ? 'create' : verb
  const withValue = group === 'pr' ? GH_WITH_VALUE[action] ?? []
    : group === 'repo' ? NEW_REPO_WITH_VALUE : RELEASE_WITH_VALUE[group] ?? []
  const gh = parsed(words.slice(1), [...GH_REPO, '--hostname', ...withValue])
  // -h is the homepage of a new repository and help everywhere else
  if (gh.has('--help') || (group !== 'repo' && gh.has('-h'))) return null
  // a new repository's first push goes to its default branch
  if (group === 'repo' && action === 'create') {
    if (!gh.has('--push') || gh.of('--push') === 'false') return null
    const source = gh.of('-s', '--source')
    return { act: 'push', dir: source ? moved(from, source) : from, remote: null, refs: [], all: true, tags: false, delete: false }
  }
  const at = { dir: from, repo: gh.of(...GH_REPO) }
  if (group === 'pr' && action === 'create') return { act: 'pr', ...at, head: gh.of('-H', '--head') }
  if (group === 'pr' && action === 'merge') return gh.has('--disable-auto') ? null : { act: 'merge', ...at, ref: gh.rest[2] ?? null }
  const released = (group === 'release' && (action === 'create' || action === 'upload' || (action === 'edit' && gh.of('--draft') === 'false')))
    || (group === 'workflow' && action === 'run')
  // the branch or commit it goes out from, null where none is named, which is the default branch
  return released ? { act: 'release', ...at, ref: group === 'workflow' ? gh.of('-r', '--ref') : gh.of('--target') } : null
}

// the options each takes a value for, where it may come before `publish`
const PACKAGE_WITH_VALUE = {
  npm: ['-w', '--workspace', '--prefix', '--registry', '--userconfig', '--cache', '--loglevel', '--otp', '--tag', '--access'],
  pnpm: ['-C', '--dir', '-F', '--filter', '--registry', '--loglevel', '--otp', '--tag', '--access'],
  yarn: ['--cwd', '--registry', '--otp', '--tag', '--access'],
  cargo: ['-C', '-Z', '--config', '--color'],
}
const PACKAGE_FOLDER = { pnpm: ['-C', '--dir'], yarn: ['--cwd'], cargo: ['-C'] }

/** A package sent to its registry, which is a release of the folder it is run in. */
function packageAct(program, words, from) {
  const line = parsed(words.slice(1), PACKAGE_WITH_VALUE[program])
  let verbs = line.rest
  if (program === 'cargo' && verbs[0]?.startsWith('+')) verbs = verbs.slice(1)
  if (program === 'yarn') {
    if (verbs[0] === 'workspace' || verbs[0] === 'workspaces') verbs = verbs.slice(2)
    if (verbs[0] === 'npm') verbs = verbs.slice(1)
  }
  if (verbs[0] !== 'publish' || line.has('-h', '--help') || (program === 'cargo' && line.has('-n'))) return null
  if (line.has('--dry-run') && line.of('--dry-run') !== 'false') return null
  const to = line.of(...PACKAGE_FOLDER[program] ?? [])
  return { act: 'release', dir: to ? moved(from, to) : from, ref: null, packaged: true }
}

// docker's, compose's and podman's: the options that take a value, so that the verb and the image are found
const IMAGE_WITH_VALUE = ['-H', '--host', '-c', '--context', '--config', '-l', '--log-level', '--tlscacert', '--tlscert', '--tlskey',
  '--connection', '--url', '--identity', '--root', '--runroot', '-f', '--file', '-p', '--project-name', '--profile', '--env-file',
  '--project-directory', '--ansi', '--parallel', '--progress', '-t', '--tag', '-o', '--output', '--platform', '--build-arg',
  '--builder', '--authfile', '--creds', '--cert-dir', '--format', '--digestfile']
const IMAGE_GROUPS = ['image', 'compose', 'buildx', 'builder', 'manifest']
// a registry on this machine, which nothing leaves
const LOCAL_IMAGE = /^(docker:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?\//

/** A container image sent to its registry, by a push or a build that pushes, which is a release as a package is. */
function imageAct(words, from, dockerHost) {
  const line = parsed(words.slice(1), IMAGE_WITH_VALUE)
  // only before the command: `build -c` sets the CPU shares
  const before = parsed(words.slice(1, words.indexOf(line.rest[0])), IMAGE_WITH_VALUE)
  const elsewhere = dockerHost || before.has('-H', '--host', '-c', '--context', '--connection', '--url')
  const verbs = [...line.rest]
  while (IMAGE_GROUPS.includes(verbs[0])) verbs.shift()
  if (line.has('-h', '--help') || (line.has('--dry-run') && line.of('--dry-run') !== 'false')) return null
  let images
  // podman names where an image goes after the image itself
  if (verbs[0] === 'push') images = verbs.slice(1).slice(-1)
  else if (['build', 'bake'].includes(verbs[0]) && ((line.has('--push') && line.of('--push') !== 'false')
    || /(^|,)(push=true|type=registry)(,|$)/.test(line.of('-o', '--output') ?? ''))) {
    // each of several tags, of which `parsed` keeps only the last
    images = words.flatMap((word, i) => (word === '-t' || word === '--tag' ? words.slice(i + 1, i + 2)
      : /^(-t|--tag=)./.test(word) ? [word.replace(/^(-t=?|--tag=)/, '')] : []))
  } else return null
  if (!elsewhere && images.length && images.every((image) => LOCAL_IMAGE.test(image))) return null
  return { act: 'release', dir: from, ref: null, packaged: true }
}

// git commands that can change what a branch holds, or which one is checked out
const MOVES = ['switch', 'checkout', 'merge', 'pull', 'rebase', 'cherry-pick', 'reset', 'branch', 'am', 'update-ref', 'symbolic-ref', 'fetch']
const BRANCH_CHANGES = ['-f', '--force', '-d', '-D', '--delete', '-m', '-M', '--move', '-c', '-C', '--copy', '-u', '--set-upstream-to', '--unset-upstream']

/** The command's name where it may change what a later publish on the same line sends, or null. */
function moves(words) {
  const program = posixName(words[0])
  if (program === 'gh') {
    const [group, verb] = parsed(words.slice(1), GH_REPO).rest
    return group === 'pr' && verb === 'checkout' ? 'gh pr checkout' : null
  }
  if (program !== 'git') return null
  const { verb, args } = gitVerb(words, null)
  if (!MOVES.includes(verb)) return null
  const paths = args.indexOf('--')
  // with paths after `--`, only files change
  if ((verb === 'checkout' || verb === 'reset') && paths >= 0 && paths < args.length - 1) return null
  if (verb === 'branch' && !parsed(args, []).has(...BRANCH_CHANGES)) return null
  if (verb === 'symbolic-ref' && parsed(args, ['-m']).rest.length < 2) return null
  // a fetch writes a local branch only where a refspec after the remote names one
  if (verb === 'fetch' && !parsed(args, ['--depth', '-j', '--jobs', '-o']).rest.slice(1).some((spec) => spec.includes(':'))) return null
  return `git ${verb}`
}

/** What the commands publish, in their order, each with the command before it that `moves` names, as `after`, and one that commits, as `made`. */
export function actsIn(commands) {
  let after = null
  let made = null
  return commands.flatMap(({ words, dir, dockerHost }) => {
    const program = posixName(words[0])
    const act = program === 'git' ? gitAct(words, dir) : program === 'gh' ? ghAct(words, dir)
      : Object.hasOwn(PACKAGE_WITH_VALUE, program) ? packageAct(program, words, dir)
      : ['docker', 'docker-compose', 'podman'].includes(program) ? imageAct(words, dir, dockerHost) : null
    const found = act ? [{ ...act, ...(after ? { after } : {}), ...(made ? { made } : {}) }] : []
    after ??= moves(words)
    if (program === 'git' && ['commit', 'revert'].includes(gitVerb(words, null).verb)) made ??= `git ${gitVerb(words, null).verb}`
    return found
  })
}

/** Whether a command is `lcw` with `--bypass`. */
export function bypassed({ words }) {
  const run = posixName(words[0]) === 'node' ? words.slice(1).find((word) => !word.startsWith('-')) ?? '' : words[0]
  return ['lcw', 'lcw.mjs'].includes(posixName(run)) && words.some((word) => word === '--bypass' || word.startsWith('--bypass='))
}
