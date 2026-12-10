// 第 1 章「全体像」. The text scrolls on the left; the figure on the right follows the step being read. Every figure is
// drawn from data/chapter.json: x typed into the Editor once, followed from the key to the pixels through every layer.
// Where each step happened comes from the trace every chapter follows (films.json, docs/atlas/traces/ui-request.json);
// whose code ran, what each paint cost and the pictures come from the same key recorded again (run.json, record.py --run).
// include: _course/course.js

// ---- the run, in the numbers the text quotes ----
const F = C.facts, R = C.run, FL = C.films, MK = C.marks;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mark = (fn, k = 0) => (MK[fn] || [])[k] || [null, null, null];
const markAfter = (fn, at, th) => (MK[fn] || []).find((m) => m[0] >= at && (th == null || m[2] === th)) || [null, null, null];
const len = (fn, k = 0) => { const m = mark(fn, k); return m[0] == null ? null : m[1] - m[0]; };
const pct2 = (a, b) => (b ? `${((a / b) * 100).toFixed(2)}%` : '?');
const seatOf = (label) => Number(Object.keys(FL.threads).find((t) => FL.threads[t] === label));
const COMP = seatOf('kernel: compositor.run'), ED = seatOf('editor');
const bandsOf = (t) => FL.bands.filter((b) => b[2] === t);
const timers = FL.irqs.filter((x) => x.cause.includes('timer'));
const edSys = FL.irqs.filter((x) => x.thread === ED && x.cause.includes('syscall'));
const what = (x) => x.service || x.syscall;
const svc = (name, k = 0) => edSys.filter((x) => what(x) === name)[k] || {};
const LAYER = {};
for (const [, l, n] of R.layers) LAYER[l] = (LAYER[l] || 0) + n;
const TH = R.threads, SP = R.spaces;
const [P0, P1] = R.paints;
const PAINT = P0.ins + P1.ins, END = FL.end;
const pxOf = (i) => sum(R.changed[i].boxes.map((b) => b[4]));
const set1 = mark('ui_protocol.set_text', 0), set2 = mark('ui_protocol.set_text', 1);
const notifyEd = markAfter('scheduler.notify_pid', set1[1], COMP);
const notifyEd2 = markAfter('scheduler.notify_pid', set2[1], COMP);
const edBands = bandsOf(ED);
const tick2 = timers.find((x) => x.switch && x.switch[2] === ED && x.at > set1[1]) || {};
if (sum(Object.values(LAYER)) !== END) console.warn('章: 層ごとの命令の和が全体と合わない');
const V = {
  end: END, swap0: FL.swaps[0][0], swap1: FL.swaps[1][0], px0: pxOf(0), px1: pxOf(1),
  ramMB: F.ram / 2 ** 20, dispW: F.display_w, dispH: F.display_h, ssdGB: (F.ssd_block * F.ssd_blocks) / 2 ** 30,
  fwBytes: R.images.firmware.bytes, kernelBytes: R.images.kernel.bytes, editorBytes: R.images.editor.bytes, kernelBlock: F.kernel_block,
  kbdDepth: F.kbd_depth, kbdChar: F.kbd_char, causeKbd: F.cause_keyboard, keyQueue: F.key_queue,
  dispatchAt: mark('irq_dispatch.dispatch')[0], drainA: mark('keyboard.drain_hw')[0], drainB: mark('keyboard.drain_hw')[1], compAt: bandsOf(COMP)[0][0],
  dkeAt: mark('dom_widgets.dispatch_key_event')[0], insertA: mark('dom_text_edit.input_insert')[0], insertB: mark('dom_text_edit.input_insert')[1],
  evChange: F.event_kind.CHANGE, evCaret: F.event_kind.CARET, msgWords: F.msg_words, pushAt: mark('app_events.push')[0],
  pfAt: P0.at, tick1: timers[0].at,
  edAt: edBands[0][0], pollAt: svc('POLL').at, editedA: mark('Editor.edited')[0], editedB: mark('Editor.edited')[1], titleAt: mark('elements.Window_title')[0],
  reqFields: F.request_fields.length, domUI: F.domain.UI, opSetText: F.ui_op.SET_TEXT, titleLen: FL.title_text.after.length, osCall: F.os_call_r1,
  reqAt: svc('REQUEST').at, readLen: len('request_gateway.read_user_request'), copyLen: len('request_gateway.copy_request_strings'), slots: F.slots,
  replyTry: svc('REPLY').at, backAt: edBands[0][1],
  setTextA: set1[0], setTextB: set1[1], notifyEdB: notifyEd[1], tick2: tick2.at, switch2: edBands[1] ? edBands[1][0] : null,
  replyAt: (edSys.find((x) => what(x) === 'REPLY' && edBands[1] && x.at > edBands[1][0]) || {}).at, req2At: svc('REQUEST', 1).at,
  syscalls: edSys.length, sysPoll: edSys.filter((x) => what(x) === 'POLL').length, sysReq: edSys.filter((x) => what(x) === 'REQUEST').length,
  sysReply: edSys.filter((x) => what(x) === 'REPLY').length, sysWait: edSys.filter((x) => what(x) === 'WAIT_NOTIFICATION').length,
  paint0: P0.ins, dma0: P0.dma, rects1: P1.rects, paint1: P1.ins, dma1: P1.dma,
  thComp: TH[String(COMP)], thEd: TH[String(ED)], thIdle: TH['-1'], spKernel: SP.kernel, spEd: SP.editor, edKernel: TH[String(ED)] - SP.editor,
  lyOs: LAYER.os, lyKernel: LAYER.kernel, lyStd: LAYER.std, lySdk: LAYER.sdk, lyApp: LAYER.app,
  paint: PAINT, paintPct: pct(PAINT, END), appPct: pct2(LAYER.app, END),
};
const X = { io: hex8(F.io), kernelBase: hex8(F.kernel_base), cause: hex8(F.irq_cause), entry: hex8(R.kernel_symbols['irq_dispatch.entry']),
  vram: hex8(F.vram), swapAddr: hex8(F.swap_addr) };

// ---- the parts the figures share ----
const NODE = Object.fromEntries(R.nodes.map((n) => [n.id, n]));
const WIN = R.nodes.find((n) => n.role === 'window' && n.name === 'Editor');
const TEXT = R.nodes.find((n) => n.test === 'editor-text'), POS = R.nodes.find((n) => n.test === 'editor-position');
const BAR = R.nodes.find((n) => n.role === 'toolbar'), TERM = R.nodes.find((n) => n.role === 'window' && n.name === 'Terminal');
const PIC = { w: R.parts.window[2] / 2, h: R.parts.window[3] / 2, tw: R.parts.taskbar[2] / 2, th: R.parts.taskbar[3] / 2 };
const img = (k, g, name, x, y, w, h, attrs = {}) => {
  if (!D.data[name]) { console.warn(`章: 絵 ${name} が無い`); return null; }
  return k.put('image', { href: D.data[name], x, y, width: w, height: h, preserveAspectRatio: 'none', ...attrs }, g);
};
const LY = { app: 'Editor', sdk: 'SDK', std: '標準ライブラリ', os: 'OS', kernel: 'カーネル', contracts: '決まり', asm: 'アセンブリ', firmware: 'ファームウェア' };
const man = (n) => `${(Math.round(n / 1000) / 10).toLocaleString('ja-JP')} 万`;
function ruler(k, g, A, upto, opts = {}) {
  const Xr = (i) => A.x + (i / END) * A.w;
  k.line(A.x, A.y, A.x + A.w, A.y, 'ov-axis', g);
  if (upto > 0) k.rect(A.x, A.y - 5, Xr(upto) - A.x, 10, 'ov-run', 3, g);
  for (let i = 0; i <= END; i += 250000) {
    k.line(Xr(i), A.y + 5, Xr(i), A.y + 10, 'ov-tick', g);
    if (!opts.bare) k.text(Xr(i), A.y + 23, i ? `${i / 10000} 万` : '0', 'ov-axis-t', { parent: g, anchor: 'middle', size: 11 });
  }
  return Xr;
}
// a mark on a time axis, its label under the axis's numbers
function pin(k, g, x, y, label, cls, o = {}) {
  k.circle(x, y, 5.5, `ov-mark ${cls || ''}`, g);
  if (label) k.text(clamp(x, o.lo ?? 0, o.hi ?? 1e9), y + (o.dy || 42), label, o.tcls || 'callout', { parent: g, anchor: o.anchor || 'middle', size: o.size || 12, opacity: o.opacity });
}
function regBox(k, g, x, y, w, h, label, value, cls = '', z = 1) {
  k.rect(x, y, w, h, `ov-reg ${cls}`, 6, g);
  k.text(x + 10, y + h * 0.4, label, 'ov-k', { parent: g, max: w - 20, size: 11 * z });
  k.text(x + 10, y + h * 0.8, value, 'ov-reg-v mono', { parent: g, max: w - 20, size: 13 * z });
}
// a horizontal bar of parts, as far as u of its width: [[label, n, cls]]
function bar(k, g, A, parts, total, u = 1, o = {}) {
  let x = A.x;
  const out = [], W = A.w * u;
  for (const [label, n, cls] of parts) {
    const w = (n / total) * A.w, vis = Math.max(0, Math.min(w, A.x + W - x));
    if (vis > 0) k.rect(x, A.y, Math.max(vis, n ? 1.5 : 0), A.h, cls, 2, g);
    if (vis >= w - 0.5 && w > (o.minLabel || 70) && label) {
      if (o.two) {
        k.text(x + 8, A.y + A.h / 2 - 2, label, 'ly-t', { parent: g, max: w - 14, size: o.size || 12 });
        k.text(x + 8, A.y + A.h / 2 + 14, nf(n), 'ly-t mono', { parent: g, max: w - 14, size: (o.size || 12) - 0.5 });
      } else k.text(x + 8, A.y + A.h / 2 + 4.5, label, 'ly-t', { parent: g, max: w - 14, size: o.size || 12 });
    }
    out.push({ x, w, n, label, cls });
    x += w;
  }
  return out;
}
// a ring of slots, as the kernel keeps its queues: n slots round a circle, some full, one just written
function ring(k, g, cx, cy, r, n, full, fresh, o = {}) {
  const th = o.thick || Math.max(8, r * 0.22), gapA = (Math.PI * 2) / n;
  for (let j = 0; j < n; j++) {
    const a0 = -Math.PI / 2 + j * gapA + gapA * 0.08, a1 = a0 + gapA * 0.84;
    const p = (a, rr) => [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
    const [x0, y0] = p(a0, r), [x1, y1] = p(a1, r), [x2, y2] = p(a1, r - th), [x3, y3] = p(a0, r - th);
    const cls = j === fresh ? 'ov-slot new' : full.includes(j) ? 'ov-slot full' : 'ov-slot';
    k.path(`M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1} L${x2},${y2} A${r - th},${r - th} 0 0 0 ${x3},${y3} Z`, cls, g);
  }
  return (j, rr = r + 12) => { const a = -Math.PI / 2 + (j + 0.5) * gapA; return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]; };
}

// the Editor's own stack at the moment a step of section 5 talks about: frames from main up, each coloured by whose
// code it is, with the instruction where the trace saw it entered
function stackPanel(k, g, s, u, A, z) {
  const at = (fn, from = V.edAt) => markAfter(fn, from, ED)[0];
  const STACKS = [
    [['editor.main', 'app'], ['app.run<Editor>', 'sdk'], ['runtime.next', 'sdk', at('runtime.next')], ['app_transport.poll', 'sdk', at('app_transport.poll')],
      ['myos_service.call', 'std', at('myos_service.call')], ['os_call', 'std', at('os_call')]],
    [['editor.main', 'app'], ['app.run<Editor>', 'sdk'], ['runtime.next', 'sdk', at('runtime.next')], ['runtime.call_handler', 'sdk', at('runtime.call_handler')],
      ['Editor.edited', 'app', V.editedA], ['Editor.retitle', 'app']],
    [['editor.main', 'app'], ['app.run<Editor>', 'sdk'], ['Editor.__view_update', 'app'], ['elements.Window_title', 'sdk', V.titleAt], ['elements.send_text', 'sdk', at('elements.send_text')],
      ['runtime.send', 'sdk', at('runtime.send')], ['app_transport.request', 'sdk', at('app_transport.request')], ['myos_service.call', 'std', at('myos_service.call', V.titleAt)], ['os_call', 'std', at('os_call', V.titleAt)]],
  ];
  const frames = STACKS[s], sys = s === 0 ? `SYSCALL：OS_CALL(POLL) ${nf(V.pollAt)}` : s === 2 ? `SYSCALL：OS_CALL(REQUEST) ${nf(V.reqAt)}` : null;
  const n = frames.length + (sys ? 1 : 0), fh = clamp((A.h - 24) / n - 3, 14, 26 * z), fw = Math.min(A.w * 0.66, 400 * z);
  k.text(A.x, A.y, 'Editor のスタック（下が先に呼んだ関数。数は入った命令目）', 'small', { parent: g, size: 11.5 * z, max: A.w });
  const shown = REDUCED ? frames.length : Math.ceil(k.span(u, 0, 0.75) * frames.length);
  const base = A.y + 10 + (n - 1) * (fh + 3);
  frames.forEach(([name, layer, when], j) => {
    if (j >= shown) return;
    const y = base - j * (fh + 3);
    k.rect(A.x, y, fw, fh, `ly-${layer}`, 4, g);
    k.text(A.x + 8, y + fh * 0.7, name, 'ly-t mono', { parent: g, size: Math.min(11.5 * z, fh * 0.62), max: fw * 0.66 });
    if (when) k.text(A.x + fw - 8, y + fh * 0.7, nf(when), 'ly-t mono', { parent: g, anchor: 'end', size: Math.min(11 * z, fh * 0.6) });
  });
  if (sys && shown >= frames.length) {
    const y = base - frames.length * (fh + 3);
    k.rect(A.x, y, fw, fh, 'ov-reg hot', 4, g);
    k.text(A.x + 8, y + fh * 0.7, `${sys} → カーネルへ`, 'callout', { parent: g, size: Math.min(11.5 * z, fh * 0.62), max: fw - 16 });
  }
  const lx = A.x + fw + 18;
  [['app', 'Editor のコード'], ['sdk', 'SDK'], ['std', '標準ライブラリ']].forEach(([l, name], j) => {
    const y = base - j * 22 * z;
    k.rect(lx, y + 2, 14, 14, `ly-${l}`, 3, g);
    k.text(lx + 20, y + 13, name, 'small', { parent: g, size: 11.5 * z, max: A.x + A.w - lx - 20 });
  });
}

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // 1. the Editor's window as the screen showed it, and where on the run each frame came
  screen(k, g, s, u) {
    const pad = 16, z = clamp(k.w / 680, 0.66, 1.1), compact = k.h < 520;
    const cur = ['before', '0', '1'][s], prev = ['before', 'before', '0'][s];
    const fade = REDUCED || s === 0 ? 1 : k.span(u, 0.05, 0.55);
    const rulerH = compact ? 50 : 108;
    if (!compact) k.text(pad, pad + 14, 'Editor の窓とタスクバー（エミュレータの画面から切り抜いた画素）', 'h', { parent: g, size: 13 * z, max: k.w - 2 * pad });
    const top = compact ? 8 : pad + 30, room = k.h - top - rulerH - (compact ? 8 : 26);
    const sc = Math.min((k.w - 2 * pad) / PIC.w, room / (PIC.h + PIC.th + 8));
    const Wi = PIC.w * sc, Hi = PIC.h * sc, x0 = (k.w - Wi) / 2, y0 = top, ty = y0 + Hi + 8 * sc;
    k.rect(x0 - 1, y0 - 1, Wi + 2, Hi + 2, 'ov-frame', 4, g);
    img(k, g, `window-${prev}.png`, x0, y0, Wi, Hi);
    img(k, g, `window-${cur}.png`, x0, y0, Wi, Hi, { opacity: fade });
    img(k, g, `taskbar-${prev}.png`, x0, ty, PIC.tw * sc, PIC.th * sc);
    img(k, g, `taskbar-${cur}.png`, x0, ty, PIC.tw * sc, PIC.th * sc, { opacity: fade });
    // where the frames changed the screen, from the pixels: each box in the picture it falls in
    const place = (b) => {
      const inBar = b[1] >= R.parts.taskbar[1];
      const ox = inBar ? R.parts.taskbar[0] : R.parts.window[0], oy = inBar ? R.parts.taskbar[1] : R.parts.window[1];
      return { x: x0 + ((b[0] - ox) / 2) * sc, y: (inBar ? ty : y0) + ((b[1] - oy) / 2) * sc, w: (b[2] / 2) * sc, h: (b[3] / 2) * sc, n: b[4], bar: inBar };
    };
    const names = ['本文', '題', '行と列', 'タスクバー'];
    const all = [...R.changed[0].boxes.map((b) => [b, 0]), ...R.changed[1].boxes.map((b) => [b, 1])];
    all.forEach(([b, f], j) => {
      const p = place(b), m = 5 + 3 * sc, live = s > 0 && f === s - 1;
      if (!(s === 0 || live)) return;
      const a = live ? (REDUCED ? 1 : k.span(u, 0.35, 0.8)) : 1;
      k.rect(p.x - m, p.y - m, p.w + 2 * m, p.h + 2 * m, `ov-ring${live ? '' : ' soft'}`, 5, g, { opacity: a });
      const text = live ? `${names[j]} ${nf(p.n)} 画素` : `${j + 1} ${names[j]}`, size = (compact ? 11 : 12) * z;
      if (j === 1) k.text(p.x + p.w / 2, p.y + p.h + m + 14 * z, text, live ? 'callout' : 'ov-note', { parent: g, anchor: 'middle', size, opacity: a });
      else if (p.bar) k.text(p.x + p.w / 2, ty + PIC.th * sc + 15 * z, text, live ? 'callout' : 'ov-note', { parent: g, anchor: 'middle', size, opacity: a });
      else k.text(p.x + p.w + m + 6, p.y + p.h / 2 + 4, text, live ? 'callout' : 'ov-note', { parent: g, size, opacity: a });
    });
    // the run: from the key to the second frame
    const A = { x: pad + 10, y: k.h - rulerH + (compact ? 14 : 36), w: k.w - 2 * pad - 20 };
    if (!compact) k.text(pad, A.y - 22, `x を入れてからの命令（全部で ${nf(END)}）`, 'small', { parent: g, size: 12 * z });
    const at = [0, V.swap0, V.swap1][s], from = [0, 0, V.swap0][s];
    const now = REDUCED ? at : k.lerp(from, at, k.span(u, 0, 0.6));
    const Xr = ruler(k, g, A, now, { bare: compact });
    const o = { lo: A.x + 36, hi: A.x + A.w - 48, size: 12 * z, dy: compact ? 22 : 42 };
    pin(k, g, Xr(0), A.y, s === 0 ? '0：x を入れる' : '', 'done', { ...o, anchor: 'start', lo: A.x - 4 });
    if (s >= 1) pin(k, g, Xr(Math.min(now, V.swap0)), A.y, `1 枚目 ${nf(Math.min(now, V.swap0))}`, s === 1 ? '' : 'done', { ...o, tcls: s === 1 ? 'callout' : 'small' });
    if (s === 2) pin(k, g, Xr(now), A.y, `2 枚目 ${nf(now)}`, '', { ...o, anchor: 'end', hi: A.x + A.w + 6 });
  },

  // 2. what MyComputer is made of: the strata of privilege, the images in them, and the tools on the host
  layers(k, g, s, u) {
    const pad = 12, z = clamp(Math.min(k.w / 690, k.h / 740), 0.62, 1.06), compact = k.h < 520, W = k.w - 2 * pad;
    const lit = ['machine', 'kernel', 'user', 'host'][s];
    const a = REDUCED ? 1 : k.span(u, 0.05, 0.75);
    const rows = compact ? [['user', 1], ['w1', 0.22], ['kernel', 1.1], ['w2', 0.22], ['machine', 1.35], ['host', 0.85]]
      : [['user', 1.2], ['w1', 0.26], ['kernel', 1.45], ['w2', 0.26], ['machine', 2], ['host', 1.05]];
    const total = sum(rows.map((r) => r[1])), top = pad, H = k.h - 2 * pad, Y = {};
    let y = top;
    for (const [key, w] of rows) { Y[key] = { y, h: (w / total) * H }; y += (w / total) * H; }
    const NAME = { user: 'ユーザーモード', kernel: 'カーネルモード', machine: '機械（Rust の myemu が真似る）', host: 'ホスト（Linux）：作る道具' };
    const CLS = { user: 'ly-app', kernel: 'ly-kernel', machine: 'ly-machine', host: 'ly-host' };
    for (const key of ['user', 'kernel', 'machine', 'host']) {
      const r = Y[key], on = key === lit;
      k.rect(pad, r.y + 2, W, r.h - 4, `ov-stratum ${CLS[key]}`, 10, g, { opacity: on ? 0.5 : 0.16 });
      k.text(pad + 10, r.y + 17 * z + 3, NAME[key], 'h', { parent: g, size: 12.5 * z, opacity: on ? 1 : 0.6, max: W - 20 });
    }
    const wall = (r, label, on) => {
      const yy = r.y + r.h / 2;
      k.line(pad, yy, pad + W, yy, 'ov-wall', g, { opacity: on ? 1 : 0.5 });
      if (!compact || on) k.text(pad + W - 6, yy - 5, label, on ? 'callout' : 'ov-wall-t', { parent: g, anchor: 'end', size: 11.5 * z, max: W - 20 });
    };
    wall(Y.w1, compact ? `SYSCALL ${V.syscalls} 回` : `SYSCALL で下へ・iret で上へ（このキーで Editor は ${V.syscalls} 回）`, lit === 'user');
    const devIrqs = FL.irqs.filter((x) => !x.cause.includes('syscall'));
    wall(Y.w2, compact ? `I/O レジスタと割り込み ${devIrqs.length} 回` : `装置は ${X.io} からの番地で読み書き・割り込みで知らせる（このキーで ${devIrqs.length} 回：キー ${devIrqs.filter((x) => x.cause.includes('keyboard')).length}・タイマー ${devIrqs.filter((x) => x.cause.includes('timer')).length}）`, lit === 'machine');
    const IM = R.images, bx = pad + 10, bw = W - 20;
    const comp = (im, order) => order.map(([key, cls]) => [LY[key] || key, im.code[key] || 0, cls]).filter((p) => p[1] > 0);
    const dim = (key) => (key === lit ? 1 : 0.55);
    // the Editor's process: its own page table, the code it is made of
    {
      const r = Y.user, on = lit === 'user', yy = r.y + 26 * z, eh = r.h - 32 * z, ew = compact ? bw : bw * 0.74;
      k.rect(bx, yy, ew, eh, `ov-box${on ? ' on' : ''}`, 8, g, { opacity: dim('user') });
      k.text(bx + 10, yy + 16 * z, compact ? `Editor：${IM.editor.file} ${nf(IM.editor.bytes)} バイト` : `Editor（席 ${ED}）：${IM.editor.file} ${nf(IM.editor.bytes)} バイト、自分のページ表で ${hex8(IM.editor.text[0])} から`, 'small', { parent: g, size: 11.5 * z, max: ew - 20, opacity: dim('user') });
      if (eh > 40 * z) {
        const parts = comp(IM.editor, [['app', 'ly-app'], ['sdk', 'ly-sdk'], ['std', 'ly-std'], ['contracts', 'ly-fw']]);
        bar(k, g, { x: bx + 10, y: yy + 24 * z, w: ew - 20, h: Math.min(24, eh - 30 * z) }, parts, sum(parts.map((p) => p[1])), on ? a : 1, { size: 11.5 * z, minLabel: 52 });
      }
      if (!compact) {
        const ox = bx + ew + 8, ow = bw - ew - 8;
        k.rect(ox, yy, ow, eh, 'ov-box', 8, g, { opacity: 0.45 });
        k.text(ox + 8, yy + 16 * z, 'Terminal・sh', 'small', { parent: g, size: 11.5 * z, max: ow - 12 });
        k.text(ox + 8, yy + 33 * z, 'このキーでは 0 命令', 'small', { parent: g, size: 11 * z, max: ow - 12 });
      }
      if (on && !REDUCED) {
        const t = k.span(u, 0.55, 1), x = bx + ew * 0.5, y0 = yy + eh, y1 = Y.kernel.y + 30 * z;
        k.arrow(x, y0, x, k.lerp(y0, y1, t), 'ov-flow', g);
        if (t > 0.6) k.text(x + 8, (y0 + y1) / 2 + 12, 'OS_CALL', 'callout', { parent: g, size: 12 * z });
      }
    }
    // the kernel image, with the OS in it, and its threads
    {
      const r = Y.kernel, on = lit === 'kernel', yy = r.y + 26 * z, eh = r.h - 32 * z;
      k.rect(bx, yy, bw, eh, `ov-box${on ? ' on' : ''}`, 8, g, { opacity: dim('kernel') });
      k.text(bx + 10, yy + 16 * z, compact ? `${IM.kernel.file} ${nf(IM.kernel.bytes)} バイト` : `${IM.kernel.file} ${nf(IM.kernel.bytes)} バイト：カーネルと OS と標準ライブラリが 1 つに`, 'small', { parent: g, size: 11.5 * z, max: bw - 20, opacity: dim('kernel') });
      const parts = comp(IM.kernel, [['os', 'ly-os'], ['kernel', 'ly-kernel'], ['std', 'ly-std'], ['contracts', 'ly-fw'], ['asm', 'ly-fw']]);
      const bh = Math.min(26, eh * 0.3);
      bar(k, g, { x: bx + 10, y: yy + 24 * z, w: bw - 20, h: bh }, parts, sum(parts.map((p) => p[1])), on ? a : 1, { size: 11.5 * z, minLabel: 52 });
      const py = yy + 24 * z + bh + 8, ph = Math.min(24 * z, eh - (py - yy) - 6);
      if (ph > 14) {
        const seats = [[COMP, 'コンポジタ（OS）'], [1, 'shell'], [2, '自動操作の受け口']], pw = (bw - 20 - 16) / 3;
        seats.forEach(([t, name], j) => {
          const hot = on && t === COMP && (REDUCED || u > 0.6);
          k.rect(bx + 10 + j * (pw + 8), py, pw, ph, `ov-reg${hot ? ' hot' : ''}`, ph / 2, g, { opacity: dim('kernel') });
          k.text(bx + 10 + j * (pw + 8) + 10, py + ph / 2 + 4.5, `スレッド 席 ${t}：${name}`, 'ov-k', { parent: g, size: 11 * z, max: pw - 16 });
        });
      }
    }
    // the machine: a board, the CPU wired to the devices; RAM with where the two images are put
    {
      const r = Y.machine, on = lit === 'machine', yy = r.y + 26 * z, eh = r.h - 32 * z;
      const cpuW = Math.min(110 * z, bw * 0.2), cpuH = Math.min(eh * 0.5, 74 * z), cpuX = bx + 4, cpuY = yy + 4;
      // the CPU chip, with pins
      for (let j = 0; j < 6; j++) { const px = cpuX + 12 + j * ((cpuW - 24) / 5); k.line(px, cpuY - 3, px, cpuY + cpuH + 3, 'ov-pin', g); }
      k.rect(cpuX, cpuY, cpuW, cpuH, `ov-chip${on ? ' on' : ''}`, 6, g);
      k.text(cpuX + cpuW / 2, cpuY + cpuH / 2 - 2, 'CPU', 'h', { parent: g, anchor: 'middle', size: 13 * z });
      if (!compact) k.text(cpuX + cpuW / 2, cpuY + cpuH / 2 + 15 * z, '1 命令ずつ', 'ov-k', { parent: g, anchor: 'middle', size: 11 * z });
      // the devices on the bus
      const devs = [[compact ? 'キー' : 'キーボード', `${V.kbdDepth} 個の列`], ['タイマー', `${FL.timer_interval_us / 1000} ms ごと`], ['画面', `${V.dispW}×${V.dispH}`], ['SSD', `${V.ssdGB} GB`]];
      const dx0 = cpuX + cpuW + 22, dw = (bx + bw - dx0 - 3 * 8) / 4, dh = Math.min(cpuH, 54 * z), busY = cpuY + cpuH / 2;
      k.line(cpuX + cpuW, busY, bx + bw, busY, 'ov-pin', g);
      devs.forEach(([name, sub], j) => {
        const x = dx0 + j * (dw + 8), key = j === 0, hot = on && key && (REDUCED || u > 0.45);
        k.rect(x, busY - dh / 2, dw, dh, `ov-chip${hot ? ' on' : ''}`, 5, g);
        k.text(x + 8, busY - dh / 2 + dh * 0.42, name, 'h', { parent: g, size: 11.5 * z, max: dw - 12 });
        if (dh > 34) k.text(x + 8, busY - dh / 2 + dh * 0.8, sub, 'ov-k', { parent: g, size: 11 * z, max: dw - 12 });
      });
      if (on) {
        // the key arrives at the keyboard, which raises the interrupt to the CPU
        const kx = dx0 + dw * 0.75, t = REDUCED ? 1 : k.span(u, 0, 0.4);
        k.text(kx, k.lerp(Y.w2.y + 6, busY - dh / 2 - 4, t), 'x', 'callout', { parent: g, anchor: 'middle', size: 18 * z });
        const t2 = REDUCED ? 1 : k.span(u, 0.45, 0.85);
        if (t2 > 0) {
          const ax = dx0 + 6, ay = busY + dh / 2 + 10;
          k.path(`M${ax},${busY + dh / 2} L${ax},${ay} L${k.lerp(ax, cpuX + cpuW / 2, t2)},${ay}`, 'ov-flow', g);
          if (t2 >= 1) { k.arrow(cpuX + cpuW / 2, ay, cpuX + cpuW / 2, cpuY + cpuH + 4, 'ov-flow', g); k.text(dx0 + 14, ay + 15 * z, '割り込み', 'callout', { parent: g, size: 12 * z }); }
        }
      }
      // RAM, with the firmware at 0 and the kernel image at its base, to scale
      const ry = cpuY + cpuH + (compact ? 14 : 34 * z), rh = Math.min(22 * z, yy + eh - ry - 18 * z);
      if (rh > 8) {
        const RW = bw - 8, rx = bx + 4;
        k.rect(rx, ry, RW, rh, 'ov-box', 4, g);
        const at = (addr) => rx + (addr / F.ram) * RW;
        const ki = IM.kernel, kx0 = at(ki.text[0]), kx1 = Math.max(at(ki.text[0] + ki.bytes), kx0 + 3);
        k.rect(rx, ry, 3, rh, 'ly-fw', 1, g);
        const load = s === 1 ? (REDUCED ? 1 : k.span(u, 0.1, 0.6)) : s > 1 ? 1 : 0.999;
        k.rect(kx0, ry, (kx1 - kx0) * load, rh, 'ly-kernel', 1, g);
        k.text(rx + 6, ry + rh + 14 * z, `RAM ${V.ramMB} MB：番地 0 にファームウェア ${nf(IM.firmware.bytes)} バイト、${X.kernelBase} にカーネルのイメージ`, s === 1 ? 'callout' : 'ov-k', { parent: g, size: 11 * z, max: RW });
        if (s === 1 && !REDUCED && u < 0.7) {
          const sx = dx0 + 3 * (dw + 8) + dw / 2, t = k.span(u, 0, 0.5);
          k.arrow(sx, busY + dh / 2, k.lerp(sx, kx0 + 2, t), k.lerp(busY + dh / 2, ry - 2, t), 'ov-flow', g);
        }
      }
    }
    // the host: the tools that make every image, and the disk they fill
    {
      const r = Y.host, on = lit === 'host', yy = r.y + 26 * z, eh = Math.min(r.h - 32 * z, 40 * z);
      const steps = compact ? [['mlc', 'C'], ['myas', 'C'], ['mllinker', 'C++'], ['mkfs.py', 'Python']] : [['.mln', ''], ['mlc', 'C'], ['myas', 'C'], ['mllinker', 'C++'], ['mkfs.py', 'Python'], ['disk.img', '']];
      const gap = compact ? 12 : 16, sw = (bw - gap * (steps.length - 1)) / steps.length;
      const shown = on && !REDUCED ? Math.ceil(k.span(u, 0, 0.9) * steps.length) : steps.length;
      steps.forEach(([name, lang], j) => {
        const x = bx + j * (sw + gap), vis = j < shown;
        k.rect(x, yy, sw, eh, lang ? 'ov-box' : 'ov-reg', 6, g, { opacity: vis ? 1 : 0.3 });
        k.text(x + 8, yy + (lang && eh > 30 ? eh * 0.45 : eh * 0.62), name, lang ? 'h' : 'mono', { parent: g, size: 11.5 * z, max: sw - 12, opacity: vis ? 1 : 0.3 });
        if (lang && eh > 30) k.text(x + 8, yy + eh * 0.85, lang, 'ov-k', { parent: g, size: 11 * z, max: sw - 12, opacity: vis ? 1 : 0.3 });
        if (j && j < shown) k.arrow(x - gap + 2, yy + eh / 2, x - 2, yy + eh / 2, `ov-flow${on ? '' : ' dim'}`, g);
      });
      if (on && !REDUCED && u > 0.85) {
        // the disk the tools filled is the machine's SSD
        const m = Y.machine, cpuH = Math.min((m.h - 32 * z) * 0.5, 74 * z), busY = m.y + 30 * z + cpuH / 2;
        const sx = bx + bw - 30, t = k.span(u, 0.85, 1);
        k.arrow(sx, yy, sx, k.lerp(yy, busY + 22 * z, t), 'ov-flow', g);
      }
      if (on && r.h - 32 * z > eh + 24 * z) k.text(bx, yy + eh + 20 * z, `キーを打つあいだは 0 命令。disk.img は SSD の中身になり、カーネルは ${nf(V.kernelBlock)} 番目のブロックから`, 'callout', { parent: g, size: 11.5 * z, max: bw, opacity: a });
    }
  },

  // 3. from the device's queue through its registers to the kernel's ring of keys, with the cause word between
  irq(k, g, s, u) {
    const pad = 16, z = clamp(Math.min(k.w / 680, k.h / 720), 0.64, 1.08), compact = k.h < 520, W = k.w - 2 * pad;
    const kb = F.kbd_regs;
    const pushed = s === 0 ? (REDUCED ? 1 : k.span(u, 0, 0.45)) : 1;
    const caused = s === 0 ? (REDUCED ? 1 : k.span(u, 0.5, 0.8)) : 1;
    const readT = s === 2 ? (REDUCED ? 1 : k.span(u, 0, 0.55)) : 0;
    const moved = s === 2 ? (REDUCED ? 1 : k.span(u, 0.5, 0.75)) : 0;
    const notified = s === 2 ? (REDUCED ? 1 : k.span(u, 0.78, 1)) : 0;
    const popped = s === 2 && readT >= 1;
    const card = (x, y, w, h, op = 1) => {
      k.rect(x, y, w, h, 'ov-slot full', 5, g, { opacity: op });
      if (compact) { k.text(x + w / 2, y + h * 0.68, 'x', 'on-fill mono', { parent: g, anchor: 'middle', size: 13, opacity: op }); return; }
      k.text(x + w / 2, y + h * 0.42, 'CHAR 3', 'on-fill', { parent: g, anchor: 'middle', size: 10.5 * z + 0.5, opacity: op });
      k.text(x + w / 2, y + h * 0.82, "0x78 'x'", 'on-fill mono', { parent: g, anchor: 'middle', size: 10.5 * z + 0.5, opacity: op });
    };
    // the device's queue: 64 events at most
    const qy = compact ? pad + 16 : pad + 34, sh = compact ? 30 : 44 * z, slotsN = compact ? 5 : 6, qw = compact ? W * 0.5 : Math.min(W * 0.55, 380 * z);
    const sw = (qw - (slotsN - 1) * 5) / slotsN;
    k.text(pad, qy - 8, compact ? 'キーボードの列（装置）' : `キーボードの列（myemu の装置、${V.kbdDepth} 個まで）`, 'h', { parent: g, size: 12 * z, max: qw });
    for (let j = 0; j < slotsN; j++) k.rect(pad + j * (sw + 5), qy, sw, sh, 'ov-slot', 4, g);
    if (!popped) {
      const cy = s === 0 ? k.lerp(qy - sh - 6, qy, pushed) : qy;
      if (s !== 2 || moved < 0.05) card(pad, cy, sw, sh, s === 0 ? Math.max(0.2, pushed) : 1);
    }
    // the CPU: idle, then at the kernel's entry
    const cx = pad + qw + 18, cw = W - qw - 18, jumped = s >= 1 && (REDUCED || s > 1 || u > 0.4);
    k.text(cx, qy - 8, 'CPU', 'h', { parent: g, size: 12 * z });
    regBox(k, g, cx, qy, cw, sh, s === 2 ? '実行中' : 'PC', s === 2 ? `keyboard.drain_hw（${nf(V.drainA)}〜）` : jumped ? `${X.entry}` : 'wfi_cpu で待つ', jumped ? 'hot' : '', z);
    if (!compact) k.text(cx, qy + sh + 17 * z, jumped ? 'irq_dispatch.entry：0 命令目' : '誰も動いていない（idle）', jumped ? 'callout' : 'ov-k', { parent: g, size: 11.5 * z, max: cw });
    // the registers the queue's head shows
    const ry = qy + sh + (compact ? 10 : 56 * z), rh = compact ? 21 : 30 * z, rw = compact ? W * 0.5 : qw;
    const status = s === 0 ? (pushed > 0.5 ? 1 : 0) : popped ? 0 : 1;
    const regs = [['STATUS', kb.STATUS, String(status)], ['TYPE', kb.TYPE, `${F.kbd_char}`], ['CODE', kb.CODE, '0x78'], ['MODS', kb.MODS, '0'], ['POP', kb.POP, popped ? '1 を書いた' : '']];
    regs.forEach(([name, addr, v], j) => {
      const y = ry + j * (rh + 3), hot = (s === 2 && j >= 1 && j <= 3 && readT * 3.2 >= j) || (popped && j === 4) || (s === 0 && j === 0 && pushed > 0.5);
      k.rect(pad, y, rw, rh, `ov-reg${hot ? ' hot' : ''}`, 4, g);
      k.text(pad + 8, y + rh * 0.68, compact ? name : `${hex8(addr)}  ${name}`, 'ov-addr mono', { parent: g, size: (compact ? 10.5 : 11.5) * z + 0.5, max: rw * 0.66 });
      if (v && (s > 0 || j === 0 || pushed > 0.5)) k.text(pad + rw - 8, y + rh * 0.68, v, 'ov-reg-v mono', { parent: g, anchor: 'end', size: 12 * z });
    });
    // the cause word, one bit per reason
    const names = ['タイマー', 'マウス', 'シリアル', 'SSD', 'SYSCALL', 'ページ違反', '権限違反', 'キー', '不正命令', '自動操作'];
    const bx0 = cx, bwid = cw, cols = 2, bh = compact ? (5 * (rh + 3) - 3) / 5 : rh, bcw = (bwid - 4) / cols;
    const acked = s === 1 && (REDUCED || u > 0.8);
    if (!compact) k.text(bx0, ry - 8, `理由の語 ${X.cause}`, 'h', { parent: g, size: 11.5 * z, max: bwid });
    names.forEach((name, j) => {
      const x = bx0 + (j % cols) * (bcw + 4), y = ry + Math.floor(j / cols) * (bh + 3), on = j === 7 && caused > 0.5 && !acked && s < 2;
      k.rect(x, y, bcw, bh, `ov-bit${on ? ' on' : ''}`, 3, g);
      k.text(x + 6, y + bh * 0.68, compact ? String(1 << j) : `${1 << j} ${name}`, 'ov-bit-t', { parent: g, size: (compact ? 10.5 : 11) * z + 0.5, max: bcw - 8 });
    });
    const after = ry + 5 * (rh + 3) + (compact ? 6 : 16 * z);
    if (s === 0 && !compact) k.text(pad, after + 10, `input.key.type → キーボードの列に入れ、理由の語に ${V.causeKbd} を立てる`, 'callout', { parent: g, size: 12 * z, max: W, opacity: caused });
    if (s === 1 && !compact) k.text(pad, after + 10, acked ? `dispatch（${nf(V.dispatchAt)} 命令目〜）が読み、同じ値を書き戻す → 印が消える` : 'CPU は PC と SR を積み、入口へ飛ぶ', 'callout', { parent: g, size: 12 * z, max: W });
    // the kernel's ring of keys, and the compositor that waits for it (empty and asleep until drain_hw, step 3)
    if (s === 2 || !compact) {
      const rb = after + (compact ? 0 : 22 * z);
      const rr = compact ? Math.min(42, (k.h - rb - 8) / 2) : Math.min(110 * z, (k.h - rb - pad - 50 * z) / 2), rcx = pad + rr + 6, rcy = rb + rr + (compact ? 2 : 40 * z);
      if (!compact) k.text(pad, rb + 14 * z, `カーネルのキーの列（${V.keyQueue} 枠の輪）`, 'h', { parent: g, size: 12 * z });
      const slot = ring(k, g, rcx, rcy, rr, V.keyQueue, [], moved >= 1 ? 0 : -1, { thick: rr * 0.3 });
      if (moved > 0 && moved < 1) { const [tx, ty] = slot(0, rr * 0.85); card(k.lerp(pad, tx - sw / 2, moved), k.lerp(qy, ty - sh / 2, moved), sw, sh); }
      if (!compact && moved >= 1) {
        const [hx, hy] = slot(0, rr * 0.7);
        k.line(hx, hy + 4, rcx, rcy - 22 * z, 'ov-tick', g);
        k.text(rcx, rcy - 4, 'inject が q_tail の枠に入れ', 'ov-ptr-t', { parent: g, anchor: 'middle', size: 11.5 * z, max: rr * 1.3 });
        k.text(rcx, rcy + 16 * z, 'q_tail を 1 進める', 'ov-ptr-t', { parent: g, anchor: 'middle', size: 11.5 * z, max: rr * 1.3 });
      }
      const nx = rcx + rr + 26, nw = pad + W - nx, ny = rcy - (compact ? 20 : 30 * z);
      k.rect(nx, ny, nw, compact ? 40 : 60 * z, `ov-reg${notified > 0.5 ? ' hot' : ''}`, 8, g);
      k.text(nx + 10, ny + (compact ? 16 : 24 * z), notified > 0.5 ? 'notify_all(INPUT)' : `コンポジタ（席 ${COMP}）`, notified > 0.5 ? 'callout' : 'ov-k', { parent: g, size: 12 * z, max: nw - 20 });
      k.text(nx + 10, ny + (compact ? 33 : 46 * z), notified > 0.5 ? `→ コンポジタが ${nf(V.compAt)} 命令目から走る` : '入力を待って眠っている', notified > 0.5 ? 'callout' : 'ov-k', { parent: g, size: 12 * z, max: nw - 20 });
    }
  },

  // 4. the DOM the OS keeps: the tree, the window it lays out, x in the text, two events for the Editor
  dom(k, g, s, u) {
    const pad = 16, z = clamp(Math.min(k.w / 680, k.h / 720), 0.64, 1.08), compact = k.h < 520, W = k.w - 2 * pad;
    const ids = [WIN.id, 11, 14, 15, TEXT.id, POS.id, 19].filter((id) => NODE[id]);
    const kind = { window: '窓', none: '箱', menubutton: 'メニュー', textarea: '本文', text: 'ラベル' };
    const label = (n) => (n.role === 'menubutton' ? `メニュー ${n.name}` : n.id === TEXT.id ? '本文（TextArea）' : n.before ? `${kind[n.role] || n.role}「${n.before}」` : kind[n.role] || n.role);
    const focusOn = s >= 1 || REDUCED || (s === 0 && u > 0.6);
    // the tree
    const tw = compact ? W * 0.46 : Math.min(W * 0.46, 300 * z), rh = compact ? Math.min(24, (k.h - 2 * pad) / ids.length - 3) : 30 * z, ty0 = compact ? pad : pad + 26, pos = {};
    if (!compact) k.text(pad, pad + 12, 'OS の DOM（Editor の窓の枝）', 'h', { parent: g, size: 12.5 * z });
    ids.forEach((id, j) => {
      const n = NODE[id], d = j ? 1 : 0, x = pad + d * 20, y = ty0 + j * (rh + 3), w = tw - d * 20;
      pos[id] = { x, y, w, h: rh };
      if (d) k.path(`M${pad + 9},${y - 3} L${pad + 9},${y + rh / 2} L${x},${y + rh / 2}`, 'ov-edge', g);
      const focus = id === TEXT.id;
      k.rect(x, y, w, rh, `ov-node${focus && focusOn ? ' hot' : ''}`, 5, g);
      k.text(x + 7, y + rh * 0.67, String(id), 'ov-id', { parent: g, size: 11 * z });
      k.text(x + Math.max(30 * z, 26), y + rh * 0.67, label(n), 'small', { parent: g, size: (compact ? 11 : 11.5) * z + (compact ? 0.5 : 0), max: w - 34 * z });
    });
    if (s === 0 && !REDUCED) {
      const t = k.span(u, 0, 0.6), p0 = pos[WIN.id], p1 = pos[TEXT.id];
      k.circle(k.lerp(p0.x + 10, p1.x + 10, t), k.lerp(p0.y + p0.h / 2, p1.y + p1.h / 2, t), 6, 'ov-dot', g);
    }
    // the window as the DOM lays it out: each node at its own bounds
    const rx = pad + tw + 16, rw = W - tw - 16;
    const wb = WIN.box, wsc = Math.min(rw / wb[2], (compact ? k.h * 0.52 : k.h * 0.42) / wb[3]);
    const wx = rx, wy = compact ? pad : pad + 26, B = (b) => ({ x: wx + (b[0] - wb[0]) * wsc, y: wy + (b[1] - wb[1]) * wsc, w: b[2] * wsc, h: b[3] * wsc });
    if (!compact) k.text(rx, pad + 12, '同じノードの、画面の上の四角', 'h', { parent: g, size: 12.5 * z, max: rw });
    k.rect(wx, wy, wb[2] * wsc, wb[3] * wsc, 'ov-node', 6, g);
    for (const id of ids.slice(1)) {
      const n = NODE[id];
      if (!n.box[2] || !n.box[3]) continue;
      const b = B(n.box), focus = id === TEXT.id;
      k.rect(b.x, b.y, b.w, b.h, `ov-node${focus && focusOn ? ' hot' : ''}`, 3, g);
      const name = { menubutton: n.name, textarea: '本文', text: n.before || '' }[n.role] || '';
      if (b.w > 26 && b.h > 12) k.text(b.x + 4, b.y + Math.min(b.h - 2, 13), `${id}${!compact && name && b.w > 60 ? ` ${name}` : ''}`, 'ov-id', { parent: g, size: 11, max: b.w - 6 });
    }
    k.text(wx + 4, wy + 13, String(WIN.id), 'ov-id', { parent: g, size: 11 });
    if (!compact) k.text(wx + (wb[2] * wsc) / 2, wy + Math.min(28, ((NODE[11] ? NODE[11].box[1] : wb[1] + 64) - wb[1]) * wsc - 4), `題「${WIN.before}」`, 'ov-id', { parent: g, anchor: 'middle', size: 11, max: wb[2] * wsc - 40 });
    // s3: the damage: the TextArea's whole extent, then the paint that starts on it
    if (s === 3) { const b = B(TEXT.box), t = REDUCED ? 1 : k.span(u, 0, 0.35); k.rect(b.x, b.y, b.w, b.h * t, 'ov-dmg', 3, g); }
    // the TextArea's text: x goes in at the caret
    const ins = s >= 2 ? 1 : s === 1 ? (REDUCED ? 1 : k.span(u, 0.1, 0.6)) : 0;
    const by = wy + wb[3] * wsc + (compact ? 8 : 30 * z), cells = 6, cw = Math.min(28 * z, (rw - 10) / cells);
    if (!compact) k.text(rx, by - 6, `ノード ${TEXT.id} の文字の列`, 'small', { parent: g, size: 12 * z });
    for (let j = 0; j < cells; j++) {
      const x = rx + j * cw, y = by + 2;
      k.rect(x, y, cw - 3, cw, `ov-cell${j === 0 && ins >= 1 ? ' on' : ''}`, 3, g);
      if (j === 0 && ins > 0) k.text(x + (cw - 3) / 2, k.lerp(y - 18, y + cw * 0.7, ins), 'x', 'big mono', { parent: g, anchor: 'middle', size: 15 * z, opacity: ins });
    }
    const caretX = rx + k.lerp(0, cw, ins) - 1.5;
    k.line(caretX, by - 2, caretX, by + cw + 6, 'ov-caret', g);
    k.text(rx + cells * cw + 6, by + cw * 0.72, compact ? `長さ ${ins >= 1 ? 1 : 0}` : `長さ ${ins >= 1 ? 1 : 0}・カーソル ${ins >= 1 ? 1 : 0}`, 'ov-reg-v mono', { parent: g, size: 11.5 * z, max: rw - cells * cw - 8 });
    // the Editor's channel: the events the OS pushed
    const ey = by + cw + (compact ? 10 : 40 * z), slotsN = compact ? 2 : 6, sw = (rw - (slotsN - 1) * 4) / slotsN, eh = compact ? 26 : 44 * z;
    if (!compact) k.text(rx, ey - 6, `Editor の受け取り口（${V.slots} 枠の輪の頭）`, 'small', { parent: g, size: 12 * z, max: rw });
    const ev = s >= 3 ? 2 : s === 2 ? (REDUCED ? 2 : Math.floor(k.span(u, 0, 0.8) * 2.999)) : 0;
    for (let j = 0; j < slotsN; j++) {
      const x = rx + j * (sw + 4), full = j < ev;
      k.rect(x, ey, sw, eh, `ov-slot${full ? ' full' : ''}`, 4, g);
      if (full) {
        k.text(x + sw / 2, ey + eh * (compact ? 0.66 : 0.42), j === 0 ? 'CHANGE' : 'CARET', 'ly-t', { parent: g, anchor: 'middle', size: 11 * z, max: sw - 4 });
        if (!compact) k.text(x + sw / 2, ey + eh * 0.82, `${TEXT.id}・${j === 0 ? V.evChange : V.evCaret}`, 'ov-reg-v mono', { parent: g, anchor: 'middle', size: 11 * z, max: sw - 4 });
      }
    }
    if (!compact && s === 2) k.text(rx, ey + eh + 22 * z, `notify_pid → Editor（席 ${ED}）が動ける`, 'callout', { parent: g, size: 12 * z, max: rw, opacity: REDUCED ? 1 : k.span(u, 0.6, 1) });
    // the paint that starts, cut by the timer
    if (s === 3) {
      const A = { x: pad, y: k.h - pad - (compact ? 22 : 64 * z), w: W, h: compact ? 12 : 18 };
      const lo = V.pfAt - 15000, hi = V.tick1 + 25000, Xp = (i) => A.x + ((i - lo) / (hi - lo)) * A.w;
      const t = REDUCED ? 1 : k.span(u, 0.3, 0.95), at = k.lerp(V.pfAt, V.tick1, t);
      k.rect(A.x, A.y, A.w, A.h, 'ov-lane', 3, g);
      k.rect(Xp(V.pfAt), A.y, Xp(at) - Xp(V.pfAt), A.h, 'ov-own paint', 2, g);
      if (!compact) k.text(A.x, A.y - 10, `present_frame：${nf(V.pfAt)} 命令目から本文の四角を描く`, 'small', { parent: g, size: 12 * z, max: W });
      if (t >= 0.98) {
        k.line(Xp(V.tick1), A.y - 6, Xp(V.tick1), A.y + A.h + 6, 'ov-wait', g);
        k.text(clamp(Xp(V.tick1), A.x + 60, A.x + A.w - 130), A.y + A.h + (compact ? 12 : 20), `${nf(V.tick1)} タイマー → Editor へ`, 'ov-wait-t', { parent: g, anchor: 'middle', size: 11.5 * z, max: W });
      }
    }
  },

  // 5. inside the Editor: the event it polled, the handler it found, its state, the bindings the SDK compares
  editor(k, g, s, u) {
    const pad = 16, z = clamp(Math.min(k.w / 680, k.h / 720), 0.64, 1.08), compact = k.h < 520, W = k.w - 2 * pad;
    const a = REDUCED ? 1 : k.span(u, 0.1, 0.8), gap = compact ? 10 : 34 * z, wh = compact ? 24 : 34 * z;
    let y = compact ? pad : pad + 30;
    if (!compact) k.text(pad, pad + 12, `Editor のプロセスの中（席 ${ED}、ユーザーモード）`, 'h', { parent: g, size: 12.5 * z });
    // the event, as POLL copied it into the Editor's memory
    const words = [['owner', 'pid'], ['id', String(TEXT.id)], ['kind', `${V.evChange} CHANGE`], ['arg', '0'], ['token', '0']];
    const ww = (W - 4 * 4) / words.length;
    if (!compact) { k.text(pad, y, `${nf(V.edAt)} 命令目に CPU が来て、POLL（${nf(V.pollAt)}）で受け取った出来事`, 'small', { parent: g, size: 12 * z, max: W }); y += 10; }
    words.forEach(([name, v], j) => {
      const x = pad + j * (ww + 4), on = s > 0 || REDUCED || u > j * 0.1;
      k.rect(x, y, ww, wh, `ov-word${on ? ' on' : ''}`, 4, g, { opacity: on ? 1 : 0.3 });
      k.text(x + 6, y + wh * 0.66, compact ? v : `${name} ${v}`, 'ov-word-v mono', { parent: g, size: 11.5 * z, max: ww - 10 });
    });
    y += wh + gap;
    // the handlers the SDK registered for the view: (node, kind) → function
    if (!compact) { k.text(pad, y - 8, 'SDK のハンドラの表（view の onEdit・onCaret から）', 'small', { parent: g, size: 12 * z, max: W }); }
    [[`${TEXT.id}・CHANGE`, 'Editor.edited'], [`${TEXT.id}・CARET`, 'Editor.moved']].forEach(([key, fn], j) => {
      const yy = y + j * (wh + 3), hit = j === 0 && (s >= 1 || REDUCED || u > 0.65);
      k.rect(pad, yy, W * 0.36, wh, `ov-reg${hit ? ' hot' : ''}`, 4, g);
      k.text(pad + 8, yy + wh * 0.66, key, 'ov-reg-v mono', { parent: g, size: 11.5 * z, max: W * 0.36 - 12 });
      if (hit) k.arrow(pad + W * 0.36 + 2, yy + wh / 2, pad + W * 0.36 + 22, yy + wh / 2, 'ov-flow', g);
      k.rect(pad + W * 0.36 + 24, yy, W * 0.64 - 24, wh, `ov-reg${hit ? ' hot' : ''}`, 4, g);
      k.text(pad + W * 0.36 + 32, yy + wh * 0.66, fn, 'ov-fn mono', { parent: g, size: 11.5 * z, max: W * 0.64 - 40 });
    });
    y += 2 * (wh + 3) + gap;
    // the Editor's state: dirty, and the title rebuilt by retitle
    if (!compact) k.text(pad, y - 8, 'Editor の状態（struct Editor）', 'small', { parent: g, size: 12 * z });
    const dirty = s >= 2 || (s === 1 && a > 0.2);
    const parts = ['*', 'Untitled', ' - Editor'], built = s >= 2 ? 3 : s === 1 ? (REDUCED ? 3 : Math.floor(k.span(u, 0.3, 0.95) * 3.999)) : -1;
    const title = built < 0 ? WIN.before : parts.slice(0, built).join('');
    const sh = compact ? 36 : 50 * z;
    regBox(k, g, pad, y, W * 0.26, sh, 'dirty', dirty ? 'true' : 'false', s === 1 && dirty ? 'hot' : '', z);
    regBox(k, g, pad + W * 0.26 + 8, y, W * 0.74 - 8, sh, 'title', `"${title}"`, s === 1 && built >= 0 ? 'hot' : '', z);
    y += sh + (compact ? 8 : 18 * z);
    if (s === 1 && !compact) k.text(pad, y + 8, `${nf(V.editedA)}〜${nf(V.editedB)} 命令目：edited → retitle。"*" と "Untitled" と " - Editor" をつなぐ`, 'callout', { parent: g, size: 12 * z, max: W });
    if (!compact && s < 2) stackPanel(k, g, s, u, { x: pad, y: y + 40 * z, w: W, h: k.h - pad - y - 40 * z }, z);
    if (!compact && s === 2) stackPanel(k, g, s, u, { x: pad, y: y + 2 * (52 * z + 6) + 40 * z, w: W, h: k.h - pad - (y + 2 * (52 * z + 6) + 40 * z) }, z);
    // the bindings: what the SDK sent last, against the value now
    if (s === 2) {
      y += compact ? 0 : 14 * z;
      if (!compact) k.text(pad, y, '__view_update：前に送った値と、今の値を比べる', 'small', { parent: g, size: 12 * z });
      const bh = compact ? 32 : 52 * z;
      [[`窓 ${WIN.id} の title`, WIN.before, FL.title_text.after, true], [`ラベル ${POS.id} の text`, POS.before, POS.before, false]].forEach(([name, was, now, send], j) => {
        const yy = y + (compact ? 0 : 10) + j * (bh + 6), t = REDUCED ? 1 : k.span(u, 0.1 + j * 0.35, 0.4 + j * 0.35);
        k.rect(pad, yy, W, bh, `ov-reg${send && t > 0.5 ? ' hot' : ''}`, 6, g);
        if (!compact) k.text(pad + 8, yy + bh * 0.38, name, 'ov-k', { parent: g, size: 11.5 * z, max: W * 0.6 });
        k.text(pad + 8, yy + bh * (compact ? 0.66 : 0.8), `「${was}」${send ? '≠' : '＝'}「${now}」`, 'ov-word-v mono', { parent: g, size: 11.5 * z, max: W * 0.7, opacity: Math.max(0.25, t) });
        k.text(pad + W - 8, yy + bh * 0.62, send ? 'SET_TEXT を送る' : '送らない', send ? 'callout' : 'ov-k', { parent: g, anchor: 'end', size: 12 * z, opacity: t });
      });
    }
  },

  // (the Editor's stack is drawn by stackPanel below)
  // 6. the request: its words in the Editor's memory, the SYSCALL, the copy into the OS, the ring it is put in
  request(k, g, s, u) {
    const pad = 14, z = clamp(Math.min(k.w / 680, k.h / 720), 0.62, 1.08), compact = k.h < 520, W = k.w - 2 * pad;
    const a = REDUCED ? 1 : k.span(u, 0.05, 0.85);
    const FIELDS = F.request_fields.map((f) => f.toUpperCase());
    const value = { DOMAIN: `${V.domUI}（UI）`, OP: `${V.opSetText}（SET_TEXT）`, OWNER: '状態の番地', A0: `${WIN.id}（窓）`, S0: '題の番地', S1: '"" の番地', S0_LEN: String(V.titleLen) };
    const kept = { OWNER: 'pid', S0: 'OS の写し', S1: 'OS の写し' };
    const who = { DOMAIN: 0, OP: 0, A0: 1, S0: 1, S0_LEN: 1, OWNER: 2 };   // ui_request, send_text, send
    const rowsShown = compact ? ['DOMAIN', 'OP', 'OWNER', 'A0', 'S0', 'S0_LEN'] : FIELDS;
    const extra = s === 3 && !compact ? 1 : 0;
    const colW = compact ? W * 0.42 : Math.min(W * 0.4, 280 * z), top = compact ? 22 : pad + 36;
    const rh = compact ? Math.min(30, (k.h - 40) / rowsShown.length - 2) : Math.min(26 * z, (k.h * 0.62) / 17);
    k.text(pad, top - 10, compact ? 'Editor（ユーザー）' : 'Editor のメモリ（ユーザー）', 'h', { parent: g, size: 12 * z, max: colW });
    const rx = pad + W - colW;
    k.text(rx, top - 10, compact ? 'OS（カーネル）' : 'OS のメモリ（カーネル）', 'h', { parent: g, size: 12 * z, max: colW });
    const filled = (f) => s > 0 || REDUCED || a * 3 > (who[f] ?? -1) + 0.3;
    const copied = s >= 3 ? 1 : s === 2 ? (REDUCED ? 1 : k.span(u, 0, 0.7)) : 0;
    rowsShown.forEach((f, j) => {
      const y = top + j * (rh + 2), mine = f in who;
      k.rect(pad, y, colW, rh, `ov-word${filled(f) && mine ? ' on' : ''}`, 3, g);
      k.text(pad + 6, y + rh * 0.68, f, 'ov-k mono', { parent: g, size: 10.5 * z + 0.5, max: colW * 0.46 });
      if (filled(f)) k.text(pad + colW - 6, y + rh * 0.68, value[f] || '0', 'ov-word-v', { parent: g, anchor: 'end', size: 11 * z + 0.5, max: colW * 0.52 });
      const c = clamp(copied * rowsShown.length - j, 0, 1);
      if (c > 0) {
        k.rect(rx, y, colW, rh, `ov-word${f in kept ? ' set' : ' on'}`, 3, g, { opacity: c });
        k.text(rx + 6, y + rh * 0.68, f, 'ov-k mono', { parent: g, size: 10.5 * z + 0.5, max: colW * 0.46, opacity: c });
        k.text(rx + colW - 6, y + rh * 0.68, kept[f] || value[f] || '0', 'ov-word-v', { parent: g, anchor: 'end', size: 11 * z + 0.5, max: colW * 0.52, opacity: c });
      } else k.rect(rx, y, colW, rh, 'ov-word gone', 3, g);
    });
    if (extra) {
      const y = top + rowsShown.length * (rh + 2);
      k.rect(rx, y, colW, rh, 'ov-word set', 3, g, { opacity: a });
      k.text(rx + 6, y + rh * 0.68, 'REPLY_CHANNEL', 'ov-k mono', { parent: g, size: 10.5 * z + 0.5, max: colW * 0.6, opacity: a });
      k.text(rx + colW - 6, y + rh * 0.68, '返事の channel', 'ov-word-v', { parent: g, anchor: 'end', size: 11 * z + 0.5, max: colW * 0.4, opacity: a });
    }
    // the boundary, and what crosses it
    const mx = pad + colW + 10, mw = W - 2 * colW - 20, y1 = top + (rowsShown.length + extra) * (rh + 2);
    k.line(pad + W / 2, top - 4, pad + W / 2, y1, 'ov-wall', g);
    if (s === 1) {
      const t = REDUCED ? 1 : k.span(u, 0.1, 0.7), bh = compact ? 34 : 46 * z;
      const regs = [['r1', `${V.osCall} = OS_CALL`], ['r5', '1 = REQUEST'], ['r6', '要求の番地']];
      if (compact) {
        const rw = (W - 2 * 6) / 3;
        regs.forEach(([r, v], j) => regBox(k, g, pad + j * (rw + 6), y1 + 8, rw, 38, r, v, t > j * 0.3 ? 'hot' : '', 1));
      } else regs.forEach(([r, v], j) => regBox(k, g, mx, top + 4 + j * (bh + 6), mw, bh, r, v, t > j * 0.3 ? 'hot' : '', z * 0.92));
      if (!compact) k.text(pad, y1 + 26 * z, `${nf(V.reqAt)} 命令目：SYSCALL。CPU はカーネルモードで割り込みと同じ入口へ`, 'callout', { parent: g, size: 12 * z, max: W });
    }
    if (s === 2) {
      const ay = top + rh * 0.5;
      k.arrow(pad + colW + 6, ay, rx - 6, ay, 'ov-flow', g);
      k.text(pad + W / 2, ay + 18, `${V.reqFields} 語`, 'callout', { parent: g, anchor: 'middle', size: 11.5 * z });
      if (!compact) {
        k.text(pad, y1 + 24 * z, `read_user_request ${nf(V.readLen)} 命令、copy_request_strings ${nf(V.copyLen)} 命令`, 'callout', { parent: g, size: 12 * z, max: W });
        k.text(pad, y1 + 44 * z, 'OWNER は pid で上書き：アプリの書いた値は使わない', 'small', { parent: g, size: 12 * z, max: W });
        const sy = y1 + 62 * z, str = FL.title_text.after, cw = Math.min(22 * z, (W - 10) / str.length);
        for (let j = 0; j < str.length; j++) {
          const c = clamp(copied * 1.4 * str.length - j, 0, 1);
          k.rect(pad + j * cw, sy, cw - 2, cw + 4, `ov-cell${c >= 1 ? ' on' : ''}`, 2, g);
          k.text(pad + j * cw + (cw - 2) / 2, sy + cw * 0.78, str[j], 'mono', { parent: g, anchor: 'middle', size: 12 * z, opacity: Math.max(0.3, c) });
        }
      }
    }
    // the request channel: a ring of slots, and the Editor going to sleep
    if (s === 3) {
      const rr = compact ? Math.min(36, (k.h - 30) / 2) : Math.min(70 * z, (k.h - y1 - 40) / 2);
      const rcx = compact ? pad + colW + 10 + mw / 2 : pad + rr + 8, rcy = compact ? top + rr + 30 : y1 + 26 * z + rr + 6;
      if (compact) {
        // a short panel: the ring under the columns, and what happens next beside it
        const r2 = Math.min(28, (k.h - y1 - 12) / 2), cx2 = pad + r2 + 4, cy2 = y1 + r2 + 8;
        if (r2 > 12) {
          ring(k, g, cx2, cy2, r2, V.slots, [], a > 0.3 ? 0 : -1, { thick: 8 });
          k.text(cx2 + r2 + 12, cy2 - 4, `channel ${V.slots} 枠に入れる`, 'small', { parent: g, size: 11 });
          k.text(cx2 + r2 + 12, cy2 + 14, `${nf(V.backAt)}：CPU はコンポジタへ`, 'callout', { parent: g, size: 11, opacity: REDUCED || u > 0.7 ? 1 : 0.25 });
        }
      } else {
        k.text(pad, y1 + 18 * z, `要求の channel（${V.slots} 枠の輪）：${V.msgWords} 語の 1 枠に入れる`, 'h', { parent: g, size: 12 * z, max: W });
        const slot = ring(k, g, rcx, rcy, rr, V.slots, [], a > 0.35 ? 0 : -1, { thick: rr * 0.26 });
        if (!REDUCED && a <= 0.35) { const [tx, ty] = slot(0, rr * 0.86), t = a / 0.35; k.rect(k.lerp(rx + colW / 2, tx, t) - 22, k.lerp(y1 - 20, ty, t) - 9, 44, 18, 'ov-slot full', 3, g); k.text(k.lerp(rx + colW / 2, tx, t), k.lerp(y1 - 20, ty, t) + 4, `${V.msgWords} 語`, 'ly-t', { parent: g, anchor: 'middle', size: 11 }); }
        const lx = rcx + rr + 22, lw = pad + W - lx;
        const lines = [['notify_armed(SERVICE)：コンポジタが動ける', 0.3], [`${nf(V.replyTry)}：REPLY を探す → まだ無い`, 0.55], ['WAIT_NOTIFICATION で眠る', 0.7], [`${nf(V.backAt)} 命令目：CPU はコンポジタへ`, 0.85]];
        lines.forEach(([t, at], j) => k.text(lx, rcy - 30 * z + j * 22 * z, t, j === 3 ? 'callout' : 'small', { parent: g, size: 12 * z, max: lw, opacity: REDUCED || u > at ? 1 : 0.2 }));
      }
    }
  },

  // 7. the request and its reply, to scale in time: who had the CPU, when each thing happened, and the waits
  ladder(k, g, s, u) {
    const pad = 16, z = clamp(Math.min(k.w / 680, k.h / 720), 0.64, 1.08), vertical = k.h > k.w * 0.9;
    const lo = V.edAt - 8000, hi = edBands[2] ? edBands[2][1] + 10000 : V.req2At + 100000;
    // time runs down a tall panel, across a short one; the two lanes the other way
    const axisW = vertical ? 54 : 0, T0 = vertical ? pad + 40 : pad + 72, T1 = vertical ? k.h - pad - 6 : k.w - pad - 8;
    const tpos = (i) => T0 + ((i - lo) / (hi - lo)) * (T1 - T0);
    const laneW = vertical ? Math.min(96 * z, (k.w - 2 * pad - axisW) * 0.2) : Math.min(30, (k.h - 2 * pad - 70) / 2.6);
    const lane0 = vertical ? pad + axisW : pad + 34;
    const lpos = (j) => lane0 + j * (laneW + 8);
    const P = (i, j, off = 0.5) => (vertical ? [lpos(j) + laneW * off, tpos(i)] : [tpos(i), lpos(j) + laneW * off]);
    const rect = (i0, i1, j, cls, attrs) => { const [a0, b0] = P(i0, j, 0), [a1, b1] = P(i1, j, 1); return k.rect(Math.min(a0, a1), Math.min(b0, b1), Math.abs(a1 - a0) || 1, Math.abs(b1 - b0) || 1, cls, 2, g, attrs); };
    // the time axis
    for (let i = Math.ceil(lo / 50000) * 50000; i <= hi; i += 50000) {
      if (vertical) { k.line(lane0 - 8, tpos(i), lane0 - 3, tpos(i), 'ov-tick', g); k.text(lane0 - 11, tpos(i) + 4, man(i), 'ov-axis-t', { parent: g, anchor: 'end', size: 11 }); }
      else { k.line(tpos(i), lpos(2) - 2, tpos(i), lpos(2) + 3, 'ov-tick', g); k.text(tpos(i), lpos(2) + 16, man(i), 'ov-axis-t', { parent: g, anchor: 'middle', size: 11 }); }
    }
    [[ED, 'Editor'], [COMP, 'コンポジタ']].forEach(([t, name], j) => {
      rect(lo, hi, j, 'ov-lane');
      for (const [a0, b0, th] of FL.bands) if (th === t && b0 > lo && a0 < hi) rect(Math.max(a0, lo), Math.min(b0, hi), j, `ov-own${t === ED ? ' ed' : ''}`);
      if (vertical) k.text(lpos(j) + laneW / 2, pad + 26, name, 'h', { parent: g, anchor: 'middle', size: 12 * z, max: laneW + 6 });
      else k.text(pad, lpos(j) + laneW / 2 + 4, name, 'h', { parent: g, size: 11.5 * z, max: 66 });
    });
    if (vertical) k.text(lane0 - 6, pad + 10, '命令目', 'ov-axis-t', { parent: g, anchor: 'end', size: 11 });
    // the end of the paint of frame 0, which the compositor finishes before it serves the request
    const pf = (MK['compositor.present_frame'] || [])[0];
    if (pf) rect(Math.max(V.backAt, lo), Math.min(pf[1], hi), 1, 'ov-own paint');
    const inLane = (i0, i1, j, text) => {
      const [x0, y0] = P(i0, j), [x1, y1] = P(i1, j);
      if (vertical) { if (y1 - y0 > 40) k.text(x0, (y0 + y1) / 2 + 4, text, 'ly-t', { parent: g, anchor: 'middle', size: 11 * z, max: laneW - 8 }); }
      else if (x1 - x0 > 70) k.text((x0 + x1) / 2, y0 + 4, text, 'ly-t', { parent: g, anchor: 'middle', size: 10.5, max: x1 - x0 - 6 });
    };
    if (pf) inLane(Math.max(V.backAt, lo), Math.min(pf[1], hi), 1, '1 枚目を描く');
    const notes = [];
    const note = (i, text, cls = 'small', at = 0) => notes.push([i, text, cls, at]);
    const msg = (i0, j0, i1, j1, cls) => { const [x0, y0] = P(i0, j0), [x1, y1] = P(i1, j1); k.arrow(x0, y0, x1, y1, cls, g); };
    const seg = (i0, i1, j, off, cls, attrs) => { const [x0, y0] = P(i0, j, off), [x1, y1] = P(i1, j, off); k.line(x0, y0, x1, y1, cls, g, attrs); };
    const show = (step, at) => s > step || (s === step && (REDUCED || u >= at));
    const serve1 = markAfter('request_channel.serve', V.reqAt, COMP)[0] || set1[0];
    if (s >= 0) { msg(V.reqAt, 0, V.reqAt, 1, 'ov-msg'); note(V.reqAt, `${nf(V.reqAt)} 要求 1（題）を輪へ`, s === 0 ? 'callout' : 'small'); }
    if (show(0, 0.25)) { seg(V.reqAt, serve1, 1, 0.5, 'ov-wait', { opacity: 0.7 }); if (s === 0) note(pf ? pf[1] : V.swap0, `${nf(V.swap0)} 1 枚目を画面へ（描き終えてから）`, 'small', 0.25); }
    if (show(0, 0.55)) note(set1[0], `${nf(set1[0])} serve → set_text で題を書く`, s === 0 ? 'callout' : 'small', 0.55);
    if (show(1, 0)) {
      msg(notifyEd[1], 1, notifyEd[1], 0, 'ov-msg back');
      if (s === 1) note(notifyEd[1], `${nf(notifyEd[1])} 返事が用意できた`, 'callout');
      if (show(1, 0.35)) { seg(notifyEd[1], V.switch2, 0, 0.5, 'ov-wait'); if (s === 1) note(V.tick2, `${nf(V.tick2)} タイマー`, 'small', 0.35); }
      if (show(1, 0.6) && s === 1) note(V.switch2, `${nf(V.switch2)} Editor へ（${nf(V.switch2 - notifyEd[1])} 命令待った）`, 'ov-wait-t', 0.6);
    }
    if (s === 2) {
      const serve2 = markAfter('request_channel.serve', V.req2At, COMP)[0] || set2[0];
      msg(V.req2At, 0, V.req2At, 1, 'ov-msg');
      note(V.req2At, `${nf(V.req2At)} 要求 2（Ln 1, Col 2）`, 'callout');
      if (show(2, 0.3)) seg(V.req2At, serve2, 1, 0.5, 'ov-wait', { opacity: 0.7 });
      if (show(2, 0.45)) note(set2[0], `${nf(set2[0])} set_text`, 'small', 0.45);
      if (show(2, 0.55) && notifyEd2[1]) { msg(notifyEd2[1], 1, notifyEd2[1], 0, 'ov-msg back'); seg(notifyEd2[1], edBands[2][0], 0, 0.5, 'ov-wait'); }
      edSys.forEach((x) => {
        if (x.at < lo || x.at > hi) return;
        const [cx, cy] = P(x.at, 0, 0.12);
        if (vertical) k.line(cx - 6, cy, cx + 4, cy, 'ov-tick', g); else k.line(cx, cy - 5, cx, cy + 4, 'ov-tick', g);
      });
      if (show(2, 0.7)) note(edBands[2] ? edBands[2][1] : hi, `${nf(edBands[2] ? edBands[2][1] : hi)} Editor が眠る。SYSCALL は ${V.syscalls} 回（左の目盛り）`, 'small', 0.7);
    }
    // the notes, each at its time, apart from each other
    if (vertical) {
      const x = lpos(1) + laneW + 14, lh = 17 * z;
      let last = -1e9;
      notes.sort((p, q) => p[0] - q[0]).forEach(([i, text, cls]) => {
        const yy = Math.max(tpos(i) + 4, last + lh);
        last = yy;
        k.line(lpos(1) + laneW + 2, tpos(i), x - 3, yy - 4, 'ov-tick', g);
        k.text(x, yy, text, cls, { parent: g, size: 11.5 * z, max: k.w - x - pad });
      });
    } else {
      const shown = notes.filter((n) => n[2] !== 'small' || s === 0).slice(-3);
      shown.forEach(([i, text, cls], j) => k.text(pad, lpos(2) + 36 + j * 16, `・${text}`, cls, { parent: g, size: 11, max: k.w - 2 * pad }));
    }
  },

  // 8. painting: the screen in VRAM, the damaged rectangles walked, the pixels that changed, and the swap
  paint(k, g, s, u) {
    const pad = 16, z = clamp(Math.min(k.w / 680, k.h / 720), 0.64, 1.08), compact = k.h < 520, W = k.w - 2 * pad;
    const scrW = F.display_w, scrH = F.display_h;
    const scale = Math.min(Math.floor(F.display_w / F.base_w), Math.floor(F.display_h / F.base_h));
    const sz = F.shadow_size * scale, off = F.shadow_offset * scale;
    const winExt = [Math.max(0, WIN.box[0] - sz), Math.max(0, WIN.box[1] - sz), WIN.box[2] + 2 * sz, WIN.box[3] + 2 * sz + off];
    const frame = s === 0 ? 0 : 1, P = frame ? P1 : P0;
    const drawScreen = (dx, dy, w, h, pic, op = 1) => {
      k.rect(dx - 1, dy - 1, w + 2, h + 2, 'ov-vram', 3, g);
      img(k, g, pic, dx, dy, w, h, { opacity: op });
      return (b) => ({ x: dx + (b[0] / scrW) * w, y: dy + (b[1] / scrH) * h, w: (b[2] / scrW) * w, h: (b[3] / scrH) * h });
    };
    if (s < 2) {
      const sc = Math.min(W / scrW, (k.h * (compact ? 0.66 : 0.58)) / scrH), sw = scrW * sc, sh = scrH * sc, x0 = pad + (W - sw) / 2, y0 = compact ? pad : pad + 26;
      if (!compact) k.text(pad, pad + 12, `VRAM（裏の画面 ${scrW}×${scrH}、${X.vram} から）と ${frame + 1} 枚目の傷`, 'h', { parent: g, size: 12.5 * z, max: W });
      const S = drawScreen(x0, y0, sw, sh, `screen-${frame}.png`, 0.9);
      const t = REDUCED ? 1 : k.span(u, 0, 0.6), after = REDUCED ? 1 : k.span(u, 0.55, 0.95);
      (frame ? [winExt, BAR.box] : [TEXT.box]).forEach((d, j) => { const r = S(d); k.rect(r.x, r.y, r.w, r.h * (j === 0 ? t : 1), 'ov-dmg', 2, g, { opacity: j === 0 ? 1 : t }); });
      R.changed[frame].boxes.forEach((b) => { const r = S(b), m = 3; k.rect(r.x - m, r.y - m, Math.max(4, r.w) + 2 * m, Math.max(4, r.h) + 2 * m, 'ov-ring', 2, g, { opacity: after, style: 'stroke: var(--c-coral)' }); });
      // what the paint cost
      const ty = y0 + sh + (compact ? 10 : 24 * z), fh = compact ? 38 : 52 * z;
      const facts = [['傷の四角', `${P.rects}`], ['2D の命令', `${P.dma}`], ['描いた命令', nf(P.ins)], ['変わった画素', nf(pxOf(frame))]];
      const cw = (W - 3 * 8) / 4;
      facts.forEach(([l, v], j) => {
        const x = pad + j * (cw + 8);
        k.rect(x, ty, cw, fh, `ov-reg${j === 2 ? ' hot' : ''}`, 6, g);
        k.text(x + 8, ty + fh * 0.38, l, 'ov-k', { parent: g, size: 11 * z, max: cw - 12 });
        k.text(x + 8, ty + fh * 0.82, v, 'ov-reg-v mono', { parent: g, size: 13.5 * z, max: cw - 12 });
      });
      if (!compact) {
        const ly = ty + fh + 24 * z;
        k.rect(pad, ly - 11, 16, 12, 'ov-dmg', 2, g); k.text(pad + 22, ly, '描き直した所（傷）', 'small', { parent: g, size: 11.5 * z });
        k.rect(pad + 180 * z, ly - 11, 16, 12, 'ov-ring', 2, g, { style: 'stroke: var(--c-coral)' }); k.text(pad + 202 * z, ly, '色が変わった所', 'small', { parent: g, size: 11.5 * z });
        const say = frame ? `窓の題 → 窓全体（影を含む）とタスクバーが傷。下の行の傷は窓の傷に入る` : `本文（ノード ${TEXT.id}）の四角を、まるごと描き直す`;
        k.text(pad, ly + 26 * z, say, 'callout', { parent: g, size: 12 * z, max: W, opacity: t });
      }
      return;
    }
    // the swap: the back screen copied to the front, which the host's window shows
    const bw = compact ? W * 0.44 : Math.min(W * 0.44, 290 * z), bh = bw * (scrH / scrW), gy = compact ? pad + 16 : pad + 52;
    const t = REDUCED ? 1 : k.span(u, 0.2, 0.75);
    k.text(pad, gy - 8, '裏（VRAM）', 'h', { parent: g, size: 12 * z });
    drawScreen(pad, gy, bw, bh, 'screen-1.png');
    const fx = pad + W - bw;
    k.text(fx, gy - 8, '表（窓に出す絵）', 'h', { parent: g, size: 12 * z });
    drawScreen(fx, gy, bw, bh, t >= 1 ? 'screen-1.png' : 'screen-0.png');
    if (t > 0 && t < 1) img(k, g, 'screen-1.png', fx, gy, bw, bh * t, { preserveAspectRatio: 'none', opacity: 0.95 });
    k.arrow(pad + bw + 8, gy + bh / 2, fx - 8, gy + bh / 2, 'ov-flow', g);
    if (!compact) k.text(pad + W / 2, gy + bh / 2 - 10, 'まるごと写す', 'small', { parent: g, anchor: 'middle', size: 11.5 * z });
    const ry = gy + bh + (compact ? 12 : 30 * z), rh = compact ? 40 : 52 * z;
    regBox(k, g, pad, ry, Math.min(W, 360 * z), rh, `DISPLAY_SWAP ${X.swapAddr}`, t > 0.05 ? '1 ← graphics.present' : '', t > 0.05 ? 'hot' : '', z);
    if (!compact) {
      k.text(pad, ry + rh + 28 * z, `${nf(V.swap1)} 命令目：エミュレータが写し、窓に出す`, 'callout', { parent: g, size: 12.5 * z, opacity: t });
      // the title bar, cut out of the window as the screen showed it: before the swap, and after
      const part = [PIC.w * 0.3, 0, PIC.w * 0.4, 32], cw = Math.min(W / 2 - 8, 280 * z), chh = cw * (part[3] / part[2]), cy = ry + rh + 72 * z;
      [['window-0.png', '写す前の表'], ['window-1.png', '写したあとの表']].forEach(([pic, label], j) => {
        const x = pad + j * (cw + 16);
        k.text(x, cy - 6, label, 'small', { parent: g, size: 11.5 * z });
        k.rect(x - 1, cy - 1, cw + 2, chh + 2, 'ov-frame', 3, g);
        const sv = k.put('svg', { x, y: cy, width: cw, height: chh, viewBox: part.join(' '), preserveAspectRatio: 'xMidYMid slice' }, g);
        img(k, sv, pic, 0, 0, PIC.w, PIC.h, { opacity: j === 1 ? Math.max(0.15, t) : 1 });
      });
    }
  },

  // 9. the instructions flowing from who had the CPU, to the code's address space, to who wrote the code
  ledger(k, g, s, u) {
    const pad = 18, z = clamp(Math.min(k.w / 680, k.h / 720), 0.64, 1.08), compact = k.h < 520, W = k.w - 2 * pad;
    const bh = compact ? 26 : 40 * z, top = compact ? pad + 14 : pad + 48, gap = compact ? (k.h - top - pad - 3 * bh - 6) / 2 : Math.min(150 * z, (k.h - top - pad - 3 * bh - 70 * z) / 2);
    if (!compact) k.text(pad, pad + 12, `x の 1 回の ${nf(END)} 命令を、3 通りに分ける`, 'h', { parent: g, size: 13 * z });
    const user = SP.editor, edK = TH[String(ED)] - user;
    const layerIn = (space, l) => (R.layers.find((r) => r[0] === space && r[1] === l) || [0, 0, 0])[2];
    const rows = [
      ['誰が CPU を持っていたか', [['コンポジタ', TH[String(COMP)], 'ly-os'], ['Editor', TH[String(ED)], 'ly-app'], ['idle', TH['-1'], 'ly-idle']]],
      ['どこのコードか', [['カーネルのイメージ（カーネルモード）', SP.kernel, 'ly-kernel'], ['Editor のプロセス', user, 'ly-app']]],
      ['誰が書いたコードか', [['OS', LAYER.os, 'ly-os'], ['カーネル', LAYER.kernel, 'ly-kernel'], ['標準ライブラリ', LAYER.std, 'ly-std'], ['SDK', LAYER.sdk, 'ly-sdk'], ['Editor', LAYER.app, 'ly-app']]],
    ];
    const Xv = (n) => pad + (n / END) * W, Y = (j) => top + j * (bh + gap);
    // the ribbons: [from row, from start, to start, n, cls]: the same instructions on both bars
    const c0 = TH[String(COMP)], e0 = TH[String(ED)];
    const ribbons = [
      [0, 0, 0, c0, 'ly-os'], [0, c0, c0, edK, 'ly-app'], 
      [0, c0 + e0, c0 + edK, TH['-1'], 'ly-idle'], [0, c0 + edK, SP.kernel, user, 'ly-app'],
      [1, 0, 0, layerIn('kernel', 'os'), 'ly-os'], [1, layerIn('kernel', 'os'), LAYER.os, layerIn('kernel', 'kernel'), 'ly-kernel'],
      [1, layerIn('kernel', 'os') + layerIn('kernel', 'kernel'), LAYER.os + LAYER.kernel, layerIn('kernel', 'std'), 'ly-std'],
      [1, SP.kernel, LAYER.os + LAYER.kernel + layerIn('kernel', 'std'), layerIn('editor', 'std'), 'ly-std'],
      [1, SP.kernel + layerIn('editor', 'std'), LAYER.os + LAYER.kernel + LAYER.std, layerIn('editor', 'sdk'), 'ly-sdk'],
      [1, SP.kernel + layerIn('editor', 'std') + layerIn('editor', 'sdk'), END - LAYER.app, layerIn('editor', 'app'), 'ly-app'],
    ];
    ribbons.forEach(([row, a0, b0, n, cls]) => {
      if (!n || row + 1 > s) return;
      const t = row + 1 === s ? (REDUCED ? 1 : k.span(u, 0.05, 0.55)) : 1, y0 = Y(row) + bh, y1 = Y(row + 1), ym = k.lerp(y0, y1, 0.5);
      const ye = k.lerp(y0, y1, t);
      k.path(`M${Xv(a0)},${y0} C${Xv(a0)},${ym} ${Xv(b0)},${ym} ${Xv(b0)},${ye} L${Xv(b0 + n)},${ye} C${Xv(b0 + n)},${ym} ${Xv(a0 + n)},${ym} ${Xv(a0 + n)},${y0} Z`, cls, g, { opacity: 0.35 });
    });
    rows.forEach(([title, parts], j) => {
      if (j > s) return;
      const y = Y(j), grow = j === s ? (REDUCED ? 1 : k.span(u, j ? 0.45 : 0, j ? 0.85 : 0.6)) : 1;
      k.text(pad, y - 8, title, 'h', { parent: g, size: 12 * z });
      k.rect(pad, y, W, bh, 'ov-bar-bg', 4, g);
      const segs = bar(k, g, { x: pad, y, w: W, h: bh }, parts, END, grow, { two: !compact, size: 11.5 * z, minLabel: compact ? 64 : 84 });
      if (grow < 1 || compact || j === 2) return;
      // the small ones, named beside the bar's end
      const small = segs.filter((sg) => sg.w <= 84);
      small.forEach((sg, q) => {
        const tx = pad + W, ty = y + bh + 16 + q * 15 * z;
        k.line(sg.x + sg.w / 2, y + bh, sg.x + sg.w / 2, ty - 10, 'ov-tick', g);
        k.text(tx, ty, `${sg.label} ${nf(sg.n)}`, 'small', { parent: g, anchor: 'end', size: 11 * z });
      });
    });
    // what painting took, inside the compositor's share; and the Editor's own code
    if (!compact && s === 0) {
      const y = Y(0) + bh + 10, t = REDUCED ? 1 : k.span(u, 0.6, 1);
      k.path(`M${pad},${y} L${pad},${y + 6} L${Xv(PAINT)},${y + 6} L${Xv(PAINT)},${y}`, 'ov-flow', g, { opacity: t });
      k.text(pad + 4, y + 24 * z, `描く（2 回の present_frame）${nf(PAINT)} 命令：${V.paintPct}`, 'callout', { parent: g, size: 12 * z, opacity: t, max: W * 0.7 });
    }
    if (!compact && s === 1) k.text(pad, Y(1) + bh + 30 * z + 14, `Editor の ${nf(e0)} 命令 = カーネルのイメージ ${nf(edK)} ＋ 自分のプロセス ${nf(user)}`, 'callout', { parent: g, size: 12 * z, max: W * 0.74, opacity: REDUCED ? 1 : k.span(u, 0.6, 1) });
    if (s === 2 && !compact) {
      // the Editor process's share, magnified: the SDK, its standard library, and the Editor's own code
      const t = REDUCED ? 1 : k.span(u, 0.7, 1), zy = Y(2) + bh + 62 * z, zh = bh * 0.9, x0 = Xv(SP.kernel);
      k.path(`M${x0},${Y(2) + bh} L${pad},${zy} M${pad + W},${Y(2) + bh} L${pad + W},${zy}`, 'ov-lens', g, { opacity: t });
      const parts = [['標準ライブラリ', layerIn('editor', 'std'), 'ly-std'], ['SDK', layerIn('editor', 'sdk'), 'ly-sdk'], ['Editor', layerIn('editor', 'app'), 'ly-app']];
      const g2 = k.g('', g, { opacity: t });
      k.text(pad, zy + zh + 22 * z, `Editor のプロセスの ${nf(user)} 命令を拡大した`, 'small', { parent: g2, size: 11.5 * z });
      bar(k, g2, { x: pad, y: zy, w: W, h: zh }, parts, user, 1, { two: true, size: 11.5 * z, minLabel: 84 });
      const ax = pad + W - ((layerIn('editor', 'app') / user) * W) / 2;
      k.line(ax, zy + zh, ax, zy + zh + 14, 'ov-tick', g2);
      k.text(pad + W, zy + zh + 46 * z, `Editor 自身のコード ${nf(LAYER.app)} 命令（全体の ${V.appPct}）`, 'callout', { parent: g2, anchor: 'end', size: 12.5 * z, max: W });
    } else if (s === 2) {
      k.text(pad, Y(2) + bh + 18, `Editor 自身のコード ${nf(LAYER.app)} 命令（${V.appPct}）`, 'callout', { parent: g, size: 12, max: W });
    }
  },

  // 10. the same key on three systems: each place it passes, coloured by where that runs
  routes(k, g, s, u) {
    const pad = 14, z = clamp(Math.min(k.w / 680, k.h / 720), 0.6, 1.05), compact = k.h < 520, W = k.w - 2 * pad;
    const L = { dev: ['装置', 'ly-machine'], ker: ['カーネル', 'ly-kernel'], usr: ['ユーザーのプロセス', 'ly-app'] };
    const rows = [
      ['MyComputer', [['dev', 'キーボード', 0], ['ker', '割り込み\ndrain_hw', V.drainA], ['ker', 'OS\nDOM に x', V.insertB, 'x'], ['usr', 'Editor\nCHANGE', V.edAt], ['ker', 'OS\nSET_TEXT', set1[0]], ['ker', 'OS\n描く', P1.at], ['dev', '画面\nswap', V.swap1]],
        `アプリに届くのは「変わった」だけ。x そのものは ${nf(V.swap0)} 命令目に、Editor を待たずに画面へ`],
      ['xv6', [['dev', 'UART'], ['ker', 'uartintr\nconsoleintr', null, 'x'], ['dev', 'エコー\nUART'], ['ker', '改行まで\ncons.buf'], ['usr', 'read()\n1 行']],
        '1 文字では read() は返らない。改行が来て、1 行がプロセスに渡る'],
      ['Linux', [['dev', 'キーボード'], ['ker', 'ドライバ\nevdev'], ['usr', 'コンポジタ'], ['usr', 'アプリ\n文字・絵', null, 'x'], ['usr', 'コンポジタ\n重ねる'], ['ker', 'KMS'], ['dev', '画面']],
        'アプリがキーの番号を文字にし、自分で描く。コンポジタはそれを重ねるだけ'],
    ];
    const top = compact ? pad + 4 : pad + 34, legendH = compact ? 0 : 52 * z, rowH = Math.min((k.h - top - pad - legendH) / 3, 170 * z);
    if (!compact) k.text(pad, pad + 12, '1 つのキーが通る所（色は、そこが動く場所）', 'h', { parent: g, size: 12.5 * z, max: W });
    const t = REDUCED ? 1 : k.span(u, 0, 0.9);
    if (compact) {
      const cw = (W - 2 * 10) / 3;
      rows.forEach(([name, hops], c) => {
        const x = pad + c * (cw + 10), hh = Math.min(30, (k.h - top - pad - 20) / hops.length - 4);
        k.text(x, top + 8, name, 'h', { parent: g, size: 12, max: cw });
        hops.forEach(([lv, label, , mark], j) => {
          const vis = clamp(t * hops.length - j, 0, 1), y = top + 16 + j * (hh + 4);
          if (vis <= 0) return;
          k.rect(x, y, cw, hh, L[lv][1], 5, g, { opacity: vis });
          k.text(x + 6, y + hh * 0.68, label.replace('\n', ' '), 'ly-t', { parent: g, size: 11, max: cw - (mark ? 26 : 10), opacity: vis });
          if (mark) { k.circle(x + cw - 12, y + hh / 2, 8, 'ov-badge', g, { opacity: vis }); k.text(x + cw - 12, y + hh / 2 + 4, 'x', 'on-fill', { parent: g, anchor: 'middle', size: 11, opacity: vis }); }
        });
      });
      return;
    }
    rows.forEach(([name, hops, say], r) => {
      const y = top + r * rowH, labW = compact ? 0 : 92 * z, bx = pad + labW, bw = W - labW;
      if (compact) k.text(pad, y + 12, name, 'h', { parent: g, size: 12 * z }); else k.text(pad, y + rowH * 0.42, name, 'h', { parent: g, size: 12.5 * z, max: labW - 6 });
      const gap = 12, hw = (bw - gap * (hops.length - 1)) / hops.length, hh = compact ? Math.min(rowH - 22, 46) : Math.min(rowH * 0.46, 66 * z), hy = compact ? y + 18 : y + rowH * 0.1;
      const n = t * hops.length;
      hops.forEach(([lv, label, at, mark], j) => {
        const vis = clamp(n - j, 0, 1);
        if (vis <= 0) return;
        const x = bx + j * (hw + gap);
        k.rect(x, hy, hw, hh, L[lv][1], 6, g, { opacity: vis });
        label.split('\n').forEach((line, q, all) => k.text(x + hw / 2, hy + hh / 2 + (q - (all.length - 1) / 2) * 14 * z + 4, line, 'ly-t', { parent: g, anchor: 'middle', size: (compact ? 10 : 11) * z + (compact ? 0.6 : 0), max: hw - 6, opacity: vis }));
        if (mark) { k.circle(x + hw - 4, hy + 4, 9, 'ov-badge', g, { opacity: vis }); k.text(x + hw - 4, hy + 8, 'x', 'on-fill', { parent: g, anchor: 'middle', size: 11, opacity: vis }); }
        if (j) k.arrow(x - gap + 1, hy + hh / 2, x - 1, hy + hh / 2, 'ov-flow dim', g);
        if (at != null && !compact && at > 0) k.text(x + hw / 2, hy + hh + 15 * z, nf(at), 'ov-axis-t', { parent: g, anchor: 'middle', size: 11, opacity: vis, max: hw + gap });
      });
      if (!compact) k.text(bx, hy + hh + 40 * z, say, 'small', { parent: g, size: 11.5 * z, max: bw, opacity: t });
    });
    if (!compact) {
      const ly = top + 3 * rowH + 24 * z;
      Object.values(L).forEach(([name, cls], j) => { const x = pad + j * 150 * z; k.rect(x, ly - 11, 14, 14, cls, 3, g); k.text(x + 20, ly + 1, name, 'small', { parent: g, size: 11.5 * z }); });
      k.circle(pad + 450 * z + 7, ly - 4, 9, 'ov-badge', g); k.text(pad + 450 * z + 7, ly, 'x', 'on-fill', { parent: g, anchor: 'middle', size: 11 });
      k.text(pad + 450 * z + 20, ly + 1, '文字のありか', 'small', { parent: g, size: 11.5 * z });
      k.text(pad, ly + 22 * z, 'MyComputer の数は、この章の記録の命令目', 'small', { parent: g, size: 11 * z, max: W });
    }
  },
};
// No text in a figure under 11px, whatever the panel's size: the figures scale their layout to the panel, and on a
// phone that would take the text below what reads.
for (const [name, draw] of Object.entries(FIGS)) {
  FIGS[name] = (k, ...rest) => {
    const text = k.text;
    k.text = (x, y, str, cls, o = {}) => text(x, y, str, cls, { ...o, size: Math.max(11, o.size || 13) });
    return draw(k, ...rest);
  };
}

// ---- the chapter: the course follows the step being read with these figures ----
course({
  V, X, FIGS, map: '',
  sources: [
    `いつ何が起きたか：x を Editor に打った 1 回の記録。whole/data/films.json（${(FL.date || '').slice(0, 10)}、${Object.entries(FL.sources || {}).map(([k, v]) => `${k} ${v}`).join('、')}）と、同じキーを同じように打った MyProfiler の trace（docs/atlas/traces/ui-request.json、${(C.trace.date || '').slice(0, 10)}）。2 つの記録は、どの切り替えも同じ命令目にある。`,
    `誰のコードが何命令か、描くのに何命令か、図の画素：同じキーをもう一度打ち、プロファイラで命令ごとに番地を数えた（run.json、${(R.date || '').slice(0, 10)}、${Object.entries(R.sources || {}).map(([k, v]) => `${k} ${v}`).join('、')}）。命令の総数、出来事の数、2 枚の絵の命令目、スレッドごとの命令数は記録と同じ。タイマーが描く途中に割り込む所だけが、数百命令ずれた。`,
    '作り方：python3 docs/atlas/pages/learn-overview/record.py --run DIR が同じキーを打ち直して run.json と絵を書き、record.py がコードと数をこの章の data/chapter.json に書く。make atlas がページにする。',
  ],
});
