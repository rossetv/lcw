# Security Policy

## Reporting a vulnerability

Do **not** report security problems in a public issue or pull request. Report them privately through GitHub's [private vulnerability reporting](https://github.com/rossetv/lcw/security/advisories/new). Include what the issue is, its impact, and the steps to reproduce it.

Please give us time to ship a fix before talking about it publicly.

## Supported versions

Only the latest version of the plugin, as published from `main`, is supported.

## Scope

LCW runs hooks, scripts and skills on your machine with your permissions. In scope: anything that reads or writes outside its own folders, leaks file contents or credentials, runs an unexpected command, or lets untrusted repository content (a file, a PR, a commit message) steer what it runs.

Out of scope: Claude Code itself, and damage done by a person or agent deliberately approving a change that does what it says.
