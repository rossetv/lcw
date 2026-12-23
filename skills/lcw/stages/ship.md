# Ship

The draft pull request is what the human comes back to, so you write its text yourself.

`lcw set health="opening the draft pull request"`, or `health="leaving the branch for your review"` when there is no GitHub remote. The review has run the tests. Check with `git -C <worktree> status` that everything is committed and the worktree is clean; if it is not, launch a worker to sort it out.

## The text

Load the `lcw:pull-request` skill with the Skill tool and write the pull request as it says, from the brainstorm, the spec and the ledger: What, Why, How and Scope, in that order, each short, What and How each with its picture, then Check, only when a decision is risky or one they might regret, as the skill says. The worker drawing the pictures was launched as the review ended (stages/review.md). Unless the ledger says they are ready, wait for its report; launch one now only if the ledger names none, or the one it names is gone.

Save it in a temporary file for `--body-file`, and record the counts for the status bar:

```
lcw set closing.decisionsToCheck=<n> closing.parked=<n>
```

`decisionsToCheck` counts the lines in Check that are choices made during the run, not every decision in the ledger.

When left.md in the run folder holds anything still to fix, add one line under Scope: `<n> rare cases the review found are fixed in a follow-up.` Name one in Check only where the human might not want to merge before it is fixed.

## With a GitHub remote

```
git -C <worktree> push -u origin lcw/<name>
gh pr create --draft --head lcw/<name> --base <default branch> --title "<title>" --body-file <file>
lcw finish --pr <url>
```

Where left.md holds anything still to fix, `lcw finish` waits: `lcw set pr=<url>` in its place, and do The follow-up, below, first.

Where the draft was opened during Review (stages/review.md), do not create another: push if the branch has moved, write the final title and text over the early ones with `gh pr edit <n> --title "<title>" --body-file <file>`, then `lcw finish --pr <url>`, or, where left.md holds anything still to fix, The follow-up first.

Push from the worktree, as above: a pre-push hook of the repository's checks the files of the folder git runs in, and the main checkout holds another branch's.

Write the title in the run's commit convention too: a repository that squashes its pull requests makes the title the commit message.

The run is finished when the draft pull request holds its final text, the follow-up is done and `lcw finish` has run, not when an early draft first opens. Tell the human in the conversation: the link, and the lines of Check in a sentence or two.

## The follow-up

The review fixed what matters now and left the rest in left.md: rare cases, small tests, polish. They are fixed here, together, once the human has their pull request, so that none of them held it up.

1. Tell the human the pull request is ready to review and merge now, and that the rare cases follow in a second one. `lcw set health="Your pull request is ready. The rare cases the review found are being fixed in a second one."`
2. Go through left.md once. Drop what the work has since settled, what two reviewers both wrote down and what was moved up and fixed. Leave alone a case whose fix is riskier than the problem, `lcw ledger "left alone: <the case>, because <why>"`: the human hears of each, and decides. With nothing left to fix, go straight to step 6.
3. In the run's worktree, `git -C <worktree> switch -c lcw/<name>-follow-up`, then one task for each area, `lcw task add L1 "<area: its cases>" --model sonnet --effort medium`, areas that touch different files side by side, one worker each, which takes its cases in turn, a commit for each case and nothing else in it, so that one can be taken out alone. The run stays in Ship. `lcw checkpoint "Ship: the follow-up, stages/ship.md; the first pull request is open; <its tasks, its agents' ids and what is left>"`.
4. One fresh code reviewer (milestone-reviewer; Sonnet, high) reads the commits, given their ids, each with its case: does it do its job, and what did it break? One for each area where there are many. Cases whose fix changes how an amount is worked out, what is saved, what is deleted that the person cannot simply get again, or who may see or do what go to one of their own, on Opus. A case that changes what a person sees goes to a reviewer (Sonnet, high) who uses the product in the states it touches, since reading the code misses most of what goes wrong there.
5. **A fix that broke something is taken out, not fixed again** (once every worker has reported, one runs `git revert <its commit>`), and its case is left alone, as in step 2. That is what keeps this from becoming a second review: there is no further round and no second list.
6. Push the branch and open a second draft pull request, based on `lcw/<name>`, or on the default branch where the first is merged already (after a squash or rebase merge, a worker first moves the follow-up's own commits onto it, `git fetch origin`, then `git rebase --onto origin/<default branch> <the first pull request's head>`). Its text is a sentence and a line for each case, with no pictures; where it is based on `lcw/<name>`, it opens with "Merge #<the first> first, with a merge commit, then point this one at <default branch>. After a squash, ask Claude to move this one over.", since merged before that it lands on the first one's branch alone. Put the count in the first pull request's text right, with `gh pr edit`. The suites run once: GitHub's where they run on this pull request, else one reviewer (Sonnet, medium) as stages/review.md says; a test a case broke takes that case out. Then `lcw finish --pr <the first pull request's url>`, and tell the human the second link and each case left alone, with your pick. With no case fixed there is no second pull request: `git -C <worktree> switch lcw/<name>`, delete the follow-up's branch, and take its line out of the first one's text.

With no remote, the follow-up stays on its branch, named to the human beside the first.

## With no remote, or no way to push

Leave the branch, do The follow-up, above, where left.md calls for it, then `lcw finish --branch lcw/<name>`, and tell the human the branch and that you could not open a pull request and why. Put the pull request text in the conversation so they have it, and show its pictures as the `lcw:visuals` skill says, since there is no pull request to hold them.

## Afterwards: clean up

Once the pull request is open, this machine holds nothing it needs: the branch is on GitHub. Clean up what the run left behind, and keep the run folder under ~/.lcw, since later runs read it.

In a sweep this part runs once, when the sweep ends, never after a wave. The session stayed in the main checkout, so step 1 is not needed, and steps 2 and 3 run for each wave's worktree still there (the `lcw status` you kept before `lcw finish` names them, since the lcw commands on the run fail once it is finished). A wave's worktree is the sweep's own, where only its agents wrote, so step 2 leaves out its check for ignored files there: an environment or a cache made in it can be made again. Step 2 compares its HEAD with the remote branch it was pushed to: `lcw/<name>` only in one at the end, and in stacked or merged as it goes, where `lcw/<name>` is never pushed, the branch of the pushed wave that landed last, `lcw/<name>-wave-<n>`, and its remote, since an empty wave has no remote branch. Where no wave was pushed, since none had commits (in every pull request choice), `git -C <worktree> rev-list --count <default branch>..HEAD` must print 0 instead. Step 3 removes every local wave branch too, and where waves were merged it ends with `git fetch --prune origin`: GitHub has deleted their branches, and this drops the local record of each, which step 2 needed until now.

1. If this session is working in the worktree (a run carried on from a version of LCW that entered it), leave it: call ExitWorktree with action "keep".
2. Check that nothing would be lost. `git -C <worktree> status --porcelain --untracked-files=all` must print nothing, `git -C <worktree> ls-files --others --ignored --exclude-standard --directory` must print nothing (`git worktree remove` deletes ignored files, such as a `.env`, without asking), and `git -C <worktree> rev-parse HEAD` must equal `git rev-parse origin/lcw/<name>` (after a follow-up, `origin/lcw/<name>-follow-up`; and `git rev-parse lcw/<name>` must equal `git rev-parse origin/lcw/<name>`, unless the first pull request has merged). If any check fails, remove nothing, and tell the human what is left in the worktree.
3. Remove the worktree with `git worktree remove <worktree>`, then the local branch with `git branch -D lcw/<name>` (after a follow-up, `lcw/<name>-follow-up` too; in a sweep, and each `lcw/<name>-wave-<n>`). The `-D` is needed because the branch is not in the local default branch yet; the pushed copy is the one that counts.
4. Delete the temporary files the run made outside the repository, such as its scratchpad files and the pull request's body file.

Tell the human it is cleaned up, and that `gh pr checkout <number>` brings the branch back if they want to look at it locally.

With no remote, the branch is the only copy of the change. Check only that the worktree has nothing uncommitted, then remove the worktree and the temporary files, and keep the branch.

If the human then has you merge the pull request, first point an open follow-up at the default branch (`gh pr edit <second> --base <default branch>`), then delete its branch on GitHub as well (`gh pr merge --delete-branch`), then run `git fetch --prune` and bring the main checkout up to date: when it is on the default branch and `git status --porcelain --untracked-files=no` prints nothing, `git pull --ff-only`. If it is on another branch, has uncommitted changes or cannot fast-forward, leave it as it is and tell the human why. Where you also deploy it, have an agent use the change once on the live product, as the person would, and each outside service it touches: a health check or a login misses what they would see. A merge the human makes on GitHub needs nothing here: `lcw worktree` brings the main checkout up to date when the next run starts.

What the human asks for next is a new request: a large one is a new run, and a small one is made only on their go-ahead, as SKILL.md says.

## In a sweep

A wave in Ship holds: its review has passed and its closures are checked (in a light wave, by that review), and it waits only on its final checks, its merge or the person's answer. While it holds or waits, the other open waves carry on with everything that does not depend on it; health stays a sentence or two on the whole sweep (SKILL.md). While several waves are open, or a hunt round runs beside the wave, name the wave in every wave command and in every ledger line and ask about it: `--wave <n>`. A wave does none of "Afterwards: clean up" and records no closing counts: `lcw wave shipped` keeps the sweep's totals, and every branch stays until the sweep ends.

**Final checks.** A wave's can run whenever it is ready, whatever an earlier wave is doing. Where several waves are ready together, one run on the last of them covers them all, if it holds the others: record each earlier wave it covered with `lcw wave step "final checks" --wave <n> --at <the commit the run was on>`, so the record names the commit the checks really ran on. LCW takes any commit that holds part of the wave's own work, and names at once, and again at merging, the files the run did not cover: read them before you go on.

1. Best start once every worker of this wave has reported and its head is settled. LCW names a task still running and goes ahead, and what its agent commits later is not included; close the task afterwards with `lcw task <id> done|dropped --wave <n>`.
2. Take in the wave before again, `lcw wave take --wave <n>` (when it refuses, naming `lcw wave take --wave <m>`, run that first, best once wave m's workers have reported), resolving a conflict as stages/review.md says, its resolution checked by a reviewer as it says there before step 3 (after a compaction, the ledger line `lcw wave take` wrote for the conflict says it waits for one); a wrong one goes back to a worker, and the reviewer checks again. The take-in is advice, so that the checks see the earlier wave's later fixes and conflicts come early: LCW goes ahead without it and says so, though where the earlier wave has landed commits this one lacks, git cannot fast-forward and it is needed. Check with `git -C <its worktree> status` that everything is committed; if it is not, launch a worker to sort it out.
3. `lcw wave step "final checks" --wave <n>`. It records the head the checks run on and prints it. It works while the wave is still in Review too, for checks launched alongside a round you expect to be the last (stages/review.md): `lcw wave step merging` then takes the wave into Ship itself, by the rules of `lcw stage Ship`.
4. Whole suites running side by side slow each other and the whole machine, so prefer to start this when no other wave's final checks are running, and I would hold it while `lcw` says this session is over its share, or gives its general busy note, since tests that fight for cores all get slower and time out; weigh that against the wait. Launch one reviewer agent (Sonnet, medium) with that commit, briefed as the reviewer who runs the suites in stages/review.md: the test suites and the repository's own checks, the checks tied to a shared service included, in a throwaway worktree at that commit, against charter.md's baseline. Where the charter counts the pull requests' checks, or a batch's one run, as the whole-suite run, it runs only what the charter left for this machine. Where the wave opens a pull request that will have pictures (`lcw:pull-request`, In a sweep), launch their worker in the same go, or once the round is in where one is still out, unless the wave's ledger names one already: `lcw ledger --wave <n> "pictures: being drawn by <its agent id>"`, and `"pictures: ready"` once you have looked at them and they pass. If a later fix changes what a picture shows, tell that worker once the fix has passed, and write the "being drawn" line again.
5. When they pass, `lcw wave step merging --wave <n>`. After later commits it goes ahead and names the files changed since the checks: run them again from step 2 when code changed; a merge or a comment is no reason. The record keeps the commit the checks really ran on. Where the suites in fact ran on a later head and passed there, `lcw wave step "final checks" --wave <n>` records that head, with a ledger line that says why.

**When they fail**, the wave goes back: `lcw ledger --wave <n> "final checks failed: <what>"`, then `lcw stage Review --wave <n>` and fix tasks as stages/review.md says under Judging, once a reviewer has found the cause where it is not plain. It is fixed and reviewed again, and when that review passes, the closures reviewer checks its closures again, after a worker corrects any the fixes made wrong.

Sending a wave back takes no later wave's checks away.

**Merged as it goes: the waves are independent.** Each is its own pull request to the default branch and lands on its own, in no fixed order. `lcw/<name>` follows the default branch, `lcw wave start` cuts each wave from it, and nothing is taken in from another wave. Where the rest of this file says "the wave before" or "every earlier wave", that is for stacked and one at the end. `lcw wave take` brings in the default branch, only when GitHub says a pull request no longer merges cleanly; never to re-run checks that passed.

**Merges.** Land what is ready: a wave need not wait for an earlier one. Where it was built on an earlier wave that has not landed, that wave's commits so far land with it; `lcw wave step merging` names that wave, how many commits and whether it has passed its review, as `lcw wave shipped` does later: weigh them before the push, above all when it has not passed, since pushing publishes them. The earlier wave's review range in `lcw status` still shows all its own work, and it lands the rest later (with nothing left, close it, once its fixes' verdicts are recorded and it is in Ship, with `lcw wave step merging --wave <n>` and then `lcw wave shipped --wave <n>`, with no push or pull request: LCW records that its work landed with the later wave). With the wave at merging, `lcw set health="Opening the pull request for <what the wave fixes, in the person's words>"`, or `health="Landing <what the wave fixes>"` where the choice is one at the end or the wave opens none, and ship it in the way charter.md picks for its pull requests (`lcw status` prints the choice):

**A wave with no commits** of its own (every fix dropped or parked, and nothing to close) has no final checks and nothing to push, whatever the choice. With merged as it goes, `lcw wave step merging --wave <n>`, then `lcw wave shipped --wave <n>`, and no take-in before them: bringing the default branch in would give the wave commits, and it could no longer ship empty. With stacked and one at the end, once the wave before has had its final checks, `lcw wave take --wave <n>` (the wave before, after it has taken in its own; run the take-in it names if it refuses), then `lcw wave step merging --wave <n>` and `lcw wave shipped --wave <n>`. Either way there is no push and no pull request. With stacked and one at the end, once every earlier wave has shipped, and only then, `git rev-list --count lcw/<name>..lcw/<name>-wave-<n>` printing 0 shows a wave has no commits; before that it counts the earlier waves' commits too.

**Stacked, or merged as it goes.** The wave pushes its own branch, never `lcw/<name>`, which these two never push, and opens its pull request. Write the text as above, from charter.md, the wave's fixes in findings.md and the ledger. Where it carries work of an earlier wave that has not passed its review (Merges, above), merging it puts unreviewed work on the default branch, so its first line tells the person, in their words: which work goes along, that it is not reviewed yet, and that waiting for that work's own pull request avoids it. Once that wave's review passes, update the line (`gh pr edit`). Then:

```
git -C <the wave's worktree> push -u origin lcw/<name>-wave-<n>
gh pr create --draft --head lcw/<name>-wave-<n> --base <base> --title "<title>" --body-file <file>
lcw wave shipped --wave <n> --pr <number>
```

Between the push and the pull request, check (here and anywhere else this file compares a wave with its remote branch, in a sweep) that `git rev-parse lcw/<name>-wave-<n>` equals `git rev-parse origin/lcw/<name>-wave-<n>`. Stacked: the base is the branch of the last landed wave that has a pull request, where that one is still unmerged (`gh pr view <number> --json state`), else the default branch. Merged as it goes: the base is always the default branch. GitHub's checks then run on each pull request at once, and a pass still stands once the waves before it merge, since its head does not change; never merge the default branch into a wave whose checks passed just to bring it up to date, which only starts them again.

If the push or the pull request needs something only the human can give (the token has no write access, say), the wave holds at merging and waits: `lcw ask --wave <n> "<question>"` as SKILL.md says. The other waves carry on, landing included, except that a wave which carries commits of the held one is not pushed until the human answers: the push would publish them. Once the human answers, push and open the waiting pull requests, each against the base above, and run `lcw wave shipped --wave <n> --pr <number>` for each.

**Merged as it goes**, then: go through the shipped waves not yet merged, passing over a wave with no commits (`lcw status` shows it empty). A wave that falls short stays open until a pass finds it meets the charter's criteria; the others go on without it. Each pass looks at every one of them again, from the first; only a second "gh could not merge" and "merged into another branch" below leave a wave open for good. A wave whose pull request waits on the human's answer falls short.

Where the criteria name GitHub's checks, never watch them yourself, with looks or a loop: each look is a turn of yours, which reads the whole session again. Let `lcw merge` wait instead. For each wave of the pass that meets every other criterion, run `lcw merge <wave> --wait <minutes>` in the background (the Bash tool's `run_in_background`) and carry on with the other waves' work: it waits that long for the pull request's checks and merges only once they have passed. Choose the minutes from how long the checks usually take; LCW sets no upper limit. You are told when it ends; act on what it says, as below, and the pass goes on from there. It ends at the first failed check, and what it says when the checks did not pass, were all skipped, never showed, could not be read or were still running when the wait ended is a wave that falls short. Its start and its end are in the ledger ("waiting up to ... for the checks of", then the merge, or "ended with no merge" and why): after a compaction, a wave whose wait began and has not ended needs no second one only if its background task is still listed; after a restart the wait is gone, so run it again, and one whose wait ended with no merge is looked at again as above. Anything else the criteria have you wait for at GitHub, such as the default branch's run after a merge, is one background command too, `gh run watch <id> -R <repo> --exit-status`, never a loop of looks.

Where the charter picked the batch rule, the pass takes every wave that meets the criteria as one batch: first one run of the whole suites (briefed as the reviewer who runs them in stages/review.md) in a throwaway worktree of the default branch with each of the batch's waves merged into it, then `lcw merge` each, back to back, then one background `gh run watch` on the default branch's run for the last merge. A failure there stops merging until a wave fixes it.

A pull request merged by hand, or before its wave shipped, has landed: `lcw merge <wave>` (with `--pr <number>` when LCW holds none) records it from GitHub, once GitHub shows it merged at the wave's tip. It needs no `--bypass`; the ledger notes it if the wave's final checks had not passed on that head.

A wave that misses any criterion falls short. One that meets them all: `lcw merge <wave>`, with `--wait <minutes>` in the background where the criteria name checks, and act on what it says.

- **Merged.** `lcw set health="The settings fixes are merged (PR #<number>), by your charter's rule. <what goes live next>"`, in the person's words for the work and with no wave number. Go on to the next wave. Only a pull request still based on this wave's branch (one opened before its base was the default branch) was moved onto the default branch, which starts none of its checks: where the criteria name checks, close and reopen that one (`gh pr close <number>`, `gh pr reopen <number>`) so they run.
- **Based on another branch** (`lcw merge` of the wave before could not move it onto the default branch and kept that wave's branch; it prints a `gh pr edit` command): run that command, close and reopen the pull request where the criteria name checks, and look at the wave again from its checks, not straight at the merge; if `lcw merge` says so again, the wave stays open.
- **Closed on GitHub, not merged** (as when the branch it was based on was deleted by hand): open it again against the default branch with the same text, then `lcw wave pr <n> <new number>`, which replaces a pull request GitHub shows closed unmerged, and look at the wave again.
- **Not merged yet** (a merge queue, or GitHub waiting on checks): it is still waiting. The next pass and the end look at it again; `lcw merge <wave>` records it once GitHub shows it merged.
- **gh could not merge** (a conflict, a required review, required checks still running): `lcw ledger "wave <n>: gh could not merge: <gh's words>"`. The next pass, or the end, tries it once more; if that fails too (the ledger shows whether it failed so in an earlier pass), it stays open and the end report gives gh's words.
- **gh could not read #N**: the next pass tries it again, and the end counts it as gh could not merge.
- **Merged into another branch** than the default one: its changes have not landed and it needs the human. It stays open, and the end report says why.

Apart from these, and a Build's wait for the test jobs plan.md names (stages/review.md), LCW does not read or act on CI.

After a deploy, have an agent use the change once on the live product, as the person would, and each outside service the deploy touches: a health check or a login misses what they would see. Note what it found (`lcw ledger "live: <what was used, what it did>"`).

**One at the end**, or no GitHub remote: no push and no pull request, and no wave branch is pushed until the sweep ends; `lcw wave shipped --wave <n>`. With no remote, note it in the ledger; the end of the sweep tells the human.

Then, if the charter's earlier end is reached (a number of waves, a share of the week from `lcw usage`, a number of fixes counted as `fixed` in `lcw status`, where a partly fixed one does not count), go to stages/hunt.md and do "Ending the sweep"; it ends with "Afterwards: clean up" above. Otherwise the next wave may already be under way: carry each open wave on from its stage. If a wave is queued and not started, start it as stages/plan.md says once `lcw wave start` allows it; if none is queued, look at the last round of Hunt. If it sorted fixes, a new round starts as stages/hunt.md says, unless one is already under way. If it sorted nothing to fix, no new round is needed: the sweep ends once every open wave has shipped (stages/hunt.md, "Ending the sweep"), after the one follow-up round where that round was an early one. A `lcw stage Hunt` that starts no round says so; it never means a new round began. Checkpoint with a next step that names every open wave, and do as it says (SKILL.md, Compaction).
