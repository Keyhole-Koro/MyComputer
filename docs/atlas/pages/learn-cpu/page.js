// 第 2 章「CPU」. The text and its code scroll on the left; the figure on the right stays and shows the step being read.
// Every figure is drawn from the recorded run (data/chapter.json): the machine's first instructions after power-on,
// with the registers and the stack after each one, up to the first character the firmware writes to the serial port.
// include: _course/course.js

// ---- the run ----
const RUN = C.run, FW = C.fw, ISA = C.isa, KER = C.kernel;
const INS = new Map(C.ins.map((i) => [i.n, i]));
const S = (k) => C.states[String(k)];
const H8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(8, '0')}`);
const HX = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase()}`);
const RN = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'pc', 'sp', 'bp', 'sr', 'lr'];
const OPS = new Map(ISA.ops.map(([name, code, mn, bits]) => [code, { name, code, mn, bits }]));
const sx = (v, bits) => (v & (1 << (bits - 1)) ? v - 2 ** bits : v);
const first = (pred, from = 1) => C.ins.find((i) => i.n >= from && pred(i)) || null;
const b01 = (f) => (f ? '1' : '0');
const regsOf = (st) => [...st.r, st.pc, st.sp, st.bp, st.sr, st.lr];
const signed = (x) => (x < 0 ? `−${HX(-x)}` : HX(x));
// an instruction as the trace names it, with its operands read from the word
function asm(i) {
  if (!i) return '';
  const o = OPS.get(i.w >>> 26), bits = o ? o.bits : 16, op = i.op;
  if (bits === 26) return op === 'CALL' || op.startsWith('J') ? `${op} ${HX(i.pc + sx(i.imm, 26))}` : op;
  if (op === 'HALT') return op;
  if (bits === 21) return `${op} ${RN[i.r1]}, ${op === 'ADDIS' || op === 'MOVIS' ? (sx(i.imm, 21) < 0 ? `−${-sx(i.imm, 21)}` : HX(i.imm)) : HX(i.imm)}`;
  if (op === 'PUSH' || op === 'POP' || op === 'SHL' || op === 'SHR') return `${op} ${RN[i.r1]}`;
  return `${op} ${RN[i.r1]}, ${RN[i.r2]}`;
}
// what an instruction is doing, for the chapter's last figure
function kindOf(i) {
  const op = i.op;
  if (op === 'CALL' || (op === 'MOV' && i.r1 === 8)) return 'call';
  if ((op === 'PUSH' || op === 'POP') && (i.r1 === 12 || i.r1 === 10)) return 'frame';
  if ((op === 'MOV' && i.r1 === 10 && i.r2 === 9) || (op === 'MOV' && i.r1 === 9 && i.r2 === 10) || (op === 'ADDIS' && i.r1 === 9)) return 'frame';
  if (op === 'LUI' || op === 'MOVI' || (op === 'ADDIS' && i.part === 1)) return 'const';
  if ((op === 'MOV' && i.r2 === 10) || (op === 'ADDIS' && i.r1 === 3)) return 'addr';
  if (['LD', 'ST', 'LDB', 'STB'].includes(op)) return 'mem';
  if (op === 'PUSH' || op === 'POP') return 'shuffle';
  if (op === 'CMP' || op.startsWith('J')) return 'branch';
  if (op === 'MOV' || op === 'MOVIS') return 'move';
  return 'calc';
}
const KINDS = [['call', '呼ぶ・戻る'], ['frame', '枠を作る'], ['const', '定数を作る'], ['addr', '変数の番地の計算'], ['mem', '読む・書く'],
  ['shuffle', '積んですぐ戻す'], ['move', '値を移す'], ['branch', '比べる・飛ぶ'], ['calc', '計算（足す・引く・ずらす）']];

// ---- the numbers the text quotes, found in the run ----
const callPs = RUN.call_ps;
const movAt = first((i) => i.op === 'MOV' && i.r1 === 10 && i.r2 === 9).n, lui1 = first((i) => i.op === 'LUI').n;
const cmpAt = first((i) => i.op === 'CMP', callPs).n, jlAt = cmpAt + 1;
const luiTx = first((i) => i.op === 'LUI', jlAt).n, ldTx = first((i) => i.op === 'LD', luiTx).n, stTx = first((i) => i.op === 'ST', ldTx).n;
const ldbAt = first((i) => i.op === 'LDB').n, stbAt = first((i) => i.op === 'STB').n, jmpBack = first((i) => i.op === 'JMP', stbAt).n;
const lastCmp = first((i) => i.op === 'CMP', RUN.checks[2]).n, kLui = RUN.kernel_lui;
const firstKinds = [];
for (let n = 1; n <= RUN.first_f; n++) firstKinds.push(kindOf(INS.get(n)));
const countKind = (kk) => firstKinds.filter((x) => x === kk).length;
const divKinds = (RUN.div_ops || []).map(([op, r1, r2]) => kindOf({ op, r1, r2, part: null }));
const clk = (op) => { const c = ISA.cpuv[String(op)]; return c ? (c.next.includes('FETCH') && c.next.length === 1 ? 2 : 3) : null; };
const newline = RUN.serial.find(([, ch]) => ch === '\n');
const V = {
  firstF: RUN.first_f, fwSize: FW.size, textB: FW.text[1] - FW.text[0], dataB: FW.data[1] - FW.data[0], nOps: ISA.ops.length, ramMB: ISA.ram_size / 1048576,
  callPs, cmpAt, jlAt, loadFrom: RUN.checks[0], loadTo: cmpAt - 1, len: S(cmpAt - 1).r[INS.get(cmpAt).r2], jlImm: INS.get(jlAt).imm,
  luiTx, addTx: luiTx + 1, ldTx, stTxFrom: ldTx + 1, stTxTo: stTx, ldbAt, backFrom: ldbAt + 1, backTo: stbAt - 1,
  incFrom: stbAt + 1, incTo: jmpBack - 1, jmpBack, second: RUN.checks[1], secondChar: RUN.serial[1][0], perChar: RUN.per_char,
  iters: RUN.n_bodies, checks: RUN.n_checks, lastChar: newline ? newline[0] : null, lastCheck: RUN.checks[2], lastCmp, ret: RUN.ret,
  div: RUN.div[2], divFrom: RUN.div[0], kLui, clkReg: clk(0x1B), clkMem: clk(0x14),
  nAddr: countKind('addr'), nShuffle: countKind('shuffle'), divBranch: divKinds.filter((x) => x === 'branch').length,
  movAt, addisAt: movAt + 1, lui1, add1: lui1 + 1, pushLr: movAt - 2, retLine: (INS.get(RUN.ret + 1) || {}).line, stS: first((i) => i.op === 'ST', callPs).n, lr1: S(1).lr, wastePct: pct(countKind('addr') + countKind('shuffle'), RUN.first_f),
};
const X = {
  loadAddr: H8(ISA.load_address), sp0: H8(S(0).sp), w1: H8(INS.get(1).w), w4: H8(INS.get(movAt).w), w5: H8(INS.get(movAt + 1).w), callImm: HX(INS.get(1).imm),
  mainFw: H8(S(1).pc), psAddr: H8(S(callPs).pc), sp2: H8(S(movAt - 2).sp), bp4: H8(S(movAt).bp), sp5: H8(S(movAt + 1).sp), retTo: H8(S(callPs).lr), bp13: H8(S(callPs + 3).bp),
  sv0: H8(S(lui1 + 1).r[1]), sv0s: HX(INS.get(lui1 + 1).imm), kHi: H8(S(kLui).r[1]), kMade: H8(S(kLui + 1).r[1]), kLuiImm: HX(INS.get(kLui).imm), kAddImm: HX(INS.get(kLui + 1).imm),
  kText: KER.text, sr32: H8(S(cmpAt).sr), jlPc: HX(INS.get(jlAt).pc), body: H8(S(jlAt).pc), cond: H8(RUN.labels.b_L_while_cond_1),
  jmpOff: signed(sx(INS.get(jmpBack).imm, 26)), txVar: H8(FW.syms.SERIAL_TX_ADDR), txVal: H8(S(ldTx).r[INS.get(ldTx).r1]), s0: H8(FW.syms.s_0),
  s0w: H8(FW.words[HX(FW.syms.s_0).toLowerCase()]), fByte: HX(S(ldbAt).r[INS.get(ldbAt).r1]), cpuvReset: H8(ISA.cpuv_reset_pc), ioBase: H8(ISA.io_base),
  lineText: RUN.first_line.replace(/\n$/, ''),
  fC: b01(S(cmpAt).f[0]), fZ: b01(S(cmpAt).f[1]), fS: b01(S(cmpAt).f[2]), fO: b01(S(cmpAt).f[3]), lastZ: b01(S(lastCmp).f[1]), lastS: b01(S(lastCmp).f[2]),
  lui1Imm: HX(INS.get(lui1).imm), luiTxImm: HX(INS.get(luiTx).imm),
};

// ---- the parts the figures share ----
const lay = (k) => { const narrow = k.w < 560, pad = narrow ? 12 : 20; return { narrow, pad, W: k.w - 2 * pad, z: clamp(Math.min(k.w / 640, k.h / 700), 0.85, 1.15) }; };
const title = (k, g, x, y, s, size = 14, max) => k.text(x, y, s, 'h', { parent: g, size, max });
// the fields of a word: [from bit, to bit, class, name]
function fieldsOf(word) {
  const o = OPS.get(word >>> 26), bits = o ? o.bits : 16;
  if (bits === 26) return [[31, 26, 'op', '種類'], [25, 0, 'imm', '即値 26 ビット']];
  if (bits === 21) return [[31, 26, 'op', '種類'], [25, 21, 'r1', 'レジスタ'], [20, 0, 'imm', '即値 21 ビット']];
  if ([0x14, 0x15, 0x0B, 0x0C].includes(word >>> 26)) return [[31, 26, 'op', '種類'], [25, 21, 'r1', 'レジスタ'], [20, 0, 'x', '使わない']];
  return [[31, 26, 'op', '種類'], [25, 21, 'r1', 'レジスタ 1'], [20, 16, 'r2', 'レジスタ 2'], [15, 0, 'x', '使わない']];
}
// 32 bit cells, in one row or (when narrow) two rows of 16; returns where bit b sits
function bitGrid(L) {
  const at = (b) => { const j = 31 - b, row = Math.floor(j / L.per), col = j % L.per; return { x: L.x + col * L.cw, y: L.y + row * (L.ch + L.gap), row }; };
  return { at, rows: 32 / L.per, h: (32 / L.per) * (L.ch + L.gap) - L.gap };
}
function bits(k, g, L, word, fields, o = {}) {
  const G = bitGrid(L), size = Math.max(11, Math.min(13, L.cw * 0.62));
  for (let b = 31; b >= 0; b--) {
    const p = G.at(b), f = fields.find((x) => b <= x[0] && b >= x[1]), j = 31 - b;
    const shown = o.shown == null || j < o.shown;
    const cls = o.cls ? o.cls(b) : f ? f[2] : '';
    const dim = o.focus && f && !o.focus.includes(f[2]);
    k.rect(p.x, p.y, L.cw - 1.5, L.ch, `cp-cell ${shown ? cls : ''}${dim ? ' faded' : ''}`, 2, g);
    if (shown && (!o.blank || !o.blank(b))) k.text(p.x + (L.cw - 1.5) / 2, p.y + L.ch / 2 + size * 0.36, String((word >>> b) & 1), 'cp-bit', { parent: g, anchor: 'middle', size, opacity: dim ? 0.4 : null });
  }
  return G;
}
// a bracket under each field (split where the field wraps to the next row), with its name and value
function brackets(k, g, L, G, fields, labels, o = {}) {
  for (const [from, to, cls, name] of fields) {
    if (o.only && !o.only.includes(cls)) continue;
    const segs = [];
    for (let b = from; b >= to; b--) {
      const p = G.at(b), last = segs[segs.length - 1];
      if (last && last.row === p.row) last.x1 = p.x + L.cw - 1.5; else segs.push({ row: p.row, x0: p.x, x1: p.x + L.cw - 1.5, y: p.y + L.ch });
    }
    const main = segs.reduce((a, b) => (b.x1 - b.x0 > a.x1 - a.x0 ? b : a));
    for (const sg of segs) k.path(`M${sg.x0 + 1},${sg.y + 3} L${sg.x0 + 1},${sg.y + 7} L${sg.x1 - 1},${sg.y + 7} L${sg.x1 - 1},${sg.y + 3}`, `cp-brk ${cls}`, g);
    const say = labels && labels[cls] != null ? labels[cls] : name, w = main.x1 - main.x0;
    if (say) k.text((main.x0 + main.x1) / 2, main.y + 21, say, `cp-fl ${cls}`, { parent: g, anchor: 'middle', size: 11.5, max: Math.max(w + (o.spill || 0), 30) });
  }
}
// a register box: name, value, and whether it just changed
function regBox(k, g, x, y, w, h, name, value, hot, size = 14) {
  k.rect(x, y, w, h, `cp-reg${hot ? ' hot' : ''}`, 6, g);
  k.text(x + 10, y + h / 2 + 5, name, 'cp-name', { parent: g, size: Math.max(11, size - 1) });
  k.text(x + w - 10, y + h / 2 + 5, value, 'cp-v', { parent: g, size, anchor: 'end', max: w - 50 });
}
// steps through instructions a..b as u goes 0 → 1, holding each for a moment
const stepAt = (k, u, a, b) => {
  const n = b - a + 1, f = REDUCED ? n : k.span(u, 0.04, 0.92) * n, idx = Math.min(n - 1, Math.floor(f));
  return a + idx;
};
const subAt = (k, u, a, b) => {
  const n = b - a + 1, f = REDUCED ? n : k.span(u, 0.04, 0.92) * n, idx = Math.min(n - 1, Math.floor(f));
  return idx === n - 1 ? Math.min(1, f - idx) : f - idx;
};

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // 1. the register file the CPU starts with, and the memory the firmware was put in
  regs(k, g, s, u) {
    const { narrow, pad, W } = lay(k), st = S(0), vals = regsOf(st);
    const NOTE = ['', '', '', '', '', '', '', '', '次に実行する番地', 'スタックの先頭', '枠の基準', '状態（IE とフラグ）', '戻り先の番地'];
    const reveal = s === 1 ? (REDUCED ? 13 : Math.ceil(k.span(u, 0, 0.85) * 13)) : 13;
    if (narrow) {
      if (s === 0) {
        // the memory as a bar: where the firmware's bytes went
        title(k, g, pad, 20, `0 番地から ${nf(FW.size)} バイトを置く`, 13);
        const y = 46, h = 44, x0 = pad, w = W, xt = x0 + (FW.text[1] / FW.size) * w, drop = REDUCED ? 0 : (1 - k.span(u, 0, 0.6)) * 30;
        k.rect(x0, y - drop, xt - x0, h, 'cp-mem m-text', 4, g, { opacity: 1 - drop / 40 });
        k.rect(xt, y - drop, x0 + w - xt, h, 'cp-mem m-data', 4, g, { opacity: 1 - drop / 40 });
        k.text(x0 + 8, y + 27 - drop, `命令 ${nf(V.textB)} B`, 'h', { parent: g, size: 12 });
        k.text(x0 + w, y + h + 16, `データ ${nf(V.dataB)} B`, 'cp-lbl', { parent: g, size: 11, anchor: 'end' });
        k.text(x0 + 18, y + h + 16, H8(0), 'cp-addr', { parent: g, size: 11 });
        k.text(xt, y + h + 32, H8(FW.text[1]), 'cp-addr', { parent: g, size: 11, anchor: 'middle' });
        const a = REDUCED ? 1 : k.span(u, 0.55, 0.95), ry = y + h + 74;
        k.arrow(x0 + 10, ry, x0 + 10, y + h + 4, 'cp-ptr', g);
        regBox(k, g, x0 + 22, ry - 14, Math.min(210, w - 22), 32, 'PC', H8(st.pc), true, 13);
        k.text(x0, ry + 44, 'PC は 0 番地の最初の命令を指す', 'callout', { parent: g, size: 12.5, opacity: a, max: w });
        k.text(x0, ry + 66, `SP は RAM の終わり ${H8(st.sp)}`, 'cp-lbl', { parent: g, size: 12, opacity: a, max: w });
        return;
      }
      title(k, g, pad, 20, s === 1 ? 'レジスタ 13 個（電源を入れた直後）' : '番号は 5 ビット：0〜12 だけ使う', 13);
      const rowH = Math.min(31, (k.h - 36) / 8.2), cw = (W - 10) / 2;
      vals.forEach((v, j) => {
        const col = j < 8 ? 0 : 1, row = j < 8 ? j : j - 8, x = pad + col * (cw + 10), y = 30 + row * rowH, on = j < reveal, hot = s === 1 && (j === 8 || j === 9);
        k.rect(x, y + 2, cw, rowH - 4, `cp-reg${hot ? ' hot' : ''}`, 5, g);
        k.rect(x + 3, y + 5, 22, rowH - 10, `cp-num${s === 2 ? ' on' : ''}`, 4, g);
        k.text(x + 14, y + rowH / 2 + 4, String(j), 'cp-num-t', { parent: g, anchor: 'middle', size: 11 });
        k.text(x + 31, y + rowH / 2 + 4.5, RN[j], 'cp-name', { parent: g, size: 12 });
        if (on) k.text(x + cw - 6, y + rowH / 2 + 4.5, H8(v), 'cp-v', { parent: g, size: 12, anchor: 'end' });
      });
      if (s === 2) {
        const x = pad + cw + 10, y = 30 + 5 * rowH + 18;
        k.text(x, y, '13〜31 は誤り', 'callout', { parent: g, size: 12.5 });
        k.text(x, y + 22, '8 は PC：書けば飛ぶ', 'cp-lbl', { parent: g, size: 12 });
      }
      return;
    }
    // wide: the register file on the left, the memory on the right
    const fileW = Math.min(318, W * 0.49), top = pad + 34, rowH = clamp((k.h - top - 120) / 13.3, 26, 44);
    title(k, g, pad, pad + 16, s === 2 ? 'レジスタの番号（5 ビット）' : 'レジスタ 13 個（電源を入れた直後）');
    const rowY = (j) => top + j * rowH + (j >= 8 ? 8 : 0);
    vals.forEach((v, j) => {
      const y = rowY(j), on = j < reveal, hot = (s === 1 && (j === 8 || j === 9)) || (s === 0 && j === 8), dim = s === 0 && j !== 8;
      k.rect(pad, y + 3, fileW, rowH - 6, `cp-reg${hot ? ' hot' : ''}${dim ? ' faded' : ''}`, 5, g);
      k.rect(pad + 4, y + 6, 26, rowH - 12, `cp-num${s === 2 ? ' on' : ''}`, 4, g);
      k.text(pad + 17, y + rowH / 2 + 4.5, String(j), 'cp-num-t', { parent: g, anchor: 'middle', size: 12 });
      k.text(pad + 38, y + rowH / 2 + 5, RN[j], 'cp-name', { parent: g, size: 14 });
      if (on) k.text(pad + 72, y + rowH / 2 + 5, H8(v), 'cp-v', { parent: g, size: 14, opacity: dim ? 0.5 : null });
      if (on && NOTE[j]) k.text(pad + 166, y + rowH / 2 + 4.5, NOTE[j], 'cp-note', { parent: g, size: 11.5, max: fileW - 172 });
    });
    // the memory: the firmware drawn tall (0 .. 0x7D0), the rest of RAM cut short, the stack's end at 0x20000000
    const mx = pad + fileW + 58, mw = Math.min(124, W - fileW - 160), my = top + 6, mh = rowY(12) + rowH - 6 - my;
    const zoom = mh * 0.56, cutY = my + zoom + 18, end = my + mh;
    const ay = (a) => my + (a / FW.size) * zoom, drop = s === 0 && !REDUCED ? (1 - k.span(u, 0, 0.55)) * 40 : 0, op = 1 - drop / 50;
    k.rect(mx, ay(0) - drop, mw, ay(FW.text[1]) - ay(0), 'cp-mem m-text', 3, g, { opacity: op });
    k.rect(mx, ay(FW.text[1]) - drop, mw, ay(FW.size) - ay(FW.text[1]), 'cp-mem m-data', 3, g, { opacity: op });
    k.rect(mx, ay(FW.size) + 3, mw, cutY - 8 - ay(FW.size) - 3, 'cp-mem m-free', 0, g);
    k.path(`M${mx - 4},${cutY - 4} ${Array.from({ length: Math.ceil((mw + 8) / 8) }, (_, j) => `l8,${j % 2 ? -6 : 6}`).join(' ')}`, 'cp-cut', g);
    k.rect(mx, cutY + 6, mw, end - 30 - cutY - 6, 'cp-mem m-free', 0, g, { opacity: 0.7 });
    k.rect(mx, end - 28, mw, 28, 'cp-mem m-stack', 3, g);
    k.text(mx + mw / 2, end - 10, 'スタック ↑', 'cp-lbl', { parent: g, anchor: 'middle', size: 11.5 });
    k.text(mx + mw / 2, (cutY + end - 30) / 2 + 4, `RAM ${nf(V.ramMB)} MB`, 'cp-lbl', { parent: g, anchor: 'middle', size: 12 });
    // inside the instructions: where the functions start
    if (s === 0) {
      [['print_str', FW.syms.print_str, 12], ['fw_main', FW.syms.main_fw_main, -4], ['jump_to_kernel', FW.syms.jump_to_kernel, -4]].forEach(([n, a, dy]) => {
        const y = ay(a) - drop;
        k.line(mx, y, mx + 8, y, 'cp-brk', g, { opacity: op });
        k.text(mx + 12, y + dy, n, 'cp-lbl', { parent: g, size: 11.5, max: mw - 16, opacity: op });
      });
    } else k.text(mx + mw / 2, ay(FW.text[1] / 2) + 4, '命令', 'h', { parent: g, anchor: 'middle', size: 13 });
    // addresses and sizes on the right
    const rx = mx + mw + 8;
    [[0, H8(0)], [FW.text[1], H8(FW.text[1])], [FW.size, H8(FW.size)]].forEach(([a, t], j) => {
      k.line(mx + mw, ay(a), rx - 2, ay(a), 'axis', g);
      k.text(rx, ay(a) + (j === 1 ? -3 : j === 2 ? 11 : 4), t, 'cp-addr', { parent: g, size: 11 });
    });
    k.text(rx, ay(FW.text[1] / 2) + 4, `${nf(V.textB)} バイト`, 'cp-lbl', { parent: g, size: 11.5 });
    k.text(rx, ay((FW.text[1] + FW.size) / 2) + 4, `${nf(V.dataB)} バイト`, 'cp-lbl', { parent: g, size: 11.5 });
    k.text(mx + mw / 2, ay((FW.text[1] + FW.size) / 2) + 4 - drop, 'データ', 'cp-lbl', { parent: g, anchor: 'middle', size: 11.5, opacity: op });
    k.line(mx + mw, end, rx - 2, end, 'axis', g);
    k.text(rx, end + 4, H8(st.sp), 'cp-addr', { parent: g, size: 11 });
    // PC points at 0; SP at the end of RAM
    const pa = s === 0 ? (REDUCED ? 1 : k.span(u, 0.5, 0.95)) : 1, py = rowY(8) + rowH / 2, sy = rowY(9) + rowH / 2;
    k.path(`M${pad + fileW + 2},${py} C${mx - 30},${py} ${mx - 40},${ay(0) + 4} ${mx - 9},${ay(0) + 4}`, 'cp-ptr', g, { fill: 'none', opacity: pa });
    k.arrow(mx - 16, ay(0) + 4, mx - 2, ay(0) + 4, 'cp-ptr', g);
    if (s >= 1) {
      k.path(`M${pad + fileW + 2},${sy} C${mx - 30},${sy} ${mx - 40},${end} ${mx - 9},${end}`, 'cp-sp', g, { fill: 'none' });
      k.arrow(mx - 16, end, mx - 2, end, 'cp-sp', g);
    }
    const by = rowY(12) + rowH + 26;
    if (s === 0) k.text(pad, by, `myemu が ${nf(FW.size)} バイトを ${H8(ISA.load_address)} から置き、PC をそこへ合わせる`, 'callout', { parent: g, size: 13, max: W, opacity: pa });
    if (s === 1) k.text(pad, by, 'PC は 0、SP は RAM の終わり、ほかは 0（割り込みの許可 IE も 0）', 'callout', { parent: g, size: 13, max: W });
    if (s === 2) {
      // the 32 numbers 5 bits can write: 0..12 name registers, the rest is an error
      const cw = Math.min(20, (W - 10) / 32), y = by - 10;
      for (let n = 0; n < 32; n++) {
        k.rect(pad + n * cw, y, cw - 2, 22, n <= 12 ? 'cp-num on' : 'cp-cell x', 3, g);
        if (n % 4 === 0 || n === 12) k.text(pad + n * cw + (cw - 2) / 2, y + 36, String(n), 'cp-idx', { parent: g, anchor: 'middle', size: 11 });
      }
      k.text(pad + 13 * cw + 6, y + 16, '13〜31：誤り', 'cp-lbl', { parent: g, size: 11.5 });
      k.text(pad, y + 60, '8 = PC も番号を持つので、PC に書けば飛ぶ', 'callout', { parent: g, size: 13, max: W });
    }
  },

  // 2. one 32-bit word, its fields, and how they are cut out
  word(k, g, s, u) {
    const { narrow, pad, W } = lay(k);
    const per = 32, cw = Math.min(20, W / per);
    const L = (x, y, ch = narrow ? 22 : 34) => ({ x, y, cw, ch, per, gap: 0 });
    const opName = (w) => (OPS.get(w >>> 26) || {}).mn || '?';
    if (s === 0) {
      const w = INS.get(1).w, f = fieldsOf(w), top = narrow ? 30 : pad + 44;
      title(k, g, pad, narrow ? 20 : pad + 16, `0 番地の語 ${H8(w)}`, narrow ? 13 : 14);
      const shown = REDUCED ? 32 : Math.ceil(k.span(u, 0, 0.5) * 32), Lw = L(pad, top + (narrow ? 16 : 20));
      for (let d = 0; d < 8; d++) k.text(pad + (d * 4 + 2) * cw, top + (narrow ? 8 : 10), ((w >>> (28 - d * 4)) & 15).toString(16).toUpperCase(), 'cp-hex', { parent: g, anchor: 'middle', size: narrow ? 13 : 15 });
      const G = bits(k, g, Lw, w, f, { shown });
      const lab = REDUCED || u > 0.5;
      if (lab) brackets(k, g, Lw, G, f, { op: `${HX(w >>> 26)} = ${opName(w)}`, imm: `${HX(INS.get(1).imm)}（${nf(INS.get(1).imm)} バイト先）` }, { spill: 40 });
      // the 64 numbers an opcode can be: the instruction set
      const gy = Lw.y + G.h + (narrow ? 34 : 76), cols = 8, gw = W / cols, gh = Math.min(narrow ? 22 : 44, (k.h - gy - (narrow ? 22 : 40)) / 8);
      if (!narrow) title(k, g, pad, gy - 12, `オペコード 6 ビット：64 通りのうち ${ISA.ops.length} 個`, 13);
      for (let c = 0; c < 64; c++) {
        const o = OPS.get(c), x = pad + (c % cols) * gw, y = gy + Math.floor(c / cols) * gh, on = lab && c === (w >>> 26);
        k.rect(x + 1, y + 1, gw - 2, gh - 2, `cp-op-cell${o ? '' : ' none'}${on ? ' on' : ''}`, 3, g);
        const hx = c.toString(16).toUpperCase().padStart(2, '0'), t = narrow || !o ? hx : `${hx} ${o.mn}`;
        k.text(x + gw / 2, y + gh / 2 + 4, t, `cp-op-t${on ? ' on' : o ? '' : ' none'}`, { parent: g, anchor: 'middle', size: 11, max: gw - 4 });
      }
      const ny = gy + 8 * gh + 20;
      if (narrow && lab && ny < k.h - 2) k.text(pad, ny - 4, `1B = ${opName(w)}。薄い目は使わない番号`, 'callout', { parent: g, size: 12, max: W });
      if (!narrow) k.text(pad, ny, `薄い目の ${64 - ISA.ops.length} 個は、どの命令にも使っていない`, 'cp-lbl', { parent: g, size: 12, max: W });
      return;
    }
    if (s === 1) {
      // the three shapes, each a real word of the run
      title(k, g, pad, narrow ? 18 : pad + 16, '語の 3 つの形', narrow ? 13 : 14);
      const rows = [[movAt, 'レジスタ 2 つ', 16], [movAt + 1, 'レジスタと即値 21 ビット', 21], [1, '即値 26 ビット', 26]];
      const blockH = narrow ? 22 + 46 : 34 + 52, gapB = narrow ? 14 : 26;
      rows.forEach(([n, say], j) => {
        const i = INS.get(n), w = i.w, f = fieldsOf(w), y = (narrow ? 26 : pad + 36) + j * (blockH + gapB);
        const a = REDUCED ? 1 : k.span(u, j * 0.25, j * 0.25 + 0.35);
        const gg = k.g('', g, { opacity: 0.15 + 0.85 * a });
        k.text(pad, y + 12, `${n} 命令目 ${asm(i)}`, 'cp-name', { parent: gg, size: narrow ? 12 : 13 });
        k.text(pad + W, y + 12, narrow ? H8(w) : `${H8(w)}・${say}`, 'cp-lbl', { parent: gg, size: 11.5, anchor: 'end', max: W * 0.55 });
        const Lw = L(pad, y + 20), G = bits(k, gg, Lw, w, f), lab = {};
        for (const [from, to, cls] of f) {
          const v = (w >>> to) & ((2 ** (from - to + 1)) - 1);
          lab[cls] = cls === 'op' ? opName(w) : cls === 'r1' || cls === 'r2' ? `${v} = ${RN[v] || '?'}` : cls === 'imm' ? HX(v) : '';
        }
        brackets(k, gg, Lw, G, f, lab);
      });
      // which instructions take which shape, from the instruction table
      if (!narrow) {
        const ly = pad + 36 + 3 * (blockH + gapB) + 6, lw = W;
        title(k, g, pad, ly, '表の最後の数で形が決まる', 13);
        let y = ly + 24;
        [[16, '16（即値を読まない）'], [21, '21'], [26, '26']].forEach(([b, t]) => {
          const names = ISA.ops.filter((o) => o[3] === b).map((o) => o[2]), a = REDUCED ? 1 : k.span(u, 0.75, 1);
          k.text(pad, y, t, 'cp-lbl', { parent: g, size: 12, opacity: a });
          y += 18;
          let line = '';
          for (const nm of names) {
            if (k.width(`${line} ${nm}`, 11.5, true) > lw - 8) { k.text(pad + 8, y, line.trim(), 'cp-code', { parent: g, size: 11.5, opacity: a }); y += 17; line = ''; }
            line += ` ${nm}`;
          }
          k.text(pad + 8, y, line.trim(), 'cp-code', { parent: g, size: 11.5, opacity: a });
          y += 24;
        });
      }
      return;
    }
    const i = INS.get(movAt + 1), w = i.w, f = fieldsOf(w), imm = w & 0x1FFFFF;
    if (s === 2) {
      // sign extension: bit 20 copied into bits 31..21
      title(k, g, pad, narrow ? 18 : pad + 16, `ADDIS の即値 ${HX(imm)} を 32 ビットに広げる`, narrow ? 12.5 : 14, W);
      const top = narrow ? 30 : pad + 44, Lw = L(pad, top);
      const G = bits(k, g, Lw, w, f, { focus: ['imm'] });
      brackets(k, g, Lw, G, f, { op: '', r1: '', imm: `即値 21 ビット ${HX(imm)}` }, { only: ['imm'] });
      const ext = (sx(imm, 21) >>> 0), ry = top + G.h + (narrow ? 56 : 88), p = REDUCED ? 1 : k.span(u, 0.15, 0.85);
      const filled = Math.round(p * 11);
      k.text(pad, ry - 10, '32 ビットにした値', 'cp-lbl', { parent: g, size: 12 });
      const Lr = L(pad, ry), Gr = bits(k, g, Lr, ext, [], { cls: (b) => (b >= 21 ? (31 - b >= 11 - filled ? 'ext' : 'x') : 'imm'), blank: (b) => b >= 21 && 31 - b < 11 - filled });
      const s20 = G.at(20), d = Gr.at(21);
      k.rect(s20.x - 1.5, s20.y - 1.5, cw + 1.5, Lw.ch + 3, 'ring', 3, g);
      if (!narrow) k.arrow(s20.x + cw / 2, s20.y + Lw.ch + 26, d.x + cw / 2, d.y - 3, 'cp-ptr', g);
      if (!narrow) k.text(s20.x + cw + 6, (s20.y + Lw.ch + 26 + d.y) / 2 + 4, '20 ビット目 = 1：負', 'callout', { parent: g, size: 12 });
      const t0 = ry + Gr.h + (narrow ? 24 : 34);
      k.text(pad, t0, '上の 11 ビットを、即値のいちばん上のビットで埋める', 'cp-lbl', { parent: g, size: 12, max: W });
      k.text(pad, t0 + (narrow ? 28 : 40), `${H8(ext)} = ${sx(imm, 21)}`, 'cp-big', { parent: g, size: narrow ? 17 : 24, opacity: p > 0.95 ? 1 : 0.25 });
      if (t0 + 52 < k.h) k.text(pad, t0 + (narrow ? 52 : 76), 'sign_extend_21：(x << 11) as i32 >> 11', 'cp-code', { parent: g, size: 12, max: W });
      if (!narrow) k.text(pad, t0 + 102, `SP ${H8(S(movAt).sp)} − 12 = ${H8(S(movAt + 1).sp)}`, 'cp-v', { parent: g, size: 13, max: W, opacity: p > 0.95 ? 1 : 0.25 });
      return;
    }
    // s3: decoding is shifts and masks
    title(k, g, pad, narrow ? 18 : pad + 16, `${H8(w)} を切り分ける`, narrow ? 13 : 14);
    const top = narrow ? 28 : pad + 40, Lw = L(pad, top, narrow ? 22 : 30), G = bits(k, g, Lw, w, fieldsOf(w), { cls: (b) => (b >= 26 ? 'op' : b >= 21 ? 'r1' : b >= 16 ? 'r2' : 'imm') });
    const outs = [['w >> 26', 26, 6, `${HX(w >>> 26)} = ${opName(w)}`, 'op'], ['(w >> 21) & 0x1F', 21, 5, `${(w >>> 21) & 31} = ${RN[(w >>> 21) & 31]}`, 'r1'],
      ['(w >> 16) & 0x1F', 16, 5, `${HX((w >>> 16) & 31)}（ADDIS は使わない）`, 'r2'], ['w & 0x1FFFFF', 0, 21, `${HX(imm)} = ${sx(imm, 21)}`, 'imm']];
    if (narrow) {
      const by = top + G.h + 26, bh = 50, bw = (W - 8) / 2;
      outs.forEach(([expr, , , say, cls], j) => {
        const a = REDUCED ? 1 : k.span(u, j * 0.2, j * 0.2 + 0.3), x = pad + (j % 2) * (bw + 8), y = by + Math.floor(j / 2) * (bh + 10);
        k.rect(x, y, bw, bh, `cp-cell ${cls}`, 6, g, { opacity: 0.3 + 0.7 * a });
        k.text(x + 8, y + 18, expr, 'cp-code', { parent: g, size: 11.5, max: bw - 12, opacity: a });
        k.text(x + 8, y + 38, say, 'cp-v', { parent: g, size: 12, max: bw - 12, opacity: a });
      });
      k.text(pad, by + 2 * (bh + 10) + 14, 'トレースの r2=0x1F は即値の上の 5 ビット', 'callout', { parent: g, size: 12, max: W });
      return;
    }
    // wide: each row shifts the word right, then keeps only the field's bits
    const rh = 30, gapR = 30, y0 = top + G.h + 40;
    outs.forEach(([expr, sh, keep, say, cls], j) => {
      const y = y0 + j * (rh + gapR), a = REDUCED ? 1 : k.span(u, j * 0.22, j * 0.22 + 0.3), shift = sh * a;
      k.text(pad, y - 8, expr, 'cp-code', { parent: g, size: 12 });
      k.rect(pad, y, 32 * cw, rh, 'cp-cell x', 3, g, { opacity: 0.5 });
      for (let b = 31; b >= 0; b--) {
        const nb = b - shift;                        // where bit b is after the shift
        if (nb < -0.5) continue;
        const x = pad + (31 - nb) * cw, kept = a >= 1 ? Math.round(nb) < keep : true;
        const fcls = b >= 26 ? 'op' : b >= 21 ? 'r1' : b >= 16 ? 'r2' : 'imm';
        k.rect(x, y, cw - 1.5, rh, `cp-cell ${kept ? fcls : 'x'}${kept ? '' : ' faded'}`, 2, g);
        if (kept) k.text(x + (cw - 1.5) / 2, y + rh / 2 + 4.5, String((w >>> b) & 1), 'cp-bit', { parent: g, anchor: 'middle', size: 12 });
      }
      k.text(pad + 32 * cw, y - 8, `= ${say}`, `cp-fl ${cls}`, { parent: g, size: 12.5, anchor: 'end', opacity: a >= 1 ? 1 : 0.2 });
    });
    k.text(pad, y0 + 4 * (rh + gapR) + 4, 'トレースの r2=0x1F は、即値の上の 5 ビットを切り出したもの', 'callout', { parent: g, size: 13, max: W });
  },

  // 3. the step loop as a round, then the same instruction in cpu.v's clock states
  cycle(k, g, s, u) {
    const { narrow, pad, W } = lay(k), i1 = INS.get(1), s0 = S(0), s1 = S(1);
    const ST = [['①', '割り込み？', 'IE = 0：入らない'], ['②', '取り出す', `${HX(s0.pc)} 番地 → ${H8(i1.w)}`], ['③', '解く', `CALL、即値 ${HX(i1.imm)}`],
      ['④', 'PC を 4 進める', `PC = ${H8(s0.pc + 4)}`], ['⑤', '実行する', `LR = ${HX(s1.lr)}、PC = ${HX(s1.pc)}`], ['⑥', '数える', '終えた命令 1']];
    if (s <= 1) {
      // where the token is: s0 goes ① → ②, s1 goes ② → ⑥
      const p = REDUCED ? 1 : k.span(u, 0.05, 0.9), pos = s === 0 ? p : 1 + p * 4, reached = Math.floor(pos + 1e-6);
      const pc = s === 0 ? s0.pc : reached >= 4 ? s1.pc : reached >= 3 ? s0.pc + 4 : s0.pc, lr = s === 1 && reached >= 4 ? s1.lr : s0.lr, n = s === 1 && reached >= 5 ? 1 : 0;
      const ir = reached >= 1 ? H8(i1.w) : '—';
      title(k, g, pad, narrow ? 18 : pad + 16, 'step：1 命令ぶんの手順（1 命令目）', narrow ? 13 : 14, W);
      if (narrow) {
        const rh = Math.min(34, (k.h - 84) / 6);
        ST.forEach(([no, name, val], j) => {
          const y = 28 + j * rh, here = Math.abs(pos - j) < 0.5, done = j <= reached;
          k.rect(pad + 12, y, W - 12, rh - 4, `cp-st${here ? ' on' : ''}${done ? ' done' : ''}`, 6, g);
          k.text(pad + 20, y + rh / 2 + 3, `${no} ${name}`, 'h', { parent: g, size: 12 });
          if (done) k.text(pad + W - 8, y + rh / 2 + 3, val, 'cp-v', { parent: g, size: 11.5, anchor: 'end', max: W - 140 });
        });
        k.circle(pad + 4, 28 + pos * rh + (rh - 4) / 2, 5, 'cp-token', g);
        const ry = 28 + 6 * rh + 4, bw = (W - 16) / 3;
        regBox(k, g, pad, ry, bw, 30, 'PC', HX(pc), s === 1 && reached >= 3, 12);
        regBox(k, g, pad + bw + 8, ry, bw, 30, 'LR', HX(lr), s === 1 && reached >= 4, 12);
        regBox(k, g, pad + 2 * (bw + 8), ry, bw, 30, '数', String(n), s === 1 && reached >= 5, 12);
        return;
      }
      const R = Math.min(W * 0.34, (k.h - 150) * 0.36, 230), cx = pad + W / 2, cy = pad + 52 + R + 34, bw = 176, bh = 62;
      const ang = (j) => -Math.PI / 2 + (j * Math.PI) / 3, P = (a) => [cx + R * Math.cos(a), cy + R * Math.sin(a)];
      k.circle(cx, cy, R, 'cp-track', g);
      const a0 = ang(s === 0 ? 0 : 1), a1 = ang(pos);
      if (a1 > a0 + 0.01) { const [x0, y0] = P(a0), [x1, y1] = P(a1); k.path(`M${x0},${y0} A${R},${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1},${y1}`, 'cp-track on', g); }
      ST.forEach(([no, name, val], j) => {
        const [x, y] = P(ang(j)), here = Math.abs(pos - j) < 0.5, done = s === 1 ? j <= reached : j <= reached;
        k.rect(x - bw / 2, y - bh / 2, bw, bh, `cp-st${here ? ' on' : ''}${done ? ' done' : ''}`, 8, g);
        k.text(x - bw / 2 + 10, y - 6, `${no} ${name}`, 'h', { parent: g, size: 13, max: bw - 16 });
        if (done) k.text(x - bw / 2 + 10, y + 16, val, 'cp-v', { parent: g, size: 11.5, max: bw - 16 });
      });
      const [tx, ty] = P(ang(pos));
      if (Math.abs(pos - Math.round(pos)) > 0.12) k.circle(tx, ty, 8, 'cp-token', g);
      // the CPU's own registers in the middle
      const iw = 200, ih = 146;
      k.rect(cx - iw / 2, cy - ih / 2, iw, ih, 'card', 8, g);
      regBox(k, g, cx - iw / 2 + 8, cy - ih / 2 + 8, iw - 16, 28, 'PC', H8(pc), s === 1 && reached >= 3, 13);
      regBox(k, g, cx - iw / 2 + 8, cy - ih / 2 + 42, iw - 16, 28, '語', ir, reached >= 1 && reached < 3, 13);
      regBox(k, g, cx - iw / 2 + 8, cy - ih / 2 + 76, iw - 16, 28, 'LR', H8(lr), s === 1 && reached >= 4, 13);
      regBox(k, g, cx - iw / 2 + 8, cy - ih / 2 + 110, iw - 16, 28, '数', String(n), s === 1 && reached >= 5, 13);
      const by = cy + R + bh / 2 + 32;
      if (s === 1 && by < k.h - 10) k.text(pad, by, `PC を先に 4 進めるので、LR は次の命令（halt）の番地 ${HX(s1.lr)}`, 'callout', { parent: g, size: 13, max: W, opacity: reached >= 4 ? 1 : 0.2 });
      if (s === 0 && by < k.h - 10) k.text(pad, by, 'ファームウェアのあいだ IE は 0：割り込みは入らない', 'callout', { parent: g, size: 13, max: W });
      return;
    }
    // s2: cpu.v takes the same instructions one clock state at a time
    const list = [1, 2, 3, 4, 5].map((n) => INS.get(n)), seq = [];
    const say = (t, i) => {
      const reg = { 'r[8]': 'PC', 'r[9]': 'SP', 'r[12]': 'LR', 'r[reg1]': RN[i.r1], 'r[11][0]': 'Z', mem_addr: '番地', mem_write: '書く', mem_read: '読む', 'r[load_dest]': RN[i.r1] };
      return t.map((x) => reg[x] || x).filter((x, j, a) => a.indexOf(x) === j).join('・');
    };
    for (const i of list) {
      const c = ISA.cpuv[String(i.w >>> 26)], wait = c && c.next[0] !== 'FETCH' ? c.next[0] : null;
      seq.push(['F', i, say(ISA.cpuv_fetch.filter((x) => x === 'mem_addr'), i)]);
      seq.push(['E', i, say((c.sets || []).filter((x) => x !== 'mem_read'), i)]);
      if (wait) seq.push([wait === 'MEM_WRITE_WAIT' ? 'W' : 'R', i, say((ISA.cpuv_waits[wait] || []).filter((x) => x !== 'mem_write' && x !== 'mem_read'), i)]);
    }
    title(k, g, pad, narrow ? 18 : pad + 16, `cpu.v：同じ 5 命令で ${seq.length} クロック`, narrow ? 12.5 : 14, W);
    const lx = narrow ? 46 : 78, x0 = pad + lx, cwid = (W - lx) / seq.length, top = narrow ? 34 : pad + 50, rh = narrow ? 28 : 40, gap = narrow ? 6 : 10;
    const rows = narrow ? ['クロック', '段', '命令'] : ['クロック', '段', '書くもの', '命令'];
    rows.forEach((r, j) => k.text(pad, top + j * (rh + gap) + rh / 2 + 4, r, 'cp-lbl', { parent: g, size: narrow ? 11 : 12 }));
    const head = REDUCED ? seq.length : k.span(u, 0.02, 0.95) * seq.length;
    let d = `M${x0},${top + rh - 4}`;
    for (let c = 0; c < seq.length; c++) { const x = x0 + c * cwid; d += ` L${x},${top + 4} L${x + cwid / 2},${top + 4} L${x + cwid / 2},${top + rh - 4} L${x + cwid},${top + rh - 4}`; }
    k.path(d, 'cp-clk', g);
    seq.forEach(([stt, , what], c) => {
      const x = x0 + c * cwid, y = top + rh + gap, past = c < head;
      k.rect(x + 1, y, cwid - 2, rh, `cp-state ${stt}`, 3, g, { opacity: past ? 1 : 0.3 });
      k.text(x + cwid / 2, y + rh / 2 + 4.5, stt, 'h', { parent: g, anchor: 'middle', size: 12, opacity: past ? 1 : 0.4 });
      if (!narrow) {
        const y2 = top + 2 * (rh + gap), parts = what.split('・');
        parts.forEach((t, m) => k.text(x + cwid / 2, y2 + 14 + m * 14 - (parts.length - 1) * 5, t, 'cp-lbl', { parent: g, anchor: 'middle', size: 11, max: cwid - 2, opacity: past ? 1 : 0.3 }));
      }
    });
    let c0 = 0;
    const iy = top + (narrow ? 2 : 3) * (rh + gap);
    for (const i of list) {
      const n = seq.filter((x) => x[1] === i).length, x = x0 + c0 * cwid, past = c0 < head, wfull = n * cwid - 2;
      const t = k.width(asm(i), 11.5, true) < wfull - 6 ? asm(i) : i.op;
      k.rect(x + 1, iy, wfull, rh, 'card', 4, g, { opacity: past ? 1 : 0.4 });
      k.text(x + (n * cwid) / 2, iy + rh / 2 + 4.5, t, 'cp-name', { parent: g, anchor: 'middle', size: 11.5, max: wfull - 4 });
      k.text(x + (n * cwid) / 2, iy + rh + 16, `${n}`, 'cp-idx', { parent: g, anchor: 'middle', size: 11 });
      c0 += n;
    }
    const hx = x0 + Math.min(head, seq.length) * cwid;
    k.line(hx, top - 6, hx, iy + rh + 4, 'cp-head', g);
    const ly = iy + rh + (narrow ? 34 : 46);
    [['F', 'FETCH：PC を番地線に出す'], ['E', 'EXECUTE：届いた語を解いて実行'], ['W', 'MEM_WRITE_WAIT：メモリに書く']].forEach(([c, t], j) => {
      const y = ly + j * (narrow ? 20 : 24);
      k.rect(pad, y - 12, 18, 16, `cp-state ${c}`, 3, g);
      k.text(pad + 26, y + 1, t, 'cp-lbl', { parent: g, size: narrow ? 11.5 : 12, max: W - 30 });
    });
    if (!narrow) k.text(pad, ly + 3 * 24 + 16, `CALL・MOV・ADDIS は ${V.clkReg} クロック、PUSH は ${V.clkMem} クロック（cpu.v の段から数えた）`, 'callout', { parent: g, size: 13, max: W });
  },

  // 4. the stack, word by word, as the first two functions enter
  stack(k, g, s, u) {
    const { narrow, pad, W } = lay(k);
    const RANGE = [[1, movAt - 2], [movAt - 2, movAt], [movAt, movAt + 1], [movAt + 1, callPs], [callPs, V.stS]][s];
    const kk = stepAt(k, u, RANGE[0], RANGE[1]), st = S(kk), prev = S(kk - 1), ins = INS.get(kk);
    const LO = 0x1FFFFFD4, NW = st.stack.length, TOP = LO + 4 * NW;   // the recorded words: TOP - 4 down to LO
    const NAME = { [TOP - 4]: '戻り先（LR）', [TOP - 8]: '前の BP', [TOP - 12]: 'image_end', [TOP - 16]: 'blocks', [TOP - 20]: 'i',
      [TOP - 24]: '戻り先（LR）', [TOP - 28]: '前の BP', [TOP - 32]: 's', [TOP - 36]: 'i', [TOP - 40]: 'tx' };
    title(k, g, pad, narrow ? 18 : pad + 16, `${kk} 命令目　${asm(ins)}`, narrow ? 13 : 15);
    const top = narrow ? 28 : pad + 34, rh = clamp((k.h - top - (narrow ? 44 : 100)) / (NW + 1), narrow ? 19 : 22, 46);
    const bx = pad + (narrow ? 36 : 54), bw = narrow ? Math.min(186, W - 110) : 250, nx = bx + bw + (narrow ? 6 : 58);
    const rowOf = (a) => top + rh + ((TOP - 4 - a) / 4) * rh;    // row 0 is the ceiling: 0x20000000
    const word = (y, a, v, cls, show) => {
      k.rect(bx, y + 2, bw, rh - 4, cls, 3, g);
      k.text(bx + 8, y + rh / 2 + 4, H8(a), 'cp-addr', { parent: g, size: 11 });
      if (show != null) k.text(bx + bw - 8, y + rh / 2 + 4.5, show, 'cp-v', { parent: g, anchor: 'end', size: narrow ? 11.5 : 13 });
    };
    word(top, TOP, 0, 'cp-word out', narrow ? null : 'RAM の外');
    for (let j = 0; j < NW; j++) {
      const a = TOP - 4 - 4 * j, y = rowOf(a), idx = (a - LO) / 4, v = st.stack[idx], used = a >= st.sp && st.sp < TOP, fresh = v !== prev.stack[idx];
      word(y, a, v, `cp-word${used ? ' used' : ''}${fresh ? ' new' : ''}`, used || fresh ? H8(v) : null);
      if (used && NAME[a]) k.text(nx, y + rh / 2 + 4, narrow ? NAME[a].replace('（LR）', '') : NAME[a], 'cp-note', { parent: g, size: narrow ? 11 : 12, max: k.w - nx - 4 });
    }
    // SP and BP: arrows from the left to the word they point at
    const spY = st.sp >= TOP ? top + rh / 2 : rowOf(st.sp) + rh / 2, bpY = st.bp ? rowOf(st.bp) + rh / 2 : null, same = bpY != null && Math.abs(bpY - spY) < 4;
    k.arrow(pad, spY + (same ? -6 : 0), bx - 3, spY + (same ? -6 : 0), 'cp-sp', g);
    k.text(pad, spY - (same ? 10 : 6), 'SP', 'cp-sp-t', { parent: g, size: 12 });
    if (bpY != null && bpY < k.h) { k.arrow(pad, bpY + (same ? 6 : 0), bx - 3, bpY + (same ? 6 : 0), 'cp-bp', g); k.text(pad, bpY + (same ? 22 : -6), 'BP', 'cp-bp-t', { parent: g, size: 12 }); }
    // the saved BP points at the frame before: an arc from its value to that word
    if (s === 4 && kk >= callPs + 2) {
      const from = rowOf(TOP - 28) + rh / 2, to = rowOf(TOP - 8) + rh / 2, x = bx + bw + 2, bend = narrow ? 0 : 44;
      if (!narrow) { k.path(`M${x},${from} C${x + bend},${from} ${x + bend},${to} ${x + 8},${to}`, 'cp-chain', g); k.arrow(x + 16, to, x + 1, to, 'cp-bp', g); }
    }
    // the frames once their BP is set
    if (!narrow) {
      const fx = nx + 104;
      const frame = (hi, lo, say) => { const y0 = rowOf(hi) + 3, y1 = rowOf(lo) + rh - 3; k.path(`M${fx},${y0} L${fx + 8},${y0} L${fx + 8},${y1} L${fx},${y1}`, 'cp-frame', g); k.text(fx + 14, (y0 + y1) / 2 + 4, say, 'cp-bp-t', { parent: g, size: 12, max: k.w - fx - 18 }); };
      if (st.bp && st.bp <= TOP - 8) frame(TOP - 4, Math.max(TOP - 20, st.sp), 'fw_main の枠');
      if (st.bp && st.bp <= TOP - 28) frame(TOP - 24, Math.max(TOP - 40, st.sp), 'print_str の枠');
    }
    // the registers this section is about
    const regs = [['SP', st.sp, prev.sp], ['BP', st.bp, prev.bp], ['LR', st.lr, prev.lr], ['r5', st.r[5], prev.r[5]]];
    if (narrow) {
      const y = k.h - 36, w2 = (W - 8) / 2;
      regs.slice(2).forEach(([n, v, p], j) => regBox(k, g, pad + j * (w2 + 8), y, w2, 30, n, H8(v), v !== p, 12));
    } else {
      const y = rowOf(LO) + rh + 16, w4 = (W - 30) / 4;
      regs.forEach(([n, v, p], j) => regBox(k, g, pad + j * (w4 + 10), y, w4, 34, n, H8(v), v !== p, 13));
    }
  },

  // 5. an address made from two immediates: LUI's 21 bits on top, ADDIS's 11 below
  const(k, g, s, u) {
    const { narrow, pad, W } = lay(k);
    const per = 32, cw = Math.min(20, W / per), ch = narrow ? 20 : 32;
    const L = (y) => ({ x: pad, y, cw, ch, per, gap: 0 });
    if (s === 1) {
      // the linker cuts the address in two
      const addr = S(lui1 + 1).r[INS.get(lui1).r1];
      title(k, g, pad, narrow ? 18 : pad + 16, `リンカが番地 ${H8(addr)} を 2 つに切る`, narrow ? 13 : 14);
      const y0 = narrow ? 30 : pad + 44, La = L(y0), Ga = bits(k, g, La, addr, [], { cls: (b) => (b >= 11 ? 'r1' : 'imm') });
      { const cut = Ga.at(11), cx = cut.x + cw - 0.8; k.line(cx, y0 - 8, cx, y0 + ch + 8, 'cp-head', g); }
      brackets(k, g, La, Ga, [[31, 11, 'r1', ''], [10, 0, 'imm', '']], { r1: narrow ? `上 21：${HX(addr >>> 11)}` : `上 21 ビット：番地 >> 11 = ${HX(addr >>> 11)}`, imm: narrow ? `下 11：${HX(addr & 0x7FF)}` : `下 11 ビット：${HX(addr & 0x7FF)}` }, { spill: narrow ? 10 : 120 });
      const a = REDUCED ? 1 : k.span(u, 0.2, 0.8), y1 = y0 + Ga.h + (narrow ? 56 : 84);
      const lui = INS.get(lui1), add = INS.get(lui1 + 1), gg = k.g('', g, { opacity: 0.1 + 0.9 * a });
      k.text(pad, y1 - 8, `${lui1} 命令目 ${asm(lui)}：即値に上 21 ビット`, 'h', { parent: gg, size: 12.5, max: W });
      const Gl = bits(k, gg, L(y1), lui.w, fieldsOf(lui.w), { focus: ['imm'] });
      const y2 = y1 + Gl.h + (narrow ? 30 : 50);
      k.text(pad, y2 - 8, `${lui1 + 1} 命令目 ${asm(add)}：即値に下 11 ビット`, 'h', { parent: gg, size: 12.5, max: W });
      const Gd = bits(k, gg, L(y2), add.w, fieldsOf(add.w), { focus: ['imm'] });
      const top20 = Gd.at(20);
      k.rect(top20.x - 1.5, top20.y - 1.5, cw + 1.5, ch + 3, 'ring', 3, gg);
      k.text(pad, y2 + Gd.h + (narrow ? 22 : 30), '即値のいちばん上（20 ビット目）はいつも 0：正の数', 'callout', { parent: gg, size: narrow ? 12 : 13, max: W });
      if (!narrow) k.text(pad, y2 + Gd.h + 56, 'だから ADDIS は足すだけで、LUI の側を直さなくてよい', 'cp-lbl', { parent: gg, size: 12.5, max: W });
      return;
    }
    const nl = s === 0 ? lui1 : kLui, lui = INS.get(nl), add = INS.get(nl + 1), before = S(nl - 1), mid = S(nl), after = S(nl + 1), r = lui.r1;
    title(k, g, pad, narrow ? 18 : pad + 16, s === 0 ? `ファームウェア：${nl}・${nl + 1} 命令目` : `カーネル：${nf(nl)}・${nf(nl + 1)} 命令目`, narrow ? 13 : 14);
    const p1 = REDUCED ? 1 : k.span(u, 0.05, 0.45), p2 = REDUCED ? 1 : k.span(u, 0.5, 0.9);
    const y0 = narrow ? 46 : pad + 50, gapW = narrow ? 30 : 50;
    k.text(pad, y0 - 8, `${asm(lui)}　${H8(lui.w)}`, 'cp-name', { parent: g, size: 12.5, max: W });
    const Gl = bits(k, g, L(y0), lui.w, fieldsOf(lui.w), { focus: ['imm'] });
    const y1 = y0 + Gl.h + gapW;
    k.text(pad, y1 - 8, `${asm(add)}　${H8(add.w)}`, 'cp-name', { parent: g, size: 12.5, max: W });
    const Gd = bits(k, g, L(y1), add.w, fieldsOf(add.w), { focus: ['imm'] });
    const y2 = y1 + Gd.h + gapW + (narrow ? 4 : 14);
    const val = p2 >= 1 ? after.r[r] : p1 >= 1 ? mid.r[r] : before.r[r];
    k.text(pad, y2 - 10, `${RN[r]} = ${H8(val)}`, 'cp-big', { parent: g, size: narrow ? 15 : 20 });
    const Gr = bits(k, g, L(y2), val, [], { cls: (b) => (b >= 11 ? (p1 >= 1 ? 'r1' : 'x') : (p2 >= 1 ? 'imm' : 'x')) });
    brackets(k, g, L(y2), Gr, [[31, 11, 'r1', ''], [10, 0, 'imm', '']], { r1: narrow ? 'LUI の上 21 ビット' : 'LUI が決める上 21 ビット', imm: narrow ? 'ADDIS の下 11' : 'ADDIS が足す下 11 ビット' }, { spill: narrow ? 6 : 60 });
    // the moving bits: LUI's immediate (bits 20..0) to bits 31..11; ADDIS's low 11 bits straight down
    const fly = (G0, b0, b1, p, cls) => {
      if (p <= 0 || p >= 1) return;
      const A = G0.at(b0), B = Gr.at(b1);
      k.rect(k.lerp(A.x, B.x, p), k.lerp(A.y, B.y, p), cw - 1.5, ch, `cp-cell ${cls}`, 2, g, { opacity: 0.9 });
    };
    for (let b = 20; b >= 0; b--) fly(Gl, b, b + 11, p1, 'r1');
    for (let b = 10; b >= 0; b--) fly(Gd, b, b, p2, 'imm');
    const ny = y2 + Gr.h + (narrow ? 46 : 56);
    if (!narrow) {
      k.text(pad, ny, `LUI：${HX(lui.imm)} << 11 = ${H8(mid.r[r])}`, 'cp-v', { parent: g, size: 13, opacity: p1 >= 1 ? 1 : 0.25 });
      k.text(pad, ny + 24, `ADDIS：${H8(mid.r[r])} + ${HX(add.imm)} = ${H8(after.r[r])}`, 'cp-v', { parent: g, size: 13, opacity: p2 >= 1 ? 1 : 0.25 });
    }
    const cy = ny + (narrow ? 0 : 58);
    if (s === 0) k.text(pad, cy, `ファームウェアは ${nf(FW.size)} バイト：上の 21 ビットは 0`, 'callout', { parent: g, size: narrow ? 12 : 13, max: W, opacity: p2 });
    if (s === 2) k.text(pad, cy, `「${KER.text}」の番地（カーネルの地図で ${KER.name.replace(/-\[.*$/, '')}）`, 'callout', { parent: g, size: narrow ? 12 : 13, max: W, opacity: p2 });
  },

  // 6. a compare leaves four flags; the branch reads two of them
  flags(k, g, s, u) {
    const { narrow, pad, W } = lay(k);
    const span6 = [[V.loadFrom, V.loadTo], [cmpAt, cmpAt], [jlAt, jlAt], [luiTx, luiTx + 1]][s];
    const kk = s === 0 || s === 3 ? stepAt(k, u, span6[0] - (s === 3 ? 1 : 0), span6[1]) : span6[0];
    const st = S(kk), cmpS = S(cmpAt);
    title(k, g, pad, narrow ? 18 : pad + 16, `${kk} 命令目　${asm(INS.get(kk))}`, narrow ? 13 : 15);
    const PCS = []; for (let a = RUN.labels.b_L_while_cond_1; a <= RUN.labels.b_L_while_body_1 + 8; a += 4) PCS.push(a);
    const byPc = new Map(); for (let n = V.loadFrom; n <= luiTx + 2; n++) byPc.set(INS.get(n).pc, INS.get(n));
    const jmpPc = INS.get(jlAt).pc + 4;
    const lamps = (x, y, size, f, labels, gapx) => {
      ['C', 'Z', 'S', 'O'].forEach((nm, j) => {
        const cx = x + j * gapx + size, on = f[j];
        k.circle(cx, y, size, `cp-lamp${on ? ' on' : ''}`, g);
        k.text(cx, y + size * 0.36, nm, 'cp-lamp-t', { parent: g, anchor: 'middle', size: size * 0.95 });
        if (labels) k.text(cx, y + size + 18, labels[j], 'cp-lbl', { parent: g, anchor: 'middle', size: 11.5 });
      });
    };
    const FLAGSAY = ['借り', '0', '負', 'あふれ'];
    if (!narrow) {
      const cx = pad, cwid = Math.min(250, W * 0.4), rh = clamp((k.h - 120) / PCS.length, 20, 34), y0 = pad + 36;
      PCS.forEach((a, j) => {
        const i = byPc.get(a), y = y0 + j * rh, here = i && i.n === kk, skip = s >= 2 && a === jmpPc;
        k.rect(cx, y + 1, cwid, rh - 2, `cp-line${here ? ' pc' : i && i.n < kk ? ' past' : ''}${skip ? ' skip' : ''}`, 3, g);
        k.text(cx + 8, y + rh / 2 + 4, HX(a), 'cp-addr', { parent: g, size: 11 });
        k.text(cx + 58, y + rh / 2 + 4.5, i ? asm(i) : a === jmpPc ? 'JMP（出口へ）' : '', 'cp-name', { parent: g, size: 12.5, max: cwid - 64, opacity: skip ? 0.5 : null });
      });
      if (s >= 2) {
        const ya = y0 + PCS.indexOf(INS.get(jlAt).pc) * rh + rh / 2, yb = y0 + PCS.indexOf(S(jlAt).pc) * rh + rh / 2, x = cx + cwid + 4;
        k.path(`M${x},${ya} C${x + 50},${ya} ${x + 50},${yb} ${x + 10},${yb}`, 'cp-jump', g);
        k.arrow(x + 22, yb, x + 2, yb, 'cp-jump', g);
        k.text(x + 50, (ya + yb) / 2 + 4, `+${V.jlImm}`, 'cp-v', { parent: g, size: 12 });
      }
      const rx = cx + cwid + 84, rw = W - cwid - 84;
      regBox(k, g, rx, y0, rw, 34, 'r2（i）', H8(st.r[2]), s === 0 && st.r[2] !== S(kk - 1).r[2], 13);
      regBox(k, g, rx, y0 + 42, rw, 34, 'r3', H8(st.r[3]), st.r[3] !== S(kk - 1).r[3], 13);
      const sy = y0 + 98;
      if (s >= 1) {
        const l = cmpS.r[2], r = cmpS.r[3], res = (l - r) >>> 0;
        k.rect(rx, sy, rw, 66, 'card', 6, g);
        k.text(rx + 10, sy + 26, `CMP：${l} − ${r} = ${sx(res, 32)}`, 'cp-v', { parent: g, size: 15, max: rw - 16 });
        k.text(rx + 10, sy + 50, `${H8(res)}（答えは捨てる）`, 'cp-lbl', { parent: g, size: 12, max: rw - 16 });
      } else k.text(rx, sy + 30, `while (i < s.length)：${st.r[2]} と比べる長さを読む`, 'cp-lbl', { parent: g, size: 12, max: rw });
      const ly = sy + 112, f = s === 1 || s === 2 ? cmpS.f : st.f, sr = s === 1 || s === 2 ? cmpS.sr : st.sr;
      lamps(rx + 2, ly, 19, f, FLAGSAY, Math.min(64, (rw - 40) / 3.4));
      k.text(rx, ly + 56, `SR = ${H8(sr)}`, 'cp-v', { parent: g, size: 13 });
      if (s === 2) {
        const yes = cmpS.f[2] !== cmpS.f[3];
        k.text(rx, ly + 90, `JL：S ≠ O → ${cmpS.f[2] ? 1 : 0} ≠ ${cmpS.f[3] ? 1 : 0}`, 'cp-v', { parent: g, size: 15, max: rw });
        k.text(rx, ly + 118, yes ? `飛ぶ：PC = ${H8(S(jlAt).pc)}` : '飛ばない', 'callout', { parent: g, size: 14, max: rw });
      }
      if (s === 3) {
        // the flags after each instruction from the compare on: Z moves, C and S stay
        const hy = ly + 90, rows = [cmpAt, jlAt, luiTx, luiTx + 1];
        k.text(rx, hy, 'それぞれの命令のあと', 'cp-lbl', { parent: g, size: 12 });
        rows.forEach((n, j) => {
          if (n > kk) return;
          const y = hy + 24 + j * 30;
          k.text(rx, y + 5, `${n} ${INS.get(n).op}`, 'cp-name', { parent: g, size: 12 });
          S(n).f.forEach((on, m) => { k.circle(rx + 84 + m * 28, y, 10.5, `cp-lamp${on ? ' on' : ''}`, g); k.text(rx + 84 + m * 28, y + 4, 'CZSO'[m], 'cp-lamp-t', { parent: g, anchor: 'middle', size: 11 }); });
        });
      }
      return;
    }
    // narrow: the registers, the compare and the lamps; the jump as three lines
    const y0 = 28, bw = (W - 8) / 2;
    regBox(k, g, pad, y0, bw, 30, 'r2', HX(st.r[2]), false, 12);
    regBox(k, g, pad + bw + 8, y0, bw, 30, 'r3', HX(st.r[3]), false, 12);
    if (s >= 1 && s <= 2) k.text(pad, y0 + 54, `CMP：${cmpS.r[2]} − ${cmpS.r[3]} = ${sx((cmpS.r[2] - cmpS.r[3]) >>> 0, 32)}`, 'cp-v', { parent: g, size: 13, max: W });
    if (s === 0) k.text(pad, y0 + 54, `i（${st.r[2]}）と長さ（${st.r[3]}）を読む`, 'cp-lbl', { parent: g, size: 12.5, max: W });
    const f = s === 1 || s === 2 ? cmpS.f : st.f;
    lamps(pad, y0 + 92, 15, f, FLAGSAY, 58);
    if (s === 2) {
      const ys = y0 + 142, rh = 25, list = [INS.get(jlAt).pc, jmpPc, S(jlAt).pc];
      list.forEach((a, j) => {
        const i = byPc.get(a);
        k.rect(pad, ys + j * rh, W * 0.6, rh - 3, `cp-line${j === 1 ? ' skip' : ' pc'}`, 3, g);
        k.text(pad + 6, ys + j * rh + 15, `${HX(a)}  ${i ? asm(i) : 'JMP（出口へ）'}`, 'cp-name', { parent: g, size: 11.5, max: W * 0.6 - 8 });
      });
      const x = pad + W * 0.6 + 4, ya = ys + rh / 2, yb = ys + 2 * rh + rh / 2;
      k.path(`M${x},${ya} C${x + 30},${ya} ${x + 30},${yb} ${x + 6},${yb}`, 'cp-jump', g);
      k.text(x + 34, (ya + yb) / 2 + 4, 'S ≠ O：飛ぶ', 'callout', { parent: g, size: 12 });
    }
    if (s === 3) {
      const rows = [cmpAt, jlAt, luiTx, luiTx + 1], hy = y0 + 150;
      rows.forEach((n, j) => {
        if (n > kk) return;
        const y = hy + j * 26;
        k.text(pad, y + 4, `${n} ${INS.get(n).op}`, 'cp-name', { parent: g, size: 11.5 });
        S(n).f.forEach((on, m) => { k.circle(pad + 86 + m * 26, y, 10, `cp-lamp${on ? ' on' : ''}`, g); k.text(pad + 86 + m * 26, y + 4, 'CZSO'[m], 'cp-lamp-t', { parent: g, anchor: 'middle', size: 11 }); });
      });
    }
  },

  // 7. loads and stores: the global, the string's byte, and the serial port's register
  mem(k, g, s, u) {
    const { narrow, pad, W } = lay(k);
    const RANGE = [[luiTx - 1, stTx], [stTx, ldbAt], [ldbAt, stbAt]][s];
    const kk = stepAt(k, u, RANGE[0], RANGE[1]), st = S(kk), ins = INS.get(kk), pst = S(kk - 1);
    title(k, g, pad, narrow ? 18 : pad + 16, `${kk} 命令目　${asm(ins)}`, narrow ? 13 : 15);
    const txA = FW.syms.SERIAL_TX_ADDR, svA = FW.syms.sv_0, s0A = FW.syms.s_0, txv = FW.words[HX(txA).toLowerCase()];
    const bp = st.bp, line = RUN.first_line;
    // the firmware's data: the string's bytes on top, the words under them
    const top = narrow ? 28 : pad + 34, dh = narrow ? 90 : 132;
    k.rect(pad, top, W, dh, 'cp-mem m-data', 8, g);
    k.text(pad + 10, top + 17, 'ファームウェアのデータ（RAM）', 'cp-lbl', { parent: g, size: narrow ? 11 : 12 });
    const nb = narrow ? 14 : Math.min(line.length, Math.floor((W - 20) / 22)), cbw = (W - 20) / nb, by = top + (narrow ? 24 : 30);
    let pByte = null;
    for (let j = 0; j < nb; j++) {
      const x = pad + 10 + j * cbw, on = j === 0 && kk >= ldbAt;
      k.rect(x, by, cbw - 2, narrow ? 20 : 26, `cp-word${on ? ' new' : ''}`, 2, g);
      k.text(x + (cbw - 2) / 2, by + (narrow ? 14 : 18), line[j] === ' ' ? '␣' : line[j], 'cp-tty-t', { parent: g, anchor: 'middle', size: 12 });
      if (j === 0) pByte = { x: x + cbw / 2, y: by + (narrow ? 20 : 26) };
    }
    k.text(pad + W - 10, top + 17, `${HX(s0A)} から：s.data`, 'cp-addr', { parent: g, size: 11, anchor: 'end' });
    const wbw = narrow ? (W - 30) / 2 : 214, wy = by + (narrow ? 24 : 38), wh = narrow ? 36 : 42;
    const wordAt = (x, a, name, v, hot) => {
      k.rect(x, wy, wbw, wh, `cp-word${hot ? ' new' : ''}`, 4, g);
      k.text(x + 8, wy + 14, `${HX(a)} ${name}`, 'cp-addr', { parent: g, size: 11, max: wbw - 12 });
      k.text(x + 8, wy + wh - 8, H8(v), 'cp-v', { parent: g, size: narrow ? 12 : 13 });
      return { x: x + wbw / 2, y: wy + wh };
    };
    const pTx = wordAt(pad + 10, txA, 'SERIAL_TX_ADDR', txv, kk === ldTx);
    wordAt(pad + 20 + wbw, svA, narrow ? 'sv_0' : 'sv_0：文字の番地と長さ', FW.words[HX(svA).toLowerCase()], false);
    // the CPU
    const cy = top + dh + (narrow ? 8 : 26), cpuH = narrow ? 36 : 54;
    k.rect(pad, cy, W, cpuH, 'card', 8, g);
    const rbw = (W - 30) / 2, rr = (i) => ins && ins.r1 === i && !['ST', 'STB', 'PUSH', 'CMP'].includes(ins.op) && st.r[i] !== pst.r[i];
    regBox(k, g, pad + 10, cy + 6, rbw, cpuH - 12, 'r1', H8(st.r[1]), rr(1), narrow ? 12 : 14);
    regBox(k, g, pad + 20 + rbw, cy + 6, rbw, cpuH - 12, 'r3', H8(st.r[3]), rr(3), narrow ? 12 : 14);
    const pR1 = { x: pad + 10 + rbw / 2, y: cy + cpuH / 2 }, pR3 = { x: pad + 20 + rbw * 1.5, y: cy + cpuH / 2 };
    // the stack and the device
    const ly = cy + cpuH + (narrow ? 8 : 26), lw = (W - 14) / 2, sh = narrow ? 20 : 36, lh = (narrow ? 24 : 30) + 3 * (sh + 4) + 4;
    k.rect(pad, ly, lw, lh, 'cp-mem m-stack', 8, g);
    k.text(pad + 10, ly + 18, narrow ? 'スタック' : 'スタック（print_str の枠）', 'cp-lbl', { parent: g, size: narrow ? 11 : 12, max: lw - 16 });
    const slotPos = {};
    [[bp - 4, 's'], [bp - 8, 'i'], [bp - 12, 'tx']].forEach(([a, name], j) => {
      const y = ly + (narrow ? 22 : 26) + j * (sh + 4), idx = (a - 0x1FFFFFD4) / 4, v = st.stack[idx], hot = v !== pst.stack[idx];
      k.rect(pad + 8, y, lw - 16, sh, `cp-word used${hot ? ' new' : ''}`, 3, g);
      k.text(pad + 16, y + sh / 2 + 4, narrow ? name : `BP${a - bp}　${name}`, 'cp-addr', { parent: g, size: 11 });
      k.text(pad + lw - 14, y + sh / 2 + 4, narrow ? HX(v) : H8(v), 'cp-v', { parent: g, size: narrow ? 11 : 13, anchor: 'end' });
      slotPos[name] = { x: pad + lw / 2, y: y + sh / 2 };
    });
    const dx = pad + lw + 14;
    k.rect(dx, ly, lw, lh, 'cp-mem m-io', 8, g);
    k.text(dx + 10, ly + 18, narrow ? '装置' : `装置（${HX(ISA.io_base)} から）`, 'cp-lbl', { parent: g, size: narrow ? 11 : 12, max: lw - 16 });
    const sent = s === 2 && kk >= stbAt;
    const sy0 = ly + (narrow ? 22 : 26);
    k.rect(dx + 8, sy0, lw - 16, sh, `cp-word${sent ? ' new' : ''}`, 3, g);
    k.text(dx + 16, sy0 + sh / 2 + 4, narrow ? 'シリアル' : `${HX(txv)} シリアル送信`, 'cp-addr', { parent: g, size: 11, max: lw - 30 });
    const tty = { x: dx + 8, y: sy0 + sh + 4, h: lh - (sy0 - ly) - sh - 12 };
    k.rect(tty.x, tty.y, lw - 16, tty.h, 'cp-tty', 6, g);
    k.text(tty.x + 10, tty.y + Math.min(24, tty.h / 2 + 5), sent ? '端末 > f' : '端末 >', 'cp-tty-t', { parent: g, size: 13 });
    if (sent) k.rect(tty.x + 12 + k.width('端末 > f', 13, true), tty.y + Math.min(24, tty.h / 2 + 5) - 12, 7, 15, 'cp-caret', 1, g);
    const pDev = { x: dx + lw / 2, y: sy0 + sh / 2 };
    // the value on its way: a ball from where it was read to where it goes
    const flow = (A, Cp, B, v, p) => {
      if (!A || !B) return;
      k.path(`M${A.x},${A.y} Q${Cp.x},${Cp.y} ${B.x},${B.y}`, 'cp-flow', g, { opacity: 0.4, fill: 'none' });
      const t1 = 1 - p, x = t1 * t1 * A.x + 2 * t1 * p * Cp.x + p * p * B.x, y = t1 * t1 * A.y + 2 * t1 * p * Cp.y + p * p * B.y;
      const t = HX(v), w = k.width(t, 11.5, true) + 14;
      k.rect(x - w / 2, y - 10, w, 20, 'cp-ball', 10, g);
      k.text(x, y + 4, t, 'cp-ball-t', { parent: g, anchor: 'middle', size: 11.5 });
    };
    const p = Math.min(1, subAt(k, u, RANGE[0], RANGE[1]) * 1.5), mid = (A, B) => ({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 });
    const gapX = pad + lw + 7, seg = (A, B) => [A, mid(A, B), B], inR1 = { x: pad + 70, y: cy + cpuH / 2 }, inR3 = { x: pad + 20 + rbw + 70, y: cy + cpuH / 2 };
    const txSlot = { x: pad + lw * 0.62, y: slotPos.tx.y };
    if (ins && ins.op === 'LD' && kk === ldTx) flow(...seg(pTx, inR1), txv, p);
    if (ins && ins.op === 'ST' && kk === stTx) flow(...seg(inR1, txSlot), st.r[1], p);
    if (ins && ins.op === 'LDB') flow(...seg({ x: pByte.x, y: pByte.y - 6 }, inR1), st.r[1], p);
    if (ins && ins.op === 'LD' && kk === stbAt - 2) flow(txSlot, { x: gapX, y: (txSlot.y + inR3.y) / 2 }, inR3, st.r[3], p);
    if (ins && ins.op === 'STB') flow(inR1, { x: gapX, y: ly + 8 }, { x: dx + lw - 40, y: pDev.y }, st.r[1], p);
    const say = s === 0 ? `LD r1, r3：r3 の番地 ${HX(txA)} の語を r1 へ` : s === 1 ? `LDB：${HX(s0A)} の 1 バイト ${HX(S(ldbAt).r[1])}（f）を r1 へ` : `STB：r1 の 1 バイトを ${HX(txv)} へ。RAM ではなく装置`;
    if (!narrow) k.text(pad, ly + lh + 34, say, 'callout', { parent: g, size: 13, max: W });
  },

  // 8. the loop, 42 instructions a character, and the way back to fw_main
  loop(k, g, s, u) {
    const { narrow, pad, W } = lay(k);
    const a = callPs, b = RUN.ret, xs = (n) => pad + ((n - a) / (b - a)) * W;
    const k0 = s === 0 ? stepAt(k, u, RUN.first_f, jmpBack + 1) : null;
    const head = s === 0 ? k0 : s === 1 ? (REDUCED ? V.lastChar : k.lerp(RUN.first_f, V.lastChar, k.span(u, 0.02, 0.95))) : b;
    title(k, g, pad, narrow ? 18 : pad + 16, s === 1 ? `print_str の ${nf(b - a)} 命令：1 文字 ${V.perChar} 命令` : s === 0 ? `${k0} 命令目　${asm(INS.get(k0))}` : `${nf(V.lastCheck)}〜${nf(b)} 命令目：出口と戻り`, narrow ? 13 : 14, W);
    // the time line: the entry, 28 rounds, the last test and the exit
    const ty = narrow ? 42 : pad + 54, th = narrow ? 24 : 34;
    k.rect(xs(a), ty, xs(RUN.checks[0]) - xs(a), th, 'cp-band alt', 2, g);
    for (let j = 0; j < RUN.n_bodies; j++) {
      const n0 = RUN.checks[0] + j * V.perChar, n1 = n0 + V.perChar;
      k.rect(xs(n0), ty, Math.max(1, xs(n1) - xs(n0) - 0.8), th, `cp-band${j % 2 ? ' alt' : ''}${n0 > head ? ' fut' : ''}`, 1, g);
    }
    k.rect(xs(V.lastCheck), ty, xs(b) - xs(V.lastCheck), th, `cp-band alt${V.lastCheck > head ? ' fut' : ''}`, 2, g);
    RUN.serial.filter(([n]) => n <= b && n <= head).forEach(([n, ch]) => {
      const x = xs(n);
      k.line(x, ty - 3, x, ty + th, 'cp-head', g, { opacity: 0.55 });
      if (!narrow) k.text(x, ty - 7, ch === '\n' ? '⏎' : ch === ' ' ? '␣' : ch, 'cp-tty-t', { parent: g, anchor: 'middle', size: 11 });
    });
    k.text(xs(a), ty + th + 16, String(a), 'cp-idx', { parent: g, size: 11 });
    k.text(xs(b), ty + th + 16, nf(b), 'cp-idx', { parent: g, size: 11, anchor: 'end' });
    if (!narrow) k.text(xs(RUN.first_f) + 3, ty + th + 16, `${RUN.first_f}：f`, 'cp-idx', { parent: g, size: 11 });
    k.line(xs(Math.min(head, b)), ty - 14, xs(Math.min(head, b)), ty + th + 5, 'cp-head', g);
    // the terminal: what the serial port got so far
    const tyy = ty + th + (narrow ? 24 : 32), tth = narrow ? 32 : 42;
    const said = RUN.serial.filter(([n]) => n <= head && n <= b).map(([, ch]) => (ch === '\n' ? '⏎' : ch)).join('');
    k.rect(pad, tyy, W, tth, 'cp-tty', 6, g);
    k.text(pad + 10, tyy + tth / 2 + 5, `> ${said}`, 'cp-tty-t', { parent: g, size: narrow ? 12 : 14, max: W - 20 });
    // the loop's shape: test, body, exit, as blocks with the edges the run took
    const gy = tyy + tth + (narrow ? 16 : 34), gh = k.h - gy - (narrow ? 6 : 16);
    if (gh < 110) return;
    const bwid = narrow ? W * 0.58 : Math.min(290, W * 0.48), bx = pad + (narrow ? 26 : 40), bh = Math.min(narrow ? 40 : 62, (gh - 36) / 3);
    const L = RUN.labels;
    const blocks = [[`${HX(L.b_L_while_cond_1)} 条件`, 'i < s.length を CMP と JL で'], [`${HX(L.b_L_while_body_1)} 中身`, '1 文字を出して i を 1 増やす'], [`${HX(L.b_L_while_end_1)} 出口`, 'mov sp, bp・pop bp・pop lr・mov pc, lr']];
    const pos = blocks.map((_, j) => ({ x: bx, y: gy + j * (bh + 18), w: bwid, h: bh }));
    blocks.forEach(([t, d], j) => {
      const P = pos[j], on = s === 0 ? (j === 1 && k0 < jmpBack) || (j === 0 && k0 > jmpBack) : (s === 1 && j < 2) || (s === 2 && j !== 1);
      k.rect(P.x, P.y, P.w, P.h, `cp-st${on ? ' on' : ''}`, 8, g);
      k.text(P.x + 10, P.y + (P.h > 44 ? 22 : P.h / 2 + 5), t, 'cp-name', { parent: g, size: 12.5, max: P.w - 16 });
      if (P.h > 44) k.text(P.x + 10, P.y + 44, d, 'cp-lbl', { parent: g, size: 11.5, max: P.w - 16 });
    });
    const ex = bx + bwid, c0 = pos[0], c1 = pos[1], c2 = pos[2];
    const back = s === 1 || (s === 0 && k0 >= jmpBack);
    k.path(`M${ex},${c1.y + c1.h / 2} C${ex + 60},${c1.y + c1.h / 2} ${ex + 60},${c0.y + c0.h / 2} ${ex + 10},${c0.y + c0.h / 2}`, 'cp-jump', g, { opacity: back ? 1 : 0.35 });
    k.arrow(ex + 22, c0.y + c0.h / 2, ex + 2, c0.y + c0.h / 2, 'cp-jump', g);
    k.text(ex + 50, (c0.y + c0.h / 2 + c1.y + c1.h / 2) / 2 + 4, `JMP ${X.jmpOff}`, 'cp-v', { parent: g, size: narrow ? 11 : 12 });
    k.arrow(bx + 30, c0.y + c0.h, bx + 30, c1.y - 1, 'cp-jump', g);
    if (!narrow) k.text(bx + 38, c0.y + c0.h + 14, `JL で飛ぶ：${RUN.n_bodies} 回`, 'cp-lbl', { parent: g, size: 11.5 });
    const exitOn = s === 2;
    k.path(`M${bx},${c0.y + c0.h / 2} C${bx - 28},${c0.y + c0.h / 2} ${bx - 28},${c2.y + c2.h / 2} ${bx - 10},${c2.y + c2.h / 2}`, `cp-jump${exitOn ? '' : ' no'}`, g, { opacity: exitOn ? 1 : 0.3 });
    k.arrow(bx - 18, c2.y + c2.h / 2, bx - 2, c2.y + c2.h / 2, `cp-jump${exitOn ? '' : ' no'}`, g);
    if (narrow) return;
    const rx = ex + 120, rw = k.w - pad - rx;
    if (rw < 130) return;
    if (s === 2) {
      const steps = [b - 3, b - 2, b - 1, b].map((n) => INS.get(n)), q = REDUCED ? 4 : Math.ceil(k.span(u, 0.1, 0.9) * 4);
      steps.forEach((i, j) => k.text(rx, c1.y + 10 + j * 24, `${i.n}　${asm(i)}`, 'cp-name', { parent: g, size: 12, opacity: j < q ? 1 : 0.3, max: rw }));
      const fin = S(b);
      regBox(k, g, rx, c2.y + 14, Math.min(rw, 210), 32, 'PC', H8(q >= 4 ? fin.pc : S(b - 1).pc), q >= 4, 13);
      if (q >= 4) k.text(rx, c2.y + 68, `fw_main の ${V.retLine} 行目へ`, 'callout', { parent: g, size: 13, max: rw });
    } else {
      const st = S(s === 0 ? k0 : V.lastCheck - 1), iv = st.stack[(st.bp - 8 - 0x1FFFFFD4) / 4], ip = s === 0 ? S(k0 - 1).stack[(st.bp - 8 - 0x1FFFFFD4) / 4] : iv;
      regBox(k, g, rx, c0.y, Math.min(rw, 160), 32, 'i（BP−8）', String(iv), iv !== ip, 13);
      k.text(rx, c0.y + 54, s === 0 ? `${jmpBack} 命令目の JMP で条件へ` : `どの回も ${V.perChar} 命令`, 'cp-lbl', { parent: g, size: 12, max: rw });
    }
  },

  // 9. the first character's instructions, one square each, by what they do; then one division
  why(k, g, s, u) {
    const { narrow, pad, W } = lay(k), n = RUN.first_f;
    title(k, g, pad, narrow ? 18 : pad + 16, `f までの ${n} 命令を、した仕事で色分け`, narrow ? 13 : 14, W);
    const cols = narrow ? 21 : 19, sq = Math.min(narrow ? 18 : 32, W / cols), top = narrow ? 28 : pad + 34;
    const shown = REDUCED ? n : Math.ceil(k.span(u, 0, 0.6) * n);
    firstKinds.forEach((kd, j) => {
      const x = pad + (j % cols) * sq, y = top + Math.floor(j / cols) * sq;
      k.rect(x, y, sq - 2, sq - 2, `cp-sq k-${kd}${j >= shown ? ' fut' : ''}`, 3, g);
      if (!narrow && (j + 1) % 10 === 0) k.text(x + sq / 2 - 1, y + sq / 2 + 4, String(j + 1), 'on-fill', { parent: g, anchor: 'middle', size: 11 });
    });
    const ly = top + Math.ceil(n / cols) * sq + (narrow ? 8 : 18), lc = 2, lw = W / lc, lh = narrow ? 17 : 25;
    KINDS.forEach(([kd, say], j) => {
      const x = pad + (j % lc) * lw, y = ly + Math.floor(j / lc) * lh, c = countKind(kd);
      k.rect(x, y, 12, 12, `cp-sq k-${kd}`, 3, g);
      k.text(x + 18, y + 10.5, c ? `${say} ${c}` : say, 'cp-lbl', { parent: g, size: 11, max: lw - 22 });
    });
    // one division on line 70, at the same size: the CPU has no divide instruction
    const dy = ly + Math.ceil(KINDS.length / lc) * lh + (narrow ? 16 : 30);
    const dsq = Math.min(sq, (k.h - dy - 18) / Math.ceil(V.div / cols));
    if (dsq < 5) return;
    k.text(pad, dy, `70 行目の割り算 1 回：${V.div} 命令（同じ大きさの目で）`, 'h', { parent: g, size: narrow ? 12 : 13.5, max: W });
    const dshown = REDUCED ? V.div : Math.ceil(k.span(u, 0.4, 1) * V.div);
    divKinds.forEach((kd, j) => {
      const x = pad + (j % cols) * dsq, y = dy + 10 + Math.floor(j / cols) * dsq;
      k.rect(x, y, dsq - 2, dsq - 2, `cp-sq k-${kd}${j >= dshown ? ' fut' : ''}`, 2, g);
    });
    const sy = dy + 10 + Math.ceil(V.div / cols) * dsq + 18, counts = KINDS.map(([kd, say]) => [say, divKinds.filter((x) => x === kd).length]).filter((x) => x[1]);
    if (!narrow && sy < k.h - 4) k.text(pad, sy, `割り算の内訳：${counts.map(([say, c]) => `${say} ${c}`).join('、')}`, 'cp-lbl', { parent: g, size: 12, max: W });
  },
};
FIGS.stack.dur = 2600; FIGS.mem.dur = 3000; FIGS.flags.dur = 1800; FIGS.loop.dur = 3200; FIGS.const.dur = 2200; FIGS.cycle.dur = 2400; FIGS.why.dur = 1800; FIGS.regs.dur = 1400; FIGS.word.dur = 1600;

// ---- the chapter: the course follows the step being read with these figures ----
course({
  V, X, FIGS, map: '機械',
  sources: [
    `数：myemu に build/firmware_linked.mbin を build/disk.img の写しで走らせ、--trace で命令を 1 つずつ、--step N で N 命令目のあとのレジスタと、--mem でスタックの ${(S(0).stack || []).length} 語を書き出させた（${(C.date || '').slice(0, 10)}、${Object.entries(C.sources || {}).map(([kk, v]) => `${kk} ${v}`).join('、')}）。同じ命令の数で 2 回走らせ、同じ出力になるのを確かめている。${nf(RUN.end)} 命令をトレースし、${nf(RUN.runs)} 回の実行は ${RUN.emu_s} 秒。`,
    `ファームウェアは、record.py がピン留めされたコミットから作り直して（qa/runners/build_toolchain.py、build/course-sandbox/learn-cpu/）、build のものとバイトまで同じことを確かめた。アセンブリはその出力。cpu.v のクロックの数は、cpu.v の EXECUTE の段の行き先から数えた（cpu.v は走らせていない）。`,
    '作り方：python3 docs/atlas/pages/learn-cpu/record.py が走らせて data/chapter.json に書く（1 秒ほど）。make atlas がページにする。',
  ],
});
