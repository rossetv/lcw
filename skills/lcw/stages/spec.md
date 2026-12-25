# Spec

The spec is the agreed intent translated into a document that agents who were never in the brainstorm can build from. It says WHAT, never HOW: no code, and no file names, functions or schemas unless the human made them part of the intent.

## Who writes it

`lcw set health="writing the spec"`. An agent that was not in the brainstorm writes it, and you own it. Launch the spec-writer with the path of the run folder and of this file, and nothing of the conversation: no summary and no hint, since what the record lacks is what it is there to find. brainstorm.md has to hold the approved playback word for word first (stages/brainstorm.md). It writes spec.md and reports what the record left open. For a spec of a few requirements you may write it yourself; the reviews are the same.

## What it holds

A shape that works: what this is and why; what matters most; numbered requirements (R1, R2, ...), each one something a reviewer can check; scenarios that show it working; what it does not attempt; what must never happen; known limits; and the readings the human approved in the playback. "What matters most", "What it does not attempt" and "What must never happen" are the goals, non-goals and anti-goals the human approved: keep those headings and the human's words, a few words a line, since the pull request copies them into its Scope table. Under "What must never happen" goes only what the human said, in quotation marks, or a harm that cannot be taken back, and no requirement says never, always or every on your own account: say the ordinary case it must hold in. The spec adds nothing they did not say or see played back; what you would add goes to them as a reading before Go, or not at all. What it does not attempt limits the work and is not a requirement, so it gets no number and no feasibility verdict. The details brainstorm.md leaves to Claude are not requirements: leave them out, since Plan decides them. Where an approved mock or diagram carries part of the intent, say in words what it shows and name its file in the `artifacts/` folder: the blind reviewer explains it from this text alone, so a spec that leans on a picture it cannot see has said it badly. For each approved example (a mock, a terminal transcript, a table of answers), list its states by name (for example "empty", "three uploads", "disk full"), each with its file in `artifacts/`: Review compares the built thing with each one.

## What the writer left open

Do not read the spec through: reviewers compare it, below, and a draft read through reads well. Read the writer's report, and settle each point it left open from the conversation, which the writer did not have. Write the answer into brainstorm.md as well as the spec, since the record lacked it. Where the person never settled it, keep the reading closest to their words, mark it in the spec as not confirmed, and record it: `lcw ledger "check: <the reading and why>"`.

```
lcw ledger "spec written; left open by the writer: <how each was settled>"
lcw set spec.requirements=<n> spec.scenarios=<n>
```

Then launch together, in the same turn: the blind reviewer, the planner (stages/plan.md, "Who writes it"), and the feasibility reviewer where it is worth asking. None waits for another. Whatever then changes in the spec, send it to the planner in a line. Where you will plan yourself, launch the probes that map the code instead of the planner, and add each one's answer, with its sources, to map.md in the run folder.

## Blind review

Launch the blind-reviewer agent with two paths in its prompt and nothing else, spec.md's and brainstorm.md's: no summary, no hint of what you hope it finds. It reads the spec alone and writes its explanation, and only then opens the record and compares the two. Describe it as "Read the spec cold, then compare it with the playback". Record it: `lcw set health="a blind reviewer is explaining the spec back" 'blindReview.now={"reviewer":1}'`.

Then judge its report, holding the whole brainstorm:

- **The explanation.** Does it match what the human meant? The review passes when it does. Judge by the explanation, not by the doubts. A fresh reviewer always lists doubts, and treating them as the test becomes an endless nitpick loop. The doubts are advice: act only on one whose two readings would make a builder build different things, where the spec does not decide between them.
- **What is missing.** Put each approved point that nothing carries into the spec. Something they asked for, and did not later drop, that the playback lacked goes into the spec and brainstorm.md, and you tell them so in a line, without waiting for an answer: they approved a playback that did not say it.
- **What rests on nothing.** Take it out, unless it is a reading you kept above, an approved picture shows it, which the reviewer does not open, or you know from the conversation what it rests on; then write that into brainstorm.md.

Put small things right yourself; send a structural miss (a goal left out, a requirement that says how) back to the writer, saying what is missing and not how to word it. A point put in or taken out this way needs no new round, though it changes what is built and the explanation lacked it: read the changed lines yourself.

If the explanation misses or misstates something the spec does say, the spec said it badly: fix the spec there, and launch a new blind reviewer with the same two paths, never one that has read an earlier version. A line made plainer for a doubt, after a review that passed, needs no new one unless it changes what is built. Record each round; `lcw set` replaces the whole list:

```
lcw set 'blindReview.done=[{"reviewer":1,"caught":"row cap fixed"}]' 'blindReview.now={"reviewer":2}'
```

When a review passes: `lcw set blindReview.passed=true blindReview.now=null`.

## Feasibility review

Worth asking for when something rests on a thing nobody has tried, a measured limit, or two promises that pull against each other. Otherwise `lcw set feasibility.status=not-asked` and go to Approved.

To ask, launch a fresh feasibility-reviewer agent beside the blind reviewer, not the one that wrote the spec. Give it the path of spec.md and of the repository, and the facts the brainstorm's probes established, copied from brainstorm.md with their sources, as evidence it may take as given. Ask for a verdict on every requirement. `lcw set feasibility.status=running health="checking it can be built"`.

While it runs, the planner drafts, or you do where you plan yourself. Once there is a draft, and where you would consult the advisor on a foundation (SKILL.md, The advisor), give it the draft now, so both answers come in together, and write it down: `lcw ledger "plan drafted; advisor <its agent id> asked about <what>"`, and `lcw ledger "advisor answered: <what you took from it>"` when it does. Record no task and make no worktree yet: a "cannot", or a limit that changes a task, corrects the draft first, and an advisor still reading it is told.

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
lcw ledger "spec approved: blind review passed on round <n>, <what its comparison found and is settled>, feasibility <passed with <n> limits | not asked: <reason>>"
lcw stage Plan
lcw checkpoint "Plan: read stages/plan.md, have a probe check plan.md (planner <its agent id>: <still writing | reported>, what it decided and left open: <...>), settle it against any review limits and advisor answer, and record its tasks"
```

and do as it says (SKILL.md, Compaction).
