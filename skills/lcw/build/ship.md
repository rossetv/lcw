# Ship, in a Build

What a Build adds to `stages/ship.md`. A Build ends in one pull request, and it is finished: Review has fixed every fault the run knows of, so nothing of the product is built here.

## The pull request

1. `lcw set health="Opening the draft pull request."`, or `"Leaving the branch for your review."` with no GitHub remote.
2. Wait until the ledger says "docs: checked" or "docs: none needed": the pages' worker commits in the same worktree, and its commit goes out with this push.
3. Where the product runs for the person, tell them how many of the main things they asked for were used for real, of how many, and which were not tried live. One that never was is used now, as your own check in `stages/review.md` says.
4. Write the text from brainstorm.md, spec.md and the ledger. Check also names, a line each, what faults.md marks "there before the change". Under Scope goes what the review found, from faults.md and the ledger: `The review found <n> faults in this change, all fixed.` Only where the person decided to leave one is it `all fixed but <n>, left by choice`, with each named in Check. Where neither would be true, the work is not ready: `lcw stage Review`.
5. Push the branch, for the first time, and open the draft. `decisionsToCheck` counts the lines in Check that are choices made during the run.

```
git -C <worktree> push -u origin lcw/<name>
gh pr create --draft --head lcw/<name> --base <default branch> --title "<title>" --body-file <file>
lcw set pr=<url> closing.decisionsToCheck=<n> closing.parked=<n>
lcw set health="GitHub is testing the pull request. You hear from me when it is ready."
```

**It is ready when GitHub's checks are green**, and only then do you tell the person so, once: the link, the lines of Check in a sentence or two, anything you would add beyond what was agreed, and any page in another repository that waits until this is live. With no checks to wait for, that is now.

## Before the run is finished

- **GitHub's checks**: each job that runs tests has passed on the head you pushed. Wait with one background command that polls `gh pr checks <n> --json name,bucket,link` once a minute, since every session shares the account's calls; `--watch` fails on any red job. Give it about as long as they usually take. None yet, skipped or cancelled is no pass: with no answer in that time find out why. Where GitHub cannot give one at all, the run in Review answers for each suite that ran here, and for one that only GitHub can run you ask the person.
- **One whose cause is in a test**, the run's own or an older one, is put right in Ship, where the fix touches test files alone: a worker corrects it and sees its suite pass here, in the browser that failed where this machine can run it, and a fresh requirements-reviewer (Sonnet, medium) that did not write it gets the commit, the failing log, the cause and the requirement. It is pushed once that reviewer says that the cause is the true one, that what the test expected is what the approved change replaced, that it now waits for what it checks, or that the fault was in the test alone, and that it still guards the rest.
- **Any other**, like any work after Ship began that changes the product, goes back first, into the same pull request: `lcw stage Review`, `lcw req <id> todo`, the work built and read there, the whole suites, a new verdict, `lcw stage Ship`, and only then the next push. What the person asks for anew before the merge goes the same way.
- **What only the live system can prove** is proved here by a reviewer, once it is live. If it fails, take it back, `lcw req <id> failing --by <that reviewer's agent id>`, and `lcw stage Review`.

Then merge and look at it live, where their Go covers that (below), and `lcw finish --pr <url>`, refused while a task is open or a requirement has not passed. With no way to push, `lcw finish --branch lcw/<name>`.

## Merging, where their Go covers it

The playback offers a Go that covers merging (`build/brainstorm.md`), and brainstorm.md and the ledger say whether they gave it. Without it the person merges. It holds for this pull request, and for one that mends what shows only once it is live (below).

1. Once each job that runs tests has passed, and every change to a `PRODUCT.md` in it is one they approved, `gh pr ready <n>`. That can start jobs that skip drafts: give them a minute to show, and look twice. Merge it as `stages/ship.md` says under "After a merge" when every check on its head has ended and none is red, cancelled or missing, whoever caused it and whether or not GitHub requires it. One that stays red, on the default branch too, leaves the pull request open, and you tell the person why.
2. **Where GitHub refuses it for a missing approval and nothing else**, add `--admin`, which goes past everything, so look first. `gh pr view <n> --json reviewDecision,statusCheckRollup` says `REVIEW_REQUIRED` and every check passed; and everything else the branch asks for is met, each required check among those passed (`gh api repos/<owner>/<name>/rules/branches/<branch>`, and `.../branches/<branch>/protection` for older rules). Where anything else is missing, or somebody asked for changes, it stays open, and you tell the person why.
3. On a conflict with the default branch a worker merges that branch in, a fresh reviewer reads it with `git show --remerge-diff <merge>`, the whole suites run on it here, and it is pushed and waits for its checks again.

Tell them what was merged, and whether an approval was gone past.

## Once it is live

After the merge, and the deploy where there is one, the live product is used and its logs are read (`stages/ship.md`, "Once the change is live").

**A second pull request is for what shows only there**: something nobody in the run could have known before. A fault that was known and left is no such thing. Tell the person what broke and for whom. Then it goes through `lcw stage Review` like any work after Ship began, on a branch of its own from the default one, `git -C <worktree> switch -c lcw/<name>-live origin/<default branch>`: its cause put right and read, the whole suites, a draft of its own, and the merge where their Go covers it. After `lcw finish` it is a small change.

A run whose pull request was opened under older instructions, with a left.md still to fix, fixes all of that in one last pull request the same way.

## Clean up

As `stages/ship.md` says, for `lcw/<name>` and any `lcw/<name>-live`. First, `git -C <worktree> ls-files --others --ignored --exclude-standard --directory` prints nothing: `git worktree remove` deletes ignored files, such as a `.env`, without asking. If this session itself entered the worktree, leave it with ExitWorktree, action "keep".
