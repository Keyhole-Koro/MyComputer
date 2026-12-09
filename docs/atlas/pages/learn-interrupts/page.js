// 第 4・5 章「割り込みとスレッド」. The text and its code scroll on the left; the figure on the right stays and shows the
// step being read. Every figure is drawn from the recorded run (data/chapter.json): one timer interrupt, the one that
// gave the CPU from the compositor to the Editor, followed from the CPU's side to the kernel's.
const D = JSON.parse(document.getElementById('page-data').textContent);
const C = D.data['chapter.json'];
const SVGNS = 'http://www.w3.org/2000/svg';
const fmt = new Intl.NumberFormat('ja-JP');
const nf = (x) => (x == null ? '?' : fmt.format(Math.round(x)));
const hex8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).padStart(8, '0')}`);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toFixed(1)}%` : '?');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
function el(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}

// ---- the run, in the numbers the text quotes ----
const T = C.tick, RUN = C.run, FX = C.facts;
const calls = T.calls.map(([fn, d, a, b]) => ({ fn, d, a, b }));
const one = (fn, k = 0) => calls.filter((c) => c.fn === fn)[k];
const LEN = T.iret + 13;   // irq_resume is 13 instructions: mov sp, 8 pops, bp, lr, addis sp, iret
const FROM = T.from, TO = T.to;
const timers = RUN.irqs.filter((x) => x.cause.includes('timer'));
const handlers = RUN.irqs.reduce((a, x) => a + (x.end ? x.end - x.at + 13 : 0), 0);
const checks = calls.filter((c) => c.fn === 'thread.runnable');
const span = (fn) => { const c = one(fn); return c ? c.b - c.a : null; };
const runnableAt = C.woken.thread_notify ? C.woken.thread_notify[0] : null;
const V = {
  end: RUN.end, irqs: RUN.irqs.length, timers: timers.length,
  keys: RUN.irqs.filter((x) => x.cause.includes('keyboard')).length, syscalls: RUN.irqs.filter((x) => x.cause.includes('syscall')).length,
  tickAt: T.at, len: LEN, ran: T.ran, switchAt: T.at + T.switch, runnableAt, wfiAt: T.charge.last_at,
  period: FX['emu.timer_period_us'], floor: C.floor, check: checks.length ? checks[0].b - checks[0].a : null,
  wake: span('thread.wake_due'), find: span('scheduler.find_next_runnable'), frameA: one('irq_trampoline').a, frameB: one('irq_frame.complete').b,
  handlers, handlersPct: pct(handlers, RUN.end), sharePct: pct(LEN, T.ran), waitGap: runnableAt != null ? T.at + T.switch - runnableAt : null,
};
const X = { entry: hex8(C.entry_addr), vectorAddr: hex8(FX['kernel.irq_vector']), causeAddr: hex8(FX['kernel.irq_cause']),
  pdbrAddr: hex8(FX['kernel.pdbr_addr']), kspAddr: hex8(FX['kernel.ksp_addr']), timerAddr: hex8(FX['kernel.timer_addr']) };
for (const e of document.querySelectorAll('[data-n]')) { const v = V[e.dataset.n]; e.textContent = typeof v === 'string' ? v : nf(v); if (v == null) console.warn(`章: 数 ${e.dataset.n} が無い`); }
for (const e of document.querySelectorAll('[data-x]')) e.textContent = X[e.dataset.x];

// ---- the code, as the pinned commits have it ----
const LANG = { rust: 'Rust（エミュレータ）', mln: 'MyLang（カーネル）', masm: 'アセンブリ（カーネル）' };
for (const fig of document.querySelectorAll('figure.code')) {
  const x = C.code[fig.dataset.code];
  if (!x) { console.warn(`章: コード ${fig.dataset.code} が無い`); continue; }
  const head = el('div', { class: 'code-head' }, fig);
  el('span', { class: 'path' }, head, `${x.repo.split('/').pop()}/${x.path}`);
  el('span', {}, head, LANG[x.lang] || '');
  if (x.url) el('a', { href: x.url, target: '_blank', rel: 'noopener' }, head, `GitHub（${x.sha}）`);
  const pre = el('pre', {}, fig);
  x.pieces.forEach((pc, j) => {
    if (j) el('span', { class: 'gap' }, pre, '…');
    pc.lines.forEach((line, k) => {
      const ln = el('span', { class: 'ln', 'data-t': line }, pre);
      el('span', { class: 'no' }, ln, String(pc.start + k));
      ln.append(document.createTextNode(line || ' '));
    });
  });
}
function highlight(spec) {
  for (const ln of document.querySelectorAll('.code .ln.hl')) ln.classList.remove('hl');
  if (!spec) return;
  for (const part of spec.split(';;')) {
    // the id, then the markers: split at the first :: only (Rust and MyLang paths have their own)
    const at = part.indexOf('::'), id = part.slice(0, at), marks = part.slice(at + 2);
    const figs = [...document.querySelectorAll(`figure.code[data-code="${id}"]`)];
    for (const m of (marks || '').split('||').filter(Boolean)) {
      let hit = false;
      for (const f of figs) for (const ln of f.querySelectorAll('.ln')) if (ln.dataset.t.includes(m)) { ln.classList.add('hl'); hit = true; }
      if (!hit) console.warn(`章: ${id} に「${m}」の行が無い`);
    }
  }
}

// ---- drawing: a small kit over one SVG ----
const view = document.getElementById('fig-view');
const ctx2d = document.createElement('canvas').getContext('2d');
const SANS = getComputedStyle(document.body).fontFamily, MONO = getComputedStyle(document.documentElement).getPropertyValue('--font-mono') || 'monospace';
function kit(w, h) {
  const k = { w, h };
  const put = (tag, attrs, parent, text) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [a, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(a, v);
    if (text != null) e.textContent = text;
    (parent || view).append(e);
    return e;
  };
  k.g = (cls, parent, attrs) => put('g', { class: cls, ...(attrs || {}) }, parent);
  k.rect = (x, y, ww, hh, cls, rx = 4, parent, attrs) => put('rect', { x, y, width: Math.max(0, ww), height: Math.max(0, hh), rx, class: cls, ...(attrs || {}) }, parent);
  k.line = (x1, y1, x2, y2, cls, parent, attrs) => put('line', { x1, y1, x2, y2, class: cls, ...(attrs || {}) }, parent);
  k.path = (d, cls, parent, attrs) => put('path', { d, class: cls, ...(attrs || {}) }, parent);
  k.circle = (cx, cy, r, cls, parent, attrs) => put('circle', { cx, cy, r: Math.max(0, r), class: cls, ...(attrs || {}) }, parent);
  k.width = (s, size = 13, mono = false, weight = 600) => { ctx2d.font = `${weight} ${size}px ${mono ? MONO : SANS}`; return ctx2d.measureText(String(s)).width; };
  k.text = (x, y, s, cls, o = {}) => {
    if (s == null || s === '') return null;
    let str = String(s);
    const size = o.size || 13;
    if (o.max) { const mono = /mono|code|reg-v|off|wname/.test(cls); while (str.length > 1 && k.width(str, size, mono) > o.max) str = `${str.slice(0, -2)}…`; }
    return put('text', { x, y, class: cls, 'text-anchor': o.anchor || null, opacity: o.opacity, style: `font-size:${size.toFixed(1)}px` }, o.parent, str);
  };
  k.arrow = (x1, y1, x2, y2, cls, parent) => {
    const L = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L, uy = (y2 - y1) / L;
    put('line', { x1, y1, x2: x2 - ux * 7, y2: y2 - uy * 7, class: cls }, parent);
    put('path', { d: `M${x2},${y2} L${x2 - ux * 11 - uy * 5},${y2 - uy * 11 + ux * 5} L${x2 - ux * 11 + uy * 5},${y2 - uy * 11 - ux * 5} Z`, class: `${cls} head` }, parent);
  };
  k.ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  k.span = (u, a, b) => k.ease(clamp((u - a) / (b - a), 0, 1));
  k.lerp = (a, b, u) => a + (b - a) * u;
  return k;
}

// ---- the parts the figures share ----
const SEAT_NAME = { 'kernel: compositor.run': 'コンポジタ', 'kernel: shell.run': 'カーネルの shell', 'kernel: automation_ui.run': '自動操作の受け口', editor: 'Editor', terminal: 'Terminal', sh: 'sh' };
const seatName = (t) => (t === -1 ? 'idle' : RUN.seats[String(t)] ? SEAT_NAME[RUN.seats[String(t)].program] || RUN.seats[String(t)].program : `席 ${t}`);
const thCls = (t) => (t === -1 ? 'th-idle' : t === TO ? 'th-app' : t === FROM ? 'th-os' : 'th-other');
const CAUSES = ['タイマー', 'マウス', 'シリアル', 'SSD', 'SYSCALL', 'ページ違反', '権限違反', 'キー', '不正命令', '自動操作'];
function strip(k, g, A, lo, hi, opts = {}) {
  const Xs = (i) => A.x + ((i - lo) / (hi - lo)) * A.w;
  k.rect(A.x, A.y, A.w, A.h, 'strip-bg', 3, g);
  for (const [a, b, t] of RUN.bands) {
    const x0 = Math.max(A.x, Xs(a)), x1 = Math.min(A.x + A.w, Xs(b));
    if (x1 - x0 > 0.3) k.rect(x0, A.y, x1 - x0, A.h, thCls(t), 0, g);
    if (opts.labels && x1 - x0 > 64 && A.h >= 18) k.text(x0 + 6, A.y + A.h / 2 + 5, seatName(t), 'band', { parent: g, max: x1 - x0 - 10, size: 12 });
  }
  if (opts.irqs) for (const x of RUN.irqs) {
    if (x.at < lo || x.at > hi) continue;
    const tm = x.cause.includes('timer'), key = x.cause.includes('keyboard'), xx = Xs(x.at);
    k.line(xx, A.y - (tm || key ? 14 : 7), xx, A.y + A.h, tm ? 'irq-t' : key ? 'irq-k' : 'irq-s', g);
  }
  return Xs;
}
const STATE_AT = (t, ins) => {
  if (t === TO) return ins >= one('thread.make_running').a ? ['Running', 'cpu'] : ['Runnable', 'ok'];
  if (t === FROM) return ['Blocked', ins < T.switch ? 'cpu' : 'wait'];
  return ['Blocked', 'wait'];
};
const WAITS = [['app_transport.request', '返事を待つ'], ['app_transport.idle', '次のイベントを待つ'], ['ulib.read_line', '1 行の入力を待つ'], ['shell.read_char', 'シリアルの文字を待つ'],
  ['automation_ui.run', '自動操作の依頼を待つ'], ['compositor.run', '仕事の知らせを待つ']];
const waitsFor = (stack) => { for (const [fn, say] of WAITS) if ((stack || []).includes(fn)) return say; return '知らせを待つ'; };
function seats(k, g, A, ins, opts = {}) {
  const list = Object.keys(RUN.seats).map(Number).sort((a, b) => a - b);
  const cols = A.w >= 560 ? 3 : 2, rows = Math.ceil(list.length / cols), gap = 10;
  const cw = (A.w - gap * (cols - 1)) / cols, ch = Math.min(150, (A.h - gap * (rows - 1)) / rows), z = clamp(Math.min(cw / 190, ch / 130), 0.75, 1.15);
  const cur = ins >= T.switch ? TO : FROM, out = {};
  list.forEach((t, j) => {
    const x = A.x + (j % cols) * (cw + gap), y = A.y + Math.floor(j / cols) * (ch + gap);
    out[t] = { x, y, w: cw, h: ch };
    const lit = opts.lit === t;
    k.rect(x, y, cw, ch, `seat${t === cur ? ' cpu' : ''}${lit ? ' lit' : ''}${opts.scan === t ? ' scan' : ''}`, 8, g, { opacity: opts.dim && !lit && t !== cur ? 0.55 : null });
    if (ch < 112) {
      // a short card: the seat and its name on one line, what it waits for under it, the state at the right
      const [code, cls] = STATE_AT(t, ins), bw = 76;
      k.rect(x + cw - bw - 8, y + 8, bw, 20, `state ${cls}`, 10, g);
      k.text(x + cw - bw / 2 - 8, y + 22, code, 'state-t', { parent: g, anchor: 'middle', size: 11 });
      k.text(x + 10, y + 23, `${t}`, 'seat-n', { parent: g, size: 11 });
      k.text(x + 24, y + 23, seatName(t), 'seat-name', { parent: g, max: cw - bw - 40, size: 13 });
      const st = t === TO ? T.resumes : t === FROM ? ['compositor.run', ...(T.running || [])] : RUN.seats[String(t)].stack;
      const say = t === TO && opts.woken ? (ins >= T.switch ? 'CPU を受け取る' : '返事が来て、動ける') : waitsFor(st);
      if (ch > 44) k.text(x + 10, y + 44, say, 'seat-wait', { parent: g, max: cw - 20, size: 11.5 });
      if (opts.marks && opts.marks[t]) k.text(x + cw - bw - 16, y + 24, opts.marks[t], `mark ${opts.marks[t] === '○' ? 'ok' : 'no'}`, { parent: g, anchor: 'end', size: 18 });
      return;
    }
    k.text(x + 12, y + 20 * z, `席 ${t}`, 'seat-n', { parent: g, size: 12 * z });
    k.text(x + 12, y + 42 * z, seatName(t), 'seat-name', { parent: g, max: cw - 24, size: 16 * z });
    const st = t === TO ? T.resumes : t === FROM ? ['compositor.run', ...(T.running || [])] : RUN.seats[String(t)].stack;
    const say = t === TO && opts.woken ? (ins >= T.switch ? 'CPU を受け取る' : '返事が来て、動ける') : waitsFor(st);
    k.text(x + 12, y + 64 * z, say, 'seat-wait', { parent: g, max: cw - 24, size: 12.5 * z });
    const [code, cls] = STATE_AT(t, ins);
    k.rect(x + 10, y + ch - 30 * z, Math.min(cw - 20, 120 * z), 22 * z, `state ${cls}`, 11 * z, g);
    k.text(x + 10 + Math.min(cw - 20, 120 * z) / 2, y + ch - 15 * z, code, 'state-t', { parent: g, anchor: 'middle', size: 12 * z });
    if (opts.marks && opts.marks[t]) k.text(x + cw - 12, y + 28 * z, opts.marks[t], `mark ${opts.marks[t] === '○' ? 'ok' : 'no'}`, { parent: g, anchor: 'end', size: 24 * z });
  });
  return out;
}
const FRAME = (FX['kernel.frame'] || []).slice().reverse();   // +60 at the top: the stack grows down the picture
const NOTE = { 60: 'CPU が積んだ PC', 56: 'CPU が積んだ SR', 52: 'entry が積んだ lr', 48: 'entry が積んだ bp', 44: '+60 の写し', 40: '+56 の写し', 36: '+52 の写し', 32: '+48 の写し' };
function frameCol(k, g, A, shown, opts = {}) {
  const rh = Math.min(30, A.h / 16.4), z = clamp(rh / 26, 0.8, 1.15), ys = {};
  FRAME.forEach(([off, name], j) => {
    const y = A.y + j * rh, on = shown(off), gone = opts.gone && opts.gone(off);
    ys[off] = y + (rh - 3) / 2;
    k.rect(A.x, y, A.w, rh - 3, `word${on && !gone ? ' on' : ''}${gone ? ' gone' : ''}${off >= 48 ? ' cpu' : off >= 32 ? ' tail' : ''}`, 3, g);
    k.text(A.x + 8, y + rh / 2 + 4, `+${off}`, 'off', { parent: g, size: 11.5 * z });
    k.text(A.x + 48 * z, y + rh / 2 + 5, name, 'wname', { parent: g, size: 13 * z });
    const note = opts.note ? opts.note(off) : NOTE[off] || (off <= 28 ? `trampoline が積んだ ${name}` : '');
    if (A.w > 200 && on) k.text(A.x + 92 * z, y + rh / 2 + 5, note, 'wnote', { parent: g, max: A.w - 100 * z, size: 12 * z });
  });
  return { rh, ys };
}
function reg(k, g, x, y, w, label, value, cls = '', z = 1) {
  k.rect(x, y, w, 50 * z, `reg ${cls}`, 6, g);
  k.text(x + 12, y + 18 * z, label, 'reg-l', { parent: g, max: w - 24, size: 11.5 * z });
  k.text(x + 12, y + 39 * z, value, 'reg-v', { parent: g, max: w - 24, size: 14 * z });
}
const PHASES = (() => {
  const B = {
    frame: [one('irq_trampoline').a, one('irq_frame.complete').b], cause: [one('irq_dispatch.dispatch').a, one('scheduler.tick').a],
    time: [one('scheduler.tick').a, one('scheduler.charge_elapsed').b], seat: [one('thread.current_slot').a, one('thread.exiting').b],
    find: [one('scheduler.find_next_runnable').a, one('scheduler.find_next_runnable').b], sw: [one('thread.set_current_slot').a, one('thread.saved_kernel_sp').b], out: [one('irq.leave_handler').a, LEN],
  };
  return B;
})();
const PH_NAME = { frame: '枠', cause: '理由', time: '記帳', seat: '片付け', find: '探す', sw: '切替', out: '戻る' };
const phaseOf = (i) => { for (const [kk, [a, b]] of Object.entries(PHASES)) if (i >= a && i < b) return kk; return null; };
function flame(k, g, A, ins) {
  const Xf = (i) => A.x + (i / LEN) * A.w, rows = Math.round(A.h / A.rowH);
  k.rect(A.x, A.y, A.w, A.h, 'flame-bg', 3, g);
  for (const c0 of calls) {
    const c = c0.fn === 'irq_resume' ? { ...c0, b: LEN } : c0;
    const row = Math.min(c.d, rows - 1), x0 = Xf(c.a), x1 = Math.max(x0 + 1.2, Xf(c.b)), y = A.y + row * A.rowH;
    const box = ['irq_dispatch.dispatch', 'scheduler.tick', 'scheduler.reschedule'].includes(c.fn);
    const st = c.a > ins ? ' fut' : '';
    k.rect(x0, y + 1, x1 - x0, A.rowH - 2, `c ph-${box ? 'box' : phaseOf(c.a) || 'box'}${st}`, 2, g);
    if (x1 - x0 > 52 && A.rowH >= 14) k.text(x0 + 4, y + A.rowH / 2 + 4, c.fn.replace(/^(scheduler|thread|irq_dispatch|irq_frame|irq|process|mem)\./, ''), `cname${st}`, { parent: g, max: x1 - x0 - 8, size: 11 });
  }
  for (let i = 0; i <= LEN; i += 1000) { k.line(Xf(i), A.y + A.h, Xf(i), A.y + A.h + 4, 'axis', g); k.text(Xf(i), A.y + A.h + 16, i ? nf(i) : '0', 'axis-t', { parent: g, anchor: 'middle', size: 11 }); }
  for (const [kk, [a, b]] of Object.entries(PHASES)) if (Xf(b) - Xf(a) > 24) k.text((Xf(a) + Xf(b)) / 2, A.y + A.h + 34, PH_NAME[kk], 'phase', { parent: g, anchor: 'middle', size: 12 });
}

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  strip(k, g, s, u) {
    const pad = 20, W = k.w - 2 * pad, z = clamp(k.w / 640, 0.8, 1.2);
    const S = { x: pad, y: k.h * 0.18, w: W, h: Math.min(80, k.h * 0.12) };
    k.text(pad, S.y - 44, `x の 1 回：${nf(RUN.end)} 命令`, 'h', { parent: g, size: 14 * z });
    const Xs = strip(k, g, S, 0, RUN.end, { labels: true, irqs: s >= 1 });
    if (s >= 1) {
      const items = [['irq-t', `タイマー ${V.timers} 回`], ['irq-k', `キー ${V.keys} 回`], ['irq-s', `SYSCALL ${V.syscalls} 回`]];
      items.forEach(([c, l], j) => { const x = pad + j * 140 * z; k.line(x + 6, S.y + S.h + 24, x + 6, S.y + S.h + 40, c, g); k.text(x + 16, S.y + S.h + 37, l, 'leg', { parent: g, size: 12.5 * z }); });
    }
    [['th-os', seatName(FROM)], ['th-app', seatName(TO)], ['th-idle', 'idle']].forEach(([c, l], j) => { const x = pad + j * 140 * z, y = S.y + S.h + 58; k.rect(x, y, 13, 13, c, 3, g); k.text(x + 20, y + 11, l, 'leg', { parent: g, size: 12.5 * z }); });
    if (s >= 2) {
      const ring = REDUCED ? 1 : k.span(u, 0, 0.35), open = REDUCED ? 1 : k.span(u, 0.3, 0.9), tx = Xs(T.at);
      k.circle(tx, S.y + S.h / 2, 12 + 28 * (1 - ring), 'ring', g, { opacity: ring });
      k.text(clamp(tx, pad + 90, pad + W - 90), S.y - 20, `${nf(T.at)} 命令目のタイマー`, 'callout', { parent: g, anchor: 'middle', size: 13 * z, opacity: ring });
      const lo = T.at - 9000, hi = T.at + 18000, I = { x: pad, y: k.h * 0.56, w: W, h: Math.min(60, k.h * 0.09) };
      k.path(`M${Xs(lo)},${S.y + S.h} L${Xs(hi)},${S.y + S.h} L${I.x + I.w},${I.y} L${I.x},${I.y} Z`, 'open', g, { opacity: open });
      const gi = k.g('', g, { opacity: open });
      const XI = strip(k, gi, I, lo, hi, { labels: true, irqs: true });
      k.text(pad, I.y - 10, `その前後 ${nf(hi - lo)} 命令`, 'h', { parent: gi, size: 13 * z });
      k.rect(XI(T.at), I.y - 6, XI(T.at + LEN) - XI(T.at), I.h + 12, 'handler', 3, gi);
      k.text((XI(T.at) + XI(T.at + LEN)) / 2, I.y + I.h + 26, `割り込み ${nf(LEN)} 命令`, 'callout', { parent: gi, anchor: 'middle', size: 13.5 * z });
      k.text(XI(T.at + T.switch) + 4, I.y + I.h + 48, `→ ${seatName(TO)} が走る`, 'leg', { parent: gi, size: 12.5 * z });
    }
  },
  cpu(k, g, s, u) {
    const pad = 20, z = clamp(Math.min(k.w / 620, k.h / 620), 0.75, 1.2), W = k.w - 2 * pad;
    const ring = s === 0 ? (REDUCED ? 0.5 : k.span(u, 0, 0.5)) : 1;
    // the timer, its line to the CPU
    const tw = Math.min(220 * z, W * 0.36), th = 104 * z;
    k.rect(pad, pad + 10, tw, th, `dev${s === 0 && ring < 1 ? ' ringing' : ''}`, 8, g);
    k.text(pad + 14, pad + 38 * z, 'タイマー', 'dev-t', { parent: g, size: 16 * z });
    k.text(pad + 14, pad + 62 * z, `${nf(V.period)} µs ごと`, 'dev-v', { parent: g, size: 14 * z });
    k.text(pad + 14, pad + 86 * z, `実行中は ${nf(V.floor)} 命令あける`, 'dev-n', { parent: g, max: tw - 28, size: 12 * z });
    const cx = pad + tw + 60 * z, cw = W - tw - 60 * z, cy = pad + 10;
    k.arrow(pad + tw, pad + 10 + th / 2, cx - 4, pad + 10 + th / 2, `int${ring > 0 ? ' on' : ''}`, g);
    k.text((pad + tw + cx) / 2, pad + th / 2, '割り込み', 'small', { parent: g, anchor: 'middle', size: 12 * z });
    // the CPU's registers as they change
    const ch = Math.min(k.h * 0.5, 270 * z);
    k.rect(cx, cy, cw, ch, 'cpu', 8, g);
    k.text(cx + 14, cy + 26 * z, 'CPU（myemu）', 'dev-t', { parent: g, size: 15 * z });
    const jumped = s >= 3 && (REDUCED || u > 0.5), masked = s >= 3, step = (ch - 52 * z) / 3;
    reg(k, g, cx + 12, cy + 40 * z, cw - 24, 'PC', jumped ? `${X.entry} irq_dispatch.entry` : `${seatName(FROM)}の続き（wfi_cpu）`, jumped ? 'hot' : '', z);
    reg(k, g, cx + 12, cy + 40 * z + step, cw - 24, 'SR', `ユーザー 0　IE ${masked ? '0（止めた）' : '1'}`, masked ? 'hot' : '', z);
    reg(k, g, cx + 12, cy + 40 * z + 2 * step, cw - 24, 'SP', `${seatName(FROM)}のスタック`, '', z);
    // the vector word the kernel wrote at boot
    const vy = pad + 10 + th + 30 * z;
    k.rect(pad, vy, tw, 70 * z, `vec${s === 1 ? ' hot' : ''}`, 6, g);
    k.text(pad + 12, vy + 22 * z, `${X.vectorAddr}（飛び先の語）`, 'reg-l', { parent: g, max: tw - 24, size: 11.5 * z });
    k.text(pad + 12, vy + 50 * z, X.entry, 'reg-v', { parent: g, size: 14 * z });
    if (s === 1) k.text(pad, vy + 70 * z + 22, 'IE が 1 で割り込みあり → 入る', 'callout', { parent: g, size: 13 * z, opacity: REDUCED ? 1 : k.span(u, 0.2, 0.7) });
    // the stack: PC then SR pushed
    const sy = cy + ch + 40 * z, sw = Math.min(W - 70, 420 * z), wh = 34 * z;
    k.text(pad, sy - 10, `${seatName(FROM)}のスタック（下へ伸びる）`, 'h', { parent: g, size: 13 * z });
    const pushed = s >= 2 ? (REDUCED ? 1 : (s === 2 ? k.span(u, 0, 0.9) : 1)) : 0;
    [['+60', 'PC（止めた所）', 0.3], ['+56', 'SR（止める前の状態）', 0.8]].forEach(([off, name, at], j) => {
      const on = pushed >= at, y = sy + j * (wh + 6);
      k.rect(pad, y, sw, wh, `word${on ? ' on cpu' : ''}`, 3, g);
      k.text(pad + 10, y + wh * 0.64, off, 'off', { parent: g, size: 12 * z });
      if (on) k.text(pad + 60 * z, y + wh * 0.66, name, 'wname', { parent: g, size: 13.5 * z });
    });
    if (s >= 2) { const sp = sy + 2 * (wh + 6) - 6; k.arrow(pad + sw + 46, sp, pad + sw + 6, sp, 'sp-arrow', g); k.text(pad + sw + 50, sp + 4, 'sp', 'sp-t', { parent: g, size: 13 * z }); }
    if (jumped) k.text(cx, cy + ch + 22 * z, `→ ${X.entry} の irq_dispatch.entry へ`, 'callout', { parent: g, size: 13 * z });
  },
  frame(k, g, s, u) {
    const pad = 20, z = clamp(k.h / 700, 0.8, 1.2), W = k.w - 2 * pad, colW = Math.min(W - 70, 440 * z);
    k.text(pad, pad + 16, `${seatName(FROM)}のスタックにできる枠（16 語）`, 'h', { parent: g, size: 14 * z });
    const t0 = V.frameA, wr = calls.filter((c) => c.fn === 'mem.write_word' && c.a < V.frameB);
    // when each word is written, in the interrupt's instructions; the step shows up to its own end
    const AT = { 60: 0, 56: 0, 52: 1, 48: 2 };
    for (let j = 0; j < 8; j++) AT[28 - 4 * j] = t0 + 1 + j;
    [32, 36, 40, 44].forEach((off, j) => { AT[off] = wr[j] ? wr[j].b : V.frameB; });
    const upto = [3, t0 + 10, V.frameB, V.frameB][s], from = [0, t0, wr[0] ? wr[0].a : t0 + 10, V.frameB][s];
    const ins = REDUCED ? upto : k.lerp(from, upto, k.span(u, 0, 0.9));
    const A = { x: pad, y: pad + 30, w: colW, h: k.h - pad - 30 - 30 };
    const { ys } = frameCol(k, g, A, (off) => ins >= AT[off]);
    if (s >= 1) for (const off of [32, 36, 40, 44]) if (ins < AT[off]) k.rect(A.x + 1, ys[off] - 12, A.w - 2, 24, 'reserved', 3, g);
    if (s >= 2) [[48, 32], [52, 36], [56, 40], [60, 44]].forEach(([src, dst]) => {
      if (ins < AT[dst] - 40) return;
      const x = A.x + A.w + 6, bend = 22 + (src - 48) * 2.5;
      k.path(`M${x},${ys[src]} C${x + bend},${ys[src]} ${x + bend},${ys[dst]} ${x + 6},${ys[dst]}`, `copy${ins < AT[dst] ? ' on' : ''}`, g);
    });
    if (s >= 3) {
      const y0 = ys[0];
      k.arrow(A.x + A.w + 70, y0, A.x + A.w + 6, y0, 'sp-arrow', g);
      k.text(A.x + A.w + 14, y0 + 26, 'sp（枠の先頭）', 'sp-t', { parent: g, size: 13 * z });
      k.text(A.x + A.w + 14, y0 + 46, 'これがスレッドのすべて', 'small', { parent: g, size: 12 * z });
    }
  },
  cause(k, g, s, u) {
    const pad = 20, z = clamp(k.w / 640, 0.75, 1.2), W = k.w - 2 * pad;
    k.text(pad, pad + 16, `理由の語 ${X.causeAddr}`, 'h', { parent: g, size: 14 * z });
    const n = CAUSES.length, cols = 5, bw = (W - (cols - 1) * 8) / cols, bh = 62 * z;
    CAUSES.forEach((l, j) => {
      const x = pad + (j % cols) * (bw + 8), y = pad + 30 + Math.floor(j / cols) * (bh + 8), on = j === 0 && s === 0;
      k.rect(x, y, bw, bh, `bit${on ? ' on' : ''}`, 6, g);
      k.text(x + bw / 2, y + bh * 0.42, String(1 << j), 'bit-v', { parent: g, anchor: 'middle', size: 15 * z });
      k.text(x + bw / 2, y + bh * 0.78, l, 'bit-l', { parent: g, anchor: 'middle', max: bw - 6, size: 12 * z });
    });
    const y2 = pad + 30 + 2 * (bh + 8) + 30 * z;
    k.text(pad, y2, s === 0 ? '読んだ値：1（タイマーだけ）' : '同じ値を書き戻した → 印が消えた', `big${s === 0 ? ' on' : ''}`, { parent: g, size: 18 * z });
    if (s >= 2) {
      const ifs = [['IRQ_CAUSE_SERIAL', 'シリアルの受信'], ['IRQ_CAUSE_MOUSE', 'mouse.drain_hw'], ['IRQ_CAUSE_KEYBOARD', 'keyboard.drain_hw'], ['IRQ_CAUSE_AUTOMATION', '自動操作'],
        ['IRQ_CAUSE_PRIVILEGE_VIOLATION', 'プロセスを終わらせる'], ['IRQ_CAUSE_PAGE_FAULT', 'プロセスを終わらせる'], ['IRQ_CAUSE_ILLEGAL_INSTRUCTION', 'プロセスを終わらせる'],
        ['IRQ_CAUSE_SYSCALL', 'syscall.dispatch'], ['IRQ_CAUSE_TIMER', 'scheduler.tick']];
      const lh = Math.min(28 * z, (k.h - y2 - 40) / ifs.length), seen = REDUCED ? ifs.length : Math.ceil(k.span(u, 0, 0.9) * ifs.length);
      ifs.forEach(([c, what], j) => {
        const y = y2 + 34 * z + j * lh, hit = c === 'IRQ_CAUSE_TIMER', on = j < seen;
        k.text(pad, y, `if (cause & ${c})`, `ifc${hit && on ? ' hit' : ''}`, { parent: g, size: 12 * z, opacity: on ? 1 : 0.3, max: W * 0.58 });
        k.text(pad + W * 0.6, y, `${on ? (hit ? '○ ' : '× ') : ''}${what}`, `ifc${hit && on ? ' hit' : ''}`, { parent: g, size: 12 * z, opacity: on ? 1 : 0.3, max: W * 0.4 });
      });
    }
  },
  seats(k, g, s, u) {
    const pad = 20, W = k.w - 2 * pad, z = clamp(k.w / 640, 0.8, 1.15);
    k.text(pad, pad + 16, `鳴る直前（${nf(T.at)} 命令目）の席：g_threads`, 'h', { parent: g, size: 14 * z });
    const A = { x: pad, y: pad + 32, w: W, h: Math.min(k.h * 0.62, k.h - pad - 120) };
    const box = seats(k, g, A, 0, { lit: s === 1 ? TO : s === 2 ? FROM : null, dim: s >= 1, woken: s >= 1 });
    const by = A.y + A.h + 30 * z, a = REDUCED ? 1 : k.span(u, 0.1, 0.8);
    if (s === 1) {
      const f = box[FROM], t = box[TO];
      k.arrow(f.x + f.w / 2, f.y + f.h, t.x + t.w / 2, t.y, 'notify', g);
      k.text(pad, by, `${nf(runnableAt)} 命令目：notify（返事）で Blocked → Runnable`, 'callout', { parent: g, size: 13.5 * z, opacity: a, max: W });
      k.text(pad, by + 24 * z, 'Editor の枠の r1・r2 に、syscall の答えも書いておく', 'small', { parent: g, size: 12.5 * z, opacity: a, max: W });
    }
    if (s === 2) {
      k.text(pad, by, `${nf(V.wfiAt)} 命令目から：WFI で眠る（Blocked のまま CPU の上）`, 'callout', { parent: g, size: 13.5 * z, opacity: a, max: W });
      k.text(pad, by + 24 * z, 'notify は状態を変えるだけ。切り替えは次の割り込みで', 'small', { parent: g, size: 12.5 * z, opacity: a, max: W });
    }
  },
  scan(k, g, s, u) {
    const pad = 20, W = k.w - 2 * pad, z = clamp(k.w / 640, 0.8, 1.15);
    k.text(pad, pad + 16, s === 0 ? 'switch_out：席 0 に枠の番地を書き留める' : `席 ${FROM + 1} から順に thread.runnable で見る`, 'h', { parent: g, size: 14 * z, max: W });
    const A = { x: pad, y: pad + 32, w: W, h: Math.min(k.h * 0.62, k.h - pad - 120) };
    // the seats looked at so far: from the one after the current, in order, until a runnable one
    const order = [FROM + 1, FROM + 2, FROM + 3].filter((x) => RUN.seats[String(x)]);
    const p = REDUCED ? 1 : k.span(u, 0, 0.9);
    const count = s === 0 ? 0 : s === 1 ? Math.min(2, 1 + Math.floor(p * 2)) : order.length;
    const marks = {};
    order.slice(0, count).forEach((x) => { marks[x] = x === TO ? '○' : '×'; });
    const scanAt = count ? order[count - 1] : null;
    const box = seats(k, g, A, 0, { marks, scan: scanAt, lit: s === 2 ? TO : s === 0 ? FROM : null, dim: s === 0, woken: true });
    const by = A.y + A.h + 30 * z;
    if (s === 0) {
      const f = box[FROM];
      k.text(f.x + 12, f.y + f.h + 26 * z, 'saved_kernel_sp ← 枠の先頭', 'callout', { parent: g, size: 13 * z, opacity: REDUCED ? 1 : k.span(u, 0.2, 0.8) });
      k.text(pad, by + 20 * z, 'state は Blocked のまま（Running だった席だけ Runnable に戻す）', 'small', { parent: g, size: 12.5 * z, max: W });
    } else {
      k.text(pad, by, `1 席 ${nf(V.check)} 命令。${s === 2 ? `席 ${TO} の ${seatName(TO)} で止まる` : '席 1・2 は Blocked'}`, 'callout', { parent: g, size: 13.5 * z, max: W });
    }
  },
  switch(k, g, s, u) {
    const pad = 20, W = k.w - 2 * pad, z = clamp(Math.min(k.w / 640, k.h / 700), 0.75, 1.15);
    const ins = [one('process.get_pdbr').b + 30, one('thread.saved_kernel_sp').b, LEN - 2, LEN][s];
    k.text(pad, pad + 16, ['今の席と、ページ表', 'KERNEL_SP と、戻る枠', 'Editor の枠から戻る', 'iret：Editor が走る'][s], 'h', { parent: g, size: 14 * z });
    if (s <= 1) {
      // the seats when there is room for them; a short figure keeps the registers, which are the point here
      const room = k.h >= 520, A = { x: pad, y: pad + 30, w: W, h: room ? Math.min(k.h * 0.36, 260 * z) : 0 };
      if (room) seats(k, g, A, ins, { lit: TO, dim: true, woken: true });
      else k.text(pad, pad + 40, `今の席：${FROM} → ${TO}（${seatName(TO)}、${STATE_AT(TO, ins)[0]}）`, 'callout', { parent: g, size: 13, max: W });
      const y2 = A.y + A.h + (room ? 28 * z : 30), tw = Math.min(170 * z, (W - 40) / 3);
      reg(k, g, pad, y2, W - 2 * tw - 40, `PDBR ${X.pdbrAddr}`, `${seatName(TO)} の表`, 'hot', z);
      [['カーネルの表', false], [`${seatName(TO)} の表`, true]].forEach(([l, on], j) => {
        const x = pad + W - 2 * tw - 20 + j * (tw + 20), th = 96 * z;
        k.rect(x, y2, tw, th, `pt${on ? ' on' : ''}`, 6, g);
        for (let r = 0; r < 4; r++) k.rect(x + 10, y2 + 30 * z + r * ((th - 40 * z) / 4), tw - 20, (th - 40 * z) / 4 - 3, 'pt-row', 2, g);
        k.text(x + 10, y2 + 20 * z, l, 'small', { parent: g, max: tw - 20, size: 12 * z });
      });
      if (s === 1) {
        const y3 = y2 + 120 * z;
        reg(k, g, pad, y3, W, `KERNEL_SP ${X.kspAddr}`, `${seatName(TO)} のユーザースタックの場所`, 'hot', z);
        k.text(pad, y3 + 74 * z, `返す値：${seatName(TO)} の枠の番地（saved_kernel_sp）`, 'callout', { parent: g, size: 13.5 * z, max: W, opacity: REDUCED ? 1 : k.span(u, 0.3, 0.9) });
      }
      return;
    }
    // the Editor's frame popped back into the registers, then iret
    const colW = Math.min(W * 0.52, 340 * z), A = { x: pad, y: pad + 30, w: colW, h: k.h - pad - 60 };
    const base = one('irq_resume').a, p = REDUCED ? 1 : k.span(u, 0, 0.9);
    const at = s === 2 ? base + p * 11 : base + 13;
    const popAt = (off) => (off <= 28 ? base + 1 + off / 4 : off === 32 ? base + 9 : off === 36 ? base + 10 : off <= 52 ? base + 11 : base + 12);
    frameCol(k, g, A, () => true, { gone: (off) => at >= popAt(off), note: (off) => (off >= 56 ? 'iret が戻す' : off >= 40 ? '飛ばす' : off >= 32 ? `pop ${off === 32 ? 'bp' : 'lr'}` : 'pop') });
    const rx = pad + colW + 24, rw = W - colW - 24, done = s === 3;
    reg(k, g, rx, A.y, rw, 'SR', done ? 'ユーザー 1　IE 1' : 'ユーザー 0　IE 0', done ? 'hot' : '', z);
    reg(k, g, rx, A.y + 62 * z, rw, 'SP', done ? 'Editor のユーザースタック' : 'Editor の枠', done ? 'hot' : '', z);
    reg(k, g, rx, A.y + 124 * z, rw, 'PC', done ? 'sys_wait_notification の続き' : 'irq_resume', done ? 'hot' : '', z);
    if (done) {
      const chain = (T.resumes || []).slice(-5), cy = A.y + 200 * z;
      k.text(rx, cy, 'Editor が戻る呼び出しの列', 'small', { parent: g, size: 12 * z });
      chain.forEach((fn, j) => k.text(rx + j * 8, cy + 22 * z + j * 19 * z, `${j ? '└ ' : ''}${fn}`, `chain${j === chain.length - 1 ? ' on' : ''}`, { parent: g, max: rw - j * 8, size: 12 * z }));
    }
  },
  flame(k, g, s, u, sec) {
    const pad = 20, W = k.w - 2 * pad, z = clamp(k.w / 640, 0.8, 1.15);
    k.text(pad, pad + 16, `割り込み 1 回の ${nf(LEN)} 命令：呼んだ関数の列`, 'h', { parent: g, size: 14 * z });
    const rowH = clamp(k.h * 0.034, 15, 22), A = { x: pad, y: pad + 40, w: W, h: rowH * 7, rowH };
    flame(k, g, A, sec === 's8' && s === 0 && !REDUCED ? k.lerp(0, LEN, k.span(u, 0, 0.95)) : LEN);
    if (sec === 's8' && s >= 1 || sec === 's9') {
      const y = A.y + A.h + 80 * z, maxW = W, a = REDUCED || sec === 's9' ? 1 : k.span(u, 0, 0.8);
      const bars = [[`${seatName(FROM)}が持っていた`, T.ran, 'th-os'], ['この割り込み', LEN, 'lamp'], [`入口を通った ${V.irqs} 回の合計`, handlers, 'kern']];
      const big = Math.max(...bars.map((b) => b[1]));
      bars.forEach(([l, n, c], j) => {
        const yy = y + j * 54 * z;
        k.text(pad, yy, l, 'small', { parent: g, size: 12.5 * z });
        k.text(pad + W, yy, `${nf(n)} 命令`, 'bar-t', { parent: g, size: 12.5 * z, anchor: 'end' });
        k.rect(pad, yy + 8, Math.max(3, (n / big) * maxW * a), 22 * z, `bar ${c}`, 3, g);
      });
    }
  },
};

// ---- the steps: which one is being read, and the figure following it ----
const steps = [];
for (const sec of document.querySelectorAll('.sec[data-fig]')) {
  const own = [...sec.querySelectorAll(':scope > .step')];
  own.forEach((e, k) => steps.push({ e, sec, fig: sec.dataset.fig, k, n: own.length, title: sec.dataset.title, no: sec.querySelector('.no')?.textContent || '' }));
}
let cur = -1, t0 = 0, raf = 0, playing = 0;
const figTitle = document.getElementById('fig-title'), figStep = document.getElementById('fig-step');
function draw() {
  raf = 0;
  const st = steps[cur];
  if (!st) return;
  const w = view.clientWidth, h = view.clientHeight;
  if (!w || !h) return;
  view.setAttribute('viewBox', `0 0 ${w} ${h}`);
  view.replaceChildren();
  const u = REDUCED ? 1 : clamp((performance.now() - t0) / 1100, 0, 1);
  const k = kit(w, h);
  FIGS[st.fig](k, k.g('fig'), st.k, u, st.sec.id);
  if (u < 1) raf = requestAnimationFrame(draw);
}
function activate(i) {
  i = clamp(i, 0, steps.length - 1);
  if (i === cur) return;
  cur = i;
  const st = steps[i];
  steps.forEach((s, j) => s.e.classList.toggle('on', j === i));
  highlight(st.e.dataset.hl);
  figTitle.textContent = `${st.no}　${st.title}`;
  figStep.textContent = `${st.k + 1} / ${st.n}`;
  view.setAttribute('aria-label', `${st.title}、${st.k + 1} / ${st.n}`);
  t0 = performance.now();
  if (!raf) raf = requestAnimationFrame(draw);
}
const narrow = () => matchMedia('(max-width: 980px)').matches;
const readingLine = () => (narrow() ? document.getElementById('fig').getBoundingClientRect().bottom + 40 : innerHeight * 0.42);
function pick() {
  const line = readingLine();
  let best = 0;
  steps.forEach((s, j) => { if (s.e.getBoundingClientRect().top <= line) best = j; });
  activate(best);
}
function goStep(i) {
  i = clamp(i, 0, steps.length - 1);
  const r = steps[i].e.getBoundingClientRect();
  scrollTo({ top: scrollY + r.top - readingLine() + 8, behavior: REDUCED ? 'auto' : 'smooth' });
  activate(i);
}
addEventListener('scroll', () => requestAnimationFrame(pick), { passive: true });
new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(draw); }).observe(view);
document.getElementById('fig-prev').addEventListener('click', () => { stopPlay(); goStep(cur - 1); });
document.getElementById('fig-next').addEventListener('click', () => { stopPlay(); goStep(cur + 1); });
const playBtn = document.getElementById('fig-play'), say = document.getElementById('fig-say');
function stopPlay() { clearInterval(playing); playing = 0; playBtn.textContent = '▶ 再生'; say.textContent = ''; }
playBtn.addEventListener('click', () => {
  if (playing) { stopPlay(); return; }
  playBtn.textContent = '■ 止める';
  say.textContent = '段落を 6 秒ごとに進める';
  if (cur >= steps.length - 1) goStep(0); else goStep(cur + 1);
  playing = setInterval(() => { if (cur >= steps.length - 1) stopPlay(); else goStep(cur + 1); }, 6000);
});
addEventListener('wheel', () => { if (playing) stopPlay(); }, { passive: true });
addEventListener('touchstart', () => { if (playing) stopPlay(); }, { passive: true });

// ---- where the numbers and the code come from ----
(() => {
  const ul = document.getElementById('sources');
  const li = (s) => el('li', {}, ul, s);
  li(`コード：${Object.entries(C.sources).map(([k, v]) => `${k} ${v}`).join('、')} のものを、関数の名前や行の中身で切り出した（record.py）。行番号とリンクはそのコミットのもの。`);
  li(`数：${RUN.title_text ? `Editor の題が「${RUN.title_text.before}」から「${RUN.title_text.after}」に変わった` : ''} x の 1 回を、MyProfiler の記録の仕方で、エミュレータがすべての呼び出しと割り込みとスレッドの切り替えを書き出した記録（${(RUN.date || '').slice(0, 10)}、${Object.entries(RUN.sources || {}).map(([k, v]) => `${k} ${v}`).join('、')}）。命令の数はそこから数えた。`);
  li('作り方：python3 docs/atlas/pages/whole/record_films.py が記録を取り、python3 docs/atlas/pages/learn-interrupts/record.py がコードと数をこの章の data/chapter.json に書く。make atlas がページにする。');
})();
pick();
