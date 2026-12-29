# From asking to a pull request

Claude picks one of three ways from what you ask: a small change, a Build for one large change, or a Sweep for an open goal such as "find and fix the bugs in the checkout". If you say which you want, that wins.

## A small change

Claude says what it would change, and changes nothing until you say yes, unless your request already said exactly what to change. An agent that did not write the change reads it before it is published. If the job grows past what you agreed, it becomes a Build or a Sweep.

## A Build

<p align="center"><img src="pictures/build.svg" width="830" alt="A Build from top to bottom. You and Claude talk it through, it plays the whole intent back, and you approve once; one agent then writes the spec, another reads it cold and a third plans, workers build each milestone side by side while the one before gets a single code review, and fresh reviewers compare the result with what you approved, and a reviewer reads each fix. If one thing you asked for still fails you choose, keep going or take it out; every fault found in your change is fixed and all your tests pass on your computer, and only then is anything pushed: it ends in one draft pull request, on which GitHub runs all your tests again before you merge it."></p>

Where you merge your own work, you can press "Go and merge" instead of "Go". Claude then merges the pull request once its review and GitHub's tests have passed. If only an approval is missing, it merges without it, as an administrator; a red or missing check it never goes past.

After your "Go", Claude comes back to you if something cannot be built as agreed, or needs something only you can give, such as a credential. Ideas that go beyond what you agreed are offered to you, not built.

A defect from before your change is fixed only if you say so, if your change made it worse, or if it keeps what you asked for from working. The pull request names it, unless it is a security hole in a public repository: that you are told in the conversation.

Nothing of a run is pushed, merged or deployed before its review has passed. So "merge it when it is ready" means at the end; give something urgent to another session, as a small change of its own. What can only be measured on GitHub may be tried there earlier, on a throwaway branch with none of the run's work in it.

A Build ends in one pull request, and every fault Claude knows of, small ones too, is fixed before it tells you that it is ready. A second one comes only for something that shows once the change is live.

Your whole test suites run once on your computer, at the end of the review, and again on GitHub, on the pull request. Claude aims to keep them under five minutes, and takes out tests that guard nothing. A test that fails is never put down to chance: Claude looks for what made it fail and corrects that.

## A Sweep

<p align="center"><img src="pictures/sweep.svg" width="830" alt="A Sweep, from top to bottom. You agree a charter: the goals, what it must not touch, when it stops and how its pull requests arrive, and say “Go” once; if LCW is to merge on checks run on your computer, they run once before any fix. Agents then hunt for problems, each one with a recipe is sorted to Fix, Park or Drop, and the fixes go through plan, build, review and ship in waves side by side, until a round finds nothing to fix. The work arrives as a draft for each wave, as pull requests LCW merges when they meet your criteria, or as one draft at the end."></p>

Parked problems that a short answer would settle are asked in a box, which you can answer whenever you like. Anything new you ask for gets a wave of its own.

The charter can name an earlier end, such as a number of fixes or a share of your week.

### How the pull requests arrive

You choose in the charter: a draft for each wave, one draft at the end, or pull requests that LCW merges as it goes, on the criteria you give.

- A draft for each wave, and merging as it goes, need merge commits turned on in the repository.
- Without a GitHub remote, the work arrives at the end, as a branch.
- A check you name on GitHub counts only once a second look, a few seconds later, shows the same.

## In both

- A run works on a branch in a worktree of its own, so you can keep working in your checkout.
- A run that stops at your [usage mark](billing.md) carries on by itself: after the week resets or, on an API key, once your spend is below the mark again.
- A fix is the smallest change that takes the problem away. A change also corrects the pages and pictures it made false, in the same push.

What you can say while it works is in [Using LCW](using-it.md#what-you-can-say).

### What your product must never do

A `PRODUCT.md` is optional. It says what a product is and what it must never do, in your own words, in under a page:

```
A notes app for one person.
It stores text.
It never stores voice or audio.
```

Claude and its agents read it before they plan or change anything, with a run or without, and every reviewer checks the work against it. Its meaning counts, not only its words. What it does not mention is open. It can stop work, never order it, and only your yes changes it.

Ask for voice memos here and Claude shows you the last line and what it would become, "It stores voice memos, and no other audio.", and builds none of them until you answer. On a yes the line changes first; on a no the file stands. A pull request that changes a line shows it before and after.

`PRODUCT.md` and `DESIGN.md` work in subfolders too. A file covers its folder and everything below. The files above the work apply together, and where two contradict each other the closer one wins. What counts is where the work is, not where you opened the session. Say the root, `chat/` and `wallet/` each have a `PRODUCT.md`:

| Work in | Obeys |
|---|---|
| `chat/voice/` | `chat/PRODUCT.md` and the root's |
| `wallet/` | `wallet/PRODUCT.md` and the root's |
| `archive/`, with no file of its own | the root's only |

Where `PRODUCT.md` and `DESIGN.md` disagree, `PRODUCT.md` wins.

Instructions and reviews hold all this, and no code blocks a breach. Claude Code without LCW sees the file only if your `CLAUDE.md` mentions it. A session that edits it is reminded that the change needs your yes, though not on Windows.

### When there is a screen to design

<p align="center"><img src="pictures/design.svg" width="830" alt="Three agents draw screens, and your words decide which. Ask for something new and the designer adds it in the style you have; ask for something better and the design polisher improves what is there, both after looking at today’s page; ask for a complete redesign and the blind designer starts over without being shown it. You then see pictures and say yes, and the ui-worker builds exactly what was drawn; in a Sweep, your yes to the charter covers a fix that keeps the design."></p>

A `DESIGN.md` is optional too. It covers its folder, so one meant for the whole repository goes at the root. Claude follows it, except in a complete redesign, and changes it only with your yes. Picking one of the redesigns is that yes. A complete redesign still keeps to `PRODUCT.md`.
