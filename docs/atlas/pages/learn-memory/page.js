// 第 6 章「メモリ：番地は誰のものか」. The text and its code scroll on the left; the figure on the right stays and shows
// the step being read. Every figure is drawn from data/chapter.json: the page tables read from the stopped machine
// (record.py), the interrupt of chapter 4・5 from the whole map's run, and peek.py's three runs.
// include: _course/course.js

// ---- the run, in the numbers the text quotes ----
const F = C.films, FX = C.facts, WK = C.walk, RUN = C.run;
const SP = Object.fromEntries(C.spaces.map((s) => [s.program, s]));
const ED = SP.editor, TERM = C.others.find((o) => o.program === 'terminal'), SH = C.others.find((o) => o.program === 'sh');
const H8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(8, '0')}`);
const HX = (x, w = 0) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(w, '0')}`);
const V_ = 1, W_ = 2, X_ = 4, U_ = 8, A_ = 16, D_ = 32;
const FLAGS = [['V', V_], ['W', W_], ['X', X_], ['U', U_], ['A', A_], ['D', D_]];
const flagsOf = (e) => FLAGS.filter(([, b]) => e & b).map(([n]) => n).join('・');
const PAGE = FX.PAGE_SIZE;
const textPages = Math.ceil(ED.header.text_size / PAGE), dataPages = Math.ceil(ED.header.data_size / PAGE);
const runsOf = (sp, pdi) => (sp.tables[String(pdi)] || []);
const entriesOf = (sp, pdi) => runsOf(sp, pdi).flatMap(([i, n, f, fl]) => Array.from({ length: n }, (_, j) => [i + j, f + j * PAGE, fl]));
const edText = entriesOf(ED, WK.pdi);
const untouched = edText.filter(([i, , fl]) => i < textPages && !(fl & A_)).length;
const ST = C.frame ? C.frame.store : null;
const stackEntries = ST ? entriesOf(ED, ST.pdi) : [];
const heapPdi = Number(Object.keys(ED.own).find((k) => ED.dir.some(([a, , kind]) => kind === 'heap' && +k === a)));
const shPages = entriesOf(SP.sh, WK.pdi).length;
const HEAP_PDI = heapPdi, STACK_PDI = ST ? ST.pdi : null;
const ownCls = (pdi, fl) => (pdi === HEAP_PDI ? 'k-heap' : pdi === STACK_PDI ? 'k-stack' : fl & X_ ? 'k-code' : 'k-data');
const dirValid = ED.dir.reduce((a, r) => a + r[1], 0);
const kRuns = ED.dir.filter((r) => !r[3]);
const kFirst = kRuns[0][0], kLast = kRuns[kRuns.length - 1][0] + kRuns[kRuns.length - 1][1] - 1;
const pool = C.pool, frames = pool.frames;
const edFrames = frames.filter(([, o]) => o === ED.pid).length + frames.filter((f, i) => f[0] === 'dir' && pool.first + i * PAGE === ED.pdbr).length
  + Object.keys(ED.own).length;
const PR = C.probes, P0 = PR.find((p) => p.addr === 0x40000000), P3 = PR.find((p) => p.addr === 0x40001000), P1 = PR.find((p) => /page fault/.test(p.terminal.join(' '))), P2 = PR.find((p) => /privilege/.test(p.terminal.join(' ')));
const pidLine = (p) => p.terminal.find((l) => l.startsWith('[pid')) || '';
const MIB = 1 << 20;
const sizeLabel = (a) => (a >= 2 ** 30 ? `${a / 2 ** 30}G` : a >= MIB ? `${a / MIB}M` : '0');
const OWN_NAME = { text: 'コードとデータ', heap: 'ヒープ', stack: 'スタック' };
const V = {
  tickAt: F.at, writeA: F.pdbr_write[0], writeB: F.pdbr_write[1], afterWrite: F.irq_resume + 13 - F.pdbr_write[1], toSeat: String(F.to),
  leaveAt: RUN ? RUN.first_editor_event.i : null, tlb: FX.TLB_SIZE, pdi: String(WK.pdi), pti: String(WK.pti), dirValid, kEntries: C.kernel_entries,
  textPages, untouched, dataPages, stackPages: FX.USER_STACK_PAGES, tlbSlot: String((WK.va >>> 12) % FX.TLB_SIZE), shPages,
  stPdi: ST ? String(ST.pdi) : null, stPti: ST ? String(ST.pti) : null, heapPdi: String(heapPdi), kFirst: String(kFirst), kLast: String(kLast),
  rwxFrames: (FX.KERNEL_RAM_SIZE - pool.first) / PAGE, frames: frames.length, rwxMiB: FX.KERNEL_RAM_SIZE / MIB, ramMiB: FX['emu.RAM_SIZE'] / MIB,
  edFrames, edPages: ED.pages, kTableKiB: C.kernel_entries * PAGE / 1024, pfBit: FX.IRQ_CAUSE_PAGE_FAULT, pvBit: FX.IRQ_CAUSE_PRIVILEGE_VIOLATION,
  aRead: FX.ACCESS_READ, aWrite: FX.ACCESS_WRITE, aExec: FX.ACCESS_EXECUTE, aPriv: FX.ACCESS_PRIVILEGE,
  p1pdi: P1 ? String(P1.addr >>> 22) : null, ownCount: Object.keys(ED.own).length, stackA: stackEntries.filter(([, , fl]) => fl & A_).length,
};
const X = {
  base: H8(ED.header.entry & ~0xFFF), ownList: ED.dir.filter((r) => r[3]).map(([a, , kind]) => `${a} 番（${H8(a * 4194304)}〜、${OWN_NAME[kind] || kind}）`).join('、'),
  pdbrReg: H8(FX.MMU_PDBR_ADDR), faultAddrReg: H8(FX.MMU_FAULT_ADDR), edPd: H8(ED.pdbr), kPd: H8(C.shared_pd), bootPd: H8(C.boot_pd),
  va: H8(WK.va), waitAt: H8(WK.symbol_at), vaNext: H8(WK.va + 4), off: HX(WK.off), pdeAddr: H8(WK.pde_addr), pde: H8(WK.pde), table: H8(WK.table),
  pteAddr: H8(WK.pte_addr), pte: H8(WK.pte), frame: H8(WK.frame), pa: H8(WK.pa), word: H8(WK.word), vpn: HX(WK.va >>> 12),
  stPde: ST ? H8(ST.pde) : '?', stPte: ST ? H8(ST.pte) : '?', stFrame: ST ? H8(ST.frame) : '?', endR6: C.frame ? H8(C.frame.r6) : '?',
  tPd: H8(TERM.pdbr), tPde: H8(TERM.pde), tPte: H8(TERM.pte), tPa: H8(TERM.pa), tDataEnd: H8(TERM.ranges.data[1]),
  sPd: H8(SH.pdbr), sPde: H8(SH.pde), poolFirst: H8(pool.first), poolEnd: H8(pool.end),
  aliasPte: H8(C.alias[1].pte), p1: P1 ? H8(P1.addr) : '?', p1t: P1 ? pidLine(P1) : '?', p2: P2 ? H8(P2.addr) : '?', p2t: P2 ? pidLine(P2) : '?',
  p2k: P2 ? P2.kernel.find((l) => /fault addr/.test(l)) : '?', p3: P3 ? H8(P3.addr) : '?', p3t: P3 ? pidLine(P3) : '?',
  p3code: P3 ? (pidLine(P3).match(/exited with (-?\d+)/) || [])[1] : '?', p3hex: P3 && P3.word != null ? H8(P3.word) : '?', p0code: P0 ? (pidLine(P0).match(/exited with (-?\d+)/) || [])[1] : '?', p0hex: P0 ? H8(P0.word) : '?',
};

// ---- the machine's words, as the CPU decodes them (runtime/MyEmulator/src/instruction.rs) ----
const OPS = { 0x01: 'mov', 0x02: 'movi', 0x04: 'store', 0x1B: 'call', 0x3E: 'syscall' };
const REG = (n) => (n === 8 ? 'pc' : n === 12 ? 'lr' : `r${n}`);
function decode(w) {
  const op = w >>> 26, r1 = (w >>> 21) & 31, r2 = (w >>> 16) & 31, m = OPS[op];
  if (m === 'movi') return `movi ${REG(r1)}, ${w & 0x1FFFFF}`;
  if (m === 'mov' || m === 'store') return `${m} ${REG(r1)}, ${REG(r2)}`;
  return m || HX(w, 8);
}

// ---- the parts the figures share ----
const KIND = { kernel: 'k-kern', pool: 'k-pool', kstack: 'k-kern', mmio: 'k-mmio', vram: 'k-vram', text: 'k-code', heap: 'k-heap', stack: 'k-stack' };
const KIND_NAME = { kernel: 'カーネル', pool: 'フレーム', kstack: '起動スタック', mmio: 'MMIO', vram: 'VRAM', text: 'コード', heap: 'ヒープ', stack: 'スタック' };
const dirKind = (sp, i) => { for (const [a, n, kind] of sp.dir) if (i >= a && i < a + n) return kind; return null; };
const fitZ = (k, base = 640) => clamp(Math.min(k.w / base, k.h / 700), 0.72, 1.15);
const isNarrow = (k) => k.w < 540;
function caption(k, g, x, y, s, cls = 'callout', o = {}) { return k.text(x, y, s, cls, { parent: g, max: o.max || k.w - x - 16, size: o.size || 13, anchor: o.anchor, opacity: o.opacity }); }
// a 32-bit word as boxes: groups = [[bits, cls, label]] from the top bit down
function bitBoxes(k, g, x, y, w, value, groups, opts = {}) {
  const gap = opts.gap ?? 8, n = 32, bw = (w - gap * (groups.length - 1)) / n, bh = opts.h || Math.max(18, Math.min(30, bw * 1.5));
  let bit = 31, xx = x;
  const spans = [];
  for (const [bits, cls, label, valueText] of groups) {
    const x0 = xx;
    for (let j = 0; j < bits; j++, bit--) {
      const one = (value >>> bit) & 1;
      k.rect(xx, y, bw - 1.5, bh, `bit ${cls}${one ? ' one' : ''}`, 2, g);
      if (bw >= 9) k.text(xx + (bw - 1.5) / 2, y + bh / 2 + 4, String(one), `bitd${one ? ' one' : ''}`, { parent: g, anchor: 'middle', size: Math.max(11, Math.min(13, bw * 0.8)) });
      xx += bw;
    }
    spans.push({ x0, x1: xx - 1.5, cls, label, valueText });
    xx += gap;
  }
  return { spans, bh };
}
function flagBoxes(k, g, x, y, bw, e, opts = {}) {
  FLAGS.forEach(([name, b], j) => {
    const one = !!(e & b), xx = x + j * (bw + 4);
    const need = opts.need && opts.need.includes(name), bad = opts.bad && opts.bad.includes(name);
    k.rect(xx, y, bw, bw, `flag${one ? ' one' : ''}${need ? ' need' : ''}${bad ? ' bad' : ''}`, 4, g);
    k.text(xx + bw / 2, y + bw * 0.5 + 1, name, `flagt${one ? '' : ' off'}`, { parent: g, anchor: 'middle', size: Math.max(11, bw * 0.42) });
    k.text(xx + bw / 2, y + bw * 0.86, one ? '1' : '0', 'small', { parent: g, anchor: 'middle', size: 11 });
  });
  return x + FLAGS.length * (bw + 4) - 4;
}
// 1024 entries of a table as a 32 x 32 grid; fill(i) gives a class or null for an empty entry
function grid32(k, g, x, y, cell, fill) {
  for (let i = 0; i < 1024; i++) {
    const cls = fill(i);
    k.rect(x + (i % 32) * cell, y + Math.floor(i / 32) * cell, cell - (cell > 6 ? 1.2 : 0.6), cell - (cell > 6 ? 1.2 : 0.6), cls || 'cell', cell > 8 ? 1.5 : 0.5, g);
  }
  return (i) => ({ x: x + (i % 32) * cell, y: y + Math.floor(i / 32) * cell });
}
// the TLB: 64 slots around a ring; state(i) gives 'used', 'gone', 'hit' or ''
function ring(k, g, cx, cy, r, state, opts = {}) {
  const n = FX.TLB_SIZE, sw = Math.max(5, Math.min(14, (2 * Math.PI * r) / n - 2));
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / n) * 2 * Math.PI, sx = cx + Math.cos(a) * r, sy = cy + Math.sin(a) * r;
    k.put('rect', { x: sx - sw / 2, y: sy - sw / 2, width: sw, height: sw, rx: 2, class: `slot ${state(i) || ''}`, transform: `rotate(${(a * 180) / Math.PI + 90} ${sx} ${sy})` }, g);
  }
  if (opts.label) k.text(cx, cy - 4, opts.label, 'h', { parent: g, anchor: 'middle', size: opts.size || 13 });
  if (opts.sub) k.text(cx, cy + 14, opts.sub, 'small', { parent: g, anchor: 'middle', size: 11, max: r * 1.7 });
  return (i) => { const a = -Math.PI / 2 + (i / n) * 2 * Math.PI; return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }; };
}
function regBox(k, g, x, y, w, h, label, value, hot, z = 1) {
  k.rect(x, y, w, h, `reg${hot ? ' hot' : ''}`, 6, g);
  k.text(x + 10, y + 17 * z, label, 'lbl', { parent: g, size: 11.5 * z, max: w - 20 });
  k.text(x + 10, y + h - 10 * z, value, `hexv${hot ? ' on' : ''}`, { parent: g, size: 15 * z, max: w - 20 });
}
// a table entry as its 32 bits: the frame's 20, 6 bits nobody uses, the 6 flags (D A U X W V from bit 5 down)
function entryWord(k, g, x, y, w, e, opts = {}) {
  const gap = 6, bw = (w - 2 * gap) / 32, bh = opts.h || clamp(bw * 1.3, 16, 26), pos = {};
  let xx = x, bit = 31;
  for (const [n, cls] of [[20, 'd'], [6, 'o'], [6, 't']]) {
    for (let j = 0; j < n; j++, bit--) {
      const one = (e >>> bit) & 1;
      pos[bit] = xx;
      k.rect(xx, y, bw - 1.2, bh, `bit ${cls}${one ? ' one' : ''}`, 2, g);
      if (bw >= 10) k.text(xx + (bw - 1.2) / 2, y + bh / 2 + 4, String(one), `bitd${one ? ' one' : ''}`, { parent: g, anchor: 'middle', size: clamp(bw * 0.75, 11, 13) });
      xx += bw;
    }
    xx += gap;
  }
  k.text(x + 10 * bw, y + bh + 16, opts.frameLabel || '', 'small', { parent: g, anchor: 'middle', size: 11.5, max: 20 * bw });
  if (bw * 6 > 40) k.text(pos[11] + 3 * bw, y + bh + 16, '使わない', 'small', { parent: g, anchor: 'middle', size: 11, max: 6 * bw });
  ['D', 'A', 'U', 'X', 'W', 'V'].forEach((L, j) => {
    const b = 5 - j, px = pos[b] + (bw - 1.2) / 2, one = (e >>> b) & 1, need = opts.need && opts.need.includes(L), bad = opts.bad && opts.bad.includes(L);
    k.text(px, y + bh + 16, L, need ? 'ok' : bad ? 'no' : `flagt${one ? '' : ' off'}`, { parent: g, anchor: 'middle', size: bw < 12 ? 11 : 12.5 });
    if (need || bad) k.rect(pos[b] - 2, y - 2, bw + 2.8, bh + 4, `lit thin${bad ? ' s-coral' : ''}`, 3, g);
  });
  return { bh, bw };
}
const regionCls = (sp, i) => { const kind = dirKind(sp, i); return kind ? KIND[kind] : null; };
const KDIR = { dir: ED.dir.filter((r) => !r[3]) };

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // §1: PDBR swings from the kernel's directory to the Editor's; the TLB's 64 slots are emptied; the interrupt runs on
  mmu(k, g, s, u) {
    const pad = 18, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const swing = s === 0 ? (REDUCED ? 1 : k.span(u, 0.2, 0.8)) : 1;
    const rh = narrow ? 44 : 58;
    regBox(k, g, pad, pad, W, rh, `PDBR（${X.pdbrReg}）：MMU が引くディレクトリ`, swing < 0.5 ? `${X.kPd}　カーネルの表` : `${X.edPd}　Editor の表`, swing >= 0.5, narrow ? 0.85 : 1);
    const top = pad + rh + (narrow ? 30 : 48);
    const cell = narrow ? clamp(Math.floor(Math.min((W - 2 * 44 - 30) / 64, (k.h - top - 40) / 32) * 2) / 2, 2.5, 6) : clamp(Math.floor(Math.min((W - 170) / 64, (k.h * 0.36) / 32)), 4, 8);
    const gw = 32 * cell, gap = narrow ? 12 : 22, xs = [pad, pad + gw + gap];
    [[KDIR, X.kPd, 'カーネル'], [ED, X.edPd, 'Editor']].forEach(([sp, addr, name], j) => {
      const x = xs[j], on = (j === 1) === (swing >= 0.5);
      grid32(k, g, x, top, cell, (i) => regionCls(sp, i));
      k.rect(x - 3, top - 3, gw + 5, gw + 5, on ? 'lit' : 'hole', 4, g);
      k.text(x + gw / 2, top - 9, narrow ? name : `${name}の表（${addr}）`, 'h', { parent: g, anchor: 'middle', size: (narrow ? 11.5 : 12.5) * z, max: gw + 10 });
    });
    const tx = k.lerp(xs[0], xs[1], swing) + gw / 2;
    k.arrow(pad + (narrow ? 40 : 70), pad + rh, tx, top - (narrow ? 22 : 26), 'arrow', g);
    // the key, beside the grids
    if (!narrow) {
      const lx = xs[1] + gw + 22;
      [['k-kern', 'カーネル'], ['k-pool', 'フレームの写し'], ['k-io', 'MMIO・VRAM'], ['k-code', 'コード'], ['k-heap', 'ヒープ'], ['k-stack', 'スタック']].forEach(([c2, l], j) => {
        const yy = top + 8 + j * 20;
        k.rect(lx, yy - 10, 11, 11, c2 === 'k-io' ? 'k-mmio' : c2, 2, g); k.text(lx + 17, yy, l, 'small', { parent: g, size: 11.5, max: k.w - lx - 30 });
      });
      k.text(lx, top + 8 + 6 * 20 + 6, '1 マスが 1 項目', 'small', { parent: g, size: 11, max: k.w - lx - 20 });
    }
    // the TLB
    const wipe = s === 0 ? 0 : s === 1 ? (REDUCED ? 1 : k.span(u, 0.1, 0.9)) : 1;
    const state = (i) => (i / FX.TLB_SIZE < wipe ? 'gone' : 'used');
    let rx, ry, r;
    if (narrow) { r = Math.min(46, (k.w - xs[1] - gw - 24) / 2, gw / 2); rx = k.w - pad - r - 2; ry = top + gw / 2; if (xs[1] + gw + 10 > rx - r) { rx = xs[1] + gw / 2; ry = top + gw + 52; } }
    else { r = Math.min(82, (k.h - top - gw - 150) / 2.2); rx = pad + r + 8; ry = top + gw + 46 + r; }
    ring(k, g, rx, ry, r, state, { label: `TLB ${V.tlb}`, sub: narrow ? null : s === 0 ? '前の控え' : s === 1 ? (wipe < 1 ? 'flush_tlb' : '全部 空') : '消えた直後', size: (narrow ? 11.5 : 13) * z });
    if (s === 1 && wipe > 0 && wipe < 1) {
      const a0 = -Math.PI / 2, a1 = a0 + wipe * 2 * Math.PI;
      k.path(`M${rx + Math.cos(a0) * r},${ry + Math.sin(a0) * r} A${r},${r} 0 ${wipe > 0.5 ? 1 : 0} 1 ${rx + Math.cos(a1) * r},${ry + Math.sin(a1) * r}`, 'wipe', g);
    }
    if (narrow) {
      const say = [`割り込みの ${nf(V.writeA)}〜${nf(V.writeB)} 命令目に書く`, 'set_pdbr → flush_tlb：控えを全部消す', `iret まで あと ${nf(V.afterWrite)} 命令`][s];
      caption(k, g, pad, k.h - 10, say, 'callout', { size: 12 });
      return;
    }
    // where in the interrupt this happens: a line from its start to the iret, with the PDBR write on it
    const tx0 = rx + r + 36, tw = k.w - pad - tx0, ty = ry - 6, end = F.irq_resume + 13, Xt = (i) => tx0 + (i / end) * tw;
    k.text(tx0, ty - 50, `割り込みの中（${nf(V.tickAt)} 命令目から）`, 'h', { parent: g, size: 12.5 * z, max: tw });
    k.line(tx0, ty, tx0 + tw, ty, 'tl', g);
    const marks = [[0, '入口', 1], [V.writeB, 'PDBR', -1], [end, 'iret', 1]];
    marks.forEach(([i, l, side], j) => {
      k.line(Xt(i), ty - 8, Xt(i), ty + 8, 'tick', g);
      const anchor = j === 0 ? 'start' : 'end', dy = side > 0 ? 24 : -26;
      k.text(Xt(i), ty + dy, `${l} ${nf(i)}`, j === 1 ? 'callout' : 'small', { parent: g, anchor, size: 11.5 });
    });
    if (s >= 1) k.rect(Xt(V.writeA), ty - 5, Math.max(3, Xt(V.writeB) - Xt(V.writeA)), 10, 'f-blue', 2, g);
    if (s === 2) {
      const a = REDUCED ? 1 : k.span(u, 0.1, 0.8);
      k.rect(Xt(V.writeB), ty - 4, (Xt(end) - Xt(V.writeB)) * a, 8, 'k-kern', 2, g);
      k.text(tx0, ty + 66, `PDBR のあと ${nf(V.afterWrite)} 命令、カーネルは`, 'callout', { parent: g, size: 12.5 * z, max: tw, opacity: a });
      k.text(tx0, ty + 86, 'Editor の表の上で走り続ける（7 節）', 'callout', { parent: g, size: 12.5 * z, max: tw, opacity: a });
      k.text(tx0, ty + 110, 'TLB の 1 枠：vpn → pfn、flags、user、valid', 'small', { parent: g, size: 11.5, max: tw });
    } else {
      k.text(tx0, ty + 66, s === 0 ? `PDBR を書くのは ${nf(V.writeA)}〜${nf(V.writeB)} 命令目` : 'set_pdbr → flush_tlb', 'callout', { parent: g, size: 12.5 * z, max: tw });
      k.text(tx0, ty + 86, s === 0 ? '控えの中身は記録に残らない' : '64 枠の valid を全部 false に', 'small', { parent: g, size: 11.5, max: tw });
    }
  },

  // §2: the instruction after the syscall, then its address cut into 10 + 10 + 12 bits
  bits(k, g, s, u) {
    const pad = 18, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const lh = narrow ? 21 : 30, words = WK.around, base = WK.va - 8;
    const showList = !(narrow && s === 2);
    let y = pad + 14;
    if (showList) {
      k.text(pad, y, 'sys_wait_notification（Editor のコード）', 'h', { parent: g, size: 13 * z, max: W });
      words.forEach((w, j) => {
        const yy = y + 10 + j * lh, on = j === 2, addr = base + j * 4;
        k.rect(pad, yy, W, lh - 4, `word${on ? ' on' : ''}`, 3, g);
        k.text(pad + 8, yy + lh / 2 + 2, H8(addr), 'addr', { parent: g, size: narrow ? 11 : 12 });
        if (!narrow) k.text(pad + 110, yy + lh / 2 + 2, H8(w), 'addr', { parent: g, size: 12 });
        k.text(pad + (narrow ? 96 : 212), yy + lh / 2 + 2, decode(w), 'mn', { parent: g, size: narrow ? 11.5 : 13 });
        if (on) k.text(pad + W - 8, yy + lh / 2 + 2, 'PC', 'callout', { parent: g, anchor: 'end', size: 12.5 });
      });
      y += 10 + 4 * lh + (narrow ? 8 : 16);
      if (s === 0) caption(k, g, pad, y + 6, 'iret：SR の U が 1、PC ← syscall の次', 'callout', { size: 12.5 * z });
      if (s === 1) {
        caption(k, g, pad, y + 6, `translate_addr(${X.va}, 実行, ユーザー)`, 'callout', { size: 12.5 * z });
        if (!narrow) k.text(pad, y + 26, `TLB に ${X.vpn} の控えは無い → 表を 2 段たどる`, 'small', { parent: g, size: 12, max: W });
      }
      y += narrow ? 22 : 54;
    }
    const split = s === 2 ? (REDUCED ? 1 : k.span(u, 0.05, 0.6)) : 0, gap = 2 + split * (narrow ? 8 : 18);
    const groups = s === 2 ? [[10, 'd', 'ディレクトリの番号', V.pdi], [10, 't', '表の番号', V.pti], [12, 'o', 'ページの中の位置', X.off]] : [[10, 'd'], [10, 't'], [12, 'o']];
    const by = narrow && s === 2 ? pad + 40 : y + 6;
    k.text(pad, by - 10, s === 2 ? `${X.va} の 32 ビット` : `番地 ${X.va}`, 'h', { parent: g, size: 13 * z });
    const { spans, bh } = bitBoxes(k, g, pad, by, W, WK.va, groups, { gap, h: narrow ? 22 : 30 });
    if (s !== 2) return;
    const a = REDUCED ? 1 : k.span(u, 0.45, 0.95);
    spans.forEach(({ x0, x1, cls, label, valueText }) => {
      const mid = (x0 + x1) / 2, yy = by + bh + 8;
      k.path(`M${x0},${yy} L${x0},${yy + 6} L${x1},${yy + 6} L${x1},${yy}`, `path ${cls === 'd' ? 'dir' : cls === 't' ? 'tab' : ''}`, g, { opacity: a });
      k.text(mid, yy + (narrow ? 26 : 30 * z), valueText, 'fld big', { parent: g, anchor: 'middle', size: narrow ? 17 : 24 * z, opacity: a });
      k.text(mid, yy + (narrow ? 44 : 54 * z), label, 'small', { parent: g, anchor: 'middle', size: 11, opacity: a, max: x1 - x0 + 16 });
    });
    // the same cut as the code makes it
    const fy = by + bh + (narrow ? 82 : 96 * z), rows = [[`${X.va} >> 22`, `= ${V.pdi}`], [`(${X.va} >> 12) & 0x3FF`, `= ${V.pti}`], [`${X.va} & 0xFFF`, `= ${X.off}`]];
    rows.forEach(([l, r2], j) => {
      if (fy + j * 22 > k.h - 8) return;
      k.text(pad, fy + j * 22, l, 'mn', { parent: g, size: narrow ? 11.5 : 13, opacity: a, max: W * 0.72 });
      k.text(pad + (narrow ? W * 0.74 : 300), fy + j * 22, r2, 'mn', { parent: g, size: narrow ? 11.5 : 13, opacity: a });
    });
    if (!narrow) {
      k.text(pad, fy + 86, '10 ビット → 1024 項目 × 4 バイト = 4 KiB：表 1 つが 1 ページ', 'small', { parent: g, size: 12, opacity: a, max: W });
      k.text(pad, fy + 106, '12 ビット → ページは 4096 バイト', 'small', { parent: g, size: 12, opacity: a, max: W });
    }
  },

  // §3: the Editor's directory, 1024 entries; entry 256 and its word
  dir(k, g, s, u) {
    const pad = 18, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const cell = narrow ? Math.floor(Math.min((W * 0.52) / 32, (k.h - 70) / 32) * 2) / 2 : Math.floor(Math.min((W - 220) / 32, (k.h - 250) / 32, 13));
    const gx = pad, gy = pad + 30;
    k.text(pad, pad + 14, `Editor のディレクトリ ${X.edPd}（1024 項目）`, 'h', { parent: g, size: 13 * z, max: W });
    const at = grid32(k, g, gx, gy, cell, (i) => regionCls(ED, i));
    const c = at(WK.pdi), a = REDUCED ? 1 : k.span(u, 0, 0.5);
    k.rect(c.x - 2, c.y - 2, cell + 3, cell + 3, 'lit', 2, g, { opacity: s === 0 ? a : 1 });
    const rx = gx + 32 * cell + (narrow ? 12 : 24), rw = k.w - rx - pad;
    let y = gy + 4;
    if (s === 0) {
      const lines = [['PDBR', 'small'], [X.edPd, 'hexv'], [`+ ${V.pdi} × 4`, 'addr'], ['= 項目の物理番地', 'small'], [X.pdeAddr, 'hexv on'], ['読んだ語', 'small'], [X.pde, 'hexv on']];
      lines.forEach(([t, cls], j) => { k.text(rx, y + 14, t, cls, { parent: g, size: cls.startsWith('hexv') ? (narrow ? 13 : 15) * z : 12, max: rw, opacity: j >= 3 ? a : 1 }); y += cls === 'small' ? (narrow ? 16 : 18) : (narrow ? 20 : 24); });
    }
    if (s === 1) {
      k.text(rx, y + 14, X.pde, 'hexv on', { parent: g, size: (narrow ? 13 : 15) * z, max: rw });
      k.text(rx, y + 40, '上の 20 ビット：2 段目の表', 'small', { parent: g, size: 11.5, max: rw });
      k.text(rx, y + 60, X.table, 'hexv', { parent: g, size: (narrow ? 12.5 : 14) * z, max: rw });
      k.text(rx, y + 88, 'ここで見るのは V と U', 'callout', { parent: g, size: 12.5 * z, max: rw });
      if (!narrow) k.text(rx, y + 108, 'W・X は 2 段目で決まる', 'small', { parent: g, size: 11.5, max: rw });
    }
    if (s === 2) {
      const counts = {};
      for (const [, n, kind] of ED.dir) counts[kind] = (counts[kind] || 0) + n;
      k.text(rx, y + 12, `有効 ${V.dirValid} / 1024`, 'h', { parent: g, size: 13 * z, max: rw });
      y += 30;
      for (const kind of ['kernel', 'pool', 'kstack', 'mmio', 'vram', 'text', 'heap', 'stack']) {
        if (!counts[kind] || (narrow && ['kstack', 'mmio', 'vram'].includes(kind))) continue;
        k.rect(rx, y - 10, 11, 11, KIND[kind], 2, g);
        k.text(rx + 17, y, `${KIND_NAME[kind]} ${counts[kind]}`, 'small', { parent: g, size: 11.5, max: rw - 17 });
        y += narrow ? 16 : 21;
      }
      k.text(rx, y + 10, `カーネルの分 ${V.kEntries}`, 'callout', { parent: g, size: 12.5 * z, max: rw });
      k.text(rx, y + 28, 'どのプロセスでも同じ', 'small', { parent: g, size: 11.5, max: rw });
    }
    // the word itself, bit by bit, under the grid
    if (!narrow) {
      const wy = gy + 32 * cell + 40;
      k.text(pad, wy - 10, `256 番の語 ${X.pde}`, 'h', { parent: g, size: 12.5 * z });
      entryWord(k, g, pad, wy, W, WK.pde, { frameLabel: `表の場所 ${HX(WK.pde >>> 12, 5)}`, need: s >= 1 ? ['V', 'U'] : null });
    }
  },

  // §4: the table the directory entry names; entry 30, its flags checked against the access
  table(k, g, s, u) {
    const pad = 18, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const cell = narrow ? Math.floor(Math.min((W * 0.5) / 32, (k.h - 70) / 32) * 2) / 2 : Math.floor(Math.min((W - 220) / 32, (k.h - 270) / 32, 12));
    const gx = pad, gy = pad + 30;
    k.text(pad, pad + 14, `2 段目の表 ${X.table}（1024 項目）`, 'h', { parent: g, size: 13 * z, max: W });
    const byIdx = Object.fromEntries(edText.map(([i, , fl]) => [i, fl]));
    const at = grid32(k, g, gx, gy, cell, (i) => { const fl = byIdx[i]; if (fl == null) return null; return fl & A_ ? (fl & X_ ? 'k-code' : 'k-data') : 'cold'; });
    const c = at(WK.pti);
    k.rect(c.x - 2, c.y - 2, cell + 3, cell + 3, 'lit', 2, g);
    const rx = gx + 32 * cell + (narrow ? 10 : 24), rw = k.w - rx - pad;
    let y = gy + 4;
    if (s === 0) {
      const lines = [[`${X.table} + ${V.pti} × 4`, 'addr'], ['= 項目の物理番地', 'small'], [X.pteAddr, 'hexv on'], ['読んだ語', 'small'], [X.pte, 'hexv on'], ['上の 20 ビット：ページ', 'small'], [X.frame, 'hexv']];
      lines.forEach(([t, cls]) => { k.text(rx, y + 14, t, cls, { parent: g, size: cls.startsWith('hexv') ? (narrow ? 12.5 : 15) * z : narrow ? 11 : 12, max: rw }); y += cls === 'small' ? (narrow ? 15 : 18) : (narrow ? 19 : 25); });
    } else if (s === 1) {
      const a = REDUCED ? 1 : k.span(u, 0.1, 0.9), rows = [['U が要る（ユーザー）', '○', 'ok'], ['X が要る（実行）', '○', 'ok'], ['W は 0：書けない', '', 'small']];
      k.text(rx, y + 14, X.pte, 'hexv on', { parent: g, size: (narrow ? 12.5 : 15) * z, max: rw });
      y += 40;
      rows.forEach(([t, m, cls], j) => {
        const on = a >= (j + 1) / rows.length - 0.01;
        k.text(rx, y + j * 22, t, 'small', { parent: g, size: narrow ? 11 : 12, max: rw - 22, opacity: on ? 1 : 0.25 });
        if (m) k.text(rx + rw - 2, y + j * 22, m, cls, { parent: g, anchor: 'end', size: 15, opacity: on ? 1 : 0 });
      });
    } else {
      k.text(rx, y + 14, `A を立てて書き戻す`, 'callout', { parent: g, size: 12.5 * z, max: rw });
      k.text(rx, y + 36, `TLB の ${V.tlbSlot} 番に控える`, 'callout', { parent: g, size: 12.5 * z, max: rw });
      k.text(rx, y + 64, `コード ${V.textPages} ページ`, 'small', { parent: g, size: 12, max: rw });
      k.text(rx, y + 84, `A が 0：${V.untouched}（白い枠）`, 'small', { parent: g, size: 12, max: rw });
    }
    const ky = gy + 32 * cell + (narrow ? 14 : 22);
    if (!narrow) {
      [['k-code', 'コード（V・X・U・A）'], ['k-data', 'データ（V・W・U・A・D）'], ['cold', 'A が 0（使われていない）']].forEach(([c2, l], j) => {
        const xx = pad + j * 190; k.rect(xx, ky - 10, 11, 11, c2, 2, g); k.text(xx + 16, ky, l, 'small', { parent: g, size: 11.5, max: 170 });
      });
      const wy = ky + 44;
      k.text(pad, wy - 10, `${V.pti} 番の語 ${X.pte}`, 'h', { parent: g, size: 12.5 * z });
      entryWord(k, g, pad, wy, W, WK.pte, { frameLabel: `ページの場所 ${HX(WK.pte >>> 12, 5)}`, need: s === 1 ? ['U', 'X'] : s === 2 ? ['A'] : null, bad: s === 1 ? ['W'] : null });
    } else if (ky < k.h - 4) {
      k.rect(pad, ky - 10, 11, 11, 'cold', 2, g); k.text(pad + 16, ky, 'A が 0', 'small', { parent: g, size: 11 });
    }
  },

  // §5: from the page's frame to the word in RAM; the second walk for the store; the TLB hit after it
  ram(k, g, s, u) {
    const pad = 18, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const ram = FX['emu.RAM_SIZE'], low = FX.KERNEL_RAM_SIZE, sh = narrow ? 14 : 22;
    const y1 = pad + 26, y2 = y1 + sh + (narrow ? 24 : 44);
    const X1 = (a) => pad + (a / ram) * W, X2 = (a) => pad + (a / low) * W;
    k.text(pad, y1 - 8, `物理メモリ 0〜${V.ramMiB} MiB`, 'h', { parent: g, size: 12.5 * z });
    k.rect(pad, y1, W, sh, 'k-pool', 3, g);
    k.rect(X1(0), y1, X1(low) - pad, sh, 'k-kern', 2, g);
    k.rect(X1(FX.KERNEL_STACK_BASE), y1, X1(ram) - X1(FX.KERNEL_STACK_BASE), sh, 'k-kern', 2, g);
    if (!narrow) k.text(X1(ram / 2), y1 + sh / 2 + 4, 'まだ配っていないフレーム', 'h', { parent: g, anchor: 'middle', size: 11.5 });
    k.path(`M${X1(0)},${y1 + sh} L${X1(low)},${y1 + sh} L${pad + W},${y2} L${pad},${y2} Z`, 'zoom', g);
    k.rect(pad, y2, W, sh, 'k-pool', 3, g);
    const parts = [[0, C.image.text[0], 'band', ''], [C.image.text[0], C.image.data[1], 'k-kern', 'カーネル'], [C.heap[0], C.heap[1], 'k-heap', 'ヒープ'], [pool.first, pool.next, 'k-code', '配ったフレーム']];
    parts.forEach(([a, b, c2, l]) => { k.rect(X2(a), y2, Math.max(2, X2(b) - X2(a)), sh, c2, 0, g); if (l && (!narrow || l !== 'カーネル')) k.text((X2(a) + X2(b)) / 2, y2 + sh + 14, l, 'small', { parent: g, anchor: 'middle', size: 11 }); });
    k.text(pad, y2 - 6, `最初の ${V.rwxMiB} MiB`, 'small', { parent: g, size: 11.5 });
    const fx = X2(WK.frame), sx = ST ? X2(ST.frame) : null;
    k.line(fx, y2 - 5, fx, y2 + sh + 5, 'path', g);
    if (s === 1 && sx != null) k.line(sx, y2 - 5, sx, y2 + sh + 5, 'path tab', g);
    const y3 = y2 + sh + (narrow ? 24 : 40);
    if (s === 2 && narrow) {
      const r = Math.min(52, (k.h - y3 - 24) / 2.2), cx = pad + r + 6, cy = y3 + r + 6;
      ring(k, g, cx, cy, r, (i) => (i === +V.tlbSlot ? 'hit' : 'gone'), { label: `${V.tlbSlot} 番`, size: 12 });
      const tx = cx + r + 18, tw = k.w - tx - pad;
      k.text(tx, cy - 22, `${X.vpn} → ${HX(WK.frame >>> 12)}`, 'mn', { parent: g, size: 12, max: tw });
      k.text(tx, cy, `次の ${X.vaNext}`, 'small', { parent: g, size: 11.5, max: tw });
      k.text(tx, cy + 22, '表を読まずに当たる', 'callout', { parent: g, size: 12, max: tw });
      return;
    }
    // the page: 1024 words, and the words around the one the walk reached
    const store = s === 1 && ST, page = store ? ST.frame : WK.frame, word = store ? (C.frame.r6 & 0xFFF) / 4 : WK.off / 4;
    const cell = narrow ? clamp(Math.floor((k.h - y3 - 22) / 32 * 2) / 2, 2.5, 5) : clamp(Math.floor(Math.min((k.h - y3 - 130) / 32, (W * 0.42) / 32)), 4, 8);
    const px = pad, py = y3 + 16;
    k.text(px, py - 6, store ? `スタックのページ ${X.stFrame}` : `ページ ${X.frame}`, 'small', { parent: g, size: 11.5, max: W });
    k.path(`M${store && sx != null ? sx : fx},${y2 + sh} L${px + 32 * cell},${py} L${px},${py} Z`, 'zoom', g, { opacity: 0.6 });
    for (let i = 0; i < 1024; i++) k.rect(px + (i % 32) * cell, py + Math.floor(i / 32) * cell, cell - 0.5, cell - 0.5, i === word ? 'slot hit' : store ? 'pg st' : 'pg', 0.5, g);
    const wx = px + (word % 32) * cell, wyy = py + Math.floor(word / 32) * cell;
    k.circle(wx + cell / 2, wyy + cell / 2, cell + 5, 'ring', g);
    const rx = px + 32 * cell + (narrow ? 12 : 22), rw = k.w - rx - pad;
    if (s === 0) {
      const a = REDUCED ? 1 : k.span(u, 0.2, 0.8), lh = narrow ? 18 : 26;
      k.text(rx, py + 4, '物理番地とその語', 'small', { parent: g, size: 11.5, max: rw });
      WK.around.forEach((w, j) => {
        const yy = py + 14 + j * lh, on = j === 2, pa = WK.pa - 8 + j * 4;
        if (!narrow) k.rect(rx, yy, rw, lh - 4, `word${on ? ' on' : ''}`, 3, g, { opacity: on ? 1 : 0.85 });
        k.text(rx + 6, yy + lh / 2 + 2, narrow ? decode(w) : `${H8(pa)}  ${decode(w)}`, on ? 'mn' : 'addr', { parent: g, size: narrow ? 11 : 12, max: rw - 10, opacity: on ? 1 : a });
      });
      if (!narrow) k.text(rx, py + 14 + 4 * lh + 16, `${X.pa} の語 ${X.word}`, 'callout', { parent: g, size: 12.5 * z, max: rw, opacity: a });
      if (!narrow) k.text(rx, py + 14 + 4 * lh + 36, 'editor.mbin の同じ位置と同じ', 'small', { parent: g, size: 11.5, max: rw, opacity: a });
    }
    if (store) {
      const rows = [[`ディレクトリ [${ST.pdi}]`, X.stPde], [`表 [${ST.pti}]`, X.stPte], ['ページ', X.stFrame]], lh = narrow ? 30 : 40;
      rows.forEach(([l, v], j) => { k.text(rx, py + 8 + j * lh, l, 'small', { parent: g, size: 11.5, max: rw }); k.text(rx, py + 8 + j * lh + (narrow ? 16 : 20), v, 'hexv', { parent: g, size: (narrow ? 12 : 14) * z, max: rw }); });
      k.text(rx, py + 8 + 3 * lh + 6, `${flagsOf(ST.pte)}`, 'callout', { parent: g, size: 12.5 * z, max: rw });
      if (!narrow) k.text(rx, py + 8 + 3 * lh + 28, `終わりの枠の r6 = ${X.endR6}`, 'small', { parent: g, size: 11.5, max: rw });
    }
    if (s === 2) {
      const r = Math.min(74, rw / 2 - 8), cx = rx + r + 6, cy = py + r + 4;
      ring(k, g, cx, cy, r, (i) => (i === +V.tlbSlot ? 'hit' : 'gone'), { label: `${V.tlbSlot} 番`, sub: `${X.vpn} → ${HX(WK.frame >>> 12)}`, size: 13 });
      const yy = Math.max(py + 32 * cell, cy + r) + 30;
      k.text(pad, yy, `次の命令 ${X.vaNext}（${decode(WK.around[3])}）も同じページ`, 'small', { parent: g, size: 12, max: W });
      k.text(pad, yy + 24, `${X.vpn} を ${V.tlb} で割った余り ${V.tlbSlot}：TLB に当たり、表を読まない`, 'callout', { parent: g, size: 13 * z, max: W });
    }
  },

  // §6: the same address in three processes: each one's pages under its 256th entry, one line across them
  three(k, g, s, u) {
    const pad = 16, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const cols = [['Editor', ED, WK], ['Terminal', SP.terminal, TERM], ['sh', SP.sh, SH]];
    const n = Math.max(...cols.map(([, sp]) => Math.max(...entriesOf(sp, WK.pdi).map(([i]) => i)) + 1));
    const lab = narrow ? 50 : 96, gap = narrow ? 10 : 22, cw = Math.min(narrow ? 92 : 150, (W - lab - 2 * gap) / 3);
    const hh = narrow ? 30 : 52, top = pad + 26 + hh + (narrow ? 8 : 16);
    const resH = narrow ? 34 : 58, slot = clamp((k.h - top - resH - (narrow ? 26 : 70)) / n, 3, 12);
    const active = (j) => (s === 0 ? j < 2 : s === 1 ? j === 2 : true);
    const p = s === 2 ? 1 : REDUCED ? 1 : k.span(u, 0.05, 0.85);
    k.text(pad, pad + 14, `同じ ${X.va} を、3 つのプロセスの表で引く`, 'h', { parent: g, size: 13 * z, max: W });
    // the address axis at the left: the first page, the one walked, the last
    const Ys = (i) => top + i * slot;
    [[0, 0x40000000], [WK.pti, WK.va & ~0xFFF], [n - 1, 0x40000000 + (n - 1) * PAGE]].forEach(([i, a], j) => {
      if (narrow && j !== 1) return;
      k.text(pad + lab - 8, Ys(i) + slot / 2 + 4, narrow ? `[${i}]` : H8(a), j === 1 ? 'addr' : 'axis-t', { parent: g, anchor: 'end', size: 11 });
    });
    cols.forEach(([name, sp, w], j) => {
      const x = pad + lab + j * (cw + gap), on = active(j), gg = k.g('', g, { opacity: on ? 1 : 0.32 });
      // the directory entry that leads here
      k.rect(x, pad + 26, cw, hh, `col${on ? ' on' : ''}`, 6, gg);
      k.text(x + 8, pad + 26 + (narrow ? 13 : 18), name, 'h', { parent: gg, size: (narrow ? 11.5 : 13) * z, max: cw - 16 });
      if (!narrow) k.text(x + 8, pad + 26 + 38, `[${w.pdi}] ${H8(w.pde)}`, 'addr', { parent: gg, size: 11, max: cw - 12 });
      const has = Object.fromEntries(entriesOf(sp, w.pdi).map(([i, f, fl]) => [i, fl]));
      for (let i = 0; i < n; i++) {
        const fl = has[i];
        k.rect(x, Ys(i), cw, Math.max(1.5, slot - 1), fl == null ? 'hole' : !(fl & A_) ? 'cold' : fl & X_ ? 'k-code' : 'k-data', slot > 6 ? 2 : 1, gg);
      }
      // the walked page, and what it holds
      const hit = w.pte & V_, yy = Ys(w.pti), ry = Ys(n) + (narrow ? 12 : 22);
      if (on && p > 0.3) {
        k.rect(x - 2, yy - 2, cw + 4, slot + 3, hit ? 'lit' : 'lit s-coral', 3, gg);
        k.path(`M${x + cw / 2},${yy + slot} L${x + cw / 2},${ry}`, hit ? 'path' : 'path bad', gg, { opacity: k.span(p, 0.3, 0.8) });
      }
      const show = on ? k.span(p, 0.6, 1) : 1;
      k.rect(x, ry, cw, resH, `col${on && s !== 2 ? ' on' : ''}`, 6, gg, { opacity: show });
      if (hit) {
        k.text(x + 8, ry + (narrow ? 14 : 20), H8(w.frame), 'addr', { parent: gg, size: 11, max: cw - 12, opacity: show });
        k.text(x + 8, ry + (narrow ? 28 : 42), j === 0 ? decode(w.word) : H8(w.word), 'mn', { parent: gg, size: narrow ? 11 : 13, max: cw - 12, opacity: show });
      } else {
        k.text(x + 8, ry + (narrow ? 14 : 20), '項目が 0', 'bad-t', { parent: gg, size: 11.5, max: cw - 12, opacity: show });
        k.text(x + 8, ry + (narrow ? 28 : 42), 'ページ違反', 'bad-t', { parent: gg, size: narrow ? 11 : 13, max: cw - 12, opacity: show });
      }
      if (!narrow && hit) k.text(x, ry + resH + 16, j === 0 ? 'コード：V・X・U' : 'データ：V・W・U', 'small', { parent: gg, size: 11.5, max: cw });
    });
    // the line across: the same address in every sheet
    const ly = Ys(WK.pti) + slot / 2;
    k.line(pad + lab - 4, ly, pad + lab + 3 * cw + 2 * gap + 4, ly, 'probe', g);
    if (!narrow) {
      [['k-code', 'コード'], ['k-data', 'データ'], ['cold', '使われていない'], ['hole', 'ページが無い']].forEach(([c2, l], j) => { const xx = pad + j * 112, yy = k.h - 14; k.rect(xx, yy - 10, 11, 11, c2, 2, g); k.text(xx + 16, yy, l, 'small', { parent: g, size: 11.5 }); });
      if (s === 2) k.text(pad, k.h - 40, `ディレクトリのカーネルの ${V.kEntries} 項目は、3 つとも同じ値`, 'callout', { parent: g, size: 12.5, max: W });
    }
  },

  // §7: virtual addresses (left) and physical ones (right) on one broken scale; the kernel's identity, the alias
  kmap(k, g, s, u) {
    const pad = 16, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const cuts = [[0, 0], [FX.KERNEL_RAM_SIZE, 0.26], [FX['emu.RAM_SIZE'], 0.42], [FX.MMIO_BASE, 0.5], [FX.VRAM_BASE + FX.VRAM_SIZE, 0.6], [0x40000000, 0.66], [0x41400000, 0.82], [0x7FC00000, 0.86], [0x80000000, 0.94], [0x100000000, 1]];
    const top = pad + 34, H = k.h - top - (narrow ? 22 : 74);
    const Y = (a) => { for (let i = 1; i < cuts.length; i++) if (a <= cuts[i][0]) { const [a0, f0] = cuts[i - 1], [a1, f1] = cuts[i]; return top + (f0 + ((a - a0) / (a1 - a0)) * (f1 - f0)) * H; } return top + H; };
    const ax = pad + (narrow ? 34 : 88), bx = pad + W - (narrow ? 46 : 118), aw = narrow ? 16 : 22;
    k.text(ax + aw / 2, top - 12, '仮想', 'h', { parent: g, anchor: 'middle', size: 13 * z });
    k.text(bx + aw / 2, top - 12, '物理', 'h', { parent: g, anchor: 'middle', size: 13 * z });
    k.rect(ax, top, aw, H, 'band', 2, g);
    k.rect(bx, top, aw, H, 'band', 2, g);
    const ticks = narrow ? [0, FX.KERNEL_RAM_SIZE, FX['emu.RAM_SIZE'], 0x40000000, 0x80000000] : [0, FX.KERNEL_RAM_SIZE, FX['emu.RAM_SIZE'], FX.MMIO_BASE, FX.VRAM_BASE, 0x40000000, 0x41000000, 0x7FC00000, 0x80000000];
    ticks.forEach((a) => k.text(ax - 6, Y(a) + 4, narrow ? sizeLabel(a) : H8(a), 'addr', { parent: g, anchor: 'end', size: 11 }));
    const regs = [[0, FX.KERNEL_RAM_SIZE, 'k-kern', 'V・W・X'], [FX.KERNEL_RAM_SIZE, FX.POOL_END, 'k-pool', 'V・W'], [FX.KERNEL_STACK_BASE, FX['emu.RAM_SIZE'], 'k-kern', 'V・W'],
      [FX.MMIO_BASE, FX.MMIO_BASE + FX.MMIO_SIZE, 'k-mmio', 'V・W'], [FX.VRAM_BASE, FX.VRAM_BASE + FX.VRAM_SIZE, 'k-vram', 'V・W']];
    const a0 = s === 0 ? (REDUCED ? 1 : k.span(u, 0, 0.8)) : 1;
    regs.forEach(([a, b, c2, fl], j) => {
      const y0 = Y(a), y1 = Math.max(Y(b), y0 + 3);
      k.rect(ax, y0, aw, y1 - y0, c2, 0, g); k.rect(bx, y0, aw, y1 - y0, c2, 0, g);
      if (a0 >= j / regs.length) k.rect(ax + aw, y0, bx - ax - aw, y1 - y0, c2, 0, g, { opacity: 0.4 });
      if (a0 >= j / regs.length && !narrow && y1 - y0 > 12) k.text(bx + aw + 8, (y0 + y1) / 2 + 4, fl, 'small', { parent: g, size: 11 });
    });
    // the Editor's own pages, page by page (at least a line each), on the virtual side only
    const own = [[WK.pdi, 'コード・データ'], [HEAP_PDI, 'ヒープ'], [STACK_PDI, 'スタック']].filter(([pdi]) => pdi != null);
    own.forEach(([pdi, l]) => {
      const list = entriesOf(ED, pdi);
      for (const [i, , fl] of list) { const a = pdi * 4194304 + i * PAGE, y0 = Y(a); k.rect(ax - 2, y0, aw + 4, Math.max(2, Y(a + PAGE) - y0), ownCls(pdi, fl), 0, g); }
      const ya = Y(pdi * 4194304 + (list.length ? list[0][0] : 0) * PAGE);
      if (!narrow && s !== 2) k.text(ax + aw + 8, ya + (pdi === STACK_PDI ? -4 : 12), `Editor の${l}（${list.length} ページ、U = 1）`, 'small', { parent: g, size: 11.5, max: bx - ax - aw - 20 });
    });
    if (!narrow && s !== 2) k.text((ax + bx + aw) / 2, Y(FX.KERNEL_RAM_SIZE / 2) + 4, 'カーネル：仮想 = 物理、U = 0', 'h', { parent: g, anchor: 'middle', size: 12.5 });
    if (s === 1) {
      const a = REDUCED ? 1 : k.span(u, 0.1, 0.8), from = Y(0x40000000) - 4, to = Y(FX.KERNEL_RAM_SIZE * 0.55), sx0 = ax + aw + (narrow ? 60 : 140);
      k.path(`M${ax + aw + 4},${from} L${sx0},${from} L${sx0},${from - 14}`, 'path dim', g);
      k.arrow(sx0, from - 14, ax + aw + 8, to, 'arrow dim', g);
      k.text(sx0 + 10, Y(0x34000000), 'アプリから：U = 0 → 特権違反', 'bad-t', { parent: g, size: (narrow ? 11 : 12.5) * z, opacity: a, max: bx - sx0 - 20 });
      if (!narrow) k.text(pad, k.h - 30, 'カーネルは、どのプロセスの表の上でも同じ番地で走る', 'callout', { parent: g, size: 12.5 * z, max: W });
    }
    if (s === 2) {
      const a = REDUCED ? 1 : k.span(u, 0.1, 0.85), vy = Y(WK.va & ~0xFFF), py = Y(WK.frame);
      k.path(`M${ax + aw},${vy} C${(ax + bx) / 2},${vy} ${(ax + bx) / 2},${py} ${bx},${py}`, 'path', g, { opacity: a });
      k.path(`M${ax + aw},${py} L${bx},${py}`, 'path tab', g, { opacity: a });
      k.circle(bx + aw / 2, py, 5, 'dot', g);
      const lx = ax + aw + 12, lw = bx - lx - 12;
      k.text(lx, vy + 20, narrow ? `Editor：${HX(WK.va >>> 12)}000` : `Editor の名前 ${H8(WK.va & ~0xFFF)}：${flagsOf(WK.pte)}`, 'callout', { parent: g, size: (narrow ? 11 : 12.5) * z, opacity: a, max: lw });
      k.text(lx, py - 10, narrow ? `カーネル：${X.frame}` : `カーネルの名前 ${X.frame}：${flagsOf(C.alias[1].pte)}`, 'small', { parent: g, size: narrow ? 11 : 12, opacity: a, max: lw });
      if (!narrow) k.text(pad, k.h - 30, `物理ページ ${X.frame} には名前が 2 つある`, 'callout', { parent: g, size: 12.5 * z, max: W });
    }
    if (s === 3) {
      const y0 = Y(0), y1 = Y(FX.KERNEL_RAM_SIZE), p0 = Y(pool.first), p1 = Y(pool.next);
      k.rect(bx - 4, y0 - 2, aw + 8, y1 - y0 + 4, 'lit s-coral', 3, g);
      k.rect(bx + aw + 3, p0, 6, Math.max(3, p1 - p0), 'f-coral', 1, g);
      if (!narrow) {
        k.text(bx - 10, y1 + 20, `0〜${V.rwxMiB} MiB：V・W・X`, 'bad-t', { parent: g, anchor: 'end', size: 12.5 * z });
        k.text(bx - 10, y1 + 40, `配ったフレーム ${V.frames} 個もこの中（赤い線）`, 'small', { parent: g, anchor: 'end', size: 12 });
      } else k.text(pad, k.h - 6, `0〜${V.rwxMiB} MiB は V・W・X（フレーム ${V.frames} 個も）`, 'bad-t', { parent: g, size: 11.5, max: W });
    }
  },
  // §8: the frames handed out, in the order alloc gave them
  pool(k, g, s, u) {
    const pad = 16, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const n = frames.length, cols = narrow ? 24 : 20, rows = Math.ceil(n / cols);
    const cell = Math.floor(Math.min(W / cols, (k.h - (narrow ? 70 : 230)) / rows));
    const gx = pad, gy = pad + 30;
    k.text(pad, pad + 14, `配ったフレーム ${n} 個（${X.poolFirst} から順に）`, 'h', { parent: g, size: 13 * z, max: W });
    const edDir = (ED.pdbr - pool.first) / PAGE;
    const firstOf = (owner) => frames.findIndex(([, o]) => o === owner);
    // how far the allocation has got in this step
    const ends = [edDir, edDir + 1, firstOf(SP.terminal.pid) - 1, n];
    const starts = [0, edDir, edDir + 1, firstOf(SP.terminal.pid) - 1];
    const upto = REDUCED ? ends[s] : Math.round(k.lerp(starts[s], ends[s], k.span(u, 0, 0.92)));
    const cls = { dir: 'k-dir', ktable: 'k-ktab', table: 'k-tab', text: 'k-code', data: 'k-data', stack: 'k-stack', other: 'k-other' };
    frames.forEach(([kind, owner], i) => {
      const x = gx + (i % cols) * cell, y = gy + Math.floor(i / cols) * cell, on = i < upto;
      k.rect(x, y, cell - 1.5, cell - 1.5, on ? cls[kind] : 'cell', 2, g, { opacity: on && s >= 1 && owner !== ED.pid && i !== edDir && kind !== 'ktable' && kind !== 'dir' ? 0.45 : on ? 1 : 0.6 });
      if (on && owner === ED.pid && s >= 2) k.rect(x + 1, y + 1, cell - 3.5, cell - 3.5, 'lit thin', 1.5, g);
    });
    const at = (i) => ({ x: gx + (i % cols) * cell, y: gy + Math.floor(i / cols) * cell });
    if (s >= 1) { const p = at(edDir); k.rect(p.x - 2, p.y - 2, cell + 2.5, cell + 2.5, 'lit', 3, g); }
    if (s === 3) {
      const last = frames.length - 2, p = at(last);
      k.rect(p.x - 2, p.y - 2, 2 * cell + 2.5, cell + 2.5, 'lit', 3, g);
    }
    // the key, and what this step added
    const ky = gy + rows * cell + 22;
    const items = [['k-dir', 'ディレクトリ'], ['k-ktab', 'カーネルの表'], ['k-tab', 'プロセスの表'], ['k-code', 'コード'], ['k-data', 'データ・ヒープ'], ['k-stack', 'スタック']];
    if (!narrow) items.forEach(([c2, l], j) => { const xx = pad + (j % 3) * 150, yy = ky + Math.floor(j / 3) * 20; k.rect(xx, yy - 10, 11, 11, c2, 2, g); k.text(xx + 16, yy, l, 'small', { parent: g, size: 11.5 }); });
    const say = [
      `起動：ディレクトリ 2 つと、カーネルの表 ${V.kEntries} 個`,
      `Editor のディレクトリ ${X.edPd}：カーネルの ${V.kEntries} 項目を写す`,
      `Editor のコード ${V.textPages}・データ ${V.dataPages}・スタック ${V.stackPages}、表 2 つ`,
      `Terminal と sh のあとに、Editor のヒープ 1 ページと表`,
    ][s];
    const sy = narrow ? Math.min(k.h - 8, ky - 4) : ky + 52;
    k.text(pad, sy, say, 'callout', { parent: g, size: (narrow ? 12 : 13) * z, max: W });
    if (s === 3 && !narrow) k.text(pad, sy + 22, `Editor の持ち物 ${V.edFrames} フレーム（ディレクトリ 1、表 3、ページ ${V.edPages}）`, 'small', { parent: g, size: 12, max: W });
  },

  // §9: the MMU's checks as gates, and the three addresses peek read, each stopping where its table says
  fault(k, g, s, u) {
    const pad = 16, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const gates = narrow ? [['1 段目：V', 'ページ違反'], ['1 段目：U', '特権違反'], ['2 段目：V', 'ページ違反'], ['2 段目：U', '特権違反'], ['2 段目：W・X', 'ページ違反']]
      : [['1 段目：V', 'ページ違反'], ['1 段目：U（ユーザー）', '特権違反'], ['2 段目：V', 'ページ違反'], ['2 段目：U', '特権違反'], ['2 段目：W（書く）・X（実行）', 'ページ違反']];
    // where each probe stops: P1 (nothing at entry 320) at the first gate, P2 (the kernel's table) at the second, P0 passes
    const probes = [[P0, 5, 'k-code'], [P1, 0, 'f-coral'], [P2, 1, 'f-coral']].filter(([p]) => p);
    const top = pad + 30, gh = narrow ? Math.min(30, (k.h - top - 66) / 6 - 6) : Math.min(52, (k.h - top - 220) / 6), gw = narrow ? W * 0.5 : W * 0.5;
    k.text(pad, pad + 14, s === 0 ? 'MMU の確かめ（上から順）' : s === 1 ? 'CPU：命令を止めて、トラップ' : 'peek が読んだ 3 つの番地', 'h', { parent: g, size: 13 * z, max: W });
    gates.forEach(([t, why], j) => {
      const y = top + j * (gh + 6), stop = probes.some(([, at]) => at === j);
      k.rect(pad, y, gw, gh, `gate${stop ? ' stop' : ''}`, 6, g);
      k.text(pad + 10, y + gh / 2 + 5, t, 'small', { parent: g, size: narrow ? 11 : 12.5, max: gw - 20 });
      if (stop) k.text(pad + gw + 10, y + gh / 2 + 5, `→ ${why}`, 'bad-t', { parent: g, size: narrow ? 11 : 12.5, max: W - gw - 10 });
    });
    const passY = top + 5 * (gh + 6);
    k.rect(pad, passY, gw, gh, 'gate pass', 6, g);
    k.text(pad + 10, passY + gh / 2 + 5, '通る → 物理番地', 'small', { parent: g, size: narrow ? 11 : 12.5, max: gw - 20 });
    // the probes as tokens falling through the gates
    const p = s === 0 ? (REDUCED ? 1 : k.span(u, 0.05, 0.9)) : 1;
    probes.forEach(([pr, at, c2], j) => {
      const yEnd = at === 5 ? passY + gh / 2 : top + at * (gh + 6) + gh / 2, y = k.lerp(top - 8, yEnd, p);
      const x = pad + gw - 26 - j * 26;
      k.circle(x, y, narrow ? 8 : 10, `tok ${c2}`, g);
      k.text(x, y + 4, String(j + 1), 'onink', { parent: g, anchor: 'middle', size: 11 });
    });
    // what happened: the recorded lines
    const ly = passY + gh + (narrow ? 16 : 34);
    if (s === 0 && !narrow) probes.forEach(([pr], j) => k.text(pad, ly + j * 22, `${j + 1}　${H8(pr.addr)}　→ ${pr.addr >>> 22} 番の項目`, 'mn', { parent: g, size: 12, max: W }));
    if (s === 1) {
      const rows = narrow ? [['FAULT_ADDR ← 番地、FAULT_STATUS ← 理由', 'small'], [`PC を戻し、トラップ（${V.pfBit} / ${V.pvBit}）`, 'callout']]
        : [[`FAULT_ADDR（${X.faultAddrReg}）← 番地`, 'small'], [`FAULT_STATUS ← 読み ${V.aRead}・書き ${V.aWrite}・実行 ${V.aExec}・特権 ${V.aPriv}`, 'small'], ['PC を命令の番地に戻す（命令は終わらない）', 'small'], [`理由の語に ${V.pfBit}（ページ違反）か ${V.pvBit}（特権違反）、IE が 0 でも入る`, 'callout']];
      rows.forEach(([t, c2], j) => k.text(pad, ly + j * (narrow ? 18 : 24), t, c2, { parent: g, size: narrow ? 11.5 : 12.5, max: W, opacity: REDUCED ? 1 : k.span(u, j * 0.2, j * 0.2 + 0.3) }));
    }
    if (s === 2) {
      let y = ly;
      probes.forEach(([pr], j) => {
        if (narrow) { k.text(pad, y, `${j + 1} ${pidLine(pr)}`, j ? 'bad-t' : 'mn', { parent: g, size: 11, max: W }); y += 15; return; }
        k.text(pad, y, `${j + 1}　${H8(pr.addr)}`, 'mn', { parent: g, size: 12 });
        k.text(pad + 116, y, pidLine(pr), j ? 'bad-t' : 'mn', { parent: g, size: 12, max: W - 116 });
        y += 19;
        for (const l of pr.kernel) { k.text(pad + 116, y, l, 'small', { parent: g, size: 11.5, max: W - 116 }); y += 18; }
        y += 6;
      });
    }
  },

  // §10: the shape of an address in three systems, and what MyComputer pays for its choice
  why(k, g, s, u) {
    const pad = 16, z = fitZ(k), narrow = isNarrow(k) || k.h < 470, W = k.w - 2 * pad;
    const a = REDUCED ? 1 : k.span(u, 0, 0.8);
    const rows = [['MyComputer', '32 ビット、2 段', [[10, 'd'], [10, 't'], [12, 'o']], 32],
      ['xv6（Sv39）', '39 ビット、3 段', [[9, 'd'], [9, 'd'], [9, 't'], [12, 'o']], 39],
      ['Linux（x86-64）', '48 ビット、4 段', [[9, 'd'], [9, 'd'], [9, 'd'], [9, 't'], [12, 'o']], 48]];
    const unit = W / 48, rh = narrow ? 20 : 26;
    let y = pad + 20;
    k.text(pad, y, '番地の切り方（1 マス 1 ビット）', 'h', { parent: g, size: 13 * z, max: W });
    y += 18;
    rows.forEach(([name, sub, parts, bits]) => {
      k.text(pad, y + 12, name, 'small', { parent: g, size: 12, max: W * 0.5 });
      if (!narrow) k.text(pad + W, y + 12, sub, 'small', { parent: g, anchor: 'end', size: 11.5 });
      y += 18;
      let x = pad;
      parts.forEach(([b, c2]) => { k.rect(x, y, b * unit * a - 2, rh, `f-${c2 === 'd' ? 'dir' : c2 === 't' ? 'tab' : 'off'}`, 3, g); if (b * unit > 22) k.text(x + (b * unit) / 2, y + rh / 2 + 4, String(b), 'onink', { parent: g, anchor: 'middle', size: 11.5, opacity: a }); x += b * unit; });
      y += rh + (narrow ? 8 : 14);
    });
    if (narrow) return;
    y += 10;
    k.text(pad, y, 'MyComputer が払っているもの（この記録）', 'h', { parent: g, size: 13 * z });
    const bars = [[`カーネルの表 ${V.kEntries} 個`, V.kEntries, 'k-ktab'], [`Editor の表とディレクトリ`, 1 + Object.keys(ED.own).length, 'k-tab'], [`Editor のページ ${V.edPages}`, V.edPages, 'k-code'], [`一度も使われないコードのページ`, V.untouched, 'f-coral']];
    const big = Math.max(...bars.map((b) => b[1]));
    bars.forEach(([l, n, c2], j) => {
      const yy = y + 24 + j * 42;
      k.text(pad, yy, l, 'small', { parent: g, size: 12, max: W - 80 });
      k.text(pad + W, yy, `${nf(n)} フレーム`, 'small', { parent: g, anchor: 'end', size: 12 });
      k.rect(pad, yy + 6, Math.max(3, (n / big) * W * a), 16, c2, 3, g);
    });
    k.text(pad, y + 24 + bars.length * 42 + 8, `TLB ${V.tlb} 枠は、スレッドを替えるたびに全部消える`, 'callout', { parent: g, size: 12.5 * z, max: W });
  },
};


// no text in a figure under 11px, whatever the panel's size scaled it to
for (const [name, draw] of Object.entries(FIGS)) {
  FIGS[name] = (k, ...rest) => { const t = k.text; k.text = (x, y, str, cls, o = {}) => t(x, y, str, cls, { ...o, size: Math.max(11, o.size || 13) }); return draw(k, ...rest); };
}

// ---- the exercises' output, as record.py captured it running the same commands ----
const EXR = C.exercise || {};
const putOut = (id, lines) => { const e = document.getElementById(id); if (e) e.textContent = (lines || []).join('\n'); else console.warn(`章: ${id} が無い`); };
putOut('out-split', [EXR.split?.[`0x${WK.va.toString(16)}`]]);
putOut('out-walk', EXR.walk?.[`0x${WK.va.toString(16)}`]);
putOut('out-heap', EXR.walk?.['0x41000000']);
if (P0) document.getElementById('peek-src').textContent = P0.source.replace(/\n+$/, '');
[P0, P1, P2].forEach((p, j) => putOut(`out-p${j}`, p ? p.report : null));

// ---- the chapter: the course follows the step being read with these figures ----
course({
  V, X, FIGS, map: 'MyKernel',
  sources: [
    `表と番地：${F.title_text ? `Editor の題が「${F.title_text.before}」から「${F.title_text.after}」に変わる` : ''} x の 1 回をこの章のためにもう一度走らせ（${(C.recorded.date || '').slice(0, 10)}、${Object.entries(C.recorded.sources || {}).map(([k2, v]) => `${k2.split('/').pop()} ${v}`).join('、')}）、4・5 章と同じ ${nf(F.at)} 命令目の割り込みが来たことを確かめてから、止めた機械の物理メモリを memory.read で ${C.recorded.reads} 回読んだ。表は起動のたびに同じフレームにできる。`,
    `割り込みの命令の番号：全体の地図の記録 docs/atlas/pages/whole/data/films.json（${(F.date || '').slice(0, 10)}）。`,
    `peek の ${PR.length} 回：python3 docs/atlas/pages/learn-memory/peek.py が、1 語を読むプログラムを作り、ディスクの写しに入れて起動し、Terminal で走らせた（${PR.map((p) => H8(p.addr)).join('、')}）。`,
    '作り方：python3 docs/atlas/pages/learn-memory/record.py が、これらを走らせてコードと数をこの章の data/chapter.json に書く（1 分ほど）。make atlas がページにする。',
  ],
});
