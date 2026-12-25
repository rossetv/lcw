# From asking to a pull request

LCW works in one of three ways. Claude picks from what you ask: a small change is made with your go-ahead, a large change with one intent is a Build, and an open goal such as "find and fix the bugs in the checkout" is a Sweep. If you say which you want, that wins.

## A small change

Claude says what it would change, where, why and what else it touches, and whether it would push it. Nothing changes until you say yes, unless your request already said exactly what to change. A reviewer that did not write the change reads it before it is published. If the job grows past what you agreed, it becomes a Build or a Sweep.

## A Build

For example, "Let customers pick a delivery time". You talk it through, approve once, and Claude carries on by itself to a draft pull request for you to review and merge. In a public repository where checks on GitHub run your tests, that draft can open early, its text starting "Reviewed; its tests are running." until its final text and pictures replace it.

<p align="center"><img src="pictures/build.svg" width="830" alt="A Build from top to bottom. You and Claude talk it through, it plays the whole intent back, and you approve once; one agent then writes the spec, another reads it cold and a third plans, workers build each milestone side by side while the one before gets a single code review, and fresh reviewers compare the result with what you approved, each fix going back to the reviewer who raised it. Once the main things work you can ship now or keep going, and it ends in a draft pull request, sometimes with a second draft for the rare cases, to merge after the first."></p>

Claude asks until it knows what you mean, and draws what you would otherwise have to imagine. Then it plays the whole intent back: the goals, what it does not attempt, what must never happen, and its own readings, which you can strike. Reply "Go", "Yes, but" with your change, or "Something else", in words or in the box above your prompt. That is the one approval a Build needs. It comes back to you if something you agreed cannot be built as agreed, or if it needs something only you can give, such as a credential. Ideas that go beyond what you agreed are offered to you, not built.

### Ship now, or keep going

Once the main things work and something is still open, Claude asks which you want, and carries on while you decide. "Ship now" starts no new work: what is under way is finished and checked, and the pull request names what is still open. You can also ask "are we done yet?".

Rare cases the review left can follow in a second draft pull request. Merge the first one first, with a merge commit, then point the second at your default branch. If you squash the first, ask Claude to move the second over.

### A defect that was already there

A defect that was there before your change is reported and left, and you say whether to fix it. It is fixed anyway if it keeps what you asked for from working. The pull request names it, except a security hole in a public repository: you are told that in the conversation, and it stays out of the pull request.

## A Sweep

First you agree a charter: the goals, what is not attempted, what must not happen, parts it must not touch, kinds of change allowed, what proves a problem, what is left for you, when to stop, the size of a wave, and how the pull requests arrive. Your "Go" on it is the one approval.

<p align="center"><img src="pictures/sweep.svg" width="830" alt="A Sweep, from top to bottom. You agree a charter: the goals, what it must not touch, when it stops and how its pull requests arrive, and say “Go” once; if LCW is to merge on checks run on your computer, they run once before any fix. Agents then hunt for problems, each one with a recipe is sorted to Fix, Park or Drop, and the fixes go through plan, build, review and ship in waves side by side, until a round finds nothing to fix. The work arrives as a draft for each wave, as pull requests LCW merges when they meet your criteria, or as one draft at the end."></p>

A problem counts only with a recipe: where it is, what shows it, what goes wrong and who it hurts. Each is sorted to Fix, to Park (a decision that is yours) or to Drop, and you see the sorted list. Parked items wait and hold nothing up; those a short answer would settle are asked in a box, which you can answer whenever you like.

Fixes go in waves that run side by side, each with its own plan, review and tests. A light wave, a few small fixes with one reviewer, gets something in quickly. Anything new you ask for gets a wave of its own.

By default the Sweep ends when a hunt finds nothing to fix and every wave is done. The charter can name an earlier end, such as a number of fixes or a share of your week.

### How the pull requests arrive

| You choose | What you get | Who merges |
|---|---|---|
| A draft for each wave | Each on top of the one before | You, in order |
| Merged as it goes | A pull request for each wave | LCW, on your criteria |
| One at the end | One draft holding every wave; nothing is pushed until then | You |

The first two need merge commits turned on in the repository. Without a GitHub remote, only one at the end is possible, and you get a branch.

LCW merges only if you allow it in the charter. You name the checks that count, and a wave that misses one stays open for you. A check you name on GitHub counts only once a second look a few seconds later shows the same. If your criteria name checks run on your computer, they run once before any fix, to show what was already failing.

## In both

A fix is the smallest change that takes the problem away. When a fix breaks something, Claude first takes out what it added, before adding more. Whatever its size, in a run or not, a change also corrects the pages and pictures it made false, in the same push, and Claude says which.

A run works on a branch of its own, in a separate worktree, so you can keep working in your checkout. It runs in your open session, so leave that open. It stops at your usage mark, 75% of your weekly limit unless you raise it, and carries on when the limit resets; on an API key the mark is in [dollars](billing.md). Say "hold on" to pause and "carry on" to resume. More of what you can say is in [Using it](using-it.md).

### When there is a screen to design

<p align="center"><img src="pictures/design.svg" width="830" alt="Three agents draw screens, and your words decide which. Ask for something new and the designer adds it in the style you have; ask for something better and the design polisher improves what is there, both after looking at today’s page; ask for a complete redesign and the blind designer starts over without being shown it. You then see pictures and say yes, and the ui-worker builds exactly what was drawn; in a Sweep, your yes to the charter covers a fix that keeps the design."></p>

Pictures for a document or a pull request are drawn by another agent.
