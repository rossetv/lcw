# A sweep with one pull request at the end

Read it when the charter chooses this way, or there is no GitHub remote, and again after a compaction. The waves gather on `lcw/<name>`, on this machine, and the person gets one draft pull request from there. Until the sweep ends nothing is pushed.

**Landing.** `lcw wave take --wave <n>` just before the final checks, so that they see what has landed; waves that one run covers together leave it until they land. That run merges them onto `lcw/<name>`. `lcw wave shipped --wave <n>` moves `lcw/<name>` forward to the wave. Waves land one after another, each taking in first what landed before it; where LCW says one lacks some, take it in and run it again.

**The end.** If `git rev-list --count <default branch>..lcw/<name>` prints more than 0, open the pull request for everything:

1. Find a worktree that stands at the branch's commit: `git worktree list` shows each one's, `git rev-parse lcw/<name>` the branch's. The last wave to land usually has it; otherwise `git worktree add <folder> lcw/<name>`, removed after the push.
2. Write the text as `stages/ship.md` says, then:

```
git -C <that worktree> push -u origin lcw/<name>
gh pr create --draft --head lcw/<name> --base <default branch> --title "<title>" --body-file <file>
lcw finish --pr <url>
```

With no way to push, `lcw finish --branch lcw/<name>`. If it prints 0, `lcw finish`, and the report says that no wave changed anything.
