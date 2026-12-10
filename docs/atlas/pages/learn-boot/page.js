// 第 3 章「起動」. The text and its code scroll on the left; the figure on the right stays and shows the step being
// read. Every figure is drawn from the recorded boot (data/chapter.json): one boot from PC = 0 to the desktop,
// recorded by the boot page's recorder, and short runs of the emulator that show single instructions and memory.
// include: _course/course.js

// ---- the run, in the numbers the text quotes ----
const R = C.run, FW = C.fw, K = C.kernel, PG = C.paging, CS = C.consts, M = R.marks, AP = C.apps;
const CALLS = R.calls.map(([fn, lane, a, b, d, open]) => ({ fn, lane, a, b, d, open: !!open }));
const callsOf = (fn) => CALLS.filter((c) => c.fn === fn);
const one = (fn, k = 0) => callsOf(fn)[k];
const spanOf = (c) => (c ? c.b - c.a : null);
const serialAt = (text) => { const s = R.serial.find((x) => x.text.startsWith(text)); return s ? s.at : null; };
const TIMERS = R.irqs.filter((x) => x[1] & 1).map((x) => x[0]);
const switchTo = (t) => { const s = R.switches.find((x) => x[2] === t); return s ? s[0] : null; };
const laneOf = (key) => R.lanes.find((l) => l.key === key);
// which thread each lane ran on: the switch that started its first run
const threadOf = (key) => { const l = laneOf(key); const s = l && R.switches.find((x) => x[0] === l.runs[0][0]); return s ? s[2] : null; };
const ED = threadOf('editor'), TERM = threadOf('terminal'), SH = threadOf('sh'), SHELL = threadOf('shell'), AUTO = threadOf('automation');
const POLLS = FW.blocks.reduce((a, b) => a + b.poll_instr, 0);
const mode = (xs) => { const n = {}; xs.forEach((x) => { n[x] = (n[x] || 0) + 1; }); return +Object.keys(n).sort((a, b) => n[b] - n[a])[0]; };
const LOOP_PARTS = {}; PG.one.forEach((s) => { LOOP_PARTS[s.part] = (LOOP_PARTS[s.part] || 0) + 1; });
const HDR = AP.editor.head;   // MBIN, version, entry, text offset, text size, data offset, data size, bss size, sections
const PAGE = 4096, pages = (n) => Math.ceil(n / PAGE);
const MFS_PAYLOAD = CS.BLOCK_BYTES - CS.MFS_LINK_BYTES;
const DESK = one('desktop.init');
const NODES = callsOf('dom.create_node').filter((c) => c.a >= DESK.a && c.b <= DESK.b);
const OTHER_NODES = NODES.slice(1).map(spanOf);
const TICK1 = TIMERS.filter((t) => t <= switchTo(SHELL)).pop();
const TICK_RUN = (() => {
  for (let i = 0; i + 2 < TIMERS.length; i++) if (TIMERS[i + 1] - TIMERS[i] === CS.MIN_INSTRS_PER_TICK && TIMERS[i + 2] - TIMERS[i + 1] === CS.MIN_INSTRS_PER_TICK) return TIMERS.slice(i, i + 3);
  return [null, null, null];
})();
const laneTotal = (...keys) => keys.reduce((a, k) => a + (laneOf(k) ? laneOf(k).total : 0), 0);
const V = {
  end: R.end, fwBytes: FW.bytes, resetSteps: C.reset.length - 1, print1At: FW.prints[0], kernelBlock: String(CS.KERNEL_BLOCK),
  landed1: FW.landed, firstPolls: FW.blocks[0].polls, blocks: FW.blocks.length, restBlocks: FW.blocks.length - 1,
  restPolls: mode(FW.blocks.slice(1).map((b) => b.polls)), maxBlocks: CS.MAX_KERNEL_BLOCKS, fwTotal: FW.total,
  pollInstr: POLLS, pollPct: pct(POLLS, FW.total), pollLen: FW.poll_len,
  kernelMainAt: M.kernel, beforePaging: M.paging - M.kernel, heapMiB: CS.HEAP_SIZE / 1048576,
  zeroPage: spanOf(one('mmu.create_page_directory')), perEntry: PG.one.length,
  partTest: LOOP_PARTS.test, partCall: LOOP_PARTS.call, partWrite: LOOP_PARTS.write, partEntry: LOOP_PARTS.entry, partNext: LOOP_PARTS.next,
  perTable: PG.table_starts[1] - PG.table_starts[0], entries: R.page_tables.entries, tables: R.page_tables.entries / CS.ENTRIES_PER_TABLE,
  pdes: PG.dir.length, identity: M.identity_end - M.identity, identityPct: pct(M.identity_end - M.identity, R.end),
  pagingOnAt: serialAt('mmu: paging enabled'), copyAgain: spanOf(callsOf('mmu.setup_identity_kernel_mapping')[1]),
  firstNode: spanOf(NODES[0]), otherNode: `${nf(Math.min(...OTHER_NODES))}〜${nf(Math.max(...OTHER_NODES))}`,
  blobMax: CS.BLOB_MAX, blobClear: R.profile.blob_ensure_table, installSpan: spanOf(one('app.install')), appsInstalled: R.counts.apps_installed,
  firstSwap: M.first_swap, maxThreads: CS.MAX_THREADS, irq1At: R.irqs[0][0], irq1Cause: R.irqs[0][1], taskKiB: CS.TASK_STACK_BYTES / 1024,
  tick1: TICK1, shellRuns: switchTo(SHELL), floor: CS.MIN_INSTRS_PER_TICK, tickA: TICK_RUN[0], tickB: TICK_RUN[1], tickC: TICK_RUN[2],
  edSize: AP.editor.size, mfsPayload: MFS_PAYLOAD, edBlocks: Math.ceil(AP.editor.size / MFS_PAYLOAD), ssdIrqs: R.counts.interrupts.ssd,
  edText: HDR[4], edData: HDR[6], loaderAt: serialAt('loader: loading MBIN'), edTextPages: pages(HDR[4]), edDataPages: pages(HDR[6]),
  stackPages: CS.USER_STACK_PAGES, edFrames: (R.spaces[String(TERM)] - R.spaces[String(ED)]) / PAGE, kstackKiB: CS.KSTACK_BYTES / 1024,
  edRuns: switchTo(ED), compAt: one('compositor.run').a, edReq: R.counts.requests.editor, termReq: R.counts.requests.terminal,
  termWin: M.terminal_window, edWin: M.editor_window, shWaits: M.sh_waits,
  bootShare: pct(laneTotal('boot', 'idle'), R.end), edShare: pct(laneTotal('editor'), R.end), termShare: pct(laneTotal('terminal'), R.end),
  pollEvery: CS.POLL_EVERY, blockBytes: CS.BLOCK_BYTES, blockBytesM1: CS.BLOCK_BYTES - 1, maxMB: CS.MAX_KERNEL_BLOCKS * CS.BLOCK_BYTES / 1048576,
  mbKernel: CS.KERNEL_RAM_SIZE / 1048576, mbFrames: (CS.POOL_END - CS.KERNEL_RAM_SIZE) / 1048576, mbStack: CS.KERNEL_STACK_SIZE / 1048576,
  kbMmio: CS.MMIO_SIZE / 1024, mbVram: CS.VRAM_SIZE_MAPPED / 1048576, desktopNodes: NODES.length, mfsLink: CS.MFS_LINK_BYTES,
  pagingEnd: M.paging_end, testLine: PG.test_line, perEntryM1: PG.one.length - 1,
  termRuns: switchTo(TERM), termBy: (R.irqs.filter((x) => x[0] < switchTo(TERM)).pop() || [null])[0],
  displayW: String(CS.display_width), displayH: String(CS.display_height), stopped: R.stopped,
  tableEntries: CS.ENTRIES_PER_TABLE, ramMB: CS.RAM_SIZE / 1048576,
};
const X = {
  romStart: hex8(CS.ROM_START), ramTop: hex8(C.reset[0].sp), word0: hex8(C.reset[0].word), fwMain: hex8(FW.syms.main_fw_main),
  serialTx: hex8(CS.SERIAL_TX_ADDR), kernelBase: hex8(CS.KERNEL_BASE), imageEnd: hex8(K.words[1]), spAtKernel: hex8(FW.at_kernel.sp),
  kernelMain: hex8(K.syms.kernel_main), heapBase: hex8((K.end + 3) & ~3), frame0: hex8(PG.kpd), poolEnd: hex8(CS.POOL_END),
  kpd: hex8(PG.kpd), template: hex8(PG.template), table0: hex8(PG.table.at), pte0: hex8(PG.table.first[0]), pte1: hex8(PG.table.first[1]),
  pteLast: hex8(PG.table.last), pde0: hex8(PG.dir[0][1]), vectorAddr: hex8(CS.IRQ_VECTOR_ADDR), entry: hex8(K.syms.irq_dispatch_entry),
  edEntry: hex8(HDR[2]), ustack: hex8(CS.USER_STACK_BASE), edPd: hex8(R.spaces[String(ED)]), termPd: hex8(R.spaces[String(TERM)]),
  loopHead: hex8(PG.one[0].pc), timerAddr: hex8(CS.TIMER_ADDR),
};

// ---- small parts the figures share ----
const MB = 1048576;
const shortHex = (x) => `0x${(x >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
function head(k, g, x, y, s, z = 1, max) { return k.text(x, y, s, 'h', { parent: g, size: 14 * z, max }); }
function reg(k, g, x, y, w, h, label, value, cls = '', z = 1) {
  k.rect(x, y, w, h, `reg ${cls}`, 6, g);
  k.text(x + 9, y + h * 0.4, label, 'reg-l', { parent: g, size: 11 * Math.max(1, z * 0.95), max: w - 14 });
  k.text(x + 9, y + h * 0.8, value, 'reg-v', { parent: g, size: clamp(13 * z, 11, 15), max: w - 14 });
}
function serialBox(k, g, x, y, w, lines, z = 1, rows = lines.length) {
  const lh = 17 * Math.max(z, 0.85), h = rows * lh + 12;
  k.rect(x, y, w, h, 'serial', 6, g);
  lines.slice(-rows).forEach((l, i) => k.text(x + 8, y + 18 + i * lh, l.text, `serial-t${l.dim ? ' dim' : ''}`, { parent: g, size: 11.5 * Math.max(z, 0.95), max: w - 16 }));
  return h;
}
// the screen the recording kept at a frame, as a picture (data/screen-*.png), or the black of reset
function screen(k, g, x, y, w, name, opacity = 1) {
  const h = w * 0.75;
  k.rect(x, y, w, h, 'screen', 4, g);
  if (name && D.data[name]) k.put('image', { x, y, width: w, height: h, href: D.data[name], opacity, preserveAspectRatio: 'xMidYMid meet' }, g);
  return h;
}
const typed = (s, f) => s.slice(0, Math.round(s.length * clamp(f, 0, 1)));
// a long stretch of instructions as a strip from a to b, with the part already run up to t
function ruler(k, g, A, a, b, t, segs, z = 1) {
  const Xs = (i) => A.x + ((i - a) / (b - a)) * A.w;
  k.rect(A.x, A.y, A.w, A.h, 'bar-bg', 3, g);
  for (const [s0, s1, cls] of segs) {
    const x0 = Xs(Math.max(a, s0)), x1 = Xs(Math.min(b, s1, t));
    if (x1 > x0) k.rect(x0, A.y, Math.max(1, x1 - x0), A.h, cls, 0, g);
  }
  const x = Xs(clamp(t, a, b));
  k.line(x, A.y - 6, x, A.y + A.h + 6, 'play', g);
  return Xs;
}

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {};

// 1. Power on: the address space (not to scale) with the firmware at 0, the CPU's registers, and in the last step
// the first instructions as the trace printed them with the top of the stack they push to.
const STACK_BASE = C.reset[0].sp - C.reset[0].stack.length * 4;
FIGS.reset = function reset(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 640), 0.85, 1.15), W = k.w - 2 * pad;
  const n = s < 2 ? 0 : Math.min(C.reset.length - 1, Math.floor((REDUCED ? 1 : k.span(u, 0.04, 0.96)) * (C.reset.length - 1) + 0.0001));
  const st = C.reset[n], prev = C.reset[Math.max(0, n - 1)];
  // the map: a pointer column (PC, SP), each range's first address, the bar, and the range's name
  const ptrW = small ? 22 : 30, addrW = small ? 80 : 84, barW = small ? 24 : 40 * z, nameW = small ? 46 : 104;
  const bx = pad + ptrW + addrW, mapTop = pad + 30, mapH = Math.min(k.h - mapTop - pad - (small ? 18 : 0), small ? 400 : 560 * z);
  const segs = [[0, 'RAM', 'r-free', 0.52], [CS.ROM_START, small ? 'ROM' : 'ROM（空）', 'r-rom', 0.15], [CS.IO_BASE, '装置', 'r-io', 0.07], [null, '', null, 0.06], [CS.VRAM_BASE, '画面', 'r-vram', 0.12]];
  const total = segs.reduce((q, x) => q + x[3], 0), at = {};
  head(k, g, pad, pad + 14, small ? '番地の地図（実寸でない）' : '番地の地図（大きさは実寸でない）', z, ptrW + addrW + barW + nameW);
  let y = mapTop;
  segs.forEach(([a, name, cls, f]) => {
    const h = mapH * f / total;
    if (cls) {
      k.rect(bx, y, barW, h, cls, 2, g);
      k.text(bx - 6, y + 12, shortHex(a), 'addr mono', { parent: g, anchor: 'end', size: 11 });
      if (name !== 'RAM') k.text(bx + barW + 6, y + Math.min(h / 2 + 4, 16), name, 'small', { parent: g, size: 11.5, max: nameW - 6 });
    } else {
      k.text(bx + barW / 2, y + h / 2 + 4, '…', 'small', { parent: g, anchor: 'middle', size: 13 });
    }
    at[name] = { y, h };
    y += h;
  });
  const ram = at.RAM, fwH = small ? 16 : 22;
  k.text(bx + barW + 6, ram.y + ram.h / 2 + 4, 'RAM', 'small', { parent: g, size: 11.5 });
  // the firmware at 0: its words arrive from the file in step 0
  const arrive = s === 0 ? (REDUCED ? 1 : k.span(u, 0.15, 0.85)) : 1;
  k.rect(bx, ram.y, barW, Math.max(1, fwH * arrive), 'r-fw', 2, g);
  if (arrive > 0.98 && !small) {
    k.text(bx + barW + 6, ram.y + 12, 'ファームウェア', 'node-t', { parent: g, size: 11.5, max: nameW });
    k.text(bx + barW + 6, ram.y + 27, `${nf(FW.bytes)} バイト`, 'small', { parent: g, size: 11, max: nameW });
  }
  if (small && arrive > 0.98) {
    k.rect(pad, mapTop + mapH + 6, 10, 10, 'r-fw', 2, g);
    k.text(pad + 14, mapTop + mapH + 15, `ファームウェア ${nf(FW.bytes)} バイト`, 'small', { parent: g, size: 11, max: bx + barW + nameW - pad - 14 });
  }
  const rx = bx + barW + nameW + (small ? 4 : 18), rw = k.w - pad - rx;
  if (s === 0) {
    const fw = Math.min(rw, 230), fh = small ? 44 : 56, fy = ram.y + (small ? 40 : 60);
    k.rect(rx, fy, fw, fh, 'reg new', 6, g);
    k.text(rx + 10, fy + fh * 0.42, 'firmware_linked.mbin', 'val mono', { parent: g, size: small ? 11 : 12.5, max: fw - 16 });
    k.text(rx + 10, fy + fh * 0.8, `${nf(FW.bytes)} バイト = ${nf(FW.bytes / 4)} 語`, 'small', { parent: g, size: 11.5, max: fw - 16 });
    for (let i = 0; i < 8; i++) {
      const q = clamp(arrive * 1.7 - i * 0.1, 0, 1);
      if (q <= 0 || q >= 1) continue;
      const sx = rx + 12 + i * 11, sy = fy + fh, ex = bx + 4 + (i % 3) * 11, ey = ram.y + 4;
      k.rect(k.lerp(sx, ex, k.ease(q)), k.lerp(sy, ey, k.ease(q)), 10, 8, 'r-fw', 2, g);
    }
    if (!small) k.text(rx, fy + fh + 30, 'myemu が 0 番地から 1 語ずつ書く', 'small', { parent: g, size: 12, max: rw });
    if (!small) k.text(rx, fy + fh + 54, 'CPU のレジスタはまだ決まっていない', 'small', { parent: g, size: 12, max: rw });
    return;
  }
  // PC and SP point into the map
  const pcY = ram.y + 2 + Math.min(fwH - 6, (st.pc / FW.bytes) * (fwH - 4));
  k.arrow(pad, pcY + 2, bx - addrW - 2, pcY + 2, 'arrow', g);
  k.text(pad, pcY - 4, 'PC', 'callout', { parent: g, size: 11.5 });
  const spY = ram.y + ram.h;
  k.arrow(pad, spY, bx - addrW - 2, spY, 'arrow dim', g);
  k.text(pad, spY - 6, 'SP', 'small', { parent: g, size: 11.5 });
  // the registers
  const shown = small ? [['PC', st.pc], ['SP', st.sp], ['SR', st.sr], ['LR', st.lr]] : [['PC', st.pc], ['SP', st.sp], ['SR', st.sr], ['LR', st.lr], ['BP', st.bp], ['r1', st.r1]];
  const cols = !small && rw >= 300 ? 2 : 1, cw = (rw - (cols - 1) * 10) / cols, rh = small ? 30 : 44 * z, gap = small ? 4 : 8;
  const changed = (l) => s === 2 && n > 0 && st[l.toLowerCase()] !== prev[l.toLowerCase()];
  shown.forEach(([l, v], i) => {
    const cx = rx + (i % cols) * (cw + 10), cy = mapTop + Math.floor(i / cols) * (rh + gap);
    const value = l === 'SR' && !small ? `${hex8(v)}　IE ${v & CS.SR_IE ? 1 : 0}` : hex8(v);
    reg(k, g, cx, cy, cw, rh, l === 'SR' && !small ? 'SR（状態）' : l, value, `${changed(l) ? 'hot' : ''}${s === 1 ? ' new' : ''}`, small ? 0.82 : z);
  });
  const below = mapTop + Math.ceil(shown.length / cols) * (rh + gap) + (small ? 12 : 22);
  if (s === 1) {
    if (below < k.h - 20) k.text(rx, below, small ? 'PC 0、SP は RAM の終わり' : 'PC = 0、SP = RAM の終わり、SR = 0', 'callout', { parent: g, size: small ? 11.5 : 12.5, max: rw });
    if (!small && below + 24 < k.h) k.text(rx, below + 24, 'カーネルモードで、割り込みは止まっている', 'small', { parent: g, size: 12, max: rw });
    return;
  }
  // step 2: the instructions (left) and the top of the stack (right), as they were after n instructions
  const list = C.reset.slice(0, -1), lh = small ? 15 : 20 * Math.min(z, 1.05);
  k.text(rx, below, `${nf(n)} 命令を実行したあと`, 'callout', { parent: g, size: small ? 11.5 : 12.5, max: rw });
  const room = Math.max(3, Math.floor((k.h - pad - below - 20) / lh)), from = clamp(n - Math.floor(room / 2), 0, Math.max(0, list.length - room));
  const listW = small ? rw : Math.min(rw * 0.6, 250);
  list.slice(from, from + room).forEach((x, j) => {
    const i = from + j, yy = below + 20 + j * lh;
    k.text(rx, yy, `${i === n ? '▶' : ' '}${(x.at >>> 0).toString(16).toUpperCase().padStart(4, '0')} ${x.mn}`, `ins mono${i === n ? ' big' : ''}`, { parent: g, size: small ? 11 : 12, max: listW, opacity: i <= n ? 1 : 0.4 });
  });
  if (small || rw - listW < 120) return;
  const sx = rx + listW + 8, sw = rw - listW - 46, words = st.stack.length, sh = Math.min(22, (k.h - pad - below - 26) / words);
  k.text(sx, below, 'スタックの上端', 'small', { parent: g, size: 11.5, max: sw });
  for (let j = 0; j < words; j++) {
    const w = words - 1 - j, addr = STACK_BASE + w * 4, used = addr >= st.sp, yy = below + 10 + j * sh;
    k.rect(sx, yy, sw, sh - 2, `cell${used ? ' on' : ''}`, 2, g);
    k.text(sx + 5, yy + sh * 0.68, (addr >>> 0).toString(16).toUpperCase().slice(-4), 'addr mono', { parent: g, size: 11 });
    if (used) k.text(sx + sw - 5, yy + sh * 0.68, st.stack[w].toString(16).toUpperCase(), 'val mono', { parent: g, size: 11, anchor: 'end', max: sw - 48 });
    if (addr === st.sp) k.text(sx - 4, yy + sh * 0.68, '◀', 'callout', { parent: g, size: 11, anchor: 'end', opacity: 0 });
  }
  const spRow = words - 1 - Math.round((st.sp - STACK_BASE) / 4);
  if (spRow >= 0 && spRow < words) k.text(sx + sw + 2, below + 10 + spRow * sh + sh * 0.68, '← SP', 'callout', { parent: g, size: 11 });
};

// 2. The firmware loads the kernel: the SSD's blocks, the RAM they land in, the device's registers and the serial line,
// over the firmware's own instructions with the emulator's device polls every POLL_EVERY instructions.
const FW_LINES = R.serial.filter((l) => l.lane === 'firmware');
const PRINTS = callsOf('print_str').map((c) => [c.a, c.b]);
const FB = FW.blocks, FB_LAST = FB[FB.length - 1];
const FW_T = [[0, PRINTS[1][1]], [FB[0].at, FB[0].landed - 1], [FB[0].landed - 1, FB[0].at + FB[0].len],
  [FB[0].at + FB[0].len, FB[1].at - 1], [FB[1].at, FB_LAST.at + FB_LAST.len], [PRINTS[2][0], FW.total]];
FIGS.fwload = function fwload(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 700), 0.85, 1.15), W = k.w - 2 * pad;
  const [t0, t1] = FW_T[s], t = REDUCED ? t1 : k.lerp(t0, t1, k.span(u, 0.05, 0.92));
  head(k, g, pad, pad + 14, `ファームウェアの ${nf(FW.total)} 命令`, z, W * 0.62);
  k.text(pad + W, pad + 14, `${nf(Math.round(t))} 命令目`, 'cnt mono', { parent: g, size: 12.5, anchor: 'end' });
  // the firmware's instructions, coloured by what it was doing, with the device polls under them
  const A = { x: pad, y: pad + 30, w: W, h: small ? 12 : 16 };
  const segs = [...PRINTS.map(([a, b]) => [a, b, 'p-next']), ...FB.map((b) => [b.at, b.at + b.len, 'p-call']), [FW.jump, FW.total, 'p-store']];
  const Xs = ruler(k, g, A, 0, FW.total, t, segs, z);
  for (let i = CS.POLL_EVERY; i < FW.total; i += CS.POLL_EVERY) k.line(Xs(i), A.y + A.h + 1, Xs(i), A.y + A.h + 6, 'tick poll', g);
  let lx = pad;
  [['p-next', 'print_str'], ['p-call', 'load_block'], ['p-store', 'jump'], [null, `縦線：${nf(CS.POLL_EVERY)} 命令ごとの見回り`]].forEach(([cls, label]) => {
    if (small && !cls) return;
    if (cls) k.rect(lx, A.y + A.h + 11, 10, 10, cls, 2, g);
    k.text(lx + (cls ? 14 : 0), A.y + A.h + 20, label, 'small', { parent: g, size: 11 });
    lx += k.width(label, 11, false, 400) + (cls ? 30 : 0);
  });
  // the SSD's blocks and the RAM they land in
  const n = FB.length, cg = small ? 2 : 3, cw = (W - (n - 1) * cg) / n, ch = small ? 20 : 34 * z;
  const sy = A.y + A.h + (small ? 40 : 54), ry = sy + ch + (small ? 28 : 46);
  k.text(pad, sy - 6, `SSD　ブロック ${CS.KERNEL_BLOCK}〜${CS.KERNEL_BLOCK + n - 1}`, 'small', { parent: g, size: 11.5, max: W });
  k.text(pad, ry + ch + 15, `RAM　${X.kernelBase} から 64 KB ずつ${!small && t >= FB[0].landed ? '（マスの数：STATUS を読んだ回数）' : ''}`, 'small', { parent: g, size: 11.5, max: W });
  const known = t >= FB[0].landed + 20;   // the image's end word is read just after the first block lands
  FB.forEach((b, i) => {
    const x = pad + i * (cw + cg), landed = t >= b.landed, copying = !landed && t >= b.at && t < b.landed;
    k.rect(x, sy, cw, ch, `cell${copying ? ' wait' : ''}`, 2, g);
    k.rect(x, ry, cw, ch, `cell${landed ? ' on' : ''}`, 2, g, { opacity: known || i === 0 || landed ? 1 : 0.3 });
    if (copying) k.arrow(x + cw / 2, sy + ch + 3, x + cw / 2, ry - 3, 'arrow dim', g);
    if (landed && t - b.landed < CS.POLL_EVERY * 0.9 && s !== 5) k.arrow(x + cw / 2, sy + ch + 3, x + cw / 2, ry - 3, 'flow', g);
    if (!small && landed && cw >= 18) k.text(x + cw / 2, ry + ch * 0.66, String(b.polls), 'small', { parent: g, anchor: 'middle', size: 11 });
  });
  let y = ry + ch + (small ? 36 : 40);
  // the registers the firmware writes, and STATUS as it reads it
  const cur = FB.reduce((a, b, i) => (t >= b.at ? i : a), -1);
  if (small && s === 2) {
    const bytes = (h) => h.match(/../g).slice(0, 8).join(' ').toUpperCase();
    k.text(pad, y, `${nf(FW.landed)} 命令目まで：${bytes(FW.before)} …`, 'val mono', { parent: g, size: 11, max: W });
    k.text(pad, y + 18, `${nf(FW.landed + 1)} 命令目から：${bytes(FW.after)} …`, 'val mono', { parent: g, size: 11, max: W, opacity: t >= FW.landed ? 1 : 0.2 });
    k.text(pad, y + 40, `STATUS を読んだ回数 ${nf(FB[0].polls)}`, 'callout', { parent: g, size: 11.5, max: W });
  } else if (small && s === 3) {
    k.text(pad, y, `2 語目 = ${X.imageEnd}`, 'val mono', { parent: g, size: 11.5, max: W });
    k.text(pad, y + 20, `(${X.imageEnd} − ${X.kernelBase} + ${nf(CS.BLOCK_BYTES - 1)})`, 'callout', { parent: g, size: 11.5, max: W });
    k.text(pad, y + 38, `÷ ${nf(CS.BLOCK_BYTES)} = ${nf(n)} ブロック`, 'callout', { parent: g, size: 11.5, max: W });
  } else if (s >= 1 && s <= 4 && cur >= 0) {
    const b = FB[cur], polls = t >= b.read ? b.polls : Math.max(0, b.polls - Math.ceil((b.read - t) / FW.poll_len));
    const busy = t < b.landed, gw = (W - 3 * 8) / 4, gh = small ? 32 : 46 * z;
    [['BLOCK', String(CS.KERNEL_BLOCK + cur)], ['ADDR', hex8(CS.KERNEL_BASE + cur * CS.BLOCK_BYTES)], ['CMD', '1（読む）'], ['STATUS', busy ? '1 BUSY' : '2 DONE']].forEach(([l, v], i) => {
      reg(k, g, pad + i * (gw + 8), y, gw, gh, l, v, l === 'STATUS' ? (busy ? 'new' : 'hot') : '', small ? 0.8 : z);
    });
    y += gh + (small ? 16 : 26);
    k.text(pad, y, `${cur + 1} 個目のブロック：STATUS を読んだ回数 ${nf(polls)}`, 'callout', { parent: g, size: small ? 11.5 : 12.5, max: W });
    y += small ? 18 : 30;
    const bytes = (h) => h.match(/../g).join(' ').toUpperCase();
    if (s === 2 && y + 40 < k.h) {
      k.text(pad, y, `${nf(FW.landed)} 命令目まで：${small ? '' : bytes(FW.before)}`, small ? 'small' : 'val mono', { parent: g, size: small ? 11 : 12, max: W });
      k.text(pad, y + (small ? 17 : 24), `${nf(FW.landed + 1)} 命令目から：${bytes(FW.after)}`, 'val mono', { parent: g, size: small ? 11 : 12, max: W, opacity: t >= FW.landed ? 1 : 0.2 });
      y += small ? 36 : 56;
    }
    if (s === 3 && y + 30 < k.h) {
      const f = REDUCED ? 1 : k.span(u, 0.1, 0.8);
      k.text(pad, y, `2 語目 = ${X.imageEnd}（イメージの終わり）`, 'val mono', { parent: g, size: small ? 11.5 : 12.5, max: W });
      k.text(pad, y + (small ? 18 : 24), `(${X.imageEnd} − ${X.kernelBase} + ${nf(CS.BLOCK_BYTES - 1)}) ÷ ${nf(CS.BLOCK_BYTES)} = ${nf(n)}`, 'callout', { parent: g, size: small ? 11.5 : 12.5, max: W, opacity: f });
      y += small ? 36 : 56;
    }
    if (s === 4 && !small) {
      const share = POLLS / FW.total;
      k.text(pad, y, `STATUS を読んで待つ ${nf(POLLS)} 命令（ファームウェアの ${pct(POLLS, FW.total)}）`, 'small', { parent: g, size: 12, max: W });
      k.rect(pad, y + 8, W, 14, 'bar-bg', 3, g);
      k.rect(pad, y + 8, W * share * (REDUCED ? 1 : k.span(u, 0.2, 0.9)), 14, 'p-test', 3, g);
      y += 44;
    }
  }
  // the serial line: what the firmware has written by t
  const lines = FW_LINES.map((l, i) => {
    const end = i < PRINTS.length ? PRINTS[i][1] : l.at;
    return t < l.at ? null : { text: typed(l.text, (t - l.at) / Math.max(1, end - l.at)) };
  }).filter(Boolean);
  if (s === 0 || s === 5 || !small) {
    const rows = small ? 2 : 3, sh = rows * 17 + 12, yb = y + (s === 0 || s === 5 ? 0 : 6);
    if (yb + sh < k.h - 2) serialBox(k, g, pad, yb, W, lines.length ? lines : [{ text: '', dim: true }], Math.min(z, 1), rows);
    if (s === 5) {
      const jy = yb + sh + (small ? 18 : 28), f = REDUCED ? 1 : k.span(u, 0.55, 0.95);
      if (jy < k.h - 4) k.text(pad, jy, `PC ← ${X.kernelBase}（${nf(FW.total)} 命令を終えたところ）`, 'callout', { parent: g, size: small ? 11.5 : 13, max: W, opacity: f });
      if (!small && jy + 24 < k.h) k.text(pad, jy + 24, `SP は ${X.spAtKernel} のまま`, 'small', { parent: g, size: 12, max: W, opacity: f });
    }
  }
};

// 3. The kernel's first steps: the image's first words, kernel_init's plan with what each line took, and RAM as
// the kernel lays it out (to scale).
const PLAN = CALLS.filter((c) => c.lane === 'boot' && c.d === 2 && c.a >= one('kernel_init').a);
FIGS.entry = function entry(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 700), 0.85, 1.15), W = k.w - 2 * pad;
  if (s === 0) {
    head(k, g, pad, pad + 14, `カーネルのイメージの最初の 4 語（${X.kernelBase}〜）`, z, W);
    const words = [['jmp kernel_boot', K.words[0]], ['.word _end', K.words[1]], ['call kernel_main', K.words[2]], ['halt', K.words[3]]];
    const cw = (W - 3 * 8) / 4, ch = small ? 58 : 78 * z, y = pad + 44;
    const pcAt = REDUCED ? 2 : u < 0.33 ? 0 : u < 0.66 ? 2 : 3;   // 3: inside kernel_main
    words.forEach(([what, w], i) => {
      const x = pad + i * (cw + 8), on = (pcAt === 0 && i === 0) || (pcAt === 2 && i === 2);
      k.rect(x, y, cw, ch, `reg${on ? ' hot' : ''}${i === 1 ? ' new' : ''}`, 6, g);
      k.text(x + 8, y + 17, `+${i * 4}`, 'addr mono', { parent: g, size: 11 });
      k.text(x + 8, y + ch * 0.55, w.toString(16).toUpperCase().padStart(8, '0'), 'val mono', { parent: g, size: clamp(13 * z, 11, 14), max: cw - 14 });
      k.text(x + 8, y + ch * 0.85, small ? what.split(' ')[0] : what, 'small', { parent: g, size: 11.5, max: cw - 14 });
    });
    // the jump over the end word
    const x0 = pad + cw / 2, x2 = pad + 2 * (cw + 8) + cw / 2, ya = y + ch + 8;
    k.path(`M${x0},${ya} C${x0},${ya + 30} ${x2},${ya + 30} ${x2},${ya + 4}`, 'arrow', g, { opacity: pcAt >= 2 ? 1 : 0.25 });
    k.text((x0 + x2) / 2, ya + 40, 'jmp で 2 語目を飛び越す', 'small', { parent: g, anchor: 'middle', size: 12 });
    const ly = ya + (small ? 62 : 82);
    k.text(pad, ly, `2 語目 ${X.imageEnd} は、ファームウェアが読んだ終わりの番地`, 'small', { parent: g, size: small ? 11.5 : 12.5, max: W });
    // the PC, instruction by instruction: the jump, the call, kernel_main
    const pcs = [[FW.total, X.kernelBase, 'jmp'], [FW.total + 1, hex8(CS.KERNEL_BASE + 8), 'call'], [M.kernel, X.kernelMain, 'kernel_main']];
    const py = ly + (small ? 22 : 36), pw = (W - 2 * 26) / 3, ph = small ? 44 : 60 * z;
    pcs.forEach(([at, pc, what], i) => {
      const x = pad + i * (pw + 26), on = i <= pcAt - (pcAt === 3 ? 1 : 0) || (i === 0 && pcAt === 0);
      reg(k, g, x, py, pw, ph, small ? nf(at) : `${nf(at)} 命令目の PC`, pc, on ? 'hot' : '', small ? 0.8 : z);
      k.text(x + 9, py + ph + (small ? 15 : 20), what, 'small', { parent: g, size: 11.5, max: pw - 10 });
      if (i) k.arrow(x - 22, py + ph / 2, x - 4, py + ph / 2, on ? 'arrow' : 'arrow dim', g);
    });
    if (!small) k.text(pad, py + ph + 56, `SP = ${X.spAtKernel}：ファームウェアのスタックの続き`, 'small', { parent: g, size: 12.5, max: W });
    return;
  }
  if (s === 1) {
    head(k, g, pad, pad + 14, 'kernel_init の手順と、それぞれが動いた命令の範囲', z, W);
    const top = pad + 40, shown = REDUCED ? PLAN.length : Math.ceil(k.span(u, 0, 0.85) * PLAN.length);
    if (small) {
      // a phone: the boot as one bar, the largest lines named under it
      const A = { x: pad, y: top, w: W, h: 22 };
      k.rect(A.x, A.y, A.w, A.h, 'bar-bg', 3, g);
      const Xs = (i) => A.x + (i / R.end) * A.w, cls = ['ph-paging', 'ph-os', 'ph-other', 'ph-apps', 'ph-run', 'ph-fw'];
      const big = PLAN.slice().sort((a, b) => (b.b - b.a) - (a.b - a.a)).slice(0, 6).sort((a, b) => a.a - b.a);
      PLAN.slice(0, shown).forEach((c) => { const j = big.indexOf(c); k.rect(Xs(c.a), A.y, Math.max(1.5, Xs(c.b) - Xs(c.a)), A.h, j >= 0 ? cls[j] : 'p-off', 0, g); });
      big.forEach((c, j) => {
        const y = A.y + A.h + 22 + j * 20, on = PLAN.indexOf(c) < shown;
        k.rect(pad, y - 10, 10, 10, cls[j], 2, g, { opacity: on ? 1 : 0.3 });
        k.text(pad + 15, y, c.fn, 'ins mono', { parent: g, size: 11, max: W * 0.62, opacity: on ? 1 : 0.3 });
        k.text(pad + W, y, `${nf(c.b - c.a)}`, 'cnt mono', { parent: g, size: 11, anchor: 'end', opacity: on ? 1 : 0.3 });
      });
      return;
    }
    const nameW = 206 * Math.min(z, 1), cntW = 86, bx = pad + nameW, bw = W - nameW - cntW - 8;
    const rh = Math.min(28 * z, (k.h - top - pad - 24) / PLAN.length), Xs = (i) => bx + (i / R.end) * bw;
    k.line(bx, top - 6, bx + bw, top - 6, 'axis', g);
    [0, 5e6, 10e6, 15e6, 20e6, 25e6].forEach((i) => { if (i <= R.end) k.text(Xs(i), top - 10, i ? `${i / 1e6}M` : '0', 'axis-t', { parent: g, anchor: 'middle', size: 11 }); });
    PLAN.forEach((c, i) => {
      const y = top + i * rh, on = i < shown;
      const g2 = k.g('', g, { opacity: on ? 1 : 0.18 });
      k.text(pad, y + rh * 0.68, c.fn, 'ins mono', { parent: g2, size: clamp(11.5 * z, 11, 12.5), max: nameW - 8 });
      k.rect(Xs(c.a), y + rh * 0.2, Math.max(2, Xs(c.b) - Xs(c.a)), rh * 0.6, c.fn === 'enable_kernel_paging' ? 'p-store' : 'p-call', 2, g2);
      k.text(pad + W, y + rh * 0.68, nf(c.b - c.a), 'cnt mono', { parent: g2, size: clamp(11.5 * z, 11, 12.5), anchor: 'end' });
    });
    const yb = top + PLAN.length * rh + 18;
    if (yb < k.h - 4) k.text(pad, yb, '横軸：リセットからの命令の数。compositor.run は戻らない（ここでは起動の終わりまで）', 'small', { parent: g, size: 11.5, max: W });
    return;
  }
  // s === 2: RAM as the kernel lays it out
  head(k, g, pad, pad + 14, 'RAM の使い方（最初の 16 MB を実寸で）', z, W);
  const heapBase = (K.end + 3) & ~3, heapEnd = heapBase + CS.HEAP_SIZE;
  const regions = [
    ['ファームウェア', 0, FW.bytes, 'r-fw', `${nf(FW.bytes)} バイト`],
    ['カーネルの命令', K.text[0], K.text[1], 'r-text', `${nf(K.text[1] - K.text[0])} バイト`],
    ['カーネルのデータ', K.data[0], K.data[1], 'r-data', `${nf(K.data[1] - K.data[0])} バイト`],
    ['ヒープ', heapBase, heapEnd, 'r-heap', `${nf(CS.HEAP_SIZE / MB)} MiB`],
    ['物理ページ', PG.kpd, CS.POOL_END, 'r-frames', `〜${hex8(CS.POOL_END)}`],
    ['ブートのスタック', CS.POOL_END, CS.RAM_SIZE, 'r-stack', `SP ${X.spAtKernel}`],
  ];
  const appear = (i) => (i < 3 ? 1 : REDUCED ? 1 : k.span(u, 0.1 + (i - 3) * 0.25, 0.3 + (i - 3) * 0.25));
  const A = { x: pad, y: pad + 46, w: W, h: small ? 26 : 34 };
  const top16 = CS.KERNEL_RAM_SIZE, Xs = (a) => A.x + (Math.min(a, top16) / top16) * A.w;
  k.rect(A.x, A.y, A.w, A.h, 'r-free', 3, g);
  regions.forEach(([name, a, b, cls], i) => { if (a < top16) k.rect(Xs(a), A.y, Math.max(2, Xs(b) - Xs(a)), A.h, cls, 0, g, { opacity: appear(i) }); });
  [0, 4, 8, 12, 16].forEach((m) => k.text(Xs(m * MB), A.y + A.h + 15, `${m} MB`, 'axis-t', { parent: g, anchor: m === 0 ? 'start' : m === 16 ? 'end' : 'middle', size: 11 }));
  // all of RAM, to show where the frames end and the boot stack is
  const B2 = { x: pad, y: A.y + A.h + 46, w: W, h: small ? 14 : 18 }, Xb = (a) => B2.x + (a / CS.RAM_SIZE) * B2.w;
  k.text(pad, B2.y - 7, `RAM 全体（${nf(CS.RAM_SIZE / MB)} MB）`, 'small', { parent: g, size: 11.5 });
  k.rect(B2.x, B2.y, B2.w, B2.h, 'r-free', 3, g);
  regions.forEach(([name, a, b, cls], i) => k.rect(Xb(a), B2.y, Math.max(1.5, Xb(b) - Xb(a)), B2.h, cls, 0, g, { opacity: appear(i) }));
  const ly = B2.y + B2.h + (small ? 18 : 30), lh = small ? 19 : 30 * Math.min(z, 1.05);
  regions.forEach(([name, a, b, cls, note], i) => {
    const y = ly + i * lh;
    if (y > k.h - 6) return;
    const g2 = k.g('', g, { opacity: appear(i) });
    k.rect(pad, y - 11, 12, 12, cls, 2, g2);
    k.text(pad + 18, y, name, 'small', { parent: g2, size: small ? 11 : 12.5 * Math.min(z, 1) });
    if (!small) k.text(pad + 150, y, `${hex8(a)}〜`, 'addr mono', { parent: g2, size: 11.5 });
    k.text(pad + W, y, note, 'val mono', { parent: g2, size: small ? 11 : 12, anchor: 'end', max: small ? W - 120 : W - 260 });
  });
};

// 4. Page tables: the directory's 1,024 entries as a 32 × 32 grid, the first table filling, and one entry as the
// 82 instructions the trace recorded.
const PDE_RANGE = (i) => {
  const a = i * 4 * MB;
  if (a < CS.KERNEL_RAM_SIZE) return ['g-text', 'カーネルとヒープ（実行できる）'];
  if (a < CS.POOL_END) return ['g-frames', '物理ページ'];
  if (a < CS.RAM_SIZE) return ['g-stack', 'ブートのスタック'];
  if (a >= CS.VRAM_BASE) return ['g-vram', '画面'];
  return ['g-io', '装置'];
};
const PART_NAME = { test: 'i の判定', call: '引数と CALL', write: 'mem.write_word', entry: 'entry を増やす', next: 'i++ と戻り' };
const PART_ORDER = ['test', 'call', 'write', 'entry', 'next'];
function grid(k, g, x, y, cs, lit, zeroUpTo, hot) {
  const valid = new Set(PG.dir.map(([i]) => i));
  for (let i = 0; i < 1024; i++) {
    const cx = x + (i & 31) * cs, cy = y + (i >> 5) * cs, on = lit(i) && valid.has(i);
    k.rect(cx, cy, cs - 1, cs - 1, on ? PDE_RANGE(i)[0] : i < zeroUpTo ? 'cell zero' : 'cell', 1, g);
  }
  if (hot != null) k.rect(x + (hot & 31) * cs - 1.5, y + (hot >> 5) * cs - 1.5, cs + 2, cs + 2, 'ring', 2, g);
}
FIGS.paging = function paging(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 720), 0.85, 1.15), W = k.w - 2 * pad;
  const p = REDUCED ? 1 : k.span(u, 0.05, 0.92);
  if (s === 2) {
    head(k, g, pad, pad + 14, `1 項を書く ${nf(PG.one.length)} 命令（記録した 1 回）`, z, W);
    // the legend: the parts with their counts
    let ly = pad + 38, lx = pad;
    PART_ORDER.forEach((pt) => {
      const label = `${PART_NAME[pt]} ${LOOP_PARTS[pt]}`, w = k.width(label, 12, false, 400) + 30;
      if (lx + w > pad + W) { lx = pad; ly += 20; }
      k.rect(lx, ly - 10, 12, 12, `p-${pt}`, 2, g);
      k.text(lx + 17, ly, label, 'small', { parent: g, size: 12 });
      lx += w;
    });
    const shown = Math.ceil(p * PG.one.length);
    if (small || k.w < 520) {
      // a phone: the 82 as cells in two rows
      const per = Math.ceil(PG.one.length / 2), cw = W / per, y0 = ly + 22, ch = 26;
      PG.one.forEach((x, i) => {
        const cx = pad + (i % per) * cw, cy = y0 + Math.floor(i / per) * (ch + 6);
        k.rect(cx, cy, cw - 1, ch, i < shown ? (x.store ? 'p-store' : `p-${x.part}`) : 'p-off', 1, g);
      });
      const st = PG.one.findIndex((x) => x.store);
      const sx = pad + (st % per) * cw + cw / 2, sy = y0 + Math.floor(st / per) * (ch + 6) + ch;
      if (shown > st) { k.arrow(sx, sy + 26, sx, sy + 3, 'arrow', g); k.text(clamp(sx, pad + 60, pad + W - 60), sy + 42, '項を書く ST はこの 1 つ', 'callout', { parent: g, anchor: 'middle', size: 12 }); }
      return;
    }
    // wide: the instructions themselves, in three columns
    const cols = 3, rows = Math.ceil(PG.one.length / cols), y0 = ly + 22, rh = Math.min(22 * z, (k.h - y0 - pad) / rows), cw = (W - 2 * 12) / cols;
    PG.one.forEach((x, i) => {
      const c = Math.floor(i / rows), r = i % rows, cx = pad + c * (cw + 12), cy = y0 + r * rh, on = i < shown;
      k.rect(cx, cy + 1, 10, rh - 3, on ? (x.store ? 'p-store' : `p-${x.part}`) : 'p-off', 2, g);
      k.text(cx + 16, cy + rh * 0.72, `${String(i + 1).padStart(2, ' ')}  ${shortHex(x.pc)}  ${x.mn}`, 'ins mono', { parent: g, size: clamp(11.5 * z, 11, 12.5), max: cw - 20, opacity: on ? 1 : 0.3 });
      if (x.store && on) k.text(cx + cw - 2, cy + rh * 0.72, '← 項を書く', 'callout', { parent: g, size: 12, anchor: 'end' });
    });
    return;
  }
  // the directory as a grid, with the panel beside it
  const cs = Math.max(5, Math.floor(Math.min((small ? W * 0.5 : W * 0.54) / 32, (k.h - pad * 2 - (small ? 40 : 90)) / 32)));
  const gx = pad, gy = pad + 40, gw = cs * 32;
  const title = s === 0 ? `ディレクトリ ${X.kpd}：0 を書く` : s === 4 ? `ディレクトリ ${X.kpd}` : `手本のディレクトリ ${X.template}`;
  head(k, g, pad, pad + 14, title, z, W);
  const valid = PG.dir.map(([i]) => i);
  const copied = REDUCED ? 1 : k.span(u, 0.02, 0.35);
  const lit = s === 0 ? () => false : s === 1 ? (i) => i === 0 && p > 0.9 : s === 3 ? (i) => valid.indexOf(i) < p * valid.length : s === 4 ? (i) => valid.indexOf(i) < copied * valid.length : () => true;
  grid(k, g, gx, gy, cs, lit, s === 0 ? Math.floor(p * 1024) : 1024, s === 1 ? 0 : null);
  if (!small) k.text(gx, gy + gw + 18, '1 マスが 1 項（4 MB 分）。左上が 0 番、右へ 1、下へ 32', 'small', { parent: g, size: 11.5, max: gw + 10 });
  const px = gx + gw + (small ? 14 : 26), pw = k.w - pad - px, fz = small ? 11 : 12.5 * Math.min(z, 1);
  let y = gy + 12;
  const line = (text, cls = 'small', size = fz, extra = 0) => { if (y < k.h - 6) k.text(px, y, text, cls, { parent: g, size, max: pw }); y += size * 1.75 + extra; };
  if (s === 0) {
    line(`${nf(Math.floor(p * 1024))} / 1,024 語`, 'cnt mono', fz + 1);
    line(`${nf(Math.round(p * V.zeroPage))} 命令`, 'cnt mono', fz + 1, 6);
    line('alloc_page が 1 語ずつ 0 を書く', 'small');
    line('1 語あたり', 'small');
    line(`${nf(Math.round(V.zeroPage / 1024))} 命令ほど`, 'callout');
    return;
  }
  if (s === 1) {
    line(`表 ${X.table0}`, 'h', fz + 0.5, 4);
    const nOn = Math.floor(p * 1024), rows = small ? 4 : 8;
    const idx = [0, 1, 2, 3, ...(small ? [] : [4, 5]), Math.max(6, nOn - 1)].filter((i, j, a) => a.indexOf(i) === j).slice(0, rows);
    idx.forEach((i) => {
      if (i >= nOn && i > 3) return;
      const v = (i * PAGE) | 7;
      line(`${String(i).padStart(4, ' ')}: ${hex8(v)}`, 'val mono', fz, -2);
    });
    y += 6;
    line(`${nf(nOn)} / 1,024 項`, 'cnt mono', fz);
    line(`${nf(Math.round(p * V.perTable))} 命令`, 'cnt mono', fz, 6);
    if (p > 0.9) line(`0 番の項 ← ${X.pde0}`, 'callout');
    return;
  }
  if (s === 3) {
    const nOn = Math.min(valid.length, Math.ceil(p * valid.length));
    line(`有効な項 ${nf(nOn)} / ${nf(valid.length)}`, 'cnt mono', fz);
    line(`書いた PTE ${nf(Math.round(p * V.entries))}`, 'cnt mono', fz);
    line(`命令 ${nf(Math.round(p * V.identity))}`, 'cnt mono', fz, 8);
    const seen = new Set();
    valid.forEach((i) => { const [cls, name] = PDE_RANGE(i); if (!seen.has(cls)) { seen.add(cls); const first = i, last = valid.filter((j) => PDE_RANGE(j)[0] === cls).pop();
      if (y < k.h - 8) { k.rect(px, y - 10, 11, 11, cls, 2, g); k.text(px + 16, y, `${first === last ? first : `${first}〜${last}`} ${small ? name.replace(/（.*）/, '') : name}`, 'small', { parent: g, size: Math.max(11, fz - 0.5), max: pw - 16 }); } y += fz * 1.7; } });
    y += 4;
    line(`起動の ${V.identityPct}`, 'callout', fz + 1);
    return;
  }
  // s === 4: the copy into the kernel's directory, then PDBR and CTRL
  line(`${X.template} の有効な項を写す`, 'small');
  line(`${nf(Math.min(valid.length, Math.ceil(copied * valid.length)))} / ${nf(valid.length)} 項`, 'cnt mono', fz);
  y += 4;
  const rw = Math.min(pw, 220), rh = small ? 36 : 46 * z;
  const on = REDUCED ? 1 : k.span(u, 0.35, 0.85);
  if (y + rh < k.h) reg(k, g, px, y, rw, rh, 'PDBR', on > 0 ? X.kpd : '0x00000000', on > 0 ? 'hot' : '', small ? 0.85 : z);
  y += rh + 8;
  if (y + rh < k.h) reg(k, g, px, y, rw, rh, 'CTRL', on > 0.5 ? '1（変換を始める）' : '0', on > 0.5 ? 'hot' : '', small ? 0.85 : z);
  y += rh + 18;
  if (on > 0.9) line(`${nf(V.pagingOnAt)} 命令目`, 'callout');
  if (on > 0.9) line('mmu: paging enabled', 'val mono');
};

// 5. The DOM's first nodes as the kernel printed them, the apps found on the disk, and the first frame.
const TREE = R.serial.filter((l) => l.text.trim().startsWith('Node(id=')).map((l) => {
  const m = l.text.match(/^(\s*)Node\(id=(\d+)\) kind=\d+ (\S+)/);
  return { depth: m[1].length / 2, id: +m[2], name: m[3] };
});
const INSTALLED = R.serial.filter((l) => l.text.startsWith('app: installed'));
FIGS.osinit = function osinit(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 700), 0.85, 1.15), W = k.w - 2 * pad;
  const p = REDUCED ? 1 : k.span(u, 0.05, 0.92);
  // the screen at the top right: black until the first frame
  const sw = small ? Math.min(150, W * 0.4) : Math.min(300 * z, W * 0.46), sx = pad + W - sw, sy = pad + 26;
  k.text(sx, pad + 14, '画面', 'h', { parent: g, size: 13 * z });
  const sh = screen(k, g, sx, sy, sw, s === 2 ? 'screen-first.png' : null, s === 2 ? (REDUCED ? 1 : k.span(u, 0.35, 0.8)) : 0);
  k.text(sx, sy + sh + 16, s === 2 && p > 0.5 ? `${nf(M.first_swap)} 命令目` : 'まだ黒いまま', s === 2 && p > 0.5 ? 'callout' : 'small', { parent: g, size: 12, max: sw });
  const lw = W - sw - (small ? 12 : 28);
  if (s === 0 || (s === 2 && !small)) {
    head(k, g, pad, pad + 14, s === 0 ? 'DOM の木（シリアルに出たもの）' : 'DOM の木', z, lw);
    const rh = small ? 20 : 34 * z, bw = small ? 104 : 150 * z, top = pad + 32;
    const order = TREE.slice().sort((a, b) => a.id - b.id).map((n) => n.id);
    const shownN = s === 0 ? (p < 0.55 ? 0 : Math.ceil(k.span(p, 0.55, 1) * order.length)) : order.length;
    const parentAt = [];
    TREE.forEach((n, i) => {
      const step = small ? 14 : 22 * z, x = pad + n.depth * step, y = top + i * rh, on = order.indexOf(n.id) < shownN;
      parentAt[n.depth] = y;
      if (y + rh > k.h - (s === 0 ? (small ? 20 : 70) : 8)) return;
      if (n.depth > 0) { const px = x - step + 8, py = parentAt[n.depth - 1] + rh - 3; k.path(`M${px},${py} L${px},${y + rh / 2} L${x},${y + rh / 2}`, 'link', g, { opacity: on ? 1 : 0.25 }); }
      k.rect(x, y + 2, Math.min(bw, pad + lw - x), rh - 5, `node${n.id === 1 && s === 0 && p < 0.6 ? ' on' : ''}`, 5, g, { opacity: on ? 1 : 0.25 });
      k.text(x + 7, y + rh * 0.64, `${n.id} ${n.name}`, 'node-t', { parent: g, size: small ? 11 : 12.5 * Math.min(z, 1), max: Math.min(bw, pad + lw - x) - 10, opacity: on ? 1 : 0.35 });
    });
    if (s === 0) {
      // the first create_node: the Blob table cleared a byte at a time
      const by = small ? k.h - pad - 4 : top + TREE.length * rh + 26, f = k.span(p, 0, 0.55);
      if (!small) {
        k.text(pad, by, `最初の create_node：${nf(V.firstNode)} 命令`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: lw });
        k.rect(pad, by + 8, lw, 12, 'bar-bg', 3, g);
        k.rect(pad, by + 8, lw * f, 12, 'p-store', 3, g);
        k.text(pad, by + 38, `Blob の表 ${nf(CS.BLOB_MAX)} 行を 1 バイトずつ 0 に`, 'small', { parent: g, size: 12, max: lw });
        k.text(pad, by + 58, `ほかの create_node は ${V.otherNode} 命令`, 'small', { parent: g, size: 12, max: lw });
      } else {
        k.text(pad, by, `最初の節：${nf(V.firstNode)} 命令`, 'callout', { parent: g, size: 11.5, max: lw });
      }
    }
    return;
  }
  // s === 1 (and s === 2 on a phone): the apps found in /apps, as the serial line said
  head(k, g, pad, pad + 14, '/apps で見つかったアプリ', z, lw);
  const top = pad + 40, rh = small ? 44 : 56 * z, shownN = s === 1 ? Math.ceil(p * INSTALLED.length) : INSTALLED.length;
  INSTALLED.forEach((l, i) => {
    const y = top + i * rh, on = i < shownN, m = l.text.match(/^app: installed (\S+) \((\S+)\)/);
    if (y + rh > k.h) return;
    k.rect(pad, y, lw, rh - 8, `reg${on ? ' new' : ''}`, 6, g, { opacity: on ? 1 : 0.3 });
    k.text(pad + 10, y + (rh - 8) * 0.45, m ? m[1] : l.text, 'node-t', { parent: g, size: small ? 12 : 13.5 * Math.min(z, 1), max: lw - 20, opacity: on ? 1 : 0.4 });
    k.text(pad + 10, y + (rh - 8) * 0.85, small ? `${nf(l.at)} 命令目` : `${m ? m[2] : ''}　${nf(l.at)} 命令目`, 'small', { parent: g, size: 11.5, max: lw - 20, opacity: on ? 1 : 0.4 });
  });
  const ey = top + INSTALLED.length * rh + 12;
  if (ey < k.h - 10 && s === 1) k.text(pad, ey, `app.install 全体で ${nf(V.installSpan)} 命令`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: lw });
};

// 6. Interrupts and threads: the thread table's first seats, the vector word and IE, the cause bits of the first
// interrupt, the 16-word frame a new thread starts from, and who ran after the first timer ticks.
const SEAT_NAMES = { 0: '起動の流れ（のちのコンポジタ）', [SHELL]: 'シリアルのシェル', [AUTO]: '自動操作の窓口', [ED]: 'Editor', [TERM]: 'Terminal', [SH]: 'sh' };
function seats(k, g, x, y, w, rows, fill, z, small) {
  const rh = small ? 28 : 32 * z;
  rows.forEach((t, i) => {
    const yy = y + i * rh, f = fill(t), on = !!f;
    k.rect(x, yy, w, rh - 4, `seat${f && f.hot ? ' new' : ''}`, 5, g, { opacity: on ? 1 : 0.45 });
    k.text(x + 8, yy + rh * 0.62, `席 ${t}`, 'small', { parent: g, size: 11.5 });
    k.text(x + (small ? 44 : 52), yy + rh * 0.62, on ? SEAT_NAMES[t] : '空き', on ? 'node-t' : 'small', { parent: g, size: small ? 11.5 : 12.5 * Math.min(z, 1), max: w - (small ? 44 : 52) - 100 });
    if (on) {
      const bw = small ? 78 : 92, bh = rh - 10;
      k.rect(x + w - bw - 6, yy + 3, bw, bh, `state ${f.state === 'Running' ? 'run' : 'ok'}`, bh / 2, g);
      k.text(x + w - bw / 2 - 6, yy + 3 + bh / 2 + 4, f.state, 'state-t', { parent: g, anchor: 'middle', size: 11 });
    }
  });
  return rows.length * rh;
}
const BACK0 = R.switches.filter((x) => x[2] === 0 && x[0] > switchTo(AUTO))[0][0];   // seat 0 again after the shell and automation ran
const CAUSE_NAMES = ['タイマー', 'マウス', 'シリアル', 'SSD', 'SYSCALL', 'ページ違反', '権限違反', 'キー', '不正命令', '自動操作'];
FIGS.threads = function threads(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 720), 0.85, 1.15), W = k.w - 2 * pad;
  const p = REDUCED ? 1 : k.span(u, 0.05, 0.92);
  head(k, g, pad, pad + 14, s === 3 ? `最初のタイマーのあと（${nf(TICK1 - 2500)}〜${nf(BACK0 + 1500)} 命令目）` : 'スレッドの表 g_threads', z, W);
  if (s === 3) {
    // who had the CPU: seats 0, 1, 2 from the first interrupt to the return to seat 0
    const a = TICK1 - 2500, b = BACK0 + 1500;
    const rows = [0, SHELL, AUTO], top = pad + 64, rh = small ? 34 : 54 * z, lx = pad + (small ? 54 : 70), lw = W - (lx - pad);
    const Xs = (i) => lx + ((i - a) / (b - a)) * lw, t = k.lerp(a, b, p);
    rows.forEach((th, j) => {
      const y = top + j * rh;
      k.text(pad, y + rh * 0.55, `席 ${th}`, 'small', { parent: g, size: 12 });
      k.rect(lx, y + 6, lw, rh - 14, 'lane-bg', 3, g);
      let cur = 0, from = a;
      const cuts = R.switches.filter((x) => x[0] > a && x[0] < b);
      for (const [at, , to] of [...cuts, [b, null, null]]) {
        if (cur === th) { const x0 = Xs(from), x1 = Xs(Math.min(at, t)); if (x1 > x0) k.rect(x0, y + 6, x1 - x0, rh - 14, th === 0 ? 'ln-boot' : th === SHELL ? 'ln-shell' : 'ln-automation', 0, g); }
        cur = to; from = at;
      }
    });
    const ty = top + rows.length * rh + 6;
    TIMERS.filter((x) => x > a && x < b).forEach((x, i) => {
      if (x > t) return;
      k.line(Xs(x), top - 4 - (i % 2) * 14, Xs(x), ty, 'irq-t', g);
      if (!small || i === 0) k.text(Xs(x) + 3, top - 8 - (i % 2) * 14, nf(x), 'axis-t', { parent: g, size: 11 });
    });
    const ly = ty + (small ? 18 : 30);
    k.text(pad, ly, `縦線：タイマー。${nf(TICK1)} 命令目のあと、席 ${SHELL} のシェルが動く`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: W, opacity: t >= TICK1 ? 1 : 0.3 });
    if (!small) k.text(pad, ly + 24, '「Starting OS shell...」「MyOS> 」を書いて、入力を待つ', 'small', { parent: g, size: 12, max: W, opacity: t >= switchTo(SHELL) ? 1 : 0.3 });
    if (!small) k.text(pad, ly + 46, `その次は ${nf(TICK_RUN[0])}、${nf(TICK_RUN[1])}、… と ${nf(CS.MIN_INSTRS_PER_TICK)} 命令おき`, 'small', { parent: g, size: 12, max: W });
    return;
  }
  const rows = small ? [0, SHELL, AUTO] : [0, SHELL, AUTO, ED, TERM, SH];
  const seatW = small ? W : Math.min(W, 520 * z);
  const fill = (t) => (t === 0 ? { state: 'Running' } : s >= 2 && (t === SHELL || t === AUTO) && p > (t === SHELL ? 0.25 : 0.6) ? { state: 'Runnable', hot: true } : null);
  const used = seats(k, g, pad, pad + 30, seatW, rows, fill, z, small);
  let y = pad + 30 + used + (small ? 12 : 22);
  if (s === 0) {
    k.text(pad, y, `表は ${nf(CS.MAX_THREADS)} 行。席 0 にはスタックが無い（base 0）`, 'small', { parent: g, size: 12 * Math.min(z, 1), max: W });
    y += small ? 22 : 30;
    if (y + 40 < k.h) {
      k.rect(pad, y, Math.min(W, 360), small ? 40 : 50, 'reg', 6, g);
      k.text(pad + 10, y + (small ? 17 : 21), 'idle（どの席でもない）', 'node-t', { parent: g, size: 12.5, max: Math.min(W, 360) - 20 });
      k.text(pad + 10, y + (small ? 33 : 40), 'idle_main から始まる枠を、ヒープの 8 KiB に用意', 'small', { parent: g, size: 11.5, max: Math.min(W, 360) - 20 });
    }
    // where the stacks are: seat 0 on the stack the firmware started, the others in the heap
    const by = y + (small ? 62 : 90);
    if (!small && by + 70 < k.h) {
      const heapBase = (K.end + 3) & ~3, A = { x: pad, y: by, w: W, h: 22 }, Xr = (a) => A.x + (a / CS.RAM_SIZE) * A.w, f = REDUCED ? 1 : k.span(u, 0.2, 0.8);
      k.text(pad, by - 10, `スタックの置き場（RAM ${nf(CS.RAM_SIZE / MB)} MB を実寸で）`, 'small', { parent: g, size: 12, max: W });
      k.rect(A.x, A.y, A.w, A.h, 'r-free', 3, g);
      k.rect(Xr(heapBase), A.y, Xr(heapBase + CS.HEAP_SIZE) - Xr(heapBase), A.h, 'r-heap', 0, g);
      k.rect(Xr(CS.POOL_END), A.y, Xr(CS.RAM_SIZE) - Xr(CS.POOL_END), A.h, 'r-stack', 0, g);
      const sx = Xr(PG.sp_at_scheduler);
      k.arrow(sx - 2, A.y + A.h + 34, sx - 2, A.y + A.h + 3, 'arrow', g);
      k.text(pad + W, A.y + A.h + 50, `席 0 の SP ${hex8(PG.sp_at_scheduler)}（RAM の上端）`, 'callout', { parent: g, anchor: 'end', size: 12.5, opacity: f });
      k.arrow(Xr(heapBase) + 12, A.y + A.h + 34, Xr(heapBase) + 12, A.y + A.h + 3, 'arrow dim', g);
      k.text(pad, A.y + A.h + 50, 'idle と、あとで作るスレッドのスタックはヒープから', 'small', { parent: g, size: 12, max: W * 0.55, opacity: f });
    }
    return;
  }
  if (s === 1) {
    const vw = small ? W - 104 : Math.min(W, 330 * z), rh = small ? 38 : 50 * z, on = REDUCED ? 1 : k.span(u, 0.05, 0.35), ie = REDUCED ? 1 : k.span(u, 0.4, 0.55), hit = REDUCED ? 1 : k.span(u, 0.6, 0.9);
    reg(k, g, pad, y, vw, rh, `飛び先の語 ${X.vectorAddr}`, on > 0.5 ? `${X.entry}（irq_dispatch.entry）` : '0x00000000（まだ入れない）', on > 0.5 ? 'hot' : '', small ? 0.85 : z);
    const lx = pad + vw + 16;
    k.circle(lx + 10, y + rh / 2, 9, `lamp${ie > 0.5 ? ' on' : ''}`, g);
    k.text(lx + 26, y + rh / 2 + 5, ie > 0.5 ? 'IE = 1' : 'IE = 0', 'small', { parent: g, size: 12, max: pad + W - lx - 26 });
    y += rh + (small ? 14 : 24);
    k.text(pad, y, `${nf(R.irqs[0][0])} 命令目の割り込み：理由の語 ${R.irqs[0][1]}`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: W, opacity: hit > 0 ? 1 : 0.25 });
    y += 10;
    const cols = small ? 5 : 10, bw = (W - (cols - 1) * 5) / cols, bh = small ? 32 : 46 * z;
    CAUSE_NAMES.forEach((name, i) => {
      const x = pad + (i % cols) * (bw + 5), yy = y + Math.floor(i / cols) * (bh + 5), lit = hit > 0.5 && (R.irqs[0][1] >> i) & 1;
      k.rect(x, yy, bw, bh, `bit${lit ? ' on' : ''}`, 4, g);
      k.text(x + bw / 2, yy + bh * 0.42, String(1 << i), 'bit-v', { parent: g, anchor: 'middle', size: 11.5 });
      k.text(x + bw / 2, yy + bh * 0.82, name, lit ? 'bit-l on' : 'small', { parent: g, anchor: 'middle', size: 11, max: bw - 4 });
    });
    return;
  }
  // s === 2: the frame a new kernel thread starts from
  const fx = pad, fw = Math.min(W, small ? W : 420 * z), rh = small ? Math.max(11.5, (k.h - y - 8) / 9) : Math.min(22 * z, (k.h - y - 30) / 17);
  if (!small) k.text(fx, y, `席 ${SHELL} のスタック（${nf(CS.TASK_STACK_BYTES / 1024)} KiB）の上端に書く 16 語`, 'small', { parent: g, size: 12, max: W });
  const words = [[60, 'PC', `${hex8(K.syms.shell_run)}（shell.run）`], [56, 'SR', `${hex8(CS.SR_IE)}（IE）`], [52, '', '0'], [48, '', '0'], [44, '', '0'], [40, '', '0'], [36, 'lr', '0'], [32, 'bp', 'スタックの上端'],
    [28, 'r0', '0'], [24, 'r1', '0'], [20, 'r2', '0'], [16, 'r3', '0'], [12, 'r4', '0'], [8, 'r5', '0'], [4, 'r6', '0'], [0, 'r7', '0']];
  const list = small ? words.filter(([o]) => o >= 56 || o === 32 || o === 0) : words, top = y + (small ? 0 : 10);
  const wrote = Math.floor(p * list.length * 1.2);
  list.forEach(([off, name, val], i) => {
    const yy = top + i * rh, hot = off === 60 || off === 56;
    if (yy + rh > k.h - 2) return;
    k.rect(fx, yy, fw, rh - 2, `cell${hot && i < wrote ? ' on' : i < wrote ? ' zero' : ''}`, 2, g);
    k.text(fx + 6, yy + rh * 0.72, `+${off}`, 'addr mono', { parent: g, size: 11 });
    k.text(fx + 44, yy + rh * 0.72, name, 'small', { parent: g, size: 11 });
    k.text(fx + 80, yy + rh * 0.72, i < wrote ? val : '', hot ? 'val mono' : 'small', { parent: g, size: 11.5, max: fw - 86 });
  });
};

// 7. The first app: the file in disk blocks, its header word by word, and the process's address space.
const HEAD_ROWS = [['MBIN', '印'], ['版', ''], ['入口', ''], ['テキストの位置', ''], ['テキストの長さ', 'b'], ['データの位置', ''], ['データの長さ', 'b'], ['bss の長さ', 'b'], ['節の表の位置（版 2。ローダーは読まない）', '']];
FIGS.loader = function loader(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 720), 0.85, 1.15), W = k.w - 2 * pad;
  const p = REDUCED ? 1 : k.span(u, 0.05, 0.92);
  if (s === 0) {
    head(k, g, pad, pad + 14, `apps/editor（${nf(AP.editor.size)} バイト）を読む`, z, W);
    const n = V.edBlocks, top = pad + 46, bh = small ? 30 : 42 * z, total = n * CS.BLOCK_BYTES, Xs = (b) => pad + (b / total) * W;
    k.text(pad, top - 8, 'ディスクのブロック（4 バイトのつなぎ＋中身）', 'small', { parent: g, size: 11.5, max: W });
    for (let i = 0; i < n; i++) {
      const x0 = Xs(i * CS.BLOCK_BYTES), x1 = Xs((i + 1) * CS.BLOCK_BYTES) - 4, used = Math.min(MFS_PAYLOAD, AP.editor.size - i * MFS_PAYLOAD), f = clamp(p * n - i, 0, 1);
      k.rect(x0, top, x1 - x0, bh, 'cell', 3, g);
      k.rect(x0, top, 5, bh, 'p-test', 0, g);
      k.rect(x0 + 5, top, (x1 - x0 - 5) * (used / MFS_PAYLOAD) * f, bh, 'r-text', 0, g);
      k.text(x0 + 10, top + bh * 0.64, `${nf(used)} バイト`, 'small', { parent: g, size: 11.5, max: x1 - x0 - 14, opacity: f > 0 ? 1 : 0.4 });
    }
    const hy = top + bh + (small ? 34 : 56), hw = W;
    k.arrow(pad + W / 2, top + bh + 4, pad + W / 2, hy - 4, 'arrow', g);
    k.rect(pad, hy, hw, bh, 'r-heap', 4, g);
    k.text(pad + 10, hy + bh * 0.64, `カーネルのヒープに丸ごと（${nf(AP.editor.size)} バイト）`, 'node-t', { parent: g, size: small ? 11.5 : 12.5, max: hw - 20 });
    const iy = hy + bh + (small ? 22 : 36);
    const ssdHere = R.irqs.filter((x) => (x[1] & 8) && x[0] >= one('app.launch_named').a && x[0] < one('loader.spawn_from_buffer').a).length;
    if (iy < k.h - 6) k.text(pad, iy, `このあいだの SSD の割り込み ${nf(ssdHere)} 回（起動全体で ${nf(R.counts.interrupts.ssd)} 回）`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: W });
    if (!small && iy + 24 < k.h) k.text(pad, iy + 24, `${nf(one('app.launch_named').a)} 命令目に launch_named、${nf(one('loader.spawn_from_buffer').a)} 命令目にローダーへ`, 'small', { parent: g, size: 12, max: W });
    return;
  }
  if (s === 1) {
    head(k, g, pad, pad + 14, 'ヘッダー（MBIN 版 2）', z, W);
    const top = pad + 34, rh = small ? Math.min(26, (k.h - top - 6) / 9) : Math.min(40 * z, (k.h - top - 40) / 9), shown = Math.ceil(p * 9);
    HEAD_ROWS.forEach(([name, kind], i) => {
      const y = top + i * rh, v = HDR[i], on = i < shown, read = i < 8;
      k.rect(pad, y, W, rh - 3, `cell${on && read ? ' on' : ''}`, 3, g, { opacity: on ? 1 : 0.3 });
      k.text(pad + 8, y + rh * 0.66, `+${i * 4}`, 'addr mono', { parent: g, size: 11 });
      k.text(pad + 48, y + rh * 0.66, v.toString(16).toUpperCase().padStart(8, '0'), 'val mono', { parent: g, size: small ? 11 : 12.5 });
      const say = i === 0 ? "'MBIN'" : kind === 'b' ? `${name} ${nf(v)} バイト` : i === 1 ? `版 ${v}` : small && i === 8 ? '節の表（読まない）' : name;
      k.text(pad + (small ? 128 : 150), y + rh * 0.66, say, 'small', { parent: g, size: small ? 11 : 12, max: W - (small ? 136 : 160) });
    });
    if (!small) k.text(pad, top + 9 * rh + 22, `${nf(V.loaderAt)} 命令目：loader: loading MBIN v${HDR[1]} …`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: W });
    return;
  }
  // s === 2 and 3: the address space of the new process, low addresses at the top
  const top = pad + 34, H = k.h - top - pad, barW = small ? 52 : 76 * z, addrW = small ? 82 : 92, bx = pad + addrW;
  head(k, g, pad, pad + 14, s === 2 ? `Editor のページ表（ディレクトリ ${X.edPd}）` : '最初の枠と、席 3', z, W);
  if (s === 2) {
    const tp = V.edTextPages, dp = V.edDataPages, sp = CS.USER_STACK_PAGES;
    const segs = [
      [0, small ? `カーネルの ${nf(PG.dir.length)} 項を写す` : `カーネルの ${nf(PG.dir.length)} 項を写す（ユーザーは使えない）`, 'r-free', 0.22, 0], [HDR[2], `テキスト ${tp} ページ（読む・実行）`, 'r-text', 0.2, 0.15],
      [HDR[2] + pages(HDR[4]) * PAGE, `データ ${dp} ページ（読む・書く）`, 'r-data', 0.08, 0.45], [CS.USER_HEAP_BASE, 'ヒープはここから（まだ無い）', 'r-free', 0.16, 0.6],
      [CS.USER_STACK_BASE, `スタック ${sp} ページ（読む・書く）`, 'r-stack', 0.1, 0.7], [0x80000000, '', null, 0, 1]];
    let y = top;
    segs.forEach(([a, name, cls, f, at]) => {
      const h = H * 0.86 * f, on = p >= at;
      k.text(bx - 6, y + 12, shortHex(a), 'addr mono', { parent: g, anchor: 'end', size: 11 });
      if (cls) {
        k.rect(bx, y, barW, h, cls === 'r-free' ? cls : 'r-free', 2, g);
        const pagesHere = a === HDR[2] ? tp : a === CS.USER_STACK_BASE ? sp : a === HDR[2] + pages(HDR[4]) * PAGE ? dp : 0;
        if (pagesHere) {
          // the pages of this segment, filled one by one as the loader takes and maps them
          const cols = pagesHere > 8 ? 5 : pagesHere, cs = Math.min((barW - 4) / cols, (h - 4) / Math.ceil(pagesHere / cols)), took = Math.round(clamp((p - at) / 0.25, 0, 1) * pagesHere);
          for (let i = 0; i < pagesHere; i++) k.rect(bx + 2 + (i % cols) * cs, y + 2 + Math.floor(i / cols) * cs, cs - 1.5, cs - 1.5, i < took ? cls : 'cell', 1.5, g);
        }
        k.text(bx + barW + 8, y + Math.min(h / 2 + 4, 18), name, 'small', { parent: g, size: small ? 11 : 12, max: W - addrW - barW - 10, opacity: on ? 1 : 0.35 });
      }
      y += h + (cls ? H * 0.02 : 0);
    });
    const fy = Math.min(k.h - 8, y + (small ? 22 : 34));
    if (!small) k.text(pad, fy, `物理ページ ${nf(V.edFrames)} 枚（表 2 枚とディレクトリを含む）。次は ${X.termPd}`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: W, opacity: p > 0.8 ? 1 : 0.2 });
    return;
  }
  // s === 3: the user frame and the seat
  const rh = small ? 30 : 46 * z, fw = Math.min(W, 380 * z);
  reg(k, g, pad, top, fw, rh, '+60 PC', `${X.edEntry}（入口）`, 'hot', small ? 0.85 : z);
  reg(k, g, pad, top + rh + 6, fw, rh, '+56 SR', `${hex8(CS.SR_USER | CS.SR_IE)}（ユーザー・IE）`, 'hot', small ? 0.85 : z);
  const sy = top + 2 * (rh + 6) + (small ? 12 : 24), running = p > 0.6;
  seats(k, g, pad, sy, small ? W : Math.min(W, 520 * z), [ED], () => ({ state: running ? 'Running' : 'Runnable', hot: !running }), z, small);
  const ty = sy + (small ? 24 : 32 * z) + (small ? 16 : 26);
  if (ty < k.h - 4) k.text(pad, ty, running ? `${nf(V.edRuns)} 命令目、タイマーのあとで CPU を受け取る` : 'Runnable で表に置く', 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: W });
  if (!small && ty + 24 < k.h) k.text(pad, ty + 24, `同じ手順で Terminal が席 ${TERM}、sh が席 ${SH} に入る`, 'small', { parent: g, size: 12, max: W });
};

// 8. The desktop: who had the CPU from reset to the desktop, with the screens the recording kept.
const LANE_ROWS = [['firmware', 'ファームウェア', 'ln-fw'], ['boot', '席 0 起動の流れ → コンポジタ', 'ln-boot'], ['shell', `席 ${SHELL} シェル`, 'ln-shell'],
  ['automation', `席 ${AUTO} 自動操作`, 'ln-automation'], ['editor', `席 ${ED} Editor`, 'ln-editor'], ['terminal', `席 ${TERM} Terminal`, 'ln-terminal'], ['sh', `席 ${SH} sh`, 'ln-sh']];
const runsOf = (key) => [...(laneOf(key) ? laneOf(key).runs : []), ...(key === 'boot' && laneOf('idle') ? laneOf('idle').runs : [])];
const SHOTS = [['screen-first.png', 'frame-01.png'], ['screen-starting.png', 'frame-02.png'], ['screen-terminal.png', 'frame-04.png'], ['screen-ready.png', 'frame-10.png']]
  .map(([name, frame]) => ({ name, at: (R.swaps.find((x) => x.frame === frame) || {}).at }));
FIGS.desktop = function desktop(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 720), 0.85, 1.15), W = k.w - 2 * pad;
  const until = [V.compAt, M.editor_window, R.end][s], from = [M.first_swap, V.compAt, M.editor_window][s];
  const t = REDUCED ? until : k.lerp(from, until, k.span(u, 0.05, 0.92));
  head(k, g, pad, pad + 14, `リセットからデスクトップまで ${nf(R.end)} 命令`, z, W);
  // the screens above the lanes, each at the frame it was presented
  const shots = small ? SHOTS.filter((x, i) => i === 0 || i === 3) : SHOTS, tw = small ? Math.min(92, (W - 12) / 2) : Math.min(150 * z, (W - 3 * 12) / 4), th = tw * 0.75;
  const ty = pad + 30;
  shots.forEach((x, i) => {
    const sx = small ? pad + i * (tw + 12) : pad + i * (tw + 12), seen = t >= x.at;
    screen(k, g, sx, ty, tw, seen ? x.name : null);
    k.text(sx, ty + th + 14, seen ? (small ? nf(x.at) : `${nf(x.at)} 命令目`) : 'まだ', 'small', { parent: g, size: 11, max: tw });
  });
  const labW = small ? 50 : 196 * Math.min(z, 1), top = ty + th + (small ? 30 : 44), lx = pad + labW, lw = W - labW;
  const rh = small ? Math.min(20, (k.h - top - pad - 26) / LANE_ROWS.length) : Math.min(34 * z, (k.h - top - pad - 70) / LANE_ROWS.length);
  const Xs = (i) => lx + (i / R.end) * lw;
  // the page tables' share of the boot, shaded behind the lanes
  k.rect(Xs(M.identity), top - 4, Xs(M.identity_end) - Xs(M.identity), LANE_ROWS.length * rh + 8, 'shade', 3, g);
  if (!small) k.text((Xs(M.identity) + Xs(M.identity_end)) / 2, top + LANE_ROWS.length * rh + 22, `ページ表 ${V.identityPct}`, 'small', { parent: g, anchor: 'middle', size: 11.5 });
  LANE_ROWS.forEach(([key, name, cls], j) => {
    const y = top + j * rh;
    k.rect(lx, y + 2, lw, rh - 4, 'lane-bg', 2, g);
    for (const [a, b] of runsOf(key)) {
      if (a >= t) continue;
      const x0 = Xs(a), x1 = Xs(Math.min(b, t));
      k.rect(x0, y + 2, Math.max(1, x1 - x0), rh - 4, cls, 0, g);
    }
    k.text(pad, y + rh * 0.7, small ? (key === 'firmware' ? 'ファーム' : name.split(' ').slice(0, 2).join(' ')) : name, 'small', { parent: g, size: 11, max: labW - 6 });
  });
  // where each app's window was ready, on its own lane
  [['terminal', M.terminal_window], ['editor', M.editor_window]].forEach(([key, at]) => {
    if (at > t) return;
    const j = LANE_ROWS.findIndex((x) => x[0] === key), y = top + j * rh + rh / 2;
    k.circle(Xs(at), y, small ? 4 : 6, 'ring', g);
    if (!small) k.text(Xs(at) - 9, y + 4, '窓', 'callout', { parent: g, anchor: 'end', size: 11.5 });
  });
  k.line(Xs(t), top - 8, Xs(t), top + LANE_ROWS.length * rh + 4, 'play', g);
  const marks = [[V.compAt, 'compositor.run'], [M.terminal_window, 'Terminal の窓'], [M.editor_window, 'Editor の窓']].filter(([a]) => a <= t);
  const my = top + LANE_ROWS.length * rh + (small ? 16 : 44);
  const last = marks[marks.length - 1];
  if (last && my < k.h - 4) { const label = `${last[1]}：${nf(last[0])} 命令目`, hw = k.width(label, 12.5) / 2 + 4; k.text(clamp(Xs(last[0]), pad + hw, pad + W - hw), my, label, 'callout', { parent: g, anchor: 'middle', size: 12.5 }); }
  if (s === 2 && !small && my + 26 < k.h) k.text(pad, my + 26, `CPU を持っていた割合：席 0 ${V.bootShare}、Editor ${V.edShare}、Terminal ${V.termShare}`, 'small', { parent: g, size: 12, max: W });
};

// 9. Why it was built this way: where the boot's instructions went, phase by phase.
const PHASES = [['ファームウェア', 0, M.kernel, 'ph-fw'], ['カーネルの入口とヒープ', M.kernel, M.paging, 'ph-other'], ['ページ表', M.paging, M.paging_end, 'ph-paging'],
  ['DOM・ファイル', M.paging_end, M.install, 'ph-os'], ['アプリの一覧', M.install, M.install_end, 'ph-os'], ['最初の絵・割り込み・スレッド', M.install_end, M.launch_editor, 'ph-other'],
  ['Editor と Terminal の読み込み', M.launch_editor, M.compositor, 'ph-apps'], ['アプリが窓を作るまで', M.compositor, R.end, 'ph-run']];
FIGS.budget = function budget(k, g, s, u) {
  const pad = 18, small = k.h < 470, z = clamp(Math.min(k.w / 640, k.h / 720), 0.85, 1.15), W = k.w - 2 * pad;
  const p = REDUCED ? 1 : k.span(u, 0.05, 0.9);
  head(k, g, pad, pad + 14, `起動の ${nf(R.end)} 命令の行き先`, z, W);
  const A = { x: pad, y: pad + 34, w: W, h: small ? 20 : 28 }, Xs = (i) => A.x + (i / R.end) * A.w;
  k.rect(A.x, A.y, A.w, A.h, 'bar-bg', 3, g);
  PHASES.forEach(([, a, b, cls]) => k.rect(Xs(a), A.y, Math.max(1.5, (Xs(b) - Xs(a)) * p), A.h, cls, 0, g));
  const top = A.y + A.h + (small ? 24 : 40), rh = small ? Math.min(24, (k.h - top - pad) / PHASES.length) : Math.min(46 * z, (k.h - top - pad - 70) / PHASES.length);
  const nameW = small ? W * 0.56 : 230 * Math.min(z, 1), bw = W - nameW - (small ? 0 : 150);
  PHASES.forEach(([name, a, b, cls], i) => {
    const y = top + i * rh, n = b - a;
    k.rect(pad, y - 10, 11, 11, cls, 2, g);
    k.text(pad + 16, y, name, 'small', { parent: g, size: small ? 11 : 12.5 * Math.min(z, 1), max: nameW - 20 });
    if (!small) k.rect(pad + nameW, y - 11, Math.max(2, (n / R.end) * bw * p), 13, cls, 2, g);
    k.text(pad + W, y, `${nf(n)}（${pct(n, R.end)}）`, 'cnt mono', { parent: g, size: small ? 11 : 12, anchor: 'end' });
  });
  const ny = top + PHASES.length * rh + (small ? 6 : 24);
  if (!small && ny + 20 < k.h) {
    k.text(pad, ny, `ページ表：1 項 ${nf(V.perEntry)} 命令 × ${nf(V.entries)} 項`, 'callout', { parent: g, size: 12.5 * Math.min(z, 1), max: W });
    k.text(pad, ny + 24, `ファームウェア：${V.pollPct} が STATUS を読んで待つ繰り返し`, 'small', { parent: g, size: 12, max: W });
  }
};

// ---- the chapter: the course follows the step being read with these figures ----
course({
  V, X, FIGS, map: 'MyFirmware',
  sources: [
    `数：起動の記録（${(R.date || '').slice(0, 10)}）。この章の record.py が起動のページの recorder（docs/atlas/pages/boot/record.py）で取り直した。エミュレータを --control-stdio で動かし、見る関数の出入り、割り込み、スレッドの切り替え、画面の入れ替えを、リセットからの命令の数とともに書き出したもの。起動のページの記録（${(R.boot_page_date || '').slice(0, 10)}）と比べて、${Object.values(R.same_as_boot_page || {}).every(Boolean) ? '命令の数もシリアルの行も画面も同じだった' : '違うところがあった'}。`,
    `ビルド：${Object.entries((R.build || {}).sources || {}).map(([kk, vv]) => `${kk} ${vv}`).join('、')}。カーネルの .mbin は ${(((R.build || {}).images || {})['kernel_linked.mbin'] || {}).built || '?'} に作られたもの。`,
    '1 命令ずつの数（最初の命令、ファームウェアの全命令、ページ表の 1 項、ディレクトリの中身、ブロックが RAM に入る瞬間）：同じ record.py が myemu を --step と --trace と --mem で直接動かして取った。どれも割り込みが開く前で止めるので、何度やっても同じ数になる。',
    '作り方：python3 docs/atlas/pages/learn-boot/record.py がコードと数をこの章の data/chapter.json に書き、画面の絵を data/ に置く。make atlas がページにする。',
  ],
});
