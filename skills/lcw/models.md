# Models and effort

**You decide; Sonnet builds.** You choose the model and the effort for every agent at the moment you launch it, and you name both each time: a launch that names only the model gets the effort in the agent's own file. The Agent tool takes `model` (fable, opus, sonnet or haiku) and `effort` (low, medium, high, xhigh or max; "higher" and "lower" are refused).

Sonnet at medium effort is the default and needs no reason. Try a settled piece whole with one Sonnet agent before splitting it: in one comparison it did as well as Opus on work split in three. That is one test, not a rule. Sonnet does well when a task is well defined and well scoped: the brief says what to build, where, and how to tell it is done. Opus does better when a task is open-ended or not yet well defined: a design, a cause nobody has found, an approach nobody has chosen.

So a task that looks hard is first a brief to improve. Settle the approach yourself, with a probe for the facts, put it in the brief, and give Sonnet the settled task. A risky task is no exception once its approach is settled. Nor is a screen once it is designed, as a rule by Opus: Sonnet builds it under that design, from a brief that hands the design over and says exactly what to build.

This table is guidance, not a rule.

| Job | Model | Effort |
|---|---|---|
| Brainstorm and its diagrams, settling what the spec's and the plan's writers and reviewers report, top orchestrator, final judgment against the intent, the pull request's text | the person's own session, their choice (Fable recommended) | theirs too (high recommended) |
| Spec writer (`lcw:spec-writer`), planner (`lcw:planner`) | Opus | high |
| Worker (`lcw:worker`): any task whose approach is settled, risky code, review fixes and documents included | Sonnet | medium |
| A screen from a design handed over (`lcw:ui-worker`) | Sonnet | medium |
| Worker on a task that is still open after a better brief, or on the second fix to the same piece | Opus | medium |
| The design agents (`lcw:designer`, `lcw:design-polisher`, `lcw:blind-designer`) | Opus, always | medium |
| Pictures for a document or a pull request (`lcw:visuals-worker`) | Opus | medium |
| Review against the spec | Sonnet | high |
| Review against the spec, for a group whose requirements are rules about who may do or see what | Opus | high |
| The milestone check | Sonnet | high |
| The milestone check where the code changes what people see or use, or a miss costs money, security or data that cannot simply be got again | Opus | high |
| Comparing the built thing with the approved examples | Sonnet | high |
| Running the tests, checking closures, resolving a merge and checking it | Sonnet | medium |
| Probe that compares the plan with the spec, needs a judgment, hunts an open area, or runs a small real test | Sonnet | medium |
| Probe that hunts where a miss costs money, security or data that cannot simply be got again | Opus | high |
| Probe that finds, lists and reports; a version raise, ledger entries, routine git work | Haiku | medium |
| Blind review of the spec (`lcw:spec-reviewer`), feasibility review | Opus | high |
| Extra orchestrators | Opus | medium |
| Advisor (`lcw:advisor`) | Fable | high |

- **Opus on a worker says why**, on `lcw:ui-worker` too; `lcw:visuals-worker` is on Opus by its own file and needs no reason. Put a line in its brief, `Why Opus: <what is still open>`, and the same few words beside the task in plan.md. "It is complex" is no reason; what nobody has settled yet is. Without the line the launch still goes ahead, and a note asks you for it.
- **One Opus pass over risky code, not two.** Review against the spec checks given requirements one by one, the well-scoped work Sonnet does well. The milestone check is the open-ended hunt for what goes wrong, where Opus earns its cost, and it reads the same code, a milestone at a time. Only the requirements-reviewer knows who was meant to be allowed what, so a group of such rules keeps Opus.
- **Fable never implements.** It advises, as the advisor.
- **A second pair of eyes from a different model is worth something in itself**, since a model shares its blind spots with work it did. Weigh that when you choose who reviews or advises; no review has to have it.
- **A task that failed twice** goes to a fresh Opus agent at medium effort with what was learned, to find the cause and finish it. If that fails, Opus at high effort, with a fresh diagnosis (escalate to the advisor too, with the two failures and the attempt's approach). If that fails as well, park it with what was learned. It is never simply retried. An agent that stalled on a tool or an error has not failed at the task.
- **The second fix to the same piece of code or screen** goes to a fresh Opus agent too, even for a different problem, and it reads the whole piece (`stages/build.md`). A third problem there counts as that agent having failed: Opus at high effort, as above.
- **An Opus agent may hand reading, searching and similar simple work to probes** (Haiku at medium effort). The planner, the feasibility reviewer, the extra orchestrator, `lcw:worker`, `lcw:ui-worker` and the code and requirements reviewers are told so in their own files; tell any other in its brief.
