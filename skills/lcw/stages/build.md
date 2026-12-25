# Build

Drive the plan to its end on your own. The file of your run's shape, read after this one, says which records hold the intent, what else a brief carries, and where a problem left for later is written.

## Launching a milestone

Take the milestones in plan.md's order. The tasks of one own separate files, so launch them all in one go.

```
lcw usage
lcw set milestone="<n> of <total>"
lcw ledger "milestone <n> starts from <commit>"
lcw task <id> running
```

The last line is for each task. The first milestone starts from `git -C <worktree> rev-parse HEAD`, and each later one from the commit the one before it ended at, so that every commit, fixes included, is in exactly one milestone's range and its check reads it.

Launch each worker with the model and effort plan.md gives its task; you may change them now. Leave out the Agent tool's `isolation`: it would give the worker a worktree of its own in place of the run's. When LCW says this session is over its share, treat the agents that test or drive a browser as SKILL.md says, and launch the rest.

The next milestone starts as soon as this one's tasks are done, parked or dropped. Checks and their fixes run beside it: in past runs nearly a third of this stage went by with only fixes and checks at work and nothing planned being built.

## What a worker's brief holds

The worker knows nothing of the intent but what its brief says. Give it:

- what to build and why, in the words of the records that hold the intent, and their paths for reference;
- what you settled: the approach, exact values, and what the person said must never happen, with none of your own added to that;
- what done means, and its own test command from plan.md and no other, with no time limit on it: the whole suites are Review's, even where the repository's instructions list them as checks;
- the worktree's path, copied exactly from `lcw status`, and the files the task owns, its tests included, as paths relative to it: the worker's own working directory is the main checkout;
- its task id, the full `lcw` command line and plan.md's commit convention, since the worker commits its own files and marks its own task done;
- whether the repository is public, and that nothing personal goes in unless the work needs it;
- for a worker on Opus, the `Why Opus:` line (models.md).

## A workstream with its own orchestrator

Where plan.md gives a workstream one, launch the orchestrator and not its workers, a fresh one for each milestone. Brief it with the workstream, that milestone's tasks, the intent behind them, the worktree and the run folder. It launches the workers and the milestone's check itself, and reports once the check's fixes are in. Nothing later reads the fixes of a workstream's last milestone, so a fresh code-reviewer does, launched with the review's first round and given each by commit id and problem.

## When a worker reports

It has tested and committed its work and marked its task done, and the milestone's check reads the code, so you need not. Read the report for:

- **A decision the person should know of**: `lcw ledger "check: <the decision and its reason>"`.
- **Something it could not do, or a file it needed and did not own**: decide from the intent and launch a worker for it.
- **A question**: answer it from the intent.
- **A test it did not see fail.** A test is worth having when it fails as the thing breaks and the thing matters; none is written for ceremony. If it guards money, what the person cannot simply get again, or who may see or do what, write `lcw ledger "not seen failing: <test>, of <task>"` and name it in the brief of the check that follows (for a review's fix, to the reviewer it goes back to), which breaks the line it guards in a throwaway worktree. Leave any other out: breaking code to try the tests once took a fifth of the checks' time and found none of the serious late faults.

After every report, ask: is anything stuck? Is this going well? How could it go faster: more side by side, a task split, a better brief that lets Sonnet do it? How could it be better? Act on the answers.

Unblock workers and settle conflicts between them yourself, from the intent you hold. Where two workers changed the same file, launch one to settle the result. A task that failed twice or goes in circles moves up as models.md says. One that cannot be done is parked, `lcw task <id> parked`, with the reason in the ledger.

## The milestone's check

When a milestone's tasks are all done, parked or dropped, write `lcw ledger "milestone <n> ends at <HEAD of the worktree>"`. Then launch its check and the next milestone in one go; the last milestone's check waits for Review (below).

Reviewers start with fresh eyes: they are shown the work and not the decisions made before, because someone who knows why a thing was done stops asking whether it is right. This check, by the code-reviewer agent on the model plan.md gives the milestone, at high effort, is not told the intent either. Its brief holds:

- the milestone's tasks with the files each owns, and the commits it started from and ended at;
- the check command from plan.md, and the linter if it names one, each run once, and how plan.md makes a throwaway worktree ready;
- the fixes to earlier milestones that landed between those two commits, by commit id, each with the problem it answers, and to ask first what each one broke: about seven in ten problems found when fixes were checked had been put in by a fix. Name as left out those that had a check of their own;
- each test written down as not seen failing.

Judge each problem it reports by the bar in `stages/review.md`. What has to change now becomes a fix task, and the rest is written down for later. Where you think the check is wrong, as when it challenges a decision it has not seen, leave the code and put the reason in the ledger.

## A fix task

`lcw task add <id> "<fix>" --model sonnet --effort medium`, with a worker's brief as above, and:

- **It puts the mistake right wherever it sits**, not only on the line reported. The task owns the files where the same mistake may be too, which the report or a probe's search names. One cut-off mark was once fixed seven times, each fix leaving the same cut a few lines away.
- **Its tests** are its own and the unit tests of the package it changes, from plan.md's pattern. A fix to how something looks is proved by looking, before and after.
- **Where a running task owns the file**, that task's worker takes the fix (SendMessage to its id) and its milestone's check reads it, or the fix waits for the task to end. All other fixes launch at once, together. Tell the workers whose work builds on what a fix changes.

A worker that cannot make a test show the problem changes nothing and says so. Weigh what it tried against the report, then drop the task (`lcw task <id> dropped`, the reason in the ledger) or give it out again with what was missing. Where the report had failed a requirement, its reviewer gets what the worker tried, in place of a commit, for a new verdict.

As each fix lands: `lcw ledger "milestone <n> fixes: <commit ids>, for <the problem>"`. The next milestone's check reads it, so it gets none of its own. The exception is a fix that changes how an amount is worked out, who may see or do what, or the saving or deleting of what the person cannot simply get again: a fresh code-reviewer on the same model checks it at once, beside the other work, given the commits, the problems, the files each fix owns and any test not seen failing. Only a task that builds on that fix waits.

When a check has reported and its fixes are launched:

```
lcw ledger "milestone <n> checked: <what works now, and the fixes out>"
lcw checkpoint "<the milestone being built, its tasks and its agents' ids, and any check still out>"
```

Do as the checkpoint says, then end your turn to wait for reports.

At the usage mark, wind down as SKILL.md says, with each task's state recorded.

## Leaving for Review

The last milestone's check and the review's first round read the same commits, so they run side by side. When its tasks and every fix launched so far are done, parked or dropped, record where it ends and go to Review without launching its check: `stages/review.md` launches it with the first round. An earlier check still out holds nothing back: what it finds is judged with that round. A milestone driven by an extra orchestrator has its check in Build.

The checkpoint there names what the first round launches: the last milestone's check with its start and end commits, the reviewers and your own check, any earlier check still out by its agent's id, and the fixes of each workstream's last milestone. Your shape's file gives the command.
