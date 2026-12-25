import test from 'node:test'
import assert from 'node:assert/strict'
import { len } from '../../lib/format.mjs'
import { sessionsRows } from '../../lib/sessions.mjs'

// Local times, so the clock times shown do not depend on the time zone.
const at = (h, m, day = 24) => new Date(2026, 11, day, h, m).getTime()
const NOW = at(11, 30)
const COLS = 62
const ago = (min) => NOW - min * 60_000
const text = (rows) => rows.map((r) => r.map((s) => s.t).join('').trimEnd())
const spread = (left, right, cols = COLS) => left + ' '.repeat(cols - len(left) - len(right)) + right

const line = (id, name, state, minutes, more = {}) => ({ id, name, state, since: ago(minutes), words: null, asks: null, own: null, files: null, agents: 0, shells: 0, run: null, pr: null, close: state === 'idle' ? false : null, ...more })
const on = (t) => ({ own: { on: t, at: NOW } })
const done = (id, name, what) => line(id, name, 'idle', 540, { close: true, ...on(what) })
const LINES = [
  line('pia', 'Shop: Pia', 'waits', 4, { words: 'make the checkout quicker', asks: { kind: 'question', text: 'which card comes first?' } }),
  line('ada', 'Shop: Ada', 'work', 2, on('a page on how a refund goes, for you to read')),
  line('wen', 'Shop: Wen', 'work', 9, { pr: 63, ...on('teaching the importer to read price lists') }),
  done('luke', 'Shop: Luke', 'made the basket keep its items, #30'),
  done('marta', 'Shop: Marta', 'tried the three changes by hand'),
  done('omar', 'Shop: Omar', 'moved the receipts to the new printer, #31'),
  line('mika', 'Blog: Mika', 'idle', 180, { files: { list: ['a.js', 'b.js'], more: 0 }, ...on('fixing the poster that does not load') }),
]
const team = (title, ids, speaker = null, chatter = [], lines = LINES) => ({
  title, speaker, chatter, members: ids.map((id) => ({ id, name: lines.find((l) => l.id === id).name })),
})
const TEAM = team('Fitting the shop to the new tills', ['pia', 'ada', 'wen', 'omar', 'luke', 'marta'], 'Shop: Ada',
  [{ at: at(11, 22), by: 'Shop: Ada', text: '#29 is merged, the shop is at 2.4.0' }, { at: at(11, 9), by: 'Shop: Wen', text: '#28 is merged: the new basket' }])
const draw = ({ lines = LINES, goals = [TEAM], me = 'pia', cols = COLS, max } = {}) => text(sessionsRows({ lines, goals, me }, cols, NOW, max))

const WHOLE = [
  spread('◆ Sessions', '7 open'),
  '1 waits on you · 2 working · 1 idle · 3 you can close',
  '',
  spread('Team  Fitting the shop to the new tills', '6 members'),
  '♛ Ada speaks to you',
  '',
  spread('  ⚑ Pia  this tab', 'waits on you   4 min'),
  '    “make the checkout quicker”',
  '    asks: which card comes first?',
  '',
  spread('  ● Ada ♛', 'working   2 min'),
  '    a page on how a refund goes, for you to read',
  '',
  spread('  ● Wen', 'working   9 min'),
  '    teaching the importer to read price lists',
  '    #63 is not merged yet',
  '',
  '  Omar, Luke and Marta are done: see "You can close these"',
  '',
  '  Latest from the team',
  '    11:22  Ada: #29 is merged, the shop is at 2.4.0',
  '    11:09  Wen: #28 is merged: the new basket',
  '',
  spread('On their own', '1 session'),
  '',
  spread('  ○ Blog: Mika', 'idle     3 h'),
  '    fixing the poster that does not load',
  '    keep it: 2 changed files are not on main',
  '',
  spread('✓ You can close these', 'no open work found'),
  '',
  spread('  Luke   made the basket keep its items, #30', 'idle  9 h'),
  spread('  Marta  tried the three changes by hand', 'idle  9 h'),
  spread('  Omar   moved the receipts to the new printer, #31', 'idle  9 h'),
]

test('a team, a session on its own and those to close read row by row', () => {
  assert.deepEqual(draw(), WHOLE)
})

test('no title, name, line of the chatter or line of a session shows the brackets of the mark', () => {
  const drawn = '⟦x⟧'
  const lines = [line('pia', `Pia ${drawn}`, 'work', 2, on(`on ${drawn}`))]
  const goals = [team(`title ${drawn}`, ['pia'], `Pia ${drawn}`, [{ at: at(11, 22), by: `Pia ${drawn}`, text: `said ${drawn}` }], lines)]
  const shown = draw({ lines, goals }).join('\n')
  assert.doesNotMatch(shown, /[⟦⟧]/)
  for (const what of ['Title [x]', 'Pia [x]', 'said [x]', 'on [x]']) assert.ok(shown.includes(what), what)
})

test('the colours tell the states apart', () => {
  const spans = sessionsRows({ lines: LINES, goals: [TEAM], me: 'pia' }, COLS, NOW).flat()
  const colour = (t) => spans.find((s) => s.t.includes(t))?.c
  assert.deepEqual(
    ['1 waits', '2 working', 'you can close', 'Fitting', 'asks:', 'make the checkout', 'not merged', 'keep it', 'no open work'].map(colour),
    ['needsYou', 'ok', 'insight', 'Fable', 'needsYou', 'mid', 'caution', 'caution', 'dim'],
  )
})

test('with no team there is no "on their own" heading, and the entries follow the counts', () => {
  const rows = draw({ goals: [] })
  assert.deepEqual(rows.slice(2, 4), ['', spread('  ⚑ Shop: Pia  this tab', 'waits on you   4 min')])
  assert.doesNotMatch(rows.join('\n'), /On their own|Team/)
})

test('a session on two teams stands under the first and is named under the second', () => {
  const rows = draw({ goals: [TEAM, team('faster imports', ['ada', 'mika'])] })
  const second = rows.slice(rows.findIndex((r) => r.startsWith('Team  Faster')))
  assert.equal(second.includes('  Shop: Ada is also on it, listed above'), true)
  assert.equal(rows.filter((r) => r.startsWith('  ● ') && r.includes('Ada')).length, 1)
  assert.equal(second.some((r) => r.startsWith('  ○ Blog: Mika')), true)
})

test('with nothing to close there is no such group, and with everything closable the team still names them', () => {
  assert.doesNotMatch(draw({ lines: LINES.map((l) => ({ ...l, close: false })) }).join('\n'), /close/)
  const gone = LINES.slice(3, 6)
  const rows = draw({ lines: gone, goals: [team('tills', ['omar', 'luke', 'marta'])], me: 'luke' })
  assert.deepEqual(rows.slice(0, 5), [
    spread('◆ Sessions', '3 open'), '3 you can close', '', spread('Team  Tills', '3 members'), '',
  ])
  assert.equal(rows[5], '  Omar, Luke and Marta are done: see "You can close these"')
})

test('a session not known to be closable stands among the idle, with what it holds only where it holds something', () => {
  for (const [more, held] of [
    [{}, null],
    [{ asked: true, pr: 8, wakes: true }, '    keep it: its question to you is unanswered'],
    [{ pr: 8, wakes: true }, '    keep it: #8 is not merged yet'],
    [{ files: { list: ['a', 'b'], more: 0 }, wakes: true }, '    keep it: 2 changed files are not on main'],
    [{ wakes: true, shells: 1 }, '    keep it: it wakes by itself later'],
    [{ pr: 8, shells: 1 }, '    keep it: #8 is not merged yet'],
    [{ files: { list: ['a'], more: 0 } }, '    keep it: 1 changed file is not on main'],
    [{ shells: 1 }, '    keep it: a command is still running'],
    [{ own: { files: ['a'], at: NOW } }, '    keep it: it is about to change 1 file'],
    [{ keep: 'Ada waits for it' }, '    keep it: Ada waits for it'],
    [{ run: { stage: 'Build' } }, '    keep it: its run is not finished'],
  ]) {
    const rows = draw({ lines: [line('a', 'Ada', 'idle', 30, { close: null, ...more })], goals: [] })
    assert.equal(rows.includes(spread('  ○ Ada', 'idle  30 min')), true)
    assert.equal(rows.find((r) => r.includes('keep it')) ?? null, held)
  }
})

test('an idle session is told to be kept only once it has been idle for half an hour', () => {
  const rows = draw({ lines: [line('a', 'Ada', 'idle', 29, { shells: 1 })], goals: [] })
  assert.equal(rows.includes('    a command is still running'), true)
  assert.equal(rows.some((r) => r.includes('keep it')), false)
})

test('a run\'s title comes before the recap and the person\'s words, and after what the session wrote', () => {
  const run = { stage: 'Build', title: 'The new till' }
  const more = { run, words: 'Read the notes', recap: { text: 'Fixing the drawer.', at: NOW } }
  const rows = draw({ lines: [line('a', 'Ada', 'work', 1, more)], goals: [] })
  assert.equal(rows.includes('    The new till'), true)
  assert.doesNotMatch(rows.join('\n'), /Read the notes|drawer/)
  assert.equal(draw({ lines: [line('a', 'Ada', 'work', 1, { ...more, ...on('the receipts') })], goals: [] }).includes('    The new till'), false)
})

test('an entry says what it wrote, else the words, else that it has not said, and then what stands in its way', () => {
  const rows = draw({ lines: [line('a', 'Ada', 'work', 3000, { landing: true, run: { stage: 'Build', progress: '4 of 9' }, own: { waits: 'the key to the test server', at: NOW } })], goals: [] })
  assert.deepEqual(rows.slice(3, 8), [
    spread('  ● Ada', 'working     2 d'), '    has not said what it is on', '    about to land',
    '    waits for the key to the test server', '    LCW · Build, 4 of 9',
  ])
})

const second = (state, more) => draw({ lines: [line('a', 'Ada', state, 5, more)], goals: [] })[4]

test('what a session wrote it is on is aged once over an hour old, by when that was written', () => {
  const wrote = (own) => second('work', { own: { on: 'the importer', ...own } })
  assert.equal(wrote({ at: ago(60) }), '    the importer')
  assert.equal(wrote({ at: ago(200) }), '    the importer  3 h ago')
  assert.equal(wrote({ at: NOW, onAt: ago(200) }), '    the importer  3 h ago')
  const rows = draw({ lines: [line('a', 'Ada', 'work', 5, { own: { on: 'x'.repeat(200), at: ago(200) } })], goals: [] })
  assert.equal(rows[5].endsWith('…  3 h ago') && len(rows[5]) <= COLS, true, rows.join('\n'))
})

test('with nothing written, one that works or waits shows the words and a stopped one never does', () => {
  const more = { words: 'make it fast' }
  assert.equal(second('work', more), '    “make it fast”')
  assert.equal(second('waits', more), '    “make it fast”')
  assert.equal(second('idle', more), '    has not said what it is on')
})

test('one to close that wrote nothing says so, without its words', () => {
  const rows = draw({ lines: [line('a', 'Ada', 'idle', 540, { close: true, words: 'make it fast' })], goals: [] })
  assert.equal(rows.at(-1), spread('  Ada  has not said what it was on', 'idle  9 h'))
})

test('a permission says what it wants to use, and a question it wrote down stands as what it asks', () => {
  const rows = draw({ lines: [
    line('a', 'Ada', 'waits', 1, { asks: { kind: 'permission', tool: 'Bash', text: 'npm publish' } }),
    line('d', 'Di', 'waits', 1, { own: { waits: 'the lock', at: NOW }, asks: { kind: 'question', text: 'which door?' } }),
    line('c', 'Cy', 'waits', 1),
  ], goals: [] })
  for (const r of ['    wants to use Bash: npm publish', '    asks: which door?', '    waits for your answer']) assert.equal(rows.includes(r), true, r)
  assert.equal(rows.some((r) => r.includes('the lock')), false)
})

test('what a session waits for is never read as its waiting on you', () => {
  const rows = draw({ lines: [line('a', 'Ada', 'work', 1, { own: { waits: 'the key', forPerson: true, at: NOW } })], goals: [] })
  assert.equal(rows.includes('    waits for the key'), true)
  assert.doesNotMatch(rows.join('\n'), /waits for you|wait on you|waits on you|⚑/)
})

test('the speaker has a crown in the one-row form, the names alone and among those to close', () => {
  const lines = [line('a', 'Ada', 'work', 2), line('b', 'Bo', 'waits', 1), done('c', 'Cy', 'the receipts'), done('d', 'Dee', 'the labels')]
  const goals = [team('tills', ['a'], 'Ada', [], lines), team('labels', ['b'], 'Bo', [], lines), team('receipts', ['c', 'd'], 'Cy', [], lines)]
  const at = (max, cols = COLS) => draw({ lines, goals, me: 'a', cols, max }).join('\n')
  const whole = at(Infinity)
  assert.match(whole, /⚑ Bo ♛ /)
  assert.match(whole, /  Cy ♛  +the receipts/)
  // the words after the names still start in one column
  const column = (name, word) => whole.split('\n').find((r) => r.startsWith(`  ${name}`) && r.includes(word)).indexOf(word)
  assert.equal(column('Cy', 'the receipts'), column('Dee', 'the labels'))
  const oneRow = at(14)
  assert.match(oneRow, /● Ada ♛  this tab/)
  assert.match(oneRow, /⚑ Bo ♛ /)
  assert.match(oneRow, /  Cy ♛ /)
  const names = at(9)
  assert.match(names, /^Team Tills: Ada ♛$/m)
  assert.match(names, /⚑ Bo ♛ /)
  assert.match(names, /You can close these: Cy ♛, Dee$/m)
  assert.doesNotMatch(names, /Dee ♛/)
})

test('a session on two teams has the crown only if it speaks for the one it is listed under', () => {
  const second = team('faster imports', ['ada', 'mika'], 'Shop: Ada')
  assert.equal(draw({ goals: [{ ...TEAM, speaker: 'Shop: Wen' }, second] }).some((r) => r.startsWith('  ● Ada ♛')), false)
  assert.equal(draw({ goals: [TEAM, { ...second, speaker: null }] }).some((r) => r.startsWith('  ● Ada ♛')), true)
})

test('in a row too tight for both, the name stays and the crown goes', () => {
  const name = 'Ada who keeps the till'
  const lines = [line('a', name, 'work', 1)]
  const row = (cols) => draw({ lines, goals: [team('tills', ['a'], name, [], lines)], me: 'b', cols }).find((r) => r.startsWith('  ●'))
  const least = [...Array(40).keys()].map((i) => i + 30).find((cols) => row(cols).includes(name))
  // one column short of the crown's two, nothing stands in for it
  for (const cols of [least, least + 1]) assert.doesNotMatch(row(cols), /[♛…]/)
  assert.equal(row(least + 2).includes(`${name} ♛`), true)
})

test('a session with agents at work says how many, and a narrow pane drops that before "this tab"', () => {
  const first = (name, cols, me = 'a', agents = 2) => draw({ lines: [line('a', name, 'work', 12, { agents })], goals: [], me, cols })[3]
  assert.equal(first('Shop: Ada', 62), spread('  ● Shop: Ada  this tab', '2 agents   working  12 min'))
  assert.equal(first('Shop: Ada', 62, 'b', 1), spread('  ● Shop: Ada', '1 agent   working  12 min'))
  assert.equal(first('Ada Long', 40), spread('  ● Ada Long  this tab', 'working  12 min', 40))
  assert.equal(first('Ada', 40, 'b'), spread('  ● Ada', '2 agents   working  12 min', 40))
  assert.equal(first('Shop: Ada the second', 40, 'b'), spread('  ● Shop: Ada the seco…', 'working  12 min', 40))
})

test('alone it says no other session is open', () => {
  assert.equal(draw({ lines: [line('a', 'Ada', 'work', 1)], goals: [], me: 'a' }).at(-1), 'No other session is open')
})

test('a team drops only a prefix all its members share', () => {
  const lines = [line('a', 'Shop: Ada', 'work', 1), line('b', 'Blog: Bo', 'work', 1)]
  const rows = draw({ lines, goals: [team('login', ['a', 'b'], 'Shop: Ada', [], lines)] })
  assert.equal(rows.includes('♛ Shop: Ada speaks to you'), true)
  assert.equal(rows.some((r) => r.startsWith('  ● Blog: Bo ')), true)
})

test('at 40 columns a long name and title are cut and every name, question and state stays', () => {
  const lines = LINES.map((l) => (l.id === 'pia' ? { ...l, name: 'Shop: Pia who looks after the whole of the tills' } : l))
  const rows = draw({ lines, goals: [{ ...TEAM, title: 'a title that goes on and on well past the edge of any pane at all' }], cols: 40 })
  assert.equal(rows.every((r) => len(r) <= 40), true, rows.join('\n'))
  assert.match(rows.join('\n'), /Team  A title .*… +6 members/)
  assert.match(rows.join('\n'), /⚑ Pia wh.*… +waits on you +4 min/)
  assert.match(rows.join('\n'), /asks: which card comes/)
})

const section = (rows, from, to) => {
  const a = rows.findIndex((r) => r.startsWith(from)), b = to ? rows.findIndex((r) => r.startsWith(to)) : -1
  return rows.slice(a, b < 0 ? rows.length : b).join('\n')
}

test('at every height nothing overflows and the question, the team and those to close are never lost', () => {
  for (let max = 3; max <= WHOLE.length; max++) {
    const rows = draw({ max })
    const where = `at ${max}:\n${rows.join('\n')}`
    assert.equal(rows.length <= max && rows.every((r) => len(r) <= COLS), true, where)
    const all = rows.join('\n')
    assert.match(all, /Pia.*which card comes first\?|Pia[^]*asks: which card comes first\?/, where)
    assert.match(all, /Team +Fitting/, where)
    for (const name of ['Pia', 'Ada', 'Wen', 'Luke', 'Marta', 'Omar']) assert.match(section(rows, 'Team', 'On their own'), new RegExp(`\\b${name}\\b`), where)
    for (const name of ['Luke', 'Marta', 'Omar']) assert.match(all, new RegExp(`✓${name}|You can close these[^]*\\b${name}\\b`), where)
  }
})

test('a shorter pane gives up the chatter, then gaps, then the last rows of idle and then of working entries', () => {
  const gone = (max) => { const rows = draw({ max }); return WHOLE.filter((r) => r && !rows.includes(r)) }
  const latest = ['  Latest from the team', '    11:22  Ada: #29 is merged, the shop is at 2.4.0', '    11:09  Wen: #28 is merged: the new basket']
  const keep = '    keep it: 2 changed files are not on main', poster = '    fixing the poster that does not load'
  assert.deepEqual(gone(33), ['    11:09  Wen: #28 is merged: the new basket'])
  assert.deepEqual(gone(32), latest)
  assert.equal(draw({ max: 32 }).at(-1), 'More in a taller window')
  // the blank rows between the groups outlast those within them
  assert.equal(draw({ max: 24 }).filter((r) => !r).length, 3)
  assert.deepEqual(gone(21), latest)
  assert.deepEqual(gone(20), [...latest, keep])
  assert.deepEqual(gone(19), [...latest, poster, keep])
  assert.deepEqual(gone(18), ['    #63 is not merged yet', ...latest, poster, keep])
})

test("the path of a team's whole chatter stands whole under its latest lines, over as many rows as it needs", () => {
  const file = '~/.lcw/goals/fitting-the-shop-to-the-new-tills.chatter.txt'
  const goals = [{ ...TEAM, chatterFile: file }]
  const under = (cols) => {
    const rows = draw({ goals, cols }), from = rows.indexOf('    All of it:') + 1
    assert.ok(from > rows.findIndex((r) => r.includes('#28 is merged')), `at ${cols}`)
    return rows.slice(from, rows.indexOf('', from)).map((r) => r.slice(4))
  }
  assert.deepEqual(under(70), [file])
  assert.deepEqual(under(50), ['~/.lcw/goals/', 'fitting-the-shop-to-the-new-tills.chatter.txt'])
  assert.deepEqual(under(34), ['~/.lcw/goals/', 'fitting-the-shop-to-the-new-ti', 'lls.chatter.txt'])
  for (let cols = 20; cols < 70; cols++) assert.equal(under(cols).join(''), file, `at ${cols}`)
  // a low pane gives up the path before the chatter it stands under
  const low = draw({ goals, max: 34 })
  assert.equal(low.some((r) => /All of it|chatter\.txt/.test(r)), false)
  assert.ok(low.some((r) => r.includes('#28 is merged')))
})

test('at 24 rows each of six on one team is named under the right heading', () => {
  const rows = draw({ cols: 80, max: 24 })
  for (const name of ['Pia', 'Ada', 'Wen']) assert.match(section(rows, 'Team', 'On their own'), new RegExp(`[⚑●] ${name}\\b`))
  for (const name of ['Luke', 'Marta', 'Omar']) assert.match(section(rows, '✓'), new RegExp(`\\b${name}\\b`))
  assert.match(section(rows, 'On their own', '✓'), /Blog: Mika/)
})

test('no row passes the width, with wide characters and long text everywhere', () => {
  const long = '漢字の長い文章です '.repeat(12)
  const lines = ['waits', 'work', 'idle'].map((state) => line(state, long, state, 1, {
    words: long, asks: { kind: 'question', text: long }, own: { on: long, waits: long, at: NOW }, landing: true,
    run: { stage: 'Brainstorm', progress: '10 of 12' }, pr: 12,
  })).concat(line('gone', long, 'idle', 1, { close: true, words: long }))
  const goals = [team(long, ['waits', 'gone'], long, [{ at: NOW, text: long }], lines), team(long, ['waits', 'work'], null, [], lines)]
  for (const cols of [20, 40, 62, 120]) {
    for (const max of [Infinity, 12, 6, 3]) {
      const rows = draw({ lines, goals, cols, max })
      assert.equal(rows.every((r) => len(r) <= cols), true, `at ${cols} by ${max}:\n${rows.join('\n')}`)
    }
  }
})

const long = 'finish the importer for the price lists and then check every row it reads against the old one'
const longer = `${long} before anything else is touched or shipped to the shop floor at all`

test('what a session is on, asks and waits for takes a second row, broken between words, and two at most', () => {
  for (const cols of [62, 40]) {
    const rows = draw({ lines: [line('a', 'Ada', 'waits', 5, { asks: { kind: 'question', text: long }, ...on(longer) })], goals: [], cols })
    const under = rows.slice(4, 8)
    assert.equal(under.every((r) => r.startsWith('    ') && r[4] !== ' ' && len(r) <= cols), true, rows.join('\n'))
    assert.equal(`${under[0].trim()} ${under[1].trim()}`.endsWith('…'), true)
    assert.equal(longer.startsWith(`${under[0].trim()} `), true, 'broken between words')
    assert.equal(under[2].startsWith('    asks: finish'), true)
  }
  const waiting = draw({ lines: [line('a', 'Ada', 'work', 5, { own: { waits: long, at: NOW } })], goals: [] })
  assert.deepEqual(waiting.slice(5, 7).map((r) => r.startsWith('    ')), [true, true])
  assert.equal(`${waiting[5].trim()} ${waiting[6].trim()}`, `waits for ${long}`)
})

test('the second row under one to close starts under the first', () => {
  for (const cols of [62, 40]) {
    const rows = draw({ lines: [line('a', 'Ada', 'idle', 540, { close: true, ...on(long) })], goals: [], cols })
    const [first, next] = rows.slice(-2)
    assert.equal(first.startsWith('  Ada  finish') && first.endsWith('idle  9 h'), true, rows.join('\n'))
    assert.equal(next.slice(0, 7) === '       ' && next[7] !== ' ' && len(next) <= cols, true, rows.join('\n'))
  }
})

test('a chatter line that begins with its writer\'s name does not say it twice', () => {
  for (const text of ['Ada: the basket is live', 'Shop: Ada here: the basket is live', 'ada, the basket is live']) {
    const rows = draw({ goals: [{ ...TEAM, chatter: [{ at: at(11, 22), by: 'Shop: Ada', text }] }] })
    assert.ok(rows.includes('    11:22  Ada: the basket is live'), rows.join('\n'))
  }
})

test('a long chatter line takes two rows and no more, under its own start', () => {
  const said = `${'the importer is on the test server and '.repeat(5)}the-end`
  const rows = draw({ goals: [{ ...TEAM, chatter: [{ at: at(11, 22), by: 'Shop: Ada', text: said }] }] })
  const from = rows.findIndex((r) => r.startsWith('    11:22  Ada: the importer'))
  assert.match(rows[from + 1], /^ {11}\S.*…$/)
  assert.equal(rows[from + 2], '')
})

test('a short pane gives up second rows right after the chatter, and marks what it cut', () => {
  const lines = LINES.map((l) => (l.own ? { ...l, ...on(long) } : l))
  for (const cols of [62, 40]) {
    const whole = draw({ lines, goals: [TEAM], cols })
    const bare = draw({ lines, goals: [{ ...TEAM, chatter: [] }], cols })
    const rows = draw({ lines, goals: [TEAM], cols, max: bare.length - 1 })
    assert.equal(rows.filter(Boolean).length > 0 && whole.includes('') && rows.filter((r) => !r).length, whole.filter((r) => !r).length - 1, rows.join('\n'))
    assert.match(rows.join('\n'), /finish the importer.*…/)
    assert.match(rows.join('\n'), /#63 is not merged yet/)
    for (let max = 3; max <= whole.length; max++) {
      const some = draw({ lines, goals: [TEAM], cols, max })
      assert.equal(some.length <= max && some.every((r) => len(r) <= cols), true, `at ${cols} by ${max}:\n${some.join('\n')}`)
      assert.match(some.join('\n'), /which card/, `at ${cols} by ${max}`)
    }
  }
})

test('with nothing written the recap stands, aged once old, before any words', () => {
  const recap = { text: 'Goal: make the importer faster.', at: ago(200) }
  assert.equal(second('work', { recap, words: 'make it fast' }), '    Goal: make the importer faster.  3 h ago')
  assert.equal(second('idle', { recap }), '    Goal: make the importer faster.  3 h ago')
  assert.equal(second('idle', { recap, ...on('the importer') }), '    the importer')
  const rows = draw({ lines: [line('a', 'Ada', 'idle', 540, { close: true, recap })], goals: [] })
  assert.equal(rows.at(-1), spread('  Ada  Goal: make the importer faster.', 'idle  9 h'))
})

test('a settled session kept from closing only because that could not be told says so', () => {
  const said = (minutes, more) => draw({ lines: [line('a', 'Ada', 'idle', minutes, { close: null, ...more })], goals: [] }).includes('    cannot tell whether it holds work')
  assert.equal(said(30, { unsure: true }), true)
  assert.equal(said(29, { unsure: true }), false, 'not settled')
  assert.equal(said(30, {}), false, 'a quick look alone')
  assert.equal(said(30, { unsure: true, pr: 8 }), false, 'it has a reason')
})

test('a session with no name shows its project, and the idle on their own come shortest first', () => {
  const lines = [
    line('0a1b2c3d-99', '0a1b2c3d', 'idle', 90, { project: 'Home' }),
    line('b', 'Bo', 'idle', 10), line('c', 'Cy', 'work', 1),
  ]
  const rows = draw({ lines, goals: [], me: 'b' })
  assert.deepEqual(rows.filter((r) => /^  [●○] /.test(r)).map((r) => r.slice(4).split('  ')[0]), ['Cy', 'Bo', 'Home, no name'])
})

test('a team\'s title is drawn with a capital', () => {
  assert.equal(draw({ goals: [{ ...TEAM, title: 'the new tills' }] }).some((r) => r.startsWith('Team  The new tills')), true)
})

test('escape codes and control characters in a session\'s text never reach the screen', () => {
  const dirty = 'a\x1b[31mred\x1b[0m\x1b]0;title\x07 one\nrow\x07\u202e end\x1b'
  const lines = [line('a', dirty, 'work', 1, { words: dirty })]
  const rows = draw({ lines, goals: [team(dirty, ['a'], dirty, [{ at: NOW, text: dirty }], lines)] })
  assert.equal(rows.includes('    “ared one row end”'), true)
  assert.equal(/[\x00-\x1f\x7f-\x9f\u202e]/.test(rows.join('')), false)
})

const ASKED = 'which card comes first at the till, the saved one or the new-one'
const asking = (name) => LINES.map((l) => (l.id === 'pia' ? { ...l, name, asks: { kind: 'question', text: ASKED } } : l))

test('a short pane cuts a question only after the detail of the working and the idle', () => {
  const lines = asking('Shop: Pia')
  const whole = draw({ lines, cols: 44 }).length
  for (let max = whole; max > 6; max--) {
    const all = draw({ lines, cols: 44, max }).join('\n')
    if (/teaching the|fixing the poster/.test(all)) assert.match(all, /new-one/, `at ${max}:\n${all}`)
  }
})

test('a long name leaves some of the question to be seen where each session has one row', () => {
  const lines = asking('Shop: Pia who looks after the whole of the tills')
  for (const max of [9, 4]) {
    const rows = draw({ lines, cols: 44, max })
    assert.match(rows.join('\n'), /⚑ .*asks: which/, `at ${max}:\n${rows.join('\n')}`)
  }
})
