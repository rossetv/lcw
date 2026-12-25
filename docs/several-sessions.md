# Several sessions

Open as many Claude Code sessions as you like, in one project or several. LCW lets them know of each other, so you need not carry messages between them. A session drives one run at a time, so a second run wants a second tab.

<p align="center"><img src="pictures/sessions.svg" width="830" alt="Two Claude Code sessions, Bakery: Ines and Bakery: Otto, work in one project. Each says what it is on and which files it is about to change, and Otto, the later one, is told of Ines. Both change cart.js: LCW tells Otto that Ines has changed it too, nothing is stopped, and they settle it in two lines of talk. Ines lands first, Otto is told “Main has moved”, takes main in, and then lands too."></p>

A session with too much to do offers a piece to one with room. When the computer is overloaded, LCW can advise a session to hold back agents that run tests or drive a browser.

## Teams

Sessions working towards one goal can form a team, even across projects. Ask them to, or they may join up themselves.

<p align="center"><img src="pictures/team.svg" width="830" alt="Three sessions in two projects. Bakery: Ines and Courier: Maeve are the team “Delivery times”: they write short lines in a shared chatter, and each is shown only the lines new to it, with nobody woken; Bakery: Otto works on its own. Ines, who has the crown, asks you the team’s question in her own tab, which rings once, and the crown stands beside her name in the list of sessions and on her status line, while Maeve’s status line names the team without it."></p>

The crown ♛ marks the one who speaks to you for the team. It gives the others no orders. To have another one do it, tell that one.

A line in the chatter that reports what you said can keep your own message with it, found in the transcript, so nobody has to take the writer's word; a quote LCW cannot find is refused. A decision of yours that goes on holding can be marked with whom it binds, and stays in view for every member until someone strikes it.

The team's record stays on your computer after the team ends, in a folder such as `~/.lcw/goals/delivery-times_2026-03-14_09-12-05/`. Its `messages.txt` is the log of what members wrote to each other directly. `lcw goal list` lists the teams kept on your computer, open and ended, and where their files are.

## The list of sessions

Type `/sessions` to open the list of every session open on your computer, and again to close it. It shows what each is on and whether it works, is idle or waits on you.

At its end, **You can close these** holds the tabs idle for half an hour with no open work found. `claude --resume` brings a closed one back. A tab with something left stays off it, and its row can say why, such as a pull request not merged yet or "its question to you is unanswered".

A question written without a question mark goes unnoticed, so glance at a tab before closing it.
