<p align="center">
  <img src=".claude-plugin/icon.png" width="112" alt="LCW's icon: a small block mushroom with a face">
</p>

<h1 align="center">LCW: Large Change Workflow</h1>

<p align="center">Tell Claude what you want built. Come back to a pull request. A Claude Code plugin.</p>

<p align="center">
  <img src="docs/pictures/hero.svg" width="830" alt="One LCW run in a terminal: you ask Claude to add shared lists to a to-do app, approve once what it understood, agents build it while a card shows the stage, the tasks and each agent, and a draft pull request opens.">
</p>

## Install

```
/plugin marketplace add rossetv/lcw
/plugin install lcw@lcw
```

Needs macOS or Linux, Node 18 or later, and git. If you already have a status line, say "set up LCW" to use LCW's.

## Then just ask

| You say | You get |
|---|---|
| "Add shared lists to the to-do app" | a **Build**: one large change, one draft pull request |
| "Find and fix the bugs in the API" | a **Sweep**: hunts and fixes, wave after wave, until none is left |
| "Make this error name the file" | the change, on your yes |
| `/whip` | a **Whip**: a session that asks whether your other ones do work you want |

<p align="center">
  <img src="docs/pictures/how.svg" width="830" alt="How LCW works. A Build starts with a Brainstorm you approve once, then a Spec that a reviewer reads cold. A Sweep starts with a Charter you approve once, then a Hunt where nothing is fixed until a recipe shows it is real. Both go on their own through Plan, Build, Review and Ship, each step with its own check, to a draft pull request for you to review. A Sweep goes back to Hunt until a round finds nothing. It stops at your usage mark, 75% of the week unless you raise it.">
</p>

## Leave it running

Every two hours of work, a fresh reader that knows only your own words asks whether the run still makes sense, and [the run hears the answer](docs/inside-lcw.md).

Several runs at once, or a long one while you sleep? Type `/whip` in a spare tab.

<p align="center">
  <a href="docs/the-whip.md"><img src="docs/pictures/whip.svg" width="830" alt="The Whip. Its tab lists every open session, its stage and what it is doing. It asks first whether the busy one does work that makes sense for you: a fresh reader sees only your words and the list of work, and the session changes course or answers with your words or a fact. It calls you when saying it twice changed nothing. It also spots waits and circles, and follows anything odd to its cause."></a>
</p>

## More

- [Using it](docs/using-it.md): what is on your screen, and what you can say
- [The Whip](docs/the-whip.md): a night with it, hour by hour
- [Several sessions](docs/several-sessions.md): how they talk and share your computer
- [Inside LCW](docs/inside-lcw.md): every part, every agent and its model
- [Billing and external quota](docs/quota-command.md): API keys and proxies
- [An example pull request](https://github.com/rossetv/lcw/pull/11) · [Security](SECURITY.md) · [License](LICENSE)
