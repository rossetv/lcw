# A stacked sweep

The other files describe waves that are independent; they hold here too, except where this one says otherwise.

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

It comes back under a new number and without the reason it waits, so put findings.md right and record the reason again.

When a later hunt round's `latest work` line says it holds only the newest wave's tip, tell the probes which wave's later work it lacks.

## Taking in the wave before

The work a wave was cut from changes afterwards, with review fixes and closures. `lcw wave take --wave <n>` brings in the wave just before it (`lcw/<name>` when none is open), so that the review and the checks see those fixes and conflicts come early. Good moments, each when none of this wave's fixes is being made:

- when the wave is built, before `lcw stage Review --wave <n>`;
- in Review, before the next round where the wave before has moved, or once a wave this one was started beside is built;
- after the closures, if the wave before has moved since;
- just before the final checks.

It is advice: LCW goes ahead without it and says which wave is not taken in. Only landing needs it, where an earlier wave has landed commits this one lacks, since git can only move `lcw/<name>` forward.

Oldest first is best, so that each wave brings along what is under it. Out of order, LCW says what the wave still lacks and which commands bring it. Beside a wave still being built it brings in only what has landed.

## Reviewing and final checks

Once this one's Review has passed, a later wave can land part of its work first. `lcw status` then prints one more range for each part that landed: give every reviewer all of them, the one who runs the final checks too. A fix to a shipped wave reaches the later ones when people merge: do not make it again there.

One run of the final checks can cover several waves that are ready together: a run on the last of them, if it holds the others, with nothing merged for it. Record its commit for each, in wave order.

## Landing and the pull request

**First see whether it must hold.** Where the wave carries work of an earlier wave that has not passed its review, `lcw wave step merging` is refused: it waits in Ship, before that step, with its reason on the card. It waits the same way where it lacks fixes that wave has made since. Either way nothing of it is pushed, its pictures included, since pushing publishes that work, and the other waves carry on. Once that review has passed, `lcw wave take --wave <n>` and, where code changed, the final checks again.

**Otherwise land it.** An earlier wave's commits so far land with it, and `lcw wave step merging` and `lcw wave shipped` name that wave and how many commits. That wave's review range still shows all its own work, and it lands the rest later. With nothing left, close it once its fixes' verdicts are recorded, `lcw wave step merging --wave <n>` and then `lcw wave shipped --wave <n>`, with no push or pull request: LCW records that its work landed with the later wave.

**The pull request.** Write the text from charter.md, the wave's fixes in findings.md and its ledger, and push the wave's own branch, never `lcw/<name>`:

```
git -C <the wave's worktree> push -u origin lcw/<name>-wave-<n>
gh pr create --draft --head lcw/<name>-wave-<n> --base <base> --title "<title>" --body-file <file>
```

Once GitHub has answered on its whole suites (`sweep/ship.md`), `lcw wave shipped --wave <n> --pr <number>`. Many repositories start no checks on a pull request into another branch than the default one: there the suites run on this machine, in the final checks.

The base is the branch of the last landed wave that has one, where that one is still unmerged (`gh pr view <number> --json state`), else the default branch. Before opening it, `git rev-parse lcw/<name>-wave-<n>` equals `git rev-parse origin/lcw/<name>-wave-<n>`. If the push or the pull request needs what only the person can give, such as write access, the wave holds at merging: `lcw ask --wave <n> "<question>"`. A later wave that carries its commits is not pushed either until they answer, since that would publish them.

**Its list of fixes** covers all it lands: where a wave carries an earlier wave's work, its pull request lists those fixes too and says which came from that batch, as "from the earlier batch on <what it was about>", with no wave number.

## People merge them

Each pull request's first line says which one goes first, that it is merged with a merge commit, and that its branch is deleted once merged. Tell the person the same when the first one opens. With the branch still there, the next pull request merges into the earlier wave's branch and not into the default one.

LCW does not see people merge. While the sweep is still open, `lcw merge <n>` for each one they have merged, in order, records it from GitHub; until then the card says the wave waits for people. It merges nothing itself. Where it says a pull request was merged into another branch, that work has not landed, and the person needs to know.

## Ending the sweep

A wave held on the person's answer about its push, and each wave after it at merging, is recorded shipped with no pull request, best in wave order, since a later wave landed first takes the earlier one's commits with it. They stay unpushed, and the report names each. A wave short of its Review is dealt with first, as `sweep/hunt.md` says under "Ending the sweep".

There is nothing else to settle before `lcw finish`. The report says which pull requests still wait for people, in the order to merge them, and that each merged branch is deleted.

People usually merge after that, and `lcw merge` then finds no run. If the person asks whether their merges landed, look on GitHub that each was merged into the default branch: `gh pr view <number> --json state,baseRefName`.
