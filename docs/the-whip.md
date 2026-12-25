# The Whip

The Whip is a Claude Code session you set to watch your other ones, with an LCW run or without.

<p align="center"><img src="pictures/whip.svg" width="830" alt="One night with the Whip, from 23:10 to 08:15, down one timeline. You start it and go to bed; it asks first whether each session’s work makes sense for you, so a session that had moved old orders for hours, though you wanted an empty list, drops that work. Later it tells a session that its merge has landed and follows a program’s memory to its cause, and in the morning, when a session says no twice, it calls you with both sides and you settle it."></p>

## Start it

Type this in a spare tab, and leave the tab open:

```
/whip
```

One Whip runs at a time, and a tab that is driving a run cannot be it. LCW may offer you one, and never starts it unasked.

The tab renames itself "The Whip". When it is woken it can clear its conversation, keeping what you told it. Text you type there and do not send holds it back.

## While you are away

Sessions get its advice as messages. Each checks it, then acts or says why not. The Whip stops nobody, and never edits, merges or approves anything.

It also looks for sessions going in circles, two on the same work, a strained computer, and private data on its way out. Add names, addresses and domains it must guard, one a line, to `~/.lcw/whip/private.txt`.

To be called on your phone, turn on Remote Control in its tab and allow push notifications in `/config`. At night the phone rings only for what cannot wait.

## Talk to it

| You say | It does |
|---|---|
| "How are things?" | tells you whether each session's work makes sense |
| "The laptop is busy tonight" | passes your words to the sessions they concern |
| "Run up to 90%" | works on past its usual mark |
| "Stop whipping" | stops, and tells you what happened |

When you come back, it sums up what happened, what waits on you and what is filling your disk. It clears a place only when you say yes to that one.

## What it uses

LCW looks every minute without calling a model. To judge whether work makes sense, the Whip has a fresh reader on Opus: at most 12 readings a day for each session, and none when nothing is new.

At its usage mark, 75% of your week unless you say otherwise ([dollars](billing.md) on an API key), it rests. LCW still calls you about what needs no judgment, such as a session that stopped on an error.

## Your memory notes

Once a week the Whip reads up to ten of the notes sessions keep in Claude Code's memory, and removes those that are only rules on how sessions should work: these belong in LCW or your own instructions. It is the one thing it removes without asking. It copies each first and tells you which went. Ask, and it puts a note back for good.
