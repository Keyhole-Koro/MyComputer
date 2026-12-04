// 描く仕事の内訳: every call the system made for one key, as a tree whose widths are instructions (an icicle).
// Pressing a part opens it to the full width; the side lists the functions that spent the most instructions
// themselves inside it. The tour buttons open the parts worth looking at, with their numbers from the run.
const D = JSON.parse(document.getElementById('page-data').textContent);
const C = D.data['calls.json'];
const ROOT = C.tree;
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const N = (n) => fmt.format(Math.round(n));
function man(n) {
  if (n < 10000) return `${N(n)}`;
  const v = n / 10000;
  return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} 万`;
}
const pct = (a, b) => `${Math.round((a / b) * 100)}%`;
const LAYER = { os: 'OS（MyOS）', kernel: 'カーネル（MyKernel）', lib: 'ライブラリ（MyStdLib・MyAppFramework）', app: 'アプリ（Editor）', other: 'ほか' };

// ---- the tree ----
let count = 0;
const ALL = [];
(function walk(n, parent, depth) {
  n.id = count++; n.parent = parent; n.depth = depth; ALL.push(n);
  for (const c of n.c || []) walk(c, n, depth + 1);
})(ROOT, null, 0);
const named = (name) => ALL.filter((n) => n.n === name);
const sum = (nodes, f) => nodes.reduce((a, n) => a + f(n), 0);
const total = (name) => sum(named(name), (n) => n.v);
const calls = (name) => sum(named(name), (n) => n.k || 0);
const biggest = (name, under) => named(name).filter((n) => !under || ancestors(n).includes(under)).sort((a, b) => b.v - a.v)[0];
function ancestors(n) { const out = []; for (let p = n.parent; p; p = p.parent) out.unshift(p); return out; }
const shown = (n) => (n.parent ? n.n : n.n);

// ---- the icicle ----
const ROW = 27;
const DEPTH = 10;
const ice = $('ice');
const blocks = new Map();
let zoom = ROOT, marked = null, stop = null;
function place() {
  const W = ice.clientWidth;
  const seen = new Set();
  let deepest = 0;
  const lay = (n, x, d) => {
    const w = (n.v / zoom.v) * W;
    if (w < 0.6 || d > DEPTH) return;
    seen.add(n.id);
    deepest = Math.max(deepest, d);
    let b = blocks.get(n.id);
    if (!b) {
      b = h('div', { class: 'blk', tabindex: '-1' }, ice);
      b.node = n;
      b.addEventListener('click', () => open(n === zoom && n.parent ? n.parent : n, null));
      b.addEventListener('pointermove', (e) => tip(n, e));
      b.addEventListener('pointerleave', () => { $('tip').hidden = true; });
      blocks.set(n.id, b);
      b.style.opacity = '0';
    }
    b.className = `blk${n.l ? ` l-${n.l}` : ''}${n.rest ? ' rest' : ''}${!n.parent ? ' root' : ''}${w < 14 ? ' thin' : ''}${marked && n.n === marked ? ' mark' : ''}`;
    b.textContent = w >= 34 ? (n === zoom && n.parent ? `↑ ${n.n}` : n.n) : '';
    b.style.left = `${x}px`; b.style.width = `${Math.max(0.6, w - 1)}px`; b.style.top = `${d * ROW}px`;
    b.style.opacity = '1';
    b.style.display = '';
    let cx = x;
    for (const c of n.c || []) { lay(c, cx, d + 1); cx += (c.v / zoom.v) * W; }
  };
  lay(zoom, 0, 0);
  for (const [id, b] of blocks) if (!seen.has(id)) { b.style.opacity = '0'; b.style.display = 'none'; }
  ice.style.height = `${(deepest + 1) * ROW}px`;
}
function tip(n, e) {
  const t = $('tip');
  t.hidden = false;
  t.innerHTML = '';
  h('b', {}, t, n.n);
  t.append(document.createElement('br'));
  t.append(`${N(n.v)} 命令（全体の ${pct(n.v, ROOT.v)}${zoom !== ROOT ? `、広げた所の ${pct(n.v, zoom.v)}` : ''}）`);
  if (n.c) { t.append(document.createElement('br')); t.append(`自分で ${N(n.s)}、呼んだ先で ${N(n.v - n.s)}`); }
  if (n.k) { t.append(document.createElement('br')); t.append(`${N(n.k)} 回呼ばれた`); }
  if (n.l) { t.append(document.createElement('br')); t.append(LAYER[n.l]); }
  const x = Math.min(innerWidth - t.offsetWidth - 8, e.clientX + 14), y = Math.min(innerHeight - t.offsetHeight - 8, e.clientY + 14);
  t.style.left = `${x}px`; t.style.top = `${y}px`;
}

// ---- the crumbs, the scale, the words, the side list ----
function crumbs() {
  const c = $('crumbs');
  c.replaceChildren();
  for (const a of ancestors(zoom)) {
    const l = h('a', { tabindex: '0', role: 'button' }, c, a.n);
    l.addEventListener('click', () => open(a, null));
    l.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(a, null); });
    h('span', { class: 'sep' }, c, '›');
  }
  h('span', { class: 'here' }, c, zoom.n);
  $('scale').replaceChildren(h('span', {}, null, '0'), h('span', {}, null, `${N(zoom.v)} 命令`));
}
function note() {
  const el = $('note');
  if (stop) { el.textContent = stop.text(); return; }
  const n = zoom;
  el.textContent = n === ROOT
    ? `全部で ${N(ROOT.v)} 命令。どこかを押すと、そこを広げます。広げた所をもう一度押すと 1 つ上に戻ります。`
    : `${n.n}：${N(n.v)} 命令（全体の ${pct(n.v, ROOT.v)}）。自分で使ったのが ${N(n.s)}、呼んだ先が ${N(n.v - n.s)}${n.k ? `。${N(n.k)} 回呼ばれた` : ''}。`;
}
function selfs() {
  const by = new Map();
  (function add(n) {
    if (n.s > 0 && n.parent) { const e = by.get(n.n) || { s: 0, l: n.l, rest: n.rest }; e.s += n.s; by.set(n.n, e); }
    for (const c of n.c || []) add(c);
  })(zoom);
  const rows = [...by].filter(([, e]) => !e.rest).sort((a, b) => b[1].s - a[1].s).slice(0, 12);
  const ol = $('selfs');
  ol.replaceChildren();
  $('side-sub').textContent = `${zoom.n} の中で、呼んだ先を除いて自分で使った命令。押すと木の中のその関数に枠が付きます。`;
  const max = rows.length ? rows[0][1].s : 1;
  for (const [name, e] of rows) {
    const li = h('li', { class: `${e.l ? `l-${e.l}` : ''}${marked === name ? ' on' : ''}`, tabindex: '0' }, ol);
    h('span', { class: 'f', title: name }, li, name);
    h('span', { class: 'n' }, li, `${man(e.s)}・${pct(e.s, zoom.v)}`);
    const bar = h('span', { class: 'bar' }, li); h('i', {}, bar).style.width = `${(e.s / max) * 100}%`;
    const toggle = () => { marked = marked === name ? null : name; draw(); };
    li.addEventListener('click', toggle);
    li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') toggle(); });
  }
}
function draw() { place(); crumbs(); note(); selfs(); }
function open(n, s) {
  zoom = n; stop = s; if (!s) marked = null; else marked = s.mark || null;
  for (const b of document.querySelectorAll('#tour button')) b.classList.toggle('on', b.stop === s);
  $('tip').hidden = true;
  draw();
}

// ---- the stops worth looking at, with their numbers ----
const paint = total('compositor.present_frame');
const svc = ROOT.c.find((t) => /compositor/.test(t.n));
const editor = ROOT.c.find((t) => t.n === 'editor');
const window_ = biggest('dom_render.draw_window');
const label = window_ && biggest('graphics.draw_label_centered', window_);
const glyphs = label ? named('graphics.draw_glyph').filter((n) => ancestors(n).includes(label)) : [];
const glyphN = sum(glyphs, (n) => n.k || 0), glyphV = sum(glyphs, (n) => n.v);
const lines = named('graphics.draw_line');
const STOPS = [
  { label: '全体', at: () => ROOT, text: () => `x を 1 回打った仕事は全部で ${N(ROOT.v)} 命令（関数の出入り ${N(C.events)} 回）。${svc ? `${pct(svc.v, ROOT.v)} は service task（compositor.run）、` : ''}${editor ? `${pct(editor.v, ROOT.v)} は Editor です。` : ''}` },
  { label: '描く', at: () => biggest('compositor.present_frame'), text: () => `描いて画面に出すのは 2 回で ${N(paint)} 命令、全体の ${pct(paint, ROOT.v)}。1 回目は x が入った欄、2 回目はタイトルと位置。タイトルを変えると、窓の影まで含む全体とタスクバーが描き直しになります（dom.set_text）。` },
  named('dom_render.draw_terminal').length && { label: '隠れた Terminal', at: () => biggest('dom_render.draw_terminal'), text: () => `Editor の後ろの Terminal も描いています（${calls('dom_render.draw_terminal')} 回、${N(total('dom_render.draw_terminal'))} 命令、描く仕事の ${pct(total('dom_render.draw_terminal'), paint)}）。描き直す範囲に掛かる部品は、手前の窓にふさがれる所でも奥から順に全部描くからです。x が入った欄そのものは ${N(total('dom_render.draw_text_area'))} 命令でした。` },
  window_ && { label: '窓を描く', at: () => window_, text: () => `窓 1 枚を描くのに ${N(window_.v)} 命令（${window_.k} 回）。影と角の丸い枠は 2D DMA に頼むので安く、文字と線が高い。` },
  label && glyphN && { label: '窓の文字', at: () => label, mark: 'graphics.draw_glyph', text: () => `タイトルの文字を描くのに ${N(label.v)} 命令。文字 1 つ（draw_glyph）に平均 ${N(glyphV / glyphN)} 命令かかり、${glyphN} 文字描いています。` },
  lines.length && { label: '線を 1 点ずつ', at: () => biggest('graphics.draw_line'), mark: 'graphics.put_pixel', text: () => `窓の × と右下のつまみは、線を 1 点ずつ put_pixel で描きます。draw_line ${calls('graphics.draw_line')} 本で ${N(total('graphics.draw_line'))} 命令、点は ${calls('graphics.put_pixel')} 個。` },
  named('dom_render.draw_taskbar').length && { label: 'タスクバー', at: () => biggest('dom_render.draw_taskbar'), text: () => `タイトルが変わったので、タスクバーのボタンも描き直します。${N(total('dom_render.draw_taskbar'))} 命令。` },
  named('dom_hit_test.find_at').length && { label: '指している部品を探す', at: () => biggest('dom_hit_test.find_at'), text: () => `DOM が変わるたびに、ポインタの下にある部品を木から探し直します（${calls('dom_hit_test.find_at')} 回、${N(total('dom_hit_test.find_at'))} 命令）。` },
  editor && { label: 'Editor', at: () => editor, text: () => `Editor は ${N(editor.v)} 命令。${named('Editor..view_update').length ? `そのうち ${N(total('Editor..view_update'))} は view_update で、イベントのたびに画面の属性を読み直し、変わったものだけを OS に送ります。` : ''}` },
].filter(Boolean);
const tour = $('tour');
for (const s of STOPS) {
  const b = h('button', { type: 'button' }, tour, s.label);
  b.stop = s;
  b.addEventListener('click', () => open(s.at() || ROOT, s));
}

// ---- the rest of the page ----
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('h1').textContent = `x 1 文字の仕事の ${pct(paint, ROOT.v)} は、描くこと`;
$('lead').textContent = `Editor に x を 1 回打ったときの、すべての呼び出しを木にしました。横の長さが命令の数です。押すとそこを広げ、右にはその中で自分で命令を使った関数が並びます。`;
const lg = $('legend');
for (const k of ['os', 'kernel', 'lib', 'app']) { const s = h('span', { class: `l-${k}` }, lg); h('i', {}, s); s.append(LAYER[k]); }
const points = [
  ['描くのがいちばん重い', `2 回の描画で ${man(paint)} 命令。x を DOM に入れるのは千命令にもなりません。`, '描く'],
  named('dom_render.draw_terminal').length && ['隠れた窓も描く', `Editor の後ろの Terminal を描くのに ${man(total('dom_render.draw_terminal'))} 命令。x の入った欄の ${Math.round(total('dom_render.draw_terminal') / Math.max(1, total('dom_render.draw_text_area')))} 倍です。手前にふさがれる所も奥から描くからです。`, '隠れた Terminal'],
  label && glyphN && ['文字 1 つに約 ' + N(glyphV / glyphN) + ' 命令', 'フォントの形を 1 文字ずつ写すので、タイトルが長いほど高くなります。', '窓の文字'],
  lines.length && ['線は 1 点ずつ', `× とつまみの線は put_pixel を ${calls('graphics.put_pixel')} 回。塗りつぶしは 2D DMA でまとめて描きます。`, '線を 1 点ずつ'],
  named('dom_hit_test.find_at').length && ['変わるたびに探し直す', `ポインタの下の部品探しが ${pct(total('dom_hit_test.find_at'), ROOT.v)}。ポインタは動いていなくても、DOM が変われば探します。`, '指している部品を探す'],
].filter(Boolean);
const pl = $('points');
for (const [t, d, at] of points) {
  const card = h('div', { class: 'point' }, pl);
  h('b', {}, card, t); h('p', {}, card, d);
  const b = h('button', { type: 'button' }, card, '木で見る');
  b.addEventListener('click', () => { const s = STOPS.find((x) => x.label === at) || STOPS[0]; open(s.at() || ROOT, s); $('ice').scrollIntoView({ block: 'center', behavior: 'smooth' }); });
}
const src = $('sources');
const repos = Object.entries(C.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
for (const t of [
  `記録：「${C.title}」（${(C.date || '').slice(0, 10)}、docs/atlas/pages/record.py）。MyOS をエミュレータで起動し、Editor に x を打って、Editor が返事を受け取って眠り、画面がそれを映すまでの、すべての関数の出入り（${N(C.events)} 件）と割り込みを残しました。ソースは ${repos}。`,
  '命令は、出来事から次の出来事までに CPU が実行した数を、そのとき一番内側にいた関数に足したものです。関数の幅は、自分の分と、呼んだ先の分の合計です。',
  '「⏎ 割り込み」「⏎ OS_CALL」は、割り込みや syscall でカーネルに入ってから戻るまでです。記録より前から続いていた呼び出しの中で使った分は、そのスレッドの行に入れています。',
  `全体の ${0.05}% に満たない呼び出しは「ほか」にまとめています。色は地図の層で、その関数のソースがどの層にあるかです。`,
  'キーを打つ流れの動画（手描き）は別の記録から作っているので、命令の数は少し違います。',
]) h('li', {}, src, t);
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
open(ROOT, STOPS[0]);
addEventListener('resize', () => place());
