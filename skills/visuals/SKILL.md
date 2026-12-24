---
name: visuals
description: How to draw a diagram or any other picture a person understands at a glance - mocks, clickable prototypes, diagrams, charts and options side by side - for the brainstorm, for a document such as a README, and for the pull request. Load before drawing anything for a person or giving a screen a new look, in an LCW run or not, however small the change.
user-invocable: false
---

# Drawing

A picture has to be true, understood at a glance and good to look at. One picture answers one question, and what a sentence says as well needs none.

**A brainstorm, a prototype, a new look for a screen, or any design the human must approve:** read `showing.md` in this folder too. The first mock is small, two or three key screens in the usual case with one path to click, made from the product's own parts and shown as soon as it is drawn.

## A diagram, a chart, a picture for a document

For a document or a pull request it is one SVG file, shown as an image on GitHub: no script, nothing from outside the file, at most 830 wide, light and dark by `prefers-color-scheme`, the system's fonts, no text under 12px. Only a document's own SVG goes in the repository, never its page or PNGs.

**The look.**
- The page is quiet: white or near-black, thin grey lines, lightly tinted panels with a small label.
- Each actor has one colour and one icon everywhere: a solid tile with a white icon, a bold name, one or two quiet lines. The person is blue, Claude orange, agents or a server purple, records yellow, success green, a failure red, and an outside service a colour of its own. What has no part to play stays grey.
- Draw a scene where there is one: real things said, a real page or bill. A flow of boxes is for what has no scene. Steps that two flows share are drawn once.
- Say what a line means on the line, with no legend. Number the panels where the order matters. A mark is a small label in the border, never a filled badge. Where a step can fail, draw both ways out and where the work returns.

**It plays** where something in it moves or changes. Two or three short stories in one loop of 6 to 8 seconds, never over 10: the usual case, then the one that differs or fails. A line under the title, of about eight words, names the story that is playing. What moves is what moves in the real thing. Stopped, the picture still says everything.

**The kit.** `kit.js`, in this skill's folder, draws this look, measures and wraps the text, and sizes the loop. Its first lines list every function, colour, icon and class; draw what it has no function for as SVG with `put('...')`, every box as a `rect`, or the check misses its text. A picture is a page:

```html
<!doctype html><meta charset="utf-8"><body><script src="<this skill's folder>/kit.js"></script><script>
title('A scan becomes an answer', 'You drop a letter in; later you ask, and it knows.')
const you = [24, 96, 236, 66], reader = [297, 96, 236, 66], store = [570, 96, 236, 66]
node(you, { icon: 'person', color: 'blue', title: 'You', text: 'scan the electricity bill', tint: true })
node(reader, { icon: 'eye', color: 'purple', title: 'The reader', text: 'finds who sent it, the date and the amount' })
node(store, { icon: 'database', color: 'green', title: 'Your archive', text: 'filed under Energy', tint: true })
const read = [[260, 129], [297, 129]], file = [[533, 129], [570, 129]]
arrow(read); arrow(file)
story('The usual case: read, and filed.', 'green', [you, read, reader, file, store])
finish(190, 'A scan is read and filed in the archive')
</script></body>
```

**Build, check, look.**
- `node <this skill's folder>/picture.mjs build <page.html> <file.svg>` makes the file and says what is wrong with the page.
- `node <this skill's folder>/picture.mjs check <file.svg>` measures every text against its box. Fix until it says "Nothing to fix"; a picture that fails is shown to nobody.
- `node <this skill's folder>/picture.mjs render <file.svg> <folder> [seconds...]` draws it light and dark, and stopped at those seconds. Look at each PNG, whole and at a moment inside each story: the check sees text only, not a crossing arrow or an uneven gap. Fix what you see.

**In a pull request** the actors lose their colours, because blue means one thing there: this change touched it. What the change adds is `mark: 'new'`, what it alters `mark: 'changed'`; everything else is grey. The stories' colours are grey too, blue only where they reach a change. These pictures may hold whole sentences and every state that matters, since the text beside them is short. A mock of a screen keeps the product's own colours.

## A screen

A mock, a prototype, or a new look for a screen of the product. A first look needs only the first three, at one size, and one look at your own render. Start an installed Chrome headless with `--disable-features=MacAppCodeSignClone`, or on macOS it leaves 1,300 files when it is ended from outside; `--disable-3d-apis` shows a page without WebGL.

- **The product's own** colours, type and parts, taken from its latest code. Where it has none yet, choose a look that fits what the thing is for.
- **Real content**: names, words and numbers that could be true, made up where they would be private.
- **Plain things stay plain.** A form, a table or a setting gets its care in type, spacing and controls that answer at once.
- **It holds** on a phone's width and a wide one, in light and dark, by keyboard, and for a reader who asked for less motion.
- **Nobody gets a hole.** Where 3D or a canvas carries the picture, keep a still of it, or draw a plainer one, for a browser without WebGL, with every word readable.
- **Look before they do.** Render it, zoom in, use it as they would, and mend what looks worst.
