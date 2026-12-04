// コンパイラの断面: main of system/MyOS/user/apps/count.mln through every stage the build keeps. The sheet on the
// left is the function line by line, with a square for each machine instruction the line became; the section on
// the right cuts through one line: its tokens, its part of the tree, its assembly and the words myas made of it.
// Pointing at any piece lights up what it came from and what it became in every stage; a word can be taken
// apart into its bit fields. Every number on the page is counted here from data/compiler.json.
const D = JSON.parse(document.getElementById('page-data').textContent);
const C = D.data['compiler.json'];
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
// Text with code: strings stay text, [x] becomes <code>x</code>.
function say(parent, parts) {
  for (const p of parts) {
    if (p == null || p === false) continue;
    if (Array.isArray(p)) h('code', {}, parent, p[0]);
    else parent.append(String(p));
  }
  return parent;
}
const fmt = new Intl.NumberFormat('ja-JP');
const HEX = (n, w = 8) => (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
const AD = (a) => `0x${HEX(a)}`;
const SIGNED = (n) => (n < 0 ? `−${-n}` : `+${n}`);

const T = C.tokens, TR = C.tree, M = C.masm, W = C.words;
const [L0, L1] = C.range, [T0, T1] = C.tokenRange;
const LINES = []; for (let l = L0; l <= L1; l++) LINES.push(l);
const FILE = C.source.split('/').pop();

// ---- who owns what ----
const tokOwner = new Map();
TR.forEach((n) => n.own.forEach((i) => tokOwner.set(i, n.id)));
const kidsOf = TR.map(() => []);
TR.forEach((n) => { if (n.parent != null) kidsOf[n.parent].push(n.id); });
const lineOf = [];
function firstLine(id) {
  if (lineOf[id] !== undefined) return lineOf[id];
  const n = TR[id];
  let l = n.own.length ? T[n.own[0]].line : null;
  if (l == null) for (const k of kidsOf[id]) { l = firstLine(k); if (l != null) break; }
  return (lineOf[id] = l);
}
TR.forEach((n) => firstLine(n.id));
TR.forEach((n) => { if (lineOf[n.id] == null) lineOf[n.id] = lineOf[n.parent]; });
const codeNode = (id) => (TR[id].role === 'prop' ? TR[id].parent : id);
const subtree = (id) => { const out = [id]; for (const k of kidsOf[id]) out.push(...subtree(k)); return out; };
const wordOwner = W.map((w) => M[w.m].owner);
const wordLine = W.map((w, i) => lineOf[wordOwner[i]]);
const masmLine = M.map((m) => lineOf[m.owner]);
const tokensOn = (l) => { const out = []; for (let i = T0; i <= T1; i++) if (T[i].line === l) out.push(i); return out; };
const wordsOn = (l) => W.map((w, i) => i).filter((i) => wordLine[i] === l);
const nodesOn = (l) => TR.filter((n) => n.role === 'node' && lineOf[n.id] === l).map((n) => n.id);
const op = (w) => w.asm.split(' ')[0];

// ---- what each instruction is for ----
const ROLES = [
  ['calc', '計算と比較', 'add、cmp'],
  ['jump', '分岐', 'jmp、jg、jl'],
  ['call', '呼び出し', 'call'],
  ['const', '定数', 'movi、lui と addis'],
  ['mem', '変数の読み書き', 'load、store'],
  ['addr', '変数の番地づくり', 'mov rX, bp と addis'],
  ['stack', 'スタックの出し入れ', 'push、pop'],
  ['frame', '関数の入口と出口', ''],
];
const ROLE_NAME = Object.fromEntries(ROLES.map(([k, n]) => [k, n]));
function roleOf(i) {
  const w = W[i], m = M[w.m], o = op(w);
  if (TR[m.owner].kind === 'Function') return 'frame';
  if (m.what === 'addr') return 'addr';
  if (o === 'push' || o === 'pop') return 'stack';
  if (o === 'load' || o === 'store') return 'mem';
  if (o === 'movi' || o === 'lui' || (o === 'addis' && w.f === 'RL')) return 'const';
  if (['add', 'sub', 'cmp', 'and', 'or', 'xor', 'shl', 'shr'].includes(o)) return 'calc';
  if (o === 'call') return 'call';
  if (o[0] === 'j') return 'jump';
  return 'other';
}
const ROLE = W.map((w, i) => roleOf(i));
const count = (pred) => W.filter((w, i) => pred(i)).length;
const byRole = {};
ROLE.forEach((r) => { byRole[r] = (byRole[r] || 0) + 1; });

// ---- the numbers the page states ----
const nLines = LINES.length;
const nTokens = T1 - T0 + 1;
const nNodes = TR.filter((n) => n.role === 'node').length;
const nAsm = M.filter((m) => m.kind === 'instr').length;
const nWords = W.length;
const perLine = new Map(LINES.map((l) => [l, wordsOn(l).length]));
const maxN = Math.max(...perLine.values());
const maxLines = LINES.filter((l) => perLine.get(l) === maxN);
const showcase = maxLines[maxLines.length - 1];
const lineText = (l) => C.lines[l - 1].trim();
const upkeep = (byRole.addr || 0) + (byRole.stack || 0);
const twoWord = M.filter((m) => m.words && m.words.length === 2);
const nextJumps = W.map((w, i) => i).filter((i) => W[i].f === 'L' && op(W[i]) !== 'call' && W[i].fields[1].s === 4);
const argPairs = W.map((w, i) => i).filter((i) => M[W[i].m].what === 'arg' && op(W[i]) === 'pop');
const linked = W.map((w, i) => i).filter((i) => W[i].w !== W[i].o);
const tableLines = new Set(C.lineTable.map((e) => e.line));
const missing = LINES.filter((l) => perLine.get(l) > 0 && !tableLines.has(l));
const missingWords = missing.reduce((a, l) => a + perLine.get(l), 0);
// The line the table gives an address: the last entry at or before it.
const tableLineAt = (a) => { let best = null; for (const e of C.lineTable) if (e.a <= a && (!best || e.a >= best.a)) best = e; return best ? best.line : null; };
const chargedTo = [...new Set(missing.flatMap((l) => wordsOn(l).map((i) => tableLineAt(W[i].a))))].filter((x) => x != null).sort((a, b) => a - b);
const moduleCall = (l) => { const t = tokensOn(l); return t.length > 2 && T[t[0]].kind === 'IDENTIFIER' && T[t[1]].kind === 'DOT'; };

// ---- the words above the sheet ----
$('h1').textContent = `${C.app} の ${C.name} は ${nWords} 命令。うち ${upkeep} 命令は変数の番地づくりと push・pop`;
say($('lead'), [
  `mlc が ${FILE} の ${C.name} の ${nLines} 行をトークン、木、アセンブリへと変え、myas とリンカが ${fmt.format(nWords * 4)} バイトの機械語にします。`,
  `変数は毎回メモリから読み、式の値はスタックを通るので、`, [lineText(showcase)], ` の 1 行が ${maxN} 命令になります。`,
]);
const warn = [];
if (C.stale && C.stale.length) warn.push(`記録したとき、${C.stale.join('、')} がソースより古かった。`);
if (C.sameAsToday === false) warn.push('今の mlc でコンパイルし直すと、ビルドに残ったものと違った。下は記録したときのビルドのもの。');
if (warn.length) { $('warn').hidden = false; $('warn').textContent = warn.join(' '); }

const pipe = $('pipe');
const stages = [
  [nLines, '行', 'ソース', FILE],
  [nTokens, '個', 'トークン', `${C.app}_tokens.txt`],
  [nNodes, '個', '木のノード', `${C.app}_ast.txt`],
  [nAsm, '行', 'アセンブリ命令', `${C.app}.masm`],
  [nWords, '命令', `機械語（${fmt.format(nWords * 4)} バイト）`, `${C.app}.mbin`],
];
const BY = ['字句解析', '構文解析', 'コード生成', 'アセンブル・リンク'];
stages.forEach(([n, u, name, file], i) => {
  if (i) { const li = h('li', { 'aria-hidden': 'true' }, pipe); h('span', { class: 'by' }, li, BY[i - 1]); }
  const li = h('li', {}, pipe);
  const b = h('div', { class: 'st' }, li);
  h('b', {}, b, fmt.format(n)); h('span', {}, b, `${u}の${name}`); h('small', {}, b, file);
});

// ---- notes on the lines, each counted from the data ----
const notes = new Map();
const note = (l, parts, flag) => { if (!notes.has(l)) notes.set(l, []); notes.get(l).push({ parts, flag }); };
{
  const fnLine = lineOf[0];
  const frame = W.map((w, i) => i).filter((i) => ROLE[i] === 'frame');
  const firstBody = ROLE.findIndex((r) => r !== 'frame');
  const enter = frame.filter((i) => i < firstBody).length;
  const sp = W.find((w) => /^addis sp, -\d+$/.test(w.asm));
  const vars = TR.filter((n) => n.kind === 'VarDecl').length;
  note(fnLine, [`入口 ${enter} 命令と出口 ${frame.length - enter} 命令がこの行の分。`, sp ? `変数 ${vars} 個の置き場に sp を ${-sp.fields[2].s} バイト下げる。` : '']);
  const decl = TR.find((n) => n.kind === 'VarDecl');
  if (decl) {
    const name = TR.find((n) => n.parent === decl.id && n.kind === 'Name');
    const type = TR.find((n) => n.parent === decl.id && n.kind === 'Type');
    const typeWords = type ? subtree(type.id).filter((id) => wordOwner.includes(id)).length : 0;
    const off = W.find((w, i) => wordOwner[i] === decl.id && /^addis r\d, -\d+$/.test(w.asm));
    note(lineOf[decl.id], [typeWords === 0 ? '型の ' : '', typeWords === 0 && type ? [lineText(lineOf[decl.id]).split(' ')[0]] : '', typeWords === 0 ? ' は命令にならない。' : '',
      off && name ? `${name.value} の置き場は bp${SIGNED(off.fields[2].s).replace('+', '+')}。` : '']);
  }
  for (const n of TR.filter((x) => x.kind === 'While')) {
    const own = W.map((w, i) => i).filter((i) => wordOwner[i] === n.id && W[i].f === 'L');
    const jcc = own.find((i) => op(W[i]) !== 'jmp');
    const jmp = own.find((i) => op(W[i]) === 'jmp' && nextJumps.includes(i));
    if (jcc != null && jmp != null) note(lineOf[n.id], ['条件が成り立たないと ', [op(W[jcc])], ' で抜ける。成り立つときの ', [W[jmp].asm.split(' ')[0]], ' は +4、次の命令へ飛ぶだけ。']);
  }
  const rl = twoWord[0];
  if (rl) {
    const label = W[rl.words[0]].label, s = C.strings[label];
    note(masmLine[M.indexOf(rl)], ['文字列 ', [JSON.stringify(s ? s.text : '')], ` の番地 ${AD(W[rl.words[0]].full)} は 32 ビット。即値は 21 ビットなので `, ['lui'], ' と ', ['addis'], ' の 2 命令で作る。']);
  }
  const argLine = argPairs.map((i) => wordLine[i]).find((l) => W.some((w, j) => wordLine[j] === l && M[w.m].what !== 'arg' && op(w) === 'load'));
  if (argLine != null) note(argLine, ['引数は ', ['push'], ' して、すぐ ', ['pop r5'], ` で渡す。この関数の ${argPairs.length} 回とも同じ。`]);
  if (maxN) note(showcase, [`1 行で ${maxN} 命令。`, ROLES.filter(([k]) => wordsOn(showcase).some((i) => ROLE[i] === k)).map(([k, name]) => `${name} ${wordsOn(showcase).filter((i) => ROLE[i] === k).length}`).join('、') + '。']);
  const ret = TR.find((n) => n.kind === 'Return');
  const handoff = (C.entry || []).find((e) => /^mov r5, r1$/.test(e.asm));
  if (ret) {
    const j = nextJumps.find((i) => wordOwner[i] === ret.id);
    const sc = C.entryCall;
    note(lineOf[ret.id], ['値は ', ['r1'], ' に入れて返す。', ...(handoff ? ['呼んだ __START__ が ', ['mov r5, r1'], sc && sc.name ? ` で ${sc.name} のシステムコールに渡す。` : ' で r5 に移す。'] : []), j != null ? 'ここの jmp も次の命令へ。' : '']);
  }
  if (missing.length) note(missing[0], [`行の表（${C.app}.mbin.lines）に、番号に色の付いた行（${missing.join('・')}）が無い。その ${missingWords} 命令は、表では ${chargedTo.join('・')} 行目の分になる。`], true);
}

// ---- the sheet: the function line by line ----
const rows = $('rows');
const rowOf = new Map();
// indent: 'keep', 'trim' (none) or 'half' (the sheet: half the spaces, so a line fits).
function sourceLine(el, l, indent = 'keep') {
  const text = C.lines[l - 1];
  const lead = text.length - text.trimStart().length;
  el.append(indent === 'trim' ? '' : indent === 'half' ? ' '.repeat(Math.floor(lead / 2)) : text.slice(0, lead));
  let at = lead;
  for (const i of tokensOn(l)) {
    const t = T[i];
    if (t.col > at) el.append(text.slice(at, t.col));
    h('span', { class: 't', 'data-tok': i }, el, text.slice(t.col, t.col + t.len));
    at = t.col + t.len;
  }
  if (at < text.length) el.append(text.slice(at));
}
for (const l of LINES) {
  const row = h('div', { class: `row${perLine.get(l) ? '' : ' empty'}`, role: 'option', tabindex: '-1', 'data-line': l,
    'aria-label': `${l} 行目、${perLine.get(l)} 命令` }, rows);
  const no = h('span', { class: `no${missing.includes(l) ? ' nol' : ''}` }, row, l);
  if (missing.includes(l)) no.title = '行の表に無い行';
  sourceLine(h('span', { class: 'src' }, row), l, 'half');
  const ut = h('span', { class: 'u tok', 'aria-hidden': 'true' }, row);
  for (const i of tokensOn(l)) h('i', { 'data-tok': i }, ut);
  const un = h('span', { class: 'u node', 'aria-hidden': 'true' }, row);
  for (const id of nodesOn(l)) h('i', { 'data-node': id }, un);
  const ui = h('span', { class: 'u ins', 'aria-hidden': 'true' }, row);
  for (const i of wordsOn(l)) h('i', { class: `k-${ROLE[i]}`, 'data-word': i }, ui);
  for (const n of notes.get(l) || []) {
    const p = h('p', { class: 'note' }, row);
    if (n.flag) h('span', { class: 'flag' }, p, '注意 ');
    say(p, n.parts);
  }
  rowOf.set(l, row);
}
const roles = $('roles');
// The roles shown strong: null for all, else a list of role keys.
let roleOn = null;
function setRoles(keys) {
  roleOn = keys && roleOn && roleOn.join() === keys.join() ? null : keys;
  for (const x of roles.querySelectorAll('button[data-roles]')) {
    const on = !!roleOn && x.dataset.roles === roleOn.join();
    x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on));
  }
  paint();
}
for (const [k, name, ops] of ROLES) {
  if (!byRole[k]) continue;
  const b = h('button', { type: 'button', class: `k-${k}`, 'aria-pressed': 'false', title: ops, 'data-roles': k }, roles);
  h('i', {}, b); b.append(name); h('b', {}, b, ` ${byRole[k]}`);
  b.addEventListener('click', () => setRoles([k]));
}
{
  const sum = h('p', { class: 'sum' }, roles, `番地づくりとスタックの出し入れで ${upkeep} 命令、${nWords} 命令の ${Math.round((upkeep / nWords) * 100)}%。`);
  const both = h('button', { type: 'button', class: 'both', 'aria-pressed': 'false', 'data-roles': 'addr,stack' }, sum, `その ${upkeep} 命令だけを見る`);
  both.addEventListener('click', () => setRoles(['addr', 'stack']));
  sum.append('　役目を押すと、その命令だけが濃くなります。');
}

// ---- the section through one line ----
const sel = { line: showcase, word: null, pin: null, whole: false };
let hover = null;
function defaultWord(l) {
  const ws = wordsOn(l);
  const pick = (p) => ws.find(p);
  return pick((i) => W[i].f === 'RL') ?? pick((i) => ROLE[i] === 'calc') ?? pick((i) => ROLE[i] === 'call') ?? pick((i) => ROLE[i] === 'jump') ?? ws[0] ?? null;
}
function shownLines() { return sel.whole ? LINES : [sel.line]; }

function renderLens() {
  const ls = shownLines(), set = new Set(ls);
  $('lens').classList.toggle('whole', sel.whole);
  const title = $('lens-title'); title.replaceChildren();
  if (sel.whole) title.textContent = `関数全体（${L0}〜${L1} 行目）`;
  else { title.append(`${sel.line} 行目　`); h('code', {}, title, lineText(sel.line) || '（空行）'); }
  $('whole').classList.toggle('on', sel.whole); $('whole').setAttribute('aria-pressed', String(sel.whole));

  // ① the source
  const sb = $('src-box'); sb.replaceChildren();
  for (const l of ls) { const d = h('div', { class: 'code1' }, sb); if (sel.whole) h('span', { class: 'ln' }, d, l); sourceLine(d, l, sel.whole ? 'keep' : 'trim'); }
  const toks = ls.flatMap(tokensOn);
  $('src-sub').textContent = sel.whole ? `${FILE} の ${L0}〜${L1} 行目` : `${FILE} の ${sel.line} 行目`;

  // ② tokens
  const tb = $('tok-box'); tb.replaceChildren();
  const chips = h('div', { class: 'chips' }, tb);
  ls.forEach((l, k) => {
    const on = tokensOn(l);
    if (sel.whole) { if (k) h('span', { class: 'brk' }, chips); h('span', { class: 'lnh' }, chips, l); }
    for (const i of on) {
      const c = h('span', { class: 'chip', 'data-tok': i, tabindex: '0' }, chips);
      h('small', {}, c, T[i].kind);
      h('code', {}, c, T[i].kind === 'STRING_LITERAL' ? JSON.stringify(T[i].v) : T[i].v);
    }
  });
  $('tok-sub').textContent = toks.length ? `${toks.length} 個（空白とコメントは残らない）` : 'この行にトークンは無い';

  // ③ the tree: the lines of the dump this source line made, with what holds them
  const trb = $('tree-box'); trb.replaceChildren();
  const show = new Set(TR.filter((n) => set.has(lineOf[n.id]) || n.own.some((i) => set.has(T[i].line))).map((n) => n.id));
  const list = h('ul', { class: 'tree' }, trb);
  const ids = [...show].sort((a, b) => a - b);
  if (ids.length && !sel.whole) {
    const path = []; for (let p = TR[ids[0]].parent; p != null; p = TR[p].parent) if (!show.has(p)) path.unshift(TR[p].text.replace(/:\s*$/, '').replace(/\s+/g, ' '));
    if (path.length) h('li', { class: 'tr ctx' }, list, `${path.join(' › ')} の中`);
  }
  const minD = Math.min(...ids.map((id) => TR[id].d));
  ids.forEach((id) => {
    const n = TR[id];
    const li = h('li', { class: `tr ${n.role}`, 'data-node': id, tabindex: '0' }, list);
    h('span', { class: 'g' }, li, '  '.repeat(n.d - minD));
    li.append(n.text);
    const hidden = kidsOf[id].filter((k) => !show.has(k) && TR[k].role !== 'prop');
    if (hidden.length && !sel.whole) {
      const hl = hidden.map((k) => lineOf[k]);
      h('li', { class: 'tr more' }, list, `${'  '.repeat(n.d - minD + 1)}… 中の ${hidden.length} つは ${Math.min(...hl)}〜${Math.max(...hl)} 行目`);
    }
  });
  const nodeCount = ids.filter((id) => TR[id].role === 'node').length;
  $('tree-sub').textContent = ids.length ? `${C.app}_ast.txt の ${ids.length} 行、そのうちノード ${nodeCount} 個` : '';

  // ④⑤ assembly and words
  const ab = $('asm-box'); ab.replaceChildren();
  const grid = h('div', { class: 'asm', role: 'list' }, ab);
  const mids = M.map((m, i) => i).filter((i) => set.has(masmLine[i]));
  let last = null;
  for (const i of mids) {
    if (last != null && i !== last + 1) {
      const skipped = new Set(); for (let j = last + 1; j < i; j++) if (M[j].kind === 'instr') skipped.add(masmLine[j]);
      const sk = [...skipped].sort((a, b) => a - b);
      const r = h('div', { class: 'ar gap' }, grid);
      h('span', { class: 'a' }, r, sk.length ? `…（${sk.length > 1 ? `${sk[0]}〜${sk[sk.length - 1]}` : sk[0]} 行目の命令）…` : '…');
    }
    last = i;
    const m = M[i];
    if (m.kind === 'instr' && m.words.length === 1) wordRow(grid, m.words[0], m.text);
    else if (m.kind === 'instr') {
      const r = h('div', { class: 'ar lab', 'data-masm': i }, grid);
      const a = h('span', { class: 'a' }, r, m.text);
      h('span', { class: 'two' }, a, `→ myas が ${m.words.length} 命令に分ける`);
      for (const w of m.words) wordRow(grid, w, `  ${W[w].asm}`);
    } else {
      const r = h('div', { class: `ar ${m.kind === 'comment' ? 'note' : m.kind === 'dir' ? 'dir' : 'lab'}`, 'data-masm': i }, grid);
      h('span', { class: 'a' }, r, m.text);
    }
  }
  const ws = ls.flatMap(wordsOn);
  const asmN = mids.filter((i) => M[i].kind === 'instr').length;
  $('asm-sub').textContent = ws.length ? `${asmN} 行 → ${ws.length} 命令、${ws.length * 4} バイト` : 'この行は命令にならない';
  if (!ws.length) {
    const r = h('p', { class: 'say' }, ab);
    const owners = [...new Set(toks.map((i) => tokOwner.get(i)))].map((id) => TR[id]);
    const parts = ['この行のトークンは命令を作らない。'];
    for (const n of owners.filter((x) => x.kind === 'Block' && x.parent != null && lineOf[x.id] !== sel.line)) {
      parts.push('} は ', [TR[n.parent].text.split(':')[0]], `（${lineOf[n.id]} 行目）の終わり。`);
      if (TR[n.parent].kind === 'While') parts.push('先頭へ戻る jmp は、その行の分に数えている。');
      if (TR[n.parent].kind === 'Function') parts.push('出口の命令は、その行の分に数えている。');
    }
    say(r, parts);
  }
  renderDis();
  paint();
}
function wordRow(grid, wi, text) {
  const w = W[wi];
  const r = h('div', { class: `ar ins k-${ROLE[wi]}`, 'data-word': wi, role: 'listitem', tabindex: wi === sel.word ? '0' : '-1',
    'aria-label': `${AD(w.a)} ${w.asm}、${ROLE_NAME[ROLE[wi]] || ''}` }, grid);
  h('span', { class: 'a cell' }, r, text);
  h('span', { class: 'ad cell' }, r, AD(w.a));
  const bits = h('span', { class: 'cell' }, r);
  bitStrip(h('span', { class: 'bits', 'aria-hidden': 'true' }, bits), w);
  h('span', { class: 'hx cell' }, r, HEX(w.w));
}
function fieldOf(w, bit) { return w.fields.find((f) => bit <= f.hi && bit >= f.lo); }
function bitStrip(el, w) {
  for (let b = 31; b >= 0; b--) h('i', { class: `fo-${fieldOf(w, b).k}${(w.w >>> b) & 1 ? ' b1' : ''}` }, el);
}

// ---- one word, taken apart ----
const FIELD = { op: 'オペコード', ra: 'レジスタ a', rb: 'レジスタ b', imm: '即値', off: 'オフセット', pad: '使わない' };
function varOf(wi) {
  const n = TR[wordOwner[wi]];
  if (n.kind === 'Identifier') return n.value;
  const name = TR.find((x) => x.parent === n.id && x.kind === 'Name');
  return name ? name.value : null;
}
function explain(wi) {
  const w = W[wi], o = op(w), f = Object.fromEntries(w.fields.map((x) => [x.k, x]));
  const ra = f.ra && [f.ra.name], rb = f.rb && [f.rb.name];
  const target = w.to != null ? `${AD(w.a)} ${SIGNED(f.off.s)} = ${AD(w.to)}` : '';
  const out = [];
  switch (o) {
    case 'mov': out.push(...(f.ra.name === 'pc' ? [ra, ' に ', rb, ' を入れる。呼んだ所へ戻る。'] : [ra, ' ← ', rb, '。レジスタの値を写す。'])); break;
    case 'movi': out.push(ra, ` ← ${f.imm.v}。即値は 21 ビット。`); break;
    case 'lui': {
      const s = C.strings[w.label];
      out.push(ra, ` ← 0x${HEX(f.imm.v, 5)} << 11 = ${AD(f.imm.v * 2048)}。番地の上 21 ビット。`);
      if (s) out.push('次の ', ['addis'], ` が下 11 ビットを足して ${AD(w.full)}、`, [w.label], ' になる。', [w.label], ` は str（番地と長さ ${s.len}）で、文字列 `, [JSON.stringify(s.text)], ' を指す。');
      break;
    }
    case 'addis':
      if (w.f === 'RL') out.push(ra, ` ← `, ra, ` + 0x${HEX(f.imm.v, 3)}。`, [w.label], ` の番地 ${AD(w.full)} の下 11 ビット。`);
      else {
        out.push(ra, ` ← `, ra, ` ${SIGNED(f.imm.s)}。即値は 21 ビットの符号付き（0x${HEX(f.imm.v, 6)}）。`);
        const v = M[w.m].what === 'addr' ? varOf(wi) : null;
        if (v) out.push(ra, ` は bp${SIGNED(f.imm.s)}、変数 `, [v], ' の置き場の番地になる。');
        if (f.ra.name === 'sp') out.push('スタックに変数の置き場を空ける。');
      }
      break;
    case 'load': out.push(ra, ' ← メモリ[', rb, ']。4 バイト読む。'); break;
    case 'store': out.push('メモリ[', ra, '] ← ', rb, '。4 バイト書く。'); break;
    case 'push': out.push('sp を 4 下げ、そこへ ', ra, ' を書く。'); break;
    case 'pop': out.push(ra, ' ← メモリ[sp]、sp を 4 上げる。'); break;
    case 'add': out.push(ra, ' ← ', ra, ' + ', rb, '。'); break;
    case 'cmp': out.push(ra, ' − ', rb, ' を計算し、結果は捨ててフラグだけ残す。'); break;
    case 'call': {
      const c = C.callees[w.toName];
      out.push('戻る所（次の命令）を lr に入れて飛ぶ。飛び先 = ', [target], '、', [w.toName], c ? `（${c.file}、${c.size} バイト）` : '', '。');
      break;
    }
    default:
      if (o[0] === 'j') {
        const when = { jmp: 'いつも飛ぶ', jg: '前の cmp で大きかったら飛ぶ', jl: '前の cmp で小さかったら飛ぶ', jz: '0 なら飛ぶ', jnz: '0 でなければ飛ぶ' }[o] || '条件で飛ぶ';
        out.push(`${when}。飛び先 = `, [target], '（', [w.toName], '）。');
        if (f.off.s === 4) out.push('+4 は次の命令なので、飛んでも飛ばなくても同じ所へ行く。');
      } else out.push(o);
  }
  return out;
}
function renderDis() {
  const dis = $('dis'); dis.replaceChildren();
  const wi = sel.word;
  if (wi == null) { h('p', { class: 'say' }, dis, '命令を選ぶと、32 ビットをフィールドに分けて読みます。'); return; }
  const w = W[wi];
  const head = h('div', { class: 'dis-h' }, dis);
  h('b', {}, head, w.asm);
  h('span', { class: 'ad' }, head, AD(w.a));
  h('span', { class: 'hx' }, head, HEX(w.w));
  const nav = h('nav', { 'aria-label': '命令を動かす' }, head);
  const prev = h('button', { type: 'button', 'aria-label': '前の命令' }, nav, '←');
  const next = h('button', { type: 'button', 'aria-label': '次の命令' }, nav, '→');
  prev.disabled = wi === 0; next.disabled = wi === W.length - 1;
  prev.addEventListener('click', () => pickWord(wi - 1, true));
  next.addEventListener('click', () => pickWord(wi + 1, true));
  const big = h('div', { class: 'big' }, dis);
  const g = h('div', { class: 'bigbits', role: 'img', 'aria-label': `${w.asm} の 32 ビット：${w.fields.map((f) => `${FIELD[f.k]} ${f.hi}〜${f.lo} ビット`).join('、')}` }, big);
  for (let b = 31; b >= 0; b--) {
    const f = fieldOf(w, b);
    h('span', { class: 'n' }, g, b === f.hi || b === f.lo ? b : '');
  }
  for (let b = 31; b >= 0; b--) h('span', { class: `v fo-${fieldOf(w, b).k}${(w.w >>> b) & 1 ? ' b1' : ''}` }, g, (w.w >>> b) & 1);
  for (const f of w.fields) {
    const cell = h('span', { class: `fl fo-${f.k}` }, g);
    cell.style.gridColumn = `${32 - f.hi} / ${33 - f.lo}`;
    h('b', {}, cell, FIELD[f.k]);
    const width = f.hi - f.lo + 1;
    let v;
    if (f.k === 'op') v = `0x${HEX(f.v, 2)} = ${f.name}`;
    else if (f.k === 'ra' || f.k === 'rb') v = `${f.v} = ${f.name}`;
    else if (f.k === 'imm') v = w.f === 'RL' ? `0x${HEX(f.v, 6)}` : (f.s !== f.v ? `${f.s}（0x${HEX(f.v, 6)}）` : `${f.v}`);
    else if (f.k === 'off') v = `${SIGNED(f.s)} バイト`;
    else v = f.v ? `0x${HEX(f.v, Math.ceil(width / 4))}` : '0';
    cell.append(v);
    cell.title = `${FIELD[f.k]}（${f.hi}〜${f.lo} ビット、${width} ビット）：${v}`;
  }
  const p = say(h('p', { class: 'say' }, dis), explain(wi));
  if (w.w !== w.o) {
    const was = h('span', { class: 'was' }, p);
    say(was, ['myas が出したまま（リンク前）の ', [C.files.object.replace(/^build\/user\/obj\/[^/]+\/.*\//, 'obj/…/')], ` では ${HEX(w.o)}。`, w.f === 'L' ? '飛び先はまだ 0 で、' : '番地はまだ仮で、', 'リンカが埋めた。']);
  } else if (w.fixup) {
    say(h('span', { class: 'was' }, p), ['リンカはこの語も書き直しますが、値はリンク前と同じです。']);
  }
}

// ---- pointing: what lights up ----
function activeNode() {
  if (hover && hover.node != null) return hover.node;
  if (hover && hover.word != null) return wordOwner[hover.word];
  if (sel.pin != null) return sel.pin;
  if (sel.word != null) return wordOwner[sel.word];
  return null;
}
function paint() {
  const a = activeNode();
  const pointing = !!hover;
  const strong = new Set(), weak = new Set();
  if (a != null) {
    strong.add(a); strong.add(codeNode(a));
    for (const id of subtree(codeNode(a))) if (!strong.has(id)) weak.add(id);
  }
  const lvl = (id) => (strong.has(id) ? 'hi' : weak.has(id) ? 'lo' : null);
  for (const e of document.querySelectorAll('[data-tok]')) {
    const l = a == null ? null : lvl(tokOwner.get(+e.dataset.tok));
    e.classList.toggle('hi', l === 'hi'); e.classList.toggle('lo', l === 'lo');
    if (e.parentElement.classList.contains('u')) e.classList.toggle('dim', pointing && !l);
  }
  for (const e of document.querySelectorAll('[data-node]')) {
    const l = a == null ? null : lvl(+e.dataset.node);
    e.classList.toggle('hi', l === 'hi'); e.classList.toggle('lo', l === 'lo');
    if (e.parentElement.classList.contains('u')) e.classList.toggle('dim', pointing && !l);
  }
  const curWord = hover && hover.word != null ? hover.word : sel.word;
  for (const e of document.querySelectorAll('[data-word]')) {
    const wi = +e.dataset.word, l = a == null ? null : lvl(wordOwner[wi]);
    const inSheet = e.parentElement.classList.contains('u');
    const off = !!roleOn && !roleOn.includes(ROLE[wi]);
    if (inSheet) {
      e.classList.toggle('hi', l === 'hi' || wi === curWord);
      e.classList.toggle('dim', off || (pointing && !l && !roleOn));
      e.classList.toggle('pick', !!roleOn && !off);
    } else {
      for (const c of e.children) { c.classList.toggle('hi', l === 'hi'); c.classList.toggle('lo', l === 'lo'); }
      e.firstElementChild.classList.toggle('cur', wi === curWord);
      e.style.opacity = off ? '0.35' : '';
    }
  }
  for (const e of document.querySelectorAll('.ar[data-masm]')) {
    const l = a == null ? null : lvl(M[+e.dataset.masm].owner);
    e.firstElementChild.classList.toggle('lo', !!l);
  }
  $('lens').classList.toggle('dimmed', a != null);
  thread();
}
function thread() {
  const svg = $('thread'); svg.replaceChildren();
  if (sel.whole) return;
  const lens = $('lens').getBoundingClientRect();
  const ys = [];
  for (const id of ['src-box', 'tok-box', 'tree-box', 'asm-box']) {
    const box = $(id);
    const hit = box.querySelector('.hi, .ar.ins .cell.hi');
    if (!hit) continue;
    const r = hit.getBoundingClientRect();
    ys.push([r.top + r.height / 2 - lens.top, r.left - lens.left]);
  }
  if (ys.length < 2) return;
  const x = 10;
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.append(e); return e; };
  mk('line', { x1: x, x2: x, y1: ys[0][0], y2: ys[ys.length - 1][0] });
  for (const [y] of ys) mk('circle', { cx: x, cy: y, r: 4 });
}

// ---- choosing ----
function pickLine(l, focus) {
  sel.line = l; sel.pin = null; sel.word = defaultWord(l);
  for (const [k, r] of rowOf) { const on = k === l && !sel.whole; r.classList.toggle('sel', on); r.setAttribute('aria-selected', String(on)); r.tabIndex = k === l ? 0 : -1; }
  renderLens();
  if (focus) rowOf.get(l).focus();
}
function pickWord(wi, keepFocus) {
  if (wi < 0 || wi >= W.length) return;
  const l = wordLine[wi];
  if (!sel.whole && l !== sel.line) { pickLine(l); }
  sel.word = wi; sel.pin = null;
  renderDis();
  for (const e of document.querySelectorAll('.ar.ins[data-word]')) e.tabIndex = +e.dataset.word === wi ? 0 : -1;
  paint();
  const row = document.querySelector(`.ar.ins[data-word="${wi}"]`);
  if (row && keepFocus !== true) row.focus({ preventScroll: false });
  if (row && sel.whole) row.scrollIntoView({ block: 'nearest' });
}
function pin(id) {
  sel.pin = id;
  const own = W.map((w, i) => i).filter((i) => wordOwner[i] === codeNode(id));
  const any = own.length ? own : W.map((w, i) => i).filter((i) => subtree(codeNode(id)).includes(wordOwner[i]));
  if (any.length) { sel.word = any[0]; renderDis(); }
  paint();
}
function targetOf(e) {
  const t = e.target.closest('[data-word],[data-tok],[data-node]');
  if (!t) return null;
  if (t.dataset.word != null) return { word: +t.dataset.word };
  if (t.dataset.tok != null) return { node: tokOwner.get(+t.dataset.tok) };
  return { node: +t.dataset.node };
}
const same = (a, b) => (a && b ? a.word === b.word && a.node === b.node : a === b);
let raf = 0;
function setHover(v) { if (same(v, hover)) return; hover = v; if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
for (const area of [$('sheet'), $('lens')]) {
  area.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') setHover(targetOf(e)); });
  area.addEventListener('pointerleave', () => setHover(null));
  area.addEventListener('focusin', (e) => { const t = targetOf(e); if (t && !e.target.closest('.row')) setHover(t); });
  area.addEventListener('focusout', () => setHover(null));
}
$('sheet').addEventListener('click', (e) => {
  const sq = e.target.closest('.u.ins [data-word]');
  const row = e.target.closest('.row');
  if (!row) return;
  const l = +row.dataset.line;
  if (sel.whole) { sel.whole = false; }
  if (l !== sel.line || !row.classList.contains('sel')) pickLine(l);
  if (sq) pickWord(+sq.dataset.word, true);
  else { const t = e.target.closest('.src [data-tok]'); if (t) pin(tokOwner.get(+t.dataset.tok)); }
  if (innerWidth <= 1100) { const top = $('lens').getBoundingClientRect().top; if (top > innerHeight * 0.6) $('lens').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
});
rows.addEventListener('keydown', (e) => {
  const row = e.target.closest('.row'); if (!row) return;
  const l = +row.dataset.line;
  if (e.key === 'ArrowDown' && l < L1) { e.preventDefault(); pickLine(l + 1, true); }
  else if (e.key === 'ArrowUp' && l > L0) { e.preventDefault(); pickLine(l - 1, true); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (sel.whole) sel.whole = false; pickLine(l, true); }
});
$('lens').addEventListener('click', (e) => {
  const t = e.target.closest('[data-word],[data-tok],[data-node]');
  if (!t || t.closest('.dis')) return;
  if (t.dataset.word != null) pickWord(+t.dataset.word, true);
  else pin(t.dataset.tok != null ? tokOwner.get(+t.dataset.tok) : +t.dataset.node);
});
$('lens').addEventListener('keydown', (e) => {
  const t = e.target.closest('[data-word],[data-tok],[data-node]');
  if (!t) return;
  if (t.dataset.word != null && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const list = [...document.querySelectorAll('.ar.ins[data-word]')].map((x) => +x.dataset.word);
    const k = list.indexOf(+t.dataset.word) + (e.key === 'ArrowDown' ? 1 : -1);
    if (k >= 0 && k < list.length) pickWord(list[k]);
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (t.dataset.word != null) pickWord(+t.dataset.word);
    else pin(t.dataset.tok != null ? tokOwner.get(+t.dataset.tok) : +t.dataset.node);
  }
});
$('prev').addEventListener('click', () => { sel.whole = false; pickLine(Math.max(L0, sel.line - 1)); });
$('next').addEventListener('click', () => { sel.whole = false; pickLine(Math.min(L1, sel.line + 1)); });
$('whole').addEventListener('click', () => { sel.whole = !sel.whole; for (const r of rowOf.values()) r.classList.toggle('sel', !sel.whole && +r.dataset.line === sel.line); renderLens(); });
// A square in the sheet says which instruction it is.
const tip = $('tip');
$('sheet').addEventListener('pointermove', (e) => {
  const sq = e.target.closest('.u.ins [data-word]');
  if (!sq || e.pointerType !== 'mouse') { tip.hidden = true; return; }
  const w = W[+sq.dataset.word];
  tip.hidden = false; tip.replaceChildren();
  h('b', {}, tip, w.asm); tip.append(document.createElement('br'));
  tip.append(`${AD(w.a)}・${ROLE_NAME[ROLE[+sq.dataset.word]] || ''}`);
  tip.style.left = `${Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14)}px`;
  tip.style.top = `${Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 14)}px`;
});
$('sheet').addEventListener('pointerleave', () => { tip.hidden = true; });
addEventListener('resize', () => thread());

// ---- how it was recorded ----
const repos = Object.entries(C.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
const src = $('sources');
const li = (parts) => say(h('li', {}, src), parts);
const dir = C.files.masm.replace(/[^/]+$/, '');
const base = (p) => p.split('/').pop();
li(['元：ビルドが残した各段階のファイルです。', [dir], ' の ', [base(C.files.tokens)], '、', [base(C.files.tree)], '、', [base(C.files.masm)], '、', [base(C.files.myas)], '、', [base(C.files.object)],
  ` と、リンクした `, [C.files.linked], ' とその ', ['.map'], '・', ['.lines'], '。',
  C.stale && C.stale.length ? `${C.stale.join('、')} は ${C.source} より古いままでした。` : `どれも ${C.source} より新しいことを確かめました。`,
  `${(C.date || '').slice(0, 10)} に `, ['docs/atlas/pages/compiler/record.py'], ` が読みました。ソースは ${repos}。`]);
if (C.sameAsToday != null) li([C.sameAsToday ? '記録のとき、今の mlc で一時フォルダにコンパイルし直し、トークン・木・アセンブリがビルドのものと同じ（パスを除く）だと確かめました。' : '記録のとき、今の mlc でコンパイルし直すとビルドのものと違いました。ページはビルドに残ったほうです。']);
li(['トークンには位置が書かれていないので、ソースの中を順に探して行と列を付けました。木にも位置が無いので、木をソースの順にたどり、トークンを 1 つずつ割り当てました。関数の ', String(nTokens), ' 個のトークンは、どれも木のどこか 1 行に取られます。木のノードは、ノード、フィールド名（', ['Init:'], ' など）、属性（', ['Name:'], '、', ['pointers:'], ' など）を除いた行の数です。']);
li(['どの命令がどのノードのものかは、mlc がノードの種類ごとに書く順番（左の値を ', ['push'], '、右を作って ', ['pop'], '、それから ', ['add'], ' など）に沿って割り当て、mlc が書いたコメント（', ["; load local 'i' into r2"], ' など）とも合うことを確かめました。順番が変わると record.py は止まります。']);
li(['命令の役目はこのページの分け方です。', ['mov rX, bp'], ' と ', ['addis rX, -n'], ' の組を変数の番地づくり、関数のノードの命令を入口と出口にしました。']);
li(['「アセンブリ命令」は ', [base(C.files.masm)], ' の行のうち、ラベル・コメント・', ['.loc'], ' などの指示を除いた行です。', ['movi r1, sv_0'], ' のように番地を入れる行は、myas が 2 命令にします。']);
li(['ビットの分け方は ', ['toolchain/MyAssembler/src/codeGen.c'], ' の encode と ', ['runtime/MyEmulator/src/instruction.rs'], ' の decode に合わせています。上の 6 ビットがオペコード、次の 5 ビットずつがレジスタ、即値は下 21 ビット、飛ぶ命令のオフセットは下 26 ビットで、飛び先はその命令の番地からです。']);
if (missing.length) {
  const all = missing.every(moduleCall);
  const pc = C.plainCalls;
  li(['行の表（', [`${C.app}.mbin.lines`], '）は ', ['.loc'], ` から作られます。${missing.join('・')} 行目には `, ['.loc'], ` が無く、その命令は表では ${chargedTo.join('・')} 行目の分になります。`,
    all ? 'どれも ' : '', all ? ['ulib.print(…)'] : '', all ? ' のようにモジュール名を付けた呼び出しの文です。' : '',
    pc && pc.lines.length ? `${pc.file.split('/').pop()} の中の、モジュール名の無い呼び出しの文は ${pc.lines.length} 行のうち ${pc.withLoc.length} 行に .loc があります。` : '',
    ...(all ? ['mlc は ', ['ulib.print'], ' を 1 つの名前 ', ['ulib_print'], ' に置き換えるとき（', ['toolchain/MyLangCompiler/src/frontend/parser/parser_expr_postfix.c'], '）、新しい名前に行番号を付けません。それで文の行が 0 になり、', ['.loc'], ' が書かれません。'] : ['mlc の --line-info の抜けに見えます。'])]);
}
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
pickLine(sel.line);
