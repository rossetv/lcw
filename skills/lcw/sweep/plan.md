# Plan: a wave's own

A wave's Fix items in findings.md stand in for a spec, and each recipe is a requirement. The recipes settle most of it, so you write the wave's plan yourself. Before the first wave, `lcw worktree` makes the sweep's branch `lcw/<name>`, and no worktree.

1. **See whether a queued wave can start.** It can as soon as it holds a fix worth starting, however many are open and whether or not they are built. What waits on the person goes to the next wave (step 3), and the rest start.

2. **Choose by files**: two waves on the same files wait for each other or pay in conflicts. `lcw wave files` lists what the open waves have changed. For a wave still being built that is only what it has changed so far, so count every file its plan's tasks own too. For one at merging, or shipped and waiting for its merge, it lists only what a new wave would be cut without. Where none of the front wave's fixes is free of these files, start another queued wave whose files are, `lcw wave start --wave <n>`, or the front one all the same where waiting costs more than a conflict. The backlog file that every wave's closures edit does not count: a later wave settles it when it takes in what has landed.

   An agent works on a fix only once its wave has started, because the card has no place for work on a queued one. So where there is something to do for a fix that must wait, start its wave, and record what it waits for.

3. **`lcw wave start`** makes the wave's branch and worktree, and prints them with the path of its plan and the answers not used yet. Move each fix that waits on the person, or is better left until its files are free, to the next wave in findings.md, then `lcw wave defer <k> --wave <n>` for the k of them. They join the next queued wave: where that is a light one, give it its own count back with `lcw wave size` and queue the k with `lcw wave add`.

4. **Take in the answers to the sweep's questions** (`lcw question`); a light wave leaves them for the next full one. One that makes an item fixable sorts it to Fix in findings.md, and it joins this wave. One that keeps things as they are closes the item as decided, with their answer, in the wave's closures. Either way it leaves parked.md, so that they do not read again what they settled; "leave it parked" leaves it there. Then `lcw question <id> used` for each.

5. **Record the fixes** under the ids findings.md gave them, which run on across the whole sweep: `lcw req add F<id> "<recipe in a line>" --wave <n>`. Besides the probe that checks the plan (step 7), send probes only for what the recipes leave open, and name the wave's worktree in their briefs.

6. **Write the plan**, with the F id beside each finding:
   - A fix to a piece that an earlier wave's fix changed already goes to a worker on Opus, whatever the new problem is (`stages/build.md`, "The second fix to the same piece").
   - One task for each area, or more where an area is large and its files separate, none able to break another's test command half-way, all in the first milestone. Generated files that every area changes belong to one task in a milestone after the fixes.
   - The closures are no task: they are written once the wave has passed its review.
   - The first wave's plan sets the commit convention, and later waves keep it.
   - A light wave's plan is a few lines: one task and one worker for all its fixes, the existing tests that touch what they change, and a commit for each that also closes its backlog row and corrects the pages it made false. It reports any such page in another repository to you: tell the person. On their yes it is corrected once the fix is live, by another session, or by this one after `lcw finish`, since until then the hook refuses this session's push there. The sweep's last report names each still to do.

7. **Have a probe check a full wave's plan** (`stages/plan.md`), with the wave's fixes in findings.md in place of the spec. Put right what it finds, and write its agent id and what you changed in the ledger. A light wave's plan needs no probe: compare it with the recipes yourself.

8. **Record the tasks**, then:

```
lcw stage Build --wave <n>
lcw checkpoint "wave <n>: Build, read its stage files and launch its milestone 1, all its tasks together: T1, T2, ...; <each other open wave and where it stands>"
```
