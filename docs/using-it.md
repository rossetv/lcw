# Using LCW

<p align="center">
  <img src="pictures/screen.svg" width="830" alt="LCW on your screen: a question box with buttons, the recommended one in pink; the run's card with its health, its share of your week, its six stages and each agent with its model, tokens and time; and under the prompt the mascot, the session's model and context, and the week's usage against your mark.">
</p>

## What you can say

| Say | What happens |
|---|---|
| "pause", "carry on" | Running agents finish and nothing new starts, until you say so |
| "stop the run" | It ends for good; its records stay |
| "run up to 90%" | This session's usage mark moves from 75% of the week |
| "why is this slow?" | Claude says where the time went and what you could cut |
| `/sessions` | A list of your open sessions, beside the conversation; type it again to close it: [several sessions](several-sessions.md) |
| `/whip` | This session watches your others: [the Whip](the-whip.md) |
| "what would lcw tidy clear?" | Claude lists the large files finished runs left; say "clear them" to do it |
| "how does LCW work?" | Claude teaches you, a step at a time |
| "set up LCW" | The status rows come back |
| "uninstall LCW" | Your settings go back; then run `/plugin uninstall lcw@lcw` |

## What LCW brings up

A session with no run is told when its conversation passes 200,000 tokens, and again each further 200,000: it should write down where the work stands and start fresh.

Once a week, an idle session reads up to ten of your memory notes, from any project, and removes those that are rules on how sessions should work. Facts stay, and so does any note it is unsure of. It tells you which went, where the copies are, and any wish in them that neither LCW nor your own instructions hold yet. To have one back, ask any session to copy it from that folder: the check never takes it again.

A session that writes a memory note is reminded to keep facts about your setup there, not rules on how sessions should work: tell those to LCW, or write them in your own instructions.

## Your product's look

A `DESIGN.md` at the root of a repository is optional. Where there is one, Claude follows it in anything your product's users see, as it follows `CLAUDE.md`, and changes it only with your yes. Keep it short.

## If something is off

- **Clicks do nothing.** They need Claude Code's fullscreen renderer. LCW turns it on once, from your next start, unless you have chosen a renderer; `/tui default` goes back. Without clicks, reach an agent with ctrl+x, Tab, Tab, Enter.
- **The rows are missing.** `~/.lcw/statusline.log` says why. If it is empty, say "set up LCW".
