# Plan: a Build's own

## Who writes it

An agent with fresh eyes writes plan.md, and you own it. Launch the planner once you have checked the spec, beside the blind reviewer (`build/spec.md`), with the paths of the run folder, the repository, `stages/plan.md`, this file and `models.md`, what the other open runs here have taken (`lcw scope` lists them), and whether the repository is public; nothing of what you would plan. It reads the spec, the brainstorm and the code itself, and reports what it decided and what needs an answer.

For a plan of a few tasks you may write it yourself, from map.md, which Spec's probes filled. Send more only for what it leaves open.

In a shared repository, say which area this run takes (`lcw scope`).

## What a Build's plan also holds

Each detail brainstorm.md leaves to Claude, decided by what serves the intent and written in the task it touches.

**How each approved example is reached**, if the spec lists any, so that Review can compare the real thing with it: the repository's own way to run with sample data (an end-to-end harness, a mock server, fixtures, a command with sample input), the window size a mock shows, and the steps to each state. Sample data that does not exist yet is part of a task. A state that needs a live service, a real account or a real failure is marked "not compared", with why; the pull request will say so.

**What GitHub's checks do.** Only a public repository counts as having them, since there they run free. Record the jobs that run the tests, by name, and whether each works now, on the default branch and on recent pull requests, judged job by job and not by a run's overall colour; what they leave out, such as a job that skips draft pull requests; and what else those workflows do, such as publishing or previews. The jobs that work run the suites on the final head (`build/review.md`). One that does not work counts as left out, and its suite runs here.

## Check it

The plan is yours: the workers do what it says, and you answer for it. A draft read through reads well, so compare:

- **Each requirement and scenario has a task that builds it**, and each approved state a way to reach it. Each "must never happen" is written in the task it could happen in.
- **Each task is needed by the spec.** One that is not goes.
- **It holds up in the code.** Have a probe (Sonnet, medium) look at the two or three places it leans on hardest, and say whether they are as the plan has them.
- **Each task can be handed over.** Would a worker who sees only its brief build the right thing? No two tasks of a milestone own the same file, or can break each other's test command half-way.
- **What the planner decided or left open.** Settle each from the brainstorm: you know what the person cares about, and it does not.

Put small things right yourself; send a wrong shape, or a requirement no task serves, back to the planner with the reason. Settle the draft against the feasibility review's limits, and the advisor's answer if the ledger shows one was asked. Then `lcw ledger "plan checked against the spec: <what was changed>; left open by the planner: <how each was settled>"`, and a `check:` line for each detail left to Claude.

With the plan checked and its tasks recorded:

```
lcw worktree
lcw stage Build
lcw checkpoint "Build: read its stage files and launch milestone 1, all its tasks together: T1, T2, ..."
```
