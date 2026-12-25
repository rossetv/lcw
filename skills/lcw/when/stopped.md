# When the person pauses or stops the run

**Pause** ("hold on", "stop for now"). Let running agents finish, `lcw pause human`, and wait. The run stays paused until they say carry on.

**Carry on.** `lcw resume`, then `lcw status`, and go on from the next step.

**Stop for good.** Launch nothing more, let running agents finish, do what fits below, then `lcw stop`, and tell them where the records are.

- A Build whose draft pull request is open: close it with a line that the work was stopped, unless they want it kept, and tell them.
- A Sweep: name parked.md too. With one pull request at the end, open it first for what has landed, as `sweep/end.md` says.
