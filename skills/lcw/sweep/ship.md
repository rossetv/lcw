# Ship, in a Sweep

What a wave adds to `stages/ship.md`. The file of your way to the default branch (`sweep/merged.md`, `sweep/stacked.md` or `sweep/end.md`) says how it lands; "your way's file" below is that one.

**A wave that is ready lands without waiting for an earlier one**, and one that is held or sent back holds up no other.

## Final checks

They are the wave's one run of the whole suites, best started once its workers have reported and its head is settled. They can run beside a round you expect to be the last.

1. Take in what has landed, where your way's file says so. A conflict goes as `sweep/review.md` says, its resolution read before step 2.
2. `lcw wave step "final checks" --wave <n>` records and prints the commit they run on.
3. A requirements-reviewer (Sonnet, medium) runs the suites, the repository's own checks and those tied to a shared service at that commit, as `stages/review.md` and `sweep/review.md` say.
4. In the same go launch the worker for the pull request's pictures, where it will have any and the ledger names none: `lcw ledger --wave <n> "pictures: being drawn by <its agent id>"`, and `"pictures: ready"` once you have looked at them and they pass. If a later fix changes what one shows, tell that worker once the fix has passed, and write the first line again.
5. When they pass, `lcw wave step merging --wave <n>`. LCW names the files changed since. If the suites in fact ran on a later head and passed there, record that with step 2 again, and why in the ledger.

**Nothing waits for an agent that will never report.** LCW names a task still marked running and goes ahead without what its agent commits later. Close it: `lcw task <id> done|dropped --wave <n>`.

**Several waves ready together** take one run. The reviewer merges them in a throwaway worktree, from the base your way's file names, runs the checks there once and reports that commit; record it for each, `lcw wave step "final checks" --wave <n> --at <that commit>`. A wave that conflicts with the others stays out, and takes them in once they have landed. Land all it covered: no test ran on only some of them.

**When they fail**, `lcw ledger --wave <n> "final checks failed: <what>"`, `lcw stage Review --wave <n>`, and fix tasks as `stages/review.md` says, once a reviewer has found the cause where it is not plain. After that review, a worker corrects any closure or page the fixes made wrong, and the closures' reviewer reads them again.

**A wave with no final checks on record** can land: LCW says so, and you judge it, since what lands may go live. Its pull request and the sweep's last report then say "no final checks", and nothing you write calls it checked.

## Landing

`lcw set health="Opening the pull request for <what the wave fixes, in the person's words>"`, or `"Landing <what it fixes>"` where it opens none. Your way's file has the rest. Where each wave has its own pull request:

- Write the text from charter.md, the wave's fixes in findings.md and its ledger.
- Where another wave was merged into this one by hand, push nothing of it, its pictures included, until that wave's review has passed and its later fixes are merged in too.
- The wave pushes its own branch. `lcw/<name>` is never pushed.

```
git -C <the wave's worktree> push -u origin lcw/<name>-wave-<n>
gh pr create --draft --head lcw/<name>-wave-<n> --base <base> --title "<title>" --body-file <file>
lcw wave shipped --wave <n> --pr <number>
```

Before the second, `git rev-parse lcw/<name>-wave-<n>` equals `git rev-parse origin/lcw/<name>-wave-<n>`. If the push or the pull request needs what only the person can give, such as write access, the wave holds at merging: `lcw ask --wave <n> "<question>"`. Once they answer, go on from the push.

## Say what it waits for

The person watches the card, and a wave that sits in Ship with no reason looks stuck to them. As soon as it waits for something, say what in their words: `lcw set waits="GitHub's tests on #<number>, done about <time>" --wave <n>`, the time only where you know it. Waves waiting for the same thing take one command, `--wave 1,2,3`, and share a lane. Record the new reason when it changes, and again after `lcw wave shipped`, which clears it, where the wave still waits for its merge.

## A wave with no commits

Every fix dropped or parked, and nothing to close: it has nothing to check, take in or push. Close it from any stage, planning included: `lcw wave step merging --wave <n>`, then `lcw wave shipped --wave <n>`. Before that, `git rev-list --count lcw/<name>..lcw/<name>-wave-<n>` prints 0, which it also does where the wave's work has landed already.

## What comes next

If the charter's earlier end is reached (a number of waves, a share of the week, a number of fixes), end the sweep as `sweep/hunt.md` says. **A partly fixed item is not counted as a fix**: `lcw status` counts it apart from `fixed`. Otherwise carry on each open wave, start a queued one, or see in `sweep/hunt.md` whether a new round starts or the sweep is over. Checkpoint, naming every open wave.

## Clean up, once, when the sweep ends

A wave cleans up nothing: every branch stays until then. After `lcw finish`, do as `stages/ship.md` says for each worktree that the `lcw status` you kept names, for `lcw/<name>` and for each `lcw/<name>-wave-<n>`. Ignored files in a wave's worktree need no look: only the sweep's agents wrote there, and a cache can be made again. A wave that was never pushed keeps its branch by the same check.
