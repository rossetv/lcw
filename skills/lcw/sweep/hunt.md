# Hunt

Each round starts here: probes look for problems in the areas the charter names, you sort what they find, and the fixes go into waves.

`lcw set health="hunting, area by area"`; in a later round, "Hunting again for what is left. <what goes live next>".

## Where the probes look

**Which areas.** In round 1, all the charter names. Later, those that had a finding sorted to Fix in the round before, or that a wave has changed since: `git -C <latest work> diff --name-only <the commit the last round read> HEAD` lists the changed files. Others are not hunted again. While a stop line that counts fixes is not met, add the areas or items no round has hunted yet.

**Which code.** The probes' copy holds what has already been merged, or they report faults that are already fixed. In round 1 it is the main checkout: bring it up to date first (`git pull --ff-only`, where nothing in it is uncommitted), or tell the probes what it lacks. In a later round `lcw stage Hunt` makes a worktree of what has landed and every open wave's work, and prints it as `latest work:`; if that line leaves a wave out, tell the probes which. Head the round in findings.md with the commit they read.

## Sending the probes

Split the round into parts, one probe to each: about eight items of a list such as a backlog, or one area and one angle of an open hunt. Pick the model by what a miss would cost, and name the effort too: Haiku, medium, to check a list's items; Sonnet, medium, for an open hunt; Opus, high, where a miss costs money, security or what the person cannot simply get again.

Each brief holds:

- the charter's goals, non-goals, anti-goals, no-go zones and proof line;
- its part: the area and its files, and its items or its angle;
- in a later round, the findings already queued or being fixed;
- what to report: for each problem a recipe (where it is, what input or situation shows it, what goes wrong, who it hurts) and every other place in its part with the same mistake, since fixing only the example lets it come back; for a backlog item, whether it is still true; or that it found nothing.

The description names the part: "Hunt Billing, items 1 to 8: still true? what would fix each?". List the parts in findings.md, launch about ten probes at a time, and write each report under its part as it arrives, so that a compaction loses none. Keep the card current:

```
lcw hunt --areas 36 --hunted 14 --running 6 --findings 23
```

A report without a recipe is not yet a finding: ask the probe for what is missing, and leave it out if it cannot say.

**Where the goals are about what a person sees or gets**, reading code is not enough: the probe also uses the running product the charter's proof line names, by default the repository's stand-in with sample data. It opens every page and state of its part in real browser engines at the person's own sizes, and reads an animation as a run of frames, in order. It uses the repository's browser tooling, or Playwright in a scratch folder outside it. Browsers run headless, so that nothing opens on the person's screen; their own browser, for a live site that needs their login, only where the charter says so. Browsers are heavy: its brief says to keep few open.

## Sorting

When every part has reported, and any baseline the charter launched, sort each finding against the charter and write the sort and its reason beside it. Sort with them each new finding that waves wrote into findings.md, and each answered question not yet used (`lcw question`; `sweep/plan.md` says how). What was parked or dropped before is not sorted again, unless you take a parked one up (`sweep/build.md`).

- **Fix**: it goes into a wave.
- **Park**: a decision only the person can make and the charter does not settle, what the charter's park line names, a fix that would need a no-go zone or a change the charter does not allow, or a fix that goes against a `PRODUCT.md` that covers it, asked as a question with the line as it is and as it would become (`when/product.md`).
- **Drop**: no longer true, or no problem under the charter.

Judge whether a finding is worth fixing by what the person would notice. When unsure whether anyone wants it, ask blind (`when/outside.md`).

The same mistake in several places is one finding, with every place in its recipe. Ids run on across rounds (F1, F2), and a fix keeps its id in its wave.

**A security hole** in a public repository: its proof (a test, or steps that show how to use it) is not committed or pushed. Where the charter lets such fixes be published, sort it to Fix, marked "no proof in the repository", and keep the proof in findings.md. Otherwise park the finding whole, with its proof in parked.md. In a private repository it is sorted like any other.

## Recording and showing the sort

findings.md holds every finding with its recipe and sort, round by round, and the areas that came up clean. parked.md is for the person: each item in plain words, where it is, why it is parked and what they would decide. Then the round's counts, which add to the sweep's totals:

```
lcw hunt --fix 151 --park 14 --drop 21
```

**Questions.** Put each parked item that a short answer would settle, and that is then small to fix, in LCW's box. One that needs a long discussion, a schema or a no-go zone stays in parked.md.

```
lcw question add Q82 --text "Row 82: registering another account's passkey answers 409. Keep the friendly 409, or answer a generic 422?" --why "A 409 tells the caller the key is registered somewhere else." --a "Answer 422: a fix of about 20 minutes in the next wave" --b "Keep the 409: no time, the row is closed as decided" --recommend b
```

Write it for someone who reads it cold. Add `--fix <id>` where the item is a fix a wave parked. The box adds "Leave it parked" and "Other…", where they type their own answer. A press is saved without waking you, and nothing waits for it.

**The sorted list.** Show it in the conversation after each hunt, short: what goes to Fix, area by area, what is parked or dropped and why, and where parked.md is. Do not wait for an answer.

`lcw set health="Sorted what the hunt found: <what the fixes are about>. <what comes next>"`.

## Waves

**How many fixes a wave holds is yours to decide**, from one up to about the charter's figure, which is a guide and no quota. A larger wave shares its final checks, pull request and CI run between more fixes; a smaller one lands sooner and holds up less. One fix goes alone where it is risky, urgent or the only one whose files are free. `lcw wave size <fixes> --wave <n>` changes a queued wave, and 0 takes it off the queue; keep findings.md to match.

Within a wave, group the fixes by areas that touch different files, so that they are built side by side; the wave is then reviewed once, as a whole. Queue the waves so that neighbours touch different files, those with free files first. Write each wave in findings.md, its number, fixes and areas, and queue them in order, one count for each. Earlier waves may still be open or queued:

```
lcw wave add 25 25 24 26
```

Say in a line how many waves are queued and what the first holds, then `lcw checkpoint "wave <n>: Plan, read stages/plan.md and sweep/plan.md and start it; <each open wave and where it stands>"`.

**A light wave** holds a few small fixes, about three, and one reviewer checks it (`sweep/review.md`). It is for what would otherwise wait: something found mid-sweep, an ask of the person's, a broken check on the default branch. A small fix with a place in a full wave about to start is usually best left there, since a wave of its own adds a pull request and a CI run.

A fix is small when its cause is known, its recipe names the change, and that change is about 80 lines or fewer in up to five files. These are generous guides, and the judgment is yours: a longer change that repeats one simple edit can be small, and a short one that is hard to get right is not. Where you go past a guide, say why in the wave's ledger. A fix that touches who may see or do what, money, what the person cannot simply get again, a schema or a public interface gets the full review however short it is. Look again once the fix is written.

Mark a light wave "light" in findings.md and in checkpoints. A stop line that counts waves leaves it out. It may start while a round is still being hunted, and its fixes are then among that round's counts.

## The next round

`lcw stage Hunt` starts it, and says so when it starts none. It can start once the present round is sorted and a wave has started since, whatever else is queued or being built, and it waits for no wave's review, final checks, merge or deploy: they go on beside it. A wave queued before the round and started before its sorting does not count for that: a round that found something to fix then stands until another wave starts, or until none is queued and every open one is built. It is best started with no wave queued and every open one built, since otherwise the hunt may find their problems again.

**An early round** is one that starts while a wave is short of Ship, or during which a wave is sent back from Ship; LCW says so. It reads code that a review may still change, so finding nothing in it does not end the sweep. Sort its findings like any others: a review may fix one first, and a fix whose problem no test can show is dropped then. When it finds nothing, record its counts, and once every open wave holds in Ship, `lcw stage Hunt` starts one more, over what the waves changed since. If they changed nothing and no finding is left to sort, the sweep is over.

**A round that is not early and finds nothing to fix** is the last. Waves still queued or open are built and shipped first. Another round over what they changed is yours to start once they hold in Ship, worth it when they change much or something risky.

A finding that a wave writes into findings.md after the sorting is sorted before the sweep ends: record the round's counts again with it, and give a fix a queued wave or one of its own.

## Ending the sweep

The sweep ends as the charter's stop line says, by default when a hunt finds nothing to fix and no wave is left to build. A stop line that counts fixes counts what `lcw status` shows as `fixed`. **A partly fixed item is not counted as a fix**, so the sweep goes on to find another. It ends short of the count only when a round finds nothing more, and you say why. At an earlier end that the charter names, no queued wave starts.

**When the person stops the sweep**, open waves and pull requests stay as they are. At once, end any `lcw merge --wait` still running (TaskStop): it would merge after they said stop. Once the running agents have finished, these take the place of steps 1 and 2. Run `lcw status` and `lcw question` and keep what they print. With one pull request at the end, open it as `sweep/end.md` says for a stop. Then `lcw stop`, with `--pr <url>` if you opened one, and go on with steps 3 and 4.

1. Take every open wave through its Ship. One held because its push waits for the person's answer is recorded with no pull request, `lcw wave shipped --wave <n>`, and stays unpushed. A wave short of its Review goes through it and lands, with each wave that carries it, or its work is taken out and it is closed as one with nothing to land (`sweep/ship.md`): `lcw finish` is refused while one is open. Ending sooner is the person's call, with `lcw stop`.
2. Settle the pull requests as the file for your way says: `sweep/merged.md`, `sweep/stacked.md` or `sweep/end.md`. Just before its `lcw finish`, run `lcw status` and `lcw question` and keep what they print, since the session is no longer bound to the run afterwards.
3. Clean up as `sweep/ship.md` says.
4. Tell the person, short:
   - what was fixed, area by area; of the fixes a person would see, how many were used for real and which were not tried live (the ledger says);
   - what was parked and dropped, where parked.md is, and which questions are still open or were answered and not acted on;
   - fixes queued and not built, where the sweep ended early;
   - each pull request and its state, and why one is left open or a wave unpushed;
   - each wave left open because it, or a wave it carries, is short of its Review;
   - each page in another repository still to be corrected;
   - what landed with no final checks (`lcw status` says), and each BYPASS line of the ledger with its reason and the rule it went past (each already told when it happened).
