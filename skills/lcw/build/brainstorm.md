# Brainstorm

The person has said what they want, or asked whether it could be done. Find out what they really mean: everything later is built from what you capture now, and after this you build alone.

## Before the first question

**Can the repository ship?** Check that it is a git repository (a run needs one; if it is not, offer to create it), that it has a GitHub remote `gh` can push to (`git remote -v`, `gh auth status`), and whether it is public (`gh repo view --json visibility`: with no remote it is not; otherwise only `PRIVATE` counts as private). Write which it is at the top of brainstorm.md, and tell the person now what it means for the end: "There is no GitHub remote, so I will leave you a branch instead of a draft pull request."

**What did earlier runs decide?** The person should not have to say anything twice. If `lcw runs` lists others, give a probe (Sonnet, medium) the folders of the five most recent and of any whose title bears on this request. It reads each one's brainstorm.md, spec.md and ledger.md, or a sweep's charter.md and parked.md, and reports in under forty lines:

- what the person asked for and why, what they decided, turned down or said must never happen, in their own words where the record has them, and what they care about run after run;
- how each run ended: left as a draft, merged, or merged and deployed, and how long after it finished (state.json has the pull request and `finishedAt`; `gh pr view <url> --json state,mergedAt` has the rest; a deploy counts only where a record shows it);
- what was parked, limited or left unfinished that this request touches.

Tell the person in a line or two what you took from it. Play an earlier decision back as a reading they can strike ("last time you chose X because Y; I am taking that to hold here") instead of asking again, and do the same where they usually had you deploy and check the result live after the pull request, saying when: at Ship, after Review. Where they usually had you merge, recommend the Go that covers it (below). What they say now wins; where it goes against an earlier decision, ask which stands.

Take over the person's words, not the rulebook an earlier session built on them, which has been followed as if it were theirs. Write what you took in brainstorm.md under "From earlier runs", with each run's id.

**What must the product never do?** Where a `PRODUCT.md` covers the work, or the person states a lasting "never" about the product, read `when/product.md`.

## Finding what they mean

From their words, work out why they want it, who it is for, what done means, the edge cases and the priorities. Settle three things by name, since the pull request shows them back as a brief table:

- **Goals**: what it is for, and what done means.
- **Non-goals**: what it does not attempt.
- **Anti-goals**: what must never happen. That is something they said themselves, or a harm that cannot be taken back: money, private data, what they cannot get again. A "never" of your own is only a reading, and gets built for the rarest case there is: "the page never jumps" once cost hours of fixes nobody had asked for.

Take one topic at a time and ask as many questions as you need. Your best reading with the alternatives is easier to answer than an open question. Stress-test the options: what each costs, how it breaks, which you would pick and why, and whether the thing should be built at all. A weak idea agreed to now costs a whole run. If they decide against it, write why in brainstorm.md, `lcw stop`, and tell them: a later run reads it.

What you infer and they would notice is a **reading**: play it back as yours, so they can strike it, and say so where it makes the work much larger, such as holding for 500 pages when they showed you 3. What they would not notice, such as which of two sensible refusals applies, goes in brainstorm.md under "Left to Claude", and Plan decides it, with how it is built.

Do not promise a list or other proof "in the pull request": one such promise filled it with a long table. Where they need to trust something they will not check themselves, such as that every removed setting is read by nothing, make it part of the intent and say that Review checks it.

## Show it

People understand what they see, so draw what they would otherwise have to imagine, before you ask the question it answers. The `lcw:visuals` skill says how to draw each picture and put it in front of them.

- **What they will see**: a mock, with your first questions about it, since a picture is quicker to correct than six questions are to answer. Start with a rough direction: two or three key screens, the usual case, one path to click, no edge cases. Once they like it, draw only what they still have to choose, and put the rest in brainstorm.md in words.
- **What they would try**: a clickable prototype made from the product's real buttons, inputs and styles, as a local page opened in their Chrome and not a Claude artifact.
- **A choice**: a few ideas side by side, drawn the same way, each with what it costs, for them to pick from.
- **How it works**: a diagram, with what happens when a step fails.
- **Text or numbers it gives back**: a terminal transcript, a table or a chart.

Pictures other than prototypes are Claude artifacts where you have those tools, else a local page you open for them.

A screen is drawn by one of the three design agents (`SKILL.md` says which): launch it as early, and go on with your other questions while it draws.

A mock of the product follows every `DESIGN.md` that covers the screen, from its folder up to the root, except the blind designer's (`redesign.md`). Where there is none and a look is being settled, you may offer once to write a short one; write it only on their yes.

The brainstorm is not finished until they have approved a direction they saw drawn, where there is anything to look at, and have seen how the parts fit, where there are more than a few. Each picture, transcript or table they approve is an approved example, which Review compares the build with.

## Checking the facts

Test your theories with probes instead of guessing: how the code works today, what exists, whether a thing can be built. Launch them while you talk, several at once, and tell the person when a finding changes the options. Where nobody knows whether something can be built, a probe runs a small real test in a temporary folder or a throwaway copy of the repository, never in the repository itself, where one once left a test.

As facts come in, ask whether this is still a Build, or has turned into a Sweep's separate problems or into a small change. If they picked the shape, the switch is theirs to make. If you did, tell them what it is and why, and `lcw stop` this run. Then `lcw start <name> --title "<one line>" --shape sweep` and carry over what is settled; or say the small change in a short paragraph and wait for their yes.

## Record as you go

Update brainstorm.md in the run folder after each topic, since a compaction can come at any time: what they said, what you agreed, the options rejected and why, what the probes found with its sources, your readings, what is left to Claude and what is open; and for each picture what it shows, its file in `artifacts/` or its link, and what they said and approved. Mark which lines are their words and which are yours, or a later you reads yours as theirs.

Keep the checklist on the status bar current. Each item is a topic of a word or two, and a command replaces the whole list:

```
lcw set 'intent.settled=["why","who for"]' intent.now="what done means" 'intent.next=["edge cases","priorities"]' intent.questionsOpen=3
```

## The playback

First hold brainstorm.md against everything they typed, which `lcw whip words <this session's id>` prints, also after a compaction (the last 60 messages; some words after the id search them all): a wish that never reached it is one nobody after you can miss.

When nothing is open and every probe that could change the intent has reported, play the whole intent back in one message. Before the facts are in, they would be approving a guess.

Open with the question in bold: is this what they want built? Then, short, with a picture or a before-and-after table for what changes:

- the goals, the non-goals and the anti-goals;
- what they do, and never have to do;
- what they will see: each approved example again, a picture by its link or path, a transcript or a table in the message;
- how anyone would know it is finished;
- any page in another repository this makes false, so that their Go covers correcting it;
- your readings, a line each. A playback once held thirty, and one buried in a long list gets approved unread: if the list runs long, move what they would not notice to "Left to Claude". Say how many details you will decide yourself, and that the pull request names any that turns out risky.

A reading or line here that mentions merging or deploying says when: at Ship, after Review.

**Who merges.** Where the person merges their own work, offer two: **Go**, which ends at the draft pull request, and **Go and merge**, which covers three things more, each named in the playback, since that press is their word for them:

- you merge the pull request once Review has passed and the whole suites are green on GitHub;
- a fix for something that shows only once the work is live, you merge the same way;
- where the branch asks for an approval and only that is missing, you merge without it, as an administrator. Never past a check that is red or missing.

It says nothing about deploying, which is a reading of its own. Recommend the one they usually picked. Where other people review the work before it is merged, as at work, or there is no way to push, offer Go alone.

Say that this is the one approval the run needs: from here you go on alone to a draft pull request, or to the merge, and come back only if something they agreed cannot be built as agreed. End with the question again and the three replies:

1. **Go**: build it as played back; with **Go and merge** beside it where you offer that. A yes that does not say merge is the plain Go.
2. **Yes, but**: with the change they want.
3. **Something else**: drop this and pick again.

Just before you send it, `lcw approval` puts the same question in LCW's box above their prompt; the message still carries it, since the box can be hidden. Where they choose who merges: `lcw approval "Go" "Go and merge" --recommend <1|2> --meaning "build it as played back; the second also merges it once Review and GitHub's tests pass, without an approval where only that is missing"`. Any other choice the playback leaves them takes the same form ("Go (a)" "Go (b)"), so settle it before the playback where merging is offered too.

Then send nothing until they answer. If they correct the playback, or something you learn changes it, send it again whole with what changed marked, and run `lcw approval` again.

A press on the box approves the run as a typed reply does. Do not ask in a question dialog: one key press on its preselected answer would approve the whole run. A bare "Something else" from the box means ask what they want instead; then `lcw stop` this run, named for the wrong change, and `lcw start` one for what they pick.

**Already approved in another session.** A run that takes a share of work the person asked for elsewhere needs no second yes. `lcw approval --from <session> "<some of their words>"` prints their whole message and how to record it. If it covers this work, record it, play back which share this is, in their words, with no question, replies or box, and carry on at once. Mocks need no approval of their own then: ask only what neither their words nor that session's run settle.

**When they approve**, write the whole playback into brainstorm.md as they finally approved it, word for word, each correction in place of what it replaced, with the words of their yes under it: the agent that writes the spec was not here and has only that file. Then:

```
lcw ledger "intent approved: <one line>; merging: <the person's | covered by their Go>"
lcw stage Spec
```

## When part of it cannot be built

The feasibility review can find that part of the intent cannot be built, and only the person can change the intent. `lcw stage Brainstorm`, `lcw set health="part of it cannot be built"`, show them the evidence and the alternatives you see, and get the changed intent approved. Put the change into the approved playback in brainstorm.md, in place of what it replaced, and tell the planner if one is at work. Then `lcw stage Spec` and `lcw set blindReview.passed=false feasibility.status=pending`: the spec needs a new blind review, and a feasibility review if worth it.
