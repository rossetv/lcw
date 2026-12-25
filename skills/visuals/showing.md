# Showing the human a design

For the brainstorm and for any design they have to approve: when to draw, how small the first one is, where it goes, and what an approval means. How to draw a diagram is in SKILL.md, and a screen in `screen.md`.

## When to show

Whenever the human would otherwise have to imagine it. Draw it before you ask the question it answers.

| The human is asking, or should be | Show |
|---|---|
| What will I see? A screen, a page, a message, a report, a status bar, terminal output | A mock, with real content: first in its usual state, then in those they still have to judge |
| Can I try it? Buttons, inputs, menus, a flow to click through | A clickable local prototype, built from the product's own UI elements |
| How does it work? Steps, states, who talks to whom, what happens when a step fails | A diagram |
| Which way should it go? | The options side by side, drawn the same way, each with what it costs |
| How much, how fast, how does it change? | A chart, or a table where the exact values matter |

One picture per question. Keep it and update it as the intent moves, so the human has one link and not five. A picture has to earn its place: do not draw what one sentence says as well.

Who draws: in the brainstorm, the session that is talking with the human draws the diagrams, charts and transcripts, and a design agent draws the screens: `lcw:designer` for something new in the existing style, `lcw:design-polisher` to make what exists better, its layout and flow included, `lcw:blind-designer` only for a complete redesign or a completely different way. In a run, for a document or the pull request, `lcw:visuals-worker` draws from a brief that says exactly what the picture must show. A picture drawn with no such brief shows the wrong thing well. Probes can fetch the facts a picture needs.

## A first look comes first

The first mock or prototype of a design, new or redrawn, is there to settle the direction, and many a direction is changed or turned down. So draw little, and show it as soon as it is drawn. A polish is no first look: it is shown finished, as its agent's file says. For all else:

- **Two or three key screens at most** for each direction, in the usual case, at one size.
- **One path to click**, start to end, through those screens. That is enough even where the design is about how many parts connect.
- **Real parts.** Few screens, never ugly ones: the buttons, cards and type are the product's own, taken from its latest code for the screens being drawn, except in a redesign drawn blind, which brings its own. Copy, rebuild or prepare no other part of the product, not even as material to draw with.
- **Nothing beyond that**: no edge cases, no other states or sizes, no test scripts. Look at your own render once, and tell the human in a line what is left out.

Describing a direction in text is not showing it, and only the human approves one. One run built a clickable copy of a whole product and tested eleven journeys at two sizes before the human had seen anything. That took over two hours, and they turned the direction down at first sight.

Once they like a direction, draw only what they still have to choose. The rest is said in words and built in the product, where the work is kept: a prototype never grows into a copy of the product.

## Where it goes

That depends on what the picture is for:

| The picture is for | It goes |
|---|---|
| the brainstorm | a local page for a prototype; other pictures as a Claude artifact, or a local page when there are no artifact tools: the rest of this section |
| a document in the repository | an SVG file beside the document, as the `lcw:docs` skill says |
| the pull request | SVG files pushed with `lcw pictures`, as the `lcw:pull-request` skill says |

For the brainstorm, a prototype — a mock the human can click through — is a local page in the run folder's `artifacts/` folder, opened in the human's browser, never a Claude artifact: only a local file can reuse the product's real styles and shared parts, such as buttons, inputs and cards, and so look and behave like the thing it stands for. Prefer one whenever the human would try the thing rather than only look at it.

For the brainstorm's other pictures — a diagram, a chart, a static mock, options side by side — look first for the artifact tools: one tool named Artifact, or those of the claude-artifacts server (`mcp__claude-artifacts__guide`, `mcp__claude-artifacts__publish_files` and others). Either may have to be loaded first with ToolSearch (`select:Artifact,mcp__claude-artifacts__guide,mcp__claude-artifacts__publish_files`), or be reached from inside a script: list the tools you have there. If you have them, publish those pictures as an artifact, even where a local page would be quicker to make.

Before you write either kind, load the skills your client lists for designing artifacts, for diagrams and for charts, where it lists any. They are the reference for how a picture should look, for a local page as much as for an artifact; where they and this skill differ, they win, except that everything is there all the time, as SKILL.md says. Only their rules about publishing do not apply to a local page.

**1. A Claude artifact, when the tools exist and the picture is not a prototype.**

- Ask the tools what this account can make (their guide or quickstart, with what you are making) and follow what it returns. For screens, layouts and their states use the Design type when the account has it: a canvas with one artboard per state, so the human can compare them and comment on each. For figures use the type for data when there is one. For a diagram or anything else, a page.
- Publish, give the human the link, and say in a line or two what to look at and what you need from them. Republish to the same artifact as things change.
- The human can comment on the artifact itself. Tell them once that a comment thread has to be sent to Claude before you can answer on it. When they say they have commented, read the comments: they are the human's word, the same as what they type. Answer each one and resolve it.

**2. A local page, for a prototype, or when there are no artifact tools, or a publish has failed or been refused.**

- For a prototype, wire the product's own controls on the path the human will click, so that states change, menus open and forms take input. Leave out what is off the path, or say in a line that it does nothing yet.
- One HTML file with everything inside it, or for a prototype a folder with an index page and the styles, scripts and parts it reuses: nothing fetched from the network, so it opens anywhere.
- Open it in the human's browser with the system's opener (`open` on macOS, `xdg-open` on Linux, `wslview`, or `explorer.exe` with the path from `wslpath -w`, on WSL, `start` on Windows) and give them the full path. Where nothing can open it, such as a remote session, give the path and say so.
- Where the page is a fallback rather than a prototype, say why it is a local page, in a few words.

**Either way, keep the source.** Save a copy of every picture's files in the run folder's `artifacts/` folder (`lcw start` printed it; `lcw where` prints the run folder). With no run, use a temporary folder outside the repository. Never save one in the repository; the one exception is a picture that belongs to a document the change itself adds or alters (see the `lcw:docs` skill). Write in brainstorm.md what each picture shows, its link or path, what the human said about it and what they approved.

A published artifact leaves this machine. Use made-up content that looks real; never a secret, a credential or a real person's data.

## Draw only what can be built

A mock is a promise. Draw it within the limits of the place it will live:

- **A terminal:** a grid of characters, and only the glyphs and colours the human's terminal and font can draw.
- **A web page or an app with its own look:** the project's own colours, type and components. Look for them first, and use them.
- **Anything else:** its real controls and its real sizes.

If you are not sure something can be built as drawn, check with a probe or a small real test before you show it, or mark it on the picture as not checked. One run's mock showed a bar with rounded ends that the terminal could not draw, and the human found out only after the build.

## After they approve

An approved picture is part of the intent. In a run, write the approval in brainstorm.md with the name of its file or folder, since what no record names may be cleared once the run is over, and keep the approved version unchanged in `artifacts/`; if it changes later, say so there. An approved mock, terminal transcript or table of answers is an approved example, and Review compares the build with it, so also save each approved state on its own, named after it: a PNG for a mock, taken with a headless browser (`<example>-<state>.png`), a text file for a transcript, a Markdown table for a table of answers. Each must show exactly what was approved. The spec then says in words what the picture shows and names its file, because the blind reviewer sees only the spec's text.
