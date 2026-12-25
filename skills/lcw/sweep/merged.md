# A sweep merged as it goes

Each wave is its own pull request to the default branch, and you merge it when it meets the criteria the person gave in the charter. That is their word for merging and it goes no further: a wave that misses a criterion is held back.

Waves are cut from `lcw/<name>`, which follows the default branch, and land in any order.

## In the charter, before they approve it

Write their criteria in their own words, and settle with them:

- **Which checks count.** Record each by name: `lcw set sweep.checks="Core tests; make check"`, or `GitHub` for all of a pull request's checks, or `none` only where their criteria name none. `lcw merge` stops until each has passed. Recommend names to them: `GitHub` is met by a pull request that has no checks at all, a name only by that check's own pass. If they say all checks and pull requests here get none, record those they name for this machine, or `none`, and tell them. Checks that only fail within seconds have failed: ask which count instead, and leave `GitHub` until they answer.
- **Drafts.** The sweep's pull requests stay drafts until it merges them, so where the repository skips its checks on drafts, a check named there is never met, and where it starts none on a draft, `GitHub` is met with none run: name them.
- **Batches.** Where the criteria wait for the default branch's checks after a merge, recommend merging every ready wave as a batch (below): a batch of five saves four full CI runs, and each wave's own final checks are light.
- **GitHub's checks as a wave's whole-suite run.** Where they really run and the criteria name them, offer this, and recommend it in a public repository, where they are free. This machine then runs only the quick checks (lint, types), the tests of what changed and any suite GitHub leaves out. A batch still has its one run here, since nothing else tests its waves together.
- **A check of this machine that already fails** on the default branch, before any fix: does the sweep fix it in a wave, merge anyway and say so, or wait for them?
- **A shared service** that a check needs rebuilt from the code under test, such as a dev stack: may the baseline rebuild it from a throwaway copy, as Review does? Otherwise that check is first tried in Review.

Offer batches and GitHub's checks also where the charter is carried over from an earlier sweep, which may never have been offered them.

**The baseline.** As soon as the criteria name checks of this machine and the shared service is settled, launch a requirements-reviewer (Sonnet, medium) to run them once on the default branch: a sweep once learned that its default branch was failing only when its first wave could not merge. Its brief gives the commit, the checks and their commands, whether it may rebuild the shared service, and what to report: for each check whether it passed and how long it took, and for each failing test whether the fault looks like the code's or this machine's.

Write the report under "Baseline" in charter.md. The playback does not wait for it; the sorting in Hunt does. A check it found failing goes as the charter says: to Fix, with its recipe from the report, so that it lands in the first wave; or `lcw ask` now, and only the merges wait for the answer.

## Final checks

- Give the reviewer the baseline too: a test that failed there was already broken.
- Take the default branch in only for a conflict. A pass still stands when other waves merge, since the pull request's head does not change, and taking them in only starts GitHub's checks again.
- Several waves checked together are merged onto the remote's default branch, fetched first: the main checkout's copy is behind after `lcw merge`.
- Where the charter names a check run on this machine, record its pass: `lcw wave step merging --wave <n> --passed "<names>"`. `lcw merge` counts a pass only while no file has changed since, a document included. So start these once the closures and pages are committed, and run them again after any later commit, recording both steps again.

**Where the charter counts the pull request's checks as the wave's whole-suite run**, the reviewer here runs only what it left for this machine. Push and open the pull request with the wave at merging, `lcw ledger --wave <n> "pull request #<number> open, waiting for its checks"`, and hold `lcw wave shipped`, which closes the wave to fixes. Wait with one background command that polls `gh pr checks <number> --json name,bucket,link` once a minute until each has ended, for about as long as they usually take, on the head you pushed (`gh pr view <number> --json headRefOid`). None yet, skipped or cancelled is no pass. A failure of the wave's own is its final checks failing, and the reviewed fix is pushed to the same pull request; one that fails on the default branch too goes as the charter says. Once they pass, or your wait ends, `lcw wave shipped`.

## The pull request

Write the text from charter.md, the wave's fixes in findings.md and its ledger. Push the wave's own branch, never `lcw/<name>`. Where another wave was merged into this one by hand, push nothing of it, its pictures included, until that wave's review has passed and its later fixes are merged in too.

```
git -C <the wave's worktree> push -u origin lcw/<name>-wave-<n>
gh pr create --draft --head lcw/<name>-wave-<n> --base <default branch> --title "<title>" --body-file <file>
lcw wave shipped --wave <n> --pr <number>
```

Before the second, `git rev-parse lcw/<name>-wave-<n>` equals `git rev-parse origin/lcw/<name>-wave-<n>`. If the push or the pull request needs what only the person can give, such as write access, the wave holds at merging: `lcw ask --wave <n> "<question>"`. Once they answer, go on from the push.

## Merging

After each wave ships, go through every shipped wave not yet merged, from the first. First see that every change to a `PRODUCT.md` in it is one they approved (`when/product.md`); one that is not is not merged, whatever the other criteria say. For each that meets the criteria, `lcw merge <n>`; the others stay open for the next pass.

**Let `lcw merge` wait for GitHub's checks.** Where the criteria name them, run `lcw merge <n> --wait <minutes>` in the background (`run_in_background`) and carry on with the other waves: it merges once they have passed, and you are told when it ends. Choose the minutes from how long the checks usually take, ten or more where the pull request may have none. Its start and end are in the ledger. After a compaction, one still listed as a background task needs no second. After a restart run it again, and after a pause too, which ends it with nothing merged.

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

**A conflict after the wave has shipped.** A worker (Sonnet, medium) takes the wave's worktree, or a throwaway one on its branch, merges the freshly fetched default branch, settles it from what each side is for, runs the tests of what it touched and commits, pushing nothing. `lcw ledger --wave <n> "conflict settled at <commit>, not pushed: read by <reviewer id>, worker <id>"`: a requirements-reviewer (Sonnet, medium) reads the merge, and again after any correction. Its brief says to read it with `git show --remerge-diff <merge>`. Then the worker pushes and removes a throwaway worktree, which would block the branch's clean-up. Record this machine's checks again, and `lcw merge <n>`.

## The sweep's last pass

It is a pass like the others, with no next one: a wave that still falls short, or fails a second time, stays open for the person, and the report says why. For one in a merge queue, where the criteria name GitHub's checks, wait as long as makes sense with the Monitor tool, loaded first with ToolSearch (`select:Monitor`), since a long sleep is refused: an until-loop on `gh pr view <number> -R <repo> --json state`, once a minute, in waits of up to 10 minutes, until it is merged or out of the queue. Then `lcw merge <n>` records it. Then `lcw finish`. The clean-up ends with the tidy of the main checkout under "After a merge" in `stages/ship.md`, which also drops the merged branches GitHub has deleted.
