import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerKey, bannerFor, bannerRows, fittingRows, openWaves } from '../../lib/banner.mjs'
import { len } from '../../lib/format.mjs'
import { toAnsi } from '../../lib/paint.mjs'
import * as S from './banner-samples.mjs'
import { runFact } from '../../hooks/boxes.mjs'

test('proxy setup asks rather than assuming billing, before dollar setup and without exposing the endpoint', () => {
  const facts = { billing: 'payg', proxyQuota: { host: 'proxy.example', key: 'connection', canSetup: true } }
  const b = bannerFor(facts)
  assert.equal(b?.kind, 'proxyquota')
  assert.equal(b.title, 'Using a subscription-backed proxy?')
  assert.equal(b.lines[0], 'Set up a quota check to track percentages instead of estimated dollars.')
  assert.deepEqual(b.options, [['setup', 'Set up quota check'], ['keep', 'Keep dollar tracking'], ['dismiss', 'Dismiss']])
  const rows = bannerRows(b, 92)
  assert.ok(rows.flat().some((s) => s.c === 'Fable'))
  assert.doesNotMatch(rows.flat().map((s) => s.t).join(''), /proxy\.example|private|team/)
  assert.equal(bannerFor({ ...facts, proxyQuota: null })?.kind, 'cap')
  assert.equal(bannerFor({ ...facts, usage: { atMark: true, capUsd: 100, markUsd: 75, spentUsd: 80 } })?.kind, 'mark')
})

const kindOf = (facts) => bannerFor(facts)?.kind ?? null

test('the agent limits box shows while the session runs with too few agents and the settings do not already raise them', () => {
  const low = { billing: 'subscription', mac: true, limits: { concurrent: 20, depth: 3, env: null } }
  const b = bannerFor(low)
  assert.deepEqual([b.kind, b.key, b.title], ['limits', '20:3', 'Claude Code runs only 20 agents at once here.'])
  assert.match(b.lines[0], /^LCW works with up to 80 at once, nested 5 deep: .* Raise the limits\? It changes your Claude Code settings on this Mac, and holds for sessions opened from now on\.$/)
  assert.deepEqual(b.options, [['raise', 'Raise them'], ['later', 'Not now'], ['never', 'Do not ask again']])

  const deepOnly = bannerFor({ ...low, mac: false, limits: { concurrent: 80, depth: 3, env: null } })
  assert.deepEqual([deepOnly.title, deepOnly.options[0]], ['Agents can nest only 3 deep here.', ['raise', 'Raise it']])
  assert.match(deepOnly.lines[0], /Raise the limit\? .* on this computer,/)

  const raised = { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '80', CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH: '5' }
  assert.equal(kindOf({ ...low, limits: { ...low.limits, env: raised } }), null, 'raised in the settings already: it holds from the next session')
  assert.equal(bannerFor({ ...low, limits: { ...low.limits, env: { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '80' } } }).title, 'Agents can nest only 3 deep here.')
  assert.equal(kindOf({ ...low, limits: { concurrent: 80, depth: 5 } }), null)
  assert.equal(kindOf({ ...low, limits: null }), null)
  assert.equal(kindOf({ ...low, limits: {} }), null, 'limits that could not be read ask nothing')
  assert.equal(kindOf({ ...low, notices: { limits: 'never' } }), null)
  assert.equal(kindOf({ ...low, dismissed: new Set(['limits:20:3']) }), null)
  assert.deepEqual(chain({ ...low, notices: { statusline: 'moved' }, statusLine: { command: 'ccstatusline', mine: false } }), ['statusline', 'limits'])
})
const textOf = (b) => [b.title, ...b.bullets, ...b.lines, ...b.options.map((o) => o[1])].join('\n')
const ids = (b) => b.options.map((o) => o[0])
const cells = (row) => [...row.map((s) => s.t).join('')].length

// The boxes in the order they would show, dismissing each as it goes.
function chain(facts) {
  const dismissed = new Set(), kinds = []
  for (let b = bannerFor({ ...facts, dismissed }); b && kinds.length < 20; b = bannerFor({ ...facts, dismissed })) {
    kinds.push(b.kind)
    dismissed.add(b.kind + ':' + b.key).add(b.kind)
  }
  return kinds
}

test('the cap and the spend check come in order, and nothing else for a subscriber', () => {
  assert.equal(kindOf({}), null)
  assert.equal(kindOf({ billing: 'payg' }), 'cap')
  assert.equal(kindOf({ billing: 'payg', capSet: true }), 'spend')
  assert.equal(kindOf({ billing: 'payg', capSet: true, spendCommandSet: true }), null)
})

test("Not now lasts the session and Don't ask again the machine", () => {
  assert.equal(kindOf({ billing: 'payg', dismissed: new Set(['cap']) }), null, 'no spend check before a cap')
  assert.equal(kindOf({ billing: 'payg', capSet: true, notices: { spend: 'never' } }), null)
})

test('the most urgent box shows first, and the next one when it goes', () => {
  const run = { ...S.D1.run, asks: [{ n: 1, text: 'q', waiting: 1 }] }
  const withRun = { ...S.D1, ...S.E, capSet: false, run, billing: 'payg', update: { running: '0.1.1', updated: { to: '0.1.4' } }, cleanup: S.N.cleanup, notices: S.M.notices, statusLine: S.M.statusLine }
  assert.deepEqual(chain(withRun), ['answer', 'mark', 'spendfail', 'restart', 'cleanup', 'statusline', 'cap'])
  const noRun = { ...S.K, ...S.E, ...S.F, ...S.A1, billing: 'payg', capSet: false, cleanup: S.N.cleanup, notices: S.M.notices, statusLine: S.M.statusLine }
  assert.deepEqual(chain(noRun), ['mark', 'spendfail', 'unfinished', 'update', 'cleanup', 'statusline', 'cap'])
  const running = { ...S.L, ...S.B, update: { ...S.B.update, available: S.A1.update.available }, cleanup: S.N.cleanup }
  assert.deepEqual(chain(running), ['awake', 'whatsnew', 'cleanup'])
  assert.deepEqual(chain({ ...S.H, ...S.N }), ['guide', 'cleanup'])
})

test('a box shows only where its conditions hold', () => {
  const has = {}
  const no_ = (facts, what) => assert.equal(kindOf({ ...has, ...facts }), null, what)
  assert.equal(kindOf({ ...has, ...S.L }), 'awake')
  no_({ ...S.L, sleep: { canHold: false } }, 'where LCW cannot hold off sleep')
  no_({ ...S.L, sleep: { canHold: true, heldByOther: true } }, 'when something else holds it')
  no_({ ...S.L, run: { ...S.L.run, awake: true } }, 'when this run is already kept awake')
  no_({ ...S.L, run: { ...S.L.run, stage: 'Brainstorm' } }, 'in the Brainstorm')
  no_({ ...S.L, notices: { awake: 'never' } }, "after Don't ask again")
  no_({ ...S.L, run: { ...S.L.run, status: 'paused' } }, 'while paused')

  assert.equal(kindOf({ ...has, ...S.A1 }), 'update')
  no_({ ...S.A1, update: { ...S.A1.update, devCheckout: true } }, 'from a developer checkout')
  assert.notEqual(kindOf({ ...has, ...S.A1, update: { ...S.A1.update, running: '0.1.4' } }), 'update', 'when not newer')
  no_({ ...S.A1, update: { ...S.A1.update, running: '0.1.10' } }, '0.1.4 is older than 0.1.10')
  no_({ ...S.A1, run: S.L.run }, 'while driving a run')
  assert.equal(kindOf({ ...has, ...S.A2 }), 'restart')
  no_({ ...S.A2, update: { ...S.A2.update, running: '0.1.5' } }, 'running above what Update now installed: a manual update since')
  no_({ ...S.A2, update: { ...S.A2.update, running: '0.1.4' } }, 'restarted into it, with no bullets')
  const manual = bannerFor({ ...has, update: { running: '0.1.4', available: S.A1.update.available } })
  assert.deepEqual([manual?.kind, manual?.key, manual?.bullets], ['whatsnew', '0.1.4', S.A1.update.available.bullets], "what's new for a version installed some other way")
  no_({ update: { running: '0.1.4', available: S.A1.update.available }, notices: { 'whatsnew:0.1.4': 'never' } }, 'that what is new already seen')
  assert.equal(kindOf({ ...has, ...S.B }), 'whatsnew')
  no_({ ...S.B, update: { ...S.B.update, updated: { to: '0.1.4', bullets: [] } } }, 'no bullets, no what is new')
  no_({ ...S.B, notices: { 'whatsnew:0.1.4': 'seen' } }, 'already seen')
  assert.equal(kindOf({ ...has, ...S.H }), 'guide')
  no_({ ...S.H, notices: { guide: 'seen' } }, 'guide seen')
  no_({ ...S.H, run: { ...S.H.run, stage: 'Spec' } }, 'guide only in the Brainstorm')
  assert.equal(kindOf({ ...has, ...S.N }), 'cleanup')
  assert.equal(bannerFor({ ...has, ...S.N }).lines.at(-1), 'Clean Up removes them from this Mac only. Nothing on GitHub changes, and anything not merged stays.')
  assert.match(bannerFor({ ...has, ...S.N, mac: false }).lines.at(-1), /^Clean Up removes them from this computer only\./)
  const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => x + ' was merged')
  assert.deepEqual(bannerFor({ ...has, ...S.N, cleanup: { ...S.N.cleanup, bullets: many } }).bullets, many.slice(0, 4), 'a cleanup recorded before the limit draws four')
  no_({ ...S.N, notices: { 'cleanup:shop-1a2b3c4d': 'never' } }, 'never, in this repository')
  assert.equal(kindOf({ ...has, ...S.N, repoKey: 'other', notices: { 'cleanup:shop-1a2b3c4d': 'never' } }), 'cleanup', 'another repository still asks')
  assert.equal(kindOf({ ...has, ...S.M }), 'statusline')
  no_({ ...S.M, statusLine: { command: 'ccstatusline', mine: true } }, 'LCW already has it')
  no_({ ...S.M, notices: { statusline: 'keep' } }, 'Keep mine')
  no_({ ...S.M, notices: {} }, "a line of the person's own, with no record that LCW's rows were ever there")
  no_({ ...S.M, notices: { ...S.M.notices, auto: 'off' } }, 'automatic status rows are off')
  no_({ ...has, statusLine: null }, 'no status line at all')

  assert.equal(kindOf({ ...S.E }), 'spendfail')
  no_({ ...S.E, spendFailing: { fails: 2, since: S.E.spendFailing.since } }, 'fewer failures than the status bar needs')
  no_({ ...S.E, billing: 'subscription' }, 'a subscriber has no spend check')
  assert.notEqual(kindOf({ ...S.E, spendCommandSet: false }), 'spendfail', 'no spend command')
  assert.equal(kindOf({ ...has, ...S.F }), 'unfinished')
  no_({ ...S.F, run: S.L.run }, 'a session that drives a run')
  no_({ ...S.J, run: { ...S.J.run, asks: [] } }, 'no open question')
})

test('the answer box numbers several questions and says to type the answer when Answer now could not fill the prompt', () => {
  const one = bannerFor(S.J)
  assert.deepEqual(one.bullets, [S.J.run.asks[0].text])
  assert.match(one.lines.join(' '), /^2 tasks wait for this; the rest carry on\.$/)
  const asks = [{ n: 2, text: 'First?', waiting: 1, at: 2 }, { n: 3, text: 'Second?', waiting: 2, at: 3 }]
  const many = bannerFor({ ...S.J, run: { ...S.J.run, asks }, answerFill: answerKey({ ...S.J.run, asks }) })
  assert.deepEqual(many.bullets, ['2: First?', '3: Second?'])
  assert.match(many.lines.join(' '), /3 tasks wait for this/)
  assert.match(many.lines.join(' '), /Type your answer there, starting with 2:/)
  assert.doesNotMatch(one.lines.join(' '), /Type your answer/)
})

test('a raise is offered only above what is used and above the mark; never a dollar to a subscriber', () => {
  assert.deepEqual(ids(bannerFor(S.K)), ['r90', 'r100', 'wait'])
  assert.deepEqual(ids(bannerFor(S.K92)), ['r100', 'wait'])
  assert.deepEqual(ids(bannerFor({ ...S.K, usage: { ...S.K.usage, usedPercent: 90 } })), ['r100', 'wait'], 'at 90% used, 90% is not above it')
  assert.deepEqual(ids(bannerFor({ ...S.K, usage: { ...S.K.usage, markPercent: 90 } })), ['r100', 'wait'], 'at a 90% mark')
  assert.deepEqual(ids(bannerFor({ ...S.K, usage: { ...S.K.usage, markPercent: 100, usedPercent: 100 } })), ['wait'], 'at a 100% mark')
  assert.deepEqual(ids(bannerFor(S.D1)), ['r90', 'r100', 'wait'])
  const usd = bannerFor(S.D1usd)
  assert.deepEqual(usd.options.map((o) => o[1]), ['Run up to $3,600', 'Run up to $4,000', 'Wait until 08:00'])
  assert.deepEqual(ids(bannerFor({ ...S.D1usd, usage: { ...S.D1usd.usage, spentUsd: 3700 } })), ['r100', 'wait'], 'only above the spend')
  assert.deepEqual(ids(bannerFor({ ...S.D1usd, usage: { ...S.D1usd.usage, markUsd: 3600 } })), ['r100', 'wait'], 'only above the mark')
  // A subscriber's facts may carry dollar figures; the box must not show them.
  for (const facts of [S.D1, S.K, S.K92]) {
    const b = bannerFor({ ...facts, usage: { ...facts.usage, spentUsd: 3000, capUsd: 4000, markUsd: 3000 } })
    assert.doesNotMatch(textOf(b), /\$/)
  }
  assert.match(textOf(usd), /export-csv paused at your \$3,000 mark \(75% of your \$4,000 weekly cap\)/)
  assert.match(textOf(usd), /tries again at 08:00 tomorrow if your 7-day spend is back under the mark/)
})

test('at the dollar mark with no run, the box promises no 08:00 try, since nothing is retried then', () => {
  const k = bannerFor({ billing: 'payg', usage: { spentUsd: 3100, capUsd: 4000, markUsd: 3000, atMark: true, since: 1 } })
  assert.equal(k.kind, 'mark')
  assert.doesNotMatch(textOf(k) + k.options.map((o) => o[1]).join(), /08:00/)
  assert.equal(k.options.at(-1)[1], 'Wait')
})

test('the mark box with no run is the same occurrence whichever ISO form the reset time was stored in', () => {
  const at = (resetsAt) => bannerFor({ ...S.K, usage: { ...S.K.usage, resetsAt } }).key
  assert.equal(at('2024-11-22T14:00:00.000Z'), at('2024-11-22T14:00:00Z'))
})

test('times read in the machine\'s own clock: the reset, yesterday, and a bare time for today', () => {
  assert.match(textOf(bannerFor(S.D1)), /resumes by itself when the week resets on Fri 22 Nov at 14:00\./)
  assert.match(textOf(bannerFor(S.F)), /It stopped yesterday at 18:40 in Build, milestone 2 of 3: 14 tasks done, 6 left\. Next was "launch milestone 3/)
  assert.match(textOf(bannerFor(S.E)), /failed 3 times since 14:02\. Last time it printed "401 Unauthorized", not a dollar figure\. Until/)
  assert.match(textOf(bannerFor(S.K)), /80% of your week is used, so Claude starts no new agents until you raise the mark or the week resets on Fri 22 Nov at 14:00\./)
})

test('the unfinished run box says what it was building from its title, and falls back to its name', () => {
  const b = bannerFor(S.F)
  assert.equal(b.title, 'A run in this repository stopped halfway: export-csv.')
  assert.equal(b.lines[0], 'The change: Add a CSV export with date filters to the reports page.')
  const bare = bannerFor({ ...S.F, unfinished: { ...S.F.unfinished, name: undefined, title: 'export-csv' } })
  assert.equal(bare.title, b.title)
  assert.equal(bare.lines[0], 'It was building export-csv.')
})

test('the unfinished run box promises to remove a worktree and keep a branch only when the run has them', () => {
  const abandon = (has) => bannerFor({ ...S.F, unfinished: { ...S.F.unfinished, ...has } }).lines.at(-1)
  assert.equal(abandon({}), 'Abandon stops it for good and removes its worktree; its branch stays, so no work is lost.')
  assert.equal(abandon({ worktree: false }), 'Abandon stops it for good; its branch stays, so no work is lost.')
  assert.equal(abandon({ worktree: false, branch: false }), 'Abandon stops it for good.')
})

test('the spend check box says why it failed in the stored words, and calls only printed text not a dollar figure', () => {
  const said = (lastError) => bannerFor({ ...S.E, spendFailing: { ...S.E.spendFailing, lastError } }).lines.join(' ')
  assert.match(said('took longer than 30 s'), /Last time it took longer than 30 s\. Until/)
  assert.match(said('printed nothing and exited with code 1'), /Last time it printed nothing and exited with code 1\. Until/)
  assert.match(said('printed "12.50" and exited with code 2'), /Last time it printed "12\.50" and exited with code 2\. Until/)
})

test('a mark box without the figures it needs does not show', () => {
  const paused = { ...S.D1, billing: 'payg', capSet: false }
  for (const usage of [undefined, {}, { markPercent: 75 }, { usedPercent: 80 }]) {
    const b = bannerFor({ ...paused, usage })
    assert.equal(b?.kind, 'cap', 'the next box shows, not a NaN one')
    assert.doesNotMatch(b ? textOf(b) : '', /NaN/)
  }
  assert.equal(kindOf({ ...S.K, usage: { atMark: true } }), null)
})

test('a dismissal hides that occurrence only; a new occurrence brings the box back', () => {
  const answered = bannerFor(S.J)
  const later = new Set(['answer:' + answered.key])
  assert.notEqual(kindOf({ ...S.J, dismissed: later }), 'answer')
  const second = { ...S.J, run: { ...S.J.run, asks: [...S.J.run.asks, { n: 2, text: 'More?', waiting: 0, at: S.J.run.asks[0].at + 60000 }] } }
  assert.equal(kindOf({ ...second, dismissed: later }), 'answer', 'a new question')
  const asks = (...list) => ({ ...S.J, run: { ...S.J.run, asks: list.map(([n, at]) => ({ n, text: 'q' + n, at })) } })
  const putOff = new Set(['answer:' + bannerFor(asks([1, 10], [2, 20])).key])
  assert.notEqual(kindOf({ ...asks([1, 10]), dismissed: putOff }), 'answer', 'one of two put off answered')
  assert.equal(kindOf({ ...asks([1, 10], [2, 30]), dismissed: putOff }), 'answer', 'a question asked after them, under a number used before')
  const one = new Set(['answer:' + bannerFor(asks([1, 10])).key])
  assert.equal(kindOf({ ...asks([1, 40]), dismissed: one }), 'answer', 'answered, then a new question numbered 1 again')
  assert.equal(kindOf({ ...asks([1, 5]), run: { ...asks([1, 5]).run, id: 'another-run' }, dismissed: one }), 'answer', 'another run driven by the same session')
  const paused = bannerFor(S.D1)
  assert.notEqual(kindOf({ ...S.D1, dismissed: new Set(['mark:' + paused.key]) }), 'mark')
  assert.equal(kindOf({ ...S.D1, run: { ...S.D1.run, pausedAt: S.D1.run.pausedAt + 1 }, dismissed: new Set(['mark:' + paused.key]) }), 'mark', 'a new pause')
  const money = { billing: 'payg', usage: { spentUsd: 3100, capUsd: 4000, markUsd: 3000, atMark: true, since: 1 } }
  const atMark = bannerFor(money)
  assert.equal(kindOf({ ...money, dismissed: new Set(['mark:' + atMark.key]) }), 'cap', 'Wait until 08:00 hides this climb to the mark')
  assert.equal(kindOf({ ...money, usage: { ...money.usage, since: 2 }, dismissed: new Set(['mark:' + atMark.key]) }), 'mark', 'a new climb to the mark')
  const update = bannerFor(S.A1)
  assert.notEqual(kindOf({ ...S.A1, dismissed: new Set(['update:' + update.key]) }), 'update')
  assert.equal(kindOf({ ...S.A1, update: { ...S.A1.update, available: { ...S.A1.update.available, version: '0.1.5' } }, dismissed: new Set(['update:' + update.key]) }), 'update', 'a newer version')
})

test('a sample of each approved box has the buttons the plan names, the first filled, and none on the usage mark box', () => {
  const want = {
    A1: ['now', 'later'], A2: ['ok'], B: ['ok'], D1: ['r90', 'r100', 'wait'], D1usd: ['r90', 'r100', 'wait'], K: ['r90', 'r100', 'wait'],
    K92: ['r100', 'wait'], E: ['fix', 'off', 'later'], F: ['resume', 'abandon', 'later'], H: ['ok', 'learn'], J: ['now', 'later'],
    L: ['keep', 'later', 'never'], M: ['back', 'keep'], N: ['clean', 'discuss', 'later', 'never'], P: ['go1', 'but', 'else'], Q: ['stop', 'carry', 'other'], R: ['start', 'later'],
  }
  assert.deepEqual(Object.keys(want).sort(), Object.keys(S).sort())
  for (const [name, options] of Object.entries(want)) {
    const b = bannerFor(S[name])
    const buttons = bannerRows(b, 96).flat().filter((s) => s.id)
    assert.deepEqual(buttons.map((s) => s.id), options.map((o) => 'banner:' + b.kind + ':' + o), name)
    if (b.kind !== 'mark') assert.equal(buttons[0].bg, 'Fable', name)
    for (const s of buttons.slice(b.kind === 'mark' ? 0 : 1)) assert.notEqual(s.bg, 'Fable', name)
  }
})

test('every row of every box is as wide as the others and at most 92, from a wide terminal to a narrow one', () => {
  for (const name of Object.keys(S)) {
    if (bannerFor(S[name]).choices) continue // the approval box is drawn over a card; its own test checks its width
    for (const cols of [140, 96, 92, 60, 30]) {
      const rows = bannerRows(bannerFor(S[name]), cols)
      assert.deepEqual([...new Set(rows.map(cells))], [Math.min(cols, 92)], name + ' at ' + cols)
    }
  }
})

test('a box whose text has wide characters keeps every row to its width', () => {
  const wide = 'アップロードの再試行は何回までにしますか？上限を決めてください。'
  const plain = { kind: 'answer', key: 'k', title: wide, lines: [wide + wide], bullets: [wide + ' ' + wide], options: [['now', 'Answer now'], ['later', 'Later']] }
  const choices = { ...plain, kind: 'question', bullets: [], tag: ' ◆ LCW ', note: wide, options: [['a', '再試行する'], ['b', 'やめる']], choices: [{ ids: ['a'], meaning: wide + wide }, { ids: ['b'], meaning: wide }] }
  for (const banner of [plain, choices]) for (const cols of [92, 60, 40]) {
    const rows = bannerRows(banner, cols)
    assert.ok(rows.length > 3, 'drawn at ' + cols)
    assert.deepEqual([...new Set(rows.map((r) => len(r.map((s) => s.t).join(''))))], [cols], banner.kind + ' at ' + cols)
  }
})

test('a row with wide characters and a right group is painted to the width given', () => {
  const row = [{ t: '作業者がテストを書いています' }, { t: '12m', r: true }]
  const painted = toAnsi([row], 'dark', 40).replace(/\x1b\[[0-9;]*m/g, '')
  assert.equal(len(painted), 40)
})

test('over a card the box is as wide as the card, past 92', () => {
  for (const cols of [140, 60]) assert.deepEqual([...new Set(bannerRows(bannerFor(S.D1), cols, true).map(cells))], [cols], 'at ' + cols)
})

test('the hint gives way to the buttons, and four buttons that do not fit go one to a row', () => {
  const hint = (rows) => rows.flat().some((s) => /ctrl\+x/.test(s.t))
  const rowsWith = (rows) => rows.filter((r) => r.some((s) => s.id)).length
  const n = bannerFor(S.N)
  assert.equal(hint(bannerRows(n, 96)), false, 'four buttons leave no room for the hint')
  assert.equal(rowsWith(bannerRows(n, 96)), 1, 'but fit on one row')
  assert.equal(rowsWith(bannerRows(n, 60)), 4, 'at 60 columns one to a row')
  assert.equal(hint(bannerRows(bannerFor(S.A2), 96)), true)
})

test('a word longer than the box is cut rather than breaking the border', () => {
  const long = 'x'.repeat(200)
  const b = bannerFor({ ...S.N, cleanup: { ...S.N.cleanup, bullets: [long] } })
  assert.deepEqual([...new Set(bannerRows(b, 96).map(cells))], [92])
})

// A run at the end of its Brainstorm, its playback asking for approval at time 5.
const approving = (approval = { go: [], meaning: '', at: 5 }, over = {}) => ({
  run: runFact({ id: 'r1', name: 'phone-rows', stage: 'Brainstorm', status: 'with-you', approval, ...over }),
})

test('the approval box shows from the playback until the person sends anything, and only in a Brainstorm with them', () => {
  const b = bannerFor(approving())
  assert.equal(b.kind, 'approve')
  assert.equal(b.title, 'Is this what you want built?')
  assert.deepEqual(b.options, [['go1', 'Go'], ['but', 'Yes, but …'], ['else', 'Something else']])
  assert.equal(b.choices[0].meaning, 'build it as played back')
  assert.equal(bannerFor({ ...approving(), repliedAt: 4 })?.kind, 'approve', 'a prompt sent before the playback asked')
  assert.equal(bannerFor({ ...approving(), repliedAt: 6 }), null, 'a reply typed by hand ends it')
  assert.equal(bannerFor({ ...approving(), dismissed: new Set(['approve:r1:5']) }), null, 'a pressed button ends it')
  assert.equal(bannerFor({ ...approving({ go: [], at: 7 }), dismissed: new Set(['approve:r1:5']) })?.kind, 'approve', 'a playback sent again asks again')
  assert.equal(bannerFor(approving(undefined, { stage: 'Spec', status: 'running' })), null)
  assert.equal(bannerFor(approving(undefined, { status: 'stopped' })), null)
})

test('the approval box comes after the run\'s open questions and before every other box', () => {
  const facts = { ...approving(), run: { ...approving().run, asks: [{ n: 1, text: 'q', at: 1 }] } }
  assert.deepEqual(chain(facts), ['answer', 'approve'])
})

test('the approval box draws its replies in a column, Go variants on one row, every row as wide as the box', () => {
  const b = bannerFor(approving({ go: ['Go (a)', 'Go (b)'], meaning: 'build it as played back, with (a) wrapped or (b) short rows on a phone', at: 5 }))
  for (const cols of [44, 74, 100]) {
    for (const tight of [false, true]) {
      const rows = bannerRows(b, cols, true, tight)
      assert.ok(rows.length > 0)
      for (const row of rows) assert.equal(cells(row), cols)
    }
  }
  const long = bannerFor(approving({ go: ['Go with wrapped rows', 'Go with short rows!!', 'Go with no rows at a'], at: 5 }))
  for (const cols of [44, 74, 100]) for (const row of bannerRows(long, cols, true)) assert.equal(cells(row), cols, 'long labels at ' + cols)
  const lone = bannerRows(bannerFor(approving()), 74, true).flatMap((r) => r.filter((s) => s.id))
  assert.equal(new Set(lone.map((s) => [...s.t].length)).size, 1, 'a lone Go is as wide as the grey buttons')
  const rows = bannerRows(b, 74, true)
  const goRow = rows.find((r) => r.some((s) => s.id === 'banner:approve:go1'))
  assert.ok(goRow.some((s) => s.id === 'banner:approve:go2'), 'both Go buttons on one row')
  assert.deepEqual(goRow.filter((s) => s.id).map((s) => s.bg), ['hairline', 'hairline'], 'neither is filled until one is named as recommended')
  const ids = rows.flatMap((r) => r.filter((s) => s.id).map((s) => s.id))
  assert.deepEqual(ids, ['banner:approve:go1', 'banner:approve:go2', 'banner:approve:but', 'banner:approve:else'])
  const at = (id) => rows.findIndex((r) => r.some((s) => s.id === id))
  assert.equal(cells(rows[at('banner:approve:but') - 1].slice(1, -1).filter((s) => s.t.trim())), 0, 'a blank row between replies')
  assert.ok(bannerRows(b, 74, true, true).length < rows.length, 'the tight form is shorter')
  assert.match(rows.map((r) => r.map((s) => s.t).join('')).join('\n'), /A press sends; Yes, but waits for you\./)
})

const APPROVED_CHARTER_BOX = `
╭─ ◆ LCW Sweep · Charter ready ─────────────────────────────────────────────────────────────────────────────────────────╮
│  Is this the charter you want?                                                                                        │
│  The charter is in the chat above.                                                                                    │
│                                                                                                                       │
│   Go                starts the hunt                                                                                   │
│                                                                                                                       │
│   Yes, but …        with the change you type                                                                          │
│                                                                                                                       │
│   Something else    drop this and pick again                                                                          │
│                                                                                                                       │
│  A press sends; Yes, but waits for you.                                                click · or ctrl+x, Tab, Enter  │
╰───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────╯`.slice(1)

test("a sweep's Charter asks for the charter in the approved words", () => {
  const b = bannerFor(S.P)
  assert.equal(b.kind, 'approve')
  assert.equal(bannerRows(b, 121, true).map((r) => r.map((s) => s.t).join('')).join('\n'), APPROVED_CHARTER_BOX)
  assert.deepEqual(b.options.map((o) => o[0]), ['go1', 'but', 'else'])
  assert.notEqual(kindOf({ ...S.P, repliedAt: S.P.run.approval.at + 1 }), 'approve', 'a reply ends it')
})

test("a build's approval box differs from a sweep's in its words, not its replies", () => {
  const build = bannerFor(approving())
  const sweep = bannerFor(S.P)
  assert.equal(build.tag, ' ◆ LCW Build · Brainstorm done ')
  assert.equal(sweep.tag, ' ◆ LCW Sweep · Charter ready ')
  assert.equal(build.title, 'Is this what you want built?')
  assert.equal(sweep.title, 'Is this the charter you want?')
  assert.deepEqual(build.choices.map((c) => c.ids), sweep.choices.map((c) => c.ids))
  assert.equal(build.note, sweep.note)
})

test('the keep-awake box stays out of the Charter and the guide out of a sweep', () => {
  const awake = (run) => ({ ...S.L, run: { ...S.L.run, ...run } })
  assert.equal(kindOf(awake({ stage: 'Build', shape: 'sweep' })), 'awake', 'a sweep that runs on its own is kept awake')
  assert.equal(kindOf(awake({ stage: 'Charter', shape: 'sweep' })), null)
  assert.equal(kindOf({ ...S.H, run: { ...S.H.run, stage: 'Charter', shape: 'sweep' } }), null)
})

test("the unfinished run box says which wave a sweep was in, and a build's milestone as before", () => {
  const text = (u) => bannerFor({ ...S.F, unfinished: { ...S.F.unfinished, ...u } }).lines.join(' ')
  assert.match(text({ wave: 2 }), /in Build, wave 2: 14 tasks done, 6 left\./)
  assert.doesNotMatch(text({ wave: 2 }), /milestone 2/)
  assert.match(text({}), /in Build, milestone 2 of 3: /)
})

test('the unfinished run box names every open wave in the status bar words', () => {
  const text = (waves) => bannerFor({ ...S.F, unfinished: { ...S.F.unfinished, wave: waves[0].n, waves } }).lines.join(' ')
  const t = text([{ n: 1, stage: 'Ship', step: 'final checks' }, { n: 2, stage: 'Build' }])
  assert.match(t, /with wave 1 in its final checks, wave 2 building: /)
  assert.match(text([{ n: 1, stage: 'Ship', step: 'merging' }, { n: 2, stage: 'Build', waiting: true }]), /wave 1 waiting to merge, wave 2 waits on your answer/)
  assert.match(text([{ n: 1, stage: 'Review', step: 'closures' }, { n: 2, stage: 'Build' }]), /wave 1 on its closures, wave 2 building/)
  assert.match(text([{ n: 1, stage: 'Ship' }, { n: 2, stage: 'Build' }]), /wave 1 about to land, wave 2 building/)
  assert.match(text([{ n: 1, stage: 'Review', step: 'final checks' }, { n: 2, stage: 'Build' }]), /wave 1 in its final checks, wave 2 building/)
  assert.match(text([{ n: 1, stage: 'Review' }, { n: 2, stage: 'Build' }]), /with wave 1 in review, wave 2 building: /)
  assert.doesNotMatch(t, /shipped|running/)
})

test('a shipped wave waiting on its merge is open, but an empty one with no pull request is not', () => {
  const state = (w) => ({ shape: 'sweep', stage: 'Hunt', sweep: { prs: 'merged', waves: [{ n: 1, status: 'shipped', merged: false, ...w }] } })
  assert.deepEqual(openWaves(state({ pr: 4 })).map((w) => w.n), [1])
  assert.deepEqual(openWaves(state({ empty: true })), [])
})

const sweepWith = (question) => runFact({ id: 'r', name: 'r', shape: 'sweep', stage: 'Build', status: 'running', asks: [], questions: [question] }, false)
const filled = (rows) => rows.flat().filter((s) => s.id && s.bg === 'Fable').map((s) => s.id)
const QUESTION = { id: 'Q82', text: 'Keep the 409, or answer a 422?', why: 'a 409 names the owner', status: 'open', options: [{ key: 'a', label: 'Answer 422', meaning: 'a small fix' }, { key: 'b', label: 'Keep the 409', meaning: 'closed as decided' }] }

test('a question put off with Later stays put off while an ask open at the press is answered, and returns for a newer ask', () => {
  const withAsks = (...ats) => ({ run: runFact({ id: 'r', name: 'r', shape: 'sweep', stage: 'Build', status: 'running', asks: ats.map((at, i) => ({ n: i + 1, text: 'q' + i, at })), questions: [QUESTION] }, false), now: 0 })
  const pressed = bannerFor(withAsks(1000, 2000))
  assert.equal(pressed.kind, 'question')
  const dismissed = new Set(['question:' + pressed.key])
  assert.equal(bannerFor({ ...withAsks(1000, 2000), dismissed }).kind, 'answer', 'the ask box shows after Later')
  assert.equal(bannerFor({ ...withAsks(1000), dismissed }).kind, 'answer', 'newest ask answered, older stays open')
  assert.equal(bannerFor({ ...withAsks(1000, 3000), dismissed }).kind, 'question', 'an ask opened after the press')
})

test('the question box fills the option Claude recommends, wherever it stands, and none when no option was named', () => {
  const box = (q) => bannerFor({ run: sweepWith(q), now: 0 })
  assert.deepEqual(filled(bannerRows(box({ ...QUESTION, recommend: 'b' }), 92)), ['banner:question:b'])
  assert.deepEqual(filled(bannerRows(box({ ...QUESTION, recommend: 'a' }), 92)), ['banner:question:a'])
  assert.deepEqual(filled(bannerRows(box(QUESTION), 92)), [], 'a question asked before it named one')
  assert.deepEqual(filled(bannerRows(box({ ...QUESTION, recommend: 'z' }), 92)), [], 'not one of its options')
  // The form drawn where the full box does not fit keeps the same button filled.
  assert.deepEqual(filled(bannerRows({ ...box({ ...QUESTION, recommend: 'b' }), choices: undefined, lines: [] }, 92, true)), ['banner:question:b'])
})

test('the approval box fills the Go label Claude recommends, and a lone Go', () => {
  const approving = (approval) => runFact({ id: 'r', name: 'r', stage: 'Brainstorm', status: 'with-you', asks: [], approval }, false)
  const box = (approval) => bannerFor({ run: approving(approval), now: 0 })
  assert.deepEqual(filled(bannerRows(box({ go: ['Go (a)', 'Go (b)'], meaning: 'm', at: 1, recommend: 2 }), 92, true)), ['banner:approve:go2'])
  assert.deepEqual(filled(bannerRows(box({ go: ['Go (a)', 'Go (b)'], meaning: 'm', at: 1 }), 92, true)), [], 'asked before it named one')
  assert.deepEqual(filled(bannerRows(box({ go: [], meaning: '', at: 1 }), 92, true)), ['banner:approve:go1'])
  assert.deepEqual(filled(bannerRows(box({ go: ['Go (a)', 'Go (b)'], meaning: 'm', at: 1, recommend: 2 }), 92, true, true)), ['banner:approve:go2'], 'in the tight form too')
})

test('the usage mark box fills no button, since a raise is the person\'s own choice', () => {
  for (const facts of [S.K, S.D1, S.D1usd]) {
    const b = bannerFor(facts)
    assert.equal(b.kind, 'mark')
    assert.ok(bannerRows(b, 96).flat().some((s) => s.id), 'its buttons are drawn')
    assert.deepEqual(filled(bannerRows(b, 96)), [])
    assert.deepEqual(filled(bannerRows(b, 60, true)), [])
  }
})

test('a box of LCW\'s own keeps its first option filled', () => {
  assert.deepEqual(filled(bannerRows({ kind: 'update', key: 'k', title: 't', lines: [], bullets: [], options: [['now', 'Update now'], ['later', 'Not now']] }, 92)), ['banner:update:now'])
})

test('an open question shows before an open ask, so its options are not hidden behind the answer box', () => {
  const run = runFact({ id: 'r', name: 'r', shape: 'sweep', stage: 'Build', status: 'running', asks: [{ n: 1, text: 'Push where?', at: 1 }], questions: [{ ...QUESTION, recommend: 'a' }] }, false)
  assert.equal(bannerFor({ run, now: 0 })?.kind, 'question')
})

const asking = (asks) => runFact({ id: 'r', name: 'export-csv', stage: 'Build', status: 'running', asks }, false)
const CHOICE = { n: 1, text: 'GitHub refuses the push. Which remote?', at: 1, recommend: 'b', options: [{ key: 'a', label: 'origin', meaning: 'retry once you give the token write access' }, { key: 'b', label: 'fork', meaning: 'push to your fork instead' }] }

test("an ask with options draws them as buttons, Claude's pick filled, with Other and Later", () => {
  const b = bannerFor({ run: asking([CHOICE]), now: 0 })
  assert.equal(b.kind, 'answer')
  const ids = bannerRows(b, 92).flat().filter((s) => s.id).map((s) => s.id)
  assert.deepEqual(ids, ['banner:answer:a', 'banner:answer:b', 'banner:answer:other', 'banner:answer:later'])
  assert.deepEqual(filled(bannerRows(b, 92)), ['banner:answer:b'])
  assert.match(bannerRows(b, 92).flat().map((s) => s.t).join(''), /Which remote\?/)
  assert.deepEqual(filled(bannerRows({ ...b, choices: undefined, lines: [] }, 92, true)), ['banner:answer:b'], 'in the short form too')
})

test('an ask without options keeps the box it always had', () => {
  const b = bannerFor({ run: asking([{ n: 1, text: 'Which format?', at: 1 }, CHOICE].map((a, i) => ({ ...a, n: i + 1 }))), now: 0 })
  assert.deepEqual(b.options, [['now', 'Answer now'], ['later', 'Later']])
  assert.equal(b.choices, undefined)
})

test("the box of an ask's options names the run, as the plain answer box does", () => {
  assert.match(bannerRows(bannerFor({ run: asking([CHOICE]), now: 0 }), 92)[0].map((s) => s.t).join(''), /◆ LCW · export-csv needs your answer/)
})

test("the top row of an ask's options box is never wider than the box, whatever the run's name", () => {
  for (const name of ['demo', 'plugin-and-status-bar-bugs-and-a-good-deal-more']) {
    const b = bannerFor({ run: runFact({ id: 'r', name, stage: 'Build', status: 'running', asks: [CHOICE] }, false), now: 0 })
    for (let width = 32; width <= 100; width++) {
      for (const overCard of [false, true]) {
        const rows = bannerRows(b, width, overCard)
        if (!rows.length) continue
        assert.equal(len(rows[0].map((s) => s.t).join('')), len(rows[1].map((s) => s.t).join('')), `${name} at ${width}`)
      }
    }
  }
})

// An ask that holds nothing (lcw ask --no-wait), beside the one S.J holds the run with.
const LOOK = { n: 2, at: S.J.run.asks[0].at + 60000, nowait: true, text: 'Two mocks of the export screen are open in your browser. Tell me what you would change.' }

test('an ask that holds nothing has its own box, which says so and stands below the asks that hold the run and the mark box', () => {
  const alone = bannerFor({ ...S.J, run: { ...S.J.run, asks: [LOOK] } })
  assert.deepEqual([alone.kind, alone.forYou], ['answer', true])
  assert.match(alone.title, /has something for you/)
  assert.match(alone.lines.join(' '), /Nothing waits on this/)
  assert.deepEqual(alone.bullets, [LOOK.text])
  const both = bannerFor({ ...S.J, run: { ...S.J.run, asks: [...S.J.run.asks, LOOK] } })
  assert.ok(!both.forYou)
  assert.deepEqual(both.bullets, [S.J.run.asks[0].text], 'the box of what holds the run names only that')
  assert.equal(bannerFor({ ...S.K, run: { ...S.J.run, status: 'paused', pausedReason: 'mark', asks: [LOOK] } }).kind, 'mark')
})

test('Later on one answer box leaves the other: each is put off by itself', () => {
  const facts = { ...S.J, run: { ...S.J.run, asks: [...S.J.run.asks, LOOK] } }
  const holds = bannerFor(facts)
  const offered = bannerFor({ ...facts, dismissed: new Set(['answer:' + holds.key]) })
  assert.equal(offered.forYou, true, 'putting off the ask that holds the run brings up the other')
  assert.ok(!bannerFor({ ...facts, dismissed: new Set(['answer:' + offered.key]) }).forYou, 'and the other way round')
  assert.notEqual(bannerFor({ ...facts, dismissed: new Set(['answer:' + holds.key, 'answer:' + offered.key]) })?.kind, 'answer')
  // a newer ask of its kind brings its box back
  const newer = { ...LOOK, n: 3, at: LOOK.at + 60000, text: 'And the empty state?' }
  assert.equal(bannerFor({ ...facts, run: { ...facts.run, asks: [LOOK, newer] }, dismissed: new Set(['answer:' + offered.key]) })?.forYou, true)
})

// A session's own asks, raised with no run.
const own = (asks, name = 'LCW: Ada') => ({ id: 'conv-1', name, asks })
const MINE = { n: 1, text: 'Which colour?', at: LOOK.at, options: [{ key: 'a', label: 'Blue', meaning: 'like the logo' }, { key: 'b', label: 'Red', meaning: 'as before' }] }
const BARE = { n: 1, text: 'Which colour?', at: LOOK.at }

test("a session's own ask raises the answer box, under its name without a leading LCW, and speaks of the session", () => {
  const choices = bannerFor({ session: own([MINE]) })
  assert.deepEqual([choices.kind, choices.own, choices.title], ['answer', true, 'Which colour?'])
  assert.match(bannerRows(choices, 92)[0].map((s) => s.t).join(''), /◆ LCW · Ada needs your answer/)
  assert.equal(choices.choices.at(-1).meaning, 'back when the session next stops; the list keeps its flag')
  assert.equal(choices.note, 'A press answers at once; the session is told.')
  assert.equal(bannerFor({ session: own([BARE]) }).title, 'Ada needs your answer.')
  assert.equal(bannerFor({ session: own([BARE], '') }).title, 'This session needs your answer.')
  assert.match(bannerRows(bannerFor({ session: own([MINE], '') }), 92)[0].map((s) => s.t).join(''), /◆ LCW · needs your answer/)
  const look = bannerFor({ session: own([{ ...BARE, nowait: true }]) })
  assert.deepEqual([look.forYou, look.title], [true, 'Ada has something for you.'])
  assert.match(look.lines.join(' '), /the session carries on/)
})

test("a session's own asks stand after the run's and ahead of what else the box says, the no-wait one where a run's stands", () => {
  const run = { ...S.J.run, asks: [...S.J.run.asks, LOOK] }
  const facts = { ...S.J, run, session: own([BARE, { n: 2, text: 'A look?', at: LOOK.at, nowait: true }]), usage: { atMark: true }, billing: 'payg' }
  const shown = []
  for (const dismissed = new Set(); shown.length < 5;) {
    const b = bannerFor({ ...facts, dismissed })
    shown.push(b.kind === 'answer' ? [b.own ? 'own' : 'run', b.forYou ? 'for you' : 'holds'].join(' ') : b.kind)
    dismissed.add(b.kind + ':' + b.key).add(b.kind)
  }
  assert.deepEqual(shown, ['run holds', 'own holds', 'run for you', 'own for you', 'cap'])
})

test("Later on a session's ask hides it until another is asked, and hides no run's", () => {
  const later = new Set(['answer:' + bannerFor({ session: own([BARE]) }).key])
  assert.equal(bannerFor({ session: own([BARE]), dismissed: later }), null)
  assert.equal(bannerFor({ ...S.J, session: own([BARE]), dismissed: later }).kind, 'answer')
  assert.equal(bannerFor({ session: own([BARE, { n: 2, text: 'And?', at: BARE.at + 1 }]), dismissed: later }).own, true)
})

const plainRows = (rows) => rows.map((r) => r.map((s) => s.t).join(''))
const idsOf = (rows) => rows.flat().filter((s) => s.id).map((s) => s.id)

test('the first form of an asking box that fits the room is drawn, full, short or 3 rows, with the same buttons', () => {
  const sweep = bannerFor({ run: sweepWith({ ...QUESTION, recommend: 'a' }), now: 0 })
  const look = bannerFor({ session: own([{ ...BARE, nowait: true }]) })
  for (const b of [bannerFor({ session: own([MINE]) }), bannerFor({ session: own([BARE]) }), bannerFor({ run: asking([BARE]), now: 0 }), look, sweep]) {
    const full = bannerRows(b, 78)
    const at = (room) => fittingRows(b, 78, room)
    assert.deepEqual(at(full.length), full, b.title)
    assert.deepEqual([full.length - 1, 5, 4, 3].map((room) => at(room).length), [5, 5, 3, 3], b.title)
    for (const room of [5, 3]) assert.deepEqual(idsOf(at(room)), idsOf(full), b.title)
  }
  // a card under the box takes rows from the full form alone
  const choices = bannerFor({ session: own([MINE]) })
  assert.equal(fittingRows(choices, 78, 40, true, true, 5).length, 5)
})

test('the short form of an ask with no options says in its tag who asks, and keeps every open ask with its number', () => {
  const one = plainRows(fittingRows(bannerFor({ session: own([BARE]) }), 78, 5))
  assert.match(one[0], /◆ LCW · Ada needs your answer/)
  assert.match(one[1], /^│ {2}Which colour\? /)
  const two = plainRows(fittingRows(bannerFor({ session: own([{ ...BARE, n: 2 }, { ...BARE, n: 3, text: 'Which size?' }]) }), 78, 6))
  assert.equal(two.length, 6)
  assert.match(two.join('\n'), /• 2: Which colour\?.*\n.*• 3: Which size\?/)
})

test('the 3 rows carry the first question in the border, cut to the width, and are not drawn where the buttons need more rows', () => {
  const long = { ...BARE, n: 2, text: 'Which colour should the button on the last page of the checkout have in the evening?' }
  const b = bannerFor({ session: own([long, { ...BARE, n: 3 }]) })
  const rows = fittingRows(b, 60, 3)
  assert.match(plainRows(rows)[0], /^╭─ ◆ LCW · 2: Which colour should .*… ─+╮$/)
  assert.deepEqual([...new Set(rows.map(cells))], [60])
  assert.equal(fittingRows(b, 60, 2).length, bannerRows({ ...b, ...b.short, lines: [] }, 60).length, 'nor where the room is under 3 rows')
  const wide = bannerFor({ session: own([{ ...MINE, options: MINE.options.map((o) => ({ ...o, label: 'A label of thirty characters..' })) }]) })
  assert.deepEqual(fittingRows(wide, 60, 3), bannerRows({ ...wide, choices: undefined, lines: [] }, 60), 'the short form stays')
})

const buttonsOf = (rows) => rows.flat().filter((s) => s.id)
const sharp = (rows, cols, what) => { for (const r of rows) assert.equal(cells(r), cols, what); }

test('an approval box whose Go buttons do not fit one row stacks them, never drawing nothing', () => {
  const b = bannerFor(approving({ go: ['Go with wrapped rows', 'Go with short rows!!', 'Go with no rows at a'], at: 5, recommend: 2 }))
  for (const cols of [44, 60, 74, 90]) for (const tight of [false, true]) {
    const rows = bannerRows(b, cols, true, tight)
    sharp(rows, cols, `at ${cols}`)
    assert.deepEqual(buttonsOf(rows).map((s) => s.id).filter((id) => /go\d/.test(id)), ['banner:approve:go1', 'banner:approve:go2', 'banner:approve:go3'], `at ${cols}`)
    assert.deepEqual(filled(rows), ['banner:approve:go2'], `at ${cols}`)
  }
  const stacked = buttonsOf(bannerRows(b, 44, true)).map((s) => len(s.t))
  assert.equal(new Set(stacked).size, 1, 'one width for every stacked button')
})

test('the top border never outruns the box, whatever the tag, in both forms', () => {
  const q = bannerFor({ run: sweepWith({ ...QUESTION, recommend: 'a' }), now: 0 })
  for (let cols = 32; cols <= 100; cols++) for (const form of [q, { ...q, choices: undefined, lines: [] }]) {
    const rows = bannerRows(form, cols, true)
    if (rows.length) sharp(rows, cols, `at ${cols}`)
  }
})

test("the question box's short form clips a long label, pads its stacked buttons to one width and keeps the tag", () => {
  const long = 'Answer with the whole of the long sentence the option carries'
  const q = bannerFor({ run: sweepWith({ ...QUESTION, recommend: 'b', options: [{ key: 'a', label: long, meaning: 'm' }, { key: 'b', label: 'Keep', meaning: 'm' }] }), now: 0 })
  const short = { ...q, choices: undefined, lines: [] }
  for (const cols of [30, 36, 44, 60]) {
    const rows = bannerRows(short, cols, true)
    sharp(rows, cols, `at ${cols}`)
    assert.match(rows[0].map((s) => s.t).join(''), /◆ LCW Sweep/, `tag at ${cols}`)
    assert.deepEqual(filled(rows), ['banner:question:b'], `recommended at ${cols}`)
  }
  assert.equal(new Set(buttonsOf(bannerRows(short, 60, true)).map((s) => len(s.t))).size, 1, 'one width')
})

test("the question box's short form, which the mod draws where height is short, is well under the full form's height", () => {
  const q = bannerFor({ run: sweepWith(QUESTION), now: 0 })
  for (const cols of [44, 60]) {
    const full = bannerRows(q, cols, true).length
    const short = bannerRows({ ...q, choices: undefined, lines: [] }, cols, true).length
    assert.ok(full - short >= 6, `${short} rows against ${full} at ${cols}`)
  }
})

test('where clicks do not reach the buttons, a box that asks says to type and the others name the keys', () => {
  const drawn = (facts, ...how) => bannerRows(bannerFor(facts), 100, true, ...how).map((r) => r.map((s) => s.t).join('')).join('\n')
  const short = (facts) => bannerRows({ ...bannerFor(facts), choices: undefined }, 100, true, false, false).map((r) => r.map((s) => s.t).join('')).join('\n')
  for (const text of [drawn(S.P, false, false), drawn(S.P, true, false), drawn(S.J, false, false), short(S.P)]) {
    assert.match(text, /Type your reply/)
    assert.doesNotMatch(text, /click|ctrl\+x|fills your prompt/)
  }
  const update = drawn(S.A1, false, false)
  assert.match(update, /ctrl\+x, Tab, Enter/)
  assert.doesNotMatch(update, /click|Type your reply/)
  assert.match(drawn(S.A1), /click · or ctrl\+x, Tab, Enter/)
  assert.doesNotMatch(bannerFor({ ...S.H, clicks: false }).lines.join(' '), /[Cc]lick/)
})

const WHIP_DOES = "The Whip watches all your sessions, calls out the ones wasting time and whips them back on track. It only calls you when they won't listen."
const drawnText = (b) => bannerRows(b, 92).map((r) => r.map((s) => s.t).join('').replace(/[│╭╮╰╯─]/g, '').trim()).join(' ').replace(/\s+/g, ' ')

test('a point made twice is put to the person in the words approved, with stopping the work recommended', () => {
  const b = bannerFor(S.Q)
  assert.deepEqual([b.kind, b.key], ['saidtwice', '20241120-export-csv:P4'])
  assert.equal(b.title, 'An outside check has said this twice, and the work carries on:')
  assert.deepEqual(b.lines, ['"Stop building questions. They told you to block the release and download another, not to ask them."'])
  assert.deepEqual(b.options, [['stop', 'Stop that work'], ['carry', 'Carry on'], ['other', 'Other…']])
  assert.equal(bannerRows(b, 92).flat().find((s) => s.bg === 'Fable').id, 'banner:saidtwice:stop')
  assert.equal(bannerFor({ ...S.Q, dismissed: new Set(['saidtwice:' + b.key]) }), null)
})

test('a point made yet again is the same box, also where it was dismissed under the id of a repeat', () => {
  const saidTwice = { ...S.Q.saidTwice, first: 'P1', ids: ['P1', 'P2', 'P4'] }
  const b = bannerFor({ ...S.Q, saidTwice })
  assert.deepEqual([b.key, b.pointId], ['20241120-export-csv:P1', 'P4'])
  assert.equal(bannerFor({ ...S.Q, saidTwice, dismissed: new Set(['saidtwice:20241120-export-csv:P2']) }), null)
})

test('a point the session says it acted on is not put as work that carries on untouched', () => {
  const b = bannerFor({ ...S.Q, saidTwice: { ...S.Q.saidTwice, acted: true } })
  assert.equal(b.title, 'An outside check has said this twice, though the session says it acted:')
})

test('the offer of a Whip says the approved words, for a long run or for several at work', () => {
  const long = bannerFor(S.R)
  assert.deepEqual([long.kind, long.key], ['whipoffer', 'long:20241120-export-csv'])
  assert.equal(long.title, 'No Whip is running. Want to start one?')
  assert.deepEqual(long.lines, ['This sweep looks like a long one. ' + WHIP_DOES])
  assert.deepEqual(long.options, [['start', 'Start the Whip'], ['later', 'Not now']])
  assert.match(drawnText(long), /No Whip is running/)
  const several = bannerFor({ ...S.R, offer: { reason: 'several', runs: 4 } })
  assert.deepEqual([several.key, several.lines], ['several', ['You have 4 sessions working. ' + WHIP_DOES]])
  assert.match(bannerFor({ ...S.R, offer: { reason: 'long', shape: 'build' } }).lines[0], /^This run looks like a long one\. /)

  const noTab = bannerFor({ ...S.R, offer: { ...S.R.offer, canOpen: false } })
  assert.equal(noTab.lines.at(-1), 'To start it, type /whip in a spare tab.')
  assert.deepEqual(noTab.options, [['later', 'Not now']])
})

test('a point made twice ranks below what the run waits on and above an offer; the offer of a Whip ranks last', () => {
  const both = { ...S.Q, offer: S.R.offer, sleep: { canHold: true } }
  assert.equal(kindOf(both), 'saidtwice')
  assert.equal(kindOf({ ...both, run: { ...S.Q.run, asks: [{ n: 1, text: 'Which?', at: 1 }] } }), 'answer')
  assert.equal(kindOf({ ...both, usage: { atMark: true, usedPercent: 80, markPercent: 75 }, run: { ...S.Q.run, status: 'paused', pausedReason: 'mark' } }), 'mark')
  assert.equal(kindOf({ ...both, saidTwice: null }), 'awake')
  assert.equal(kindOf({ ...S.R, sleep: { canHold: false }, billing: 'subscription' }), 'whipoffer')
  const payg = { ...S.R, billing: 'payg' }
  assert.equal(kindOf(payg), 'cap')
  assert.equal(kindOf({ ...payg, capSet: true }), 'spend')
  assert.equal(kindOf({ ...payg, capSet: true, spendCommandSet: true }), 'whipoffer')
  assert.equal(kindOf({ ...payg, dismissed: new Set(['cap']) }), 'whipoffer')
})
