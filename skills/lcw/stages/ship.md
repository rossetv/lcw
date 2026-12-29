# Ship

The pull request is what the person comes back to. This holds for every one a run opens; the file of your run's shape gives the order of the steps and their commands.

## Before anything is pushed

`git -C <worktree> status` shows everything committed. If it does not, a worker sorts it out and a reviewer reads what it commits before the push.

**Tests are not run again where the code has not changed since they passed.** A comment, or a merge that needed no hand, is no reason to.

Push from the worktree that holds the work. A pre-push hook checks the files of the folder git runs in, and a push from the main checkout, which holds another branch's, was once refused for that.

## The text

You write it yourself. Load the `lcw:pull-request` skill and follow it: What, Why, How and Scope, in that order, each short, with a very clear picture for What and for How. The title follows the run's commit convention, because a repository that squashes makes it the commit message. Save the text in a temporary file for `--body-file`.

**Only a decision that is very dodgy, or that the person might regret, goes in the pull request**, in Check. A list of sensible choices would hide it, so the rest stay in the ledger. Give them no batch of screenshots to look through before a merge either: they try the change live.

`lcw:visuals-worker` draws the pictures. Until the ledger says "pictures: ready", wait for its report; launch one now only where the ledger names none, or the one it names is gone.

**GitHub's checks run the whole suites again**, on machines and systems this one is not, so the run waits for each job that runs tests (plan.md names them), and nothing is merged before they are green. The file of your run's shape says how to wait. Any other check of theirs is the person's part, unless the run turned it red or a sweep's merge criteria name it.

**A red one** is looked into until its cause is known, as `stages/review.md` says under "A test that fails", also where the default branch has it too. It is never run again to see whether it passes. All of them are put right together, since each push starts every check again.

**With no GitHub remote, or no way to push**, the work stays on its branch. Tell the person which branch and why there is no pull request, put its text in the conversation, and show its pictures as the `lcw:visuals` skill says.

## Clean up, once the work is handed over

GitHub now holds the work, and what the run left on this machine only loads it. Keep the run folder: later runs read it.

1. See that nothing would be lost. For each worktree, `git -C <worktree> status --porcelain --untracked-files=all` prints nothing. For each branch, `git rev-list --count <branch> --not --remotes=origin <default branch>` prints 0: GitHub or the default branch holds its every commit. Where either shows something, leave that worktree and its branch, and tell the person what is in them.
2. `git worktree remove <worktree>`, then `git branch -D <branch>`: `-D` because the default branch here does not hold the work yet.
3. Delete the temporary files the run made outside the repository, such as the pull request's text.
4. Tell the person it is cleaned up, and that `gh pr checkout <number>` brings the branch back. What they ask for next is a new request.

With no remote the branch is the only copy: check only for uncommitted files, remove the worktree and the temporary files, and keep the branch.

## Going live

Merge or deploy only where the person gave leave, and only here in Ship: their leave says who does it, not when.

- One piece at a time, each checked on the live product before the next. A batch the person agreed to in the charter counts as one piece, checked after its last merge.
- A script or list of steps for it is read by a reviewer before it runs.
- Skipping a repository's protections or checks, such as an admin merge or checks switched off, is theirs to allow, not yours. A Build's Go that covers merging allows one: a missing approval (`build/ship.md`).

## After a merge

**When the person has you merge** a Build's pull request, or the one at a sweep's end, `gh pr merge <number> -R <owner>/<name> --delete-branch --match-head-commit <the head whose checks passed>` with the repository's way of merging (`-R` keeps gh from the branches and worktrees here). Before any merge, see that every change to a `PRODUCT.md` in it is one they approved (`when/product.md`); one that is not is not merged, whatever the other criteria say. A wave's own is merged as `sweep/merged.md` or `sweep/stacked.md` says: the first checks their criteria, the second needs merge commits, in order. One left open that `lcw merge` refuses, or whose sweep has finished, gets `gh pr merge` on their word, then `lcw merge <n>` records it while the sweep is open. Then tidy the main checkout: `git fetch --prune`, and, where it is on the default branch and `git status --porcelain --untracked-files=no` prints nothing, `git pull --ff-only`. Where it is on another branch, has uncommitted changes or cannot fast-forward, leave it and tell them why. After a merge of theirs on GitHub, the next run's `lcw worktree` does this.

**Once the change is live**, correct the pages in another repository that their yes to the work covered. In a sweep, another session corrects them, or you do after `lcw finish`, since LCW refuses this session such a push until then. Where you deployed it, or your merge did, have an agent use it once on the live product, as the person would, with each outside service the deploy touches, within the limits `stages/review.md` sets for your own check: a health check or a login misses what they would see. It reads the live logs too, from the deploy on, for errors the change brought. `lcw ledger "live: <what was used, what it did, what the logs show>"`.
