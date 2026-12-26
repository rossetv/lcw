// The LCW card: buildView turns run state into a view, renderCard turns a view into rows. No Node APIs.
import { duration, modelName, family, tokens, pad, padStart, len, clip, clipWord, wrap, resetsIn, dollars } from './format.mjs';
import { isOpenWave } from './banner.mjs';
import { RESET_DROP } from './usage.mjs';
import { glyphs as G, stages as STAGES, thresholds as TH } from './theme.mjs';

const sp = (t, c, o) => ({ t, ...(c ? { c } : {}), ...o });
const DOT = () => sp(' · ', 'dim');
// What each stage does, for a person's first runs.
const GUIDE = { Brainstorm: 'agreeing with you what to build; the one step that needs you', Spec: 'writing down what you agreed; a reviewer reads it cold',
  Plan: 'splitting the work into tasks that can run side by side', Build: 'workers write the code, milestone by milestone; a reviewer checks each one',
  Review: 'fresh reviewers check the work against what you agreed', Ship: 'writing the draft pull request for you',
  Charter: 'agreeing the rules of the sweep with you; the one step that needs you', Hunt: 'probes look for what to fix, area by area; nothing is changed yet' };
// A sweep has its own Ship line: under one pull request at the end a wave opens none.
const SWEEP_GUIDE = { Ship: "landing the wave on the sweep's branch" };
// A sweep's charter, line by line, in the order it is agreed.
const CHARTER = ['goals', 'non-goals', 'anti-goals', 'no-go zones', 'changes', 'proof', 'park', 'stop', 'waves', 'PRs'];
const text = spans => spans.map(s => s.t).join('');
// lcw set stores what it is given, so a list may arrive as one value: one value is a list of one.
const list = x => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]);
// A count from state, where lcw set may have stored anything: not a count is none.
const num = x => Math.max(0, Math.floor(Number(x) || 0));
const HIDDEN = ['completed', 'done', 'failed', 'killed', 'stopped', 'cancelled'];
const SHARE_COLOUR = n => (n >= TH.runShareRedFrom ? 'needsYou' : n >= TH.runShareYellowFrom ? 'caution' : 'mid');
// What the run has used of the weekly limit. It passes 100% where a run goes on over a weekly reset, a second account or a
// reset of the limit, and is said as a share all the same.
const shareText = n => (Math.round(n) < 1 ? '<1%' : '≈ ' + Math.round(n) + '%') + ' of your week';
// On pay-per-token billing the run's share is its own spend.
const runText = usd => (Math.round(usd) < 1 ? '<$1' : '≈ ' + dollars(usd)) + ' this run';
const clock = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

// ---------------------------------------------------------------- view

/** The name a folded wave is kept under: wave numbers start again with each run. */
export const foldKey = (runId, wave) => (runId ?? '') + ':' + wave;
/** The name a folded hunt round's lane is kept under. */
export const roundFoldKey = (runId, round) => foldKey(runId, 'round ' + round);
/** The name the lane that several waiting waves share is kept under once opened: what they wait for tells it from another. */
export const sharedKey = (runId, reason) => foldKey(runId, 'shared ' + reason);

// A figure that moved rolls from the old value to the new one over half a second, fast at first, then settling.
const ROLL_MS = 500;
function rolled(a, now) {
  const x = (now - (a.movedAt ?? -Infinity)) / ROLL_MS;
  if (!Number.isFinite(a.tokens) || !Number.isFinite(a.tokensWas) || !(x >= 0 && x < 1)) return a.tokens;
  return Math.round(a.tokensWas + (a.tokens - a.tokensWas) * (1 - (1 - x) * (1 - x)));
}

// An agent's type as it was launched, without LCW's prefix. A teammate's says nothing of what it is, so it is left out.
const typeOf = t => { const s = String(t ?? '').replace(/\s+/g, ' ').trim().replace(/^lcw:/, ''); return s === 'teammate' ? '' : s; };

function agentTree(agents, now, ui) {
  const live = agents.filter(a => !HIDDEN.includes(a.status));
  const ids = new Set(live.map(a => a.id));
  const nodes = new Map(live.map(a => {
    // Held: its turn has ended, its report given, and it is still listed. Neither it nor one that waits is at work, so neither is quiet.
    const held = !!a.held || (a.heldMs ?? 0) > 0;
    const quiet = a.status === 'waiting' || held ? 0 : (a.quietMs ?? 0);
    return [a.id, {
      id: a.id, type: typeOf(a.type), desc: String(a.description ?? '').replace(/\s+/g, ' ').trim(), model: modelName(a.model), effort: a.effort ?? '',
      tokens: Number.isFinite(a.tokens) ? rolled(a, now) : null,
      spark: Array.isArray(a.spark) ? a.spark : null,
      elapsed: duration(now - (a.startTime ?? now)),
      chip: held ? ((a.heldMs ?? 0) >= TH.agentStalledAfterMinutes * 6e4 ? 'held' : null)
        : quiet >= TH.agentStalledAfterMinutes * 6e4 ? 'stalled' : quiet >= TH.agentQuietAfterMinutes * 6e4 ? 'quiet' : null,
      rest: held ? 'reported' : a.status === 'waiting' ? 'waiting' : null,
      expanded: !!ui.expanded?.[a.id], kids: [], wave: Number.isFinite(a.wave) ? a.wave : null, hunt: a.hunt === true,
    }];
  }));
  const tops = [];
  for (const a of live) {
    const n = nodes.get(a.id);
    (ids.has(a.parentId) ? nodes.get(a.parentId).kids : tops).push(n);
  }
  // An orchestrator waits on its workers, whose rows show the work.
  for (const n of nodes.values()) if (n.kids.length && n.rest === 'waiting') n.rest = null;
  return { tops, count: live.length, inFlight: [...nodes.values()].reduce((s, n) => s + (n.tokens ?? 0), 0) };
}

const count = (list, s) => list.filter(x => x.status === s).length;

function detail(state, stage, sweep) {
  const tasks = state.tasks ?? [];
  const reqs = state.requirements ?? [];
  const sw = state.sweep ?? {};
  if (stage === 'Brainstorm' && state.intent) return { k: 'intent', ...state.intent };
  if (stage === 'Charter') {
    const n = Math.min(CHARTER.length, num(sw.charter));
    return { k: 'intent', label: 'charter', settled: CHARTER.slice(0, n), now: CHARTER[n] ?? '', next: CHARTER.slice(n + 1), questionsOpen: num(sw.open) };
  }
  if (stage === 'Hunt') {
    const h = sw.hunt ?? {};
    const fix = num(h.fix), park = num(h.park), drop = num(h.drop);
    if (fix + park + drop) return { k: 'sorted', fix, park, drop, waves: sweep.queued };
    const done = num(h.hunted), running = num(h.running), left = Math.max(0, num(h.areas) - done - running);
    return done + running + left ? { k: 'hunt', done, running, left, total: done + running + left, findings: num(h.findings) } : null;
  }
  if (stage === 'Spec') return { k: 'blind', ...state.blindReview, spec: state.spec };
  if (stage === 'Plan' && state.plan) return { k: 'plan', ...state.plan };
  if (stage === 'Review' && reqs.length) {
    const failing = reqs.find(r => r.status === 'failing');
    // A partly fixed fix has been reviewed, so it is not to go; only the sweep's fixed count leaves it out.
    const pass = count(reqs, 'pass') + count(reqs, 'partial'), fail = count(reqs, 'failing'), toGo = count(reqs, 'todo');
    return pass + fail + toGo ? { k: 'reqs', label: sweep ? 'fixes' : 'requirements', pass, failing: fail, toGo, total: pass + fail + toGo,
      failingName: failing ? failing.id + ' ' + failing.name : '' } : null;
  }
  if ((stage === 'Build' || stage === 'Ship') && tasks.length) {
    const done = count(tasks, 'done'), running = count(tasks, 'running'), left = count(tasks, 'todo'), parked = count(tasks, 'parked'), dropped = count(tasks, 'dropped');
    return { k: 'tasks', done, running, left, parked, dropped, total: done + running + left + parked + dropped };
  }
  return null;
}

// The stages a wave goes through, which the lanes' tracks stand under.
const WAVE_STAGES = STAGES.sweep.slice(2);

// One open wave as its lane draws it. A wave with a stage of its own carries its own tasks, fixes and plan; a running
// wave with none, as an older run left it, takes the run's. A held wave (shipped, its pull request not yet merged)
// stays at Ship, merging, and its fixes and dropped are already in the sweep's totals.
function waveView(w, i, state, now, held) {
  const own = held || (typeof w.stage === 'string' && w.stage !== '');
  const stage = held ? 'Ship' : own ? w.stage : state.stage ?? '';
  const tasks = (own ? w.tasks : state.tasks) ?? [], reqs = (own ? w.requirements : state.requirements) ?? [], plan = own ? w.plan : state.plan;
  // step: what the wave does once past its stages ("closures", "final checks", "merging"). waiting: it waits on the person.
  const waiting = !!w.waiting, step = held ? 'merging' : w.step ? String(w.step) : '';
  let d = null;
  if (!waiting && !step) {
    if (stage === 'Build') {
      const done = count(tasks, 'done'), running = count(tasks, 'running'), left = count(tasks, 'todo'), parked = count(tasks, 'parked'), dropped = count(tasks, 'dropped');
      d = { k: 'tasks', done, running, left, parked, dropped, total: done + running + left + parked + dropped };
    } else if (stage === 'Review') {
      const pass = count(reqs, 'pass') + count(reqs, 'partial'), failing = count(reqs, 'failing'), toGo = count(reqs, 'todo');
      d = { k: 'reqs', pass, failing, toGo, total: pass + failing + toGo };
    } else if (stage === 'Plan' && plan?.tasks != null) d = { k: 'plan', tasks: plan.tasks, atOnce: plan.atOnce };
  }
  const since = Number(own ? w.stageSince : state.stageSince), waitsAt = Number(w.waitsAt);
  return { n: num(w.n) || i + 1, stage, step, waiting, round: num(w.round), d, since: Number.isFinite(since) ? duration(now - since) : '', at: since, waitsAt,
    unchecked: !!w.unchecked, running: count(tasks, 'running'), passing: held || stage !== 'Ship' ? 0 : count(reqs.filter(r => !/^C\d+$/.test(r.id)), 'pass'), dropped: held ? 0 : num(w.dropped), pr: num(w.pr),
    // Why the wave has no agent at work, as the orchestrator recorded it.
    // A shipped wave's reason with no time on it is an older LCW's, from before the wave shipped.
    waits: typeof w.waits === 'string' && (!held || Number.isFinite(waitsAt)) ? w.waits.trim() : '' };
}

// The lanes of the open waves, in their order. Waves in Ship that wait for the same thing, with no agent at work, share
// one lane: a lane each reads as many things stuck. It stands where the first of them would; a press lists them under it.
function lanesOf(open, ui, runId, now) {
  // Waves with no final checks on record share a lane only with each other, since the lane says so for all of them.
  const reasonOf = w => (w.stage === 'Ship' && w.sits && !w.waiting ? (w.waits || w.step || 'to land') +(w.unchecked ? ' · no final checks' : '') : null);
  const lanes = [];
  for (const w of open) {
    const reason = reasonOf(w), waves = reason === null ? [w] : open.filter(x => reasonOf(x) === reason);
    if (waves.length < 2) lanes.push(w);
    if (waves.length < 2 || waves[0] !== w) continue;
    const at = Math.min(...waves.map(x => x.at).filter(Number.isFinite)), opened = !!ui.opened?.[sharedKey(runId, reason)];
    for (const x of waves) Object.assign(x, { shared: true, tucked: !opened });
    lanes.push({ waves, reason, opened, stage: 'Ship', step: (waves.find(x => x.step === 'merging') ?? w).step, unchecked: w.unchecked, waiting: false, d: null, sits: true,
      waits: w.waits, since: Number.isFinite(at) ? duration(now - at) : '', prs: waves.map(x => x.pr).filter(Boolean) }, ...(opened ? waves : []));
  }
  return lanes;
}

// What a sweep has come to so far, and its open waves: running, or shipped but not yet merged while the charter merges
// as it goes. An open wave counts once it is far enough along: its passing fixes once in Ship, its dropped fixes at once.
function sweepOf(state, now) {
  const s = state.sweep ?? {};
  const waves = Array.isArray(s.waves) ? s.waves : [];
  // A finished run holds no wave open: one whose pull request was left for the person is just a pull request.
  const isOpen = w => state.status !== 'finished' && isOpenWave(state, w);
  const front = waves.find(w => w.status === 'queued');
  const open = waves.flatMap((w, i) => (isOpen(w) ? [waveView(w, i, state, now, w.status !== 'running')] : []));
  return {
    open, huntAge: state.stage === 'Hunt' ? duration(now - (state.stageSince ?? now)) : '',
    next: front ? { n: num(front.n), fixes: num(front.fixes) } : null,
    round: num(s.round), early: state.stage === 'Hunt' && list(s.early).length > 0, shipped: waves.filter(w => w.status === 'shipped' && !isOpen(w)).length, queued: count(waves, 'queued'),
    unchecked: waves.filter(w => w.status === 'shipped' && w.unchecked && !isOpen(w)).length,
    // Stacked, a shipped wave's pull request waits for people, who merge it: it is not done until then.
    stacked: s.prs === 'stacked',
    theirs: s.prs === 'stacked' ? waves.filter(w => w.status === 'shipped' && num(w.pr) && !w.merged).length : 0,
    fixed: num(s.fixed) + open.reduce((n, w) => n + w.passing, 0),
    parked: num(s.parked), dropped: num(s.dropped) + open.reduce((n, w) => n + w.dropped, 0),
    // One pull request at the end is the run's own, not a wave's.
    prs: waves.some(w => num(w.pr)) ? waves.filter(w => num(w.pr)).map(w => ({ number: num(w.pr), merged: !!w.merged }))
      : num(state.pr?.number) ? [{ number: num(state.pr.number), merged: false }] : [],
  };
}

const WEEK_MS = 7 * 24 * 3600 * 1000;
// The run's week figures as of this reading. What the run used of a week that is over is folded into shareBefore, from
// the last figure seen, and the count starts again. A week is over in three ways:
// - its reset time is whole weeks later: the same account's next week, which starts at 0;
// - its reset time is later by anything else: another account's week, which starts wherever this first reading stands,
//   since what that account had used before is not the run's;
// - its reset time is the same and the figure has fallen far: the limit was reset inside the week, and starts at 0.
export function weekOf(state, week) {
  const w = { shareBefore: state.shareBefore ?? 0, weekAtStart: state.weekAtStart ?? null, weekResetsAt: state.weekResetsAt ?? null, weekUsed: state.weekUsed ?? null };
  const next = Date.parse(week?.resetsAt), was = Date.parse(w.weekResetsAt);
  if (!Number.isFinite(next) || next < was) return w;
  const used = Number.isFinite(week.percentUsed) ? week.percentUsed : null;
  const later = next > was, weeks = (next - was) / WEEK_MS;
  const sameAccount = later && Math.abs(weeks - Math.round(weeks)) * WEEK_MS < 60000;
  const limitReset = next === was && used !== null && Number.isFinite(w.weekUsed) && w.weekUsed - used >= RESET_DROP;
  if (later || limitReset) {
    const last = w.weekUsed ?? w.weekAtStart;
    if (Number.isFinite(last) && Number.isFinite(w.weekAtStart)) w.shareBefore += Math.max(0, last - w.weekAtStart);
    w.weekAtStart = later && !sameAccount && used !== null ? used : 0;
    w.weekUsed = null;
  }
  w.weekResetsAt = week.resetsAt;
  if (Number.isFinite(week.percentUsed)) w.weekUsed = Math.max(w.weekUsed ?? 0, week.percentUsed);
  return w;
}

// The run's share of the week in percent, or null when the start figure or the reading is unknown.
export function weekShare(state, week) {
  const w = weekOf(state, week);
  return Number.isFinite(week?.percentUsed) && Number.isFinite(w.weekAtStart) ? w.shareBefore + Math.max(0, week.percentUsed - w.weekAtStart) : null;
}

export function buildView({ state = {}, agents = [], usage = null, gate = null, money = null, quota = null, now = Date.now(), ui = {}, sat = null, longRun = null } = {}) {
  if (quota) {
    money = null;
    gate = null;
  } else if (gate?.unit === 'quota') gate = null;
  else if (gate && gate.unit !== 'usd' && Date.parse(gate.resetsAt) <= now) gate = null;
  const status = state.status ?? 'running';
  const finished = status === 'finished';
  const paused = !finished && (!!gate || status === 'paused' || quota?.hold);
  const open = finished ? [] : state.asks ?? [];
  // An ask that holds nothing (lcw ask --no-wait) turns no frame red: the state row marks it.
  const asks = open.filter(a => !a.nowait).map(a => ({ n: a.n, text: a.text, age: duration(now - (a.at ?? now)), wave: num(a.wave) }));
  const week = quota ? null : usage?.sevenDay ?? null;
  const figure = quota?.status === 'ok' ? quota.percentUsed : week?.percentUsed;
  const resetAt = Date.parse(week?.resetsAt ?? gate?.resetsAt ?? '');
  const stage = state.stage ?? '';
  const shape = state.shape === 'sweep' ? 'sweep' : 'build';
  const sweep = shape === 'sweep' ? sweepOf(state, now) : null;
  // A held agent has given its report: it is listed, but not at work.
  const atWork = new Set(agents.filter(a => !HIDDEN.includes(a.status) && !a.held && Number.isFinite(a.wave)).map(a => a.wave));
  // Since when each wave has had no agent at work, as the mod keeps it: one with none for long and no reason recorded is idle.
  const sitting = sat && sat.run === state.id ? sat.waves ?? {} : {};
  for (const w of sweep?.open ?? []) {
    Object.assign(w, { folded: !!ui.folded?.[foldKey(state.id, w.n)], sits: !atWork.has(w.n) });
    // In Ship the clock of a wave that waits runs from when its reason was recorded: the time before went on something else.
    if (w.stage === 'Ship' && w.sits && w.waits && Number.isFinite(w.waitsAt)) Object.assign(w, { at: w.waitsAt, since: duration(now - w.waitsAt) });
    w.idle = w.sits && !w.waits && now - (Number(sitting[w.n]?.since) || Infinity) >= TH.waveSitsAfterMinutes * 6e4;
  }
  if (sweep) sweep.lanes = lanesOf(sweep.open, ui, state.id, now);
  if (sweep) sweep.huntFolded = !!ui.folded?.[roundFoldKey(state.id, sweep.round)];
  const cur = STAGES[shape].indexOf(stage);
  const guideOf = (sweep && SWEEP_GUIDE[stage]) || GUIDE[stage];
  const reqs = state.requirements ?? [];
  const totals = state.totals ?? {};
  const tree = agentTree(agents, now, ui);
  const share = money ? null : weekShare(state, week);
  // The run's own spend: the finished totals once it is over, else the live figure.
  const runUsd = !money ? null : [finished ? totals.usd : money.runUsd].find(Number.isFinite) ?? null;
  const pausedBy = state.pausedReason !== 'human' && (gate || quota?.hold || state.pausedReason === 'mark') ? 'mark' : 'human';
  return {
    name: state.name ?? state.id ?? '',
    shape,
    stage,
    // How long the run has run, or took once it is finished: the same for a build and a sweep, at whatever stage.
    titleRight: duration((finished ? state.finishedAt ?? now : now) - (state.createdAt ?? state.stageSince ?? now)),
    mode: finished ? 'finished' : paused ? 'paused' : status === 'with-you' ? 'with-you' : status === 'stopped' ? 'stopped' : 'running',
    frame: asks.length ? 'needsYou' : paused ? 'caution' : finished ? 'ok' : 'hairline',
    health: state.health == null ? '' : String(state.health),
    longRun: longRun ? String(longRun) : '',
    // On pay-per-token billing the share is of the cap, which colours it; runUsd is what the row says.
    share: quota ? null : money ? (runUsd === null ? null : Math.round(runUsd / money.capUsd * 100))
      : finished && Number.isFinite(totals.sharePercent) ? totals.sharePercent
      : share === null ? null : Math.round(share),
    runUsd,
    mark: Math.round(state.markPercent ?? (quota ? TH.usageMarkPercent : gate?.markPercent ?? TH.usageMarkPercent)),
    used: Number.isFinite(figure) ? figure : 0,
    // How many times the run went past a rule of LCW's process with --bypass.
    bypasses: num(state.bypasses),
    quota,
    pausedBy,
    resumesIn: !quota && !money && pausedBy === 'mark' && Number.isFinite(resetAt) ? resetsIn((resetAt - now) / 36e5) : '',
    // The pause at a dollar mark: the mark, the figure the hint offers, and the next try. The hint is a tenth of the cap above
    // the mark, or the next step above what is spent (as the mark box offers), so that the run is not paused again at once.
    money: money ? { mark: dollars(money.markUsd), hint: dollars([money.markUsd + money.capUsd / 10, money.capUsd * 0.9, money.capUsd]
      .find(x => x > (Number(money.spentUsd) || 0)) ?? (Number(money.spentUsd) || 0) + money.capUsd / 10),
      retryAt: Number.isFinite(money.retryAt) ? clock(money.retryAt) : '', retried: !!money.retried } : null,
    asks,
    forYou: open.length - asks.length,
    stages: STAGES[shape].map((name, i) => ({ name, st: finished || i < cur ? 'done' : i === cur ? 'now' : 'next' })),
    // A finished sweep's last wave says nothing of the whole sweep.
    detail: finished && sweep ? null : detail(state, stage, sweep),
    sweep,
    // A finished card says what came of the run, not what the stage is doing.
    guide: !finished && state.guide === true && guideOf ? stage + ' · ' + guideOf : '',
    closing: finished ? {
      pass: reqs.filter(r => r.status === 'pass').length, total: reqs.length,
      decisions: state.closing?.decisionsToCheck ?? 0, parked: state.closing?.parked ?? 0, pr: state.pr ?? null,
      agents: totals.agents ?? 0, tokens: totals.tokens ?? 0,
    } : null,
    running: sweep?.open.length ? sweep.open.reduce((n, w) => n + w.running, 0) : count(state.tasks ?? [], 'running'),
    agents: finished ? [] : tree.tops,
    agentCount: finished ? 0 : tree.count,
    inFlight: tree.inFlight,
    moreOpen: !!ui.moreOpen,
  };
}

// ---------------------------------------------------------------- motion (all of it a colour fading, or cells filling)

const level = (c, op) => { const l = Math.round(op * 10) * 10; return l >= 100 ? c : c + '@' + l; };
// 1 at the start of each period, min half way through, back to 1.
const wave = (tick, period, phase, min) => {
  if (tick == null) return 1;
  const x = (((tick + phase) / period) % 1 + 1) % 1;
  return min + (1 - min) * Math.abs(1 - 2 * x);
};
const shimmer = (tick, i) => {
  const t = (((tick - i * 1.4) / 18) % 1 + 1) % 1;
  return t < 0.55 ? 0.6 + 0.4 * Math.max(0, 1 - Math.abs(t - 0.28) / 0.28) : 0.6;
};
// The slow pulse of a card that waits on the person, one value a second: bright, half way, dim, half way.
const BEAT = [1, 0.5, 0, 0.5];
// A colour at its fade's level for the tick. A tick of { beat } is the slow pulse, the same for every fade whatever
// its period, between the fade's own bright and dim levels: its dim level is the lowest the fade reaches at its fast pace.
// With from, the tick where the fade gave way to it (on the same clock, ten to a beat), the pulse starts at the step
// nearest where the fade stood, so the colour does not jump as the pace changes.
const fade = (c, tick, period, phase, min) => {
  if (tick == null || typeof tick !== 'object') return level(c, wave(tick, period, phase, min));
  const dim = Math.round(min * 10) * 10;
  const start = Number.isFinite(tick.from) && period
    ? Math.round(4 * ((((tick.from + phase) / period) % 1 + 1) % 1)) - Math.floor(tick.from / 10) : 0;
  const l = dim + (100 - dim) * BEAT[(((tick.beat + start) % BEAT.length) + BEAT.length) % BEAT.length];
  return l >= 100 ? c : c + '@' + l;
};

// Segments [count, glyph, colour, kind]; on first draw (small tick) cells appear three to a tick. The slow pulse has
// no first draw to fill: its cells are all there.
function bar(segs, tick) {
  let revealed = tick == null || typeof tick === 'object' ? Infinity : tick * 3;
  const out = [];
  for (const [n, ch, c, kind] of segs) {
    if (n <= 0) continue;
    const shown = Math.max(0, Math.min(n, Math.floor(revealed)));
    revealed -= n;
    if (tick != null && kind === 'shimmer') {
      for (let i = 0; i < n; i++) out.push(sp(i < shown ? ch : ' ', typeof tick === 'object' ? fade(c, tick, 0, 0, 0.6) : level(c, shimmer(tick, i))));
    } else if (tick != null && kind === 'pulse') {
      out.push(sp(ch.repeat(shown) + ' '.repeat(n - shown), fade(c, tick, 14, 0, 0.35)));
    } else out.push(sp(ch.repeat(shown) + ' '.repeat(n - shown), c));
  }
  return out;
}

// ---------------------------------------------------------------- rows


const groups = (l, r = []) => [...l, ...r.map((s, i) => (i ? s : { ...s, r: true }))];
const stageMark = (name, st) => (st === 'done' ? [sp(G.stageDone + ' ', 'ok'), sp(name, 'mid')]
  : st === 'now' ? [sp(G.stageNow + ' ', 'accent', { b: true }), sp(name, 'text', { b: true })] : [sp(G.stageNext + ' ' + name, 'dim')]);
// Where the strip is too wide for room the stages done give way from the left, after a "…", so the one the run is at stays.
// An early round says so beside the stage it is at, as its lane does.
function stageRow(v, room = Infinity) {
  const now = v.stages.findIndex(s => s.st === 'now');
  const marks = v.stages.map((s, i) => [...stageMark(s.name, s.st), ...(i === now && v.sweep?.early ? [DOT(), sp('early', 'dim')] : [])]);
  const row = from => [...(from ? [sp('…', 'dim')] : []), ...marks.slice(from).flatMap((m, i) => [...(i || from ? [sp('  ', 'dim')] : []), ...m])];
  let from = 0;
  while (from < now && len(text(row(from))) > room) from++;
  return row(from);
}

// The counts that are not zero, each as [its name in d, its span].
const parts = (d, of) => of.filter(([k]) => d[k]).map(([k, c, t = k]) => [k, sp(d[k] + ' ' + t, c)]);
const taskParts = d => parts(d, [['done', 'text'], ['running', 'accent'], ['left', 'mid'], ['parked', 'caution'], ['dropped', 'mid']]);
// Spans joined by dim dots.
const dotted = parts => parts.flatMap((p, i) => (i ? [DOT(), p] : [p]));
const counts = d => dotted(taskParts(d).map(p => p[1]));
// A label, a bar of at most `most` cells and its counts, in room cells. The bar gives up cells, down to BAR_LEAST,
// before a count goes; the counts go in the order `go` names them, a dim "…" telling they went. Once a count has gone
// the bar stays at BAR_LEAST, so it never grows as the card narrows.
const BAR_LEAST = 8;
function barRow(label, barOf, most, counted, go, room) {
  for (let k = 0; ; k++) {
    const kept = counted.filter(([key]) => !go.slice(0, k).includes(key)).map(p => p[1]);
    const tail = [...dotted(kept), ...(kept.length < counted.length ? [sp(kept.length ? ' …' : '…', 'dim')] : [])];
    const cells = Math.min(kept.length < counted.length ? BAR_LEAST : most, room - len(text(label)) - (tail.length ? 2 + len(text(tail)) : 0));
    if (cells >= BAR_LEAST || k >= go.length) return [...label, ...barOf(Math.max(1, cells)), ...(tail.length ? [sp('  ', 'dim'), ...tail] : [])];
  }
}
function share3(d, cells) {
  const done = Math.round(cells * d.done / d.total);
  const run = d.running ? Math.max(1, Math.round(cells * d.running / d.total)) : 0;
  return [done, Math.min(run, cells - done)];
}
// What tasks are counted to: all while any is running or left, then the done ones, as parked and dropped are never built.
const toBuild = d => (d.running || d.left ? d.total : d.done);
// A tasks bar: done, running, and the rest empty; a count of nothing draws its cells empty, never as finished.
function tasksBar(d, cells, tick) {
  const [done, run] = toBuild(d) ? share3({ ...d, total: toBuild(d) }, cells) : [0, 0];
  return bar([[done, G.barOn, 'ok'], [run, G.barOn, 'accent', 'shimmer'], [cells - done - run, G.barOff, 'dim']], tick);
}

function detailRows(v, tick, narrow, width = Infinity) {
  const d = v.detail;
  if (!d) return [];
  if (d.k === 'tasks') {
    if (narrow) return [tasksBar(d, 16, tick), counts(d)];
    return [barRow([sp('tasks ', 'dim')], cells => tasksBar(d, cells, tick), 24, taskParts(d), ['dropped', 'left', 'done', 'running', 'parked'], width)];
  }
  if (narrow) return [];
  if (d.k === 'reqs') {
    // The failing count is the last to go: it is what the run is working on.
    const left = barRow([sp(d.label + ' ', 'dim')], cells => waveBar(d, cells, tick), 20,
      parts(d, [['pass', 'text'], ['failing', 'caution'], ['toGo', 'mid', 'to go']]), ['toGo', 'pass', 'failing'], width);
    // The failing requirement's name gives way, so the bar and the counts beside it stay whole.
    const room = width - len(text(left)) - 2 - len('failing: ');
    return [groups(left, d.failingName && room >= 6 ? [sp('failing: ', 'dim'), sp(clipWords(d.failingName, room), 'text', { clip: true })] : [])];
  }
  if (d.k === 'intent') {
    const items = [
      ...list(d.settled).map(t => [sp(G.stageDone + ' ', 'ok'), sp(String(t), 'mid')]),
      ...(d.now ? [[sp(G.stageNow + ' ', 'accent', { b: true }), sp(String(d.now), 'text', { b: true })]] : []),
      ...list(d.next).map(t => [sp(G.stageNext + ' ' + t, 'dim')]),
    ];
    const q = d.questionsOpen;
    const right = q ? [sp(q + (q === 1 ? ' question open' : ' questions open'), 'text')] : [];
    // The line being asked always stays: where the row is too wide the oldest settled give way after a "…" beside the label,
    // then the ones not reached yet after a "…" at the end.
    const now = d.now ? list(d.settled).length : items.length - 1;
    const row = (from, to) => [sp((d.label ?? 'intent') + '  ', 'dim'), ...(from ? [sp('…  ', 'dim')] : []),
      ...items.slice(from, to).flatMap((it, i) => (i ? [sp('  ', 'dim'), ...it] : it)), ...(to < items.length ? [sp('  …', 'dim')] : [])];
    const room = width - (right.length ? len(text(right)) + 2 : 0);
    let from = 0, to = items.length;
    while (from < now && len(text(row(from, to))) > room) from++;
    while (to > now + 1 && len(text(row(from, to))) > room) to--;
    let r = row(from, to);
    // Where even that is too wide, one "…" after the line being asked stands for all that went.
    if (len(text(r)) > room && (from || to < items.length)) r = [sp((d.label ?? 'intent') + '  ', 'dim'), ...items[now], sp(' …', 'dim')];
    return items.length || q ? [groups(r, right)] : [];
  }
  if (d.k === 'hunt') {
    const right = [sp(d.findings + (d.findings === 1 ? ' finding' : ' findings') + ' so far', 'text')];
    return [groups(barRow([sp('areas ', 'dim')], cells => huntBar(d, cells, tick), 24, parts(d, [['done', 'text', 'hunted'], ['running', 'accent'], ['left', 'mid']]),
      ['left', 'running', 'done'], width - len(text(right)) - 2), right)];
  }
  if (d.k === 'sorted') {
    const c = [d.fix && sp(d.fix + ' to fix', 'text'), d.park && sp(d.park + ' parked', 'caution'), d.drop && sp(d.drop + ' dropped', 'mid')].filter(Boolean);
    return [groups([sp('findings  ', 'dim'), ...dotted(c)], d.waves ? [sp(d.waves + (d.waves === 1 ? ' wave' : ' waves') + ' queued', 'text')] : [])];
  }
  if (d.k === 'blind') {
    const done = list(d.done), s = d.spec ?? {};
    const nums = [s.requirements > 0 && sp(s.requirements + ' requirements', 'text'), s.scenarios > 0 && sp(s.scenarios + ' scenarios', 'text')].filter(Boolean);
    if (!done.length && !d.now && !nums.length) return [];
    // form 0: each reviewer by name, what it caught and "reviewing" after the one at work; 1: without "reviewing", and
    // what the last of them caught may be cut short (caught); 2: without what they caught; 3: the reviewers' numbers alone.
    const row = (form, caught) => {
      const name = n => (form < 3 ? 'reviewer ' : '') + n, l = [sp('blind review  ', 'dim')];
      done.forEach((r, i) => {
        l.push(sp(G.stageDone + ' ', 'ok'), sp(name(r.reviewer), 'mid'));
        if (r.caught && form < 2) l.push(sp(' · ' + (i === last ? caught ?? r.caught : r.caught), 'dim'));
        l.push(sp('  ', 'dim'));
      });
      if (d.now) l.push(sp(G.stageNow, fade('accent', tick, 26, 0, 0.55), { b: true }), sp(' ', 'accent', { b: true }),
        sp(name(d.now.reviewer), 'text', { b: true }), ...(form ? [] : [sp(' reviewing', 'dim')]));
      else if (l.length > 1) l.pop();
      return l;
    };
    const last = done.map(r => !!r.caught).lastIndexOf(true), caught = String(done[last]?.caught ?? '');
    // The reviewers give up their words before the label or the figures go; then the scenarios go, then the requirements.
    for (const right of [nums, nums.slice(0, 1), []]) {
      const room = width - (right.length ? len(text(dotted(right))) + 2 : 0);
      for (let form = 0; form < 4; form++) {
        const over = len(text(row(form))) - room;
        if (over <= 0) return [groups(row(form), dotted(right))];
        // Cut after a whole word of it, or not at all.
        const c = form !== 1 || last < 0 ? '' : clipWords(caught, len(caught) - over);
        if (/[^\s…]/.test(c) && /^[\s,;:.]/.test(caught.slice(c.length - 1))) return [groups(row(1, c), dotted(right))];
      }
    }
    return [row(3)];
  }
  if (d.k === 'plan') {
    const first = [...(d.tasks > 0 ? [sp(d.tasks + (d.tasks === 1 ? ' task' : ' tasks'), 'text')] : []), ...(d.atOnce ? [sp('up to ' + d.atOnce + ' at once', 'text')] : [])];
    const out = first.length ? [first.flatMap((p, i) => (i ? [DOT(), p] : [p]))] : [];
    const models = Object.entries(d.models ?? {});
    if (models.length) out.push([sp('models ', 'dim'), ...models.flatMap(([m, n], i) => [...(i ? [DOT()] : []), sp(m + ' ' + n, family(m) ?? 'mid')])]);
    return out;
  }
  return [];
}

const ASK_KEEPS = 24;
// Text wrapped to width, unless that leaves a word alone on its last row: then in as many rows, as narrow as keeps them.
function evenWrap(t, width) {
  const rows = wrap(t, width);
  if (rows.length < 2 || rows.at(-1).includes(' ')) return rows;
  for (let w = Math.ceil(len(t) / rows.length); w < width; w++) if (wrap(t, w).length <= rows.length) return wrap(t, w);
  return rows;
}
// inBox: the numbers of the asks the answer box above shows, whose text the card leaves to it.
function askRows(v, width, narrow, tick, inBox = []) {
  if (!v.asks.length) return [];
  const one = v.asks.length === 1;
  // The wave an ask is about is said only where the row has room for it as well.
  const about = a => (a.wave ? 'wave ' + a.wave : '');
  const head = [sp(G.needsYou, fade('needsYou', tick, 14, 0, 0.35), { b: true }),
    sp(' needs you' + (one ? '' : ' · ' + v.asks.length), 'needsYou', { b: true }), ...(one ? [sp(' · ' + v.asks[0].age, 'dim')] : [])];
  if (one && about(v.asks[0]) && len(text(head)) + 3 + len(about(v.asks[0])) <= width) head.push(sp(' · ' + about(v.asks[0]), 'dim'));
  const asks = v.asks.filter(a => !inBox.includes(a.n));
  if (!asks.length) return [head];
  if (narrow) return [head, [sp(clipWords(asks[0].text, width), 'text', { clip: true })]];
  if (one) return [head, ...evenWrap(asks[0].text, Math.min(70, width)).map(t => [sp(t, 'text', { clip: true })]),
    [sp('answer in plain words below', 'dim')]];
  // Every row names its wave, the question cut a little more for it, or none does: where some question would keep
  // fewer than ASK_KEEPS cells.
  const room = a => width - len(a.n) - 2 - len(a.age) - 3;
  const tagged = asks.every(a => !about(a) || room(a) - len(about(a)) - 3 >= ASK_KEEPS);
  return [head, ...asks.map(a => {
    const tag = tagged && about(a) ? about(a) + ' · ' : '';
    return groups([sp(String(a.n), 'text', { b: true }), sp('  ' + clipWords(a.text, room(a) - len(tag)), 'text', { clip: true })], [sp(tag + a.age, 'dim')]);
  }),
    // The example goes whole where it does not fit, and the hint ends before it.
    len('answer in plain words below, e.g. “1 yes, 2 UTC”') <= width ? [sp('answer in plain words below, e.g. ', 'dim'), sp('“1 yes, 2 UTC”', 'text')]
      : [sp('answer in plain words below', 'dim')]];
}

// Only recorded merges establish a PR's state; the others may have changed since shipping.
function sweepPrs(prs, stacked) {
  const span = l => '#' + l[0].number + (l.length > 1 ? ' to #' + l.at(-1).number : '');
  const unknown = prs.filter(p => !p.merged), merged = prs.length - unknown.length;
  const one = prs.length === 1;
  if (!merged) return [sp(' · ' + (one ? 'PR: ' : 'PRs: '), 'text'), sp(span(prs), 'text', { b: true })];
  if (!unknown.length) return [sp(' · ' + merged + (one ? ' PR merged' : ' PRs merged') + (stacked ? ' by people, ' : ', '), 'text'), sp(span(prs), 'text', { b: true }),
    ...(stacked ? [] : [sp(', as your charter allows', 'text')])];
  return [sp(' · ' + merged + (merged === 1 ? ' PR merged · ' : ' PRs merged · ') + (unknown.length === 1 ? 'PR: ' : 'PRs: '), 'text'), sp(span(unknown), 'text', { b: true })];
}

// How many of the words fit in room cells, a space between each.
function wordsIn(words, room) {
  let n = 0, used = 0;
  while (n < words.length && used + (n ? 1 : 0) + len(words[n]) <= room) used += (n ? 1 : 0) + len(words[n++]);
  return n;
}

// The long run's line goes under the health sentence, in from the mark as the sentence is.
// On a narrow card it takes a second row, and only what a second cannot hold is cut.
const longRows = (v, inner) => {
  if (!v.longRun || (v.mode !== 'running' && v.mode !== 'with-you')) return [];
  const [first, ...rest] = wrap(v.longRun, inner - 2);
  return [first, rest.join(' ')].filter(Boolean).map(t => [sp('  ' + t, 'dim', { clip: true })]);
};

function stateRows(v, narrow, tick, hideMarkHint, inner = Infinity, oneRow = false) {
  const shareR = v.quota ? [sp(v.quota.status === 'ok' ? Math.round(v.quota.percentUsed) + '% of week · ' + v.mark + '% mark' : 'quota ' + v.quota.status, v.quota.hold ? 'caution' : 'mid')]
    : v.share === null ? [] : [sp(v.runUsd === null ? shareText(v.share) : runText(v.runUsd), SHARE_COLOUR(v.share))];
  const health = narrow ? v.health.split(' · ')[0] : v.health;
  const forYou = v.forYou ? [sp(G.needsYou + ' ' + v.forYou + (v.forYou === 1 ? ' thing' : ' things') + ' for you', 'Fable', { b: true })] : [];
  const mk = (g, c, period, min) => sp(g, fade(c, tick, period, 0, min), { b: true });
  if (v.mode === 'finished') {
    const c = v.closing, pr = c.pr, s = v.sweep;
    const l = [sp(G.finished, 'ok', { b: true }), sp(' finished', 'ok', { b: true })];
    if (s?.prs.length) l.push(...sweepPrs(s.prs, s.stacked));
    // the URL as plain text: a terminal with no OSC 8 links prints it after a link's label, past the row's width
    else if (pr?.number || pr?.url) l.push(sp(' · PR: ', 'text'), sp(pr.url || '#' + pr.number, 'text', { b: true, clip: true }));
    else if (pr?.branch) l.push(sp(' · branch ' + pr.branch + ' is ready for your review', 'text', { clip: true }));
    if (narrow) return [l];
    if (s) {
      const came = dotted([sp(s.fixed + ' fixed', 'mid'), s.parked ? sp(s.parked + ' parked for you, in parked.md', 'text', { clip: true }) : sp('nothing parked', 'mid'),
        ...(s.dropped ? [sp(s.dropped + ' dropped', 'mid')] : [])]);
      // What is cut from a short row comes from the totals before this count: it says code may have landed untested.
      const tail = s.unchecked ? [DOT(), sp(s.unchecked + ' with no final checks', 'caution')] : [];
      return [l, tail.length ? [...cut(came, len(text(came)) + len(text(tail)) - inner), ...tail] : came];
    }
    const parts = [];
    if (c.total) parts.push(sp(c.pass + ' of ' + c.total + ' requirements pass', 'mid'));
    parts.push(c.decisions ? sp(c.decisions + (c.decisions === 1 ? ' decision' : ' decisions') + ' for you to check', 'text', { clip: true }) : sp('no decisions to check', 'mid'));
    parts.push(c.parked ? sp(c.parked + ' parked', 'caution') : sp('nothing parked', 'mid'));
    return [l, parts.flatMap((p, i) => (i ? [DOT(), p] : [p]))];
  }
  if (v.mode === 'paused') {
    const byMark = v.pausedBy === 'mark';
    const unavailable = v.quota && (v.quota.status !== 'ok' || v.quota.blocked);
    const quotaState = v.quota?.blocked ? 'refused' : v.quota?.status;
    const label = !byMark ? ' paused by you' + (unavailable ? ' · quota ' + quotaState : '')
      : unavailable ? ' paused · quota ' + quotaState : ' paused at your ' + (v.money?.mark ?? v.mark + '%') + ' mark';
    const l = [mk(G.paused, 'caution', 28, 0.35), sp(label, 'caution', { b: true, clip: true }), ...(forYou.length ? [DOT(), ...forYou] : [])];
    if (narrow) return [l];
    // At a 100% mark there is no higher mark to offer.
    // A dollar mark can go past the cap, so its hint is always offered.
    const hint = byMark && unavailable ? [sp('waiting for a fresh quota reading · your mark stays unchanged', 'dim', { clip: true })]
      : hideMarkHint && byMark ? []
      : byMark && !v.money && ((v.mark ?? TH.usageMarkPercent) >= 100 || v.used >= 100) ? []
      : byMark
      ? [sp('say ', 'dim'), sp('“run up to ' + (v.money?.hint ?? ([(v.mark ?? TH.usageMarkPercent) + 10, 90].find(p => p > v.used && p > (v.mark ?? TH.usageMarkPercent) && p < 100) ?? 100) + '%') + '”', 'text'), sp(' to carry on now', 'dim')]
      : [sp('say ', 'dim'), sp('“carry on”', 'text'), sp(' to resume', 'dim')];
    const back = !byMark || !v.money?.retryAt ? [] : [sp((v.money.retried ? 'still over · tries again at ' : 'resumes at ') + v.money.retryAt, 'text')];
    return [groups(l, v.money ? back : v.resumesIn ? [sp('resumes in ' + v.resumesIn, 'text')] : []),
      [sp('nothing new starts · ' + (v.running === 1 ? 'the running task finishes and merges first'
        : v.running ? 'the ' + v.running + ' running tasks finish and merge first' : 'no task is running'), 'dim', { clip: true })], ...(hint.length ? [hint] : [])];
  }
  if (v.mode === 'stopped') return [[sp('■ stopped', 'dim')]];
  const dot = [sp(G.running, fade('ok', tick, 14, 0, 0.35)), sp(' ', 'ok')];
  // A running run with words of its own is the dot and the words: the word "running" would only take their room.
  const more = !!health || forYou.length > 0;
  // Beside the share, where its row has room for them: the bypasses, the first to go.
  const bypass = v.bypasses ? [sp(v.bypasses + (v.bypasses === 1 ? ' bypass' : ' bypasses'), 'dim')] : [];
  const rights = [bypass, []].map(x => dotted([...x, ...shareR]));
  const state = v.mode === 'with-you' ? [mk(G.withYou, 'accent', 32, 0.55), sp(' with you', 'accent', { b: true }), ...(more ? [DOT()] : [])]
    : more ? dot : [...dot, sp('running', 'text')];
  // The dot between the mark and the words goes with the words: a first row that holds none of them has none.
  const l = [...state, ...forYou], between = forYou.length ? [DOT()] : [], said = t => [...between, sp(t, 'insight', { clip: true })];
  if (narrow) return [health ? [...l, ...said(health)] : l];
  const first = health ? [...l, ...said(health)] : l;
  const right = rights.find(r => len(text(first)) + (r.length ? len(text(r)) + 2 : 0) <= inner) ?? shareR;
  if (!health) return [groups(l, right)];
  // The run's words take a second row where the first has no room for them all, under where the first begins;
  // what two rows cannot hold is cut where every row too wide is.
  const room = inner - len(text(l)) - len(text(between)) - (shareR.length ? len(text(shareR)) + 2 : 0);
  if (oneRow || len(health) <= room) return [groups(first, right)];
  // The share keeps the top right; the words split over two rows never leave one word alone on the second.
  const words = health.trim().split(/\s+/), fit = wordsIn(words, room), under = len(text(state));
  const n = fit > 1 && words.length - fit === 1 ? fit - 1 : fit;
  const top = [...l, ...(n ? said(words.slice(0, n).join(' ')) : [])], rest = [sp(' '.repeat(under)), sp(words.slice(n).join(' '), 'insight', { clip: true })];
  // The bypasses go beside the share where its row has room for them, else on the second row where that has.
  const onTop = bypass.length && len(text(top)) + len(text(rights[0])) + 2 <= inner;
  const below = bypass.length && !onTop && len(text(rest)) + len(text(bypass)) + 2 <= inner;
  return [groups(top, onTop ? rights[0] : shareR), below ? groups(rest, bypass) : rest];
}

// ---- agents

// What a row says of the model: its name, and with words 2 the effort straight after it.
const modelSaid = (n, words) => (words ? [n.model, words > 1 ? n.effort : ''].filter(Boolean).join(' ') : '');

// What an agent did over its last eight 20-second spans, oldest on the left: a bar as tall as the tokens it
// gained in that span, against the most any agent shown gained in one. A span with nothing is the lowest bar, and
// spans not yet sampled are dim. Without samples (the card drawn by the status line) the cells stay dim.
const SPARK = '▁▂▃▄▅▆▇█', SPARK_W = 8;
// A worker's glyph: red stalled, amber quiet or long reported, still while it waits or has reported, else pulsing.
const workerColour = (n, tick, phase) => (n.chip === 'stalled' ? 'needsYou' : n.chip ? 'caution' : n.rest ? 'mid' : fade('accent', tick, 26, phase, 0.55));
function sparkline(n, most) {
  // An agent not at work says why in the sparkline's place.
  if (n.rest) return [sp(pad(n.rest, SPARK_W), 'dim')];
  const s = (n.spark ?? []).slice(-SPARK_W), c = n.chip === 'stalled' ? 'needsYou' : n.chip === 'quiet' ? 'caution' : 'accent';
  // On a square-root scale, so one large read does not flatten every other span to the floor.
  const cells = s.map(v => (v > 0 ? SPARK[Math.max(1, Math.min(7, Math.round(7 * Math.sqrt(v / most))))] : SPARK[0]));
  return [sp(SPARK[0].repeat(SPARK_W - s.length), 'dim'), sp(cells.join(''), c)].filter(x => x.t);
}

// The type stands straight before the task. Where the row is short a type over TYPE_W cells keeps its words up to the
// last hyphen that fits, "requirements…", or is cut there where it has none.
const TYPE_W = 15, TYPE_SEP = ' · ';
function typeSaid(t, whole) {
  if (whole || len(t) <= TYPE_W) return t;
  const at = clip(t, TYPE_W).lastIndexOf('-');
  return at > 0 ? t.slice(0, at) + '…' : clip(t, TYPE_W);
}

function agentRow(n, depth, base, idx, tick, maxTok, descCol, words, indent, chipW, types) {
  const orch = n.kids.length > 0;
  const view = { id: 'view:' + n.id };
  const caret = sp((n.expanded ? G.expanded : G.collapsed) + ' ', 'accent', { id: 'toggle:' + n.id });
  const before = orch ? [sp(' '.repeat(indent + 2 * depth)), caret] : [sp(' '.repeat(indent + base + 2 * depth))];
  const glyph = orch
    ? sp(G.orchestrator, fade('accent', tick, 26, idx * 4.2, 0.55), { b: true, ...view })
    : sp(G.worker, workerColour(n, tick, idx * 4.2), view);
  const button = [glyph, sp(' ', 'accent', view)];
  const w = descCol - len(text(before)) - len(text(button));
  const type = types && n.type ? typeSaid(n.type, types > 1) : '';
  const lead = type ? [sp(type, 'dim', view), ...(n.desc ? [sp(TYPE_SEP, 'dim', view)] : [])] : [];
  const taskW = w - len(text(lead));
  const left = [...before, ...button, ...lead, sp(pad(clipWords(n.desc, taskW - 1), taskW), 'text', { b: orch, ...view }),
    ...(words && n.model ? [sp(n.model, family(n.model) ?? 'mid')] : []), ...(words > 1 && n.effort ? [sp((n.model ? ' ' : '') + n.effort, 'dim')] : [])];
  return groups(left, agentRight(n, tick, maxTok, chipW));
}

const chipText = n => ' ' + G.warn + ' ' + n.elapsed + ' ';
// The sparkline and the token figure, or a dash where the figure would stand, then the elapsed time or the chip, in a
// column chipW wide: as wide as the widest chip listed, so a chip of an hour or more moves no other figure.
function agentRight(n, tick, maxTok, chipW = 8) {
  if (n.tokens === null) return [sp(padStart('—', SPARK_W + 6), 'dim'), sp(padStart(n.elapsed, chipW), 'dim')];
  const right = [...sparkline(n, maxTok), sp(padStart(tokens(n.tokens), 6), 'text')];
  if (!n.chip) return [...right, sp(padStart(n.elapsed, chipW), 'dim')];
  const t = chipText(n);
  // The chip's words are the card's background colour, so its fill dims no lower than keeps them readable.
  return [...right, sp(' '.repeat(Math.max(0, chipW - len(t)))),
    sp(t, 'bg', { b: true, bg: n.chip === 'stalled' ? fade('needsYou', tick, 14, 0, 0.7) : 'caution' })];
}

function narrowAgent(n, width, tick) {
  const view = { id: 'view:' + n.id };
  const meta = [n.effort, ...(n.tokens === null ? [] : [tokens(n.tokens)]), n.rest, n.chip ? G.warn + ' ' + n.elapsed : n.elapsed].filter(Boolean);
  return [
    [sp(G.worker, workerColour(n, tick, 0), view), sp(' ', 'accent', view),
      sp(clipWords(n.desc, width - 2), 'text', view)],
    [sp('  '), sp(family(n.model) ?? n.model, family(n.model) ?? 'mid'), sp(' · ' + meta.join(' · '), n.chip ? (n.chip === 'stalled' ? 'needsYou' : 'caution') : 'dim')],
  ];
}

// The agents under one, to any depth.
const below = n => n.kids.reduce((s, k) => s + 1 + below(k), 0);

// Entries are {rows, weight}: weight is how many agents the entry stands for if it is dropped.
function agentEntries(v, tops = v.agents) {
  const entries = [];
  let hidden = 0;
  const walk = (n, depth) => {
    entries.push({ n, depth, weight: 1 });
    if (!n.kids.length) return;
    if (!(n.expanded || v.moreOpen)) { hidden += below(n); return; }
    const shown = v.moreOpen ? n.kids : n.kids.slice(0, 3);
    shown.forEach(k => walk(k, depth + 1));
    if (shown.length < n.kids.length) entries.push({ more: n.kids.length - shown.length, depth: depth + 1, weight: n.kids.length - shown.length });
  };
  tops.forEach(n => walk(n, 0));
  return { entries, hidden };
}

// Under a wave's lane its agents stand in from the edge, by enough to read as the wave's own and no more.
const UNDER_LANE = 2;

// The agents' rows, group by group: each group is { wave, tops }, a wave's own agents or, with wave null, the rest.
// One budget of rows holds for them all, and so do the columns, so every row lines up whichever group it is in. Where
// the rows do not all fit, the fullest group gives up its last one first, the later group on a tie, so no wave's agents
// go while another's fill the card. Returns each group's rows by its wave, and under null the rest with the row that
// says how many agents are out of sight.
function placeAgents(v, opts, budget, list) {
  const more = { id: 'more' };
  const any = (nodes) => nodes.some(n => n.kids.length || any(n.kids));
  // Room for an orchestrator's caret, where one is listed: a folded wave's agents take none.
  const base = any(list.flatMap(g => g.tops)) ? 2 : 0;
  const parts = list.map(g => ({ ...g, ...agentEntries(v, g.tops) }));
  let hidden = parts.reduce((s, g) => s + g.hidden, 0);
  const shown = () => parts.reduce((s, g) => s + g.entries.length, 0);
  const moreRow = () => hidden > 0 || v.moreOpen;
  while (shown() + (moreRow() ? 1 : 0) > budget && shown()) {
    const fullest = parts.reduce((a, g) => (g.entries.length >= a.entries.length ? g : a));
    hidden += fullest.entries.pop().weight;
  }
  const entries = parts.flatMap(g => g.entries);
  const maxTok = Math.max(1, ...entries.flatMap(e => e.n?.spark ?? []));
  // The description takes all the room there is, so the model and effort stand just left of the widest right part.
  const chipW = Math.max(8, ...entries.filter(e => e.n?.chip).map(e => len(chipText(e.n))));
  const right = Math.max(0, ...entries.filter(e => e.n).map(e => len(text(agentRight(e.n, opts.tick, maxTok, chipW)))));
  // Where the description would get under 20 cells the effort word goes, then the model, whole, so none is cut short;
  // with neither, the description takes what room is left, so the row fits and keeps its first words.
  const room = opts.width - (opts.frame ? 4 : 0) - right - 2;
  const widest = whole => Math.max(0, ...entries.filter(e => e.n?.type).map(e => len(typeSaid(e.n.type, whole) + TYPE_SEP)));
  // The model and effort take the width of the widest such pair listed, so the task has every cell they leave.
  const modelW = words => Math.max(0, ...entries.filter(e => e.n).map(e => len(modelSaid(e.n, words))));
  const leaves = (words, types) => room - modelW(words) - (types ? widest(types > 1) : 0) >= 20;
  // The effort goes, then the end of a long type, then the model, then the type: from there the rows are as without types.
  const [words, types] = [[2, 2], [1, 2], [1, 1], [0, 1], [2, 0], [1, 0]].find(([w, t]) => leaves(w, t)) ?? [0, 0];
  const descCol = room - modelW(words);
  const placed = new Map();
  let i = 0;
  for (const g of parts) {
    const indent = g.wave == null ? 0 : UNDER_LANE;
    const workersRow = e => {
      const label = [sp(G.collapsed + ' ', 'accent', more), sp(e.more + (e.more === 1 ? ' more agent' : ' more agents'), 'mid', more)];
      return [sp(' '.repeat(indent + base + 2 * e.depth)), ...label];
    };
    placed.set(g.wave, g.entries.map(e => e.more ? workersRow(e) : agentRow(e.n, e.depth, base, i++, opts.tick, maxTok, descCol, words, indent, chipW, types)));
  }
  if (moreRow() && budget >= 1) {
    const flight = v.inFlight > 0 ? [sp(tokens(v.inFlight) + ' tokens in flight', 'dim')] : [];
    placed.set(null, [...(placed.get(null) ?? []), groups(v.moreOpen
      ? [sp(G.expanded + ' ', 'accent'), sp('fewer agents', 'mid', more)]
      : [sp(G.collapsed + ' ', 'accent'), sp(hidden + (hidden === 1 ? ' more agent' : ' more agents'), 'mid', more)], flight)]);
  }
  return placed;
}

function agentSection(v, opts, narrow, budget) {
  if (!v.agents.length) return [];
  if (narrow) {
    const rest = v.agentCount - 1;
    return [...narrowAgent(v.agents[0], opts.width, opts.tick), ...(rest > 0 ? [[sp(G.collapsed + ' ', 'accent'), sp(rest + ' more', 'mid', { id: 'more' })]] : [])];
  }
  return placeAgents(v, opts, budget, [{ wave: null, tops: v.agents }]).get(null) ?? [];
}

// A hunt round's probe, as the round's lane lists it: an agent marked hunt that is of no open wave, while the round has a lane.
const probeOf = (v, a) => a.hunt && !!huntOf(v) && !v.sweep.open.some(w => w.n === a.wave);
// Whether an agent stands under a lane that is folded, or in a shared one that is not opened.
const foldedAway = (v, a) => (probeOf(v, a) ? v.sweep.huntFolded : v.sweep.open.some(w => w.n === a.wave && (w.folded || w.tucked)));

// A sweep's agents by where they are listed: each open wave's own under its lane, in the lanes' order, a hunt round's
// probes under its lane, then the rest (a deploy, an agent whose wave is not known or has shipped) in the list beneath.
function agentsByLane(v, opts, budget) {
  const open = v.sweep.open.map(w => w.n), shown = v.sweep.lanes.filter(w => !w.waves && !w.folded).map(w => w.n);
  const list = [...shown.map(n => ({ wave: n, tops: v.agents.filter(a => a.wave === n) })),
    ...(v.sweep.huntFolded ? [] : [{ wave: 'hunt', tops: v.agents.filter(a => probeOf(v, a)) }]),
    { wave: null, tops: v.agents.filter(a => !open.includes(a.wave) && !probeOf(v, a)) }];
  return placeAgents(v, opts, budget, list.filter(g => g.tops.length || g.wave == null));
}

function totalsRow(v) {
  const c = v.closing, s = v.sweep;
  const parts = [...(s ? [sp(s.round + (s.round === 1 ? ' round' : ' rounds'), 'mid'), sp(s.shipped + (s.shipped === 1 ? ' wave' : ' waves'), 'mid')] : []),
    sp(c.agents + ' agents', 'mid'), sp(tokens(c.tokens) + ' tokens', 'mid')];
  if (v.share !== null) parts.push(sp(v.runUsd === null ? shareText(v.share) : runText(v.runUsd), 'mid'));
  return [dotted(parts)];
}

// ---- a sweep's waves

const most = (list, of) => Math.max(0, ...list.map(of));
// The sweep's waves as cells, one for each, at most so many: done, open, queued. While waves are queued a cell stays
// empty, or with no colour the strip reads as all done.
function waveCells(s, tick, atMost) {
  const n = s.shipped + s.open.length + s.queued, cells = Math.min(n, atMost), room = cells - (s.queued && cells > 1 ? 1 : 0);
  const [d, r] = share3({ done: s.shipped, running: s.open.length, total: n }, cells), run = Math.min(r, room), done = Math.min(d, room - run);
  // of the done cells, those of waves that wait for people to merge them
  const wait = s.theirs ? Math.min(done, Math.max(1, Math.round(done * s.theirs / s.shipped))) : 0;
  return bar([[done - wait, G.barOn, 'ok'], [wait, G.barOn, 'caution'], [run, G.barOn, 'accent', 'shimmer'], [cells - done - run, G.barOff, 'dim']], tick);
}
// "in progress", not "running": a wave that waits on its final checks or on the person is open and not running.
const waveCounts = (s, theirs, open = true) => [s.shipped > s.theirs && [s.shipped - s.theirs, 'done', 'text'], s.theirs && [s.theirs, theirs, 'caution'], open && s.open.length && [s.open.length, 'in progress', 'accent'],
  s.queued && [s.queued, 'queued', 'mid']].filter(Boolean);
const countSpans = counts => dotted(counts.map(([k, t, c]) => sp(k + ' ' + t, c)));
// The waiting waves are said in full only where the row then holds every count and total whole, after `lead`.
function theirsWords(s, lead, open, inner) {
  const full = 'for people to merge', whole = totalsOf(s);
  return len(text(lead)) + 2 + len(text(countSpans(waveCounts(s, full, open)))) + (whole.length ? 2 + len(text(whole)) : 0) <= inner ? full : 'to merge';
}
// The wave that starts next and the fixes it holds: kept only where the row has room for it with all else whole.
const nextOf = s => (s.next ? [DOT(), sp('next: wave ' + s.next.n + (s.next.fixes ? ', ' + s.next.fixes + (s.next.fixes === 1 ? ' fix' : ' fixes') : ''), 'dim')] : []);
// What the sweep has come to, each only when not zero; `less` names the ones to leave out.
const totalsOf = (s, less = []) => dotted([!less.includes('round') && s.round && sp('round ' + s.round, 'text'), !less.includes('fixed') && s.fixed && sp(s.fixed + ' fixed', 'text'),
  !less.includes('parked') && s.parked && sp(s.parked + ' parked', 'caution'), !less.includes('dropped') && s.dropped && sp(s.dropped + ' dropped', 'mid'),
  !less.includes('unchecked') && s.unchecked && sp(s.unchecked + ' with no final checks', 'caution')].filter(Boolean));
// Where the row is short the totals give way: the dropped first, then the round, then the parked. What gave way is told
// by a dim "…" after what is left, or alone where nothing is (`lone`: not when the counts beside it already end in one).
function totalsFor(s, room, lone = true) {
  const go = ['dropped', 'round', 'parked', 'fixed', 'unchecked'], whole = totalsOf(s);
  if (len(text(whole)) <= room) return whole;
  for (let k = 1; k <= go.length; k++) {
    const t = totalsOf(s, go.slice(0, k)), out = t.length ? [...t, sp(' …', 'dim')] : lone ? [sp('…', 'dim')] : [];
    if (len(text(out)) <= room) return out;
  }
  return [];
}

// Whether the totals chosen for a row say what they left out: they are whole, end in "…", or sit beside counts that do.
// A lone "…" says it too, but only `bare` accepts it: a part and its "…" is worth a shorter strip or fewer counts.
const totalsTold = (s, t, lone, bare = false) => !lone || len(text(t)) === len(text(totalsOf(s))) || (text(t).endsWith('…') && (bare || t.length > 1));

// The waves row: its label, the waves as cells, how many are done, in progress and queued, and on the right what the sweep
// has come to. With open waves it is also the lanes' heading (laneRows), and gives way to the room it is given.
function wavesRow(v, tick, label = 6, inner = Infinity, atMost = 24) {
  const s = v.sweep, n = s.shipped + s.open.length + s.queued, name = sp(pad('waves', label), 'dim');
  if (!n) return groups([name, sp('none queued yet', 'dim')], totalsFor(s, inner - len(pad('waves', label) + 'none queued yet') - 2));
  // Where the counts do not fit, whole ones go and never a word is cut: the in progress count first, then the queued, then the done.
  const head = [name, ...waveCells(s, tick, atMost)];
  const theirs = theirsWords(s, head, true, inner), all = waveCounts(s, theirs);
  const whole = totalsOf(s), next = [...head, sp('  ', 'dim'), ...countSpans(all), ...nextOf(s)];
  if (s.next && len(text(next)) + (whole.length ? 2 + len(text(whole)) : 0) <= inner) return groups(next, whole);
  const lefts = [[], ['in progress'], ['in progress', 'queued'], ['in progress', 'queued', 'done'], ['in progress', 'queued', 'done', theirs]].map(less => {
    const counts = all.filter(c => !less.includes(c[1]));
    const lost = counts.length < all.length ? [sp(counts.length ? ' …' : '  …', 'dim')] : [];
    return counts.length || !less.length ? [...head, sp('  ', 'dim'), ...countSpans(counts), ...lost] : [...head, ...lost];
  });
  // The counts that leave room to tell what the totals dropped are kept before the ones that do not.
  const totalsOn = l => { const lone = !text(l).endsWith('…'); return { t: totalsFor(s, inner - len(text(l)) - 2, lone), lone }; };
  const fitting = lefts.filter(l => len(text(l)) <= inner);
  const toldBy = bare => l => { const { t, lone } = totalsOn(l); return totalsTold(s, t, lone, bare); };
  const left = fitting.find(toldBy(false)) ?? fitting.find(toldBy(true)) ?? fitting[0] ?? head;
  return groups(left, totalsOn(left).t);
}

// The hunt of a new round can start while the last waves are still open: it gets a lane of its own.
// Before any area is recorded it is a hunt of none: an empty track, starting.
const huntOf = v => (v.stage !== 'Hunt' ? null : v.detail && (v.detail.k === 'hunt' || v.detail.k === 'sorted') ? v.detail
  : { k: 'hunt', done: 0, running: 0, left: 0, total: 0, findings: 0 });
// A count of nothing draws its cells empty, never as finished.
const emptyBar = cells => [sp(G.barOff.repeat(cells), 'dim')];
function huntBar(d, cells, tick) {
  if (d.k !== 'hunt') return bar([[cells, G.barOn, 'ok']], tick);
  if (!d.total) return emptyBar(cells);
  const [done, run] = share3(d, cells);
  return bar([[done, G.barOn, 'ok'], [run, G.barOn, 'accent', 'shimmer'], [cells - done - run, G.barOff, 'dim']], tick);
}

// A wave's progress as cells: tasks done and running, or fixes passing and failing.
function waveBar(d, cells, tick) {
  if (d.k === 'tasks') return tasksBar(d, cells, tick);
  if (!d.total) return emptyBar(cells);
  const fail = d.failing ? Math.min(cells, Math.max(1, Math.round(cells * d.failing / d.total))) : 0, pass = Math.min(Math.round(cells * d.pass / d.total), cells - fail);
  return bar([[pass, G.barOn, 'ok'], [fail, G.barOn, 'caution', 'pulse'], [cells - pass - fail, G.barOff, 'dim']], tick);
}

// ---- the lanes: under the heading, a track for each open wave

const waveName = w => (w.waves ? w.waves.length + ' waves' : 'wave ' + w.n);
// A round entered while a wave was short of Ship: if it finds nothing to fix, one more round follows.
const EARLY = "can't end the sweep";
const roundName = v => 'round ' + v.sweep.round;
// The label column: "waves", "wave 1", "round 2", each two cells clear of what follows. The number is what the eye looks for, so it is lit.
const labelCells = v => Math.max(len('waves'), most(v.sweep.lanes, w => len(waveName(w))), huntOf(v) ? len(roundName(v)) : 0) + 2;
const nameLabel = (kind, n, L, o) => [sp(kind + ' ', 'dim', o), sp(pad(String(n), L - kind.length - 1), 'text', o)];
const laneLabel = (w, L, o) => (w.waves ? [sp(String(w.waves.length), 'text', o), sp(pad(' waves', L - len(String(w.waves.length))), 'dim', o)] : nameLabel('wave', w.n, L, o));
// How many agents stand under a wave, the workers of its orchestrators too.
const agentsOf = (v, wave) => v.agents.filter(a => (wave === 'hunt' ? probeOf(v, a) : a.wave === wave)).reduce((s, a) => s + 1 + below(a), 0);

// What a lane says after its track. A wave at work has a figure, n of m, with its noun and verb, then what else is
// worth a word: tasks running, a built wave's review still to come, a fix failing, a later review round ("review 2", apart from the sweep's rounds). A lane not at work says what it waits for.
// A wave at merging has mostly not begun to: it waits for its pull request's checks, so "merging" would read as stuck.
const briefStep = w => (w.step === 'merging' ? 'to merge' : w.step.replace('final ', ''));
function sayOf(v, w) {
  if (!w) {
    const d = huntOf(v);
    if (d.k === 'hunt' && !d.total) return { words: [sp('starting', 'text')], brief: [sp('starting', 'text')] };
    return d.k !== 'hunt' ? { words: dotted([d.fix && sp(d.fix + ' to fix', 'text'), d.park && sp(d.park + ' parked', 'caution'), d.drop && sp(d.drop + ' dropped', 'mid')].filter(Boolean)),
      brief: [sp(d.fix + ' to fix', 'text')] }
      : { n: d.done, m: d.total, noun: d.total === 1 ? 'area' : 'areas', verb: 'hunted',
        more: [...(d.running ? [[d.running, 'running', 'accent']] : []), [d.findings, (d.findings === 1 ? 'finding' : 'findings') + ' so far', 'text']] };
  }
  if (w.waiting) return { waiting: true };
  const none = w.unchecked ? [DOT(), sp('no final checks', 'caution')] : [];
  if (w.step) return { words: [sp(w.step === 'merging' ? 'waiting to merge' : w.step, 'text'), ...none], brief: w.unchecked ? [sp('no final checks', 'caution')] : [sp(briefStep(w), 'text')],
    extra: w.step === 'merging' ? (w.prs ?? [w.pr]).filter(Boolean).map(n => sp(' #' + n, 'dim')) : [] };
  if (w.stage === 'Ship') return { words: [sp('about to land', 'dim')], brief: [sp('to land', 'dim')] };
  const d = w.d;
  if (!d || (d.k !== 'plan' && !d.total)) return { words: [], brief: [] };
  // With no task running or left the wave is built and still in Build: a check or a take-in stands between it and its review.
  // Parked tasks are named, as the person decides them, and stay as long as a failing fix does.
  if (d.k === 'tasks') {
    const parked = d.parked ? [[d.parked, 'parked', 'caution', true]] : [];
    if (!toBuild(d)) return { words: parked.map(([n, t, c]) => sp(n + ' ' + t, c)), brief: parked.map(([n, t, c]) => sp(n + ' ' + t, c)) };
    return { n: d.done, m: toBuild(d), noun: toBuild(d) === 1 ? 'task' : 'tasks', verb: 'done',
      more: d.running ? [[d.running, 'running', 'accent'], ...parked] : d.left ? parked : [...parked, [null, 'review next', 'dim']] };
  }
  if (d.k === 'reqs') return { n: d.pass, m: d.total, ...(d.total === 1 ? { noun: 'fix', verb: 'passes' } : { noun: 'fixes', verb: 'pass' }),
    more: [...(d.failing ? [[d.failing, 'failing', 'caution', true]] : []), ...(w.round > 1 ? [[null, 'review ' + w.round, 'mid']] : [])] };
  const planned = d.tasks > 0 ? [sp(d.tasks + (d.tasks === 1 ? ' task' : ' tasks'), 'text')] : [];
  return { words: dotted([...planned, ...(d.atOnce ? [sp('up to ' + d.atOnce + ' at once', 'text')] : [])]), brief: planned };
}
// The figures stand in columns down the lanes: every number right-aligned, the words under one another.
// form 0: "18 of 23 fixes pass · 1 failing · review 2". 1: without the noun. 2: without what follows but a failing fix,
// the last to go. 3: the verb alone. 4: the figure alone. keep: at form 1, how many of what follows stay, a failing fix always among them.
const moreOf = (s, form, keep = Infinity) => (form < 2 ? s.more.filter((m, i) => i < keep || m[3]) : form === 2 ? s.more.filter(m => m[3]) : []);
function sayColumns(says, form, keep) {
  const figs = says.filter(s => s.m != null), words = s => (form === 0 ? s.noun + ' ' + s.verb : s.verb);
  const more = figs.map(s => moreOf(s, form, keep));
  return { words, n: most(figs, s => len(s.n)), m: most(figs, s => len(s.m)),
    w: most(figs.filter((s, i) => more[i].length), s => len(words(s))), x: most(more.filter(m => m[0]?.[0] != null), m => len(m[0][0])) };
}
function saySpans(s, form, col) {
  if (s.waiting) return [sp(G.needsYou + ' ', 'needsYou', { b: true }), sp(form < 2 ? 'waits on your answer' : 'waits on you', 'needsYou')];
  if (s.m == null) return form < 3 ? s.words : s.brief;
  const fig = [sp(padStart(s.n, col.n) + ' of ' + padStart(s.m, col.m), 'text')];
  const more = moreOf(s, form, col.keep), lost = more.length < s.more.length ? [sp(' …', 'dim')] : [];
  if (form === 4) return [...fig, ...lost];
  const w = col.words(s);
  return [...fig, sp(' ' + (more.length ? pad(w, col.w) : w), 'mid'),
    ...more.flatMap(([n, t, c], i) => [DOT(), sp((n == null ? '' : (i ? String(n) : padStart(n, col.x)) + ' ') + t, c)]), ...lost];
}

// A wave's track: a segment under each stage's name in the heading, as wide as the name with its mark. Full and
// green where the wave is past the stage, filled as far as its tasks or fixes have come where it stands, empty ahead.
function laneTrack(w, tick, cellsOf) {
  const cur = WAVE_STAGES.indexOf(w.stage);
  return WAVE_STAGES.flatMap((name, i) => {
    const cells = cellsOf(name);
    const seg = i < cur ? bar([[cells, G.barOn, 'ok']], tick) : i > cur ? emptyBar(cells)
      : w.waiting ? [sp(G.barOn.repeat(cells), 'needsYou')] : !w.step && w.d && w.d.k !== 'plan' ? waveBar(w.d, cells, tick)
      : bar([[cells, G.barOn, 'accent', 'pulse']], tick);
    return [...(i ? [sp(cellsOf.gap, 'dim')] : []), ...seg];
  });
}
// Between the tracks and what the lanes say: four cells, so the heading's counts do not read as one more stage.
const GUTTER = '    ';
// The cells a wave's arrow takes before its name, kept clear on the rows that have none.
const ARROW = '  ';
function laneRows(v, tick, inner) {
  const s = v.sweep, open = s.open, list = s.lanes, hunt = huntOf(v), L = labelCells(v);
  // The heading: the wave's four stages, marked as the stage row marks them. A stage every open wave is past is done.
  const first = Math.min(...open.map(w => WAVE_STAGES.indexOf(w.stage)));
  const heads = WAVE_STAGES.flatMap((name, i) => [...(i ? [sp('  ', 'dim')] : []), ...stageMark(name, open.some(w => w.stage === name) ? 'now' : i < first ? 'done' : 'next')]);
  const cellsOf = Object.assign(name => len(name) + 2, { gap: '  ' }), across = len(text(heads));
  // A wave is a button with an arrow before its name, down while its agents are listed and to the side once a press
  // has folded them away; a folded lane says how many it holds.
  const lanes = [...list.map(w => {
    const agents = (w.waves ?? [w]).reduce((n, x) => n + agentsOf(v, x.n), 0), fold = { id: w.waves ? 'shared:' + w.reason : 'wave:' + w.n };
    const closed = w.waves ? !w.opened : w.folded;
    return { label: [sp((closed ? G.collapsed : G.expanded) + ' ', 'accent', fold), ...laneLabel(w, L, fold)],
      track: laneTrack(w, tick, cellsOf), say: sayOf(v, w), since: w.since,
      held: closed && agents ? [sp(agents + (agents === 1 ? ' agent' : ' agents'), 'mid', fold)] : [] };
  }),
    // The hunt's lane: its name where a wave's first segment stands, and one bar across the rest. With probes at work
    // it is a button as a wave's lane is, and folds them away.
    ...(hunt ? [(() => {
      // "early" stands in the bar's room, so it shows wherever the lane does; why it matters, only where the row has room.
      const agents = agentsOf(v, 'hunt'), fold = { id: 'round:' + s.round }, early = s.early ? [DOT(), sp('early', 'dim')] : [];
      return { label: [agents ? sp((s.huntFolded ? G.collapsed : G.expanded) + ' ', 'accent', fold) : sp(ARROW), ...nameLabel('round', s.round, L, agents ? fold : undefined)],
        say: { ...sayOf(v, null), extra: s.early ? [DOT(), sp(EARLY, 'dim')] : [] }, since: s.huntAge, held: s.huntFolded && agents ? [sp(agents + (agents === 1 ? ' agent' : ' agents'), 'mid', fold)] : [],
        track: [sp(G.stageNow + ' ', 'accent', { b: true }), sp('Hunt', 'text', { b: true }), ...early, sp('  ', 'dim'), ...huntBar(hunt, across - len('Hunt') - 4 - len(text(early)), tick)] };
    })()] : [])];
  const sinceW = most(lanes, l => len(l.since));
  // extra: what the lane says beyond its form, kept only where its row has room for it at the form every lane fits, with none of its other words gone.
  const row = (l, [form, keep], extra = false) => {
    const whole = !l.say.more || moreOf(l.say, form, keep).length === l.say.more.length;
    const col = { ...sayColumns(lanes.map(x => x.say), form, keep), keep };
    const said = [...saySpans(l.say, form, col), ...(extra && whole ? l.say.extra ?? [] : [])];
    // The count of a folded wave's agents stands in one column, left of the times.
    const right = l.held?.length ? [...l.held, sp('  ' + padStart(l.since, sinceW), 'dim')] : l.since ? [sp(l.since, 'dim')] : [];
    return groups([...l.label, ...l.track, ...(said.length ? [sp(GUTTER, 'dim'), ...said] : [])], right);
  };
  const label = [sp(ARROW), sp(pad('waves', L), 'dim'), ...heads], room = inner - len(text(label)) - GUTTER.length;
  // Every lane says its figure in one form, so the words stand in one column: at form 1 the words after the verb go
  // one by one before the verb's own form 2 takes them all.
  const form = room < 1 ? undefined : [[0], [1], [1, 2], [1, 1], [2], [3], [4]].find(f => lanes.every(l => len(text(row(l, f))) + 2 <= inner));
  // The heading is the waves row too: a cell for each wave, how many are done and queued (the lanes show the open
  // ones), and the sweep's totals on the right. Where the row is short the totals give way (totalsFor), then cells of
  // the strip, as many as the counts leave room for; the gutter before them stays, without which they read as one more stage.
  // Then the stages' names go, which the tracks under them carry on, before the counts.
  const headingAt = inner => {
    const plain = [sp(ARROW), sp(pad('waves', L), 'dim')], staged = [...label, sp(GUTTER, 'dim')];
    const all = s.shipped + open.length + s.queued;
    const counts = countSpans(waveCounts(s, theirsWords(s, [...staged, ...waveCells(s, tick, Math.min(24, all))], false, inner), false));
    const free = lead => inner - len(text(lead)) - (counts.length ? len(text(counts)) + 2 : 0);
    const head = (lead, totals, cells, after = counts.length ? [sp('  ', 'dim'), ...counts] : []) =>
      groups([...lead, ...waveCells(s, tick, Math.max(1, cells)), ...after], totals);
    const fits = r => len(text(r)) + (r.some(x => x.r) ? 2 : 0) <= inner;
    // lost: three cells given up, from the strip to make room for a total and its "…", or from the room the strip may
    // take to keep room for a "…" alone after the counts. Fewer than three cells, or than the waves where there are fewer,
    // are too few to show how far the sweep has come.
    const shrunk = (lead, lost, weak = false) => {
      const cells = weak ? Math.min(24, all, free(lead) - lost) : Math.min(24, all, free(lead)) - lost, bare = head(lead, [], cells);
      if (cells < Math.min(3, all) || !fits(bare)) return null;
      const t = totalsFor(s, inner - len(text(bare)) - 2);
      return totalsTold(s, t, true, weak) ? head(lead, t, cells) : null;
    };
    const next = s.next && head(staged, totalsOf(s), Math.min(24, all, free(staged)), [...(counts.length ? [sp('  ', 'dim'), ...counts] : []), ...nextOf(s)]);
    return (next && fits(next) ? next : null) ?? [staged, plain].reduce((h, lead) => h
      ?? shrunk(lead, 0) ?? shrunk(lead, 3) ?? shrunk(lead, 0, true) ?? shrunk(lead, 3, true), null)
      ?? head(staged, [], Math.min(24, all, inner - len(text(staged)) - 3), [sp('  …', 'dim')]);
  };
  // Too narrow for the heading and its tracks, at about 60 columns: the waves row, and the lanes of the narrow layout.
  // Its strip is no longer than that of the narrowest heading, or the bar would grow as the card narrows.
  if (form === undefined) {
    const narrowest = Math.max(len(text(label)) + GUTTER.length + 1, ...lanes.map(l => len(text(row(l, [4]))) + 2));
    const cells = text(headingAt(narrowest)).replace(/[^▰▱]/g, '').length;
    return [wavesRow(v, tick, L, inner, cells), ...narrowLanes(v, tick, inner)];
  }
  // wide: each wave has a row of its own under the heading, in the lanes' order, where its agents can be listed.
  // A wave with no agent at work says why under its lane, where its agents would stand. under: the wave whose agents
  // go beneath each row, null for a row that takes none.
  const rows = [headingAt(inner)], under = [null];
  lanes.forEach((l, i) => {
    const w = list[i];
    const r = row(l, form, true);
    rows.push(len(text(r)) + 2 <= inner ? r : row(l, form));
    under.push(!w ? 'hunt' : w.waves ? null : w.n);
    if ((w?.waits || w?.idle) && w.sits && !w.folded && !w.waiting && !w.shared) {
      rows.push([sp(' '.repeat(UNDER_LANE)), ...(w.waits ? [sp('waits: ', 'dim'), sp(w.waits, 'mid', { clip: true })] : [sp('no agent at work', 'dim')])]);
      under.push(null);
    }
  });
  return Object.assign(rows, { wide: true, under });
}
// Narrow: no room for the heading, so each lane ends in the name of the stage it stands at. Three cells a stage.
function narrowLanes(v, tick, inner) {
  const s = v.sweep, hunt = huntOf(v), L = labelCells(v), cellsOf = Object.assign(() => 3, { gap: ' ' });
  return [...s.lanes.map(w => [...laneLabel(w, L), ...laneTrack(w, tick, cellsOf), sp('  ', 'dim'),
    ...(w.waiting ? [sp(G.needsYou + ' ', 'needsYou', { b: true }), sp('waiting', 'needsYou')] : w.unchecked ? [sp('no final checks', 'caution')] : w.step ? [sp(briefStep(w), 'text')] : [sp(w.stage, 'text', { b: true })])]),
  ...(hunt ? [(() => {
    const r = [...nameLabel('round', s.round, L), ...huntBar(hunt, 4 * 3 + 3, tick), sp('  ', 'dim'), sp('Hunt', 'text', { b: true })];
    return s.early && len(text(r)) + len(' · early') <= inner ? [...r, DOT(), sp('early', 'dim')] : r;
  })()] : [])];
}

// ---------------------------------------------------------------- card



// Text clipped to w cells after its last whole word, where that gives up WORD_GIVE cells at most, and otherwise inside
// the word; never with a comma, stop or slash before the "…", nor a word one or two letters short, which reads as misspelt.
const WORD_GIVE = 5;
function clipWords(t, w) {
  // A stop or slash stays in kept, which tells whether the cut came at a word's end; bare drops it below.
  const c = clip(t, w).replace(/[\s·›…]+…$/, '…'), kept = c.slice(0, -1);
  if (!c.endsWith('…')) return c;
  const bare = s => s.replace(/[\s·›,;:./'’]+$/, '');
  const at = /^\s?$/.test(t[kept.length] ?? ' ') ? kept.length : kept.search(/\s\S*$/);
  // before: the words kept less what ends them, but for a slash, which bare drops and the give does not count.
  const before = at > 0 ? kept.slice(0, at).replace(/[\s·›,;:.'’]+$/, '') : '', head = bare(before);
  // short: the letters of the word cut that the cut leaves out. One or two are worth two more cells of give, or else
  // the word loses three, where it keeps two.
  const short = /[\p{L}\p{N}]$/u.test(kept) ? t.slice(kept.length).match(/^[\p{L}\p{N}]*/u)[0].length : 0, near = short > 0 && short <= 2;
  if (head && len(kept) - len(before) <= WORD_GIVE + (near ? 2 : 0)) return head + '…';
  const inside = bare(kept), word = inside.slice(at + 1);
  return (near && word.length >= 5 - short ? bare(inside.slice(0, short - 3)) : near && head ? head : inside) + '…';
}

// Spans less n cells from their end. A span is given up whole, unless it is free text marked clip, which is cut as clipWords
// cuts it. A cut that drops whole spans leaves no separator dangling and puts a "…" in their place, as a cut inside
// a span does; the row stays within the width the cut asked for.
function cut(spans, n) {
  const out = [...spans], room = len(text(spans)) - n;
  let lost = false;
  while (n > 0 && out.length) {
    const s = out.pop(), k = len(s.t);
    if (k > n) {
      const c = s.clip ? clipWords(s.t, k - n) : '…';
      // A clip that keeps only separators and the "…" counts as the whole span lost.
      if (/^[\s·›]*…$/.test(c)) { lost = true; n = k; } else out.push({ ...s, t: c });
    } else if (s.t.trim()) lost = true;
    n -= k;
  }
  if (n < 0 || !lost) return out;
  const trim = () => {
    while (out.length && /^[\s·›…,;:.]*$/.test(out.at(-1).t)) out.pop();
    if (out.length) out.push({ ...out.at(-1), t: out.pop().t.replace(/[\s·›…,;:.]+$/, '') });
  };
  trim();
  if (!out.length || len(text(out)) < room) return [...out, sp('…', 'dim')];
  // No cell is left for the "…", so it takes the place of the last one, or of the whole span that ends the row.
  const last = out.pop();
  if (last.clip) return [...out, { ...last, t: clipWords(last.t.replace(/[\s·›…,;:.]+$/, '') + '…', len(last.t)) }];
  trim();
  return [...out, ...(out.length || room > 0 ? [sp('…', 'dim')] : [])];
}

// A row wider than the card loses the end of its left group; the right group stays, cut only if it alone is too wide.
function fit(row, inner) {
  const k = row.findIndex(s => s.r);
  const l = k < 0 ? row : row.slice(0, k), r = k < 0 ? [] : row.slice(k);
  const w = spans => len(text(spans));
  const right = w(r) > inner - 2 ? cut(r, w(r) - (inner - 2)) : r;
  const over = w(l) - (inner - (right.length ? w(right) + 2 : 0));
  return over > 0 ? [...cut(l, over), ...right] : [...l, ...right];
}

const kind = v => (v.shape === 'sweep' ? 'LCW Sweep · ' : 'LCW Build · ');
const titleSpans = v => [sp(G.mark + ' ', 'accent'), sp(kind(v), 'dim'), sp(v.name, 'text', { b: true, clip: true })];

export function renderCard(v, opts = {}) {
  const width = opts.width ?? 100;
  const narrow = width < TH.narrowBelowColumns;
  const framed = !!opts.frame && !narrow;
  // tick: the step in 100 ms units while work is in flight; beat: the second, while the run waits on the person;
  // beatFrom: the tick at which the fade last drawn gave way to the beat.
  const tick = opts.tick ?? (opts.beat == null ? undefined : { beat: opts.beat, from: opts.beatFrom });
  const inner = framed ? width - 4 : width;
  const o = { ...opts, width, frame: framed };

  // While a wave is open the waves row is the stage heading and each open wave has a lane in place of the stage and detail rows.
  const lanes = v.sweep?.open.length > 0 && v.mode !== 'finished';
  const title = narrow
    ? [groups([sp(G.mark + ' ', 'accent'), sp(v.name, 'text', { b: true, clip: true }), ...(lanes ? [] : [sp(' ' + G.stageNow + ' ', 'accent', { b: true }), sp(v.stage, 'text')])],
      lanes ? [sp('waves ', 'dim'), ...waveCells(v.sweep, tick, 12)] : [])]
    : framed ? [] : [groups(titleSpans(v), v.titleRight ? [sp(v.titleRight, 'dim')] : [])];
  // Otherwise a sweep's waves stand above its stages once the charter is agreed, until it is finished.
  const waves = v.sweep && v.mode !== 'finished' && v.stage !== 'Charter' ? [wavesRow(v, tick, 6, inner)] : [];
  // Whether the lanes are drawn with a row for each wave: only then can a wave's agents stand under it.
  let wide = false, under = [];
  const stageSection = guide => {
    const stages = stageRow(v, inner), why = v.sweep?.early && len(text(stages)) + 2 + len(EARLY) <= inner;
    if (!lanes) return [...waves, why ? groups(stages, [sp(EARLY, 'dim')]) : stages, ...(guide && v.guide ? [[sp(v.guide, 'dim', { clip: true })]] : []), ...detailRows(v, tick, false, inner)];
    const rows = laneRows(v, tick, inner);
    wide = !!rows.wide;
    under = rows.under ?? [];
    return rows;
  };
  const stated = (narrow, ...rest) => [...stateRows(v, narrow, tick, opts.hideMarkHint, ...rest), ...longRows(v, inner)];
  const build = (guide, one) => narrow
    ? [[...title, ...askRows(v, inner, true, tick, opts.asksInBox), ...stated(true),
      ...(lanes ? narrowLanes(v, tick, inner) : detailRows(v, tick, true, inner))]]
    : [
      [...title, ...(v.asks.length ? askRows(v, inner, false, tick, opts.asksInBox) : stated(false, inner, one))],
      ...(v.asks.length ? [stated(false, inner, one)] : []),
      stageSection(guide),
    ];
  const layout = (guide, one) => {
    const sections = build(guide, one);
    if (!narrow && v.closing) sections.push(totalsRow(v));
    sections.forEach((s, i) => { sections[i] = s.map(r => fit(r, inner)); });
    const fixed = sections.reduce((n, s) => n + s.length, 0) + (framed ? sections.length + 2 : 0);
    return { sections, fixed };
  };
  // The stage line is the first row to go: it stays only when the whole card fits with it.
  const fits = opts.maxRows == null || !v.guide || narrow || (() => {
    const l = layout(true);
    return l.fixed + (v.closing ? 0 : agentSection(v, o, narrow, Infinity).length) <= opts.maxRows;
  })();
  let { sections, fixed } = layout(fits);
  let budget = opts.maxRows == null ? Infinity : opts.maxRows - fixed;
  // Where there is no room to say how many agents the card holds, the run's words give up their second row for it,
  // then the rules between the sections: the one above the stages or the lanes first, which have a heading of their
  // own, then the others from the top. Always as far as they go, so the card never gets shorter as its room grows.
  const least = framed ? 0 : 1;
  // A folded wave's agents are listed all the same beneath lanes too narrow to have rows of their own.
  const listable = lanes && wide ? v.agents.some(a => !foldedAway(v, a)) : v.agents.length > 0;
  let rulesGone = 0;
  if (budget < least && listable && !narrow && !v.closing) {
    ({ sections, fixed } = layout(fits, true));
    budget = opts.maxRows - fixed;
    rulesGone = framed ? Math.max(0, Math.min(sections.length - 1, least - budget)) : 0;
    budget += rulesGone;
    // Where even that leaves no row to say, one rule stays: the card is as tall as where it can say, so it does not shrink as its room grows.
    if (budget < least && rulesGone) { rulesGone--; budget--; }
  }
  // A sweep's lanes take each wave's agents under them; the lanes are the last section, and under says which wave's go beneath each of its rows.
  // With no room left for the agents and the rule above them, the rule goes: one row is left for the agent or for the
  // count of those out of sight, and it joins the last section, so a card with agents always lists some.
  const bare = framed && budget === 0 && !v.closing;
  const room = bare ? 1 : budget;
  let byLane = lanes && wide && !narrow && !v.closing && v.agents.some(a => a.wave != null || probeOf(v, a)) ? agentsByLane(v, o, room) : null;
  // The budget keeps a rule for a list beneath the lanes; where every agent stands under its lane and none is left out, that list is not drawn.
  if (byLane && framed && !bare && v.agents.every(a => probeOf(v, a) || v.sweep.open.some(w => w.n === a.wave))) {
    const all = agentsByLane(v, o, budget + 1);
    if (!all.get(null)?.length) byLane = all;
  }
  if (byLane) {
    const at = sections.length - 1;
    sections[at] = sections[at].flatMap((r, i) => [r, ...(under[i] == null ? [] : byLane.get(under[i]) ?? []).map(x => fit(x, inner))]);
  }
  const agents = v.closing ? [] : byLane ? byLane.get(null) ?? [] : agentSection(v, o, narrow, room);
  if (agents.length) {
    if (bare) sections.at(-1).push(...agents.map(r => fit(r, inner)));
    else sections.push(agents.map(r => fit(r, inner)));
  }
  if (!framed) return sections.flat();

  const b = v.frame === 'needsYou' ? fade('needsYou', tick, 28, 0, 0.45) : v.frame;
  const edge = (l, r) => [sp(l + '─'.repeat(width - 2) + r, b)];
  const rule = edge('├', '┤');
  const rows = [];
  const t = titleSpans({ ...v, name: clipWord(v.name, width - 9 - len(G.mark + ' ' + kind(v)) - len(v.titleRight)) });
  const fill = Math.max(1, width - 8 - len(text(t)) - len(v.titleRight));
  rows.push([sp('╭─ ', b), ...t, sp(' ' + '─'.repeat(fill) + ' ', b), sp(v.titleRight, 'dim'), sp(' ─╮', b)]);
  const stagesAt = v.asks.length ? 2 : 1;
  const gone = new Set([...new Set([stagesAt, ...sections.keys()])].filter(i => i > 0).slice(0, rulesGone));
  sections.forEach((sec, i) => {
    if (i > 0 && !gone.has(i)) rows.push(rule);
    // A row with a right group keeps it, the border joining it; any other row is padded to the border here.
    for (const r of sec) {
      rows.push(r.some(s => s.r) ? [sp('│ ', b), ...r, sp(' │', b)]
        : [sp('│ ', b), ...r, sp(' '.repeat(Math.max(0, inner - len(text(r)))) + ' │', b)]);
    }
  });
  rows.push(edge('╰', '╯'));
  return rows;
}
