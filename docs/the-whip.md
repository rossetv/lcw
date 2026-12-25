# The Whip

The Whip is a Claude Code session you set to watch your other ones. It asks first whether their work makes sense for you, and calls you when it cannot settle something.

<p align="center"><img src="pictures/whip.svg" width="830" alt="One night with the Whip, from 23:10 to 08:15, down one timeline. You start it and go to bed; it asks first whether each session’s work makes sense for you, so a session that had moved old orders for hours, though you wanted an empty list, drops that work. Later it tells a session that its merge has landed and follows a program’s memory to its cause, and in the morning, when a session says no twice, it calls you with both sides and you settle it."></p>

## Start it

Type this in a spare tab, and leave the tab open:

```
/whip
```

It watches every other Claude Code session open on the computer, with an LCW run or without one. LCW offers you one when three or more runs are at work, or one looks like a long one, and never starts it unasked. One Whip runs at a time, and a tab that is driving an LCW run cannot be it.

The tab renames itself "The Whip" and clears its conversation when it is woken, keeping what you told it, unless an agent of its own is out or you have just been talking to it. Text you type there and do not send holds it back.

## While you are away

- Sessions get its advice as messages. Each checks it, then acts or says why not. The Whip stops nobody, and never edits, merges or approves anything.
- It also looks for a question you have left unanswered, a session waiting for no good reason or going in circles, "merged" or "passing" that git or GitHub does not show, a drift from what you asked, two sessions on the same work, a strained computer and private data on its way out. Anything odd it digs into until it knows the cause.
- To call you it shows a box in its tab, with a ring. For your phone, turn on Remote Control in that tab and allow push notifications in `/config`. At night the phone rings only for what cannot wait.

The private data it guards against starts with this computer's name and your git email. Add names, addresses and domains, one a line, to `~/.lcw/whip/private.txt`.

## Talk to it

| You say | It does |
|---|---|
| "How are things?" | tells you whether each session's work makes sense |
| "The laptop is busy tonight" | passes your words to the sessions they concern |
| "Run up to 90%" | works on past its usual mark |
| "Stop whipping" | stops, and tells you what happened |

When you come back, it sums up what happened and what waits on you, including what is filling your disk. It clears a place only when you say yes to that one.

## What it uses

LCW looks every minute without calling a model. It wakes the Whip for what cannot wait, and every 45 minutes with what is new. To judge whether work makes sense it has a fresh reader, on Opus, see only your words and the list of work: at most 12 readings a day for each session, and none when nothing is new.

At its usage mark, 75% of your week unless you say otherwise, it rests. LCW still calls you about what needs no judgment, such as a session that stopped on an error or private data going out. Paying per token, see [Billing](billing.md).

## Your memory notes

Sessions keep notes in Claude Code's memory. Once a week the Whip reads up to ten and removes those that are only rules on how sessions should work, which belong in LCW or your own instructions. Facts stay, and so does any note it is unsure of. This is the one thing it removes without asking. It copies each first, tells you which went, and names any wish written nowhere else. Ask, and it puts a note back for good.
