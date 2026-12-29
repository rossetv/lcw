# Plan

You settle how the work is done, without asking the person: plan the simplest build that gives what they asked for today.

## What the plan stands on

Whoever writes the plan finds these out first, with probes sent all at once for what is not known yet. The planner finds the first of them itself, as its own file says, since the plan rests on it:

- the code the change touches and where its seams are;
- the existing tests that touch what changes: search all of them, the end-to-end ones too, for each selector, id, route, name, file and word on the screen that the change alters or removes. In run after run, tests nobody had looked for turned GitHub's checks red after Review;
- what GitHub's checks do (below);
- how it is built and tested: for each suite its command, the command that runs a part of it (by file, name or pattern), and how long the whole takes where a past CI run, an earlier run's ledger or the repository says. Nobody runs a long suite to time it;
- how the repository writes its commits;
- what each `PRODUCT.md` that covers the files to be changed rules out, where there is one (`when/product.md`);
- the checks it asks for before a pull request (lint, types, formatting, a list in a contributing guide, CLAUDE.md or a gates file), and the git hooks that run checks.

**What GitHub's checks do.** The whole suites run on this machine at the end of Review and again there, in Ship (`stages/review.md`), so find out what will answer there. Only a public repository counts as having checks, since there they run free. Record the jobs that run the tests, by name, and whether each works now, on the default branch and on recent pull requests, judged job by job and not by a run's overall colour; what they leave out, such as a job that skips draft pull requests, or a pull request into another branch than the default one; and what else those workflows do on a push, such as publishing or previews. Name each suite that this machine cannot run, and each that no working job runs.

## How plan.md is written

**Tasks.** A task is something one worker can build and test alone, with a clear edge: the files it owns, its tests and the existing tests it breaks included. A new picture for a document is a task of its own, apart from its page. What is open about it is settled now and written in it, above all where it is risky or changes how something looks: the approach, what the person said must never happen, the approved picture or the exact values, and the test that proves it.

**Milestones.** As much as possible runs side by side, because that is what shortens the run. A milestone is a set of tasks that all run at once: none needs another's result, and no two own the same file, since the workers share one worktree. Nor do two run at once where a half-done edit in one would break the other's test command, as in one Go package. A task that needs another's result or file goes in a later milestone. Milestones run one after another, so have as few as the dependencies allow, each as wide as it can be, up to about ten tasks; split a wider one in two. Each gets a check, a blind review of its code.

**Test commands.** A worker given the repository's own list of checks runs every suite, and so does the next. So each gets a command of its own:

- A task: the test files it owns, by name, and nothing wider. Where one file holds many tests, the runner's own filter picks this task's out (`-k`, `-run`, a name pattern). Only where the runner can run nothing smaller is a whole suite a task's command. A task with nothing to test, such as a document, has "none", and runs no suite instead.
- A milestone: the fast unit tests of the packages its tasks change, and the linter on the same packages where there is one. Its check runs them once, so that a test broken elsewhere in a package shows up before Review. Integration and end-to-end tests run with the whole suites, at the end of Review. Where the tasks change only styling, spacing, copy or comments: the linter, or nothing.

Browser tests run in one engine until the end of Review, the one the work is about or else the repository's main one; the whole suites then run in every one the repository tests in.

**The whole suites in five minutes.** All of them together, every browser included, are to finish within five minutes on this machine, so that running them whole is never a thing to put off. Plan that one run for speed: suites that share no port, database or folder side by side, on most of the machine's cores where all of it takes five minutes or less, and like any suite (below) where it takes longer. Where a past run's record says it does, one task (in a sweep, of the first wave) brings them down, unless another run has taken that on (`lcw scope`): the slowest tests first, by the ways of the `lcw:tests` skill, and by taking out tests that guard nothing or guard what another one does, never one that is red or was in this run. Its reviewer sees, for each test taken out, what still guards the thing, and the pull request says in a line of How how many went. What one task cannot reach you tell the person, as a change of its own.

Tests are to be quick, and run in parallel where they can. Write each command as the repository runs its own tests (its Makefile, package scripts or CI), except for how many workers it starts: several checks share this machine, and one that takes every core (`pytest -n auto`) slows them all. A suite takes about half the cores (`pytest -n 7` on 14, `--maxWorkers=50%`); a few files or packages take two or none, since starting more costs more than the run. Put no time limit around a suite (`timeout 600 ...`): on a busy machine it ends the run near its end, and all of it is done again.

**Shape.** One orchestrator, the main session, with its workers. Where workstreams are so large and separate that one context cannot hold them, each gets orchestrator agents of its own, a fresh one for each milestone so that it starts on a clean context; there, each milestone is checked before the next starts. A very large run may have as many layers as it needs.

**Commit convention.** The repository's own, followed exactly: format, tense, capitals, scopes and language. Where it has none, or mixed styles, Conventional Commits: `<type>(<scope>): <description>`, imperative, lower case, no full stop; the types are feat, fix, refactor, perf, style, test, docs, build, ops and chore; a breaking change adds `!` after the type and a `BREAKING CHANGE:` footer. Either way, one logical change a commit.

**Review groups.** The requirements, split by area for Review: what belongs together goes together, and no reviewer gets more than it can check properly. Its model comes from `models.md`, by what the group's requirements are.

**What plan.md holds:**

- the shape, and the reason for it;
- the milestones in order, each with its tasks (id, title, files owned, test command, requirements served, model and effort by `models.md`, why where it is Opus), its check's model (Sonnet when unsure) and its check command;
- the commit convention, with one example message;
- the existing tests that touch what changes, each with the command that runs it and, where the change breaks it, the task that owns it, so that none is left for the end to find;
- how the whole is tested: each suite with its command, the code it covers, the pattern that runs a part of it, from which every fix's test command is made, how long it takes, and the name of the GitHub job that runs it; how all of them are started together at the end of Review; the repository's checks before a pull request, each with its command; and how a throwaway worktree is made ready to run tests (an install step, files git ignores that the tests need);
- the review groups, each with its requirements and its reviewer's model.

## Check it

You answer for the plan, but do not read it through to check it: a draft read through reads well. Launch a probe (Sonnet, medium) with the paths of plan.md, of the spec or what stands in for it, and of the repository, and ask it to compare and report only what fails, with the line of the plan:

- **Each requirement and scenario has a task that builds it**, and each approved state a way to reach it. Each "must never happen" is written in the task it could happen in.
- **Each task is needed by the spec**, or brings the suites under five minutes.
- **No existing test is left behind.** It searches the tests for what the tasks alter or remove: each hit is in the plan's list, and one that would fail belongs to the task that breaks it.
- **It holds up in the code.** The two or three places the plan leans on hardest are as the plan has them.
- **Each task can be handed over.** A worker who sees only its brief would build the right thing. No two tasks of a milestone own the same file, or can break each other's test command half-way.

## Record it

The card shows the plan from these:

```
lcw task add T1 "<title>" --model sonnet --effort medium
lcw set plan.tasks=20 plan.atOnce=6 'plan.models={"Sonnet":18,"Opus":1,"Haiku":1}'
lcw ledger "shape: one orchestrator, <reason>"
```
