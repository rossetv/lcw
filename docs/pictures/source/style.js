// How every picture of the documents looks, and the only place that says it: colours, type, corners and line weights.
// Change it here, or put another file of the same shape in its place, and build all pictures again from the root:
//
//   for page in docs/pictures/source/*.html; do node skills/visuals/picture.mjs build "$page" "docs/pictures/$(basename "$page" .html).svg"; done
//
// A page loads skills/visuals/kit.js, then this file, then parts.js, then captures.js where it shows a terminal.
// A picture says what it shows; its shapes ask for colours, fonts and corners by the names below.
// A style holds each text's weight, size and whether it is monospace, not its typeface: the family names are SANS and
// MONO in skills/visuals/kit.js. `rules` can change the family, but the kit's measure() does not see them, so text is
// still measured in the kit's fonts.

const STYLE = {
  // The page and what has no colour of its own: light, then dark.
  base: {
    page: ['#ffffff', '#0d1117'],
    edge: ['#d1d9e0', '#3d444d'],
    ink: ['#1f2328', '#f0f6fc'],
    quiet: ['#59636e', '#9198a1'],
    line: ['#6e7781', '#7d8590'],
    shade: ['#1f23280f', '#00000000'],
  },

  // One colour for each actor. Tint, edge, ink and solid in light, then the same four in dark.
  colors: {
    grey: ['#f6f8fa', '#d1d9e0', '#59636e', '#6e7781', '#151b23', '#3d444d', '#9198a1', '#656c76'],
    blue: ['#ddf4ff', '#a5d8ff', '#0969da', '#0969da', '#121d2f', '#25487a', '#79c0ff', '#1f6feb'],
    orange: ['#fff1e5', '#ffcfa3', '#bc4c00', '#d4622a', '#241810', '#70401d', '#ffa657', '#bd561d'],
    purple: ['#fbefff', '#e2c5ff', '#8250df', '#8250df', '#1d1530', '#4b3480', '#d2a8ff', '#8957e5'],
    green: ['#e6fbeb', '#9fe3b0', '#1a7f37', '#1f883d', '#11231a', '#245c35', '#56d364', '#238636'],
    yellow: ['#fff8d6', '#ecd47e', '#7d4e00', '#bf8700', '#211b0c', '#5f4a14', '#e3b341', '#9e6a03'],
    pink: ['#ffeff7', '#ffadda', '#a8388c', '#bf3989', '#2a1322', '#6e2d53', '#f778ba', '#bf4b8a'],
    teal: ['#d9f5f1', '#8bd6cc', '#0b6660', '#0d857c', '#0b2321', '#1d5a54', '#5fd6c9', '#127a71'],
    red: ['#ffebe9', '#ffc1bc', '#cf222e', '#cf222e', '#2a1517', '#6e2b2e', '#f85149', '#da3633'],
  },

  // Weight, size, and 1 for the system's monospace in place of its sans.
  // Another style is free with title and label. The rest are words fitted into boxes: it may make them no wider.
  fonts: {
    title: [700, 22],
    sub: [500, 14],
    head: [650, 15],
    bold: [600, 13],
    text: [400, 13],
    small: [400, 12],
    label: [600, 12],
    code: [600, 13, 1],
    file: [500, 12, 1],
    term: [400, 13, 1],
    termbold: [700, 13, 1],
  },

  // How round each kind of box is. A tile's is a share of its size.
  corners: { page: 14, panel: 14, card: 10, window: 10, bubble: 12, label: 11, chip: 6, pill: 11, bar: 3, tile: 0.28, dot: 4 },

  // The bar over a terminal window, and the size of the three dots in it.
  window: { bar: 30, dot: 8 },

  // Line weights, and any other rule of this style: added after the kit's own rules, so that these win.
  rules: '.line{stroke-width:1.4}.hot{stroke-width:2.4}.ring{stroke-width:2.2}.icon{stroke-width:1.8}.hair{stroke:var(--edge);stroke-width:1}.gap{fill:none;stroke:var(--page);stroke-width:16}',

  // LCW's own colours in the terminal, light and dark, copied from lib/theme.mjs, which a page's script cannot import.
  // They are what LCW draws with, so another style may keep them.
  terminal: {
    bg: ['#f6f3ec', '#141312'], text: ['#23221f', '#e9e6df'], mid: ['#55524c', '#b3aea4'], dim: ['#6f6b63', '#8c8880'],
    hairline: ['#d6cfc2', '#3a3732'], ok: ['#2f7d45', '#8fce8b'], caution: ['#8a5a12', '#e6c173'], needsYou: ['#b9382f', '#f0807a'],
    accent: ['#b5532f', '#e0906f'], insight: ['#2f5fb8', '#8db4f5'], resourceUsed: ['#55524c', '#cfcabf'], contextTrack: ['#d6cfc2', '#3a3732'],
    Fable: ['#a8388c', '#ee9bd6'], Opus: ['#6a48c0', '#b6a0f2'], Sonnet: ['#2f5fb8', '#8db4f5'], Haiku: ['#0f6f82', '#7fd3e0'],
  },
  // The mascot's, from the same file: the mushroom LCW is recognised by, and the other creatures a session may get.
  mascot: {
    cap: ['#d9534c', '#f0807a'], spot: ['#ffffff', '#f2efe8'], stem: ['#e3d2ad', '#ead9b8'], ink: ['#23221f', '#141312'],
    slime: ['#5fb46a', '#8fce8b'], chick: ['#e8bd3a', '#f2d16b'], beak: ['#d07434', '#e0906f'], bunny: ['#cdc5b6', '#f2efe8'],
    frog: ['#5fb46a', '#8fce8b'], eye: ['#ffffff', '#f2efe8'], cat: ['#d98455', '#e0906f'], bear: ['#b08659', '#c9a27a'],
    penguin: ['#e884b6', '#f4a3cc'], sweat: ['#3f8fc4', '#9fd0f5'],
  },
}

// ---- handed to the kit, which reads its tables and calls its functions by name. The same lines in every style.
Object.assign(BASE, STYLE.base)
Object.assign(COLORS, STYLE.colors)
Object.assign(FONTS, STYLE.fonts)

{
  // A corner by its name above, or by the number the kit gives it. A ring stands one outside its box, so it is one
  // rounder, unless the box is square. The kit's light() asks for a ring with that 1 added: 15 for 14, 'chip1' for 'chip'.
  const KIT = { 14: 'panel', 12: 'bubble', 11: 'label', 10: 'card', 6: 'chip' }
  const corner = (r, cls = '') => {
    if (/\bring\b/.test(cls)) {
      const own = corner(typeof r === 'number' ? r - 1 : r.replace(/1$/, ''))
      return own && own + 1
    }
    const kind = typeof r === 'number' ? KIT[r] : r
    return kind === undefined ? r : STYLE.corners[known(STYLE.corners, kind, 'corner')]
  }
  const plainRect = rect, plainCss = css, plainFinish = finish
  // Never rounder than half its height: past that a browser draws an egg and not a pill.
  // Dashes run a little inside their box, so that a box drawn over it later covers them.
  rect = (x, y, w, h, r, cls) => {
    const by = /\bdash\b/.test(cls) ? 0.5 : 0
    plainRect(x + by, y + by, w - 2 * by, h - 2 * by, Math.min(corner(r, cls), round(w / 2), round(h / 2)), cls)
  }
  tile = (x, y, size, name, color) => {
    plainRect(x, y, size, size, round(size * STYLE.corners.tile), `solid-${known(COLORS, color, 'color')}`)
    icon(x + size * 0.18, y + size * 0.18, size * 0.64, name, 'white')
  }
  css = () => {
    // Only what the picture uses: t-<name> fills with one of LCW's own colours, ts-<name> draws a line with it.
    const drawn = [...still, ...playing, ...labels].join(' ')
    const own = Object.entries({ ...STYLE.terminal, ...STYLE.mascot }).filter(([k]) => new RegExp(`\\bts?-${k}\\b`).test(drawn))
    const values = (dark) => own.map(([k, v]) => `--t-${k}:${v[dark]}`).join(';')
    return plainCss()
      + (own.length ? `\n:root{${values(0)}}@media (prefers-color-scheme:dark){:root{${values(1)}}}\n${own.map(([k]) => `.ts-${k}{fill:none;stroke:var(--t-${k})}`).join('')}${own.map(([k]) => `.t-${k}{fill:var(--t-${k})}`).join('')}` : '')
      + `\n${STYLE.rules}`
  }
  finish = (height, shows) => {
    plainFinish(height, shows)
    const left = document.getElementById('picture')
    left.textContent = left.textContent.replace(/rx="[\d.]+" class="page"/, `rx="${STYLE.corners.page}" class="page"`)
  }
}
