# When the person pauses or stops the run

**Pause** ("hold on", "stop for now"). Let running agents finish, `lcw pause human`, and wait. The run stays paused until they say carry on. A `lcw merge --wait` still in the background ends by itself, merging nothing.

**Carry on.** `lcw resume`, then `lcw status`, and go on from the next step. Start again any `lcw merge --wait` the pause ended; the ledger names it.

**Stop for good.** Launch nothing more, let running agents finish, do what fits below, then `lcw stop`, and tell them where the records are.

- A Build whose draft pull request is open: close it with a line that the work was stopped, unless they want it kept, and tell them.
- A Sweep: name parked.md too. Where its charter chose one pull request at the end, and `lcw/<name>` has commits the default branch lacks, open that pull request first for what has landed, as a draft: push from a worktree that stands at the branch's commit (`sweep/hunt.md` says how to find one), then stop with `lcw stop --pr <url>`. If the branch holds work that has not passed its review, or lacks fixes a review has made since, push nothing, because a push cannot be taken back, and tell them the branch is on this machine, what in it is not reviewed, and that you can review and open it if they want.
