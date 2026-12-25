# Using LCW

## Your screen

<p align="center"><img src="pictures/screen.svg" width="830" alt="A terminal while LCW works on a Build. Above the prompt, a card shows the run’s name and time, how it is going, its share of your week, its six stages, its tasks, and each agent with its model, tokens and time: click one to talk to it. Under the prompt, two rows beside a small creature show the session’s model and how full its context is, its team, the repository and branch, then lines added and removed if they fit, your week’s usage against the 75% mark LCW stops at, when the week resets, and if you are under or over an even pace."></p>

The card also lists the questions waiting for you: answer by number, such as "1 yes, 2 UTC". In a Sweep it has a line for each open wave; click one to fold its agents away. An amber or red mark beside an agent means it has gone quiet.

On an [API key](billing.md) the usage is in dollars. A narrow terminal shows less. What a team is, and the crown ♛, is on [several sessions](several-sessions.md#teams).

## Questions with buttons

<p align="center"><img src="pictures/box.svg" width="830" alt="The same question from a session in three windows, each lower than the last. The high one shows every answer with what it means, the lower one puts the question over a row of buttons, and the very low one fits the question and the same buttons into three rows. A press on the pink button, the one Claude recommends, answers at once."></p>

Any session can ask you something this way, in a run or not. A box that waits on your choice rings once, through your Claude Code notification setting. In a run, "Later" hides it until another question comes.

LCW uses such boxes itself, for example when an update is ready or a run stopped halfway.

## What you can say

| Say | What happens |
|---|---|
| "pause", "carry on" | Running agents finish and nothing new starts, until you say carry on |
| "stop the run" | It ends for good. A Build's open draft pull request is closed unless you want it kept. A Sweep with one pull request at the end opens it with what has landed, if all of that passed review |
| "are we done yet?" | Claude says what works and what is open |
| "why is this slow?" | Claude says where the time went and what it would cut |
| "run up to 90%" | This session's usage mark moves to 90% of your week, from the usual 75% |
| `/sessions` | [The list of your open sessions](several-sessions.md#the-list-of-sessions) opens; type it again to close it |
| `/whip` | This session watches your others ([the Whip](the-whip.md)) |
| "how does LCW work?" | Claude teaches you, a step at a time |
| "set up LCW" | LCW's status rows and [settings](your-computer.md) are put in place |
| "uninstall LCW" | Your settings go back. Then [take the plugin off](your-computer.md#taking-it-off) |

## Long conversations

A long run can compact its conversation, and carries on from its records.

A session with no run is told at about 200,000 tokens, and at each further 200,000. It can then write down what matters and compact itself when its turn ends, carrying on with the next step, or hand that step to a fresher session. A message of yours sent before the compaction starts cancels it, and so does stopping the turn.

## If something is off

- Clicks do nothing: they need Claude Code's fullscreen renderer. LCW turns it on once, from your next start, unless you have chosen a renderer. Without clicks, press a button with ctrl+x, Tab, Enter, and reach an agent with ctrl+x, Tab, Tab, Enter.
- The status rows are missing: `~/.lcw/statusline.log` says why. If it is empty, or you have a status line of your own, say "set up LCW" to put them in.
