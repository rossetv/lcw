# Plan

You decide HOW. Do not ask the human: they care that what they asked for gets built, not how. Plan the simplest build that meets the spec: no layer, abstraction, option or dependency that the spec does not need today.

`lcw set health="planning the build"` (a sweep sets its own words instead, below).

## Who writes it

In a Build, an agent with fresh eyes writes plan.md and you own it. Launch the planner as soon as you have settled what the spec writer left open, beside the blind reviewer (stages/spec.md), with the paths of the run folder, the repository and this file, what the other open runs here have taken (`lcw scope` lists them), and whether GitHub's checks count (below); nothing of what you would plan. It reads the spec, the brainstorm and the code itself, and reports what it decided and what needs an answer.

For a plan of a few tasks you may write it yourself, from map.md in the run folder, which the probes launched during Spec filled. The map covers the code the change touches, how it is built and tested, where the seams are, how the repository writes its commits, and which checks it asks for before a pull request (lint, type checks, formatting, or a list in a contributing guide, CLAUDE.md or a gates file). For each test suite it gives the command that runs a part of it (by file, name or pattern) and, where a past CI run, an earlier run's ledger or the repository says, how long the whole takes; no probe runs a long suite to time it. It also names the git hooks that run checks, and what they run.

## Check it

You answer for the plan, but do not read it through to check it: a draft read through reads well. Launch a probe (Sonnet, medium) with the paths of plan.md, spec.md and the repository, and ask it to compare and report only what fails, with the line of the plan:

- **Each requirement and scenario has a task that builds it**, and each approved state a way to reach it. Each "must never happen" is written in the task it could happen in.
- **Each task is needed by the spec.**
- **It holds up in the code.** The two or three places the plan leans on hardest are as the plan has them.
- **Each task can be handed over.** A worker who sees only its brief would build the right thing. No two tasks of a milestone own the same file, or can break each other's test command half-way.

While it looks, take the planner's report and settle **what it decided or left open** from the brainstorm: you know what the person cares about, and neither agent does.

Put small things right yourself; send a wrong shape, or a requirement no task serves, back to the planner with the reason. Settle the draft against the feasibility review's limits, and the advisor's answer if the ledger shows one was asked. Then `lcw ledger "plan checked against the spec by <the probe's agent id>: <what was changed>; left open by the planner: <how each was settled>"`, and a `check:` line for each detail it decided ("Details left to Claude", below).

At planning, `lcw` lists the other runs at work in this repository, when there are any. Look at the areas they have taken, say which this run takes (`lcw scope`), and settle any overlap by talking (SKILL.md, "Colleagues: other sessions").

## Tasks

Split the spec into tasks. A good task is something one worker can build and test on its own, with a clear edge: the files it owns, its tests included. A new picture for a document is a task of its own, apart from its page. Give each task its own test command: the one that runs the test files it owns, by name, and nothing wider. Where one file holds many tests, the command picks this task's out by the runner's own filter, as the map or the runner's own help gives it (`-k`, `-run`, a name pattern). Where the repository's runner cannot run less than a whole suite, that suite is the task's command. A task with nothing to test, such as a document or a skill's text, has no test command: write "none". It does not run the suites instead.

Give each milestone a check command as well: the existing unit tests of the packages or folders its tasks change, the fast ones the repository can run one package at a time, never integration or end-to-end tests or the whole repository's suites, and, where the repository has a linter, that linter on the same packages or folders. A milestone whose tasks change only styling, spacing, copy or comments gets no check command, or only the linter's. The milestone's check runs it once, so a unit test the change breaks elsewhere in a package it touched shows up in Build, not in Review's full run.

Write every command, a task's, a milestone's and a suite's, the way the repository runs its own tests (its Makefile, its package scripts, its CI), with the flags it uses, except how many workers it starts. Never copy a setting that takes every core (`pytest -n auto`, `--maxWorkers=100%`): several checks run at once on this machine, and each would take all of it. A suite's command uses about half the cores (`pytest -n 7` on 14, `--maxWorkers=50%`); a task's or a milestone's command, a few files or packages, runs with two workers or none, since starting many costs more than the run. Never put a time limit around a suite's command (`timeout 600 ...`): on a busy machine it ends the run near its end, and the agent starts it again.

Group the tasks into milestones. A milestone is a set of tasks that all run in parallel: none of them needs another's result, and each owns its own files, because workers share the run's worktree. Nor do two tasks run in parallel where a half-done edit in one would break the other's test command, as in one Go package. A task that needs another task's result, or a file another task owns, goes in a later milestone. Milestones start one after another: when a milestone's tasks are done its milestone reviewer checks it, and the next milestone starts at once, while that check runs. A workstream under its own orchestrator does not overlap: each of its milestones is checked before the next starts. So lay the work out in as few milestones as its dependencies allow, each as wide as it can be, up to about ten tasks; split a wider one in two.

Give each task a model and an effort from models.md: Sonnet, medium, unless something about it is still open that you cannot settle here. Where a task is risky or changes how something looks, settle it now and write the decision in the task: the approach, what the spec says must never happen (never one of your own), the approved picture or the exact values, and the test that proves it. For a task that stays on Opus, write why in a few words beside it. A settled piece is worth trying whole with one Sonnet agent.

Each milestone ends with its milestone check, the blind correctness review of its code. Choose its model too: Opus where the code changes what people see or use, or where a miss costs money, security or what the person cannot simply get again, Sonnet for the rest. When unsure, Sonnet.

## Shape

One orchestrator, you, with its workers, unless there is a stated reason for more: for example workstreams so large and separate that one context cannot hold them. Then each workstream gets the orchestrator agent, with its own workers, under you: a fresh one for each of the workstream's milestones, so that each starts on a clean context, as you do after a checkpoint. Use as many layers as the work needs, no more. Orchestrators, you included, are strongly advised to leave writing and reviewing code to agents: yours are the costly models and large contexts. Agents can be three levels deep below this session by default: orchestrator, workers, their probes.

## Commit convention

Decide how this run's commits will be written, from the repository's history (`git log`) and any contributing guide. Where the repository has a consistent convention, follow it exactly: its format, tense, capitals, scopes and language. Where it has none (a new repository, or mixed styles), use Conventional Commits: `<type>(<scope>): <description>`, the description in the imperative, lower case, with no full stop; the types are feat, fix, refactor, perf, style, test, docs, build, ops and chore; a breaking change adds `!` after the type and a `BREAKING CHANGE:` footer. Either way, one logical change per commit, and the message says what changed, not which task or agent produced it. No message carries AI attribution (no `Co-Authored-By` trailer and no "Generated with Claude Code" line) or names anything local: no local path (~/.lcw, the run folder, the ledger, a scratch file) and no pointer to what only this machine holds, such as "see the ledger".

## Details left to Claude

Decide each detail brainstorm.md leaves to Claude, choosing what serves the intent, and record each: `lcw ledger "check: <the decision and why>"`. Put each in the brief of the task it touches.

## Review groups

Split the requirements into the groups Review will check, by area: group what belongs together, and give a reviewer no more than it can check properly. Reviewers are Sonnet, high. Give a group Opus only where its requirements are rules about who may do or see what: the milestone check has no spec, so nothing else checks those.

## Approved examples

If the spec lists approved examples, decide how Review will reach each of their states in the real thing: the repository's own way of running it with sample data where it has one (an end-to-end harness, a mock server, fixtures, a command with sample input), the window size a mock shows, and the steps that reach the state. Where a state needs sample data that does not exist yet, adding it is part of a task. A state that cannot be reached on this machine, because it needs a live service, a real account or a real failure, is marked "not compared", with why; the pull request will say so.

## GitHub's checks

In a Build, find out what GitHub's pull request checks run and record it in plan.md: the jobs that run the tests, by name; whether they work now, on the default branch and on recent pull requests, judged job by job and not by a run's overall colour; what they leave out, a job that skips draft pull requests included; and what else those workflows do, such as publishing or previews. They count only in a public repository, where they are free to run. Where they count, the whole-suite run on the final head is theirs for the test jobs that work (stages/review.md). A test job that does not work is not named: it counts as left out, and its suite runs here.

## Write plan.md

It holds: the shape and the reason for it; the milestones in order, each with its tasks (id, title, the files it owns, its own test command, which requirements it serves, model, effort, and why where it is on Opus), the model of its milestone check and its check command; the commit convention, with one example message; and how the whole will be tested on the run branch, which is Review's job and nobody else's: each test suite on its own (for example backend and frontend), with its command, the code it covers, and the pattern for running a part of it, which every fix's test command is made from; the repository's own checks before a pull request, each with its command; how a throwaway worktree is made ready to run tests (an install step, files git ignores that the tests need); the review groups, each with its requirements and its reviewer's model; and, if the spec lists approved examples, how each state is reached. Once it is checked, record it yourself:

```
lcw task add T1 "<title>" --model sonnet --effort medium
lcw set plan.tasks=20 plan.atOnce=6 'plan.models={"Sonnet":18,"Opus":1,"Haiku":1}'
lcw ledger "shape: one orchestrator, <reason>"
```

## Make the run's worktree

`lcw worktree` creates the branch `lcw/<name>` and its worktree, and prints the path. All build work happens there, so the main checkout and any other run stay untouched. The session itself stays in the main checkout and never calls EnterWorktree (SKILL.md, "The stages"): every brief names that path.

Then:

```
lcw stage Build
lcw checkpoint "Build: read stages/build.md and launch milestone 1, all its tasks together: T1, T2, ..."
```

and do as it says (SKILL.md, Compaction).

## In a sweep

A wave has no brainstorm, spec or map.md: its Fix items in findings.md stand in for the spec, and each recipe is a requirement. The recipes settle most of it, so you write the wave's plan yourself. The rest of this file holds, but in this order:

1. See whether a queued wave can start: now, and again at every agent's report from here on, not only when a wave changes stage. Work that could run and does not is the sweep's time lost, and the human should never have to ask for it. No limit holds on how many waves are open, and a wave does not wait for another to be built: it starts as soon as it has a fix worth starting, best one whose files are free (step 2). Nor does it wait for the human: a fix that waits on their answer, or on something they are to look at first, goes to the next wave (step 3), and the rest start. LCW's busy note is worth weighing for agents that test or drive a browser, since tests that fight for cores all get slower and time out (stages/build.md, Launching a milestone): plan the wave all the same. Before the first wave, `lcw worktree`: in a sweep it makes only the sweep's branch `lcw/<name>`. The session stays in the main checkout, and never calls EnterWorktree in a sweep.
2. `lcw wave files` lists the files the open waves have changed. For a wave at merging, or shipped and waiting for its merge, it lists only what the new wave would be cut without: its head is settled, so a fix may need the files the cut already holds of it. For a wave still being built the list holds only what it has changed so far, so read its plan too: every file one of its tasks owns counts too. Prefer fixes that need none of these files (the files its recipe names), since a conflict costs time; start one all the same when waiting costs more, and settle the conflict when it comes. Where none of the front queued wave's fixes is free and waiting is the cheaper, leave it queued and start another queued wave whose files are free in its place, `lcw wave start --wave <n>`. No agent works on a fix whose wave is still queued, whatever the work: where there is something to do for the fix while it waits, start its wave first, which `lcw wave start` does whether or not its files are free, and say why the wave waits, `lcw set waits="<why>" --wave <n>`, which the card shows on its lane. The backlog file every wave's closures edit is no reason to wait: a later wave settles it when it takes in what has landed (stages/review.md).
3. `lcw wave start`. It puts the wave and the run in Plan, cuts the wave's branch `lcw/<name>-wave-<n>` from `lcw/<name>`, so the wave builds on what has landed there and on no open wave, makes the wave's own worktree, and prints the worktree, the path of the wave's plan, waves/<n>/plan.md, and the files list again. With merged as it goes, `lcw/<name>` follows the default branch (stages/ship.md). Move each of the wave's fixes that waits on the human, or that is better left until its files are free, to the next wave in findings.md, then `lcw wave defer <k> --wave <n>` for the k of them. It adds them to the next queued wave: where that is a light one, give it its own count back with `lcw wave size` and queue the k with `lcw wave add`.
4. Read the answers to the sweep's questions (`lcw question`), except for a light wave, which leaves them unused for the next full one. One that makes an item fixable is a finding sorted to Fix, in findings.md, and joins this wave like the others; one that keeps things as they are closes the item as decided, with their answer, with the wave's closures; either way, take it out of parked.md, so they do not read again what they settled. "Leave it parked" leaves it there. When the human typed their own answer instead ("Other…", which reaches you as their prompt "Your call on Q82: ..."), record it first with `lcw question Q82 answer "<their words>"`. Then `lcw question <id> used` for each one acted on.
5. `lcw set health` to one or two short sentences, at most 160 characters, that say what the card cannot show (SKILL.md): what this wave's fixes are in the person's words and what goes live next, such as `health="Planning the fixes for the settings pages. Live next: the importer, once its review fixes pass."` Never wave numbers or stages: the card's lanes show those. Make each of the wave's fixes a requirement under the id findings.md gave it, which is new across the whole sweep, so a wave's ids do not start at F1: `lcw req add F<id> "<recipe in a line>" --wave <n>`. Beside the check of the plan (step 6), launch probes only for what the recipes leave open, and name the wave's worktree in their briefs.
6. Write the wave's plan as "Write plan.md" says, with the F id beside each finding, and, beside a fix findings.md marks "no proof in the repository", the order to commit no test or other proof of the hole and to keep it outside the repository. One task for each area, or more where an area is large and its files separate, the tasks touching different files and none able to break another's test command half-way, all in the first milestone; generated files every area changes are changed by one task in a milestone after the fixes. The backlog's closures are no task of the plan: they are written once the wave's review has passed (stages/review.md). A light wave's plan is a few lines: one task and one worker for all its fixes, a commit for each, which closes that fix's backlog row and corrects the pages it made false too, and names to you any in another repository, which you tell the person of, to be corrected once the fix is live and on their yes. A charter's lines settle what a brainstorm would have; the first wave's plan sets the commit convention and later waves keep it. There are no approved examples. Then have a probe check the plan as "Check it" says, with the wave's fixes in findings.md in place of spec.md; a light wave's plan needs none, so compare it with the recipes yourself.
7. Record the tasks as above, with `--wave <n>` on each command, then:

```
lcw stage Build --wave <n>
lcw checkpoint "wave <n>: Build, read stages/build.md and launch its milestone 1, all its tasks together: T1, T2, ...; <each other open wave and where it stands>"
```

and do as it says (SKILL.md, Compaction). In the stages that follow, plan.md means the wave's plan, and the run's worktree means the wave's.
