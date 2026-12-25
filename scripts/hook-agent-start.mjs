// An agent does not get what hook-session-start.mjs prints, so this rule of it is told here too, in the same words.
const RULE = 'Claude Code stops a command it cannot be sure it has read, and waits for a person to approve it, who may not be there, so use no expansion flag only zsh has, no `rm` of a relative path after a `cd`, and no two dollar signs together in a command, and write files with the Write and Edit tools, never by a script typed into one.'

console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: RULE } }))
