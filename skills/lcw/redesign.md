# A redesign is drawn blind

Whoever has seen a thing as it is, an earlier drawing of it or the calls made about it draws a variation of them, and so do you once you have read about them. So a redesign is drawn by a designer who has seen none of them. It is blind to the thing it redesigns, never to the product it belongs in.

1. **What it does.** A probe (Sonnet, medium) writes `artifacts/<thing>-function.md`: what the thing is for, from the person's side; every piece of data, with realistic values and sizes; every action and how long it takes; the limits; every state; how it links to the rest of the product; and two or three sample payloads. Behaviour and data only, never how it looks today: no layout, order on screen, styling or wording. Its report to you, not the file, says what looks rough today and lists the thing's own files, its tests and its rules inside shared files.
2. **The designer.** When the file is in, and in a sweep once the charter is approved, launch one designer (the general-purpose agent, Opus, medium), with `--bypass "redesign designer: draws new directions blind, which no LCW agent does"` as the first line of its prompt. Its brief holds:
   - the human's own words;
   - the function file;
   - the product's shared look, to reuse for real: its colours, type and motion, its shared parts such as buttons, inputs and cards, which behave as they do everywhere else, and screens that are not this one;
   - how the whole product should feel, from earlier runs;
   - by path, what it must not open: the thing's own files and tests, its rules inside shared files, its page in the running product, and every earlier mock or prototype of it.

   The brief holds nothing of how the thing looks today, no earlier call about the thing, and no idea of yours about how it should look.
3. **What it makes.** As many distinct directions as the redesign has real choices: one when there is one sound answer, more when there are more. Each is a page the human can click through, in a folder in `artifacts/` with an index and an `ideas.md`: what the thing is for, its strongest ideas, why there are that many directions, and a line for each idea that needs work beyond what the function file offers. It checks its own pages in a headless browser, publishes nothing and opens nothing on the human's screen.

It can take more than an hour: go on with everything else. As you launch it, tell the human in a line which earlier calls about the thing its brief leaves out, so they can put one back, and write that line in brainstorm.md or charter.md. When it reports, look at the pages yourself, open the index in the human's Chrome as a local folder (its pages share the product's styles), and raise it with your pick, which may join parts of two. A change to a direction they like is made to that prototype; a rethink, or every direction turned down, goes to a new designer with their new words and the function file, never the rejected drawings.

The pick is what gets built. In a Build it is an approved example like any mock, each state saved from the part it came from. In a sweep it is a fix in a wave of its own, whose recipe names the prototype's files.
