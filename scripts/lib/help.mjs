// The help text: each paragraph is a line of "lcw help all", each part of it the commands whose own help prints it ('*': every command's).

const FEW = {
  start: 'start a run',
  status: 'where the run stands',
  stage: 'move the run\'s stage',
  set: 'record a run or wave setting',
  task: 'add, mark or show tasks',
  req: 'add, mark or show requirements',
  ask: 'put a question to the person',
  answer: 'record an ask\'s answer',
  question: 'a sweep\'s short question boxes',
  approval: 'ask for the go-ahead',
  ledger: 'write a log line',
  checkpoint: 'record the next step, or compact this session',
  mark: 'set the usage limit',
  cap: 'set the weekly dollar cap',
  'spend-command': 'your own spend figure',
  'quota-command': 'an external quota source',
  usage: 'where usage stands',
  pause: 'pause the run',
  resume: 'carry on',
  stop: 'end a sweep early, or stop a run',
  finish: 'end the run',
  worktree: 'make the run\'s branch',
  pictures: 'push pictures for a pull request',
  runs: 'list this repository\'s runs',
  where: 'this run\'s folder',
  take: 'take over another run',
  abandon: 'stop another run for good',
  awake: 'keep the computer awake',
  hunt: 'record a hunt round',
  wave: 'a sweep\'s waves of fixes',
  bypasses: 'the refusals gone past on this machine',
  merge: 'merge a wave\'s pull request',
  whip: 'the watcher\'s own',
  tidy: 'free disk from finished runs',
  outside: 'a fresh reader',
  scope: 'this run\'s area',
  stuck: 'LCW\'s own: find work that sits',
  name: 'LCW\'s own: the session\'s title',
  sessions: 'the sessions open on this computer',
  line: 'say what this session is on',
  goal: 'a goal sessions share, and its chatter',
}

export const COMMANDS = Object.keys(FEW).join(' ')

const PARAGRAPHS = [
  [
    ['start', 'start <name> --title "<line>" [--shape build|sweep] starts a run, a build by default.'],
    ['start stage', 'A build\'s stages are Brainstorm Spec Plan Build Review Ship, a sweep\'s Charter Hunt Plan Build Review Ship; stage takes only the run\'s own.'],
    ['stage', 'A build\'s stages go forward one at a time, and back freely. Forward into Review needs every task closed; into Ship also every requirement passed or partial, and at least one on record. Nothing of the run is pushed, merged or deployed before Ship.'],
  ],
  [
    ['finish', 'finish [--pr <url>] [--branch <name>] ends the run as finished, recording its pull request or, with none, its branch; a build finishes only from Ship, with every task closed and every requirement passed or partial. For a sweep it names each fix still todo or failing, and req <id> pass|failing|partial still reaches that run from this session until it takes up another. A sweep does not finish while an open wave holds work whose review has not passed: take it through its review and land it, or take its work out and close it with wave shipped; lcw stop ends the sweep early.'],
    ['bypasses', 'bypasses lists the newest 50 refusals a bypass went past in any run on this machine, newest first, each with its time, run, stage, command and reason.'],
    ['merge', 'merge <wave> [--wait <minutes>] [--pr <number>], or merge --wave <n>, merges a shipped wave\'s pull request, or records one GitHub has merged already.'],
    ['status', 'status shows where the run stands, and status <n> or status --wave <n> shows one wave.'],
    ['task', 'task add <id> "<title>" [--model <m>] [--effort <e>] adds a task; task <id> <todo|running|done|parked|dropped> records its state; task <id> shows one, and task alone lists them.'],
    ['req', 'req add <id> "<name>" adds a requirement; req <id> <todo|pass|failing> records its state, or partial in a sweep; a verdict (pass, failing, partial) is a reviewer\'s, given from Review on with --by <its reviewer\'s agent id>; req <id> shows one, and req alone lists them.'],
    ['wave', 'wave alone lists a sweep\'s waves, and wave <n> shows one.'],
    ['mark', 'mark <1-100 | 80% | 5500usd> moves the usage mark, on the person\'s words alone.'],
    ['cap', 'cap <usd> sets the weekly dollar cap for this machine.'],
    ['pause', 'pause [human|mark] pauses the run.'],
    ['pictures', 'pictures <file>... [--remote <name>] [--wave <n>] pushes them and prints their links, to the remote --remote names, else the one git\'s settings push the branch to, else origin where it is the only GitHub remote; in a run it waits, as every push does, for Ship, or for the wave\'s merging step.'],
  ],
  [
    ['set finish', 'In a build, set pr=<url> records the draft pull request opened before the run is finished, and pr= or pr=null clears it.'],
  ],
  [
    ['set merge', 'In a sweep: set sweep.charter=<0-10> (charter lines settled), sweep.open=<n> (questions open now), sweep.prs=stacked|merged|end and sweep.checks="<names>" (the checks the charter\'s criteria for merging name, separated by ";": one on GitHub, which stands for its matrix jobs too, or one run on this machine, GitHub ("all checks" and the like are taken as it) for every check the pull request has there, none alone where they name none; an empty value takes it away);'],
    ['approval stage', 'approval asks for the charter in Charter, and stage Hunt needs that asked, and with charter.md empty it goes ahead and says so;'],
    ['stage hunt', 'with a wave queued, or still being planned or built, it goes ahead and says the hunt may find its problems again; a wave queued when a round began is not that round\'s result;'],
    ['stage hunt status', 'a round entered with a wave short of Ship is an early one, which status shows and which cannot end the sweep;'],
    ['stage status', 'with waves open, or with sweep.prs merged once a wave has started, it makes .claude/worktrees/<name>-latest, detached, holding every open wave\'s work (the newest wave\'s tip alone if they conflict; with sweep.prs merged, lcw/<name> too, less any wave that conflicts), which status prints as latest work while the round runs.'],
    ['worktree status', 'worktree makes only the branch lcw/<name>, from the branch the main checkout is on, which is where the waves land and status prints as into;'],
    ['worktree', 'the session stays in the main checkout and each wave gets its own worktree.'],
  ],
  [
    ['hunt', 'hunt [--areas N] [--hunted N] [--running N] [--findings N] [--fix N] [--park N] [--drop N] records this round\'s hunt and its sorting.'],
    ['wave', 'wave add <fixes> ... queues one wave for each number, behind any already queued. wave size <fixes> --wave <n> changes how many fixes a queued wave holds, and 0 takes it off the queue. wave start starts the front queued wave in Plan, or, unless sweep.prs is stacked, the queued wave --wave <n> names, on lcw/<name>-wave-<n> in its own worktree .claude/worktrees/<name>-wave-<n>, cut from lcw/<name>, or, stacked, from the open wave before it (beside a wave still being planned or built, from where that wave was cut, or from lcw/<name> once that holds something landed since, and it takes that work in once built); any number of waves may be open at once; it prints the worktree, its plan and the files the open waves have changed, which its fixes had better not need, since a conflict costs time. wave files prints those files, each wave\'s over its review range, listing, for a wave at merging or shipped and held for its merge, only what the point the next wave would be cut from lacks of it; wave defer <k> moves k of the wave\'s fixes to the next queued wave, queuing one if none is. wave take merges into it, in its worktree, the latest of lcw/<name>, or, stacked, of the wave before it once that is built, saying what it still lacks of the earlier ones;'],
    ['wave stage', 'wave round, stage Review, stage Ship, the final checks and merging go ahead without all of them; stacked, they name the waves not taken in, and with one pull request at the end only the final checks and merging do; a wave goes forward into Review only with every task closed. Its three doors, stage Ship, wave step merging and wave shipped, are refused from Plan or Build (wave shipped: anywhere but Ship), with a task open, with a fix todo or failing, or with work to land and no fix on record (a wave that only writes closures records them as an item, C1, for its reviewer); a wave with nothing to land goes through from any stage once its tasks are closed and no fix is todo or failing. The two that land, wave step merging and wave shipped, are also refused where the wave holds commits of another open wave whose review has not passed (a wave with nothing to land can still be marked shipped), and where every fix it had is parked or dropped and it still changes files of its own, unless a reviewer passed its closures item. They are refused too where a wave went on to Ship while it had nothing to land, has built something since and has never been in Review: stage Review first. A move back out of Ship keeps the verdicts.'],
    ['wave', 'A wave has nothing to land when none of its commits is outside lcw/<name> and every earlier open wave, or when, by content, it changes nothing beyond what lcw/<name>, the branch it was cut from, the fetched target branch and the earlier open waves hold, as after its commits are reverted or where it only merged the default branch in; a wave whose own commits reached lcw/<name>, the target branch or an earlier open wave is not taken for one by its content. Such a wave is never asked for checks or a take-in, and shipping it moves nothing. wave round raises the review round, and wave round <r> sets it; a raise outside Review puts the wave in Review.'],
    ['wave stage', 'wave step closures (of Review), "final checks" (of Review or Ship), merging or none says where the wave stands; in another stage a step goes ahead and says so, and the stage stays, except that merging puts the wave in Ship, by the rules of its doors. A stage move onward keeps the recorded final checks and a move back ends them. The final checks are the last step of a wave\'s Review, before anything is pushed: stage Ship with them on record says they passed and names their commit, and with none, for a wave with something to land, goes ahead and says how to run them. Where they failed, wave step none in Review takes them off, so the wave no longer counts as past its Review. In Ship they are run again only where the wave took in landed work that changed code.'],
    ['wave', '"final checks" goes in any order and with a task of the wave still running, which it names: before an earlier open wave\'s have passed it goes ahead and names that wave; --at <commit> records the commit a run was on, such as one run for several waves, which must hold some of the wave\'s own work, and the files where it lacks the wave\'s present work are named. wave step merging --passed "<names>" records which of the charter\'s checks run on this machine passed, on the commit the final checks ran on, a shipped wave\'s too; where no final checks are on record, sweep.checks is empty, or, for a second --passed, a file has changed since that commit, merging is recorded without the pass, and it says why and what records it. On a shipped wave not yet merged, wave step "final checks" records the new commit and drops the old passes. merging, like stage Ship, says the final checks on record passed: with none on record, and at wave shipped with none passed, the command goes ahead, says so and keeps "no final checks" on the wave, which a shipped wave loses once wave step "final checks" and then merging are recorded for it. merging says which commits of another open wave pushing the wave\'s branch would publish. With files changed since the commit the checks ran on, merging and wave shipped go ahead, name them and keep that commit on record. Sending a wave back takes its own final checks off the record, not another wave\'s. Unless sweep.prs is stacked, the waves are independent: each is cut from lcw/<name>, takes in only that, and is checked, shipped and landed in any order; with sweep.prs merged lcw/<name> follows the default branch, and with end, or none set, each lands on it, and wave shipped names the open waves that now lack what landed. Unless stacked, wave shipped also names the waves its final checks ran with that have not landed. wave shipped [--pr <number>] fast-forwards lcw/<name> to it (merged as it goes: lcw/<name> stays) (a wave with nothing to land is recorded empty, with no pull request) and removes every shipped wave\'s worktree but that of the wave that landed last, unless one holds uncommitted or untracked files, its wave has a task marked running, or its pull request is not recorded as merged, when it goes as a wave ships after that, or in the clean-up at the sweep\'s end, for which status names it; with a task of the wave still marked running, wave take says that it merges into the worktree that agent works in; wave pr <n> <number|url> records the pull request of a wave that shipped without one, or another in place of the one it has, saying so when GitHub does not show that one closed.'],
    ['wave', 'wave unship --wave <n> "<why>" puts a wave recorded as shipped by mistake back to running, as it was before wave shipped, with its worktree made again where it was removed; only with sweep.prs merged, and not once its pull request is merged.'],
    ['wave', 'wave also <folder> <branch> [--to <branch>] --by <agent id> --wave <n> records, on an open, shipped or merged wave, its work in another repository: that branch at the commit it is at now, read by the reviewer named, who has worked since that commit was written, to be pushed to the branch --to names on origin (by default its own name). Once the wave is at merging or shipped, with its Review passed and a fix of it judged, the publish hook lets through that commit\'s push there, without force, and the pull request of that branch (gh pr create --head, gh pr merge, each with the branch named). Recorded again after the branch moves, it replaces the last.'],
    ['merge', 'With sweep.prs merged, merge merges with a merge commit, and only at the head whose checks passed; a wave whose branch here holds a commit the pull request lacks is not merged until it is pushed; with checks named in sweep.checks, each must have passed, on the pull request, with every job shown as "<name> (...)", in two looks a few seconds apart that show the same checks, or, where it has no check of that name, by --passed, and GitHub means none failed or pending and one passed, in two such looks, or no check at all, which only --wait believes, after ten minutes of looking; a pass recorded with --passed counts only while the pull request\'s head can be read on this machine, fetched if need be, and holds no change, a document\'s included, since the commit the final checks ran on; with nothing recorded there, a wave with no passed final checks on record, or with a file changed since the commit they ran on, is not merged unless GitHub\'s checks passed while --wait waited; a pull request of another branch than the wave\'s is not merged; a wave whose pull request GitHub already merged into the default branch, at the wave\'s tip, before the wave shipped, is recorded as landed (--pr <number> names the pull request when none is recorded), and the ledger notes it if its final checks had not passed on that head; merge <wave> --wait <minutes> first waits, up to that many minutes (a whole number, 1 or more), for the pull request\'s GitHub checks: with checks named and GitHub not among them, for those alone, ending at the first of them that fails, or when one still has no sign of a pass after ten minutes; otherwise it merges only once every one has passed or been skipped, in two looks in a row that show the same checks, with at least one passed (or, where sweep.checks says GitHub, none shows at all after ten minutes), and ends, merging nothing, at the first failed check, or when the checks cannot be read; it also ends when the run is paused, stopped or finished.'],
    ['task', 'task <id> dropped drops a task, and task <id> done|dropped --wave <n> closes one of a shipped wave;'],
    ['stop', 'stop --pr <number|url> records the pull request a stopped sweep opened.'],
  ],
  [
    ['stage task req set ledger ask pictures wave', '--wave <n> names the wave that stage Plan|Build|Review|Ship, task, req, set plan.*, milestone or waits, ledger, ask, pictures and wave start|size|round|step|take|defer|shipped|unship act on. Without it they act on the open wave whose worktree lcw runs in, else the only open wave; with several open they refuse, but ledger writes the run\'s ledger only and ask is the run\'s own, as they are during a hunt.'],
    ['ask', 'ask --wave marks the wave waiting until its asks are answered.'],
    ['ledger set', 'ledger --wave may name a shipped wave, and set takes --wave with any key.'],
    ['set', 'set waits="<why>" --wave <n> records, in a few words the person would understand, why an open wave has no agent at work: the card shows it under the wave, the wave\'s ledger keeps it, and it goes when the wave moves or one of its tasks starts; waits= with nothing after it takes it away. --wave 3,4,5 records one reason for several waves, a shipped one held for its merge too, and those in Ship then share one lane, whose clock counts from when the reason was recorded.'],
    ['*', 'A flag and its value may be one word, --wave=<n>.'],
  ],
  [
    ['req', 'req <id> rename "<name>" and req <id> drop change a requirement when what is built changes; in a build, once its review has begun, each takes --words "<some of the person\'s words>", said since then, in which they ask for it; from the first review on, a new name takes a verdict away: it is todo until its reviewer has judged it as reworded.'],
    ['req wave', 'in a sweep\'s running wave req <id> park takes a fix out of the wave for the person, and req <id> partial marks a fix that was built but leaves the charter\'s done line unmet: it is not counted as fixed. An id that is C and a number is for a wave\'s closures alone: judged like a fix, and in no count of fixes.'],
    ['req', 'req <id> drop --wave <n> drops a fix a shipped wave parked. A parked fix is taken up again by recording another status on it, or, once its wave has shipped, by req add <the same id> "<name>" --wave <later wave>; LCW says it was parked for the person.'],
  ],
  [
    ['approval', 'approval ["<Go label>" ...] [--meaning "<what Go builds>"] [--recommend <n>] puts the Brainstorm\'s question, Is this what you want built?, in LCW\'s box above the prompt, with Go (or each label given, at most 3 of up to 20 characters), Yes, but … and Something else; a press sends the reply as the person\'s own, but Yes, but … waits in the prompt for their words. With several Go labels, --recommend <n> is needed: the one Claude recommends, which the box draws in pink. Asked again, it replaces the last; a new stage clears it.'],
  ],
  [
    ['approval', 'approval --from <session> "<some of their words>" is for a run started only to take a share of work the person already asked for in another session: it looks for those words among what the person typed or pressed there (another session of this repository, by id or name, or a part of one; an ended one too) and prints the whole message with the question it answered, recording nothing. If it covers this work, the same command with --for "<the share, as you understand it>" records it as the approval; else ask the person. It takes no bare yes that shows no question, no answer that says no, no pasted text, and of the presses on LCW\'s boxes only an approval\'s or a question\'s. lcw approval, asked again, and a return to Brainstorm or Charter clear that record.'],
  ],
  [
    ['take', 'take <runId> makes this session take over a run of this repository that no session has shown for 15 minutes;'],
    ['abandon', 'abandon <runId> stops such a run for good and removes its worktree when nothing in it is uncommitted, keeping its branch.'],
  ],
  [
    ['awake', 'awake keeps this computer from idle sleep until the run pauses, finishes or stops, or Claude Code exits; awake --check prints {canHold, heldByOther, kept}.'],
    ['where', 'where --json prints {main, key, run}.'],
  ],
  [
    ['*', 'flags: --session <id> (any command);'],
    ['*', '--bypass "false positive: <why>. I understand that this run\'s work must pass its Review before it is pushed, merged to main or deployed." (any command);'],
    ['start', 'start --title --shape;'],
    ['task', 'task --model --effort --wave;'],
    ['req', 'req --wave --by --words;'],
    ['set', 'set --wave;'],
    ['stage', 'stage --wave;'],
    ['ledger', 'ledger --wave;'],
    ['ask', 'ask --waiting --no-wait --wave --a --b --c --recommend --keep;'],
    ['approval', 'approval --meaning --recommend --from --for;'],
    ['finish', 'finish --pr --branch;'],
    ['stop', 'stop --pr;'],
    ['worktree', 'worktree --in;'],
    ['hunt', 'hunt --areas --hunted --running --findings --fix --park --drop;'],
    ['question', 'question --fix;'],
    ['wave', 'wave --pr --wave --in;'],
    ['pictures', 'pictures --remote --wave;'],
    ['merge', 'merge --wait --pr --wave;'],
    ['where', 'where --json;'],
    ['status', 'status --wave;'],
    ['sessions', 'sessions --json --pane --quick;'],
    ['line', 'line --files --waits --person --landing --clear;'],
    ['goal', 'goal --goal;'],
    ['awake', 'awake --check'],
  ],
  [
    ['spend-command', 'spend-command <command line> sets the command that prints your 7-day spend in dollars, spend-command off turns it off, spend-command alone says what is set. Everything after spend-command is the command line, joined with single spaces (quote it as one argument if it needs quotes, pipes or ;), and a final --session <id> is not part of it. The command must print the dollars spent in the last 7 days as one number, such as 1240.55 (a leading $ and thousands commas are fine), exit 0, and finish within 30 seconds. LCW runs it in the background every minute, once across all sessions. Its reading is the week\'s figure: LCW does not add its own estimate to it, so a provider the estimate does not know is not counted wrongly; a source that runs behind real spend lets a run pass the usage mark by up to that lag.'],
    ['spend-command usage', 'While the command fails, the figure is its last reading, running down as that reading\'s days drop out of the 7 days, and lcw usage says what went wrong.'],
  ],
  [
    ['quota-command', 'quota-command <endpoint> <command line> sets an external weekly subscription source for sessions whose ANTHROPIC_BASE_URL matches that endpoint; quota-command alone inspects it, quota-command off disables it. Quote the command as one argument for shell syntax; a final --session <id> is not part of it. Keep credentials out of command text. Setup requires a successful v:1 quota JSON reading within 30 seconds; failed setup leaves the prior setting intact. Refreshes are shared every 5 minutes; failed, refused or expired readings hold new work, never supply dollar estimates. The source is account-wide, not this machine\'s spend.'],
  ],
  [
    ['ask answer', 'ask "<question>" [--waiting N] [--wave N] puts a question to the person in LCW\'s box, answered by number in plain words; ask "<what you want from them>" --no-wait does the same for something nothing waits on (a look at a mock, a try on their own device): no wave or task is held, and the card marks it until answer <n>; with --a "<label>: <meaning>" --b ... [--c ...] --recommend <a|b|c> its options are buttons too, the recommended one drawn in pink, and a press records the answer as answer <n> "<label>: <meaning>" does.'],
    ['ask answer', 'With no run open, ask puts the question in the same box as this session\'s own, without --waiting or --wave, and answer <n> "<their words>" closes it; with a run open, an n the run has no ask of closes the session\'s own, and where both have that number, answer --own does. When the person writes in this tab with such an ask open, it counts as answered at that turn\'s end unless ask --keep <n> says it still stands. The sessions list shows the session as waiting on the person while one without --no-wait is open.'],
  ],
  [
    ['question', 'question add <id> --text --why [--fix <id>] --a "<label>: <meaning>" --b ... [--c ...] --recommend <a|b|c> puts a short question to the person in LCW\'s box, in a sweep, the recommended option drawn in pink, and --fix <id> names the parked fix it is about, so that fix leaves the parked count only once; question <id> pick <a|b|c|park> is what a press records, question <id> answer "<words>" records an answer they typed, question <id> used marks one acted on, and question alone lists them.'],
  ],
  [
    ['checkpoint', 'checkpoint "<next step>" records the next step: under 200K tokens of context nothing compacts and the turn carries on; from 200K (160K where the window\'s size is not known) it asks for checkpoint --compact (compact when the turn ends) or checkpoint --keep "<why>" ["<next step>"]; near the window\'s end, or with no reading of the size, it compacts. checkpoint --compact "<step>" compacts at any size. It works with no run too, where it is the only form: the session is compacted when its turn ends and then prompted with the step, or stays idle with none.'],
  ],
  [
    ['worktree wave', 'worktree --in <folder> and wave start --in <folder> name another folder, by its full path, for the worktrees the run makes from then on, when git cannot make one in the repository\'s .claude/worktrees on this machine, and say that the run has moved them;'],
    ['worktree wave status', 'worktrees already made stay where they are, and status prints the folder as worktrees in.'],
  ],
  [
    ['stage finish wave', '--bypass is for a false positive alone: the command ships nothing of the run\'s work. It takes the form every command\'s flags show, with a reason of three words or more, and one covers every refusal of that one command: a build\'s stage moving out of order or past unfinished or unreviewed work, finishing early, a wave entering Review or shipping short of what its doors ask, a verdict before Review or from no reviewer, a drop or rewording without the person\'s words, and pictures pushed too soon. It writes a BYPASS line to the ledger for the person to review (lcw bypasses); tell the person at once. A stage entered by it stays held until it is entered again without one. The usage mark, approval and what cannot work never give way. A command that meets no refusal says the flag was not needed. A run\'s main session and orchestrators launch LCW\'s agents only: the launch hook refuses any other kind unless the launch\'s prompt starts with --bypass "<why>", and writes the same BYPASS line to the ledger.'],
  ],
  [
    ['whip', 'whip start|stop|brief|words|nudge|settle|odd|cause|call|clear|notes is the Whip\'s own: the one session the person set to watch the others (the lcw:whip skill). Its texts come on standard input, in a quoted here-document.'],
  ],
  [
    ['tidy', 'tidy [<runId>] [--all] [--check] removes from this repository\'s finished runs (with --all, every repository\'s) the large files in their artifacts that no record of any run names; with --check it only says what would go. Records are never touched.'],
  ],
  [
    ['outside', 'outside check [--why "<why>"] [--wait] starts a reader that is brand new and knows only the person\'s words and the list of the work; --wait prints what it says, with the points. outside ask "<a bare question and the facts>" and outside judge "<what the two sides say>" put one question to such a reader and print its answer. ask, judge and check --wait can take some minutes: run them in the background, or with a ten-minute limit.'],
  ],
  [
    ['outside', 'outside answer <point> acted "<what was done>" | words "<the person\'s words>" | fact "<what is true>" --shown "<the command, file or page that shows it>" | own "<the reason>" records what you did about a point. outside settle <point> stop|carry|words ["<their words>"] records what the person decided; --pressed there is LCW\'s own, for a press in its box. outside show [<n>] lists the points and their answers, or reading <n> word for word; outside handed <n> is LCW\'s own. With --session <id> (or its first 8 characters), outside acts on another open session.'],
  ],
  [
    ['scope', 'scope "<area>" [--folders a,b] [--with <run>] records the area this run takes, for the other sessions in the repository to see; scope done ends it. An area is an agreement, not a lock. An area with something added keeps its folders and agreements; another area starts afresh, and says what it dropped.'],
    ['scope status', 'scope alone lists the other open runs of this repository, with their areas and how much each has on, also in a session with no run. The list of the other runs, here and in status, says how much each has on.'],
    ['scope task req wave', 'After wave add, wave start, task add and req add, a line names at most two open runs with room when this one has at least three waves or tasks open or queued and they at most half as many, once in 30 minutes; nothing waits on it.'],
    ['stuck', 'stuck is LCW\'s own: it looks for work that is landing, staying, going round or very old.'],
    ['name', 'name is LCW\'s own: it prints the title this session is to be renamed to, such as Shop: Luke, or nothing.'],
  ],
  [
    ['set', 'In a build, set waits="<why>" records, in a few words the person would understand, what the work waits for, so that it is not raised as stuck; it goes with a stage change, a task set running or waits= with nothing after it.'],
  ],
  [
    ['set', 'set hours=<n> records how long the run is expected to take; hours= takes it away.'],
  ],
  [
    ['sessions', 'sessions [--json] shows a line for every open session on this computer, waiting on the person, at work or idle, with yours marked, and the open goals; of a session in another repository it gives the number of changed files, not their paths, and of a box it waits at only the tool\'s name. sessions --pane [--quick] is LCW\'s own, for the list the person opens, and prints it as data.'],
    ['line', 'line ["<what I am on>"] [--files a,b] [--waits "<for what>"] [--person] [--landing] [--clear] writes this session\'s own words on its line, changing only what is given: --files names files it is about to change, which the others in the repository are shown and told of when they edit one, --person marks nothing (only an open lcw ask, or Claude Code\'s own question, shows a session as waiting on the person), --landing that it is about to land on the main branch, which the others in the repository are told (the mark comes off by itself once main has moved or all it changed has landed), and --clear takes all of it off; line alone prints this session\'s line.'],
    ['goal', 'goal open "<title>" opens a goal for sessions to share, and prints the name others join it by; a name that an open goal you are not on already has opens nothing, and says whose it is. goal join <name> prints who speaks to the person, each member\'s line and the newest lines of its chatter, and tells the members that you joined; goal leave [<name>] leaves it. goal say [<name>] "<line>" adds a line to the chatter, which is kept whole, and names your other lines still shown; with --words "<some of the person\'s words>" LCW first finds the message the person typed or pressed that holds them, in this session or the one --from <session> names (as lcw whip words takes one), keeps it whole with the line and ends the line, as sessions are given it, in ⟦the person, <time>: "<its first words>"⟧ (the person pressed, for a button, whose reply is found only by its whole text); when no message holds them the line is not said; a decision of theirs that binds several and goes on holding takes --holds "<whom it binds>" beside --words, and stays in view until it is struck: a member who is given the chatter anew gets it above the newest lines, and goal show prints those holding above the chatter, or with --holding them alone; goal show --line <n> prints one line whole with that message; goal strike <n> marks one that turned out wrong or has ended as struck, so that no session is told it again, though show --all and the text file of the chatter keep it, marked; goal speak makes this session the one who speaks to the person, and says so in the chatter; goal show [<name>] prints the newest 20 lines, with --all every one, and where the log of the direct messages between its members is; goal list lists every team kept on this computer, open ones first, then ended ones, with when each was opened, how many lines and members it has and where its files are, the first 20 of them or with --all every one. Every member may do all of this; a line wakes nobody. In several goals, --goal <name> says which.'],
  ],
  [
    ['*', 'lcw help lists the commands; lcw help <command>, <command> --help and -h print what one does, lcw help all prints everything, and none of them changes anything.'],
    ['*', 'Any other argument starting with "-" is refused.'],
    ['*', 'Text such as a ledger line must not start with "-".'],
  ],
]

const first = `lcw commands: ${COMMANDS}`
const full = () => [first, ...PARAGRAPHS.map((p) => p.map(([, text]) => text).join(' '))].join('\n')
const short = () => [first, ...Object.entries(FEW).map(([name, few]) => `  ${name}: ${few}`), 'lcw help <command> says what one does and takes; lcw help all prints everything.'].join('\n')

/** What lcw help prints: one command's own text, "all" of it, or else the list of commands. */
export function helpFor(name) {
  if (name === 'all') return full()
  if (!Object.hasOwn(FEW, name ?? '')) return short()
  const parts = PARAGRAPHS.flat()
  const own = parts.filter(([commands]) => commands.split(' ').includes(name)).map(([, text]) => text)
  return [`lcw ${name}: ${FEW[name]}`, ...own, 'For every command:', ...parts.filter(([commands]) => commands === '*').map(([, text]) => text)].join('\n')
}
