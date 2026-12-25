# Several sessions

<p align="center">
  <img src="pictures/sessions.svg" width="830" alt="Two sessions at work in one project, Shop: Hana and Shop: Omar. Each has a line with its name, what it says it is on, the files it changed and whether it works or waits on you, and each sees the other's. Both change cart.js, so Omar, the later one, is told that Hana has changed it too; nothing is stopped, and they settle it as equals. Hana waits on you: LCW's pink box in her tab asks the question and rings once, and /sessions in any tab lists every open session by team, with a crown on the one who speaks to you, Hana and her question, then those on their own, then those you can close. Hana and Tom, a session in another project, are one team with one chatter, a decision among its lines; each is shown only the lines new to it, and nobody is woken.">
</p>

This happens by itself. Before they build, sessions in one project agree who takes what. When they disagree a test settles it, and once they only repeat themselves a fresh reader hears both. A busy session offers work to the others, and what you told one counts for them too, since they read your own words. When the computer is busy, the session over its share is advised to hold back agents that test or drive a browser. When main has moved under work a session has not landed, it is told so, and which of its files main changed too.

Each session drives one run, so open another tab for a second one. LCW names every session, run or no run, such as “Shop: Hana”, so you and the other sessions can tell who is who; a name you gave stays.

```
/sessions
```

It lists teams first (sessions that share a goal), with a crown ♛ on the one who speaks to you, then the rest. A session on a team names it on its status line, and the one who speaks to you has the crown there too, so you know which tab to talk to. The same command closes the list; Esc does not.

A team shares one chatter, and the list shows its last two lines. All of it is kept; a session is shown the lines new to it, or the newest ten when it joins, and strikes one that turned out wrong. A line that reports what you said can carry your own message: LCW finds it in the transcript, keeps it whole with the line and marks the line, so whoever reads it need not take the writer's word. Those messages stay in the team's folder on your computer. A decision of yours that goes on holding, such as “nothing is merged before two reviews”, can be marked with whom it binds: a member who joins, or comes back from a compaction, then gets it above the newest lines, until someone strikes it. Each team has a folder of its own in LCW's home (`~/.lcw`), `goals/<name>_<date>_<time>/`, named for when it was opened, and it stays there after the team ends: every line is in its `chatter.txt`, which you can read and whose path the list shows, and a struck line stays there, marked. What two members write to each other directly stays out of the chatter: it is kept whole in the folder's `messages.txt`, with the second it was sent, for you to check later; `lcw goal show` says where. `lcw goal list` lists the teams kept on your computer, open and ended, with where each one's files are. Whichever member you talk to can take over as the one who speaks to you.

Any session can put a question to you in LCW's pink box, for a small change too: it does so when it works on without you, and asks in plain words when you have just written to it. The box shows in that session's own tab and rings once; in other tabs only the list says that it waits on you. A question that holds nothing up neither rings nor counts as waiting. The box goes when you press a button, or once the session has read your reply and finished its turn, unless it says that the reply left the question open. Later hides it until the session next stops.

“You can close these” names the tabs idle for half an hour with nothing going: no agent, command or run, no wakeup set, nothing they wait for, no question you have not answered and no work left off main. It keeps back the Whip, a team's speaker while a teammate cannot be closed, a tab another waits for by name and one with files it is about to change. Where a repository the session used holds unmerged work nobody else has, it says that it cannot tell. A question put with no question mark is not seen, so such a tab may still have asked you something; `claude --resume` opens a closed session again.

Want someone to watch them all? That is [the Whip](the-whip.md).
