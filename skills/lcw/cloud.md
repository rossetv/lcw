# A job for the cloud

A cloud session is a second Claude on a machine of Anthropic's (Linux, about 4 cores and 16 GB, with Docker and Chrome), started from here and read from here. It costs this machine nothing while it works. It counts against the same weekly limit as any agent, and it is a whole session of its own, so send a whole job, never a small one.

## What goes

A job that passes all three:

- **It runs heavy things**: browsers, containers, a long test. An agent that only reads is no load here, and stays.
- **It only reports back.** A cloud session's commits are made as Claude, not as the person, so it never builds or fixes: a worker here does, from its report.
- **It needs nothing but the repository at a commit already on GitHub.** Not the run's records, not this machine, not the person's data, accounts or browser, not a Mac.

That is a part of a first-round hunt that uses the product, a long random test, or a fresh tester on made-up data. A later round's hunt reads work that is only here, and a wave or a Build is not on GitHub before its first push: those stay.

Prefer it while LCW's busy note shows. On a quiet machine a local agent is simpler: LCW sees it work and tells you when it stalls, which it cannot do for a cloud job.

## Sending one

1. `lcw usage` first. No hook stops a cloud job at the usage mark, so at the mark you send none.
2. Load the RemoteTrigger tool (ToolSearch, `select:RemoteTrigger`); the `schedule` skill gives the shape of its request. Where the session has neither, the job runs here. The Agent tool's `isolation: "remote"` is not this.
3. `create` one task for the whole run, holding the first job: to run once, a few minutes from now, on the account's cloud environment (kind `anthropic_cloud`), with the repository as its source, the model models.md gives the job, the tools Bash, Read, Glob and Grep, and `clear_mcp_connections: true`, so it carries none of the person's connectors. If `create` fails, the job runs here. Write the task down, `lcw ledger "cloud task <its id>: delete at the end"`: it stays on the person's account, and at the end you tell them they can delete it at claude.ai/code/routines.
4. Once the job has started, `list_runs` with the task's id gives its session id. Put it on the card at once: `lcw cloud <session id> "<what it does, in plain words>" --model <model>`, with `--wave <n>` where it serves a wave. The card lists it among the run's agents, marked "in the cloud", with its time and no tokens, and `lcw status` lists it after a compaction.
5. For each later job, `update` the task's prompt and `run` it, but only once the job before has started (`list_runs` shows its session): a prompt changed before then replaces that job, and it never runs.

## Its brief

The brief is all it has: LCW is not there. Keep it short, since each request's answer repeats it several times. It says:

- it is a tester on a cloud copy of the repository, and reports only: it changes no file of the repository, commits and pushes nothing, opens no pull request or issue, comments nowhere, sends nothing to an outside service and notifies nobody (without that line, each job sends a notification to the person's phone);
- the commit to check out, by its full id;
- how the repository's own CI sets itself up, its language versions and install steps, to be done first: the cloud machine's own differ, and in one trial an older runtime cancelled ten tests that pass in CI;
- the job, as you would brief a probe or a reviewer for it, and that every piece of data it uses is made up;
- that its last message is its whole report, under forty lines, with no raw logs in it.

It carries nothing of the person's own and no secret, in a private repository too.

## Reading its report

Nothing tells you when it ends. Start a background wait for about as long as the job should take (a Bash `sleep` with run_in_background), then read it once: `get_run_log` with its session id, whose last line is the result. Read or given up, close it, `lcw cloud <session id> done`, so the card stops showing it; one open for an hour turns amber there and no longer counts as work under way. Still running? One more wait, then run the job here, and tell the person the cloud job may still be running and can be stopped on its page at claude.ai/code: cloud sessions sometimes hang, and a report that never comes holds nothing up. A report is a lead like any probe's: a finding is proved before it is fixed, and a failing test is checked against the repository's CI before it is believed.
