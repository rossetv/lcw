# Several sessions

Open as many Claude Code sessions as you like, in one project or several. LCW lets them know of each other, so you need not carry messages between them. A session drives one run at a time, so a second run wants a second tab.

<p align="center"><img src="pictures/sessions.svg" width="830" alt="Two Claude Code sessions, Bakery: Ines and Bakery: Otto, work in one project. Each says what it is on and which files it is about to change, and Otto, the later one, is told of Ines. Both change cart.js: LCW tells Otto that Ines has changed it too, nothing is stopped, and they settle it in two lines of talk. Ines lands first, Otto is told “Main has moved”, takes main in, and then lands too."></p>

## Side by side

LCW names each session after its project, such as `Bakery: Ines`, once its conversation has begun. A name you gave stays.

The rest happens without you. At its first message, a session hears of the others already at work in its repository. They hear of it when they edit a file it is changing too, or when it is about to land. Between them they agree who takes what. When one has too much, it offers a piece to a session with room, along with what you asked for in your own words. Where they disagree, they test it, and once they are only repeating themselves a [fresh reader](inside-lcw.md) hears both.

Nothing is locked. A session that edits a file another has changed, or plans to change, is told so and decides what to do. "Main has moved" reaches a session whose unfinished work is now behind: it names any of its files that main changed too, and the session takes main in before it lands. When the computer is overloaded, a session using more than its share of it, or any session when none is, is advised as it starts an agent to hold back those that run tests or drive a browser.

## Teams

Sessions working towards one goal can form a team, even across projects. Ask them to, or they may join up themselves.

<p align="center"><img src="pictures/team.svg" width="830" alt="Three sessions in two projects. Bakery: Ines and Courier: Maeve are the team “Delivery times”: they write short lines in a shared chatter, and each is shown only the lines new to it, with nobody woken; Bakery: Otto works on its own. Ines, who has the crown, asks you the team’s question in her own tab, which rings once, and the crown stands beside her name in the list of sessions and on her status line, while Maeve’s status line names the team without it."></p>

One member can be the one who speaks to you. It talks to you for the team and helps organise the work, but gives no orders. If you keep directing the team through another member, that one can take over. You can also just tell it to.

The team's chatter wakes nobody: a member reads what is new at its next step, and an idle one when something wakes it. A message from one session to another does wake it.

Each team has a folder on your computer, named for when it was opened, and it stays after the team ends:

```
~/.lcw/goals/delivery-times_2026-03-14_09-12-05/
  chatter.txt    every line of the chatter, struck ones marked
  messages.txt   what members wrote to each other directly, in full
```

## The list of sessions

```
/sessions
```

It opens a list of every session open on your computer, and the same command closes it. Teams come first, with a crown ♛ on the one who speaks to you, then the sessions on their own. Each shows what it is on and whether it works, is idle or waits on you, and each team the latest of its chatter. A session on a team also names it on its status line, with the crown if it speaks to you.

A question from a session appears, and rings once, in that session's own tab. Elsewhere, the list shows that it waits on you.

### You can close these

These are the tabs idle for half an hour with no open work found. `claude --resume` brings a closed one back.

A tab stays off that group while anything is left, and its row can say why: an agent or command still running, an unfinished run, a wake-up it set, something it waits for, files changed or about to be changed that are not on main, a pull request not merged yet, or "its question to you is unanswered". The Whip stays, as does a tab another waits for, and a team's speaker while a teammate cannot be closed. Where LCW cannot tell whether a tab holds work, it says so.

A question written without a question mark goes unnoticed, so glance at a tab before closing it.

To have one session watch over all the others, see [the Whip](the-whip.md).
