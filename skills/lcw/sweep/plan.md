# Plan: a wave's own

A wave's Fix items in findings.md stand in for a spec, and each recipe is a requirement. In every stage from here on, "plan.md" and "the run's worktree" mean the wave's. Before the first wave, `lcw worktree` makes the sweep's branch `lcw/<name>`, and no worktree.

1. **See whether a queued wave can start**, now and at every agent's report from here on: work that could run and does not is time lost, and the person should not have to ask for it. A wave can start as soon as it holds a fix worth starting, however many are open and whether or not they are built. What waits on the person goes to the next wave (step 3), and the rest start. LCW's busy note is about agents that test or drive a browser, not about planning.

2. **Choose by files.** Waves are ordered so that neighbours touch different files, since two on the same files wait for each other or pay in conflicts. `lcw wave files` lists what the open waves have changed. For a wave still being built that is only what it has changed so far, so count every file its plan's tasks own too. For one at merging, or shipped and waiting for its merge, it lists only what a new wave would be cut without. Prefer fixes whose recipes need none of these files. Where none of the front wave's fixes is free, start another queued wave whose files are, `lcw wave start --wave <n>`; where waiting costs more than a conflict, start all the same and settle the conflict when it comes. The backlog file that every wave's closures edit is no reason to wait: a later wave settles it when it takes in what has landed.

   An agent works on a fix only once its wave has started, because the card has no place for work on a queued one. So where there is something to do for a fix that must wait, start its wave, and say on the card what it waits for: `lcw set waits="<why>" --wave <n>`.

3. **`lcw wave start`** makes the wave's branch and worktree, and prints them with the path of its plan and the answers not used yet. Move each fix that waits on the person, or is better left until its files are free, to the next wave in findings.md, then `lcw wave defer <k> --wave <n>` for the k of them. They join the next queued wave: where that is a light one, give it its own count back with `lcw wave size` and queue the k with `lcw wave add`.

4. **Take in the answers to the sweep's questions** (`lcw question`); a light wave leaves them for the next full one. An answer the person typed ("Your call on Q82: ...") is recorded first: `lcw question Q82 answer "<their words>"`. One that makes an item fixable sorts it to Fix in findings.md, and it joins this wave. One that keeps things as they are closes the item as decided, with their answer, in the wave's closures. Either way it leaves parked.md, so that they do not read again what they settled; "leave it parked" leaves it there. Then `lcw question <id> used` for each.

5. **Record the fixes** under the ids findings.md gave them, which run on across the whole sweep: `lcw req add F<id> "<recipe in a line>" --wave <n>`. Say on the card what they are and what goes live next (`lcw set health`). Send probes only for what the recipes leave open, and name the wave's worktree in their briefs.

6. **Write the plan**, with the F id beside each finding:
   - One task for each area, or more where an area is large and its files separate, all in the first milestone. Generated files that every area changes belong to one task in a milestone after the fixes.
   - Beside a fix marked "no proof in the repository", the order to commit no test or other proof of the hole and to keep it outside the repository.
   - The closures are no task: they are written once the wave has passed its review (`sweep/review.md`).
   - The first wave's plan sets the commit convention, and later waves keep it.
   - A light wave's plan is a few lines: one task and one worker for all its fixes, with a commit for each that also closes its backlog row and corrects the pages it made false. It reports any such page in another repository to you; tell the person, and it is corrected on their yes once the fix is live.

7. **Record the tasks**, with `--wave <n>` on each command, then:

```
lcw stage Build --wave <n>
lcw checkpoint "wave <n>: Build, read its stage files and launch its milestone 1, all its tasks together: T1, T2, ...; <each other open wave and where it stands>"
```
