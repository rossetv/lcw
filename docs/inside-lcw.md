# Inside LCW

Your session holds what you asked for and does the deciding; LCW's fifteen agents do the reading, building and checking. How the stages follow each other is in [From asking to a pull request](runs.md).

<p align="center"><img src="pictures/agents.svg" width="830" alt="Who does what"></p>

The session you talk to runs on the model you chose (Fable at high effort is recommended). The agents' models in the picture are defaults: your session picks one at each launch. A task that fails twice goes to a fresh Opus agent, and Fable only advises, never writes code.

A run launches only LCW's agents. Where none of them can do a job, Claude records why in the run's notes and uses another.

## Why reviewers never see the reasons

Someone who knows why a thing was done stops asking whether it is right. So several agents start fresh, without what led to the work they look at:

| Agent | What it is kept from |
|---|---|
| `spec-writer`, `planner` | your conversation: they work from what was recorded, so a gap shows |
| `spec-reviewer` | the record of your conversation, until it has explained the spec back from the spec alone |
| `feasibility-reviewer` | the writing of the spec: it did not write what it is checking |
| `code-reviewer` | the spec and every decision: it gets the commits and asks whether the code is right |
| `requirements-reviewer` | every decision made along the way: it gets the spec (a Sweep's charter) and checks the result against it |
| `advisor` | your conversation: it reads the run's records and the doubt |
| `blind-designer` | the screen as it looks today, and the design rules of your project |

The other seven are `probe`, `worker`, `ui-worker`, `visuals-worker`, `orchestrator`, `designer` and `design-polisher`. When you will pick between two designs, two are drawn at once, and neither designer is told of the other.

A reviewer therefore questions choices that were made on purpose. Your session, which knows the reasons, weighs each point against what you asked: it changes the work, or keeps it and writes down why. A review fails only for a real problem, not for wording or style, and it goes on for as many rounds as that takes.

## The fresh reader

Reviewers check the work. The fresh reader checks whether your session has drifted from what you said.

<p align="center"><img src="pictures/fresh-eyes.svg" width="830" alt="Someone who knows only your words"></p>

In a run, LCW starts one about every two hours of work, and sooner if you complain about the time or sense of it, or a requirement fails its check twice. None starts before you approve, while the run waits for you, is paused or is at your usage mark, or when nothing is new. There are at most twelve a day, and the work carries on meanwhile. Claude can also ask one a question before it adds a rule of its own or asks you about more than about an hour of work.

The reader is a separate, one-time Claude (Opus, medium) on your account, with no tools. It gets your own messages in this repository, including those to your other sessions, a plain list of the work, and the points earlier readers made with their answers. Secrets LCW recognises are taken out first. It needs Claude Code 2.1.353 or newer. What LCW keeps of this on your computer is in [What LCW keeps on your computer](your-computer.md).

A point made twice that you have not settled appears in a box above your prompt, with "Stop that work", "Carry on" and "Other…". With [a Whip](the-whip.md) watching, it calls you instead. On a run of five hours or more, the card also shows the reader's verdict, such as "Day 3: good work, two pieces left."
