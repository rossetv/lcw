# Working on LCW

- Every change merged to main raises the version in `.claude-plugin/plugin.json`, its last number unless the change is large. Claude Code delivers an update to installed copies only when the version goes up: `claude plugin update` ignores new commits while the version is unchanged.
- A real Claude Code session opened to try LCW gets a settings folder of its own (`CLAUDE_CONFIG_DIR`), never the real one: LCW writes to the settings, and a broken build can take the status bar with it.
- Before running any test, point HOME and LCW_HOME at a scratch folder for the test command alone: `S=$(mktemp -d); HOME=$S LCW_HOME=$S/.lcw node --test ...`. The suites and the code under test write to the home folder, and a broken change once ran against a real one. Do not export HOME: a commit made after it carries the machine's host name as its email.
- Checks:
  - `node --test "tests/*/*.test.mjs"` runs the core, render and status suites.
  - `claude plugin test <plugin folder>` runs the mod's suite.
  - `claude plugin validate <plugin folder>` checks the manifest, the hooks and the types of the mod. It needs `.claude-plugin/types`, which the engine writes into a loaded plugin's folder and git ignores: a fresh worktree needs a copy from a checkout the engine has loaded.
- The mod (`hooks/register.tsx`) runs with no Node: it may import only pure code from `lib/`, nothing that uses a Node built-in.
- Commits: `type(scope): lowercase descriptive present tense, no full stop`, with type feat, fix, docs or test.

## How LCW is built

- LCW nudges and does not gate: say what is wanted and why, and leave the judgement to the session, since a gate handicaps it where a nudge is enough.
- A new rule for agents goes in the instruction files, not in a hook, because machinery to make the wrong way impossible costs more than the mistake. Three kinds of refusal are in code on purpose: of agent launches, at the usage mark, and in a run, of an agent that is not LCW's, with no reason given; of anything out of the order of stages, by `lcw` where unfinished or unreviewed work would enter Review or Ship, or be finished, or where a verdict, drop or rewording would stand in for a Review, and by a hook where a command would publish before Ship, since the person made this one of the few hard rules (each takes the audited bypass, and the hook is a trip-wire, not a wall); and of `lcw merge` until the checks the person's merging criteria ask for have passed, since what they agreed to never gives way.
- Keep it simple, and have reviews raise every real fault, however small, and leave out taste, with no cap on rounds: nitpicks cost time and money, and a cap would ship a real defect.
- A proposal to change LCW is reviewed by the strongest model and agreed with it before the person sees a summary to decide on: their time goes on proposals that have already been challenged.
- LCW stays fast and light without spoiling its look: it runs beside every session, but a saving that makes the mascot move badly is no saving.
- The card shows no figure the status line already has: both are on the screen at once.
- The mascot is a creature drawn in block characters at the left edge, never an emoji, and its shape does not change: it is how LCW is recognised.
- Build nothing in the checkout that open sessions run LCW from unless asked: a half-made change reaches them all. Use a worktree.
