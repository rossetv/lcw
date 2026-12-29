# Build: a Build's own

- **The intent** is in spec.md and brainstorm.md. A worker's brief gives the words of the requirements its task serves, with anything from the brainstorm that bears on it and the path of spec.md.
- **For a screen**, the brief gives the approved picture or its exact values, and the path of the prototype where the person approved one.
- **Fix tasks** are F1, F2 and on.
- **The small faults** are listed in faults.md in the run folder (`build/review.md`). Give the milestone's check its path.
- **A defect that was there before the change**, raised by a milestone's check, is handled as `build/review.md` says: offered to the person, and left unless they ask for it. Ask the check to mark it so in faults.md, and to put a security hole only in its report.

When every task, the fixes included, is done, parked or dropped:

```
lcw stage Review
lcw checkpoint "Review: read its stage files and launch round 1 together: the last milestone's check (<n>, from <its start> to <its end>), a reviewer for each review group, and your own check; <any earlier check still out, by id>; <the fixes of each workstream's last milestone, by commit id and problem>"
```

Once the round's fixes are under way, the next checkpoint says `"Review round <n>: read its stage files and send each fix back to its reviewer, as the ledger names them"`.
