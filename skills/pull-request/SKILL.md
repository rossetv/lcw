---
name: pull-request
description: How to write a pull request, one that ends an LCW run or one for a small change - What, Why, How and Scope, in that order, each short, with pictures that mark what is new and play how it works, and nothing private in any of it. Load before pushing a branch for a pull request, opening one, or changing its title or text, in an LCW run or not.
user-invocable: false
---

# The pull request

The human comes back to this page after hours away. It has to convince them of four things:

| They ask | What answers it |
|---|---|
| Did Claude understand what I asked for? | Scope, which shows what they approved |
| Is this the right thing to build? | What and Why |
| Does it look the way I wanted? | the What picture |
| Does it behave correctly? | the How picture |

Nobody reviews the code from this page: in a run, Review has done that. And a noisy page is not read at all. So keep a line, or a part of a picture, only if it helps them answer one of the four. They should have their answers in a minute, and mostly from the pictures.

## The title

One clause that names the main change, in the run's commit convention, short enough for a commit's first line (72 characters). When the change does several things, the title names the one that matters most to the human, the first of its goals, and the text carries the rest. A repository that squashes its pull requests makes the title the commit message.

## Nothing private

A pull request is published the moment it is opened. In a public repository anyone can read it, and an edit keeps the old text in its history; a private repository may become public one day. The session's start says which this one is; where it is unknown, treat it as public.

So before the first push, and again before each later push, edit, comment or picture, read all that goes out: the title, the text, every picture and its alt text, the branch's name, the commit messages, and the change itself (`git diff <base>...HEAD`), its tests, fixtures and captures included. Look for:

- **The person's own:** names, emails, phone numbers, addresses, accounts and ids, real amounts, orders, documents, messages and dates, what they own, watch or buy, and what they told you about themselves or other people. The goals and reasons they gave for the change are what the page is for, in words that fit a stranger.
- **Their machines and services:** host names, IPs, local paths, private domains and links, other repositories of theirs, and how their network or servers are laid out.
- **Secrets:** a token, a key, a password, a cookie. Never in any repository, private ones too.
- **A real case behind the change.** "Fails for a list with no owner", never whose list it was. A screenshot or a log is the usual way real data gets out: capture made-up data instead of covering up the real.

Put a made-up stand-in in its place. In a public repository there is no exception for what seems harmless; in a private one a real value stays only where the change cannot do without it. What is already in a commit is taken out of the commits before the first push, since a later commit that removes it leaves it in the history. If something private has already gone out, tell the person at once what and where: a secret has to be replaced, not only deleted, and rewriting what was pushed is theirs to decide.

## A small change, with no run

The same page, smaller, and never padded to look like a run's. A repository's own template, or how the person asked for it, wins.

- **What, Why and How** are a sentence or two each; Why and How may be left out where What says it all. How ends with how it was checked.
- **A picture where it helps the person judge**: one, of what they will see or of how it now works. None for a typo, a version or a setting. You draw it yourself, as the `lcw:visuals` skill says, in a temporary folder outside the repository.
- **No Scope**, since nothing was agreed as a table. **Check** as below.
- What this file says of the spec, the ledger, `artifacts/`, waves and workers is for a run.

## The order

Four sections, with these headings, in this order. Never another order, nothing above them, and nothing after them but Check.

- **What**: what the person gets, as they meet it: what they will see and what it now does. Two or three sentences in their words, not the code's. How it works is not said here. Then a picture of it.
- **Why**: the problem it solves and for whom, from the brainstorm. Two or three sentences. Not the story of the run.
- **How**: a diagram of how it works, then at most three lines the human would act on: a choice that shaped it, a limit, something that now behaves differently. Then one line on how it was checked.
- **Scope**: what was agreed before anything was built, as one brief table.

Where another run's work matters to this one, its pull request open or not, one of How's lines says which should land first and why, in terms of the code, never by a session's name.

After them, a closing section, **Check**, only when something earns it. It holds a decision made during the run that is risky, or that the human might regret once they find it, each with its reason. It also holds a part of what was agreed that was not built as agreed: a parked task, or a build that differs from an approved example, with why. And it names, a line each, a defect that was there before the change and was left, and a fault of the change that they decided to leave: every other known fault is fixed before the pull request is ready.

Where the change writes, changes, moves or deletes a `PRODUCT.md`, Check always shows it, a small change's too: each line before and after, or the new file's lines, under the file's path, since it changes what the product may do.

Nothing else goes in. A sensible choice the human would most likely have made too stays in the run's records, however much thought it took, and so does a choice that errs on the safe side, such as a figure that can read low but never high: that is a sound trade-off, not a risk. So does what was never run for real, a sound trade-off explained, how a figure behaves at an edge, the wording of messages, flags and argument handling, layout fallbacks, a platform or version it was not run on, nits, and how the agents worked. Write each line as a plain sentence, the way a colleague would mention it in review: what it is and why, in as few words as that takes. No bold labels such as "Decided for you:" or "Not tried for real:", and nothing that makes the change sound as if no person had a hand in it. No `<details>` blocks, and no line pointing to the ledger. When nothing qualifies, which is the usual case, leave the section out.

## Scope

One table, three columns, copied from what the human approved:

```
| Goals | Non-goals | Anti-goals |
|---|---|---|
| <what it is for> | <what it does not attempt> | <what must never happen> |
```

In a Build they are the spec's "What matters most", "What it does not attempt" and "What must never happen"; in a sweep, the charter's goals, non-goals and anti-goals. A few words in each cell, in the words they approved, and at most four rows: where more were agreed, keep the ones they would most want to see kept. Each column is its own list, so a row pairs nothing. Where an anti-goal only says a goal the other way round, keep the goal and leave it out. Never a line they did not approve, never a result, a proof or a record of the work. A column with nothing agreed stays empty.

## Short

What, Why and How together, with How's lines and its "Checked by", stay under 150 words, and the table under 70; the pictures carry the rest. No greeting, no summary at the end, no list of files (the diff has it), no account of what the agents did, no AI attribution (no "Generated with Claude Code" line or anything like it), and nothing a reader cannot open: no local path (~/.lcw, the run folder, the ledger, a scratch file) and no pointer to what only this machine holds, such as "see the ledger". The product's own words are not this: a message it shows that names a path is drawn as it is. No requirement, task or fix id (R3, T7, F1) either. And nothing only a code reviewer would want: no name of a file, a function, a hook or a test in the text. Write as the `lcw:docs` skill says.

The pull request holds no record of the run's work: no list or table of each thing removed, renamed or measured, as a section or in a `<details>` block, even where the spec says the pull request lists it. Say what the record shows in one line of How, such as "41 settings are removed, each one read by nothing". Review checked the record itself, so the pull request neither repeats it nor points to it.

## In a sweep

A sweep's pull request covers fixes, not one change, so its What is the list of what it fixes, and that list is the one exception to the rule above. Under What, one sentence on what this pull request's fixes are about, then its picture where it has one, then a `### <area>` heading for each area, and under it one line for each fix: what was wrong, as the person it hurt meets it, and what it does now. No line says how it is proven and none names a test. One sentence under How says it for all of them, such as "Every fix to behaviour has its own test, seen failing before the fix", with the count of any proven another way, such as a change of looks seen before and after. In a public repository a security fix's line names the fix, never how to use the hole. The list does not count toward the 150 words, but GitHub refuses a pull request's text over 65,536 characters: if the list would pass it, shorten each line to what was fixed. Why says what the sweep was for, from the charter. How has its diagram only where a fix changes how the parts fit together, and What has no picture unless a fix changes what a person sees.

Where work landed with no final checks (`lcw status` says which waves), the pull request says "no final checks": in a line under How where it holds one wave, and on the line of each such fix where it holds several. Nothing in it calls that work checked.

What the pull request covers follows the charter's choice:

- **Stacked:** one for each wave, holding every fix it lands. Its first line, the one thing above What, says which pull request is to be merged first (the one it is based on, where there is one), that it is merged with a merge commit, and its branch deleted once merged so the next one retargets to the default branch.
- **Merged as it goes:** one for each wave, holding that wave's fixes only.
- **One at the end:** one for every wave that shipped.

In a Build, the line on what the review found (the lcw skill's build/ship.md) stands under the table. Where each wave has its own pull request, only the first carries Scope: the same table on every one of them is noise. A light wave's (a few small fixes) has no pictures and no areas: a sentence and its lines are enough.

## The pictures

What and How each have one. A reader should get the change from the two pictures alone, so they are not thinned out: a picture may hold whole sentences and every state that matters. It is the text that has to be short.

- **What** shows the thing as the person meets it: the screen, the output or the message, as built, in one copy: never a before beside it. Start from the picture the human approved in the brainstorm. Where Review compared the build with an approved mock, the What picture is made from its built captures in `artifacts/compare/`, not redrawn: the built state alone, cropped to the part of the screen the change touches, never the approved one beside it. A capture goes inside the SVG as an embedded image (data URI), because GitHub shows the SVG as an image and loads nothing from outside it. With several states, show each one that matters under its own short heading, the usual one first and what they see when it goes wrong after it. Where the change shows the person nothing new, draw what they get instead: the screen as it still is, the gain beside it as a timeline or a figure, and what they see when it fails. For a transcript or a table of answers, draw the built text, from the captures. Where the build differs from what was approved, Check says so in words.
- **How** shows the parts and what moves between them, and the path taken when a step fails. Each box names who acts and says in a sentence or two what it does, in plain words. At most nine boxes, and every arrow says what moves along it.

Three things hold for both, and the `lcw:visuals` skill says how to do each:

- **They mark what is new.** The human must not be left judging what was already there. What this change adds is filled blue and labelled "new", what it alters is outlined blue and labelled "changed", and what already existed is grey with no label.
- **They play.** Wherever something moves or happens over time, motion walks through what is drawn: in the How picture its flow, as a few named stories (the usual case, the case this change is about, the failure), and in the What picture what the person would watch happen, each state in a place of its own. Everything is there the whole time, and nothing comes in or goes. A loop is brisk: nobody should have to sit and wait for a picture.
- **Nothing is out of place.** No text touches or crosses its box, no two labels overlap, no arrow starts in the air. Looking does not catch these: the check does.

You do not draw them: `lcw:visuals-worker` does, from your brief. Write one brief for the two pictures. For each, say exactly what it must show, with the real names, values and wording of this change. For What, name the file in `artifacts/` of the picture the human approved in the brainstorm, to start from, and the captures in `artifacts/compare/` where there are any. For How, list the parts, say of each whether it is new, changed or was already there, say what moves between them, and name the stories its animation tells. Check every fact in the brief against the spec before you send it: it draws what the brief says, and nothing later compares the picture with the spec. Put the list below in the brief too, since it has the visuals skill loaded and not this one. Launch one for both (Opus, medium).

The worker saves each picture as one SVG file in the run folder's `artifacts/`, with PNGs of it beside it, light and dark, and for an animated one stopped at a moment inside each story, with nothing missing in any of them:

- at most 830 wide, with no text under 12px at that width;
- its own background, and the repository's look, which the tool applies, or GitHub's greys and one blue where it has none, in a light and a dark palette inside the file (`prefers-color-scheme`), and the system's fonts, because GitHub shows it as an image that takes neither the page's colours nor its fonts;
- the real names and wording of this change, never placeholders, with made-up data in them, never a real person's;
- passing the visuals skill's check, which from this skill's folder is `node ../visuals/picture.mjs check <file.svg>`.

Then look at the PNGs once yourself, and run that check yourself. A picture passes when the check finds nothing to fix, it shows what your brief said, and a person would get it at a glance. If one does not, send it back once and say what is wrong. A picture that fails the check never goes in the pull request.

## Putting them in the pull request

```
lcw pictures <run folder>/artifacts/what.svg <run folder>/artifacts/how.svg
```

With no run it takes any SVG files and pushes them from the folder you run it in. In a run it publishes them, so run it in Ship (a wave: at its merging step).

It pushes the files to the repository on a ref outside every branch, so they are not part of the change and are as private as the repository, and prints a URL for each. In a sweep, add `--wave <n>` for the pictures of one wave's pull request. The push runs the repository's pre-push hook, where it has one, so it can take as long as the hook's checks. Put each in the text as an image, with words for someone who cannot see it:

```
<img src="<url>" width="830" alt="<what the picture shows, in a sentence>">
```

Where the branch is pushed to a fork, add `--remote <the fork's name>`: with several GitHub remotes `lcw` pushes only where git's settings or you say.

A picture goes nowhere else: not a gist, not an artifact, not an image host. If `lcw pictures` fails, draw the How diagram as a `mermaid` block, which GitHub draws itself, say in words what the What picture would have shown, and tell the human in the conversation, not in the pull request, where the files are.

## The shape

```
## What

<two or three sentences: what the person gets>

<img src="..." width="830" alt="...">

## Why

<two or three sentences>

## How

<img src="..." width="830" alt="...">

- <what the human would act on, at most three lines>

Checked by <the tests and the review, in one line>.

## Scope

| Goals | Non-goals | Anti-goals |
|---|---|---|
| <a few words> | <a few words> | <a few words> |

## Check

- <a risky decision, or one the human might regret, and its reason, in a plain sentence; the section only when there is one. A written, changed, moved or deleted PRODUCT.md is always one: its lines before and after>
```

## Before you open it

Read it as the human, cold: after one minute, could they answer the four questions? Is there a line only a code reviewer would want? Would they want to know every line of Check before merging? Is every claim true today? Is there anything in the text, the pictures, the commits or the change that you would not show a stranger? Then open it.
