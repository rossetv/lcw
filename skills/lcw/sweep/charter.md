# Charter

Agree the rules of the sweep with the person: once they approve, the charter is all that tells you what is allowed.

`lcw set health="agreeing the charter with you"`, and while you ask something, `health="asking you: <the question in a few words>"`.

## Before the first question

**What can the repository do?** Say what you found in one line, and write it in charter.md:

- Is it a git repository? A sweep needs one; if it is not, offer to create it.
- Has it a GitHub remote that `gh` can push to (`git remote -v`, `gh auth status`)? Without one, the only way is one at the end, and the person gets the sweep's branch.
- Is it public (`gh repo view --json visibility`)? With no remote it is not; otherwise only `PRIVATE` counts as private.
- Do its pull requests get checks that really run (`gh run list --event pull_request --limit 8 --json conclusion,createdAt,updatedAt`, and `gh pr checks <number>` on a recent one, which also shows other services' checks)? Passed checks say yes. Tell apart a repository with no checks, which a recent pull request has to show, from one whose checks fail within seconds. With no recent pull request it is not known.

**What did earlier runs decide?** The person should not have to say anything twice. If `lcw runs` lists others, give a probe (Sonnet, medium) the folders of the five most recent and of any whose title bears on this sweep. It reads each one's brainstorm.md, spec.md, charter.md, parked.md and ledger.md, whichever it has, and reports in under forty lines: what the person asked for and why; what they decided, turned down or said must never happen, in their own words where the record has them; what they care about run after run; and what was parked, by reason, or left unfinished that this sweep touches.

Tell the person in a line or two what you took from it. Play an earlier decision back as a reading they can strike ("last time you kept the public API out of bounds; I am taking that to hold here") instead of asking again. What they say now wins; where it goes against an earlier decision, ask which stands. Take over their words, not a rulebook an earlier session built on them. Write what you took under "From earlier runs", with each run's id.

## Sizing up the work

While you talk, probes read the work: Haiku, medium, to count it (how many items, in which sections or areas, with each area's files), and Sonnet, medium, one for each large section or area, to say what kinds of change it would take, each with a rough count and examples: plain fixes, a public interface or schema, a part the person may want kept out, a new feature, a decision only they can make. They sort and fix nothing: the hunt starts only once the charter is approved, so that it knows what to look for.

What they report lets you:

- **propose values** for the areas, the size of a wave and the stop line. A fix has cost about 0.2 to 0.4% of the week: say what the count comes to;
- **say what a boundary costs**: "this line keeps out about 20 items; several only need an added optional field. Allow additive changes to the public API?";
- **ask the owner's questions now**: a product, policy or money call that decides whether an item can be fixed. Put them as one numbered list, each with the choices and your pick, and write the replies under "Answers", which Hunt sorts by. What they leave open is parked.

As facts come in, ask whether this is still a sweep. It is a Build when one change with one intent is behind it all, such as one missing piece that causes every bug. It is a small change when you can name everything that will change and it needs no plan. If they picked the shape, say why you think it is wrong and let them decide. If you did, tell them what it is and why, and `lcw stop` this run. Then `lcw start <name> --title "<one line>"` and carry over what is settled; or say the small change in a short paragraph and wait for their yes.

## The ten lines

Every line differs from one sweep to the next, so settle each with them, in this order: your best reading, the alternatives and what each costs. If a line would do harm or turn the sweep into a nitpick loop, say so and offer better.

| Line | What it settles |
|---|---|
| goals | what the sweep is for, the areas it covers, each with its files, and what "done" means |
| non-goals | what it does not attempt, such as new features or a rework |
| anti-goals | what must not happen, such as a public interface changing or a test getting weaker |
| no-go zones | the parts of the repository it does not touch |
| changes | the kinds of change allowed and not, such as a new dependency, a schema change or a deleted file; in a public repository, whether a fix for a security hole may be published |
| proof | what a finding needs before it counts: a recipe (where it is, what shows it, what goes wrong, who it hurts), and more if they ask; where the goals are about what a person sees, which running product the hunt uses (the repository's stand-in with sample data, or the live site), in which browsers and at which sizes |
| park | what is left for them; a decision only they can make always is |
| stop | when the sweep ends: by default when a hunt finds nothing to fix and no wave is left to build; it may name an earlier end, such as a number of fixes or waves, or a share of the week |
| waves | about how many fixes a full wave holds; say that you size each as you go, down to a single small fix |
| PRs | how the work reaches the default branch, and whether you may merge |

## The PRs line

Always ask: may you ever merge a pull request on your own, and on what criteria? You merge only where they allow it here. Then they pick one of three:

- **stacked**: a draft pull request for each wave, on top of the one before. The sweep merges none; people review them and merge them in order.
- **merged as it goes**: a pull request for each wave, which you merge once it meets their criteria. One that does not stays open, and the others go on.
- **one at the end**: every wave lands on one branch on this machine, and when the sweep is over it becomes one draft pull request for people to review.

Where people must review before anything is merged, as at work, recommend stacked if one pull request would be too much to review at once, and one at the end otherwise.

The first two need merge commits: `gh repo view <owner>/<name> --json mergeCommitAllowed --jq .mergeCommitAllowed` prints `true`. On `false`, they turn merge commits on in the repository's settings or pick one at the end. Anything else means you could not tell: say so.

Record the choice, `lcw set sweep.prs=stacked` (or `merged`, or `end`), and read its file.

### If they pick merged as it goes

Write their criteria in their own words, and settle with them:

- **Which checks count.** Record each by name: `lcw set sweep.checks="Core tests; make check"`, or `GitHub` for all of a pull request's checks, or `none` only where their criteria name none. `lcw merge` stops until each has passed. If they say all checks and pull requests here get none, record those they name for this machine, or `none`, and tell them. Checks that only fail within seconds have failed: ask which count instead, and leave `GitHub` until they answer.
- **Drafts.** The sweep's pull requests stay drafts until it merges them, so where the repository skips its checks on drafts, a criterion that names them is never met.
- **Batches.** Where the criteria wait for the default branch's checks after a merge, recommend merging every ready wave back to back and waiting once, for the last: a batch of five saves four full CI runs. One run of the whole suites on them together comes first, and each wave's own final checks are light.
- **GitHub's checks as a wave's whole-suite run.** Where they really run and the criteria name them, offer this, and recommend it in a public repository, where they are free. This machine then runs only the quick checks (lint, types), the tests of what changed and any suite GitHub leaves out. A batch still has its one run here, since nothing else tests its waves together.
- **A check of this machine that already fails** on the default branch, before any fix: does the sweep fix it in a wave, merge anyway and say so, or wait for them?
- **A shared service** that a check needs rebuilt from the code under test, such as a dev stack: may the baseline rebuild it from a throwaway copy, as Review does? Otherwise that check is first tried in Review.

Offer batches and GitHub's checks also where the charter is carried over from an earlier sweep, which may never have been offered them.

**The baseline.** As soon as the criteria name checks of this machine and the shared service is settled, launch a requirements-reviewer (Sonnet, medium) to run them once on the default branch: a sweep once learned that its default branch was failing only when its first wave could not merge. Its brief gives the commit, the checks and their commands, and this job:

- run them as the repository says, in a throwaway worktree (`git worktree add --detach <a scratch folder> <commit>`), and remove it afterwards;
- rebuild a shared service from that worktree first where the person allowed it, since a check against a service that runs other code proves nothing; where they did not, leave it alone and report the check as not run;
- report for each check whether it passed and how long it took, and for each failing test whether the fault looks like the code's or this machine's.

Write the report under "Baseline" in charter.md. The playback does not wait for it; the sorting in Hunt does.

## Record as you go

Update charter.md after each line, since a compaction can come at any time: the line as agreed, the options rejected and why, and what the probes counted. Mark which lines are their words and which are yours, or a later you reads yours as theirs. `lcw set sweep.charter=4 sweep.open=1` keeps the card current: the lines settled, counted from the top, and the questions open now.

## The playback

Write in charter.md how long you expect the sweep to take, and `lcw set hours=<n>`. With other runs open in the repository, say which area this one takes (`lcw scope`).

When all ten lines are settled and every probe that could change them has reported, play the whole charter back in one message. Open with the question in bold: is this the charter they want? Then the ten lines, one each, and how big the work looks. Say that this is the one approval the sweep needs: from here you hunt, sort and fix on your own, and come back only if something they agreed cannot be done; parked items wait in parked.md and hold up nothing. End with the question again and the three replies:

1. **Go**: start the hunt.
2. **Yes, but**: with the change they want.
3. **Something else**: drop this and pick again.

Just before you send it, `lcw approval` puts the same question in LCW's box above their prompt; the message still carries it, since the box can be hidden. If they still have a choice to make, name each Go and the one you recommend: `lcw approval "Go (a)" "Go (b)" --recommend 1 --meaning "<what each starts>"`. Then `lcw set health="waiting for your yes on the charter"`, and send nothing until they answer. If they correct it, or something you learn changes it, send it again whole with what changed marked, and run `lcw approval` again.

A press on the box approves the sweep as a typed reply does. Do not ask in a question dialog: one key press on its preselected answer would approve the whole sweep. On "Something else", ask what they want instead, `lcw stop` this run, named for the wrong work, and `lcw start` one for what they pick.

**Already approved in another session.** A sweep that takes a share of work the person asked for elsewhere needs no second yes. `lcw approval --from <session> "<some of their words>"` prints their whole message and how to record it. If it covers this work, record it, write in charter.md which share this is, in their words, and carry on at once, with no question, replies or box. Ask only what neither their words nor that session's run settle.

**When they approve**, write their approval into charter.md, then:

```
lcw ledger "charter approved: <one line>"
lcw stage Hunt
lcw checkpoint "Hunt: read sweep/hunt.md and launch round 1's probes"
```
