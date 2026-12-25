# Making a screen good

For a mock, a prototype, or a new look for a screen of the product. It wears the product's own colours, type and parts, taken from its latest code, wherever it is shown; only a complete redesign drawn blind brings its own. Where the product has its own, they come before what is said of type and colour below. A first look keeps to the limits in `showing.md`: the usual case, at one size.

A mock moves only as the product moves, at the product's own pace, with its waits cut short, and a reader who asked for less motion (`prefers-reduced-motion`) gets it still. Give no box a fixed size that its text can outgrow.

- **Real content.** The project's real names, the words the product would really use, numbers that could be true. Never "Lorem ipsum" or "Item 1".
- **The states that matter.** In a first look, the usual one. In a pull request, a document, or a direction the human already likes, also those they have to judge: empty, full, gone wrong, and the awkward one, such as the very long name or the narrow window.
- **Frame it.** A mock of a screen sits in a frame of its real shape and size (a browser window, a phone, a terminal, a sheet of paper), with a caption, on a quiet page. The human must see at a glance what is the product and what is your note about it.
- **One idea per picture.** A title that says what it is, one line on what to look at, and nothing that does not serve the question. Label parts in the human's words, not the code's.
- **Type.** One typeface for text, at most one more for headings, and a monospaced one only for code and terminals. A clear scale of a few sizes. Lines of text about 65 characters wide. For a local page use the system's fonts, which need no network.
- **Colour.** A small palette: one family of neutrals, one accent, and colours with a meaning (fine, caution, problem) used only for that meaning. Text must be easy to read against what is behind it. Never rely on colour alone: add a label or a shape.
- **Space.** Generous and even, from one small scale of gaps. Line things up. White space is not waste.
- **Light and dark.** Define every colour once as a named value, give each a light and a dark value, and follow the reader's setting (`prefers-color-scheme`).
- **Charts.** Choose the form from the question: a line for change over time, bars for comparing, a table for exact values. Name the axes and their units, label the lines directly, start bars at zero, and no 3D.
- **Plain things stay plain.** A form, a table or a setting gets its care in type, spacing and controls that answer at once.
- **Any width.** It works on a narrow window and a wide one, and the page never scrolls sideways.
- **Look before they do.** Render what you made and look at the picture (a browser run headless can take a screenshot of a page, where one is installed; give an installed Chrome `--disable-features=MacAppCodeSignClone`, or on macOS it leaves a copy of itself, 1,300 files, each time it is ended from outside): clipped text, things overlapping, a colour unreadable in the dark. Fix what you see before you send the link. If you could not look, say so.
- **Nobody gets a hole.** Where 3D or a canvas carries the picture, in a mock or in the product, the page keeps a still of it, or draws a plainer one, for a browser without WebGL, and every word stays readable there. Switch WebGL off (add `--disable-3d-apis` to the flags above) and look.

