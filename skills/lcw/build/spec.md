# Spec

The spec turns the approved intent into a document that agents who were not in the brainstorm can build from.

## What a spec holds

What to build, as the person meant it, and no code: no file names, functions or schemas either, unless they made one part of the intent. All of it comes from brainstorm.md; what you would add goes to the person first, as a reading. Details left to Claude stay out, since Plan decides them.

- **What this is and why.**
- **What matters most**, **What it does not attempt** and **What must never happen**: the approved goals, non-goals and anti-goals. Keep these headings and the person's words, a few to a line, since the pull request copies them into its table. The last holds only what they said, in quotation marks, or a harm that cannot be taken back.
- **Requirements**, numbered R1, R2 and on, each something a reviewer can check, in the ordinary case it must hold in: a "never", "always" or "every" of your own gets built for the rarest one. What it does not attempt gets no number.
- **Scenarios** that show it working.
- **Approved examples**: each mock, transcript or table of answers, what it shows in words, since the blind reviewer sees only this text, and its states by name ("empty", "disk full"), each with its file in `artifacts/`. An approved example is the design: where the build differs from it, the build is fixed.
- **Known limits**, and the **readings** the person approved.

## Writing it

`lcw set health="writing the spec"`. Write spec.md in the run folder from brainstorm.md, then `lcw set spec.requirements=<n> spec.scenarios=<n>`.

## The blind review

Launch the spec-reviewer with the path of spec.md, which it opens itself, and nothing else: no summary and no hint, since the review shows whether the text alone carries the intent. Describe it as "Read the spec cold and explain it back".

```
lcw set health="a blind reviewer is explaining the spec back" 'blindReview.now={"reviewer":1}'
```

At the same time launch the probes `stages/plan.md` lists, and add each answer with its sources to map.md in the run folder.

You hold the brainstorm, so you judge: the review passes when the explanation matches what the person meant. Every fresh reviewer has doubts; act on one only where its two readings would build different things and the spec does not decide. Where the explanation misses the intent, fix the spec there and give it to a new reviewer, who has read no earlier version. Record each round, the whole list each time:

```
lcw set 'blindReview.done=[{"reviewer":1,"caught":"row cap fixed"}]' 'blindReview.now={"reviewer":2}'
```

When one passes: `lcw set blindReview.passed=true blindReview.now=null`.

## The feasibility review

Can it be built at all? Ask for this review when something rests on a thing nobody has tried, a measured limit, or two promises that pull against each other. Otherwise `lcw set feasibility.status=not-asked`.

To ask, `lcw set feasibility.status=running health="checking it can be built"` and launch the feasibility-reviewer with the paths of spec.md and the repository, and the facts the probes established, with their sources, to take as given. It gives each requirement a verdict:

- **can with a limit**, or **could not test**: write it in the known limits. That needs a new blind review only if it changes what is built.
- **cannot**: if the spec asks for more than the intent does, fix the spec and review it again. If the intent itself cannot be built, `lcw set feasibility.status=cannot` and go back to `build/brainstorm.md`, whose end says how.

Meanwhile draft plan.md from the spec and map.md, and if a foundation in it deserves the advisor, ask now; the ledger gets its agent id, what you asked and what you took from the answer. Record tasks and make the worktree after the verdicts, which may change the draft; tell an advisor still reading it.

When it passes, `lcw set feasibility.status=passed feasibility.limits=<n>`, and tell the person each limit in a line, since the status bar does not show them.

## Approved

The spec is approved once its reviews pass, without the person. Record each requirement for Review, then move on:

```
lcw req add R1 "<short name>"
lcw ledger "spec approved: blind review passed on round <n>, feasibility <passed with <n> limits | not asked: <reason>>"
lcw stage Plan
lcw checkpoint "Plan: read the stage's files, settle plan.md against any review limits and advisor answer, and record its tasks"
```
