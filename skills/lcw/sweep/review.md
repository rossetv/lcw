# Review, in a Sweep

What a wave adds to `stages/review.md`. A wave is reviewed once, as a whole, while the others carry on.

## What the reviewers get

- charter.md, and their fixes with the F ids and recipes, in place of a spec and its requirements. Leave parked fixes out: they were never built.
- The wave's review ranges, each exactly as `lcw status` prints it. A review reads only what this wave changed, never what another wave's review has read already.
- The fixes findings.md marks "no proof in the repository", named as having no test by design.

A fix with nothing to test needs none. One to what a person sees is also used in the product, in the states, sizes and browsers its recipe names, and its reviewer says which it used live and which not, for the sweep's last report: `lcw ledger --wave <n> "not tried live: F.."`, or `"none"`. A fix the ledger shows as partly fixed is checked for what it built.

Verdicts are recorded as `stages/review.md` says, `lcw req <F id> pass|failing|partial --by <its reviewer's agent id> --wave <n>`. `partial` is the reviewer's verdict that what was built passes, and what is left of that fix is a new finding. A fix the reviewer fails is `failing`.

One reviewer of round 1 also reads the whole of the ranges against charter.md, and for anything personal beyond what the work needs, or in a public repository at all. Your own check judges the wave against charter.md and its findings.

The whole suites, and any check tied to a shared service, run in the wave's final checks, the review's last step (below), and again on GitHub, in Ship (`sweep/ship.md`).

## What holds the wave

**A wave ships with no known fault in what it changed.** What a reviewer, a check or a test finds there is fixed in the wave, in whatever round, as `stages/review.md` says. The small ones are listed in `waves/<n>/faults.md`, and the review does not pass with a line of it open. They were once made new findings, and came back as waves of their own. Where the charter gives a kind of concern a wave of its own, that wins.

**A fix that will not come right does not hold up the others.** Where its second go fails too, take its commits out (`git revert`, never a reset or a rebase once a later wave holds them) and have a reviewer read that. Then `lcw req <F id> park --wave <n>`, and the finding goes back under Fix in findings.md for a later wave, with what was tried. For a fault that one of the wave's fixes brought in, that fix comes out too, and the fault's line ends `taken out with <F id>`. A fix that was built is parked or dropped in no other way. The wave ships with what passed: third rounds and later once took half of a sweep's review time while 67 fixes waited. A fix still failing is never recorded as `partial`, and work that goes against a `PRODUCT.md`, or a change to one that the person did not approve, is neither that nor a new finding (`when/product.md`).

**What the wave did not change**, in any round, is a new finding: `lcw ledger --wave <n> "new finding F<id>: <the concern>"`. Fix it here only when it bears on what the wave ships: the wave made it worse or easier to reach, one of its fixes does not work for the person while it stands, or the wave would ship something broken. When you cannot tell, fix it here.

When the first fix of a round goes back to its reviewer, raise the round: `lcw wave round --wave <n>` (`lcw wave round <r> --wave <n>` puts a mistaken raise right). The round's commits, listed as `stages/review.md` says, leave out what a take-in brought.

## A light wave

A few small fixes sent light have one reviewer (`sweep/hunt.md` says what is small). Small was a guess until they were written, so look first at what was: `git -C <its worktree> diff --stat <range>` for each range. If a fix touches what always gets the full review, or has grown past what you judge small, the wave is a full one from here: say so in its ledger, take the "light" mark off in findings.md and the next checkpoint, and review it as above. The closures already written are checked again at the end.

Otherwise one fresh requirements-reviewer (Sonnet, high) does the jobs of the milestone's check, the groups, your own check and the closures' worker and reviewer. Brief it as above, and to see:

- whether each fix does what its recipe asks, and what it breaks beside that, which is where small fixes go wrong: a wait that never ends, a flag left set, an empty or zero case;
- the tests of what it touched, once;
- where a person would see the fix, the product used as your own check in `stages/review.md` says, in the states the fix touches;
- the whole change against charter.md, with nothing personal in it;
- each backlog row closed only for a fix that passes, and no page or picture left showing what a fix changed.

A small correction goes to a worker and back to this reviewer. A wave that needs more is a full one from there. When nothing is left to change, `lcw ledger --wave <n> "review passed on round <r>"`, then the final checks, with no closures step.

## Taking in what has landed

`lcw wave take --wave <n>` brings into the wave what has landed on `lcw/<name>`. The file for your way to the default branch says when it is needed and what else it brings. It is best done just before the final checks, when none of the wave's fixes is being made.

On a conflict, a worker (Sonnet, medium) resolves and commits the merge in the wave's worktree, from the command it printed and what each side's fixes in those files are for; then run it again. No range shows that merge, so give its commit to one requirements-reviewer (Sonnet, medium), with what each wave's fixes are for and the evidence for any backlog closure in the conflict.

## Closures, once the review has passed

Closures written earlier had to be written again after each fix, so a full wave's are written once, now.

1. `lcw ledger --wave <n> "review passed on round <r>"` and `lcw wave step closures --wave <n>`.
2. One worker (Sonnet, medium) in the wave's worktree writes them: the rows its passed fixes closed, what is left on a row only partly fixed, the rows its findings showed already fixed, and the items the person's answers closed as decided. In a commit of its own it also puts right the pages and pictures the fixes made false, as `stages/review.md` says. It names any page in another repository they made false: tell the person. On their yes it is corrected once the fix is live, by another session, or by this one after `lcw finish`, since until then the hook refuses this session's push there. The sweep's last report names each still to do.
3. One requirements-reviewer (Sonnet, medium) gets charter.md, findings.md, the fixes with their verdicts and those commits. It checks each closure against that evidence, and the pages against the code. What is wrong goes back to a worker, and to it again.

**A wave that only records closures**, having built nothing or had every fix parked or dropped, has them on record as an item, `lcw req add C1 "<the closures>" --wave <n>` (`C` and a number is for closures alone, never a fix). The reviewer of step 3 judges it like a fix, and you record its verdict the same way. Give it every review range of the wave, not only the closures' commits: it fails the item if the wave holds more than closures and pages. Once the item passes, such a wave can land, since that reviewer has read all it changes.

A wave that built nothing comes here at once; one with nothing to close, whose fixes make no page false, skips this. Then `lcw ledger --wave <n> "closures checked"`, and the final checks.

## Final checks, the review's last step

They are the wave's one run of the whole suites on this machine, before anything of it is pushed. Several waves ready together share one (below), so look first whether another is about to be.

1. Take in what has landed, where your way's file says so. A conflict goes as "Taking in what has landed" says, its resolution read before step 2.
2. `lcw wave step "final checks" --wave <n>` records and prints the commit they run on.
3. A requirements-reviewer (Sonnet, medium) runs the whole suites, the repository's own checks and those tied to a shared service at that commit, as `stages/review.md` says. Give it every review range. Name what only GitHub can run: `lcw ledger --wave <n> "only on GitHub: <suite, its job's name, why>"`.
4. In the same go launch `lcw:visuals-worker` for the pull request's pictures, where it will have any and the ledger names none: `lcw ledger --wave <n> "pictures: being drawn by <its agent id>"`, and `"pictures: ready"` once you have looked at them and they pass. They stay on this machine until the merging step. If a later fix changes what one shows, tell that worker once the fix has passed, and write the first line again.
5. When they pass:

```
lcw stage Ship --wave <n>
lcw checkpoint "Ship: read stages/ship.md and sweep/ship.md and ship wave <n>; <each other open wave and its next step>"
lcw wave step merging --wave <n>
```

LCW names the files changed since. If they in fact ran on a later head and passed there, record that with step 2 again, and why in the ledger.

**Several waves ready together** take one run, while all are in Review. The reviewer merges them in a throwaway worktree, from the base your way's file names, runs the checks there once and reports that commit; record it for each, `lcw wave step "final checks" --wave <n> --at <that commit>`, and each then enters Ship. A wave that conflicts with the others stays out, and takes them in once they have landed. Land all it covered: no test ran on only some of them.

**When they fail**, `lcw ledger --wave <n> "final checks failed: <what>"`, `lcw wave step none --wave <n>`, then find each cause and put it right, as `stages/review.md` says under "A test that fails". The wave is in Review already, so there is no stage to change. After the fixes' review, a worker corrects any closure or page they made wrong, the closures' reviewer reads them again, and the final checks run again.

**A wave with no final checks on record** lands only where it changes nothing but documents, where this machine can run none of its suites, or on the person's word: LCW says so and does not stop you. Its pull request and the sweep's last report then say "no final checks", and nothing you write calls it checked.
