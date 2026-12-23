# Inside LCW

<p align="center">
  <img src="pictures/architecture.svg" width="830" alt="LCW's architecture. Around your session: the mod draws the run's card and the pink box, the status line shows the model, context and usage, the hooks tell Claude the run at start and stop it at the mark, and the main session records everything in a run folder outside the repository. Then each stage with its agents, their models and the records it keeps, ending at a draft pull request.">
</p>

**Your repository stays clean.** A run keeps its records in `~/.lcw`. To clear the large files that finished runs left there, ask Claude to run `lcw tidy --check`, which lists them, then `lcw tidy`.

**An early pull request is normal.** In a public repository whose checks run the tests, a Build opens its draft early and lets GitHub run them. It says "Not ready" until the run is done.
