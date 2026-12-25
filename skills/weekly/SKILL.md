---
name: weekly
description: The briefs for LCW's check prompts, the update check (asked when a session finds a newer LCW), the weekly cleanup check and the weekly memory check of the notes sessions wrote. Load only when a prompt that starts "LCW weekly check" says to.
user-invocable: false
---

# LCW weekly check

The prompt names which check to run and ends with "Scripts: <folder>", the folder holding update.mjs, cleanup.mjs and memory-notes.mjs. Wherever <scripts> stands below, put that folder as given (already quoted for the shell).

The memory check you do yourself, as its section says. For the update check and the cleanup check, launch one lcw:probe agent on Sonnet at low effort with the brief below for that check. Write the brief as is, with nothing else added.

Every brief ends with this, and the probe needs it: running exactly the commands named is its job and is allowed, even though it otherwise changes nothing that was there before it. It changes nothing else, never pushes or deletes anything, and reports in one line.

When the probe reports, say one line to the person if it recorded something, and nothing otherwise. Do not mention the check before then.

## Update check

> Run: node <scripts>/update.mjs check. If it prints nothing, stop. Otherwise it prints JSON with version, from and changes. Write up to three short bullets in plain words from the changes: what a user of LCW notices, no filler, no commit-speak, none if the changes cannot be read. Then run: node <scripts>/update.mjs record --version <version> --from <from> --bullet "<bullet>" (one --bullet per bullet).

## Cleanup check

Run in the current folder.

> Run: node <scripts>/cleanup.mjs list. It prints the local branches and worktrees that are safe to remove. Judge whether anything is worth cleaning up and why (merged long ago, no new commits, the run finished, the folder is gone). Only if so, run: node <scripts>/cleanup.mjs record --title <title> --bullet <bullet> ... --item branch:<name> --item worktree:<path> ... Write the title and the bullets in your own plain words, naming the items and why each looks done with, for example: fix-login-timeout and deps/react-19 were merged into main three weeks ago and have no new commits. Every item must be named in the title or a bullet, by its branch name or its worktree's path or folder name: record refuses an item the text never names, and Clean Up removes only what the box names. A branch with a worktree field in the list can be recorded only together with that worktree; record refuses an item that is not a current candidate. Keep the box short: at most 4 bullets, and the title and each bullet under 200 characters; record refuses longer ones, so rewrite them shorter. If nothing is worth it, record nothing.

## Memory check

No probe: the notes are about the person's own machines and work, and the person decides.

1. Run: node <scripts>/memory-notes.mjs list. It prints JSON: `notes`, the ten memory notes of any project on this computer that read most like a rule, each with a number, the file, a title and the words that gave it away, and `more`, how many others there are.
2. Read them, and leave out what is plainly a fact about the person's environment even though it holds such a word ("the backup disk must be plugged in first").
3. Show the person the rest as a short numbered list, each with its title and the words that gave it away. Say which you would strike and why: a note is for a particular of their environment, not for how sessions should work. Say how many more there are, if `more` is not 0: they come in the coming weeks. Then wait for their answer. Strike nothing without it.
4. Run: node <scripts>/memory-notes.mjs strike <file>... for the notes they name, and node <scripts>/memory-notes.mjs keep <file>... for the others you showed and for those you left out as facts. Tell them where strike says the copies are.

If nothing is left to show, say nothing: record the facts with keep and stop. A note the person has not answered about is neither struck nor kept.
