// カーネルの地図: kernel_linked.mbin as a treemap whose areas are bytes. Code is grouped by repository, directory
// and file down to each function; data by the layer and the module that owns it down to each variable. Pressing a
// region opens it; the search box finds functions and data by name.
const D = JSON.parse(document.getElementById('page-data').textContent);
const IMG = D.data['image.json'];
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const KB = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : n >= 1024 ? `${fmt.format(Math.round(n / 102.4) / 10)} KB` : `${n} バイト`);
const pct = (a, b) => `${Math.round((a / b) * 100)}%`;
const LAYER = { os: 'OS（MyOS）', kernel: 'カーネル（MyKernel）', lib: 'ライブラリ（MyStdLib）', app: 'アプリ', other: 'ほか' };

// ---- the tree: code by path, data by layer and module ----
const ROOT = { n: IMG.image, c: [] };
const code = { n: 'コード（text）', c: [] }, data = { n: 'データ（data）', c: [] };
ROOT.c.push(code, data);
const child = (at, name, l) => { let c = at.c.find((x) => x.n === name && !x.leaf); if (!c) { c = { n: name, c: [], l }; at.c.push(c); } return c; };
const segs = (p) => p.replace(/^(system|toolchain|runtime)\//, '').split('/').filter((s) => s !== 'src');
for (const f of IMG.files) {
  let at = code;
  for (const s of segs(f.path)) at = child(at, s, f.layer);
  at.file = f.path;
  for (const [name, size] of f.functions) at.c.push({ n: name, v: size, l: f.layer, leaf: true, kind: '関数' });
}
for (const [name, module, layer, size] of IMG.pieces) {
  const at = child(child(data, LAYER[layer] || layer, layer), module || '（名前だけ）', layer);
  at.c.push({ n: name, v: size, l: layer, leaf: true, kind: 'データ' });
}
(function total(n, parent, depth) {
  n.parent = parent; n.depth = depth;
  if (n.c) { n.v = 0; for (const c of n.c) { total(c, n, depth + 1); n.v += c.v; } n.c.sort((a, b) => b.v - a.v); n.count = n.c.reduce((a, c) => a + (c.leaf ? 1 : c.count), 0); }
})(ROOT, null, 0);
const leaves = [];
(function list(n) { if (n.leaf) leaves.push(n); else n.c.forEach(list); })(ROOT);
const where = (n) => { const out = []; for (let p = n; p; p = p.parent) out.unshift(p); return out; };

// ---- squarified treemap (Bruls, Huizing and van Wijk) ----
function squarify(items, x, y, w, hh) {
  const out = [];
  let rest = items.filter((n) => n.v > 0);
  const all = rest.reduce((a, n) => a + n.v, 0);
  if (!all || w <= 0 || hh <= 0) return out;
  const scale = (w * hh) / all;
  let row = [];
  const worst = (r, len) => {
    const s = r.reduce((a, n) => a + n.v * scale, 0);
    let mx = 0, mn = Infinity;
    for (const n of r) { mx = Math.max(mx, n.v * scale); mn = Math.min(mn, n.v * scale); }
    return Math.max((len * len * mx) / (s * s), (s * s) / (len * len * mn));
  };
  const flush = () => {
    if (!row.length) return;
    const s = row.reduce((a, n) => a + n.v * scale, 0);
    if (w >= hh) { const rw = s / hh; let yy = y; for (const n of row) { const nh = (n.v * scale) / rw; out.push([n, x, yy, rw, nh]); yy += nh; } x += rw; w -= rw; }
    else { const rh = s / w; let xx = x; for (const n of row) { const nw = (n.v * scale) / rh; out.push([n, xx, y, nw, rh]); xx += nw; } y += rh; hh -= rh; }
    row = [];
  };
  while (rest.length) {
    const len = Math.min(w, hh);
    if (!row.length || worst([...row, rest[0]], len) <= worst(row, len)) row.push(rest.shift());
    else flush();
  }
  flush();
  return out;
}

// ---- drawing ----
const tm = $('tm');
const tiles = new Map();
let zoom = ROOT, query = '';
let ids = 0;
const idOf = (n) => (n.id ??= ++ids);
function draw() {
  const W = tm.clientWidth, H = tm.clientHeight;
  const seen = new Set();
  const q = query.toLowerCase();
  const put = (n, x, y, w, hh, depth) => {
    if (w < 3 || hh < 3) return;
    const id = idOf(n);
    seen.add(id);
    let t = tiles.get(id);
    if (!t) {
      t = h('div', { class: 't' }, tm);
      t.head = h('div', { class: 'h' }, t);
      t.addEventListener('click', (e) => { e.stopPropagation(); open(n.leaf ? n.parent : n === zoom && n.parent ? n.parent : n); });
      t.addEventListener('pointermove', (e) => { e.stopPropagation(); tip(n, e); });
      t.addEventListener('pointerleave', () => { $('tip').hidden = true; });
      tiles.set(id, t);
    }
    t.className = `t${n.l ? ` l-${n.l}` : ''}${n.leaf ? ' leaf' : ' g'}${q && n.leaf && n.n.toLowerCase().includes(q) ? ' hit' : ''}`;
    t.style.left = `${x}px`; t.style.top = `${y}px`; t.style.width = `${w}px`; t.style.height = `${hh}px`;
    t.style.zIndex = String(depth);
    t.style.display = '';
    const room = w > 46 && hh > 16;
    t.head.replaceChildren();
    if (room) { t.head.append(n.n); if (!n.leaf && w > 120) h('small', {}, t.head, KB(n.v)); }
    if (n.leaf || depth >= 4) return;
    const top = room ? 18 : 2;
    const inner = squarify(n.c, x + 2, y + top, w - 4, hh - top - 2);
    for (const [c, cx, cy, cw, ch] of inner) put(c, cx, cy, cw, ch, depth + 1);
  };
  const first = squarify(zoom.c || [zoom], 0, 0, W, H);
  for (const [c, x, y, w, hh] of first) put(c, x, y, w, hh, 1);
  for (const [id, t] of tiles) if (!seen.has(id)) t.style.display = 'none';
  crumbs(); big();
}
function tip(n, e) {
  const t = $('tip');
  t.hidden = false; t.replaceChildren();
  h('b', {}, t, n.n);
  t.append(document.createElement('br'));
  t.append(`${KB(n.v)}（イメージの ${(Math.round((n.v / ROOT.v) * 1000) / 10)}%）`);
  if (!n.leaf) { t.append(document.createElement('br')); t.append(`中に ${fmt.format(n.count)} 個`); }
  if (n.leaf) { t.append(document.createElement('br')); t.append(`${n.kind}・${where(n).slice(1, -1).map((p) => p.n).join(' › ')}`); }
  if (n.l) { t.append(document.createElement('br')); t.append(LAYER[n.l] || n.l); }
  t.style.left = `${Math.min(innerWidth - t.offsetWidth - 8, e.clientX + 14)}px`;
  t.style.top = `${Math.min(innerHeight - t.offsetHeight - 8, e.clientY + 14)}px`;
}
function crumbs() {
  const c = $('crumbs'); c.replaceChildren();
  for (const a of where(zoom).slice(0, -1)) { const l = h('a', { tabindex: '0' }, c, a.n); l.addEventListener('click', () => open(a)); h('span', { class: 'sep' }, c, '›'); }
  h('span', { class: 'here' }, c, zoom.n);
  h('span', { class: 'size' }, c, `${KB(zoom.v)}・イメージの ${pct(zoom.v, ROOT.v)}`);
}
function big() {
  const ol = $('big'); ol.replaceChildren();
  const q = query.toLowerCase();
  const inside = []; (function list(n) { if (n.leaf) inside.push(n); else n.c.forEach(list); })(zoom);
  const rows = (q ? inside.filter((n) => n.n.toLowerCase().includes(q)) : inside).sort((a, b) => b.v - a.v).slice(0, 14);
  $('side-h').textContent = q ? `「${query}」を含むもの` : `${zoom === ROOT ? 'イメージの中' : `${zoom.n} の中`}で大きいもの`;
  if (q) $('found').textContent = `${inside.filter((n) => n.n.toLowerCase().includes(q)).length} 個（${zoom === ROOT ? '全体' : zoom.n} の中）`;
  else $('found').textContent = '';
  for (const n of rows) {
    const li = h('li', { tabindex: '0' }, ol);
    h('span', { class: 'f' }, li, n.n); h('span', { class: 'n' }, li, KB(n.v));
    h('span', { class: 'w' }, li, where(n).slice(1, -1).map((p) => p.n).join(' › '));
    const go = () => { open(n.parent); };
    li.addEventListener('click', go);
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }
}
function open(n) { zoom = n || ROOT; $('tip').hidden = true; draw(); }
tm.addEventListener('click', () => { if (zoom.parent) open(zoom.parent); });
$('q').addEventListener('input', (e) => { query = e.target.value.trim(); draw(); });
addEventListener('resize', draw);

// ---- the words ----
const textBytes = IMG.text[1] - IMG.text[0], dataBytes = IMG.data ? IMG.data[1] - IMG.data[0] : data.v;
const byLayer = {};
for (const n of leaves) byLayer[n.l] = (byLayer[n.l] || 0) + n.v;
const os = byLayer.os || 0;
$('h1').textContent = `カーネルのイメージ ${KB(ROOT.v)} の ${pct(os, ROOT.v)} は MyOS`;
$('lead').textContent = `MyKernel と MyOS と MyStdLib は、${IMG.image} という 1 つのイメージにリンクされています。コード ${KB(textBytes)} とデータ ${KB(dataBytes)} を、面積がバイト数の地図にしました。押すとそこを広げ、名前で探せます。`;
const bar = $('bar2');
for (const k of ['os', 'kernel', 'lib', 'other']) if (byLayer[k]) { const s = h('span', { class: `l-${k}`, title: `${LAYER[k]} ${KB(byLayer[k])}` }, bar); s.style.flex = String(byLayer[k]); }
const lg = $('legend');
for (const k of ['os', 'kernel', 'lib', 'other']) if (byLayer[k]) { const s = h('span', { class: `l-${k}` }, lg); h('i', {}, s); s.append(`${LAYER[k]} ${KB(byLayer[k])}（${pct(byLayer[k], ROOT.v)}）`); }
const files = []; (function list(n) { if (n.file) files.push(n); if (n.c) n.c.forEach(list); })(code);
files.sort((a, b) => b.v - a.v);
const fnBig = leaves.filter((n) => n.kind === '関数').sort((a, b) => b.v - a.v)[0];
const dataBig = leaves.filter((n) => n.kind === 'データ').sort((a, b) => b.v - a.v).slice(0, 3);
const points = [
  files[0] && ['いちばん大きいファイル', `${files[0].file} が ${KB(files[0].v)}。DOM を画面に描くコードです。2 番目は ${files[1] ? `${files[1].file}（${KB(files[1].v)}）` : ''}。`, files[0]],
  dataBig.length && ['データの大物', dataBig.map((n) => `${n.n}（${n.parent.n}、${KB(n.v)}）`).join('、') + '。列とフォントと DOM の表です。', dataBig[0].parent],
  fnBig && ['いちばん大きい関数', `${fnBig.n} が ${KB(fnBig.v)}。${fnBig.parent.file || fnBig.parent.n} にあります。`, fnBig.parent],
  ['コードとデータ', `コードが ${KB(textBytes)}、データが ${KB(dataBytes)}。データの ${pct(dataBig.reduce((a, n) => a + n.v, 0), dataBytes)} を上の 3 つが占めます。`, data],
].filter(Boolean);
for (const [t, d, n] of points) {
  const card = h('div', { class: 'point' }, $('points'));
  h('b', {}, card, t); h('p', {}, card, d);
  const b = h('button', { type: 'button' }, card, '地図で見る');
  b.addEventListener('click', () => { open(n); $('tm').scrollIntoView({ block: 'center', behavior: 'smooth' }); });
}
const repos = Object.entries(IMG.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
for (const t of [
  `元：build/${IMG.image} の記号表（.map）と行の表（.lines）を docs/atlas/pages/record.py が読んだものです。ソースは ${repos}。`,
  '関数の大きさは、その関数の始まりから次の関数の始まりまで。データの大きさも、次の記号までです。名前の後ろの [module:n] は、どのモジュールの非公開の記号かで、データはそのモジュールで分けています。',
  '色は地図の層で、ソースのある場所（system/MyOS、system/MyKernel、toolchain/MyStdLib）で決めています。アセンブリ（起動と割り込みの入口）はカーネルに入れました。',
]) h('li', {}, $('sources'), t);
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
open(ROOT);
