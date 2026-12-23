<p align="center">
  <img src=".claude-plugin/icon.png" width="112" alt="LCW's icon: a small block mushroom with a face">
</p>

<h1 align="center">LCW: Large Change Workflow</h1>

<p align="center">Tell Claude what you want built. Come back to a pull request. A Claude Code plugin.</p>

<p align="center">
  <img src="hero.svg" width="830" alt="One LCW run in a terminal: you ask Claude to add shared lists to a to-do app, Claude plays back what it understood and you approve once, agents build it while a card above the prompt shows the stage, the tasks and each agent with its model and tokens and two rows below show the mascot, the model, the context and the week's usage against the mark, and then a draft pull request opens and the card shows the run finished.">
</p>

The card above the prompt shows the stage, the tasks, each agent with its model and tokens, and anything waiting on you; the two rows under it show the model, context and week's usage against the mark. Talk to an agent by clicking it (in fullscreen), or ctrl+x, Tab, Tab, Enter.

## Install

```
/plugin marketplace add rossetv/lcw
/plugin install lcw@lcw
```

The rows turn on by themselves, unless you already have a status line; then say "set up LCW". If the rows ever go missing, `~/.lcw/statusline.log` says why; if it has nothing, say "set up LCW". Needs macOS or Linux, Node 18 or later, and git.

Clicks work only in Claude Code's fullscreen renderer, over SSH too. Unless you have chosen a renderer, LCW turns it on once, from your next start; `/tui default` goes back.

## Then just ask

"Add shared lists to the to-do app" is a large change: a Build.

"Find and fix the bugs in the API" is an open goal: a Sweep.

A small change is just made when you say yes, with no run.

Your open sessions treat each other as colleagues, in a run or not: they write to one another when something concerns the other, and agree who builds a piece both need. When the laptop is busy, a session using more than its share of it is told to hold back agents that test or drive a browser. It is a nudge; nothing is refused.

### The Whip

Type `/whip` in a spare tab, or say "start whipping the other sessions", and that session watches the others for you. It nudges one that waits for no good reason, goes in circles, drifts from what you asked, lets private data out or overloads the computer. The session may say no; what they cannot settle comes to you, in a box there and on your phone when Remote Control is on.

The watching itself uses no tokens: Claude is woken only for what cannot wait, and once every 45 minutes if there is something new to judge. Ask it how things are when you come back, and say "stop whipping" to end it. It stops at your usage mark like any session, so say "run up to 100%" for a night's watch.

## How it works

<p align="center">
  <img src="how.svg" width="830" alt="How LCW works. You say what you want. For one change, a Build: in Brainstorm Claude plays your intent back and you approve once, then a reviewer that saw nothing else reads the Spec cold and explains it back. For an open goal, a Sweep: you approve a Charter once, then probes hunt for problems, and nothing is fixed until a recipe shows it is real. Both then go on their own through Plan, Build, Review and Ship. Each task owns its files, each milestone is checked blind, and fresh reviewers check every requirement while the full suites run. It ends at a draft pull request for you to review. A Sweep goes back to Hunt until a round finds nothing. It stops at your usage mark, 75% of the week unless you raise it.">
</p>

Where a public repository's pull request checks run its tests, and those jobs work, a Build leaves those suites to GitHub. Its draft pull request then opens before the run is over, marked not ready until it is.

<details>
<summary><b>The full architecture</b></summary>
<br>
<p align="center">
  <img src="architecture.svg" width="830" alt="LCW's full architecture: around your session, the mod draws the run's card and the pink box, the status line shows the mascot, model, context and usage against the mark, the hooks tell Claude the run at start and stop it at the mark, and the main session records everything in a run folder outside the repository; then each stage with its agents, their models and the records it keeps, ending at a draft pull request.">
</p>
Every stage, its agents and their models, and the records each keeps in a run folder outside your repository.
</details>

[An example pull request](https://github.com/rossetv/lcw/pull/11) · [Billing and external quota](docs/quota-command.md) · [License](LICENSE)
