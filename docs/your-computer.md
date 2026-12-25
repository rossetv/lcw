# LCW on your computer

LCW changes some of Claude Code's settings and keeps its records in `~/.lcw`. This page lists what it touches and how to take it off.

<p align="center"><img src="pictures/around.svg" width="830" alt="What LCW adds around a session in Claude Code, and what it touches. The hooks tell Claude the run and hold new agents at your usage mark, the mod draws the box and the card above your prompt, and the status line draws two rows under it; your other sessions, and the Whip if you start it, stand beside. Three places are kept apart: your repository gets the work, on a branch in a worktree, ~/.lcw keeps the records, teams and backups, and a few of Claude Code’s settings are changed, which “uninstall LCW” puts back."></p>

## Claude Code's settings

Installing the plugin changes no setting by itself. LCW edits your user settings, `~/.claude/settings.json` (or the one under `CLAUDE_CONFIG_DIR`), at these moments:

- **By itself:** when an interactive session with LCW loaded first draws on your screen.
- **"set up LCW":** when you say it to Claude.
- **A button:** when you press it in a box LCW shows.

| Setting | What LCW does | When |
|---|---|---|
| `attribution.commit`, `attribution.pr` | Sets both to `""`, so Claude adds no AI attribution to commits or pull requests | By itself, and again in a later session if you turn it back on. "set up LCW" |
| `statusLine` | Puts in LCW's status rows | By itself, only if you have no status line. "set up LCW" and the **Put LCW's back** button, which replace yours and save it |
| `tui` | Sets `"fullscreen"`, so LCW's buttons can be clicked | By itself, once, only from the classic renderer and only if you have chosen none. `/tui default` goes back |
| `env.CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` | Sets `"5"` (agents nested five deep) | "set up LCW", only if unset. The **Raise them** (or **Raise it**) button, which also raises a lower figure of yours |
| `env.CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` | Sets `"80"` (agents at once) | The same |
| `permissions.additionalDirectories` | Adds the full path of `~/.lcw`, so a run can write its records unattended | "set up LCW" only |
| `advisorModel` | Removes the value an older LCW set, if you have not changed it | "set up LCW" |

By itself, LCW also leaves `statusLine` and `tui` alone where the project's own `.claude` settings set them. The **Raise them** button appears in a session whose limits are lower than LCW's.

Before it writes over the file, LCW copies it to `~/.lcw/backup/`. The copies are whole, so anything secret in your settings is in them too, and LCW does not delete them.

## What it keeps

LCW's own records are in `~/.lcw`, never in your repository:

- each run's records under `repos/`, with what you asked for in your own words, the plan, the log and any pictures
- a copy of the messages you typed in a repository, sessions with no run included (outside a repository, only those of a session whose work the separate reader below judges, which the Whip asks for), in `words.jsonl` under `repos/`, with the secrets LCW recognises taken out. It is made from Claude Code's transcripts and prompt history, so it stays after Claude Code deletes those and after you uninstall, until you delete it
- what each session is doing, team chatter and the messages between a team's sessions
- your choices, such as the weekly cap and the boxes you dismissed
- the status line's files and the settings backups

`lcw tidy` removes, for good, files a finished or stopped run left in `~/.lcw`: those of 64 KB or more, such as pictures, that no record names. A session may run it; the Whip does when you say yes.

LCW's hooks run in every session, run or not: they tell Claude LCW's rules when it starts, and add notes as it works. LCW reads Claude Code's own session records and transcripts on this computer, for example to show what your other sessions are doing. It also renames each interactive session after its project, such as `Bakery: Ines`, once its conversation has begun; a name you gave stays. To tell which session a running process belongs to, it reads the process list and, for those it cannot otherwise place, their environment and working folder.

## In your projects

A run edits files in a git worktree of its own, by default under `.claude/worktrees/`, and runs your project's commands, such as its tests, under your Claude Code permissions. It adds a line to `.git/info/exclude` to keep the worktree out of `git status`, works on branches named `lcw/...`, pushes them and opens draft pull requests. Pictures for a pull request are pushed to refs named `refs/lcw/pictures/...`. When a run starts, LCW fetches and fast-forwards your main checkout if it has no uncommitted changes and no commits of its own, and Claude does the same after merging.

It merges only when you say so, or in a Sweep where you [chose that](runs.md). After such a Sweep merge, it moves other open pull requests based on the merged branch onto the target, then deletes that branch on GitHub. A run removes its own worktree when it is done with it, and its local branch once GitHub holds the work. Once a week, in an idle session, LCW asks Claude to look for other merged branches and worktrees. They go only when you press **Clean Up**, or agree to it after **Discuss it**.

## The Whip

Only if you start [the Whip](the-whip.md): it reads your other sessions' transcripts, messages them, and can send a notification to your phone. It removes Claude Code memory notes that are only rules about how sessions should work, after copying each to `~/.lcw/backup/`. It keeps a list of private values to watch for, which starts with your computer's name and, unless it is a `noreply` address, your global git email. The list stays on your computer. It clears disk space only when you say yes. The **Start the Whip** button on LCW's offer of a Whip opens a Terminal window or an iTerm tab through `osascript`, and macOS may ask your permission for that.

## What leaves your computer

LCW has no server of its own and collects nothing. It talks to:

- **GitHub**, through `git` and `gh`: what a run pushes, questions about your repositories (whether one is public, which pull requests are merged) and a check for a newer LCW.
- **Claude**, on your account: your sessions, their agents, and now and then a separate reader that is given your own words and the list of work, and says what makes no sense. It counts against your usage.
- **A command you set yourself** to read your [spend or quota](billing.md), which LCW runs again and again.

LCW looks for a newer version as a session starts. When there is one, an idle session has a cheaper model sum up the changes, on your usage, and LCW shows a box. LCW replaces its own code only when you press **Update now** there.

While a run goes, LCW can hold off sleep (`caffeinate` on macOS, `systemd-inhibit` on Linux) if you choose **Keep awake**. The hold ends when the run pauses or finishes.

## Taking it off

1. Say **"uninstall LCW"** to Claude.
2. Run `/plugin uninstall lcw@lcw`.

Do them in that order: removing the plugin first leaves the settings changed.

Step 1 puts back your status line, agent limits, `attribution`, the added directory and `tui`, and deletes the status line's files. A limit, `attribution` or `tui` you have changed since is left as you have it. It also stops LCW setting anything up by itself until you say "set up LCW".

It does not delete `~/.lcw` (your records and the settings copies), worktrees and branches in your projects, or anything on GitHub. Delete those yourself.
