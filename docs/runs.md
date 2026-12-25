# From asking to a pull request

Claude picks one of three ways from what you ask: a small change, a Build for one large change, or a Sweep for an open goal such as "find and fix the bugs in the checkout". If you say which you want, that wins.

## A small change

Claude says what it would change, and changes nothing until you say yes, unless your request already said exactly what to change. An agent that did not write the change reads it before it is published. If the job grows past what you agreed, it becomes a Build or a Sweep.

## A Build

<p align="center"><img src="pictures/build.svg" width="830" alt="A Build from top to bottom. You and Claude talk it through, it plays the whole intent back, and you approve once; one agent then writes the spec, another reads it cold and a third plans, workers build each milestone side by side while the one before gets a single code review, and fresh reviewers compare the result with what you approved, each fix going back to the reviewer who raised it. Once the main things work you can ship now or keep going, and it ends in a draft pull request, sometimes with a second draft for the rare cases, to merge after the first."></p>

After your "Go", it comes back to you if something cannot be built as agreed, or needs something only you can give, such as a credential. Ideas that go beyond what you agreed are offered to you, not built.

A defect that was there before your change is left for you to decide on, and the pull request names it. If it keeps what you asked for from working, it is fixed. If it is a security hole in a public repository, you are told in the conversation, and it stays out of the pull request.

When there is a second draft and you squash the first instead of merging it, ask Claude to move the second over.

## A Sweep

<p align="center"><img src="pictures/sweep.svg" width="830" alt="A Sweep, from top to bottom. You agree a charter: the goals, what it must not touch, when it stops and how its pull requests arrive, and say “Go” once; if LCW is to merge on checks run on your computer, they run once before any fix. Agents then hunt for problems, each one with a recipe is sorted to Fix, Park or Drop, and the fixes go through plan, build, review and ship in waves side by side, until a round finds nothing to fix. The work arrives as a draft for each wave, as pull requests LCW merges when they meet your criteria, or as one draft at the end."></p>

Parked problems wait for you. Those a short answer would settle are asked in a box, which you can answer whenever you like. Anything new you ask for gets a wave of its own.

The charter can name an earlier end, such as a number of fixes or a share of your week.

### How the pull requests arrive

You choose in the charter: a draft for each wave, one draft at the end, or pull requests that LCW merges as it goes, on the criteria you give.

- A draft for each wave, and merging as it goes, need merge commits turned on in the repository.
- Without a GitHub remote, the work arrives at the end, as a branch.
- A check you name on GitHub counts only once a second look, a few seconds later, shows the same.

## In both

- A run works on a branch in a worktree of its own, so you can keep working in your checkout.
- It runs in your open session, so leave that open.
- It stops at your usage mark, 75% of your week unless you raise it, and carries on when the week resets. On an API key the mark is in [dollars](billing.md).
- A fix is the smallest change that takes the problem away. A change also corrects the pages and pictures it made false, in the same push.

What you can say while it works is in [Using LCW](using-it.md#what-you-can-say).

### When there is a screen to design

<p align="center"><img src="pictures/design.svg" width="830" alt="Three agents draw screens, and your words decide which. Ask for something new and the designer adds it in the style you have; ask for something better and the design polisher improves what is there, both after looking at today’s page; ask for a complete redesign and the blind designer starts over without being shown it. You then see pictures and say yes, and the ui-worker builds exactly what was drawn; in a Sweep, your yes to the charter covers a fix that keeps the design."></p>

A `DESIGN.md` at the root of your repository is optional. Claude follows it, except in a complete redesign, and changes it only with your yes. Picking one of the redesigns is that yes.
