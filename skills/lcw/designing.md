# A design that keeps the product's style

A designer who has not seen the product makes up another one. So these two (both Opus, medium) look at it before they draw:

| The human asks for | Launch |
|---|---|
| Something new in the style there is: a page for an existing site, a feature or a part on a screen, a button that must do something new, options for any of these | `lcw:designer` |
| What exists, made better to look at and to use: "polish this page", "make this look better", "update this button, it looks dated", "rework this layout", "this takes too many steps". It judges itself how far to go, from nothing to rethinking the steps; everything the screen does stays | `lcw:design-polisher` |

A complete redesign, or a completely different way, is the blind designer's (redesign.md). A bare "redesign this page" could be either: ask, and recommend the polisher; its brief then says that they chose it. Where they ask for both new and better, the designer draws the new part first, and the polisher takes the screen after it only if their words cover the whole screen.

Each draws one design. Only where the human asks for prototypes or options, or for something that could well look several ways, and will pick between them, launch two of that agent together with the same brief, each with a folder of its own and neither told of the other, and share the number of options between them. A polish they did not ask options for is never drawn twice.

The brief holds:

- the human's own words, whole;
- the files of the screen, or for a new one what it is for and the screens beside it, and how to see them running: the address, or the command that starts the product from the worktree;
- the state and the size they spoke of, where they did;
- what they said must stay as it is, never a limit of your own on how far the polisher goes, nor a push to go far (a sweep's limit is below), and any earlier call about the screen that still stands;
- the path of each `DESIGN.md` that covers the screen, from its folder up to the root: both are bound by them;
- the folder its work goes in: one in the run's `artifacts/`;
- for `lcw:designer`, whether the direction is already settled, as in a sweep: then it hands over `to-build.md` with its drawing.

When it reports, look at its pictures yourself: what was asked is there, and nothing outside it changed. The polisher's report begins with how far it went and why. "Good enough, left as it is" is a full answer: pass it on with its reason, and send it back only for something you or the human can name that it missed. Otherwise all that a person could do before is still there, and the difference shows, at a glance where it did more than a light polish; if you cannot see it even with its report in hand, send it back once and say so. Where the polisher says a shared style is involved, the human says whether it changes everywhere or here only; recommend everywhere, so the product stays of one piece. In a sweep, build it for this screen and ask without waiting. In a brainstorm, and outside a run, show the human the drawing before anything is built from it, with what it needs that the product does not have yet; once approved, it is an approved example. In a sweep the charter is their approval of a fix that keeps the design, so it goes straight to the build; what a drawing needs from data or server code that the product does not have is built only where the charter allows that kind of change, and parked otherwise. The polisher moves parts there only where the charter asks for better screens or flows, and the pull request then shows before and after; elsewhere its brief says that the layout and the steps stay. A correction goes back to the same agent, or to a fresh one of its kind with the folder; where the designer's drawings are all turned down, a fresh `lcw:designer` starts again with their new words, not shown what they turned down. Once they have picked, the designer that drew the pick writes its `to-build.md`, where it has not yet. In a brainstorm, name that file in brainstorm.md under "Left to Claude", for the planner: it says how, so the spec leaves it out. Then `lcw:ui-worker` (Sonnet, medium) builds it, with the folder's `to-build.md` and `after.png` in its brief.
