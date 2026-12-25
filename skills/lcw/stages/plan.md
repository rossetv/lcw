# Plan

You settle how the work is done, without asking the person: plan the simplest build that gives what they asked for today.

Say which area this run takes (`lcw scope`).

## What the plan stands on

Send probes, all at once, for what is not known yet:

- the code the change touches and where its seams are;
- how it is built and tested: for each suite its command, the command that runs a part of it (by file, name or pattern), and how long the whole takes where a past CI run, an earlier run's ledger or the repository says. Nobody runs a long suite to time it;
- how the repository writes its commits;
- the checks it asks for before a pull request (lint, types, formatting, a list in a contributing guide, CLAUDE.md or a gates file), and the git hooks that run checks.

## How plan.md is written

**Tasks.** A task is something one worker can build and test alone, with a clear edge: the files it owns, its tests included. Its model and effort come from `models.md`. What is open about it is settled now and written in it, above all where it is risky or changes how something looks: the approach, what the person said must never happen, the approved picture or the exact values, and the test that proves it. A task that stays on Opus says why in a few words.

**Milestones.** As much as possible runs side by side, because that is what shortens the run. A milestone is a set of tasks that all run at once: none needs another's result, and no two own the same file, since the workers share one worktree. A task that needs another's result or file goes in a later milestone. Milestones run one after another, so have as few as the dependencies allow, each as wide as it can be, up to about ten tasks; split a wider one in two.

**Each milestone's check** is a blind review of its code by the code-reviewer. It is on Opus where the code changes what people see or use, or where a miss costs money, security or what the person cannot simply get again; otherwise, or when unsure, on Sonnet.

**Test commands.** A worker given the repository's own list of checks runs every suite, and so does the next. So each gets a command of its own:

- A task: the test files it owns, by name, and nothing wider. Where one file holds many tests, the runner's own filter picks this task's out (`-k`, `-run`, a name pattern). Only where the runner can run nothing smaller is a whole suite a task's command. A task with nothing to test, such as a document, has "none", and runs no suite instead.
- A milestone: the fast unit tests of the packages its tasks change, and the linter on the same packages where there is one. Its check runs them once, so that a test broken elsewhere in a package shows up before Review. Integration tests, end-to-end tests and whole suites are Review's. Where the tasks change only styling, spacing, copy or comments: the linter, or nothing.

Tests are to be quick, and run in parallel where they can. Write each command as the repository runs its own tests (its Makefile, package scripts or CI), except for how many workers it starts: several checks share this machine, and one that takes every core (`pytest -n auto`) slows them all. A suite takes about half the cores (`pytest -n 7` on 14, `--maxWorkers=50%`); a few files or packages take two or none, since starting more costs more than the run. Put no time limit around a suite (`timeout 600 ...`): on a busy machine it ends the run near its end, and all of it is done again.

**Shape.** One orchestrator, the main session, with its workers. Where workstreams are so large and separate that one context cannot hold them, each gets orchestrator agents of its own, a fresh one for each milestone so that it starts on a clean context; there, each milestone is checked before the next starts. A very large run may have as many layers as it needs.

**Commit convention.** The repository's own, followed exactly: format, tense, capitals, scopes and language. Where it has none, or mixed styles, Conventional Commits: `<type>(<scope>): <description>`, imperative, lower case, no full stop; the types are feat, fix, refactor, perf, style, test, docs, build, ops and chore; a breaking change adds `!` after the type and a `BREAKING CHANGE:` footer. Either way, one logical change a commit.

**Review groups.** The requirements, split by area for Review: what belongs together goes together, and no reviewer gets more than it can check properly. Reviewers are Sonnet, high. A group whose requirements are rules about who may do or see what is on Opus: the milestone's check never sees the requirements, so nothing else checks those.

**What plan.md holds:**

- the shape, and the reason for it;
- the milestones in order, each with its tasks (id, title, files owned, test command, requirements served, model, effort, why where it is Opus), its check's model and its check command;
- the commit convention, with one example message;
- how the whole is tested, which is Review's job alone: each suite with its command, the code it covers and the pattern that runs a part of it, from which every fix's test command is made; the repository's checks before a pull request, each with its command; and how a throwaway worktree is made ready to run tests (an install step, files git ignores that the tests need);
- the review groups, each with its requirements and its reviewer's model.

## Record it

The card shows the plan from these:

```
lcw task add T1 "<title>" --model sonnet --effort medium
lcw set plan.tasks=20 plan.atOnce=6 'plan.models={"Sonnet":18,"Opus":1,"Haiku":1}'
lcw ledger "shape: one orchestrator, <reason>"
```
