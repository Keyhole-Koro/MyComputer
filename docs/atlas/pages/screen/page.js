// 画面と DOM: the desktop as the emulator showed it, beside the DOM the OS held at that moment. Pointing at the
// screen asks the recorded hit test (the OS's own answer, every HIT_STEP pixels) which node a click there reaches,
// and lights that node in the tree; pointing at a row of the tree draws where the node is.
const D = JSON.parse(document.getElementById('page-data').textContent);
const DOM = D.data['dom.json'];
const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
function el(tag, attrs, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const S = DOM.scale || 1;
const HIT = DOM.hits;
const byId = new Map(DOM.nodes.map((n) => [n.id, { ...n, kids: [] }]));
const roots = [];
for (const n of byId.values()) (byId.get(n.parent) ? byId.get(n.parent).kids : roots).push(n);
const ROLE = { root: '根', none: '枝', desktop: 'デスクトップ', toolbar: 'タスクバー', window: '窓', terminal: '端末', menubutton: 'メニュー', textarea: '文字の欄', text: 'ラベル', graph: 'グラフ', list: 'リスト' };
const show = (s) => String(s || '').replace(/\t+/g, ' ⇥ ').replace(/\n/g, ' ↵ ');
const short = (s, n = 34) => { s = show(s); return s.length > n ? `${s.slice(0, n)}…` : s; };
const label = (n) => (n.role === 'window' ? `「${n.text || n.name}」` : n.text ? `“${short(n.text, 28)}”` : n.name ? n.name : '');
const box = (n) => { const b = n.bounds; return b.width > 0 && b.height > 0 ? [b.x / S, b.y / S, b.width / S, b.height / S] : null; };
const path = (n) => { const out = []; for (let p = n; p; p = byId.get(p.parent)) out.unshift(p); return out; };
// How much of the screen the hit test gives each node.
const share = new Map();
for (const id of HIT.ids) share.set(id, (share.get(id) || 0) + 1);
const hitAt = (x, y) => {
  const c = Math.floor(x / HIT.step), r = Math.floor(y / HIT.step);
  return c < 0 || r < 0 || c >= HIT.cols || r >= HIT.rows ? 0 : HIT.ids[r * HIT.cols + c];
};

// ---- the screen ----
$('img').src = D.data['screen.png'];
const over = $('over');
const edges = el('g', { class: 'edge' }, over);
// Where the answer changes from one point to the next: the borders of what a click reaches.
{
  let d = '';
  const st = HIT.step;
  for (let r = 0; r < HIT.rows; r++) for (let c = 0; c < HIT.cols; c++) {
    const id = HIT.ids[r * HIT.cols + c];
    if (c + 1 < HIT.cols && HIT.ids[r * HIT.cols + c + 1] !== id) d += `M${(c + 1) * st} ${r * st}v${st}`;
    if (r + 1 < HIT.rows && HIT.ids[(r + 1) * HIT.cols + c] !== id) d += `M${c * st} ${(r + 1) * st}h${st}`;
  }
  el('path', { d, fill: 'none' }, edges);
}
const areas = el('g', {}, over);
const areaOf = new Map();
for (const id of share.keys()) {
  let d = '';
  HIT.ids.forEach((x, i) => { if (x === id) d += `M${(i % HIT.cols) * HIT.step} ${Math.floor(i / HIT.cols) * HIT.step}h${HIT.step}v${HIT.step}h-${HIT.step}z`; });
  areaOf.set(id, el('path', { class: 'area', d }, areas));
}
const hoverBox = el('rect', { class: 'box', visibility: 'hidden' }, over);
const selBox = el('rect', { class: 'box sel', visibility: 'hidden' }, over);
const tag = el('g', { class: 'tag', visibility: 'hidden' }, over);
const tagR = el('rect', { height: 20, rx: 4 }, tag), tagT = el('text', {}, tag);
function drawBox(r, n, b, withTag) {
  if (!b) { r.setAttribute('visibility', 'hidden'); if (withTag) tag.setAttribute('visibility', 'hidden'); return; }
  r.setAttribute('visibility', 'visible');
  r.setAttribute('x', b[0]); r.setAttribute('y', b[1]); r.setAttribute('width', b[2]); r.setAttribute('height', b[3]);
  if (!withTag) return;
  const t = `${ROLE[n.role] || n.role} #${n.id}`;
  tagT.textContent = t;
  const w = [...t].reduce((a, c) => a + (c.charCodeAt(0) > 0x2e80 ? 12 : 7.2), 0) + 12;
  const x = Math.min(1024 - w, Math.max(0, b[0])), y = b[1] >= 22 ? b[1] - 22 : Math.min(748, b[1] + b[3] + 2);
  tagR.setAttribute('x', x); tagR.setAttribute('y', y); tagR.setAttribute('width', w);
  tagT.setAttribute('x', x + 6); tagT.setAttribute('y', y + 10.5);
  tag.setAttribute('visibility', 'visible');
}

// ---- the tree ----
const rows = new Map();
function grow(n, ul) {
  const li = h('li', { role: 'treeitem' }, ul);
  const row = h('div', { class: `row${n.visible ? '' : ' off'}`, tabindex: '0' }, li);
  h('span', { class: 'role' }, row, ROLE[n.role] || n.role);
  h('span', { class: 'label' }, row, label(n) || n.name);
  h('span', { class: 'id' }, row, `#${n.id}`);
  row.addEventListener('pointerenter', () => hover(n, false));
  row.addEventListener('pointerleave', () => hover(null, false));
  row.addEventListener('click', () => select(n));
  row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(n); } });
  rows.set(n.id, row);
  if (n.kids.length) { const sub = h('ul', { role: 'group' }, li); for (const k of n.kids) grow(k, sub); }
}
for (const r of roots) grow(r, $('tree'));
$('tree-sub').textContent = `${DOM.nodes.length} 個の部品。後ろの子ほど手前に描かれる`;

// ---- pointing ----
let hovered = null, selected = null;
function hover(n, fromScreen) {
  hovered = n;
  for (const [id, r] of rows) r.classList.toggle('hover', !!n && id === n.id);
  for (const [id, a] of areaOf) a.classList.toggle('on', !!n && id === n.id);
  drawBox(hoverBox, n, n && box(n), true);
  if (n && fromScreen) rows.get(n.id)?.scrollIntoView({ block: 'nearest' });
}
function answer(x, y) {
  const id = hitAt(x, y);
  const n = byId.get(id);
  const a = $('answer');
  if (!n) { a.textContent = `(${Math.round(x)}, ${Math.round(y)})：どの部品にも当たらない。デスクトップの地です。`; return null; }
  const owner = path(n).reverse().find((p) => p.role === 'window');
  a.textContent = `(${Math.round(x)}, ${Math.round(y)})：hit test は ${ROLE[n.role] || n.role} #${n.id} ${label(n)} を答えた${owner && owner !== n ? `（${owner.text || owner.name} の窓の中）` : ''}。`;
  return n;
}
const shot = $('shot');
const point = (e) => { const r = shot.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 1024, ((e.clientY - r.top) / r.height) * 768]; };
shot.addEventListener('pointermove', (e) => hover(answer(...point(e)), true));
shot.addEventListener('pointerleave', () => hover(null, false));
shot.addEventListener('click', (e) => { const n = answer(...point(e)); if (n) select(n); });
$('map-btn').addEventListener('click', () => {
  const on = shot.classList.toggle('map');
  $('map-btn').classList.toggle('on', on);
  $('map-note').textContent = on ? `${HIT.cols * HIT.rows} 点（${HIT.step} px ごと）で hit test が答えた部品の境目` : '';
});

// ---- one node ----
function select(n) {
  selected = n;
  for (const [id, r] of rows) r.classList.toggle('sel', id === n.id);
  drawBox(selBox, n, box(n), false);
  const d = $('detail');
  d.replaceChildren();
  const t = h('h3', {}, d);
  t.append(`${ROLE[n.role] || n.role} ${label(n) || n.name}`);
  h('span', { class: 'id' }, t, `#${n.id}・role ${n.role}`);
  const dl = h('dl', { class: 'fields' }, d);
  const row = (k, v, mono) => { h('dt', {}, dl, k); const dd = h('dd', { class: mono ? 'mono' : '' }, dl); if (v instanceof Node) dd.append(v); else dd.textContent = v; return dd; };
  row('名前（name）', n.name ? show(n.name) : '（なし）', true);
  row('文字（text）', n.text ? short(n.text, 140) : '（なし）', true);
  if (n.value) row('値（value）', short(n.value, 80), true);
  const b = box(n);
  row('場所', b ? `x ${b[0]}、y ${b[1]}、幅 ${b[2]}、高さ ${b[3]}（UI の px）` : '場所を持たない');
  const chips = h('div', { class: 'chips' });
  for (const [k, on] of [['見える', n.visible], ['押せる（hit test の的）', n.hitTestable], ['フォーカス', n.focused], ['使える', n.enabled], ['チェック', n.checked]]) h('span', { class: `chip${on ? ' yes' : ''}` }, chips, k);
  row('状態', chips);
  const p = h('div', { class: 'path' });
  path(n).forEach((a, i) => { if (i) h('span', { class: 'sep' }, p, '›'); const l = h('a', { tabindex: '0' }, p, a.name || a.role); l.addEventListener('click', () => select(a)); });
  row('木の中の場所', p);
  const cells = share.get(n.id) || 0;
  const m = h('div');
  m.append(cells ? `画面の ${Math.round((cells / HIT.ids.length) * 1000) / 10}%（${cells} 点）で、押すとこの部品に届く` : 'どこを押してもこの部品には届かない');
  if (cells) h('i', {}, h('div', { class: 'meter' }, m)).style.width = `${(cells / HIT.ids.length) * 100}%`;
  row('押して届く広さ', m);
}

// ---- what to notice ----
const find = (test) => DOM.nodes.map((n) => byId.get(n.id)).find(test);
const system = find((n) => n.name === 'system');
const editorWin = find((n) => n.role === 'window' && n.name === 'Editor');
const tm = find((n) => n.role === 'window' && n.name === 'Task Manager');
const pos = find((n) => n.testId === 'editor-position');
const windows = DOM.nodes.filter((n) => n.role === 'window').map((n) => n.name);
const points = [
  system && ['木は 1 本', `画面の部品も、process・device・fs の枝も、同じ root の下にあります。画面に出るのは ui › desktop の枝だけです。`, system],
  editorWin && tm && ['手前の窓が答える', `窓は desktop の子で、並びは ${windows.join('、')} の順。後ろの子ほど手前に描かれ、hit test も手前の Editor から当たります。`, tm],
  pos && ['ラベルは押せない', `「${pos.text}」のようなラベルは hit test の的ではありません。そこを押すと、ラベルを持つ窓が答えます。`, pos],
  pos && pos.name !== pos.text && ['名前と文字は別', `位置のラベルは、名前が「${pos.name}」のままで、文字が「${pos.text}」。窓も、名前は「${editorWin ? editorWin.name : ''}」、文字は「${editorWin ? editorWin.text : ''}」です。`, pos],
].filter(Boolean);
for (const [t, d, n] of points) {
  const card = h('div', { class: 'point' }, $('points'));
  h('b', {}, card, t); h('p', {}, card, d);
  const b = h('button', { type: 'button' }, card, `${ROLE[n.role] || n.role} #${n.id} を見る`);
  b.addEventListener('click', () => { select(n); rows.get(n.id).scrollIntoView({ block: 'center' }); $('shot').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
}
const repos = Object.entries(DOM.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
for (const t of [
  `記録：「${DOM.title}」（${(DOM.date || '').slice(0, 10)}、docs/atlas/pages/record.py）。MyOS をエミュレータで起動し、Editor に x を打ち、Task Manager を開いてから、画面（screen.screenshot）と DOM（dom.snapshot）を取りました。ソースは ${repos}。`,
  `画面を指して出る答えは、ページが場所から推し量ったものではなく、記録の時に OS の hit test（dom.hit_test）に ${HIT.step} px ごと ${HIT.ids.length} 点を聞いた答えです。その間の点は、いちばん近い点の答えを使います。`,
  '画面の絵は UI の 2 倍の画素で描かれたものを半分にしたもので、場所の数も UI の px（半分）で書いています。',
]) h('li', {}, $('sources'), t);
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
select(find((n) => n.testId === 'editor-text') || roots[0]);
