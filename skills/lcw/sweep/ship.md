# Ship, in a Sweep

What a wave adds to `stages/ship.md`. "Your way's file" below is the one the charter's choice names (`lcw status` prints it): it says how a wave lands.

**A wave that is ready lands without waiting for an earlier one**, and one that is held or sent back holds up no other.

## Landing

`lcw set health="Opening the pull request for <what the wave fixes, in the person's words>"`, or `"Landing <what it fixes>"` where it opens none. Your way's file has the rest.

A wave comes here with its final checks run in Review (`sweep/review.md`). Run them again here only where it waited in Ship and then took in landed work that changed code, before anything of it is pushed: `lcw wave step "final checks" --wave <n>`, the run, then `lcw wave step merging --wave <n>`. When that run fails, `lcw stage Review --wave <n>`, then as "When they fail" there.

Any other work after Ship began that changes a fix goes back first too, until the wave has shipped: `lcw stage Review --wave <n>`, `lcw req <F id> todo --wave <n>`, the work built and read there, a new verdict, the final checks, Ship, and only then the push.

**A shipped wave is not reopened.** A fix to it, such as for a red GitHub check, is committed on its branch by a worker (Sonnet, medium), in its worktree or a throwaway one, read by a fresh requirements-reviewer (Sonnet, medium) that did not write it, and the final checks run again (`lcw wave step "final checks" --wave <n>`, the run, `lcw wave step merging --wave <n>`). Only then is it pushed, and a throwaway worktree removed. Until then the wave is not merged: end any `lcw merge --wait` on it (TaskStop). Once it is merged, or with one pull request at the end, the fix is a new wave's.

## A suite this machine cannot run

This holds for every way. In Review, name it in the wave's ledger: `lcw ledger --wave <n> "left for GitHub in Ship: <suite>, because <why>"`. The wave is pushed at its merging step and its pull request opened as a draft. Then it waits in Ship for GitHub's answer on that suite (`lcw set waits=...`), with neither `lcw wave shipped` nor `lcw merge` before it.

Wait with one background command that polls `gh pr checks <number> --json name,bucket,link` once a minute until each has ended, for about as long as they usually take, on the head you pushed (`gh pr view <number> --json headRefOid`). None yet, skipped or cancelled is no pass; with no answer in that time, `lcw ask --wave <n> "<question>"`. A failure that the default branch has too goes as the charter says. One the wave caused: `lcw stage Review --wave <n>`, `lcw req <F id> todo --wave <n>`, fix it, have it read there and record a new verdict, run the final checks again and come back through Ship. Push only then, to the same pull request.

With one pull request at the end, no wave is pushed: `sweep/end.md` says where the answer is waited for.

## Say what it waits for

The person watches the card, and a wave that sits in Ship with no reason looks stuck to them. As soon as it waits for something, say what in their words: `lcw set waits="GitHub's tests on #<number>, done about <time>" --wave <n>`, the time only where you know it. Waves waiting for the same thing take one command, `--wave 1,2,3`, and share a lane. Record the new reason when it changes, and again after `lcw wave shipped`, which clears it, where the wave still waits for its merge.

## A wave with nothing to land

It has no commits, or commits that were taken out again or only brought the default branch in, so that it changes nothing of its own; LCW judges that. It has nothing to review, check or push. Once its tasks are closed, close it from any stage, planning included: `lcw wave step merging --wave <n>`, then `lcw wave shipped --wave <n>`. A wave whose fixes are all parked or dropped but which still changes something is refused (`sweep/review.md`, "Closures").

## What comes next

If the charter's earlier end is reached (a number of waves, a share of the week, a number of fixes), end the sweep as `sweep/hunt.md` says. Otherwise carry on each open wave, start a queued one, or see in that file whether a new round starts or the sweep is over. Checkpoint, naming every open wave.

## Clean up, once, when the sweep ends

A wave cleans up nothing: every branch stays until then. After `lcw finish`, do as `stages/ship.md` says for each worktree that the `lcw status` you kept names, for `lcw/<name>` and for each `lcw/<name>-wave-<n>`. A wave whose commits GitHub does not hold keeps its branch, by the check there. Ignored files in a wave's worktree need no look: only the sweep's agents wrote there, and a cache can be made again.
