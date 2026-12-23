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
| `/whip` | a **Whip**: a session that keeps your other ones moving |

<p align="center">
  <img src="docs/pictures/how.svg" width="830" alt="How LCW works. A Build starts with a Brainstorm you approve once, then a Spec that a reviewer reads cold. A Sweep starts with a Charter you approve once, then a Hunt where nothing is fixed until a recipe shows it is real. Both go on their own through Plan, Build, Review and Ship, each step with its own check, to a draft pull request for you to review. A Sweep goes back to Hunt until a round finds nothing. It stops at your usage mark, 75% of the week unless you raise it.">
</p>

## Leave it running

Several runs at once, and you away or asleep? Type `/whip` in a spare tab.

<p align="center">
  <a href="docs/the-whip.md"><img src="docs/pictures/whip.svg" width="830" alt="The Whip. Its tab lists every open session, its stage and what it is doing; one has been silent for 46 minutes. It looks at every session once a minute with no tokens and nudges the stuck one, which acts or says why not. It calls you when the two cannot agree, or when work waits on you."></a>
</p>

## More

- [Using it](docs/using-it.md): what is on your screen, and what you can say
- [The Whip](docs/the-whip.md): a night with it, hour by hour
- [Several sessions](docs/several-sessions.md): how they talk and share your computer
- [Inside LCW](docs/inside-lcw.md): every part, every agent and its model
- [Billing and external quota](docs/quota-command.md): API keys and proxies
- [An example pull request](https://github.com/rossetv/lcw/pull/11) · [Security](SECURITY.md) · [License](LICENSE)
