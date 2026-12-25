# A redesign is drawn blind

Whoever has seen a thing as it is, an earlier drawing of it or the calls made about it draws a variation of them, and so do you once you have read about them. So a redesign is drawn by a designer who has seen none of them and is bound by none of them, the product's look and its DESIGN.md included.

This is only for when the human wants a complete redesign, or to go a completely different way. Blind to a design that is to be kept, a designer makes up another one: whatever keeps it is `lcw:designer`'s or `lcw:design-polisher`'s (designing.md).

**One designer, or two when the human will pick.** Two draw only where the human asks for prototypes, or for a design change that could well look several ways, and will choose between them. They are launched together with the same brief, each with a folder of its own, and neither is told of the other. Each draws one direction; where the human asked for more options than two, share that number between them. Everything else is drawn once, since a second drawing nobody picks from is waste: polish, a further state, a diagram, a pull request's pictures.

A new screen whose drawings they turn down stays in the product's style, so it goes to a fresh `lcw:designer` that is not shown them (designing.md). Only where they want it to leave that style too is it drawn this way: the probe writes the function file from what the brainstorm settled, and the drawings they turned down join the list of what not to open.

1. **What it does.** A probe (Sonnet, medium) writes `artifacts/<thing>-function.md`: what the thing is for, from the person's side; every piece of data, with realistic values and sizes; every action and how long it takes; the limits; every state; how it links to the rest of the product; and two or three sample payloads. Behaviour and data only, never how it looks today: no layout, order on screen, styling or wording. Its report to you, not the file, says what looks rough today and lists the thing's own files, its tests and its rules inside shared files.
2. **The designer.** When the file is in, and in a sweep once the charter is approved, launch the blind designer, or both (`lcw:blind-designer`, Opus, medium). The brief holds:
   - the human's own words;
   - the function file;
   - how many directions this designer draws, one unless you say more, and the folder they go in;
   - how the whole product should feel, in the human's words;
   - what they said must stay, where they did ("keep our colours"): only their words bind it;
   - by path, what it must not open: the thing's own files and tests, its rules inside shared files, its page in the running product, the product's shared styles and its DESIGN.md, and every earlier mock or prototype of it.

   The brief holds nothing of how the thing looks today, no earlier call about the thing, and no idea of yours about how it should look.
3. **What it makes.** One direction, the best it can think of, unless the brief asks for more. Each is a first look, as the `lcw:visuals` skill describes it, and no more: two or three key screens, the usual case, one size, one path to click. It goes in a folder in `artifacts/` with an index and a short `ideas.md`: what the thing is for, its strongest ideas, the other ways it weighed and what broke them, a line for each idea that needs work beyond what the function file offers, and the rules of its look. The designer's own instructions have it check its pages in a headless browser, publish nothing and open nothing on the human's screen.

Ask for nothing more than that first look, and have nobody prepare more for it: no copy of the product, no edge cases, no test scripts. Go on with everything else while it is drawn. As you launch it, tell the human in a line which earlier calls about the thing its brief leaves out, so they can put one back, and write that line in brainstorm.md or charter.md. When it reports, or both have, look at the pages yourself, then at once open each index in the human's Chrome as a local folder (its pages share styles), and raise it with your pick, which may join parts of two. Which direction to take is theirs alone, and text describing one is not showing it. A change to a direction they like is made to that prototype, by the designer that drew it, never by a fresh blind one, and so are the few further states they still have to choose; a rethink, or every direction turned down, goes to a new blind designer, or two by the rule above, with their new words and the function file, never the rejected drawings.

**Their pick is also their yes to change DESIGN.md**, where the repository has one and the pick goes against it; nothing changes that file before they have picked. As you show the directions, say in a line which of its rules each would change, and whether the rest of the product would then look different, so they pick knowing it. The file is then corrected to match, in the same change that builds the pick.

The pick is what gets built, and what it does not show is built in the product from the function file in the look of the pick, never drawn first for completeness. In a Build it is an approved example like any mock, each state it shows saved from the part it came from. In a sweep it is a fix in a wave of its own, whose recipe names the prototype's files.
