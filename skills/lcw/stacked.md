# A stacked sweep

For the session driving a sweep whose charter chose stacked pull requests: read it before the first wave starts, and again after a compaction. No other run needs it. SKILL.md and the stage files describe waves that are independent; they hold here too, except where this file says otherwise.

Each wave is cut from the wave before it and builds on its work, so the waves have an order, their numbers. Each one that lands moves `lcw/<name>` forward on this machine and opens a draft pull request on top of the one before. The sweep merges none of them: people review them and merge them in order.

## Starting a wave

`lcw wave start` cuts the wave's branch from the open wave before it, or from `lcw/<name>` where none is open, so the wave builds on every earlier one.

Beside a wave still being planned or built, it cuts from where that wave was cut, or from `lcw/<name>` once that holds something landed since. The new wave holds none of the half-built work, and takes it in once that wave is built. Its own review does not wait for that: its review range shows only its own work.

Waves start in the order they are queued, since every later step goes by it, and LCW refuses to start one ahead of another. To send something else next, such as a light wave, give the front queued wave those fixes and queue the ones it held behind it. Or, where the front wave has to wait and the next one could go, queue it again behind:

```
lcw wave size 0 --wave <the front wave>
lcw wave start
lcw wave add <its fixes, as a count>
```

It comes back under a new number and without the reason it waits, so put findings.md right and record the reason again (`lcw set waits="<why>" --wave <n>`).

When a later hunt round's `latest work` line says it holds only the newest wave's tip, tell the probes which wave's later work it lacks.

## Taking in the wave before

The work a wave was cut from changes afterwards, with review fixes and closures. `lcw wave take --wave <n>` brings in the wave just before it (`lcw/<name>` when none is open), so that the review and the checks see those fixes and conflicts come early. Good moments, each when none of this wave's fixes is being made:

- when the wave is built, before `lcw stage Review --wave <n>`;
- in Review, before the next round where the wave before has moved, or once a wave this one was started beside is built;
- after the closures, if the wave before has moved since;
- just before the final checks.

It is advice: LCW goes ahead without it and says which wave is not taken in. Only landing needs it, where an earlier wave has landed commits this one lacks, since git can only move `lcw/<name>` forward.

Oldest first is best, so that each wave brings along what is under it. Out of order it goes ahead too: LCW says what the wave still lacks and which commands bring it. Beside a wave still being built it brings in only what has landed, and says so and changes nothing when the wave has that already.

A conflict, and the reviewer who reads its resolution, go as stages/review.md says under "Taking in what has landed".

## Reviewing

A later wave can land part of this one's work before its review is over. `lcw status` then prints one more range for each part that landed: give every reviewer all of them, each exactly as printed.

The reviewer who runs the final checks needs them too. `<after>` then already holds some of the wave's commits, so a test the wave broke fails there as well and would pass for already broken: it is rerun at `<from>` of the first part printed as landed (`git diff <from>...<to>`). Where the commit to rerun at holds conflict markers, as the start of a two-dot range can, it is rerun at a parent of that commit.

## Final checks

One run can cover several waves that are ready together: a run on the last of them, if it holds the others, with nothing merged for it. Record its commit for each, in wave order, `lcw wave step "final checks" --wave <n> --at <that commit>`.

## Landing and the pull request

**First see whether it must hold.** Where the wave carries work of an earlier wave that has not passed its review, or lacks fixes that wave has made since, nothing of it is pushed, its pictures included, since pushing publishes that work: `lcw wave step merging` says so. It holds at merging, `lcw set waits="<why>" --wave <n>`, and the other waves carry on. Once that review has passed, `lcw wave take --wave <n>` and, where code changed, the final checks again.

**Otherwise land what is ready.** A wave need not wait for an earlier one: that one's commits so far land with it, and `lcw wave step merging` and `lcw wave shipped` name that wave, how many commits and whether it has passed its review. Its review range still shows all its own work, and it lands the rest later. With nothing left, close it once its fixes' verdicts are recorded, `lcw wave step merging --wave <n>` and then `lcw wave shipped --wave <n>`, with no push or pull request: LCW records that its work landed with the later wave.

**The base** of the pull request is the branch of the last landed wave that has one, where that one is still unmerged (`gh pr view <number> --json state`), else the default branch.

**Its list of fixes** covers all it lands: where a wave carries an earlier wave's work, its pull request lists those fixes too and says which came from that batch, as "from the earlier batch on <what it was about>", with no wave number.

**A wave with no commits** is closed as stages/ship.md says there, with no take-in. The count that shows it has none holds only once every earlier wave has shipped: before that it counts their commits too. A wave whose work all landed with a later one, or whose pull request was merged by hand, prints 0 as well, and is not an empty one.

**Where a push waits on the human's answer,** a later wave that carries commits of the held one is not pushed either until they answer: the push would publish them.

## People merge them

Each pull request's first line says which one goes first, that it is merged with a merge commit, and that its branch is deleted once merged. Tell the person the same when the first one opens. Deleting the branch matters: with it still there, the next pull request merges into the earlier wave's branch and not into the default one.

LCW does not see people merge. While the sweep is still open, `lcw merge <n>` for each one they have merged, in order, records it from GitHub; until then the card says the wave waits for people. It merges nothing itself. Where it says a pull request was merged into another branch, that work has not landed, and the person needs to know.

## Ending the sweep

A wave held on the human's answer about its push, and each wave after it at merging, is recorded shipped with no pull request, best in wave order, since a later wave landed first takes the earlier one's commits with it. They stay unpushed, and the report names each.

There is nothing else to settle before `lcw finish`. The report says which pull requests still wait for people, in the order to merge them, and that each merged branch is deleted.

People usually merge after that, and once the sweep has finished nothing more is recorded: `lcw merge` finds no run. If the person asks whether their merges landed, look on GitHub that each was merged into the default branch: `gh pr view <number> --json state,baseRefName`.
