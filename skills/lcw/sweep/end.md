# A sweep with one pull request at the end

Also the way where there is no GitHub remote. The waves gather on `lcw/<name>`, on this machine, and the person gets one draft pull request from there. Until the sweep ends nothing is pushed.

**Landing.** `lcw wave take --wave <n>` just before the final checks, so that they see what has landed; waves that one run covers together leave it until they land. That run merges them onto `lcw/<name>`. `lcw wave shipped --wave <n>` moves `lcw/<name>` forward to the wave. Waves land one after another, each taking in first what landed before it; where LCW says one lacks some, take it in and run it again.

**The end.** `lcw/<name>` may be pushed only while it holds no wave whose Review has not passed. If `git rev-list --count <default branch>..lcw/<name>` prints more than 0, open the pull request for everything:

1. Find a worktree that stands at the branch's commit: `git worktree list` shows each one's, `git rev-parse lcw/<name>` the branch's. The last wave to land usually has it; otherwise `git worktree add <folder> lcw/<name>`, removed after the push.
2. Write the text as `stages/ship.md` says, then:

```
git -C <that worktree> push -u origin lcw/<name>
gh pr create --draft --head lcw/<name> --base <default branch> --title "<title>" --body-file <file>
lcw finish --pr <url>
```

The whole suites run on GitHub on this pull request, for every wave at once: wait for them, as `sweep/ship.md` says, before `lcw finish`. What the sweep caused is fixed together in one wave, and the branch is pushed again once that wave has landed. With no GitHub remote they run on this machine, in each wave's final checks.

With no way to push, `lcw finish --branch lcw/<name>`. If it prints 0, `lcw finish`, and the report says that no wave changed anything.

**When the person stops the sweep for good**, the same pull request is opened for what has landed, with no pictures and no agent launched for it, since they said stop. A stop ends with `lcw stop` in every case, never `lcw finish`: with `--pr <url>` where you opened one. If the branch holds work that has not passed its review, or lacks fixes a review has made since, push nothing: tell them that the branch is on this machine, what in it is not reviewed, and that you can review and open it if they want.
