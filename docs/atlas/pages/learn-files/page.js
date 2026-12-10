// 第 10 章「ファイル」. The text and its code scroll on the left; the figure on the right stays and shows the step being
// read. Every figure is drawn from data/chapter.json: the build's disk read block by block, and one recorded run on a
// copy of it, `cat readme.txt` typed into the Terminal and then the Editor saving x as memo.txt.
// include: _course/course.js

// ---- the disk, the run, and the numbers the text quotes ----
const F = C.facts || {}, DK = C.disk || {}, CT = C.cat || {}, SV = C.save || {}, EX = C.exercises || {};
const RECS = DK.records || [];
const REC = Object.fromEntries(RECS.map((r) => [r.path, r]));
const README = REC['readme.txt'] || {}, CATR = REC['bin/cat'] || {}, EDR = REC['apps/editor'] || {}, TODO = REC['todo.txt'] || {};
const OPS = CT.ops || [], SOPS = SV.ops || [];
const FEAT = OPS.find((o) => o.why === 'fs.read' && o.during === 'PROC_SPAWN') || OPS[0] || { polls: [] };
const waitOf = (o) => o.polls[o.polls.length - 1] - o.cmd;
const gapOf = (o) => { const g = {}; for (let i = 2; i < o.polls.length; i++) { const d = o.polls[i] - o.polls[i - 1]; g[d] = (g[d] || 0) + 1; } return +Object.entries(g).sort((a, b) => b[1] - a[1])[0]?.[0]; };
const SYS = CT.syscalls || [];
const sysLen = (name, k = 0) => { const s = SYS.filter((x) => x[0] === name)[k]; return s ? s[2] - s[1] : null; };
const READS = CT.reads || [];
const len2 = (s) => (s ? s[1] - s[0] : null);
const SPAN = SV.spans || {};
const sp = (name, k = 0) => (SPAN[name] && SPAN[name][k] ? SPAN[name][k][1] - SPAN[name][k][0] : null);
const FD3 = (CT.fd || [])[3] || {}, EFD3 = (SV.fd || [])[3] || {};
const SSDI = CT.ssd_irqs || [];
const alone = SSDI.filter((x) => x.cause.length === 1);
const r1 = READS[1] || {}, r2 = READS[2] || {}, r3 = READS[3] || {};
const r1Words = r1.words && r1.words[0] ? (r1.got - r1.bytes) / 4 : 0;
const ioBytes = CT.g_io ? CT.g_io.match(/../g).map((h) => parseInt(h, 16)) : [];
const readmeText = (DK.readme || {}).text || '';
const kernelBits = DK.kernel ? [DK.kernel.first, DK.kernel.first + DK.kernel.blocks - 1] : [0, 0];
const catMoved = OPS.length * F.BLOCK_SIZE, catNeed = (CATR.size || 0) + (README.size || 0);
const sumIns = (a) => a.reduce((x, y) => x + y, 0);
const V = {
  blockCount: F.BLOCK_COUNT, blockBytes: F.BLOCK_SIZE, blockKiB: F.BLOCK_SIZE / 1024, diskGiB: (F.BLOCK_SIZE * F.BLOCK_COUNT) / 2 ** 30,
  usedLast: DK.bitmap ? DK.bitmap.ranges[0][1] : null, usedBlocks: DK.used_blocks, kernelFirst: kernelBits[0], kernelLast: kernelBits[1], kernelBlocks: DK.kernel && DK.kernel.blocks,
  kernelByte0: kernelBits[0] >> 3, kernelByte1: kernelBits[1] >> 3, hostMB: DK.host_bytes ? (DK.host_bytes / 2 ** 20).toFixed(1) : null,
  sbBytes: 12, version: F.VERSION, maxFiles: F.MAX_FILES, bitmapBytes: F.BLOCK_COUNT / 8,
  rIdx: README.i, rOff: README.i * F.ENTRY_SIZE, rFirst: README.first, rSize: README.size, nameChars: F.NAME_MAX - 1,
  catIdx: CATR.i, catParent: CATR.parent, records: RECS.length, dirs: DK.dirs, files: DK.files, payload: F.PAYLOAD,
  rZeros: DK.readme && DK.readme.zeros, edSize: EDR.size, edLast: EDR.size ? EDR.size - (EDR.chain.length - 1) * F.PAYLOAD : null,
  spawnAt: CT.spawn && CT.spawn[0], cFirst: CATR.first, cSize: CATR.size, spawnR1: OPS.filter((o) => o.during === 'PROC_SPAWN' && o.block === F.ENTRY_BLOCK).length,
  exeOpenLen: len2(CT.exe_open),
  fPolls: FEAT.polls.length, fWait: FEAT.cmd ? waitOf(FEAT) : null, pollGap: FEAT.polls.length > 2 ? gapOf(FEAT) : null, pollEvery: F.POLL_EVERY,
  catOps: OPS.length, waitMin: OPS.length ? Math.min(...OPS.map(waitOf)) : null, waitMax: OPS.length ? Math.max(...OPS.map(waitOf)) : null,
  causeSsd: F.IRQ_CAUSE_SSD, copyWords: READS[0] ? READS[0].got / 4 : null, copyLen: READS[0] && READS[0].words[0] ? len2(READS[0].words[0]) : null,
  loaderLen: len2(CT.loader), ssdIrqs: SSDI.length, ssdAlone: alone.length,
  ssdMix: alone.length === SSDI.length ? 'どれも SSD だけ' : `${alone.length} 回は SSD だけ、${SSDI.length - alone.length} 回はタイマーと一緒`, ssdCost: alone.length ? alone[0].end - alone[0].at : null,
  mainAt: CT.main, pathMax: F.PATH_MAX, nameMatches: (CT.name_match || []).filter((m) => CT.open && m[0] >= CT.open[0] && m[1] <= CT.open[1]).length,
  openR1: OPS.filter((o) => o.during === 'FS_OPEN').length, openLen: sysLen('FS_OPEN'), fdMax: F.FD_MAX, catPid: CT.pid,
  chunk: F.CHUNK, ioChunk: F.IO_CHUNK, r1Words, r1WordBytes: r1Words * 4, r1Bytes: r1.bytes, r1Len: len2(r1.span),
  copyOutLen: CT.copy_out && CT.copy_out[0] ? len2(CT.copy_out[0]) : null, r1Sys: sysLen('FS_READ'), r1Share: pct(len2(r1.span), sysLen('FS_READ')),
  printLen: sysLen('WRITE'), r2Off: r2.offset, r2Bytes: r2.got, r2Len: len2(r2.span), r3Len: len2(r3.span), endAt: CT.end, fdOffset: FD3.offset,
  left1: (r1.got || 0) - (r2.got || 0),
  removeScan: sp('fs.find_entry_in', 0), createScan: sp('fs.find_entry_in', 1), freeRow: SV.record && SV.record.i, newBlock: SV.record && SV.record.first,
  bmByte: SV.bitmap && SV.bitmap.byte, zeroWords: F.BLOCK_SIZE / 4, zeroLen: sp('fs.zero_buf'), zeroPerWord: sp('fs.zero_buf') / (F.BLOCK_SIZE / 4),
  zeroPct: pct(sp('fs.zero_buf'), sp('Editor.write_to')), edOffset: EFD3.offset, recAt: SV.record_at, changedCount: (SV.changed || []).length,
  saveOps: SOPS.length, saveReads: SOPS.filter((o) => o.op === 'R').length, saveWrites: SOPS.filter((o) => o.op === 'W').length, saveMiB: (SOPS.length * F.BLOCK_SIZE) / 2 ** 20,
  writeToLen: sp('Editor.write_to'), mkfsLines: F.lines && F.lines.mkfs, fsLines: F.lines && F.lines.fs,
  catR1: OPS.filter((o) => o.block === F.ENTRY_BLOCK).length, catR23: OPS.filter((o) => o.block === README.first).length,
  catNeed, catMoved, catRatio: catNeed ? Math.round(catMoved / catNeed) : null, todoSize: TODO.size,
  noteRow: EX.ex5 && EX.ex5.record ? EX.ex5.record[0] : null, noteAt: EX.ex5 && EX.ex5.record ? EX.ex5.record[0] * F.ENTRY_SIZE : null,
  noteBlock: EX.ex5 && EX.ex5.record ? EX.ex5.record[1] : null,
  fileBytes: DK.file_bytes, fileBlocks: DK.file_blocks, slackPct: DK.file_bytes ? pct(DK.file_blocks * F.BLOCK_SIZE - DK.file_bytes, DK.file_blocks * F.BLOCK_SIZE) : null,
};
const X = {
  magic: hex8(F.MAGIC), gbuf: hex8(CT.g_buf), regBlock: hex8(F.SSD_BLOCK_ADDR), regAddr: hex8(F.SSD_ADDR_ADDR), regCmd: hex8(F.SSD_CMD_ADDR), regStatus: hex8(F.SSD_STATUS_ADDR),
  bm0: DK.bitmap ? [0, 1, 2, 3].map((i) => (DK.bitmap.bytes[String(i)] || 0).toString(16).padStart(2, '0')).join(' ') : null,
  edChain: EDR.chain ? EDR.chain.join(' → ') : null, bmBefore: SV.bitmap ? SV.bitmap.before.toString(16).padStart(2, '0') : null,
  bmAfter: SV.bitmap ? SV.bitmap.after.toString(16).padStart(2, '0') : null, changed: (SV.changed || []).join('、'), xHex: SV.block_head ? `0x${SV.block_head.slice(8, 10)}` : null,
};

// ---- small parts the figures share ----
const NARROW = (k) => k.w < 520;
const PAD = (k) => (NARROW(k) ? 12 : 20);
const SHORT = (k) => k.h < 430;
const KINDS = { meta: 'fl-meta', dir: 'fl-dirb', file: 'fl-file', ker: 'fl-ker' };
const EVENT_BLOCKS = new Set(OPS.map((o) => o.block));
const OWNER = {};
OWNER[F.SB_BLOCK] = { kind: 'meta', name: 'スーパー', short: 'SB' };
OWNER[F.ENTRY_BLOCK] = { kind: 'meta', name: '記録の表', short: '表' };
OWNER[F.BITMAP_BLOCK] = { kind: 'meta', name: 'ビットマップ', short: 'BM' };
for (const r of RECS) r.chain.forEach((b, j) => { OWNER[b] = { kind: r.flags & F.FLAG_DIR ? 'dir' : 'file', name: r.name + (r.flags & F.FLAG_DIR ? '/' : ''), short: r.name, part: r.chain.length > 1 ? `${j + 1}/${r.chain.length}` : '', rec: r }; });
const ALIAS = { 'readme.txt': 'readme', 'todo.txt': 'todo', terminal: 'term', spawner: 'spawn', threads: 'thread', 'ビットマップ': 'BM', '記録の表': '表', 'スーパー': 'SB' };
function fitName(k, name, max, size) {
  if (k.width(name, size) <= max) return name;
  const a = ALIAS[name.replace(/\/$/, '')];
  return a && k.width(a, size) <= max ? a : name;
}
const bitOf = (b) => (DK.bitmap && (DK.bitmap.bytes[String(b >> 3)] || 0) >> (b & 7)) & 1;
const hexByte = (v) => v.toString(16).padStart(2, '0');
const recBytes = (raw) => raw.match(/../g).map((h) => parseInt(h, 16));
// the 32 bytes of a record, in two rows of 16: the name, then first / size / flags / parent
const FIELDS = [['名前', 0, 16], ['最初のブロック', 16, 4], ['大きさ', 20, 4], ['印', 24, 4], ['親', 28, 4]];
const fieldOf = (i) => FIELDS.findIndex(([, a, n]) => i >= a && i < a + n);
function recordCells(k, g, A, raw, opts = {}) {
  const bytes = recBytes(raw), cw = A.w / 16, ch = A.ch;
  const shown = opts.shown == null ? 32 : opts.shown;
  bytes.forEach((v, i) => {
    const x = A.x + (i % 16) * cw, y = A.y + Math.floor(i / 16) * (ch + A.gap);
    const f = fieldOf(i), on = i < shown;
    const hot = opts.hot && opts.hot(i);
    k.rect(x + 1, y, cw - 2, ch, `fl-byte${on ? ` f${f}` : ''}${hot ? ' hot' : ''}${opts.fresh && opts.fresh(i) ? ' new' : ''}`, 3, g);
    if (on) {
      const ascii = f === 0 && v >= 32 && v < 127 && opts.chars;
      k.text(x + cw / 2, y + ch / 2 + 4, ascii ? String.fromCharCode(v) : hexByte(v), ascii ? 'fl-ch' : 'fl-hex', { parent: g, anchor: 'middle', size: Math.min(13, cw * 0.48) });
    }
  });
  return { cw, ch };
}
function brace(k, g, x0, x1, y, label, sub, opts = {}) {
  const m = (x0 + x1) / 2;
  k.path(`M${x0 + 2},${y} v6 H${m - 5} l5,5 l5,-5 H${x1 - 2} v-6`, 'fl-brace', g, { opacity: opts.opacity });
  k.text(m, y + 24, label, 'fl-lbl', { parent: g, anchor: 'middle', size: opts.size || 11.5, max: Math.max(40, x1 - x0 + (opts.spill || 0)), opacity: opts.opacity });
  if (sub != null) k.text(m, y + 40, sub, 'fl-num', { parent: g, anchor: 'middle', size: opts.subSize || 13, max: Math.max(40, x1 - x0 + (opts.spill || 0)), opacity: opts.opacity });
}
// an instruction axis: a .. b mapped onto x0 .. x1
const axisOf = (a, b, x0, x1) => (i) => x0 + ((i - a) / (b - a)) * (x1 - x0);
function counter(k, g, x, y, label, n, cls = 'callout', size = 26) {
  k.text(x, y, label, 'fl-lbl', { parent: g, size: 11.5, anchor: 'end' });
  k.text(x, y + size + 4, String(n), `${cls} fl-num`, { parent: g, size, anchor: 'end' });
}

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // §1: the whole disk as a bar, its first 32 blocks as a grid (a bitmap byte is a row of 8), and the kernel's blocks
  disk(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15);
    k.text(P, P + 12, `disk.img：${nf(F.BLOCK_COUNT)} ブロック × ${nf(F.BLOCK_SIZE / 1024)} KiB`, 'h', { parent: g, size: 14 * z, max: W });
    const barY = P + (short ? 24 : 34), barH = short ? 14 : 22;
    const Xd = axisOf(0, F.BLOCK_COUNT, P, P + W);
    k.rect(P, barY, W, barH, 'fl-cell', 3, g);
    for (const [a, b] of DK.bitmap.ranges) k.rect(Xd(a), barY, Math.max(3, Xd(b + 1) - Xd(a)), barH, a >= F.KERNEL_BLOCK ? 'fl-ker' : 'fl-meta', 1, g);
    k.text(P, barY + barH + 13, `0〜${V.usedLast}`, 'fl-axis', { parent: g, size: 11 });
    k.text(P + W, barY + barH + 13, `カーネル ${F.KERNEL_BLOCK}〜${kernelBits[1]}`, 'fl-axis', { parent: g, size: 11, anchor: 'end' });
    if (!short) k.text(P + W / 2, barY + barH + 13, `残りの ${nf(F.BLOCK_COUNT - DK.bitmap.count)} ブロックは 0（ホストで場所を取らない）`, 'fl-axis', { parent: g, size: 11, anchor: 'middle', max: W - 200 });
    // the zoom: blocks 0..31, eight to a row; each row is one byte of the bitmap
    const gy = barY + barH + (short ? 22 : 46), cols = 8, gap = short ? 3 : 6;
    const gw = W - (s === 2 ? (short ? 30 : 56) : 0);
    const cw = (gw - (cols - 1) * gap) / cols;
    const extra = s === 0 ? 0 : short ? 64 : 150;
    const ch = clamp((k.h - gy - P - extra - 3 * gap) / 4, short ? 26 : 34, short ? 34 : 70);
    const zo = REDUCED ? 1 : s === 0 ? k.span(u, 0, 0.4) : 1;
    k.path(`M${P},${barY + barH} L${Math.max(P + 3, Xd(32))},${barY + barH} L${P + gw},${gy - 4} L${P},${gy - 4} Z`, 'fl-zoom', g, { opacity: zo });
    const upto = s === 0 && !REDUCED ? Math.floor(k.span(u, 0.15, 0.95) * 32) : 32;
    const cell = {};
    for (let b = 0; b < 32; b++) {
      const x = P + (b % cols) * (cw + gap), y = gy + Math.floor(b / cols) * (ch + gap), o = OWNER[b];
      cell[b] = { x, y };
      if (b >= upto) { k.rect(x, y, cw, ch, 'fl-cell', 4, g, { opacity: 0.35 }); continue; }
      k.rect(x, y, cw, ch, o ? KINDS[o.kind] : 'fl-cell', 4, g);
      k.text(x + 5, y + 13, String(b), o ? 'fl-ink fl-mono' : 'fl-dim fl-mono', { parent: g, size: 11 });
      if (o && ch >= 30) { const fs = short ? 11 : 12, nm = fitName(k, short ? o.short : o.name, cw - 6, fs); k.text(x + cw / 2, y + ch - (short ? 5 : 9), nm, 'fl-ink', { parent: g, anchor: 'middle', size: k.width(nm, fs) > cw - 6 ? 11 : fs, max: cw - 4 }); }
      if (s === 0 && EVENT_BLOCKS.has(b) && b < upto) k.rect(x - 2, y - 2, cw + 4, ch + 4, 'fl-ring', 6, g, { opacity: REDUCED ? 1 : k.span(u, 0.7, 1) });
      if (o && o.part && ch >= 48 && !short) k.text(x + cw - 5, y + 13, o.part, 'fl-ink fl-mono', { parent: g, anchor: 'end', size: 11 });
      if (s === 2) {
        const lit = bitOf(b), on = REDUCED || k.span(u, 0.05 + (b / 32) * 0.6, 0.1 + (b / 32) * 0.6) > 0.5;
        k.circle(x + cw - 8, y + ch / 2, short ? 4 : 5, lit && on ? 'f-blue' : 'fl-cell', g);
      }
    }
    const gridB = gy + 4 * ch + 3 * gap;
    if (s === 0) {
      const a = REDUCED ? 1 : k.span(u, 0.7, 1), ly = gridB + (short ? 18 : 30);
      k.text(P, ly, `枠：cat readme.txt で読むブロック（${[...EVENT_BLOCKS].join('・')}）`, 'callout', { parent: g, size: short ? 11.5 : 13, opacity: a, max: W });
      if (!short) [['fl-meta', 'FS の 3 ブロック'], ['fl-dirb', 'ディレクトリ'], ['fl-file', 'ファイル'], ['fl-cell', '空き']].forEach(([c, l], j) => {
        const x = P + j * Math.min(150, W / 4);
        k.rect(x, ly + 18, 14, 14, c, 3, g); k.text(x + 20, ly + 30, l, 'fl-lbl', { parent: g, size: 12 });
      });
    }
    if (s === 1) {
      // block 0: the superblock's first 12 bytes, and what fs.init checks
      const c0 = cell[0];
      k.rect(c0.x - 3, c0.y - 3, cw + 6, ch + 6, 'fl-ring', 6, g);
      const sb = recBytes(DK.superblock).slice(0, 12), by = gridB + (short ? 12 : 34);
      const bw = Math.min(short ? (W - 6) / 12 : 44 * z, (W - 6) / 12), bh = short ? 22 : 30;
      const shown = REDUCED ? 12 : Math.floor(k.span(u, 0.1, 0.7) * 12.99);
      if (!short) k.text(P, by - 10, 'ブロック 0 の先頭 12 バイト（残りは 0）', 'fl-lbl', { parent: g, size: 12 });
      sb.forEach((v, i) => {
        const x = P + i * bw + Math.floor(i / 4) * 3;
        k.rect(x, by, bw - 2, bh, `fl-byte${i < shown ? ` f${[1, 2, 4][Math.floor(i / 4)]}` : ''}`, 3, g);
        if (i < shown) k.text(x + bw / 2 - 1, by + bh / 2 + 4, hexByte(v), 'fl-hex', { parent: g, anchor: 'middle', size: short ? 11 : 13 });
      });
      const a = REDUCED ? 1 : k.span(u, 0.6, 0.95);
      [["'MFS1'", '印'], [String(F.VERSION), '版'], [nf(F.MAX_FILES), '上限']].forEach(([v, l], j) => {
        const x0 = P + j * (4 * bw + 3), x1 = x0 + 4 * bw - 2;
        if (short) k.text((x0 + x1) / 2, by + bh + 15, `${l} ${v}`, 'fl-num', { parent: g, anchor: 'middle', size: 12, opacity: a });
        else brace(k, g, x0, x1, by + bh + 4, l, v, { opacity: a });
      });
      if (!short) k.text(P, by + bh + 72, `fs.init は最初の語が 'MFS1' かだけを見る`, 'callout', { parent: g, size: 13, opacity: a, max: W });
    }
    if (s === 2) {
      // the bitmap: each row of the grid is one byte, its lowest bit the leftmost block
      for (let r = 0; r < 4; r++) {
        const v = DK.bitmap.bytes[String(r)] || 0, on = REDUCED || k.span(u, 0.1 + r * 0.15, 0.2 + r * 0.15) > 0.5;
        k.text(P + gw + (short ? 26 : 50), gy + r * (ch + gap) + ch / 2 + 5, hexByte(v), `fl-hex${on ? ' on' : ''}`, { parent: g, anchor: 'end', size: short ? 12 : 15, opacity: on ? 1 : 0.25 });
      }
      if (!short) k.text(P + gw + 50, gy - 8, 'バイト', 'fl-lbl', { parent: g, size: 11, anchor: 'end' });
      // the kernel's blocks: three bytes of bits, far along the bitmap
      const ky = gridB + (short ? 22 : 34), n = 24, kw = (W - 6) / n, kh = short ? 18 : 24, a = REDUCED ? 1 : k.span(u, 0.7, 1);
      k.text(P, ky - 5, `バイト ${V.kernelByte0}〜${V.kernelByte1}：ブロック ${F.KERNEL_BLOCK}〜${F.KERNEL_BLOCK + n - 1}`, 'fl-lbl', { parent: g, size: 11.5, opacity: a, max: W });
      for (let j = 0; j < n; j++) {
        const b = F.KERNEL_BLOCK + j, lit = bitOf(b);
        k.rect(P + j * kw + Math.floor(j / 8) * 3, ky, kw - 2, kh, lit ? 'fl-ker' : 'fl-cell', 2, g, { opacity: a });
      }
      if (!short) k.text(P, ky + kh + 20, `カーネルの ${DK.kernel.blocks} ブロック。ファイルの置き場として配られない`, 'fl-lbl', { parent: g, size: 12, opacity: a, max: W });
    }
  },

  // §2: one record byte by byte; the flat table with each row pointing at its parent; the chain of blocks
  record(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15);
    if (s === 0) {
      k.text(P, P + 12, `ブロック 1 の ${README.i} 番の行（${V.rOff}〜${V.rOff + 31} バイト）`, 'h', { parent: g, size: 14 * z, max: W });
      const ch = short ? 24 : 34, gap = short ? 30 : 70, A = { x: P, y: P + (short ? 26 : 46), w: W, ch, gap };
      const shown = REDUCED ? 32 : Math.floor(k.span(u, 0, 0.6) * 32.99), a = REDUCED ? 1 : k.span(u, 0.55, 0.9);
      const { cw } = recordCells(k, g, A, README.raw, { shown, chars: true });
      const y1 = A.y + ch + 2, y2 = A.y + 2 * ch + gap + 2;
      if (short) {
        k.text(P + W / 2, y1 + 16, `名前「${README.name}」と 0`, 'fl-num', { parent: g, anchor: 'middle', size: 12, opacity: a });
        [['最初', README.first], ['大きさ', README.size], ['印', README.flags], ['親', README.parent]].forEach(([l, v], j) => {
          k.text(P + (j + 0.5) * cw * 4, y2 + 16, `${l} ${nf(v)}`, 'fl-num', { parent: g, anchor: 'middle', size: 12, opacity: a, max: cw * 4 - 4 });
        });
      } else {
        brace(k, g, P, P + 16 * cw, y1, '名前（16 バイト）', `"${README.name}" と 0`, { opacity: a });
        FIELDS.slice(1).forEach(([l, off], j) => {
          const v = [README.first, README.size, README.flags, README.parent][j];
          brace(k, g, P + j * 4 * cw, P + (j + 1) * 4 * cw, y2, l, nf(v), { opacity: a });
        });
        const b = REDUCED ? 1 : k.span(u, 0.8, 1);
        k.text(P, y2 + 74, `00 00 00 ${hexByte(README.first)} = ${README.first}：上の桁のバイトが先（ビッグエンディアン）`, 'fl-lbl', { parent: g, size: 12, opacity: b, max: W });
        k.text(P, y2 + 96, '最初のブロックが 0 なら、その行は空き', 'fl-lbl', { parent: g, size: 12, opacity: b, max: W });
      }
      return;
    }
    if (s === 1) {
      // the table's rows, each pointing at its parent's row (parent - 1); the root's own have none
      k.text(P, P + 12, `ブロック 1 の ${RECS.length} 行：親の欄は「親の行 + 1」`, 'h', { parent: g, size: 14 * z, max: W });
      const top = P + (short ? 24 : 40), rh = clamp((k.h - top - P) / (RECS.length + 0.5), 13, 30), lx = P + (short ? 60 : 110);
      const a = REDUCED ? 1 : k.span(u, 0.1, 0.9);
      const rowY = (i) => top + i * rh;
      RECS.forEach((r, j) => {
        const y = rowY(j), dir = r.flags & F.FLAG_DIR;
        k.rect(lx, y + 1, W - (lx - P), rh - 2, `fl-row${j % 2 ? ' alt' : ''}`, 3, g);
        k.rect(lx, y + 1, 5, rh - 2, dir ? 'fl-dirb' : 'fl-file', 1, g);
        const fs = clamp(rh * 0.55, 11, 14);
        k.text(lx + 12, y + rh / 2 + fs * 0.36, String(r.i), 'fl-dim fl-mono', { parent: g, size: fs });
        k.text(lx + 12 + fs * 2, y + rh / 2 + fs * 0.36, r.name + (dir ? '/' : ''), dir ? 'fl-bold' : '', { parent: g, size: fs, max: W * 0.4 });
        k.text(P + W - 8, y + rh / 2 + fs * 0.36, `親 ${r.parent}`, r.parent ? 'fl-num' : 'fl-dim fl-mono', { parent: g, size: fs, anchor: 'end' });
      });
      // arcs from a row to its parent's row, drawn in the margin, the closer ones inside
      const kids = RECS.filter((r) => r.parent);
      kids.forEach((r, n) => {
        const j = RECS.indexOf(r), pj = RECS.findIndex((x) => x.i === r.parent - 1);
        const y0 = rowY(j) + rh / 2, y1 = rowY(pj) + rh / 2, depth = 12 + (pj === 0 ? 0 : 1) * (short ? 14 : 22) + (n % 2) * 3;
        const on = REDUCED || a > n / kids.length;
        k.path(`M${lx},${y0} C${lx - depth * 1.6},${y0} ${lx - depth * 1.6},${y1} ${lx},${y1}`, `fl-link${pj === 0 ? '' : ' teal'}`, g, { opacity: on ? 0.9 : 0.12 });
      });
      RECS.filter((r) => !r.parent).forEach((r) => {
        const j = RECS.indexOf(r);
        k.text(lx - 6, rowY(j) + rh / 2 + 4, '/', 'fl-dim fl-mono', { parent: g, size: 12, anchor: 'end' });
      });
      if (!short) k.text(P, top - 10, 'ルート', 'fl-lbl', { parent: g, size: 11 });
      return;
    }
    // s === 2: readme.txt's one block, then /apps/editor's chain of three
    k.text(P, P + 12, '中身：ブロックの先頭 4 バイトが次のブロック', 'h', { parent: g, size: 14 * z, max: W });
    const by = P + (short ? 42 : 50), bh = short ? 28 : 46;
    // block 23, to scale: 4 bytes of link, 166 of text, the rest zeros
    k.text(P, by - 6, `ブロック ${README.first}（readme.txt）`, 'fl-lbl', { parent: g, size: 12 });
    k.rect(P, by, W, bh, 'fl-empty', 4, g);
    const Xb = axisOf(0, F.BLOCK_SIZE, P, P + W), lw = Math.max(26, Xb(4) - P), tw = Math.max(6, Xb(4 + README.size) - Xb(4));
    k.rect(P, by, lw, bh, 'fl-meta', 4, g);
    k.text(P + lw / 2, by + bh / 2 + 4, '0', 'fl-ink fl-mono', { parent: g, anchor: 'middle', size: 12 });
    k.rect(P + lw, by, tw, bh, 'fl-file', 0, g);
    const t0 = REDUCED ? 1 : k.span(u, 0, 0.35);
    k.text(P + lw + tw + 8, by + bh / 2 - (short ? 0 : 6), `本文 ${nf(README.size)} バイト`, 'fl-num', { parent: g, size: 12, opacity: t0 });
    if (!short) k.text(P + lw + tw + 8, by + bh / 2 + 12, `残り ${nf(V.rZeros)} バイトは 0`, 'fl-lbl', { parent: g, size: 12, opacity: t0 });
    // the editor's chain
    const cy = by + bh + (short ? 30 : 70), chain = EDR.chain || [], n = chain.length;
    k.text(P, cy - 8, `/apps/editor（${nf(EDR.size)} バイト）の鎖`, 'fl-lbl', { parent: g, size: 12 });
    const stack = !short && k.h > 600 ? false : true;
    const cwB = stack ? W : (W - (n - 1) * 34) / n, chB = stack ? (short ? 30 : 40) : 120;
    const at = (j) => (stack ? { x: P, y: cy + j * (chB + (short ? 12 : 24)) } : { x: P + j * (cwB + 34), y: cy });
    const p = REDUCED ? 1 : k.span(u, 0.3, 0.95);
    chain.forEach((b, j) => {
      const { x, y } = at(j), link = DK.links['apps/editor'][j], used = j < n - 1 ? F.PAYLOAD : V.edLast;
      const reached = p * n >= j;
      k.rect(x, y, cwB, chB, `fl-card${reached ? ' on' : ''}`, 6, g, { opacity: reached ? 1 : 0.4 });
      const lw2 = stack ? 70 : cwB, lh2 = stack ? chB : 28;
      k.rect(x, y, lw2, lh2, 'fl-meta', 6, g, { opacity: reached ? 1 : 0.4 });
      k.text(x + lw2 / 2, y + lh2 / 2 + 4, lw2 >= 96 ? hex8(link) : `→ ${link}`, 'fl-ink fl-mono', { parent: g, anchor: 'middle', size: lw2 >= 96 ? 11 : 12, max: lw2 - 4 });
      const fx = stack ? x + lw2 + 6 : x + 6, fy = stack ? y + 6 : y + lh2 + 8, fw = stack ? cwB - lw2 - 12 : cwB - 12, fh = stack ? chB - 12 : chB - lh2 - 40;
      k.rect(fx, fy, fw, fh, 'fl-empty', 3, g);
      k.rect(fx, fy, fw * (used / F.PAYLOAD), fh, 'fl-fill', 3, g, { opacity: reached ? 1 : 0.4 });
      k.text(stack ? fx + 8 : x + cwB / 2, stack ? fy + fh / 2 + 4 : y + chB - 12, `${stack ? `ブロック ${b}：` : ''}${nf(used)} B`, stack ? 'fl-ink fl-num' : 'fl-num', { parent: g, anchor: stack ? null : 'middle', size: 12, max: fw - 10 });
      if (!stack) k.text(x + cwB / 2, y - 6 + chB + 30, `ブロック ${b}`, 'fl-lbl', { parent: g, anchor: 'middle', size: 12 });
      if (j < n - 1) {
        const nx = at(j + 1);
        if (stack) k.arrow(x + 30, y + chB, nx.x + 30, nx.y, `fl-link${p * n >= j + 1 ? '' : ' dim'}`, g);
        else k.arrow(x + cwB, y + lh2 / 2, nx.x, nx.y + lh2 / 2, `fl-link${p * n >= j + 1 ? '' : ' dim'}`, g);
      }
    });
    if (!REDUCED && p < 1) {
      const f = p * (n - 1), j = Math.min(n - 2, Math.floor(f)), t = f - j, A0 = at(j), A1 = at(j + 1);
      const x = stack ? A0.x + 30 : k.lerp(A0.x + cwB, A1.x, t), y = stack ? k.lerp(A0.y + chB, A1.y, t) : A0.y + 14;
      if (n > 1) k.circle(x, y, 6, 'fl-pkt', g);
    }
  },

  // §3: the table in g_buf, scanned row by row for (parent, name); how many times block 1 was read
  lookup(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15);
    const steps = [['sh → PROC_SPAWN("cat")', 'bin/cat を開いてみる'], ['find_entry_in(親 0, "bin")', '0 番'], ['find_entry_in(親 1, "cat")', `${CATR.i} 番`], ['is_dir と load_entry', '記述子に写す']];
    k.text(P, P + 12, steps[s][0], 'h fl-mono', { parent: g, size: 14 * z, max: W - 90 });
    const reads = [0, 1, 2, V.spawnR1][s] - (s === 3 && !REDUCED ? Math.round((1 - k.span(u, 0, 0.6)) * 2) : 0);
    counter(k, g, P + W, P + 8, 'ブロック 1 を読んだ', reads, 'callout', short ? 20 : 28);
    // the path, its parts (on a short panel the last step shows the descriptor there instead)
    const py = P + (short ? 30 : 46), comps = ['bin', '/', 'cat'];
    let x = P;
    if (short && s === 3) {
      const a = REDUCED ? 1 : k.span(u, 0.5, 0.95);
      k.rect(P, py - 2, W - 48, 26, 'fl-card teal', 6, g, { opacity: a });
      k.text(P + 8, py + 15, `記述子：行 ${CATR.i}・off 0・最初 ${CATR.first}・${nf(CATR.size)} B`, 'fl-num', { parent: g, size: 11, opacity: a, max: W - 62 });
    } else comps.forEach((c, j) => {
      const w = k.width(c, 15, true) + (c === '/' ? 10 : 20), on = (s === 1 && j === 0) || (s >= 2 && j === 2);
      k.rect(x, py, w, short ? 22 : 28, `fl-card${on ? ' on' : ''}`, 5, g);
      k.text(x + w / 2, py + (short ? 15 : 19), c, 'fl-mono fl-bold', { parent: g, anchor: 'middle', size: short ? 12 : 15 });
      x += w + 6;
    });
    if (s === 0) {
      const tries = [['bin/cat', true], ['apps/cat', false], ['cat', false]];
      tries.forEach(([t, hit], j) => k.text(x + 14 + j * (short ? 76 : 110), py + (short ? 15 : 19), `${j + 1}. ${t}`, `fl-mono${hit ? ' fl-bold' : ' fl-dim'}`, { parent: g, size: short ? 11 : 13, opacity: REDUCED ? 1 : k.span(u, 0.2 + j * 0.2, 0.4 + j * 0.2) }));
    }
    // the rows of block 1 as g_buf holds them (16: the 15 in use and the first free one)
    const foot = s === 1 || s === 2 ? (short ? 0 : 60) : s === 3 ? (short ? 0 : 110) : 0;
    const top = py + (short ? 32 : 50), n = RECS.length + 1, rh = clamp((k.h - top - P - foot) / n, 12, 30), fs = clamp(rh * 0.55, 11, 14);
    const target = s === 1 ? 0 : s >= 2 ? CATR.i : -1, parent = s === 1 ? 0 : 1;
    const scanTo = s === 1 || s === 2 ? (REDUCED ? target : Math.min(target, Math.floor(k.span(u, 0.1, 0.8) * (target + 1)))) : -1;
    for (let j = 0; j < n; j++) {
      const r = RECS[j], y = top + j * rh;
      let cls = `fl-row${j % 2 ? ' alt' : ''}`;
      if (s >= 1 && s <= 2 && j < scanTo) cls += ' skip';
      if (s >= 1 && j === target && (s === 3 || scanTo >= target)) cls += ' hit';
      else if (j === scanTo) cls += ' look';
      k.rect(P + 18, y + 1, W - 18, rh - 2, cls, 3, g, { opacity: s === 0 ? 0.55 : 1 });
      k.text(P + 26, y + rh / 2 + fs * 0.36, String(r ? r.i : j), 'fl-dim fl-mono', { parent: g, size: fs });
      k.text(P + 26 + fs * 2.2, y + rh / 2 + fs * 0.36, r ? r.name + (r.flags & F.FLAG_DIR ? '/' : '') : '（空き）', r ? '' : 'fl-dim', { parent: g, size: fs, max: W * 0.45 });
      if (r) k.text(P + W - 10, y + rh / 2 + fs * 0.36, `親 ${r.parent}`, 'fl-num', { parent: g, size: fs, anchor: 'end' });
      if (s >= 1 && s <= 2 && j < scanTo && r) k.text(P + W * 0.62, y + rh / 2 + fs * 0.36, r.parent === parent ? '名前が違う' : `親 ${r.parent} ≠ ${parent}`, 'fl-no', { parent: g, size: Math.min(fs, 12), anchor: 'end' });
    }
    if (scanTo >= 0) k.path(`M${P + 2},${top + scanTo * rh + rh / 2 - 7} l12,7 l-12,7 Z`, 'fl-cursor', g);
    if ((s === 1 || s === 2) && !short) {
      const f = CT.find[s - 1], hit = scanTo >= target, ty = top + n * rh + 26;
      k.text(P, ty, `Enter から ${nf(f[0])} 命令目：ブロック 1 を g_buf に読んで探す（${nf(f[1] - f[0])} 命令）`, 'fl-lbl', { parent: g, size: 12, max: W });
      if (hit) k.text(P, ty + 22, s === 1 ? `0 番の行：印 ${(RECS[0] || {}).flags}（ディレクトリ）→ 次の親は 0 + 1 = 1` : `${CATR.i} 番の行：親 ${CATR.parent}、名前 cat → 見つかった`, 'callout', { parent: g, size: 13, max: W });
    }
    if (s === 3 && !short) {
      const cy = top + n * rh + (short ? 8 : 24), a = REDUCED ? 1 : k.span(u, 0.5, 0.95);
      const txt = `記述子：行 ${CATR.i}、offset 0、最初 ${CATR.first}、大きさ ${nf(CATR.size)}`;
      k.rect(P, cy, W, short ? 26 : 44, 'fl-card teal', 6, g, { opacity: a });
      k.text(P + 12, cy + (short ? 17 : 28), txt, 'fl-num', { parent: g, size: short ? 11.5 : 14, opacity: a, max: W - 20 });
    }
  },

  // §4: the SSD's registers, the CPU reading STATUS on an instruction axis, the device's copy at its look-round
  ssd(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15), o = FEAT;
    if (s === 3) return ssdCopy(k, g, u, P, W, short, z);
    if (s === 4) return ssdIrq(k, g, u, P, W, short, z);
    k.text(P, P + 12, `ブロック ${o.block} を読む（${o.during} の中）`, 'h', { parent: g, size: 14 * z, max: W });
    // the time inside this one read, from the first register write to the read that saw DONE
    const a0 = o.a, b0 = o.polls[o.polls.length - 1] + 30;
    const tAt = s === 0 ? (REDUCED ? o.cmd : k.lerp(a0, o.cmd + 10, k.span(u, 0, 0.9))) : s === 1 ? (REDUCED ? o.polls[o.polls.length - 2] : k.lerp(o.cmd, o.polls[o.polls.length - 2] + 1, k.span(u, 0, 0.95))) : b0;
    const done = s === 2 && (REDUCED || u > 0.55);
    // the registers
    const ry = P + (short ? 24 : 40), cols = short || W < 560 ? 2 : 4, gap = 8, rw = (W - (cols - 1) * gap) / cols, rh = short ? 34 : 64;
    const writes = o.cmd ? [o.cmd - 58, o.cmd - 29, o.cmd] : [];
    const regs = [['BLOCK', X.regBlock, String(o.block), tAt >= writes[0]], ['ADDR', X.regAddr, X.gbuf, tAt >= writes[1]], ['CMD', X.regCmd, '1（読め）', tAt >= writes[2]],
      ['STATUS', X.regStatus, done ? '2 DONE' : tAt >= o.cmd ? '1 BUSY' : '0', true]];
    regs.forEach(([name, addr, val, set], j) => {
      const x = P + (j % cols) * (rw + gap), y = ry + Math.floor(j / cols) * (rh + gap);
      const cls = name === 'STATUS' ? (done ? ' done' : tAt >= o.cmd ? ' busy' : '') : set && s === 0 ? ' hot' : '';
      k.rect(x, y, rw, rh, `fl-reg${cls}`, 6, g);
      k.text(x + 10, y + (short ? 14 : 20), name, 'fl-bold', { parent: g, size: short ? 11 : 13 });
      k.text(x + rw - 8, y + (short ? 14 : 20), addr, 'fl-addr', { parent: g, size: 11, anchor: 'end', max: rw - 70 });
      k.text(x + 10, y + (short ? 29 : 48), set ? val : '—', 'fl-num', { parent: g, size: short ? 12 : 16, max: rw - 20 });
    });
    const rows = Math.ceil(4 / cols), axY = ry + rows * (rh + gap) + (short ? 22 : 54);
    // the axis
    const Xa = axisOf(a0, b0, P + 8, P + W - 8), axH = short ? 30 : 46;
    k.line(P, axY + axH, P + W, axY + axH, 'fl-base', g);
    k.text(P, axY - 6, '命令の流れ（このブロック 1 つ分）', 'fl-lbl', { parent: g, size: 11.5, max: W * 0.6 });
    writes.forEach((t, j) => { if (tAt >= t) k.line(Xa(t), axY + 6, Xa(t), axY + axH, 'fl-tick cmd', g); });
    if (tAt >= o.cmd) k.text(Xa(o.cmd), axY + axH + 14, 'CMD', 'callout', { parent: g, size: 11, anchor: 'middle' });
    let seen = 0;
    o.polls.forEach((t, j) => {
      if (t > tAt) return;
      seen++;
      const last = j === o.polls.length - 1;
      k.line(Xa(t), axY + (last ? 0 : 14), Xa(t), axY + axH, `fl-tick${last ? ' done' : ' busy'}`, g);
    });
    if (s >= 1) k.text(P + W, axY - 6, `STATUS を読んだ ${seen} 回`, 'fl-num', { parent: g, size: short ? 11.5 : 13, anchor: 'end' });
    if (s === 0 && !short) k.text(P + W, axY - 6, '3 語を書く', 'fl-num', { parent: g, size: 13, anchor: 'end', opacity: REDUCED ? 1 : k.span(u, 0.6, 1) });
    if (s === 2) {
      // the look-round falls between the last BUSY and the DONE
      const p0 = o.polls[o.polls.length - 2], p1 = o.polls[o.polls.length - 1], a = REDUCED ? 1 : k.span(u, 0, 0.3);
      k.rect(Xa(p0) + 1, axY - 2, Math.max(2, Xa(p1) - Xa(p0) - 2), axH + 2, 'fl-busy', 2, g, { opacity: 0.45 * a });
      k.line((Xa(p0) + Xa(p1)) / 2, axY + 2, (Xa(p0) + Xa(p1)) / 2, axY + axH, 'fl-svc', g, { opacity: a });
      k.text((Xa(p0) + Xa(p1)) / 2, axY + axH + 14, '見回り', 'fl-svc-t', { parent: g, size: 11.5, anchor: 'middle', opacity: a });
      if (!short) k.text(P, axY + axH + 32, `CMD から DONE を見るまで ${nf(waitOf(o))} 命令（見回りは ${nf(F.POLL_EVERY)} 命令ごと）`, 'fl-lbl', { parent: g, size: 12, max: W });
    } else if (s === 1 && !short) {
      k.text(P, axY + axH + 32, `1 回り ${V.pollGap} 命令：STATUS を読む → wfi（割り込みが止まっていて何もしない）`, 'fl-lbl', { parent: g, size: 12, max: W });
    }
    // the copy: disk.img's block into RAM at g_buf
    const cy = axY + axH + (short ? 26 : 64);
    if (k.h - cy < (short ? 40 : 90)) return;
    const bw = (W - 60) / 2, bh = short ? Math.min(40, k.h - cy - P) : Math.min(84, k.h - cy - P - 20);
    const moved = s === 2 ? (REDUCED ? 1 : k.span(u, 0.25, 0.75)) : 0;
    k.rect(P, cy, bw, bh, 'fl-card', 6, g);
    k.text(P + 10, cy + (short ? 15 : 22), 'ホストの disk.img', 'fl-bold', { parent: g, size: short ? 11 : 13, max: bw - 20 });
    k.rect(P + 10, cy + bh - (short ? 18 : 34), bw - 20, short ? 12 : 22, 'fl-file', 3, g);
    if (!short) k.text(P + bw / 2, cy + bh - 18, `ブロック ${o.block}：${nf(F.BLOCK_SIZE)} B`, 'fl-ink', { parent: g, size: 12, anchor: 'middle' });
    const rx = P + bw + 60;
    k.rect(rx, cy, bw, bh, `fl-card${moved >= 1 ? ' teal' : ''}`, 6, g);
    k.text(rx + 10, cy + (short ? 15 : 22), short ? 'RAM の g_buf' : `RAM ${X.gbuf}（g_buf）`, 'fl-bold', { parent: g, size: short ? 11 : 13, max: bw - 16 });
    k.rect(rx + 10, cy + bh - (short ? 18 : 34), (bw - 20) * moved, short ? 12 : 22, 'fl-hitb', 3, g);
    k.arrow(P + bw + 6, cy + bh / 2, rx - 6, cy + bh / 2, `fl-copy${moved > 0 ? '' : ''}`, g);
    if (s === 2 && moved > 0 && moved < 1) k.rect(k.lerp(P + bw, rx - 20, moved), cy + bh / 2 - 8, 16, 16, 'fl-pkt', 3, g);
    // the emulator's run loop: a thousand instructions, then a look at the devices
    const ly = cy + bh + 40, room = k.h - ly - P;
    if (short || room < 150) return;
    const R0 = Math.min(62, (room - 30) / 2), cxr = P + R0 + 10, cyr = ly + R0 + 6;
    const turn = s === 0 ? 0 : s === 1 ? (REDUCED ? 0.8 : k.span(u, 0, 1) * 0.8) : 0.8 + 0.2 * (REDUCED ? 1 : k.span(u, 0, 0.3));
    k.circle(cxr, cyr, R0, 'fl-band', g);
    k.circle(cxr, cyr, R0, 'fl-ring thin', g);
    for (let j = 0; j < 40; j++) { const t = (j / 40) * 2 * Math.PI; k.line(cxr + Math.sin(t) * (R0 - 6), cyr - Math.cos(t) * (R0 - 6), cxr + Math.sin(t) * R0, cyr - Math.cos(t) * R0, 'fl-tick', g); }
    const ang = turn * 2 * Math.PI;
    k.line(cxr, cyr, cxr + Math.sin(ang) * (R0 - 10), cyr - Math.cos(ang) * (R0 - 10), 'fl-caret', g);
    k.circle(cxr, cyr - R0, 7, s === 2 && turn >= 1 ? 'f-teal' : 'fl-cell', g);
    k.text(cxr, cyr + R0 * 0.5, `${nf(F.POLL_EVERY)} 歩`, 'fl-num', { parent: g, anchor: 'middle', size: 13 });
    const tx = cxr + R0 + 24;
    k.text(tx, ly + 18, 'エミュレータの実行ループ', 'fl-bold', { parent: g, size: 13, max: P + W - tx });
    k.text(tx, ly + 40, `1 歩で命令を 1 つ。${nf(F.POLL_EVERY)} 歩ごとに一番上で装置を見回る`, 'fl-lbl', { parent: g, size: 12, max: P + W - tx });
    k.text(tx, ly + 62, '割り込みが止まっていると WFI でも休まない', 'fl-lbl', { parent: g, size: 12, max: P + W - tx });
    if (s === 2) {
      // the cause word, with the SSD's bit set by the copy
      const bits = 10, bw2 = Math.min(30, (P + W - tx) / bits), by2 = ly + 82, on = moved >= 1;
      k.text(tx, by2 - 4, `理由の語 ${hex8(F.IRQ_CAUSE_ADDR)}`, 'fl-lbl', { parent: g, size: 11.5, max: P + W - tx });
      for (let j = bits - 1; j >= 0; j--) {
        const x = tx + (bits - 1 - j) * bw2, one = on && 1 << j === F.IRQ_CAUSE_SSD;
        k.rect(x, by2 + 2, bw2 - 2, 22, `fl-bit${one ? ' one' : ''}`, 2, g);
        k.text(x + (bw2 - 2) / 2, by2 + 17, one ? '1' : '0', `fl-bitt${one ? ' one' : ''}`, { parent: g, anchor: 'middle', size: 11 });
      }
      k.text(tx, by2 + 44, on ? `SSD のビット（${F.IRQ_CAUSE_SSD}）が立つ` : '', 'callout', { parent: g, size: 12.5, max: P + W - tx });
    }
  },

  // §5: the descriptor table, 8 rows for the whole system; row 3 filled for cat
  fd(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15);
    const heads = [['FS_OPEN：パスをカーネルに写す', ''], ['ルートの中から readme.txt を引く', ''], [`記述子の表（システムに 1 つ、${F.FD_MAX} 行）`, '']];
    k.text(P, P + 12, heads[s][0], 'h', { parent: g, size: 14 * z, max: W });
    if (s === 0) {
      // cat's memory → g_path (64 bytes)
      const y = P + (short ? 44 : 60), path = 'readme.txt', cells = F.PATH_MAX, per = short ? 16 : 32, cw = W / per, ch = short ? 20 : 30;
      k.text(P, y - 8, `g_path（${F.PATH_MAX} バイト）`, 'fl-lbl', { parent: g, size: 12 });
      const shown = REDUCED ? path.length : Math.floor(k.span(u, 0.2, 0.8) * (path.length + 0.99));
      for (let i = 0; i < (short ? per * 2 : cells); i++) {
        const x = P + (i % per) * cw, yy = y + Math.floor(i / per) * (ch + 4), on = i < shown;
        k.rect(x + 1, yy, cw - 2, ch, `fl-byte${on ? ' f0' : ''}`, 2, g);
        if (on) k.text(x + cw / 2, yy + ch / 2 + 4, path[i], 'fl-ch', { parent: g, anchor: 'middle', size: Math.min(13, cw * 0.6) });
      }
      const ly = y + (short ? 2 : Math.ceil(cells / per)) * (ch + 4) + (short ? 18 : 40);
      const chain = [['cat', 'fs.open("readme.txt")'], ['カーネル', 'copy_in_path → g_path'], ['fs.open', '3 節と同じ道'], ['cat へ', '答え：記述子 3']];
      chain.forEach(([a, b], j) => {
        const yy = ly + j * (short ? 26 : 46), on = REDUCED || k.span(u, j * 0.22, j * 0.22 + 0.2) > 0.5;
        k.rect(P, yy, W, short ? 22 : 38, `fl-card${on ? ' on' : ''}`, 5, g, { opacity: on ? 1 : 0.4 });
        k.text(P + 10, yy + (short ? 15 : 24), a, 'fl-bold', { parent: g, size: short ? 11 : 13, opacity: on ? 1 : 0.4 });
        k.text(P + (short ? 70 : 110), yy + (short ? 15 : 24), b, 'fl-mono', { parent: g, size: short ? 11 : 13, max: W - (short ? 80 : 120), opacity: on ? 1 : 0.4 });
      });
      return;
    }
    if (s === 1) {
      const top = P + (short ? 26 : 44), rows = RECS.slice(0, README.i + 1), rh = clamp((k.h - top - P - (short ? 20 : 50)) / rows.length, 12, 30), fs = clamp(rh * 0.55, 11, 14);
      const scan = REDUCED ? rows.length : Math.floor(k.span(u, 0.05, 0.85) * rows.length + 0.99);
      let compared = 0;
      rows.forEach((r, j) => {
        const y = top + j * rh, look = j < scan, root = r.parent === 0, hit = r === README && look;
        if (look && root) compared++;
        k.rect(P + 18, y + 1, W - 18, rh - 2, `fl-row${hit ? ' hit' : look && !root ? ' skip' : look ? ' look' : ''}`, 3, g, { opacity: look ? 1 : 0.4 });
        k.text(P + 26, y + rh / 2 + fs * 0.36, String(r.i), 'fl-dim fl-mono', { parent: g, size: fs });
        k.text(P + 26 + fs * 2.2, y + rh / 2 + fs * 0.36, r.name + (r.flags & F.FLAG_DIR ? '/' : ''), '', { parent: g, size: fs, max: W * 0.4 });
        k.text(P + W - 10, y + rh / 2 + fs * 0.36, `親 ${r.parent}`, 'fl-num', { parent: g, size: fs, anchor: 'end' });
        if (look && root) k.text(P + W * 0.66, y + rh / 2 + fs * 0.36, hit ? '名前が合う' : '名前が違う', hit ? 'fl-ok' : 'fl-no', { parent: g, size: Math.min(fs, 12), anchor: 'end' });
      });
      if (scan > 0) k.path(`M${P + 2},${top + (scan - 1) * rh + rh / 2 - 7} l12,7 l-12,7 Z`, 'fl-cursor', g);
      k.text(P, top + rows.length * rh + (short ? 14 : 28), `名前を比べた ${compared} 回・ブロック 1 を ${V.openR1} 回読む`, 'callout', { parent: g, size: short ? 11.5 : 13, max: W });
      return;
    }
    // s === 2: the table
    const cols = short || W < 520 ? [['fd', 30], ['種類', 64], ['行', 34], ['offset', 54], ['最初', 44], ['大きさ', 56]] : [['fd', 40], ['種類', 96], ['行', 52], ['offset', 74], ['最初のブロック', 120], ['大きさ', 80], ['持ち主', 80]];
    const tw = cols.reduce((a, c) => a + c[1], 0), sc = W / tw, top = P + (short ? 30 : 50), rh = clamp((k.h - top - P - (short ? 24 : 80)) / (F.FD_MAX + 1), 16, 40), fs = clamp(rh * 0.42, 11, 14);
    let x = P;
    cols.forEach(([h, w]) => { k.text(x + 6, top + rh * 0.62, h, 'fl-lbl', { parent: g, size: fs, max: w * sc - 8 }); x += w * sc; });
    const a = REDUCED ? 1 : k.span(u, 0.1, 0.7);
    for (let i = 0; i < F.FD_MAX; i++) {
      const y = top + (i + 1) * rh, row = i === 3;
      k.rect(P, y + 1, W, rh - 2, `fl-row${row ? ' hit' : i % 2 ? ' alt' : ''}`, 3, g, { opacity: row ? Math.max(0.3, a) : 1 });
      const vals = i < 3 ? [String(i), ['stdin', 'stdout', 'stderr'][i], '', '', '', '', ''] : row ? ['3', 'File', String(README.i), '0', String(README.first), nf(README.size), `pid ${CT.pid}`] : [String(i), 'Unused', '', '', '', '', ''];
      let xx = P;
      cols.forEach(([, w], j) => {
        const v = vals[j];
        if (v) k.text(xx + 6, y + rh * 0.62, v, j === 1 ? (i < 3 ? 'fl-dim' : row ? 'fl-bold' : 'fl-dim') : 'fl-num', { parent: g, size: fs, max: w * sc - 8, opacity: row && j > 0 ? a : 1 });
        xx += w * sc;
      });
    }
    const by = top + (F.FD_MAX + 1) * rh + (short ? 14 : 28);
    if (!short) {
      k.text(P, by, '0〜2 はシリアルの入出力。ファイルは 3 から', 'fl-lbl', { parent: g, size: 12, max: W });
      k.text(P, by + 22, `持ち主は cat（pid ${CT.pid}）。ほかのプロセスが 3 を使うと BadFd`, 'callout', { parent: g, size: 13, max: W, opacity: REDUCED ? 1 : k.span(u, 0.6, 1) });
    } else k.text(P, by, `持ち主 pid ${CT.pid}・ほかのプロセスは使えない`, 'callout', { parent: g, size: 11.5, max: W, opacity: REDUCED ? 1 : k.span(u, 0.6, 1) });
  },

  // §6: the file's 166 bytes with the offset moving through them, and the copies a piece goes through
  read(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15);
    const heads = [`cat：fs.read(fd) → ${F.CHUNK} バイトを頼む`, '1 回目：offset 0 → 127', '1 回目の行き先', `2 回目：offset ${r2.offset} → ${README.size}`, '3 回目と、閉じたあと'];
    k.text(P, P + 12, heads[s].replace('127', String(r1.got)), 'h', { parent: g, size: 14 * z, max: W });
    // the bytes of readme.txt
    const per = short ? 28 : NARROW(k) ? 24 : 32, rowsN = Math.ceil(README.size / per), top = P + (short ? 26 : 44);
    const cw = W / per, ch = clamp(short ? 15 : 24, 14, 26);
    const n1 = r1.got, n2 = r2.got;
    const off = s === 0 ? 0 : s === 1 ? (REDUCED ? n1 : Math.floor(k.span(u, 0.1, 0.9) * n1)) : s === 2 ? n1 : s === 3 ? (REDUCED ? n1 + n2 : n1 + Math.floor(k.span(u, 0.05, 0.95) * n2)) : n1 + n2;
    for (let i = 0; i < README.size; i++) {
      const x = P + (i % per) * cw, y = top + Math.floor(i / per) * (ch + 3), c = readmeText.charCodeAt(i);
      const cls = i < off ? (i < n1 ? ' r1' : ' r2') : '';
      k.rect(x + 0.5, y, cw - 1, ch, `fl-chbox${cls}`, 2, g);
      k.text(x + cw / 2, y + ch * 0.72, c === 10 ? '↵' : readmeText[i], 'fl-ch', { parent: g, anchor: 'middle', size: Math.max(11, Math.min(13, cw * 0.62)), opacity: i < off ? 1 : 0.5 });
    }
    // the offset caret
    const ci = Math.min(off, README.size), cx = P + (ci % per) * cw, cyy = top + Math.floor(ci / per) * (ch + 3);
    if (ci < README.size) { k.line(cx, cyy - 3, cx, cyy + ch + 3, 'fl-caret', g); }
    else { const lx = P + ((README.size - 1) % per + 1) * cw, ly = top + Math.floor((README.size - 1) / per) * (ch + 3); k.line(lx, ly - 3, lx, ly + ch + 3, 'fl-caret', g); }
    k.text(P + W, top - 8, `offset ${off}`, 'fl-caret-t', { parent: g, size: 13, anchor: 'end' });
    const gy = top + rowsN * (ch + 3) + (short ? (s === 2 ? 24 : 14) : 34);
    // what the steps add under the bytes
    if (s === 0 || s === 1 || s === 3) {
      const chain = [[`ブロック ${README.first}`, `${nf(F.BLOCK_SIZE)} B`], ['g_buf', '作業場'], ['g_io', `${F.IO_CHUNK} B`], ['cat', 'Text<128>']];
      const bw = (W - 3 * 26) / 4, bh = short ? 34 : 54, lit = s === 0 ? [false, false, true, true] : [true, true, true, s === 1];
      chain.forEach(([a, b], j) => {
        const x = P + j * (bw + 26), on = lit[j] && (REDUCED || s === 0 || k.span(u, j * 0.2, j * 0.2 + 0.2) > 0.5);
        k.rect(x, gy, bw, bh, `fl-card${on ? ' on' : ''}`, 6, g, { opacity: on ? 1 : 0.45 });
        k.text(x + bw / 2, gy + bh * 0.42, a, 'fl-bold', { parent: g, size: short ? 11 : 13, anchor: 'middle', max: bw - 8 });
        k.text(x + bw / 2, gy + bh * 0.8, b, 'fl-dim fl-mono', { parent: g, size: 11, anchor: 'middle', max: bw - 8 });
        if (j < 3) k.arrow(x + bw + 3, gy + bh / 2, x + bw + 23, gy + bh / 2, `fl-link${on ? '' : ' dim'}`, g);
      });
      const ty = gy + bh + (short ? 16 : 30);
      const say = s === 0 ? [`read_user：${F.IO_CHUNK} バイトずつ fs.read を呼ぶ`, `今回は ${F.CHUNK} バイト（${F.IO_CHUNK} より少ない）`]
        : s === 1 ? [`ブロックを丸ごと読み、${V.r1Words} 語 + ${r1.bytes} バイトを写す`, `fs.read ${nf(V.r1Len)} 命令`]
          : [`ブロックを読み直し、${n2} バイトを 1 バイトずつ`, `fs.read ${nf(V.r2Len)} 命令（1 回目 ${nf(V.r1Len)}）`];
      k.text(P, ty, say[0], 'callout', { parent: g, size: short ? 11.5 : 13, max: W });
      if (!short) k.text(P, ty + 22, say[1], 'fl-lbl', { parent: g, size: 12, max: W });
      return;
    }
    if (s === 2) {
      // the syscall's instructions: fs.read, then copy_out, then the result, then cat prints
      const parts = [['fs.read', V.r1Len, 'fl-bar hit'], ['copy_out（127 B）', V.copyOutLen, 'fl-bar big'], ['ほか', V.r1Sys - V.r1Len - V.copyOutLen, 'fl-bar rest']];
      const bh = short ? 16 : 26, a = REDUCED ? 1 : k.span(u, 0, 0.6);
      k.text(P, gy - 4, `FS_READ の syscall：${nf(V.r1Sys)} 命令`, 'fl-lbl', { parent: g, size: 12, max: W });
      let x = P;
      parts.forEach(([l, n, cls], j) => {
        const w = (n / V.r1Sys) * W * a;
        k.rect(x, gy + 4, Math.max(2, w), bh, cls, 2, g);
        k.text(P + (short ? 0 : 2), gy + bh + 20 + j * 16, `${l} ${nf(n)}`, 'fl-num', { parent: g, size: 11.5, max: W });
        x += w;
      });
      const py = gy + bh + (short ? 72 : 86), pa = REDUCED ? 1 : k.span(u, 0.5, 1);
      k.text(P, py, `cat が書く（WRITE）：${nf(V.printLen)} 命令`, 'fl-lbl', { parent: g, size: 12, opacity: pa, max: W });
      k.rect(P, py + 6, W * pa, bh, 'fl-bar meta', 2, g);
      if (!short) k.text(P, py + bh + 26, `fs.read の ${Math.round(V.printLen / V.r1Len)} 倍。端末に文字を足す仕事（9 章）`, 'fl-lbl', { parent: g, size: 12, opacity: pa, max: W });
      return;
    }
    // s === 4: after close: the row keeps its numbers, g_io keeps the first piece's tail
    const a = REDUCED ? 1 : k.span(u, 0.1, 0.6), b = REDUCED ? 1 : k.span(u, 0.45, 0.95);
    k.text(P, gy - 4, `3 回目：残り 0 → 0 バイト（ディスクは読まない）`, 'callout', { parent: g, size: short ? 11.5 : 13, max: W });
    const ry = gy + (short ? 12 : 22), rh = short ? 22 : 34;
    const cells = [['種類', 'Unused'], ['行', String(FD3.entry)], ['offset', String(FD3.offset)], ['最初', String(FD3.first)], ['大きさ', String(FD3.size)], ['持ち主', `pid ${FD3.owner}`]];
    const cw2 = W / cells.length;
    cells.forEach(([h, v], j) => {
      const x = P + j * cw2;
      k.rect(x + 1, ry, cw2 - 2, rh, j === 0 ? 'fl-reg' : 'fl-reg done', 3, g, { opacity: a });
      k.text(x + cw2 / 2, ry + rh * 0.66, v, j === 0 ? 'fl-bold' : 'fl-num', { parent: g, anchor: 'middle', size: short ? 11 : 13, opacity: a, max: cw2 - 6 });
      if (!short) k.text(x + cw2 / 2, ry - 6, h, 'fl-lbl', { parent: g, anchor: 'middle', size: 11, opacity: a, max: cw2 - 4 });
    });
    if (!short) k.text(P, ry + rh + 20, 'close のあとの 3 番の行：種類だけが替わり、数は残る', 'fl-lbl', { parent: g, size: 12, opacity: a, max: W });
    // g_io's first 127 bytes: the second piece, then what is left of the first
    const iy = ry + rh + (short ? 14 : 48), per2 = short ? 32 : 32, iw = W / per2, ih = short ? 11 : 16, nShow = Math.min(ioBytes.length, short ? 96 : 128);
    k.text(P, iy - 4, `g_io：2 回目の ${n2} バイト＋1 回目の残り ${V.left1} バイト`, 'fl-lbl', { parent: g, size: 11.5, opacity: b, max: W });
    for (let i = 0; i < nShow; i++) {
      const x = P + (i % per2) * iw, y = iy + 4 + Math.floor(i / per2) * (ih + 2);
      k.rect(x + 0.5, y, iw - 1, ih, `fl-chbox${i < n2 ? ' r2' : i < n1 ? ' old' : ''}`, 1, g, { opacity: b });
    }
  },

  // §7: the save's sixteen block transfers in order, and the three places in the image they change
  write(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15);
    const groups = [[0, 1], [1, 5], [5, 8], [8, SOPS.length], [0, SOPS.length]];
    const [ga, gb] = groups[s], heads = ['remove：同じ名前を消す（無い）', 'create：行とブロックを取る', 'create：0 のブロックと、記録を書く', 'open と write と finish_write', `合わせて ${SOPS.length} 回、${V.saveMiB} MiB`];
    k.text(P, P + 12, heads[s], 'h', { parent: g, size: 14 * z, max: W });
    // the chips
    const per = short || W < 560 ? 8 : 16, rowsN = Math.ceil(SOPS.length / per), cgap = 4, cw = (W - (per - 1) * cgap) / per, ch = short ? 24 : 34, top = P + (short ? 24 : 40);
    const now = REDUCED ? gb : ga + Math.floor(k.span(u, 0, 0.85) * (gb - ga) + 0.999);
    SOPS.forEach((o, i) => {
      const x = P + (i % per) * (cw + cgap), y = top + Math.floor(i / per) * (ch + cgap + (short ? 0 : 14));
      const cls = `fl-chip ${o.op === 'R' ? 'r' : 'w'}${i >= ga && i < now && s < 4 ? ' now' : ''}${i >= now ? ' fut' : ''}`;
      k.rect(x, y, cw, ch, cls, 4, g);
      k.text(x + cw / 2, y + ch * 0.66, `${o.op}${o.block}`, 'fl-mono fl-bold', { parent: g, anchor: 'middle', size: short ? 11 : 13, max: cw - 2, opacity: i >= now ? 0.35 : 1 });
      if (!short && per === 16) k.text(x + cw / 2, y + ch + 12, { FS_REMOVE: '消', FS_CREATE: '作', FS_WRITE: '書' }[o.during] || '', 'fl-lbl', { parent: g, anchor: 'middle', size: 11 });
    });
    const by = top + rowsN * (ch + cgap + (short ? 0 : 14)) + (short ? 18 : 26);
    if (s === 0) {
      const a = REDUCED ? 1 : k.span(u, 0.2, 0.95), rows = 64, cols2 = 32, cell = Math.min((W) / cols2, short ? 3.2 : 9);
      k.text(P, by + 4, `ブロック 1 の ${nf(F.MAX_FILES)} 行を全部見る：${nf(V.removeScan)} 命令`, 'callout', { parent: g, size: short ? 11.5 : 13, max: W });
      if (!short) {
        const gy = by + 22;
        for (let i = 0; i < rows * cols2; i++) {
          const x = P + (i % cols2) * cell * 1.0, y = gy + Math.floor(i / cols2) * cell;
          if (Math.floor(i / cols2) * cell > k.h - gy - P - 10) break;
          const used = i < RECS.length;
          k.rect(x, y, cell - 1, cell - 1, used ? 'fl-file' : i / (rows * cols2) <= a ? 'fl-busy' : 'fl-cell', 1, g, { opacity: used ? 1 : 0.75 });
        }
        k.text(P + cols2 * cell + 10, gy + 12, `${RECS.length} 行が使用中、残りは空き`, 'fl-lbl', { parent: g, size: 12, max: W - cols2 * cell - 14 });
        k.text(P + cols2 * cell + 10, gy + 32, 'memo.txt は無い', 'fl-no', { parent: g, size: 12, max: W - cols2 * cell - 14 });
      } else k.text(P, by + 22, 'memo.txt は無い', 'fl-no', { parent: g, size: 12 });
      return;
    }
    if (s === 4) {
      // where write_to's instructions went
      const parts = [['zero_buf', V.zeroLen, 'fl-bar zero'], ['全行を見る ×2', V.removeScan + V.createScan, 'fl-bar scan'], ['ほか', V.writeToLen - V.zeroLen - V.removeScan - V.createScan, 'fl-bar rest']];
      const bh = short ? 16 : 30, a = REDUCED ? 1 : k.span(u, 0, 0.7);
      k.text(P, by + 4, `write_to：${nf(V.writeToLen)} 命令`, 'fl-lbl', { parent: g, size: 12, max: W });
      let x = P;
      parts.forEach(([l, n, cls], j) => {
        const w = (n / V.writeToLen) * W * a;
        k.rect(x, by + 12, Math.max(2, w), bh, cls, 2, g);
        k.text(short ? P + j * (W / 3) : x + 2, by + bh + 30 + (short ? 0 : (j % 2) * 18), `${l} ${pct(n, V.writeToLen)}`, 'fl-num', { parent: g, size: 11.5, max: short ? W / 3 - 4 : Math.max(120, w) });
        x += w;
      });
      if (!short) {
        k.text(P, by + bh + 90, `1 バイトのために ${nf(SOPS.length)} 回 × ${nf(F.BLOCK_SIZE)} B = ${nf(SOPS.length * F.BLOCK_SIZE)} B`, 'callout', { parent: g, size: 13, max: W });
        k.text(P, by + bh + 114, `ブロック 1 を読んだ ${SOPS.filter((o) => o.op === 'R' && o.block === F.ENTRY_BLOCK).length} 回、書いた ${SOPS.filter((o) => o.op === 'W' && o.block === F.ENTRY_BLOCK).length} 回`, 'fl-lbl', { parent: g, size: 12, max: W });
      }
      return;
    }
    // the three places in the image: the record in block 1, the bitmap byte in block 2, block 25's first bytes
    const placeH = short ? 44 : 96, gap = short ? 16 : 18;
    const yA = by, yB = yA + placeH + gap, yC = yB + (short ? 26 : 70) + gap;
    const rec = recBytes(SV.record.raw), sized = s >= 3 && (REDUCED || k.span(u, 0.7, 1) > 0.5);
    if (s >= 3 && !sized) { rec[20] = rec[21] = rec[22] = rec[23] = 0; }
    const recShown = s >= 2 ? (REDUCED || s > 2 ? 32 : Math.floor(k.span(u, 0.55, 0.95) * 32.99)) : 0;
    k.text(P, yA - 4, `ブロック 1 の ${SV.record.i} 番の行（${SV.record_at} バイトから）`, 'fl-lbl', { parent: g, size: 12, max: W });
    const raw = rec.map(hexByte).join('');
    recordCells(k, g, { x: P, y: yA + 4, w: W, ch: short ? 17 : 26, gap: short ? 2 : 4 }, raw, { shown: recShown, chars: true, hot: (i) => s === 3 && i >= 20 && i < 24, fresh: (i) => s === 3 && sized && i === 23 });
    if (!short && recShown >= 32) {
      k.text(P + W * 0.125, yA + 2 * 30 + 26, `最初 ${SV.record.first}`, 'fl-num', { parent: g, size: 12, anchor: 'middle' });
      k.text(P + W * 0.375, yA + 2 * 30 + 26, `大きさ ${sized ? SV.record.size : 0}`, sized ? 'callout' : 'fl-num', { parent: g, size: 12, anchor: 'middle' });
    }
    // the bitmap byte
    const bits = 8, bw = Math.min(short ? 30 : 46, (W * 0.6) / bits), bh2 = short ? 18 : 32, newBit = SV.record.first & 7;
    const after = s >= 1 && (REDUCED || s > 1 || k.span(u, 0.6, 0.9) > 0.5);
    k.text(P, yB - 4, `ブロック 2 の ${SV.bitmap.byte} 番のバイト：ブロック ${SV.bitmap.byte * 8}〜${SV.bitmap.byte * 8 + 7}`, 'fl-lbl', { parent: g, size: 12, max: W });
    const val = after ? SV.bitmap.after : SV.bitmap.before;
    for (let j = 0; j < bits; j++) {
      const one = (val >> j) & 1, isNew = after && j === newBit;
      k.rect(P + j * bw, yB + 4, bw - 3, bh2, `fl-bit${isNew ? ' new' : one ? ' one' : ''}`, 3, g);
      k.text(P + j * bw + (bw - 3) / 2, yB + 4 + bh2 * 0.68, String(SV.bitmap.byte * 8 + j), `fl-bitt${one || isNew ? ' one' : ''}`, { parent: g, anchor: 'middle', size: 11 });
    }
    k.text(P + bits * bw + 12, yB + 4 + bh2 * 0.68, `${hexByte(SV.bitmap.before)} → ${after ? hexByte(SV.bitmap.after) : '?'}`, 'fl-hex on', { parent: g, size: short ? 12 : 15 });
    // the new block's first bytes
    const head = recBytes(SV.block_head).slice(0, 8), hw = Math.min(short ? 34 : 50, W / 8), xIn = s >= 3 && (REDUCED || k.span(u, 0.35, 0.6) > 0.5);
    if (s >= 2) {
      k.text(P, yC - 4, `ブロック ${SV.record.first} の先頭`, 'fl-lbl', { parent: g, size: 12, max: W });
      head.forEach((v, j) => {
        const shownV = j === 4 && !xIn ? 0 : v;
        k.rect(P + j * hw, yC + 4, hw - 3, short ? 18 : 30, `fl-byte${j < 4 ? ' f1' : j === 4 && xIn ? ' new' : ''}`, 3, g);
        k.text(P + j * hw + (hw - 3) / 2, yC + 4 + (short ? 13 : 20), hexByte(shownV), 'fl-hex', { parent: g, anchor: 'middle', size: short ? 11 : 13 });
      });
      if (!short) {
        k.text(P + 8 * hw + 12, yC + 24, xIn ? `つなぎ 0、その後ろに 'x'` : 'つなぎ 0、あとは全部 0', xIn ? 'callout' : 'fl-lbl', { parent: g, size: 12.5, max: W - 8 * hw - 14 });
        if (s === 3) k.text(P, yC + 70, `Editor の記述子：offset ${EFD3.offset} のまま、大きさ ${EFD3.size}`, 'callout', { parent: g, size: 13, max: W, opacity: REDUCED ? 1 : k.span(u, 0.75, 1) });
      } else if (s === 3) k.text(P, yC + 42, `記述子：offset ${EFD3.offset} のまま、大きさ ${EFD3.size}`, 'callout', { parent: g, size: 11.5, max: W, opacity: REDUCED ? 1 : k.span(u, 0.75, 1) });
    }
  },

  // §8: what the run cost against what was wanted, where the empty space is, and where a crash would leave the disk
  why(k, g, s, u) {
    const P = PAD(k), W = k.w - 2 * P, short = SHORT(k), z = clamp(k.w / 660, 0.8, 1.15), a = REDUCED ? 1 : k.span(u, 0, 0.6);
    k.text(P, P + 12, '欲しかったバイトと、運んだバイト', 'h', { parent: g, size: 14 * z, max: W });
    const rows = [['cat：欲しい', V.catNeed, 'fl-bar hit'], ['cat：SSD が運んだ', V.catMoved, 'fl-bar big'], ['保存：欲しい', 1, 'fl-bar hit'], ['保存：SSD が運んだ', SOPS.length * F.BLOCK_SIZE, 'fl-bar big']];
    const big = Math.max(...rows.map((r) => r[1])), rh = short ? 22 : 40, top = P + (short ? 24 : 40);
    rows.forEach(([l, n, cls], j) => {
      const y = top + j * rh + (j >= 2 ? (short ? 6 : 12) : 0);
      k.text(P, y + (short ? 12 : 14), l, 'fl-lbl', { parent: g, size: 11.5, max: W * 0.5 });
      k.text(P + W, y + (short ? 12 : 14), `${nf(n)} B`, 'fl-num', { parent: g, size: 12, anchor: 'end' });
      k.rect(P, y + (short ? 14 : 20), Math.max(2, (n / big) * W * a), short ? 6 : 12, cls, 2, g);
    });
    // the files' blocks, filled as much as they hold
    let y = top + 4 * rh + (short ? 26 : 44);
    const files = RECS.filter((r) => !(r.flags & F.FLAG_DIR));
    const blocks = [];
    for (const r of files) r.chain.forEach((b, j) => blocks.push({ b, used: Math.min(F.PAYLOAD, r.size - j * F.PAYLOAD), name: r.name }));
    k.text(P, y, `${files.length} 個のファイルの ${blocks.length} ブロック：空きが ${V.slackPct}`, 'h', { parent: g, size: short ? 12 : 13.5 * z, max: W });
    const per = short ? 20 : 10, bw = (W - (per - 1) * 4) / per, bh = short ? 14 : 30;
    blocks.forEach((x, j) => {
      const bx = P + (j % per) * (bw + 4), by = y + 10 + Math.floor(j / per) * (bh + 6);
      k.rect(bx, by, bw, bh, 'fl-empty', 2, g);
      const h = bh * (x.used / F.PAYLOAD) * (REDUCED ? 1 : k.span(u, 0.2, 0.8));
      k.rect(bx, by + bh - h, bw, h, 'fl-fill', 2, g);
      if (!short && bh >= 26) k.text(bx + bw / 2, by + bh / 2 + 4, x.b, 'fl-dim fl-mono', { parent: g, anchor: 'middle', size: 11 });
    });
    y += 10 + Math.ceil(blocks.length / per) * (bh + 6) + (short ? 14 : 40);
    if (k.h - y < (short ? 40 : 90)) return;
    // the save's writes in order, and the two places a crash would leave something wrong
    const ws = SOPS.filter((o) => o.op === 'W'), names = { [F.BITMAP_BLOCK]: 'ビットマップ', [F.ENTRY_BLOCK]: '記録' };
    k.text(P, y, '保存の書く順と、そこで電源が切れたら', 'h', { parent: g, size: short ? 12 : 13.5 * z, max: W });
    const cw = (W - (ws.length - 1) * 10) / ws.length, ch = short ? 26 : 40, cy = y + 12;
    ws.forEach((o, j) => {
      const x = P + j * (cw + 10), label = o.block === SV.record.first ? (j === 1 ? '0 のブロック' : '中身') : o.block === F.ENTRY_BLOCK ? (j === 2 ? '記録' : '大きさ') : names[o.block] || String(o.block);
      k.rect(x, cy, cw, ch, 'fl-chip w', 4, g);
      k.text(x + cw / 2, cy + ch * 0.45, `W${o.block}`, 'fl-mono fl-bold', { parent: g, anchor: 'middle', size: short ? 11 : 13 });
      if (!short) k.text(x + cw / 2, cy + ch * 0.85, label, 'fl-lbl', { parent: g, anchor: 'middle', size: 11, max: cw - 4 });
      else k.text(x + cw / 2, cy + ch + 12, label, 'fl-lbl', { parent: g, anchor: 'middle', size: 11, max: cw + 8 });
    });
    const b = REDUCED ? 1 : k.span(u, 0.5, 1);
    // two places a crash leaves the disk wrong: after the zeroed block and before the record; after the byte and before the size
    const crash = [[1, `ここで切れると：ブロック ${SV.record.first} は使用中なのに、だれも指さない`], [3, `ここで切れると：'x' は大きさ 0 のファイルの中に隠れる`]];
    crash.forEach(([i0, say], j) => {
      const xm = P + i0 * (cw + 10) + cw + 5, yy = cy + ch + 26 + j * 26;
      k.circle(xm, cy + ch / 2, 8, 'f-coral', g, { opacity: b });
      k.text(xm, cy + ch / 2 + 4, String(j + 1), 'on-strong', { parent: g, anchor: 'middle', size: 11, opacity: b });
      if (short) return;   // the text says what each one leaves
      k.circle(P + 7, yy - 4, 8, 'f-coral', g, { opacity: b });
      k.text(P + 7, yy, String(j + 1), 'on-strong', { parent: g, anchor: 'middle', size: 11, opacity: b });
      k.text(P + 22, yy, say, 'fl-warn', { parent: g, size: 12, opacity: b, max: W - 24 });
    });
  },
};

// §4 step 4: g_buf's payload copied word by word into the heap buffer the loader reads
function ssdCopy(k, g, u, P, W, short, z) {
  const rd = READS[0] || {}, a = REDUCED ? 1 : k.span(u, 0.05, 0.9);
  k.text(P, P + 12, `g_buf → ヒープ：${nf(rd.got)} バイト`, 'h', { parent: g, size: 14 * z, max: W });
  const bh = short ? 34 : 70, y0 = P + (short ? 28 : 50);
  k.rect(P, y0, W, bh, 'fl-card', 6, g);
  k.text(P + 10, y0 + (short ? 14 : 22), `g_buf ${X.gbuf}：ブロック ${rd.blocks && rd.blocks[0]}`, 'fl-bold', { parent: g, size: short ? 11 : 13, max: W - 20 });
  const Xb = axisOf(0, F.BLOCK_SIZE, P + 10, P + W - 10);
  k.rect(P + 10, y0 + bh - (short ? 14 : 26), Xb(4) - P - 10 + 2, short ? 8 : 16, 'fl-meta', 2, g);
  k.rect(Xb(4), y0 + bh - (short ? 14 : 26), Xb(4 + rd.got) - Xb(4), short ? 8 : 16, 'fl-file', 2, g);
  k.rect(Xb(4 + rd.got), y0 + bh - (short ? 14 : 26), Xb(F.BLOCK_SIZE) - Xb(4 + rd.got), short ? 8 : 16, 'fl-empty', 2, g);
  const y1 = y0 + bh + (short ? 26 : 70);
  k.arrow(P + W * 0.3, y0 + bh + 4, P + W * 0.3, y1 - 4, 'fl-copy', g);
  k.text(P + W * 0.3 + 10, (y0 + bh + y1) / 2 + 4, `mem.copy_words：${nf(V.copyWords)} 語`, 'fl-num', { parent: g, size: short ? 11.5 : 13, max: W * 0.65 });
  k.rect(P, y1, W, bh, 'fl-card teal', 6, g);
  k.text(P + 10, y1 + (short ? 14 : 22), `ヒープ（cat.mbin を丸ごと）`, 'fl-bold', { parent: g, size: short ? 11 : 13, max: W - 20 });
  k.rect(P + 10, y1 + bh - (short ? 14 : 26), (W - 20) * a, short ? 8 : 16, 'fl-hitb', 2, g);
  const y2 = y1 + bh + (short ? 18 : 44);
  k.text(P, y2, `${nf(V.copyLen)} 命令（1 語あたり ${(V.copyLen / V.copyWords).toFixed(1)}）`, 'callout', { parent: g, size: short ? 11.5 : 13, max: W });
  if (!short) {
    k.text(P, y2 + 26, `SSD が運んだのは 1 回、${nf(F.BLOCK_SIZE)} バイト`, 'fl-lbl', { parent: g, size: 12, max: W });
    k.text(P, y2 + 50, `このあと loader がもう一度 cat のページへ写す（${nf(V.loaderLen)} 命令、12 章）`, 'fl-lbl', { parent: g, size: 12, max: W });
  }
}

// §4 step 5: the SSD's interrupt, taken after each syscall that read, and the dispatcher that has nothing for it
function ssdIrq(k, g, u, P, W, short, z) {
  k.text(P, P + 12, `SSD の印のある割り込み：${SSDI.length} 回`, 'h', { parent: g, size: 14 * z, max: W });
  // cat's run on an instruction axis: its syscalls, and the SSD interrupts after them
  const a0 = CT.spawn[0], b0 = CT.end, top = P + (short ? 30 : 56), Xa = axisOf(a0, b0, P + 4, P + W - 4), bh = short ? 16 : 26;
  k.rect(P, top, W, bh, 'fl-band', 3, g);
  const bands = [['PROC_SPAWN', CT.spawn[0], CT.spawn[1]], ...SYS.filter((x) => x[0].startsWith('FS_') || x[0] === 'WRITE').map((x) => [x[0], x[1], x[2]])];
  bands.forEach(([n, x0, x1]) => k.rect(Xa(x0), top, Math.max(2, Xa(x1) - Xa(x0)), bh, n === 'WRITE' ? 'fl-band user' : 'fl-band sys', 1, g));
  const p = REDUCED ? 1 : k.span(u, 0, 0.6);
  const after = SSDI.map((x) => [['PROC_SPAWN', ...CT.spawn], ...SYS].filter((c) => c[2] != null && c[2] <= x.at).sort((a, b) => b[2] - a[2])[0]);
  let lastX = -99;
  SSDI.forEach((x, j) => {
    const on = p * SSDI.length > j, xx = Xa(x.at), lx = Math.max(xx, lastX + 16);
    lastX = lx;
    k.line(xx, top - 4, xx, top + bh + 4, 'fl-tick done', g, { opacity: on ? 1 : 0.15 });
    k.text(lx, top - 8, String(j + 1), 'fl-num', { parent: g, size: 11, anchor: 'middle', opacity: on ? 1 : 0.15 });
  });
  k.text(P, top + bh + 16, `PROC_SPAWN と FS_*（紫）、WRITE（緑）。${nf(b0 - a0)} 命令`, 'fl-lbl', { parent: g, size: 11, max: W });
  let ly = top + bh + (short ? 30 : 40);
  if (!short) SSDI.forEach((x, j) => {
    const on = p * SSDI.length > j, f = after[j];
    k.text(P, ly + j * 18, `${j + 1}. ${f ? f[0] : '?'} から戻った直後${x.cause.length > 1 ? '（タイマーと一緒）' : `：${nf(x.end - x.at)} 命令`}`, x.cause.length > 1 ? 'fl-lbl' : 'callout', { parent: g, size: 12, opacity: on ? 1 : 0.2, max: W });
  });
  if (!short) ly += SSDI.length * 18 + 10;
  // the cause word, bit 3 lit, and the dispatcher's ifs: none for it
  const cy = short ? ly : ly + 16, names = ['タイマー', 'マウス', 'シリアル', 'SSD', 'SYSCALL', 'ページ違反', '権限違反', 'キー', '不正命令', '自動操作'];
  const n = names.length, bw = W / n, ch = short ? 24 : 44;
  if (!short) k.text(P, cy - 8, `理由の語（${hex8(F.IRQ_CAUSE_ADDR)}）`, 'fl-lbl', { parent: g, size: 12 });
  names.forEach((l, j) => {
    const one = j === 3;
    k.rect(P + j * bw + 1, cy, bw - 2, ch, `fl-bit${one ? ' one' : ''}`, 3, g);
    k.text(P + j * bw + bw / 2, cy + (short ? 16 : 18), String(1 << j), `fl-bitt${one ? ' one' : ''}`, { parent: g, anchor: 'middle', size: 11 });
    if (!short) k.text(P + j * bw + bw / 2, cy + 36, l, one ? 'fl-bitt one' : 'fl-lbl', { parent: g, anchor: 'middle', size: 11, max: bw - 3 });
  });
  const iy = cy + ch + (short ? 18 : 34), ifs = ['SERIAL', 'MOUSE', 'KEYBOARD', 'AUTOMATION', 'PRIVILEGE_VIOLATION', 'PAGE_FAULT', 'ILLEGAL_INSTRUCTION', 'SYSCALL', 'TIMER'];
  const lh = short ? 0 : Math.min(22, (k.h - iy - 70) / ifs.length), seen = REDUCED ? ifs.length : Math.ceil(k.span(u, 0.3, 0.85) * ifs.length);
  if (!short) ifs.forEach((c, j) => k.text(P, iy + j * lh, `if (cause & IRQ_CAUSE_${c})  ×`, 'fl-mono fl-dim', { parent: g, size: 11.5, opacity: j < seen ? 1 : 0.25, max: W }));
  const ey = short ? iy : iy + ifs.length * lh + 14, e = REDUCED ? 1 : k.span(u, 0.8, 1);
  k.text(P, ey, `SSD を見る if は無い → resume で戻るだけ：${nf(V.ssdCost)} 命令`, 'callout', { parent: g, size: short ? 11.5 : 13, opacity: e, max: W });
}

// ---- the exercises' commands and what they printed, from the recorder's own run of them ----
for (const [key, x] of Object.entries(EX)) {
  const sh = document.getElementById(`${key}-sh`), out = document.getElementById(`${key}-out`);
  if (sh) sh.textContent = x.sh;
  if (out) out.textContent = (x.out || '').replace(/\n$/, '');
  const src = document.getElementById(`${key}-src`);
  if (src && x.src) src.textContent = x.src.replace(/\n$/, '');
}
for (const id of ['ex1-sh', 'ex1-out', 'ex2-sh', 'ex2-out', 'ex3-sh', 'ex3-out', 'ex4-out', 'ex5-src', 'ex5-sh', 'ex5-out']) if (document.getElementById(id) && !document.getElementById(id).textContent) console.warn(`章: やってみる ${id} が空`);

// ---- the chapter: the course follows the step being read with these figures ----
const R = C.recorded || {};
course({
  V, X, FIGS, map: 'MyOS', minText: 11,
  sources: [
    `ディスク：build/disk.img を 1 ブロックずつ読んだ（書き換えない）。ホストでの大きさは ${nf(DK.host_bytes)} バイト。`,
    `記録：ビルドのイメージを、ディスクの写しの上で起こし、Terminal で「${R.command}」と打った Enter から cat が終わるまでと、Editor が「${R.typed}」を ${R.saved} に保存した Enter から書き終わるまでを、エミュレータにすべての呼び出しと割り込みを書き出させた（${(R.date || '').slice(0, 10)}、${Object.entries(R.sources || {}).map(([k, v]) => `${k} ${v}`).join('、')}）。命令の数はそこから数え、終わったあとの g_buf・g_io・記述子の表は memory.read で読んだ。記録には関数の引数が残らないので、どのブロックを運んだかは、呼んだ関数とディスクの中身から読み、回数と残ったバイトで確かめた。`,
    '作り方：python3 docs/atlas/pages/learn-files/record.py が走らせて data/chapter.json を書く。「やってみる」の出力も、そのとき実際に走らせたもの。make atlas がページにする。',
  ],
});
