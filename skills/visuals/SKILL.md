---
name: visuals
description: How to draw a diagram or any other picture a person understands at a glance - mocks, clickable prototypes, diagrams, charts and options side by side - for the brainstorm, for a document such as a README, and for the pull request. Load before drawing anything for a person or giving a screen a new look, in an LCW run or not, however small the change.
user-invocable: false
---

# Drawing

**Everything is there, all the time.** This holds for whatever you draw for a person, in any repository: with the kit, by hand, as a page or as an artifact. A repository's style and shapes change the look, never this. Take all motion out and nothing is missing; put it back and, at every moment, everything they read is in its place, in full ink. No text, box, arrow, icon or state comes in, goes out, fades, takes another's place or dims so that something else stands out, nor does it wait for the reader to scroll. A person reads at their own pace: content that waits for its moment makes them wait for it, and wait again once it has gone. Motion is only polish on top: a ring round the part at work, a coloured line over an arrow that is already there, a dot that travels it. Where something changes over time, draw each state in a place of its own, side by side or in a row, and let the motion walk through them. The one exception is a mock or prototype shown for approval, which moves as the product does; a picture of a screen in a document or a pull request keeps to this rule. A picture already in the repository that brings content in or takes it away is a defect: report it, and redraw it where its document is yours to change.

**A brainstorm, a prototype, a new look for a screen, or any design the human must approve:** read `showing.md` in this folder too. The first mock is small, two or three key screens in the usual case with one path to click, made from the product's own parts and shown as soon as it is drawn.

**A mock, a prototype or a new look for a screen of the product:** read `screen.md` in this folder too, before you draw.

## Drawing a picture for a document

One SVG file, shown as an image on GitHub: no script, nothing from outside the file, at most 830 wide, light and dark by `prefers-color-scheme`, the system's fonts, no text under 12px. A person must understand it at a glance, and it must be true.

**The look.**
- The page is quiet: white or near-black, thin grey lines, lightly tinted panels with a small label.
- Each actor has one colour and one icon everywhere: a solid tile with a white icon, a bold name, one or two quiet lines. The person is blue, Claude orange, agents or a server purple, records yellow, success green, a failure red, and an outside service a colour of its own. What has no part to play stays grey.
- Draw a scene where there is one: real things said, a real page or bill. A flow of boxes is for what has no scene.
- It reads one way, top to bottom or left to right, and its ways out end side by side at the end. Equal gaps, boxes on shared lines, each only as wide as what it holds.
- Say what a line means on the line. Where a step can fail, draw both ways out and where the work returns.

**One look for a repository.** Every picture of a repository, a document's and a pull request's alike, has the same look: it is chosen once and then only used, since a reader who meets a new look in each picture trusts none of them. It lives in `docs/pictures/source/style.js`, and the shapes its pictures share in `parts.js` beside it, whose first lines list them. `build` finds both in the repository your page is in, or else the one you run it in, loads them after the kit and says so; your page names neither. Where a repository has none, the kit's look, as it is, is its look. So choose no colour, font, corner or line weight for one picture: ask for each by the kit's names, and draw with a part before you draw its like by hand. A shape the parts lack and another picture would need goes into `parts.js` where you are changing the repository, and into your report where you are not. A new look for a repository is the person's to choose, from a picture: make or change a style file only when asked.

**It plays.** Its motion walks through what is drawn, in two or three short stories in one loop of 6 to 8 seconds, never over 10: the usual case, then the one that differs or fails. A story lights the parts at work in turn and travels the arrows between them, in the order of the real thing; a talk is lit line by line, a list row by row. Each story's caption, of about eight words, stands under the title the whole time in the story's colour, and a ring round its dot says which one is playing.

**The kit.** `kit.js` draws this look, measures and wraps the text, makes room for the captions, and sizes the loop. Its first lines list every function, colour, icon and class; draw what it has no function for as SVG with `put('...')`. A picture is a page:

```html
<!doctype html><meta charset="utf-8"><body><script src="<this skill's folder>/kit.js"></script><script>{
title('A scan becomes an answer', 'You drop a letter in; later you ask, and it knows.')
const you = [24, 96, 236, 66], reader = [297, 96, 236, 66]
node(you, { icon: 'person', color: 'blue', title: 'You', text: 'scan the electricity bill', tint: true })
node(reader, { icon: 'eye', color: 'purple', title: 'The reader', text: 'finds who sent it and the amount' })
const read = [[260, 129], [297, 129]]
arrow(read)
story('The usual case: read, and filed.', 'green', [you, read, reader])
finish(190, 'A scan is read')
}</script></body>
```

**Build, check, look.**
- `node <this skill's folder>/picture.mjs build <page.html> <file.svg>` makes the file and says what is wrong with the page.
- `node <this skill's folder>/picture.mjs check <file.svg>` measures every text against its box, and says when a text cannot be seen, or grows fainter, at some moment of the loop. Fix until it says "Nothing to fix".
- `node <this skill's folder>/picture.mjs render <file.svg> <folder> [seconds...]` draws it light and dark, and stopped at those seconds. Look at each PNG, whole and at a moment inside each story, where nothing may be missing: the check sees text only, not a box that has gone, a crossing arrow or an uneven gap, and even a text can be wiped, covered or recoloured out of sight without it. Fix what you see.

Draw steps two flows share once. A brainstorm's diagram takes this look, not this file. Draw every box as a `rect`, or the check misses its text. A picture that fails the check is shown to nobody. A document's SVG goes in the repository, and where the repository has a style its page goes beside that, in `docs/pictures/source/`, so that a correction starts from it. A page kept there loads the kit as `kit.js` alone, with no folder, and `build` gives it its own: no path of your machine is committed. PNGs never go in.

**In a pull request** the actors lose their colours, because blue means one thing there: this change touched it. What the change adds is `mark: 'new'`, what it alters `mark: 'changed'`; everything else is grey. The stories' colours are grey too, blue only where they reach a change. These pictures may hold whole sentences and every state that matters, since the text beside them is short. All else is the repository's look. A mock of a screen keeps the product's own colours.
