# Review

The finished work is checked against what the person meant: by independent reviewers, and by a check of your own, since you hold the intent. It is meant to take far less time by the clock, and fewer agents and tokens, than reviews once did: they ran too long and cost too much, the time above all, so weigh that when you choose how many reviewers or rounds. The file of your run's shape adds what its reviewers are given, where the small faults are listed and how the review ends.

How a reviewer reads, runs and reports is in its own file; a brief or a message gives what is particular to this work.

Review opens on finished work: `lcw stage Review` is refused while a task is open. Going back to it from Ship is free, a fix's task open or not. Checks during Build, and fixes built during Review, are not the Review: it has passed only when each requirement has its reviewer's pass.

## The first round

Launch these together:

- a requirements-reviewer for each review group in plan.md, on the model given there. One with few requirements checks each properly, so none holds the whole of a large change;
- the last milestone's check, by a code-reviewer briefed as `stages/build.md` says, unless the ledger shows it has run or is running, and one for the fixes of each workstream's last milestone, where there are any;
- your own check (below), first of all where the machine is busy.

Give each requirements-reviewer the paths of what was agreed and of the worktree, the range of the change, the head to check at (`git rev-parse HEAD` there), how plan.md makes a throwaway worktree ready, and its own ids. It starts with fresh eyes, so nothing from the ledger goes in its brief, nor in a later message.

Write down who is out, so that a compaction loses none: `lcw ledger "round 1: milestone <n>'s check by <id>; reviewers <id> for <ids>, ...; own check by <id>"`, and a line as each reports. Record each verdict as it comes, as the reviewer gave it: `lcw req <id> pass --by <its agent id>`, or `failing --by` the same. One you dispute goes to a fresh reviewer, who gets the requirement and the code and not your view. What a milestone's check finds, an earlier one still out included, is judged and fixed with the round's concerns. The round is over when all of them have reported.

What only the live system can prove is judged on what can be seen before, and proved in Ship: `lcw ledger "<id>: judged on what can be seen before going live"`. A script or list of steps for going live is read by a reviewer before it runs.

## Judging

**A fault the run knows of is fixed before the review passes**, however small or rare, and whoever found it: a reviewer, a milestone's check, a test, your own look. None waits for a second pull request, and none is listed in this one as still to do. The usage mark, a deadline or another run about to land is no reason to leave one: the run pauses, and carries on. Leaving the rare ones for later was tried: three Builds in four then needed a second pull request, one of them five, and much of what was left was met in ordinary use.

Reviewers raise everything they find, and some of it challenges decisions they were never shown. You hold those decisions, so you say of each concern which of two it is. Weigh it on its merits: where the reviewer is right, the earlier decision goes.

- **A fault**: something a person would call wrong or unfinished. It is fixed.
- **No fault**: it cannot happen, it is as the person approved it, it is taste, or it asks for more than was agreed, which is something new to build: what was built and does not work at a size, in a state or on a device people use is a fault. `lcw ledger "no fault: <the concern>, because <why>"`, a line for each and never one for a whole kind. That it is rare, or its cure long or risky, does not make it no fault. One its reviewer ranked first is no fault only where what the person approved says so, which your line quotes, or once a fresh reviewer, given the case and not your view, agrees.

**What comes first.** These are fixed as soon as they are reported, in every round and in the milestone checks of Build:

- something a person runs into in ordinary use: you can say who does what to meet it. How it looks counts, since what people see is to be very well polished: what they would plainly notice as unfinished is met in ordinary use;
- a wrong amount, or a fault of saving, privacy or access, in a situation that really happens and not only in an unusual order, size or timing;
- however rare, what cannot be taken back: money spent, saved things destroyed that the person cannot simply get again, or something shown to, or done by, a person who may not;
- something that grows without limit or breaks within months;
- work that goes against a `PRODUCT.md`, or a change to one that the person did not approve, whoever raised it, the milestone's check included (`when/product.md`);
- every failing requirement, and something the person said, in their own words, must never happen. Whether a case fails a requirement is the reviewer's call, in its report.

**The small ones** are the rest. They go on the list your run's shape names. One in the same piece as a bigger fix goes to that fix's worker. The others are fixed in one pass, once the first round has reported, area by area, each as soon as no bigger fix is open in its files: one worker takes all of an area's, each a commit of its own. Everything known about a piece is then in view at once, so this pass is no second fix to it.

A fresh code-reviewer (Sonnet, high; Opus for money, access or saved data) reads each area's commits, each with its case: does it do its job, and what did it break? It also gets the area's cases you called no fault, and those a worker could not make show, without your reasons: does each stand? The commits that change what a person sees also go, an area's together, to one requirements-reviewer (Sonnet, high) who uses the product. An area's later fixes go back to the same readers.

**When a fix fails or breaks something, wherever that shows, or a later problem sits in a piece that a fix has already changed**, whatever the problem is, it is not patched again: one Opus agent reads the whole piece and puts the cause right, looking first for what can go (`stages/build.md`, "The second fix to the same piece"). In one run the fixes of a small feature came to more lines than the feature. One that still will not come right, after the steps of `models.md`, is for the person: `lcw ask --no-wait`, with what somebody would meet and what each way costs, while the rest goes on. You never decide to ship it. In a wave of a sweep it is taken out instead (`sweep/review.md`).

**What ends the review.** The first round is the only hunt. Later readers read the fixes, and what they come across beside them is fixed too, but nobody goes looking again. The review is over when no fault is open, each requirement has its reviewer's pass, your own check finds nothing more and the whole suites have passed. Then stop: another hunt would find something to say and make nothing better for the person.

## Fixing

Judge each report as it comes and launch the fixes of what comes first at once. Fixes held for the slowest reviewer once left failing requirements waiting for half an hour.

1. Before the first fix of a round: `lcw ledger "round <n> fixes start from <git rev-parse HEAD in the worktree>"`.
2. Each is a fix task as `stages/build.md` says, with `lcw ledger "<task> goes back to reviewer <its agent id>"`. Where another reviewer is likely to raise the same thing, or a fix is already changing the file, one worker takes both.
3. As its worker reports, `lcw ledger "round <n>: <task> is <its commit ids>"`. After a compaction the round goes on from these lines.

A round whose fixes and rechecks are under way is a good place to checkpoint: name each fix, its reviewer and what is still out.

## A later round

Each fix of what came first goes back to the reviewer that raised its concern, since it has read the code already; the small ones have their area's readers (above). Send it on (SendMessage to its id) as soon as every fix for its own concerns is in; it waits for no other reviewer. Run `lcw usage` first, since the launch hook does not see a message.

Set back only the failing requirements these fixes answer (`lcw req <id> todo`). One a fix merely touched keeps its pass, and its reviewer is not woken: the reviewer of the fix says what it broke. The exception is a fix to money, access or saved data (`stages/build.md` says which those are) in another group's requirements: that group's reviewer checks them too.

Every commit of the round goes to some reviewer. List them, `git log --oneline --first-parent --no-merges <the commit the fixes started from>..HEAD` in the worktree, and give one that the ledger ties to no fix to the reviewer of the fix it belongs to.

The message holds:

- each concern it raised, in a line, with the commits that answer it, and any other commit given to it;
- each requirement id it gives a verdict on;
- the commit the fixes started from, and the head to check at;
- by name, any test guarding money, saved data or access that the fix's worker did not see fail, for it to see fail.

A defect two reviewers raised goes back to one of them. Where a reviewer cannot be sent on, a fresh one takes its place, briefed as in the first round but reading only from the commit the fixes started from.

**A small last round.** When no requirement is failing and every fix is to a code comment, a document for people or a test, one fresh requirements-reviewer (Sonnet, high) checks them all, each concern with its commit: it starts small, where the others would each read their whole context again. If a commit changed something else, the round goes to the reviewers that raised the concerns after all. Text that an agent or a program reads, such as a prompt or a setting, is behaviour and not a document.

**A walk through every state**, where what was agreed needs one (no page scrolls sideways at any width, say), runs once, in the first round that leaves nothing else to change. What it finds is fixed and checked like the rest, and the walk is not run again.

## Your own check

Does the whole do what the person meant? Have a requirements-reviewer (Sonnet, high) use the real product, at the round's commit, the way the person would, and report what it does for each thing they asked for. Then compare that with what was agreed. Using the thing shows what reading code and running tests do not, so it comes before any effort on rare cases:

- where there are pages, in a real browser, looking at every page, animation and transition the change touches;
- on things the run itself added. Where using it would pay for something, write to somebody, publish something, change one of the person's settings or need their sign-in, leave it and name it to them;
- in a local copy, without their data or accounts, where the change is not live: nothing is deployed or merged for this. Tell them what was tried only there;
- where the change is a prompt or other text a model reads, with fresh agents and not on the person's paid API keys.

`lcw ledger "own check at <commit>: <what you found>"`. It is no second pass for small things, and no fix waits for it. What it finds is judged and fixed like the rest. Run it again only when later fixes change what the thing does for the person in a way none of their readers has used, and only for that.

## The tests

**The whole suites run here once, at the very end**, on the head the review settles on, before anything is pushed: every suite the repository has, in every browser it tests in, and its own checks that are no test suite (lint, types, formatting). They find here what GitHub would find in Ship: a run that ran only the tests nearest its change came back from there with thirty red ones. GitHub runs them again on the pull request, and nothing is merged before they are green there too.

No round before that runs them: the milestone checks and each fix's worker have run the tests of what they touched. Work that is ready together is put together first, and one run covers all of it. Start it when no fault is open, or beside a last round you expect to change nothing: on a head that still moves, the run is wasted. One requirements-reviewer (Sonnet, medium) runs them at that commit with plan.md's commands, the suites that do not get in each other's way side by side.

All of them together are to take five minutes at most (`stages/plan.md` says how). Write down what they took, since the next plan reads it: `lcw ledger "whole suites: <n> min; slowest: <tests>"`. Where this work's own tests carried them past five, those are made faster now. Taking longer is no reason to skip them. A suite this machine cannot run, such as one that needs another system, is GitHub's alone: `lcw ledger "only on GitHub: <suite, its job's name, why>"`. A change to documents or comments alone needs none.

What fails is looked into as below and fixed, and the fix read. What is pushed has passed every suite: after a fix to the product all of them run once more, and after one to test files alone the suite it belongs to. A later commit that changes only documents or comments needs no new run.

Whole suites running at once slow each other until they time out. Where `lcw status` says the machine is busy, give it as long to clear as your own run takes, and no longer.

A check tied to a service the repository runs from one checkout, such as a shared dev stack, says nothing about this work unless that service is running the code under test. See that it is before you believe the result, and run it only when nothing else is left to change.

## A test that fails

**No test fails by chance.** One that fails, and passes a minute later on the same code, has a cause like any other. In one run four such tests each hid a fault of the product, such as a press lost while the page drew itself again. So every red test, here or on GitHub, new or old, is looked into until you can say what made it fail, and that is put right. A rerun that passes settles nothing. "Flaky" is no finding, and neither is "a slow machine": the cause is what the slowness let happen.

- **Look** at its log, its trace and its pictures (`gh run download <run id>`), and at the code it drives. What differs between the run that failed and one that passes: the date or time, the order, the load, the network, the browser or system, something left behind, two things racing?
- **Make it fail**: alone, fifty times or so, in the same browser, with the machine loaded or an answer held back as the log suggests.
- **One that ran out of time while the machine had more to do than it has cores** (`uptime`) runs again under that load, ten times or so, with its limit lifted. If it fails once more, something was lost, and that is the cause. If it passes each time, only time was: write that down, and run its suite again once the machine is free.
- **Put the cause right where it is.** Where a person could meet it too, however quick they would have to be, that is the product. Otherwise it is the test, which then waits for the thing it checks: tell the fix's reader what gap it now waits out, and have it say what a person who did not wait would meet there. A retry, a longer limit, and a test skipped, loosened or taken out are no fix. `lcw ledger "<test>: failed because <cause>; fixed in <commit>"`.
- **Where the log does not say**, an Opus agent looks (`models.md`). If it cannot be made to fail, have the test record what is missing, so that the next failure tells, and ask the person at once, one time for all such tests, while the rest goes on (`lcw ask --no-wait`): what was ruled out, what the record will show, and whether to hold the work for it. Only they decide to merge over it.
- **One older than this work** is put right here all the same, in a commit of its own, since nothing merges over it. Where another session is on it, take its fix in once it has landed; where the cure is a large change, ask the person.

A rerun (`gh run rerun <run id> --failed`) is only for a cause that the log shows to lie outside the code and its tests, such as a runner that died or a download that broke off. Write that cause in the ledger first.

## The pages and pictures the change made false

They are corrected once, when the work has settled. One worker (Sonnet, medium) loads the `lcw:docs` skill, searches the documents and the pictures' sources for every name the whole change added, removed or renamed, opens each hit and each page that lists such things, corrects them, and reports the pages changed or the names searched. In a picture it corrects a name, a number or a line of text; one that has to be drawn again it names in its report, for `lcw:visuals-worker`, whose commit is read the same way. Where it committed something, a fresh requirements-reviewer (Sonnet, medium) reads that commit against the code; what is wrong goes back to the worker, and nothing of it is pushed before it passes. This is no review round, and the tests' answer stands, except for a check that reads the documents, which runs again.
