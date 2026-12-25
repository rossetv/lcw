# Security

To report a hole, use the [private report form](https://github.com/rossetv/lcw/security/advisories/new). Please do not open a public issue or pull request for it. Say what the hole is, what it lets someone do and how to reproduce it, and give us time to ship a fix before you publish.

Only the latest version on `main` gets fixes.

LCW runs hooks, scripts and skills on your computer with your permissions. What [LCW on your computer](docs/your-computer.md) lists is expected behaviour. Anything LCW does beyond it is a hole, and so is any of these:

- reading or writing outside its own folders and what that page lists
- leaking the contents of a file, or a credential
- running a command nobody would expect
- letting a file, a pull request or a commit message steer what it runs

Not covered here are flaws in Claude Code itself, and a change you approved that does what it says.
