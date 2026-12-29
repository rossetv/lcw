# What every sweep reads

The person gave you an open goal, and a sweep goes on until nothing is left to fix. Its charter takes the place of a spec, and its boundaries hold for the whole sweep. Nothing is fixed that was not shown to be a real problem, and a decision that is the person's is parked for them, not guessed.

## The stages

| Stage | Ends when |
|---|---|
| Charter | the person approves the charter: the one approval a sweep needs |
| Hunt | every finding is sorted into Fix, Park or Drop and the fixes are queued as waves; or nothing is left to fix, and the sweep ends as the charter's stop line says |
| Plan | the wave has its worktree, its plan and its recorded tasks |
| Build | every task of the wave is done, parked or dropped |
| Review | every fault known in what the wave changed is fixed, its closures are checked and its final checks have passed |
| Ship | the wave has shipped (`lcw wave shipped`) |

The last four hold for each wave. Read the files of every stage an open wave is in.

The sweep gathers its waves on a branch of its own, `lcw/<name>`. How the work goes from there to the default branch is chosen in the charter: once it is, read the file for that choice and only that one, `sweep/merged.md`, `sweep/stacked.md` or `sweep/end.md`. In a sweep, "the default branch" means the one the main checkout was on when `lcw worktree` made `lcw/<name>`; `lcw status` prints it as `into:`.

## Waves overlap

Several waves are open at once, each at its own stage, with no limit on how many. At every agent's report, and whenever a wave is built or its review has passed, see whether a queued wave can start (`sweep/plan.md`) or a new hunt round can (`sweep/hunt.md`): work that could run and does not is time lost, and the person should never have to ask for it. When one thing waits, do the others: no timed watch while work could run. On a busy machine a new wave still starts; only its testing agents are held.

Shared files are no reason to wait. Prefer fixes whose files no open wave is changing, since a conflict costs time; where waiting costs more, start all the same and settle the conflict when it comes.

Each wave has its own worktree, plan and ledger, and in the shared stage files "the run's worktree" and "plan.md" mean the wave's. `lcw wave start` prints the worktree and `lcw status` shows it. Every brief names the worktree of the wave it serves, and `--wave <n>` in its `lcw` commands: the card takes an agent's wave from these, and agents whose brief named another worktree were once shown under the wrong wave, or none. No agent writes in the main checkout.

Your own commands about one wave take `--wave <n>` too, those in the shared files included: its pull request is written from its own ledger. `lcw ledger` and `lcw ask` without it are the whole sweep's. A wave with an ask waits for the answer, and the others carry on.

## When the person asks for something new

It is a finding with its own requirement, built in a wave of its own and not added to an open one: a wave that kept taking new asks once grew for five hours and did not ship. Start it at once, a small one as a light wave (`sweep/hunt.md`). `lcw wave start --wave <n>` starts it ahead of the queue, unless your way to the default branch sets an order.

Where you hold it back, queue it at once, `lcw wave add <fixes>`, and say why it waits, `lcw set waits="<why>" --wave <n>`. LCW then asks about it while it sits and names it each time a wave lands. Written only in findings.md or the ledger, nothing brings it up again: one ask sat there for three hours. The same goes for a question to the person: raise it with `lcw ask`, or `lcw question` for a parked finding (`sweep/hunt.md`).

A prompt that starts "Your call on Q82:" is their answer to such a question: `lcw question Q82 answer "<their words>"`, and carry on. The next wave's Plan acts on it.

## Records

You write charter.md, findings.md, parked.md (for the person to read) and each wave's `waves/<n>/plan.md`; `lcw` writes the ledgers, the sweep's and each wave's.

**A new finding**, which a build or a review may bring: write it into findings.md under an id of its own, not yet sorted. The next round of Hunt sorts it, or you do now where a light wave suits it.

`lcw status` shows the way to the default branch, the round, the totals, every wave, and each open wave's stage, worktree, review range and lists. With charter.md and the open waves' ledgers, that is all you need to carry on. A checkpoint names each open wave, where it stands and its running agents' ids: "wave 1: final checks running, agent <id>; wave 2: Review round 1, reviewers <ids>". The words on the card are about the whole sweep, with no wave's number.

A sweep lives in this open session for all its waves; nothing carries it on in the background. A stop line in the charter holds also where it comes before the usage mark.

## What `lcw` refuses

Each wave goes Build, Review, then Ship. Its three doors into Ship are `lcw stage Ship`, `lcw wave step merging` and `lcw wave shipped`, the last from Ship alone. Each is refused from before Review (but for a wave with nothing to land, `sweep/ship.md`), and while the wave has an open task, a fix unjudged or failing, or work to land and no fix on record. The merging step and `shipped` are refused too where it holds commits of an earlier wave that has not passed its Review, or where all its fixes are parked or dropped and it still changes something (`sweep/review.md`, "Closures"). A move into Review is refused while a task is open, and a verdict before Review. `lcw finish` is refused while an open wave holds work whose Review has not passed.

A hook holds publishing: a wave's branch until its merging step; until the sweep finishes, merges, pushes to the default branch, and any push or pull request outside the sweep's own branches, but for a wave's work in another repository (below); and until a wave has shipped, a release or a GitHub workflow started by hand, which then goes from the default branch or the sweep's own, never a wave's. A package publish (npm, pnpm, yarn, cargo) or an image push counts as a release. A push or pull request in the same line after a command that changes branches or merges is refused: run the push as a command of its own. `lcw merge` passes, and so does a merge by hand of a shipped wave's own pull request.

**A wave's work in another repository**, such as the settings of the server that runs the product or a page there, goes out with its wave. Commit it on a branch there, have the wave's reviewer read it too, and record it, before the wave ships or after:

```
lcw wave also <its folder> <branch> --to <branch it is pushed to> --by <that reviewer's agent id> --wave <n>
```

Once the wave is at its merging step or shipped, the hook lets that commit go, with the push command it prints, or as a pull request of that branch. After any new commit there, have it read and record it again. The person's leave is still needed for what goes to a default branch or goes live, and that repository's own rules hold.

Where a refusal looks wrong, SKILL.md, "When LCW refuses", has the way past.
