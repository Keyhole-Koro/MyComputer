// 第 8 章「要求と返事」. The text and its code scroll on the left; the figure on the right stays and shows the step being
// read. Every figure is drawn from data/chapter.json: the whole map's run (films.json: the Editor's request that put *
// in its title, with every call it made and the instructions they took) and the words the same request left in the
// machine, read from a second run of the same scene (record.py): the form, the envelope in the ring, the reply.
// include: _course/course.js

// ---- the run, in the numbers the text quotes ----
const FA = C.facts, FL = C.films, R = C.request, AT = R.at, IRET = 13;   // irq_resume: mov sp, 8 pops, bp, lr, addis, iret
const app = R.app.map(([fn, d, a, b]) => ({ fn, d, a, b }));
const ap = (fn, k = 0) => app.filter((c) => c.fn === fn)[k];
const ints = R.interrupts;
const REQ = ints.find((x) => x.service === 'REQUEST');
const REPS = ints.filter((x) => x.service === 'REPLY');
const REP0 = REPS[0], REP1 = REPS[REPS.length - 1];
const WAIT = ints.find((x) => x.syscall === 'WAIT_NOTIFICATION');
const TICK = ints.find((x) => x.cause.includes('timer'));
// a kernel call inside an interrupt, from the request (instructions after AT); a server call, the same
const kc = (x, fn, k = 0) => { const c = x.calls.filter((c2) => c2[0] === fn)[k]; return c ? { a: x.at + c[2], b: x.at + c[3], n: c[3] - c[2] } : null; };
const sc = (fn, k = 0) => { const c = R.served.filter((c2) => c2[0] === fn)[k]; return c ? { a: c[2], b: c[3], n: c[3] - c[2] } : null; };
const rc = (fn, k = 0) => { const c = R.server_run.calls.filter((c2) => c2[0] === fn)[k]; return c ? { a: c[2], b: c[3], n: c[3] - c[2] } : null; };
const WT = ap('elements.Window_title');
const G = {
  nr: kc(REQ, 'irq_frame.syscall_number'), a3: kc(REQ, 'irq_frame.syscall_arg3'), gate: kc(REQ, 'request_gateway.request'),
  copyIn: kc(REQ, 'user_memory.copy_in'), check: kc(REQ, 'user_access.check'), copy: kc(REQ, 'user_access.copy'),
  map2: kc(REQ, 'mmu.user_mapping', 1), decode: kc(REQ, 'request_channel.decode_request_words'),
  s0: kc(REQ, 'user_memory.copy_in_view', 0), s1: kc(REQ, 'user_memory.copy_in_view', 1), stage: kc(REQ, 'request_gateway.stage_request_outputs'),
  encode: kc(REQ, 'request_channel.encode_request_words'), send: kc(REQ, 'ipc.send'), notify: kc(REQ, 'scheduler.notify_armed'),
};
const S = {
  serve: rc('request_channel.serve'), recv: sc('ipc.recv'), space: sc('scheduler.notify_armed'), decode: sc('request_channel.decode_request_words'), clear: sc('request_channel.clear_message'),
  handle: sc('ui_protocol.handle'), owns: sc('dom.owns'), setText: sc('ui_protocol.set_text'), fromC: sc('str.from_c'), domSet: sc('dom.set_text'),
  dmg1: sc('dom.damage_row', 0), replaced: sc('dom.replaced_text'), taskbar: sc('dom.damage_taskbar'), dmg2: sc('dom.damage_row', 2), touch: sc('dom.touch'),
  send: sc('ipc.send'), notify: sc('scheduler.notify_pid'), wake: R.served.filter((c) => c[0] === 'thread.notify' && c[2] >= (sc('scheduler.notify_pid') || { a: 0 }).a).map((c) => ({ a: c[2], b: c[3], n: c[3] - c[2] }))[0],
  collect: rc('blob.collect'), await1: rc('scheduler.await_notification', 0), tick: rc('dom_widgets.tick'), wfi: rc('scheduler.wait_in_wfi'),
};
const P = { recv: kc(REP1, 'ipc.recv'), disarm: kc(REP1, 'scheduler.disarm_notification'), notify: kc(REP1, 'scheduler.notify_pid'), out: kc(REP1, 'user_memory.copy_out') };
for (const [name, set] of [['G', G], ['S', S], ['P', P]]) for (const [k2, v] of Object.entries(set)) if (!v) console.warn(`章: 記録に ${name}.${k2} の呼び出しが無い`);
const SERVER_FROM = WAIT.switch[0], SERVER_TO = TICK.switch[0];         // the compositor had the CPU from .. to (after AT)
const FRAME0 = R.server_run.swaps.length ? R.server_run.swaps[0][0] : null;
const FRAME1 = R.swap ? R.swap[0] : null;
const W = Object.fromEntries(FA.request_words.map((n, i) => [n, i]));
const NREQ = FA.REQUEST_WORD_COUNT;
const NAME = (i) => FA.request_words[i];
const TITLE0 = FL.title_text.before, TITLE1 = FL.title_text.after, WIN = FL.window.id;
const ED = C.editor, GW = C.gateway, RING = C.ring, REPLY = C.reply;
const POS = (C.nodes.find((n) => n.test_id === 'editor-position') || {}).text;
const H8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(8, '0')}`);
const tick0 = FL.irqs.filter((x) => x.cause.includes('timer') && x.at < AT).slice(-1)[0];
// the 171,881 instructions of Window_title, by what they were spent on
const SEGS = [
  ['書類を書く（Editor）', WT.a, REQ.at, 'app'],
  ['REQUEST', REQ.at, REQ.end + IRET, 'kern'],
  ['REPLY と WAIT', REQ.end + IRET, SERVER_FROM, 'kern'],
  ['コンポジタ：1 周の残り', SERVER_FROM, S.serve.a, 'other'],
  ['serve', S.serve.a, S.serve.b, 'os'],
  ['コンポジタ：片付けて眠る', S.serve.b, TICK.at, 'other'],
  ['タイマー', TICK.at, TICK.end + IRET, 'kern'],
  ['REPLY（受け取る）', TICK.end + IRET, WT.b, 'kern'],
];
// the Editor's own code inside Window_title: its time with the CPU, less the kernel's on its behalf
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
const edBand = FL.bands.filter(([, , t]) => t === C.thread).reduce((n, [a, b]) => n + overlap(a - AT, b - AT, WT.a, WT.b), 0);
const edKernel = (REQ.end + IRET - REQ.at) + (REP0.end + IRET - REP0.at) + (WAIT.switch[0] - WAIT.at) + (TICK.end + IRET - TICK.switch[0]) + (REP1.end + IRET - REP1.at);
// every copy of the request's words, its text and its answer, with what it took
const COPIES = [
  ['書類 60 バイト → words[15]', 'copy_in', G.copyIn.n, true],
  ['words → Request', 'decode', G.decode.n],
  [`題 ${TITLE1.length} バイト → S0 の箱`, 'copy_in_view', G.s0.n, true],
  ['S1 0 バイト → S1 の箱', 'copy_in_view', G.s1.n, true],
  ['Request → 封筒 24 語', 'encode', G.encode.n],
  ['封筒 → 要求の輪', 'ipc.send', G.send.n],
  ['輪 → サーバの w[24]', 'ipc.recv', S.recv.n],
  ['w → Request', 'decode', S.decode.n],
  ['返事 → 返事の輪', 'ipc.send', S.send.n],
  ['返事の輪 → r[24]', 'ipc.recv', P.recv.n],
  ['答え 4 バイト → Editor の r[0]', 'copy_out', P.out.n, true],
];
const copyAll = COPIES.reduce((a, c) => a + c[2], 0), userCopy = COPIES.filter((c) => c[3]).reduce((a, c) => a + c[2], 0);
const wtN = WT.b - WT.a;
const segN = (i) => SEGS[i][2] - SEGS[i][1];
const V = {
  titleLen: TITLE1.length, titleLenBefore: TITLE0.length, titleOff: ED.title_at - ED.current_owner, win: String(WIN),
  changedN: ap('runtime.text_changed').b - ap('runtime.text_changed').a, uiReqN: ap('runtime.ui_request').b - ap('runtime.ui_request').a,
  putS0N: ap('runtime.put_s0').b - ap('runtime.put_s0').a, domUI: String(FA.domain.UI), opSet: String(FA.ui_op.SET_TEXT),
  beforeSyscall: REQ.at - WT.a, readArgsN: G.a3.b - G.nr.a, pid: String(C.pid), toGateway: G.gate.a - REQ.at,
  reqBytes: NREQ * 4, checkN: G.check.n, loopN: G.copy.b - G.map2.b, copyInN: G.copyIn.n, decodeN: G.decode.n, gwSlot: String(GW.slot),
  s0Cap: FA.S0_CAP, s0CopyN: G.s0.n, s1CopyN: G.s1.n, stageN: G.stage.n, resultCap: FA.RESULT_CAP,
  msgWords: FA.MSG_WORDS, encodeN: G.encode.n, replyCh: String(REPLY.id), reqCh: String(RING.id), slots: FA.SLOTS, slot: String(RING.slot),
  sendN: G.send.n, slotsMax: FA.SLOTS - 1, service: FA.kernel_signal.SERVICE, notifyN: G.notify.n, reqN: REQ.end - REQ.at + IRET,
  replyBit: String(FA.transport_signal.REPLY), reply0N: REP0.end - REP0.at + IRET, sleepAt: AT + SERVER_FROM, badAddress: String(FA.syscall_status.BadAddress),
  wakeMask: FA.wake_mask, tick0At: tick0 ? tick0.at : null, frame0At: FRAME0 != null ? AT + FRAME0 : null, toServe: S.serve.a - SERVER_FROM,
  inRing: S.recv.b - G.send.b, recvN: S.recv.n, ownsN: S.owns.n, fromCN: S.fromC.n, replacedN: S.replaced.n, setTextN: S.setText.n,
  domAt: AT + S.domSet.b, replySlot: String(REPLY.slot), replySendN: S.send.n, runnableAt: AT + S.wake.a, tickAt: AT + TICK.at,
  switchAt: AT + SERVER_TO, waitGap: SERVER_TO - S.wake.a, recvN2: P.recv.n, copyOutN: P.out.n, reply1N: REP1.end - REP1.at + IRET,
  wtEnd: AT + WT.b, wtN, frame1At: FRAME1 != null ? AT + FRAME1 : null, domToFrame: FRAME1 != null ? FRAME1 - S.domSet.b : null,
  otherN: segN(3), otherPct: pct(segN(3), wtN), edUserN: edBand - edKernel, edUserPct: pct(edBand - edKernel, wtN), setTextPct: pct(S.setText.n, wtN), copyAllN: copyAll, userCopyN: userCopy,
};
const X = {
  before: TITLE0, after: TITLE1, owner: H8(ED.current_owner), titleAt: H8(ED.title_at), empty: H8(ED.empty_at), pdbr: H8(ED.pdbr),
  badAt: (() => { const r = (C.ask || { runs: [] }).runs[1]; const m = r && r.lines.join('\n').match(/status \d+ r2 (-?\d+)/); return m ? m[1] : null; })(),
  badHex: (() => { const r = (C.ask || { runs: [] }).runs[1]; const m = r && r.lines.join('\n').match(/status \d+ r2 (-?\d+)/); return m ? H8(+m[1]) : null; })(),
  s0Box: H8(GW.s0), s1Box: H8(GW.s1), position: POS, winBox: (() => { const b = (C.nodes.find((n) => n.id === WIN) || {}).bounds; return b ? `${b[2]} × ${b[3]}` : null; })(),
};

// ---- the parts the figures share ----
const fitZ = (k) => clamp(Math.min(k.w / 640, k.h / 700), 0.72, 1.12);
const tight = (k) => k.w < 540 || k.h < 470;
function cap(k, g, x, y, s, cls = 'rq-call', o = {}) { return k.text(x, y, s, cls, { parent: g, max: o.max || Math.max(40, k.w - x - 14), size: o.size || 13, anchor: o.anchor, opacity: o.opacity, weight: o.weight }); }
// a row of byte cells: the characters of `bytes` (a string), with a NUL drawn as ∅; on(i) says how lit cell i is
function byteRow(k, g, x, y, cw, ch, chars, o = {}) {
  chars.forEach((c, i) => {
    const cls = o.cls ? o.cls(i) : 'rq-cell';
    k.rect(x + i * cw, y, cw - 2, ch, cls, 3, g, { opacity: o.opacity ? o.opacity(i) : null });
    if (c != null && c !== '') k.text(x + i * cw + (cw - 2) / 2, y + ch / 2 + 4.5, c === '\0' ? '0' : c === ' ' ? '␣' : c, `rq-ch${c === '\0' ? ' rq-small' : ''}`, { parent: g, anchor: 'middle', size: Math.max(11, Math.min(15, cw * 0.62)), opacity: o.opacity ? o.opacity(i) : null });
  });
}
function reg(k, g, x, y, w, h, label, value, hot, z = 1) {
  k.rect(x, y, w, h, `rq-reg${hot ? ' hot' : ''}`, 6, g);
  k.text(x + 10, y + 16 * z, label, 'rq-lbl', { parent: g, size: Math.max(11, 11.5 * z), max: w - 20 });
  k.text(x + 10, y + h - 9 * z, value, `rq-hex${hot ? ' on' : ''}`, { parent: g, size: Math.max(11, 14 * z), max: w - 20 });
}
function arrow(k, g, x1, y1, x2, y2, cls = 'rq-arrow') { k.arrow(x1, y1, x2, y2, cls, g); }
// a ring of n slots around (cx, cy); cls(i) gives each slot's class; returns where slot i is
function ring(k, g, cx, cy, r, n, cls, o = {}) {
  const sw = Math.max(6, Math.min(o.size || 18, (2 * Math.PI * r) / n - 3)), sh = sw * (o.long || 1.5);
  const at = (i) => { const a = -Math.PI / 2 + (i / n) * 2 * Math.PI; return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, a }; };
  for (let i = 0; i < n; i++) {
    const p = at(i);
    k.put('rect', { x: p.x - sw / 2, y: p.y - sh / 2, width: sw, height: sh, rx: 2.5, class: `rq-slot ${cls(i) || ''}`, transform: `rotate(${(p.a * 180) / Math.PI + 90} ${p.x} ${p.y})` }, g);
  }
  return at;
}
// the instruction axis of the request's stretch: two lanes, the Editor's and the compositor's, banded by who had the CPU
function lanes(k, g, A, lo, hi, ins, o = {}) {
  const Xs = (i) => A.x + ((clamp(i, lo, hi) - lo) / (hi - lo)) * A.w;
  const lh = A.lh, ys = [A.y, A.y + lh + A.gap];
  [['Editor', C.thread, 'app'], ['コンポジタ', R.server, 'os']].forEach(([l, th, cls], j) => {
    k.text(A.x - 8, ys[j] + lh / 2 + 4, l, 'rq-lbl', { parent: g, anchor: 'end', size: 11.5 });
    k.rect(A.x, ys[j], A.w, lh, 'rq-lane', 3, g);
    for (const [a, b, t] of FL.bands) {
      if (t !== th) continue;
      const x0 = Xs(a - AT), x1 = Xs(b - AT);
      if (x1 - x0 > 0.4) k.rect(x0, ys[j] + 2, x1 - x0, lh - 4, `rq-band ${cls}${ins != null && a - AT > ins ? ' fut' : ''}`, 2, g);
    }
  });
  if (ins != null) k.line(Xs(ins), ys[0] - 6, Xs(ins), ys[1] + lh + 6, 'rq-mark blue', g);
  return { Xs, ys };
}
const KIND_CLS = { app: 'rq-f-app', kern: 'rq-f-kern', os: 'rq-f-os', other: 'rq-f-other' };
const fieldNote = (i, v) => {
  const n = NAME(i);
  if (n === 'DOMAIN') return v === FA.domain.UI ? 'UI' : '';
  if (n === 'OP') return v === FA.ui_op.SET_TEXT ? 'SET_TEXT' : '';
  if (n === 'OWNER') return v === C.pid ? `pid ${C.pid}` : v ? 'Editor の状態' : '';
  if (n === 'A0') return v === WIN ? '窓の番号' : '';
  if (n === 'S0') return v === ED.title_at ? 'e.title の文字' : v === ED.empty_at ? '""' : v === GW.s0 ? 'S0 の箱' : '';
  if (n === 'S1') return v === ED.empty_at ? '""' : v === GW.s1 ? 'S1 の箱' : '';
  if (n === 'S0_LEN') return v ? 'バイト' : '';
  if (n === 'REPLY_CHANNEL') return v ? '返事の輪' : '';
  return '';
};
const fmtWord = (i, v) => (['S0', 'S1', 'OWNER', 'RESULT_OUT'].includes(NAME(i)) && v > 255 ? H8(v) : String(v));
const titleChars = (s, cells) => Array.from({ length: cells }, (_, i) => (i < s.length ? s[i] : i === s.length ? '\0' : ''));
function picture(k, g, name, x, y, w) {
  const src = D.data[name];
  if (!src) { console.warn(`章: 絵 ${name} が無い`); return 0; }
  const h = w * (36 / 640);   // the title bar as record_films keeps it: 1280 × 72 screen pixels, halved
  k.put('image', { href: src, x, y, width: w, height: h, preserveAspectRatio: 'xMinYMin meet', class: 'rq-pic' }, g);
  k.rect(x, y, w, h, 'rq-frame', 2, g);
  return h;
}

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // §1: the title in the Editor's state, the DOM's window node behind the wall of the page tables
  owner(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad, z = fitZ(k);
    let y = pad + 2;
    k.text(pad, y + 10, '画面（x を打つ前のまま）', 'rq-lbl', { parent: g, size: 11.5 });
    y += 16;
    y += picture(k, g, 'title-before.png', pad, y, Math.min(W2, 560)) + (T ? 10 : 24);
    // the Editor's memory: its state word by word, the title's bytes in it
    const cells = 19, cw = Math.min(T ? 18.5 : 30, (W2 - (T ? 24 : 116)) / cells), chh = T ? 22 : 30;
    const sw = ED.state_words, own = ED.current_owner;
    const rowsS = T ? [] : [['+0', 'body', String(sw[0])], ['+4', 'name', String(sw[1])], ['+8', 'path', '空（36 バイト）']];
    const after = T ? [] : [[`+${V.titleOff + 48}`, '長さ', null], [`+${V.titleOff + 52}`, 'line', String(sw[24])], [`+${V.titleOff + 56}`, 'column', String(sw[25])]];
    const sr = 22, boxH = T ? 58 : 30 + rowsS.length * sr + chh + 22 + after.length * sr + 6;
    k.rect(pad, y, W2, boxH, 'rq-app', 8, g);
    k.text(pad + 10, y + 18, T ? `Editor（pid ${C.pid}）の e.title：${X.titleAt}` : `Editor（pid ${C.pid}）のメモリ：状態 e は ${X.owner} から`, 'rq-h', { parent: g, size: 12.5 * Math.min(z, 1), max: W2 - 20 });
    let yy = y + 30;
    const lx = pad + 10;
    rowsS.forEach(([o, n, v]) => {
      k.text(lx, yy + 15, o, 'rq-off', { parent: g, size: 11 });
      k.text(lx + 44, yy + 15, n, 'rq-mono', { parent: g, size: 12 });
      k.text(lx + 120, yy + 15, v, 'rq-hex', { parent: g, size: 12 });
      yy += sr;
    });
    // retitle: clear, then "*", "Untitled", " - Editor" appear
    const p = s === 0 ? (REDUCED ? 1 : k.span(u, 0.1, 0.95)) : 1;
    let shown = TITLE1, cls = () => 'rq-cell';
    if (s === 0 && p < 1) {
      const cleared = p < 0.18;
      const n = cleared ? 0 : Math.round(((p - 0.18) / 0.82) * TITLE1.length);
      shown = cleared ? (p < 0.08 ? TITLE0 : '') : TITLE1.slice(0, n);
      cls = (i) => (i < shown.length && !cleared ? 'rq-cell new' : 'rq-cell');
    } else if (s === 0) cls = (i) => (i < TITLE1.length ? 'rq-cell new' : 'rq-cell');
    if (!T) {
      k.text(lx, yy + chh / 2 + 4, `+${V.titleOff}`, 'rq-off', { parent: g, size: 11 });
      k.text(lx + 44, yy + chh / 2 + 4, 'title', 'rq-mono rq-b', { parent: g, size: 12 });
    }
    const bx = T ? lx : lx + 90;
    byteRow(k, g, bx, yy, cw, chh, titleChars(shown, cells), { cls });
    yy += chh + (T ? 6 : 8);
    if (T) k.text(pad + W2 - 10, y + 18, `長さ ${shown.length}`, 'rq-addr', { parent: g, size: 11.5, anchor: 'end' });
    else k.text(bx, yy + 12, s === 0 ? 'retitle：clear → "*" → "Untitled" → " - Editor"' : `${X.titleAt} から ${TITLE1.length} バイト`, 'rq-small', { parent: g, size: 11.5, max: W2 - (bx - pad) - 10 });
    yy += T ? 0 : 14;
    after.forEach(([o, n, v]) => {
      k.text(lx, yy + 15, o, 'rq-off', { parent: g, size: 11 });
      k.text(lx + 44, yy + 15, n, 'rq-mono', { parent: g, size: 12 });
      k.text(lx + 120, yy + 15, v == null ? String(shown.length) : v, `rq-hex${v == null && s === 0 && p < 1 ? ' on' : ''}`, { parent: g, size: 12 });
      yy += sr;
    });
    y += boxH + (T ? 16 : 20);
    if (s === 1) {
      // text_changed: what the SDK sent last time, against the title now
      const r2 = T ? 20 : 28, cw2 = Math.min(cw, (W2 - (T ? 0 : 84)) / cells);
      k.text(pad, y + 12, T ? `text_changed（${nf(V.changedN)} 命令）` : `text_changed：前に送った題と比べる（${nf(V.changedN)} 命令）`, 'rq-h', { parent: g, size: 12.5, max: W2 });
      const a = REDUCED ? 1 : k.span(u, 0.15, 0.8);
      [['前に送った', TITLE0], ['今の題', TITLE1]].forEach(([l, t], j) => {
        const ry = y + 24 + j * (r2 + 8);
        if (!T) k.text(pad, ry + r2 / 2 + 4, l, 'rq-lbl', { parent: g, size: 11.5 });
        byteRow(k, g, pad + (T ? 0 : 84), ry, cw2, r2, titleChars(t, cells), { cls: () => 'rq-cell' });
        if (!T) k.text(pad + 84 + cells * cw2 + 8, ry + r2 / 2 + 4, `${t.length}`, `rq-hex${a > 0.5 ? ' on' : ''}`, { parent: g, size: 13 });
      });
      cap(k, g, pad, y + 24 + 2 * (r2 + 8) + 16, `長さ ${TITLE0.length} と ${TITLE1.length}：違う → send_text`, 'rq-call', { size: 13, opacity: a });
      if (!T) cap(k, g, pad, y + 24 + 2 * (r2 + 8) + 38, '長さが同じなら 1 バイトずつ比べる。同じなら何も送らない', 'rq-small', { size: 11.5, opacity: a });
      return;
    }
    // the OS's side: the DOM's window node, behind the wall
    const wallY = y;
    k.line(pad, wallY, pad + W2, wallY, 'rq-wall', g);
    k.text(pad + W2, wallY - 5, T ? 'カーネルの番地：U = 0' : 'ここから下はカーネルの番地：U = 0', 'rq-no', { parent: g, anchor: 'end', size: 11.5 });
    const dy = wallY + (T ? 10 : 22), dh = T ? Math.min(66, k.h - dy - 8) : Math.min(196, k.h - dy - 60);
    k.rect(pad, dy, W2, dh, 'rq-os', 8, g);
    k.text(pad + 10, dy + 18, 'OS の DOM（カーネルのメモリ）', 'rq-h', { parent: g, size: 12.5 * Math.min(z, 1), max: W2 - 20 });
    const nx = pad + 12, ny = dy + (T ? 26 : 32), nw = T ? W2 - 24 : Math.min(W2 - 24, 360), nh = T ? 30 : 44;
    k.rect(nx, ny, nw, nh, `rq-node${s === 2 ? ' on' : ''}`, 6, g);
    k.text(nx + 10, ny + (T ? 19 : 18), `窓 ${WIN}`, 'rq-b', { parent: g, size: 12.5 });
    k.text(nx + (T ? 56 : 10), ny + (T ? 19 : 36), `「${TITLE0}」`, 'rq-mono', { parent: g, size: 12, max: nw - (T ? 62 : 20) });
    if (!T) {
      // its children, as the DOM snapshot names them
      const kids = C.nodes.filter((n) => n.parent === WIN), kw = (W2 - 40) / kids.length, ky = ny + nh + 36, trunk = nx + 22;
      k.line(trunk, ny + nh, trunk, ky - 14, 'rq-edge', g);
      k.line(trunk, ky - 14, pad + 20 + (kids.length - 0.5) * kw, ky - 14, 'rq-edge', g);
      kids.forEach((n, j) => {
        const kx = pad + 20 + j * kw;
        k.line(kx + kw / 2 - 3, ky - 14, kx + kw / 2 - 3, ky, 'rq-edge', g);
        k.rect(kx, ky, kw - 6, 40, 'rq-node', 4, g);
        k.text(kx + (kw - 6) / 2, ky + 16, String(n.id), 'rq-b', { parent: g, anchor: 'middle', size: 12 });
        k.text(kx + (kw - 6) / 2, ky + 32, n.role === 'none' ? 'box' : n.role === 'menubutton' ? 'menu' : n.role, 'rq-small', { parent: g, anchor: 'middle', size: 11, max: kw - 10 });
      });
    }
    if (s === 2) {
      // the Editor reaches for the node and stops at the wall; it holds the number only
      const a = REDUCED ? 1 : k.span(u, 0.05, 0.6), b = REDUCED ? 1 : k.span(u, 0.55, 0.95);
      const x0 = pad + (T ? 34 : W2 * 0.72), y0 = wallY - (T ? 16 : 40), y1 = k.lerp(y0, wallY - 4, a);
      arrow(k, g, x0, y0, x0, y1, 'rq-arrow bad');
      if (a >= 1) k.text(x0, wallY + 6, '×', 'rq-no', { parent: g, anchor: 'middle', size: 22 });
      if (!T) k.text(x0 + 16, wallY + 26, `持っているのは番号 ${WIN} だけ`, 'rq-call', { parent: g, size: 13, opacity: b, max: pad + W2 - x0 - 20 });
      cap(k, g, pad, T ? k.h - 6 : dy + dh + 28, T ? `Editor が持つのは番号 ${WIN} だけ → 頼む` : '→ 番号と新しい題を書いて、頼む', 'rq-call', { size: T ? 12 : 14, opacity: b });
    }
  },

  // §2: the 15 words of the Request, filled as the SDK runs
  form(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad, z = fitZ(k);
    const zeroed = s > 0 ? 1 : REDUCED ? 1 : k.span(u, 0.0, 0.4), filled = s > 0 ? 1 : REDUCED ? 1 : k.span(u, 0.45, 0.95);
    const p1 = s === 1 ? (REDUCED ? 1 : k.span(u, 0.1, 0.9)) : s > 1 ? 1 : 0, p2 = s === 2 ? (REDUCED ? 1 : k.span(u, 0.05, 0.5)) : 0;
    // the form's words as they stand at this point of the step
    const now = Array(NREQ).fill(0), lit = new Set();
    const ui = C.form_ui_request;
    const set = (n, v, at, l) => { if (at) { now[W[n]] = v; if (l) lit.add(W[n]); } };
    set('DOMAIN', FA.domain.UI, filled > 0.2, s === 0);
    set('OP', FA.ui_op.SET_TEXT, filled > 0.4, s === 0);
    set('S0', ui.s0, filled > 0.6, s === 0);
    set('S1', ui.s1, filled > 0.8, s === 0);
    set('A0', WIN, p1 > 0.15, s === 1);
    set('S0', ED.title_at, p1 > 0.5, s === 1);
    set('S0_LEN', TITLE1.length, p1 > 0.8, s === 1);
    set('OWNER', ED.current_owner, s === 2 ? p2 > 0.3 : s > 2, s === 2);
    k.text(pad, pad + 12, T ? `Request（15 語）：${['ui_request', 'send_text・put_s0', 'send'][s]}` : `Request：15 語、${NREQ * 4} バイト（${['ui_request', 'send_text と put_s0', 'send'][s]}）`, 'rq-h', { parent: g, size: 13 * Math.min(z, 1), max: W2 });
    const cols = T ? 2 : 1, per = Math.ceil(NREQ / cols), top = pad + 24;
    const below = s === 2 ? (T ? 52 : 120) : s === 1 && !T ? 90 : 30;
    const rh = Math.min(T ? 26 : 36, (k.h - top - pad - below) / per), cw = (W2 - (cols - 1) * 10) / cols;
    const rows = {};
    for (let i = 0; i < NREQ; i++) {
      const col = Math.floor(i / per), x = pad + col * (cw + 10), y = top + (i % per) * rh;
      rows[i] = { x, y, w: cw };
      const zero = zeroed < (i + 1) / NREQ && s === 0;
      k.rect(x, y, cw, rh - 3, `rq-row${lit.has(i) ? ' on' : ''}`, 3, g, { opacity: zero ? 0.55 : null });
      if (!T) k.text(x + 8, y + rh / 2 + 3, `+${i * 4}`, 'rq-off', { parent: g, size: 11 });
      k.text(x + (T ? 6 : 50), y + rh / 2 + 3, NAME(i), 'rq-mono', { parent: g, size: T ? 11 : 12, max: T ? 82 : 110 });
      const v = zero ? null : now[i];
      if (v != null) k.text(x + (T ? 90 : 170), y + rh / 2 + 3, fmtWord(i, v), `rq-hex${lit.has(i) ? ' on' : ''}`, { parent: g, size: T ? 11 : 12.5, max: cw - (T ? 94 : 176) });
      const note = v != null ? fieldNote(i, v) : '';
      if (!T && note) k.text(x + cw - 8, y + rh / 2 + 3, note, 'rq-small', { parent: g, anchor: 'end', size: 11.5, max: cw - 290 });
    }
    const by = top + per * rh + 10;
    if (s === 0) cap(k, g, pad, by + 12, zeroed < 1 ? `Request {} が ${NREQ * 4} バイトを 0 に` : 'DOMAIN = UI、OP = SET_TEXT、S0 と S1 は ""', 'rq-call', { size: 12.5 });
    if (s === 1 && !T) {
      // S0 points into the Editor's state: the title stays there
      const r = rows[W.S0], yy = r.y + rh / 2, cells = 19, cw2 = Math.min(22, (W2 - 40) / cells), bx = pad + W2 - cells * cw2, ty = by + 26;
      byteRow(k, g, bx, ty, cw2, 24, titleChars(TITLE1, cells), { cls: (i) => (i < TITLE1.length ? 'rq-cell new' : 'rq-cell'), opacity: () => p1 });
      k.text(bx, ty + 42, `e.title（${X.titleAt}）：文字は Editor のメモリに残る`, 'rq-small', { parent: g, size: 11.5, opacity: p1, max: W2 - (bx - pad) });
      if (p1 > 0.5) k.path(`M${r.x + r.w - 4},${yy} C${r.x + r.w + 30},${yy} ${bx - 30},${ty + 12} ${bx - 4},${ty + 12}`, 'rq-arrow app', g);
      if (p1 > 0.5) k.path(`M${bx - 4},${ty + 12} l-9,-5 v10 Z`, 'rq-arrow app head', g);
    }
    if (s === 1 && T) cap(k, g, pad, by + 12, `S0 は e.title の文字の番地（文字は Editor に残る）`, 'rq-call', { size: 12, opacity: p1 });
    if (s === 2) {
      // the door: r1, r5, r6, then syscall
      const rw = (W2 - 20) / 3, h = T ? 42 : 56;
      [['r1', `${FA.syscalls.OS_CALL}（OS_CALL）`], ['r5', `${FA.services.REQUEST}（REQUEST）`], ['r6', T ? '書類の番地' : '書類の番地（値は 7 章）']].forEach(([l, v], j) => {
        const show = REDUCED ? 1 : k.span(u, 0.35 + j * 0.15, 0.55 + j * 0.15);
        const gg = k.g('', g, { opacity: show });
        reg(k, gg, pad + j * (rw + 10), by, rw, h, l, v, j < 2, T ? 0.82 : 1);
      });
      if (!T) cap(k, g, pad, by + h + 26, `syscall → カーネルへ（Window_title から ${nf(V.beforeSyscall)} 命令目、7 章）`, 'rq-call', { size: 13, opacity: REDUCED ? 1 : k.span(u, 0.85, 1) });
    }
  },

  // §3: the kernel's syscall numbers, then OsService's board: OS_CALL goes to the one handler MyOS registered
  route(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad;
    const sys = Object.entries(FA.syscalls), svc = Object.entries(FA.services);
    const a = REDUCED ? 1 : k.span(u, 0.1, 0.7);
    const groups = [
      ['窓口', 'request_gateway', (n) => ['REQUEST', 'REPLY', 'POLL'].includes(n)],
      ['ファイル', 'fs_syscall', (n) => n.startsWith('FS_')],
      ['プロセス', 'process_syscall', (n) => n.startsWith('PROC_')],
      ['記録', 'debug.println', (n) => n === 'LOG'],
    ];
    if (T) {
      // compact: the syscall numbers as chips, the services as four desks
      k.text(pad, pad + 12, 'カーネルの syscall（r1 の番号）', 'rq-h', { parent: g, size: 12.5 });
      const cw = (W2 - 8 * 4) / 9;
      sys.forEach(([n, v], i) => {
        const x = pad + (i % 9) * (cw + 4), y = pad + 22 + Math.floor(i / 9) * 30, on = n === 'OS_CALL';
        k.rect(x, y, cw, 26, `rq-row${on ? ' on' : ''}`, 4, g);
        k.text(x + cw / 2, y + 17, String(v), `rq-b${on ? ' rq-call' : ''}`, { parent: g, anchor: 'middle', size: 11.5 });
      });
      k.text(pad, pad + 98, s === 0 ? `10 は OS_CALL → g_os_handler(pid ${C.pid}, r5, r6)` : 'handle：r5 の service の番号で窓口を選ぶ', 'rq-call', { parent: g, size: 12, max: W2, opacity: a });
      const y0 = pad + 112, dh = (k.h - y0 - pad) / groups.length;
      groups.forEach(([l, fn, f], j) => {
        const ns = svc.filter(([n]) => f(n)), on = s === 1 && j === 0, y = y0 + j * dh;
        k.rect(pad, y, W2, dh - 6, `rq-row${on ? ' on' : ''}`, 5, g, { opacity: s === 0 ? 0.6 : null });
        k.text(pad + 8, y + dh / 2 + 1, `${ns[0][1]}${ns.length > 1 ? `〜${ns[ns.length - 1][1]}` : ''}`, 'rq-b', { parent: g, size: 11.5 });
        k.text(pad + 54, y + dh / 2 + 1, on ? `1 REQUEST → ${fn}.request` : `${l}：${fn}`, on ? 'rq-call' : 'rq-mono', { parent: g, size: 11.5, max: W2 - 62 });
      });
      return;
    }
    const lw = Math.min(200, W2 * 0.32), top = pad + 30, rh = Math.min(26, (k.h - top - 90) / sys.length);
    k.text(pad, pad + 12, 'カーネルの syscall（r1）', 'rq-h', { parent: g, size: 13 });
    sys.forEach(([n, v], i) => {
      const y = top + i * rh, on = n === 'OS_CALL';
      k.rect(pad, y, lw, rh - 3, `rq-row${on ? ' on' : ''}`, 3, g);
      k.text(pad + 8, y + rh / 2 + 3, String(v), 'rq-off', { parent: g, size: 11 });
      k.text(pad + 34, y + rh / 2 + 3, n, `rq-mono${on ? ' rq-call' : ''}`, { parent: g, size: 11.5, max: lw - 40 });
    });
    const osY = top + (FA.syscalls.OS_CALL - 1) * rh + rh / 2 - 1.5;
    // the board: OsService, grouped by where handle sends it
    const bx = pad + lw + 64, bw = W2 - lw - 64, svh = Math.min(26, (k.h - top - 90) / svc.length), tw = Math.min(170, bw * 0.5);
    k.text(bx, pad + 12, 'MyOS の handle（r5 の service）', 'rq-h', { parent: g, size: 13, max: bw });
    const ys = {};
    svc.forEach(([n, v], i) => {
      const y = top + i * svh, on = s === 1 && n === 'REQUEST';
      ys[n] = y + svh / 2;
      k.rect(bx, y, tw, svh - 3, `rq-row${on ? ' on' : ''}${s === 0 ? ' dim' : ''}`, 3, g);
      k.text(bx + 8, y + svh / 2 + 3, String(v), 'rq-off', { parent: g, size: 11 });
      k.text(bx + 32, y + svh / 2 + 3, n, `rq-mono${on ? ' rq-call' : ''}`, { parent: g, size: 11, max: tw - 38 });
    });
    groups.forEach(([l, fn, f], j) => {
      const ns = svc.filter(([n]) => f(n)).map(([n]) => n), y0 = ys[ns[0]] - svh / 2 + 2, y1 = ys[ns[ns.length - 1]] + svh / 2 - 5, x = bx + tw + 8;
      const on = s === 1 && j === 0;
      k.path(`M${x},${y0} h6 V${y1} h-6`, on ? 'rq-arrow' : 'rq-line', g);
      k.text(x + 14, (y0 + y1) / 2 - 3, l, `rq-b${on ? ' rq-call' : ''}`, { parent: g, size: 12 });
      k.text(x + 14, (y0 + y1) / 2 + 13, fn, 'rq-small rq-mono', { parent: g, size: 11, max: bw - tw - 26 });
    });
    k.text(bx + tw + 22, ys.NONE + 4, '0 と 24 から先：UnknownService', 'rq-small', { parent: g, size: 11, max: bw - tw - 26 });
    // OS_CALL's one way in: g_os_handler, to the board
    const hx = pad + lw + 6, p = s === 0 ? a : 1, ex = bx - 6, ey = pad + 8;
    const mx = k.lerp(hx, ex, p), my = k.lerp(osY, ey, p);
    k.path(`M${hx},${osY} C${hx + 30},${osY} ${hx + 20},${ey} ${mx},${my}`, 'rq-arrow', g);
    if (p >= 1) k.path(`M${ex},${ey} l-9,-5 v10 Z`, 'rq-arrow head', g);
    k.text(hx + 4, osY + 18, 'g_os_handler', 'rq-small rq-mono', { parent: g, size: 11 });
    const capY = top + sys.length * rh + 28;
    if (s === 0) {
      cap(k, g, pad, capY, `r1 = ${FA.syscalls.OS_CALL}：OS_CALL。pid ${C.pid} はカーネルが調べる`, 'rq-call', { size: 13, opacity: a, max: lw + 40 });
      cap(k, g, pad, capY + 20, `枠から r1・r5・r6・r7 を読む：${nf(V.readArgsN)} 命令`, 'rq-small', { size: 11.5, opacity: a, max: lw + 40 });
    }
    if (s === 1) {
      const y = ys.REQUEST;
      cap(k, g, pad, capY, '起動のとき set_os_handler(handle)', 'rq-call', { size: 13, opacity: a, max: lw + 40 });
      cap(k, g, pad, capY + 20, `syscall から ${nf(V.toGateway)} 命令目に request_gateway.request`, 'rq-small', { size: 11.5, opacity: a, max: lw + 40 });
      k.circle(bx + 18, y - 1, 11, 'ring', g, { opacity: a });
    }
  },

  // §4: across the wall: the form's 60 bytes into words[15], then named; the title's bytes into the gateway's box
  copy(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad, gap = T ? 14 : 40, cw = (W2 - gap) / 2, lx = pad, rx = pad + cw + gap;
    const form = C.form, env = C.envelope;
    const top = pad + (T ? 34 : 40);
    k.rect(lx, pad, cw, k.h - 2 * pad, 'rq-app', 8, g, { opacity: 0.45 });
    k.rect(rx, pad, cw, k.h - 2 * pad, 'rq-kern', 8, g, { opacity: 0.45 });
    k.text(lx + 8, pad + 17, T ? 'Editor の番地' : `Editor の番地（PDBR ${X.pdbr}）`, 'rq-h', { parent: g, size: 12.5, max: cw - 16 });
    k.text(rx + 8, pad + 17, T ? 'カーネルの側' : 'カーネルの側（Editor のスレッドの syscall）', 'rq-h', { parent: g, size: 12.5, max: cw - 16 });
    k.line(pad + cw + gap / 2, pad + 4, pad + cw + gap / 2, k.h - pad - 4, 'rq-wall', g);
    const p = s === 1 ? (REDUCED ? 1 : k.span(u, 0.35, 0.95)) : s > 1 ? 1 : 0;
    const named = s >= 2, flip = s === 2 ? (REDUCED ? 1 : k.span(u, 0.4, 0.8)) : s > 2 ? 1 : 0;
    const p3 = s === 3 ? (REDUCED ? 1 : k.span(u, 0.25, 0.85)) : 0;
    if (s < 3 || !T) {
      // the form on the Editor's side, and words[15] → Request on the kernel's
      const rows = NREQ, ry = top, avail = (s === 3 ? 0.62 : 1) * (k.h - ry - pad - (T ? 26 : 70)), rh = Math.min(T ? 17 : 26, avail / rows);
      k.text(lx + 8, ry - 6, '書類（スタックの上、番地は記録に無い）', 'rq-small', { parent: g, size: 11, max: cw - 16 });
      k.text(rx + 8, ry - 6, named ? 'Request（名前のある欄）' : 'words[15]', 'rq-small', { parent: g, size: 11, max: cw - 16 });
      for (let i = 0; i < rows; i++) {
        const y = ry + i * rh, have = i < Math.floor(p * rows + 1e-6);
        k.rect(lx + 6, y, cw - 12, rh - 2, 'rq-row', 2, g);
        k.text(lx + 12, y + rh / 2 + 4, NAME(i), 'rq-mono', { parent: g, size: 11, max: (cw - 24) * 0.48 });
        k.text(lx + cw - 12, y + rh / 2 + 4, fmtWord(i, form[i]), 'rq-hex', { parent: g, size: 11, anchor: 'end', max: (cw - 24) * 0.5 });
        let v = have ? form[i] : null, cls = 'rq-row';
        if (NAME(i) === 'OWNER' && flip > 0.5) { v = C.pid; cls = 'rq-row on'; }
        if (s === 3 && (NAME(i) === 'S0' || NAME(i) === 'S1') && p3 > 0.85) { v = env[i]; cls = 'rq-row on'; }
        k.rect(rx + 6, y, cw - 12, rh - 2, cls, 2, g, { opacity: have ? null : 0.5 });
        k.text(rx + 12, y + rh / 2 + 4, named ? NAME(i) : `[${i}]`, 'rq-mono', { parent: g, size: 11, max: (cw - 24) * 0.48 });
        if (v != null) k.text(rx + cw - 12, y + rh / 2 + 4, fmtWord(i, v), `rq-hex${cls.includes('on') ? ' on' : ''}`, { parent: g, size: 11, anchor: 'end', max: (cw - 24) * 0.5 });
      }
      const fy = ry + rows * rh + 16;
      if (s === 0 && T) cap(k, g, lx + 8, fy, `pending 0 → ${NREQ * 4} バイトを写す`, 'rq-call', { size: 12, max: W2 - 16 });
      if (s === 0 && !T) {
        cap(k, g, rx + 8, fy, 'pending：0 → 受け付ける', 'rq-ok', { size: 12, max: cw - 16 });
        cap(k, g, lx + 8, fy, `${NREQ * 4} バイトを写す`, 'rq-call', { size: 12, max: cw - 16 });
        arrow(k, g, lx + cw - 30, fy - 4, rx + 24, fy - 4, 'rq-arrow dim');
      }
      if (s === 1) {
        // the gate, then the bytes one by one
        const gate = REDUCED ? 1 : k.span(u, 0, 0.3), n = Math.round(p * NREQ * 4);
        cap(k, g, lx + 8, fy, `check：ページに U ✓（${nf(V.checkN)} 命令）`, 'rq-ok', { size: 12, opacity: gate, max: cw * 2 });
        cap(k, g, lx + 8, fy + 20, `${n} / ${NREQ * 4} バイト、1 バイトずつ（copy_in ${nf(V.copyInN)} 命令）`, 'rq-call', { size: 12.5, max: W2 - 16 });
        if (p > 0 && p < 1) {
          const i = Math.min(rows - 1, Math.floor(p * rows)), y = ry + i * rh + rh / 2;
          arrow(k, g, lx + cw - 8, y, rx + 8, y, 'rq-arrow kern');
        }
      }
      if (s === 2) cap(k, g, rx + 8, fy, `OWNER ← pid ${C.pid}（decode ${nf(V.decodeN)} 命令）`, 'rq-call', { size: 12, opacity: flip, max: cw - 16 });
      if (s < 3) return;
    }
    // §4 step 4: the title's bytes cross: through the Editor's page tables, into the gateway's S0 box
    const wk = ED.walk, by = T ? top : k.h - pad - 168, cells = 19, per = T ? 10 : cells, cwb = Math.min(T ? 16 : 15.5, (cw - 16) / per), chh = T ? 20 : 24;
    const n = Math.round(p3 * (TITLE1.length + 1)), all = titleChars(TITLE1, cells);
    const rowsOf = (x, cls, show) => { for (let r = 0; r * per < cells; r++) byteRow(k, g, x, by + 20 + r * (chh + 4), cwb, chh, all.slice(r * per, (r + 1) * per).map((c, i) => (show(r * per + i) ? c : '')), { cls: (i) => cls(r * per + i) }); };
    k.text(lx + 8, by + 12, T ? `e.title ${X.titleAt}` : `e.title（${X.titleAt}）`, 'rq-small rq-mono', { parent: g, size: 11, max: cw - 16 });
    rowsOf(lx + 8, (i) => (i < TITLE1.length ? 'rq-cell new' : 'rq-cell'), () => true);
    k.text(rx + 8, by + 12, T ? `S0 の箱 ${X.s0Box}` : `窓口 ${GW.slot} 番の S0 の箱（${X.s0Box}、${FA.S0_CAP} バイト）`, 'rq-small rq-mono', { parent: g, size: 11, max: cw - 16 });
    rowsOf(rx + 8, (i) => (i < n ? 'rq-cell kern' : 'rq-cell'), (i) => i < n);
    const brows = Math.ceil(cells / per), bh = brows * (chh + 4) - 4;
    if (p3 > 0 && p3 < 1 && !T) arrow(k, g, lx + 8 + Math.min(n, TITLE1.length) * cwb, by + 20 + chh + 6, rx + 8 + Math.min(n, TITLE1.length) * cwb, by + 20 + chh + 6, 'rq-arrow kern');
    // the walk that check and copy make in software
    const wy = by + 20 + bh + (T ? 16 : 26), steps = [[`PDBR`, X.pdbr], [`PDE [${wk.pdi}]`, H8(wk.pde)], [`PTE [${wk.pti}]`, H8(wk.pte)], ['物理', H8(wk.pa)]];
    const sw = (W2 - 3 * 8) / 4, wa = REDUCED ? 1 : k.span(u, 0, 0.3);
    if (!T || true) steps.forEach(([l, v], j) => {
      const x = pad + j * (sw + 8), on = wa > (j + 1) / 5;
      k.rect(x, wy, sw, T ? 36 : 44, `rq-reg${on ? ' hot' : ''}`, 5, g);
      k.text(x + 8, wy + (T ? 14 : 16), l, 'rq-lbl', { parent: g, size: 11, max: sw - 12 });
      k.text(x + 8, wy + (T ? 30 : 36), v, `rq-hex${on ? ' on' : ''}`, { parent: g, size: T ? 11 : 12.5, max: sw - 12 });
      if (j) k.line(x - 8, wy + 22, x, wy + 22, 'rq-line', g);
    });
    const cy = wy + (T ? 36 : 44) + (T ? 16 : 22);
    if (!T) cap(k, g, pad, cy, `PDE と PTE の U が 1（Editor のページ）。物理番地を恒等写像で読み、${TITLE1.length} バイトと終わりの 0 を写す（${nf(V.s0CopyN)} 命令）`, 'rq-call', { size: 12.5, max: W2 });
    else cap(k, g, pad, Math.min(k.h - 8, cy), `U ✓ → ${TITLE1.length} バイトと 0 を写す（${nf(V.s0CopyN)} 命令）`, 'rq-call', { size: 12, max: W2 });
    if (!T) cap(k, g, pad, cy + 20, `S0 と S1 は箱の番地に。RESULT_OUT は 0（SET_TEXT は値を返さない）`, 'rq-small', { size: 11.5, max: W2, opacity: REDUCED ? 1 : k.span(u, 0.8, 1) });
  },

  // §5: the 24-word envelope, the request ring of 32 slots, the Editor's reply ring; who gets SERVICE; a full ring
  ring(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad, env = C.envelope, N = FA.SLOTS;
    // the envelope: 24 words, the form's 15, the reply channel, 8 zeros
    const ew = T ? Math.min(150, W2 * 0.4) : Math.min(230, W2 * 0.36), eh = T ? (k.h - 2 * pad - 20) / 12 : Math.min(26, (k.h - 2 * pad - 40) / FA.MSG_WORDS);
    const build = s === 0 ? (REDUCED ? 1 : k.span(u, 0.05, 0.85)) : 1;
    const sent = s === 1 ? (REDUCED ? 1 : k.span(u, 0.2, 0.85)) : s > 1 ? 1 : 0;
    k.text(pad, pad + 12, `封筒（${FA.MSG_WORDS} 語）`, 'rq-h', { parent: g, size: 12.5 });
    const cols = T ? 2 : 1, per = FA.MSG_WORDS / cols, ecw = (ew - (cols - 1) * 6) / cols;
    for (let i = 0; i < FA.MSG_WORDS; i++) {
      const col = Math.floor(i / per), x = pad + col * (ecw + 6), y = pad + 22 + (i % per) * eh, have = build * FA.MSG_WORDS > i;
      const cls = i < NREQ ? 'rq-row' : i === NREQ ? 'rq-row on' : 'rq-row';
      k.rect(x, y, ecw, eh - 2, cls, 2, g, { opacity: have ? (sent > 0.5 ? 0.45 : 1) : 0.25 });
      if (!have) continue;
      k.text(x + 5, y + eh / 2 + 3.5, T ? String(i) : `${i} ${i <= NREQ ? NAME(i) : ''}`, 'rq-mono', { parent: g, size: 11, max: ecw * 0.6 });
      k.text(x + ecw - 5, y + eh / 2 + 3.5, fmtWord(i, env[i]), `rq-hex${i === NREQ ? ' on' : ''}`, { parent: g, size: 11, anchor: 'end', max: ecw * 0.55 });
    }
    // the request ring, channel 1
    const rx0 = pad + ew + (T ? 10 : 30), rw = W2 - ew - (T ? 10 : 30), r = T ? Math.min(rw / 2 - 14, (k.h - pad * 2) / 2 - 26) : Math.min(rw / 2 - 30, 150);
    const cx = rx0 + rw / 2, cy = pad + (T ? 18 : 40) + r + 14;
    const full = s === 4;
    const headAt = full ? (RING.slot + 1) % N : RING.slot, tailAt = full ? RING.slot : sent > 0.5 ? (RING.slot + 1) % N : RING.slot;
    k.text(rx0, pad + 12, T ? `要求の輪（${RING.id}）` : `要求の輪：チャネル ${RING.id}、${N} 枠（全アプリで 1 本）`, 'rq-h', { parent: g, size: 12.5, max: rw });
    const replyHere = T && s === 3;
    const at = replyHere ? null : ring(k, g, cx, cy, r, N, (i) => {
      if (full) return i === RING.slot ? 'free' : 'ours gone';
      if (i === RING.slot) return sent > 0.5 ? 'ours' : '';
      return '';
    }, { size: T ? 10 : 16 });
    const lab = (i, t, cls) => { const q = at(i), dx = Math.cos(q.a), dy = Math.sin(q.a); k.text(q.x + dx * (T ? 18 : 28), q.y + dy * (T ? 18 : 28) + 4, t, cls, { parent: g, anchor: 'middle', size: 11.5 }); };
    if (!replyHere) {
      lab(RING.slot, `${RING.slot}`, 'rq-b');
      if (!T) { lab(0, '0', 'rq-small'); lab(N / 2, String(N / 2), 'rq-small'); }
      k.text(cx, cy - 6, full ? 'もしも満杯なら' : `head ${headAt}`, full ? 'rq-no' : 'rq-ptr h', { parent: g, anchor: 'middle', size: 12.5 });
      k.text(cx, cy + 12, full ? `tail+1 = head → false` : `tail ${tailAt}`, full ? 'rq-no' : 'rq-ptr', { parent: g, anchor: 'middle', size: 12.5 });
    }
    if (s === 1 && sent > 0 && sent < 1) {
      const q = at(RING.slot), sx = pad + ew, sy = pad + 22 + (NREQ / (T ? 2 : 1)) * eh;
      arrow(k, g, sx + 4, sy, k.lerp(sx + 4, q.x, sent), k.lerp(sy, q.y, sent), 'rq-arrow');
    }
    const by = cy + r + (T ? 22 : 44);
    if (s === 1 && !T) {
      cap(k, g, rx0, by, `${RING.slot} 番に 24 語を写し、tail を ${(RING.slot + 1) % N} へ（${nf(V.sendN)} 命令）`, 'rq-call', { size: 13, max: rw });
      cap(k, g, rx0, by + 20, `入るのは ${N - 1} 通まで（1 枠は空けておく）`, 'rq-small', { size: 11.5, max: rw });
    }
    if (s === 0 && !T) cap(k, g, rx0, by, `15 語目：返事の輪 ${REPLY.id}（Editor の）`, 'rq-call', { size: 13, max: rw, opacity: build });
    if (s === 2) {
      // notify_armed(SERVICE): six seats looked at, the compositor's matched
      const SEAT = { 'kernel: compositor.run': 'コンポジタ', 'kernel: shell.run': 'shell', 'kernel: automation_ui.run': '自動操作', editor: 'Editor', terminal: 'Terminal', sh: 'sh' };
      const seatName = (i) => { const x = (FL.seats || {})[String(i)]; return x ? SEAT[x.program] || x.program : ''; };
      const n = Object.keys(FL.seats || {}).length || 6, sw = Math.min(70, (rw - (n - 1) * 6) / n), sy = T ? k.h - pad - 46 : by - 6, a = REDUCED ? 1 : k.span(u, 0.1, 0.8);
      k.text(rx0, sy - 8, T ? `SERVICE ${FA.kernel_signal.SERVICE} を ${n} 席へ` : `notify_armed(SERVICE ${FA.kernel_signal.SERVICE})：${n} 席を見る`, 'rq-h', { parent: g, size: 12, max: rw });
      for (let i = 0; i < n; i++) {
        const x = rx0 + i * (sw + 6), lit = i === 0, seen = a * n > i;
        k.rect(x, sy, sw, 34, `rq-card${lit && seen ? ' on' : ''}`, 5, g, { opacity: seen ? 1 : 0.4 });
        k.text(x + sw / 2, sy + 14, T ? `${i}` : seatName(i), 'rq-small', { parent: g, anchor: 'middle', size: 11, max: sw - 4 });
        k.text(x + sw / 2, sy + 29, seen ? (lit ? '✓' : '—') : '', lit ? 'rq-ok' : 'rq-small', { parent: g, anchor: 'middle', size: 12 });
      }
      if (!T) {
        cap(k, g, rx0, sy + 54, '印を付けていたのは席 0 のコンポジタだけ', 'rq-call', { size: 12.5, max: rw, opacity: a });
        cap(k, g, rx0, sy + 74, '描く途中で Runnable なので、印は pending に残る', 'rq-small', { size: 11.5, max: rw, opacity: a });
        cap(k, g, rx0, sy + 94, `窓口は pending を立て、REQUEST は 1 を返す（${nf(V.reqN)} 命令）`, 'rq-small', { size: 11.5, max: rw, opacity: a });
      }
    }
    if (s === 3) {
      // the Editor's own reply ring: still empty, so REPLY says 0 and the Editor sleeps
      const r2 = T ? r : 64, c2x = T ? cx : rx0 + r2 + 10, c2y = T ? cy : by + r2 + 20;
      if (!T) k.text(rx0, by, `返事の輪：チャネル ${REPLY.id}（Editor の）`, 'rq-h', { parent: g, size: 12.5, max: rw });
      else { k.rect(rx0 - 2, pad, rw + 4, 18, 'rq-lane', 2, g); k.text(rx0, pad + 12, `返事の輪（${REPLY.id}、Editor の）`, 'rq-h', { parent: g, size: 12.5, max: rw }); }
      ring(k, g, c2x, c2y, r2, N, (i) => (i === REPLY.slot ? 'free' : ''), { size: T ? 10 : 8 });
      k.text(c2x, c2y - (T ? 6 : -4), '空', 'rq-no', { parent: g, anchor: 'middle', size: T ? 14 : 14 });
      if (T) k.text(c2x, c2y + 14, `head ${REPLY.slot} = tail ${REPLY.slot}`, 'rq-ptr h', { parent: g, anchor: 'middle', size: 11.5 });
      const a = REDUCED ? 1 : k.span(u, 0.2, 0.9);
      if (!T) {
        const tx = c2x + r2 + 24;
        cap(k, g, tx, c2y - 26, `head ${REPLY.slot} = tail ${REPLY.slot}`, 'rq-ptr h', { size: 12.5, max: rw - (tx - rx0) });
        cap(k, g, tx, c2y - 6, `REPLY：0（REPLY ${FA.transport_signal.REPLY} の印を付ける）`, 'rq-call', { size: 12.5, max: rw - (tx - rx0), opacity: a });
        cap(k, g, tx, c2y + 14, `WAIT → Blocked。CPU はコンポジタへ`, 'rq-call', { size: 12.5, max: rw - (tx - rx0), opacity: a });
      } else cap(k, g, rx0, k.h - pad + 4, 'REPLY 0 → WAIT で眠る', 'rq-call', { size: 12, max: rw, opacity: a });
    }
    if (s === 4 && !T) {
      cap(k, g, rx0, by, `send は false。窓口は REQUEST_SPACE の印を付けて 0 を返す`, 'rq-no', { size: 12.5, max: rw });
      cap(k, g, rx0, by + 20, `SDK は待って送り直す（この記録では起きていない）`, 'rq-small', { size: 11.5, max: rw });
    }
  },
  // §6: the compositor's loop, one pass around its stations; where it was when the Editor slept; serve taking the envelope
  loop(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad;
    const ST = [['印を付ける', 'arm WAKE_BITS'], ['入力', 'マウス・キー'], ['タイマー', 'dom_widgets.tick'], ['要求', 'serve'],
      ['イベント', 'drain_events'], ['描く', 'present_frame'], ['片付け', 'blob.collect'], ['眠る', 'await']];
    k.text(pad, pad + 14, T ? 'コンポジタ（席 0）の 1 周' : `コンポジタ（席 0、カーネルのスレッド）の 1 周`, 'rq-h', { parent: g, size: 13, max: W2 });
    // four stations along the top, left to right, four along the bottom, right to left: the pass goes round clockwise
    const sw = T ? Math.min(84, (W2 - 3 * 8) / 4) : Math.min(140, (W2 - 3 * 24) / 4), sh = T ? 36 : 50;
    const top = pad + (T ? 30 : 44), loopH = T ? 100 : 230;
    const xs = [0, 1, 2, 3].map((j) => pad + sw / 2 + (j * (W2 - sw)) / 3), yT = top + sh / 2, yB = top + loopH - sh / 2;
    const P = ST.map((_, i) => (i < 4 ? { x: xs[i], y: yT } : { x: xs[7 - i], y: yB }));
    // the track through the stations' centres
    k.path(`M${P[0].x},${yT} H${P[3].x} V${yB} H${P[7].x} Z`, 'rq-track', g);
    const at = (t) => { const i = Math.floor(((t % 8) + 8) % 8), f = (((t % 8) + 8) % 8) - i, a = P[i], b = P[(i + 1) % 8]; return { x: k.lerp(a.x, b.x, f), y: k.lerp(a.y, b.y, f) }; };
    // the marker: step 0 goes round once from 印を付ける; step 1 from 描く (where the timer had stopped it) round to 要求
    let t;
    if (s === 0) t = REDUCED ? 3 : k.lerp(0, 8, k.span(u, 0.05, 0.95));
    else if (s === 1) t = REDUCED ? 11 : k.lerp(5, 11, k.span(u, 0.1, 0.9));
    else t = 3;
    const here = Math.round(((t % 8) + 8) % 8) % 8;
    // the arrows that say which way it goes
    [[0, 1], [3, 4], [4, 5], [7, 0]].forEach(([i, j]) => { const a = P[i], b = P[j], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, L = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L; k.path(`M${m.x + ux * 7},${m.y + uy * 7} L${m.x - ux * 5 - uy * 6},${m.y - uy * 5 + ux * 6} L${m.x - ux * 5 + uy * 6},${m.y - uy * 5 - ux * 6} Z`, 'rq-arrow dim head', g); });
    ST.forEach(([l, sub], i) => {
      const p = P[i], on = s === 2 ? i === 3 : i === here;
      k.rect(p.x - sw / 2, p.y - sh / 2, sw, sh, `rq-station${on ? ' on' : ''}`, 8, g);
      k.text(p.x, p.y + (T ? 5 : -2), l, `rq-b${i === 3 ? ' rq-call' : ''}`, { parent: g, anchor: 'middle', size: T ? 11.5 : 13, max: sw - 8 });
      if (!T) k.text(p.x, p.y + 15, sub, 'rq-small rq-mono', { parent: g, anchor: 'middle', size: 11, max: sw - 8 });
    });
    const m = at(t);
    if (!P.some((p) => Math.abs(m.x - p.x) < sw / 2 + 2 && Math.abs(m.y - p.y) < sh / 2 + 2)) k.circle(m.x, m.y, T ? 6 : 8, 'rq-dot', g);
    const by = top + loopH + (T ? 22 : 40);
    if (s === 0) {
      const a = REDUCED ? 1 : k.span(u, 0.3, 0.9);
      cap(k, g, pad, by, T ? `眠る：WAKE_BITS ${FA.wake_mask} の印を待つ` : `眠る：await_notification(WAKE_BITS ${FA.wake_mask})。INPUT ${FA.kernel_signal.INPUT}・PROCESS_ENDED ${FA.kernel_signal.PROCESS_ENDED}・SERVICE ${FA.kernel_signal.SERVICE} のどれかで起きる`, 'rq-call', { size: T ? 12 : 12.5, max: W2, opacity: a });
      cap(k, g, pad, by + 22, T ? '要求：serve（起動で登録）' : '要求：g_request_pump。起動のときに request_channel.serve が登録される', 'rq-small', { size: 11.5, max: W2, opacity: a });
      if (!T) cap(k, g, pad, by + 44, '印は 1 周の始めに付ける。周っているあいだに届いた知らせは残り、眠る所ですぐ戻る', 'rq-small', { size: 11.5, max: W2, opacity: a });
      return;
    }
    // the compositor's time from when it got the CPU to serve's end: drawing frame 0, the wait that returned at once, serve
    const lo = s === 1 ? SERVER_FROM : S.serve.a, hi = s === 1 ? S.serve.a + 1500 : S.serve.b;
    const A = { x: pad, y: by + 14, w: W2, h: T ? 24 : 34 };
    const Xs = (i) => A.x + ((clamp(i, lo, hi) - lo) / (hi - lo)) * A.w;
    k.text(pad, by, s === 1 ? (T ? `CPU を受け取って（${nf(V.sleepAt)}）から` : `コンポジタが CPU を受け取ってから（${nf(V.sleepAt)} 命令目から）`) : (T ? `serve（${nf(S.serve.n)} 命令）` : `serve の中（${nf(S.serve.n)} 命令）`), 'rq-h', { parent: g, size: 12.5, max: W2 });
    k.rect(A.x, A.y, A.w, A.h, 'rq-lane', 3, g);
    const play = REDUCED ? 1 : k.span(u, 0.05, 0.95), now = k.lerp(lo, hi, play);
    const parts = s === 1
      ? [[SERVER_FROM, FRAME0, '描きかけのフレーム 0', 'os'], [S.await1.a, S.await1.b, '', 'kern'], [S.tick.a, S.tick.b, '', 'other'], [S.serve.a, hi, '', 'os']]
      : [[S.recv.a, S.recv.b, 'recv', 'ring'], [S.space.a, S.space.b, '', 'kern'], [S.decode.a, S.clear.b, '', 'other'], [S.handle.a, S.handle.b, 'handle（7 節）', 'os'], [S.send.a, S.send.b, '返事', 'ring'], [S.notify.a, S.notify.b, 'notify', 'kern']];
    parts.forEach(([a, b, l, c]) => {
      if (a > now) return;
      const x0 = Xs(a), x1 = Xs(Math.min(b, now));
      k.rect(x0, A.y + 2, Math.max(1.5, x1 - x0), A.h - 4, `${KIND_CLS[c] || 'rq-f-ring'}`, 2, g);
      if (l && x1 - x0 > k.width(l, 11) + 8) k.text((x0 + x1) / 2, A.y + A.h / 2 + 4, l, 'rq-onfill', { parent: g, anchor: 'middle', size: 11 });
    });
    const ly = A.y + A.h + (T ? 18 : 24);
    if (s === 1) {
      const fx = Xs(FRAME0), sx = Xs(S.serve.a);
      k.line(fx, A.y - 6, fx, A.y + A.h + 6, 'rq-mark blue', g);
      k.line(sx, A.y - 6, sx, A.y + A.h + 6, 'rq-mark', g);
      if (!T) {
        k.text(fx - 4, ly, `フレーム 0：${nf(V.frame0At)}`, 'rq-call', { parent: g, anchor: 'end', size: 12 });
        k.text(sx + 2, ly + 18, `serve：${nf(AT + S.serve.a)}`, 'rq-b', { parent: g, anchor: 'end', size: 12 });
      }
      const rows = [
        ...(T ? [] : [[`${nf(V.tick0At)}`, 'タイマーで止められた（描く途中）']]),
        [`${nf(V.sleepAt)}`, 'Editor が眠り、CPU を受け取る'],
        [`${nf(V.frame0At)}`, 'フレーム 0 を出す（x だけ）'],
        [`${nf(AT + S.await1.a)}`, `await：SERVICE が届いていて、すぐ戻る（${nf(S.await1.n)} 命令）`],
        [`${nf(AT + S.serve.a)}`, `serve に入る：受け取ってから ${nf(V.toServe)} 命令`],
      ];
      const ry = ly + (T ? 6 : 34), rh = T ? 17 : 24, vis = REDUCED ? rows.length : Math.ceil(play * rows.length + 0.01);
      rows.forEach(([n, l], j) => {
        if (j >= vis || ry + j * rh > k.h - 6) return;
        k.text(pad + (T ? 64 : 84), ry + j * rh, n, 'rq-hex', { parent: g, anchor: 'end', size: T ? 11 : 12 });
        k.text(pad + (T ? 72 : 96), ry + j * rh, l, j === 4 ? 'rq-call' : 'rq-small', { parent: g, size: T ? 11 : 12, max: W2 - (T ? 72 : 96) });
      });
      if (!T && ry + rows.length * rh + 14 < k.h - 6) cap(k, g, pad, ry + rows.length * rh + 14, `要求は輪の中で ${nf(V.inRing)} 命令待った（send の終わりから recv の終わりまで）`, 'rq-call', { size: 12.5, max: W2, opacity: play > 0.95 ? 1 : 0.15 });
      return;
    }
    // step 3: inside serve, what each part did
    const rows = [
      [S.recv.n, `ipc.recv：head ${RING.slot} の封筒を w[24] へ写し、head を進める`],
      [S.space.n, 'notify_armed(REQUEST_SPACE)：1 枠空いた（待つ者はいない）'],
      [S.decode.n, 'decode：w[24] を書類の形に戻す'],
      [S.clear.n, 'r[24] を 0 で埋め、r[0] = INVALID_DOMAIN'],
      [S.handle.n, 'DOMAIN = UI → ui_protocol.handle'],
    ];
    const ry = ly + (T ? 4 : 14), rh = T ? 17 : 26, vis = REDUCED ? rows.length : Math.ceil(play * rows.length + 0.01);
    rows.forEach(([n, l], j) => {
      if (j >= vis || ry + j * rh > k.h - 6) return;
      k.text(pad + (T ? 44 : 60), ry + j * rh, nf(n), 'rq-hex', { parent: g, anchor: 'end', size: T ? 11 : 12 });
      k.text(pad + (T ? 52 : 70), ry + j * rh, l, j === 4 ? 'rq-call' : 'rq-small', { parent: g, size: T ? 11 : 12, max: W2 - (T ? 52 : 70) });
    });
  },

  // §7: the DOM as a table of node rows: the window's row found, its owner checked, its text replaced, the damage added
  dom(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad;
    const a = REDUCED ? 1 : k.span(u, 0.05, 0.9);
    const ROLE = { window: '窓', none: '箱', menubutton: 'メニュー', textarea: 'テキスト欄', text: '文字' };
    // the rows of the window's subtree, as the DOM snapshot lists them (its text only for the window: that is what changes)
    const rowsN = T ? [C.nodes.find((n) => n.id === WIN)] : C.nodes;
    k.text(pad, pad + 14, T ? `DOM の行：窓 ${WIN}` : `DOM のノードの行（窓 ${WIN} とその子）`, 'rq-h', { parent: g, size: 13, max: W2 });
    const top = pad + 26, rh = T ? 30 : 34, cells = 19, cw = Math.min(T ? 15.5 : 22, (W2 - (T ? 12 : 230)) / cells);
    const swap = s === 1 ? (REDUCED ? 1 : k.span(u, 0.25, 0.6)) : s > 1 ? 1 : 0;
    const str = swap >= 0.5 ? TITLE1 : TITLE0;
    let y = top;
    if (!T) {
      [['id', 8], ['種類', 46], ['持ち主', 132], ['文字（窓）・testId（ほか）', 220]].forEach(([l, x]) => k.text(pad + x, y + 10, l, 'rq-lbl', { parent: g, size: 11 }));
      y += 16;
    }
    rowsN.forEach((n) => {
      const win = n.id === WIN, on = win && (s === 0 ? a > 0.15 : true);
      k.rect(pad, y, W2, rh - 4, `rq-row${on ? ' on' : ''}`, 3, g, { opacity: win ? null : 0.75 });
      if (T) {
        k.text(pad + 8, y + rh / 2 + 2, `窓 ${WIN}  pid ${C.pid}`, 'rq-mono', { parent: g, size: 11.5 });
        y += rh;
        byteRow(k, g, pad + 6, y, cw, rh - 8, titleChars(str, cells), { cls: (i) => (i < str.length && swap >= 0.5 ? 'rq-cell kern' : 'rq-cell'), opacity: () => (s === 1 && swap > 0.25 && swap < 0.5 ? 0.3 : 1) });
        y += rh;
        return;
      }
      k.text(pad + 8, y + rh / 2 + 2, String(n.id), 'rq-b', { parent: g, size: 12 });
      k.text(pad + 46, y + rh / 2 + 2, ROLE[n.role] || n.role, 'rq-small', { parent: g, size: 11.5, max: 82 });
      if (win) {
        k.text(pad + 132, y + rh / 2 + 2, `pid ${C.pid}`, `rq-hex${s === 0 && a > 0.5 ? ' on' : ''}`, { parent: g, size: 12 });
        byteRow(k, g, pad + 220, y + 4, cw, rh - 12, titleChars(str, cells), { cls: (i) => (i < str.length && swap >= 0.5 ? 'rq-cell kern' : 'rq-cell'), opacity: () => (s === 1 && swap > 0.25 && swap < 0.5 ? 0.3 : 1) });
      } else k.text(pad + 220, y + rh / 2 + 2, n.test_id || '', 'rq-small rq-mono', { parent: g, size: 11, max: W2 - 230 });
      y += rh;
    });
    y += T ? 6 : 12;
    if (s === 0) {
      // find_row, then the owner check: the request's owner, the row's owner
      if (!T) cap(k, g, pad, y + 4, `find_row：窓 ${WIN} の行を探す（${nf(sc('dom.find_row').n)} 命令）`, 'rq-small', { size: 11.5, max: W2, opacity: a });
      y += T ? 0 : 18;
      const cw2 = (W2 - 40) / 2, bh = T ? 40 : 52;
      [[`頼んだのは（m.owner）`, `pid ${C.pid}`], [`窓 ${WIN} の持ち主`, `pid ${C.pid}`]].forEach(([l, v], j) => {
        const x = pad + j * (cw2 + 40);
        k.rect(x, y, cw2, bh, 'rq-reg hot', 6, g);
        k.text(x + 10, y + 16, l, 'rq-lbl', { parent: g, size: 11.5, max: cw2 - 20 });
        k.text(x + 10, y + (T ? 33 : 42), v, 'rq-hex on', { parent: g, size: T ? 12.5 : 15 });
      });
      k.text(pad + cw2 + 20, y + bh / 2 + 7, a > 0.5 ? '=' : '?', 'rq-ok', { parent: g, anchor: 'middle', size: 20 });
      y += bh + 22;
      cap(k, g, pad, y, `dom.owns：同じ → SET_TEXT を続ける（${nf(V.ownsN)} 命令）`, 'rq-ok', { size: T ? 12 : 13, opacity: a, max: W2 });
      if (!T) cap(k, g, pad, y + 22, '違えば何もせず OK を返す。アプリには、ほかのアプリのノードは無いのと同じ', 'rq-small', { size: 11.5, max: W2, opacity: a });
      return;
    }
    if (s === 1) {
      // what set_text does, in order, with what each took
      const steps = [
        ['str.from_c：箱の文字を 0 まで数える', S.fromC.n],
        [`damage：窓の広さ（${X.winBox} と影）`, S.dmg1.n],
        [`replaced_text：古い文字を捨て、${TITLE1.length} バイトを写す`, S.replaced.n],
        ['damage：タスクバー（題を映す）', S.taskbar.n],
        ['damage：もう一度、窓の広さ', S.dmg2.n],
        ['touch：DOM の版を進める', S.touch.n],
      ];
      const lh = T ? Math.min(22, (k.h - y - pad) / steps.length) : 30, shown = REDUCED ? steps.length : Math.ceil(a * steps.length);
      steps.forEach(([l, n], j) => {
        if (j >= shown || y + j * lh + lh > k.h - 2) return;
        const yy = y + j * lh;
        k.rect(pad, yy, W2, lh - 4, `rq-row${j === shown - 1 && a < 1 ? ' on' : ''}`, 3, g);
        k.text(pad + 8, yy + lh / 2 + 2, l, 'rq-mono', { parent: g, size: 11, max: W2 - (T ? 76 : 100) });
        k.text(pad + W2 - 8, yy + lh / 2 + 2, `${nf(n)}`, 'rq-hex', { parent: g, size: 11.5, anchor: 'end' });
      });
      if (!T) cap(k, g, pad, y + steps.length * lh + 18, `set_text 全体で ${nf(V.setTextN)} 命令。終わったのは ${nf(V.domAt)} 命令目`, 'rq-call', { size: 13, max: W2, opacity: a > 0.95 ? 1 : 0.2 });
      return;
    }
    // step 3: the DOM changed, the screen did not: the pass that served holds the paint
    k.text(pad, y + 10, `画面（${nf(V.domAt)} 命令目の時点）`, 'rq-lbl', { parent: g, size: 11.5 });
    const ph = picture(k, g, 'title-before.png', pad, y + 16, Math.min(W2, 560));
    y += 16 + ph + 24;
    cap(k, g, pad, y, 'served = true → g_paint_deferred = 1 → 描かない', 'rq-call', { size: T ? 12 : 13, max: W2 });
    if (!T) cap(k, g, pad, y + 22, '要求に答えた 1 周は描かずに次へ回す。8 周を超えたら描く', 'rq-small', { size: 11.5, max: W2 });
  },

  // §8: the reply: the two threads' lanes, the notify, the wait for the tick, the copy back; then the frame
  reply(k, g, s, u) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad;
    const lab = T ? 64 : 82;
    const lo = REQ.at - 4000, hi = s === 3 ? FRAME1 + 30000 : WT.b + 6000;
    const ins = [S.wake.a + 1500, SERVER_TO + 400, WT.b + 600, FRAME1 + 3000][s];
    const play = REDUCED ? 1 : k.span(u, 0.05, 0.95);
    const from = [S.send.a - 6000, S.wake.a, SERVER_TO - 200, WT.b][s];
    const now = k.lerp(from, ins, play);
    k.text(pad, pad + 14, T ? '誰が CPU を持っていたか' : `誰が CPU を持っていたか（${nf(AT + lo)}〜${nf(AT + hi)} 命令目）`, 'rq-h', { parent: g, size: 13, max: W2 });
    const A = { x: pad + lab, y: pad + 30, w: W2 - lab, lh: T ? 24 : 46, gap: 12 };
    const L = lanes(k, g, A, lo, hi, now);
    const tickY = A.y + 2 * A.lh + A.gap;
    const ev = s === 3 ? [[REQ.at, 'REQUEST', 0], [WT.b, '返事', 0], [FRAME1, 'フレーム 1', 1]]
      : [[REQ.at, 'REQUEST', 0], [SERVER_FROM, '眠る', 0], [S.serve.a, 'serve', 1], [S.wake.a, 'notify', 1], [SERVER_TO, '切替', 0], [WT.b, '終わり', 0]];
    ev.forEach(([i, l, lane], j) => {
      if (i > now + 1) return;
      const x = L.Xs(i);
      k.line(x, L.ys[lane] - 3, x, L.ys[lane] + A.lh + 3, i === S.wake.a ? 'rq-mark teal' : 'rq-mark', g);
      const mine = T ? (s === 3 ? j >= ev.length - 2 : l === ['notify', '切替', '終わり'][s]) : true;
      if (mine) k.text(clamp(x, A.x + 20, A.x + A.w - 20), tickY + 14 + (T ? 0 : (j % 2) * 14), l, 'rq-small', { parent: g, anchor: 'middle', size: 11, max: 80 });
    });
    if (now >= S.wake.a && s < 3) {
      const x = L.Xs(S.wake.a);
      arrow(k, g, x, L.ys[1], x, L.ys[0] + A.lh + 1, 'rq-arrow');
    }
    const by = tickY + (T ? 36 : 48);
    // the reply ring (channel 2): the envelope goes in, then out
    const r2 = T ? 34 : 86, c2x = pad + r2 + 8, c2y = by + r2 + 10;
    const tx = s === 3 ? pad : c2x + r2 + (T ? 16 : 30), tw = pad + W2 - tx;
    if (s !== 3) {
      const inRing = s === 0 ? play > 0.25 : s === 1 ? true : play < 0.3;
      ring(k, g, c2x, c2y, r2, FA.SLOTS, (i) => (i === REPLY.slot ? (inRing ? 'ours' : 'ours gone') : ''), { size: T ? 5 : 9 });
      k.text(c2x, c2y - (T ? -4 : 4), `輪 ${REPLY.id}`, 'rq-b', { parent: g, anchor: 'middle', size: T ? 11 : 13 });
      if (!T) k.text(c2x, c2y + 14, `${REPLY.slot} 番`, 'rq-small', { parent: g, anchor: 'middle', size: 11.5 });
    }
    const st = (l, cls, x, y) => { const w = Math.max(72, k.width(l, 12) + 22); k.rect(x, y, w, 24, `rq-state ${cls}`, 12, g); k.text(x + w / 2, y + 16, l, 'rq-statet', { parent: g, anchor: 'middle', size: 12 }); return w; };
    const rows = (list, y0, rh) => list.forEach(([n, l, hot], j) => {
      const y = y0 + j * rh;
      if (y > k.h - 6) return;
      k.text(tx + (T ? 44 : 58), y, n == null ? '' : nf(n), 'rq-hex', { parent: g, anchor: 'end', size: T ? 11 : 12 });
      k.text(tx + (T ? 52 : 68), y, l, hot ? 'rq-call' : 'rq-small', { parent: g, size: T ? 11 : 12, max: tw - (T ? 52 : 68) });
    });
    if (s === 0) {
      cap(k, g, tx, by + 8, T ? `返事を輪 ${REPLY.id} の ${REPLY.slot} 番へ` : `serve が返事の封筒を輪 ${REPLY.id} の ${REPLY.slot} 番へ（${nf(V.replySendN)} 命令）`, 'rq-call', { size: T ? 12 : 13, max: tw });
      if (!T) {
        byteRow(k, g, tx, by + 22, Math.min(15, tw / 25), 20, REPLY.words.map(String), { cls: (i) => (i === 0 ? 'rq-cell on' : 'rq-cell zero') });
        k.text(tx, by + 58, `24 語。r[0] = ${REPLY.words[0]}（OK）、ほかは 0`, 'rq-small', { parent: g, size: 11.5, max: tw });
      }
      cap(k, g, tx, by + (T ? 28 : 84), T ? `notify_pid：${nf(V.runnableAt)} 命令目` : `notify_pid：REPLY ${FA.transport_signal.REPLY} を Editor へ（${nf(V.runnableAt)} 命令目）`, 'rq-small', { size: 11.5, max: tw });
      const sy = by + (T ? 38 : 98);
      const w = st('Blocked', 'wait', tx, sy);
      if (play > 0.5) { k.text(tx + w + 8, sy + 17, '→', 'rq-b', { parent: g, size: 13 }); st('Runnable', 'ok', tx + w + 28, sy); }
      if (!T) cap(k, g, tx, sy + 48, `Editor の枠：r1 = ${FA.syscall_status.Ok}（Ok）、r2 = ${FA.transport_signal.REPLY}（REPLY）`, 'rq-small', { size: 11.5, max: tw, opacity: play > 0.5 ? 1 : 0 });
      if (!T) {
        // notify_pid looks at every seat and notifies the ones the Editor's process owns: one, the Editor's thread
        const SEAT = { 'kernel: compositor.run': 'コンポジタ', 'kernel: shell.run': 'shell', 'kernel: automation_ui.run': '自動操作', editor: 'Editor', terminal: 'Terminal', sh: 'sh' };
        const seats = Object.keys(FL.seats || {}).map(Number).sort((x, y) => x - y), n = seats.length, gap = 6;
        const sw = Math.min(84, (W2 - (n - 1) * gap) / n), y0 = Math.max(sy + 92, c2y + r2 + 40);
        const looked = R.served.filter((c) => c[0] === 'thread.owner_pid_at' && c[2] >= S.notify.a && c[3] <= S.notify.b).length;
        k.text(pad, y0 - 10, `notify_pid(pid ${C.pid}, REPLY)：${looked} 席を順に見て、pid ${C.pid} の席だけに届ける（${nf(S.notify.n)} 命令）`, 'rq-h', { parent: g, size: 12.5, max: W2 });
        seats.forEach((t, j) => {
          const x = pad + j * (sw + gap), lit = t === C.thread, seen = play * n > j;
          k.rect(x, y0, sw, 46, `rq-card${lit && seen ? ' on' : ''}`, 6, g, { opacity: seen ? 1 : 0.4 });
          k.text(x + sw / 2, y0 + 17, `席 ${t}`, 'rq-small', { parent: g, anchor: 'middle', size: 11 });
          k.text(x + sw / 2, y0 + 36, SEAT[(FL.seats[String(t)] || {}).program] || '', lit ? 'rq-b rq-call' : 'rq-small', { parent: g, anchor: 'middle', size: 11.5, max: sw - 6 });
        });
        if (play > 0.6) k.text(pad + seats.indexOf(C.thread) * (sw + gap) + sw / 2, y0 + 66, `thread.notify：${nf(S.wake.n)} 命令`, 'rq-ok', { parent: g, anchor: 'middle', size: 12 });
      }
    }
    if (s === 1) {
      const x0 = L.Xs(S.wake.a), x1 = L.Xs(SERVER_TO);
      k.rect(x0 - 2, A.y - 6, Math.max(4, x1 - x0 + 4), 2 * A.lh + A.gap + 12, 'rq-zoom', 3, g);
      cap(k, g, tx, by + 8, `Runnable から CPU まで ${nf(V.waitGap)} 命令`, 'rq-call', { size: T ? 12 : 13.5, max: tw });
      rows([
        [V.runnableAt, 'Editor が Runnable に'],
        [AT + S.serve.b, 'serve が終わる'],
        [AT + S.collect.a, `blob.collect（${nf(S.collect.n)} 命令）`],
        [AT + S.wfi.a, 'wait_in_wfi：WFI で眠る'],
        [V.tickAt, 'タイマー → reschedule'],
        [V.switchAt, 'Editor が CPU を受け取る', true],
      ], by + (T ? 26 : 38), T ? 16 : 28);
    }
    if (s === 2) {
      cap(k, g, tx, by + 8, T ? `REPLY（${nf(V.reply1N)} 命令）` : `2 回目の REPLY：入口から iret まで ${nf(V.reply1N)} 命令`, 'rq-call', { size: T ? 12 : 13, max: tw });
      const wr = kc(REP1, 'user_memory.writable');
      rows([
        [wr ? wr.n : null, 'writable：答えを置く場所を確かめる'],
        [P.recv.n, `ipc.recv：輪 ${REPLY.id} から r[24] へ`],
        [P.disarm.n, 'REPLY の印を消す'],
        [P.notify.n, 'pending を下ろし、REQUEST_SPACE を知らせる'],
        [P.out.n, 'copy_out：答えの 4 バイトを Editor の r[0] へ', true],
      ], by + (T ? 26 : 38), T ? 16 : 28);
      if (!T) {
        const cy = by + 38 + 5 * 28 + 10;
        byteRow(k, g, tx, cy, 28, 26, ['0', '0', '0', '0'], { cls: () => 'rq-cell kern' });
        k.text(tx + 4 * 28 + 12, cy + 18, `r[0] = ${FA.status.OK}（OK）→ Window_title は ${nf(V.wtEnd)} 命令目に終わる`, 'rq-call', { parent: g, size: 12.5, max: tw - 4 * 28 - 12 });
      }
    }
    if (s === 3) {
      k.text(pad, by + 6, `画面：フレーム 1（${nf(V.frame1At)} 命令目）`, 'rq-lbl', { parent: g, size: 11.5 });
      const ph = picture(k, g, 'title-after.png', pad, by + 12, Math.min(W2, 560));
      cap(k, g, pad, by + 12 + ph + 24, `DOM が変わってから ${nf(V.domToFrame)} 命令あと`, 'rq-call', { size: T ? 12 : 13.5, max: W2 });
      if (by + 12 + ph + 46 < k.h - 6) cap(k, g, pad, by + 12 + ph + 46, `行と桁の表示（${X.position}）も同じ道で SET_TEXT され、一緒に描かれた`, 'rq-small', { size: 11.5, max: W2 });
      if (!T) {
        // what came between the reply and the frame, from the run's interrupts and who had the CPU
        const later = FL.irqs.find((x) => x.service === 'REQUEST' && x.at > AT + WT.b);
        const bandAt = (t, after) => FL.bands.find(([a, , th]) => th === t && a >= after);
        const c1 = later ? bandAt(R.server, later.at) : null, e2 = c1 ? bandAt(C.thread, c1[0]) : null, c2 = e2 ? bandAt(R.server, e2[0]) : null;
        const list = [
          [V.wtEnd, 'Window_title が終わる（返事は 0、OK）'],
          later && [later.at, 'Editor：2 通目の REQUEST（行と桁の表示）'],
          c1 && [c1[0], 'コンポジタへ。2 通目を運ぶ'],
          e2 && [e2[0], 'Editor：2 通目の返事を受け取り、眠る'],
          c2 && [c2[0], 'コンポジタの番。要求の無い 1 周なので描く'],
          [V.frame1At, 'フレーム 1 を出す', true],
        ].filter(Boolean);
        const ly = by + 12 + ph + 80;
        list.forEach(([n, l, hot], j) => {
          const yy = ly + j * 24;
          if (yy > k.h - 6) return;
          k.text(pad + 90, yy, nf(n), 'rq-hex', { parent: g, anchor: 'end', size: 12 });
          k.text(pad + 102, yy, l, hot ? 'rq-call' : 'rq-small', { parent: g, size: 12, max: W2 - 102 });
        });
      }
    }
  },

  // §9, §10: what the 171,881 instructions went to, in the order they ran; every copy the words, the text and the answer took
  cost(k, g, s, u, sec) {
    const pad = 16, T = tight(k), W2 = k.w - 2 * pad;
    const both = sec === 's10';
    const play = sec === 's9' && s === 0 && !REDUCED ? k.span(u, 0.05, 0.9) : 1;
    const showBar = both || s === 0, showCopies = both || s === 1;
    let y = pad + 14;
    if (showBar) {
      k.text(pad, y, T ? `Window_title の ${nf(wtN)} 命令` : `Window_title を呼んでから答えまでの ${nf(wtN)} 命令（時間の順）`, 'rq-h', { parent: g, size: 13, max: W2 });
      const bh = T ? 24 : both ? 30 : 46, A = { x: pad, y: y + 12, w: W2, h: bh }, Xs = (i) => A.x + ((i - WT.a) / wtN) * A.w;
      const now = k.lerp(WT.a, WT.b, play);
      SEGS.forEach(([l, a, b, c]) => {
        if (a > now) return;
        const x0 = Xs(a), x1 = Xs(Math.min(b, now));
        k.rect(x0, A.y, Math.max(1.5, x1 - x0), A.h, `${KIND_CLS[c]} rq-seg`, 0, g);
        if (!T && x1 - x0 > k.width(l, 11) + 10 && c !== 'kern') k.text((x0 + x1) / 2, A.y + A.h / 2 + 4, l, 'rq-onfill', { parent: g, anchor: 'middle', size: 11, max: x1 - x0 - 6 });
      });
      // set_text inside serve: the job itself
      if (now >= S.setText.a) k.rect(Xs(S.setText.a), A.y - 4, Math.max(2, Xs(S.setText.b) - Xs(S.setText.a)), A.h + 8, 'rq-mark blue', 1, g, { fill: 'none' });
      y = A.y + A.h + (T ? 12 : 18);
      // each part, a row with its own bar
      const lh = T ? 17 : both ? 20 : 34, lw = T ? W2 * 0.5 : W2 * 0.4, nw = T ? 96 : 120, big = Math.max(...SEGS.map((x) => x[2] - x[1]));
      SEGS.forEach(([l, a, b, c], j) => {
        const yy = y + j * lh, n = b - a, seen = a <= now;
        if (!seen && T) return;
        k.rect(pad, yy + (lh - 11) / 2 - 1, 11, 11, KIND_CLS[c], 2, g, { opacity: seen ? 1 : 0.3 });
        k.text(pad + 17, yy + lh / 2 + 3, l, j === 3 ? 'rq-call' : 'rq-small', { parent: g, size: 11.5, opacity: seen ? 1 : 0.3, max: lw - 20 });
        if (!T) k.rect(pad + lw, yy + 4, Math.max(2, ((W2 - lw - nw - 8) * n) / big * (seen ? 1 : 0)), lh - 8, KIND_CLS[c], 2, g);
        k.text(pad + W2, yy + lh / 2 + 3, `${nf(n)}（${pct(n, wtN)}）`, 'rq-hex', { parent: g, size: 11.5, anchor: 'end', opacity: seen ? 1 : 0.3 });
      });
      y += SEGS.length * lh + (T ? 6 : 10);
      const ok = play > 0.95 ? 1 : 0.15;
      k.text(pad, y + 10, `うち set_text（題を変える仕事）：${nf(V.setTextN)}（${V.setTextPct}）`, 'rq-call', { parent: g, size: T ? 11.5 : 12.5, max: W2, opacity: ok });
      if (!T) k.text(pad, y + 30, `Editor 自身のコード：${nf(V.edUserN)}（${V.edUserPct}）`, 'rq-small', { parent: g, size: 11.5, max: W2, opacity: ok });
      y += T ? 22 : 48;
      if (T && both) return;
      if (!showCopies) {
        if (!T) {
          k.rect(pad, y + 4, 11, 11, 'rq-f-kern', 2, g); k.text(pad + 17, y + 14, 'カーネル', 'rq-small', { parent: g, size: 11.5 });
          k.rect(pad + 100, y + 4, 11, 11, 'rq-f-app', 2, g); k.text(pad + 117, y + 14, 'Editor', 'rq-small', { parent: g, size: 11.5 });
          k.rect(pad + 190, y + 4, 11, 11, 'rq-f-os', 2, g); k.text(pad + 207, y + 14, 'serve', 'rq-small', { parent: g, size: 11.5 });
          k.rect(pad + 280, y + 4, 11, 11, 'rq-f-other', 2, g); k.text(pad + 297, y + 14, 'コンポジタのほかの仕事', 'rq-small', { parent: g, size: 11.5, max: W2 - 300 });
        }
        return;
      }
    }
    if (showCopies) {
      k.text(pad, y + 4, `写すだけで ${nf(copyAll)} 命令（${COPIES.length} 回）`, 'rq-h', { parent: g, size: 13, max: W2 });
      y += 14;
      const lh = Math.min(T ? 22 : both ? 22 : 36, (k.h - y - pad - 26) / COPIES.length), big = Math.max(...COPIES.map((c) => c[2])), lw = T ? W2 * 0.52 : W2 * 0.44;
      const grow = sec === 's9' && s === 1 && !REDUCED ? k.span(u, 0.05, 0.9) : 1;
      COPIES.forEach(([l, fn, n, user], j) => {
        const yy = y + j * lh;
        k.text(pad, yy + lh / 2 + 3, l, 'rq-small', { parent: g, size: 11, max: lw - 6 });
        const bw = ((W2 - lw - (T ? 46 : 60)) * n) / big * grow;
        k.rect(pad + lw, yy + 3, Math.max(2, bw), lh - 7, user ? 'rq-f-app' : 'rq-f-kern', 2, g);
        k.text(pad + lw + bw + 6, yy + lh / 2 + 3, nf(n), 'rq-hex', { parent: g, size: 11 });
      });
      const yy = y + COPIES.length * lh + 16;
      if (yy < k.h - 4) {
        k.rect(pad, yy - 10, 11, 11, 'rq-f-app', 2, g);
        k.text(pad + 17, yy, `Editor のページを確かめて写す copy_in・copy_out：${nf(userCopy)}`, 'rq-small', { parent: g, size: 11.5, max: W2 - 18 });
      }
    }
  },
};

// the exercises' outputs, as the commands printed them when record.py ran them
const fill = (id, text) => { const e = document.getElementById(id); if (e) e.textContent = text; else console.warn(`章: ${id} が無い`); };
fill('out-ring', (C.ring_lines || []).join('\n'));
if (C.ask) {
  const src = C.ask.source, at = src.indexOf('export i32 main()');
  fill('ask-src', at >= 0 ? src.slice(at).trim() : src.trim());
  C.ask.runs.forEach((r, j) => { fill(`ask-cmd${j + 1}`, r.command); fill(`out-ask${j + 1}`, r.lines.join('\n')); });
} else console.warn('章: ask の記録が無い');

// ---- the chapter: the course follows the step being read with these figures ----
course({
  V, X, FIGS, map: 'MyOS/受付', minText: 11,
  sources: [
    `数：Editor の題が「${TITLE0}」から「${TITLE1}」に変わった x の 1 回を、MyProfiler の記録の仕方で、エミュレータがすべての呼び出しと割り込みとスレッドの切り替えを書き出した記録（全体の地図の films.json、${(FL.date || '').slice(0, 10)}、${Object.entries(FL.sources || {}).map(([k, v]) => `${k} ${v}`).join('、')}）。命令の数はそこから数えた。`,
    `語：同じ場面をもう一度走らせ（${(C.replay.date || '').slice(0, 10)}）、同じ呼び出しで同じ要求を出したのを確かめてから、止めた機械の物理メモリを memory.read で読んだ（輪、窓口の枠、Editor の状態）。この実行では要求が ${nf(Math.abs(C.replay.shift))} 命令${C.replay.shift < 0 ? '早く' : '遅く'}出た。最初のタイマーの位置は記録を始めた時に左右される。この章が読む語（要求の輪、Editor の返事の輪と窓口の枠、Editor の状態）は、5 回走らせてどれも同じだった。`,
    '作り方：python3 docs/atlas/pages/whole/record_films.py が記録を取り、python3 docs/atlas/pages/learn-requests/record.py がコードと数と語をこの章の data/chapter.json に書く。make atlas がページにする。',
  ],
});
