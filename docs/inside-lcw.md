# Inside LCW

<p align="center">
  <img src="pictures/around.svg" width="830" alt="What sits around your session. The mod draws the run's card and the pink box, the status line shows the model, context and usage, the hooks tell Claude the run at start and stop it at the mark, and the main session records everything in a run folder outside the repository. Your other sessions argue with it and agree who takes what, and the Whip, if you started one, asks if its work makes sense for you.">
</p>

<p align="center">
  <img src="pictures/stages.svg" width="830" alt="Who does what: each stage of a Build and a Sweep with its agents, their models and the records it keeps, ending at a draft pull request.">
</p>

**Your repository stays clean.** A run keeps its records in `~/.lcw`.

**Sessions see each other without reporting.** A session's line is read, when someone looks, from Claude Code's own session records and transcripts and from git. What a session writes on it, and the shared goals' chatter, stay in `~/.lcw` on this computer.

**Nothing unreviewed reaches GitHub.** In a public repository whose checks run the tests, a Build opens its draft once its reviewers have nothing left to change, and GitHub runs them there. The final text and pictures follow. Outside a run too, a session has a reviewer read its diff before publishing it.

**A second pull request may follow a Build's first.** It fixes the rare cases the review found, so the first is ready sooner. You can merge the first without waiting.

**The documents change with the work.** Every session, in a run or not, searches your pages and pictures for what its change made false, corrects them, and tells you which.

**You can call it good enough.** Once the main things work, a Build asks whether to ship now or keep going, and carries on until you answer. Ask "are we done yet?" to get the same choice.

## Fresh eyes

<p align="center">
  <img src="pictures/fresh-eyes.svg" width="830" alt="A run works by a rule it made up: back up the test lists. After every 2 hours of work a script puts all you said and the list of open work in one file. A fresh reader, who sees only that file, finds that you said to delete those lists. The run drops the rule, or shows why not with your words or a checked fact. If it disagrees, a second fresh reader hears both sides, and when a later check says it again, you settle it.">
</p>

The work carries on meanwhile, and no reader runs when nothing is new. On a long run, the card also shows the reader's verdict, such as "Day 3: good work, two pieces left."
