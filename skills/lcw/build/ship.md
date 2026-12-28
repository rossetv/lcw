# Ship, in a Build

What a Build adds to `stages/ship.md`.

## The pull request

1. `lcw set health="Opening the draft pull request."`, or `"Leaving the branch for your review."` with no GitHub remote.
2. Wait until the ledger says "docs: checked" or "docs: none needed": the pages' worker commits in the same worktree, and its commit goes out with this push.
3. Where the product runs for the person, tell them how many of the main things they asked for were used for real, of how many, and which were not tried live. One that never was is used now, as your own check in `stages/review.md` says.
4. Write the text from brainstorm.md, spec.md and the ledger. Check also names, a line each, what left.md marks "there before the change". Where left.md holds anything still to fix, add under Scope `<n> rare cases the review found are fixed in a follow-up.`, and name one in Check only where the person might not want to merge before it is fixed.
5. Push the branch, for the first time, and open the draft. `decisionsToCheck` counts the lines in Check that are choices made during the run.

```
git -C <worktree> push -u origin lcw/<name>
gh pr create --draft --head lcw/<name> --base <default branch> --title "<title>" --body-file <file>
lcw set pr=<url> closing.decisionsToCheck=<n> closing.parked=<n>
```

Tell the person the link, the lines of Check in a sentence or two, anything you would add beyond what was agreed, and any page in another repository that waits until this is live.

## Before the run finishes

- **GitHub's checks**: the jobs left to them in Review have passed on the head you pushed. Wait with one background command that polls `gh pr checks <n> --json name,bucket,link` once a minute, since every session shares the account's calls; `--watch` fails on any red job. Give it about as long as they usually take, and build the follow-up (below) meanwhile. None yet, skipped or cancelled is no pass: with no answer in that time run that suite here, or ask the person where this machine cannot.
- **One the run made red** by a test that still expects the old way, or by a fault in a test, is put right in Ship, where the fix touches test files alone: a worker corrects it, and a fresh requirements-reviewer (Sonnet, medium) that did not write it gets the commit, the failing log and the requirement. It is pushed once that reviewer says that what the test expected is what the approved change replaced, and that it still guards the rest.
- **Any other**, like any work after Ship began that changes a requirement, goes back first: `lcw stage Review`, `lcw req <id> todo`, the work built and read there, a new verdict, `lcw stage Ship`, and only then the next push.
- **What only the live system can prove** is proved here by a reviewer, once it is live. If it fails, take it back, `lcw req <id> failing --by <that reviewer's agent id>`, and `lcw stage Review`.

Then merge, where their Go covers it (below), and `lcw finish --pr <url>`, refused while a task is open or a requirement has not passed. With no way to push, `lcw finish --branch lcw/<name>`. Where left.md holds anything still to fix, the follow-up comes before `lcw finish`.

## Merging, where their Go covers it

The playback offers a Go that covers merging (`build/brainstorm.md`), and brainstorm.md and the ledger say whether they gave it. Without it the person merges. It holds for this pull request and the follow-up's, and only here.

1. Once the jobs left to GitHub have passed on the first, and every change to a `PRODUCT.md` in it is one they approved, `gh pr ready <n>`. That can start jobs that skip drafts: give them a minute to show, and look twice. Merge it as `stages/ship.md` says under "After a merge" when every check on its head has ended and none is red, cancelled or missing, whoever caused it and whether or not GitHub requires it. One that stays red, on the default branch too, leaves the pull request open, and you tell the person why. The follow-up does not hold the merge up.
2. **Where GitHub refuses it for a missing approval and nothing else**, add `--admin`, which goes past everything, so look first. `gh pr view <n> --json reviewDecision,statusCheckRollup` says `REVIEW_REQUIRED` and every check passed; and everything else the branch asks for is met, each required check among those passed (`gh api repos/<owner>/<name>/rules/branches/<branch>`, and `.../branches/<branch>/protection` for older rules). Where anything else is missing, or somebody asked for changes, it stays open, and you tell the person why.
3. On a conflict with the default branch a worker merges that branch in, a fresh reviewer reads it with `git show --remerge-diff <merge>`, and it is pushed and waits for its checks again.
4. The follow-up's pull request, then based on the default branch, goes the same way.

Tell them what was merged, and whether an approval was gone past.

## The follow-up

What waits in left.md is fixed now, together. The second pull request holds nothing its reviewer failed. The run merges it only where their Go covers merging, and does not deploy it.

1. Tell the person, in the conversation and on the card: `lcw set health="Your pull request is ready. The rare cases the review found are being fixed in a second one."`
2. Go through left.md once. Drop what is settled, fixed or there twice. What is marked "there before the change" is not fixed here: it stays for the pull request. Leave alone a case whose fix is riskier than the problem: `lcw ledger "left alone: <the case>, because <why>"`.
3. `git -C <worktree> switch -c lcw/<name>-follow-up`, then a task and a worker for each area, side by side where their files differ: `lcw task add L1 "<area: its cases>" --model sonnet --effort medium`. Each case is a commit of its own, so that one can be taken out alone. The run stays in Ship: `lcw checkpoint "Ship: the follow-up, build/ship.md; the first pull request is open; <its tasks, its agents' ids, what is left>"`.
4. A fresh code-reviewer (Sonnet, high) reads the commits, each with its case: does it do its job, and what did it break? Many cases take one for each area. A fix to money, access or saved data goes to one on Opus; a case that changes what a person sees, to a requirements-reviewer (Sonnet, high) who uses the product.
5. **A fix its reviewer fails, or that broke something, is taken out, not fixed again**, which keeps this from becoming a second review: once every worker has reported, one runs `git revert <its commit>`, and the case is left alone as in step 2.
6. Run the tests that touch what the cases changed, as in Review; one a case broke takes that case out. The whole suites run on GitHub here too, or on this machine before the push where its jobs skip a pull request into another branch than the default one. Then push the branch and open a second draft based on `lcw/<name>`: a sentence and a line for each case, no pictures. It opens with "Merge #<the first> first, with a merge commit, then point this one at <default branch>. After a squash, ask Claude to move this one over.", since merged before that it lands on the first one's branch alone. Correct the count in the first one's text. A job a case turned red takes that case out too.
7. With the follow-up's tasks closed and its checks passed, `lcw finish --pr <the first one's url>`, and tell the person the second link and each case left alone, with your pick.

- **No case fixed:** no second pull request. `git -C <worktree> switch lcw/<name>`, delete the follow-up's branch, and take its line out of the first one's text.
- **The first is merged already:** base the second on the default branch. After a squash or rebase merge, a worker first moves the commits over (`git fetch origin`, then `git rebase --onto origin/<default branch> <the first pull request's head>`), and a reviewer reads any conflict it settled before the push.
- **No remote:** the follow-up stays on its branch, named to the person beside the first.
- **You merge the first while the second is open:** before that, `gh pr edit <second> --base <default branch>`, since the merge deletes the branch it is based on. That starts none of its checks: `gh pr close <second>`, then `gh pr reopen <second>`.

## Clean up

As `stages/ship.md` says, for `lcw/<name>` and `lcw/<name>-follow-up`. First, `git -C <worktree> ls-files --others --ignored --exclude-standard --directory` prints nothing: `git worktree remove` deletes ignored files, such as a `.env`, without asking. If this session itself entered the worktree, leave it with ExitWorktree, action "keep".
