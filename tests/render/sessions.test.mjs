import test from 'node:test'
import assert from 'node:assert/strict'
import { len } from '../../lib/format.mjs'
import { sessionsRows } from '../../lib/sessions.mjs'

// Local times, so the clock times shown do not depend on the time zone.
const at = (h, m, day = 24) => new Date(2026, 11, day, h, m).getTime()
const NOW = at(14, 30)
const COLS = 68
const text = (rows) => rows.map((r) => r.map((s) => s.t).join('').trimEnd())
const spread = (left, right, cols = COLS) => left + ' '.repeat(cols - len(left) - len(right)) + right

const line = (id, name, state, more = {}) => ({ id, name, state, since: at(14, 0), words: null, asks: null, own: null, files: null, agents: 0, shells: 0, run: null, ...more })
const login = 'move everyone to the new login'
const SIX = [
  line('omar', 'Notes: Omar', 'quiet', { since: at(11, 20) }),
  line('priya', 'Shop: Priya', 'waits', { since: at(14, 2), words: 'let people pay with a saved card', asks: { kind: 'question', text: 'which card comes first when there are two?' } }),
  line('ada', 'Shop: Ada', 'work', { words: login, run: { stage: 'Build', progress: '4 of 9' }, files: { list: ['server/login/', 'server/sessions.js'], more: 11 } }),
  line('luke', 'Shop: Luke', 'work', { words: 'the importer is slow, make it fast', files: { list: ['src/importer.js', 'src/queue.js'], more: 0 } }),
  line('tom', 'Phone app: Tom', 'work', { words: login, files: { list: ['App/SignIn.swift'], more: 0 }, own: { waits: 'Ada: the new login on the server', at: at(14, 10) } }),
  line('wen', 'Shop: Wen', 'quiet', { since: at(16, 0, 23) }),
]
const GOAL = {
  title: 'the new login', members: ['Ada', 'Tom'], speaker: 'Ada',
  announcements: [{ at: at(14, 20), text: 'The new login is on the test server.' }, { at: at(13, 55), text: 'The old login stays until the phone app is out.' }],
}
const draw = (lines, over = {}, cols = COLS, maxRows) => sessionsRows({ lines, goals: [], me: 'luke', ...over }, cols, NOW, maxRows)

test('six sessions on one goal read row by row as the approved picture', () => {
  assert.deepEqual(text(draw(SIX, { goals: [GOAL] })), [
    spread('◆ Sessions', '6 open'),
    '',
    '⚑ Waits on you',
    spread('  Shop: Priya', 'since 14:02'),
    '  “let people pay with a saved card”',
    '  asks: which card comes first when there are two?',
    '',
    '● At work',
    '  Shop: Luke  this tab',
    '  “the importer is slow, make it fast”',
    '  importer.js, queue.js',
    '',
    '  Shop: Ada  LCW · Build, 4 of 9',
    '  “move everyone to the new login”',
    '  login/, sessions.js and 11 more',
    '',
    '  Phone app: Tom',
    '  “move everyone to the new login”',
    '  SignIn.swift  waits for Ada: the new login on the server',
    '',
    '○ Quiet',
    '  Notes: Omar  since 11:20   Shop: Wen  since yesterday',
    '',
    'On one goal: the new login   Ada, Tom · Ada speaks to you',
    '  14:20  The new login is on the test server.',
    '  13:55  The old login stays until the phone app is out.',
  ])
})

test('the colours are the picture\'s', () => {
  const spans = draw(SIX, { goals: [GOAL] }).flat()
  const colour = (t) => spans.find((s) => s.t.includes(t))?.c
  assert.deepEqual(
    ['Waits on you', 'asks:', 'At work', 'Quiet', 'saved card', 'Build, 4 of 9', 'waits for Ada', 'this tab', 'On one goal'].map(colour),
    ['needsYou', 'needsYou', 'ok', 'dim', 'mid', 'Opus', 'caution', 'dim', 'Fable'],
  )
})

test('what a session has at work is named after the tab and the stage, and a permission says what it wants to use', () => {
  const rows = text(draw([
    line('luke', 'Luke', 'work', { run: { stage: 'Review' }, agents: 3, shells: 1 }),
    line('ada', 'Ada', 'waits', { asks: { kind: 'permission', tool: 'Bash', text: 'npm publish' }, shells: 2 }),
  ]))
  assert.equal(rows.includes('  Luke  this tab  LCW · Review  3 agents  1 shell session'), true)
  assert.equal(rows.includes(spread('  Ada  2 shell sessions', 'since 14:00')), true)
  assert.equal(rows.includes('  wants to use Bash: npm publish'), true)
})

test('what a session wrote about itself stands without quotes under the person\'s words, aged once over an hour', () => {
  const rows = (ownAt) => text(draw([line('luke', 'Luke', 'work', { words: 'make it fast', own: { on: 'the importer', at: ownAt } })])).slice(4, 6)
  assert.deepEqual(rows(at(14, 0)), ['  “make it fast”', '  the importer'])
  assert.deepEqual(rows(at(11, 30)), ['  “make it fast”', '  the importer  3h ago'])
})

test('a session that wrote it waits for the person shows what for', () => {
  const rows = text(draw([line('ada', 'Ada', 'waits', { own: { waits: 'the key to the test server', forPerson: true, at: NOW } })]))
  assert.equal(rows.includes('  asks: the key to the test server'), true)
})

test('files fill one row and the rest are counted, those the caller left out too', () => {
  const list = Array.from({ length: 12 }, (_, i) => `src/part-${i}.js`)
  const rows = text(draw([line('luke', 'Luke', 'work', { files: { list, more: 5 } })], {}, 40))
  assert.equal(rows.includes('  part-0.js, part-1.js and 15 more'), true)
})

test('a group with nothing in it is left out, and alone it says no other session is open', () => {
  assert.deepEqual(text(draw([line('luke', 'Luke', 'work')])), [
    spread('◆ Sessions', '1 open'), '', '● At work', '  Luke  this tab', '', 'No other session is open',
  ])
})

test('no row passes the width, with wide characters and long text everywhere', () => {
  const long = '漢字の長い文章です '.repeat(12)
  const lines = ['waits', 'work', 'quiet'].map((state) => line(state, long, state, {
    words: long, asks: { kind: 'question', text: long }, own: { on: long, waits: long, files: [long], at: at(9, 0) },
    files: { list: [long, long], more: 3 }, agents: 12, shells: 4, run: { stage: 'Brainstorm', progress: '10 of 12' }, landing: true,
  }))
  for (const cols of [40, 68, 120]) {
    for (const max of [Infinity, 9]) {
      const rows = draw(lines, { goals: [{ ...GOAL, title: long, members: [long, long] }] }, cols, max)
      assert.equal(Math.max(...rows.map((r) => r.reduce((n, s) => n + len(s.t), 0))) <= cols, true, `at ${cols} by ${max}`)
    }
  }
})

test('escape codes and control characters in a session\'s text never reach the screen', () => {
  const dirty = 'a\x1b[31mred\x1b[0m\x1b]0;title\x07 one\nrow\x07\u202e end\x1b'
  const rows = text(draw([line('luke', dirty, 'work', { words: dirty, own: { on: dirty, at: NOW } })], { goals: [{ ...GOAL, announcements: [{ at: NOW, text: dirty }] }] }))
  assert.equal(rows.includes('  “ared one row end”'), true)
  assert.equal(/[\x00-\x1f\x7f-\x9f\u202e]/.test(rows.join('')), false)
})

test('a session that waits with nothing known of what it asks says only that it waits for an answer', () => {
  for (const asks of [null, { kind: 'permission', tool: null, text: '' }, { kind: 'question', tool: 'AskUserQuestion', text: '' }]) {
    const rows = text(draw([line('ada', 'Ada', 'waits', { asks })]))
    assert.equal(rows.includes('  waits for your answer'), true, JSON.stringify(asks))
    assert.doesNotMatch(rows.join('\n'), /wants to use/)
  }
})

// One waits, six are at work (Kit did something longest ago, then Ada, Noor, ...) and two are quiet, on two goals.
const worker = (id, name, minute, more = {}) => line(id, name, 'work', {
  since: at(14, minute), words: `${name} was asked to tidy the whole of the thing`, own: { on: `${name} is on its part`, at: NOW },
  files: { list: [`src/${id}.js`], more: 0 }, ...more,
})
const NINE = [
  line('pia', 'Pia', 'waits', { since: at(14, 2), words: 'let people pay later', asks: { kind: 'question', text: 'which date?' } }),
  worker('luke', 'Luke', 25), worker('ada', 'Ada', 5, { run: { stage: 'Build', progress: '4 of 9' }, agents: 2 }),
  worker('kit', 'Kit', 1), worker('noor', 'Noor', 10), worker('tom', 'Tom', 15), worker('eve', 'Eve', 20),
  line('omar', 'Omar', 'quiet'), line('wen', 'Wen', 'quiet'),
]
const TWO = [GOAL, { ...GOAL, title: 'faster imports', members: ['Kit', 'Noor'], speaker: 'Kit' }]
const nine = (maxRows) => text(draw(NINE, { goals: TWO }, COLS, maxRows))
const NAMES = NINE.map((l) => l.name)
const named = (rows) => NAMES.filter((n) => new RegExp(`\\b${n}\\b`).test(rows.filter((r) => !r.startsWith('On one goal')).join('\n')))

test('a list taller than the pane gets shorter before any session is counted away', () => {
  assert.equal(nine().length, 48)
  for (const max of [48, 36, 24, 14]) {
    const rows = nine(max)
    assert.equal(rows.length <= max, true, `${rows.length} rows of ${max}`)
    assert.deepEqual(named(rows), NAMES, `at ${max}`)
    assert.doesNotMatch(rows.join('\n'), /\d more/, `at ${max}`)
    assert.match(rows.join('\n'), /Pia[^]*which date\?/, `at ${max}`)
  }
  assert.deepEqual(nine(48), nine())
})

test('older announcements go first, then all of them, then changed files of those longest still', () => {
  const lost = (max) => nine().filter((r) => !nine(max).includes(r))
  assert.deepEqual(lost(46), ['  13:55  The old login stays until the phone app is out.', '  13:55  The old login stays until the phone app is out.'])
  assert.equal(nine(43).some((r) => r.includes('14:20')), false)
  assert.equal(nine(43).includes('  kit.js'), false)
  assert.equal(nine(43).includes('  ada.js'), true)
})

test('the person\'s words go from the sessions longest still, leaving one row with the stage or the start of the words', () => {
  const rows = nine(30)
  assert.equal(rows.includes('  Ada  LCW · Build, 4 of 9  2 agents'), true)
  assert.match(rows.join('\n'), /\n  Kit  “Kit was asked/)
  assert.equal(rows.includes('  “Luke was asked to tidy the whole of the thing”'), true)
})

test('in a pane of few rows a waiting session is still named', () => {
  const rows = nine(4)
  assert.equal(rows.length, 4)
  assert.match(rows.join('\n'), /Waits on you: Pia/)
})

test('a goal names its members and speaker without the repository, except two who would then read the same', () => {
  const who = (members, speaker) => text(draw([], { goals: [{ title: 'login', members, speaker }] }, 100)).find((r) => r.startsWith('On one goal'))
  assert.equal(who(['Shop: Ada', 'App: Tom'], 'Shop: Ada'), 'On one goal: login   Ada, Tom · Ada speaks to you')
  assert.equal(who(['Shop: Ada', 'App: Ada', 'App: Tom'], 'App: Ada'), 'On one goal: login   Shop: Ada, App: Ada, Tom · App: Ada speaks to you')
})

const FOUR = [
  line('luke', 'Shop: Luke', 'waits', { words: 'let people pay later', asks: { kind: 'question', text: 'which date?' } }),
  line('mika', 'Shop: Mika', 'work', { words: login, files: { list: ['src/cart.js'], more: 0 } }),
  line('ada', 'Shop: Ada', 'work', { words: login, files: { list: ['src/cart.js'], more: 0 } }),
  line('noor', 'Blog: Noor', 'quiet'),
]

test('at any size a heading has an entry under it, nothing overflows and everyone is named', () => {
  for (const [lines, goals] of [[FOUR, [GOAL]], [NINE, TWO]]) {
    for (let cols = 60; cols <= 100; cols++) {
      for (let max = 5; max <= 40; max++) {
        const rows = text(draw(lines, { goals, me: 'mika' }, cols, max))
        const where = `${lines.length} sessions at ${cols} by ${max}:\n${rows.join('\n')}`
        assert.equal(rows.length <= max && rows.every((r) => len(r) <= cols), true, where)
        rows.forEach((r, i) => {
          if (/^\S (Waits on you|At work|Quiet)$/.test(r)) assert.match(rows[i + 1] ?? '', /^  (?!and \d)\S/, where)
        })
        for (const l of lines) assert.match(rows.join('\n'), new RegExp(`\\b${l.name.split(': ').pop()}\\b`), where)
      }
    }
  }
})

test('a pane too low for one row each names each group on one line, asks the question and says what is left out', () => {
  assert.deepEqual(text(draw(FOUR, { goals: [GOAL], me: 'mika' }, 76, 7)), [
    spread('◆ Sessions', '4 open', 76),
    '⚑ Waits on you: Luke',
    '  asks: which date?',
    '● At work: Mika (this tab), Ada',
    '○ Quiet: Noor',
    'On one goal: the new login   Ada, Tom · Ada speaks to you',
    'More in a taller window',
  ])
  assert.equal(text(draw(FOUR, { goals: TWO, me: 'mika' }, 76, 6)).at(-1), '2 goals more: make the window taller')
})

test('more names than a low pane holds are wrapped, then counted, quiet ones first', () => {
  const lines = Array.from({ length: 30 }, (_, i) => line(`s${i}`, `Session-${i}`, i ? (i < 20 ? 'work' : 'quiet') : 'waits'))
  const rows = text(draw(lines, {}, 60, 5))
  assert.equal(rows.length, 5)
  assert.match(rows.join('\n'), /At work: Session-1,[^]*\n  Session-/)
  assert.match(rows.join('\n'), /Quiet: Session-20 and 9 more/)
})

test('a list that dropped files or announcements says so where a row is left, and a whole one does not', () => {
  const last = (max) => text(draw(FOUR, { goals: [GOAL], me: 'mika' }, 76, max)).at(-1)
  assert.equal(last(12), 'More in a taller window')
  assert.notEqual(last(40), 'More in a taller window')
})
