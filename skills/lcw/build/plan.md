# Plan: a Build's own

## Who writes it

An agent with fresh eyes writes plan.md, and you own it. Launch the planner as soon as you have settled what the spec writer left open, beside the spec reviewer (`build/spec.md`), with the paths of the run folder, the repository, `stages/plan.md`, this file and `models.md`, what the other open runs here have taken (`lcw scope` lists them), and whether the repository is public; nothing of what you would plan. It reads the spec and the brainstorm, finds its way through the code, and reports what it decided and what needs an answer.

For a plan of a few tasks you may write it yourself, from map.md, which Spec's probes filled. Send more only for what it leaves open.

In a shared repository, say which area this run takes (`lcw scope`).

## What a Build's plan also holds

Each detail brainstorm.md leaves to Claude, decided by what serves the intent and written in the task it touches.

**How each approved example is reached**, if the spec lists any, so that Review can compare the real thing with it: the repository's own way to run with sample data (an end-to-end harness, a mock server, fixtures, a command with sample input), the window size a mock shows, and the steps to each state. Sample data that does not exist yet is part of a task. A state that needs a live service, a real account or a real failure is marked "not compared", with why; the pull request will say so.

**What GitHub's checks do.** Only a public repository counts as having them, since there they run free. Record the jobs that run the tests, by name, and whether each works now, on the default branch and on recent pull requests, judged job by job and not by a run's overall colour; what they leave out, such as a job that skips draft pull requests; and what else those workflows do, such as publishing or previews. The jobs that work run the suites on the final head (`build/review.md`). One that does not work counts as left out, and its suite runs here.

## Check it

The plan is drafted while the spec's reviews are still out, so settle the draft first: against the limits of the feasibility review and the advisor's answer, where either was asked, and against the planner's report. What it decided or left open you settle from the brainstorm: you know what the person cares about, and neither agent does. The probe that checks the plan (`stages/plan.md`) starts only then, with the spec approved and the planner done with what you sent it: one sent earlier compares a plan and a spec that still change after it.

Put small things it finds right yourself; send a wrong shape, or a requirement no task serves, back to the planner with the reason. Then `lcw ledger "plan checked against the spec by <the probe's agent id>: <what was changed>; left open by the planner: <how each was settled>"`, and a `check:` line for each detail left to Claude.

With the plan checked and its tasks recorded:

```
lcw worktree
lcw stage Build
lcw checkpoint "Build: read its stage files and launch milestone 1, all its tasks together: T1, T2, ..."
```
