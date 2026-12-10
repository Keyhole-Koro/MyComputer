// 第 12 章「組み立てと読み込み」. The text and its code scroll on the left; the figure on the right stays and shows the
// step being read. Everything here is from data/chapter.json, which record.py writes: count built again with the real
// toolchain (every object read, the link done once more and checked against mllinker's count.mbin byte for byte), the
// disk tools/mkfs.py made, and a run of the system on it in which `count` was typed into the Terminal.
// include: _course/course.js

// ---- the recorded build, link and run ----
const B = C.build || {}, CO = C.count || {}, L = C.link || {}, R = C.run || {}, F = C.facts || {}, M = C.mbin || {}, DK = C.disk || {};
const FN = C.functions || [], EX = C.exercises || {}, LAST = C.start_last || {}, BIN = C.bin || {};
const WORDS = (CO.words || []).map(([at, w, w2, asm, kind, arg]) => ({ at, w, w2, asm, kind, arg }));
const LABELS = CO.labels || [];
const PATCHES = L.patches || [];
const TABLE = Object.fromEntries((L.table || []).map(([a, n]) => [n, a]));
const PIECE = Object.fromEntries((L.pieces || []).map((p) => [p.name, p]));
const LD = R.loader || {}, SP = R.spawn || {}, AF = R.after || {}, LIFE = R.life || {}, MEMR = R.memory || {}, KEY = R.key || {};
const span = (pair) => (pair ? pair[1] - pair[0] : null);
const stepOf = (list, name, k = 0) => (list || []).filter((s) => s[0] === name)[k];
const patchOf = (sym, type) => PATCHES.find((p) => (p.symbol === sym || p.symbol.startsWith(`${sym}-[`)) && (!type || p.type === type));
const first = (kind) => WORDS.find((w) => w.kind === kind);
const labelAt = (name) => (LABELS.find(([n]) => n === name) || [])[1];
const unitName = (u) => u.src.split('/').pop();
const SHORT = { 'start.masm': 'start', 'count.mln': 'count', 'ulib.unsafe.mln': 'ulib', 'sys.masm': 'sys', 'syscall.masm': 'syscall', 'syscall.contract.mln': 'contract', 'text.unsafe.mln': 'text' };
const OBJ_SHORT = { 'start.mobj': 'start', 'count.mobj': 'count', 'ulib.unsafe.mobj': 'ulib', 'sys.mobj': 'sys', 'syscall.mobj': 'syscall', 'syscall.contract.mobj': 'contract', 'text.unsafe.mobj': 'text' };
// count's stack page as the machine held it: 64 bytes from 0x7FFFFFC0
const STACK_AT = 0x7fffffc0;
const STACK = MEMR.stack_top ? Array.from({ length: 16 }, (_, j) => parseInt(MEMR.stack_top.slice(j * 8, j * 8 + 8), 16)) : [];
const stackWord = (va) => STACK[(va - STACK_AT) / 4];
const ENTRY = (L.header || [])[2];
const TOP = F.USER_STACK_TOP;

// the words this chapter follows
const JG = WORDS.find((w) => w.kind === 'local' && w.asm.startsWith('jg')) || {};
const CALL = WORDS.find((w) => w.kind === 'call' && w.arg === 'ulib_print') || {};
const LUI = WORDS.find((w) => w.kind === 'hi' && w.arg === 'sv_0') || {};
const ADDIS = WORDS.find((w) => w.kind === 'lo' && w.arg === 'sv_0') || {};
const P_START = PATCHES.find((p) => p.obj === 'start.mobj') || {};
const P_CALL = PATCHES.find((p) => p.obj === 'count.mobj' && p.symbol === 'ulib_print') || {};
const P_LUI = patchOf('sv_0', 'HI21') || {}, P_ADDIS = patchOf('sv_0', 'LO11') || {}, P_WORD = patchOf('s_0', 'WORD32') || {};
const changed = PATCHES.filter((p) => p.before !== p.after).length;
const reach = FN.filter((f) => f[4]).reduce((a, f) => a + f[3], 0), allText = FN.reduce((a, f) => a + f[3], 0);
const tools = (B.commands || []).map((c) => c.split(' ')[0].split('/').pop());
const loaderLen = LD.b - LD.a;

const V = {
  mbinSize: M.size, units: (B.units || []).length, nMlc: tools.filter((t) => t === 'mlc').length, nMyas: tools.filter((t) => t === 'myas').length,
  emptyBytes: ((B.units || []).find((u) => !u.text && !u.data) || {}).bytes,
  countWords: WORDS.length, countLabels: LABELS.length, localJumps: WORDS.filter((w) => w.kind === 'local').length,
  callHoles: WORDS.filter((w) => w.kind === 'call').length,
  textHoles: (CO.relocs || []).filter((r) => r[3] === 0).length, dataHoles: (CO.relocs || []).filter((r) => r[3] === 1).length,
  mobjBytes: CO.bytes, mobjText: ((CO.parts || []).find((p) => p[0] === 'text') || [])[2], mobjData: ((CO.parts || []).find((p) => p[0] === 'data') || [])[2],
  countSymbols: (CO.symbols || []).length, privateCount: (CO.symbols || []).filter((s) => s[0].includes('-[')).length,
  undefCount: (CO.symbols || []).filter((s) => s[1] === 0).length, countRelocs: (CO.relocs || []).length,
  roundsLive: (L.rounds || []).filter((r) => r.live.length).length, liveObjs: (L.live || []).length, needed: (L.needed || []).length,
  startText: (PIECE['start.mobj'] || {}).text, countText: (PIECE['count.mobj'] || {}).text, ulibText: (PIECE['ulib.unsafe.mobj'] || {}).text,
  tableSize: (L.table || []).length, patches: PATCHES.length, changed, same: PATCHES.length - changed,
  relStart: PATCHES.filter((p) => p.obj === 'start.mobj').length, relCount: PATCHES.filter((p) => p.obj === 'count.mobj').length,
  relUlib: PATCHES.filter((p) => p.obj === 'ulib.unsafe.mobj').length,
  textSize: L.text_size, dataOffset: (L.header || [])[5], dataSize: L.data_size, textOffset: (L.header || [])[3], headerWords: (L.header || []).length,
  entryBytes: (C.format || {}).entry, nameBytes: (C.format || {}).name,
  edAnnBytes: M.editor && M.editor.rows[0] ? M.editor.rows[0][2] : null,
  entryIndex: DK.entry && DK.entry[0], firstBlock: DK.entry && DK.entry[2], blockRest: DK.entry ? 65536 - 4 - DK.entry[3] : null,
  takeLine: KEY.take_line && KEY.take_line[0], shFirst: R.sh_first, shReads: (R.sh_reads || []).length,
  svcSpawn: F.service && F.service.PROC_SPAWN, sysOsCall: F.syscall && F.syscall.OS_CALL, spawnAt: SP.at,
  fsRead: span((stepOf(SP.steps, 'fs.read') || []).slice(1)), openToRead: stepOf(SP.steps, 'fs.read') ? stepOf(SP.steps, 'fs.read')[2] - stepOf(SP.steps, 'console.open_executable')[1] : null,
  loaderLen, spawnLen: SP.len, loaderPct: pct(loaderLen, SP.len), pid: R.pid,
  pdNew: span(LD.new_pd), kernPde: LD.kernel_pdes, pdCopy: span(LD.kernel_pd), readBe: LD.reads && span(LD.reads[0]), printf: span(LD.printf),
  textPages: Math.ceil(L.text_size / 4096), dataPages: Math.ceil(L.data_size / 4096), stackPages: F.USER_STACK_PAGES, frames: LD.frames,
  copyPerWord: LD.segments && LD.segments[0].copy[0] ? Math.round((LD.segments[0].copy[0][1] - LD.segments[0].copy[0][0]) / 1024) : null,
  copyAll: LD.copy_all, zeroOne: LD.zero_all && LD.zeroed ? Math.round(LD.zero_all / LD.zeroed) : null, zeroTables: LD.zeroed_tables, zeroed: LD.zeroed,
  zeroAll: LD.zero_all, zeroPct: pct(LD.zero_all, loaderLen),
  kstack: F.KSTACK_BYTES, slot: R.threads && R.threads.count, backAt: AF.irq, firstAt: AF.main, iVal: stackWord(TOP - 12),
  nWrite: LIFE.syscalls && LIFE.syscalls.WRITE, nYield: LIFE.syscalls && LIFE.syscalls.YIELD, exitCode: LIFE.exit_code, endAt: LIFE.end, owned: LIFE.owned,
  binAll: (BIN.programs || []).length, binUlib: (BIN.with_ulib || []).length, reach, unreach: allText - reach, unreachFns: FN.filter((f) => !f[4]).length,
};
const X = {
  labCond1: hex(labelAt('b_L_while_cond_1')), jgAt: hex(JG.at), jgTo: hex(labelAt(JG.arg)), jgOff: JG.w != null ? hex(JG.w & 0x3ffffff) : null, jgWord: hex8(JG.w),
  callAt: hex(CALL.at), callWord: hex8(CALL.w), luiWord: hex8(LUI.w), addisWord: hex8(ADDIS.w),
  textEnd: hex8(L.text_base + L.text_size), dataBase: hex8(L.data_base), end: hex8(L.end),
  ulibAt: hex8((PIECE['ulib.unsafe.mobj'] || {}).text_at), printOff: hex(TABLE.ulib_print - (PIECE['ulib.unsafe.mobj'] || {}).text_at), printAt: hex8(TABLE.ulib_print),
  startAfter: hex8(P_START.after), callPc: hex8(P_CALL.at), callDiff: hex(P_CALL.target - P_CALL.at), callAfter: hex8(P_CALL.after),
  sv0: hex8(P_LUI.target), sv0hi: hex(P_LUI.target >>> 11), sv0lo: hex(P_LUI.target & 0x7ff), luiAfter: hex8(P_LUI.after), s0: hex8(P_WORD.target),
  entry: hex8(ENTRY), appMain: hex8(TABLE.app_main), startDiff: hex(TABLE.app_main - ENTRY), edSec: M.editor ? hex(M.editor.header[8]) : null,
  logLine: (R.log || [])[0], codeBase: hex8(ENTRY & 0xfffff000), stackBase: hex8(F.USER_STACK_BASE),
  frameText: MEMR.ptes_text ? hex(MEMR.ptes_text[0] & ~0xfff) : null, sr: hex(F.SR_USER | F.SR_IE), stackTop: hex8(TOP), pd: hex(MEMR.pd),
  retAddr: hex8(stackWord(TOP - 4)), lrSlot: hex8(TOP - 4),
  shLine: (LIFE.terminal || []).find((l) => l.startsWith('[pid')),
  lastEntry: hex8(LAST.entry), lastBase: hex8(LAST.base), lastOff: hex(LAST.offset), lastAsm: LAST.asm,
};
if (stackWord(TOP - 4) !== ENTRY + 4) console.warn('章: スタックの lr が入口 + 4 ではない');

// the exercises' commands and what they printed, as record.py ran them
for (const [key, x] of Object.entries(EX)) {
  const sh = document.getElementById(`${key}-sh`), out = document.getElementById(`${key}-out`);
  if (sh) sh.textContent = x.sh;
  if (out) out.textContent = x.out.replace(/\n+$/, '');
}

// ---- the parts the figures share ----
const PAD = 18;
const zOf = (k) => clamp(Math.min(k.w / 640, k.h / 640), 0.85, 1.2);
const isNarrow = (k) => k.w < 520;
const isShort = (k) => k.h < 430;
function head(k, g, s, z) { k.text(PAD, PAD + 12, s, 'h', { parent: g, size: 14 * z, max: k.w - 2 * PAD }); }
// 32 bits of a word, bit 31 at the left: each field [label, hi, lo, class, fills (drawn as 0 until reveal passes it)]
function bitRow(k, g, x, y, w, h, word, fields, o = {}) {
  const cw = w / 32, show = cw >= 12.5;
  for (let b = 31; b >= 0; b--) {
    const f = fields.find((ff) => b <= ff[1] && b >= ff[2]);
    const xx = x + (31 - b) * cw;
    const fills = f && f[4] && o.reveal != null;
    const on = !fills || 1 - b / 32 <= o.reveal;
    k.rect(xx, y, cw, h, `bd-bit ${f ? (on ? f[3] : 'hole') : ''}`, 0, g);
    if (show && word != null) k.text(xx + cw / 2, y + h / 2 + 4, String(on ? (word >>> b) & 1 : 0), 'bd-bitv', { parent: g, anchor: 'middle', size: 11 });
  }
  if (o.labels) for (const [lab, hi, lo] of fields) {
    if (!lab) continue;
    const xa = x + (31 - hi) * cw, xb = x + (32 - lo) * cw;
    k.text((xa + xb) / 2, y + h + 14, lab, 'bd-sub', { parent: g, anchor: 'middle', size: 11, max: xb - xa - 2 });
  }
  return { cw, center: (hi, lo) => x + ((31 - hi) + (32 - lo)) * cw / 2 };
}
const F_J = (cls, lab = 'オフセット 26 ビット') => [['命令', 31, 26, 'op'], [lab, 25, 0, cls, true]];
const F_I = (cls, lab = '即値 21 ビット') => [['命令', 31, 26, 'op'], ['r1', 25, 21, 'reg'], [lab, 20, 0, cls, true]];
const bytes = (n) => `${nf(n)} B`;
const be = (w) => [24, 16, 8, 0].map((s) => ((w >>> s) & 255).toString(16).padStart(2, '0')).join(' ');
const le = (w) => [0, 8, 16, 24].map((s) => ((w >>> s) & 255).toString(16).padStart(2, '0')).join(' ');
const mnem = (asm) => asm.split(' ')[0];
// a box with a label and a value, for registers
function regBox(k, g, x, y, w, h, label, value, o = {}) {
  k.rect(x, y, w, h, `bd-reg${o.hot ? ' hot' : ''}`, 6, g, { opacity: o.a });
  k.text(x + 8, y + 15, label, 'bd-sub', { parent: g, size: 11, opacity: o.a, max: w - 14 });
  k.text(x + 8, y + h - 9, value, 'bd-mono bd-strong', { parent: g, size: o.size || 12.5, max: w - 14, opacity: o.a });
}
// the lines of the start stub that are instructions, as the pinned start.masm has them
const START_ASM = ((C.code || {}).start ? C.code.start.pieces[0].lines : []).map((l) => l.trim())
  .filter((l) => l && !l.startsWith(';') && !l.endsWith(':') && !/^(import|export) /.test(l));
const START_WORDS = MEMR.heads ? Array.from({ length: 4 }, (_, j) => parseInt(MEMR.heads[0].slice(j * 8, j * 8 + 8), 16)) : [];

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // 1: the two roots, the tree their imports make, the objects, and the link that takes them in order
  parts(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    const units = B.units || [];
    const nm = (u2) => (nar ? SHORT[unitName(u2)] || unitName(u2) : unitName(u2));
    head(k, g, ['根は 2 つ：start.masm と count.mln', `import をたどると ${units.length} つ`, `${units.length} つの .mobj を mllinker へ`][s], z);
    const top = PAD + 32, gap = nar ? 6 : 14;
    if (s < 2) {
      // the import tree, three levels over the whole height
      const cw = (W - 3 * gap) / 4, ch = clamp((k.h - top - 40) / 4.2, 38, 120);
      const rowY = (r) => top + 10 + r * (ch + (k.h - top - 3 * ch - 30) / 2.6);
      const rootH = s === 0 ? clamp(rowY(2) - rowY(0) - (sh ? 70 : 110), ch, 330) : ch;
      const colX = (c) => PAD + c * (cw + gap);
      const pos = { 'start.masm': [colX(0), rowY(0)], 'count.mln': [colX(1.5), rowY(0)], 'ulib.unsafe.mln': [colX(1.5), rowY(1)],
        'sys.masm': [colX(0), rowY(2)], 'syscall.masm': [colX(1), rowY(2)], 'syscall.contract.mln': [colX(2), rowY(2)], 'text.unsafe.mln': [colX(3), rowY(2)] };
      const REPO = (src) => (src.startsWith('toolchain/MyStdLib') ? 'MyStdLib' : src.startsWith('contracts') ? 'contracts' : 'MyOS/user');
      if (s === 1) units.forEach((u2) => {
        const [x0, y0] = pos[unitName(u2)];
        u2.deps.forEach((d) => {
          const p2 = pos[d.split('/').pop()];
          if (!p2) return;
          const order = units.findIndex((x) => unitName(x) === d.split('/').pop());
          const a = REDUCED ? 1 : k.span(u, (order - 1) / 7, (order - 1) / 7 + 0.15);
          k.path(`M${x0 + cw / 2},${y0 + ch} C${x0 + cw / 2},${y0 + ch + 30} ${p2[0] + cw / 2},${p2[1] - 30} ${p2[0] + cw / 2},${p2[1]}`, 'bd-edge on', g, { opacity: a });
        });
      });
      units.forEach((u2, i) => {
        if (s === 0 && unitName(u2) === 'ulib.unsafe.mln') return;
        const [x, y] = pos[unitName(u2)], root = i < 2, empty = !u2.text && !u2.data, hh = root ? rootH : ch;
        const a = s === 0 ? (root ? 1 : 0.16) : REDUCED || root ? 1 : k.span(u, (i - 1) / 7, (i - 1) / 7 + 0.15);
        const ww = s === 0 && unitName(u2) === 'count.mln' ? W - (x - PAD) : cw;
        k.rect(x, y, ww, hh, `bd-card ${u2.kind}${s === 0 && root ? ' on' : ''}${s === 1 && empty ? ' gone' : ''}`, 7, g, { opacity: a });
        k.text(x + 9, y + 18, nm(u2), 'bd-name', { parent: g, size: 12.5 * z, max: cw - 18, opacity: a });
        const lines = s === 0
          ? [`${u2.kind === 'mln' ? 'MyLang' : 'アセンブリ'}・${REPO(u2.src)}`]
          : [REPO(u2.src), empty ? '.masm 0 行' : `.masm ${nf(u2.masm_lines)} 行`, `.mobj ${bytes(u2.bytes)}`];
        lines.forEach((t, j) => { if (20 + (j + 1) * 17 < hh) k.text(x + 9, y + 20 + (j + 1) * 17, t, j === lines.length - 1 && s === 1 ? 'bd-mono' : 'bd-sub', { parent: g, size: 11.5, max: cw - 18, opacity: a }); });
      });
      if (s === 0) {
        // the two roots' own words, and what the build asks of the link
        const code = [START_ASM, ((C.code || {})['count.src'] ? C.code['count.src'].pieces[0].lines.map((l) => l.replace(/^ {4}/, '')) : [])];
        [[pos['start.masm'], code[0]], [pos['count.mln'], code[1]]].forEach(([[x, y], lines]) => {
          const room = Math.floor((rootH - 60) / 15);
          lines.slice(0, Math.max(0, room)).forEach((l, j) => k.text(x + 9, y + 58 + j * 15, l, 'bd-mono bd-dim', { parent: g, size: 11, max: cw * (x > PAD + cw ? 1.9 : 1) - 18 }));
        });
        const by = rowY(0) + rootH + 16, bw = Math.min(W, 470 * z), a = REDUCED ? 1 : k.span(u, 0.25, 0.8);
        k.rect(PAD, by, bw, 74, 'bd-card on', 8, g, { opacity: a });
        k.text(PAD + 12, by + 20, 'build_user_apps.py の Target', 'bd-sub', { parent: g, size: 11.5, opacity: a });
        k.text(PAD + 12, by + 42, 'roots = [start.masm, count.mln]', 'bd-mono bd-strong', { parent: g, size: 12, max: bw - 24, opacity: a });
        k.text(PAD + 12, by + 62, 'base = 0x40000000, header = True', 'bd-mono bd-strong', { parent: g, size: 12, max: bw - 24, opacity: a });
      }
      return;
    }
    // step 3: the objects in link order, into mllinker, out as count.mbin
    const n = units.length, lh = clamp((k.h - top - 20) / n, 24, 64), lw = nar ? W * 0.52 : Math.min(300 * z, W * 0.5);
    const slide = REDUCED ? 1 : k.span(u, 0, 0.5);
    units.forEach((u2, i) => {
      const y = top + 6 + i * lh, empty = !u2.text && !u2.data, obj = u2.obj.split('/').pop();
      const x = PAD - (1 - slide) * 30;
      k.rect(x, y, lw, lh - 6, `bd-card ${u2.kind}${empty ? ' gone' : ''}`, 6, g, { opacity: slide });
      k.text(x + 10, y + (lh - 6) / 2 + (lh > 44 ? -2 : 4), `${i + 1}. ${nar ? OBJ_SHORT[obj] : obj}`, 'bd-name', { parent: g, size: 12 * z, max: lw - 70, opacity: slide });
      k.text(x + lw - 10, y + (lh - 6) / 2 + (lh > 44 ? -2 : 4), bytes(u2.bytes), empty ? 'bd-sub' : 'bd-mono', { parent: g, size: 11.5, anchor: 'end', opacity: slide });
      if (lh > 44) k.text(x + 10, y + (lh - 6) / 2 + 15, empty ? 'No tokens found.（中身なし）' : `命令 ${nf(u2.text)} B・データ ${nf(u2.data)} B・穴 ${u2.relocs}`, 'bd-sub', { parent: g, size: 11, max: lw - 20, opacity: slide });
    });
    const a = REDUCED ? 1 : k.span(u, 0.5, 1), bx = PAD + lw + (nar ? 18 : 40), bw = PAD + W - bx, my = top + 6 + (n * lh) / 2 - 40;
    units.forEach((_, i) => { const y = top + 6 + i * lh + (lh - 6) / 2; k.path(`M${PAD + lw},${y} C${bx - 10},${y} ${bx - 14},${my + 30} ${bx},${my + 30}`, 'bd-edge', g, { opacity: a }); });
    k.rect(bx, my, bw, 60, 'bd-card on', 8, g, { opacity: a });
    k.text(bx + 12, my + 24, 'mllinker', 'bd-name', { parent: g, size: 13.5 * z, opacity: a });
    k.text(bx + 12, my + 44, nar ? '--header' : '--base 0x40000000 --header', 'bd-sub', { parent: g, size: 11, max: bw - 20, opacity: a });
    k.arrow(bx + bw / 2, my + 64, bx + bw / 2, my + 100, 'bd-flow', g);
    k.rect(bx, my + 104, bw, 56, 'bd-card live', 8, g, { opacity: a });
    k.text(bx + 12, my + 128, 'count.mbin', 'bd-name', { parent: g, size: 13.5 * z, opacity: a });
    k.text(bx + 12, my + 148, bytes(M.size), 'bd-teal', { parent: g, size: 12.5, opacity: a });
  },

  // 2: count.mobj's 86 words; what myas resolved (sky), the holes it left (lilac); a word's bits below
  holes(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    head(k, g, [`count.mobj の命令 ${WORDS.length} 語：1 回目にラベルを測る`, '同じファイルへのジャンプは解く', 'よその関数は穴のまま、記録を書く', '番地を入れる 2 語も穴、データにも穴'][s], z);
    const cols = 10, cg = 2, cw = (W - (cols - 1) * cg) / cols, rows = Math.ceil(WORDS.length / cols), y0 = PAD + 32;
    const detailH = s === 0 ? (sh ? 70 : 150 * z) : s === 3 ? (sh ? 120 : 210 * z) : (sh ? 96 : 150 * z);
    const dataRow = s === 3 ? (sh ? 20 : 34) : 0;
    const rh = clamp((k.h - y0 - detailH - dataRow - 26) / rows - cg, 11, 44);
    const cell = (i) => [PAD + (i % cols) * (cw + cg), y0 + Math.floor(i / cols) * (rh + cg)];
    const sweep = s === 0 ? (REDUCED ? 1 : k.span(u, 0, 0.85)) : 1;
    const focus = [null, JG, CALL, LUI][s];
    const kindOf = (w) => (s >= 1 && w.kind === 'local' ? 'local' : (s >= 2 && w.kind === 'call') || (s >= 3 && (w.kind === 'hi' || w.kind === 'lo')) ? 'hole' : 'text');
    const lit = (w) => (s === 1 && w.kind === 'local') || (s === 2 && w.kind === 'call') || (s === 3 && (w.kind === 'hi' || w.kind === 'lo'));
    WORDS.forEach((w, i) => {
      if (i / WORDS.length > sweep) return;
      const [x, y] = cell(i), cls = kindOf(w), dim = s >= 1 && !lit(w);
      k.rect(x, y, cw, rh, `bd-w ${cls}${dim ? ' dim' : ''}${focus && w.at === focus.at ? ' focus' : ''}`, 2, g);
      if (cw >= 58 && rh >= 30) {
        k.text(x + 5, y + 13, mnem(w.asm), 'bd-sub', { parent: g, size: 11, max: cw - 8, opacity: dim ? 0.5 : 1 });
        k.text(x + 5, y + rh - 6, (w.w >>> 0).toString(16).padStart(8, '0'), 'bd-mono', { parent: g, size: 11, opacity: dim ? 0.5 : 1 });
      } else if (cw >= 58 && rh >= 17) k.text(x + cw / 2, y + rh / 2 + 4, (w.w >>> 0).toString(16).padStart(8, '0'), 'bd-mono', { parent: g, anchor: 'middle', size: 11, opacity: dim ? 0.5 : 1 });
    });
    LABELS.forEach(([name, at]) => { const i = at / 4; if (i / WORDS.length <= sweep) { const [x, y] = cell(i); k.line(x + 1, y - 1, x + 1, y + rh + 1, 'bd-tick', g); } });
    if (s === 1) {
      // the jump this step follows, from its word to its label
      const i = JG.at / 4, t = labelAt(JG.arg) / 4, [x1, y1] = cell(i), [x2, y2] = cell(t), a = REDUCED ? 1 : k.span(u, 0.05, 0.6);
      k.path(`M${x1 + cw / 2},${y1 + rh} C${x1 + cw / 2},${y1 + rh + 40} ${x2 + 4},${y2 - 40} ${x2 + 4},${y2}`, 'bd-arc', g, { opacity: a, 'stroke-width': 2.4 });
      k.circle(x2 + 4, y2, 3.5, 'f-sky', g, { opacity: a });
    }
    let dy = y0 + rows * (rh + cg) + 10;
    if (s === 3) {
      // the data section, after the code: 11 words, the string views' first words are holes
      const dw = CO.data || [], dcw = (W - (dw.length - 1) * cg) / dw.length, dh = dataRow - 6;
      k.text(PAD, dy + 9, 'データ', 'bd-sub', { parent: g, size: 11 });
      const holesAt = new Set((CO.relocs || []).filter((r) => r[3] === 1).map((r) => r[0]));
      dw.forEach(([off, w], j) => k.rect(PAD + 44 + j * ((W - 44) / dw.length), dy, (W - 44) / dw.length - cg, dh, `bd-w ${holesAt.has(off) ? 'hole' : 'data'}`, 2, g));
      dy += dataRow;
    }
    const bw = Math.min(W, 560), bh = sh ? 16 : 24 * z;
    if (s === 0) {
      const n = Math.ceil(LABELS.length / 2), colW = W / 2, lh2 = Math.min(sh ? 14 : 22 * z, (k.h - dy - 6) / n);
      LABELS.forEach(([name, at], j) => {
        const x = PAD + Math.floor(j / n) * colW, y = dy + 4 + (j % n) * lh2, a = REDUCED || at / 4 / WORDS.length <= sweep ? 1 : 0.2;
        k.text(x, y + 10, `+${hex(at)}`, 'bd-mono bd-blue', { parent: g, size: 11.5, opacity: a });
        k.text(x + 50, y + 10, name, 'bd-mono', { parent: g, size: 11.5, max: colW - 56, opacity: a });
      });
      return;
    }
    const reveal = REDUCED ? 1 : k.span(u, 0.25, 0.9);
    if (s === 1) {
      k.text(PAD, dy + 12, `+${hex(JG.at)}  ${JG.asm}`, 'bd-mono bd-strong', { parent: g, size: 12.5 * z, max: W });
      bitRow(k, g, PAD, dy + 20, bw, bh, JG.w, F_J('local', `差 ${hex(JG.w & 0x3ffffff)}`), { labels: true, reveal });
      k.text(PAD, dy + 20 + bh + 36, `飛び先 +${hex(labelAt(JG.arg))} − +${hex(JG.at)} = ${hex(JG.w & 0x3ffffff)}`, 'bd-mono bd-teal', { parent: g, size: 12, max: W });
      if (!sh) k.text(PAD, dy + 20 + bh + 56, `→ ${hex8(JG.w)}。記録は残さない（${V.localJumps} 個とも）`, 'bd-sub', { parent: g, size: 11.5, max: W });
    } else if (s === 2) {
      k.text(PAD, dy + 12, `+${hex(CALL.at)}  ${CALL.asm}`, 'bd-mono bd-strong', { parent: g, size: 12.5 * z, max: W });
      bitRow(k, g, PAD, dy + 20, bw, bh, CALL.w, F_J('hole', '0 のまま（穴）'), { labels: true });
      const ry = dy + 20 + bh + 30, a = REDUCED ? 1 : k.span(u, 0.35, 0.9), rw = Math.min(W, 420);
      k.rect(PAD, ry, rw, 28, 'bd-chip new', 5, g, { opacity: a });
      k.text(PAD + 10, ry + 19, `記録：命令 +${hex(CALL.at)}  RELATIVE  ulib_print`, 'bd-mono bd-indigo', { parent: g, size: 11.5, max: rw - 20, opacity: a });
    } else {
      [[LUI, 'HI21'], [ADDIS, 'LO11']].forEach(([w, ty], j) => {
        const yy = dy + j * (bh + (sh ? 32 : 46 * z));
        k.text(PAD, yy + 12, `+${hex(w.at)}  ${w.asm}`, 'bd-mono bd-strong', { parent: g, size: 12 * z, max: W * 0.62 });
        k.text(PAD + bw, yy + 12, `${ty}  ${hex8(w.w)}`, 'bd-mono bd-indigo', { parent: g, size: 11.5, anchor: 'end' });
        bitRow(k, g, PAD, yy + 18, bw, bh, w.w, F_I('hole', j ? 'sv_0 の下 11 ビットの場所' : 'sv_0 の上 21 ビットの場所'), { labels: !sh || j === 1 });
      });
      const yy = dy + 2 * (bh + (sh ? 32 : 46 * z)) + 4;
      if (yy + 10 < k.h) k.text(PAD, yy + 8, `穴：命令に ${V.textHoles}、データに ${V.dataHoles}（.word s_0 などの 1 語目）`, 'bd-sub', { parent: g, size: 11.5, max: W });
    }
  },

  // 3: count.mobj byte by byte: the file's parts, its first bytes, and the two tables
  mobj(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    head(k, g, [`count.mobj：${nf(CO.bytes)} バイト`, `記号の表：${V.countSymbols} 行 × 76 バイト`, `再配置の表：${V.countRelocs} 行 × 76 バイト`][s], z);
    const parts = CO.parts || [], total = CO.bytes, by = PAD + 30, bh = sh ? 18 : 34 * z;
    const minW = 7, free = W - minW * parts.length, grow = s === 0 ? (REDUCED ? 1 : k.span(u, 0, 0.6)) : 1;
    const NAMES = { header: 'ヘッダー', text: '命令', data: 'データ', symbols: '記号の表', relocs: '再配置の表', debug: '行番号' };
    const at = {};
    let x = PAD;
    parts.forEach(([name, off, size]) => {
      const w = minW + (free * size) / total, on = (s === 1 && name === 'symbols') || (s === 2 && name === 'relocs');
      if (off / total <= grow) k.rect(x, by, w, bh, `bd-seg ${name}${on ? ' on' : ''}`, 0, g);
      if (w > 74 && bh >= 22 && off / total <= grow) k.text(x + 6, by + bh / 2 + 4, `${NAMES[name]} ${nf(size)}`, 'on-fill', { parent: g, size: 11, max: w - 10 });
      at[name] = [x, w];
      x += w;
    });
    if (s === 0) {
      // the names of the small parts, then the first 32 bytes of the file: the header (little-endian) and one word of code
      const ly = by + bh + 16;
      let lx = PAD, lyy = ly;
      parts.filter(([, , size]) => minW + (free * size) / total <= 74 || bh < 22).forEach(([name, off, size]) => {
        const t = `${NAMES[name]} ${nf(size)}`, w = 22 + k.width(t, 11.5);
        if (lx + w > PAD + W) { lx = PAD; lyy += 18; }
        k.rect(lx, lyy - 9, 10, 10, `bd-seg ${name}`, 2, g);
        k.text(lx + 15, lyy, t, 'bd-sub', { parent: g, size: 11.5 });
        lx += w + 12;
      });
      const hy = lyy + 24;
      const rowsH = [['magic', (C.format || {}).magic, `'LNK3'`], ['text_size', V.mobjText], ['data_size', V.mobjData], ['symtable_count', V.countSymbols], ['reloc_count', V.countRelocs], ['collect_count', 0], ['collect_size', 0]];
      const rh = Math.min(sh ? 16 : 46, (k.h - hy - (sh ? 24 : 40)) / 8);
      k.text(PAD, hy, nar ? '先頭 32 バイト' : '先頭 32 バイト：ヘッダー 7 語はリトルエンディアン', 'h', { parent: g, size: 12 });
      rowsH.forEach(([nm, v, say], j) => {
        const yy = hy + 8 + j * rh, a = REDUCED ? 1 : k.span(u, 0.3 + j * 0.07, 0.4 + j * 0.07);
        k.rect(PAD, yy, W, rh - 2, `bd-row${j % 2 ? ' alt' : ''}`, 2, g, { opacity: a });
        k.text(PAD + 6, yy + rh / 2 + 3, `+${j * 4}`, 'bd-mono bd-dim', { parent: g, size: 11, opacity: a });
        k.text(PAD + 38, yy + rh / 2 + 3, le(v), 'bd-mono bd-strong', { parent: g, size: 11.5, opacity: a });
        k.text(PAD + (nar ? 140 : 160), yy + rh / 2 + 3, nm, 'bd-mono', { parent: g, size: 11, opacity: a, max: nar ? 120 : 160 });
        k.text(PAD + W - 6, yy + rh / 2 + 3, say || nf(v), 'bd-mono bd-blue', { parent: g, size: 11.5, anchor: 'end', opacity: a });
      });
      const yy = hy + 8 + 7 * rh, w0 = WORDS[0] || {}, a = REDUCED ? 1 : k.span(u, 0.85, 1);
      k.rect(PAD, yy, W, rh - 2, 'bd-row hit', 2, g, { opacity: a });
      k.text(PAD + 6, yy + rh / 2 + 3, '+28', 'bd-mono bd-dim', { parent: g, size: 11, opacity: a });
      k.text(PAD + 38, yy + rh / 2 + 3, be(w0.w), 'bd-mono bd-strong', { parent: g, size: 11.5, opacity: a });
      k.text(PAD + (nar ? 140 : 160), yy + rh / 2 + 3, nar ? '命令の 1 語目' : '命令の 1 語目（ビッグエンディアン）', 'bd-sub', { parent: g, size: 11, opacity: a, max: W - (nar ? 210 : 260) });
      k.text(PAD + W - 6, yy + rh / 2 + 3, w0.asm, 'bd-mono bd-teal', { parent: g, size: 11.5, anchor: 'end', opacity: a });
      return;
    }
    const rows = s === 1 ? CO.symbols : CO.relocs;
    const [sx, sw] = at[s === 1 ? 'symbols' : 'relocs'];
    const ty = by + bh + 22;
    k.path(`M${sx},${by + bh} L${PAD},${ty - 4} M${sx + sw},${by + bh} L${PAD + W},${ty - 4}`, 'bd-edge', g);
    const show = REDUCED ? rows.length : Math.ceil(k.span(u, 0, 0.8) * rows.length);
    if (s === 1 && sh) {
      // a short panel: the three kinds of rows, with the names of each
      const groups = [['外に見せる', rows.filter((r) => r[1] === 1 && !r[0].includes('-[')), 'bd-blue'], ['この .mobj だけ（-[count:n]）', rows.filter((r) => r[0].includes('-[')), ''], ['import（UNDEF）', rows.filter((r) => r[1] === 0), 'bd-indigo']];
      let yy = ty + 6;
      groups.forEach(([t, list, cls]) => {
        k.text(PAD, yy + 10, `${t}：${list.length}`, 'h', { parent: g, size: 12 });
        const names = list.map((r) => r[0].split('-[')[0]).join('  ');
        const lines = [];
        let cur = '';
        names.split('  ').forEach((n) => { if (k.width(`${cur}  ${n}`, 11, true) > W && cur) { lines.push(cur); cur = n; } else cur = cur ? `${cur}  ${n}` : n; });
        if (cur) lines.push(cur);
        lines.slice(0, 3).forEach((l, j) => k.text(PAD, yy + 27 + j * 15, l, `bd-mono ${cls}`, { parent: g, size: 11, max: W }));
        yy += 30 + Math.min(3, lines.length) * 15;
      });
      return;
    }
    const rh = clamp((k.h - ty - 6) / (rows.length + 1), 13, 32 * z);
    const KIND = ['UNDEF', 'DEF', 'SHARED'], SEC = ['命令', 'データ', '区画'];
    const cols = s === 1 ? [[0, '名前'], [nar ? 0.62 : 0.56, '種類'], [nar ? 0.8 : 0.71, '区画'], [1, '位置']] : (nar ? [[0, '位置'], [0.33, '形'], [0.56, '名前']] : [[0, '位置'], [0.18, '形'], [0.36, '名前'], [1, 'いまの語']]);
    cols.forEach(([f, t]) => k.text(PAD + f * W + (f === 0 ? 6 : f === 1 ? -4 : 0), ty + rh - 5, t, 'bd-sub', { parent: g, size: 11, anchor: f === 1 ? 'end' : null }));
    rows.forEach((r, j) => {
      if (j >= show) return;
      const yy = ty + (j + 1) * rh, tyy = yy + rh / 2 + 4;
      k.rect(PAD, yy, W, rh - 1, `bd-row${j % 2 ? ' alt' : ''}`, 0, g);
      if (s === 1) {
        const [name, type, sec, off] = r, priv = name.includes('-['), cls = type === 0 ? 'bd-indigo' : priv ? '' : 'bd-blue';
        const base = priv ? name.slice(0, name.indexOf('-[')) : name, tail = priv ? name.slice(name.indexOf('-[')) : '';
        const t1 = k.text(PAD + 6, tyy, base, `bd-mono ${cls}`, { parent: g, size: 11.5, max: W * 0.38 });
        if (tail && t1) { const ww = k.width(t1.textContent, 11.5, true); k.text(PAD + 7 + ww, tyy, tail, 'bd-mono bd-dim', { parent: g, size: 11, max: W * (nar ? 0.6 : 0.55) - ww - 8 }); }
        k.text(PAD + cols[1][0] * W, tyy, KIND[type], `bd-mono ${type === 0 ? 'bd-indigo' : ''}`, { parent: g, size: 11 });
        k.text(PAD + cols[2][0] * W, tyy, type === 0 ? '―' : SEC[sec], 'bd-sub', { parent: g, size: 11 });
        k.text(PAD + W - 4, tyy, type === 0 ? '―' : `+${hex(off)}`, 'bd-mono', { parent: g, size: 11, anchor: 'end' });
      } else {
        const [off, name, type, sec] = r;
        const word = sec ? (CO.data || []).find((d) => d[0] === off) : WORDS.find((w) => w.at === off);
        k.text(PAD + 6, tyy, `${sec ? 'データ' : '命令'} +${hex(off)}`, 'bd-mono', { parent: g, size: 11, max: cols[1][0] * W - 8 });
        k.text(PAD + cols[1][0] * W, tyy, type, `bd-mono ${type === 'RELATIVE' ? 'bd-indigo' : type === 'WORD32' ? 'bd-teal' : 'bd-blue'}`, { parent: g, size: 11 });
        k.text(PAD + cols[2][0] * W, tyy, name, 'bd-mono', { parent: g, size: 11, max: (nar ? W : W * 0.82) - cols[2][0] * W - 8 });
        if (!nar && word) k.text(PAD + W - 6, tyy, hex8(sec ? word[1] : word.w), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'end' });
      }
    });
  },

  // 4: keep_live_objects as a ladder of rounds; the live objects laid out by address; the symbol table on it
  yard(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    const rounds = (L.rounds || []).filter((r) => r.live.length), dropped = L.dropped || [];
    head(k, g, ['__START__ から、要る .mobj を 1 回ずつ足す', `残った ${V.liveObjs} つを番地に並べる`, '記号の番地 = 置き場 + 位置'][s], z);
    const top = PAD + 32;
    if (s === 0 && nar) {
      // a phone: one paragraph per round, the names wrapped to the width
      const at = REDUCED ? rounds.length + 1 : k.lerp(0, rounds.length + 1, k.span(u, 0, 0.92));
      let y = top + 6;
      const wrap = (txt, x0, width) => {
        const out = [];
        let cur = '';
        txt.split('、').forEach((w, i, all) => { const piece = (cur ? '、' : '') + w; if (k.width(cur + piece, 11, true) > width && cur) { out.push(cur + '、'); cur = w; } else cur += piece; });
        if (cur) out.push(cur);
        return out;
      };
      rounds.forEach((r, j) => {
        if (j + 1 > at) return;
        k.text(PAD, y + 10, `${j + 1} 回目`, 'bd-teal', { parent: g, size: 11.5 });
        k.text(PAD + 50, y + 10, r.live.map(([o, why]) => `${OBJ_SHORT[o]}（${why}）`).join('、'), 'bd-name', { parent: g, size: 11, max: W - 50 });
        y += 16;
        const lines = r.need.length ? wrap(`要る：${r.need.map(([, n]) => n).join('、')}`, PAD + 50, W - 50) : ['穴は無い'];
        lines.forEach((l) => { k.text(PAD + 50, y + 10, l, 'bd-mono bd-dim', { parent: g, size: 11, max: W - 50 }); y += 15; });
        y += 8;
      });
      if (at >= rounds.length + 1) k.text(PAD, y + 10, `${rounds.length + 1} 回目：増えない。捨てる：${dropped.map((d) => OBJ_SHORT[d]).join('・')}`, 'bd-sub', { parent: g, size: 11.5, max: W });
      return;
    }
    if (s === 0) {
      // each round: the name that was needed → the object that defines it → the names its holes need next
      const rowsN = rounds.map((r) => Math.max(1, r.need.length, r.live.length)), labH = sh ? 14 : 0;
      const unit = (k.h - top - (sh ? 30 : 56) - labH * rounds.length) / (rowsN.reduce((a, b) => a + b, 0) + rounds.length * 0.6);
      const ch = clamp(unit, 12, 30), cw1 = nar ? W * 0.3 : W * 0.3, cw2 = nar ? W * 0.27 : W * 0.28, x1 = PAD, x2 = PAD + cw1 + (nar ? 10 : 26), x3 = x2 + cw2 + (nar ? 10 : 26), cw3 = PAD + W - x3;
      const at = REDUCED ? rounds.length + 1 : k.lerp(0, rounds.length + 1, k.span(u, 0, 0.92));
      let y = top + 4;
      if (!nar) { k.text(x1, y + 8, '要る名前', 'bd-sub', { parent: g, size: 11 }); k.text(x2, y + 8, '定義する .mobj', 'bd-sub', { parent: g, size: 11 }); k.text(x3, y + 8, 'その穴が要る名前', 'bd-sub', { parent: g, size: 11 }); y += 20; }
      y += 14;
      rounds.forEach((r, j) => {
        const n = rowsN[j], h = n * ch, a = j + 1 <= at ? 1 : 0;
        y += labH;
        if (!a) { y += h + ch * 0.6; return; }
        k.text(x1 - 2, y - 3, `${j + 1} 回目`, 'bd-teal', { parent: g, size: 11 });
        r.live.forEach(([o, why], i) => {
          const yy = y + i * ch * Math.max(1, n / r.live.length);
          k.rect(x1, yy + 2, cw1, ch - 4, 'bd-chip', 4, g);
          k.text(x1 + 6, yy + ch / 2 + 4, why, 'bd-mono', { parent: g, size: 11, max: cw1 - 10 });
          k.arrow(x1 + cw1 + 2, yy + ch / 2, x2 - 3, yy + ch / 2, 'bd-flow', g);
          k.rect(x2, yy + 2, cw2, ch - 4, 'bd-card live', 4, g);
          k.text(x2 + 6, yy + ch / 2 + 4, nar ? OBJ_SHORT[o] : o, 'bd-name', { parent: g, size: 11, max: cw2 - 10 });
        });
        r.need.forEach(([o, name], i) => {
          const yy = y + i * ch, fresh = j + 1 > at - 1 && at < rounds.length + 1 && !REDUCED;
          k.rect(x3, yy + 2, cw3, ch - 4, `bd-chip${fresh ? ' new' : ''}`, 4, g);
          k.text(x3 + 6, yy + ch / 2 + 4, name, 'bd-mono', { parent: g, size: 11, max: cw3 - 10 });
        });
        if (r.need.length) k.path(`M${x2 + cw2},${y + ch / 2} C${x2 + cw2 + 12},${y + ch / 2} ${x3 - 14},${y + ch / 2} ${x3 - 2},${y + ch / 2}`, 'bd-edge on', g);
        if (!r.need.length) k.text(x3, y + ch / 2 + 4, '穴は無い', 'bd-sub', { parent: g, size: 11 });
        y += h + ch * 0.6;
      });
      if (at >= rounds.length + 1) {
        const yy = Math.min(y, k.h - (sh ? 22 : 34));
        k.text(x1, yy + 4, `${rounds.length + 1} 回目：何も増えない。捨てる：${dropped.map((d) => OBJ_SHORT[d]).join('・')}`, 'bd-sub', { parent: g, size: 11.5, max: W });
      }
      return;
    }
    // the address map: the text pieces in link order from 0x40000000, the gap, the data page
    const pieces = L.pieces || [];
    const mapX = PAD + (nar ? 0 : 92 * z), mapW = nar ? W * 0.52 : Math.min(260 * z, W * 0.45);
    const H = k.h - top - 22, dataH = Math.max(sh ? 54 : 100 * z, H * 0.22), textH = H - dataH - 30;
    const minH = sh ? 15 : 22, tp = pieces.filter((p) => p.text), extra = textH - minH * tp.length;
    const slide = s === 1 ? (REDUCED ? 1 : k.span(u, 0, 0.9)) : 1;
    let y = top;
    const where = {};
    tp.forEach((p, i) => {
      const h = minH + (extra * p.text) / L.text_size, on = i / tp.length <= slide;
      where[p.name] = [y, h];
      if (on) {
        k.rect(mapX, y, mapW, h - 2, 'bd-seg text', 3, g);
        k.text(mapX + 8, y + Math.min(h - 2, 22) / 2 + 5, `${nar ? OBJ_SHORT[p.name] : p.name}　${bytes(p.text)}`, 'bd-name', { parent: g, size: 11.5, max: mapW - 14 });
        if (!nar) k.text(mapX - 8, y + 9, hex8(p.text_at), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'end' });
      }
      y += h;
    });
    // the page boundary that falls inside the text
    const ul = pieces.find((p) => p.text_at < L.text_base + 0x1000 && p.text_at + p.text > L.text_base + 0x1000);
    if (ul && slide > 0.6) {
      const [py, ph] = where[ul.name], by = py + ((L.text_base + 0x1000 - ul.text_at) / ul.text) * ph;
      k.line(mapX - (nar ? 0 : 8), by, mapX + mapW + 6, by, 'bd-seg gap', g);
      k.text(mapX + mapW - 6, by - 4, nar ? '0x40001000' : 'ページの境目 0x40001000', 'bd-sub', { parent: g, size: 11, anchor: 'end' });
    }
    if (!nar && slide > 0.9) k.text(mapX - 8, y + 6, hex8(L.text_base + L.text_size), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'end' });
    const gy = y + 4;
    if (slide > 0.85) {
      k.rect(mapX, gy, mapW, 20, 'bd-seg gap', 3, g);
      k.text(mapX + mapW / 2, gy + 14, `空き ${bytes(L.data_base - L.text_base - L.text_size)}（ファイルに入らない）`, 'bd-sub', { parent: g, size: 11, anchor: 'middle', max: mapW - 8 });
    }
    const dy = gy + 26, dparts = [...pieces.filter((p) => p.data).map((p) => [p.name, p.data_at, p.data, 'data']), ['__sections', L.directory_at, L.end - L.directory_at, 'dir']];
    const dTotal = L.end - L.data_base, dmin = sh ? 14 : 22;
    let yy = dy;
    if (slide > 0.9) dparts.forEach(([nm, at2, size, cls]) => {
      const h = Math.max(dmin, ((dataH - 4) * size) / dTotal);
      k.rect(mapX, yy, mapW, h - 2, `bd-seg ${cls}`, 3, g);
      k.text(mapX + 8, yy + Math.min(h, 22) / 2 + 4, `${nar ? OBJ_SHORT[nm] || '目次' : nm === '__sections' ? '__sections（目次）' : nm}　${bytes(size)}`, 'bd-name', { parent: g, size: 11, max: mapW - 14 });
      if (!nar) k.text(mapX - 8, yy + 9, hex8(at2), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'end' });
      yy += h;
    });
    if (slide > 0.9 && !nar) k.text(mapX - 8, yy + 6, `${hex8(L.end)} _end`, 'bd-mono bd-blue', { parent: g, size: 11, anchor: 'end' });
    const rx = mapX + mapW + (nar ? 12 : 22), rw = PAD + W - rx;
    if (s === 1) {
      const a = REDUCED ? 1 : k.span(u, 0.6, 1);
      const lines = [['命令', `${hex8(L.text_base)} から`], ['命令の終わり', hex8(L.text_base + L.text_size)], ['データ', `${hex8(L.data_base)} から`], ['_end', hex8(L.end)], ['捨てた', dropped.map((n) => OBJ_SHORT[n]).join('・')]];
      lines.forEach(([t, v], i) => {
        const ly = top + 6 + i * (sh ? 34 : 50 * z);
        k.text(rx, ly + 10, t, 'bd-sub', { parent: g, size: 11.5, opacity: a });
        k.text(rx, ly + 28, v, 'bd-mono bd-strong', { parent: g, size: 12, max: rw, opacity: a });
      });
      return;
    }
    // step 3: a tick at each name the table holds, the table beside the map, and one sum
    const ents = (L.table || []).filter(([, n]) => n !== '__sections' && n !== '_end');
    const rh = Math.min(sh ? 17 : 28 * z, (k.h - top - 56) / ents.length);
    ents.forEach(([addr, n], i) => {
      const ly = top + 4 + i * rh, hit = n === 'ulib_print', a = REDUCED ? 1 : k.span(u, (i / ents.length) * 0.6, (i / ents.length) * 0.6 + 0.25);
      const piece = pieces.find((p) => addr >= p.text_at && addr < p.text_at + p.text);
      if (piece && where[piece.name]) {
        const [py, ph] = where[piece.name], ty2 = py + Math.min(ph - 3, ((addr - piece.text_at) / piece.text) * ph);
        k.line(mapX + mapW - 16, ty2, mapX + mapW, ty2, 'bd-pin', g, { opacity: a });
        if (hit) { k.path(`M${mapX + mapW},${ty2} C${mapX + mapW + 14},${ty2} ${rx - 16},${ly + rh / 2} ${rx - 2},${ly + rh / 2}`, 'bd-flow', g, { opacity: a }); k.circle(mapX + mapW - 8, ty2, 4, 'f-blue', g, { opacity: a }); }
      }
      if (hit) k.rect(rx - 2, ly, rw + 2, rh - 2, 'bd-row hit', 3, g, { opacity: a });
      k.text(rx + 4, ly + rh / 2 + 4, n, `bd-mono${hit ? ' bd-strong' : ''}`, { parent: g, size: 11, max: rw * (nar ? 0.5 : 0.58), opacity: a });
      k.text(PAD + W - 2, ly + rh / 2 + 4, nar ? hex(addr & 0xffff) : hex8(addr), 'bd-mono bd-blue', { parent: g, size: 11, anchor: 'end', opacity: a });
    });
    const ny = top + 8 + ents.length * rh, a = REDUCED ? 1 : k.span(u, 0.75, 1);
    if (ny + 30 < k.h) {
      k.text(rx, ny + 12, 'ulib の置き場 + 位置', 'bd-sub', { parent: g, size: 11, opacity: a, max: rw });
      k.text(rx, ny + 30, `${X.ulibAt} + ${X.printOff}`, 'bd-mono bd-teal', { parent: g, size: 11.5, max: rw, opacity: a });
      if (ny + 48 < k.h) k.text(rx, ny + 48, `= ${X.printAt}`, 'bd-mono bd-teal', { parent: g, size: 11.5, max: rw, opacity: a });
    }
  },

  // 5: the holes filled, bit by bit; then where all of them are in the program
  patch(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD, bw = Math.min(W, 600), bh = sh ? 16 : clamp(k.h * 0.042, 24, 40);
    const fill = REDUCED ? 1 : k.span(u, 0.3, 0.95);
    head(k, g, ['RELATIVE：差を下の 26 ビットへ', 'HI21 と LO11：番地を 2 つに分ける', 'WORD32：語をまるごと', `穴 ${V.patches} 個が命令とデータのどこにあるか`][s], z);
    const y0 = PAD + 34;
    const pair = (y, p, asm, fields) => {
      k.text(PAD, y + 10, `${hex8(p.at)}  ${asm}`, 'bd-mono bd-strong', { parent: g, size: 12.5 * z, max: W });
      k.text(PAD, y + 28, 'myas が書いた語', 'bd-sub', { parent: g, size: 11 });
      k.text(PAD + bw, y + 28, hex8(p.before), 'bd-mono bd-dim', { parent: g, size: 11.5, anchor: 'end' });
      bitRow(k, g, PAD, y + 34, bw, bh, p.before, fields('hole'), {});
      // the difference, on a little ruler of addresses: from the instruction to its target
      const ry = y + 34 + bh + 24, a = REDUCED ? 1 : k.span(u, 0, 0.3);
      const lo = Math.min(p.at, p.target), hi = Math.max(p.at, p.target), sx = (v) => PAD + 10 + ((v - lo) / (hi - lo || 1)) * (bw - 20);
      k.line(PAD + 10, ry, PAD + bw - 10, ry, 'axis', g, { opacity: a });
      k.arrow(sx(p.at), ry, sx(p.target), ry, 'bd-flow', g);
      k.text(sx(p.at), ry + 15, nar ? 'pc' : `pc ${hex8(p.at)}`, 'bd-sub', { parent: g, size: 11, anchor: 'start', opacity: a });
      k.text(sx(p.target), ry + 15, nar ? '飛び先' : `飛び先 ${hex8(p.target)}`, 'bd-sub', { parent: g, size: 11, anchor: 'end', opacity: a });
      k.text((sx(p.at) + sx(p.target)) / 2, ry - 6, `差 ${hex(p.target - p.at)}`, 'bd-mono bd-indigo', { parent: g, size: 12, anchor: 'middle', opacity: a });
      const y2 = ry + 26;
      k.text(PAD, y2 + 10, 'リンカが書いた語', 'bd-sub', { parent: g, size: 11 });
      k.text(PAD + bw, y2 + 10, hex8(p.after), 'bd-mono bd-teal', { parent: g, size: 11.5, anchor: 'end', opacity: fill });
      bitRow(k, g, PAD, y2 + 16, bw, bh, p.after, fields('filled'), { reveal: fill });
      return y2 + 16 + bh;
    };
    if (s === 0) {
      const y = pair(y0, P_START, 'call app_main', (c) => F_J(c));
      const room = k.h - y - 20;
      if (room > bh * 2 + 120) pair(y + 26, P_CALL, 'call ulib_print', (c) => F_J(c));
      else if (room > 24) k.text(PAD, y + 22, `call ulib_print（${hex8(P_CALL.at)}）：${hex8(P_CALL.before)} → ${hex8(P_CALL.after)}`, 'bd-mono bd-sub', { parent: g, size: 11.5, max: W });
      return;
    }
    if (s === 1) {
      const t = P_LUI.target, gapA = sh ? 40 : clamp(k.h * 0.16, 70, 150), gapB = sh ? 40 : clamp(k.h * 0.12, 66, 120);
      const yA = y0 + 18, yL = yA + bh + gapA, yD = yL + 16 + bh + gapB;
      // the halves of the address, down into the immediates: bits 31..11 move right by 11 into LUI, bits 10..0 stay
      const a = REDUCED ? 1 : k.span(u, 0.1, 0.5), cw = bw / 32, xb = (bit) => PAD + (31 - bit) * cw;
      k.path(`M${xb(31)},${yA + bh} L${xb(11) + cw},${yA + bh} L${xb(0) + cw},${yL + 16} L${xb(20)},${yL + 16} Z`, 'bd-funnel', g, { opacity: a });
      k.path(`M${xb(10)},${yA + bh} L${xb(0) + cw},${yA + bh} L${xb(0) + cw},${yD + 16} L${xb(10)},${yD + 16} Z`, 'bd-funnel lo', g, { opacity: a * 0.8 });
      k.text(PAD, y0 + 10, `sv_0 の番地 ${hex8(t)}`, 'bd-mono bd-strong', { parent: g, size: 12.5 * z });
      bitRow(k, g, PAD, yA, bw, bh, t, [['上 21 ビット', 31, 11, 'filled'], ['下 11 ビット', 10, 0, 'local']], { labels: true });
      [[P_LUI, 'lui r1, sv_0', `>> 11 = ${hex(t >>> 11)}`, yL], [P_ADDIS, 'addis r1, sv_0', `& 0x7ff = ${hex(t & 0x7ff)}`, yD]].forEach(([p, asm, how, y], j) => {
        k.text(PAD, y + 10, `${hex8(p.at)}  ${asm}`, 'bd-mono bd-strong', { parent: g, size: 12 * z, max: W * 0.6 });
        k.text(PAD + bw, y + 10, `${hex8(p.before)} → ${hex8(p.after)}`, `bd-mono ${p.before === p.after ? 'bd-dim' : 'bd-teal'}`, { parent: g, size: 11.5, anchor: 'end', opacity: fill });
        bitRow(k, g, PAD, y + 16, bw, bh, p.after, F_I(j ? 'local' : 'filled', how), { labels: true, reveal: fill });
      });
      const ny = yD + 16 + bh + 40;
      if (ny < k.h) k.text(PAD, ny, 'ADDIS の語は同じ：データは下 11 ビットが 0 の番地から', 'bd-sub', { parent: g, size: 11.5, max: W });
      return;
    }
    if (s === 2) {
      k.text(PAD, y0 + 10, `データ ${hex8(P_WORD.at)}：.word s_0, 6 の 1 語目`, 'bd-mono bd-strong', { parent: g, size: 12.5 * z, max: W });
      k.text(PAD, y0 + 28, 'myas が書いた語', 'bd-sub', { parent: g, size: 11 });
      bitRow(k, g, PAD, y0 + 34, bw, bh, P_WORD.before, [['32 ビットすべてが穴', 31, 0, 'hole']], { labels: true });
      k.text(PAD, y0 + 34 + bh + 40, 'リンカが書いた語', 'bd-sub', { parent: g, size: 11 });
      k.text(PAD + bw, y0 + 34 + bh + 40, hex8(P_WORD.after), 'bd-mono bd-teal', { parent: g, size: 11.5, anchor: 'end', opacity: fill });
      bitRow(k, g, PAD, y0 + 34 + bh + 46, bw, bh, P_WORD.after, [['', 31, 0, 'filled', true]], { reveal: fill });
      const d = CO.data || [], ty = y0 + 34 + bh * 2 + 76, rh = clamp((k.h - ty - 10) / 5, 14, 34 * z);
      k.text(PAD, ty, 'リンク後の count のデータ（先頭 4 語）', 'bd-sub', { parent: g, size: 11.5 });
      const what = [`"count " の文字の番地`, '長さ 6', '"coun"', '"t " と 0 埋め'];
      d.slice(0, 4).forEach(([off, before, after], j) => {
        const yy = ty + 8 + j * rh;
        if (yy + rh > k.h + 2) return;
        k.rect(PAD, yy, W, rh - 2, `bd-row${j === 0 ? ' hit' : j % 2 ? ' alt' : ''}`, 2, g);
        k.text(PAD + 6, yy + rh / 2 + 3, hex8(L.data_base + off), 'bd-mono bd-dim', { parent: g, size: 11 });
        k.text(PAD + (nar ? 92 : 120), yy + rh / 2 + 3, hex8(after), `bd-mono${j === 0 ? ' bd-teal' : ''}`, { parent: g, size: 11 });
        k.text(PAD + W - 6, yy + rh / 2 + 3, what[j], 'bd-sub', { parent: g, size: 11, anchor: 'end', max: W - (nar ? 182 : 220) });
      });
      // an arrow from the patched word to where it points: the fourth row is that address's first bytes
      return;
    }
    // every word of the linked text, a cell each; the patched ones coloured by kind; then the data
    const words = L.text_size / 4, cols = nar ? 36 : 54, rowsN = Math.ceil(words / cols);
    const legendH = sh ? 40 : 64, dataH = sh ? 26 : 40;
    const cw = W / cols, chh = clamp((k.h - y0 - legendH - dataH - 34) / rowsN, 3, 16);
    const COL = { RELATIVE: 'f-indigo', HI21: 'f-blue', LO11: 'f-sky', WORD32: 'f-teal' };
    const bounds = (L.pieces || []).map((p) => (p.text_at - L.text_base) / 4);
    k.rect(PAD, y0, W, rowsN * chh, 'soft', 2, g);
    // where each object's words begin
    bounds.forEach((b, j) => {
      const x = PAD + (b % cols) * cw, y = y0 + Math.floor(b / cols) * chh, name = OBJ_SHORT[(L.pieces || [])[j].name];
      k.line(x, y - 2, x, y + chh + 2, 'bd-tick', g);
      if (j !== 1 && chh >= 8) k.text(x + 3, y + chh + 12, name, 'bd-sub', { parent: g, size: 11 });
    });
    const show = REDUCED ? PATCHES.length : Math.ceil(k.span(u, 0, 0.8) * PATCHES.length);
    PATCHES.forEach((p, j) => {
      if (j >= show || p.section !== 0) return;
      const i = (p.at - L.text_base) / 4, x = PAD + (i % cols) * cw, y = y0 + Math.floor(i / cols) * chh;
      k.rect(x, y, Math.max(cw, 3), chh, COL[p.type], 0, g);
      if (p.before === p.after) k.rect(x - 2, y - 2, Math.max(cw, 3) + 4, chh + 4, 'bd-seg gap', 1, g);
    });
    const dy = y0 + rowsN * chh + 24, dw = (L.directory_at - L.data_base) / 4, dcw = Math.min(28, (W - 60) / dw);
    k.text(PAD, dy + 12, 'データ', 'bd-sub', { parent: g, size: 11 });
    for (let i = 0; i < dw; i++) k.rect(PAD + 50 + i * dcw, dy, dcw - 2, dataH - 16, 'bd-w data', 2, g);
    PATCHES.filter((p) => p.section === 1).forEach((p, j) => {
      const i = (p.at - L.data_base) / 4;
      if (PATCHES.indexOf(p) < show) k.rect(PAD + 50 + i * dcw, dy, dcw - 2, dataH - 16, 'f-teal', 2, g);
    });
    const counts = {};
    PATCHES.forEach((p) => { counts[p.type] = (counts[p.type] || 0) + 1; });
    const ly = dy + dataH;
    Object.entries(COL).forEach(([t, cls], j) => {
      const col = nar ? j % 2 : j, row = nar ? Math.floor(j / 2) : 0, cwid = W / (nar ? 2 : 4), xx = PAD + col * cwid, yy = ly + row * 18;
      k.rect(xx, yy - 9, 11, 11, cls, 2, g);
      k.text(xx + 16, yy, `${t} ${counts[t] || 0}`, 'bd-sub', { parent: g, size: 11.5, max: cwid - 20 });
    });
    const ny = ly + (nar ? 38 : 22);
    if (ny < k.h) k.text(PAD, ny, `点線：同じ値を書き直した ${V.same} 個。縦の線：部品の境目`, 'bd-sub', { parent: g, size: 11.5, max: W });
  },

  // 6: the header word by word; the section directory of a program that has one; the file on the disk
  file(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    head(k, g, [`count.mbin の先頭 36 バイト：9 語のヘッダー`, '9 語目：集めた区画の目次', `ディスクの上の /bin/count`][s], z);
    const y0 = PAD + 32;
    const fileBar = (y, parts, total, h, o = {}) => {
      let x = PAD;
      const free = W - 7 * parts.length, out = {};
      parts.forEach(([nm, size, cls]) => {
        const w = 7 + (free * size) / total;
        k.rect(x, y, w, h, `bd-seg ${cls}`, 0, g, { opacity: o.a });
        if (w > 70 && nm) k.text(x + 6, y + h / 2 + 4, `${nm} ${nf(size)}`, 'on-fill', { parent: g, size: 11, max: w - 10, opacity: o.a });
        out[cls] = [x, w];
        x += w;
      });
      return out;
    };
    if (s === 0) {
      const H = L.header || [], from = ["'MBIN'", `版 ${H[1]}`, '← __START__', '= ヘッダーの大きさ', `← ${V.liveObjs} 部品の命令`, `= 36 + ${nf(L.text_size)}`, `← データ ${nf(L.directory_at - L.data_base)} + 目次 12`, '', '区画なし'];
      const NM = ['magic', 'version', 'entry', 'text_offset', 'text_size', 'data_offset', 'data_size', 'bss_size', 'sections_offset'];
      const rh = clamp((k.h - y0 - (sh ? 60 : 120)) / 9, 15, 58);
      H.forEach((v, j) => {
        const y = y0 + j * rh, a = REDUCED ? 1 : k.span(u, j * 0.07, j * 0.07 + 0.12);
        k.rect(PAD, y, W, rh - 2, `bd-row${j === 2 ? ' hit' : j % 2 ? ' alt' : ''}`, 2, g, { opacity: a });
        k.text(PAD + 6, y + rh / 2 + 3, `+${j * 4}`, 'bd-mono bd-dim', { parent: g, size: 11, opacity: a });
        if (!nar) k.text(PAD + 40, y + rh / 2 + 3, be(v), 'bd-mono bd-dim', { parent: g, size: 11, opacity: a });
        k.text(PAD + (nar ? 36 : 140), y + rh / 2 + 3, NM[j], 'bd-mono', { parent: g, size: 11.5, opacity: a, max: nar ? 112 : 132 });
        k.text(PAD + (nar ? 156 : 282), y + rh / 2 + 3, j === 0 || j === 2 ? hex8(v) : nf(v), 'bd-mono bd-strong', { parent: g, size: 11.5, opacity: a });
        if (W > 360) k.text(PAD + W - 6, y + rh / 2 + 3, from[j], 'bd-sub', { parent: g, size: 11, anchor: 'end', opacity: a, max: W - (nar ? 240 : 370) });
      });
      const by = y0 + 9 * rh + 16;
      k.text(PAD, by - 2, `ファイルの並び（${nf(M.size)} バイト）`, 'bd-sub', { parent: g, size: 11.5 });
      fileBar(by + 6, [['ヘッダー', 36, 'header'], ['命令', L.text_size, 'text'], ['データ', L.data_size, 'data']], M.size, sh ? 20 : 46, { a: REDUCED ? 1 : k.span(u, 0.7, 1) });
      return;
    }
    if (s === 1) {
      // count has no directory; the Editor has one. Its header's ninth word leads to the directory at the end of its
      // data, and the directory's row leads to the annotation table just before it.
      const eh = M.editor.header, row = M.editor.rows[0], bh = sh ? 18 : 32 * z;
      k.text(PAD, y0 + 8, 'count.mbin：sections_offset = 0（区画が無い）', 'bd-mono bd-strong', { parent: g, size: 12 * z, max: W });
      fileBar(y0 + 16, [['', 36, 'header'], ['命令', L.text_size, 'text'], ['', L.data_size, 'data']], M.size, bh);
      const y1 = y0 + 16 + bh + (sh ? 26 : 50);
      k.text(PAD, y1, `editor.mbin：sections_offset = ${hex(eh[8])}`, 'bd-mono bd-strong', { parent: g, size: 12 * z, max: W });
      const total = 36 + eh[4] + eh[6], parts = fileBar(y1 + 8, [['', 36, 'header'], ['命令', eh[4], 'text'], ['', eh[6], 'data']], total, bh);
      // the end of the Editor's data, magnified: the last bytes of its own data, then @app's rows, then the directory
      const textVa = eh[2] & 0xfffff000, dataVa = textVa + ((eh[4] + 4095) & ~4095);
      const annOff = row[1] - dataVa, dirOff = eh[8] - eh[5], dirLen = eh[6] - dirOff, shown = 96;
      const zy = y1 + 8 + bh + (sh ? 30 : 58), zh = sh ? 28 : 54 * z, [dx, dw] = parts.data;
      k.path(`M${dx},${y1 + 8 + bh} L${PAD + 40},${zy} M${dx + dw},${y1 + 8 + bh} L${PAD + W},${zy}`, 'bd-edge', g);
      const zw = W - 40, unit = zw / (shown + row[2] + dirLen), x0 = PAD + 40;
      k.text(PAD, zy + zh / 2 + 4, '…', 'bd-sub', { parent: g, size: 13 });
      const zparts = [['データ', shown, 'data', `データの終わり（ここまで ${nf(annOff)} B）`], ['@app の表', row[2], 'relocs', `annotations ${nf(row[2])} B`], ['目次', dirLen, 'dir', `目次 ${nf(dirLen)} B`]];
      let x = x0;
      const at = {};
      zparts.forEach(([nm, size, cls, label], j) => {
        const w = size * unit;
        k.rect(x, zy, w - 2, zh, `bd-seg ${cls}`, 2, g);
        k.text(x + 6, zy + zh / 2 + 4, label, 'on-fill', { parent: g, size: 11, max: w - 10 });
        at[cls] = [x, w];
        x += w;
      });
      const a = REDUCED ? 1 : k.span(u, 0.1, 0.55), b2 = REDUCED ? 1 : k.span(u, 0.5, 0.95);
      const [hx, hw] = parts.header, [dirx, dirw] = at.dir, [annx, annw] = at.relocs;
      // the ninth word of the header, to the directory
      k.path(`M${hx + hw / 2},${y1 + 8 + bh} C${hx + hw / 2},${zy - 10} ${dirx + dirw / 2},${zy - 34} ${dirx + dirw / 2},${zy - 3}`, 'bd-flow', g, { opacity: a });
      k.text(hx + hw / 2 + 8, (y1 + 8 + bh + zy) / 2 + 8, `9 語目 = ${hex(eh[8])}`, 'bd-mono bd-blue', { parent: g, size: 11, opacity: a });
      // the directory's row, to the table it names
      k.path(`M${dirx + dirw / 2},${zy + zh + 3} C${dirx + dirw / 2},${zy + zh + 40} ${annx + annw / 2},${zy + zh + 40} ${annx + annw / 2},${zy + zh + 3}`, 'bd-flow', g, { opacity: b2 });
      const ty = zy + zh + (sh ? 50 : 70);
      k.text(PAD, ty, '目次の行（名前・始まり・大きさ）', 'bd-sub', { parent: g, size: 11.5, max: W, opacity: b2 });
      k.rect(PAD, ty + 8, W, sh ? 22 : 32, 'bd-row hit', 3, g, { opacity: b2 });
      k.text(PAD + 10, ty + 8 + (sh ? 15 : 21), `'${row[0]}'　${hex8(row[1])}　${nf(row[2])}`, 'bd-mono bd-strong', { parent: g, size: 12, max: W - 20, opacity: b2 });
      if (ty + 64 < k.h) k.text(PAD, ty + (sh ? 50 : 64), '起動のとき、OS はこの表から @app の行を探して登録する', 'bd-sub', { parent: g, size: 11.5, max: W, opacity: b2 });
      return;
    }
    // the disk: the blocks the image uses, the record, and block 6 with the file in it
    const rec = DK.entry || [], rows = DK.rows || [];
    const owner = {};
    rows.forEach((r) => { const n = Math.max(1, Math.ceil(r[3] / 65532)); for (let b = 0; b < n; b++) owner[r[2] + b] = r; });
    const last = Math.max(...Object.keys(owner).map(Number)), nb = last + 1, bw = W / nb, bsz = sh ? Math.min(bw - 2, 18) : clamp(k.h * 0.08, 30, 64);
    k.text(PAD, y0 + 8, nar ? `ブロック 0〜${last}` : `ディスクの先頭のブロック 0〜${last}（1 つ 64 KiB）`, 'bd-sub', { parent: g, size: 11.5 });
    for (let b = 0; b < nb; b++) {
      const x = PAD + b * bw, r = owner[b], hit = r && r[1] === 'count';
      const cls = b < 3 ? 'header' : r && r[4] & 1 ? 'dir' : hit ? 'text' : r ? 'soft' : 'zero';
      k.rect(x, y0 + 16, bw - 2, bsz, `bd-seg ${cls}${hit ? ' on' : ''}`, 2, g);
      if (bw > 22 && !nar) k.text(x + (bw - 2) / 2, y0 + 16 + bsz + 13, String(b), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'middle' });
    }
    const hitX = PAD + rec[2] * bw;
    if (!nar) k.text(hitX + (bw - 2) / 2, y0 + 16 + bsz + 30, 'count', 'bd-blue', { parent: g, size: 11.5, anchor: 'middle' });
    else k.text(PAD + W, y0 + 8, `count はブロック ${rec[2]}`, 'bd-blue', { parent: g, size: 11.5, anchor: 'end' });
    if (!nar) [['0・1・2', '目次と表', 0], ['3・4', '/bin・/apps', 3]].forEach(([n, t, b]) => k.text(PAD + b * bw, y0 + 16 + bsz + 30, t, 'bd-sub', { parent: g, size: 11 }));
    const ty = y0 + 16 + bsz + (sh ? 28 : 64), rh = sh ? 20 : clamp(k.h * 0.045, 24, 40);
    k.text(PAD, ty, `ブロック 1：記録の表の ${rec[0]} 番の行（32 バイト）`, 'bd-sub', { parent: g, size: 11.5, max: W });
    const fields = [['名前', 'count'], ['最初のブロック', String(rec[2])], ['大きさ', nf(rec[3])], ['印', String(rec[4])], ['親', `${rec[5]}（/bin）`]];
    const fw = W / fields.length;
    fields.forEach(([t, v], j) => {
      const x = PAD + j * fw;
      k.rect(x, ty + 8, fw - 3, rh * 1.8, `bd-row${j === 1 ? ' hit' : ''}`, 3, g);
      k.text(x + 6, ty + 8 + 14, t, 'bd-sub', { parent: g, size: 11, max: fw - 10 });
      k.text(x + 6, ty + 8 + rh * 1.8 - 6, v, 'bd-mono bd-strong', { parent: g, size: 12, max: fw - 10 });
    });
    if (!nar) k.path(`M${hitX + (bw - 2) / 2},${y0 + 16 + bsz + 34} L${PAD + fw * 1.5},${ty + 6}`, 'bd-edge', g);
    const by = ty + 8 + rh * 1.8 + (sh ? 30 : 70), bh = sh ? 30 : clamp(k.h * 0.12, 50, 110);
    k.text(PAD, by - 10, `ブロック ${rec[2]} の中（65,536 バイト）`, 'bd-sub', { parent: g, size: 11.5 });
    const drop = REDUCED ? 1 : k.span(u, 0, 0.7), fileW = Math.max(30, ((W - 22) * rec[3]) / 65536);
    k.rect(PAD, by, 20, bh, 'bd-seg header', 2, g);
    k.rect(PAD + 22, by, W - 22, bh, 'bd-seg zero', 2, g);
    k.text(PAD + W - 8, by + bh / 2 + 4, `残りは 0（${nf(V.blockRest)} B）`, 'bd-sub', { parent: g, size: 11, anchor: 'end' });
    const fy = k.lerp(by - 60, by, drop);
    k.rect(PAD + 22, fy, fileW, bh, 'bd-seg text', 2, g, { opacity: 0.35 + 0.65 * drop });
    if (by + bh + 18 < k.h) {
      k.text(PAD, by + bh + 16, '次 0', 'bd-sub', { parent: g, size: 11 });
      k.text(PAD + 30, by + bh + 16 + (nar ? 16 : 0), `count.mbin ${bytes(rec[3])}（ヘッダーから全部）`, 'bd-name', { parent: g, size: 11.5, max: W - 40 });
    }
  },

  // 7: who had the CPU from the Enter key to count's first instruction, and what the PROC_SPAWN syscall did
  spawn(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    const end = AF.yield || AF.main, back = AF.irq;
    head(k, g, [`Enter から count の 1 命令目まで ${nf(AF.main)} 命令`, 'PROC_SPAWN の中：開いて、丸ごと読む', `PROC_SPAWN の中：${V.loaderPct} がローダ`][s], z);
    const y0 = PAD + 40, sx = (i) => PAD + (W * i) / end;
    const lanes = [['コンポジタ', 'comp'], ['sh', 'sh'], ['カーネル（sh の syscall）', 'kern'], ['count', 'count']];
    const lh = sh ? 14 : 28 * z, lg = sh ? 14 : 26;
    const grow = s === 0 ? (REDUCED ? 1 : k.span(u, 0, 0.8)) : 1;
    const bands = [[KEY.compositor, R.sh_first, 0], [R.sh_first, SP.at, 1], [SP.at, back, 2], [back, AF.switch, 2], [AF.switch, AF.main, 3, 'kern'], [AF.main, end, 3]];
    lanes.forEach(([nm, cls], j) => { const y = y0 + j * (lh + lg); k.text(PAD, y - 4, nm, 'bd-sub', { parent: g, size: 11, max: W }); k.rect(PAD, y, W, lh, 'bd-seg idle', 2, g); });
    bands.forEach(([a, b, lane, cls]) => {
      if (a / end > grow) return;
      const y = y0 + lane * (lh + lg), x1 = sx(a), x2 = Math.max(x1 + 2, sx(Math.min(b, end * grow)));
      k.rect(x1, y, x2 - x1, lh, `bd-seg ${cls || lanes[lane][1]}`, 0, g);
    });
    // the moments the text names, under the lanes
    const marks = [[0, 'Enter'], [SP.at, 'syscall'], [AF.main, '1 命令目']];
    const baseY = y0 + 4 * (lh + lg) - lg;
    marks.forEach(([i, t], j) => {
      if (i / end > grow + 0.01) return;
      const x = sx(i);
      k.line(x, y0 - 12, x, baseY + 4, 'bd-pin', g);
      k.text(clamp(x, PAD + 22, PAD + W - 30), baseY + 18, t, 'bd-sub', { parent: g, size: 11, anchor: j === 0 ? 'start' : j === 2 ? 'end' : 'middle' });
    });
    (R.sh_reads || []).forEach((i) => { if (i / end <= grow) k.line(sx(i), y0 + lh + lg + 3, sx(i), y0 + lh + lg + lh - 3, 'bd-pin', g, { opacity: 0.6 }); });
    if (!sh && grow > 0.3) {
      if (sx(KEY.take_line[1]) - sx(KEY.compositor) > 3) k.text(sx(KEY.compositor) + 3, y0 + lh / 2 + 4, nar ? '' : 'キー → 描く', 'on-fill', { parent: g, size: 11, max: sx(R.sh_first) - sx(KEY.compositor) - 6 });
      if (grow > 0.5) k.text(sx(SP.at) + 6, y0 + 2 * (lh + lg) + lh / 2 + 4, `PROC_SPAWN ${nf(SP.len)} 命令`, 'on-fill', { parent: g, size: 11, max: sx(back) - sx(SP.at) - 10 });
    }
    const by = baseY + (sh ? 34 : 44);
    if (s === 0) {
      const calls = R.sh_calls || [], rh = Math.min(sh ? 14 : 24 * z, (k.h - by - 24) / (calls.length + 1.5));
      k.text(PAD, by, `sh：READ ${V.shReads} 回（1 字ずつ）のあと`, 'bd-sub', { parent: g, size: 11.5 });
      calls.forEach(([f, i], j) => {
        const y = by + 8 + j * rh, a = REDUCED ? 1 : k.span(u, 0.45 + j * 0.08, 0.55 + j * 0.08);
        k.text(PAD + 8 + j * (nar ? 8 : 16), y + rh - 5, `${j ? '└ ' : ''}${f}`, 'bd-mono', { parent: g, size: 11.5, opacity: a, max: W * 0.62 });
        k.text(PAD + W, y + rh - 5, nf(i), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'end', opacity: a });
      });
      const y = by + 8 + calls.length * rh;
      k.text(PAD + 8 + calls.length * (nar ? 8 : 16), y + rh - 5, `└ syscall（r1 = ${V.sysOsCall}、r5 = ${V.svcSpawn}）`, 'bd-mono bd-blue', { parent: g, size: 11.5, max: W - 40, opacity: REDUCED ? 1 : k.span(u, 0.9, 1) });
      k.text(PAD + W, y + rh - 5, nf(SP.at), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'end', opacity: REDUCED ? 1 : k.span(u, 0.9, 1) });
      return;
    }
    // the syscall to its own scale, its steps in order; the ones the step names, listed
    const syscall = SP.len, kx = (i) => PAD + (W * i) / syscall, kh = sh ? 22 : 38 * z, zoomY = by;
    k.path(`M${sx(SP.at)},${y0 + 2 * (lh + lg) + lh} L${PAD},${zoomY} M${sx(back)},${y0 + 2 * (lh + lg) + lh} L${PAD + W},${zoomY}`, 'bd-edge', g);
    const steps = [...(SP.around || []).filter((x) => !x[0].startsWith('__mlg') && x[0] !== 'console.spawn_file'), ...(SP.steps || [])].sort((a, b) => a[1] - b[1]);
    const NAME = { 'user_memory.copy_in': '写し入れ', 'console.open_executable': '開く', 'fs.seek': 'seek', 'heap.alloc': '取る', 'fs.read': '読む', 'loader.spawn_from_buffer': 'ローダ',
      'proc_stats.name_process': '名前', 'proc_args.set': '引数', 'console.output_of': '出力先', 'console.bind': 'つなぐ', 'user_memory.copy_out': '写し出し', 'HeapBlock.drop': '返す', 'FileHandle.drop': '閉じる' };
    const focus = s === 1 ? ['console.open_executable', 'fs.seek', 'heap.alloc', 'fs.read'] : ['loader.spawn_from_buffer', 'proc_args.set', 'console.bind', 'user_memory.copy_out'];
    k.rect(PAD, zoomY, W, kh, 'bd-seg kern', 2, g);
    steps.forEach(([f, a, b]) => {
      const on = focus.includes(f), w = Math.max(2, kx(b) - kx(a));
      k.rect(kx(a), zoomY, w, kh, `bd-seg ${f === 'loader.spawn_from_buffer' ? 'count' : on ? 'sh' : 'soft'}${on ? ' on' : ''}`, 0, g);
      if (w > 70) k.text(kx(a) + 6, zoomY + kh / 2 + 4, `${NAME[f] || f} ${nf(b - a)}`, 'on-fill', { parent: g, size: 11, max: w - 10 });
    });
    k.text(PAD, zoomY + kh + 16, `syscall の入口から iret まで ${nf(syscall)} 命令`, 'bd-sub', { parent: g, size: 11.5, max: W });
    if (s === 1) {
      // the first 40 thousand instructions magnified: where the file is found and read
      const zz = zoomY + kh + 30, lim = (stepOf(SP.steps, 'fs.read') || [0, 0, 1])[2], mx = (i) => PAD + (W * i) / lim, mh = sh ? 20 : 32 * z;
      k.path(`M${kx(0)},${zoomY + kh} L${PAD},${zz} M${kx(lim)},${zoomY + kh} L${PAD + W},${zz}`, 'bd-edge', g);
      k.rect(PAD, zz, W, mh, 'bd-seg kern', 2, g);
      steps.filter(([, a, b]) => b <= lim).forEach(([f, a, b]) => {
        const on = focus.includes(f), w = Math.max(2, mx(b) - mx(a));
        k.rect(mx(a), zz, w, mh, `bd-seg ${on ? 'sh on' : 'soft'}`, 0, g);
        if (w > 44) k.text(mx(a) + 4, zz + mh / 2 + 4, NAME[f] || f, 'on-fill', { parent: g, size: 11, max: w - 6 });
      });
      const list = sh ? [] : steps.filter(([f]) => focus.includes(f)), rh = Math.min(24 * z, (k.h - zz - mh - 20) / Math.max(1, list.length));
      list.forEach(([f, a, b], j) => {
        const y = zz + mh + 10 + j * rh, al = REDUCED ? 1 : k.span(u, j * 0.15, j * 0.15 + 0.3);
        if (y + rh > k.h + 2) return;
        k.text(PAD + 6, y + rh - 5, nar ? NAME[f] : `${NAME[f]}　${f}`, 'bd-mono', { parent: g, size: 11, max: W * 0.68, opacity: al });
        k.text(PAD + W - 6, y + rh - 5, `${nf(b - a)} 命令`, 'bd-mono bd-strong', { parent: g, size: 11, anchor: 'end', opacity: al });
      });
      return;
    }
    const list = sh ? [] : steps.filter(([f]) => focus.includes(f)), ly = zoomY + kh + 30, rh = Math.min(28 * z, (k.h - ly - 40) / Math.max(1, list.length));
    list.forEach(([f, a, b], j) => {
      const y = ly + j * rh, al = REDUCED ? 1 : k.span(u, j * 0.15, j * 0.15 + 0.3);
      k.rect(PAD, y, W, rh - 2, `bd-row${f === 'loader.spawn_from_buffer' ? ' hit' : j % 2 ? ' alt' : ''}`, 2, g, { opacity: al });
      k.text(PAD + 6, y + rh / 2 + 3, nar ? NAME[f] : `${NAME[f]}　${f}`, 'bd-mono', { parent: g, size: 11, max: W * 0.68, opacity: al });
      k.text(PAD + W - 6, y + rh / 2 + 3, `${nf(b - a)} 命令`, 'bd-mono bd-strong', { parent: g, size: 11, anchor: 'end', opacity: al });
    });
    const py = sh ? zoomY + kh + 34 : ly + list.length * rh + 18;
    if (py < k.h) k.text(PAD, py, `戻ってきた pid は ${V.pid}`, 'bd-teal', { parent: g, size: 12, opacity: REDUCED ? 1 : k.span(u, 0.7, 1) });
  },

  // 8: the header bytes into words; count's pages and the frames they got; the loader's instructions in time
  load(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    head(k, g, ['ヒープの中のファイルから、ヘッダーを 1 バイトずつ', '仮想の番地 → 取った物理ページ', `ローダの ${nf(loaderLen)} 命令を、起きた順に`][s], z);
    const y0 = PAD + 34;
    if (s === 0) {
      // the 32 header bytes, each word put together from 4 bytes by read_be32
      const H = L.header || [], NM = ['magic', 'version', 'entry', 'text_offset', 'text_size', 'data_offset', 'data_size', 'bss_size'];
      const rh = clamp((k.h - y0 - (sh ? 76 : 150)) / 8, 14, 42 * z), bwid = nar ? 22 : 30;
      const read = REDUCED ? 32 : Math.floor(k.span(u, 0, 0.75) * 32);
      NM.forEach((nm, j) => {
        const y = y0 + j * rh, bytesHex = be(H[j]).split(' ');
        bytesHex.forEach((b, i) => {
          const on = j * 4 + i < read, x = PAD + i * (bwid + 3);
          k.rect(x, y, bwid, rh - 3, `bd-w ${on ? (j === 2 ? 'filled' : 'text') : ''}`, 2, g);
          if (on) k.text(x + bwid / 2, y + rh / 2 + 3, b, 'bd-mono', { parent: g, size: 11, anchor: 'middle' });
        });
        const done = (j + 1) * 4 <= read, xx = PAD + 4 * (bwid + 3) + (nar ? 8 : 18);
        if (done) {
          k.text(xx, y + rh / 2 + 3, nm, 'bd-mono', { parent: g, size: 11.5, max: nar ? 96 : 140 });
          k.text(PAD + W - 6, y + rh / 2 + 3, j === 0 || j === 2 ? hex8(H[j]) : nf(H[j]), `bd-mono bd-strong${j === 2 ? ' bd-teal' : ''}`, { parent: g, size: 11.5, anchor: 'end' });
        }
      });
      const ty = y0 + 8 * rh + 12;
      k.text(PAD, ty, `read_be32 は 1 語に ${nf(V.readBe)} 命令。その前にディレクトリ ${nf(V.pdNew)}、カーネルの項 ${nf(V.pdCopy)}`, 'bd-sub', { parent: g, size: 11.5, max: W });
      const a = REDUCED ? 1 : k.span(u, 0.8, 1), two = k.width(X.logLine || '', 11, true) > W - 20, lh = two ? 44 : sh ? 30 : 44;
      k.rect(PAD, ty + 12, W, lh, 'bd-term', 6, g, { opacity: a });
      if (two) {
        const cut = (X.logLine || '').indexOf(', text_sz');
        k.text(PAD + 10, ty + 12 + 18, X.logLine.slice(0, cut + 1), 'bd-term-t', { parent: g, size: 11, max: W - 20, opacity: a });
        k.text(PAD + 10, ty + 12 + 35, X.logLine.slice(cut + 2), 'bd-term-t', { parent: g, size: 11, max: W - 20, opacity: a });
      } else k.text(PAD + 10, ty + 12 + lh / 2 + 4, X.logLine, 'bd-term-t', { parent: g, size: 11, max: W - 20, opacity: a });
      if (ty + 12 + lh + 20 < k.h) k.text(PAD, ty + 12 + lh + 20, `シリアルへのこの 1 行に ${nf(V.printf)} 命令`, 'bd-coral', { parent: g, size: 12, opacity: a });
      return;
    }
    if (s === 1) {
      // count's own view on the left, the frames in the order the loader took them on the right
      const pte = (v) => ({ frame: v & ~0xfff, flags: v & 0xfff });
      const T = (MEMR.ptes_text || []).map(pte), S = (MEMR.ptes_stack || []).map(pte);
      const flags = (f) => ['V', f & 2 ? 'W' : '', f & 4 ? 'X' : '', f & 8 ? 'U' : '', f & 16 ? 'A' : '', f & 32 ? 'D' : ''].filter(Boolean).join('・');
      const VA = [[0x40000000, '命令 1', T[0], 'text', '写した'], [0x40001000, '命令 2', T[1], 'text', '0 → 写した'], [0x40002000, 'データ', T[2], 'data', '0 → 写した'],
        [0x7fffc000, 'スタック 1', S[0], 'stack', '0'], [0x7fffd000, 'スタック 2', S[1], 'stack', '0'], [0x7fffe000, 'スタック 3', S[2], 'stack', '0'], [0x7ffff000, 'スタック 4', S[3], 'stack', '0']];
      const FR = [[MEMR.pd, 'ディレクトリ', 'table'], [T[0].frame, '命令 1', 'text'], [MEMR.pde_text & ~0xfff, '表', 'table'], [T[1].frame, '命令 2', 'text'], [T[2].frame, 'データ', 'data'],
        [S[0].frame, 'スタック 1', 'stack'], [MEMR.pde_stack & ~0xfff, '表', 'table'], [S[1].frame, 'スタック 2', 'stack'], [S[2].frame, 'スタック 3', 'stack'], [S[3].frame, 'スタック 4', 'stack']];
      const lw = nar ? W * 0.44 : W * 0.46, rx = PAD + W - (nar ? W * 0.38 : W * 0.36), rw = PAD + W - rx;
      const rhR = (k.h - y0 - 8) / FR.length, gapL = 18, rhL = (k.h - y0 - 8 - gapL) / VA.length;
      const taken = REDUCED ? FR.length : k.span(u, 0, 0.9) * FR.length;
      k.text(PAD, y0 - 6, '仮想（count から見た番地）', 'bd-sub', { parent: g, size: 11, max: lw });
      k.text(rx, y0 - 6, '物理（取った順）', 'bd-sub', { parent: g, size: 11, max: rw });
      const lY = (j) => y0 + 4 + j * rhL + (j >= 3 ? gapL : 0);
      VA.forEach(([va, what, p, cls, how], j) => {
        const y = lY(j), fi = FR.findIndex((f) => f[0] === p.frame), on = fi < taken;
        k.rect(PAD, y, lw, rhL - 3, `bd-seg ${on ? cls : 'soft'}`, 3, g, { opacity: on ? 1 : 0.5 });
        k.text(PAD + 6, y + Math.min(rhL - 3, 30) / 2 + 4, nar ? what : `${hex8(va)}　${what}`, 'bd-mono bd-strong', { parent: g, size: 11, max: lw - 12 });
        if (on && rhL > 36) k.text(PAD + 6, y + rhL - 9, `${how}・${flags(p.flags)}`, 'bd-sub', { parent: g, size: 11, max: lw - 12 });
        if (on) { const fy = y0 + 4 + fi * rhR + (rhR - 3) / 2; k.path(`M${PAD + lw},${y + (rhL - 3) / 2} C${PAD + lw + 30},${y + (rhL - 3) / 2} ${rx - 30},${fy} ${rx},${fy}`, 'bd-edge on', g); }
      });
      if (!nar) k.text(PAD + 6, lY(3) - 6, '…', 'bd-sub', { parent: g, size: 12 });
      FR.forEach(([fa, what, cls], j) => {
        const y = y0 + 4 + j * rhR, on = j < taken;
        k.rect(rx, y, rw, rhR - 3, `bd-seg ${on ? cls : 'soft'}`, 3, g, { opacity: on ? 1 : 0.4 });
        if (on) k.text(rx + 6, y + (rhR - 3) / 2 + 4, nar ? hex(fa) : `${hex(fa)}　${what}`, 'bd-mono', { parent: g, size: 11, max: rw - 10 });
      });
      return;
    }
    // the loader in time: each span coloured by what it did
    const t0 = LD.a, len = loaderLen, sx = (i) => PAD + (W * (i - t0)) / len, bh = sh ? 26 : 46 * z;
    const spans = [];
    spans.push([LD.new_pd, 'zerofill']);
    spans.push([LD.kernel_pd, 'table']);
    (LD.reads || []).forEach((r) => spans.push([r, 'header']));
    spans.push([LD.printf, 'kern']);
    (LD.segments || []).forEach((sg) => { sg.zero.forEach((r) => spans.push([r, 'zerofill'])); sg.copy.forEach((r) => spans.push([r, 'copy'])); });
    const grow = REDUCED ? 1 : k.span(u, 0, 0.7);
    k.rect(PAD, y0 + 4, W * grow, bh, 'bd-seg soft', 2, g);
    spans.forEach(([[a, b], cls]) => { if ((a - t0) / len <= grow) k.rect(sx(a), y0 + 4, Math.max(1.5, sx(Math.min(b, t0 + len * grow)) - sx(a)), bh, `bd-seg ${cls}`, 0, g); });
    // where each segment began
    const segs = LD.segments || [];
    segs.forEach((sg, j) => {
      if ((sg.a - t0) / len > grow) return;
      const next = segs[j + 1] ? sx(segs[j + 1].a) : PAD + W, label = { text: '命令', data: 'データ', stack: 'スタック' }[sg.what];
      k.line(sx(sg.a), y0, sx(sg.a), y0 + bh + 8, 'bd-pin', g);
      if (next - sx(sg.a) > k.width(label, 11) + 6) k.text(sx(sg.a) + 3, y0 + bh + 20, label, 'bd-sub', { parent: g, size: 11 });
    });
    const sum = (cls) => spans.filter((x) => x[1] === cls).reduce((a, [[p, q]]) => a + q - p, 0);
    const legend = [['zerofill', `0 で埋めた ${V.zeroed} 枚`, LD.zero_all], ['table', 'カーネルの項を写す', span(LD.kernel_pd)], ['kern', 'printf の 1 行', span(LD.printf)], ['header', 'ヘッダーを読む', sum('header')], ['copy', '中身を写す', LD.copy_all]];
    const ly = y0 + bh + (sh ? 30 : 44), rh = sh ? 16 : 24 * z;
    legend.forEach(([cls, t, n], j) => {
      const y = ly + j * rh, a = REDUCED ? 1 : k.span(u, 0.55 + j * 0.06, 0.65 + j * 0.06);
      k.rect(PAD, y - 10, 12, 12, `bd-seg ${cls}`, 2, g, { opacity: a });
      k.text(PAD + 18, y, t, 'bd-sub', { parent: g, size: 11.5, max: W * 0.5, opacity: a });
      k.text(PAD + W * 0.8, y, nf(n), 'bd-mono bd-strong', { parent: g, size: 11.5, anchor: 'end', opacity: a });
      k.text(PAD + W, y, pct(n, len), 'bd-mono bd-dim', { parent: g, size: 11, anchor: 'end', opacity: a });
    });
    // one page, zeroed and copied, to the same scale
    const cy = ly + legend.length * rh + (sh ? 10 : 24);
    if (cy + 90 < k.h) {
      const zeroOne = V.zeroOne, copyOne = LD.segments && LD.segments[0].copy[0] ? LD.segments[0].copy[0][1] - LD.segments[0].copy[0][0] : 0, ch = sh ? 14 : 22;
      k.text(PAD, cy, '4 KiB の 1 ページで比べると', 'h', { parent: g, size: 12 });
      [['0 で埋める（mem.write_word を 1,024 回）', zeroOne, 'zerofill'], ['写す（mem.copy_words）', copyOne, 'copy']].forEach(([t, n, cls], j) => {
        const y = cy + 24 + j * (ch + 30);
        k.text(PAD, y - 6, `${t}：${nf(n)} 命令`, 'bd-sub', { parent: g, size: 11.5, max: W });
        k.rect(PAD, y, Math.max(2, (W * n) / zeroOne), ch, `bd-seg ${cls}`, 2, g);
      });
    }
  },

  // 9: the first frame; the switch to count; the first instruction, the jump and the stack it left; the end
  first(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    head(k, g, ['count のカーネルスタックの上端に、最初の枠', 'sh が戻った直後のタイマーで、席 6 へ'.replace('6', V.slot), `${hex8(ENTRY)}：最初の 1 命令`, 'count が終わるまで'][s], z);
    const y0 = PAD + 34, FR = F.frame || {};
    if (s === 0) {
      const names = { 60: 'PC（iret が戻す）', 56: 'SR（iret が戻す）', 52: 'entry の lr', 48: 'entry の bp', 44: 'PC の写し', 40: 'SR の写し', 36: 'lr', 32: 'bp', 28: 'r0', 24: 'r1', 20: 'r2', 16: 'r3', 12: 'r4', 8: 'r5', 4: 'r6', 0: 'r7' };
      const val = { [FR.CPU_PC]: hex8(ENTRY), [FR.CPU_SR]: `${X.sr}（U・IE）` };
      const cw = nar ? W : W * 0.56, write = REDUCED ? 1 : k.span(u, 0, 0.8);
      if (sh) {
        // a short panel: the two words that matter and the other fourteen as one row
        const rows = [[60, val[60]], [56, val[56]], ['+0〜+52', '14 語とも 0']];
        rows.forEach(([off, v], j) => {
          const y = y0 + j * 36, hot = j < 2;
          k.rect(PAD, y, cw, 32, `bd-w ${hot ? 'filled' : 'text'}`, 3, g);
          k.text(PAD + 8, y + 20, typeof off === 'number' ? `+${off} ${names[off]}` : off, 'bd-sub', { parent: g, size: 11, max: cw * 0.6 });
          k.text(PAD + cw - 8, y + 20, v, 'bd-mono bd-strong', { parent: g, size: 11.5, anchor: 'end' });
        });
        k.text(PAD, y0 + 3 * 36 + 16, `席 ${V.slot}：Runnable、ユーザーの SP ${X.stackTop}`, 'bd-teal', { parent: g, size: 11.5, max: W });
        return;
      }
      const rh = Math.min(30 * z, (k.h - y0 - 30) / 16.5);
      for (let j = 0; j < 16; j++) {
        const off = 60 - j * 4, y = y0 + j * rh, hot = off === FR.CPU_PC || off === FR.CPU_SR, on = write >= (hot ? 0.6 : (j / 16) * 0.5);
        k.rect(PAD, y, cw, rh - 2, `bd-w ${hot && on ? 'filled' : on ? 'text' : ''}`, 2, g);
        k.text(PAD + 6, y + rh / 2 + 3, `+${off}`, 'bd-mono bd-dim', { parent: g, size: 11 });
        k.text(PAD + 42, y + rh / 2 + 3, names[off], 'bd-sub', { parent: g, size: 11, max: cw * 0.5 });
        k.text(PAD + cw - 6, y + rh / 2 + 3, on ? val[off] || '0' : '', `bd-mono${hot ? ' bd-strong' : ''}`, { parent: g, size: 11, anchor: 'end' });
      }
      // the two stacks: the kernel one holding the frame, the user one still empty
      const sx2 = PAD + cw + 26, sw = W - cw - 26, a = REDUCED ? 1 : k.span(u, 0.4, 1);
      const kh = 16 * rh;
      const colH = kh * 0.55, kw = sw * 0.44, ux = sx2 + sw * 0.54, uw = sw * 0.46;
      k.text(sx2, y0 + 8, 'カーネル', 'bd-sub', { parent: g, size: 11, max: kw, opacity: a });
      k.text(sx2, y0 + 24, `${nf(V.kstack)} B`, 'bd-mono', { parent: g, size: 11, max: kw, opacity: a });
      k.rect(sx2, y0 + 34, kw, colH, 'bd-card', 4, g, { opacity: a });
      k.rect(sx2, y0 + 34, kw, 18, 'bd-w filled', 3, g, { opacity: a });
      k.text(sx2 + 4, y0 + 47, '枠 64 B', 'bd-sub', { parent: g, size: 11, max: kw - 6, opacity: a });
      k.text(sx2 + 4, y0 + 34 + colH - 8, 'ヒープから', 'bd-sub', { parent: g, size: 11, max: kw - 6, opacity: a });
      k.text(ux, y0 + 8, 'ユーザー', 'bd-sub', { parent: g, size: 11, max: uw, opacity: a });
      k.text(ux, y0 + 24, '4 ページ・空', 'bd-mono', { parent: g, size: 11, max: uw, opacity: a });
      for (let p = 0; p < 4; p++) k.rect(ux, y0 + 34 + p * (colH / 4), uw, colH / 4 - 3, 'bd-seg stack', 3, g, { opacity: a });
      k.text(ux, y0 + 34 + colH + 16, `SP ${X.stackTop}`, 'bd-mono bd-blue', { parent: g, size: 11, max: uw, opacity: a });
      k.text(sx2, y0 + 34 + colH + 44, `席 ${V.slot}：Runnable`, 'bd-teal', { parent: g, size: 12, max: sw, opacity: a });
      k.text(sx2, y0 + 34 + colH + 64, '引数は積まない', 'bd-sub', { parent: g, size: 11, max: sw, opacity: a });
      return;
    }
    if (s === 1) {
      // the last instructions before count's first, to scale: the timer's handler on sh's thread, then on count's
      const a0 = SP.back, a1 = AF.main + Math.round((AF.main - SP.back) * 0.12), sx = (i) => PAD + (W * (i - a0)) / (a1 - a0), lh = sh ? 22 : clamp(k.h * 0.07, 30, 60);
      const segs = [[SP.back, AF.irq, 'kern'], [AF.irq, AF.switch, 'kern'], [AF.switch, AF.main, 'kern'], [AF.main, a1, 'count']];
      const grow = REDUCED ? 1 : k.span(u, 0, 0.75);
      segs.forEach(([a, b, cls], j) => { if ((a - a0) / (a1 - a0) <= grow) k.rect(sx(a), y0 + 18, Math.max(2, sx(Math.min(b, a0 + (a1 - a0) * grow)) - sx(a)), lh, `bd-seg ${cls}${j === 3 ? '' : j === 1 ? ' on' : ''}`, 0, g); });
      k.text(PAD, y0 + 10, nar ? 'sh の席' : 'sh の席のまま', 'bd-sub', { parent: g, size: 11 });
      k.text(sx(AF.switch) + 4, y0 + 10, `席 ${V.slot}（count）`, 'bd-sub', { parent: g, size: 11 });
      const marks = [[AF.irq, `${nf(AF.irq)}　sh に戻る＝タイマーと SSD の割り込み`], [AF.switch, `${nf(AF.switch)}　席 ${V.slot} の count を選んだ`], [AF.main, `${nf(AF.main)}　count の 1 命令目`]];
      marks.forEach(([i, t], j) => {
        if ((i - a0) / (a1 - a0) > grow + 0.01) return;
        const x = sx(i), y = y0 + 18 + lh + 20 + j * (sh ? 17 : 28);
        k.line(x, y0 + 14, x, y - 11, 'bd-pin', g);
        k.text(x > PAD + W * 0.55 ? x : x + 4, y, t, 'bd-mono', { parent: g, size: 11, anchor: x > PAD + W * 0.55 ? 'end' : 'start', max: W * 0.8 });
      });
      // the seats looked at, PDBR, and the registers after iret
      const sy = y0 + 18 + lh + 20 + 3 * (sh ? 17 : 28) + (sh ? 4 : 36), sw = (W - 12) / 2, shh = sh ? 34 : clamp(k.h * 0.12, 54, 100), a = REDUCED ? 1 : k.span(u, 0.4, 0.8);
      [[`席 ${R.threads.sh}　sh`, 'Running → Runnable', ''], [`席 ${R.threads.count}　count`, '見た 1 席目：Runnable ○', 'on']].forEach(([t, v, on], j) => {
        const x = PAD + j * (sw + 12);
        k.rect(x, sy, sw, shh, `bd-card ${on ? 'live' : ''}`, 6, g, { opacity: a });
        k.text(x + 8, sy + 17, t, 'bd-name', { parent: g, size: 12, max: sw - 16, opacity: a });
        if (shh > 40) k.text(x + 8, sy + shh - 12, v, 'bd-sub', { parent: g, size: 11.5, max: sw - 16, opacity: a });
      });
      const py = sy + shh + (sh ? 8 : 36), pw = (W - 16) / 3, ph = sh ? 36 : clamp(k.h * 0.1, 50, 84), b = REDUCED ? 1 : k.span(u, 0.75, 1);
      if (py + ph <= k.h) [['PDBR', `${hex((R.spaces || {}).sh)} → ${X.pd}`], ['PC', hex8(ENTRY)], ['SP', X.stackTop]].forEach(([n, v], j) => regBox(k, g, PAD + j * (pw + 8), py, pw, ph, n, v, { hot: true, a: b, size: nar ? 11 : 12 }));
      return;
    }
    if (s === 2) {
      // the program as it lies at 0x40000000, and the PC jumping from the call to app_main
      const lines = [...START_WORDS.map((w, j) => [ENTRY + 4 * j, w, START_ASM[j]]), ...WORDS.slice(0, 4).map((w, j) => [TABLE.app_main + 4 * j, w.w2, w.asm])];
      const lh = sh ? 14 : clamp((k.h - y0 - 180) / 8, 18, 30 * z), lw = nar ? W : W * 0.58, jump = REDUCED ? 1 : k.span(u, 0.15, 0.6);
      lines.forEach(([va, w, asm], j) => {
        const y = y0 + j * lh, cur = (j === 0 && jump < 1) || (j === 4 && jump >= 1);
        k.rect(PAD + 22, y, lw - 22, lh - 2, `bd-row${cur ? ' hit' : j === 1 ? ' alt' : ''}`, 2, g);
        k.text(PAD + 28, y + lh / 2 + 3, hex(va & 0xff, 2), 'bd-mono bd-dim', { parent: g, size: 11 });
        if (!nar || W > 330) k.text(PAD + 62, y + lh / 2 + 3, hex8(w).slice(2), 'bd-mono', { parent: g, size: 11 });
        k.text(PAD + (nar ? 136 : 146), y + lh / 2 + 3, asm, `bd-mono${j === 0 ? ' bd-strong' : ''}`, { parent: g, size: 11, max: lw - (nar ? 140 : 152) });
        if (j === 4) k.text(PAD + lw - 4, y - 3, 'app_main', 'bd-sub', { parent: g, size: 11, anchor: 'end' });
      });
      const py = y0 + (jump < 1 ? 0 : 4) * lh + lh / 2;
      k.text(PAD, py + 4, 'PC', 'bd-blue', { parent: g, size: 11 });
      k.path(`M${PAD + 22},${y0 + lh / 2} C${PAD - 8},${y0 + lh} ${PAD - 8},${y0 + 4 * lh} ${PAD + 22},${y0 + 4 * lh + lh / 2}`, 'bd-flow', g, { opacity: jump });
      k.text(PAD + lw + 6, y0 + lh + lh / 2 + 3, nar ? '' : '← LR', 'bd-teal', { parent: g, size: 11, opacity: jump });
      // the registers, and count's stack page as the machine held it
      let ry = y0 + 8 * lh + (sh ? 6 : 14);
      const rw = (W - 8) / 2, rh2 = sh ? 32 : 50 * z;
      [['PC', jump < 1 ? hex8(ENTRY) : hex8(TABLE.app_main)], ['LR', jump < 1 ? '0' : X.retAddr]].forEach(([n, v], j) => regBox(k, g, PAD + j * (rw + 8), ry, rw, rh2, n, v, { hot: true, size: 12 }));
      ry += rh2 + (sh ? 14 : 22);
      const keep = sh ? [TOP - 4] : [TOP - 4, TOP - 8, TOP - 12, TOP - 16], srh = Math.min(sh ? 18 : 26 * z, (k.h - ry - 12) / keep.length);
      k.text(PAD, ry, sh ? 'スタック（止めた機械から）' : 'count のスタック（止めた機械から読んだ）', 'bd-sub', { parent: g, size: 11.5, max: W });
      const what = { [TOP - 4]: 'lr：__START__ へ戻る所', [TOP - 8]: 'bp（最初は 0）', [TOP - 12]: 'i', [TOP - 16]: 'spin' };
      keep.forEach((va, j) => {
        const y = ry + 8 + j * srh, b = REDUCED ? 1 : k.span(u, 0.6 + j * 0.08, 0.7 + j * 0.08);
        if (y + srh > k.h + 2) return;
        k.rect(PAD, y, W, srh - 2, `bd-w ${j === 0 ? 'filled' : 'text'}`, 2, g, { opacity: b });
        k.text(PAD + 6, y + srh / 2 + 3, hex8(va), 'bd-mono bd-dim', { parent: g, size: 11, opacity: b });
        k.text(PAD + (nar ? 92 : 112), y + srh / 2 + 3, hex8(stackWord(va)), 'bd-mono bd-strong', { parent: g, size: 11, opacity: b });
        if (W > 300) k.text(PAD + W - 6, y + srh / 2 + 3, what[va], 'bd-sub', { parent: g, size: 11, anchor: 'end', max: W - (nar ? 180 : 210), opacity: b });
      });
      return;
    }
    // the end: the Terminal as it was, count's syscalls, and the three instructions after main
    const lines = LIFE.terminal || [], tw = nar ? W : Math.min(W * 0.58, 380 * z);
    const th = Math.min(k.h - y0 - (nar ? 70 : 10), (lines.length + 0.8) * (sh ? 13 : 24 * z)), lh = th / (lines.length + 0.6);
    const show = REDUCED ? lines.length : Math.ceil(k.span(u, 0, 0.85) * lines.length);
    k.rect(PAD, y0, tw, th, 'bd-term', 8, g);
    lines.forEach((l, j) => { if (j < show) k.text(PAD + 10, y0 + lh * (j + 0.95), l, l.startsWith('[pid') ? 'bd-term-t bd-strong' : j === 0 ? 'bd-term-d' : 'bd-term-t', { parent: g, size: clamp(lh * 0.78, 11, 14), max: tw - 20 }); });
    const cx = nar ? PAD : PAD + tw + 22, cy = nar ? y0 + th + 18 : y0 + 12, cw = nar ? W : W - tw - 22;
    const items = [['WRITE', V.nWrite], ['YIELD', V.nYield], [`EXIT（r5 = ${V.exitCode}）`, 1]];
    items.forEach(([t, n], j) => {
      const x = nar ? cx + j * (cw / 3) : cx, y = nar ? cy : cy + j * 52 * z;
      if (y + 12 > k.h) return;
      k.text(x, y, t, 'bd-sub', { parent: g, size: 11, max: nar ? cw / 3 - 6 : cw });
      k.text(x, y + 22, nf(n), 'bd-mono bd-strong', { parent: g, size: 16 * Math.min(1, z) });
    });
    if (!nar) {
      const ey = cy + 3 * 52 * z + 16;
      k.text(cx, ey, 'main が 0 を返したあと', 'bd-sub', { parent: g, size: 11.5, max: cw });
      START_ASM.slice(1).forEach((t, j) => k.text(cx + 8, ey + 22 + j * 22, t, 'bd-mono', { parent: g, size: 12, max: cw - 8 }));
      k.text(cx, ey + 22 + 3 * 22 + 14, `→ EXIT。sh が [pid ${V.pid} …] と書く`, 'bd-teal', { parent: g, size: 11.5, max: cw });
    }
  },

  // 10: what is in count.mbin's text, function by function; the loader's time; the programs that carry ulib
  why(k, g, s, u) {
    const z = zOf(k), nar = isNarrow(k), sh = isShort(k), W = k.w - 2 * PAD;
    head(k, g, `count.mbin の命令 ${nf(allText)} バイト：呼ばれうるのは ${nf(reach)}`, z);
    const y0 = PAD + 34;
    if (sh || nar) {
      // a short panel: the functions as one bar, reached or not
      const bh = 26, sx = (b) => (W * b) / allText;
      let x = PAD;
      FN.forEach(([, , , size, hit]) => { const w = sx(size); k.rect(x, y0, Math.max(0.8, w), bh, `bd-seg ${hit ? 'reach' : 'unreach'}`, 0, g); x += w; });
      [['reach', `呼ばれうる ${FN.filter((f) => f[4]).length} 個・${nf(reach)} B`], ['unreach', `呼ばれない ${V.unreachFns} 個・${nf(allText - reach)} B`]].forEach(([cls, t], j) => {
        const yy = y0 + bh + 18 + j * 18;
        k.rect(PAD, yy - 10, 12, 12, `bd-seg ${cls}`, 2, g);
        k.text(PAD + 18, yy, t, 'bd-sub', { parent: g, size: 11.5, max: W - 20 });
      });
      const y2 = y0 + bh + 62;
      k.text(PAD, y2, `ローダ：0 で埋める ${V.zeroPct}`, 'h', { parent: g, size: 12 });
      k.rect(PAD, y2 + 8, W, 20, 'bd-seg soft', 2, g);
      k.rect(PAD, y2 + 8, (W * LD.zero_all) / loaderLen, 20, 'bd-seg zerofill', 2, g);
      const y3 = y2 + 46;
      if (y3 + 30 < k.h) {
        k.text(PAD, y3, `/bin の ${V.binAll} つのうち ${V.binUlib} つが ulib を持つ`, 'bd-sub', { parent: g, size: 11.5, max: W });
        const progs = BIN.programs || [], bw2 = (W - (progs.length - 1) * 4) / progs.length;
        progs.forEach((p, j) => { const xx = PAD + j * (bw2 + 4), has = (BIN.with_ulib || []).includes(p); k.rect(xx, y3 + 8, bw2, 22, `bd-card ${has ? 'live' : ''}`, 4, g); k.text(xx + bw2 / 2, y3 + 23, p, 'bd-mono', { parent: g, size: 11, anchor: 'middle', max: bw2 - 4 }); });
      }
      return;
    }
    // every function as a bar to scale, in address order, grouped by object
    const rows = FN.length, rh = clamp((k.h - y0 - 150) / (rows + 5), 12, 22), maxB = Math.max(...FN.map((f) => f[3])), nameW = 210, barW = W - nameW - 60;
    let y = y0, prev = null;
    FN.forEach(([name, obj, at, size, hit], j) => {
      if (obj !== prev) { k.text(PAD, y + rh - 4, OBJ_SHORT[obj], 'bd-sub', { parent: g, size: 11 }); prev = obj; y += rh * 0.2; }
      const a = REDUCED ? 1 : k.span(u, (j / rows) * 0.6, (j / rows) * 0.6 + 0.2);
      k.text(PAD + 56, y + rh - 4, name.replace('__mlg_s_4_Text_c2_96__', 'Text<96>.'), `bd-mono${hit ? ' bd-strong' : ' bd-dim'}`, { parent: g, size: 11, max: nameW - 60, opacity: a });
      k.rect(PAD + nameW, y + 2, Math.max(2, (barW * size) / maxB), rh - 4, `bd-seg ${hit ? 'reach' : 'unreach'}`, 2, g, { opacity: a });
      k.text(PAD + nameW + Math.max(2, (barW * size) / maxB) + 6, y + rh - 4, nf(size), 'bd-mono bd-dim', { parent: g, size: 11, opacity: a });
      y += rh;
    });
    const ly = y + 14;
    [['reach', `count から呼ばれうる ${FN.filter((f) => f[4]).length} 個・${nf(reach)} B`], ['unreach', `一度も呼ばれない ${V.unreachFns} 個・${nf(allText - reach)} B`]].forEach(([cls, t], j) => {
      const xx = PAD + j * (W / 2);
      k.rect(xx, ly - 10, 12, 12, `bd-seg ${cls}`, 2, g);
      k.text(xx + 18, ly, t, 'bd-sub', { parent: g, size: 11.5, max: W / 2 - 22 });
    });
    const y2 = ly + 26, bh = 26;
    k.text(PAD, y2, `ローダの ${nf(loaderLen)} 命令のうち、0 で埋めるのが ${V.zeroPct}`, 'bd-sub', { parent: g, size: 11.5, max: W });
    k.rect(PAD, y2 + 8, W, bh, 'bd-seg soft', 2, g);
    k.rect(PAD, y2 + 8, (W * LD.zero_all) / loaderLen, bh, 'bd-seg zerofill', 2, g);
    const y3 = y2 + bh + 30;
    if (y3 + 34 < k.h) {
      k.text(PAD, y3, `/bin の ${V.binAll} つのうち ${V.binUlib} つが、それぞれ ulib の写しを持つ`, 'bd-sub', { parent: g, size: 11.5, max: W });
      const progs = BIN.programs || [], bw2 = Math.min(90, (W - (progs.length - 1) * 6) / progs.length);
      progs.forEach((p, j) => { const xx = PAD + j * (bw2 + 6), has = (BIN.with_ulib || []).includes(p); k.rect(xx, y3 + 8, bw2, 24, `bd-card ${has ? 'live' : ''}`, 5, g); k.text(xx + bw2 / 2, y3 + 24, p, 'bd-mono', { parent: g, size: 11, anchor: 'middle', max: bw2 - 6 }); });
    }
  },
};

// ---- the chapter: the course follows the step being read with these figures ----
course({
  V, X, FIGS, map: 'MyLinker', minText: 11,
  sources: [
    `組み立て：count を qa/runners/build_user_apps.py と同じ指定で build/course-sandbox/learn-build/ に組み立て直した（mlc ${V.nMlc} 回、myas ${V.nMyas} 回、mllinker 1 回）。できた count.mbin は build/user/count.mbin と${B.same_as_build ? '同じバイト列だった' : '違った'}。すべての .mobj を読み、リンクを Python でもう一度たどって、mllinker の出力とバイトごとに一致することを確かめた。`,
    `走らせた記録：tools/mkfs.py で作ったディスクで起動し、Terminal に count と打った 1 回（${(R.date || '').slice(0, 10)}）。Enter から count の最初の yield まではすべての呼び出しを、そのあと sh が次の行を待つまでは割り込みとスレッドの切り替えを、エミュレータが書き出した。count の表とページは、止めた機械から myemu の memory.read で読んだ。タイマーは実時間で鳴るので、命令の数や切り替わる所は走らせるたびに少し変わる。`,
    '作り方：python3 docs/atlas/pages/learn-build/record.py が組み立て、ディスク作り、記録、やってみるの実行をして data/chapter.json に書く。make atlas がページにする。',
  ],
});
