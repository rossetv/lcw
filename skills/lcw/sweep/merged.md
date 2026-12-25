# A sweep merged as it goes

Read it when the charter chooses this way, and again after a compaction. Each wave is its own pull request to the default branch, and you merge it when it meets the criteria the person gave in the charter. That is their word for merging and it goes no further: a wave that misses a criterion is held back until it meets it.

Waves are cut from `lcw/<name>`, which follows the default branch, and land in any order.

## Final checks

- Take the default branch in only for a conflict. A pass still stands when other waves merge, since the pull request's head does not change, and taking them in only starts GitHub's checks again.
- Several waves checked together are merged onto the remote's default branch, fetched first: the main checkout's copy is behind after `lcw merge`.
- Where the charter names a check run on this machine, record its pass: `lcw wave step merging --wave <n> --passed "<names>"`. `lcw merge` counts a pass only while no file has changed since, a document included. So start these once the closures and pages are committed, and run them again after any later commit, recording both steps again.

**Where the charter counts the pull request's checks as the wave's whole-suite run**, the reviewer here runs only what it left for this machine. Push and open the pull request with the wave at merging, `lcw ledger --wave <n> "pull request #<number> open, waiting for its checks"`, and hold `lcw wave shipped`, which closes the wave to fixes. Wait with one background command that polls `gh pr checks <number> --json name,bucket,link` once a minute until each has ended, for about as long as they usually take, on the head you pushed (`gh pr view <number> --json headRefOid`). None yet, skipped or cancelled is no pass. A failure of the wave's own is its final checks failing, and the reviewed fix is pushed to the same pull request; one that fails on the default branch too goes as the charter says. Once they pass, or your wait ends, `lcw wave shipped`.

## Merging

The base is the default branch. After each wave ships, go through every shipped wave not yet merged, from the first. For each that meets the criteria, `lcw merge <n>`; the others stay open for the next pass.

**Let `lcw merge` wait for GitHub's checks.** Where the criteria name them, run `lcw merge <n> --wait <minutes>` in the background (`run_in_background`) and carry on with the other waves: it merges once they have passed, and you are told when it ends. Looking yourself, or in a loop, reads your whole session each time. Choose the minutes from how long the checks usually take, ten or more where the pull request may have none. Its start and end are in the ledger. After a compaction, one still listed as a background task needs no second; after a restart, run it again.

**Any other wait at GitHub is one background command too**, such as the default branch's run after a merge: `gh run watch <id> -R <repo> --exit-status --interval 60`, with the id from the commit you wait for (`gh run list -R <repo> --commit <sha>`), or it reads an earlier push's run. Keep the interval: gh asks every three seconds without it, and a few such waits once used up the 5,000 calls an hour that every session on the account shares.

**With the charter's batch rule**, waves that meet the criteria together are merged together: one run of the whole suites on all of them (the final checks' run serves, if it covered them), `lcw merge` for each, back to back, then one wait for the default branch's run on the last. A failure there stops merging until a wave fixes it.

## What `lcw merge` says

It says what is missing and the command for it. Beyond that:

- **Merged:** `lcw set health="The settings fixes are merged (PR #<number>), by your charter's rule. <what goes live next>"`. A pull request it moved onto the default branch starts none of its checks: where the criteria name them, `gh pr close <number>`, then `gh pr reopen <number>`. The same after a `gh pr edit` it asked for.
- **Closed, not merged:** open it again with the same text, then `lcw wave pr <n> <new number>`.
- **Not merged yet** (a merge queue): the next pass runs it again.
- **gh could not merge:** `lcw ledger "wave <n>: gh could not merge: <gh's words>"`. Settle a conflict as below. Anything else, or a pull request gh could not read, gets one more try in the next pass; then it stays open for the person, with gh's words.
- **Merged into another branch:** the work has not landed. It stays open, and the person needs to know.
- **Merged by hand:** `lcw merge <n>` records it (`--pr <number>` where LCW holds none).

**A conflict after the wave has shipped.** A worker (Sonnet, medium) takes the wave's worktree, or a throwaway one on its branch, merges the freshly fetched default branch, settles it from what each side is for, runs the tests of what it touched and commits, pushing nothing. `lcw ledger --wave <n> "conflict settled at <commit>, not pushed: read by <reviewer id>, worker <id>"`: a requirements-reviewer (Sonnet, medium) reads it with `git show --remerge-diff <merge>`, and again after any correction. Then the worker pushes and removes a throwaway worktree, which would block the branch's clean-up. Record this machine's checks again, and `lcw merge <n>`.

## The sweep's last pass

It is a pass like the others, with no next one: a wave that still falls short, or fails a second time, stays open for the person, and the report says why. For one in a merge queue, where the criteria name GitHub's checks, wait as long as makes sense with the Monitor tool, loaded first with ToolSearch (`select:Monitor`), since a long sleep is refused: an until-loop on `gh pr view <number> -R <repo> --json state`, once a minute, in waits of up to 10 minutes, until it is merged or out of the queue. Then `lcw merge <n>` records it. Then `lcw finish`. The clean-up ends with `git fetch --prune origin`, since GitHub has deleted the merged branches.
