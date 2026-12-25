# Using LCW

You ask Claude for things in plain words. This page is what LCW shows you, what you can say, and what to do when something looks wrong.

## Your screen

<p align="center"><img src="pictures/screen.svg" width="830" alt="A terminal while LCW works on a Build. Above the prompt, a card shows the run’s name and time, how it is going, its share of your week, its six stages, its tasks, and each agent with its model, tokens and time. Under the prompt, two rows beside a small creature show the session’s model and how full its context is, its team, the repository and branch, and your week’s usage against the 75% mark LCW stops at."></p>

While a session drives a [run](runs.md), a card stands above the prompt:

| Row of the card | Shows |
|---|---|
| top | a Build or a Sweep, the run's name, and how long it has run |
| state | running, with you, paused or finished, a sentence on where things stand, and what the run has used of your week (dollars on an [API key](billing.md)) |
| needs you | the questions waiting for your answer. Answer by number: "1 yes, 2 UTC" |
| stages | done, current and still to come |
| detail | how far the current stage is, such as tasks done, running and left |
| waves | in a Sweep, a line for each wave that is open, with its stage and progress |
| agents | each agent's task, model, tokens and time. An amber or red mark means it has gone quiet |

Click an agent to read its conversation and talk to it. Click a wave to fold its agents away.

Under the prompt are two status rows, in every session, with a small creature beside them:

| Row | Shows |
|---|---|
| first | the model and effort, how full the conversation's context is, your team if the session is in one (with ♛ when this session is the one that speaks to you for it), and the repository and branch |
| second | your week's usage against the mark LCW stops at, when the week resets, and whether you are under or over an even pace |

At the right edge, both rows may also count the lines your work has added and removed. A narrow terminal drops some of this. Teams are on [several sessions](several-sessions.md).

## Questions with buttons

<p align="center"><img src="pictures/box.svg" width="830" alt="The same question from a session in three windows, each lower than the last. The high one shows every answer with what it means, the lower one puts the question over a row of buttons, and the very low one fits the question and the same buttons into three rows. A press on the pink button, the one Claude recommends, answers at once."></p>

Any session can put a question to you in a box above the prompt, in a run or not. Press a button, or type your answer at the prompt. A pink button is the one Claude recommends. "Other…" and "Answer now" leave the prompt for your own words. "Later" hides the box: in a run until another question comes, otherwise until the session next stops.

A box that waits on your choice rings once, through your Claude Code notification setting. In a low window a question takes a shorter form, down to three rows.

## What you can say

| Say | What happens |
|---|---|
| "pause", "carry on" | Running agents finish and nothing new starts, until you say carry on |
| "stop the run" | It ends for good, and its records stay. A Build's open draft pull request is closed unless you want it kept. A Sweep with one pull request at the end pushes what has landed, if all of it passed review, and opens a draft |
| "are we done yet?" | Claude says what works and what is open. In a Build whose main things work, you can ship now or keep going |
| "why is this slow?" | Claude says where the time went and what it would cut |
| "run up to 90%" | This session's usage mark moves to 90% of your week, from the usual 75% |
| `/sessions` | The list of your open sessions opens beside the conversation; type it again to close it ([several sessions](several-sessions.md)) |
| `/whip` | This session watches your others ([the Whip](the-whip.md)) |
| "what would tidying LCW's old runs clear?" | Claude lists the large files finished runs left; say "clear them" to remove them |
| "how does LCW work?" | Claude teaches you, a step at a time |
| "set up LCW" | LCW's status rows and settings are put in place ([what it changes](your-computer.md)) |
| "uninstall LCW" | Your settings go back. Then run `/plugin uninstall lcw@lcw` |

## What LCW brings up by itself

Some boxes appear without a question from Claude: you have reached your usage mark, an update is ready, a run stopped halfway, a run is about to work on its own and could use the computer kept awake, finished branches can be cleaned up, or a [Whip](the-whip.md) is worth starting.

A session that writes a memory note is reminded to keep facts about your setup there, not rules on how sessions should work. Tell those to LCW, or put them in your own instructions.

## Long conversations

A run saves where it is as it goes. From about 200,000 tokens it can compact its conversation, and it does near the end of the model's window, then carries on from its records. A session with no run is told at about 200,000 tokens, and again at each further 200,000, to write down where the work stands and start fresh, or hand the next piece to a fresher session. Nothing is compacted or stopped for it. LCW learns the size from its status rows, so with a status line of your own, a session with no run is not told, and a run compacts at every checkpoint.

## Your product's look

A `DESIGN.md` at the root of a repository is optional. Where there is one, Claude follows it in anything your product's users see, and changes it only with your yes. A complete redesign is drawn free of it, and choosing one of those designs is your yes to change the file.

## If something is off

- Clicks do nothing: they need Claude Code's fullscreen renderer. LCW turns it on once, from your next start, unless you have chosen a renderer; `/tui default` goes back. Without clicks, press a button with ctrl+x, Tab, Enter, and reach an agent with ctrl+x, Tab, Tab, Enter.
- The status rows are missing: `~/.lcw/statusline.log` says why. If it is empty, say "set up LCW". If you already had a status line of your own, LCW leaves it until you say that.
