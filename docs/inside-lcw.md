# Inside LCW

<p align="center"><img src="pictures/agents.svg" width="830" alt="Who does what in LCW, from top to bottom. Your session, on the model you chose, knows what you asked for, sends fifteen agents and decides; an advisor on Fable gives it a second opinion at any time. Before your yes, probes and three design agents work; then a Build is written down, built and checked, each agent shown with its job and its usual model, and each group with the record it leaves, from brainstorm.md or charter.md to the ledger."></p>

The models in the picture are defaults: your session picks one at each launch. A task that fails twice goes to a fresh Opus agent. Fable only advises, and never writes code.

## Why reviewers never see the reasons

Someone who knows why a thing was done stops asking whether it is right. So each of these starts fresh:

| Agent | What it is kept from |
|---|---|
| `spec-writer`, `planner` | your conversation: they work from what was recorded, so a gap shows |
| `spec-reviewer` | the record of your conversation, until it has explained the spec back |
| `code-reviewer` | the spec and every decision |
| `requirements-reviewer` | every decision made along the way: it holds the result against the spec, or a Sweep's charter |
| `blind-designer` | the screen as it looks today, and your project's design rules |

A reviewer therefore questions choices that were made on purpose. Your session weighs each point against what you asked: it changes the work, or keeps it and writes down why. Only a real problem fails a review, not wording or style, and it goes on for as many rounds as that takes.

## The fresh reader

It checks whether your session has drifted from what you said.

<p align="center"><img src="pictures/fresh-eyes.svg" width="830" alt="You said the test orders are made up and to delete them, but the run made up a rule: keep a copy of each. About every two hours of work a script puts everything you said and the list of the run’s work in one file, and a fresh reader who sees nothing else says that this makes no sense. The run then drops the rule, or shows why not with your own words or a fact it checked, or disagrees: a second fresh reader hears both sides, and if the point comes up again you settle it."></p>

One starts sooner if you complain about the time or the sense of the work. There are at most twelve a day in a run, and none when nothing is new. The work carries on meanwhile.

The reader is a separate Claude (Opus) on your account, with no tools. It gets your own messages in this repository, including those to your other sessions, and those to the run's sessions wherever you opened them, a list of the work, and what earlier readers said and were answered. Secrets LCW recognises are taken out first. What LCW keeps of this is in [LCW on your computer](your-computer.md#what-it-keeps).

A point made twice that you have not settled appears in a box above your prompt. With [a Whip](the-whip.md) watching, the Whip calls you instead.
