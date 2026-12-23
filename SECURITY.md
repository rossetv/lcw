# Security

**Found a hole? [Report it privately](https://github.com/rossetv/lcw/security/advisories/new)**, never in a public issue or pull request. Say what it is, what it lets someone do and how to reproduce it, and give us time to ship a fix before you publish.

Only the latest version on `main` is supported.

LCW runs hooks, scripts and skills on your machine with your permissions.

| In scope | Out of scope |
|---|---|
| Reading or writing outside its own folders | Claude Code itself |
| Leaking file contents or credentials | A change someone approved that does what it says |
| Running an unexpected command | |
| Letting a file, a pull request or a commit message steer what it runs | |
