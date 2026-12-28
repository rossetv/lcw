# Review

The finished work is checked against what the person meant: by independent reviewers, and by a check of your own, since you hold the intent. It is meant to take far less time by the clock, and fewer agents and tokens, than reviews once did: they ran too long and cost too much, the time above all, so weigh that when you choose how many reviewers or rounds. The file of your run's shape adds what its reviewers are given, where the concerns that wait are written, when the tests run and how the review ends.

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

Reviewers raise everything they find, and some of it challenges decisions they were never shown. You hold those decisions, so each concern gets your call: change the work, or accept it as it is. Weigh it on its merits: where the reviewer is right, the earlier decision goes. One you accept: `lcw ledger "accepted: <the concern>, because <why>"`.

**What is changed now.** Few of the problems reviewers raise are ones a person would ever meet, and each fix can break something of its own, so it has to be worth its risk. In every round, and in the milestone checks of Build, change the work now for:

- something a person runs into in ordinary use: you can say who does what to meet it. How it looks counts, since what people see is to be very well polished: what they would plainly notice as unfinished is met in ordinary use;
- a wrong amount, or a fault of saving, privacy or access, in a situation that really happens and not only in an unusual order, size or timing;
- however rare, what cannot be taken back: money spent, saved things destroyed that the person cannot simply get again, or something shown to, or done by, a person who may not;
- something that grows without limit or breaks within months. Accept one only for a reason you would defend to the person;
- work that goes against a `PRODUCT.md`, or a change to one that the person did not approve, whoever raised it, the milestone's check included. It is never accepted as it is (`when/product.md`);
- every failing requirement, and something the person said, in their own words, must never happen. Whether a case fails a requirement or waits is the reviewer's call, in its report.

**What waits.** The rest is real and is not dropped, but it does not hold the review: a rare case, a missing test of anything but money, access or what cannot simply be got again, wording, finer polish. No reason needs writing for it. Where a reviewer's "rare" does not convince you, move the concern up, and where its "now" does not, move it down, though never a failing requirement: a report whose every concern was taken for now is a sign that nobody weighed them.

**When a later problem sits in a piece that a fix has already changed**, whatever the problem is, it is not patched again: one Opus agent reads the whole piece and puts the cause right (`stages/build.md`, "The second fix to the same piece"). In one run the fixes of a small feature came to more lines than the feature.

**When it is good enough.** The review ends when you have made the call on every concern of a round, none needs a change now, each requirement has its reviewer's pass, and your own check finds nothing that does. Then stop: another round would find something to say and make nothing better for the person.

## Fixing

Judge each report as it comes and launch its fixes at once. Fixes held for the slowest reviewer once left failing requirements waiting for half an hour.

1. Before the first fix of a round: `lcw ledger "round <n> fixes start from <git rev-parse HEAD in the worktree>"`.
2. Each is a fix task as `stages/build.md` says, with `lcw ledger "<task> goes back to reviewer <its agent id>"`. Where another reviewer is likely to raise the same thing, or a fix is already changing the file, one worker takes both.
3. As its worker reports, `lcw ledger "round <n>: <task> is <its commit ids>"`. After a compaction the round goes on from these lines.

A round whose fixes and rechecks are under way is a good place to checkpoint: name each fix, its reviewer and what is still out.

## A later round

Each fix goes back to the reviewer that raised its concern, since it has read the code already. Send it on (SendMessage to its id) as soon as every fix for its own concerns is in; it waits for no other reviewer. Run `lcw usage` first, since the launch hook does not see a message.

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

`lcw ledger "own check at <commit>: <what you found>"`. It is no second pass for small things, and no fix waits for it. What it finds is judged and fixed like the rest. Run it again only when later fixes change what the thing does for the person, and only for what they changed.

## The tests

On this machine they run once, on the head the review settles on, before anything is pushed: the tests that touch what changed, which are plan.md's list and those the work and its fixes added, in one browser engine, and the repository's own checks that are no test suite (lint, types, formatting). The whole suites run on GitHub, once the review has passed and Ship has pushed, and nothing is merged before they are green. Name what waits there: `lcw ledger "left for GitHub in Ship: <each suite, with its job's name>"`. A whole suite runs here, in the same run, only where plan.md says so: no working job will run it, or it takes no more than about two minutes.

No round before that runs them: the milestone checks and each fix's worker have run the tests of the packages they touched. Work that is ready together is put together first, and one run covers all of it. For a change only to styling, spacing, copy, comments or documents, a reviewer looks at the result, and runs the repository's build or lint if it has one and whatever tests plan.md lists for it.

Start them when a round leaves nothing to change, or beside one you expect to be the last. On a head that still moves, the run is wasted. One requirements-reviewer (Sonnet, medium) runs them at that commit, from plan.md's list, with the repository's own checks it names. A test that already failed at the commit the change started from does not hold the run: `lcw ledger "already broken: <test>"`. One the run broke starts a new round.

Several whole-suite runs at once slow each other until they time out, so prefer one at a time, but wait for no other session.

A check tied to a service the repository runs from one checkout, such as a shared dev stack, says nothing about this work unless that service is running the code under test. See that it is before you believe the result, and run it only when nothing else is left to change.

## The pages and pictures the change made false

They are corrected once, when the work has settled. One worker (Sonnet, medium) loads the `lcw:docs` skill, searches the documents and the pictures' sources for every name the whole change added, removed or renamed, opens each hit and each page that lists such things, corrects them, and reports the pages changed or the names searched. In a picture it corrects a name, a number or a line of text; one that has to be drawn again it names in its report, for `lcw:visuals-worker`, whose commit is read the same way. Where it committed something, a fresh requirements-reviewer (Sonnet, medium) reads that commit against the code; what is wrong goes back to the worker, and nothing of it is pushed before it passes. This is no review round, and the tests' answer stands, except for a check that reads the documents, which runs again.
