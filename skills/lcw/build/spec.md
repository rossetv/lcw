# Spec

The spec turns the approved intent into a document that agents who were not in the brainstorm can build from.

## What a spec holds

What to build, as the person meant it, and no code: no file names, functions or schemas either, unless they made one part of the intent. All of it comes from brainstorm.md; what you would add goes to the person first, as a reading. The details brainstorm.md leaves to Claude are not requirements, since Plan decides them: name them in one closing line, "Left to the plan: ...", so that no reader takes them for a gap.

- **What this is and why.**
- **What matters most**, **What it does not attempt** and **What must never happen**: the approved goals, non-goals and anti-goals. Keep these headings and the person's words, a few to a line, since the pull request copies them into its table. In the last, what they said stands in quotation marks.
- **Requirements**, numbered R1, R2 and on, each something a reviewer can check, in the ordinary case it must hold in, with no "never", "always" or "every" of your own. What it does not attempt gets no number.
- **Scenarios** that show it working.
- **Approved examples**: each mock, transcript or table of answers, what it shows in words, since the spec reviewer explains it from this text alone, and its states by name ("empty", "disk full"), each with its file in `artifacts/`.
- **Known limits**, and the **readings** the person approved.

## Who writes it

`lcw set health="writing the spec"`. An agent that was not in the brainstorm writes it, and you own it. Launch the spec-writer with the path of the run folder and of this file, and nothing of the conversation: no summary and no hint, since what the record lacks is what it is there to find. brainstorm.md has to hold the approved playback word for word first (`build/brainstorm.md`). It writes spec.md and reports what the record left open. For a spec of a few requirements you may write it yourself; the reviews are the same.

## What the writer left open

Do not read the spec through: reviewers compare it, and a draft read through reads well. Read the writer's report, and settle each point it left open from the conversation, which the writer did not have. Write the answer into brainstorm.md as well as the spec, since the record lacked it. Where the person never settled it, keep the reading closest to their words, mark it in the spec as not confirmed, and record it: `lcw ledger "check: <the reading and why>"`.

```
lcw ledger "spec written; left open by the writer: <how each was settled>"
lcw set spec.requirements=<n> spec.scenarios=<n>
```

Then launch together, in the same turn, since none waits for another: the spec reviewer, the planner (`build/plan.md`), and the feasibility reviewer where it is worth asking. Whatever then changes in the spec, send it to the planner in a line. Where you will plan yourself, launch probes instead of the planner for what `stages/plan.md` lists, and add each answer with its sources to map.md in the run folder.

## The blind review

Launch the spec-reviewer with two paths, spec.md's and brainstorm.md's, and nothing else: no summary and no hint of what you hope it finds. It explains the spec from its text alone, and only then opens the record and compares the two. Describe it as "Read the spec cold, then compare it with the playback".

```
lcw set health="the spec reviewer is explaining the spec back" 'blindReview.now={"reviewer":1}'
```

You hold the brainstorm, so you judge its report:

- **The explanation.** The review passes when it matches what the person meant. Every fresh reviewer has doubts; act on one only where its two readings would build different things and the spec does not decide. A doubt about something on the "Left to the plan" line goes to the planner, not into the spec.
- **What is missing.** Put each approved point that nothing carries into the spec. Something they asked for, and did not later drop, that the playback lacked goes into the spec and brainstorm.md, and you tell them so in a line, without waiting for an answer: they approved a playback that did not say it.
- **What rests on nothing.** Take it out, unless it is a reading you kept above, an approved picture shows it, which the reviewer does not open, or you know from the conversation what it rests on; then write that into brainstorm.md.

Put small things right yourself. Send a structural miss (a goal left out, a requirement that says how) back to the writer, saying what is missing and not how to word it. A point put in or taken out this way needs no new round, though it changes what is built and the explanation lacked it: read the changed lines yourself.

Where the explanation misses or misstates something the spec does say, the spec said it badly: fix it there and launch a new reviewer, who has read no earlier version, with the same two paths. A line made plainer for a doubt, after a review that passed, needs no new one unless it changes what is built. Record each round, the whole list each time:

```
lcw set 'blindReview.done=[{"reviewer":1,"caught":"row cap fixed"}]' 'blindReview.now={"reviewer":2}'
```

When one passes: `lcw set blindReview.passed=true blindReview.now=null`.

## The feasibility review

Can it be built at all? Ask for this review when something rests on a thing nobody has tried, a measured limit, or two promises that pull against each other. Otherwise `lcw set feasibility.status=not-asked`.

To ask, `lcw set feasibility.status=running health="checking it can be built"` and launch the feasibility-reviewer, beside the spec reviewer, with the paths of spec.md and the repository, and the facts the probes established, with their sources, to take as given. It gives each requirement a verdict:

- **can with a limit**, or **could not test**: write it in the known limits. That needs a new blind review only if it changes what is built.
- **cannot**: if the spec asks for more than the intent does, fix the spec and review it again. If the intent itself cannot be built, `lcw set feasibility.status=cannot` and go back to `build/brainstorm.md`, whose end says how.

Meanwhile the planner drafts, or you do from the spec and map.md where you plan yourself. Once the planner has reported, or your own draft is done, and if a foundation in it deserves the advisor, ask now, so that both answers come in together; the ledger gets its agent id, what you asked and what you took from the answer. Record tasks and make the worktree after the verdicts, which may change the draft; tell an advisor still reading it.

When it passes, `lcw set feasibility.status=passed feasibility.limits=<n>`, and tell the person each limit in a line, since the status bar does not show them.

## Approved

Once its reviews pass, record each requirement for Review and move on:

```
lcw req add R1 "<short name>"
lcw ledger "spec approved: blind review passed on round <n>, <what its comparison found and is settled>, feasibility <passed with <n> limits | not asked: <reason>>"
lcw stage Plan
lcw checkpoint "Plan: read the stage's files, settle plan.md (planner <its agent id>: <still writing | reported>, what it decided and left open: <...>) against any review limits and advisor answer, then have a probe check it, and record its tasks"
```
