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

- **GitHub's checks**: read them once they end. Wait with one background command that polls `gh pr checks <n> --json name,bucket,link` once a minute, since every session shares the account's calls; `--watch` fails on any red job.
- **One the run made red** takes it back to Review: `lcw req <id> todo` for the requirement the fix answers, then `lcw stage Review`. The fix is built and read there and its requirement passes, then `lcw stage Ship`, and only then the next push.
- **A suite left for GitHub** in Review is waited for. Where no job will answer it, ask the person.
- **What only the live system can prove** is proved here by a reviewer, once it is live. If it fails, take it back, `lcw req <id> failing --by <that reviewer's agent id>`, and `lcw stage Review`.

Then `lcw finish --pr <url>`, refused while a task is open or a requirement has not passed. With no way to push, `lcw finish --branch lcw/<name>`. Where left.md holds anything still to fix, the follow-up comes before `lcw finish`.

## The follow-up

What waits in left.md is fixed now, together. The second pull request holds nothing its reviewer failed, and the run neither merges nor deploys it.

1. Tell the person, in the conversation and on the card: `lcw set health="Your pull request is ready. The rare cases the review found are being fixed in a second one."`
2. Go through left.md once. Drop what is settled, fixed or there twice. What is marked "there before the change" is not fixed here: it stays for the pull request. Leave alone a case whose fix is riskier than the problem: `lcw ledger "left alone: <the case>, because <why>"`.
3. `git -C <worktree> switch -c lcw/<name>-follow-up`, then a task and a worker for each area, side by side where their files differ: `lcw task add L1 "<area: its cases>" --model sonnet --effort medium`. Each case is a commit of its own, so that one can be taken out alone. The run stays in Ship: `lcw checkpoint "Ship: the follow-up, build/ship.md; the first pull request is open; <its tasks, its agents' ids, what is left>"`.
4. A fresh code-reviewer (Sonnet, high) reads the commits, each with its case: does it do its job, and what did it break? Many cases take one for each area. A fix to money, access or saved data goes to one on Opus; a case that changes what a person sees, to a requirements-reviewer (Sonnet, high) who uses the product.
5. **A fix its reviewer fails, or that broke something, is taken out, not fixed again**, which keeps this from becoming a second review: once every worker has reported, one runs `git revert <its commit>`, and the case is left alone as in step 2.
6. Run the whole suites on this machine; a test a case broke takes that case out. Then push the branch and open a second draft based on `lcw/<name>`: a sentence and a line for each case, no pictures. It opens with "Merge #<the first> first, with a merge commit, then point this one at <default branch>. After a squash, ask Claude to move this one over.", since merged before that it lands on the first one's branch alone. Correct the count in the first one's text.
7. With the follow-up's tasks closed, `lcw finish --pr <the first one's url>`, and tell the person the second link and each case left alone, with your pick.

- **No case fixed:** no second pull request. `git -C <worktree> switch lcw/<name>`, delete the follow-up's branch, and take its line out of the first one's text.
- **The first is merged already:** base the second on the default branch. After a squash or rebase merge, a worker first moves the commits over (`git fetch origin`, then `git rebase --onto origin/<default branch> <the first pull request's head>`), and a reviewer reads any conflict it settled before the push.
- **No remote:** the follow-up stays on its branch, named to the person beside the first.
- **The person has you merge the first:** before that, `gh pr edit <second> --base <default branch>`, since the merge deletes the branch it is based on.

## Clean up

As `stages/ship.md` says, for `lcw/<name>` and `lcw/<name>-follow-up`. First, `git -C <worktree> ls-files --others --ignored --exclude-standard --directory` prints nothing: `git worktree remove` deletes ignored files, such as a `.env`, without asking. If this session itself entered the worktree, leave it with ExitWorktree, action "keep".
