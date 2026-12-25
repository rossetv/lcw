# Build: a wave's own

The intent is in charter.md and in the wave's findings in findings.md. Add `--wave <n>` to each `lcw` command about the wave, those in a worker's brief and the ledger's included: with several waves open, a ledger line without it reaches the sweep's ledger alone.

## What a worker's brief adds

- Each of its fixes, with its F id and its recipe.
- The charter's no-go zones, its anti-goals and the kinds of change it allows, and the paths of charter.md and findings.md.
- Which fixes are security fixes, and whether the charter lets such fixes be published. One in a public repository, or one findings.md marks "no proof in the repository", commits no test or other proof of the hole, since publishing cannot be taken back: the proof stays in the sweep's records.

The worker's own file tells it to start a fix to behaviour from a failing test, and what to do with a fix it cannot show, can make only in part, or may not make.

## When a worker reports

- **The same mistake put right in other places**: `lcw ledger --wave <n> "<F id> also fixed at <places>"`, so that its closure and the pull request name them.
- **A fix made only in part** (its item stays partly true, or its row cannot be closed): `lcw req <F id> partial --wave <n>` and `lcw ledger --wave <n> "<F id> partly fixed: <what is left>"`. Write what is left into findings.md as a new finding under an id of its own, not yet sorted. A sweep once stopped at its count of fixes with one item only half done. The next round of Hunt sorts it, or you do now where a light wave suits it (`sweep/hunt.md`).
- **A fix dropped**, because no test could show the problem: the worker has recorded it. Move the finding to Drop in findings.md with its reason. It is not tried again on a more capable model.
- **A fix skipped**, because it needs a no-go zone or a kind of change the charter does not allow: `lcw req <F id> park --wave <n>`, and `lcw task <id> parked --wave <n>` where no fix of the task was built and not all were dropped. Move the finding to Park in findings.md with the reason, and add it to parked.md in plain words: where it is, why it was parked, what the person decides. It is not retried, and Review leaves it out.

## Taking a parked fix up again

You may, on the person's answer or for a reason of your own that you write in the ledger. These wait for the person: what they said to leave, what only they can decide, what the charter parks or rules out, and a fix whose publishing would show a security hole, unless the charter settles it.

In a wave still open, `lcw req <F id> todo --wave <n>`; from a wave that has landed, `lcw req add <the same id> "<name>" --wave <a later wave>`. Move it back to Fix in findings.md and out of parked.md. One the hunt parked and no wave ever held stays in the parked total: where it has a question, `lcw question <id> used` once answered takes it off; otherwise, where the round that parked it is the latest, `lcw hunt --park <that round's count less one>` does. A question about a parked fix names it, `lcw question add ... --fix <F id>`, so that it is counted once.

## The milestone's check and its fixes

- Every milestone gets its check, except in a light wave, where it is part of the one review (`sweep/review.md`).
- Fix tasks from a check are X1, X2 and on, since F ids belong to the wave's fixes.
- The check lists what is for later in its report, and you write each into findings.md under a new id.
- Its brief, and that of any X task, names each fix marked "no proof in the repository" and says it has no test by design.
- Where the same mistake also sits in a file another open wave has changed (`lcw wave files`), that place is usually better written into findings.md for the next hunt, unless waiting costs more than settling the conflict.

## A wave with nothing built

Drop the task for files every area shares (`lcw task <id> dropped --wave <n>`), so that an empty wave stays empty. With every fix recorded dropped or parked and nothing to close, there is nothing to review or take in: close the wave from the stage it is in, as `sweep/ship.md` says. With closures to write (rows found already fixed, items the person's answers closed), it goes to Review for the closures alone (`sweep/review.md`), and on from there as usual.

## Leaving for Review

When every task, the X tasks included, is done, parked or dropped, `lcw stage Review --wave <n>`. The wave is built, so see whether a queued wave can start, and whether the next round's hunt can (`sweep/hunt.md`): with none queued and every open wave built, start the hunt now if that file allows it. Then checkpoint, naming each open wave and, for this one, what the review's first round launches:

```
lcw checkpoint "wave <n>: Review, read its stage files and launch round 1: <the last milestone's check, from <its start> to <its end>, and the rest>; wave <n+1>: Plan, read its stage files and plan it"
```
