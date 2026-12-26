# When the person pauses or stops the run

**Pause** ("hold on", "stop for now"). Let running agents finish, `lcw pause human`, and wait. The run stays paused until they say carry on.

**Carry on.** `lcw resume`, then `lcw status`, and go on from the next step.

**Stop for good.** Launch nothing more, let running agents finish, do what fits below, then `lcw stop`, and tell them where the records are. Never stop a run in order to push its work.

- A Build whose draft pull request is open (one stopped before Ship has none): close it with a line that the work was stopped, unless they want it kept, and tell them.
- A Sweep: `sweep/hunt.md` says, where the sweep ends, what comes before `lcw stop` and what after it: the clean-up and the report.
