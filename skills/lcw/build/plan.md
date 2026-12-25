# Plan: a Build's own

What the plan stands on is in map.md, in the run folder: probes mapped the code during Spec. Send more only for what it leaves open. plan.md may already hold a draft, written while the feasibility review ran: settle it against that review's limits, and the advisor's answer where you asked for one, and carry on from it.

Decide each detail brainstorm.md leaves to you by what serves the intent, record it (`lcw ledger "check: <the decision and why>"`) and write it in the task it touches.

plan.md also holds:

**How each approved example is reached**, if the spec lists any, so that Review can compare the real thing with it: the repository's own way to run with sample data (an end-to-end harness, a mock server, fixtures, a command with sample input), the window size a mock shows, and the steps to each state. Sample data that does not exist yet is part of a task. A state that needs a live service, a real account or a real failure is marked "not compared", with why; the pull request will say so.

**What GitHub's checks do.** Only a public repository counts as having them, since there they run free. Record the jobs that run the tests, by name, and whether each works now, on the default branch and on recent pull requests, judged job by job and not by a run's overall colour; what they leave out, such as a job that skips draft pull requests; and what else those workflows do, such as publishing or previews. The jobs that work run the suites on the final head (`build/review.md`). One that does not work counts as left out, and its suite runs here.

With the plan written and its tasks recorded:

```
lcw worktree
lcw stage Build
lcw checkpoint "Build: read its stage files and launch milestone 1, all its tasks together: T1, T2, ..."
```
