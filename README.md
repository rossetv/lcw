<p align="center">
  <img src=".claude-plugin/icon.png" width="112" alt="LCW's icon: a small block mushroom with a face">
</p>

<h1 align="center">LCW: Large Change Workflow</h1>

<p align="center">A Claude Code plugin. Say what you want built, and come back to a draft pull request.</p>

<p align="center"><img src="docs/pictures/hero.svg" width="830" alt="One LCW run in a terminal, from top to bottom. You ask Claude to let customers pick a delivery time, it says back what it understood, and you approve once by pressing Go. Agents then build and check it while a card shows the stage, the tasks and each agent, and you come back to a draft pull request with What, Why, How and Scope, ready to review."></p>

## Install

In Claude Code:

```
/plugin marketplace add rossetv/lcw
/plugin install lcw@lcw
```

Then start a new session.

You need macOS or Linux, an up-to-date Claude Code (2.1.353 or later for every feature), Node 18.17 or later, git, and the GitHub CLI (`gh`), signed in, for pull requests.

LCW adds its status rows if you have no status line. If you have one, it stays until you say "set up LCW", which saves it and puts LCW's in its place. LCW also changes some Claude Code settings: [what, when and how to undo it](docs/your-computer.md).

## Then just ask

| You say | You get |
|---|---|
| "The date on the order email is wrong" | A **small change**: Claude says what it would change and does it on your yes. |
| "Let customers pick a delivery time" | A **Build**: you agree once what you mean, then it plans, builds, reviews and opens a draft pull request. |
| "Find and fix the bugs in the checkout" | A **Sweep**: it hunts and fixes, wave after wave, until a hunt finds nothing to fix. You choose the pull requests: one per wave, one at the end, or merged by LCW on your criteria. |
| `/whip` | The **Whip**: this session watches your others and asks whether their work makes sense for you. |

<p align="center"><img src="docs/pictures/how.svg" width="830" alt="How LCW works, from top to bottom. You say what you want, and Claude tells how big it is: a small change is made after your yes, a large one becomes a Build with a brainstorm and a spec, an open goal a Sweep with a charter and a hunt, each approved by you once. Both then plan, build, review and ship on their own, with a check at each step; a Build ends in a draft pull request, and a Sweep hunts again until a round finds nothing to fix."></p>

## Leaving it running

At 75% of your week's usage LCW stops starting agents, in a run or not; say "run up to 90%" to move that mark. About every two hours of work, a fresh reader that knows only your own words and the list of the work checks that the run still makes sense. Several at work, or one through the night? Keep a [Whip](docs/the-whip.md) on them.

## More

- [A small change, a Build and a Sweep](docs/runs.md), from start to end
- [Using LCW](docs/using-it.md): your screen, what you can say, when something is off
- [Several sessions](docs/several-sessions.md): side by side, and in teams
- [The Whip](docs/the-whip.md): the session that watches the others
- [Your computer](docs/your-computer.md): what LCW changes and keeps, and how to take it off
- [Inside LCW](docs/inside-lcw.md): who does what
- [Billing](docs/billing.md): API keys, dollars and proxies

[An example pull request](https://github.com/rossetv/lcw/pull/52) · [Security](SECURITY.md) · [License](LICENSE)
