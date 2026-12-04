// CPU 時間の数え方: the recorded seconds as a tape of who had the CPU, measured either by the timer's clock (what
// the kernel charges) or by instructions (what the CPU did), with the Task Manager's 1-second window laid on it.
// The window is counted with the Task Manager's own formula and set beside the picture of what it really showed;
// the lens below opens one tick to show where the clock's 256 units went.
const D = JSON.parse(document.getElementById('page-data').textContent);
const T = D.data['trace.json'];
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const fmt1 = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 });
const fmt2 = new Intl.NumberFormat('ja-JP', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// A name inside Japanese text: spaced only where it is written in Latin letters.
const nm = (s, left = true, right = true) => `${left && /^[\x21-\x7e]/.test(s) ? ' ' : ''}${s}${right && /[\x21-\x7e]$/.test(s) ? ' ' : ''}`;
const man = (n) => (n >= 1e8 ? `${fmt1.format(n / 1e8)} 億` : n >= 1e4 ? `${fmt1.format(n / 1e4)} 万` : fmt.format(Math.round(n)));
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DARK = matchMedia('(prefers-color-scheme: dark)');

// ---- the data: segments between events, each with its account, and the marks among them ----
const K = T.constants;
const UNITS = K.units, FLOOR = K.floor, TPS = K.reading_ticks, SECOND = UNITS * TPS;
const S = T.seg, N = S.c.length;
const C = new Float64Array(N + 1), I = new Float64Array(N + 1), B = new Float64Array(N + 1);
for (let j = 0; j < N; j++) {
  C[j + 1] = C[j] + S.c[j];
  I[j + 1] = I[j] + S.i[j];
  B[j + 1] = B[j] + (S.a[j] ? S.c[j] : 0);   // the clock not idle's
}
const C0 = T.run.started.clock;               // the clock at the first boundary
const LANES = T.lanes, NL = LANES.length, M = T.marks, R = M.readings, SHOWN = T.shown;
const short = (l) => (l.layer === 'idle' ? 'idle' : l.layer === 'os' ? l.label : l.name);
const layerOf = (l) => (l.layer === 'idle' ? 'other' : l.layer);
const rowNames = SHOWN.list && SHOWN.list.length ? SHOWN.list.map((r) => r.name) : ['MyOS', ...LANES.filter((l) => l.layer === 'app').map((l) => l.row)];
const ROWS = rowNames.map((name) => ({ name, lanes: LANES.map((_, i) => i).filter((i) => LANES[i].row === name), layer: name === 'MyOS' ? 'os' : 'app' }));

function lowerBound(arr, v) { let lo = 0, hi = N + 1; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; }
function upperBound(arr, v) { let lo = 0, hi = N + 1; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m + 1; else hi = m; } return lo; }
function at(arr, p) { const i = Math.floor(p); if (i >= N) return arr[N]; return arr[i] + (p - i) * (arr[i + 1] - arr[i]); }
// The boundary (fractional) where a measure reaches v: the first such place, or with `last` the last one.
function pOf(arr, v, last) {
  if (v <= 0) return last ? Math.max(0, upperBound(arr, 0) - 1) : 0;
  if (v >= arr[N]) return N;
  if (last) {
    const j = upperBound(arr, v) - 1;
    return arr[j] === v ? j : j + (v - arr[j]) / (arr[j + 1] - arr[j]);
  }
  const j = lowerBound(arr, v);
  return arr[j] === v ? j : j - 1 + (v - arr[j - 1]) / (arr[j] - arr[j - 1]);
}
const count = (list, a, b) => lowerBound2(list, b) - lowerBound2(list, a);
function lowerBound2(list, v) { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] < v) lo = m + 1; else hi = m; } return lo; }

// The Task Manager's share (tasks.dom.mln `share`), in its integer arithmetic.
function share(part, span) {
  part = Math.round(part); span = Math.round(span);
  if (span <= 0 || part <= 0) return 0;
  while (part > 20000000) { part = Math.trunc(part / 2); span = Math.trunc(span / 2); }
  if (span <= 0) return 100;
  const p = Math.trunc((part * 100 + Math.trunc(span / 2)) / span);
  return p > 100 ? 100 : p;
}
// What a stretch holds, account by account: clock units and instructions.
function sumBetween(a, b) {
  const c = new Float64Array(NL), n = new Float64Array(NL);
  for (let j = a; j < b; j++) { c[S.a[j]] += S.c[j]; n[S.a[j]] += S.i[j]; }
  return { span: C[b] - C[a], c, n, a, b };
}
function sumClock(w0, w1) {
  const c = new Float64Array(NL), n = new Float64Array(NL);
  for (let j = Math.max(0, lowerBound(C, w0) - 1); j < N && C[j] < w1; j++) {
    if (S.c[j] === 0) { if (C[j] >= w0) n[S.a[j]] += S.i[j]; continue; }
    const lo = Math.max(C[j], w0), hi = Math.min(C[j + 1], w1);
    if (hi <= lo) continue;
    c[S.a[j]] += hi - lo;
    n[S.a[j]] += S.i[j] * (hi - lo) / S.c[j];
  }
  return { span: w1 - w0, c, n, a: pOf(C, w0), b: pOf(C, w1) };
}
const rowSum = (arr, row) => row.lanes.reduce((x, i) => x + arr[i], 0);
const busyOf = (s) => s.c.reduce((x, v, i) => x + (i ? v : 0), 0);
const workOf = (s) => s.n.reduce((x, v, i) => x + (i ? v : 0), 0);

// ---- the findings, from the data ----
const readings = R.map((b, k) => {
  if (k === 0) return { k, b, partial: true, shown: SHOWN.cpu[k] };
  const s = sumBetween(R[k - 1], b);
  return { k, b, s, cpu: share(s.span - s.c[0], s.span), shown: SHOWN.cpu[k] };
});
const requests = (a, b, method) => M.requests.filter(([x, m]) => x >= a && x < b && m === method).length;
const comparable = readings.filter((r) => !r.partial && r.shown != null);
const matched = comparable.filter((r) => r.cpu === r.shown);
const keyB = M.requests.filter(([, m]) => m === 'input.key.type').map(([x]) => x);
const dragB = M.requests.filter(([, m]) => m === 'input.pointer.sequence').map(([x]) => x);
const typing = comparable.slice().sort((x, y) => requests(R[y.k - 1], y.b, 'input.key.type') - requests(R[x.k - 1], x.b, 'input.key.type'))[0];
const quiet = comparable.filter((r) => !M.requests.some(([x, m]) => x >= R[r.k - 1] && x < r.b && m.startsWith('input.')));
const dragR = comparable.find((r) => dragB.some((x) => x >= R[r.k - 1] && x < r.b));
const osRow = ROWS.find((r) => r.name === 'MyOS');
const edRow = ROWS.find((r) => r.name === 'editor');

const busyTicks = [];
for (let n = 0; n + 1 < M.ticks.length; n++) {
  const a = M.ticks[n], b = M.ticks[n + 1];
  if (I[b] - I[a] < 0.9 * FLOOR || C[b] - C[a] > 2 * UNITS) continue;
  let j = a;
  while (j < b && (C0 + C[j]) % UNITS !== UNITS - 1) j++;
  busyTicks.push({ n, a, b, frozen: j, toFreeze: I[j] - I[a], len: I[b] - I[a] });
}
const median = (xs) => { const s = xs.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
// The instructions of busy ticks seen to run while the clock stood still: in pieces that start at the last unit
// of their tick. A piece that reached it between two events is not counted, so this is the least it was.
let busyWork = 0, frozenWork = 0;
for (const t of busyTicks) for (let j = t.a; j < t.b; j++) {
  busyWork += S.i[j];
  if ((C0 + C[j]) % UNITS === UNITS - 1) frozenWork += S.i[j];
}
const frozenShare = frozenWork / Math.max(1, busyWork);
// How fast the hand moves: instructions a unit, in the pieces where it moved within a tick and had not reached
// the last unit. A tick's 256 units are a millisecond of the host.
let climbI = 0, climbC = 0;
for (let j = 0; j < N; j++) {
  const c0 = C0 + C[j], c1 = C0 + C[j + 1];
  if (S.c[j] > 0 && Math.floor(c0 / UNITS) === Math.floor(c1 / UNITS) && c1 % UNITS !== UNITS - 1) { climbI += S.i[j]; climbC += S.c[j]; }
}
const toFreeze = climbC ? (climbI / climbC) * UNITS : 0;
const mips = T.run.unprofiled_mips || [];   // millions of instructions a second without the profiler, fastest first
const lagging = busyTicks.filter((t) => (C0 + C[t.a]) % UNITS === UNITS - 1).length;
const tickLen = median(busyTicks.map((t) => t.len));
// From the last unit of the tick that starts at boundary a to the clock at the next tick (boundary b).
const endJump = (a, b) => C0 + C[b] - (Math.floor((C0 + C[a]) / UNITS) * UNITS + UNITS - 1);
// Busy ticks that begin with the clock already at the last unit (the host was behind): the whole tick the clock
// jumped to get there, and to whom those units went (the account of the piece that ends at the tick).
const jumpsIn = busyTicks.filter((t) => t.a > 0 && (C0 + C[t.a]) % UNITS === UNITS - 1 && S.c[t.a - 1] >= UNITS);
const jumpTo = new Map();
for (const t of jumpsIn) jumpTo.set(S.a[t.a - 1], (jumpTo.get(S.a[t.a - 1]) || 0) + 1);
const [jumpMost, jumpMostN] = [...jumpTo.entries()].sort((x, y) => y[1] - x[1])[0] || [null, 0];
const round100 = (n) => Math.round(n / 100) * 100;

// Where a 1-second window can fall: the CPU it shows at every position, a tick apart.
function sweep(width) {
  let best = { cpu: -1, w0: 0 }, worst = { cpu: 101, w0: 0 };
  const bAt = (c) => at(B, pOf(C, c));
  for (let w0 = 0; w0 + width <= C[N]; w0 += UNITS) {
    const cpu = share(bAt(w0 + width) - bAt(w0), width);
    if (cpu > best.cpu) best = { cpu, w0 };
    if (cpu < worst.cpu) worst = { cpu, w0 };
  }
  return { best, worst };
}

// ---- the words ----
const warnings = [];
let ratioClock = 0, ratioWork = 0, edShown = 0, osShown = 0;
if (typing && edRow && osRow) {
  const s = typing.s;
  ratioWork = rowSum(s.n, osRow) / Math.max(1, rowSum(s.n, edRow));
  ratioClock = rowSum(s.c, osRow) / Math.max(1, rowSum(s.c, edRow));
  osShown = share(rowSum(s.c, osRow), s.span);
  edShown = share(rowSum(s.c, edRow), s.span);
  if (!(ratioWork > ratioClock * 1.2)) warnings.push(`この記録では、キーを打った 1 秒で editor が多めに数えられていません（命令の比 ${fmt1.format(ratioWork)} 倍、目盛りの比 ${fmt1.format(ratioClock)} 倍）。リードの文は記録と合っていません。`);
}
if (!busyTicks.length || frozenShare < 0.5) warnings.push('この記録では、忙しいティックの命令の半分以上が時計の止まった所で走った、とは言えません。見出しは記録と合っていません。');
if (comparable.length && matched.length !== comparable.length) warnings.push(`Task Manager の表示と、トレースから数えた CPU % が ${comparable.length - matched.length} 回くい違っています。`);
if (T.run.truncated) warnings.push('トレースが上限で切れています。終わりの方は記録がありません。');
$('h1').replaceChildren();
h('span', {}, $('h1'), `忙しい 1 ティックは ${man(tickLen)}命令。`);
h('span', {}, $('h1'), `その少なくとも ${Math.floor(frozenShare * 100)}% は、時計の針が止まったまま走る`);
$('lead').textContent = `カーネルは CPU の時間をタイマーの時計の目盛り（1 ティック = ${UNITS}）で数え、針が進んだ分を、そのとき CPU を持っていたスレッドに付けます。Task Manager の % はその割合なので、キーを打った 1 秒、命令では MyOS が editor の ${fmt1.format(ratioWork)} 倍働いたのに、表示は MyOS ${osShown}%・editor ${edShown}% でした。`;
if (warnings.length) { $('warn').hidden = false; $('warn').textContent = warnings.join(' '); }
$('lens-cap').textContent = `縦は時計、横は命令の数です。針はティックの頭から、ホストの約 1 ミリ秒（この記録では約 ${fmt.format(round100(toFreeze))} 命令）で ${UNITS - 1} まで進んで止まり、ティックは ${man(FLOOR)}命令が済むまで数えられません。目盛りが付くのは、針が動く間に CPU を持っていたスレッドと、ティックが数えられたときに割り込まれたスレッドだけです。`;

// ---- colours, from the tokens ----
let COL = {};
function readColours() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['l-app', 'l-os', 'l-kernel', 'l-other', 'text', 'text-2', 'text-3', 'border', 'border-strong', 'surface', 'surface-2', 'accent', 'bg']) COL[k] = cs.getPropertyValue(`--${k}`).trim();
}
readColours();
const laneColour = (l) => COL[`l-${layerOf(LANES[l])}`];

// ---- the tape ----
const tape = $('tape'), cv = $('tape-canvas'), ctx = cv.getContext('2d');
const TOP = 50, AXIS = 26;
let W = 0, laneH = 26, dpr = 1;
let view = [0, N];
let morph = 0;
let win = [0, SECOND], snapped = null;
const lanesTop = () => TOP, lanesBottom = () => TOP + NL * laneH;

function frame() {
  const c0 = at(C, view[0]), c1 = at(C, view[1]), i0 = at(I, view[0]), i1 = at(I, view[1]);
  return { c0, cs: Math.max(1e-9, c1 - c0), i0, is: Math.max(1e-9, i1 - i0) };
}
const xB = (j, f) => ((1 - morph) * (C[j] - f.c0) / f.cs + morph * (I[j] - f.i0) / f.is) * W;
const xP = (p, f) => ((1 - morph) * (at(C, p) - f.c0) / f.cs + morph * (at(I, p) - f.i0) / f.is) * W;
function pOfX(x, f) {
  let lo = 0, hi = N;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (xB(mid, f) <= x) lo = mid; else hi = mid - 1; }
  if (lo >= N) return N;
  const xa = xB(lo, f), xb = xB(lo + 1, f);
  return xb > xa ? lo + Math.min(1, Math.max(0, (x - xa) / (xb - xa))) : lo;
}

// names column
const names = $('names');
function layoutNames() {
  names.replaceChildren();
  h('div', { class: 'gap', style: `height:${TOP}px` }, names);
  LANES.forEach((l) => {
    const d = h('div', { class: `lane-name l-${layerOf(l)}`, style: `height:${laneH}px`, title: l.label }, names);
    h('b', {}, d, short(l)); h('i', {}, d);
  });
}
for (const [id, inKernel] of [['legend', '各レーンの下の帯'], ['lens-legend', '「誰が」の帯']]) {
  for (const [k, t] of [['l-other', 'idle（誰も走っていない）'], ['l-os', 'MyOS のスレッド'], ['l-app', 'アプリ'], ['l-kernel', `割り込み・システムコールの中（${inKernel}）`]]) {
    const s = h('span', { class: k }, $(id)); h('i', {}, s); s.append(t);
  }
}
$('tape-h').textContent = `${Math.round(C[N] / SECOND)} 秒のテープに、Task Manager の 1 秒を当てる`;

function resize() {
  dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  W = tape.clientWidth;
  laneH = W < 500 ? 22 : 26;
  const H = TOP + NL * laneH + AXIS;
  tape.style.height = `${H}px`;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  cv.style.height = `${H}px`;
  layoutNames();
  draw();
}

function niceStep(span, px) {
  const raw = span / Math.max(1, px / 90);
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
}

function draw() {
  if (!W) return;
  const f = frame();
  const Wd = cv.width;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const top = lanesTop(), bottom = lanesBottom();
  for (let l = 0; l < NL; l++) if (l % 2) { ctx.fillStyle = COL['surface-2']; ctx.fillRect(0, top + l * laneH, W, laneH); }
  // seconds of the clock: they move with the ruler
  ctx.strokeStyle = COL.border; ctx.lineWidth = 1;
  ctx.fillStyle = COL['text-2']; ctx.font = `11px ${getComputedStyle(document.body).fontFamily}`; ctx.textBaseline = 'top';
  const s0 = Math.ceil(f.c0 / SECOND), s1 = Math.floor((f.c0 + f.cs) / SECOND);
  const clockLabels = morph < 0.5;
  for (let s = s0; s <= s1; s++) {
    const x = xP(pOf(C, s * SECOND), f);
    ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, top); ctx.lineTo(Math.round(x) + 0.5, bottom); ctx.stroke();
    if (clockLabels && x < W - 20) ctx.fillText(`${s} 秒`, x + 3, bottom + 6);
  }
  if (clockLabels && f.cs < SECOND * 0.8) {        // ticks, when there is room for them
    const step = niceStep(f.cs / UNITS, W) * UNITS;
    for (let c = Math.ceil(f.c0 / step) * step; c <= f.c0 + f.cs; c += step) {
      if (c % SECOND === 0) continue;
      const x = xP(pOf(C, c), f);
      ctx.fillStyle = COL['text-3']; ctx.fillText(`${fmt.format(Math.round(c / UNITS))}`, x + 3, bottom + 6);
      ctx.fillRect(Math.round(x), bottom, 1, 4);
    }
  }
  if (!clockLabels) {
    const step = niceStep(f.is, W);
    ctx.fillStyle = COL['text-3'];
    for (let n = Math.ceil(f.i0 / step) * step; n <= f.i0 + f.is; n += step) {
      const x = xP(pOf(I, n), f);
      ctx.fillRect(Math.round(x), bottom, 1, 4);
      if (x < W - 30) ctx.fillText(man(n), x + 3, bottom + 6);
    }
  }
  // the lanes: per pixel column, how much of it each account held, in its own code and in the kernel
  const cov = Array.from({ length: NL * 2 }, () => new Float32Array(Wd));
  const j0 = Math.max(0, Math.floor(view[0])), j1 = Math.min(N, Math.ceil(view[1]));
  let xa = xB(j0, f) * dpr;
  for (let j = j0; j < j1; j++) {
    const xb = xB(j + 1, f) * dpr;
    if (xb > xa && xb > 0 && xa < Wd) {
      const arr = cov[S.a[j] * 2 + S.k[j]];
      let a = Math.max(0, xa); const b = Math.min(Wd, xb);
      let col = Math.floor(a);
      while (a < b) { const e = Math.min(b, col + 1); arr[col] += e - a; a = e; col++; }
    }
    xa = xb;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const pad = 3 * dpr, lh = laneH * dpr;
  for (let l = 0; l < NL; l++) {
    const y = (top * dpr) + l * lh + pad, hh = lh - 2 * pad, own = Math.round(hh * 0.62);
    for (const [band, colour, y0, hgt] of [[0, laneColour(l), y, own], [1, COL['l-kernel'], y + own + 1, hh - own - 1]]) {
      const arr = cov[l * 2 + band];
      ctx.fillStyle = colour;
      for (let x = 0; x < Wd; x++) {
        const v = arr[x];
        if (!v) continue;
        ctx.globalAlpha = (0.4 + 0.6 * Math.min(1, v)) * (l === 0 && band === 0 && !DARK.matches ? 0.6 : 1);
        ctx.fillRect(x, y0, 1, hgt);
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // timer interrupts, when a tick is wide enough to see
  const i0 = lowerBound2(M.ticks, view[0]), i1 = lowerBound2(M.ticks, view[1]);
  if (i1 - i0 > 0 && (i1 - i0) < W / 4) {
    ctx.fillStyle = COL['text-2'];
    for (let i = i0; i < i1; i++) { const x = xB(M.ticks[i], f); ctx.fillRect(Math.round(x), top - 4, 1, 4); }
  }
  placeOverlays(f);
}

// pins: where the Task Manager read PROC_STATS, with the CPU it then showed
const pins = $('pins'), phases = $('phases');
const pinEls = readings.map((r) => {
  const b = h('button', { type: 'button', class: 'pin', 'aria-label': `読み取り ${r.k + 1}：Task Manager が出した CPU ${r.shown ?? '?'}%` }, pins, `${r.shown ?? '?'}%`);
  b.addEventListener('click', () => { releaseStops(); snapTo(r.k); });
  return b;
});
const phaseList = [];
if (keyB.length) {
  const after = M.requests.find(([x, m]) => x > keyB[keyB.length - 1] && m !== 'input.key.type');
  phaseList.push({ a: keyB[0], b: after ? after[0] : keyB[keyB.length - 1], text: `キーを ${keyB.length} 回`, brief: 'キー' });
}
for (const x of dragB) {
  const after = M.requests.find(([y]) => y > x);
  phaseList.push({ a: x, b: after ? after[0] : x, text: '窓を引きずる', brief: 'ドラッグ' });
}
const phaseEls = phaseList.map((p) => { const d = h('div', { class: 'phase' }, phases); h('span', {}, d, p.text); return d; });
const brush = $('brush');
function placeOverlays(f) {
  readings.forEach((r, k) => {
    const x = xB(r.b, f), el = pinEls[k];
    el.hidden = x < -1 || x > W + 1;
    el.style.left = `${x}px`;
    el.classList.toggle('on', snapped === k);
    el.setAttribute('aria-pressed', snapped === k ? 'true' : 'false');
  });
  // Pins too close to read become dots (the chosen one keeps its number); each still says its % to a screen reader.
  const taken = [];
  for (const k of readings.map((_, i) => i).sort((x, y) => (y === snapped) - (x === snapped))) {
    const el = pinEls[k];
    el.classList.remove('dot');
    if (el.hidden) continue;
    const x = parseFloat(el.style.left), half = el.offsetWidth / 2;
    if (taken.some(([a, b]) => x - half < b + 2 && x + half > a - 2)) el.classList.add('dot');
    else taken.push([x - half, x + half]);
  }
  phaseList.forEach((p, i) => {
    const x0 = xB(p.a, f), x1 = xB(p.b, f), el = phaseEls[i];
    el.hidden = x1 < 0 || x0 > W;
    el.style.left = `${Math.max(0, x0)}px`;
    el.style.width = `${Math.max(2, Math.min(W, x1) - Math.max(0, x0))}px`;
    el.firstChild.textContent = W < 500 ? p.brief : p.text;
  });
  const x0 = xP(pOf(C, win[0]), f), x1 = xP(pOf(C, win[1]), f);
  const l = Math.max(-4, Math.min(W + 4, x0)), r = Math.max(-4, Math.min(W + 4, x1));
  brush.style.left = `${l}px`; brush.style.width = `${Math.max(6, r - l)}px`;
  brush.style.top = `${lanesTop() - 2}px`; brush.style.height = `${NL * laneH + 4}px`;
  for (const [id, x, w] of [['shade-l', 0, Math.max(0, l)], ['shade-r', Math.min(W, r), Math.max(0, W - r)]]) {
    const e = $(id); e.style.left = `${x}px`; e.style.width = `${w}px`; e.style.top = `${lanesTop()}px`; e.style.height = `${NL * laneH}px`;
  }
  const secs = (win[1] - win[0]) / SECOND;
  $('brush-tag').textContent = `${fmt2.format(secs).replace(/\.?0+$/, '')} 秒の窓`;
  brush.setAttribute('aria-valuemin', '0');
  brush.setAttribute('aria-valuemax', String(Math.round(C[N] / UNITS)));
  brush.setAttribute('aria-valuenow', String(Math.round(win[0] / UNITS)));
  brush.setAttribute('aria-valuetext', `${fmt2.format(win[0] / SECOND)} 秒から ${fmt2.format(secs)} 秒`);
}

// ---- moving things ----
function setWindow(w0, w1, snap) {
  const width = w1 - w0;
  w0 = Math.max(0, Math.min(C[N] - width, w0));
  win = [w0, w0 + width];
  snapped = snap ?? null;
  if (snapped == null) {      // a window that lands on a reading's span is that reading
    const k = readings.findIndex((r) => !r.partial && Math.abs(C[R[r.k - 1]] - win[0]) < UNITS / 2 && Math.abs(C[r.b] - win[1]) < UNITS / 2);
    if (k >= 0) { snapped = k; win = [C[R[k - 1]], C[R[k]]]; }
  }
  draw(); readout();
}
function snapTo(k) {
  const r = readings[k];
  if (r.partial) setWindow(Math.max(0, C[r.b] - SECOND), C[r.b], k);
  else setWindow(C[R[k - 1]], C[r.b], k);
  ensureVisible();
}
function ensureVisible() {
  const f = frame();
  const a = pOf(C, win[0]), b = pOf(C, win[1]);
  if (a >= view[0] && b <= view[1]) { draw(); return; }
  const cw = f.cs, mid = (win[0] + win[1]) / 2;
  const half = Math.max(cw, (win[1] - win[0]) * 1.4) / 2;
  view = [pOf(C, Math.max(0, mid - half)), pOf(C, Math.min(C[N], mid + half), true)];
  draw();
}
function zoom(factor, centreP) {
  const f = frame();
  const arr = morph < 0.5 ? C : I;
  const v0 = at(arr, view[0]), v1 = at(arr, view[1]);
  const mid = centreP != null ? at(arr, centreP) : at(arr, (pOf(C, win[0]) + pOf(C, win[1])) / 2);
  let half = ((v1 - v0) * factor) / 2;
  const least = arr === C ? UNITS * 2 : FLOOR / 8;
  half = Math.max(least, Math.min(arr[N] / 2, half));
  let lo = mid - half, hi = mid + half;
  if (lo < 0) { hi -= lo; lo = 0; }
  if (hi > arr[N]) { lo -= hi - arr[N]; hi = arr[N]; }
  view = [pOf(arr, Math.max(0, lo)), pOf(arr, Math.min(arr[N], hi), true)];
  if (f) draw();
}
$('z-in').addEventListener('click', () => { releaseStops(); zoom(0.25); });
$('z-out').addEventListener('click', () => { releaseStops(); zoom(4); });
$('z-all').addEventListener('click', () => { releaseStops(); view = [0, N]; draw(); });

let morphTarget = 0, anim = null;
// Leaving the tour: no stop is pressed and its words, kept for reading, turn grey.
const releaseStops = () => { for (const b of document.querySelectorAll('#stops button')) b.setAttribute('aria-pressed', 'false'); $('say').classList.add('old'); };
function setRuler(to) {
  morphTarget = to;
  $('m-clock').setAttribute('aria-pressed', to === 0 ? 'true' : 'false');
  $('m-instr').setAttribute('aria-pressed', to === 1 ? 'true' : 'false');
  axisNote();
  if (REDUCED) { morph = to; draw(); return; }
  const from = morph, start = performance.now(), dur = 700;
  cancelAnimationFrame(anim);
  const step = (now) => {
    const t = Math.min(1, (now - start) / dur), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    morph = from + (to - from) * e;
    draw();
    if (t < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}
$('m-clock').addEventListener('click', () => { releaseStops(); setRuler(0); });
$('m-instr').addEventListener('click', () => { releaseStops(); setRuler(1); });
function axisNote() {
  $('axis-note').textContent = morphTarget === 0
    ? `横は時計。1 ティックはホストの ${K.interval_us / 1000} ミリ秒ですが、CPU が働いている間は ${man(FLOOR)}命令より短くなりません。Task Manager の 1 秒は ${fmt.format(TPS)} ティック（@timer(${TPS})）。上の数は、そこで Task Manager が出した CPU です。`
    : '横は命令の数。idle は命令を使わないのでほとんど消え、時計では細かったキーとドラッグが横に伸びます。縦の線は時計の 1 秒ごとの位置です。';
}

const widths = [[0.1, '0.1 秒'], [0.25, '0.25 秒'], [1, '1 秒'], [2, '2 秒']];
const widthEls = widths.map(([s, t]) => {
  const b = h('button', { type: 'button', 'aria-pressed': 'false' }, $('widths'), t);
  b.addEventListener('click', () => { releaseStops(); const mid = (win[0] + win[1]) / 2; setWindow(mid - (s * SECOND) / 2, mid + (s * SECOND) / 2); ensureVisible(); });
  return [s, b];
});
function markWidth() { for (const [s, b] of widthEls) b.setAttribute('aria-pressed', Math.abs(s * SECOND - (win[1] - win[0])) < UNITS ? 'true' : 'false'); }

// brush: drag to move, the grips to resize, arrows to step
function dragFrom(e, kind) {
  e.preventDefault(); e.stopPropagation();
  const f = frame();
  const startX = e.clientX, w0 = win[0], w1 = win[1];
  const x0 = xP(pOf(C, w0), f), x1 = xP(pOf(C, w1), f);
  const target = e.currentTarget;
  target.setPointerCapture(e.pointerId);
  const move = (ev) => {
    const dx = ev.clientX - startX;
    if (kind === 'move') {
      const nw0 = at(C, pOfX(x0 + dx, f));
      setWindow(nw0, nw0 + (w1 - w0));
    } else if (kind === 'l') {
      const nw0 = Math.min(at(C, pOfX(x0 + dx, f)), w1 - UNITS * 10);
      win = [Math.max(0, nw0), w1]; snapped = null; setWindow(win[0], win[1]);
    } else {
      const nw1 = Math.max(at(C, pOfX(x1 + dx, f)), w0 + UNITS * 10);
      setWindow(w0, Math.min(C[N], nw1));
    }
  };
  const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
}
brush.addEventListener('pointerdown', (e) => { releaseStops(); dragFrom(e, 'move'); });
$('grip-l').addEventListener('pointerdown', (e) => dragFrom(e, 'l'));
$('grip-r').addEventListener('pointerdown', (e) => dragFrom(e, 'r'));
brush.addEventListener('keydown', (e) => {
  const w = win[1] - win[0];
  const step = (e.shiftKey ? 100 : 10) * UNITS;
  let k = null;
  if (e.key === 'ArrowLeft') setWindow(win[0] - step, win[1] - step);
  else if (e.key === 'ArrowRight') setWindow(win[0] + step, win[1] + step);
  else if (e.key === 'Home') setWindow(0, w);
  else if (e.key === 'End') setWindow(C[N] - w, C[N]);
  else if (e.key === 'PageDown' || e.key === 'PageUp') {
    const end = pOf(C, win[1]), down = e.key === 'PageDown';
    if (snapped != null) k = snapped + (down ? 1 : -1);
    else if (down) k = readings.findIndex((r) => r.b >= end);
    else k = readings.map((r) => r.b <= end).lastIndexOf(true);
    if (k < 0) k = down ? readings.length - 1 : 0;
    snapTo(Math.max(0, Math.min(readings.length - 1, k)));
  } else return;
  e.preventDefault();
  ensureVisible();
});

// the tape itself: hover tells what ran there, a tap opens that tick in the lens, a drag pans, a double click zooms
const tip = $('tip');
function tipAt(e) {
  const rect = cv.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const f = frame();
  const p = pOfX(x, f);
  const j = Math.min(N - 1, Math.floor(p));
  const lane = Math.floor((y - lanesTop()) / laneH);
  if (lane < 0 || lane >= NL) { tip.hidden = true; return; }
  const c = at(C, p), abs = C0 + c;
  tip.hidden = false; tip.replaceChildren();
  h('b', {}, tip, `テープの ${fmt2.format(c / SECOND)} 秒（ティック ${fmt.format(Math.floor(abs / UNITS))} の ${Math.floor(abs % UNITS)}/${UNITS}）`);
  tip.append(document.createElement('br'));
  tip.append(`命令 ${fmt.format(Math.round(at(I, p)))} 個目`);
  tip.append(document.createElement('br'));
  tip.append(`ここで時間を付けられていたのは${nm(LANES[S.a[j]].label, true, false)}${S.k[j] ? '（割り込み・システムコールの中）' : ''}`);
  tip.style.left = `${Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14)}px`;
  tip.style.top = `${Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 14)}px`;
}
cv.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) tipAt(e); });
cv.addEventListener('pointerleave', () => { tip.hidden = true; });
// The window lies over the lanes: pointing through it still tells what ran there.
brush.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) tipAt(e); else tip.hidden = true; });
brush.addEventListener('pointerleave', () => { tip.hidden = true; });
cv.addEventListener('pointerdown', (e) => {
  const f = frame();
  const startX = e.clientX, startY = e.clientY, v = view.slice();
  let panned = false;
  const arr = morph < 0.5 ? C : I;
  const a0 = at(arr, v[0]), a1 = at(arr, v[1]);
  const move = (ev) => {
    const dx = ev.clientX - startX;
    if (!panned && Math.abs(dx) < 5) return;
    if (!panned && Math.abs(ev.clientY - startY) > Math.abs(dx)) return;
    panned = true; tip.hidden = true;
    const d = -dx / W * (a1 - a0);
    const lo = Math.max(0, Math.min(arr[N] - (a1 - a0), a0 + d));
    view = [pOf(arr, lo), pOf(arr, lo + (a1 - a0), true)];
    draw();
  };
  const up = (ev) => {
    cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up);
    if (!panned && ev.type === 'pointerup') {
      const rect = cv.getBoundingClientRect();
      lensAtBoundary(pOfX(ev.clientX - rect.left, f), true);
    }
  };
  cv.setPointerCapture(e.pointerId);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
});
cv.addEventListener('dblclick', (e) => {
  const rect = cv.getBoundingClientRect();
  zoom(0.25, pOfX(e.clientX - rect.left, frame()));
});

// ---- the reading: the window counted as the Task Manager counts ----
const shot = $('shot'), real = $('real');
function readout() {
  markWidth();
  const r = snapped != null ? readings[snapped] : null;
  const s = r && !r.partial ? r.s : sumClock(win[0], win[1]);
  const cpu = share(s.span - s.c[0], s.span);
  const busy = busyOf(s), work = workOf(s);
  $('calc-cpu').textContent = r && r.partial ? 'CPU —' : `CPU ${cpu}%`;
  const ticks = count(M.ticks, s.a, s.b), sw = count(M.switches, s.a, s.b);
  $('calc-sub').textContent = `${fmt.format(Math.round(s.span / UNITS))} ティック・idle ${share(s.c[0], s.span)}%・タイマー割り込み ${fmt.format(ticks)} 回・切り替え ${fmt.format(sw)} 回・命令 ${man(s.n.reduce((x, v) => x + v, 0))}`;
  const body = $('calc-rows'); body.replaceChildren();
  for (const row of ROWS) {
    const units = rowSum(s.c, row), n = rowSum(s.n, row);
    const tr = h('tr', { class: `l-${row.layer}` }, body);
    const td = h('td', { class: 'name' }, tr); h('i', {}, td); td.append(row.name);
    h('td', {}, tr, `${share(units, s.span)}%`);
    const bars = h('td', { class: 'bars' }, tr);
    const bx = h('div', { class: 'twobar', title: `時計 ${fmt.format(Math.round(units))} 目盛り・命令 ${fmt.format(Math.round(n))}` }, bars);
    const c = h('span', { class: 'c' }, bx); c.style.width = `${busy ? (units / busy) * 100 : 0}%`;
    const w = h('span', { class: 'n' }, bx); w.style.width = `${work ? (n / work) * 100 : 0}%`;
    h('td', {}, tr, man(n));
  }
  // what it really showed
  const near = r || readings.find((x) => x.b >= s.b) || readings[readings.length - 1];
  const file = SHOWN.shots && SHOWN.shots[String(near.k)];
  real.classList.toggle('away', !r);
  if (file && D.data[file]) { shot.src = D.data[file]; shot.alt = `読み取り ${near.k + 1} のあとの Task Manager の画面`; }
  const cap = $('shot-cap'); cap.replaceChildren();
  const m = $('match'); m.replaceChildren();
  if (r && r.partial) {
    cap.append(`読み取り ${r.k + 1} のあとの、本物の画面。`);
    m.append('テープはこの読み取りの 1 秒の途中から始まるので、数え直せません。');
  } else if (r) {
    cap.append(`読み取り ${r.k + 1} のあとの、本物の Task Manager。`);
    const same = r.cpu === r.shown;
    const b = h('b', {}, m, same ? '一致' : 'くい違い'); b.after(`：画面の CPU は ${r.shown}%、トレースから数え直すと ${r.cpu}%。`);
    if (r.k === readings.length - 1 && SHOWN.list) {
      const diff = ROWS.filter((row) => { const x = SHOWN.list.find((l) => l.name === row.name); return x && parseInt(x.cpu, 10) !== share(rowSum(s.c, row), s.span); });
      m.append(diff.length ? `行ごとでは ${diff.map((d) => d.name).join('、')} がくい違います。` : '行ごとの % もすべて同じです。');
    }
    m.append(` 記録の中の ${comparable.length} 回の読み取りのうち ${matched.length} 回で一致。`);
  } else {
    cap.append(`窓が読み取りの 1 秒とずれています。画面は読み取り ${near.k + 1} のもの。`);
    const b = h('button', { type: 'button' }, cap, `読み取り ${near.k + 1} に合わせる`);
    b.addEventListener('click', () => snapTo(near.k));
    m.append('Task Manager は自分で決めた 1,000 ティックごとにしか読まないので、この窓の数は画面に出ません。');
  }
}

// ---- the lens: one tick, the clock against the instructions ----
const lcv = $('lens-canvas'), lctx = lcv.getContext('2d');
let lensN = 0;
function lensAtBoundary(p, scroll) {
  let n = Math.max(0, lowerBound2(M.ticks, p + 1e-9) - 1);
  n = Math.min(n, M.ticks.length - 2);
  lensN = n; drawLens();
  if (scroll) {
    const r = lcv.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) $('lens-h').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
  }
}
$('t-prev').addEventListener('click', () => { const t = busyTicks.filter((x) => x.n < lensN).pop(); if (t) { lensN = t.n; drawLens(); } });
$('t-next').addEventListener('click', () => { const t = busyTicks.find((x) => x.n > lensN); if (t) { lensN = t.n; drawLens(); } });
function drawLens() {
  if (M.ticks.length < 2) return;
  const a = M.ticks[lensN], b = M.ticks[lensN + 1];
  const Wl = lcv.parentElement.clientWidth - 24;
  const Hp = Wl < 500 ? 200 : 260, strip = 26, axis = 22, left = 44;
  const Hl = Hp + strip + axis + 8;
  lcv.width = Math.round(Wl * dpr); lcv.height = Math.round(Hl * dpr); lcv.style.height = `${Hl}px`;
  const g = lctx; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, Wl, Hl);
  g.font = `11px ${getComputedStyle(document.body).fontFamily}`; g.textBaseline = 'middle';
  const base = Math.floor((C0 + C[a]) / UNITS) * UNITS;
  const top = Math.max(UNITS, Math.ceil((C0 + C[b] - base) / UNITS) * UNITS);
  const span = Math.max(1, I[b] - I[a]);
  const pw = Wl - left - 8;
  const X = (j) => left + ((I[j] - I[a]) / span) * pw;
  const Y = (j) => 8 + Hp - ((C0 + C[j] - base) / top) * Hp;
  // ticks as horizontal lines; the last unit before each, where the clock waits
  g.strokeStyle = COL.border; g.fillStyle = COL['text-2']; g.lineWidth = 1;
  const every = Math.max(1, Math.ceil(top / UNITS / 6));
  for (let u = 0; u <= top; u += UNITS * every) {
    const y = 8 + Hp - (u / top) * Hp;
    g.beginPath(); g.moveTo(left, Math.round(y) + 0.5); g.lineTo(left + pw, Math.round(y) + 0.5); g.stroke();
    g.textAlign = 'right'; g.fillText(`${fmt.format((base + u) / UNITS)}`, left - 4, y);
  }
  g.textAlign = 'left';
  // the frozen stretch: from where the clock reached the last unit of its tick to the next tick
  let fz = a; while (fz < b && (C0 + C[fz]) % UNITS !== UNITS - 1) fz++;
  const frozenN = I[b] - I[fz];
  if (fz < b && frozenN > 0) {
    g.fillStyle = COL['surface-2']; g.fillRect(X(fz), 8, X(b) - X(fz), Hp);
    g.fillStyle = COL['text-2']; g.textAlign = 'center';
    if (X(b) - X(fz) > 120) g.fillText(`針が止まっている：${fmt.format(frozenN)} 命令`, (X(fz) + X(b)) / 2, 8 + Hp * 0.55);
    g.textAlign = 'left';
    const moved = I[fz] - I[a];
    if (moved > 0 && X(b) - X(fz) > 220) g.fillText(`← 針が動いた：${fmt.format(moved)} 命令`, X(fz) + 6, 8 + Hp * 0.12);
  }
  // the clock against the instructions, each piece in the colour of the account it was charged to
  g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
  const yOf = (abs) => 8 + Hp - ((abs - base) / top) * Hp;
  const xOfN = (n) => left + ((n - I[a]) / span) * pw;
  for (let j = a; j < b; j++) {
    g.strokeStyle = laneColour(S.a[j]);
    g.beginPath(); g.moveTo(X(j), Y(j));
    const c0 = C0 + C[j], c1 = C0 + C[j + 1];
    const crossed = Math.floor(c1 / UNITS) - Math.floor(c0 / UNITS);
    if (crossed > 0 && S.i[j] > 0) {
      // Between two events the trace has no clock. The clock waits at the last unit of its tick and jumps when
      // a tick is counted: up to that unit at once, then a jump at each tick crossed, the last at the event.
      let cap = Math.floor(c0 / UNITS) * UNITS + UNITS - 1;
      g.lineTo(X(j), yOf(cap));
      for (let m = 1; m <= crossed; m++) {
        const n = I[j] + (S.i[j] * m) / crossed;
        g.lineTo(xOfN(n), yOf(cap));
        cap = m === crossed ? c1 : cap + UNITS;
        g.lineTo(xOfN(n), yOf(Math.min(cap, c1)));
      }
    } else g.lineTo(X(j + 1), Y(j + 1));
    g.stroke();
  }
  // who ran, along the instructions
  const ys = 8 + Hp + 6;
  for (let j = a; j < b; j++) {
    const x0 = X(j), x1 = X(j + 1); if (x1 - x0 <= 0) continue;
    g.fillStyle = S.k[j] ? COL['l-kernel'] : laneColour(S.a[j]);
    g.fillRect(x0, ys, Math.max(0.5, x1 - x0), strip - 8);
  }
  g.fillStyle = COL['text-2'];
  g.textAlign = 'right'; g.fillText('誰が', left - 4, ys + (strip - 8) / 2);
  g.textAlign = 'left'; g.fillText('0', left, ys + strip + 4);
  g.textAlign = 'right'; g.fillText(`${fmt.format(span)} 命令`, left + pw, ys + strip + 4);
  g.save(); g.translate(10, 8 + Hp / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('時計（ティック）', 0, 0); g.restore();
  // the numbers
  const s = sumBetween(a, b);
  const dl = $('lens-dl'); dl.replaceChildren();
  h('dt', { class: 'h' }, dl, ''); h('dd', { class: 'h' }, dl, '目盛り'); h('dd', { class: 'h' }, dl, '命令');
  const order = LANES.map((_, i) => i).filter((i) => s.c[i] || s.n[i]).sort((x, y) => s.n[y] - s.n[x]);
  for (const i of order) { h('dt', {}, dl, short(LANES[i])); h('dd', {}, dl, fmt.format(s.c[i])); h('dd', {}, dl, fmt.format(s.n[i])); }
  const tick = Math.floor((C0 + C[a]) / UNITS);
  const ticks = Math.round(s.span / UNITS);
  const say = $('lens-say');
  const top2 = order.slice().sort((x, y) => s.c[y] - s.c[x]);
  if (span >= 0.9 * FLOOR && s.span <= 2 * UNITS) {
    const gets = top2[0], works = order[0];
    const moved = I[fz] - I[a];
    const how = moved > 0
      ? `時計は ${fmt.format(moved)} 命令で ${UNITS - 1} まで進み、残りの ${fmt.format(frozenN)} 命令のあいだ止まっていました。`
      : `ホストが遅れていて、時計はティックの頭でもう ${UNITS - 1}。${fmt.format(frozenN)} 命令のあいだ止まっていました。`;
    // How the clock left this tick: a jump of a whole tick when the host was behind, else one unit.
    const jump = endJump(a, b);
    const end = jump >= UNITS ? `次のティックへは ${fmt.format(jump)} 跳び、その分は割り込まれた${nm(short(LANES[S.a[b - 1]]))}に付きました。`
      : jump > 0 ? `次のティックで時計はホストに合わせ直され、${fmt.format(jump)} だけ進みました。` : '';
    say.textContent = `ティック ${fmt.format(tick)}（テープの ${fmt2.format(C[a] / SECOND)} 秒）。${how}${end}目盛りをいちばん受け取ったのは${nm(short(LANES[gets]), true, false)}（${fmt.format(s.c[gets])}）、命令をいちばん使ったのは${nm(short(LANES[works]), true, false)}（${fmt.format(s.n[works])}）です。`;
  } else {
    say.textContent = `ティック ${fmt.format(tick)} から ${fmt.format(ticks)} ティック、${fmt.format(span)} 命令。${span < FLOOR / 4 && ticks > 1 ? 'CPU がほとんど休んでいて、時計だけが進みました。idle は次の用事まで割り込みを止めて待つので、この間タイマー割り込みはありません。' : 'CPU が働いていない時間を含むティックです。'}`;
  }
  $('t-prev').disabled = !busyTicks.some((x) => x.n < lensN);
  $('t-next').disabled = !busyTicks.some((x) => x.n > lensN);
}

// ---- where to look ----
const sweep1 = sweep(SECOND), sweepShort = sweep(SECOND / 10);
const quietR = quiet[0];
const readMark = (k) => ({ start: R[k], end: M.read_end.find((x) => x > R[k]) });
const read0 = readMark(quietR ? quietR.k : 1);
const readCost = read0.end != null ? I[read0.end] - I[read0.start] : 0;
const readTicks = read0.end != null ? (C[read0.end] - C[read0.start]) / UNITS : 0;
const tasksRow = ROWS.find((r) => r.name === 'tasks'), termRow = ROWS.find((r) => r.name === 'terminal');
const lensDefault = (() => {
  if (!typing || !edRow) return busyTicks[0];
  const gap = (t) => { const x = sumBetween(t.a, t.b); return rowSum(x.c, edRow) / Math.max(1, x.span) - rowSum(x.n, edRow) / Math.max(1, workOf(x) + x.n[0]); };
  const inTyping = busyTicks.filter((t) => t.a >= R[typing.k - 1] && t.b <= typing.b);
  return inTyping.sort((x, y) => gap(y) - gap(x))[0] || busyTicks[0];
})();
const stops = [];
if (typing) stops.push(['キーを打った 1 秒', () => { setRuler(0); view = [0, N]; snapTo(typing.k); },
  `キーを ${keyB.length} 回打った 1 秒。Task Manager は MyOS ${osShown}%・editor ${edShown}% と出しました。表の 2 本の棒は、CPU を使った分の内訳を、上が時計の目盛りで、下が命令で比べたものです。命令では MyOS が editor の ${fmt1.format(ratioWork)} 倍、目盛りでは ${fmt1.format(ratioClock)} 倍でした。`]);
if (lensDefault) stops.push(['1 ティックの中', () => { lensN = lensDefault.n; drawLens(); $('lens-h').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }); },
  `上の図を、キーを打っている間の 1 ティックにしました。ホストが遅れていると（忙しいティック ${busyTicks.length} 個のうち ${lagging} 個）、ティックが数えられた時点で時計はもう ${UNITS - 1} です。そのとき針は 1 ティック分を一度に進み、その分はそこで割り込まれた相手に付きます${jumpMost != null ? `（${jumpsIn.length === jumpMostN ? `${jumpMostN} 回とも` : `${jumpsIn.length} 回のうち ${jumpMostN} 回は`}${nm(short(LANES[jumpMost]), true, false)}）` : ''}。${mips.length ? `トレースを取らないときは 1 ミリ秒に約 ${man(mips[0] * 1000)}命令なので、針が動くのはティックの約 ${Math.round((mips[0] * 1000 / FLOOR) * 100)}% だけです。` : ''}`]);
if (quietR) stops.push(['静かな 1 秒', () => { setRuler(0); view = [0, N]; snapTo(quietR.k); },
  `何もしていない 1 秒で CPU ${quietR.shown}%。中身は tasks（Task Manager 自身）が ${share(rowSum(quietR.s.c, tasksRow), quietR.s.span)}%、MyOS が ${share(rowSum(quietR.s.c, osRow), quietR.s.span)}% です。PROC_STATS を 1 回読むのに ${man(readCost)}命令かかります。その間は割り込みを止めたままで、${fmt1.format(readTicks)} ティックが過ぎます。${fmt.format(TPS)} ティックのうち、タイマーが割り込んだのは ${fmt.format(count(M.ticks, R[quietR.k - 1], quietR.b))} 回だけです（idle は次の用事まで割り込みを止めて待つ）。${termRow ? `terminal は 1 秒に ${man(rowSum(quietR.s.n, termRow))}命令使うのに、目盛りは ${fmt.format(rowSum(quietR.s.c, termRow))} です。` : ''}`]);
stops.push(['窓の置き方', () => { setRuler(0); setWindow(sweep1.best.w0, sweep1.best.w0 + SECOND); view = [0, N]; draw(); },
  `同じ記録でも、1 秒の窓の置き場所で CPU は ${sweep1.worst.cpu}% から ${sweep1.best.cpu}% まで変わります。窓をつかんで動かしてみてください。Task Manager の窓は ${fmt.format(TPS)} ティックごとに決まっていて、選べません。`]);
stops.push(['0.1 秒の窓', () => {
  setRuler(0); setWindow(sweepShort.best.w0, sweepShort.best.w0 + SECOND / 10);
  view = [pOf(C, Math.max(0, win[0] - SECOND / 4)), pOf(C, Math.min(C[N], win[1] + SECOND / 4), true)]; draw();
},
  `窓を 0.1 秒にして、いちばん忙しい所に置くと CPU ${sweepShort.best.cpu}%。1 秒の平均では見えない山です。`]);
stops.push(['命令で測る', () => { view = [0, N]; setRuler(1); },
  'ものさしを命令に替えると、idle はほとんど消え、時計では細かったキーとドラッグの所が大きく広がります。時計で数える % と、仕事の量の違いがそのまま見えます。']);
const stopEls = stops.map(([t, go, say], i) => {
  const b = h('button', { type: 'button', 'aria-pressed': 'false' }, $('stops'), `${i + 1}. ${t}`);
  b.addEventListener('click', () => { stopEls.forEach((x) => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); go(); $('say').textContent = say; $('say').classList.remove('old'); });
  return b;
});

// ---- method and sources ----
function steps() {
  const said = { quiet: (n) => `読み取り ${n} 回ぶん待ち`, typed: () => `Editor に「${T.run.text}」を 1 キーずつ打ち`, dragged: () => `Editor の窓を ${T.run.drag[0]} 回に分けて下へ動かして戻し` };
  let before = 0;
  return `${(T.run.steps || []).map(([kind, readingsSoFar]) => { const n = readingsSoFar - before; before = readingsSoFar; return said[kind] ? said[kind](n) : kind; }).join('、')}ました`;
}
const repos = Object.entries(T.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
const profiled = toFreeze ? Math.round(toFreeze / 1000) : null;
for (const t of [
  `記録：docs/atlas/pages/cpu-time/record.py（${T.date}）。ビルドした system を myemu --control-stdio で動かし、プロファイラを付けてトレースを取りました。ソースは ${repos}。`,
  `していること：${steps()}。キーは前のキーが画面に出たらすぐ次を、ドラッグは 10 万命令ごとに次の位置を送ったので、どちらも人よりずっと速い入力です。`,
  `時間の付け先は、カーネルと同じ規則で決めました：scheduler.charge_elapsed から次の charge_elapsed までの時間は、二つ目の時点で scheduler.charge_to が決めていた相手のもの。カーネルのスレッドが WFI で待つ間は idle です（charge_wait と wait_in_wfi）。こうして数えた CPU % が、Task Manager のグラフに残った値と ${matched.length}/${comparable.length} 回一致しました。`,
  `時計：myemu の timer.rs。1 ティック = ${UNITS} 目盛りで、目盛りの下 8 ビットはホストの時間で進み、ティックが数えられるまで ${UNITS - 1} で止まります。CPU が働いていると、ティックは ${fmt.format(FLOOR)} 命令（MIN_INSTRS_PER_TICK）を待ちます。ホストが ${K.resync_periods} ティックより遅れると、時計はホストに合わせ直します。`,
  `速さ：トレース中は、針が動いている所で 1 目盛りに平均 ${fmt1.format(climbC ? climbI / climbC : 0)} 命令、つまり ${UNITS} 目盛り（ホストの 1 ミリ秒）で約 ${fmt.format(round100(toFreeze))} 命令。忙しいティック ${busyTicks.length} 個の命令のうち ${fmt1.format(frozenShare * 100)}% は、時計が ${UNITS - 1} で止まっているのが見えている所で走りました。イベントとイベントの間で止まった分は数えていないので、本当はもっと多くなります。プロファイラなしで Editor の窓を引きずると、毎秒 ${mips.length ? man(mips[0] * 1e6) : '?'}命令（timeline の 0.1 秒ごとの値の最大）、つまり 1 ミリ秒に約 ${mips.length ? man(mips[0] * 1000) : '?'}命令でした。どちらでも、忙しいティックの ${man(FLOOR)}命令よりずっと少ないので、時計が止まる時間の方が長くなります。`,
  `ゲストは制御の要求を処理している間だけ動きます。要求と要求の間でホストが止まっていた時間は、${K.resync_periods} ティックより短ければゲストの時間として数えられます。画面の写真（data/reading-n.png）は screen.screenshot で、ゲストを動かさずに撮りました。`,
  `テープの色は、その時間を付けられた相手です。各レーンの下の帯は、割り込みかシステムコールの中（irq から iret まで）。ごく短い所も見えるように、少しでも入っている画素は薄く塗っています。`,
]) h('li', {}, $('sources'), t);
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;

// ---- start ----
axisNote();
DARK.addEventListener('change', () => { readColours(); draw(); drawLens(); });
let resizeTimer = null;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { resize(); drawLens(); }, 80); });
resize();
if (stopEls.length) stopEls[0].click();
if (lensDefault) { lensN = lensDefault.n; drawLens(); }
// the first stop scrolls nowhere: it only sets the window
window.scrollTo(0, 0);
