# Ship, in a Sweep

What a wave adds to `stages/ship.md`. "Your way's file" below is the one the charter's choice names (`lcw status` prints it): it says how a wave lands.

**A wave that is ready lands without waiting for an earlier one**, and one that is held or sent back holds up no other.

## Final checks

They are the wave's one run of the whole suites.

1. Take in what has landed, where your way's file says so. A conflict goes as `sweep/review.md` says, its resolution read before step 2.
2. `lcw wave step "final checks" --wave <n>` records and prints the commit they run on.
3. A requirements-reviewer (Sonnet, medium) runs the suites, the repository's own checks and those tied to a shared service at that commit, as `stages/review.md` says. Give it every review range.
4. In the same go launch `lcw:visuals-worker` for the pull request's pictures, where it will have any and the ledger names none: `lcw ledger --wave <n> "pictures: being drawn by <its agent id>"`, and `"pictures: ready"` once you have looked at them and they pass. If a later fix changes what one shows, tell that worker once the fix has passed, and write the first line again.
5. When they pass, `lcw wave step merging --wave <n>`. LCW names the files changed since. If the suites in fact ran on a later head and passed there, record that with step 2 again, and why in the ledger.

**Nothing waits for an agent that will never report.** LCW names a task still marked running and goes ahead without what its agent commits later. Close it: `lcw task <id> done|dropped --wave <n>`.

**Several waves ready together** take one run. The reviewer merges them in a throwaway worktree, from the base your way's file names, runs the checks there once and reports that commit; record it for each, `lcw wave step "final checks" --wave <n> --at <that commit>`. A wave that conflicts with the others stays out, and takes them in once they have landed. Land all it covered: no test ran on only some of them.

**When they fail**, `lcw ledger --wave <n> "final checks failed: <what>"`, `lcw stage Review --wave <n>`, and fix tasks as `stages/review.md` says, once a reviewer has found the cause where it is not plain. After that review, a worker corrects any closure or page the fixes made wrong, and the closures' reviewer reads them again.

**A wave with no final checks on record** can land: LCW says so, and you judge it, since what lands may go live. Its pull request and the sweep's last report then say "no final checks", and nothing you write calls it checked.

## Landing

`lcw set health="Opening the pull request for <what the wave fixes, in the person's words>"`, or `"Landing <what it fixes>"` where it opens none. Your way's file has the rest.

## Say what it waits for

The person watches the card, and a wave that sits in Ship with no reason looks stuck to them. As soon as it waits for something, say what in their words: `lcw set waits="GitHub's tests on #<number>, done about <time>" --wave <n>`, the time only where you know it. Waves waiting for the same thing take one command, `--wave 1,2,3`, and share a lane. Record the new reason when it changes, and again after `lcw wave shipped`, which clears it, where the wave still waits for its merge.

## A wave with no commits

Every fix dropped or parked, and nothing to close: it has nothing to review, check, take in or push. Close it from any stage, planning included: `lcw wave step merging --wave <n>`, then `lcw wave shipped --wave <n>`. Before that, `git rev-list --count lcw/<name>..lcw/<name>-wave-<n>` prints 0, which it also does where the wave's work has landed already.

## What comes next

If the charter's earlier end is reached (a number of waves, a share of the week, a number of fixes), end the sweep as `sweep/hunt.md` says. Otherwise carry on each open wave, start a queued one, or see in that file whether a new round starts or the sweep is over. Checkpoint, naming every open wave.

## Clean up, once, when the sweep ends

A wave cleans up nothing: every branch stays until then. After `lcw finish`, do as `stages/ship.md` says for each worktree that the `lcw status` you kept names, for `lcw/<name>` and for each `lcw/<name>-wave-<n>`. A wave whose commits GitHub does not hold keeps its branch, by the check there. Ignored files in a wave's worktree need no look: only the sweep's agents wrote there, and a cache can be made again.
