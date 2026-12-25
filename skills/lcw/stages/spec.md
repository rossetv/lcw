# Spec

The spec is the agreed intent translated into a document that agents who were never in the brainstorm can build from. It says WHAT, never HOW: no code, and no file names, functions or schemas unless the human made them part of the intent.

## Write it

`lcw set health="writing the spec"`. Write spec.md in the run folder from brainstorm.md. A shape that works: what this is and why; what matters most; numbered requirements (R1, R2, ...), each one something a reviewer can check; scenarios that show it working; what it does not attempt; what must never happen; known limits; and the readings the human approved in the playback. "What matters most", "What it does not attempt" and "What must never happen" are the goals, non-goals and anti-goals the human approved: keep those headings and the human's words, a few words a line, since the pull request copies them into its Scope table. Under "What must never happen" goes only what the human said, in quotation marks, or a harm that cannot be taken back, and no requirement says never, always or every on your own account: say the ordinary case it must hold in. The spec adds nothing they did not say or see played back; what you would add goes to them as a reading before Go, or not at all. What it does not attempt limits the work and is not a requirement, so it gets no number and no feasibility verdict. The details brainstorm.md leaves to Claude are not requirements: leave them out, since Plan decides them. Where an approved mock or diagram carries part of the intent, say in words what it shows and name its file in the `artifacts/` folder: the blind reviewer gets only this text, so a spec that leans on a picture it cannot see has said it badly. For each approved example (a mock, a terminal transcript, a table of answers), list its states by name (for example "empty", "three uploads", "disk full"), each with its file in `artifacts/`: Review compares the built thing with each one. Then `lcw set spec.requirements=<n> spec.scenarios=<n>`.

## Blind review

Launch the probes stages/plan.md asks for to map the code at the same time as the blind reviewer: they need only the brainstorm, not the spec's final wording, and Plan then starts with its map ready. As each reports, add its answer, with its sources, to map.md in the run folder.

Launch the blind-reviewer agent with the path of spec.md in its prompt and nothing else: no brainstorm, no summary, no hint of what you hope it finds. It opens that one file itself and reads no other. Describe it as "Read the spec cold and explain it back". Record it: `lcw set health="a blind reviewer is explaining the spec back" 'blindReview.now={"reviewer":1}'`.

Then judge, holding the whole brainstorm: does its explanation match what the human meant? The review passes when it does. Judge by the explanation, not by the doubts. A fresh reviewer always lists doubts, and treating them as the test becomes an endless nitpick loop. The doubts are advice: act only on one whose two readings would make a builder build different things, where the spec does not decide between them.

If the explanation misses or misstates the intent, the spec said it badly: fix the spec there, and give the new spec to a new blind reviewer, never one that has read an earlier version. Record each round; `lcw set` replaces the whole list:

```
lcw set 'blindReview.done=[{"reviewer":1,"caught":"row cap fixed"}]' 'blindReview.now={"reviewer":2}'
```

When a review passes: `lcw set blindReview.passed=true blindReview.now=null`.

## Feasibility review

Worth asking for when something rests on a thing nobody has tried, a measured limit, or two promises that pull against each other. Otherwise `lcw set feasibility.status=not-asked` and go to Approved.

To ask, launch a fresh feasibility-reviewer agent, not the one that wrote the spec. Give it the path of spec.md and of the repository, and the facts the brainstorm's probes established, copied from brainstorm.md with their sources, as evidence it may take as given. Ask for a verdict on every requirement. `lcw set feasibility.status=running health="checking it can be built"`.

While it runs, draft the plan: read stages/plan.md and write plan.md from the spec and map.md. Where you would consult the advisor on a foundation (SKILL.md, The advisor), give it the draft now, so both answers come in together, and write it down: `lcw ledger "plan drafted; advisor <its agent id> asked about <what>"`, and `lcw ledger "advisor answered: <what you took from it>"` when it does. Record no task and make no worktree yet: a "cannot", or a limit that changes a task, corrects the draft first, and an advisor still reading it is told.

Each requirement gets one of four verdicts:

- **can**: nothing to do.
- **can with a limit**, or **could not test**: write it into the spec's known limits, in plain words.
- **cannot**: if the spec asks for more than the intent does, the spec said it badly; fix it and review again. If the intent cannot be built, only the human can change it: `lcw set feasibility.status=cannot` and go back to stages/brainstorm.md, "When the brainstorm reopens".

Count a reason only if it is real. A written-in limit needs no new blind review unless it changes what is built.

When it passes: `lcw set feasibility.status=passed feasibility.limits=<n>`. The status bar cannot show this, so tell the human it passed, one line per limit.

## Approved

With the blind review passed, and the feasibility review if asked for, the spec is approved without the human's sign-off. Record each requirement for Review:

```
lcw req add R1 "<short name>"
```

Then:

```
lcw ledger "spec approved: blind review passed on round <n>, feasibility <passed with <n> limits | not asked: <reason>>"
lcw stage Plan
lcw checkpoint "Plan: read stages/plan.md, settle plan.md against any review limits and advisor answer, and record its tasks"
```

and do as it says (SKILL.md, Compaction).
