// Draws what LCW shows in the terminal for made-up data, and writes it to captures.js beside this file.
// Run from the repository's root: node docs/pictures/source/capture.mjs
// With a folder as argument, each capture is also written there as <name>.txt.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bannerFor, bannerRows, fittingRows } from '../../../lib/banner.mjs'
import { buildView, renderCard } from '../../../lib/card.mjs'
import { len } from '../../../lib/format.mjs'
import { toPlain } from '../../../lib/paint.mjs'
import { sessionsRows } from '../../../lib/sessions.mjs'
import { renderStatusRows } from '../../../lib/status.mjs'
import { whipRows } from '../../../lib/whip.mjs'

const COLS = 92
const LIST_COLS = 62
// With a window's padding of 17, as wide as the column its picture gives it.
const WHIP_COLS = 83

// A fixed local time, so that the clock times drawn are the same in every time zone.
const NOW = new Date(2026, 10, 18, 14, 12).getTime()
const ago = (minutes) => NOW - minutes * 60_000

const agent = (id, type, description, model, effort, tokens, minutes, more = {}) =>
  ({ id, type: `lcw:${type}`, description, model, effort, tokens, startTime: ago(minutes), status: 'running', quietMs: 0, ...more })
const some = (n, status) => Array.from({ length: n }, (_, i) => ({ id: `T${i}`, status }))
const tasks = (done, running, todo) => [...some(done, 'done'), ...some(running, 'running'), ...some(todo, 'todo')]

const usage = { sevenDay: { percentUsed: 41, resetsAt: new Date(2026, 10, 22, 9, 0).toISOString() } }
const card = (state, agents = []) => renderCard(buildView({ state, agents, usage, now: NOW }), { width: COLS, frame: true })

const build = {
  id: 'delivery-time', name: 'delivery-time', shape: 'build', stage: 'Build', status: 'running', markPercent: 75, weekAtStart: 33,
  createdAt: ago(102), stageSince: ago(38), health: 'on track · last commit 2m ago', tasks: tasks(9, 3, 2),
}
const builders = [
  agent('a1', 'worker', 'Store the chosen delivery time', 'Sonnet 5.6', 'medium', 96_000, 9, { spark: [6, 9, 14, 11, 12, 8, 13, 10] }),
  agent('a2', 'ui-worker', 'Draw the delivery time picker', 'Sonnet 5.6', 'medium', 141_000, 14, { spark: [12, 8, 15, 9, 13, 14, 7, 11] }),
  agent('a3', 'probe', 'How full may a time slot get?', 'Haiku 5.5', 'medium', 18_000, 2, { spark: [4, 9, 12] }),
]

const shipped = {
  ...build, stage: 'Ship', status: 'finished', finishedAt: NOW, createdAt: ago(194), stageSince: ago(4), tasks: tasks(14, 0, 0),
  requirements: Array.from({ length: 8 }, (_, i) => ({ id: `R${i + 1}`, status: 'pass' })),
  pr: { number: 12, url: 'https://github.com/you/bakery/pull/12' }, closing: { decisionsToCheck: 1, parked: 0 },
  totals: { agents: 19, tokens: 3_400_000, sharePercent: 12 },
}

const sweep = {
  id: 'checkout-bugs', name: 'checkout-bugs', shape: 'sweep', stage: 'Build', status: 'running', markPercent: 75, weekAtStart: 29,
  createdAt: ago(171), health: 'wave 1 in review, wave 2 building, wave 3 is a light one',
  sweep: {
    prs: 'stacked', charter: 10, open: 0, round: 1, fixed: 0, parked: 2, dropped: 0,
    hunt: { areas: 0, hunted: 0, running: 0, findings: 0, fix: 0, park: 0, drop: 0 },
    waves: [
      { n: 1, status: 'running', stage: 'Review', stageSince: ago(19), round: 1, requirements: [...some(7, 'pass'), ...some(2, 'todo')] },
      { n: 2, status: 'running', stage: 'Build', stageSince: ago(24), tasks: tasks(3, 2, 2) },
      { n: 3, status: 'running', stage: 'Build', stageSince: ago(6), tasks: tasks(0, 1, 0) },
      { n: 4, status: 'queued', fixes: 8 },
    ],
  },
}
const sweepers = [
  agent('s1', 'code-reviewer', 'Review wave 1: cart totals', 'Sonnet 5.6', 'high', 88_000, 7, { wave: 1, spark: [9, 12, 8, 14, 10, 11] }),
  agent('s2', 'worker', 'Fix: an empty cart can be paid', 'Sonnet 5.6', 'medium', 71_000, 8, { wave: 2, spark: [7, 13, 11, 9, 14, 12] }),
  agent('s3', 'worker', 'Fix: a full slot is still offered', 'Sonnet 5.6', 'medium', 54_000, 5, { wave: 2, spark: [5, 10, 8, 12] }),
  agent('s4', 'worker', 'Fix: typos on the checkout page', 'Sonnet 5.6', 'low', 12_000, 3, { wave: 3, spark: [3, 9] }),
]

const approval = bannerFor({
  now: NOW,
  run: { id: 'delivery-time', title: 'delivery-time', stage: 'Brainstorm', status: 'with-you', shape: 'build', asks: [],
    approval: { go: ['Go'], meaning: 'writes the spec, builds it and opens a draft pull request', at: ago(1) } },
})
const question = bannerFor({
  now: NOW,
  session: {
    id: 'ines', name: 'Bakery: Ines',
    asks: [{
      n: 1, at: ago(1), text: 'Which delivery times do we show first?', recommend: 'a',
      options: [
        { key: 'a', label: 'Soonest first', meaning: 'the next open slots, today before tomorrow' },
        { key: 'b', label: 'Most picked first', meaning: 'the times customers choose most often' },
      ],
    }],
  },
})
const boxRoom = bannerRows(question, COLS).length

const status = (more, width = COLS) => renderStatusRows({
  model: 'Fable 5.2', effort: 'high', contextPercent: 38, contextWindow: '1M', repo: 'bakery', branch: 'lcw/delivery-time',
  weekUsedPercent: 41, weekElapsedPercent: 46, markPercent: 75, diff: { added: 214, removed: 37 }, ...more,
}, { width, now: NOW })
// A member's rows count no changed lines: beside the creature's seven columns LCW has no room for both them and the team's name.
const member = (more) => status({ diff: null, ...more }, COLS - 7)
const team = 'Delivery times'

const line = (id, name, state, minutes, more = {}) =>
  ({ id, name, state, since: ago(minutes), words: null, asks: null, own: null, files: null, agents: 0, shells: 0, run: null, pr: null, close: state === 'idle' ? false : null, ...more })
const on = (text) => ({ own: { on: text, at: ago(5) } })
const lines = [
  line('ines', 'Bakery: Ines', 'waits', 1, {
    ...on('letting customers pick a delivery time'), asks: { kind: 'question', text: 'Which delivery times do we show first?' },
    run: { stage: 'Build', progress: '9 of 14' },
  }),
  line('maeve', 'Courier: Maeve', 'work', 6, on('showing the chosen time on the driver’s list')),
  line('otto', 'Bakery: Otto', 'idle', 95, { ...on('trying a faster queue for orders'), files: { list: ['queue.js', 'cart.js'], more: 0 } }),
]
const goals = [{
  title: team, speaker: 'Bakery: Ines', chatterFile: '~/.lcw/goals/delivery-times_2026-11-18_11-30-00/chatter.txt',
  members: [{ id: 'ines', name: 'Bakery: Ines' }, { id: 'maeve', name: 'Courier: Maeve' }],
  chatter: [
    { at: ago(4), by: 'Courier: Maeve', text: 'The driver’s list reads the new delivery time field.' },
    { at: ago(11), by: 'Bakery: Ines', text: 'An order now keeps its time in slot.start and slot.end.' },
  ],
}]

const watched = {
  at: ago(2),
  sessions: [
    { id: 'ines', name: 'Bakery: Ines', stage: 'Build', tone: 'ok', says: '3 agents at work' },
    { id: 'maeve', name: 'Courier: Maeve', stage: 'Review', tone: 'watch', says: 'review round 4' },
    { id: 'otto', name: 'Bakery: Otto', stage: 'no run', tone: 'ok', says: 'nothing running' },
  ],
}
// The night its picture draws, as it stands at 07:30: one session told at 23:25, one at 02:40 and two at 04:10, whose
// result the picture does not show. It woke for each of the three, and every 45 minutes since 23:10.
const whip = {
  nudges: [{ at: ago(485), outcome: 'worked' }, { at: ago(290), outcome: 'worked' }, { at: ago(200) }, { at: ago(200) }],
  wakes: [...[485, 290, 200].map((minutes) => ({ at: ago(minutes), useful: true })), ...Array.from({ length: 11 }, (_, i) => ({ at: ago(455 - i * 45) }))],
}

const captures = {
  'card-build': card(build, builders),
  'card-ship': card(shipped),
  'card-sweep': card(sweep, sweepers),
  'box-approval': bannerRows(approval, COLS),
  'box-full': fittingRows(question, COLS, boxRoom),
  'box-short': fittingRows(question, COLS, boxRoom - 1),
  'box-three-rows': fittingRows(question, COLS, 3),
  'status-rows': status(),
  'status-rows-team': member({ repo: 'courier', branch: 'driver-times', contextPercent: 24, team: { name: team } }),
  'status-rows-speaker': member({ team: { name: team, speaks: true } }),
  'sessions-pane': sessionsRows({ lines, goals, me: 'ines' }, LIST_COLS, NOW),
  'whip-card': whipRows(watched, whip, WHIP_COLS, NOW),
}

const KEPT = ['t', 'c', 'bg', 'b', 'r']
const quote = (value) => (typeof value === 'string' ? `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : String(value))
const span = (s) => `{ ${KEPT.filter((k) => s[k] !== undefined).map((k) => `${k}: ${quote(s[k])}`).join(', ')} }`

let out = '// Made by capture.mjs, not by hand. From the repository\'s root: node docs/pictures/source/capture.mjs\nconst CAPTURES = {\n'
for (const [name, rows] of Object.entries(captures)) {
  const limit = { 'sessions-pane': LIST_COLS, 'whip-card': WHIP_COLS }[name] ?? COLS
  const width = Math.max(...rows.map((row) => len(row.map((s) => s.t).join(''))))
  if (!rows.length || width > limit) throw new Error(`${name}: ${rows.length} rows, ${width} columns, at most ${limit}`)
  out += `  ${quote(name)}: [\n${rows.map((row) => `    [${row.map(span).join(', ')}],\n`).join('')}  ],\n`
  console.log(`${name}: ${width} columns, ${rows.length} rows`)
}
writeFileSync(fileURLToPath(new URL('./captures.js', import.meta.url)), out + '}\n')

const folder = process.argv[2]
if (folder) {
  mkdirSync(folder, { recursive: true })
  for (const [name, rows] of Object.entries(captures)) writeFileSync(join(folder, `${name}.txt`), toPlain(rows) + '\n')
}
