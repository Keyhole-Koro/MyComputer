// 第 11 章「コンパイラ」. The text and its code scroll on the left; the figure on the right stays and shows the step
// being read. Every figure is drawn from the recorded build (data/chapter.json): line 11 of count.mln,
// `while (i <= 10) {`, through mlc's tokens, tree, checks and assembly, and myas's words, holes and line rows.
// include: _course/course.js

// ---- the build, in the numbers the text quotes ----
const L11 = C.line, SRC = C.src, WD = C.words, MASM = C.masm, LAB = C.labelOff, LBL = C.labels, LNK = C.linked;
const TOK = L11.tokens;
const H8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(8, '0')}`);
const HX = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase()}`);
const SHX = (x) => (x == null ? '?' : x < 0 ? `−${HX(-x)}` : `+${HX(x)}`);
const condW = WD.filter((w) => w.off >= LAB.cond && w.off < LAB.body);
const backW = WD.find((w) => w.asm === `jmp ${LBL.cond}`);
const bodyW = WD.filter((w) => w.off >= LAB.body && w.off < backW.off);
const jgW = condW.find((w) => w.asm.startsWith('jg ')), jmpW = condW.find((w) => w.asm.startsWith('jmp '));
const callW = WD.find((w) => w.asm.startsWith('call ') && w.off > LAB.body);
const isAddr = (w, i) => w.asm === 'mov r3, bp' || (/^addis r3, -\d+$/.test(w.asm) && i > 0 && WD[i - 1].asm === 'mov r3, bp');
const isShuffle = (w) => /^(push|pop) r\d$/.test(w.asm);
const overhead = WD.filter((w, i) => isAddr(w, i) || isShuffle(w)).length;
const num = (rows, re) => { const r = rows.find(([, t]) => re.test(t)); return r ? Number(r[1].split(': ')[1]) : null; };
const INIT = num(C.tree.decl, /^Number: /), BOUND = num(C.tree.loop, /^Number: /);
const ITER = BOUND - INIT + 1, CHECKS = ITER + 1, JG_AT = condW.indexOf(jgW) + 1;
const relocOf = (t) => C.relocs.filter((r) => r.type === t).length;
const table = LNK.table.map((r) => ({ a: r.a, line: r.line }));
const rangeOf = (i) => [table[i].a, i + 1 < table.length ? table[i + 1].a : LNK.end];
const wordsOfLine = (ln) => table.reduce((n, r, i) => n + (r.line === ln ? (rangeOf(i)[1] - rangeOf(i)[0]) / 4 : 0), 0);
const lineAt = (off) => { const a = LNK.main + off; let ln = null; for (const r of table) if (r.a <= a) ln = r.line; return ln; };
const firstRow11 = table.find((r) => r.line === L11.no);
const ccCond = (key) => { const x = C.cc[key]; if (!x) return null; const i = x.lines.findIndex((l) => /^cmpl \$1[01],/.test(l)); return i < 0 ? null : x.lines.slice(i, i + 2); };
const short = (asm) => asm.replace(/b_L_while_(\w+)_1/, '_$1_1');
// the source line a piece of text is on, and the words a row of the line table covers
const lineOf = (text) => SRC.first + SRC.lines.findIndex((l) => l.includes(text));
const LN_I = lineOf('i32 i ='), LN_SPIN = lineOf('i32 spin'), ROW_WORDS = (ln) => { const i = table.findIndex((r) => r.line === ln); return i < 0 ? 0 : (rangeOf(i)[1] - rangeOf(i)[0]) / 4; };
const V = {
  chars: L11.text.length, indent: L11.text.length - L11.text.trimStart().length, lineTokens: TOK.length, condIns: condW.length,
  mainLines: SRC.lines.length, fileBytes: SRC.bytes, fileTokens: C.tokens.count, treeLines: C.tree.lines,
  masmIns: MASM.filter((m) => m.k === 'instr').length, mainWords: WD.length, textBytes: C.objSize.text, firstTokNo: L11.firstToken + 1,
  iCol: TOK.find((t) => t.kind === 'IDENTIFIER').col, chain: C.chain.down.length, bodyStmts: C.tree.body.length, passes: C.passes.length,
  frameBytes: Number((WD.find((w) => /^addis sp, -\d+$/.test(w.asm)) || { asm: 'x -0' }).asm.split('-')[1]),
  bodyWords: bodyW.length, sv0Len: C.dataWords[1], jgWords: (jgW.to - jgW.off) / 4,
  relocs: C.relocs.length, relocCalls: relocOf('RELATIVE'), relocStr: relocOf('HI21') + relocOf('LO11'), relocData: relocOf('WORD32'),
  line11Words: wordsOfLine(L11.no), strayWords: wordsOfLine(L11.no) - condW.length, overhead, overheadPct: pct(overhead, WD.length),
  checks: CHECKS, checkIns: ITER * condW.length + JG_AT, iter: ITER, jgAt: JG_AT,
  gcc0Main: C.cc['gcc -O0'] && C.cc['gcc -O0'].count, gcc2Main: C.cc['gcc -O2'] && C.cc['gcc -O2'].count, clang2Main: C.cc['clang -O2'] && C.cc['clang -O2'].count,
};
const CODES = C.codes;
const X = {
  iWords: C.lexer.words.filter(([w]) => w[0] === 'i').map(([w]) => w).join('、'),
  ltOps: C.lexer.ops.filter(([o]) => o[0] === '<').map(([o]) => o).join('、'),
  eUndef: CODES.UNDEFINED_IDENTIFIER, eOperands: CODES.INVALID_BINARY_OPERANDS, eMoveLoop: CODES.MOVE_IN_LOOP,
  jumps: C.isa.jumps.filter((j) => j !== 'jmp').join('・'),
  condOff: HX(LAB.cond), bodyOff: HX(LAB.body), endOff: HX(LAB.end),
  wCmp: H8(condW.find((w) => w.asm.startsWith('cmp ')).w), wAddis: H8(condW.find((w) => w.asm.startsWith('addis ')).w),
  jgAt: HX(jgW.off), jgDist: SHX(jgW.to - jgW.off), jmpAt: HX(jmpW.off), jmpDist: SHX(jmpW.to - jmpW.off),
  backAt: HX(backW.off), backDist: SHX(backW.to - backW.off), callAt: HX(callW.off), wCallLinked: H8(callW.lw),
  mainAt: H8(LNK.main), line11At: H8(firstRow11 && firstRow11.a),
  gimple: (C.ir.gimple || [''])[0], irPhi: (C.ir['llvm -O2'] || [''])[0], irCmp0: (C.ir['llvm -O0'] || ['', ''])[1], irCmp2: (C.ir['llvm -O2'] || ['', '', ''])[2],
};

// ---- the parts the figures share ----
const lay = (k) => { const narrow = k.w < 560, pad = narrow ? 12 : 22; return { narrow, short: k.h < 440, pad, W: k.w - 2 * pad }; };
const head = (k, g, x, y, s, size = 14, max) => k.text(x, y, s, 'h', { parent: g, size, max });
const KW = new Set(['WHILE', 'IF', 'RETURN', 'I32', 'EXPORT', 'NAMESPACE', 'IMPORT', 'FROM']);
const KIND_CLS = (kind) => (kind === 'IDENTIFIER' ? 'id' : kind === 'NUMBER' ? 'num' : KW.has(kind) ? 'kw' : 'pun');
const showCh = (c) => (c === ' ' ? '·' : c);
const TYPES = { i: 'i32', ten: 'i32', lte: 'bool' };
const appear = (k, u, a, b) => (REDUCED ? 1 : k.span(u, a, b));
// a token chip: its kind above and its value under it when tall enough, else only the value
function chip(k, g, x, y, w, h, t, o = {}) {
  const cls = KIND_CLS(t.kind), op = o.opacity;
  k.rect(x, y, w, h, `cm-tok ${cls}${o.on ? ' on' : ''}${o.dim ? ' dim' : ''}`, 6, g, { opacity: op });
  if (h >= 40) {
    k.text(x + w / 2, y + 14, t.kind, 'cm-kind', { parent: g, anchor: 'middle', size: 11, max: w - 6, opacity: op });
    k.text(x + w / 2, y + h - (h >= 56 ? 22 : 9), t.v, 'mono cm-tokv', { parent: g, anchor: 'middle', size: h >= 56 ? 17 : 14, max: w - 6, opacity: op });
    if (h >= 56) k.text(x + w / 2, y + h - 6, `${L11.no}:${t.col}`, 'cm-col', { parent: g, anchor: 'middle', size: 11, opacity: op });
  } else {
    k.text(x + w / 2, y + h / 2 + 5, t.v, 'mono cm-tokv', { parent: g, anchor: 'middle', size: 13, max: w - 4, opacity: op });
  }
}
// the subtree of line 11 as the dump has it: While(Binary: LTE(Identifier: i, Number: 10), Block)
const TREE = [
  { id: 'while', text: 'While', s: 'While' }, { id: 'lte', text: 'Binary: LTE', s: 'LTE', up: 'while' }, { id: 'i', text: 'Identifier: i', s: 'i', up: 'lte' },
  { id: 'ten', text: 'Number: 10', s: '10', up: 'lte' }, { id: 'block', text: 'Block', s: 'Block', up: 'while' },
];
function treePos(A) {
  // the bottom row (LTE's two children) takes the whole width: Block has no children drawn
  const gap = 8, lw = (A.w - gap) * 0.55, bw = (A.w - gap) * 0.45, cw = (A.w - gap) / 2;
  const ys = [A.y, A.y + A.dy, A.y + 2 * A.dy];
  return {
    while: { x: A.x + A.w / 2 - lw / 2, y: ys[0], w: lw, h: A.nh },
    lte: { x: A.x, y: ys[1], w: lw, h: A.nh }, block: { x: A.x + lw + gap, y: ys[1], w: bw, h: A.nh },
    i: { x: A.x, y: ys[2], w: cw, h: A.nh }, ten: { x: A.x + cw + gap, y: ys[2], w: cw, h: A.nh },
  };
}
// A: { x, y, w, nh (node height), dy (row step) }; o: shown, ghost, on, label (short labels), types, blockNote, fade
function drawTree(k, g, A, o = {}) {
  const P = treePos(A), shown = o.shown || (() => true), size = clamp(A.nh * 0.46, 11, 14);
  for (const n of TREE) {
    if (!n.up || !shown(n.id) || !shown(n.up)) continue;
    const a = P[n.up], b = P[n.id], m = (a.y + a.h + b.y) / 2;
    k.path(`M${a.x + a.w / 2},${a.y + a.h} C${a.x + a.w / 2},${m} ${b.x + b.w / 2},${m} ${b.x + b.w / 2},${b.y}`, `cm-edge${o.on && o.on(n.id) ? ' on' : ''}`, g);
  }
  for (const n of TREE) {
    const p = P[n.id];
    if (!shown(n.id)) { if (!o.ghost || o.ghost(n.id)) k.rect(p.x, p.y, p.w, p.h, 'cm-nd ghost', 7, g); continue; }
    const op = o.fade ? o.fade(n.id) : null;
    k.rect(p.x, p.y, p.w, p.h, `cm-nd${o.on && o.on(n.id) ? ' on' : ''}${n.id === 'block' ? ' body' : ''}`, 7, g, { opacity: op });
    const label = (o.label === 'short' ? n.s : n.text) + (n.id === 'block' && o.blockNote ? `（${o.blockNote}）` : '');
    const t = o.types && o.types(n.id), tw = t ? k.width(t.text, 12, true) + 10 : 0;
    k.text(p.x + 8, p.y + p.h / 2 + size * 0.36, label, 'mono cm-node', { parent: g, size, max: p.w - 12 - tw, opacity: op });
    // the type the checker gave the node, inside it at the right
    if (t) k.text(p.x + p.w - 6, p.y + p.h / 2 + size * 0.36, t.text, 'mono cm-type', { parent: g, size: 12, anchor: 'end', opacity: t.a });
  }
  return P;
}
// one line of assembly: a comment dim, a label in indigo, an instruction indented
function asmLine(k, g, x, y, w, m, size, o = {}) {
  const cls = m.k === 'comment' ? 'mono cm-cmt' : m.k === 'label' ? 'mono cm-asm lab' : m.k === 'dir' ? 'mono cm-asm dim' : `mono cm-asm${o.waste ? ' waste' : ''}`;
  const ind = m.k === 'instr' ? size * 1.1 : 0;
  if (o.hl) k.rect(x - 4, y - size * 1.0, w + 8, size * 1.38, `cm-line ${o.hl}`, 3, g, { opacity: o.opacity });
  return k.text(x + ind, y, m.t, cls, { parent: g, size: m.k === 'comment' ? Math.max(11, size - 1) : size, max: w - ind, opacity: o.opacity });
}
// a word as a bar of 32 bits, each field as wide as its bits, its value written in it
function wordBar(k, g, x, y, w, h, word, o = {}) {
  const bit = w / 32;
  for (const [kind, hi, lo, , name] of word.fields) {
    const fx = x + (31 - hi) * bit, fw = (hi - lo + 1) * bit, hole = o.hole && kind === 'off';
    k.rect(fx, y, fw, h, `cm-field ${hole ? 'hole' : kind}`, 2, g, { opacity: o.opacity });
    const say = kind === 'off' ? (hole ? '穴（0）' : SHX(Number(name))) : kind === 'pad' ? '' : name;
    if (say && fw > 16) k.text(fx + fw / 2, y + h / 2 + 4.5, say, 'mono cm-field-v', { parent: g, anchor: 'middle', size: 11, max: fw - 4, opacity: o.opacity });
  }
}
// a register: its name, and its value (Japanese in the sans face, numbers in mono)
function regBox(k, g, x, y, w, h, name, value, on) {
  k.rect(x, y, w, h, `cm-reg${on ? ' on' : ''}`, 6, g);
  k.text(x + 8, y + h / 2 + 5, name, 'cm-reg-n', { parent: g, size: 12 });
  k.text(x + w - 8, y + h / 2 + 5, value, /[^\x00-\x7f]/.test(value) ? 'cm-reg-s' : 'cm-reg-v', { parent: g, size: 13, anchor: 'end', max: w - 36 });
}
// steps through n items as u goes 0 → 1
const through = (k, u, n, a = 0.05, b = 0.9) => { const f = REDUCED ? n : k.span(u, a, b) * n; return { done: Math.min(n, Math.floor(f)), part: f - Math.floor(f) }; };

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // 1. the program and its line 11; the line as each stage has it; the whole file against the line
  pipe(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    if (s === 0) {
      head(k, g, pad, pad + 14, `count.mln の main（${SRC.first}〜${SRC.first + SRC.lines.length - 1} 行目）`, 14, W);
      const n = SRC.lines.length, rh = Math.min(40, (k.h - pad - 40) / (n + 0.3)), size = clamp(rh * 0.46, 11, 16), lit = appear(k, u, 0.1, 0.6);
      SRC.lines.forEach((t, j) => {
        const ln = SRC.first + j, y = pad + 28 + j * rh, on = ln === L11.no;
        if (on) k.rect(pad, y, W, rh - 2, 'cm-src on', 5, g, { opacity: lit });
        k.text(pad + 8, y + rh / 2 + size * 0.36, String(ln), 'cm-ln', { parent: g, size: Math.max(11, size - 2) });
        k.text(pad + 26 + size * 1.2, y + rh / 2 + size * 0.36, t, `mono cm-srct${on ? ' on' : ''}`, { parent: g, size, max: W - 40 - size });
      });
      if (!L.narrow) {
        const y = pad + 28 + (L11.no - SRC.first) * rh + rh / 2 + 5;
        k.text(pad + W - 10, y, `${V.chars} 文字`, 'callout', { parent: g, size: 13, anchor: 'end', opacity: lit });
      }
      return;
    }
    const STAGES = [['文字', 'mlc', 'load_source'], ['トークン', 'mlc', 'lexer'], ['木', 'mlc', 'parser・書き換え・確かめ'], ['命令', 'mlc', 'code generator'], ['語', 'myas', 'myas']];
    const MANY = [`${V.chars} 文字`, `${V.lineTokens} 個`, `${TREE.length} 節`, `${V.condIns} 行`, `${V.condIns} 語`];
    const COUNTS = [[V.fileBytes, V.chars, 'バイト', '文字'], [V.fileTokens, V.lineTokens, '個', '個'], [V.treeLines, TREE.length, '行', '行'], [V.masmIns, V.condIns, '行', '行'], [V.mainWords, V.condIns, '語', '語']];
    head(k, g, pad, pad + 14, s === 1 ? '11 行目が、段ごとにとる形' : 'count.mln 全体と、そのうちの 11 行目', 14, W);
    const top = pad + 26, sh = (k.h - top - 6) / STAGES.length, lw = L.narrow ? 58 : 108, cx = pad + lw + 6, cw = W - lw - 12;
    const shown = s === 1 ? (REDUCED ? 5 : Math.min(5, 1 + Math.floor(k.span(u, 0, 0.9) * 5))) : 5;
    STAGES.forEach(([name, tool, who], j) => {
      const y = top + j * sh, on = j < shown, bh = sh - 6, cur = s === 1 && j === shown - 1;
      k.rect(pad, y, W, bh, `cm-stage${cur ? ' on' : ''}`, 8, g, { opacity: on ? 1 : 0.35 });
      k.text(pad + 9, y + Math.min(20, bh * 0.45), name, 'cm-stage-n', { parent: g, size: L.narrow ? 13 : 14 });
      k.text(pad + 9, y + Math.min(38, bh * 0.82), tool, 'cm-tool', { parent: g, size: 11.5 });
      if (!L.narrow && bh > 64) k.text(pad + 9, y + 56, who, 'cm-sub', { parent: g, size: 11, max: lw - 6 });
      if (!on) return;
      if (s === 1 && !L.narrow && bh > 80) k.text(pad + 9, y + bh - 10, MANY[j], 'callout', { parent: g, size: 12.5 });
      const iy = y + 6, ih = bh - 12;
      if (s === 2) {
        const [all, mine, unit, unit2] = COUNTS[j], grow = appear(k, u, 0.05 + j * 0.08, 0.45 + j * 0.08), bby = iy + ih / 2;
        k.rect(cx, bby, cw * grow, 12, 'cm-bar', 3, g);
        k.rect(cx, bby, Math.max(3, cw * (mine / all)) * grow, 12, 'cm-bar mlc', 3, g);
        k.text(cx, bby - 6, `全体 ${nf(all)} ${unit}`, 'cm-sub', { parent: g, size: 11 });
        k.text(cx + cw, bby - 6, `11 行目 ${nf(mine)} ${unit2}`, 'callout', { parent: g, size: 12, anchor: 'end' });
        return;
      }
      if (j === 0) {
        const n = L11.text.length, cell = Math.min(26, cw / n), ch = Math.min(ih, cell * 1.25);
        [...L11.text].forEach((c, i) => {
          k.rect(cx + i * cell, iy + (ih - ch) / 2, cell - 1.5, ch, `cm-cell${c === ' ' ? ' sp' : ''}`, 2, g);
          k.text(cx + i * cell + (cell - 1.5) / 2, iy + ih / 2 + 4.5, showCh(c), 'mono cm-ch', { parent: g, anchor: 'middle', size: clamp(cell * 0.62, 11, 15) });
        });
      } else if (j === 1) {
        const gap = 4, w = (cw - 6 * gap) / 7, h = Math.min(ih, L.narrow ? 30 : 48);
        TOK.forEach((t, i) => chip(k, g, cx + i * (w + gap), iy + (ih - h) / 2, w, h, t));
      } else if (j === 2) {
        if (L.narrow || ih < 70) k.text(cx, iy + ih / 2 + 5, 'While(LTE(i, 10), Block)', 'cm-mono', { parent: g, size: 12, max: cw });
        else drawTree(k, g, { x: cx, y: iy + 2, w: Math.min(cw, 400), nh: clamp(ih / 3.8, 18, 26), dy: (ih - 2) / 2.9 });
      } else {
        const items = condW.map((w) => (j === 3 ? short(w.asm) : H8(w.w)));
        if (L.narrow) {
          const cwid = cw / items.length;
          items.forEach((t, i) => {
            k.rect(cx + i * cwid, iy + (ih - 26) / 2, cwid - 2, 26, 'cm-box', 3, g);
            k.text(cx + i * cwid + (cwid - 2) / 2, iy + ih / 2 + 4, j === 3 ? t.split(' ')[0] : t.slice(2, 6), 'cm-mono', { parent: g, size: 11, anchor: 'middle', max: cwid - 3 });
          });
        } else {
          const cols = 3, cwid = cw / cols, rh = Math.min(ih / 3, 24), size = clamp(rh * 0.6, 11, 14);
          items.forEach((t, i) => k.text(cx + (i % cols) * cwid, iy + Math.floor(i / cols) * rh + rh * 0.78 + (ih - 3 * rh) / 2, t, j === 3 ? 'mono cm-asm' : 'mono cm-hex', { parent: g, size, max: cwid - 8 }));
        }
      }
    });
    if (s === 1 && L.narrow && shown === 5) k.text(pad + W, pad + 14, '語は上 4 桁', 'cm-sub', { parent: g, size: 11, anchor: 'end' });
  },

  // 2. the lexer's eye over the 21 characters, the order it tries things in, the tables it reads, the tokens it cuts
  lex(k, g, s, u) {
    const L = lay(k), { pad, W } = L, n = L11.text.length;
    const cell = Math.min(30, W / n), cy = pad + 40, chH = cell * 1.28;
    head(k, g, pad, pad + 14, s === 0 ? `トークンの鎖（9〜11 行目）。全部で ${nf(V.fileTokens)} 個と EOT` : `11 行目の ${n} 文字を左から`, 14, W);
    // what each step reads: spaces are read too, and dropped
    const spans = [];
    let col = 1;
    TOK.forEach((t, i) => { if (t.col > col) spans.push([col, t.col - 1, null]); spans.push([t.col, t.col + t.len - 1, i]); col = t.col + t.len; });
    const STEP = [null, [0], [1, 2], [3, 4, 5, 6]][s], FOCUS = [null, 0, 2, 3][s];
    const a = s === 0 ? spans.length : spans.findIndex(([, , ti]) => ti === STEP[0]) - (s === 1 ? 1 : 0);
    const b = s === 0 ? spans.length - 1 : spans.findIndex(([, , ti]) => ti === STEP[STEP.length - 1]);
    const mine = spans.slice(Math.max(0, a), b + 1), pr = through(k, u, mine.length, 0.05, 0.7);
    const read = s === 0 ? spans.length : Math.max(0, a) + pr.done, cur = s && pr.done < mine.length ? mine[pr.done] : null;
    [...L11.text].forEach((c, i) => {
      const x = pad + i * cell, at = spans.findIndex(([p, q]) => i + 1 >= p && i + 1 <= q), eating = cur && i + 1 >= cur[0] && i + 1 <= cur[1];
      k.rect(x, cy, cell - 2, chH, `cm-cell${c === ' ' ? ' sp' : ''}${eating ? ' eat' : at < read && s ? ' done' : ''}`, 3, g);
      k.text(x + (cell - 2) / 2, cy + chH / 2 + 5, showCh(c), 'mono cm-ch', { parent: g, anchor: 'middle', size: clamp(cell * 0.6, 11, 17), opacity: at < read && s && !eating ? 0.5 : 1 });
    });
    for (const t of TOK) k.text(pad + (t.col - 1) * cell + (cell - 2) / 2, cy + chH + 13, String(t.col), 'cm-col', { parent: g, anchor: 'middle', size: 11 });
    if (cur) { const x = pad + (cur[0] - 1) * cell + (cell - 2) / 2; k.path(`M${x - 6},${cy - 11} L${x + 6},${cy - 11} L${x},${cy - 2} Z`, 'cm-cursor', g); }
    const y0 = cy + chH + 26;
    if (s === 0) {
      // the chain of tokens the lexer hands the parser, lines 9 to 11, line 11's lit
      // one row per source line, the line's number at its left; the chain runs on from the end of a row to the next
      const chain = C.tokens.chain, gap = L.narrow ? 10 : 14, th = L.narrow ? 26 : 34, lit = appear(k, u, 0.15, 0.7), lines = [...new Set(chain.map((t) => t.line))];
      let y = y0 - th - 12;
      lines.forEach((ln, r) => {
        let x = pad + 24;
        y += th + 12;
        k.text(pad, y + th / 2 + 4, String(ln), 'cm-ln', { parent: g, size: 11 });
        chain.filter((t) => t.line === ln).forEach((t, i, row) => {
          const w = Math.max(L.narrow ? 26 : 34, k.width(t.v, 13, true) + 16);
          if (x + w > pad + W) { x = pad + 24; y += th + 12; }
          const on = t.line === L11.no;
          chip(k, g, x, y, w, th, { kind: t.kind, v: t.v, col: 0 }, { on: on && lit > 0.5, dim: !on && lit > 0.5 });
          const last = i === row.length - 1;
          if (!last) k.arrow(x + w + 1, y + th / 2, x + w + gap - 2, y + th / 2, 'arrow dim', g);
          else if (r < lines.length - 1) k.text(x + w + 6, y + th / 2 + 5, '↵', 'cm-sub', { parent: g, size: 14 });
          x += w + gap;
        });
      });
      const ny = y + th + 26;
      if (ny < k.h - 16) k.text(pad, ny, `1 つが 1 トークン。11 行目は ${V.firstTokNo} 個目から ${TOK.length} 個`, 'cm-note', { parent: g, size: 12, max: W });
      if (ny + 22 < k.h - 8) k.text(pad, ny + 22, 'lexer は全部を切ってから、鎖の頭を parser に渡す', 'callout', { parent: g, size: 12.5, max: W, opacity: lit });
      // one token as the struct the lexer fills (lexer.h struct Token)
      const t0 = TOK[0], ry = ny + 52, FIELDS = [['kind', t0.kind], ['value', `"${t0.v}"`], ['value_length', String(t0.v.length)], ['line', String(L11.no)], ['col', String(t0.col)], ['length', String(t0.len)], ['next', '→「(」のトークン']];
      const fh = 26, fw = Math.min(W, 380);
      if (ry + FIELDS.length * fh + 30 < k.h) {
        k.text(pad, ry, 'while のトークン（struct Token）', 'cm-sub', { parent: g, size: 12, opacity: lit });
        FIELDS.forEach(([f, v], j) => {
          const yy = ry + 10 + j * fh;
          k.rect(pad, yy, fw, fh - 3, `cm-row${f === 'line' || f === 'col' ? ' on' : ''}`, 4, g, { opacity: lit });
          k.text(pad + 10, yy + fh / 2 + 3, f, 'cm-mono', { parent: g, size: 12.5, opacity: lit });
          k.text(pad + 130, yy + fh / 2 + 3, v, f === 'next' ? 'cm-note' : 'mono cm-node', { parent: g, size: 12.5, max: fw - 140, opacity: lit });
        });
      }
      return;
    }
    // the tokens cut so far
    const gap = 5, cw = (W - 6 * gap) / 7, chh = L.narrow ? 44 : 60;
    TOK.forEach((t, i) => {
      const x = pad + i * (cw + gap), sp = spans.findIndex(([, , ti]) => ti === i);
      if (sp < read) chip(k, g, x, y0, cw, chh, t, { on: STEP.includes(i) });
      else k.rect(x, y0, cw, chh, 'cm-nd ghost', 6, g);
    });
    // how the focus token of this step was cut: the order of tries, then the table entries it read
    const tk = TOK[FOCUS], cls = KIND_CLS(tk.kind), hit = { pun: 0, kw: 1, num: 2, id: 3 }[cls];
    const done = spans.findIndex(([, , ti]) => ti === FOCUS) < read, ty = y0 + chh + (L.narrow ? 14 : 22);
    k.text(pad, ty + 12, `「${tk.v}」：前から順に試す`, 'h', { parent: g, size: 13, max: W, opacity: done ? 1 : 0.4 });
    const TRIES = ['記号', '予約語', '数', '名前'], bw = (W - 3 * 6) / 4, bh = L.narrow ? 26 : 32, by = ty + 20;
    TRIES.forEach((name, j) => {
      const x = pad + j * (bw + 6), st = !done ? '' : j < hit ? 'miss' : j === hit ? 'hit' : '';
      k.rect(x, by, bw, bh, `cm-try ${st}`, 7, g, { opacity: done && j > hit ? 0.35 : 1 });
      k.text(x + bw / 2, by + bh / 2 + 5, `${name}${done ? (j < hit ? ' ×' : j === hit ? ' ○' : '') : ''}`, `cm-try-t ${st}`, { parent: g, anchor: 'middle', size: 12.5 });
    });
    if (!done) return;
    // the entries of the table that start with the same character, in the table's order
    const ry = by + bh + (L.narrow ? 16 : 30), rows = [];
    if (cls === 'kw' || cls === 'id') C.lexer.words.filter(([w]) => w[0] === tk.v[0]).forEach(([w]) => rows.push([`"${w}"`, w === tk.v ? '合う（次は英数字でない）' : `合わない`, w === tk.v]));
    if (cls === 'pun') C.lexer.ops.filter(([o]) => o[0] === tk.v[0]).forEach(([o], j, all) => rows.push([`"${o}"`, o === tk.v ? (j === 0 ? '最初に合う' : '合う') : all.findIndex(([x]) => x === tk.v) < j ? '試さない' : '合わない', o === tk.v]));
    const say = cls === 'kw' ? '予約語の表で w から始まるもの' : cls === 'id' ? `予約語の表で i から始まるもの → どれも合わない → 名前` : `記号の表で ${tk.v[0]} から始まるもの（表の順）`;
    k.text(pad, ry, say, 'cm-sub', { parent: g, size: 12, max: W });
    const rh = L.narrow ? 17 : 30, room = Math.floor((k.h - ry - 4) / rh), tw = Math.min(W, 380);
    rows.slice(0, Math.max(0, room)).forEach(([e, why, ok], j) => {
      const y = ry + (L.narrow ? 5 : 8) + j * rh;
      k.rect(pad, y, tw, rh - 3, `cm-row${ok ? ' on' : ''}`, 4, g, { opacity: why === '試さない' ? 0.45 : 1 });
      k.text(pad + 10, y + rh / 2 + 3.5, e, 'cm-mono', { parent: g, size: L.narrow ? 11.5 : 13 });
      k.text(pad + 96, y + rh / 2 + 3.5, why, ok ? 'cm-ok' : 'cm-note', { parent: g, size: L.narrow ? 11.5 : 12.5, max: tw - 106 });
    });
    // where the lexer is: advance_pos counts the line and the column as it steps over each character
    const sy = ry + 8 + rows.length * rh + 24;
    if (!L.narrow && sy + 40 < k.h) {
      const c = cur ? cur[0] : TOK[STEP[STEP.length - 1]].col + TOK[STEP[STEP.length - 1]].len;
      k.rect(pad, sy, tw, 40, 'cm-box', 6, g);
      k.text(pad + 10, sy + 25, 'lexer の位置（advance_pos が数える）', 'cm-sub', { parent: g, size: 12 });
      k.text(pad + tw - 10, sy + 26, `${L11.no} 行 ${c} 桁`, 'cm-reg-v', { parent: g, size: 14, anchor: 'end' });
    }
  },

  // 3. recursive descent: the token looked at, the parser's calls (one per operator strength), the tree it builds
  parse(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    const gap = 4, cw = (W - 6 * gap) / 7, th = L.narrow ? 24 : 32, ty = pad + 30;
    head(k, g, pad, pad + 14, ['parse_stmt：文の頭を見る', `条件：${V.chain} 個の関数を下りて i`, 'LTE を見つけ、右の 10 を読む', '本体を読み、While ができる'][s], 14, W);
    const DOWN = C.chain.down, RIGHT = C.chain.right, BASE = ['parse_stmt', 'parse_while_stmt'], rel = DOWN.indexOf('parse_relational');
    let frames, at, made;
    if (s === 0) {
      const p = through(k, u, 3, 0.1, 0.85);
      frames = p.done === 0 ? ['parse_stmt'] : BASE; at = Math.min(2, p.done); made = [];
    } else if (s === 1) {
      const p = through(k, u, DOWN.length + 1, 0.05, 0.88);
      frames = [...BASE, ...DOWN.slice(0, Math.max(1, Math.min(DOWN.length, p.done)))]; at = p.done > DOWN.length ? 3 : 2; made = p.done > DOWN.length ? ['i'] : [];
    } else if (s === 2) {
      const seq = [];
      for (let d = DOWN.length; d > rel + 1; d--) seq.push([[...BASE, ...DOWN.slice(0, d - 1)], 3, ['i']]);
      for (let d = 1; d <= RIGHT.length; d++) seq.push([[...BASE, ...DOWN.slice(0, rel + 1), ...RIGHT.slice(0, d)], 4, ['i']]);
      seq.push([[...BASE, ...DOWN.slice(0, rel + 1)], 5, ['i', 'ten']]);
      seq.push([[...BASE, ...DOWN.slice(0, rel + 1)], 5, ['i', 'ten', 'lte']]);
      const p = through(k, u, seq.length, 0.05, 0.88);
      [frames, at, made] = seq[Math.min(seq.length - 1, p.done)];
    } else {
      const m3 = ['i', 'ten', 'lte'];
      const seq = [[BASE, 5, m3], [BASE, 6, m3], [[...BASE, 'parse_stmt', 'parse_block'], 7, m3], [[...BASE, 'parse_stmt', 'parse_block'], 7, [...m3, 'block']], [BASE, 7, [...m3, 'block']], [['parse_stmt'], 7, [...m3, 'block', 'while']]];
      const p = through(k, u, seq.length, 0.05, 0.85);
      [frames, at, made] = seq[Math.min(seq.length - 1, p.done)];
    }
    TOK.forEach((t, i) => chip(k, g, pad + i * (cw + gap), ty, cw, th, t, { on: i === at, dim: i < at }));
    if (at < TOK.length) { const x = pad + at * (cw + gap) + cw / 2; k.path(`M${x - 6},${ty - 9} L${x + 6},${ty - 9} L${x},${ty - 1} Z`, 'cm-cursor', g); }
    // the calls, one row each, deepest at the bottom; the operators each one looks for beside it
    const OPS = { parse_assign_expr: '=', parse_conditional: '? :', parse_logical_or: '||', parse_logical_and: '&&', parse_bitwise_or: '|', parse_bitwise_xor: '^',
      parse_bitwise_and: '&', parse_equality: '== !=', parse_relational: '< > <= >=', parse_shift: '<< >>', parse_add: '+ -', parse_mul: '* / %',
      parse_unary: '- ! ~ & *', parse_postfix: '( [ . ++', parse_primary: '名前・数', parse_while_stmt: 'while', parse_block: '{ … }', parse_stmt: '文' };
    const fy = ty + th + (L.narrow ? 18 : 22), colW = L.narrow ? W * 0.55 : Math.min(W - 340, 320), maxRows = BASE.length + DOWN.length;
    const rh = clamp((k.h - fy - 4) / maxRows, 10.8, 28), fs = clamp(rh * 0.62, 11, 13.5);
    k.text(pad, fy - 7, '呼び出しの列（下ほど深い）', 'cm-sub', { parent: g, size: 11 });
    frames.forEach((f, j) => {
      const y = fy + j * rh, top = j === frames.length - 1;
      if (L.narrow) { if (top) k.rect(pad, y, colW, rh - 1, 'cm-frame top', 3, g); else k.rect(pad, y + 1, 2.5, rh - 3, 'cm-strip', 1, g); }
      else k.rect(pad, y, colW, rh - 2, `cm-frame${top ? ' top' : ''}`, 3, g);
      k.text(pad + 6, y + rh / 2 + fs * 0.36, f, `mono cm-fn${top ? ' top' : ''}`, { parent: g, size: fs, max: colW - (L.narrow ? 10 : 90) });
      if (!L.narrow && OPS[f]) k.text(pad + colW - 8, y + rh / 2 + fs * 0.36, OPS[f], 'cm-sub', { parent: g, size: Math.min(12, fs), anchor: 'end' });
    });
    // the tree, its parts appearing as the parser makes them
    const tx = pad + colW + (L.narrow ? 8 : 20), tw = W - colW - (L.narrow ? 8 : 20), nh = L.narrow ? 24 : clamp(k.h * 0.045, 24, 34);
    const has = (id) => made.includes(id);
    drawTree(k, g, { x: tx, y: fy + 2, w: tw, nh, dy: nh * 2.2 }, { shown: has, on: (id) => made[made.length - 1] === id, label: L.narrow ? 'short' : null,
      blockNote: has('block') && !L.narrow ? `${V.bodyStmts} 文` : null });
    if (!L.narrow) {
      const ny = fy + 2 + nh * 2.2 * 2 + nh + 34;
      const say = ['', `parse_expr から parse_primary まで ${V.chain} 段`, `右は ${RIGHT[0]} から ${RIGHT.length} 段（parse_shift は通らない）`, `While の行 = 条件の行 = ${L11.no}`][s];
      if (say) k.text(tx, ny, say, 'cm-note', { parent: g, size: 12, max: tw });
      if (s === 3) k.text(tx, ny + 22, `Block の中は 12〜20 行目の ${V.bodyStmts} 文`, 'cm-note', { parent: g, size: 12, max: tw });
    }
  },

  // 4. the ten rewrites (none has anything to do on this line), the table of names, the types, the loop's move check
  check(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    const LOOK = { check_borrow_positions: 'borrow の置き場所', instantiate_generics: '総称の使い方 <T>', lower_annotations: '@注釈', lower_dom_block: '<タグ> の書き方',
      lower_fun_literals_block: '関数リテラル', resolve_method_calls: 'x.f() の呼び出し', rewrite_node: '名前', fill_default_arguments: '引数を省いた呼び出し',
      lower_payload_call_arguments: '引数に書いた構築', lower_borrow_places: 'borrow の使い道' };
    if (s <= 1) {
      head(k, g, pad, pad + 14, s === 0 ? `lower_program の ${V.passes} 段：11 行目に探す物はあるか` : 'rewrite_node は i を見る', 14, W);
      const box = s === 1 ? (L.narrow ? 76 : 96) : 0, top = pad + (L.narrow ? 30 : 46), gh = (k.h - top - 8 - box - (box ? 14 : 0)) / C.passes.length;
      const nameW = L.narrow ? W * 0.66 : W * 0.44, fs = clamp(gh * 0.48, 11, 13.5);
      const p = s === 0 ? through(k, u, C.passes.length, 0.05, 0.92) : { done: C.passes.length, part: 0 };
      if (!L.narrow) { k.text(pad + nameW + 6, top - 6, '探す物', 'cm-sub', { parent: g, size: 11 }); k.text(pad + W - 8, top - 6, '11 行目', 'cm-sub', { parent: g, size: 11, anchor: 'end' }); }
      C.passes.forEach((name, j) => {
        const y = top + j * gh, on = s === 0 ? j === p.done : name === 'rewrite_node', seen = j < p.done, rw = name === 'rewrite_node';
        k.rect(pad, y, W, gh - 2, `cm-gate${on ? ' on' : ''}${seen && !on ? ' seen' : ''}`, 4, g, { opacity: s === 1 && !rw ? 0.45 : 1 });
        k.text(pad + 6, y + gh / 2 + 3.5, `${j + 1}`, 'cm-sub', { parent: g, size: 11 });
        k.text(pad + 24, y + gh / 2 + fs * 0.36, name, 'mono cm-fn', { parent: g, size: fs, max: nameW - 28 });
        if (!L.narrow) k.text(pad + nameW + 6, y + gh / 2 + 4, LOOK[name], 'cm-note', { parent: g, size: 12, max: W - nameW - 100 });
        if (seen || s === 1) k.text(pad + W - 8, y + gh / 2 + 4.5, rw ? 'i：そのまま' : '無い', rw ? 'cm-ok' : 'cm-sub', { parent: g, size: 11.5, anchor: 'end' });
      });
      if (s === 0 && p.done < C.passes.length) {
        // line 11's subtree going down through the gates
        const y = top + (p.done + p.part) * gh, mw = L.narrow ? 74 : 150, x = pad + W - mw - (L.narrow ? 50 : 90);
        k.rect(x, y + 2, mw, gh - 6, 'cm-nd on', 6, g);
        k.text(x + mw / 2, y + gh / 2 + 4, L.narrow ? 'While' : 'While(LTE(i, 10))', 'cm-mono', { parent: g, size: 11, anchor: 'middle', max: mw - 6 });
      }
      if (s === 1) {
        const by = top + C.passes.length * gh + 12, a = appear(k, u, 0.1, 0.7);
        k.rect(pad, by, W, box, 'cm-box', 8, g, { opacity: a });
        k.text(pad + 12, by + 20, 'このブロックで宣言した名前（scope）', 'cm-sub', { parent: g, size: 12, opacity: a, max: W - 24 });
        k.rect(pad + 12, by + 28, 44, 24, 'cm-row on', 5, g, { opacity: a });
        k.text(pad + 34, by + 45, 'i', 'mono cm-node', { parent: g, size: 14, anchor: 'middle', opacity: a });
        k.text(pad + 66, by + 45, `${LN_I} 行目の宣言で積まれた`, 'cm-note', { parent: g, size: 12, max: W - 80, opacity: a });
        k.text(pad + 12, by + box - 10, 'scope にある名前は書き出し用の名前に替えない', 'callout', { parent: g, size: 12.5, max: W - 24, opacity: a });
      }
      return;
    }
    // the semantic walk: the subtree on top, what the step checks under it
    head(k, g, pad, pad + 14, ['', '', '名前を表で引く', '型を木の下から決める', 'ループの中で move していないか'][s], 14, W);
    const nh = L.narrow ? 22 : 32, dy = L.narrow ? 36 : 66, tA = { x: pad + (L.narrow ? 0 : W * 0.08), y: pad + (L.narrow ? 38 : 48), w: L.narrow ? W : W * 0.84, nh, dy };
    const tyAt = (id) => {
      if (s < 3 || !TYPES[id]) return null;
      const at = { i: 0.1, ten: 0.3, lte: 0.5 }[id];
      return { text: TYPES[id], a: s > 3 ? 1 : appear(k, u, at, at + 0.15) };
    };
    drawTree(k, g, tA, { on: (id) => (s === 2 ? id === 'i' : s === 3 ? ['i', 'ten', 'lte'].includes(id) : id === 'while'), types: tyAt, label: L.narrow ? 'short' : null,
      blockNote: s === 4 ? '本体' : null });
    const ry = tA.y + 2 * dy + nh + (L.narrow ? 16 : 34), rw = W;
    if (s === 2) {
      const a = appear(k, u, 0.1, 0.6), rh = L.narrow ? 26 : 34, cols = [['名前', 0.16], ['型', 0.18], ['種類', 0.36], ['宣言', 0.3]];
      k.text(pad, ry, '表（bindings）：main の中', 'cm-sub', { parent: g, size: 12 });
      let x = pad;
      cols.forEach(([h, f]) => { k.text(x + 8, ry + 18, h, 'cm-sub', { parent: g, size: 11 }); x += rw * f; });
      k.rect(pad, ry + 24, rw, rh, `cm-row${a > 0.5 ? ' on' : ''}`, 5, g);
      x = pad;
      ['i', 'i32', 'データ（コピー）', `${LN_I} 行目`].forEach((v, j) => { k.text(x + 8, ry + 24 + rh / 2 + 5, v, j === 0 ? 'mono cm-node' : 'cm-note', { parent: g, size: 13, max: rw * cols[j][1] - 10 }); x += rw * cols[j][1]; });
      k.rect(pad, ry + 28 + rh, rw, rh, 'cm-row', 5, g, { opacity: 0.45 });
      k.text(pad + 8, ry + 28 + rh + rh / 2 + 5, `spin はまだ無い（${LN_SPIN} 行目で積まれる）`, 'cm-sub', { parent: g, size: 12, max: rw - 16 });
      const cy = ry + 28 + 2 * rh + 22;
      if (cy < k.h - 6) k.text(pad, cy, `新しい行から古い行へ探す。無ければ ${X.eUndef}`, 'callout', { parent: g, size: 12.5, max: rw, opacity: a });
      // the order the checker walks main in: why i is in the table and spin is not yet
      const LOG = [[`${LN_I} 行目`, SRC.lines[LN_I - SRC.first].trim(), '表に i を積む', 1], [`${L11.no} 行目`, 'while の条件', 'i を引く（いまここ）', 2], [`${LN_SPIN} 行目`, SRC.lines[LN_SPIN - SRC.first].trim(), 'spin を積む（このあと）', 0]];
      const wy = cy + 30, lh = 30;
      if (!L.narrow && wy + LOG.length * lh + 20 < k.h) {
        k.text(pad, wy, 'semantic が main を歩く順', 'cm-sub', { parent: g, size: 12 });
        LOG.forEach(([ln, what, act, st], j) => {
          const y = wy + 10 + j * lh;
          k.rect(pad, y, rw, lh - 4, `cm-row${st === 2 ? ' on' : ''}`, 5, g, { opacity: st === 0 ? 0.5 : 1 });
          k.text(pad + 10, y + lh / 2 + 2, ln, 'cm-sub', { parent: g, size: 12 });
          k.text(pad + 74, y + lh / 2 + 2, what, 'cm-mono', { parent: g, size: 12.5, max: rw * 0.4 });
          k.text(pad + rw - 10, y + lh / 2 + 2, act, st === 2 ? 'cm-ok' : 'cm-note', { parent: g, size: 12.5, anchor: 'end', max: rw * 0.45 });
        });
      }
    }
    if (s === 3) {
      const rows = [['<= の両側', 'i32 と i32：整数のなかま', 0.55], ['条件の型', 'bool：整数のなかま', 0.8]], rh = L.narrow ? 40 : 50;
      rows.forEach(([what, why, at], j) => {
        const y = ry + j * (rh + 8), b = appear(k, u, at, at + 0.15);
        k.rect(pad, y, rw, rh, 'cm-row', 6, g, { opacity: 0.3 + 0.7 * b });
        k.text(pad + 10, y + rh * 0.42, what, 'mono cm-node', { parent: g, size: 13, opacity: 0.3 + 0.7 * b });
        k.text(pad + 10, y + rh * 0.82, why, 'cm-note', { parent: g, size: 12, max: rw - 50, opacity: 0.3 + 0.7 * b });
        if (b > 0.5) k.text(pad + rw - 12, y + rh / 2 + 7, '○', 'cm-mark ok', { parent: g, size: 20, anchor: 'end' });
      });
      const cy = ry + 2 * (rh + 8) + 16;
      if (cy < k.h - 6) k.text(pad, cy, `i32 と str なら ${X.eOperands} で止まる`, 'cm-note', { parent: g, size: 12, max: rw });
      // the rules that gave each node its type (semantic_infer.c)
      const RULES = [['Number: 10', '数はいつも i32'], ['Identifier: i', '表の行の型（i32）'], ['Binary: LTE', '比べる式はいつも bool']], gy = cy + 32, lh = 30;
      if (!L.narrow && gy + RULES.length * lh + 12 < k.h) {
        k.text(pad, gy, '型の決め方（semantic_infer_expr_type）', 'cm-sub', { parent: g, size: 12 });
        RULES.forEach(([node, rule], j) => {
          const y = gy + 10 + j * lh, b = appear(k, u, 0.1 + j * 0.2, 0.25 + j * 0.2);
          k.rect(pad, y, rw, lh - 4, 'cm-row', 5, g, { opacity: 0.3 + 0.7 * b });
          k.text(pad + 10, y + lh / 2 + 2, node, 'cm-mono', { parent: g, size: 12.5, opacity: 0.3 + 0.7 * b });
          k.text(pad + rw - 10, y + lh / 2 + 2, rule, 'cm-note', { parent: g, size: 12.5, anchor: 'end', opacity: 0.3 + 0.7 * b });
        });
      }
    }
    if (s === 4) {
      const a = appear(k, u, 0.1, 0.45), b = appear(k, u, 0.5, 0.85), bw = (rw - 10) / 2, bh = L.narrow ? 60 : 76;
      [['loop_enter', 'ループに入る前', a], ['loop_leave', '本体を歩いたあと', b]].forEach(([fn, when, o], j) => {
        const x = pad + j * (bw + 10), op = 0.3 + 0.7 * o;
        k.rect(x, ry, bw, bh, 'cm-box', 8, g, { opacity: op });
        k.text(x + 10, ry + 18, when, 'cm-sub', { parent: g, size: 11.5, max: bw - 16, opacity: op });
        k.text(x + 10, ry + bh * 0.55, fn, 'mono cm-fn', { parent: g, size: 12, max: bw - 16, opacity: op });
        k.text(x + 10, ry + bh - 10, 'i：move なし', 'mono cm-node', { parent: g, size: 13, max: bw - 16, opacity: op });
      });
      const c = appear(k, u, 0.85, 1), cy = ry + bh + 22;
      if (cy < k.h - 6) k.text(pad, cy, `中で move された外の変数は無い → ${X.eMoveLoop} は出ない`, 'callout', { parent: g, size: 12.5, max: rw, opacity: c });
      if (cy + 22 < k.h - 4) k.text(pad, cy + 22, 'i は i32（データ）なので、読むたびにコピーされる', 'cm-note', { parent: g, size: 12, max: rw, opacity: c });
    }
  },

  // 5. main's frame, word by word: where i and spin live, and the three instructions that read i
  frame(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    head(k, g, pad, pad + 14, ['main の枠：変数を集めて場所を取る', 'n 番目の変数は bp − 4 ×（n + 1）', 'i を読む 3 命令'][s], 14, W);
    const SLOTS = [['bp+4', 'lr（戻り先）', 0], ['bp+0', '呼んだ側の bp', 0], ['bp−4', 'i', 1], ['bp−8', 'spin', 1]];
    const sx = pad + 44, sw = L.narrow ? Math.min(W - 44, 200) : Math.min(W * 0.5, 320), sh = L.narrow ? 32 : clamp(k.h * 0.075, 40, 58), sy = pad + (L.narrow ? 34 : 34 + sh);
    if (!L.narrow) {
      k.rect(sx, sy - sh, sw, sh - 4, 'cm-slot free', 4, g);
      k.text(sx + 10, sy - sh / 2, 'bp+8〜', 'cm-off', { parent: g, size: 12.5 });
      k.text(sx + 62, sy - sh / 2, '呼んだ側（__START__）のスタック', 'cm-sub', { parent: g, size: 12, max: sw - 70 });
      k.rect(sx, sy + 4 * sh, sw, sh - 4, 'cm-slot free', 4, g);
      k.text(sx + 10, sy + 4 * sh + (sh - 4) / 2 + 4.5, 'bp−12', 'cm-off', { parent: g, size: 12.5 });
      k.text(sx + 62, sy + 4 * sh + (sh - 4) / 2 + 4.5, 'push はここから下に積む', 'cm-sub', { parent: g, size: 12, max: sw - 70 });
    }
    const grow = s === 0 ? appear(k, u, 0.35, 0.85) : 1;
    SLOTS.forEach(([off, name, isVar], j) => {
      const y = sy + j * sh, show = !isVar || grow > (j - 1.5) / 2, lit = s === 2 && j === 2 && u > 0.4;
      k.rect(sx, y, sw, sh - 4, `cm-slot${isVar ? ' var' : ''}${!show ? ' free' : ''}${lit ? ' on' : ''}`, 4, g);
      k.text(sx + 10, y + (sh - 4) / 2 + 4.5, off, 'cm-off', { parent: g, size: 12.5 });
      if (show) k.text(sx + 62, y + (sh - 4) / 2 + 5, name, isVar ? 'mono cm-node' : 'cm-note', { parent: g, size: isVar ? 15 : 12.5, max: sw - 70 });
      if (s === 1 && isVar) {
        const nn = j - 2, a = appear(k, u, 0.15 + nn * 0.35, 0.45 + nn * 0.35), tx = sx + sw + 12;
        if (L.narrow) k.text(sx + sw - 8, y + (sh - 4) / 2 + 5, `${-(4 * (nn + 1))}`, 'callout', { parent: g, size: 13, anchor: 'end', opacity: a });
        else k.text(tx, y + (sh - 4) / 2 + 5, `−4 ×（0 + ${nn} + 1）= ${-(4 * (nn + 1))}`, 'callout', { parent: g, size: 13.5, max: pad + W - tx, opacity: a });
      }
    });
    const mid = (j) => sy + j * sh + (sh - 4) / 2;
    const bpY = mid(1), spY = s === 0 ? k.lerp(mid(1), mid(3), grow) : mid(3);
    k.arrow(pad, bpY - 6, sx - 4, bpY - 6, 'cm-bp', g); k.text(pad, bpY - 12, 'bp', 'cm-bp-t', { parent: g, size: 13 });
    k.arrow(pad, spY + 6, sx - 4, spY + 6, 'cm-sp', g); k.text(pad + 18, spY + 1, 'sp', 'cm-sp-t', { parent: g, size: 13 });
    const by = sy + (L.narrow ? 4 : 5) * sh + (L.narrow ? 18 : 24);
    if (s === 0) {
      const a = appear(k, u, 0, 0.35);
      k.text(pad, by, 'collect_locals が本体を順に歩く', 'cm-sub', { parent: g, size: 12, opacity: a });
      [['VarDecl i', `${LN_I} 行目`], ['While → Block → VarDecl spin', `${LN_SPIN} 行目`]].forEach(([t, ln], j) => k.text(pad + 6 + j * 12, by + 22 + j * 22, `${t}（${ln}）`, 'cm-mono', { parent: g, size: 12.5, max: W - 20, opacity: a }));
      if (by + 92 < k.h) k.text(pad, by + 76, `入口の addis sp, -${V.frameBytes}：2 つ × 4 バイト`, 'callout', { parent: g, size: 13, max: W, opacity: grow });
      return;
    }
    if (s === 1) { k.text(pad, by, '引数は 0 個なので、i は bp−4、spin は bp−8', 'callout', { parent: g, size: 13, max: W }); if (!L.narrow) k.text(pad, by + 24, 'bp を基準に、下へ 4 バイトずつ', 'cm-note', { parent: g, size: 12.5, max: W }); return; }
    const LOAD = condW.slice(0, 3), p = through(k, u, 3, 0.05, 0.85), lh = L.narrow ? 20 : 26, aw = L.narrow ? W : Math.min(W, 420), size = L.narrow ? 12.5 : 14;
    LOAD.forEach((w, j) => asmLine(k, g, pad + 6, by + 8 + j * lh, aw - 12, { t: w.asm, k: 'instr' }, size, { hl: j === Math.min(2, p.done) ? 'on' : null, opacity: j <= p.done ? 1 : 0.35 }));
    const ry = by + 3 * lh + (L.narrow ? 6 : 14), rh = L.narrow ? 30 : 38, half = (aw - 10) / 2;
    regBox(k, g, pad, ry, half, rh, 'r3', p.done >= 1 ? 'i の番地' : 'bp', p.done <= 1);
    regBox(k, g, pad + half + 10, ry, half, rh, 'r2', p.done >= 2 ? `${INIT}（1 回目）` : '—', p.done >= 2);
    const target = p.done >= 1 ? mid(2) : mid(1);
    k.arrow(sx + sw + 30, target, sx + sw + 4, target, 'cm-ptr', g);
    k.text(sx + sw + 34, target + 5, 'r3', 'cm-flag', { parent: g, size: 13 });
  },

  // 6. the code generator walks the condition: each node writes its instructions; what they do on the first round
  gen(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    head(k, g, pad, pad + 14, ['.loc とラベルを書く', '左の i を r2 に、push', '右の 10、pop、cmp', 'jg と jmp：<= を「> なら出口」に', 'while の輪', '本体の最初の呼び出し：引数は r5'][s], 14, W);
    const at = C.loopAt;
    if (s <= 3) {
      // the condition's lines, each with the node of the tree that wrote it
      let part = MASM.slice(at, at + 14);
      const OWN = ['while', 'while', 'i', 'i', 'i', 'i', 'lte', 'ten', 'ten', 'lte', 'lte', 'lte', 'lte', 'while'];
      let own = OWN;
      if (L.narrow) { own = OWN.filter((_, j) => part[j].k !== 'comment'); part = part.filter((m) => m.k !== 'comment'); }
      const NAME = { while: 'While', i: 'Identifier: i', ten: 'Number: 10', lte: 'Binary: LTE' }, SNAME = { while: 'while', i: 'i', ten: '10', lte: '<=' };
      const upto = [1, 6, 10, 13][s] - (L.narrow ? [0, 1, 2, 2][s] : 0), from = [0, 2, 7, 11][s] - (L.narrow ? [0, 0, 1, 2][s] : 0);
      const showTree = !L.narrow;
      const treeH = showTree ? 150 : 0, top = pad + 30 + treeH;
      if (showTree) {
        const on = [['while'], ['i', 'lte'], ['ten', 'lte'], ['while', 'lte']][s];
        drawTree(k, g, { x: pad + W * 0.1, y: pad + 34, w: W * 0.8, nh: 28, dy: 46 }, { on: (id) => on.includes(id) });
      }
      const gw = L.narrow ? 46 : 112, ax = pad + gw + 8, aw = W - gw - 8, lh = L.narrow ? 15.5 : clamp((k.h - top - 140) / 14, 20, 28), size = L.narrow ? 11.5 : clamp(lh * 0.55, 12, 14.5);
      const p = through(k, u, upto - from + 1, 0.05, 0.75);
      let last = null;
      part.forEach((m, j) => {
        if (j > upto || (j >= from && j > from + p.done)) return;
        const y = top + 14 + j * lh, fresh = j >= from;
        asmLine(k, g, ax + 4, y, aw - 8, m, size, { hl: fresh && m.k === 'instr' ? 'on' : null, opacity: fresh ? 1 : 0.5 });
        // the owner's bracket in the gutter
        if (own[j] !== last) k.text(pad, y, L.narrow ? SNAME[own[j]] : NAME[own[j]], 'cm-sub', { parent: g, size: 11, max: gw - 6, opacity: fresh ? 1 : 0.55 });
        k.rect(pad + gw, y - size * 0.95, 3, lh - 1, `cm-strip${fresh ? ' on' : ''}`, 1, g);
        last = own[j];
      });
      // what the instructions do on the first round (i = 1)
      const sy = top + 14 + part.length * lh + (L.narrow ? 0 : 10), rw = (W - 16) / 3, rh = L.narrow ? 28 : 36;
      const r2 = s === 0 ? '—' : `${INIT}`, r3 = s >= 2 ? String(BOUND) : s === 1 ? 'i の番地' : '—', stack = s === 1 ? `${INIT}` : '空';
      regBox(k, g, pad, sy, rw, rh, 'r2', r2, s === 1);
      regBox(k, g, pad + rw + 8, sy, rw, rh, 'r3', r3, s === 2);
      regBox(k, g, pad + 2 * (rw + 8), sy, rw, rh, '積んだ値', stack, s === 1);
      const say = ['ラベルの番号：0 は出口 → この while は 1', '右の式を作るあいだ、i を逃がしておく', `cmp：${INIT} − ${BOUND} を計算し、フラグだけ残す`, `${INIT} > ${BOUND} ではない → jg は飛ばない → jmp で本体へ`][s];
      if (sy + rh + 22 < k.h) k.text(pad, sy + rh + 20, say, 'callout', { parent: g, size: 12.5, max: W, opacity: appear(k, u, 0.5, 0.9) });
      if (s === 3) {
        // the two jumps: jg toward the far end label, jmp to the very next line
        const jy = (name) => top + 14 + part.findIndex((m) => m.t.startsWith(name)) * lh - size * 0.35;
        const yg = jy('jg '), yj = jy('jmp '), yb = jy(`${LBL.body}:`), x = ax + Math.min(aw * 0.7, 250);
        k.path(`M${x},${yj} C${x + 26},${yj} ${x + 26},${yb} ${x + 4},${yb}`, 'cm-jump', g);
        k.text(x + 30, (yj + yb) / 2 + 4, '次の行', 'cm-sub', { parent: g, size: 11 });
        k.path(`M${x},${yg} L${x + 40},${yg}`, 'cm-jump off', g);
        k.text(x + 44, yg + 4, `_end_1（${V.jgWords} 語先）`, 'cm-sub', { parent: g, size: 11, max: pad + W - x - 46 });
      }
      return;
    }
    if (s === 4) {
      // the loop's words in proportion: condition, body, the jump back; jg's exit
      const top = pad + 36, x = pad + (L.narrow ? 34 : 70), w = L.narrow ? W - 100 : Math.min(W - 230, 340), bh = k.h - top - (L.narrow ? 34 : 60);
      const total = condW.length + bodyW.length + 1, unit = (bh - 60) / total, parts = [['条件', condW.length, 'cond'], ['本体（12〜20 行目）', bodyW.length, 'body'], ['jmp _cond_1', 1, 'back'], ['_end_1', 0, 'end']];
      let y = top;
      const ys = {};
      parts.forEach(([name, n, id], j) => {
        const h = id === 'end' ? 24 : Math.max(22, n * unit), a = appear(k, u, j * 0.15, j * 0.15 + 0.2), op = 0.25 + 0.75 * a;
        ys[id] = [y, h];
        k.rect(x, y, w, h, `cm-word ${id === 'cond' ? 'cond' : id === 'body' ? 'body' : ''}`, 6, g, { opacity: op });
        k.text(x + 10, y + Math.min(h / 2 + 5, 19), name, id === 'cond' ? 'on-strong' : 'mono cm-node', { parent: g, size: 13, max: w - 60, opacity: op });
        if (n) k.text(x + w - 8, y + Math.min(h / 2 + 5, 19), `${n} 語`, id === 'cond' ? 'on-strong' : 'cm-note', { parent: g, size: 12, anchor: 'end', opacity: op });
        y += h + 5;
      });
      const c = appear(k, u, 0.6, 0.95), [by, bhh] = ys.back, [cy, chh] = ys.cond, [ey] = ys.end;
      k.path(`M${x},${by + bhh / 2} C${x - 30},${by + bhh / 2} ${x - 30},${cy + 10} ${x},${cy + 10}`, 'cm-jump back', g, { opacity: c });
      k.path(`M${x + w},${cy + chh - 6} C${x + w + 34},${cy + chh} ${x + w + 34},${ey + 12} ${x + w},${ey + 12}`, 'cm-jump off', g, { opacity: c });
      if (!L.narrow) {
        k.text(x + w + 40, (cy + ey) / 2, 'jg：i が 11 の回だけ', 'cm-sub', { parent: g, size: 11.5, opacity: c, max: pad + W - x - w - 40 });
        k.text(x - 34, (cy + by) / 2, '戻る', 'cm-sub', { parent: g, size: 11.5, anchor: 'end', opacity: c });
      }
      k.text(pad, k.h - (L.narrow ? 10 : 26), `1 周：条件 ${condW.length} 語 → 本体 ${bodyW.length} 語 → 戻りの jmp`, 'callout', { parent: g, size: 12.5, max: W });
      return;
    }
    // s === 5: the first call of the body; the argument's way r1 → stack → r5
    const bi = MASM.findIndex((m, j) => j > at && m.t === `${LBL.body}:`), call = MASM.slice(bi + 2, bi + 6);
    const p = through(k, u, call.length, 0.05, 0.8), lh = L.narrow ? 20 : 34, top = pad + (L.narrow ? 34 : 50), aw = W, size = L.narrow ? 12.5 : 16;
    call.forEach((m, j) => asmLine(k, g, pad + 6, top + 12 + j * lh, aw - 12, m, size, { hl: j === Math.min(p.done, call.length - 1) ? 'on' : null, opacity: j <= p.done ? 1 : 0.35 }));
    const ry = top + 12 + 4 * lh + (L.narrow ? 0 : 20), rh = L.narrow ? 30 : 46, bw3 = (W - 2 * 26) / 3;
    const val = L.narrow ? 'sv_0' : 'sv_0 の番地', where = Math.min(3, p.done);
    [['r1', where >= 0 && where <= 1 ? val : where >= 1 ? val : '—', where <= 1], ['積んだ値', where === 1 ? val : '空', where === 1], ['r5', where >= 2 ? val : '—', where >= 2]].forEach(([n, v, on], j) => {
      regBox(k, g, pad + j * (bw3 + 26), ry, bw3, rh, n, v, on);
      if (j < 2) k.arrow(pad + j * (bw3 + 26) + bw3 + 3, ry + rh / 2, pad + (j + 1) * (bw3 + 26) - 3, ry + rh / 2, j < where ? 'arrow' : 'arrow dim', g);
    });
    const dy = ry + rh + (L.narrow ? 22 : 56);
    k.text(pad, dy, 'sv_0（count.masm の .data）', 'cm-sub', { parent: g, size: 12 });
    const ww = L.narrow ? 92 : 150;
    [['s_0 の番地'], [`長さ ${C.dataWords[1]}`]].forEach(([v], j) => {
      k.rect(pad + j * (ww + 4), dy + 8, ww, 30, 'cm-stack-w', 4, g);
      k.text(pad + j * (ww + 4) + ww / 2, dy + 28, v, 'cm-note', { parent: g, size: 12, anchor: 'middle', max: ww - 6 });
    });
    const sx2 = pad + 2 * (ww + 4) + 14;
    k.arrow(pad + ww / 2, dy + 38, pad + ww / 2, dy + 52, 'arrow dim', g);
    k.text(Math.min(sx2, pad + ww / 2 + 8), dy + (L.narrow ? 64 : 64), 's_0："count "（6 バイトと 0）', 'cm-mono', { parent: g, size: 12, max: W - 10 });
    if (!L.narrow && dy + 120 < k.h) k.text(pad, dy + 118, '引数は r1 に作って push、そろってから r5・r6・r7 に pop', 'callout', { parent: g, size: 13.5, max: W });
  },

  // 7. the object's words: the labels the first pass places, the fields, the jump distances, the holes
  words(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    head(k, g, pad, pad + 14, ['1 回目：語を数えてラベルの番地を決める', '2 回目：1 行を 1 語に', '飛ぶ距離は、飛ぶ命令自身の番地から', '穴：ほかのファイルの番地'][s], 14, W);
    const n = WD.length, vertical = !L.narrow, top = pad + 32;
    // the ruler: every word of main, in order
    const rx = pad + 78, rw = 24, wh = (k.h - top - 10) / n;
    const hy = top + 30, hcw = W / n, hh = 22;
    const at = (off) => (vertical ? top + (off / 4) * wh : pad + (off / 4) * hcw);
    const p0 = s === 0 ? through(k, u, n, 0.05, 0.7) : { done: n };
    const holes = new Set(C.relocs.filter((r) => r.sec === 0).map((r) => r.off));
    WD.forEach((w, i) => {
      if (i >= p0.done) return;
      const inCond = w.off >= LAB.cond && w.off < LAB.body, hole = s === 3 && holes.has(w.off);
      const cls = `cm-word${hole ? ' hole' : inCond ? ' cond' : ''}`;
      if (vertical) k.rect(rx, top + i * wh, rw, Math.max(1, wh - 0.8), cls, 1, g);
      else k.rect(pad + i * hcw, hy, Math.max(1, hcw - 0.6), hh, cls, 1, g);
    });
    const la = s === 0 ? appear(k, u, 0.55, 0.95) : 1;
    [['_cond_1', LAB.cond], ['_body_1', LAB.body], ['_end_1', LAB.end]].forEach(([name, off], j) => {
      const y = at(off);
      if (vertical) {
        k.line(rx - 4, y, rx + rw + 6, y, 'cm-lab', g, { opacity: la });
        k.text(rx + rw + 10, y + 4, `${HX(off)} ${name}`, 'mono cm-label-t', { parent: g, size: 11.5, opacity: la });
      } else {
        k.line(y, hy - (j === 0 ? 20 : 6), y, hy + hh + 2, 'cm-lab', g, { opacity: la });
        k.text(j === 2 ? y : y + 2, hy - (j === 0 ? 22 : 8), `${name} ${HX(off)}`, 'mono cm-label-t', { parent: g, size: 11, anchor: j === 2 ? 'end' : 'start', opacity: la });
      }
    });
    if (vertical) k.text(rx - 8, top + 8, '0x0', 'cm-off', { parent: g, size: 11, anchor: 'end' });
    // the jumps, on the ruler: jg forward, jmp to the next word, the jump back
    if (s === 2) {
      const c = appear(k, u, 0.1, 0.7);
      [[jgW, 'cm-jump', 24], [jmpW, 'cm-jump', 12], [backW, 'cm-jump back', 40]].forEach(([w, cls, bend]) => {
        const a = at(w.off) + (vertical ? wh / 2 : hcw / 2), b = at(w.to) + (vertical ? 0 : 0);
        if (vertical) k.path(`M${rx},${a} C${rx - bend},${a} ${rx - bend},${b} ${rx},${b}`, cls, g, { opacity: c });
        else k.path(`M${a},${hy + hh} C${a},${hy + hh + bend * 0.5} ${b},${hy + hh + bend * 0.5} ${b},${hy + hh}`, cls, g, { opacity: c });
      });
    }
    // the detail beside (or under) the ruler
    const dx = vertical ? rx + rw + 116 : pad, dw = vertical ? pad + W - dx : W, dy = vertical ? top + 2 : hy + hh + (s === 2 ? 28 : 14);
    if (s === 0) {
      const lines = [[`${n} 語（${V.textBytes} バイト）。1 本が 1 語`, 'cm-note'], [`_cond_1 の前に ${LAB.cond / 4} 語（入口 ${ROW_WORDS(SRC.first)}、${LN_I} 行目 ${ROW_WORDS(LN_I)}）`, 'cm-note'],
        [`_body_1 は ${condW.length} 語あと`, 'cm-note'], [`_end_1 は本体 ${bodyW.length} 語と戻りの jmp のあと`, 'callout']];
      lines.forEach(([t, cls], j) => k.text(dx, dy + 16 + j * 24, t, cls, { parent: g, size: 12.5, max: dw, opacity: j ? la : 1 }));
      // the first pass's result: every label of main and the offset it got
      const LABS = [];
      MASM.forEach((m, j) => { if (m.k !== 'label' || m.t === 'app_main:') return; const nx = MASM.slice(j + 1).find((x) => x.w); if (nx) LABS.push([m.t.slice(0, -1), WD[nx.w[0]].off]); });
      const ty = dy + 16 + lines.length * 24 + 26, lh = 26;
      if (vertical && ty + LABS.length * lh < k.h) {
        k.text(dx, ty, 'ラベルと番地（1 回目が作る表）', 'cm-sub', { parent: g, size: 12, opacity: la });
        LABS.forEach(([name, off], j) => {
          const y = ty + 10 + j * lh, mine = Object.values(LBL).includes(name);
          k.rect(dx, y, Math.min(dw, 330), lh - 4, `cm-row${mine ? ' on' : ''}`, 4, g, { opacity: la });
          k.text(dx + 10, y + lh / 2 + 2, name, 'cm-mono', { parent: g, size: 12.5, opacity: la });
          k.text(dx + Math.min(dw, 330) - 10, y + lh / 2 + 2, HX(off), 'mono cm-hex', { parent: g, size: 12.5, anchor: 'end', opacity: la });
        });
      }
      return;
    }
    if (s === 3) {
      const a = appear(k, u, 0.1, 0.6), bw = Math.min(dw, 420);
      k.text(dx, dy + 16, `${HX(callW.off)}：${callW.asm}`, 'mono cm-asm', { parent: g, size: 13.5, max: dw });
      wordBar(k, g, dx, dy + 26, bw, 26, callW, { hole: true });
      k.text(dx, dy + 74, `再配置：RELATIVE ulib_print @ ${HX(callW.off)}`, 'callout', { parent: g, size: 12.5, max: dw, opacity: a });
      [['呼び出し（RELATIVE）', V.relocCalls], ['文字列の番地（HI21・LO11）', V.relocStr], ['data の中の番地（WORD32）', V.relocData]].forEach(([t, c], j) => {
        if (dy + 102 + j * 22 < k.h - 22) k.text(dx, dy + 100 + j * 22, `${t}：${c}`, 'cm-note', { parent: g, size: 12.5, max: dw, opacity: a });
      });
      const ly = dy + 100 + 3 * 22 + 8;
      if (ly < k.h - 4) k.text(dx, ly, `リンク後の語：${H8(callW.lw)}（12 章）`, 'cm-note', { parent: g, size: 12.5, max: dw, opacity: appear(k, u, 0.6, 0.95) });
      return;
    }
    // line 11's nine words (and, for the distances, the jump back)
    const rowsOf = s === 2 ? [...condW, backW] : condW, focus = (w) => (s === 1 ? /^(cmp|addis)/.test(w.asm) : w.f === 'L');
    if (vertical) {
      const rh = clamp((k.h - dy - 10) / rowsOf.length, 30, 66), bw = Math.min(dw, 420), barH = clamp(rh - 28, 12, 22);
      const p = s === 1 ? through(k, u, rowsOf.length, 0.05, 0.85) : { done: rowsOf.length };
      rowsOf.forEach((w, j) => {
        if (j > p.done) return;
        const y = dy + j * rh, on = focus(w);
        k.text(dx, y + 13, `${HX(w.off)}  ${short(w.asm)}`, `mono cm-asm${on ? '' : ' dim'}`, { parent: g, size: 12.5, max: bw * 0.68 });
        k.text(dx + bw, y + 13, H8(w.w), 'mono cm-hex', { parent: g, size: 12.5, anchor: 'end', opacity: on ? 1 : 0.55 });
        wordBar(k, g, dx, y + 19, bw, barH, w, { opacity: on ? 1 : 0.4 });
      });
      return;
    }
    // on a phone: the nine as a list, and the word the step is about taken apart under it
    const rh = 16, p = s === 1 ? through(k, u, rowsOf.length, 0.05, 0.85) : { done: rowsOf.length };
    rowsOf.forEach((w, j) => {
      if (j > p.done) return;
      const y = dy + 12 + j * rh, on = focus(w);
      k.text(dx, y, `${HX(w.off)} ${short(w.asm)}`, `mono cm-asm${on ? '' : ' dim'}`, { parent: g, size: 11, max: W * 0.66 });
      k.text(dx + W, y, s === 2 && w.f === 'L' ? SHX(w.to - w.off) : H8(w.w), s === 2 && w.f === 'L' ? 'cm-flag' : 'mono cm-hex', { parent: g, size: 11, anchor: 'end', opacity: on ? 1 : 0.55 });
    });
    const one = s === 1 ? condW.find((w) => w.asm.startsWith('cmp')) : jgW, by = dy + 12 + rowsOf.length * rh + 4;
    if (by + 24 < k.h) wordBar(k, g, pad, by, W, 22, one, {});
  },

  // 8. the line table: each row's words, and the source line it points at; line 11's range, and what is wrong in it
  lines(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    head(k, g, pad, pad + 14, s === 0 ? '.loc から行の表へ（count.mbin.lines）' : `11 行目の範囲：${V.line11Words} 語`, 14, W);
    const top = pad + 30, n = SRC.lines.length, rh = (k.h - top - 6) / n, srcW = L.narrow ? W * 0.48 : Math.min(W * 0.42, 290);
    const wx = pad + srcW + (L.narrow ? 40 : 70), ww = L.narrow ? 26 : 30, wh = (k.h - top - 6) / WD.length;
    const rowOf = (ln) => top + (ln - SRC.first) * rh;
    SRC.lines.forEach((t, j) => {
      const ln = SRC.first + j, has = table.some((r) => r.line === ln), call = /ulib\./.test(t);
      const on = s === 1 && ln === L11.no, bad = s === 1 && [12, 13, 14].includes(ln);
      k.rect(pad, rowOf(ln) + 1, srcW, rh - 2, `cm-src${on ? ' on' : bad ? ' stray' : ''}`, 3, g, { opacity: has || call ? 1 : 0.55 });
      k.text(pad + 4, rowOf(ln) + rh / 2 + 4, String(ln), 'cm-ln', { parent: g, size: 11 });
      k.text(pad + 24, rowOf(ln) + rh / 2 + 4, t.trim(), `mono cm-srct${on ? ' on' : ''}`, { parent: g, size: clamp(rh * 0.55, 11, 13), max: srcW - 30 });
    });
    const p = s === 0 ? through(k, u, table.length, 0.05, 0.85) : { done: table.length };
    table.forEach((r, i) => {
      if (i >= p.done) return;
      const [a, b] = rangeOf(i), y0 = top + ((a - LNK.main) / 4) * wh, y1 = top + ((b - LNK.main) / 4) * wh, sy = rowOf(r.line) + rh / 2, on = s === 1 && r.line === L11.no;
      k.path(`M${pad + srcW},${sy - 3} C${pad + srcW + 26},${sy - 3} ${wx - 26},${y0} ${wx},${y0} L${wx},${y1} C${wx - 26},${y1} ${pad + srcW + 26},${sy + 3} ${pad + srcW},${sy + 3} Z`,
        `cm-band ${on ? 'on' : 'l'}`, g, { opacity: s === 1 && !on ? 0.22 : null });
    });
    const shownTo = s === 0 ? (p.done ? rangeOf(p.done - 1)[1] : LNK.main) : LNK.end;
    WD.forEach((w, i) => {
      const cond = w.off >= LAB.cond && w.off < LAB.body, stray = s === 1 && lineAt(w.off) === L11.no && !cond;
      k.rect(wx, top + i * wh, ww, Math.max(1, wh - 0.6), `cm-word${s === 1 && cond ? ' cond' : stray ? ' stray' : ''}`, 1, g, { opacity: LNK.main + w.off < shownTo ? 1 : 0.25 });
    });
    // the rows of the file beside the words (where there is room), spread so that they do not overlap
    const tx = wx + ww + 10, tw = pad + W - tx;
    if (tw > 150) {
      let lastY = -1e9;
      table.forEach((r, i) => {
        if (i >= p.done) return;
        const y = Math.max(top + ((r.a - LNK.main) / 4) * wh + 10, lastY + 14);
        lastY = y;
        const on = s === 1 && r.line === L11.no;
        k.text(tx, y, `line ${H8(r.a)} ${r.line}`, on ? 'cm-flag' : 'cm-mono', { parent: g, size: 11, max: tw, opacity: s === 1 && !on ? 0.4 : 1 });
      });
    }
    if (s === 1) {
      const a = appear(k, u, 0.2, 0.7), y1 = top + (LAB.body / 4) * wh, y2 = top + ((firstRow11.a - LNK.main) / 4 + V.line11Words) * wh;
      const lx = tw > 150 ? tx : wx + ww + 6, lw = pad + W - lx;
      if (lw > 40) {
        k.text(lx, (y1 + y2) / 2 + (tw > 150 ? 22 : 0), '12〜14 行目の', 'cm-mark no', { parent: g, size: 12, max: lw, opacity: a });
        k.text(lx, (y1 + y2) / 2 + (tw > 150 ? 38 : 16), `${V.strayWords} 語`, 'cm-mark no', { parent: g, size: 12, max: lw, opacity: a });
      }
    }
  },

  // 9. the same condition under mlc, gcc and clang; main's counts; the forms GCC and Clang keep in between
  why(k, g, s, u) {
    const L = lay(k), { pad, W } = L;
    if (s === 0) {
      head(k, g, pad, pad + 14, 'while (i <= 10) の 1 回分', 14, W);
      const cols = [['gcc', 'gcc -O0', ccCond('gcc -O0')], ['gcc', 'gcc -O2', ccCond('gcc -O2')], ['clang', 'clang -O0', ccCond('clang -O0')]].filter((c) => c[2]);
      const lines = condW.map((w) => short(w.asm)), waste = (t) => /^(push|pop) r2$/.test(t) || /^jmp _body_1$/.test(t), addr = (t) => t === 'mov r3, bp' || t === 'addis r3, -4';
      const lh = L.narrow ? 17 : clamp(k.h * 0.042, 20, 32), size = L.narrow ? 12 : 15, a = appear(k, u, 0.3, 0.8);
      const mw = L.narrow ? W : W * 0.46, top = pad + 34;
      k.text(pad, top, `mlc：${lines.length} 命令`, 'cm-col-h mlc', { parent: g, size: 13 });
      lines.forEach((t, j) => asmLine(k, g, pad + 6, top + 8 + (j + 1) * lh, mw - 12, { t, k: 'instr' }, size, { hl: waste(t) ? 'waste' : addr(t) ? 'on' : null, waste: waste(t) && a > 0.5 }));
      let bottom = top + 8 + (lines.length + 1) * lh;
      if (L.narrow) {
        // a row for each compiler: its name, then its two instructions on one line
        const y = bottom + 8;
        cols.forEach(([cls, nm, ls], j) => {
          const yy = y + 12 + j * 17;
          k.text(pad, yy, nm, `cm-col-h ${cls}`, { parent: g, size: 11.5, max: 70 });
          k.text(pad + 74, yy, ls.join('　'), 'mono cm-asm', { parent: g, size: 11, max: W - 76 });
        });
        bottom = y + 12 + (cols.length - 1) * 17;
      } else {
        const ox = pad + mw + 24, ow = W - mw - 24;
        cols.forEach(([cls, nm, ls], j) => {
          const y = top + j * (lh * 3 + 22);
          k.text(ox, y, `${nm}：${ls.length} 命令`, `cm-col-h ${cls}`, { parent: g, size: 13 });
          ls.forEach((t, i) => asmLine(k, g, ox + 6, y + 8 + (i + 1) * lh, ow - 12, { t, k: 'instr' }, size, {}));
          bottom = Math.max(bottom, y + 8 + 3 * lh);
        });
      }
      const ny = bottom + (L.narrow ? 16 : 30);
      if (ny < k.h - 4) k.text(pad, ny, '赤：何もしない 3 命令（push r2・pop r2・次への jmp）', 'cm-note', { parent: g, size: 12, max: W, opacity: a });
      if (ny + 20 < k.h - 2) k.text(pad, ny + 20, '青：毎回作り直す i の番地', 'cm-note', { parent: g, size: 12, max: W, opacity: a });
      return;
    }
    if (s === 1) {
      head(k, g, pad, pad + 14, 'count の main の命令の数（x86-64 は別の CPU）', 14, W);
      const rows = [['mlc', 'mlc', V.mainWords, overhead], ['gcc', 'gcc -O0', V.gcc0Main], ['gcc', 'gcc -O2', V.gcc2Main], ['clang', 'clang -O0', C.cc['clang -O0'] && C.cc['clang -O0'].count], ['clang', 'clang -O2', V.clang2Main]].filter((r) => r[2]);
      const big = Math.max(...rows.map((r) => r[2])), top = pad + 36, rh = L.narrow ? 32 : clamp((k.h - top - 150) / rows.length, 36, 64), lw = L.narrow ? 70 : 96, bw = W - lw - 44;
      rows.forEach(([cls, name, n, waste], j) => {
        const y = top + j * rh, a = appear(k, u, j * 0.1, j * 0.1 + 0.5);
        k.text(pad, y + rh / 2 + 4, name, `cm-col-h ${cls}`, { parent: g, size: 12.5 });
        k.rect(pad + lw, y + rh / 2 - 9, (n / big) * bw * a, 18, `cm-bar ${cls}`, 3, g);
        if (waste) k.rect(pad + lw + ((n - waste) / big) * bw * a, y + rh / 2 - 9, (waste / big) * bw * a, 18, 'cm-bar waste', 3, g);
        k.text(pad + lw + (n / big) * bw * a + 6, y + rh / 2 + 5, nf(n), 'cm-reg-v', { parent: g, size: 13 });
      });
      const ny = top + rows.length * rh + 16;
      k.text(pad, ny, `赤：番地を作る 2 命令と push・pop（${V.overhead} 語、${V.overheadPct}）`, 'cm-note', { parent: g, size: 12, max: W });
      if (ny + 22 < k.h - 2) k.text(pad, ny + 22, `条件だけで ${V.iter} 回 × ${V.condIns} + ${V.jgAt} = ${nf(V.checkIns)} 命令`, 'callout', { parent: g, size: 12.5, max: W });
      return;
    }
    // s === 2: the same condition as GCC and Clang keep it between the tree and the instructions
    head(k, g, pad, pad + 14, 'while (i <= 10) の、途中の形（IR）', 14, W);
    const P = [['mlc', '途中の形は無い：木 → .masm', ['While(Binary: LTE(i, 10), Block)']], ['gcc', 'GCC の GIMPLE（-fdump-tree-gimple）', C.ir.gimple || []],
      ['clang', 'LLVM IR -O0：i はメモリ', C.ir['llvm -O0'] || []], ['clang', 'LLVM IR -O2：i は値（SSA）', C.ir['llvm -O2'] || []]];
    const lh = L.narrow ? 14 : 26, size = L.narrow ? 11 : 14, hd = L.narrow ? 20 : 30;
    let y = pad + (L.narrow ? 30 : 42);
    P.forEach(([cls, title, ls], j) => {
      const a = appear(k, u, j * 0.18, j * 0.18 + 0.25), h = hd + ls.length * lh + 8;
      if (y + h > k.h + 4) return;
      k.rect(pad, y, W, h, 'cm-box', 7, g, { opacity: 0.3 + 0.7 * a });
      k.text(pad + 10, y + (L.narrow ? 15 : 20), title, `cm-col-h ${cls}`, { parent: g, size: L.narrow ? 12 : 13.5, max: W - 20, opacity: 0.3 + 0.7 * a });
      ls.forEach((t, i) => {
        const yy = y + hd + (i + 1) * lh - (L.narrow ? 3 : 6), phi = /= phi /.test(t);
        if (phi) k.rect(pad + 6, yy - size, W - 12, size * 1.4, 'cm-line on', 3, g, { opacity: a });
        k.text(pad + 14, yy, t, 'mono cm-asm', { parent: g, size, max: W - 28, opacity: 0.3 + 0.7 * a });
      });
      y += h + (L.narrow ? 4 : 14);
    });
    if (y + 20 < k.h) k.text(pad, y + 10, 'phi：入口から来たら 1、ループの終わりから来たら %3', 'callout', { parent: g, size: 12.5, max: W, opacity: appear(k, u, 0.75, 1) });
  },
};

// ---- the chapter: the course follows the step being read with these figures ----
course({
  V, X, FIGS, map: 'MyLangCompiler', minText: 11,
  sources: [
    `数：record.py が count.mln と ulib を、ルートが固定したコミットから build/course-sandbox/learn-compiler/rec/ に写し、システムがユーザーのプログラムを作るのと同じやり方（qa/runners/build_toolchain.py：mlc --line-info、myas、mllinker）でビルドした出力（${(C.date || '').slice(0, 10)}）。トークン、木、.masm、語、穴、行の表はそこから読み、命令の数もそこから数えた。共有の build/ には何も書いていない。`,
    `gcc と clang：同じ main を C で書き（record.py の COUNT_C）、この機械の ${(C.cc['gcc -O0'] || {}).version || 'gcc'} と ${(C.cc['clang -O0'] || {}).version || 'clang'} で -O0・-O2 の x86-64 のアセンブリ、GIMPLE、LLVM IR にした。`,
    '作り方：python3 docs/atlas/pages/learn-compiler/record.py が data/chapter.json を書き、make atlas がページにする。',
  ],
});
