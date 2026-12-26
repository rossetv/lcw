# Review, in a Build

What a Build adds to `stages/review.md`. Start with `lcw set health="checking the result against the spec"`.

Each requirements-reviewer gets spec.md, the commit the run branched from (`lcw status` prints it as base), and the path of left.md in the run folder. Your own check compares the result with brainstorm.md.

**The approved examples.** What the person approved is the design: where the build differs, the build is fixed and not the example, unless the ledger says why the two cannot match. If the spec lists any, round 1 has one more requirements-reviewer (Sonnet, high) for them alone. Give it spec.md, plan.md (how each state is reached), the file of each approved state, the worktree and the run folder. `lcw ledger "examples: <n> match, <n> differ, <n> not compared"`. Its context fills with pictures, so it is not sent on: where a fix touched something an example shows, a fresh one checks those states.

**What waits goes in left.md**, and Ship fixes it, together, in a follow-up straight after (`build/ship.md`); the pull request tells the person. Reviewers add to it what they judge can wait, and you what you moved down. One you move up: `lcw ledger "from left.md, now: <the concern>"`. From round 2, only what meets the bar in `stages/review.md` holds the review, so not a requirement that fails only in a rare case. What still fails at the end goes there marked "still open", with anything else the person would meet. A breach of a `PRODUCT.md` that this work brought, or a change to one the person did not approve, never waits and never goes there (`when/product.md`).

**Nothing joins the work in Review.** What a reviewer, the outside check or an old remark would add beyond the spec is offered to the person in the conversation, and built only if they ask for it now.

**A defect that was there before the change** is offered the same way, however it ranks by the bar: they asked for this change, not for that repair, and they decide whether it is folded in or fixed later. One that keeps what they asked for from working is part of this change, and is fixed. Say what a person does to meet it and, plainly, where the change makes it worse. Until they ask for it, leave it as it is and write it in left.md marked "there before the change", so that the pull request names it; ask each reviewer given left.md's path to mark such a one there too, and to put a security hole only in its report. A security hole in a public repository goes in the ledger as "not for the pull request: ...", is told to them in the conversation, and again with the pull request's link, and is kept out of left.md and the pull request: naming it would publish it.

## Let the person call it good enough

Put this to them, and carry on while they decide, as soon as a check that used the thing says the main things they asked for work and something is still open; also when they ask whether it is done or how long it will take, and when LCW says the run is taking long.

```
lcw ask "It works: <what they can do now, in their words>. Still open: <what they would notice, or 'only rare cases'>. I recommend <one, and why>." --no-wait --a "Ship now: <n> minutes, I finish the fixes under way and open the pull request" --b "Keep going: about <n> more, for <what they get for it>" --recommend <a|b>
```

Recommend Ship now unless what is open meets the bar. Say plainly what does not work yet, any harm to money, data or privacy first. They try it live if they want to look. Keep one such box up: take back an older one, or one still up when the review ends (`lcw answer <n> "withdrawn: <why>"`). If a main thing does not work yet, there is nothing to ship: tell them which, and what you would cut to get there.

**Ship now:** `lcw checkpoint "the person chose Ship now: <what is still out, by id>; then the suites and Ship"`, and start nothing new.

1. Wait for the reviewers and checks still out and the fixes under way, each checked by its reviewer: nothing ships unread. What they find goes in left.md, except a main thing that does not work after all or a harm to money, data or privacy, which is fixed, or told to them before anything ships, and a breach of a `PRODUCT.md` or a change to one they did not approve, which is fixed or taken out before anything ships, unless they approve a changed line: telling them is not enough (`when/product.md`). One that was there before the change is only told to them, before anything ships. A fix that broke something is taken out, or put right where it cannot be.
2. The suites run and the documents are put right. A test this run broke is put right and its fix read, or the change that broke it taken out.
3. Go on to Ship, whose pull request names what is still open.

Pressed while still in Build: let the running tasks finish, drop those not started (`lcw task <id> dropped`), and give the work one review round before Ship. The checkpoint says so.

**Keep going:** carry on, and ask again only when they do or LCW does.

## When a round leaves nothing to change

This counts your own check and any walk; Ship now gets here once all it waits for is in. Load `lcw:pull-request`, then start these together:

**The suites on GitHub**, where plan.md names working test jobs. Where a push to the branch, or its pull request, would publish or deploy a preview, the suites run here and the pull request opens at Ship. Otherwise a reviewer here runs only what GitHub leaves out, and once it has passed you push, which nothing was before.

1. `git -C <worktree> push -u origin lcw/<name>`, then `gh pr create --draft --head lcw/<name> --base <default branch> --title "<title>" --body-file <file>` (the title in the commit convention, the text starting "Reviewed; its tests are running."), then `lcw set pr=<url>`. If the push is refused, run the suites here and leave the pull request to Ship.
2. Wait with one background command that polls `gh pr checks <n> --json name,bucket,link` once a minute, since every session shares the account's calls, until each named job has ended or your wait, about as long as they usually take, is over. `--watch` fails on any red job, and only the named ones count.
3. The answers are for the head `gh pr view <n> --json headRefOid` gives. A job that was skipped, cancelled, failed before its tests ran (`gh run view <run id> --log-failed`), never appeared or is unanswered when your wait ends gave none: its suite runs here at once. GitHub never holds a Build.
4. A failure the run caused starts a round, and its fix is pushed once that round has checked it.

The review passes when those jobs or your own reviewer have answered. After a later commit that changes code, the suites run again.

**The pull request's pictures.** Write their brief and launch `lcw:visuals-worker`. Drawn earlier, they would show work that then changed; later, Ship would wait. `lcw ledger "pictures: being drawn by <its agent id>"`, and `"pictures: ready"` once you have looked at them and they pass. If a later fix changes what one shows, tell the same worker once that fix has passed, and write the first line again.

**The documents**, as `stages/review.md` says, over `git diff <base>..HEAD`. `lcw ledger "docs: being put right by <its agent id>"`, then `"docs: checked"` or `"docs: none needed"`. A page a reviewer finds false before then is no fix of the round: `lcw ledger "for the docs: <page, what is wrong>"`, and give the worker each such line. A later fix that changes what a page says goes to the same worker, with the first line written again. Ship pushes its commit, since a push now would start GitHub's jobs over.

The review waits for neither of these two; Ship does. Then:

```
lcw ledger "review passed on round <n>"
lcw stage Ship
lcw checkpoint "Ship: read stages/ship.md and build/ship.md, and write the draft pull request from brainstorm.md, spec.md and the ledger"
```
