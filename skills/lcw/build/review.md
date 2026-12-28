# Review, in a Build

What a Build adds to `stages/review.md`. Start with `lcw set health="checking the result against the spec"`.

Each requirements-reviewer gets spec.md, the commit the run branched from (`lcw status` prints it as base), and the path of left.md in the run folder. Your own check compares the result with brainstorm.md.

**The approved examples.** What the person approved is the design: where the build differs, the build is fixed and not the example, unless the ledger says why the two cannot match. If the spec lists any, round 1 has one more requirements-reviewer (Sonnet, high) for them alone. Give it spec.md, plan.md (how each state is reached), the file of each approved state, the worktree and the run folder. `lcw ledger "examples: <n> match, <n> differ, <n> not compared"`. Its context fills with pictures, so it is not sent on: where a fix touched something an example shows, a fresh one checks those states.

**What waits goes in left.md**, and Ship fixes it, together, in a follow-up straight after (`build/ship.md`); the pull request tells the person. Reviewers add to it what they judge can wait, and you what you moved down. One you move up: `lcw ledger "from left.md, now: <the concern>"`. It takes rare cases beyond a requirement as written, never a failing requirement: that holds the review until it passes. A breach of a `PRODUCT.md` that this work brought, or a change to one the person did not approve, never waits and never goes there (`when/product.md`). From round 2, only what meets the bar in `stages/review.md` holds the review.

**Nothing joins the work in Review.** What a reviewer, the outside check or an old remark would add beyond the spec is offered to the person in the conversation, and built only if they ask for it now.

**A defect that was there before the change** is offered the same way, however it ranks by the bar: they asked for this change, not for that repair, and they decide whether it is folded in or fixed later. One that keeps what they asked for from working is part of this change, and is fixed. Say what a person does to meet it and, plainly, where the change makes it worse. Until they ask for it, leave it as it is and write it in left.md marked "there before the change", so that the pull request names it; ask each reviewer given left.md's path to mark such a one there too, and to put a security hole only in its report. A security hole in a public repository goes in the ledger as "not for the pull request: ...", is told to them in the conversation, and again with the pull request's link, and is kept out of left.md and the pull request: naming it would publish it.

## When one requirement holds the rest

Put this to them when a requirement still fails after its fixes, or when they ask how long it will take while one fails, and carry on while they decide.

```
lcw ask "It works: <what they can do now, in their words>. Still failing: <the requirement, in their words, and what they would meet>. I recommend <one, and why>." --no-wait --a "Keep going: about <n> more, for <what they get for it>" --b "Take <requirement in their words> out of this change: its code goes, the rest is checked again" --recommend <a|b>
```

Say plainly what does not work, any harm to money, data or privacy first. Keep one such box up: take back an older one, or one that no longer holds (`lcw answer <n> "withdrawn: <why>"`).

**Take it out:** a worker takes its code out, a reviewer reads that, `lcw req <id> drop --words "<three or more of their words, or the button they pressed>"` records it, and the rest is checked again. A requirement they reword instead is recorded with `lcw req <id> rename "<name>" --words "..."` and checked again as reworded. Once Review has begun, `lcw` refuses either without their words.

**One the run cannot make pass** is a question for them: `lcw ask`. The run waits in Review and opens no pull request.

## When a round leaves nothing to change

This counts your own check and any walk, and needs a pass for every requirement. Load `lcw:pull-request`, then start these together:

**The tests**, as `stages/review.md` says. After a later commit that changes code, those that touch what it changed run again.

**The pull request's pictures.** Write their brief and launch `lcw:visuals-worker`. Drawn earlier, they would show work that then changed; later, Ship would wait. The files stay in the run folder's `artifacts/`: `lcw pictures` publishes them, so it runs in Ship. `lcw ledger "pictures: being drawn by <its agent id>"`, and `"pictures: ready"` once you have looked at them and they pass. If a later fix changes what one shows, tell the same worker once that fix has passed, and write the first line again.

**The documents**, as `stages/review.md` says, over `git diff <base>..HEAD`. `lcw ledger "docs: being put right by <its agent id>"`, then `"docs: checked"` or `"docs: none needed"`. A page a reviewer finds false before then is no fix of the round: `lcw ledger "for the docs: <page, what is wrong>"`, and give the worker each such line. A later fix that changes what a page says goes to the same worker, with the first line written again. Its commit is pushed with the rest, in Ship.

The review waits for these tests, not for the pictures or the documents; Ship waits for both. Then:

```
lcw ledger "review passed on round <n>"
lcw stage Ship
lcw checkpoint "Ship: read stages/ship.md and build/ship.md, and write the draft pull request from brainstorm.md, spec.md and the ledger"
```
