// The test runs going on this machine: the heavy part of a run, and what an ended agent may leave behind.

const RUNNERS = /(^|[\s/])(pytest|py\.test|jest|vitest|mocha|rspec|phpunit)(\s|$)|-m\s+pytest\b|\bgo\s+test\b|\bcargo\s+(test|nextest)\b/
// a wrapper's command line names the runner too; count the runner once, not its wrapper
const WRAPPERS = /^(\S*\/)?(timeout|gtimeout|nice|env|time|zsh|bash|sh|dash|fish|xargs)$/

/** The test runs in `ps -axo pid=,ppid=,command=` output: [{ pid, orphan }]. */
export function testRuns(ps) {
  const runs = []
  for (const line of ps.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)
    if (!m) continue
    const [, pid, ppid, command] = m
    if (WRAPPERS.test(command.split(/\s+/)[0]) || !RUNNERS.test(command)) continue
    runs.push({ pid: Number(pid), orphan: ppid === '1' })
  }
  return runs
}
