# Inside LCW

<p align="center">
  <img src="pictures/around.svg" width="830" alt="What sits around your session. The mod draws the run's card and the pink box, the status line shows the model, context and usage, the hooks tell Claude the run at start and stop it at the mark, and the main session records everything in a run folder outside the repository. Your other sessions send it messages, and the Whip, if you started one, nudges it.">
</p>

<p align="center">
  <img src="pictures/stages.svg" width="830" alt="Who does what: each stage of a Build and a Sweep with its agents, their models and the records it keeps, ending at a draft pull request.">
</p>

**Your repository stays clean.** A run keeps its records in `~/.lcw`.

**An early pull request is normal.** In a public repository whose checks run the tests, a Build opens its draft early and lets GitHub run them. It says "Not ready" until the run is done.

**A second pull request may follow a Build's first.** It fixes the rare cases the review found, so the first is ready sooner. You can merge the first without waiting.
