# LCW on your computer

<p align="center"><img src="pictures/around.svg" width="830" alt="What LCW adds around a session in Claude Code, and what it touches. The hooks tell Claude the run and hold back new agents at your usage mark and unreviewed pushes, the mod draws the box and the card above your prompt, and the status line draws two rows under it; your other sessions, and the Whip if you start it, stand beside. Three places are kept apart: your repository gets the work, on a branch in a worktree, ~/.lcw keeps the records, teams and backups, and a few of Claude Code’s settings are changed, which “uninstall LCW” puts back."></p>

## Claude Code's settings

Installing the plugin changes no setting by itself. LCW edits your user settings, `~/.claude/settings.json` (or the one under `CLAUDE_CONFIG_DIR`), **by itself** when an interactive session with LCW loaded first draws on your screen, when you **say** "set up LCW", and when you **press** a button in a box it shows.

| Setting | What LCW does | When |
|---|---|---|
| `attribution.commit`, `attribution.pr` | Sets both to `""`: no AI attribution in commits or pull requests | By itself, and again later if you turn it back on. Also on "set up LCW" |
| `statusLine` | Puts in its status rows | By itself only if you have none. On "set up LCW" always, and yours is saved. The **Put LCW's back** button does the same |
| `tui` | Sets `"fullscreen"`, so its buttons can be clicked | By itself, once, only from the classic renderer and if you have chosen none. `/tui default` goes back |
| `env` | Sets two limits on agents: nested five deep, and 80 at once | On "set up LCW", each only if unset. The **Raise them** (or **Raise it**) button also raises a lower figure of yours |
| `permissions.additionalDirectories` | Adds the full path of `~/.lcw`, so a run can write its records unattended | On "set up LCW" |
| `advisorModel` | Removes the value an older LCW set, if you have not changed it | On "set up LCW" |

By itself, LCW also leaves `statusLine` and `tui` alone where the project's own `.claude` settings set them. **Raise them** is offered in a session whose limits are lower than LCW's. The two limits are the variables `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` (set to `"5"`) and `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` (set to `"80"`).

Before it writes over the file, LCW copies it whole to `~/.lcw/backup/`. It keeps the five newest copies and removes older ones when it makes a new one. Anything secret in your settings is in the copies too.

## What it keeps

LCW's own records are in `~/.lcw`, never in your repository:

| Record | What is in it |
|---|---|
| Runs, under `repos/` | What you asked for in your own words, the plan, the log and any pictures |
| Your words, `words.jsonl` under `repos/` | A copy of the messages you typed in a repository, with a run or not, made from Claude Code's transcripts and prompt history, and of those to a session opened elsewhere that works on a run of that repository. Outside a repository, only those of a session whose work the Whip has judged by a separate reader. Secrets LCW recognises are taken out |
| Sessions and teams | What each session is doing, team chatter, and the messages between a team's sessions |
| Your choices | Such as the weekly cap and the boxes you dismissed |
| Status line and backups | The status line's files and the copies of your settings |

`words.jsonl` stays after Claude Code deletes its transcripts and after you uninstall, until you delete it.

`lcw tidy` removes, for good, files of 64 KB or more, such as pictures, that a finished or stopped run left in `~/.lcw` and no record names. Ask "what would tidying LCW's old runs clear?" to see them first. A session may run it; the Whip does when you say yes.

## What it reads and does in every session

- Its hooks tell Claude LCW's rules when a session starts, and add notes as it works, run or not.
- It reads Claude Code's own session records and transcripts on this computer, for example to show what your other sessions are doing.
- It reads the process list to tell which session a running process belongs to and, for those it cannot otherwise place, their environment and working folder.
- It renames each interactive session after its project, such as `Bakery: Ines`, at your first prompt, and again after `/clear`. A name you gave stays.

## In your projects

| What | When |
|---|---|
| Edits files in a git worktree of its own, by default under `.claude/worktrees/`, and runs your project's commands, such as its tests, under your Claude Code permissions | In a run |
| Has a hook read each shell command of the session and its agents, and refuse a push, pull request, merge or release (a package or image publish and a workflow started by hand included), in any repository, before the run's review has passed. A Sweep lets only its reviewed work through until it ends. The hook cannot see what a script or an ssh command does. `lcw bypasses`, which you can ask Claude to run, lists the newest bypasses of a refusal | In a run |
| Adds a line to `.git/info/exclude`, to keep the worktree out of `git status` | In a run |
| Works on branches named `lcw/...`, pushes them and opens draft pull requests, with their pictures at `refs/lcw/pictures/...` | In a run; a pull request's pictures also for a small change |
| Pushes a throwaway branch named `measure/...`, with none of the run's work in it, to measure something only GitHub can show | In a run, where it needs to, once an agent that did not write it has read it |
| Fetches and fast-forwards your main checkout | When a run starts and after merging, if the checkout has no uncommitted changes and no commits of its own |
| Merges a pull request | Only when you say so, as with [Go and merge](runs.md#a-build), or in a Sweep where you [chose that](runs.md#how-the-pull-requests-arrive) |
| Moves other open pull requests based on the merged branch onto the target, then deletes that branch on GitHub | After such a Sweep merge |
| Removes the run's worktree and local branch | The worktree when the run is done with it, the branch once GitHub holds the work |
| Looks for other merged branches and worktrees | Once a week, in an idle session. They go only when you press **Clean Up**, or agree to it after **Discuss it** |

## The Whip

Only if you start [the Whip](the-whip.md), it:

- reads your other sessions' transcripts, messages them, and can send a notification to your phone
- reads up to ten of Claude Code's memory notes once a week and, without asking, removes those that are only rules about how sessions should work, after copying each to `~/.lcw/backup/`
- keeps a list of private values to watch for in `~/.lcw/whip/private.txt`, on your computer only. It starts with your computer's name and, unless it is a `noreply` address, your global git email. Add names, addresses and domains, one a line
- clears disk space, each time only when you say yes

## Buttons in LCW's boxes

| Only if you press | LCW |
|---|---|
| **Start the Whip** | opens a Terminal window or an iTerm tab through `osascript`; macOS may ask your permission |
| **Keep awake** | holds off sleep while a run goes (`caffeinate` on macOS, `systemd-inhibit` on Linux), until it pauses or finishes |
| **Update now** | replaces its own code with the newer version |

## What leaves your computer

LCW has no server of its own and collects nothing. It talks to:

- **GitHub**, through `git` and `gh`: what a run pushes, questions about your repositories (whether one is public, which pull requests are merged) and, as a session starts, a check for a newer LCW.
- **Claude**, on your account and your usage: your sessions, their agents, a [separate reader](inside-lcw.md#the-fresh-reader) now and then, given your own words and the list of work, and a cheaper model that sums up a newer LCW's changes in an idle session.
- **A command you set yourself** to read your [spend or quota](billing.md), which LCW runs again and again.

## Taking it off

1. Say **"uninstall LCW"** to Claude.
2. Run `/plugin uninstall lcw@lcw`.

Do them in that order: removing the plugin first leaves the settings changed.

| Step 1 | |
|---|---|
| puts back | your status line, agent limits, `attribution`, the added directory and `tui`. A limit, `attribution` or `tui` you have changed since is left as you have it |
| deletes | the status line's files |
| stops | LCW setting anything up by itself, until you say "set up LCW" |
| leaves, for you to delete | `~/.lcw` (your records and the settings copies), worktrees and branches in your projects, and anything on GitHub |
