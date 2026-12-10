// 第 7 章「システムコール」. The text and its code scroll on the left; the figure on the right stays and shows the step
// being read. Every figure is drawn from data/chapter.json: the Editor's title request and its WAIT_NOTIFICATION from
// the whole map's run (films.json: every call, with its instructions), the registers the syscalls saved and got back
// from a run of the same scene with MYEMU_IRQ_CHECK, memory read where the guest stood still, and sc.py's runs.
// include: _course/course.js

// ---- the run, in the numbers the text quotes ----
const F = C.films, FX = C.facts, ED = C.editor, KN = C.kernel, DV = ED.derived, EX = C.exercise || {};
// the request's interrupts: the REQUEST, the REPLY that found nothing, the WAIT, the timer, the REPLY. Their at and end
// count from the REQUEST's first instruction; their calls count from their own.
const RI = F.request.interrupts;
const riLen = (x) => x.end - x.at + 13;              // irq_resume is 13 instructions: mov sp, 10 pops, addis, iret
const callsOf = (x) => x.calls.map(([fn, d, a, b]) => ({ fn, d, a, b }));
const RQ = callsOf(RI[0]), WT = callsOf(RI[2]);
const one = (list, fn, k = 0) => list.filter((c) => c.fn === fn)[k];
const every = (list, fn) => list.filter((c) => c.fn === fn);
const H8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(8, '0')}`);
const HX = (x, w = 0) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(w, '0')}`);
const SYS = Object.fromEntries(FX.Syscall.map(([v, n]) => [n, v]));
const STATUS = Object.fromEntries(FX.SyscallStatus.map(([v, n]) => [n, v]));
const SERVICE = Object.fromEntries(FX.OsService.map(([v, n]) => [n, v]));
const SIGNAL = Object.fromEntries(FX.TransportSignal.map(([v, n]) => [n, v]));
const REQ = C.syscalls.find((s) => s.service === 'REQUEST'), WAIT = C.syscalls.find((s) => s.syscall === 'WAIT_NOTIFICATION');
const TRAP = C.traps.find((t) => t.r1 === SYS.OS_CALL && t.r5 === SERVICE.REQUEST);
const WTRAP = C.traps.find((t) => t.r1 === SYS.WAIT_NOTIFICATION);
const reqLen = riLen(RI[0]);
const pcNext = ED.stubs.os_call.at + 8, waitNext = ED.stubs.sys_wait_notification.at + 8;
const title = F.title_text.after, titleLen = new TextEncoder().encode(title).length;
const tick = F.tick, switchBack = tick.at + tick.switch, resumeAt = tick.at + tick.iret + 13;
const reqAt = F.request.at, at = (x) => reqAt + x.at;
const waitAt = at(RI[2]), waitSwitch = reqAt + RI[2].switch[0], notifyAt = F.woken.thread_notify[0];
const reply1At = at(RI[1]), reply2At = at(RI[4]), reply1End = reply1At + riLen(RI[1]), reply2End = reply2At + riLen(RI[4]);
// where the REQUEST's instructions went, by what the calls were for
const copies = every(RQ, 'user_access.copy').filter((c) => c.b - c.a > 100);
const pdbrs = every(RQ, 'process.get_pdbr');
const lastMapping = (c) => RQ.filter((x) => x.fn === 'mmu.user_mapping' && x.a > c.a && x.b <= c.b).pop();
const loops = copies.map((c) => [lastMapping(c).b, c.b]);
const walks = copies.map((c) => [RQ.find((x) => x.fn === 'user_access.check' && x.a > c.a).a, lastMapping(c).b]);
const CUT = { route: one(RQ, 'user_access.begin').b, copy: one(RQ, 'request_gateway.read_user_request').a, submit: one(RQ, 'request_gateway.stage_request_outputs').b,
  answer: one(RQ, 'os_call_router.handle').b };
const inAny = (i, spans) => spans.some(([a, b]) => i >= a && i < b);
const phaseAt = (i) => (i < CUT.route ? 'entry' : i < CUT.copy ? 'route' : i < CUT.submit ? (inAny(i, pdbrs.map((p) => [p.a, p.b])) ? 'pdbr' : inAny(i, loops) ? 'bytes' : inAny(i, walks) ? 'walk' : 'copy')
  : i < CUT.answer ? 'submit' : 'answer');
const PH = (() => { const n = {}; for (let i = 0; i < reqLen; i++) { const p = phaseAt(i); n[p] = (n[p] || 0) + 1; } return n; })();
const PH_NAME = { entry: '入口と番号', route: '振り分け', pdbr: '表の場所を引く', walk: 'ページ表をたどる', bytes: '1 バイトずつ写す', copy: '写すまわり', submit: '要求を置く（8 章）', answer: '答えて戻る' };
const PH_ORDER = ['entry', 'route', 'pdbr', 'walk', 'bytes', 'copy', 'submit', 'answer'];
const phCopy = PH.pdbr + PH.walk + PH.bytes + PH.copy;
// the run's syscalls, and what the Editor's seat spent
const SYSC = F.irqs.filter((x) => x.syscall).map((x) => ({ ...x, len: riLen(x), own: x.switch ? x.switch[0] - x.at : riLen(x) }));
const edBand = F.bands.filter((b) => b[2] === 3).reduce((a, b) => a + b[1] - b[0], 0);
const edSys = SYSC.reduce((a, x) => a + x.own, 0);
const edTimer = F.irqs.filter((x) => !x.syscall && x.switch && x.switch[2] === 3).reduce((a, x) => a + x.end + 13 - x.switch[0], 0);
const bytesLen = loops[0][1] - loops[0][0], reqBytes = FX.REQUEST_WORDS * 4;
const sc = (n, addr) => (EX.sc || []).find((r) => r.number === n && (r.address ?? null) === addr);
const SC_OK = sc(10, null), SC_NO = sc(10, 0x50000000), SC_K = sc(10, 0x00100000), SC_99 = sc(99, null), SC_4 = sc(4, null);
const termLine = (r) => (r ? r.terminal.find((l) => l.startsWith('r1 =')) || '' : '?');
const V = {
  reqAt, reqLen, titleLen, r1: SYS.OS_CALL, r5: TRAP ? String(TRAP.r5) : null, causeSyscall: FX.IRQ_CAUSE_SYSCALL,
  frameEnd: one(RQ, 'irq_frame.complete').b, argsLen: one(RQ, 'irq_frame.syscall_arg3').b - one(RQ, 'irq_frame.syscall_number').a,
  chainLen: one(RQ, 'thread.current_pid').a - one(RQ, 'user_access.begin').b, chainWait: one(WT, 'scheduler.wait_notification').a - one(WT, 'user_access.begin').b,
  reqBytes, pdi: String(DV.request >>> 22), pti: String((DV.request >>> 12) & 0x3FF), checkLen: one(RQ, 'user_access.check').b - one(RQ, 'user_access.check').a,
  bytesLen, perByte: Math.round(bytesLen / reqBytes), pdbrCalls: pdbrs.length, pdbrTotal: pdbrs.reduce((a, c) => a + c.b - c.a, 0),
  reply1At, reply1Len: riLen(RI[1]), replyBit: String(SIGNAL.REPLY), waitAt, parkLen: waitSwitch - waitAt, notifyAt, tickAt: tick.at,
  waitTotal: resumeAt - waitAt, waitGap: switchBack - notifyAt, reply2At, reply2Len: riLen(RI[4]),
  stUnknown: String(STATUS.UnknownSyscall), stBad: String(STATUS.BadAddress),
  phEntry: PH.entry, phRoute: PH.route, phCopy, phCopyPct: pct(phCopy, reqLen), phSubmit: PH.submit, phAnswer: PH.answer,
  nSys: SYSC.length, nOsCall: SYSC.filter((x) => x.syscall === 'OS_CALL').length, nWait: SYSC.filter((x) => x.syscall === 'WAIT_NOTIFICATION').length,
  edBand, edSys, edSysPct: pct(edSys, edBand), edOwn: edBand - edSys - edTimer, edTimer, nBranches: FX.dispatch_order.length,
  traceTotal: EX.trace_total,
};
const X = {
  title, r6: H8(DV.request), r7: H8(DV.value), sp: H8(DV.sp), pcNext: H8(pcNext), sr: HX(REQ.sr, 2), vectorAddr: H8(FX['emu.IRQ_VECTOR_ADDR']), entry: H8(KN.entry),
  kspAddr: H8(FX['emu.KERNEL_SP_ADDR']), kstackTop: H8(KN.kstack_top), frameSp: H8(KN.kstack_top - 8), frameAt: H8(KN.frame_at), causeAddr: H8(FX['emu.IRQ_CAUSE_ADDR']),
  pdbr: H8(ED.pdbr), pde: H8(ED.pde), pte: H8(ED.pte), frame: H8(ED.pte & 0xFFFFF000), reqPa: H8((ED.pte & 0xFFFFF000) | (DV.request & 0xFFF)),
  titleVa: H8(ED.title_va), s0Buf: H8(C.first.gateway.s0), rAddr: H8(DV.r), notifAddr: H8(DV.wait.notification),
  r1Change: REQ.regs.r1 ? `${REQ.regs.r1[0]} → ${REQ.regs.r1[1]}` : '?', r2Change: REQ.regs.r2 ? `${H8(REQ.regs.r2[0])} → ${REQ.regs.r2[1]}` : '?',
  sc99: termLine(SC_99), sc4: termLine(SC_4), bad1: H8(0x50000000), bad2: H8(0x00100000), sc1: termLine(SC_NO),
  scLog: SC_OK ? SC_OK.kernel.find((l) => l.includes('hello')) || '?' : '?',
  // when the recording stopped the guest while the Editor still waited: its frame as it was
  parkedNote: C.first.parked ? `この記録では、止めた時の Editor はまだこの syscall で眠っていた。枠の r1・r2 は ${C.first.frame[6]} と ${C.first.frame[5]}（仮の答え）、r5 は ${C.first.frame[2]}、PC は ${H8(C.first.frame[15])} だった。` : '',
  // the seats in the counting exercise's output, named as the trace names them
  costSeats: [...new Set((EX.costs || []).map((l) => l.split(' ')[0]))].map((t) => `${t} は ${({ editor: 'Editor', terminal: 'Terminal' })[(EX.seats || {})[t.slice(1)]] || (EX.seats || {})[t.slice(1)] || '?'}`).join('、'),
};
// the REQUEST's frame as the trap left it: what the trace and the irq check recorded, and what the frames give
const FRAME = ['r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1', 'r0', 'bp', 'lr', 'SR*', 'PC*', 'bp*', 'lr*', 'SR', 'PC'];
const ROWS = FRAME.slice().reverse();                 // +60 at the top: the stack grows down the picture
const OFF = Object.fromEntries(FRAME.map((n, j) => [n, 4 * j]));
const REQ_FRAME = { r7: DV.value, r6: DV.request, r5: TRAP ? TRAP.r5 : null, r4: DV.hidden, r3: DV.bp_call - 8, r2: REQ.regs.r2 ? REQ.regs.r2[0] : null, r1: SYS.OS_CALL, r0: 0,
  bp: DV.bp_call, lr: ED.call_ret, 'SR*': REQ.sr, 'PC*': pcNext, 'bp*': DV.bp_call, 'lr*': ED.call_ret, SR: REQ.sr, PC: pcNext };
const ROLE = { r1: '番号 10', r5: 'REQUEST', r6: 'Request の番地', r7: 'value の番地', SR: 'CPU が積んだ', PC: 'CPU が積んだ', 'SR*': '写し', 'PC*': '写し', 'bp*': 'entry が積んだ', 'lr*': 'entry が積んだ' };
const fmtWord = (n, v) => (v == null ? '' : n === 'SR' || n === 'SR*' ? HX(v, 2) : v >= 0 && v < 256 ? String(v) : H8(v));
const CAUSES = [['タイマー', 'TIMER'], ['マウス', 'MOUSE'], ['シリアル', 'SERIAL'], ['SSD', 'SSD'], ['SYSCALL', 'SYSCALL'], ['ページ違反', 'PAGE_FAULT'], ['特権違反', 'PRIVILEGE_VIOLATION'],
  ['キー', 'KEYBOARD'], ['不正命令', 'ILLEGAL_INSTRUCTION'], ['自動操作', 'AUTOMATION']].map(([l, n]) => [l, FX[`IRQ_CAUSE_${n}`], n]);
// the order dispatch looks at the cause bits (irq_dispatch.unsafe.mln): the devices, then the faults, then SYSCALL
const CAUSE_ORDER = ['SERIAL', 'MOUSE', 'KEYBOARD', 'MOUSE | KEYBOARD', 'AUTOMATION', 'PRIVILEGE_VIOLATION', 'PAGE_FAULT', 'ILLEGAL_INSTRUCTION', 'SYSCALL'];
const OPS = Object.fromEntries(Object.entries(FX.opcodes).map(([n, v]) => [v, n.toLowerCase()]));
const REG = (n) => (n === 8 ? 'pc' : n === 12 ? 'lr' : `r${n}`);
function decode(w) {
  const op = OPS[w >>> 26], r1 = (w >>> 21) & 31, r2 = (w >>> 16) & 31;
  if (op === 'movi') return `movi ${REG(r1)}, ${w & 0x1FFFFF}`;
  if (op === 'st') return `store ${REG(r1)}, ${REG(r2)}`;
  if (op === 'mov') return `mov ${REG(r1)}, ${REG(r2)}`;
  return op || HX(w, 8);
}
// the Request as send_text built it: the fields the code sets, and what the others are for
const REQ_FIELDS = [['domain', '1（UI）', true], ['op', '1（SET_TEXT）', true], ['owner', 'runtime.send が入れる', false], ['a0', '題のノードの番号', false],
  ['a1〜a5', '0', true], ['s0', `${H8(ED.title_va)}（題）`, true], ['s1', '空の文字列', false], ['result_out・size', '0・0', true], ['s0_len', String(titleLen), true], ['s1_len', '0', true]];
const WORD_NAMES = ['domain', 'op', 'owner', 'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 's0', 's1', 'result_out', 'result_size', 's0_len', 's1_len'];

// ---- the parts the figures share ----
const fitZ = (k, base = 640) => clamp(Math.min(k.w / base, k.h / 720), 0.75, 1.15);
const isNarrow = (k) => k.w < 540 || k.h < 470;
const cap = (k, g, x, y, s, cls = 'callout', o = {}) => k.text(x, y, s, cls, { parent: g, max: o.max || k.w - x - 14, size: o.size || 13, anchor: o.anchor, opacity: o.opacity });
const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
const appear = (u, a, b) => (REDUCED ? 1 : ease(clamp((u - a) / (b - a), 0, 1)));   // 0 → 1 while u goes from a to b
function regBox(k, g, x, y, w, h, label, value, cls = '', o = {}) {
  k.rect(x, y, w, h, `reg ${cls}`, 6, g, { opacity: o.boxOpacity });
  if (o.row) {
    k.text(x + 8, y + h / 2 + 4, label, 'lbl', { parent: g, size: 11.5, max: w * 0.45 });
    k.text(x + w - 8, y + h / 2 + 4.5, value, `hexv${cls.includes('hot') ? ' on' : ''}`, { parent: g, size: o.size || 13, anchor: 'end', max: w * 0.55, opacity: o.opacity });
    return;
  }
  k.text(x + 9, y + 15, label, 'lbl', { parent: g, size: 11.5, max: w - 18 });
  k.text(x + 9, y + h - 9, value, `hexv${cls.includes('hot') ? ' on' : ''}`, { parent: g, size: o.size || 14, max: w - 18, opacity: o.opacity });
}
// a 32-bit word as its fields, from the top bit: [[bits, cls, label]]
function fields(k, g, x, y, w, word, groups, o = {}) {
  const gap = 6, bw = (w - gap * (groups.length - 1)) / 32, bh = o.h || 18;
  let bit = 31, xx = x;
  groups.forEach(([n, cls, label]) => {
    const x0 = xx;
    for (let j = 0; j < n; j++, bit--) {
      const on = (word >>> bit) & 1;
      k.rect(xx, y, bw - 1.2, bh, `bit ${cls}${on ? ' one' : ''}`, 2, g);
      if (bw >= 12) k.text(xx + (bw - 1.2) / 2, y + bh / 2 + 4, String(on), `bitd${on ? ' one' : ''}`, { parent: g, anchor: 'middle', size: 11 });
      xx += bw;
    }
    if (label) k.text((x0 + xx) / 2, y + bh + 15, label, 'small', { parent: g, anchor: 'middle', size: 11, max: xx - x0 + 10 });
    xx += gap;
  });
}
function stateChip(k, g, x, y, w, label, cls) {
  k.rect(x, y, w, 22, `state ${cls}`, 11, g);
  k.text(x + w / 2, y + 15.5, label, 'state-t', { parent: g, anchor: 'middle', size: 11.5, max: w - 8 });
}
// a column of words: rows [{a: address, v: what is there, cls}], the first row at the top
function wordColumn(k, g, x, y, w, rh, rows, o = {}) {
  rows.forEach((r, j) => {
    const yy = y + j * rh, room = !o.tight || !r.v;
    k.rect(x, yy, w, rh - 3, r.cls || 'word', 3, g, { opacity: r.opacity });
    if (room) k.text(x + 7, yy + rh / 2 + 2.5, H8(r.a), 'addr', { parent: g, size: 11, opacity: r.opacity });
    if (r.v) k.text(x + w - 7, yy + rh / 2 + 3, r.v, r.vcls || 'hexv', { parent: g, anchor: 'end', size: o.tight ? 11 : 12, max: room ? w - 96 : w - 12, opacity: r.opacity });
  });
  return (j) => y + j * rh + (rh - 3) / 2;
}

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // §1: the Editor's stack from its state down to SP, frame by frame as the calls are made; the Request; the registers
  stub(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    const hi = ED.title_va + 52, lo = DV.sp, top = pad + (nar ? 26 : 34), bot = k.h - pad - (nar ? 18 : 34);
    const sw = nar ? Math.min(150, W * 0.42) : Math.min(270, W * 0.42), sx = pad;
    const Y = (a) => top + ((hi - a) / (hi - lo)) * (bot - top);
    k.text(sx, top - 10, nar ? 'Editor のスタック' : `Editor のスタック（${H8(hi)} から SP まで）`, 'h', { parent: g, size: 12.5 * z, max: nar ? sw + 20 : W });
    const blocks = [
      [ED.title_va, hi, 'state', 'Editor の状態', `題 ${H8(ED.title_va)}`],
      [DV.bp_send_text + 8, ED.title_va, 'user', '呼んだ側の枠', 'Window_title など'],
      [DV.request + reqBytes, DV.bp_send_text + 8, 'user', 'send_text', ''],
      [DV.request, DV.request + reqBytes, 'req', 'Request（15 語）', ''],
      [DV.bp_send - 4, DV.request, 'user', 'runtime.send', ''],
      [DV.bp_request - 12, DV.bp_send - 4, 'user', 'request', ''],
      [DV.bp_service_value - 28, DV.bp_request - 12, 'user', 'service_value', ''],
      [lo, DV.bp_service_value - 28, 'user', 'myos_service.call', ''],
    ];
    const shown = s === 0 ? appear(u, 0, 0.85) * blocks.length : blocks.length;
    blocks.forEach(([a, b, cls, name, sub], j) => {
      if (s === 0 && j >= Math.ceil(shown)) return;
      const y0 = Y(b), h = Y(a) - y0, gg = k.g('', g, { opacity: s === 0 ? clamp(shown - j, 0, 1) : 1 });
      k.rect(sx, y0, sw, Math.max(2, h - 1), `blk ${cls}`, 3, gg);
      if (h >= 13) k.text(sx + 7, y0 + Math.min(h / 2 + 4, 15), name, 'mn', { parent: gg, size: 11.5, max: sw - 12 });
      if (sub && h >= 32 && !nar) k.text(sx + 7, y0 + 30, sub, 'addr', { parent: gg, size: 11, max: sw - 12 });
    });
    // s0 points at the title
    const ry = Y(DV.request + reqBytes), rh = Y(DV.request) - ry, reqShown = s > 0 || shown > 3.5;
    if (reqShown) {
      const yt = (Y(ED.title_va + 52) + Y(ED.title_va)) / 2, yr = ry + rh * 0.62;
      k.path(`M${sx + sw},${yr} C${sx + sw + 30},${yr} ${sx + sw + 30},${yt} ${sx + sw + 4},${yt}`, 'path user', g);
      k.circle(sx + sw + 4, yt, 3.5, 'dot user', g);
      k.text(sx + sw + 24, (yr + yt) / 2 + 4, 's0', 'small', { parent: g, size: 11 });
    }
    // value in myos_service.call's frame; SP under the stack
    const vy0 = Y(DV.value + 4), vy1 = Y(DV.value), vm = (vy0 + vy1) / 2, vh = Math.max(16, vy1 - vy0);
    if (s >= 1) {
      const vx = sx + sw * (nar ? 0.62 : 0.5), vw = sw * (nar ? 0.36 : 0.48);
      k.rect(vx, vm - vh / 2, vw, vh, 'word on', 2, g);
      k.text(vx + vw / 2, vm + 4, 'value', 'mn', { parent: g, anchor: 'middle', size: 11, max: vw - 4 });
      k.arrow(sx + 30, bot + 14, sx + 30, bot + 2, 'arrow', g);
      k.text(sx + 40, bot + 14, `SP ${X.sp}`, 'addr', { parent: g, size: 11 });
    }
    const rx = sx + sw + (nar ? 34 : 54), rw = k.w - pad - rx;
    if (s === 0) {
      // the Request's fields, filled in as send_text builds it
      const fy = top + (nar ? 0 : 6), list = nar ? REQ_FIELDS.filter(([n]) => ['domain', 'op', 's0', 's0_len', 's1_len'].includes(n)) : REQ_FIELDS;
      const fh = nar ? clamp((bot - fy - 20) / list.length, 20, 30) : clamp((bot - fy - 70) / list.length, 26, 44);
      k.text(rx, fy + 10, nar ? `Request ${X.r6}` : `Request（${X.r6}〜、${reqBytes} バイト）`, 'h', { parent: g, size: 12.5 * z, max: rw });
      const fill = appear(u, 0.35, 0.95) * list.length;
      list.forEach(([n, v, set], j) => {
        const y = fy + 20 + j * fh, on = j < fill;
        k.rect(rx, y, rw, fh - 4, on ? (n === 's0' || n === 's0_len' ? 'word on' : 'word') : 'word skip', 3, g);
        k.text(rx + 8, y + (fh - 4) / 2 + 4, n, 'mn', { parent: g, size: 11.5, max: rw * 0.42 });
        if (on) k.text(rx + rw - 8, y + (fh - 4) / 2 + 4, v, set ? 'hexv' : 'small', { parent: g, anchor: 'end', size: set ? 12 : 11.5, max: rw * 0.56 });
      });
      if (!nar) cap(k, g, rx, fy + 20 + list.length * fh + 16, '数は SDK のコードが入れたもの', 'small', { size: 11.5, max: rw });
      return;
    }
    // the registers, filled by the call (s1) and by the stub's first instruction (s2)
    const rh2 = nar ? 26 : 46, rgap = nar ? 5 : 8, ry0 = top + (nar ? 0 : 4);
    const regs = [['r1', s === 2 ? `${SYS.OS_CALL}（OS_CALL）` : '', s === 2], ['r5', `${V.r5}（REQUEST）`, s === 1], ['r6', X.r6, s === 1], ['r7', X.r7, s === 1]];
    regs.forEach(([n, val, hot], j) => {
      const y = ry0 + j * (rh2 + rgap), a = s === 1 ? appear(u, 0.1 + j * 0.15, 0.4 + j * 0.15) : 1;
      regBox(k, g, rx, y, rw, rh2, n, val, hot ? 'hot user' : 'user', { row: nar, size: nar ? 12 : 14, opacity: n === 'r1' && s === 2 ? appear(u, 0.2, 0.45) : a });
    });
    if (s === 1) {
      const a = appear(u, 0.55, 0.95), y6 = ry0 + 2 * (rh2 + rgap) + rh2 / 2, y7 = ry0 + 3 * (rh2 + rgap) + rh2 / 2, gg = k.g('', g, { opacity: a });
      k.arrow(rx - 2, y6, sx + sw + 8, ry + Math.min(rh / 2, 22), 'arrow', gg);
      k.arrow(rx - 2, y7, sx + sw + 3, vm, 'arrow', gg);
      if (!nar) cap(k, g, rx, ry0 + 4 * (rh2 + rgap) + 20, 'MyLang の呼び出し：引数は r5・r6・r7', 'callout', { size: 12.5 * z, max: rw });
      return;
    }
    // s2: the stub's four words, the PC walking down them; the first word's fields
    const wy = ry0 + 4 * (rh2 + rgap) + (nar ? 4 : 14), lh = nar ? 19 : 28, words = ED.stubs.os_call.words;
    if (!nar) k.text(rx, wy + 2, `os_call（${H8(ED.stubs.os_call.at)}〜）`, 'h', { parent: g, size: 12.5 * z, max: rw });
    const pcRow = u < 0.45 ? 0 : 1;
    words.forEach((w, j) => {
      const y = wy + (nar ? 0 : 10) + j * lh, on = j === pcRow;
      k.rect(rx, y, rw, lh - 4, `word${on ? ' on' : ''}`, 3, g);
      if (!nar) k.text(rx + 8, y + lh / 2 + 2, H8(ED.stubs.os_call.at + 4 * j), 'addr', { parent: g, size: 11 });
      k.text(rx + (nar ? 8 : 108), y + lh / 2 + 2, decode(w), 'mn', { parent: g, size: nar ? 11.5 : 13, max: rw - (nar ? 40 : 150) });
      if (on) k.text(rx + rw - 6, y + lh / 2 + 2, 'PC', 'callout', { parent: g, anchor: 'end', size: 11.5 });
    });
    if (!nar) {
      const fy = wy + 10 + 4 * lh + 18, gg = k.g('', g, { opacity: appear(u, 0.5, 0.9) });
      k.text(rx, fy, `movi r1, ${SYS.OS_CALL} = ${H8(words[0])}`, 'mn', { parent: gg, size: 12, max: rw });
      fields(k, gg, rx, fy + 10, rw, words[0], [[6, 'op', 'MOVI'], [5, 'ra', 'r1'], [5, 'rb', ''], [16, 'im', `${SYS.OS_CALL}`]], { h: 16 });
    }
  },

  // §2: the CPU's registers through the trap; the two stacks, and SP and KERNEL_SP trading places
  trap(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    const swapT = s === 2 ? appear(u, 0.45, 0.9) : s > 2 ? 1 : 0, kmode = s === 3 ? appear(u, 0.15, 0.55) : 0;
    const pc = s === 3 && kmode > 0.5 ? KN.entry : pcNext;
    const swapped = swapT > 0.5, spV = swapped ? KN.kstack_top - 8 : DV.sp, kspV = swapped ? DV.sp : KN.kstack_top;
    const srV = s === 3 && kmode > 0.5 ? REQ.sr & ~(FX['emu.SR_USER'] | FX['emu.SR_IE']) : REQ.sr;
    // the four registers, two by two
    const gap = nar ? 6 : 10, half = (W - gap) / 2, rh = nar ? 32 : 50, ry = pad + (nar ? 4 : 30);
    if (!nar) k.text(pad, pad + 14, 'CPU（myemu）のレジスタ', 'h', { parent: g, size: 13 * z });
    regBox(k, g, pad, ry, half, rh, 'PC', H8(pc), s === 0 || s === 3 ? 'hot' : '', { row: nar, size: nar ? 12 : 14 });
    const sx = pad + half + gap;
    k.rect(sx, ry, half, rh, `reg${s === 3 ? ' hot' : ''}`, 6, g);
    k.text(sx + 9, ry + (nar ? rh / 2 + 4 : 15), nar ? 'SR' : `SR ${HX(srV, 2)}`, 'lbl', { parent: g, size: 11.5 });
    [['U', FX['emu.SR_USER']], ['IE', FX['emu.SR_IE']]].forEach(([n, bit], j) => {
      const on = (srV & bit) !== 0, bw = nar ? 44 : 58, bx = sx + (nar ? 30 : 9) + j * (bw + 8), by = ry + (nar ? (rh - 20) / 2 : rh - 26);
      k.rect(bx, by, bw, 20, `lamp${on ? ' on' : ''}`, 5, g);
      k.text(bx + bw / 2, by + 14.5, `${n} ${on ? 1 : 0}`, on ? 'onink' : 'small', { parent: g, anchor: 'middle', size: 11.5 });
    });
    const ry2 = ry + rh + gap;
    regBox(k, g, pad, ry2, half, rh, 'SP', H8(spV), s === 2 ? 'hot' : '', { row: nar, size: nar ? 12 : 14 });
    regBox(k, g, sx, ry2, half, rh, nar ? 'KERNEL_SP' : `KERNEL_SP（${X.kspAddr}）`, H8(kspV), s === 2 ? 'hot' : '', { row: nar, size: nar ? 12 : 14 });
    // the trap's mark, the vector, the cause word
    const ly = ry2 + rh + (nar ? 8 : 16), lampOn = s === 0 ? appear(u, 0.2, 0.6) > 0.5 : s === 1, lw = nar ? 96 : 140;
    k.rect(pad, ly, lw, 26, `lamp${lampOn ? ' on' : ''}`, 6, g);
    k.text(pad + lw / 2, ly + 17.5, lampOn ? 'トラップあり' : s >= 2 ? 'トラップ（済み）' : 'トラップ', lampOn ? 'onink' : 'small', { parent: g, anchor: 'middle', size: 11.5 });
    const vx = pad + lw + 10, vw = W - lw - 10, va = s === 0 ? 0.35 : s === 1 ? appear(u, 0.2, 0.6) : 1;
    k.rect(vx, ly, vw, 26, `reg${s === 1 ? ' hot' : ''}`, 6, g, { opacity: va });
    k.text(vx + 8, ly + 17.5, nar ? `飛び先 ${X.entry}` : `飛び先：${X.vectorAddr} の語 = ${X.entry}（irq_dispatch.entry）`, 'hexv', { parent: g, size: 11.5, max: vw - 14, opacity: va });
    const cy = ly + 34, cwid = (W - 9 * 3) / 10;
    CAUSES.forEach(([l, bit, n], j) => {
      const on = n === 'SYSCALL' && (s > 1 || (s === 1 && appear(u, 0.4, 0.8) > 0.5)), xx = pad + j * (cwid + 3);
      k.rect(xx, cy, cwid, 20, `bit${on ? ' one' : ''}`, 3, g);
      if (cwid > 25 || on) k.text(xx + cwid / 2, cy + 14.5, String(bit), on ? 'onink' : 'small', { parent: g, anchor: 'middle', size: 11 });
    });
    if (!nar) k.text(pad, cy + 36, '理由の語：トラップのときに SYSCALL の印 16 が立つ', 'small', { parent: g, size: 11.5, max: W });
    // the two stacks side by side; SP and KERNEL_SP point into them, and trade places in s2
    const my = cy + (nar ? 34 : 66), mh = k.h - my - (nar ? 22 : 40), colW = (W - (nar ? 16 : 40)) / 2;
    const ux = pad, kx = pad + colW + (nar ? 16 : 40), rows = nar ? 3 : clamp(Math.floor((mh - 30) / 30), 4, 8), wh = (mh - 24) / rows;
    k.text(ux, my + 2, nar ? 'Editor のスタック' : 'Editor のスタック（ユーザー）', 'h', { parent: g, size: 12 * z, max: colW });
    k.text(kx, my + 2, nar ? 'カーネルスタック' : 'カーネルスタック', 'h', { parent: g, size: 12 * z, max: colW * 0.56 });
    const spRow = Math.floor(rows / 2) - (nar ? 0 : 1), uRows = [], kRows = [];
    for (let j = 0; j < rows; j++) {
      const ua = DV.sp + 4 * (spRow - j);
      uRows.push({ a: ua, v: ua >= DV.sp ? '' : '空き', cls: ua >= DV.sp ? 'word arg' : 'word skip', vcls: 'small' });
      const ka = KN.kstack_top - 4 * (j + 1), w0 = s > 2 || (s === 2 && appear(u, 0.05, 0.25) > 0.5), w1 = s > 2 || (s === 2 && appear(u, 0.2, 0.4) > 0.5);
      const written = (j === 0 && w0) || (j === 1 && w1);
      kRows.push({ a: ka, v: written ? (j === 0 ? `PC ${X.pcNext}` : `SR ${X.sr}`) : j === 0 && !swapped ? '↑ KERNEL_SP（上端）' : '', cls: written ? 'word cpu' : 'word skip', vcls: written ? 'hexv' : 'ok' });
    }
    // the rows SP and KERNEL_SP point at: before the swap SP is the user row and KERNEL_SP the kernel stack's top;
    // after it SP is the SR the CPU just pushed, and KERNEL_SP keeps the user's SP
    uRows[spRow].v = swapped ? '← KERNEL_SP' : '← SP';
    uRows[spRow].vcls = swapped ? 'ok' : 'callout';
    const top2 = my + 12, uy = wordColumn(k, g, ux, top2, colW, wh, uRows, { tight: nar }), kyc = wordColumn(k, g, kx, top2, colW, wh, kRows, { tight: nar });
    k.rect(ux - 2, uy(spRow) - (wh - 3) / 2 - 2, colW + 4, wh + 1, swapped ? 'lit os' : 'lit', 4, g);
    k.line(kx - 4, top2 - 2, kx + colW + 4, top2 - 2, swapped ? 'mark' : 'mark os', g);
    if (!nar) k.text(kx + colW, my + 2, `上端 ${X.kstackTop}`, 'addr', { parent: g, anchor: 'end', size: 11, max: colW * 0.42 });
    if (swapped) k.rect(kx - 2, kyc(1) - (wh - 3) / 2 - 2, colW + 4, wh + 1, 'lit', 4, g);
    if (swapped && !nar) k.text(kx - 6, kyc(1) + 4, 'SP', 'callout', { parent: g, anchor: 'end', size: 11.5 });
    if (!nar) k.text(pad, k.h - 32, '青い枠：SP が指す所　緑：KERNEL_SP が指す所', 'small', { parent: g, size: 11.5, max: W });
    const say = [`syscall：印を立てるだけ。PC はもう ${X.pcNext}`, 'トラップは IE を見ずに入る', 'PC と SR を積み、SP と KERNEL_SP が入れ替わる', `U と IE を消して ${X.entry} へ（${nf(V.reqAt)} 命令目）`][s];
    cap(k, g, pad, k.h - (nar ? 4 : 12), say, 'callout', { size: (nar ? 11.5 : 13) * z, max: W });
  },

  // §3: the 16 words, pushed in order from the registers the trap stopped; then the cause and the call with sp
  frame(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    if (s === 1) {
      // the cause word read and written back; the checks in dispatch's order; syscall.dispatch(sp) on the frame
      k.text(pad, pad + 16, `理由の語 ${X.causeAddr}`, 'h', { parent: g, size: 13 * z });
      const cols = nar ? 5 : 10, bw = (W - (cols - 1) * 5) / cols, bh = nar ? 34 : 46;
      CAUSES.forEach(([l, bit, n], j) => {
        const x = pad + (j % cols) * (bw + 5), y = pad + 28 + Math.floor(j / cols) * (bh + 5), on = n === 'SYSCALL';
        k.rect(x, y, bw, bh, `bit${on ? ' one' : ''}`, 5, g);
        k.text(x + bw / 2, y + bh * 0.42, String(bit), on ? 'onink' : 'mn', { parent: g, anchor: 'middle', size: 12 });
        k.text(x + bw / 2, y + bh * 0.84, l, on ? 'onink' : 'small', { parent: g, anchor: 'middle', size: 11, max: bw - 4 });
      });
      const y2 = pad + 28 + Math.ceil(CAUSES.length / cols) * (bh + 5) + 22;
      cap(k, g, pad, y2, nar ? `読んだ値 ${FX.IRQ_CAUSE_SYSCALL}：SYSCALL だけ` : `読んだ値 ${FX.IRQ_CAUSE_SYSCALL}：SYSCALL だけ。書き戻して受け取ったと伝える`, 'callout', { size: 12.5 * z, max: W, opacity: appear(u, 0.05, 0.3) });
      if (nar) {
        // the checks in two columns, then the call with the frame's address
        const seen = appear(u, 0.2, 0.75) * CAUSE_ORDER.length, half = Math.ceil(CAUSE_ORDER.length / 2), cw2 = W / 2, lh2 = 16, ly2 = y2 + 22;
        CAUSE_ORDER.forEach((n, j) => {
          const x = pad + Math.floor(j / half) * cw2, y = ly2 + (j % half) * lh2, on = j < seen, hit = n === 'SYSCALL';
          k.text(x, y, n.replace('_VIOLATION', '').replace('ILLEGAL_INSTRUCTION', 'ILLEGAL').replace('MOUSE | KEYBOARD', 'MOUSE|KEY'), hit && on ? 'callout' : 'mn', { parent: g, size: 11, max: cw2 - 30, opacity: on ? 1 : 0.3 });
          if (on) k.text(x + cw2 - 14, y, hit ? '○' : '×', hit ? 'ok' : 'no', { parent: g, anchor: 'end', size: 12 });
        });
        cap(k, g, pad, ly2 + half * lh2 + 14, `syscall.dispatch(sp = ${X.frameAt})`, 'callout', { size: 11.5, max: W, opacity: appear(u, 0.75, 1) });
        return;
      }
      // the checks, in order, and the frame they hand on
      const fw = nar ? W * 0.36 : Math.min(200, W * 0.32), fx = k.w - pad - fw, fy = y2 + 20, rh = clamp((k.h - fy - (nar ? 8 : 30)) / 16, 9, 22);
      ROWS.forEach((n, j) => {
        const y = fy + j * rh;
        k.rect(fx, y, fw, rh - 1.5, n === 'r1' || n === 'r5' || n === 'r6' || n === 'r7' ? 'word arg' : 'word', 2, g);
        if (rh >= 14) k.text(fx + 6, y + rh / 2 + 3.5, `+${OFF[n]} ${n}`, 'addr', { parent: g, size: 11 });
      });
      if (!nar) k.text(fx, fy - 6, `枠 ${X.frameAt}`, 'small', { parent: g, size: 11.5, max: fw });
      const lx = pad, lw = fx - pad - 18, lh = clamp((16 * rh - 40) / CAUSE_ORDER.length, 13, 30), seen = appear(u, 0.2, 0.75) * CAUSE_ORDER.length;
      CAUSE_ORDER.forEach((n, j) => {
        const y = fy + j * lh + lh / 2 + 4, on = j < seen, hit = n === 'SYSCALL';
        k.text(lx, y, nar ? n.replace('_VIOLATION', '').replace('ILLEGAL_INSTRUCTION', 'ILLEGAL') : n.includes('|') ? `if (cause & (${n}))` : `if (cause & ${n})`, hit && on ? 'callout' : 'mn', { parent: g, size: 11, max: lw - 20, opacity: on ? 1 : 0.3 });
        if (on) k.text(lx + lw, y, hit ? '○' : '×', hit ? 'ok' : 'no', { parent: g, anchor: 'end', size: 12 });
      });
      const a = appear(u, 0.75, 1), yb = fy + 15 * rh + rh / 2, yc = fy + CAUSE_ORDER.length * lh + 16;
      const gg = k.g('', g, { opacity: a });
      k.text(lx, yc, nar ? 'syscall.dispatch(sp)' : `syscall.dispatch(sp = ${X.frameAt})`, 'callout', { parent: gg, size: nar ? 11.5 : 12.5, max: lw + 10 });
      k.path(`M${lx + Math.min(lw, nar ? 120 : 250)},${yc - 4} C${fx - 30},${yc - 4} ${fx - 30},${yb} ${fx - 2},${yb}`, 'path', gg);
      k.circle(fx - 2, yb, 3.5, 'dot', gg);
      return;
    }
    // s0: the frame column; each word appears when it is pushed
    const order = ['PC', 'SR', 'lr*', 'bp*', 'r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'bp', 'lr', 'SR*', 'PC*'];
    const t = REDUCED ? order.length : appear(u, 0, 0.9) * order.length;
    const fx = nar ? pad : pad + Math.min(130, W * 0.22), fw = nar ? W : Math.min(W - (fx - pad), 440);
    const top = pad + 30, rh = clamp((k.h - top - (nar ? 8 : 40)) / 16, 13, 31);
    k.text(pad, pad + 16, nar ? `枠 ${X.frameAt}〜` : `Editor のカーネルスタックの枠（${X.frameAt} から 16 語）`, 'h', { parent: g, size: 13 * z, max: W });
    ROWS.forEach((n, j) => {
      const y = top + j * rh, on = order.indexOf(n) < t, key = ['r1', 'r5', 'r6', 'r7'].includes(n);
      const cls = !on ? 'word skip' : key ? 'word arg' : n === 'PC' || n === 'SR' ? 'word cpu' : 'word';
      k.rect(fx, y, fw, rh - 2, cls, 3, g);
      k.text(fx + 6, y + rh / 2 + 3.5, `+${OFF[n]}`, 'addr', { parent: g, size: 11 });
      k.text(fx + (nar ? 34 : 46), y + rh / 2 + 4, n, 'mn', { parent: g, size: rh > 18 ? 12.5 : 11 });
      if (on && REQ_FRAME[n] != null) k.text(fx + (nar ? 74 : 96), y + rh / 2 + 4, fmtWord(n, REQ_FRAME[n]), key ? 'hexv on' : 'hexv', { parent: g, size: rh > 18 ? 12.5 : 11, max: fw - (nar ? 80 : 100) });
      if (on && !nar && ROLE[n] && fw > 330) k.text(fx + fw - 8, y + rh / 2 + 4, ROLE[n], key ? 'callout' : 'small', { parent: g, anchor: 'end', size: 11.5, max: 120 });
    });
    if (!nar) {
      // who pushed what, at the left
      [[['PC', 'SR'], 'CPU'], [['lr*', 'bp*'], 'entry'], [['r0', 'r7'], 'trampoline'], [['bp', 'PC*'], 'complete']].forEach(([[a, b], who]) => {
        const ya = top + ROWS.indexOf(a) * rh, yb = top + ROWS.indexOf(b) * rh, y0 = Math.min(ya, yb), y1 = Math.max(ya, yb) + rh - 2, on = order.indexOf(a) < t;
        k.line(fx - 10, y0 + 2, fx - 10, y1 - 2, on ? 'tick' : 'axis', g);
        k.text(fx - 16, (y0 + y1) / 2 + 4, who, on ? 'small' : 'axis-t', { parent: g, anchor: 'end', size: 11.5, max: fx - pad - 20 });
      });
      cap(k, g, pad, k.h - 12, `${nf(V.frameEnd)} 命令で 16 語。r1・r5・r6・r7 に syscall の中身`, 'callout', { size: 12.5 * z, max: W, opacity: appear(u, 0.85, 1) });
    }
  },

  // §4: the number and the arguments read from the frame; the ladder of ifs; the OS's handler and its own ladder
  dispatch(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    if (s === 0) {
      k.text(pad, pad + 16, 'syscall.dispatch が枠から読む', 'h', { parent: g, size: 13 * z, max: W });
      const rows = [['r1', '+24', 'sys_nr', String(SYS.OS_CALL), 'OS_CALL'], ['r5', '+8', 'arg1', V.r5, 'サービス：REQUEST'], ['r6', '+4', 'arg2', X.r6, 'Request の番地'], ['r7', '+0', 'arg3', X.r7, 'value の番地']];
      const fw = nar ? W * 0.44 : Math.min(250, W * 0.4), vx = pad + fw + (nar ? 26 : 60), vw = k.w - pad - vx, rh = clamp((k.h - 150) / 4 - 10, 44, 96);
      rows.forEach(([r, off, v, val, role], j) => {
        const y = pad + 34 + j * (rh + 10), a = appear(u, j * 0.2, j * 0.2 + 0.25);
        k.rect(pad, y, fw, rh, 'word arg', 4, g);
        k.text(pad + 8, y + 17, `${X.frameAt} ${off}`, 'addr', { parent: g, size: 11, max: fw - 12 });
        k.text(pad + 8, y + rh - 10, `${r}：${val}`, 'hexv', { parent: g, size: nar ? 11.5 : 14, max: fw - 12 });
        k.arrow(pad + fw + 4, y + rh / 2, vx - 4, y + rh / 2, 'arrow', k.g('', g, { opacity: a }));
        k.rect(vx, y, vw, rh, 'reg kern', 5, g, { opacity: a });
        k.text(vx + 8, y + (nar ? rh / 2 + 4.5 : 22), `${v} = ${val}`, 'mn', { parent: g, size: nar ? 11.5 : 13.5, max: vw - 14, opacity: a });
        if (!nar) k.text(vx + 8, y + rh - 12, role, 'small', { parent: g, size: 11.5, max: vw - 14, opacity: a });
      });
      cap(k, g, pad, pad + 34 + 4 * (rh + 10) + 18, `4 回の読み出しに ${nf(V.argsLen)} 命令`, 'callout', { size: 13 * z, max: W });
      return;
    }
    // the ladder: every number in the Syscall enum; the ones dispatch tests, in its order
    const order = FX.dispatch_order, hit = order.indexOf('OS_CALL');
    const lw = s === 2 ? (nar ? W * 0.42 : Math.min(230, W * 0.38)) : nar ? W : Math.min(380, W * 0.62);
    const top = pad + 30, rh = clamp((k.h - top - (nar ? 10 : 50)) / FX.Syscall.length, 13, 30);
    k.text(pad, pad + 16, s === 1 ? 'Syscall の番号を if で順に比べる' : 'OS_CALL の先：MyOS の受付', 'h', { parent: g, size: 13 * z, max: W });
    const scan = s === 1 ? (REDUCED ? hit + 1 : appear(u, 0.05, 0.85) * (hit + 1)) : hit + 1;
    FX.Syscall.forEach(([v, name], j) => {
      const y = top + j * rh, at2 = order.indexOf(name), tested = at2 >= 0 && at2 < scan, isHit = at2 === hit && scan > hit;
      k.rect(pad + (nar ? 20 : 26), y, lw - (nar ? 20 : 26), rh - 2, at2 < 0 ? 'rung none' : isHit ? 'rung hit' : tested ? 'rung no' : 'rung', 3, g);
      if (at2 >= 0) k.text(pad + (nar ? 14 : 18), y + rh / 2 + 4, String(at2 + 1), tested ? 'small' : 'axis-t', { parent: g, anchor: 'end', size: 11 });
      k.text(pad + (nar ? 26 : 34), y + rh / 2 + 4, `${v}`, 'addr', { parent: g, size: 11 });
      k.text(pad + (nar ? 46 : 60), y + rh / 2 + 4, name, isHit ? 'callout' : 'mn', { parent: g, size: rh > 17 ? 12 : 11, max: lw - (nar ? 72 : 100) });
      if (tested) k.text(pad + lw - 8, y + rh / 2 + 5, isHit ? '○' : '×', isHit ? 'ok' : 'no', { parent: g, anchor: 'end', size: 13 });
      if (at2 < 0 && s === 1 && !nar) k.text(pad + lw + 8, y + rh / 2 + 4, 'if が無い', 'small', { parent: g, size: 11 });
    });
    if (s === 1) {
      if (!nar) cap(k, g, pad, top + FX.Syscall.length * rh + 18, `7 つ目で当たる：${nf(V.chainLen)} 命令（WAIT_NOTIFICATION は 8 つ目、${nf(V.chainWait)} 命令）`, 'callout', { size: 12.5 * z, max: W });
      return;
    }
    // s2: the handler the OS registered, and its own ladder of services
    const hx = pad + lw + (nar ? 16 : 34), hw = k.w - pad - hx;
    const yOs = top + FX.Syscall.findIndex(([, n]) => n === 'OS_CALL') * rh + rh / 2;
    const a = appear(u, 0.05, 0.35), b = appear(u, 0.35, 0.65), c = appear(u, 0.65, 0.95), bh = nar ? 44 : 58;
    k.arrow(pad + lw, yOs, hx - 4, top + bh / 2, 'arrow', k.g('', g, { opacity: a }));
    k.rect(hx, top, hw, bh, 'reg os', 6, g, { opacity: a });
    k.text(hx + 8, top + 16, nar ? 'g_os_handler' : 'g_os_handler（MyOS が起動で登録）', 'lbl', { parent: g, size: 11, max: hw - 14, opacity: a });
    k.text(hx + 8, top + bh - 10, nar ? 'router.handle' : 'os_call_router.handle', 'mn', { parent: g, size: nar ? 11.5 : 13, max: hw - 14, opacity: a });
    const sy = top + bh + (nar ? 12 : 22), srh = nar ? 20 : 26;
    const svc = FX.OsService.slice(0, 4).concat([FX.OsService[FX.OsService.length - 1]]);
    svc.forEach(([v, n], j) => {
      const y = sy + j * (srh + 3) + (j === 4 ? 12 : 0), tested = FX.service_order.includes(n), isHit = n === 'REQUEST';
      k.rect(hx + 14, y, hw - 14, srh, isHit ? 'rung hit' : tested ? 'rung' : 'rung none', 3, g, { opacity: b });
      k.text(hx + 20, y + srh / 2 + 4, `${v}  ${n}`, isHit ? 'callout' : 'mn', { parent: g, size: 11.5, max: hw - 44, opacity: b });
      if (isHit) k.text(hx + hw - 6, y + srh / 2 + 5, '○', 'ok', { parent: g, anchor: 'end', size: 13, opacity: b });
      if (j === 3) k.text(hx + 20, y + srh + 11, '…', 'small', { parent: g, size: 11, opacity: b });
    });
    const gy = sy + svc.length * (srh + 3) + (nar ? 20 : 34);
    k.rect(hx, gy, hw, nar ? 32 : 40, 'reg os hot', 6, g, { opacity: c });
    k.text(hx + 8, gy + (nar ? 20 : 25), nar ? 'gateway.request' : `request_gateway.request(pid, ${X.r6})`, 'mn', { parent: g, size: nar ? 11.5 : 12.5, max: hw - 14, opacity: c });
    if (!nar) cap(k, g, hx, gy + 66, 'MyOS のコードが、カーネルの中で走る', 'callout', { size: 12.5 * z, max: hw, opacity: c });
  },

  // §5: why the kernel checks; the walk it does by hand; the bytes it copies; the title into the gateway's buffer
  copy(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    if (s === 0) {
      // the Editor's directory maps the kernel too: two doors, one the Editor may name
      k.text(pad, pad + 16, 'Editor のページ表が写すもの', 'h', { parent: g, size: 13 * z, max: W });
      const segs = [['カーネル（RAM・MMIO・VRAM）', 'U = 0', 'blk kern', 0x00000000], ['Editor のコードとデータ', 'U = 1', 'blk user', 0x40000000], ['Editor のスタック', 'U = 1', 'blk user', 0x7FFFC000]];
      const top = pad + 34, sh = nar ? 54 : 74, gap = nar ? 10 : 16, sw = nar ? W * 0.6 : Math.min(W * 0.58, 380);
      segs.forEach(([l, uflag, cls, a0], j) => {
        const y = top + j * (sh + gap);
        k.rect(pad, y, sw, sh, cls, 6, g);
        k.text(pad + 10, y + 19, l, 'h', { parent: g, size: 12, max: sw - 60 });
        k.text(pad + 10, y + 38, `${H8(a0)}〜`, 'addr', { parent: g, size: 11 });
        k.text(pad + sw - 10, y + 19, uflag, j ? 'ok' : 'bad-t', { parent: g, anchor: 'end', size: 12 });
      });
      const ax = pad + sw + (nar ? 10 : 22), aw = k.w - pad - ax, a = appear(u, 0.1, 0.5), b = appear(u, 0.5, 0.9);
      const y2 = top + 2 * (sh + gap) + sh / 2, y0 = top + sh / 2;
      k.arrow(ax + 6, y2, pad + sw + 4, y2, 'arrow', k.g('', g, { opacity: a }));
      k.text(ax + 8, y2 - 9, `r6 ${X.r6}`, 'hexv on', { parent: g, size: nar ? 11 : 12.5, max: aw - 8, opacity: a });
      k.text(ax + 8, y2 + 12, 'Editor の番地：通す', 'small', { parent: g, size: 11, max: aw - 8, opacity: a });
      k.path(`M${ax + 6},${y0} L${pad + sw + 6},${y0}`, 'path bad', g, { opacity: b });
      k.text(ax + 8, y0 - 9, `もし ${X.bad2} なら`, 'bad-t', { parent: g, size: nar ? 11 : 12, max: aw - 8, opacity: b });
      k.text(ax + 8, y0 + 12, nar ? 'カーネルの番地' : 'カーネルモードなら読めてしまう', 'small', { parent: g, size: 11, max: aw - 8, opacity: b });
      if (!nar) {
        const ny = top + 3 * (sh + gap) + 18;
        k.text(pad, ny, 'MMU が U を見るのは、ユーザーモードの命令だけ（6 章）', 'small', { parent: g, size: 12, max: W });
        k.text(pad, ny + 22, 'syscall の中はカーネルモードなので、U = 0 のページにも届く', 'small', { parent: g, size: 12, max: W });
      }
      cap(k, g, pad, k.h - (nar ? 6 : 14), 'だから user_access が、アプリの表で U を確かめる', 'callout', { size: (nar ? 12 : 13) * z, max: W });
      return;
    }
    if (s === 1) {
      // the walk the kernel does with mem.read_word, on the Editor's own table
      k.text(pad, pad + 16, `check：${X.r6} を Editor の表で引く`, 'h', { parent: g, size: 13 * z, max: W });
      const fy = pad + 34;
      fields(k, g, pad, fy, W, DV.request, [[10, 'op', `${V.pdi} 番`], [10, 'ra', `${V.pti} 番`], [12, 'im', `位置 ${HX(DV.request & 0xFFF)}`]], { h: nar ? 14 : 18 });
      const steps = [['PDBR（Editor の表）', X.pdbr, ''], [`ディレクトリ ${V.pdi} 番（${H8(ED.pdbr + (DV.request >>> 22) * 4)}）`, X.pde, 'V・W・U'],
        [`表 ${V.pti} 番（${H8((ED.pde & 0xFFFFF000) + ((DV.request >>> 12) & 0x3FF) * 4)}）`, X.pte, 'V・W・U・A・D'], ['物理ページ', X.frame, 'U が 1：通る']];
      const by = fy + (nar ? 40 : 56), bh = nar ? 40 : clamp((k.h - by - 120) / 4 - 14, 50, 80), gap = nar ? 6 : 14;
      steps.forEach(([l, v, fl], j) => {
        const y = by + j * (bh + gap), gg = k.g('', g, { opacity: appear(u, j * 0.22, j * 0.22 + 0.2) });
        k.rect(pad, y, W, bh, j === 3 ? 'reg hot' : 'reg', 6, gg);
        k.text(pad + 10, y + (nar ? 15 : 19), l, 'lbl', { parent: gg, size: 11.5, max: W * 0.66 });
        k.text(pad + 10, y + bh - (nar ? 8 : 12), v, 'hexv', { parent: gg, size: nar ? 12 : 15 });
        if (fl) k.text(pad + W - 10, y + bh - (nar ? 8 : 12), fl, j === 3 ? 'ok' : 'small', { parent: gg, anchor: 'end', size: 11.5 });
        if (j) k.arrow(pad + 30, y - gap + 1, pad + 30, y - 1, 'arrow', gg);
      });
      if (!nar) cap(k, g, pad, by + 4 * (bh + gap) + 14, `check ${nf(V.checkLen)} 命令（get_pdbr、user_range_has_flags、user_mapping）`, 'callout', { size: 12.5 * z, max: W });
      return;
    }
    if (s === 2) {
      // 60 bytes from the Editor's page to the kernel's words[15], a byte at a time; four words to a row
      const n = reqBytes, cols = 16, rows = Math.ceil(n / cols), cell = Math.min(W / cols, nar ? 22 : 36);
      const done = REDUCED ? n : Math.floor(appear(u, 0.05, 0.92) * n);
      const ly = pad + 40, gapY = nar ? 30 : 64, ry = ly + rows * cell + gapY;
      k.text(pad, pad + 16, nar ? `物理 ${X.reqPa} から` : `Editor のページ（物理 ${X.reqPa} から ${n} バイト）`, 'h', { parent: g, size: 12.5 * z, max: W });
      k.text(pad, ry - (nar ? 8 : 12), nar ? 'カーネルの words[15] へ' : 'カーネルスタックの words[15] へ', 'h', { parent: g, size: 12.5 * z, max: W });
      for (let i = 0; i < n; i++) {
        const cx = pad + (i % cols) * cell, cy = Math.floor(i / cols) * cell;
        k.rect(cx, ly + cy, cell - 2, cell - 2, i === done ? 'word on' : 'blk req', 2, g);
        k.rect(cx, ry + cy, cell - 2, cell - 2, i < done ? 'blk req' : 'cell', 2, g);
      }
      if (!nar) WORD_NAMES.forEach((name, w) => {
        const i = w * 4, cx = pad + (i % cols) * cell, cy = ry + Math.floor(i / cols) * cell, on = i < done;
        k.text(cx + 2 * cell - 1, cy + cell / 2 + 4, name, on ? 'mn' : 'axis-t', { parent: g, anchor: 'middle', size: 11, max: 4 * cell - 8 });
      });
      if (done < n && !REDUCED) {
        const fx = pad + (done % cols) * cell + cell / 2, fy = ly + Math.floor(done / cols) * cell + cell / 2;
        const ty = ry + Math.floor(done / cols) * cell + cell / 2;
        k.arrow(fx, fy + cell / 2, fx, ty - cell / 2 - 2, 'arrow', g);
      }
      const yb = ry + rows * cell + 24;
      cap(k, g, pad, yb, `${nf(done)} / ${n} バイト`, 'callout', { size: 13 * z, max: W });
      cap(k, g, pad, yb + 22, `ループ ${nf(V.bytesLen)} 命令：1 バイト ${V.perByte} 命令ほど`, 'small', { size: 12, max: W });
      if (!nar) cap(k, g, pad, yb + 44, '物理番地は、カーネルの表でもそのまま同じ番地（6 章 7 節）', 'small', { size: 11.5, max: W });
      return;
    }
    // s3: the title's bytes into the gateway's buffer
    const chars = [...title], n = chars.length, cell = Math.min(W / n, nar ? 20 : 34), ch = cell * 1.3;
    const done = REDUCED ? n : Math.floor(appear(u, 0.05, 0.9) * n);
    const ly = pad + 46, ry = ly + ch + (nar ? 70 : 120);
    k.text(pad, pad + 16, nar ? `s0 ${X.titleVa}` : `s0：Editor の ${X.titleVa}（物理 ${H8((ED.pte & 0xFFFFF000) | (ED.title_va & 0xFFF))}）`, 'h', { parent: g, size: 12.5 * z, max: W });
    k.text(pad, ry - 12, nar ? `受け皿 ${X.s0Buf}` : `ゲートウェイの受け皿 ${X.s0Buf}（カーネルのヒープ）`, 'h', { parent: g, size: 12.5 * z, max: W });
    chars.forEach((c, i) => {
      const x = pad + i * cell;
      k.rect(x, ly, cell - 2, ch, 'blk user', 3, g);
      k.text(x + (cell - 2) / 2, ly + ch / 2 + 4.5, c === ' ' ? '␣' : c, 'chr', { parent: g, anchor: 'middle', size: nar ? 11 : 15 });
      k.rect(x, ry, cell - 2, ch, i < done ? 'blk os' : 'cell', 3, g);
      if (i < done) k.text(x + (cell - 2) / 2, ry + ch / 2 + 4.5, c === ' ' ? '␣' : c, 'chr', { parent: g, anchor: 'middle', size: nar ? 11 : 15 });
    });
    if (!nar) k.text(pad, ly + ch + 34, `copy_in_view → copy_from → check（U）→ copy：${titleLen} バイト`, 'small', { parent: g, size: 12, max: W });
    if (done < n && !REDUCED) { const x = pad + done * cell + cell / 2; k.arrow(x, ly + ch + (nar ? 6 : 46), x, ry - 22, 'arrow', g); }
    const yb = ry + ch + 30;
    cap(k, g, pad, yb, `${titleLen} バイトを写す。s1 は長さ 0：写さない`, 'callout', { size: 12.5 * z, max: W });
    if (!nar) cap(k, g, pad, yb + 22, 'Request の s0・s1 は受け皿の番地に書き換わる', 'small', { size: 12, max: W });
  },

  // §6: queued; the answer written into the frame; the frame popped back into the registers; value stored
  ret(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    if (s === 0) {
      k.text(pad, pad + 16, '要求を置いて、答えを決める', 'h', { parent: g, size: 13 * z, max: W });
      const boxes = [['request_gateway.request', '写した要求を', 'reg os'], ['request_channel.submit', '要求の通り道に置く（8 章）', 'reg os'], ['notify_armed', 'コンポジタに知らせる', 'reg'],
        ['handle → Ok(1)', 'user_access.refused() は無し', 'reg kern'], ['答え', '状態 Ok（0）・値 1', 'reg kern hot']];
      const bh = nar ? 38 : clamp((k.h - 150) / 5 - 16, 50, 84), gap = nar ? 8 : 16, bw = nar ? W : Math.min(W, 440);
      boxes.forEach(([a, b, cls], j) => {
        const y = pad + 32 + j * (bh + gap), gg = k.g('', g, { opacity: appear(u, j * 0.18, j * 0.18 + 0.2) });
        k.rect(pad, y, bw, bh, cls, 6, gg);
        k.text(pad + 10, y + (nar ? 16 : 24), a, 'mn', { parent: gg, size: nar ? 11.5 : 13.5, max: bw - 20 });
        k.text(pad + 10, y + bh - (nar ? 7 : 14), b, 'small', { parent: gg, size: 11.5, max: bw - 20 });
        if (j) k.arrow(pad + 26, y - gap + 1, pad + 26, y - 1, 'arrow', gg);
      });
      return;
    }
    // the frame at the left, the registers in the middle, the Editor's word at the right
    const fw = nar ? W * 0.5 : Math.min(W * 0.4, 250), fx = pad, top = pad + 30, rh = clamp((k.h - top - (nar ? 26 : 70)) / 16, 11, 30);
    k.text(fx, pad + 16, `枠 ${X.frameAt}`, 'h', { parent: g, size: 12.5 * z, max: fw });
    const answered = s > 1 || appear(u, 0.25, 0.75) > 0.5;
    const val = (n) => (n === 'r1' ? (answered ? 0 : SYS.OS_CALL) : n === 'r2' ? (answered ? 1 : REQ_FRAME.r2) : REQ_FRAME[n]);
    const popped = s === 2 ? (REDUCED ? 13 : appear(u, 0.05, 0.85) * 13) : s > 2 ? 13 : 0;
    const popOrder = ['r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1', 'r0', 'bp', 'lr'];
    ROWS.forEach((n, j) => {
      const y = top + j * rh, pi = popOrder.indexOf(n), skip = pi < 0 && !['SR', 'PC'].includes(n);
      const gone = pi >= 0 ? popped > pi + 1 : skip ? popped > 11 : popped > 12;
      const fresh = (n === 'r1' || n === 'r2') && s === 1 && answered;
      k.rect(fx, y, fw, rh - 2, gone ? 'word skip' : fresh ? 'word new' : n === 'r1' || n === 'r2' ? 'word arg' : 'word', 3, g);
      k.text(fx + 6, y + rh / 2 + 3.5, `+${OFF[n]}`, 'addr', { parent: g, size: 11 });
      k.text(fx + (nar ? 34 : 42), y + rh / 2 + 4, n, 'mn', { parent: g, size: rh > 18 ? 12 : 11 });
      if (skip && s === 2 && !nar) k.text(fx + fw - 6, y + rh / 2 + 4, '飛ばす', 'small', { parent: g, anchor: 'end', size: 11 });
      else if (!gone) k.text(fx + fw - 6, y + rh / 2 + 4, fmtWord(n, val(n)), fresh ? 'hexv on' : 'hexv', { parent: g, anchor: 'end', size: rh > 18 ? 12 : 11, max: fw - (nar ? 60 : 70) });
    });
    if (s === 1) {
      const y1 = top + ROWS.indexOf('r1') * rh, a = appear(u, 0.25, 0.75), tx = fx + fw + (nar ? 10 : 24), tw = k.w - pad - tx;
      k.rect(tx, y1 - 8, tw, nar ? 46 : 60, 'reg kern hot', 6, g, { opacity: a });
      k.text(tx + 8, y1 + 10, 'set_syscall_return', 'mn', { parent: g, size: nar ? 11 : 12.5, max: tw - 14, opacity: a });
      k.text(tx + 8, y1 + (nar ? 30 : 38), '+24 ← 0（Ok）、+20 ← 1', 'small', { parent: g, size: 11.5, max: tw - 14, opacity: a });
      k.arrow(tx - 2, y1 + 6, fx + fw + 2, y1 + rh / 2, 'arrow', k.g('', g, { opacity: a }));
      cap(k, g, pad, k.h - (nar ? 6 : 16), '答えは枠に書く。iret のときにレジスタへ戻る', 'callout', { size: (nar ? 12 : 13) * z, max: W });
      return;
    }
    // the registers, as they come back
    const rx = fx + fw + (nar ? 10 : 30), rw = nar ? k.w - pad - rx : Math.min(W * 0.32, 210), rrh = nar ? 22 : 34;
    const regs = [['r1', popped > 7 ? '0' : '', 'hot'], ['r2', popped > 6 ? '1' : '', 'hot'], ['SR', popped > 12 ? X.sr : '', ''], ['PC', popped > 12 ? X.pcNext : '', ''],
      ['SP', popped > 12 ? X.sp : X.frameSp, popped > 12 ? 'hot user' : ''], ['KERNEL_SP', popped > 12 ? X.kstackTop : X.sp, '']];
    regs.forEach(([n, v, hot], j) => regBox(k, g, rx, top + j * (rrh + 6), rw, rrh, n, v, v && hot ? hot : '', { row: true, size: nar ? 11.5 : 13 }));
    if (s === 2) {
      cap(k, g, pad, k.h - (nar ? 6 : 16), popped > 12 ? 'iret：SP と KERNEL_SP を入れ替えて Editor へ' : 'irq_resume：r7〜r0、bp、lr を戻す', 'callout', { size: (nar ? 12 : 13) * z, max: W });
      return;
    }
    // s3: store r7, r2 into the Editor's value
    const a = appear(u, 0.2, 0.7);
    if (nar) {
      const y = top + 6 * (rrh + 6) + 6;
      regBox(k, g, rx, y, rw, rrh + 8, `value ${H8(DV.value)}`, a > 0.5 ? '1' : '0', a > 0.5 ? 'hot user' : 'user', { row: true, size: 12 });
      cap(k, g, pad, k.h - 6, 'store r7, r2 → Ok(1)', 'callout', { size: 12 });
      return;
    }
    const ux = rx + rw + 26, uw = k.w - pad - ux;
    k.text(ux, pad + 16, 'Editor のスタック', 'h', { parent: g, size: 12.5 * z, max: uw });
    k.rect(ux, top, uw, 64, `word${a > 0.5 ? ' new' : ''}`, 4, g);
    k.text(ux + 8, top + 18, H8(DV.value), 'addr', { parent: g, size: 11, max: uw - 12 });
    k.text(ux + 8, top + 48, `value = ${a > 0.5 ? 1 : 0}`, 'hexv', { parent: g, size: 14, max: uw - 12 });
    k.arrow(rx + rw + 2, top + 1.5 * rrh + 6, ux - 2, top + 32, 'arrow', k.g('', g, { opacity: a }));
    const words = ED.stubs.os_call.words, wy = top + 90;
    words.forEach((w, j) => {
      const y = wy + j * 26, on = j === 2 + (u > 0.75 ? 1 : 0);
      k.rect(ux, y, uw, 22, `word${on ? ' on' : ''}`, 3, g);
      k.text(ux + 8, y + 15.5, decode(w), 'mn', { parent: g, size: 12, max: uw - 30 });
    });
    k.text(ux, wy + 4 * 26 + 20, 'r1 の 0 → Ok(1)', 'callout', { parent: g, size: 12.5, max: uw });
    cap(k, g, pad, k.h - 16, `入口から iret まで ${nf(reqLen)} 命令。r1 ${X.r1Change}、r2 ${X.r2Change}`, 'callout', { size: 12.5 * z, max: W });
  },

  // §7: the wait on a broken time line (the start and the end of it near, the server's long stretch squeezed between);
  // the parked frame's words and the Editor's row in the thread table as the wait goes on
  park(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    const segs = [[reply1At - 800, waitSwitch + 1500, 0.34], [waitSwitch + 1500, notifyAt - 1500, 0.16], [notifyAt - 1500, reply2End + 900, 0.50]];
    const Xt = (i) => { let x = pad; for (const [a, b, f] of segs) { const w = f * W; if (i <= b) return x + ((clamp(i, a, b) - a) / (b - a)) * w; x += w; } return pad + W; };
    const windows = [[reply1At - 800, waitAt + 600], [waitAt, waitSwitch + 1400], [notifyAt - 1400, notifyAt + 2600], [tick.at - 200, reply2End + 900]];
    const [wa, wb] = windows[s], cur = REDUCED ? wb : k.lerp(wa, wb, appear(u, 0.05, 0.95));
    const top = pad + 28, lh = nar ? 22 : 34, l0 = top + (nar ? 16 : 34), l1 = l0 + lh + (nar ? 34 : 40);
    k.text(pad, pad + 16, nar ? 'REPLY を待った 1 回' : `Editor が返事を待った 1 回（${nf(reply1At)}〜${nf(reply2End)} 命令目）`, 'h', { parent: g, size: 12.5 * z, max: W });
    // the lanes and who had the CPU
    [[l0, 3, 'Editor の席'], [l1, 0, 'コンポジタの席']].forEach(([y, t, name]) => {
      k.rect(pad, y, W, lh, 'lane', 3, g);
      for (const [a, b, who] of F.bands) {
        if (who !== t || b < segs[0][0] || a > segs[2][1]) continue;
        const x0 = Xt(Math.max(a, segs[0][0])), x1 = Xt(Math.min(b, segs[2][1], cur));
        if (x1 > x0) k.rect(x0, y, x1 - x0, lh, t === 3 ? 'band-user' : 'band-os', 0, g);
      }
      k.text(pad + 4, y - 5, name, 'small', { parent: g, size: 11.5 });
    });
    // the break in the time line, across both lanes, with what happened there between them
    const bx0 = Xt(segs[1][0]), bx1 = Xt(segs[1][1]);
    for (const bx of [bx0, bx1]) k.path(`M${bx - 4},${l0 - 4} l8,8 M${bx - 4},${l1 + lh - 4} l8,8`, 'path dim', g);
    if (!nar) k.text((bx0 + bx1) / 2, l0 + lh + 16, '要求の処理（8 章）', 'small', { parent: g, anchor: 'middle', size: 11, max: bx1 - bx0 + 30 });
    // the Editor's syscalls on its lane
    const calls = [[reply1At, reply1End, 'REPLY'], [waitAt, waitSwitch, 'WAIT'], [reply2At, reply2End, 'REPLY']];
    calls.forEach(([a, b, l], j) => {
      if (a > cur) return;
      const x0 = Xt(a), x1 = Xt(Math.min(b, cur));
      k.rect(x0, l0 + 4, Math.max(3, x1 - x0), lh - 8, 'band-kern', 2, g);
      if (!nar || j === 1) k.text(x0 + 1, l0 + lh + (nar ? 13 : 16), l, 'callout', { parent: g, size: 11, anchor: 'start', max: j === 0 ? Xt(waitAt) - x0 - 4 : 80 });
    });
    // the marks: notify from the server's lane, the timer, the store when the Editor runs again
    const marks = [[notifyAt, 'notify', 'mark os', l1 + lh + 15, 'start'], [tick.at, 'タイマー', 'mark', l1 + lh + 15, 'end'], [resumeAt, 'store r6, r2', 'mark', l0 - 5, 'end']];
    marks.forEach(([i, l, cls, ty, anchor], j) => {
      if (i > cur) return;
      const x = Xt(i);
      k.line(x, l0 - 2, x, l1 + lh + 2, cls, g);
      if (!nar || j === 0) k.text(x + (anchor === 'start' ? 4 : -4), ty, l, 'small', { parent: g, size: 11, anchor });
    });
    if (cur >= notifyAt) k.arrow(Xt(notifyAt) + 1, l1 - 2, Xt(notifyAt) + 1, l0 + lh + 4, 'arrow', g);
    k.line(Xt(cur), top + 6, Xt(cur), l1 + lh + 4, 'tick', g);
    // the parked frame and the Editor's row of the thread table
    const fy = l1 + lh + (nar ? 34 : 64), fw = nar ? W : Math.min(W * 0.5, 300);
    const afterSet = cur >= waitAt + one(WT, 'irq_frame.set_syscall_return').b, afterNotify = cur >= notifyAt + 10, back = cur >= resumeAt;
    const r1 = afterSet ? 0 : SYS.WAIT_NOTIFICATION, r2 = afterNotify ? SIGNAL.REPLY : WAIT.regs.r2 ? WAIT.regs.r2[0] : 0;
    k.text(pad, fy - 10, nar ? `枠 ${X.frameAt}` : `Editor の枠 ${X.frameAt}（眠るあいだ残るもの）`, 'h', { parent: g, size: 12 * z, max: nar ? W : fw + 60 });
    const rows = nar ? [['+24 r1', r1, afterSet && !afterNotify], ['+20 r2', r2, afterNotify && !back]]
      : [['+60 PC', H8(waitNext), false], ['+24 r1', r1, afterSet && !afterNotify], ['+20 r2', r2, afterNotify && !back], ['+8 r5', WTRAP ? String(WTRAP.r5) : '', false], ['+4 r6', X.notifAddr, false]];
    const frh = nar ? 26 : 32;
    rows.forEach(([l, v, hot], j) => {
      const x = nar ? pad + j * (W / 2 + 2) : pad, y = nar ? fy : fy + j * (frh + 5), w = nar ? W / 2 - 2 : fw;
      regBox(k, g, x, y, w, frh, l, cur < waitAt ? '' : String(v), hot ? 'hot kern' : 'kern', { row: true, size: 13 });
    });
    const state = cur < waitAt + one(WT, 'thread.block_notification').b ? ['Running', 'run'] : cur < notifyAt + 10 ? ['Blocked（REPLY を待つ）', 'wait'] : cur < switchBack ? ['Runnable', 'ready'] : ['Running', 'run'];
    if (nar) {
      const sy = fy + 34;
      k.text(pad, sy + 15.5, 'Editor の行', 'small', { parent: g, size: 11.5 });
      stateChip(k, g, pad + 80, sy, 170, state[0], state[1]);
    } else {
      const tx = pad + fw + 24, tw = k.w - pad - tx, T = C.first.tcb;
      k.text(tx, fy - 10, 'Editor の行（スレッドの表）', 'h', { parent: g, size: 12 * z, max: tw });
      stateChip(k, g, tx, fy, Math.min(tw, 200), state[0], state[1]);
      [['待つ印', `${T.wait_mask}（REPLY）`], ['saved_kernel_sp', H8(T.saved_kernel_sp)], ['saved_user_sp', H8(T.saved_user_sp)]].forEach(([l, v], j) => {
        k.text(tx, fy + 50 + j * 24, l, 'small', { parent: g, size: 11.5, max: tw * 0.5 });
        k.text(tx + tw, fy + 50 + j * 24, v, 'hexv', { parent: g, anchor: 'end', size: 12, max: tw * 0.5 });
      });
      k.text(tx, fy + 50 + 3 * 24 + 4, '止めた機械で読んだ値', 'small', { parent: g, size: 11, max: tw });
      if (back) k.text(pad, fy + rows.length * (frh + 5) + 24, `store r6, r2：notification（${X.notifAddr}）= ${SIGNAL.REPLY}`, 'hexv on', { parent: g, size: 13, max: W });
    }
    const say = [`REPLY は空：印を構えて 0。wait_for(${V.replyBit}) へ`, `枠に Ok と 0 を書いて Blocked。${nf(V.parkLen)} 命令でコンポジタへ`,
      `${nf(notifyAt)} 命令目：notify が枠に ${V.replyBit} を書く`, 'タイマー → iret → store r6, r2 → もう一度 REPLY'][s];
    cap(k, g, pad, k.h - (nar ? 4 : 12), say, 'callout', { size: (nar ? 11.5 : 13) * z, max: W });
  },

  // §8: sc's syscalls along the path; each stops where the kernel turned it back
  errors(k, g, s, u) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    const gates = nar ? ['命令', '番号', '番地', '仕事'] : ['syscall 命令', '番号で振り分け', '番地を確かめる', 'サービス'];
    const lanes = [[SC_99, '99', 1, '番号が無い', 'bad'], [SC_NO, nar ? '0x5000…' : X.bad1, 2, '項目が無い', 'bad'], [SC_K, nar ? '0x0010…' : X.bad2, 2, 'U が 0', 'bad'], [SC_OK, nar ? 'LogArgs' : '自分の LogArgs', 4, '', 'ok']];
    const showN = [1, 2, 4][s];
    const lx = pad + (nar ? 54 : 110), gw = nar ? ((k.w - pad - lx) * 0.6) / gates.length : (k.w - pad - lx) / (gates.length + 1.25), top = pad + 40;
    k.text(pad, pad + 16, nar ? 'sc の syscall はどこで返されたか' : 'sc の syscall 1 回が、どこで返されたか', 'h', { parent: g, size: 13 * z, max: W });
    gates.forEach((l, j) => k.text(lx + j * gw + gw / 2, top - 6, l, 'small', { parent: g, anchor: 'middle', size: 11, max: gw - 4 }));
    const rx = lx + gates.length * gw + 4, rw = k.w - pad - rx;
    k.text(rx + rw / 2, top - 6, '答え', 'small', { parent: g, anchor: 'middle', size: 11 });
    const lh = nar ? 44 : 70, lg = nar ? 6 : 14;
    lanes.slice(0, showN).forEach(([run, label, stop, why, kind], j) => {
      const y = top + j * (lh + lg), cur = (s < 2 && j === showN - 1) || (s === 2 && j >= 2);
      const gg = k.g('', g, { opacity: cur ? 1 : 0.5 });
      k.text(pad, y + lh / 2 - (nar ? 2 : 6), label, 'hexv', { parent: gg, size: nar ? 11 : 12.5, max: lx - pad - 6 });
      if (!nar) k.text(pad, y + lh / 2 + 12, run && run.number === 10 ? 'OS_CALL の LOG' : 'syscall 99', 'small', { parent: gg, size: 11, max: lx - pad - 6 });
      gates.forEach((_, gi) => {
        const x = lx + gi * gw + 3, stopHere = gi === stop && kind === 'bad', past = gi > stop && kind === 'bad';
        k.rect(x, y + 6, gw - 6, lh - 12, `gate${stopHere ? ' stop' : !past ? ' pass' : ''}`, 6, gg, { opacity: past ? 0.35 : 1 });
        if (stopHere && !nar) k.text(x + (gw - 6) / 2, y + lh - 14, why, 'bad-t', { parent: gg, anchor: 'middle', size: 11, max: gw - 10 });
      });
      const p = cur && !REDUCED ? appear(u, 0.05, 0.75) : 1, end = kind === 'ok' ? gates.length - 0.5 : stop;
      k.circle(k.lerp(lx + 12, lx + end * gw + gw / 2, p), y + (nar ? lh / 2 : lh / 2 - 8), nar ? 7 : 9, `tok ${kind === 'ok' ? 'user' : 'bad'}`, gg);
      if (p > 0.95) {
        k.rect(rx, y + 6, rw, lh - 12, `chip ${kind}`, 6, gg);
        const parts = (run ? termLine(run) : '?').split(', ');
        parts.forEach((t, pi) => k.text(rx + 6, y + 6 + (lh - 12) / 2 + (pi - (parts.length - 1) / 2) * 15 + 4, t, 'mn', { parent: gg, size: 11, max: rw - 10 }));
      }
    });
    if (s === 2) {
      const y = top + 4 * (lh + lg) + (nar ? 2 : 14);
      if (!nar) {
        k.text(pad, y + 4, `6 章の peek：${X.bad2} を自分で読む`, 'small', { parent: g, size: 12, max: W });
        k.text(pad, y + 24, 'MMU が止め、特権違反でプロセスを終わらされた', 'bad-t', { parent: g, size: 12, max: W });
        k.text(pad, y + 52, `LOG が通ると、カーネルの記録に「${X.scLog}」`, 'small', { parent: g, size: 12, max: W });
      } else cap(k, g, pad, k.h - 4, '自分で読めば特権違反（6 章）', 'bad-t', { size: 11.5 });
    } else if (!nar) {
      const y = top + showN * (lh + lg) + 10;
      cap(k, g, pad, y + 6, s === 0 ? `どの if にも当たらない：r1 = UnknownSyscall（${V.stUnknown}）` : `user_access が断る：r1 = BadAddress（${V.stBad}）、r2 = 断った番地`, 'callout', { size: 12.5 * z, max: W, opacity: appear(u, 0.7, 1) });
    }
  },

  // §9 and §10: the REQUEST's instructions, a hundred to a square; the run's syscalls on the Editor's line
  cost(k, g, s, u, sec) {
    const pad = 16, z = fitZ(k), nar = isNarrow(k), W = k.w - 2 * pad;
    const KIND = (x) => (x.syscall === 'WAIT_NOTIFICATION' ? 'WAIT' : x.service);
    const KCLS = { POLL: 'ph-pdbr', REQUEST: 'ph-answer', REPLY: 'ph-walk', WAIT: 'band-kern' };
    if (sec === 's9' && s === 1) {
      // the Editor's line: who had the CPU, its syscalls as bars by kind, the share, the list
      const lo = 190000, hi = 530000, Xt = (i) => pad + ((i - lo) / (hi - lo)) * W, top = pad + 40, bh = nar ? 80 : 150;
      k.text(pad, pad + 16, `x の 1 回の Editor の syscall ${V.nSys} 回`, 'h', { parent: g, size: 13 * z, max: W });
      Object.entries(KCLS).forEach(([n, cls], j) => { const x = pad + j * (nar ? 88 : 110); k.rect(x, top - 8, 11, 11, cls, 2, g); k.text(x + 16, top + 2, n, 'small', { parent: g, size: 11 }); });
      const base = top + 14 + bh, big = Math.max(...SYSC.map((x) => x.own));
      k.line(pad, base, pad + W, base, 'tl', g);
      for (const [a, b, t] of F.bands) {
        if (t !== 3 || b < lo || a > hi) continue;
        k.rect(Xt(Math.max(a, lo)), base + 4, Xt(Math.min(b, hi)) - Xt(Math.max(a, lo)), 8, 'band-user', 2, g);
      }
      const p = REDUCED ? 1 : appear(u, 0, 0.9);
      SYSC.forEach((x, j) => {
        if (j / SYSC.length > p) return;
        const h = (x.own / big) * (bh - 10), xx = Xt(x.at);
        k.rect(xx - (nar ? 3 : 4.5), base - h, nar ? 6 : 9, h, KCLS[KIND(x)], 2, g);
      });
      for (let i = 200000; i <= hi; i += 100000) k.text(Xt(i), base + 28, nf(i), 'axis-t', { parent: g, anchor: 'middle', size: 11 });
      // the share of the Editor's seat
      const sy = base + (nar ? 46 : 58), parts = [[V.edSys, 'band-kern', 'syscall の中'], [V.edOwn, 'band-user', 'Editor 自身'], [V.edTimer, 'band-idle', '']];
      k.text(pad, sy, `Editor の席 ${nf(V.edBand)} 命令`, 'h', { parent: g, size: 12.5 * z, max: W });
      let x = pad;
      parts.forEach(([n, cls, l]) => {
        const w = (n / V.edBand) * W;
        k.rect(x, sy + 10, Math.max(2, w - 2), nar ? 18 : 24, cls, 3, g);
        if (l && w > 90) k.text(x + 6, sy + 10 + (nar ? 13 : 16.5), `${l} ${nf(n)}`, 'onink', { parent: g, size: 11, max: w - 10 });
        x += w;
      });
      if (nar) return;
      cap(k, g, pad, sy + 56, `${V.edSysPct} が syscall の中（カーネルと OS のコード）`, 'callout', { size: 13 * z, max: W });
      // the twelve, with where each began and what it took
      const ly = sy + 84, colW = W / 2, rows = Math.ceil(SYSC.length / 2), lh = clamp((k.h - ly - 16) / rows, 16, 22);
      SYSC.forEach((x2, j) => {
        const cx = pad + Math.floor(j / rows) * colW, cy = ly + (j % rows) * lh;
        k.rect(cx, cy - 9, 10, 10, KCLS[KIND(x2)], 2, g);
        k.text(cx + 16, cy, `${nf(x2.at)}　${KIND(x2)}`, 'mn', { parent: g, size: 11, max: colW * 0.62 });
        k.text(cx + colW - 14, cy, nf(x2.own), 'mn', { parent: g, anchor: 'end', size: 11 });
      });
      return;
    }
    // the waffle
    const cells = Math.ceil(reqLen / 100), cols = nar ? 25 : 20, rows = Math.ceil(cells / cols);
    const legendH = nar ? 0 : 4 * 22 + 20, cell = Math.floor(Math.min(W / cols, (k.h - pad - 46 - legendH - (nar ? 40 : 60)) / rows));
    const gx = pad, gy = pad + 34, fill = sec === 's9' && !REDUCED ? appear(u, 0, 0.92) * cells : cells;
    k.text(pad, pad + 16, `REQUEST の ${nf(reqLen)} 命令（1 マス 100 命令）`, 'h', { parent: g, size: 13 * z, max: W });
    const weak = sec === 's10';
    for (let j = 0; j < cells; j++) {
      const ph = phaseAt(Math.min(reqLen - 1, j * 100 + 50)), x = gx + (j % cols) * cell, y = gy + Math.floor(j / cols) * cell;
      k.rect(x, y, cell - 2, cell - 2, j < fill ? `ph-${ph}` : 'cell', 2, g, { opacity: weak && !['bytes', 'pdbr'].includes(ph) ? 0.35 : 1 });
    }
    const ly = gy + rows * cell + 16;
    if (nar) {
      if (weak) [['bytes', PH.bytes], ['pdbr', PH.pdbr]].forEach(([p, n], j) => { k.rect(pad, ly + j * 18, 11, 11, `ph-${p}`, 2, g); k.text(pad + 16, ly + j * 18 + 10, `${PH_NAME[p]} ${nf(n)}`, 'small', { parent: g, size: 11.5, max: W - 16 }); });
      else cap(k, g, pad, ly + 12, `確かめて写す ${nf(phCopy)}（${V.phCopyPct}）`, 'callout', { size: 12 });
      return;
    }
    PH_ORDER.forEach((p, j) => {
      const x = pad + (j % 2) * (W / 2), y = ly + Math.floor(j / 2) * 22;
      k.rect(x, y, 12, 12, `ph-${p}`, 2, g, { opacity: weak && !['bytes', 'pdbr'].includes(p) ? 0.35 : 1 });
      k.text(x + 18, y + 10.5, `${PH_NAME[p]} ${nf(PH[p])}`, 'small', { parent: g, size: 11.5, max: W / 2 - 24 });
    });
    const cy = ly + 4 * 22 + 18;
    if (weak) cap(k, g, pad, cy, `1 バイトずつ ${nf(PH.bytes)}、get_pdbr ${V.pdbrCalls} 回で ${nf(V.pdbrTotal)}`, 'callout', { size: 13 * z, max: W });
    else cap(k, g, pad, cy, `Editor のメモリを確かめて写す：${nf(phCopy)} 命令（${V.phCopyPct}）`, 'callout', { size: 13 * z, max: W, opacity: appear(u, 0.6, 1) });
  },
};

// no text in a figure under 11px, whatever the panel's size scaled it to
for (const [name, draw] of Object.entries(FIGS)) {
  FIGS[name] = (k, ...rest) => { const t = k.text; k.text = (x, y, str, cls, o = {}) => t(x, y, str, cls, { ...o, size: Math.max(11, o.size || 13) }); return draw(k, ...rest); };
}

// ---- the exercises' output, as record.py captured it running the same commands ----
const putOut = (id, lines) => { const e = document.getElementById(id); if (e) e.textContent = (lines || []).join('\n'); else console.warn(`章: ${id} が無い`); };
putOut('out-trace', EX.trace_head ? [EX.trace_head, '  …', ...EX.trace_lines, '  …'] : null);
putOut('snippet-src', EX.snippet ? ["python3 - <<'EOF'", ...EX.snippet.replace(/\n+$/, '').split('\n'), 'EOF'] : null);
putOut('out-costs', EX.costs);
if (SC_OK) { putOut('sc-stub', SC_OK.stub.replace(/\n+$/, '').split('\n')); putOut('sc-src', SC_OK.source.replace(/\n+$/, '').split('\n')); }
[SC_OK, SC_NO, SC_K, SC_99].forEach((r, j) => putOut(`out-sc${j}`, r ? r.report : null));

// ---- the chapter: the course follows the step being read with these figures ----
const RC = C.recorded;
const drift = RC.shift === 0 ? 'films.json と同じ命令目に始まった' : `films.json より ${nf(Math.abs(RC.shift))} 命令${RC.shift < 0 ? '早く' : '遅く'}始まった`;
const othersRan = (RC.others || []).length ? `この走りでは ${RC.others.map((o) => ({ terminal: 'Terminal' })[o] || o).join('・')} も syscall をした。` : '';
const needed = Object.entries(ED.checks).filter(([k2]) => !k2.includes('optional'));
const kept = Object.entries(ED.checks).find(([k2]) => k2.includes('optional'));
course({
  V, X, FIGS, map: 'MyKernel',
  sources: [
    `命令の数：全体の地図の記録 docs/atlas/pages/whole/data/films.json（${(F.date || '').slice(0, 10)}、${Object.entries(F.sources || {}).map(([k, v]) => `${k.split('/').pop()} ${v}`).join('、')}）。${F.title_text ? `Editor の題が「${F.title_text.before}」から「${F.title_text.after}」に変わった` : ''} x の 1 回で、エミュレータがすべての呼び出しと割り込みを書き出したもの。`,
    `レジスタとメモリ：この章のために同じ場面をもう一度走らせた（${(RC.date || '').slice(0, 10)}、${Object.entries(RC.sources || {}).map(([k, v]) => `${k.split('/').pop()} ${v}`).join('、')}）。Editor の syscall の種類と順番、REQUEST・REPLY の中の呼び出し、WAIT_NOTIFICATION がスレッドを止めるまでの呼び出しは films.json と同じだった（REQUEST は ${drift}。タイマーは時計で鳴るので、走るたびに少しずれる）。${othersRan}MYEMU_IRQ_CHECK で、各 syscall の SP・SR と、r1・r2 の戻る前と後を記録した。`,
    `r6・r7 などの番地：記録した SP ${X.sp} から、build/user/obj/editor の各関数の枠の大きさ（myos_service.call ${ED.frames.call.size}、service_value ${ED.frames.service_value.size}、request ${ED.frames.request.size}、runtime.send ${ED.frames.send.size}、send_text ${ED.frames.send_text.size} バイト）をたどって求めた。止めた機械に残っていた OS_CALL と WAIT_NOTIFICATION の枠で、同じ並びを確かめた（${needed.filter(([, v]) => v).length} / ${needed.length} 項目）。${kept && kept[1] ? 'request() の局所変数 m にも、Request の番地が残っていた。' : ''}メモリは memory.read で ${RC.reads} 回読んだ。`,
    `やってみる：python3 docs/atlas/pages/learn-syscalls/sc.py を ${(EX.sc || []).length} 回（${(EX.sc || []).map((r) => (r.address != null ? `${r.number} ${H8(r.address)}` : `${r.number}`)).join('、')}）、MyProfiler の trace と数える小さなプログラムを 1 回、record.py が走らせた出力。`,
    '作り方：python3 docs/atlas/pages/learn-syscalls/record.py が、これらを走らせてコードと数をこの章の data/chapter.json に書く（2 分ほど）。make atlas がページにする。',
  ],
});
