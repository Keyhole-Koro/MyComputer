// 全体の地図: every line of MyComputer's code as one map, opened one box at a time.
//
// The first view is placed by hand: the tools that make the system, what runs in the machine and the tools that
// look at it, with the parts of each and how a source file becomes the disk the machine boots. Every box below it
// is laid out from what it holds: folders and files in rows, those that import others above those they import;
// a file's own pieces (functions, types, data) in columns, in the order the file has them, as tall as their lines.
// Each box carries a small drawing of its inside. Pressing it moves the camera into the box, the small drawing
// grows into the next map, and the map it came from stays faint around the edge. The numbers are lines of code,
// bytes in kernel_linked.mbin, or instructions one typed key ran (data/whole.json, made by record.py).
const D = JSON.parse(document.getElementById('page-data').textContent);
const DATA = D.data['whole.json'];
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
function s(tag, attrs, parent, text) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---- numbers ----
const man = (n, unit) => (n >= 1e5 ? `${fmt.format(Math.round(n / 1e4))} 万${unit}` : n >= 1e4 ? `${(n / 1e4).toFixed(1)} 万${unit}` : `${fmt.format(n)} ${unit}`);
const KB = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : n >= 1024 ? `${fmt.format(Math.round(n / 102.4) / 10)} KB` : `${fmt.format(n)} バイト`);
const pct = (a, b) => (b ? (a / b >= 0.1 ? `${Math.round((a / b) * 100)}%` : a / b >= 0.001 ? `${((a / b) * 100).toFixed(1)}%` : '0.1% 未満') : '—');
const MEASURES = [
  { key: 'lines', label: '行数', say: (n) => man(n, '行'), none: '行が無い' },
  { key: 'bytes', label: 'カーネルのバイト', say: KB, none: 'カーネルのイメージに入っていない' },
  { key: 'instr', label: '1 打鍵の命令', say: (n) => man(n, '命令'), none: '1 打鍵では走っていない' },
];
let M = 0;
const say = (n) => (n.v[M] ? MEASURES[M].say(n.v[M]) : '—');

// ---- the tree ----
const KIND = { f: 'fn', p: 'decl', t: 'type', d: 'data' };
const KIND_LABEL = { root: '全体', part: '部品', dir: 'フォルダ', file: 'ファイル', fn: '関数', decl: '宣言', type: '型', data: 'データ' };
const GROUP = { make: '作る道具', run: '中で動くもの', see: '調べる道具' };
const LAYER_LABEL = { app: 'アプリ', lib: 'ライブラリ', os: 'OS', kernel: 'カーネル', emu: '機械', contract: '層のあいだの決まり' };
const byId = new Map();
const all = [];
function lift(raw, parent, i) {
  const n = Array.isArray(raw)
    ? { name: raw[0], kind: KIND[raw[1]], at: raw[2], v: [raw[3] || 0, raw[4] || 0, raw[5] || 0] }
    : { name: raw.n, kind: raw.k, v: raw.v, at: raw.at, m: raw.m, a: raw.a, p: raw.p, e: raw.e, r: raw.r, f: raw.f, desc: raw.d, key: raw.key };
  n.parent = parent;
  n.i = i;
  n.layer = (Array.isArray(raw) ? null : raw.l) || (parent && parent.layer) || null;
  n.group = (Array.isArray(raw) ? null : raw.g) || (parent && parent.group) || null;
  n.depth = parent ? parent.depth + 1 : 0;
  const kids = Array.isArray(raw) ? [] : raw.c || [];
  n.c = [];
  n.slug = '';
  if (parent) {   // a name the box already has gets ~2, ~3: the address must say which
    const k = (parent._seen.get(n.name) || 0) + 1;
    parent._seen.set(n.name, k);
    n.slug = k > 1 ? `${n.name}~${k}` : n.name;
  }
  n._seen = new Map();
  // the address of a box: the names down to it, joined by / (a / or % inside a name is written %2F or %25)
  const esc = n.slug.replace(/%/g, '%25').replace(/\//g, '%2F');
  n.id = parent ? (parent.id ? `${parent.id}/` : '') + esc : '';
  byId.set(n.id, n);
  all.push(n);
  kids.forEach((c, j) => n.c.push(lift(c, n, j)));
  delete n._seen;
  return n;
}
const ROOT = lift(DATA.tree, null, 0);
const isBox = (n) => n.c.length > 0;
const colorClass = (n) => (n.layer ? `l-${n.layer}` : n.group ? `g-${n.group}` : 'l-other');
const lineage = (n) => { const out = []; for (let p = n; p; p = p.parent) out.unshift(p); return out; };
const REPOS = DATA.repos;
function filesUnder(n) {
  const out = [];
  (function walk(x) { if (x.kind === 'file') out.push(x); else x.c.forEach(walk); })(n);
  return out;
}
function pathOf(n) {
  if (n.kind === 'file') { const r = REPOS[n.f[0]]; return r.path ? `${r.path}/${n.f[1]}` : n.f[1]; }
  if (n.at != null && n.parent) return `${pathOf(n.parent)}:${n.at}`;
  const fs = filesUnder(n).map(pathOf);
  if (!fs.length) return '';
  let common = fs[0].split('/').slice(0, -1);
  for (const f of fs.slice(1)) { const p = f.split('/'); let k = 0; while (k < common.length && common[k] === p[k]) k++; common = common.slice(0, k); }
  return common.join('/');
}
function codeLink(n) {
  if (n.kind === 'root') return null;
  if (n.at != null && n.parent && n.parent.kind === 'file') {
    const f = n.parent, r = REPOS[f.f[0]];
    return r.url && `${r.url}/blob/${r.sha}/${f.f[1]}#L${n.at}-L${n.at + Math.max(1, n.v[0]) - 1}`;
  }
  if (n.kind === 'file') { const r = REPOS[n.f[0]]; return r.url && `${r.url}/blob/${r.sha}/${n.f[1]}`; }
  const fs = filesUnder(n);
  if (!fs.length || fs.some((f) => f.f[0] !== fs[0].f[0])) return null;
  const r = REPOS[fs[0].f[0]], p = pathOf(n);
  const rel = r.path ? p.slice(r.path.length + 1) : p;
  return r.url && `${r.url}/tree/${r.sha}/${rel}`;
}

// what the map's nodes, flows and pages say about a box
const ATLAS = DATA.atlas;
const FLOWS = DATA.flows;
const PAGES = DATA.pages;
const atlasUnder = new Map();
function atlasIn(n) {
  if (atlasUnder.has(n)) return atlasUnder.get(n);
  const out = [...(n.a || [])];
  for (const c of n.c) out.push(...atlasIn(c));
  atlasUnder.set(n, out);
  return out;
}
function pagesFor(n) {
  const here = new Set(), above = new Set();
  (function down(x) { (x.p || []).forEach((i) => here.add(i)); x.c.forEach(down); })(n);
  for (let p = n.parent; p; p = p.parent) (p.p || []).forEach((i) => { if (!here.has(i)) above.add(i); });
  return { here: [...here], above: [...above] };
}
function flowsFor(n) {
  const ids = new Set(atlasIn(n));
  return FLOWS.filter((f) => f.nodes.some((x) => ids.has(x)));
}

// ---- the stage ----
const stage = $('stage'), svg = $('map'), tip = $('tip');
let W = 800, H = 500;
const MG = 16, GAP = 14, VGAP = 24, RIM = 0.035;
const cache = new Map();
function measureStage() {
  const r = stage.getBoundingClientRect();
  W = Math.max(320, Math.round(r.width));
  H = Math.max(300, Math.round(r.height));
}

// text widths, for cutting names to fit
const ctx2d = document.createElement('canvas').getContext('2d');
const FONT_SANS = getComputedStyle(document.body).fontFamily;
const FONT_MONO = getComputedStyle(document.documentElement).getPropertyValue('--font-mono') || 'monospace';
function fit(text, px, font) {
  ctx2d.font = font;
  if (ctx2d.measureText(text).width <= px) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx2d.measureText(text.slice(0, mid) + '…').width <= px) lo = mid; else hi = mid - 1; }
  return lo > 0 ? text.slice(0, lo) + '…' : '';
}
const F_T1 = (big) => `650 ${big ? 15 : 13}px ${FONT_SANS}`;
const F_T2 = `400 11px ${FONT_SANS}`;
const F_TM = `600 12px ${FONT_MONO}`;

// ---- layouts: where each child of a box goes, in a scene of the stage's size ----
// The first view, by hand: [x, y, w, h] as shares of the stage, wide and tall.
const PLAN = {
  wide: {
    frames: { make: [0.008, 0.015, 0.25, 0.97], run: [0.272, 0.015, 0.47, 0.97], see: [0.756, 0.015, 0.236, 0.97] },
    boxes: {
      mlc: [0.018, 0.07, 0.23, 0.25], myas: [0.018, 0.335, 0.23, 0.12], ld: [0.018, 0.47, 0.23, 0.12],
      build: [0.018, 0.605, 0.23, 0.19], test: [0.018, 0.81, 0.23, 0.165],
      apps: [0.282, 0.07, 0.315, 0.11], sdk: [0.282, 0.195, 0.315, 0.085], os: [0.282, 0.295, 0.315, 0.26],
      kernel: [0.282, 0.57, 0.315, 0.17], firmware: [0.282, 0.755, 0.315, 0.07], machine: [0.282, 0.84, 0.315, 0.135],
      contracts: [0.607, 0.07, 0.125, 0.3], std: [0.607, 0.385, 0.125, 0.355],
      atlas: [0.766, 0.07, 0.216, 0.3], lsp: [0.766, 0.385, 0.216, 0.25], profiler: [0.766, 0.65, 0.216, 0.325],
    },
    made: [
      ['mlc', 'myas', '.masm', 'b', 't'], ['myas', 'ld', '.mobj', 'b', 't'], ['ld', 'build', '.mbin', 'b', 't'],
      ['build', 'machine', 'disk.img', 'r', 'l'], ['apps', 'mlc', '.mln', 'l', 'r'], ['machine', 'profiler', '記録', 'r', 'l'],
    ],
  },
  tall: {
    frames: { make: [0.015, 0.006, 0.97, 0.29], run: [0.015, 0.306, 0.97, 0.47], see: [0.015, 0.79, 0.97, 0.204] },
    boxes: {
      mlc: [0.03, 0.036, 0.455, 0.078], myas: [0.515, 0.036, 0.455, 0.078],
      build: [0.03, 0.124, 0.455, 0.078], ld: [0.515, 0.124, 0.455, 0.078], test: [0.03, 0.212, 0.455, 0.078],
      apps: [0.03, 0.338, 0.6, 0.06], sdk: [0.03, 0.404, 0.6, 0.048], os: [0.03, 0.458, 0.6, 0.11],
      kernel: [0.03, 0.574, 0.6, 0.078], firmware: [0.03, 0.658, 0.6, 0.042], machine: [0.03, 0.706, 0.6, 0.064],
      contracts: [0.645, 0.338, 0.325, 0.16], std: [0.645, 0.504, 0.325, 0.266],
      atlas: [0.03, 0.82, 0.3, 0.164], lsp: [0.35, 0.82, 0.3, 0.164], profiler: [0.67, 0.82, 0.3, 0.164],
    },
    made: [
      ['mlc', 'myas', '.masm', 'r', 'l'], ['myas', 'ld', '.mobj', 'b', 't'], ['ld', 'build', '.mbin', 'l', 'r'],
      ['machine', 'profiler', '記録', 'b', 't'],
    ],
  },
};

// The rectangle inside a box where the small drawing of its inside goes: the stage's shape, as big as fits.
function anatomy(b, root) {
  const band = b.w / b.h >= 2.2;
  b.band = band;
  if (!isBox(b.n)) return b;
  const pad = 8;
  let ax, ay, aw, ah;
  if (band) {
    const head = clamp(b.w * 0.52, 120, 320);
    ax = b.x + head; ay = b.y + pad; aw = b.w - head - pad; ah = b.h - 2 * pad;
  } else {
    const head = root && b.h >= 130 ? 60 : 46;
    ax = b.x + pad; ay = b.y + head; aw = b.w - 2 * pad; ah = b.h - head - pad;
  }
  if (aw < 28 || ah < 18) return b;
  const k = Math.min(aw / W, ah / H);
  const mw = W * k, mh = H * k;
  b.mini = { x: band ? ax + aw - mw : ax + (aw - mw) / 2, y: ay + (ah - mh) / 2, w: mw, h: mh };
  return b;
}

function rootLayout(n) {
  const plan = W / H >= 1.15 ? PLAN.wide : PLAN.tall;
  const at = (r) => ({ x: r[0] * W, y: r[1] * H, w: r[2] * W, h: r[3] * H });
  const boxes = n.c.map((c) => anatomy({ n: c, ...at(plan.boxes[c.key]), root: true }, true));
  const frames = Object.entries(plan.frames).map(([g, r]) => ({ g, title: GROUP[g], ...at(r) }));
  const byKey = new Map(boxes.map((b) => [b.n.key, b]));
  const made = plan.made.map(([a, b, label, sa, sb]) => ({ a: byKey.get(a), b: byKey.get(b), label, sa, sb })).filter((m) => m.a && m.b);
  return { boxes, frames, made, edges: edgesOf(n, boxes, true) };
}

// Strongly connected parts, so files that import each other share a row.
function ranks(k, E) {
  const adj = Array.from({ length: k }, () => []);
  for (const [i, j] of E) if (i !== j) adj[i].push(j);
  let index = 0;
  const idx = new Array(k).fill(-1), low = new Array(k).fill(0), on = new Array(k).fill(false), comp = new Array(k).fill(-1);
  const stack = [];
  let nc = 0;
  function strong(v) {
    idx[v] = low[v] = index++; stack.push(v); on[v] = true;
    for (const w of adj[v]) {
      if (idx[w] < 0) { strong(w); low[v] = Math.min(low[v], low[w]); } else if (on[w]) low[v] = Math.min(low[v], idx[w]);
    }
    if (low[v] === idx[v]) { let w; do { w = stack.pop(); on[w] = false; comp[w] = nc; } while (w !== v); nc++; }
  }
  for (let v = 0; v < k; v++) if (idx[v] < 0) strong(v);
  const cadj = Array.from({ length: nc }, () => new Set());
  const indeg = new Array(nc).fill(0);
  for (const [i, j] of E) { const a = comp[i], b = comp[j]; if (a !== b && !cadj[a].has(b)) { cadj[a].add(b); indeg[b]++; } }
  const level = new Array(nc).fill(0);
  const queue = [];
  for (let c = 0; c < nc; c++) if (!indeg[c]) queue.push(c);
  while (queue.length) {
    const c = queue.shift();
    for (const d of cadj[c]) { level[d] = Math.max(level[d], level[c] + 1); if (--indeg[d] === 0) queue.push(d); }
  }
  return comp.map((c) => level[c]);
}

function gridLayout(n) {
  const kids = n.c, k = kids.length;
  const E = (n.e || []).filter((e) => e[0] !== e[1]);
  let rank = ranks(k, E);
  const leafy = kids.every((c) => !isBox(c));
  const minW = leafy ? 120 : 150, minH = leafy ? 40 : 92;
  const maxRows = Math.max(1, Math.floor((H - 2 * MG + VGAP) / ((leafy ? 44 : 112) + VGAP)));
  let R = Math.max(...rank) + 1;
  if (R > maxRows) { rank = rank.map((r) => Math.floor((r * maxRows) / R)); R = maxRows; }
  const rows0 = Array.from({ length: R }, () => []);
  kids.forEach((c, i) => rows0[rank[i]].push(i));
  // biggest first, then each row ordered by where what it imports, or what imports it, sits
  for (const row of rows0) row.sort((a, b) => kids[b].v[0] - kids[a].v[0]);
  const pos = new Map();
  const place = () => rows0.forEach((row) => row.forEach((i, x) => pos.set(i, (x + 0.5) / row.length)));
  place();
  const preds = Array.from({ length: k }, () => []), succs = Array.from({ length: k }, () => []);
  for (const [i, j] of E) { succs[i].push(j); preds[j].push(i); }
  for (let sweep = 0; sweep < 3; sweep++) {
    for (const row of rows0) {
      const bary = (i, list) => { const xs = list.map((j) => pos.get(j)).filter((x) => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : pos.get(i); };
      row.sort((a, b) => bary(a, preds[a].concat(succs[a])) - bary(b, preds[b].concat(succs[b])));
      row.forEach((i, x) => pos.set(i, (x + 0.5) / row.length));
    }
  }
  // as many columns as make the cards largest, near 1.6 : 1
  let best = null;
  for (let cols = 1; cols <= k; cols++) {
    const rows = rows0.reduce((a, r) => a + Math.max(1, Math.ceil(r.length / cols)), 0);
    const cw = (W - 2 * MG - (cols - 1) * GAP) / cols, ch = (H - 2 * MG - (rows - 1) * VGAP) / rows;
    if (cw < minW * 0.7 || ch < minH * 0.55) continue;
    const score = Math.min(cw / 1.6, ch) * (cw >= minW && ch >= minH ? 1 : 0.6);
    if (!best || score > best.score) best = { cols, rows, cw, ch, score };
  }
  if (!best) {
    const cols = Math.max(1, Math.floor((W - 2 * MG + GAP) / (90 + GAP)));
    const rows = rows0.reduce((a, r) => a + Math.max(1, Math.ceil(r.length / cols)), 0);
    best = { cols, rows, cw: (W - 2 * MG - (cols - 1) * GAP) / cols, ch: Math.max(24, (H - 2 * MG - (rows - 1) * 6) / rows) };
  }
  const cw = Math.min(best.cw, leafy ? 260 : 380), ch = Math.min(best.ch, leafy ? 64 : 280);
  const vgap = best.rows > 1 ? Math.min(VGAP * 2.2, (H - 2 * MG - best.rows * ch) / (best.rows - 1)) : 0;
  const blockH = best.rows * ch + (best.rows - 1) * vgap;
  let y = Math.max(MG, (H - blockH) / 2);
  const boxes = new Array(k);
  for (const row of rows0) {
    for (let start = 0; start < Math.max(1, row.length); start += best.cols) {
      const part = row.slice(start, start + best.cols);
      if (!part.length) continue;
      const rowW = part.length * cw + (part.length - 1) * GAP;
      let x = (W - rowW) / 2;
      for (const i of part) { boxes[i] = anatomy({ n: kids[i], x, y, w: cw, h: ch }, false); x += cw + GAP; }
      y += ch + vgap;
    }
  }
  return { boxes, edges: edgesOf(n, boxes, false) };
}

// A file: its pieces in columns, in the file's order, each as tall as its lines (at least one line of text; on a
// small stage, a long file's pieces may get thinner than a line, and then they show their names when pointed at).
function fileLayout(n) {
  const ps = n.c, k = ps.length;
  const avail = H - 2 * MG;
  const minColW = W < 520 ? 92 : 150;
  const maxCols = Math.max(1, Math.min(k, Math.floor((W - 2 * MG + GAP) / (minColW + GAP))));
  const gap = 2;
  let minH = 15;
  function flow(scale, cols, place) {
    let col = 0, y = 0;
    for (let i = 0; i < k; i++) {
      const hp = Math.max(minH, ps[i].v[0] * scale);
      if (y > 0 && y + hp > avail) { col++; y = 0; }
      if (col >= cols) return false;
      if (place) place(i, col, y, Math.min(hp, avail));
      y += hp + (minH >= 8 ? gap : 0.5);
    }
    return true;
  }
  let best = null;
  for (const floor of [15, 8, 4, 1.5, 0.5]) {
    minH = floor;
    for (let cols = 1; cols <= maxCols; cols++) {
      if (!flow(0, cols)) continue;
      let lo = 0, hi = avail / Math.max(1, Math.min(...ps.map((p) => p.v[0] || 1)));
      for (let it = 0; it < 28; it++) { const mid = (lo + hi) / 2; if (flow(mid, cols)) lo = mid; else hi = mid; }
      const cw = (W - 2 * MG - (cols - 1) * GAP) / cols;
      const score = lo * Math.min(1, cw / 260);
      if (!best || score > best.score) best = { cols, scale: lo, cw, score };
    }
    if (best) break;
  }
  if (!best) best = { cols: maxCols, scale: 0, cw: (W - 2 * MG - (maxCols - 1) * GAP) / maxCols };
  const used = [];
  flow(best.scale, best.cols, (i, col, y, hp) => { used[col] = Math.max(used[col] || 0, y + hp); });
  const cols = used.length;
  const cw = Math.min(best.cw, 360);
  const blockW = cols * cw + (cols - 1) * GAP;
  const x0 = (W - blockW) / 2;
  const tallest = Math.max(...used);
  const y0 = MG + Math.max(0, (avail - tallest) / 2);
  const boxes = new Array(k);
  flow(best.scale, best.cols, (i, col, y, hp) => { boxes[i] = { n: ps[i], x: x0 + col * (cw + GAP), y: y0 + y, w: cw, h: hp, piece: true }; });
  return { boxes, edges: edgesOf(n, boxes, false), file: true };
}

function layoutOf(n) {
  if (!cache.has(n)) cache.set(n, n.kind === 'root' ? rootLayout(n) : n.kind === 'file' ? fileLayout(n) : gridLayout(n));
  return cache.get(n);
}

// the lines between the children of a box: imports and calls (e), and calls one key made (r)
function edgesOf(n, boxes, root) {
  const out = [];
  for (const [i, j, w] of n.e || []) if (i !== j && boxes[i] && boxes[j]) out.push({ a: boxes[i], b: boxes[j], w, kind: 'use' });
  for (const [i, j, instr, calls] of n.r || []) if (i !== j && boxes[i] && boxes[j]) out.push({ a: boxes[i], b: boxes[j], w: instr, calls, kind: 'run' });
  return out;
}

// ---- drawing ----
function route(a, b, sa, sb) {
  // where a line leaves or enters a box: the side facing the other box, as near the other's middle as fits
  const side = (r, sd, other) => {
    if (sd === 't') return [clamp(other.x + other.w / 2, r.x + 12, r.x + r.w - 12), r.y, 0, -1];
    if (sd === 'b') return [clamp(other.x + other.w / 2, r.x + 12, r.x + r.w - 12), r.y + r.h, 0, 1];
    if (sd === 'l') return [r.x, clamp(other.y + other.h / 2, r.y + 10, r.y + r.h - 10), -1, 0];
    return [r.x + r.w, clamp(other.y + other.h / 2, r.y + 10, r.y + r.h - 10), 1, 0];
  };
  if (!sa) {
    if (b.y >= a.y + a.h - 1) { sa = 'b'; sb = 't'; } else if (a.y >= b.y + b.h - 1) { sa = 't'; sb = 'b'; } else if (b.x >= a.x + a.w) { sa = 'r'; sb = 'l'; } else { sa = 'l'; sb = 'r'; }
  }
  const [x1, y1, dx1, dy1] = side(a, sa, b), [x2, y2, dx2, dy2] = side(b, sb, a);
  const d = Math.max(18, Math.hypot(x2 - x1, y2 - y1) * 0.4);
  const c1 = [x1 + dx1 * d, y1 + dy1 * d], c2 = [x2 + dx2 * d, y2 + dy2 * d];
  return { d: `M${x1},${y1} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${x2},${y2}`, end: [x2, y2], dir: [-dx2, -dy2], mid: bez([x1, y1], c1, c2, [x2, y2], 0.5) };
}
function bez(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
}
function arrowHead(g, end, dir, cls) {
  const [x, y] = end, [dx, dy] = dir, l = 7, w = 4;
  s('path', { d: `M${x},${y} L${x - dx * l - dy * w},${y - dy * l + dx * w} L${x - dx * l + dy * w},${y - dy * l - dx * w} Z`, class: cls }, g);
}
function pieceRoute(a, b) {
  // pieces in columns: from the right edge of one to the left edge of the other, or a loop on the right side
  const ya = a.y + Math.min(a.h / 2, 9), yb = b.y + Math.min(b.h / 2, 9);
  if (Math.abs(a.x - b.x) < 1) {
    const x = a.x + a.w, bulge = Math.min(60, 14 + Math.abs(yb - ya) * 0.25);
    return { d: `M${x},${ya} C${x + bulge},${ya} ${x + bulge},${yb} ${x},${yb}`, end: [x, yb], dir: [-1, 0] };
  }
  const right = b.x > a.x;
  const x1 = right ? a.x + a.w : a.x, x2 = right ? b.x : b.x + b.w, d = Math.max(20, Math.abs(x2 - x1) * 0.4) * (right ? 1 : -1);
  return { d: `M${x1},${ya} C${x1 + d},${ya} ${x2 - d},${yb} ${x2},${yb}`, end: [x2, yb], dir: [right ? 1 : -1, 0] };
}

let budget = 0;
function drawMini(parent, n, rect, depth) {
  const L = layoutOf(n), k = rect.w / W;
  const g = s('g', { class: 'mini', transform: `translate(${rect.x} ${rect.y}) scale(${k})` }, parent);
  for (const b of L.boxes) {
    if (--budget < 0) return;
    s('rect', { x: b.x, y: b.y, width: b.w, height: Math.max(1, b.h), rx: b.piece ? 1 : 6, class: `${isBox(b.n) ? 'c ' : ''}${colorClass(b.n)}`, 'vector-effect': 'non-scaling-stroke' }, g);
    if (depth > 0 && b.mini && b.mini.w * k > 36) drawMini(g, b.n, b.mini, depth - 1);
  }
  if (depth > 0 && !L.file) {
    for (const e of L.edges) if (e.kind === (M === 2 ? 'run' : 'use')) s('path', { d: route(e.a, e.b).d, 'vector-effect': 'non-scaling-stroke' }, g);
  }
}

function meterMax(L) { return Math.max(1, ...L.boxes.map((b) => b.n.v[M])); }

function drawBox(g, b, max, opts) {
  const n = b.n, box = isBox(n);
  const cls = ['box', colorClass(n), box ? '' : 'leaf', M && !n.v[M] ? 'dim' : '', opts.sel === n ? 'sel' : ''].filter(Boolean).join(' ');
  const bg = s('g', { class: cls, 'data-id': n.id, tabindex: opts.context ? null : 0, role: opts.context ? null : 'button',
    'aria-label': opts.context ? null : `${n.name}、${KIND_LABEL[n.kind]}、${say(n)}${box ? '。押すと中へ' : ''}` }, g);
  s('rect', { class: 'card', x: b.x, y: b.y, width: b.w, height: b.h, rx: 8 }, bg);
  s('rect', { class: 'stripe', x: b.x, y: b.y + 6, width: 3, height: Math.max(0, b.h - 12), rx: 1.5 }, bg);
  const big = !!b.root;
  const small = !big && b.w < 170;
  const pad = small ? 10 : 12;
  const headW = b.band && b.mini ? b.mini.x - b.x - pad - 8 : b.w - 2 * pad;
  if (b.h >= 22) {
    const ty = b.h < 36 ? b.y + b.h / 2 + 4 : b.y + (big ? 21 : 19);
    s('text', { class: `t1${big ? ' big' : small ? ' small' : ''}`, x: b.x + pad, y: ty }, bg, fit(n.name, headW, small ? `650 12px ${FONT_SANS}` : F_T1(big)));
    if (b.h >= 36) {
      const v = n.v[M];
      s('text', { class: 't2', x: b.x + pad, y: b.y + (big ? 38 : 35) }, bg, fit(v ? `${say(n)}${n.kind !== 'part' && n.parent && n.parent.v[M] ? `・${pct(v, n.parent.v[M])}` : ''}` : MEASURES[M].none, headW, F_T2));
      const mw = Math.max(0, Math.min(headW, 180));
      const mg = s('g', { class: 'meter' }, bg);
      s('rect', { class: 'track', x: b.x + pad, y: b.y + (big ? 43 : 40), width: mw, height: 3, rx: 1.5 }, mg);
      if (v) s('rect', { class: 'fill', x: b.x + pad, y: b.y + (big ? 43 : 40), width: Math.max(2, (mw * v) / max), height: 3, rx: 1.5 }, mg);
      if (big && n.desc && (b.band ? b.h >= 62 : b.h >= 130)) {
        const lines = wrap(n.desc, headW, F_T2, b.band ? Math.floor((b.h - 52) / 14) : 1);
        lines.forEach((t, i) => s('text', { class: 't3', x: b.x + pad, y: b.y + 60 + i * 14 }, bg, t));
      }
    }
  }
  if (box && b.mini) drawMini(bg, n, b.mini, opts.depth == null ? 1 : opts.depth);
  if (n.a && n.a.length && !opts.context) {
    s('circle', { cx: b.x + b.w - 9, cy: b.y + 9, r: 3.5, class: 'markdot' }, s('g', { class: 'marks' }, bg));
  }
  return bg;
}
function wrap(text, px, font, maxLines) {
  ctx2d.font = font;
  const out = [];
  let line = '';
  for (const ch of text) {
    if (ctx2d.measureText(line + ch).width > px && line) { out.push(line); line = ''; if (out.length >= maxLines) break; }
    line += ch;
  }
  if (out.length < maxLines && line) out.push(line);
  if (out.length === maxLines && out.join('').length < text.length) out[maxLines - 1] = fit(out[maxLines - 1] + '…', px, font);
  return out.slice(0, Math.max(0, maxLines));
}

function drawPiece(g, b, max, opts) {
  const n = b.n;
  const cls = ['piece', colorClass(n), `t-${n.kind}`, M && !n.v[M] ? 'dim' : '', opts.sel === n ? 'sel' : ''].filter(Boolean).join(' ');
  const pg = s('g', { class: cls, 'data-id': n.id, tabindex: opts.context ? null : 0, role: opts.context ? null : 'button',
    'aria-label': opts.context ? null : `${n.name}、${KIND_LABEL[n.kind]}、${fmt.format(n.v[0])} 行${M ? `、${say(n)}` : ''}` }, g);
  s('rect', { x: b.x, y: b.y, width: b.w, height: Math.max(1, b.h), rx: 3 }, pg);
  if (M && n.v[M]) s('rect', { x: b.x, y: b.y, width: Math.max(2, (b.w * n.v[M]) / max), height: Math.max(1, b.h), rx: 3, class: 'hotbar', style: 'fill: color-mix(in srgb, var(--k) 55%, transparent); stroke: none' }, pg);
  if (b.h >= 13) {
    const num = M ? say(n) : `${fmt.format(n.v[0])}`;
    ctx2d.font = F_T2;
    const nw = ctx2d.measureText(num).width;
    s('text', { class: 'tm', x: b.x + 6, y: b.y + Math.min(b.h / 2 + 4, 12) }, pg, fit(n.name, b.w - nw - 18, F_TM));
    s('text', { class: 't2', x: b.x + b.w - 6, y: b.y + Math.min(b.h / 2 + 4, 12), 'text-anchor': 'end' }, pg, num);
  }
  if (n.a && n.a.length) s('circle', { cx: b.x + b.w - 3, cy: b.y + 3, r: 2.5, class: 'mark' }, pg);
  return pg;
}

function drawEdges(g, L, opts) {
  const eg = s('g', { class: 'edges' }, g);
  const want = M === 2 ? 'run' : 'use';
  const es = L.edges.filter((e) => e.kind === want);
  const top = Math.max(1, ...es.map((e) => e.w));
  for (const e of es) {
    if (L.file || L.frames) continue;  // a file's calls and the first view's imports show when a box is pointed at
    const r = route(e.a, e.b);
    const wdt = e.kind === 'run' ? 1 + 3.2 * Math.sqrt(e.w / top) : 0.8 + Math.min(2.4, Math.log2(1 + e.w) * 0.5);
    const p = s('path', { d: r.d, class: `edge ${e.kind}`, 'stroke-width': wdt.toFixed(2), 'data-a': e.a.n.id, 'data-b': e.b.n.id }, eg);
    p.dataset.k = 'e';
    arrowHead(eg, r.end, r.dir, 'ehead');
  }
  if (L.made) {
    const mg = s('g', { class: 'made' }, g);
    for (const m of L.made) {
      const r = route(m.a, m.b, m.sa, m.sb);
      s('path', { d: r.d, class: 'edge made' }, mg);
      arrowHead(mg, r.end, r.dir, 'ehead');
      s('text', { class: 'elabel', x: r.mid[0] + (m.sa === 'b' ? 8 : 0), y: r.mid[1] + (m.sa === 'b' ? 4 : -6), 'text-anchor': m.sa === 'b' ? 'start' : 'middle' }, mg, m.label);
    }
  }
  return eg;
}

function drawScene(g, n, opts) {
  const L = layoutOf(n);
  if (L.frames) {
    const fg = s('g', { class: 'frames' }, g);
    for (const f of L.frames) {
      const one = s('g', { class: 'frame' }, fg);
      s('rect', { x: f.x, y: f.y, width: f.w, height: f.h, rx: 12 }, one);
      s('text', { x: f.x + 12, y: f.y + 17 }, one, f.title);
    }
  }
  const max = meterMax(L);
  if (!opts.context) drawEdges(g, L, opts);
  const bx = s('g', { class: 'boxes' }, g);
  budget = opts.context ? 600 : 3500;
  for (const b of L.boxes) {
    if (opts.skip === b.n) { s('rect', { class: 'hole', x: b.x, y: b.y, width: b.w, height: b.h, rx: 8, 'vector-effect': 'non-scaling-stroke' }, bx); continue; }
    if (b.piece) drawPiece(bx, b, max, opts); else drawBox(bx, b, max, opts);
  }
  if (opts.context) drawEdges(g, { ...L, edges: [] }, opts);
  return L;
}

// ---- the camera ----
// van Wijk and Nuij's smooth zoom: a view is [cx, cy, width]; the path zooms out a little to travel far.
function zoomPath(p0, p1) {
  const rho = Math.SQRT2, rho2 = 2, rho4 = 4;
  const [ux0, uy0, w0] = p0, [ux1, uy1, w1] = p1;
  const dx = ux1 - ux0, dy = uy1 - uy0, d2 = dx * dx + dy * dy;
  let S, at;
  if (d2 < 1e-9) {
    S = Math.log(w1 / w0) / rho;
    at = (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)];
  } else {
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1), b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / rho;
    at = (t) => {
      const s1 = t * S, c0 = Math.cosh(r0), u = (w0 / (rho2 * d1)) * (c0 * Math.tanh(rho * s1 + r0) - Math.sinh(r0));
      return [ux0 + u * dx, uy0 + u * dy, (w0 * c0) / Math.cosh(rho * s1 + r0)];
    };
  }
  at.duration = Math.abs(S) * 1000;
  return at;
}
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const REST = () => [W / 2, H / 2, W * (1 + 2 * RIM)];
const restOf = (rect) => [rect.x + rect.w / 2, rect.y + rect.h / 2, rect.w * (1 + 2 * RIM)];
function setView([cx, cy, w]) {
  const hh = (w * H) / W;
  svg.setAttribute('viewBox', `${cx - w / 2} ${cy - hh / 2} ${w} ${hh}`);
}
function animate(from, to, ms, frame) {
  return new Promise((done) => {
    if (REDUCED || ms <= 0) { setView(to); frame(1); done(); return; }
    const path = zoomPath(from, to), t0 = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = ease(t);
      setView(path(e));
      frame(e);
      if (t < 1) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
}

// ---- state ----
let focus = ROOT, sel = null, busy = false;
let world = null, sceneG = null;

// The child's rectangle inside its parent's scene, where its small drawing sits.
function miniOf(child) {
  const L = layoutOf(child.parent);
  const b = L.boxes.find((x) => x.n === child);
  if (b && b.mini) return b.mini;
  // no room for a drawing: the box itself, made the stage's shape around its middle
  const r = b || { x: 0, y: 0, w: W, h: H };
  const k = Math.max(r.w / W, r.h / H);
  return { x: r.x + r.w / 2 - (W * k) / 2, y: r.y + r.h / 2 - (H * k) / 2, w: W * k, h: H * k };
}

// Draw the focus box's scene at the stage's own size, its parent's scene faint around it, and, for a move,
// one child's full scene inside that child's small drawing.
function render(opts = {}) {
  svg.replaceChildren();
  world = s('g', { class: 'world' }, svg);
  if (focus.parent) {
    const r = miniOf(focus);
    const k = W / r.w;
    const cg = s('g', { class: 'ctx', transform: `scale(${k}) translate(${-r.x} ${-r.y})` }, world);
    drawScene(cg, focus.parent, { context: true, skip: opts.overlay ? null : focus, depth: 0 });
  }
  sceneG = s('g', { class: 'scene' }, world);
  drawScene(sceneG, focus, { sel, depth: 1 });
  let overlay = null;
  if (opts.overlay) {
    const r = miniOf(opts.overlay);
    overlay = s('g', { class: 'overlay', transform: `translate(${r.x} ${r.y}) scale(${r.w / W})`, opacity: 0 }, world);
    drawScene(overlay, opts.overlay, { depth: 1 });
  }
  $('up').hidden = !focus.parent;
  if (focus !== ROOT) $('hint').hidden = true;
  whereAmI();
  svg.setAttribute('aria-label', `${focus.name} の中。${focus.c.length} 個`);
  return overlay;
}

async function dive(child) {
  const r = miniOf(child);
  const overlay = render({ overlay: child });
  const ctxO = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctx')) || 0.35;
  const from = REST(), to = restOf(r);
  const ms = clamp(zoomPath(from, to).duration * 0.55, 380, 820) * (stepScale || 1);
  await animate(from, to, ms, (e) => {
    sceneG.setAttribute('opacity', (1 - (1 - ctxO) * e).toFixed(3));
    overlay.setAttribute('opacity', clamp((e - 0.25) / 0.6, 0, 1).toFixed(3));
  });
  focus = child;
  render();
  setView(REST());
}

async function rise() {
  const child = focus;
  focus = child.parent;
  const r = miniOf(child);
  const overlay = render({ overlay: child });
  const ctxO = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctx')) || 0.35;
  const from = restOf(r), to = REST();
  overlay.setAttribute('opacity', 1);
  sceneG.setAttribute('opacity', ctxO);
  const ms = clamp(zoomPath(from, to).duration * 0.55, 380, 820) * (stepScale || 1);
  await animate(from, to, ms, (e) => {
    sceneG.setAttribute('opacity', (ctxO + (1 - ctxO) * e).toFixed(3));
    overlay.setAttribute('opacity', clamp(1 - e / 0.6, 0, 1).toFixed(3));
  });
  render();
  setView(REST());
}

let stepScale = 1, byKeys = false;
// Go to a box (or to the box that holds a leaf, selecting it): up to the box both are in, then down.
async function go(target, opts = {}) {
  if (busy) return;
  busy = true;
  tip.hidden = true;
  light(null);
  const from = focus;
  try {
    let want = target, pick = null;
    if (!isBox(target)) { want = target.parent; pick = target; }
    const a = lineage(focus), b = lineage(want);
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    const steps = a.length - k + b.length - k;
    stepScale = steps > 1 ? 0.62 : 1;
    if (opts.instant || REDUCED) {
      focus = want; sel = pick; render(); setView(REST());
    } else {
      sel = null;
      while (focus !== b[k - 1]) await rise();
      for (let i = k; i < b.length; i++) await dive(b[i]);
      if (pick) { sel = pick; render(); setView(REST()); }
    }
  } finally {
    busy = false;
    stepScale = 1;
  }
  sel = isBox(target) ? null : target;
  afterMove({ ...opts, from });
}

function afterMove(opts = {}) {
  crumbs();
  panel(sel || focus);
  if (!opts.noHash) writeHash();
  if (byKeys) {
    byKeys = false;
    const back = opts.from && lineage(opts.from).find((x) => x.parent === focus);
    const want = sel || back || focus.c[0];
    const el = want && svg.querySelector(`.scene [data-id="${CSS.escape(want.id)}"]`);
    if (el) el.focus({ preventScroll: true });
  }
}

// The box we are in, inside the map it came from, small in the corner; pressing it goes back up.
function whereAmI() {
  const box = $('where');
  box.replaceChildren();
  box.toggleAttribute('hidden', !focus.parent);   // an svg element has no hidden property to set
  if (!focus.parent) return;
  const L = layoutOf(focus.parent);
  box.setAttribute('viewBox', `0 0 ${W} ${H}`);
  box.style.height = `${Math.round((box.getBoundingClientRect().width || 150) * H / W)}px`;
  s('title', {}, box, `${focus.parent.name} の中の ${focus.name}。押すと戻る`);
  for (const b of L.boxes) {
    s('rect', { x: b.x, y: b.y, width: b.w, height: Math.max(2, b.h), rx: b.piece ? 2 : 8, class: `${b.n === focus ? 'here ' : ''}${colorClass(b.n)}` }, box);
  }
}
$('where').addEventListener('click', () => { if (focus.parent && !busy) go(focus.parent); });
$('where').addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && focus.parent && !busy) { ev.preventDefault(); byKeys = true; go(focus.parent); } });

// ---- pointing: one listener on the whole map, for what is drawn now ----
function wire(g) {
  g.addEventListener('click', (ev) => {
    if (busy) return;
    if (ev.target.closest('.ctx')) { if (focus.parent) go(focus.parent); return; }   // the faint map around
    const el = ev.target.closest('.scene [data-id]');
    if (!el) {
      if (sel) { sel = null; render(); setView(REST()); afterMove(); return; }
      const L = layoutOf(focus), pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      const at = pt.matrixTransform(svg.getScreenCTM().inverse());
      const xs = L.boxes.map((b) => [b.x, b.x + b.w]).flat(), ys = L.boxes.map((b) => [b.y, b.y + b.h]).flat();
      const out = at.x < Math.min(...xs) - 8 || at.x > Math.max(...xs) + 8 || at.y < Math.min(...ys) - 8 || at.y > Math.max(...ys) + 8;
      if (out && focus.parent) go(focus.parent);
      return;
    }
    const n = byId.get(el.dataset.id);
    if (!n) return;
    if (isBox(n)) go(n);
    else { sel = n; svg.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel')); el.classList.add('sel'); afterMove({ focusEl: false }); }
  });
  g.addEventListener('keydown', (ev) => {
    const el = ev.target.closest('[data-id]');
    if (!el || busy) return;
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); byKeys = true; el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });
  g.addEventListener('pointerover', (ev) => {
    const el = ev.target.closest('.scene [data-id]');
    if (!el || busy) return;
    const n = byId.get(el.dataset.id);
    if (n) { light(n); if (ev.pointerType === 'mouse') showTip(n, ev); }   // a finger has no hover to explain
  });
  g.addEventListener('pointermove', (ev) => { if (!tip.hidden) placeTip(ev); });
  g.addEventListener('pointerout', (ev) => {
    const to = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('[data-id]');
    if (to) return;
    light(null); tip.hidden = true;
  });
  g.addEventListener('focusin', (ev) => {
    const el = ev.target.closest('.scene [data-id]');
    const n = el && byId.get(el.dataset.id);
    if (n) light(n);
  });
}

// The lines of a pointed box: its own imports and calls, drawn bright; for the first view and for a file, drawn
// only now.
let litG = null;
function light(n) {
  if (litG) { litG.remove(); litG = null; }
  svg.querySelectorAll('.edge.lit, .edge.faint').forEach((p) => p.classList.remove('lit', 'faint'));
  if (!n || !sceneG || n.parent !== focus) return;
  const L = layoutOf(focus);
  const want = M === 2 ? 'run' : 'use';
  const mine = L.edges.filter((e) => e.kind === want && (e.a.n === n || e.b.n === n));
  if (L.file || L.frames) {
    litG = s('g', { class: 'lit-edges' }, sceneG);
    sceneG.insertBefore(litG, sceneG.querySelector('.boxes').nextSibling);
    for (const e of mine) {
      const r = L.file ? pieceRoute(e.a, e.b) : route(e.a, e.b);
      s('path', { d: r.d, class: 'edge lit', 'stroke-width': 1.6 }, litG);
      arrowHead(litG, r.end, r.dir, 'ehead');
    }
  } else {
    svg.querySelectorAll('.scene .edge:not(.made)').forEach((p) => {
      const on = p.dataset.a === n.id || p.dataset.b === n.id;
      p.classList.add(on ? 'lit' : 'faint');
    });
  }
}

function showTip(n, ev) {
  tip.replaceChildren();
  h('b', {}, tip, n.name);
  tip.append(` ${KIND_LABEL[n.kind]}`);
  h('br', {}, tip);
  const bits = MEASURES.map((m, i) => (n.v[i] ? `${m.say(n.v[i])}` : null)).filter(Boolean);
  tip.append(bits.join('・') || '—');
  if (n.a && n.a.length) { h('br', {}, tip); tip.append(`文書マップ：${n.a.map((x) => (ATLAS[x] ? ATLAS[x][0] : x)).join('、')}`); }
  if (isBox(n)) { h('br', {}, tip); tip.append(`押すと中へ（${n.c.length} 個）`); }
  tip.hidden = false;
  placeTip(ev);
}
function placeTip(ev) {
  const r = tip.getBoundingClientRect();
  let x = ev.clientX + 14, y = ev.clientY + 16;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 12;
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${Math.max(8, y)}px`;
}

// ---- the bar: where we are, what is counted, finding by name ----
function crumbs() {
  const nav = $('crumbs');
  nav.replaceChildren();
  const chain = lineage(focus);
  chain.forEach((n, i) => {
    if (i) h('span', { class: 'sep', 'aria-hidden': 'true' }, nav, '›');
    if (n === focus && !sel) h('span', { class: 'here', 'aria-current': 'location' }, nav, n.name);
    else h('button', { type: 'button' }, nav, n.name).addEventListener('click', () => go(n));
  });
  if (sel) { h('span', { class: 'sep', 'aria-hidden': 'true' }, nav, '›'); h('span', { class: 'here', 'aria-current': 'location' }, nav, sel.name); }
}

function measures() {
  const bar = $('measures');
  bar.replaceChildren();
  MEASURES.forEach((m, i) => {
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(i === M), class: i === M ? 'on' : null }, bar, m.label);
    b.addEventListener('click', () => { if (M === i || busy) return; M = i; measures(); render(); setView(REST()); panel(sel || focus); writeHash(); legend(); });
  });
}

const index = all.filter((n) => n !== ROOT).map((n) => ({ n, key: n.name.toLowerCase() }));
let found = [], cursor = -1;
function search(q) {
  const list = $('found');
  q = q.trim().toLowerCase();
  if (q.length < 2) { list.hidden = true; found = []; return; }
  const hit = [];
  for (const x of index) {
    const at = x.key.indexOf(q);
    if (at < 0) continue;
    const score = (x.key === q ? 0 : at === 0 ? 1 : 2) * 10 + Math.min(9, x.n.depth);
    hit.push([score, -x.n.v[0], x.n]);
  }
  hit.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  found = hit.slice(0, 12).map((x) => x[2]);
  list.replaceChildren();
  cursor = found.length ? 0 : -1;
  found.forEach((n, i) => {
    const li = h('li', { role: 'option', id: `found-${i}`, 'aria-selected': String(i === cursor) }, list);
    h('b', {}, li, n.name);
    li.append(` ${KIND_LABEL[n.kind]}`);
    h('small', {}, li, lineage(n).slice(1, -1).map((x) => x.name).join(' › ') || 'MyComputer');
    li.addEventListener('pointerdown', (ev) => { ev.preventDefault(); pick(n); });
  });
  if (!found.length) h('li', { 'aria-disabled': 'true' }, list, '見つからない');
  list.hidden = false;
}
function pick(n) {
  $('found').hidden = true;
  $('q').blur();
  go(n);
}
$('q').addEventListener('input', (ev) => search(ev.target.value));
$('q').addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    if (!found.length) return;
    cursor = (cursor + (ev.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
    $('found').querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === cursor)));
  } else if (ev.key === 'Enter' && found[cursor]) { ev.preventDefault(); pick(found[cursor]); }
  else if (ev.key === 'Escape') { $('found').hidden = true; }
});
$('q').addEventListener('blur', () => setTimeout(() => { $('found').hidden = true; }, 120));
$('up').addEventListener('click', () => { if (focus.parent) go(focus.parent); });
document.addEventListener('keydown', (ev) => {
  if (ev.target.closest && ev.target.closest('input, textarea')) return;
  if ((ev.key === 'Escape' || ev.key === 'Backspace') && (sel || focus.parent) && !busy) {
    ev.preventDefault();
    byKeys = stage.contains(document.activeElement);
    if (sel) { sel = null; render(); setView(REST()); afterMove(); } else go(focus.parent);
  }
});

// ---- the panel: what the box or piece is, its numbers, what is in it and what explains it ----
function panel(n) {
  const side = $('side');
  side.replaceChildren();
  const kind = h('div', { class: `kind ${colorClass(n)}` }, side);
  h('i', {}, kind);
  kind.append([KIND_LABEL[n.kind], n.kind === 'part' ? GROUP[n.group] : null, n.layer && n.kind === 'part' ? LAYER_LABEL[n.layer] : null].filter(Boolean).join('・'));
  h('h2', {}, side, n.name);
  const where = n.kind === 'root' ? '' : pathOf(n);
  if (where) h('div', { class: 'path' }, side, where);
  if (n.desc) h('p', {}, side, n.desc);
  if (n.m) h('p', {}, side, `${n.m.length} 個：${n.m.map((x) => x[0]).join('、')}`);
  // numbers
  const dl = h('dl', { class: 'nums' }, side);
  MEASURES.forEach((m, i) => {
    const v = n.v[i], on = i === M ? 'on' : null;
    h('dt', { class: on }, dl, m.label);
    h('dd', { class: on }, dl, v ? m.say(v) : '—');
    h('dd', { class: 'share' }, dl, v && n !== ROOT ? `全体の ${pct(v, ROOT.v[i])}` : '');
  });
  if (n.kind === 'file' && n.f) h('p', { class: 'path' }, side, `関数などの外（import・コメント・空行）：${fmt.format(n.v[0] - n.c.reduce((a, c) => a + c.v[0], 0))} 行`);
  // biggest inside
  if (isBox(n)) {
    const kids = [...n.c].filter((c) => c.v[M]).sort((a, b) => b.v[M] - a.v[M]).slice(0, 6);
    if (kids.length) {
      h('h3', {}, side, `中で大きいもの（${MEASURES[M].label}）`);
      const ul = h('ul', {}, side);
      for (const c of kids) {
        const li = h('li', {}, ul);
        const b = h('button', { type: 'button', class: 'link grow' }, li, c.name);
        b.addEventListener('click', () => go(c));
        h('span', { class: 'n' }, li, `${MEASURES[M].say(c.v[M])}・${pct(c.v[M], n.v[M])}`);
      }
    }
  }
  // what it uses and what uses it, among its neighbours
  if (n.parent) {
    const L = layoutOf(n.parent);
    const want = M === 2 ? 'run' : 'use';
    const out = L.edges.filter((e) => e.kind === want && e.a.n === n).sort((a, b) => b.w - a.w).slice(0, 5);
    const inn = L.edges.filter((e) => e.kind === want && e.b.n === n).sort((a, b) => b.w - a.w).slice(0, 5);
    const verbOut = want === 'run' ? '1 打鍵で呼んだ先' : n.parent.kind === 'file' ? '呼んでいるもの' : '使っているもの';
    const verbIn = want === 'run' ? '1 打鍵で呼ばれた元' : n.parent.kind === 'file' ? '呼ばれている所' : '使われている所';
    for (const [title, list, other] of [[verbOut, out, 'b'], [verbIn, inn, 'a']]) {
      if (!list.length) continue;
      h('h3', {}, side, title);
      const ul = h('ul', {}, side);
      for (const e of list) {
        const li = h('li', {}, ul);
        const t = e[other].n;
        const b = h('button', { type: 'button', class: 'link grow' }, li, t.name);
        b.addEventListener('click', () => go(t));
        h('span', { class: 'n' }, li, want === 'run' ? `${man(e.w, '命令')}` : `${e.w} か所`);
      }
    }
  }
  // the document map's nodes, the flows through here, the pages that explain it
  const nodes = atlasIn(n);
  if (nodes.length) {
    h('h3', {}, side, `文書マップの節（${nodes.length}）`);
    if (nodes.length > 12) {
      const p = h('p', {}, side, `この中に ${nodes.length} 個。中の箱へ寄ると、そこにある節が出る。`);
      p.append(' ');
      h('a', { href: D.map || '../index.html' }, p, '文書マップで見る');
    } else {
      const ul = h('ul', {}, side);
      for (const id of nodes) {
        const li = h('li', {}, ul);
        const a = h('a', { href: `${D.map || '../index.html'}#node=${encodeURIComponent(id)}`, class: 'grow' }, li, ATLAS[id] ? ATLAS[id][0] : id);
        a.title = ATLAS[id] ? ATLAS[id][3] : id;
        h('span', { class: 'n mono' }, li, id);
      }
    }
  }
  const flows = flowsFor(n).filter((f) => f.film);
  if (flows.length) {
    h('h3', {}, side, 'ここを通る流れ（動画）');
    const chips = h('div', { class: 'chips' }, side);
    for (const f of flows) h('a', { href: f.film, title: f.title }, chips, f.tab || f.title);
  }
  const pg = pagesFor(n);
  if (pg.here.length || pg.above.length) {
    h('h3', {}, side, '説明しているページ');
    const ul = h('ul', {}, side);
    for (const i of [...pg.here, ...pg.above]) {
      const p = PAGES[i];
      const li = h('li', {}, ul);
      const a = h('a', { href: p.href, class: 'grow', title: p.desc }, li, p.title);
      if (!p.key) a.target = '_blank';
      if (pg.above.includes(i)) h('span', { class: 'n' }, li, '上の段');
    }
  }
  const link = codeLink(n);
  if (link) {
    h('h3', {}, side, 'コード');
    const a = h('a', { href: link, target: '_blank', rel: 'noopener' }, side, n.at != null ? `${n.parent.name} の ${n.at} 行目から` : 'GitHub で開く');
    a.className = 'mono';
  }
}

// ---- the hash: where we are, what is picked, what is counted ----
function writeHash() {
  const p = new URLSearchParams();
  if (focus !== ROOT) p.set('at', focus.id);
  if (sel) p.set('sel', sel.id);
  if (M) p.set('m', MEASURES[M].key);
  const want = p.toString();
  if (location.hash.slice(1) === want) return;
  try { history.replaceState(null, '', want ? `#${want}` : location.pathname + location.search); } catch (e) { /* the frame refuses; the page still works */ }
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const m = MEASURES.findIndex((x) => x.key === p.get('m'));
  if (m >= 0) M = m;
  const at = p.get('at') && byId.get(p.get('at'));
  const pick = p.get('sel') && byId.get(p.get('sel'));
  return pick || at || ROOT;
}

// ---- the rest of the page ----
function legend() {
  const lg = $('legend');
  lg.replaceChildren();
  for (const [cls, label] of [['l-app', 'アプリ'], ['l-lib', 'ライブラリ'], ['l-os', 'OS'], ['l-kernel', 'カーネル'], ['l-emu', '機械'], ['l-other', '決まり'], ['g-make', '作る道具'], ['g-see', '調べる道具']]) {
    const sp = h('span', { class: cls }, lg);
    h('i', {}, sp);
    sp.append(label);
  }
  const note = h('span', {}, lg);
  note.append(M === 2 ? '線は 1 打鍵で実際に呼んだ向き（太さは命令数）' : '線は import（ファイルの中では関数の呼び出し）。箱を指すと、その箱の線が光る');
}

function points() {
  const box = $('points');
  box.replaceChildren();
  const parts = ROOT.c;
  const add = (title, text, target) => {
    const d = h('div', { class: 'point' }, box);
    h('b', {}, d, title);
    h('p', {}, d, text);
    if (target) h('button', { type: 'button' }, d, '地図で見る').addEventListener('click', () => { stage.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' }); go(target); });
  };
  const biggest = [...parts].sort((a, b) => b.v[0] - a.v[0]);
  const run = parts.filter((p) => p.group === 'run'), runLines = run.reduce((a, p) => a + p.v[0], 0);
  add(`いちばん大きいのは ${biggest[0].name}`, `${man(biggest[0].v[0], '行')}で、全体（${man(ROOT.v[0], '行')}）の ${pct(biggest[0].v[0], ROOT.v[0])}。機械の中で動くものは全部で ${man(runLines, '行')}（${pct(runLines, ROOT.v[0])}）。`, biggest[0]);
  const os = parts.find((p) => p.key === 'os');
  const ui = os && [...os.c].sort((a, b) => b.v[0] - a.v[0])[0];
  if (ui) add(`MyOS の ${pct(ui.v[0], os.v[0])} は ${ui.name}`, `${ui.name} は ${man(ui.v[0], '行')}。画面、DOM、合成、フォントがここにある。`, ui);
  if (ROOT.v[1]) {
    const top = [...parts].sort((a, b) => b.v[1] - a.v[1]);
    let bigData = null;
    for (const n of all) if (n.kind === 'data' && (!bigData || n.v[1] > bigData.v[1])) bigData = n;
    add(`kernel_linked.mbin の ${pct(top[0].v[1], ROOT.v[1])} は ${top[0].name}`, `イメージの ${KB(ROOT.v[1])} のうち。いちばん大きいデータは ${bigData ? `${bigData.parent.name} の ${bigData.name}（${KB(bigData.v[1])}）` : '—'}。`, bigData || top[0]);
  }
  if (ROOT.v[2]) {
    let hot = null;
    for (const n of all) if (n.parent && n.parent.kind === 'file' && (!hot || n.v[2] > hot.v[2])) hot = n;
    const meas = DATA.measures.instr;
    add(`1 打鍵の命令は ${pct(os ? os.v[2] : 0, meas.total)} が MyOS`, `${man(meas.total, '命令')}のうち。自分の中でいちばん多く使った関数は ${hot ? `${hot.parent.name} の ${hot.name}（${man(hot.v[2], '命令')}）` : '—'}。記録が小さな呼び出しを「ほか」にまとめた ${pct(meas.folded || 0, meas.total)} は、どの関数か分からない。`, hot);
  }
  const apps = parts.find((p) => p.key === 'apps');
  if (apps && os) {
    const uses = (ROOT.e || []).filter(([i]) => i === apps.i).map(([, j, w]) => [parts[j], w]).sort((a, b) => b[1] - a[1]);
    if (!uses.some(([p]) => p === os) && uses.length) {
      add('アプリは MyOS を import しない', `アプリが import するのは ${uses.map(([p, w]) => `${p.name}（${w} か所）`).join('、')} だけ。OS へは SDK が OS_CALL にして渡す。`, apps);
    }
  }
  let longest = null;
  for (const n of all) if (n.kind === 'fn' && (!longest || n.v[0] > longest.v[0])) longest = n;
  if (longest) add(`いちばん長い関数は ${longest.name}`, `${longest.parent.name} の ${longest.at} 行目から ${fmt.format(longest.v[0])} 行。`, longest);
}

function sources() {
  const ul = $('sources');
  ul.replaceChildren();
  const item = (html) => { const li = h('li', {}, ul); li.append(...html); };
  const code = (t) => h('code', {}, null, t);
  const repos = REPOS.map((r) => `${r.path || 'MyComputer'} ${r.sha.slice(0, 7)}`).join('、');
  item([`構成と行数：${DATA.date.slice(0, 10)} に、ルートの HEAD と、それが指す各リポジトリのコミットから数えた（${repos}）。テスト（tests/ や *.test.mln）と文書は数えない。`]);
  item(['つながり：MyLang とアセンブリの ', code('import … from'), '、C の ', code('#include "…"'), '、Rust の ', code('use crate::'), ' と ', code('mod'), '、Python・JavaScript・Java の import を読んだ。ファイルの中の線は、同じファイルの関数の名前に ', code('('), ' が続く所。']);
  item(['関数の切り分け：波かっこ、字下げ、ラベルで読んでいる（コンパイラの構文解析ではない）。行数は必ず合うが、変わった書き方では名前がずれることがある。3 つ以上続くデータや宣言は 1 つにまとめた。']);
  const b = DATA.measures.bytes, i = DATA.measures.instr;
  item([`バイト：カーネルの地図の記録（${b.title}、${Object.entries(b.sources).map(([k, v]) => `${k} ${v}`).join('、')}）。${KB(b.total)} のうち ${KB(b.total - b.lost)} が今のコードの名前に合った。`]);
  item([`命令：描く仕事の内訳の記録（${i.title}、${(i.date || '').slice(0, 10)}、${Object.entries(i.sources).map(([k, v]) => `${k} ${v}`).join('、')}）。${man(i.total, '命令')}のうち、記録が「ほか」にまとめた小さな呼び出し ${man(i.folded || 0, '命令')}（${pct(i.folded || 0, i.total)}）は、どの関数か分からないので地図に入れていない。${i.lost ? `名前が今のコードに見つからなかった分が ${man(i.lost, '命令')}（${pct(i.lost, i.total)}）。` : ''}`]);
  item(['作り方：', code('python3 docs/atlas/pages/whole/record.py'), ' が data/whole.json を書き、', code('make atlas'), ' がこのページにする。バイトと命令の記録は ', code('make atlas-pages'), ' で取り直す。']);
}

// The recordings were made from the code that runs in the machine at some commit; the map says when that code
// has moved on since (record.py compares them), because then the bytes and instructions may belong to old code.
function stale() {
  const box = $('stale');
  box.replaceChildren();
  const said = [];
  for (const [key, m] of [['バイト', DATA.measures.bytes], ['命令', DATA.measures.instr]]) {
    if (m.stale && m.stale.length) said.push(`${key}の記録は ${m.stale.map(([r, a, b]) => `${r} ${a}（今は ${b}）`).join('、')} のコードから取ったもので、今のコードとは違うかもしれない。`);
  }
  if (said.length) h('p', { class: 'warn' }, box, `${said.join(' ')} make atlas-pages で取り直すと合う。`);
}

// ---- start ----
wire(svg);
function start() {
  measureStage();
  const target = readHash();
  if (isBox(target)) { focus = target; sel = null; } else { focus = target.parent || ROOT; sel = target; }
  measures();
  render();
  setView(REST());
  crumbs();
  panel(sel || focus);
  legend();
  points();
  sources();
  stale();
}
let resizeTimer = 0;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const w = W, hh = H;
    measureStage();
    if (w === W && hh === H) return;
    cache.clear();
    render();
    setView(REST());
  }, 120);
}).observe(stage);
addEventListener('hashchange', () => {
  const was = M;
  const t = readHash();
  if (M !== was) { measures(); render(); setView(REST()); legend(); panel(sel || focus); }
  if (t !== (sel || focus)) go(t, { noHash: true });
});
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
start();
