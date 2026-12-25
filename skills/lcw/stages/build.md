# Build

You are the orchestrator. Drive the plan to completion on your own, from the main checkout; the work happens in the run's worktree. Leave building, checking and fixing to agents: workers build, reviewers check, and you brief them, unblock them and decide.

## Launching a milestone

Take the milestones in the order plan.md gives them. A milestone's tasks all run in parallel, so launch them together, in one go. Run `lcw usage` first, then `lcw set milestone="<n> of <total>"` (its place among the milestones plan.md gives), so the unfinished-run box can say where the build stands, and record the commit the milestone starts from, `lcw ledger "milestone <n> starts from <git rev-parse HEAD in the run's worktree>"` (in a sweep, with `--wave <n>`, as for every ledger line about a wave). From the second milestone on, it starts from the commit the one before ended at, not from HEAD, so that every commit, fixes included, is in exactly one milestone's range. Its reviewer reads the milestone's change from it, and the ledger keeps it across a compaction. Then, for each task of the milestone:

1. `lcw task <task> running`.
2. Launch the task's worker, `lcw:ui-worker` where its brief hands over a design and `lcw:worker` otherwise, with the model and effort chosen for the task (you may change them now), a plain description of the task, and no name. Do not pass `isolation` to the Agent tool. The worker's working directory is the main checkout; it works in the run's worktree, whose path its brief gives.

Weigh LCW's note that the machine is busy before you launch together agents that test or drive a browser, since tests that fight for cores all get slower and time out. A queued wave can still start: while this session is over its share, it usually pays to hold its new testing agents until it is under (when to look again: SKILL.md, A busy machine comes first), and otherwise to launch them a few at a time. A runaway process can hold the cores for ever, so waiting without end is no answer either. Agents that only read or write launch at once. Never put one lock around the run's tests: in one Build that left agents waiting for most of their time.

Workers share the run's worktree, and a milestone's tasks own separate files; that is what lets them run together. The next milestone starts as soon as this one's tasks are all done, parked or dropped. No milestone waits for a check or for its fixes: they run alongside (see Milestones). In past Builds nearly a third of the stage went by with nothing planned being built, only fixes and their checks.

A worker never saw the brainstorm, so its brief is all it knows of the intent. Give it:

- what to build and why, in the words of the requirements it serves and anything from the brainstorm that bears on it;
- what done means, and its own test command from plan.md, the only tests it runs. Never write a whole-suite command or "all suites pass" into a worker's brief, even where the repository's own instructions list the suites as checks: they are Review's. The one exception is a task whose own command plan.md gives as a suite, because the repository's runner can run nothing smaller. Never write a time limit for a test command into any brief (`timeout 1500 ...`): an agent's own limit ends a slow run near its end;
- the run's worktree, its path copied exactly as `lcw status` prints it, and the files it owns, its tests included, as paths relative to it;
- its task id, the full `lcw` command line and the commit convention from plan.md, because a worker commits its own files and marks its own task done;
- whether the repository is public, as brainstorm.md says, and that nothing personal goes in what it commits unless the work needs it (SKILL.md);
- the path of spec.md for reference;
- what you settled for it: the approach, what the spec says must never happen (never one of your own), and for a screen the approved picture or the exact values, with the path of the prototype where the person approved one. For a worker on Opus, a line `Why Opus: <what is still open>` (models.md).

## Workstreams with their own orchestrator

Only where plan.md gives a workstream its own orchestrator. You launch that orchestrator, not its workers: one fresh orchestrator agent for each milestone of the workstream, briefed with the workstream, that milestone's tasks, the intent behind them, the run's worktree and the run folder (it never saw the session-start context). It launches the milestone's workers and the milestone reviewer itself, and reports when the check has reported and its fixes are in. Workstreams run side by side. No later check reads the fixes of a workstream's last milestone, so give them, by id and problem, to a fresh milestone-reviewer launched with the review's first round. When one reports a milestone done, launch a fresh orchestrator for that workstream's next milestone; never keep one going from milestone to milestone.

## When a worker reports

A worker tests its own work, commits its own files and runs `lcw task <task> done` itself, then reports in a line or two. There is no need to check its work, read its diff or commit anything: the milestone's reviewer does the checking. Read the report for four things only:

- **A decision it made.** If the human should know of it: `lcw ledger "check: <the decision and its reason>"`.
- **Something it could not do**, or a file it needed and did not own. Decide from the intent and launch a worker for it.
- **A question.** Answer it from the spec and the brainstorm.
- **A test it did not see fail**, only where the test guards money, what the person cannot simply get again, or who may see or do what. Write it down, since the check may start only after a compaction: `lcw ledger "not seen failing: <test>, of <task>"` (`--wave <n>` in a sweep), and name it to the check that follows its task, or for a review fix to the reviewer it goes back to. The check takes the fix out, or breaks the line the test guards, in its own throwaway worktree and sees whether the test fails. Leave any other out of the check's brief: breaking code one line at a time took a fifth of the checks' time in past runs and found none of the serious late faults.

If two workers did touch the same file, launch a worker to settle the result from the intent.

## Keep pushing

After every report ask: is anything stuck? Is this going well? How can we speed this up: more in parallel, a task split, a better brief that lets Sonnet do it? How can we improve this? Act on the answers, and keep health current (`lcw set health="On track: the export's date filter is done, its download button is next."`; in a sweep, the sweep's own sentence or two, as below).

A task that has failed twice, or is going round in circles, moves up as models.md says, with what was learned; it is not simply retried, and never goes to Fable. A task that cannot be done is parked, `lcw task <task> parked`, with the reason in the ledger; it goes in the pull request.

Unblock workers and settle conflicts between them from the intent: not by asking the human, and not by doing their work for them. Where the intent is silent, earlier runs in this repository show what this human cares about (see "Asking the human" in SKILL.md). Write each decision in the ledger with its reason, and mark the ones the human should check with "check:" so the pull request can list them.

Ask the human only as SKILL.md allows. Only the tasks that depend on the answer wait; the rest carry on. If an answer changes WHAT, update spec.md and tell the workers it affects.

## Milestones

When a milestone's tasks are all done, parked or dropped, record where it ends: `lcw ledger "milestone <n> ends at <git rev-parse HEAD in the run's worktree>"` (`--wave <n>` in a sweep). Then, in one go, launch its check and the next milestone, as Launching a milestone says. The last milestone's check is the exception: it runs with the review's first round (see Done).

The check is the milestone-reviewer agent, the blind correctness review of the milestone's code, on the model plan.md gives that milestone (effort high). Give it the milestone's tasks with the files each one owns, the commit the milestone started from and the one it ended at, the milestone's check command from plan.md, with the linter it names, if any, which it runs once, never the whole suites, how plan.md makes a throwaway worktree ready to run them, the path of left.md in the run folder (in a sweep, it lists what is for later in its report, and you write those into findings.md under new ids), and nothing about the spec or the run's decisions. Fixes to earlier milestones land in the same worktree while this one builds, so they sit between its two commits, and this check is the one that reads them: name those fix commits by their ids, each with the problem it answers in a line, and ask first what each one broke. Name as ones to leave out only those that had a check of their own (below). It reads the milestone's commits for what would go wrong, runs that command at the end commit in a throwaway worktree, since the run's worktree has moved on, checks that each task kept to its own files, and looks for what will not last and for anything over-built. There is no need to repeat its work.

It has not seen the run's decisions, so it may challenge one. Make the call on each problem by the bar in stages/review.md, under Judging: what matters now becomes a task for a worker, and a rare case, a missing test of anything but money, access or what the person cannot simply get again, and polish wait in left.md (in a sweep, findings.md). Accept one as it is, with the reason in the ledger, where you think it is wrong. A fix is a task (`lcw task add F1 "<fix>" --model sonnet --effort medium`). Brief each fix to put its mistake right wherever it sits, not only on the line reported: its task owns the files where the same mistake may be as well (the report, or a probe's search, names them). A file a running task owns is not its to change: that place goes to that task's worker. In a sweep, a place in a file another open wave has changed (`lcw wave files`) is usually better written into findings.md for the next hunt to sort, unless waiting costs more than settling the conflict. In one sweep a cut-off mark was fixed seven times over five waves, each fix leaving the same cut a few lines away. The next milestone is building by then, so place each fix. One in a file that a running task owns goes to that task's worker (SendMessage to its id) and is checked with that worker's milestone, or waits until the task is done. The rest launch together, at once. If a fix changes something the next milestone builds on, tell the workers it affects. Write each fix's commits in the ledger as its worker reports, `lcw ledger "milestone <n> fixes: <their ids>, for <the problem>"` (`--wave <n>` in a sweep): the next milestone's check reads them. They get no check of their own, with one exception: a fix that changes how an amount is worked out, who may see or do what, or the saving or deleting of what the person cannot simply get again. For those a fresh milestone-reviewer, on the same model, checks the fixes only, at once and alongside the rest: give it the fix commits by their ids, the files each fix task owns and any test named as above. It holds back only a task that builds on what the fix changed.

A fix's test command is a part of a suite too, made from the pattern plan.md gives: its own tests and the unit tests of the package it changes, never a whole suite unless the runner can run nothing smaller: the suites' one run, on the head the review settles on, covers the rest. A fix that changes only how something looks needs no failing test and is proved by looking at it before and after. For any other, a worker that cannot make a test show the problem changes nothing and says so: weigh what it tried against the report, then drop the task (`lcw task F1 dropped`, with the reason in the ledger) or give it to a worker again with what was missing. If the report had failed a requirement, send its reviewer what the worker tried, in place of a commit, for a new verdict.

When a check has reported and its fixes are launched: `lcw ledger "milestone <n> checked: <what works now, and the fixes out>"` (`--wave <n>` in a sweep), then, unless it was the last milestone (see Done), `lcw checkpoint "<the milestone now building, its tasks and its agents' ids, and any check still out>"`, and do as it says; then end your turn to wait for the agents still running, whose reports reach you, compacted or not.

## At the usage mark

When `lcw usage` says `at the mark`, or the launch hook refuses an agent: launch nothing, let the running workers finish, record each task's state, `lcw pause mark`, and end your turn. You are woken when the limit resets: `lcw resume`, `lcw status`, carry on.

## Done

**The last milestone's check runs with the review.** The last milestone you drive yourself (the only one, in many runs) does not wait for its check before Review: the check and the review's first round read the same commits, so they run side by side. When its tasks and every fix launched so far are done, parked or dropped, record where it ends as under Milestones, so that its range holds the last fixes too, then leave for Review without launching its check here: stages/review.md launches it with round 1's reviewers, and its fixes are that round's. An earlier milestone's check still out does not hold Review back: what it reports is judged with round 1. A milestone an extra orchestrator drives keeps its check in Build.

So, when every task, the fixes included, is done, parked or dropped:

```
lcw stage Review
lcw checkpoint "Review: read stages/review.md and launch round 1 together: the last milestone's check (<n>, from <its start> to <its end>), a reviewer for each review group, and your own check; <any earlier check still out, by id>; <the fixes of each workstream's last milestone, by id and problem>"
```

and do as it says (SKILL.md, Compaction). Once fixes are under way, the checkpoint says instead: `"Review round <n>: read stages/review.md and send each fix back to its reviewer, as the ledger names them"`.

## In a sweep

`lcw set health` to one or two short sentences, at most 160 characters, that say what the card cannot show (SKILL.md): what these fixes are in the person's words, what is holding the sweep up, and what goes live next, such as `health="The export's date bugs are being fixed. Live next: the importer, once its review fixes pass."` Never wave numbers or stages: the card's lanes show those. After every report, ask also whether a queued wave can start now (stages/plan.md, step 1): little need hold one back: shared files only where a conflict would cost more than the wait, and a busy machine only its testing agents (Launching a milestone). A wave builds as above, its areas in parallel, from the wave's plan, with charter.md and the wave's findings wherever this file says the spec or the brainstorm. Its workers work in the wave's worktree, not in their own working directory, which is the main checkout: every brief names that worktree, its path copied from `lcw status`, gives the files as paths relative to it, and adds `--wave <n>` to the worker's `lcw` commands. A worker's brief takes, in their place: each of its fixes with its F id and its recipe; which of them are security fixes, whether the repository is public and that nothing personal goes in unless the work needs it, and whether the charter lets such fixes be published; the charter's no-go zones, its anti-goals and the kinds of change it allows; and the paths of charter.md and findings.md for reference. Tell it:

- A fix to behaviour starts as a failing test written from its recipe, and is done when that test passes.
- If it cannot make the test fail, it leaves that fix unbuilt, drops it itself (`lcw req <F id> drop`, `lcw ledger "<F id> dropped: <reason>"`, and `lcw task <id> dropped` if all its fixes go) and reports why.
- A fix with nothing to test (a comment, a document, a pinned version, a setting) has no test. Nor has one that changes only how something looks: it is proved by looking at it before and after, and is not dropped for want of a test.
- The same mistake in another place of its files is put right with the fix, proved the same way the fix is, and named in its report.
- If a fix can meet the charter's done line only in part (the item stays partly true, or its row cannot be closed), it builds what the charter allows and reports it as partly fixed, with what is left and why.
- A security fix in a public repository commits no test and no other proof of the hole; the proof stays in the sweep's records. A fix findings.md marks "no proof in the repository" is briefed so: it commits no test or other proof of the hole, and keeps any proof outside the repository.

When a worker reports other places it put right for a fix, write them under that fix's id, `lcw ledger --wave <n> "<F id> also fixed at <places>"`, so its closure and the pull request name them.

When a worker reports a fix as partly fixed, record it at once, `lcw req <F id> partial` and `lcw ledger "<F id> partly fixed: <what is left>"`, and write what is left into findings.md as a new finding under its own id, not yet sorted: the next round of Hunt sorts it with the rest, or you sort it now where a light wave suits it (stages/hunt.md, Waves).

When a worker reports a dropped fix, it has recorded the drop itself: run none of those commands again. Move the finding to Drop in findings.md with the worker's reason. It is never passed to a more capable model to try again.

When a worker, or an extra orchestrator for its workers, reports a fix it skipped because it needs a no-go zone or a kind of change the charter does not allow, run `lcw req <F id> park` (and `lcw task <id> parked` if no fix of the task was built and the rest were dropped or skipped), move the finding to Park in findings.md with the reason, and add it to parked.md in plain words: where it is, why it was parked, and what the human decides. It is not retried or moved up a tier, and Review does not check it while it stays parked. You may take a parked fix up again, on the person's answer or a reason of your own, written in the ledger. What they answered to leave parked or keep as it is, what is parked because only they can decide it, and what the charter parks or rules out wait for them. To take one up, in a wave still open, `lcw req <F id> <status> --wave <n>`; from a wave that has landed, `lcw req add <the same id> "<name>" --wave <a later wave>`; and move it back to Fix in findings.md and out of parked.md. One the hunt parked that no wave ever held stays in the parked total when taken up so: where it has a question, take it up on the answer, and `lcw question <id> used` takes it off; else, where the round that parked it is the latest, `lcw hunt --park <that round's count less one>` puts the total right. A question about a parked fix names it (`lcw question add ... --fix <F id>`). One parked because publishing it would show a security hole still waits for the person or the charter.

The task for files every area shares is dropped (`lcw task <id> dropped`) when no fix of the wave was built, so an empty wave stays empty. A wave with no fix built and nothing to close has nothing to review, check or take in: once every fix of the wave is recorded dropped or parked, close it from the stage it is in, planning included, as when its only problem was not real (stages/ship.md, "A wave with no commits"). One with closures to write (rows its findings showed already fixed, items the person's answers closed) goes to Review (`lcw stage Review --wave <n>`) for the closures step only (stages/review.md, "Closures"), and on from there as usual.

Name each fix findings.md marks "no proof in the repository" in the brief of every milestone check and of any X task, and say it has no test by design.

Every milestone of a wave gets the same check as a Build's (a light wave's is part of its one review: stages/review.md, "A light wave"), but the fix tasks it adds are named X1, X2 and on, since F ids belong to the wave's fixes.

When the wave is done, as Done says (its last milestone's check runs with its review), `lcw stage Review --wave <n>`. The wave is now built: see whether a queued wave can start (stages/plan.md, step 1) and start it if so. The next round's hunt may start, alongside the waves, once the round is sorted and a wave has started since, whatever is queued or being built (stages/hunt.md has the rule in full); with none queued and every open wave built, start it now. A round still being hunted or sorted stands, and none follows one that sorted nothing to fix, an early one's follow-up aside. Then checkpoint as Done says, naming each open wave: `lcw checkpoint "wave <n>: Review, read stages/review.md and launch its reviewers, ...; wave <n+1>: Plan, read stages/plan.md and plan it"`.
