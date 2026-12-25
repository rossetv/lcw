# Review, in a Sweep

What a wave adds to `stages/review.md`. A wave is reviewed once, as a whole, while the others carry on. Every `lcw` command, ledger line and ask about it takes `--wave <n>`, also those in the shared file: its pull request is written from its own ledger.

## What the reviewers get

- charter.md, and their fixes with the F ids and recipes, in place of a spec and its requirements. Leave parked fixes out: they were never built.
- The wave's review ranges, each exactly as `lcw status` prints it, since some have two dots where three would show other waves' work. A review reads only what this wave changed, never what another wave's review has read already.
- The fixes findings.md marks "no proof in the repository", named as having no test by design.

Each fix is checked against its recipe: its test shows what the recipe describes and now passes. A fix with nothing to test needs none: the item is no longer true, or, where only the look changed, it is looked at before and after. A fix to what a person sees is also used in the product, in the states, sizes and browsers its recipe names. Its reviewer says which it used live and which not, for the sweep's last report: `lcw ledger --wave <n> "not tried live: F.."`, or `"none"`. A fix the ledger shows as partly fixed is checked for what it built, and recorded `lcw req <F id> partial --wave <n>` when that passes.

One reviewer of round 1 also reads the whole of the ranges against charter.md: no no-go zone touched, no kind of change it does not allow, no anti-goal, and nothing personal beyond what the work needs, or in a public repository at all. Your own check judges the wave against charter.md and its findings.

The whole suites, and any check tied to a shared service, run in the wave's final checks (`sweep/ship.md`) and in no round, milestone or task. Their reviewer gets every range and the baseline in charter.md: a test that failed there was already broken. Any other failing test is run again at the left side of the first range, since a later one may start from commits of this wave (at a parent, where that commit holds conflict markers).

## What holds the wave

A sweep has a next wave, so finished fixes do not wait until nobody has anything left to say. Third rounds and later once took half of a sweep's review time while 67 fixes waited.

**Round 1** is judged by the bar in `stages/review.md`. What waits is a new finding: write it into findings.md under an id of its own, not yet sorted, and `lcw ledger --wave <n> "new finding F<id>: <the concern>"`. The next round of Hunt sorts it, or you do now where a light wave suits it (`sweep/hunt.md`).

**From round 2**, change the wave only for what would make shipping it do harm: something it made worse than before, or easier to reach; a test or check that passed at its base and fails now; a security hole; a line of the charter crossed. All else is a new finding, a further polish of a fix that works included. A fix still failing with no such harm in it is recorded `lcw req <F id> partial --wave <n>`, and what is left of it is a new finding. The wave ships with what passed. Nothing is lost, since the sweep ends only when a hunt finds nothing to fix. Where the charter says a kind of concern is fixed in its own wave, that wins.

**What the wave did not change**, in any round, is a new finding too. Fix it here only when it bears on what the wave ships: the wave made it worse or easier to reach, one of its fixes does not work for the person while it stands, or the wave would ship something broken. When you cannot tell, fix it here.

The tasks you add for fixes are X1, X2 and on, since F ids are the wave's own. When the first fix of a round goes back to its reviewer, raise the round: `lcw wave round --wave <n>` (`lcw wave round <r> --wave <n>` puts a mistaken raise right). The round's commits, listed as `stages/review.md` says, leave out what a take-in brought.

## A light wave

A few small fixes sent light have one reviewer (`sweep/hunt.md` says what is small). Small was a guess until they were written, so look first at what was: `git -C <its worktree> diff --stat <range>` for each range. If a fix touches what always gets the full review, or has grown past what you judge small, the wave is a full one from here: say so in its ledger, take the "light" mark off in findings.md and the next checkpoint, and review it as above. The closures already written are checked again at the end.

Otherwise one fresh requirements-reviewer (Sonnet, high) does the jobs of the milestone's check, the groups, your own check and the closures' worker and reviewer. Brief it as above, and to see:

- whether each fix does what its recipe asks, and what it breaks beside that, which is where small fixes go wrong: a wait that never ends, a flag left set, an empty or zero case;
- the tests of what it touched, once;
- where a person would see the fix, the product used as your own check in `stages/review.md` says, in the states the fix touches;
- the whole change against charter.md, with nothing personal in it;
- each backlog row closed only for a fix that passes, and no page or picture left showing what a fix changed.

A small correction goes to a worker and back to this reviewer. A wave that needs more is a full one from there. When nothing is left to change, `lcw ledger --wave <n> "review passed on round <r>"`, then Ship, with no closures step.

## Taking in what has landed

`lcw wave take --wave <n>` brings into the wave what has landed on `lcw/<name>` (stacked, the wave before it too: `sweep/stacked.md`). With merged as it goes that is the default branch, and it is needed only for a conflict. It is best done just before the final checks, when none of the wave's fixes is being made.

On a conflict, a worker (Sonnet, medium) resolves and commits the merge in the wave's worktree, from the command it printed and what each side's fixes in those files are for; then run it again. No range shows that merge, so give its commit to one requirements-reviewer (Sonnet, medium): with `git show --remerge-diff <merge>` it checks that each wave's fixes are kept, and any backlog closure in the conflict against its evidence.

## Closures, once the review has passed

Closures written earlier had to be written again after each fix, so a full wave's are written once, now.

1. `lcw ledger --wave <n> "review passed on round <r>"` and `lcw wave step closures --wave <n>`.
2. One worker (Sonnet, medium) in the wave's worktree writes them: the rows its passed fixes closed, what is left on a row only partly fixed, the rows its findings showed already fixed, and the items the person's answers closed as decided. In a commit of its own it also puts right the pages and pictures the fixes made false, as `stages/review.md` says. It names any page in another repository they made false: tell the person, to be corrected on their yes once the fix is live.
3. One requirements-reviewer (Sonnet, medium) gets charter.md, findings.md, the fixes with their verdicts and those commits. It checks each closure against that evidence, and the pages against the code. What is wrong goes back to a worker, and to it again.

A wave that built nothing comes here at once; one with nothing to close, whose fixes make no page false, skips this. Then:

```
lcw ledger --wave <n> "closures checked"
lcw stage Ship --wave <n>
lcw checkpoint "Ship: read stages/ship.md and sweep/ship.md and ship wave <n>; <each other open wave and its next step>"
```

This wave now holds, so see whether a queued wave can start (`sweep/plan.md`) or the next round of Hunt (`sweep/hunt.md`).
