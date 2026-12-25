// The always-on rows: two, or three when narrow. No Node APIs.
import { modelName, family, tokens, resetsIn, len, clipWord, lineCount, dollars, ageText } from './format.mjs';
import { glyphs as G, thresholds as TH } from './theme.mjs';

const sp = (t, c, o) => ({ t, ...(c ? { c } : {}), ...o });
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const whole = v => (num(v) === null ? null : Math.round(v));
const WEEK_HOURS = 168;
// Before this share of the week has passed the pace means nothing: 1% used 20 minutes after the reset would read 404% over pace.
const PACE_FROM_PERCENT = 5;

function contextColour(pct) {
  return pct >= TH.contextRedFrom ? 'needsYou' : pct >= TH.contextYellowFrom ? 'caution' : null;
}

// Who else waits on the person, in the forms the row may take, fullest first.
function waitForms(names) {
  if (!names?.length) return [];
  const forms = names.length > 1 ? [names.length + ' sessions wait on you', names.length + ' wait'] : [(names[0] || 'another session') + ' waits on you', (names[0] || '1') + ' waits'];
  return [...forms.map(t => G.needsYou + ' ' + t), G.needsYou];
}
const GAP = '   ';

// "resets in 3d" and the pace, from how much of the week has passed, in the forms the row may take, fullest first:
// the pace gives way ("1900% over pace", "1900% over", none) and "resets in" stays. The planned segment is not drawn.
function weekRight(elapsed, used) {
  if (elapsed === null) return [[]];
  const resets = [sp('resets in ' + resetsIn((100 - elapsed) / 100 * WEEK_HOURS), 'dim')];
  if (used === null || elapsed < PACE_FROM_PERCENT) return [resets];
  const pace = Math.round(100 - used / (elapsed / 100));
  const said = pace >= 0 ? [sp(pace + '% spare', 'ok')] : [sp(-pace + '% over pace', 'caution'), sp(-pace + '% over', 'caution')];
  return [...said.map(p => [...resets, sp(' · ', 'dim'), p]), resets];
}

// Pay-per-token billing: "rolling 7d · $2,502 spare", or the assumed cap in its place while the human has not stated one.
// While the spend command is failing, that is all the right part says, in place of the pace and the assumed cap.
// Where the row has no room for that, "failing · 12m old", and where it has none for that, nothing.
function moneyRight({ capUsd, capAssumed, pace, command }, now, room) {
  if (command?.failing) {
    const age = ageText(now - command.at) + ' old';
    const form = ['spend command failing · ' + age, 'failing · ' + age].find(t => len(t) <= room);
    return form ? [sp(form, 'caution')] : [];
  }
  // Where the row is short the pace goes first, then the cap.
  const label = [sp(capAssumed ? dollars(capUsd) + ' cap assumed' : 'rolling 7d', 'dim')];
  const full = pace ? [...label, sp(' · ', 'dim'), pace.short ? sp(dollars(pace.usd) + ' short', 'caution') : sp(dollars(pace.usd) + ' spare', 'ok')] : label;
  return [full, label].find(f => len(f.map(s => s.t).join('')) <= room) ?? [];
}

// Repo and branch cut to the cells left of row 1: the branch first, then the repo alone, then nothing.
function fitWhere(where, room) {
  const w = spans => len(spans.map(s => s.t).join(''));
  if (w(where) <= room) return where;
  const last = where.length - 1, before = w(where.slice(0, last));
  if (last > 0 && room - before >= 4) return [...where.slice(0, last), { ...where[last], t: clipWord(where[last].t, room - before) }];
  return room >= 4 ? [{ ...where[0], t: clipWord(where[0].t, room) }] : [];
}

// A bar's fill as whole cells and the share of one more: 38% of 20 cells is 7 cells and 0.6 of the eighth, which
// is drawn in a colour between the fill's and the track's. Anything over 0% shows at least a quarter of a cell.
function edgeOf(cells, pct) {
  const x = Math.max(0, Math.min(cells, cells * pct / 100)), whole = Math.floor(x);
  const part = whole < cells ? (pct > 0 && whole === 0 ? Math.max(0.25, x) : x - whole) : 0;
  return { whole, part: Math.round(part * 100) };   // part in percent, 0 when there is no part-filled cell
}

// The week gauge, exactly `cells` wide. The usage mark is a line in the cell it falls in, not a row of its own.
function weekGauge(cells, used, mark) {
  const { whole, part: soft } = edgeOf(cells, used ?? 0);
  const on = whole + (soft ? 1 : 0);
  const at = mark === null ? -1 : Math.max(0, Math.min(cells - 1, Math.floor(cells * mark / 100)));
  const colour = mark !== null && used !== null && used >= mark ? 'caution' : 'resourceUsed';
  const part = (from, to) => [
    sp(G.barOn.repeat(Math.max(0, Math.min(to, whole) - from)), colour),
    ...(soft && whole >= from && whole < to ? [sp(G.barOn, colour + '@' + soft + '/dim')] : []),
    sp(G.barOff.repeat(Math.max(0, to - Math.max(from, on))), 'dim'),
  ];
  const spans = at < 0 ? part(0, cells) : [...part(0, at), sp(G.markLine, 'text'), ...part(at + 1, cells)];
  return spans.filter(s => s.t);
}

// Lines added over lines removed, in a column of its own at the right edge of the two rows: a thin rule with one
// space on each side, then the two figures with their signs, right-aligned to the wider of them.
const diffCells = ({ added, removed }) => 4 + Math.max(len(lineCount(added)), len(lineCount(removed)));
function diffColumn({ added, removed }) {
  const wide = Math.max(len(lineCount(added)), len(lineCount(removed)));
  const figure = (sign, colour, n) => {
    const t = lineCount(n);
    return [sp(' '.repeat(wide - len(t)) + sign, colour), sp(t, 'text')];
  };
  const rule = [sp(' '), sp(G.rule, 'hairline'), sp(' ')];
  return [[...rule, ...figure('+', 'ok', added)], [...rule, ...figure(G.minus, 'needsYou', removed)]];
}

export function renderStatusRows(input = {}, opts = {}) {
  input = input ?? {};
  const width = opts.width ?? 100;
  const now = opts.now ?? Date.now();
  const diff = input.diff;
  if (!diff || !(num(diff.added) > 0 || num(diff.removed) > 0) || width - diffCells(diff) < TH.narrowBelowColumns) return statusRows(input, width, now);
  // The column gives way before the repo and branch are shortened to make room for it.
  const rows = statusRows(input, width - diffCells(diff), now);
  const where = [input.repo ? input.repo + (input.branch ? ' · ' + input.branch : '') : input.branch ?? '', waitForms(input.waits)[0]].filter(Boolean).join(GAP);
  const right = rows[0].slice(Math.max(0, rows[0].findIndex(s => s.r))).map(s => s.t).join('');
  if (where && (rows[0].findIndex(s => s.r) < 0 || right !== where)) return statusRows(input, width, now);
  return rows.map((row, i) => {
    const col = diffColumn(diff)[i];
    if (!col) return row;
    return [...row, ...(row.some(s => s.r) ? col : [{ ...col[0], r: true }, ...col.slice(1)])];
  });
}

function statusRows(input, width, now) {
  const narrow = width < TH.narrowBelowColumns;
  const ctx = whole(input.contextPercent) ?? 0;
  // On pay-per-token billing the gauge's full width is the larger of the cap and the mark, in dollars.
  const quota = input.quota;
  const money = quota ? null : input.money;
  const full = money ? Math.max(money.capUsd, money.markUsd) : 1;
  const used = quota ? quota.status === 'ok' ? whole(quota.percentUsed) : null : money ? money.spentUsd / full * 100 : whole(input.weekUsedPercent);
  const elapsed = quota ? quota.status === 'ok' ? Math.max(0, Math.min(100, 100 - (Date.parse(quota.resetsAt) - now) / (WEEK_HOURS * 36e5) * 100)) : null : num(input.weekElapsedPercent);
  const mark = money ? money.markUsd / full * 100 : whole(input.markPercent);

  const cc = contextColour(ctx);
  const win = typeof input.contextWindow === 'number' ? tokens(input.contextWindow) : input.contextWindow;
  const text = spans => len(spans.map(s => s.t).join(''));
  const tail = [sp(' ' + ctx + '%', cc ?? 'text')];
  const waits = waitForms(input.waits);
  // The room the words about other sessions ask of row 1: the window's size and the effort give way to them.
  const asked = waits.length ? 2 + len(waits[0]) : 0;
  // A model name too long for the row beside the shortest context bar is shortened to what is left, but the effort goes first.
  const model = modelName(input.model);
  const restOf = effort => len((effort ? ' · ' + effort : '') + (narrow ? ' ' : '  ')) + (narrow ? 6 : 10) + text(tail);
  if (win && !narrow) {
    const of = sp(' of ' + win, 'dim');
    if (!asked || len(model) + restOf(input.effort) + len(of.t) + asked <= width) tail.push(of);
  }
  const effort = input.effort && len(model) + restOf(input.effort) + asked > width ? null : input.effort;
  const rest = restOf(effort);
  const name = len(model) + rest <= width ? model : clipWord(model, Math.max(1, width - rest));
  const head = [];
  if (name) head.push(sp(name, family(model) ?? 'text', { b: true }));
  if (effort) head.push(sp(' · ', 'dim'), sp(effort, 'mid'));
  head.push(sp(narrow ? ' ' : '  ', 'dim'));
  const where = input.repo
    ? [sp(input.repo, 'text'), ...(input.branch ? [sp(' · ', 'dim'), sp(input.branch, 'mid')] : [])]
    : input.branch ? [sp(input.branch, 'mid')] : [];
  if (where.length && !narrow) where[0] = { ...where[0], r: true };

  // What row 1 asks on its right: the repo, then the words about other sessions.
  const rightOne = text(where) + (waits.length ? (where.length ? len(GAP) : 0) + len(waits[0]) : 0);

  // What the second row must hold besides its right part: the two figures and four cells of gauge.
  const moneyRoom = money ? width - 2 - 4 - len(dollars(money.spentUsd) + ' ') - len(' ' + dollars(money.markUsd)) : 0;
  // In the narrow layout the right part has a row of its own, as wide as the terminal.
  let right = quota && (quota.status !== 'ok' || quota.blocked)
    ? [sp('quota ' + (quota.blocked ? 'refused' : quota.status) + ' · held', 'caution')]
    : money ? moneyRight(money, now, narrow ? width : moneyRoom) : null;
  const weekForms = right ? [] : weekRight(elapsed, used);
  right = right ?? weekForms[0];
  const rightLen = text(right);
  // The context bar takes the room there is: twenty cells, one for every five percent, where both rows still fit
  // beside what stands on their right; fewer as the terminal narrows, never under ten; six in the narrow layout.
  const barCells = narrow ? 6 : Math.max(10, Math.min(20, width - 2 - Math.max(rightOne, rightLen) - text(head) - text(tail)));
  const { whole: fill, part } = edgeOf(barCells, ctx);
  const row1 = [...head,
    sp(' '.repeat(fill), undefined, { bg: cc ?? 'resourceUsed', plain: '[bar ' + ctx + '%]' }),
    ...(part ? [sp(' ', undefined, { bg: (cc ?? 'resourceUsed') + '@' + part + '/contextTrack', plain: '' })] : []),
    sp(' '.repeat(barCells - fill - (part ? 1 : 0)), undefined, { bg: 'contextTrack', plain: '' }),
    ...tail];
  // The used figure sits left of the gauge and the mark's figure right of it: "29% ▰▰▰▱▱|▱▱ 75%".
  // The three together are as wide as the model, effort and context group above, whatever the model's name;
  // narrower only where the row would not fit the terminal.
  const usedLabel = money ? dollars(money.spentUsd) + ' ' : (used === null ? '--' : used) + '% ';
  const markLabel = money ? ' ' + dollars(money.markUsd) : mark === null ? '' : ' ' + mark + '%';
  const labels = len(usedLabel) + len(markLabel);
  const above = text(row1);
  // The gauge keeps four cells at least: where the pace would leave it fewer, the pace gives way.
  const gaugeCells = r => Math.min(above, narrow ? width : width - 2 - text(r)) - labels;
  if (!narrow) right = weekForms.find(r => gaugeCells(r) >= 4) ?? weekForms.at(-1) ?? right;
  const cells = Math.max(4, gaugeCells(right));
  const gauge = [sp(usedLabel, 'text', { b: true }), ...weekGauge(cells, used, mark), ...(markLabel ? [sp(markLabel, 'mid')] : [])];
  const row2 = narrow || !right.length ? gauge : [...gauge, { ...right[0], r: true }, ...right.slice(1)];

  // The words stand at the row's end, and the repo and branch are shortened to make room for them.
  const room = width - 2 - text(row1);
  const said = waits.find(t => len(t) <= room);
  let end = narrow ? [] : fitWhere(where, room - (said ? len(said) + len(GAP) : 0));
  if (said) end = [...end, ...(end.length ? [sp(GAP + said, 'needsYou')] : [{ ...sp(said, 'needsYou'), r: true }])];
  const rows = [[...row1, ...end], row2];
  if (narrow && right.length) rows.push(right);
  return rows;
}
