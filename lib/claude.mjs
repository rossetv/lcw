// Telling Claude Code's process from another by its command line. Pure: no Node APIs, the mod imports it.

/** Whether a command line is Claude Code's: its program (or the script node runs) is named claude. */
export function isClaude(command) {
  // the desktop app's path holds a space, where it must not be split
  const [first, second] = command.trim().replaceAll('/Library/Application Support/', '/Library/ApplicationSupport/').split(/\s+/)
  return /claude/i.test(/(^|\/)node(js)?$/.test(first) ? second || '' : first || '')
}
