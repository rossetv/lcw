# Brainstorm

The human has said WHAT they want. Your job here is to find out what they really mean. This is the core of LCW: everything after this is built from what you capture now, and after this you build alone.

## First, check the repository can ship

Before the first question, check: is this a git repository (`git rev-parse --show-toplevel`)? Does it have a GitHub remote (`git remote -v`) that `gh` can push to (`gh auth status`)? Is it public (`gh repo view --json visibility`)? With no remote it is not public. Otherwise only `PRIVATE` counts as private: anything else, no answer included, and a remote not on GitHub, is public. Say what you found in one line, now rather than at the end, and write whether it is public at the top of brainstorm.md. For example: "There is no GitHub remote, so at the end I will leave a branch for you instead of a draft pull request." A run needs git for its worktree; if this is not a git repository, say so and offer to create one.

Then `lcw set health="working out what you want"`.

## What earlier runs decided

This repository may have had LCW runs before, and the human should not have to say twice what they already decided. Before your first question, run `lcw runs`. If it lists any run besides this one, launch a probe (Sonnet, medium) with their folders. It reads each run's brainstorm.md, spec.md and ledger.md, and for a sweep its charter.md and parked.md, and reports, in under forty lines:

- what the human asked for, and why;
- what they decided and what they turned down, in their own words where the record has them;
- what they said must never happen;
- what they plainly care about, run after run;
- how each one ended: a pull request left as a draft, merged, or merged and deployed, and how long after the run finished (state.json holds the pull request and `finishedAt`; `gh pr view <url> --json state,mergedAt` says whether and when it was merged; a deploy counts only where a record shows it);
- anything parked, limited or left unfinished that this request touches, and what a charter or a park already settled, so it is not asked again.

With many runs, give it the five most recent and any whose title bears on this request.

Use what comes back:

- Tell the human in a line or two what you took from earlier runs.
- Do not ask again what they have already decided. Play it back as a reading ("last time you chose X because Y; I am taking that to hold here") so they can strike it.
- Where earlier runs show the human had you merge, deploy and check the result live once the pull request was open, play that back as a reading too, so they can strike it.
- If what they ask now goes against an earlier decision, say so and ask which stands.
- Earlier runs are context, not rules. What the human says now wins, and an intent they approved weighs more than one from a run that was stopped.
- Carry over the human's words, not a method a session built on them. A rulebook, a brief or a standard an earlier session wrote, such as how a prototype is made, is that session's own: take the human's words out of it and leave the rest.

Write what you took from them in brainstorm.md under "From earlier runs", with each run's id, so the later stages have it.

## Finding what they mean

Start from their words and work out the intent behind them: why they want it, who it is for, what done means to them, the edge cases, the priorities, what it will leave alone, what must never happen. Three of these are settled by name, since the pull request shows them back as a table: the goals (what it is for, and what done means), the non-goals (what it does not attempt) and the anti-goals (what must never happen). An anti-goal is something they said themselves, or a harm that cannot be taken back: money, private data, what they cannot simply get again. Anything else you would never want is your reading, not a never: a never of your own is built for the rarest case there is, and one of them ("the page never jumps") once took hours of fixes nobody had asked for. Where a reading makes the work much larger, such as holding for 500 pages when they showed you 3, say so when you play it back. Take one topic at a time and ask as many questions as you need; a short question with your best reading and the alternatives is easier to answer than an open one. Stress-test the options: say what each one costs, which you would pick and why, and let them choose. Be the partner SKILL.md describes, here most of all: ask whether it should be built at all, look for what breaks it, and say plainly when an idea is bad and what would be better. Agreeing with a weak idea now costs a whole run later.

Ask only about what the human would notice: what they will see, what it does, what it must never do. A detail they would not notice either way, such as the flavour of a format or which of two sensible refusals applies, is not a question for them: note it in brainstorm.md under "Left to Claude", and Plan decides it.

Do not offer a list, a table or any other proof "in the pull request", in a question, an option or the playback. Where the human needs to trust something they will not check themselves, such as that every removed setting is read by nothing, make that part of the intent and tell them Review checks it. The pull request's table of goals, non-goals and anti-goals is no place for it either: it repeats what they approved, a few words each.

## Show it

People understand what they can see, so show far more than you tell. Whenever the human would otherwise have to imagine something, draw it, and draw it before you ask the question it answers:

- **What they will see:** a mock of the screens, pages, messages or outputs the change adds or alters. Begin with a first look, as the `lcw:visuals` skill describes it: two or three key screens, the usual case, one path to click. Once they like the direction, draw only the screens and states they still have to choose, and put the rest in brainstorm.md in words, for the spec. Where the human would try it rather than only look at it, build a clickable local prototype from the product's real UI elements (its buttons, inputs, styles), not a Claude artifact, so the controls on that path work. Where the output is text or answers rather than a screen, show it as a terminal transcript or a table of inputs and what each gives back. Each one the human approves is an approved example, and Review checks the build against it.
- **How it works:** a diagram of the flow, the states, or who talks to whom, and what happens when a step fails.
- **A choice:** the options side by side, drawn the same way, each with what it costs.
- **Numbers:** a chart, or a table where the exact values matter.

Where the repository has a DESIGN.md at its root, every mock of the product follows it, except in a new look for the whole product. Where it has none and a look is being settled, you may offer once to write one, short; never press for it, and never write it unasked.

Your first questions about anything the human will look at come with a first mock of your best reading. That the answers will change it is the reason to draw it now, not to wait: a picture is quicker to correct than six questions are to answer. A redesign, or a new screen they want options for, gets its first look just as early, from a designer who draws it blind (SKILL.md, "Agents"); your other questions go on while it is drawn.

If the change has anything the human will look at, the brainstorm is not finished until they have approved a direction they saw drawn, not one described to them. If it has more than a few moving parts, it is not finished until they have seen a diagram of how they fit. Load the `lcw:visuals` skill with the Skill tool before you draw anything. It says how to make a picture good to look at, how to build a prototype locally from the product's own UI elements, how small the first one is, and how to put it in front of the human: as a local page for a prototype, or as a Claude artifact where there is one for the other pictures, a local page where there is not.

## Checking the facts

Check your theories with probes rather than guessing: how the code works today, what already exists, whether a thing can be built at all. Launch them while you talk, several at once when they are independent, and tell the human what they found when it changes the options. Leave reading the code to probes: they report. Where it is unknown whether something can be built at all, have a probe (Sonnet, medium) run a small real test outside the repository: in a temporary folder, or in a throwaway copy of the repository when the test has to sit inside the code. A probe never changes the repository.

Keep to WHAT. HOW is yours to decide later, unless the human cares about a particular how; then that is part of the intent and goes in the record.

Where you infer something they did not say and would notice, call it your reading and play it back so they can strike it. What they would not notice is not a reading: it goes under "Left to Claude".

## Record as you go

Keep brainstorm.md in the run folder current after each topic, not at the end; a compaction can come at any time. Write what they said (in their own words where it matters), what you agreed, the options rejected and why, what the probes found, your readings, what is left to Claude, and what is still open. Every picture you showed goes in too: what it shows, its link or path, what they said about it and what they approved. Its files are saved in the run folder's `artifacts/` folder, as is anything else you make to settle the intent; none of it goes in the repository.

Keep the intent checklist on the status bar current. `lcw set` replaces a whole value, so send the full lists each time. The checklist is one row, so each item is one or two words naming a topic (why, who for, what done means, edge cases, priorities), not a finding:

```
lcw set 'intent.settled=["why","who for"]' intent.now="what done means" 'intent.next=["edge cases","priorities"]' intent.questionsOpen=3
```

## Is it still a Build?

Ask again which of the three this is (SKILL.md, Two shapes) each time the probes report, and once more before the playback; not when the brainstorm reopens, since once approved the shape stays.

- A Sweep, when what you are agreeing turns into a list of separate problems, each needing its own proof and its own decision, rather than one change; or when done comes out as "none left".
- A small change, when you can now name everything that will change, nothing is left for the human to settle but a question or two, and it needs no plan.

If it is the wrong shape and you picked it, tell the human in one line which shape it is and why, then change it. For a Sweep: `lcw stop` this run, `lcw start <name> --title "<one line>" --shape sweep` with a name for the sweep (the same name gets `-2` added), read stages/charter.md and start there, carrying over to charter.md what is already settled, so nothing is asked twice. For a small change: `lcw stop` the run, say the change in one short paragraph, and wait for their yes. If the human named a Build, do not change it yourself: say why you think it is the wrong shape and let them decide.

## Ending the brainstorm

Before the playback: mark in brainstorm.md which lines are the person's words and which are yours, so that a later you does not read yours as theirs. Then hold the record against everything they typed, which `lcw whip words <this session's id>` prints, also after a compaction (the last 60 messages; some words after the id search them all): a wish that never reached brainstorm.md is one nobody after you can miss. With other runs open in the repository, say what area this one takes (`lcw scope`, SKILL.md, "Colleagues: other sessions").

When nothing is open and no probe whose answer could change the intent is still running, play the whole intent back in one message. Wait for those probes first: a playback that goes out before the facts are in gets approved on a guess.

Open the message with the question, in bold: is this what they want built? Then, short: what is being built and why (the goals), what it does not attempt (the non-goals), what the human does and never has to do, what must never happen (the anti-goals: their words, or harm that cannot be taken back), what they will see (each example they approved, shown again: a picture by its link or path, a transcript or a table in the message itself), how anyone would know it is finished, any page in another repository it makes false, so that their Go covers putting it right, and your readings, one line each. A reading buried in a long list gets approved unread, so if the list runs long, you are playing back details they would not notice: move those under "Left to Claude", and say in one line how many such details you will decide yourself, and that the pull request will name any that turns out risky. Show what changes as a picture or a before-and-after table rather than in paragraphs. Tell them this is the one approval the run needs: from here the spec is written, checked and built to a draft pull request without them, and you will come back to them only if something they agreed cannot be built as agreed. End with the same question and the three replies they can type:

1. **Go**: build it as played back.
2. **Yes, but**: with the change they want.
3. **Something else**: drop this and pick again.

Just before you send the playback, put the same question in LCW's box above their prompt:

```
lcw approval
```

If Go comes in variants, as when the playback leaves them one choice to make, name each, say what Go builds and which one you recommend: `lcw approval "Go (a)" "Go (b)" --recommend 1 --meaning "build it as played back, with (a) wrapped or (b) short rows on a phone"`. The box draws the recommended one in pink, and the command refuses several Go labels without `--recommend`. Run it again whenever you send the playback again. The box goes once they send anything; a new stage clears it. The box can be hidden (no room, a narrow window, nobody watching), so the message still ends with the question and the three replies.

If they choose something else, the run you started is named for the wrong change: `lcw stop` it, then `lcw start` a new run named for what they pick, and carry on the brainstorm there.

A typed reply counts, a number or their own words, because typing it is a deliberate answer. So does a press on LCW's box, which sends Go or Something else as their reply at once; Yes, but waits in their prompt for the change they type. A Something else sent from the box says no more than that: ask what they want instead. Never put the approval in a question dialog, where one key press on a preselected answer would approve the whole run.

A run started only to take a share of work the person already asked for in another session needs no approval of its own: its playback says which share, in their words from there, and `lcw approval --from <session> "<some of their words>"` prints the whole message those words stand in, with the question it answered. If it covers this work, the same command with `--for "<the share, as you understand it>"` records it as the approval, and the run carries on at once, without waiting for an answer. For anything their words do not cover, ask as always; `lcw approval` also takes a mistaken record back. Once it is recorded, leave out the question, the three replies and the box described here: `lcw approval` would take the record back and ask the person again. Nor does it need a mock's approval: ask only what neither their words nor that session's run settle.

Once you have asked, send nothing else until they answer. If something you learn meanwhile changes the playback, send the whole playback again with what changed marked, not a note beside the old one.

If they correct something, fix it, play back what changed, and ask again. When they approve, write the whole playback into brainstorm.md as they finally approved it, word for word, each correction in place of what it replaced, with their approval under it: the agent that writes the spec was not here and has only that file. Then:

```
lcw ledger "intent approved: <one line>"
lcw stage Spec
```

and read stages/spec.md.

## When the brainstorm reopens

A feasibility review can find that part of the intent cannot be built. Only the human can change the intent, so come back: `lcw stage Brainstorm` and `lcw set health="part of it cannot be built"`. Tell them what cannot be built and the evidence, offer the alternatives you see, agree the changed intent, and get their approval. Put the change into the approved playback in brainstorm.md, in place of what it replaced, and tell the planner if one is at work. Then go back to Spec: a new blind review, and a feasibility review if worth it: `lcw set blindReview.passed=false feasibility.status=pending`.
