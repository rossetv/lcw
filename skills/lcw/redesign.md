# A redesign is drawn blind

Whoever has seen a thing as it is, an earlier drawing of it or the calls made about it draws a variation of them, and so do you once you have read about them. So a redesign is drawn by a designer who has seen none of them. It is blind to the thing it redesigns, never to the product it belongs in.

This is only for when the human wants a complete redesign, or to go a completely different way. Blind to a design that is to be kept, a designer makes up another one: whatever keeps it, polish included, is `lcw:designer`'s (change-a-screen.md).

**One designer, or two when the human will pick.** Two draw only where the human asks for prototypes, or for a design change that could well look several ways, and will choose between them. They are launched together with the same brief, each with a folder of its own, and neither is told of the other. Each draws one direction; where the human asked for more options than two, share that number between them. Everything else is drawn once, since a second drawing nobody picks from is waste: polish, a further state, a diagram, a pull request's pictures.

Where they turn down the drawings of a new screen and want a completely different one, it is drawn this way too. The probe writes the function file from what the brainstorm settled, and the only things not to open are those drawings.

1. **What it does.** A probe (Sonnet, medium) writes `artifacts/<thing>-function.md`: what the thing is for, from the person's side; every piece of data, with realistic values and sizes; every action and how long it takes; the limits; every state; how it links to the rest of the product; and two or three sample payloads. Behaviour and data only, never how it looks today: no layout, order on screen, styling or wording. Its report to you, not the file, says what looks rough today and lists the thing's own files, its tests and its rules inside shared files.
2. **The designer.** When the file is in, and in a sweep once the charter is approved, launch the blind designer, or both (`lcw:blind-designer`, Opus, medium). The brief holds:
   - the human's own words;
   - the function file;
   - how many directions this designer draws, one unless you say more, and the folder they go in;
   - the product's shared look, to reuse for real from its latest code: its colours, type and motion, its shared parts such as buttons, inputs and cards, which behave as they do everywhere else, and screens that are not this one;
   - the path of the repository's DESIGN.md, where it has one: a new look for one screen still follows it. For a new look of the whole product leave it out and name it among what the designer must not open; once the human has approved the new look, correct the file to match, with their yes;
   - how the whole product should feel, from earlier runs;
   - by path, what it must not open: the thing's own files and tests, its rules inside shared files, its page in the running product, and every earlier mock or prototype of it.

   The brief holds nothing of how the thing looks today, no earlier call about the thing, and no idea of yours about how it should look.
3. **What it makes.** One direction, the best it can think of, unless the brief asks for more. Each is a first look, as the `lcw:visuals` skill describes it, and no more: two or three key screens, the usual case, one size, one path to click. It goes in a folder in `artifacts/` with an index and a short `ideas.md`: what the thing is for, its strongest ideas, and a line for each idea that needs work beyond what the function file offers. The designer's own instructions have it check its pages in a headless browser, publish nothing and open nothing on the human's screen.

Ask for nothing more than that first look, and have nobody prepare more for it: no copy of the product, no edge cases, no test scripts. Go on with everything else while it is drawn. As you launch it, tell the human in a line which earlier calls about the thing its brief leaves out, so they can put one back, and write that line in brainstorm.md or charter.md. When it reports, or both have, look at the pages yourself, then at once open each index in the human's Chrome as a local folder (its pages share the product's styles), and raise it with your pick, which may join parts of two. Which direction to take is theirs alone, and text describing one is not showing it. A change to a direction they like is made to that prototype, by the designer that drew it or by `lcw:designer`, never by a fresh blind one, and so are the few further states they still have to choose; a rethink, or every direction turned down, goes to a new blind designer, or two by the rule above, with their new words and the function file, never the rejected drawings.

The pick is what gets built, and what it does not show is built in the product from the function file and the product's own parts, never drawn first for completeness. In a Build it is an approved example like any mock, each state it shows saved from the part it came from. In a sweep it is a fix in a wave of its own, whose recipe names the prototype's files.
