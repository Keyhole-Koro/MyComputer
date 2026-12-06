// 全体の地図: MyComputer as pictures you walk into, one place inside another.
//
// Every place is drawn by hand for what it is (SCENE, below): the first view shows the three groups of parts and
// how a source file becomes the disk the machine boots; MyOS is a floor plan where the apps' requests are served;
// the machine is a wiring diagram; the compiler is a conveyor; and so on. A picture's rooms stand for folders and
// files of the code and carry real numbers: lines, bytes in kernel_linked.mbin, or instructions one typed key ran
// (data/whole.json, made by record.py). A room that has a picture of its own shows it small inside; pressing the
// room moves the camera in, the small picture becomes the next one, and the place it came from stays faint around
// the edge. Where no picture is drawn, the panel lists the files and functions with links to the code.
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
const sayV = (v) => (v[M] ? MEASURES[M].say(v[M]) : '—');

// ---- the code, as the recorder found it ----
const KIND = { f: 'fn', p: 'decl', t: 'type', d: 'data' };
const KIND_LABEL = { root: '全体', part: '部品', dir: 'フォルダ', file: 'ファイル', fn: '関数', decl: '宣言', type: '型', data: 'データ' };
const GROUP = { make: '作る道具', run: '中で動くもの', see: '調べる道具' };
const byId = new Map();
const all = [];
function lift(raw, parent, i) {
  const n = Array.isArray(raw)
    ? { name: raw[0], kind: KIND[raw[1]], at: raw[2], v: [raw[3] || 0, raw[4] || 0, raw[5] || 0] }
    : { name: raw.n, kind: raw.k, v: raw.v, at: raw.at, m: raw.m, a: raw.a, p: raw.p, f: raw.f, desc: raw.d, key: raw.key, u: raw.u, ub: raw.ub };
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
// what "the whole" is for each measure: all the lines, and the recordings' own totals (some of which no
// function could be found for), so a share here matches the kernel and paint pages
const TOTAL = [ROOT.v[0], DATA.measures.bytes.total || ROOT.v[1], DATA.measures.instr.total || ROOT.v[2]];
const colorClass = (n) => (n.layer ? `l-${n.layer}` : n.group ? `g-${n.group}` : 'l-other');
const lineage = (n) => { const out = []; for (let p = n; p; p = p.parent) out.unshift(p); return out; };
const REPOS = DATA.repos;
const PART = Object.fromEntries(ROOT.c.map((p) => [p.key, p.id]));
function filesUnder(n) {
  const out = [];
  (function walk(x) { if (x.kind === 'file') out.push(x); else x.c.forEach(walk); })(n);
  return out;
}
function piecesUnder(n) {
  const out = [];
  (function walk(x) { if (x.parent && x.parent.kind === 'file') out.push(x); else x.c.forEach(walk); })(n);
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
  if (!n || n.kind === 'root') return null;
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
// the address of a box found by the names on the way down from base (a folder like platform/myos is one name)
function idOf(base, ...names) {
  let n = byId.get(base);
  for (const name of names) n = n && n.c.find((c) => c.name === name);
  return n ? n.id : `${base}/${names.join('/')}`;   // missing: the picture's k.node or room says so
}
const sumOf = (ids) => { const v = [0, 0, 0]; for (const id of ids) { const n = byId.get(id); if (n) for (let i = 0; i < 3; i++) v[i] += n.v[i]; } return v; };
const nameOf = (ids) => (ids.length === 1 && byId.get(ids[0]) ? byId.get(ids[0]).name : ids.map((i) => (byId.get(i) || { name: i }).name).join('・'));
const layerOf = (ids) => { for (const id of ids) { const n = byId.get(id); if (n) return colorClass(n); } return 'l-other'; };

// what the map's nodes, flows and pages say about a place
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
const atlasOf = (ids) => ids.flatMap((id) => (byId.get(id) ? atlasIn(byId.get(id)) : []));
const nodeOfAtlas = new Map();
for (const n of all) for (const a of n.a || []) nodeOfAtlas.set(a, n);
function pagesOf(ids) {
  const here = new Set(), above = new Set();
  for (const id of ids) {
    const n = byId.get(id);
    if (!n) continue;
    (function down(x) { (x.p || []).forEach((i) => here.add(i)); x.c.forEach(down); })(n);
    for (let p = n.parent; p; p = p.parent) (p.p || []).forEach((i) => above.add(i));
  }
  return { here: [...here], above: [...above].filter((i) => !here.has(i)) };
}
function flowsOf(ids) {
  const set = new Set(atlasOf(ids));
  return FLOWS.filter((f) => f.nodes.some((x) => set.has(x)));
}

// ---- the stage and its text ----
const stage = $('stage'), svg = $('map'), tip = $('tip');
let W = 800, H = 500;
const RIM = 0.035;
function measureStage() {
  const r = stage.getBoundingClientRect();
  W = Math.max(320, Math.round(r.width));
  H = Math.max(300, Math.round(r.height));
}
const ctx2d = document.createElement('canvas').getContext('2d');
const FONT_SANS = getComputedStyle(document.body).fontFamily;
const FONT_MONO = getComputedStyle(document.documentElement).getPropertyValue('--font-mono') || 'monospace';
const FONTS = {
  big: `700 16px ${FONT_SANS}`, title: `650 14px ${FONT_SANS}`, label: `650 12.5px ${FONT_SANS}`, note: `400 11px ${FONT_SANS}`,
  num: `400 11px ${FONT_SANS}`, caption: `500 13px ${FONT_SANS}`, mono: `600 11.5px ${FONT_MONO}`, tiny: `400 10px ${FONT_SANS}`,
  plabel: `500 11px ${FONT_SANS}`, word: `700 12px ${FONT_MONO}`,
};
function fit(text, px, font) {
  ctx2d.font = font;
  if (ctx2d.measureText(text).width <= px) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx2d.measureText(text.slice(0, mid) + '…').width <= px) lo = mid; else hi = mid - 1; }
  return lo > 0 ? text.slice(0, lo) + '…' : '';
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
function arrowHead(g, end, dir, cls) {
  const [x, y] = end, [dx, dy] = dir, l = 7, w = 4;
  s('path', { d: `M${x},${y} L${x - dx * l - dy * w},${y - dy * l + dx * w} L${x - dx * l + dy * w},${y - dy * l - dx * w} Z`, class: cls }, g);
}
function bez(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
}

// ---- places: each drawn by hand ----
// SCENE(id, { name, covers, lead, parent, draw(k) }): id is the place's address; covers are the boxes of the code
// it stands for (by default the box with the same address); draw puts the picture in a scene as large as the stage.
const SCENES = new Map();
function SCENE(id, def) {
  const node = byId.get(id);
  SCENES.set(id, { id, name: def.name || (node ? node.name : id.split('/').pop()), covers: def.covers || (node ? [id] : []), ...def });
}
function parentScene(id) {
  if (id === '') return null;
  const def = SCENES.get(id);
  if (def && def.parent != null) return def.parent;
  let cut = id.lastIndexOf('/');
  while (cut >= 0 && !SCENES.has(id.slice(0, cut))) cut = id.lastIndexOf('/', cut - 1);
  return cut < 0 ? '' : id.slice(0, cut);
}
const sceneChain = (id) => { const out = []; for (let x = id; x != null; x = parentScene(x)) out.unshift(x); return out; };

// The kit a picture is drawn with. Modes: full (the place you are in: rooms answer the pointer), overlay (the place
// you are moving into), ctx (the place around, faint), mini (a room's small picture of its inside: no text),
// measure (nothing shown; only where the rooms are, for the camera).
function kit(def, g, mode) {
  const k = { W, H, wide: W / H >= 1.15, mode, g, regions: [], scene: def, data: DATA };
  const live = mode === 'full';
  const textOn = mode === 'full' || mode === 'overlay';   // the place around (ctx) and the small pictures show shapes only
  const whole = sumOf(def.covers);
  k.at = (fx, fy, fw, fh) => ({ x: fx * W, y: fy * H, w: fw * W, h: fh * H });
  k.inset = (r, dx, dy = dx) => ({ x: r.x + dx, y: r.y + dy, w: r.w - 2 * dx, h: r.h - 2 * dy });
  const split = (r, n, gap, weights, across) => {
    const ws = weights || Array(n).fill(1), sum = ws.reduce((a, b) => a + b, 0);
    const room = (across ? r.w : r.h) - gap * (n - 1);
    let at = across ? r.x : r.y;
    return ws.map((w) => { const len = (room * w) / sum; const out = across ? { x: at, y: r.y, w: len, h: r.h } : { x: r.x, y: at, w: r.w, h: len }; at += len + gap; return out; });
  };
  k.row = (r, n, gap = 10, weights) => split(r, n, gap, weights, true);
  k.col = (r, n, gap = 10, weights) => split(r, n, gap, weights, false);
  k.node = (id) => {
    const n = byId.get(id);
    if (!n && live) console.warn(`全体の地図: 「${def.name}」の絵が ${id} を指しているが、その箱は無い`);
    return n || null;
  };
  k.kids = (id) => (byId.get(id) ? byId.get(id).c : []);
  k.v = (ids) => sumOf([].concat(ids));
  k.say = sayV;
  k.frac = (ids, of) => { const a = sumOf([].concat(ids))[M], b = of ? sumOf([].concat(of))[M] : whole[M]; return b ? a / b : 0; };
  // what the picture draws for itself is not pressable: a press goes through it to the room underneath
  const deco = { 'pointer-events': 'none' };
  k.rect = (r, cls, rx = 8, parent) => s('rect', { x: r.x, y: r.y, width: Math.max(0, r.w), height: Math.max(0, r.h), rx, class: cls, ...deco }, parent || k.g);
  k.line = (x1, y1, x2, y2, cls, parent) => s('line', { x1, y1, x2, y2, class: cls, ...deco }, parent || k.g);
  k.path = (d, cls, parent) => s('path', { d, class: cls, ...deco }, parent || k.g);
  k.circle = (cx, cy, r, cls, parent) => s('circle', { cx, cy, r, class: cls, ...deco }, parent || k.g);
  k.group = (cls, parent) => s('g', { class: cls, ...deco }, parent || k.g);
  k.image = (href, r, parent) => (href ? s('image', { href, x: r.x, y: r.y, width: r.w, height: r.h, preserveAspectRatio: 'none', ...deco }, parent || k.g) : null);
  k.text = (x, y, str, o = {}) => {
    if (!textOn || str == null || str === '') return null;
    const cls = o.cls || 'label';
    const t = o.max ? fit(String(str), o.max, FONTS[cls] || FONTS.label) : String(str);
    return t ? s('text', { x, y, class: cls, 'text-anchor': o.anchor || null, ...deco }, o.parent || k.g, t) : null;
  };
  k.lines = (x, y, str, max, o = {}) => {
    if (!textOn || !str) return 0;
    const cls = o.cls || 'note';
    const ls = wrap(String(str), max, FONTS[cls] || FONTS.note, o.n || 2);
    ls.forEach((t, i) => s('text', { x, y: y + i * (o.lh || 14), class: cls, 'text-anchor': o.anchor || null, ...deco }, o.parent || k.g, t));
    return ls.length;
  };
  k.caption = (str) => k.lines(16, 24, str, Math.min(W * 0.64, 620), { cls: 'caption', lh: 17, n: 2 });
  k.meter = (x, y, w, f, parent) => {
    if (!textOn) return;
    const mg = s('g', { class: 'meter' }, parent || k.g);
    s('rect', { class: 'track', x, y, width: w, height: 3, rx: 1.5 }, mg);
    if (f > 0) s('rect', { class: 'fill', x, y, width: Math.max(2, w * Math.min(1, f)), height: 3, rx: 1.5 }, mg);
  };
  // A place in the picture that stands for some of the code: pointing at it says what it is, pressing it goes in
  // (when it has a picture of its own) or lists its files in the panel.
  const region = (r, o, grp) => {
    const ids = [].concat(o.at || []);
    const child = o.scene !== undefined ? o.scene : ids.length === 1 && SCENES.has(ids[0]) ? ids[0] : null;
    const reg = { i: k.regions.length, key: o.key || ids.join('+') || o.title || `r${k.regions.length}`, at: ids, title: o.title || nameOf(ids),
      sub: o.sub || '', desc: o.desc || '', scene: child && SCENES.has(child) ? child : null, rect: r, mini: null, v: sumOf(ids),
      layer: o.layer ? `l-${o.layer}` : layerOf(ids) };
    k.regions.push(reg);
    if (live) for (const id of ids) if (!byId.has(id)) console.warn(`全体の地図: 「${def.name}」の「${reg.title}」が ${id} を指しているが、その箱は無い`);
    if (live && grp) {
      grp.dataset.r = reg.i;
      grp.setAttribute('tabindex', 0);
      grp.setAttribute('role', 'button');
      grp.setAttribute('aria-label', `${reg.title}、${sayV(reg.v)}${reg.scene ? '。押すと中へ' : '。押すと一覧'}`);
      if (sel && sel.region === reg.key) grp.classList.add('sel');
    }
    return reg;
  };
  k.room = (r, o = {}) => {
    const ids = [].concat(o.at || []);
    const v = sumOf(ids);
    const layer = o.layer ? `l-${o.layer}` : layerOf(ids);
    const grp = s('g', { class: `room ${layer}${o.cls ? ` ${o.cls}` : ''}${M && ids.length && !v[M] ? ' dim' : ''}` }, o.parent || k.g);
    if (o.shape !== 'none') {
      s('rect', { class: 'card', x: r.x, y: r.y, width: r.w, height: r.h, rx: o.rx ?? 10 }, grp);
      if (o.stripe !== false) s('rect', { class: 'stripe', x: r.x, y: r.y + 6, width: 3, height: Math.max(0, r.h - 12), rx: 1.5 }, grp);
    }
    const reg = region(r, { ...o, at: ids }, grp);
    const band = o.band ?? (r.w / r.h >= 2.4 && r.h < 150);
    const pad = 12;
    let headW = r.w - 2 * pad;
    if (reg.scene && o.mini !== false && mode !== 'mini') {
      let m = o.miniRect;
      if (!m) {
        let ax, ay, aw, ah;
        if (band) { const head = clamp(r.w * 0.48, 120, 300); ax = r.x + head; ay = r.y + 8; aw = r.w - head - 8; ah = r.h - 16; }
        else { const head = 24 + (o.sub ? 15 : 0) + (o.number === false ? 0 : 20); ax = r.x + 8; ay = r.y + head; aw = r.w - 16; ah = r.h - head - 8; }
        if (aw >= 30 && ah >= 20) { const kk = Math.min(aw / W, ah / H); m = { x: band ? ax + aw - W * kk : ax + (aw - W * kk) / 2, y: ay + (ah - H * kk) / 2, w: W * kk, h: H * kk }; }
      }
      if (m) {
        reg.mini = m;
        if (band) headW = Math.max(40, m.x - r.x - pad - 6);
        if (mode !== 'measure' && mode !== 'ctx') drawMini(grp, reg.scene, m);
      }
    }
    if (textOn) {
      const big = !!o.big;
      if (r.h < 34) k.text(r.x + pad, r.y + r.h / 2 + 4, reg.title, { cls: big ? 'title' : 'label', max: headW, parent: grp });
      else {
        let y = r.y + (big ? 21 : 19);
        k.text(r.x + pad, y, reg.title, { cls: big ? 'big' : 'label', max: headW, parent: grp });
        if (o.sub) { y += 15; k.text(r.x + pad, y, o.sub, { cls: 'note', max: headW, parent: grp }); }
        if (o.number !== false && ids.length && y + 15 < r.y + r.h - 4) {
          y += 15;
          k.text(r.x + pad, y, v[M] ? MEASURES[M].say(v[M]) : MEASURES[M].none, { cls: 'num', max: headW, parent: grp });
          k.meter(r.x + pad, y + 5, Math.min(headW, 150), k.frac(ids, o.of), grp);
        }
      }
    }
    return reg;
  };
  // A place drawn by the picture itself (a window, a part on a board), made pressable.
  k.hit = (r, o = {}) => {
    const ids = [].concat(o.at || []);
    const grp = s('g', { class: `hit ${o.layer ? `l-${o.layer}` : layerOf(ids)}${M && ids.length && !sumOf(ids)[M] ? ' dim' : ''}` }, o.parent || k.g);
    s('rect', { x: r.x, y: r.y, width: Math.max(1, r.w), height: Math.max(1, r.h), rx: o.rx ?? 6 }, grp);
    return region(r, o, grp);
  };
  // A small labelled tag for one piece of code inside a picture (a tool on a shelf, a command in a list).
  k.chip = (r, o = {}) => {
    const ids = [].concat(o.at || []);
    const v = sumOf(ids);
    const grp = s('g', { class: `chip ${o.layer ? `l-${o.layer}` : layerOf(ids)}${o.cls ? ` ${o.cls}` : ''}${M && ids.length && !v[M] ? ' dim' : ''}` }, o.parent || k.g);
    s('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: o.rx ?? 6 }, grp);
    if (textOn) {
      const num = o.number === false ? '' : o.num != null ? o.num : sayV(v);
      ctx2d.font = FONTS.tiny;
      const nw = num ? ctx2d.measureText(num).width + 8 : 0;
      const wide = r.w > 86 && num;
      k.text(r.x + 7, r.y + Math.min(r.h / 2 + 4, 15), o.title || nameOf(ids), { cls: o.mono ? 'mono' : 'label', max: r.w - 14 - (wide ? nw : 0), parent: grp });
      if (wide) k.text(r.x + r.w - 6, r.y + Math.min(r.h / 2 + 4, 15), num, { cls: 'tiny', anchor: 'end', parent: grp });
      if (o.sub && r.h >= 34) k.text(r.x + 7, r.y + 29, o.sub, { cls: 'tiny', max: r.w - 14, parent: grp });
    }
    return region(r, o, grp);
  };
  // A pipe from one place to another (points [x, y] or regions), with what passes through it.
  k.pipe = (a, b, o = {}) => {
    const ra = a.rect || a, rb = b.rect || b;
    const pt = (r, side, other) => {
      if (Array.isArray(r)) return [r[0], r[1], 0, 0];
      const ox = Array.isArray(other) ? other[0] : other.x + other.w / 2, oy = Array.isArray(other) ? other[1] : other.y + other.h / 2;
      if (side === 't') return [clamp(ox, r.x + 10, r.x + r.w - 10), r.y, 0, -1];
      if (side === 'b') return [clamp(ox, r.x + 10, r.x + r.w - 10), r.y + r.h, 0, 1];
      if (side === 'l') return [r.x, clamp(oy, r.y + 8, r.y + r.h - 8), -1, 0];
      return [r.x + r.w, clamp(oy, r.y + 8, r.y + r.h - 8), 1, 0];
    };
    let sa = o.from, sb = o.to;
    if (!Array.isArray(ra) && !Array.isArray(rb) && (!sa || !sb)) {
      if (rb.y >= ra.y + ra.h - 1) { sa = sa || 'b'; sb = sb || 't'; } else if (ra.y >= rb.y + rb.h - 1) { sa = sa || 't'; sb = sb || 'b'; } else if (rb.x >= ra.x + ra.w) { sa = sa || 'r'; sb = sb || 'l'; } else { sa = sa || 'l'; sb = sb || 'r'; }
    }
    const [x1, y1, dx1, dy1] = pt(ra, sa, rb), [x2, y2, dx2, dy2] = pt(rb, sb, ra);
    const along = (dx, dy, sign) => (dx || dy ? [dx, dy] : Math.abs(x2 - x1) >= Math.abs(y2 - y1) ? [sign * Math.sign(x2 - x1), 0] : [0, sign * Math.sign(y2 - y1)]);
    const d1 = along(dx1, dy1, 1), d2 = along(dx2, dy2, -1);
    const len = o.bend ?? Math.max(14, Math.hypot(x2 - x1, y2 - y1) * 0.38);
    const c1 = [x1 + d1[0] * len, y1 + d1[1] * len], c2 = [x2 + d2[0] * len, y2 + d2[1] * len];
    const d = o.straight ? `M${x1},${y1} L${x2},${y2}` : `M${x1},${y1} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${x2},${y2}`;
    const pg = s('g', { class: `pipe ${o.kind || ''}`, ...deco }, o.parent || k.g);
    s('path', { d, 'stroke-width': o.width || null }, pg);
    if (o.arrow !== false) {
      const dir = o.straight ? (() => { const L = Math.hypot(x2 - x1, y2 - y1) || 1; return [(x2 - x1) / L, (y2 - y1) / L]; })() : [-d2[0], -d2[1]];
      arrowHead(pg, [x2, y2], dir, 'head');
    }
    const mid = o.straight ? [x1 + (x2 - x1) * (o.labelAt ?? 0.5), y1 + (y2 - y1) * (o.labelAt ?? 0.5)] : bez([x1, y1], c1, c2, [x2, y2], o.labelAt ?? 0.5);
    if (o.label) k.text(mid[0] + (o.dx || 0), mid[1] + (o.dy ?? -6), o.label, { cls: 'plabel', anchor: o.anchor || 'middle', parent: pg });
    return { mid, start: [x1, y1], end: [x2, y2] };
  };
  k.textWidth = (str, cls = 'label') => { ctx2d.font = FONTS[cls] || FONTS.label; return ctx2d.measureText(String(str)).width; };
  k.flow = (id) => FLOWS.find((f) => f.id === id) || null;
  k.picture = (name) => D.data[name] || null;
  k.atlasNode = (id) => nodeOfAtlas.get(id) || null;
  return k;
}

// A room's small picture of its inside: the place's own drawing, without text, scaled into the room.
let miniBudget = 0;
function drawMini(parent, id, r) {
  const def = SCENES.get(id);
  if (!def || miniBudget-- <= 0) return;
  const g = s('g', { class: 'mini', transform: `translate(${r.x} ${r.y}) scale(${r.w / W})` }, parent);
  s('rect', { class: 'mini-bg', x: 0, y: 0, width: W, height: H, rx: 14 }, g);
  def.draw(kit(def, g, 'mini'));
}

// Where the rooms of a place are, without drawing it; for the camera and for finding a place by name.
const infoCache = new Map();
function sceneInfo(id) {
  if (!infoCache.has(id)) {
    const def = SCENES.get(id);
    const k = kit(def, document.createElementNS(SVG, 'g'), 'measure');
    def.draw(k);
    infoCache.set(id, k.regions);
  }
  return infoCache.get(id);
}
function miniOf(id) {
  const up = parentScene(id);
  const reg = up != null && sceneInfo(up).find((r) => r.scene === id);
  if (reg && reg.mini) return reg.mini;
  if (!reg) console.warn(`全体の地図: 「${id}」へ入る部屋が上の絵に無い`);
  // no small picture: the stage's shape, inside the room
  const r = reg ? reg.rect : { x: W * 0.4, y: H * 0.4, w: W * 0.2, h: H * 0.2 };
  const k = Math.min(r.w / W, r.h / H);
  return { x: r.x + r.w / 2 - (W * k) / 2, y: r.y + r.h / 2 - (H * k) / 2, w: W * k, h: H * k };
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

// ---- where we are, what is picked ----
let focus = '', sel = null, busy = false;   // sel: { region: key } or { node: id }
let world = null, sceneG = null, regions = [];
const ctxOpacity = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ctx')) || 0.35;

// The place we are in at the stage's size, the place around it faint, and for a move, the place we go into
// drawn inside its room.
function render(opts = {}) {
  svg.replaceChildren();
  world = s('g', { class: 'world' }, svg);
  const up = parentScene(focus);
  if (up != null) {
    const r = miniOf(focus), kk = W / r.w;
    const cg = s('g', { class: 'ctx', transform: `scale(${kk}) translate(${-r.x} ${-r.y})` }, world);
    SCENES.get(up).draw(kit(SCENES.get(up), cg, 'ctx'));
  }
  sceneG = s('g', { class: 'scene' }, world);
  s('rect', { class: 'scene-bg', x: 0, y: 0, width: W, height: H, rx: 14 }, sceneG);
  miniBudget = 40;
  const def = SCENES.get(focus);
  const k = kit(def, sceneG, 'full');
  def.draw(k);
  regions = k.regions;
  let overlay = null;
  if (opts.overlay) {
    const r = miniOf(opts.overlay);
    overlay = s('g', { class: 'overlay', transform: `translate(${r.x} ${r.y}) scale(${r.w / W})`, opacity: 0 }, world);
    s('rect', { class: 'scene-bg', x: 0, y: 0, width: W, height: H, rx: 14 }, overlay);
    miniBudget = 40;
    const od = SCENES.get(opts.overlay);
    od.draw(kit(od, overlay, 'overlay'));
  }
  $('up').hidden = up == null;
  if (focus !== '') $('hint').hidden = true;
  svg.setAttribute('aria-label', `${def.name}。${regions.length} 個の場所`);
  whereAmI();
  return overlay;
}

async function dive(child) {
  const r = miniOf(child);
  const overlay = render({ overlay: child });
  const ctxO = ctxOpacity();
  const from = REST(), to = restOf(r);
  const ms = clamp(zoomPath(from, to).duration * 0.55, 380, 820) * stepScale;
  await animate(from, to, ms, (e) => {
    sceneG.setAttribute('opacity', (1 - (1 - ctxO) * e).toFixed(3));
    overlay.setAttribute('opacity', clamp((e - 0.2) / 0.6, 0, 1).toFixed(3));
  });
  focus = child;
  render();
  setView(REST());
}

async function rise() {
  const child = focus;
  focus = parentScene(child);
  const r = miniOf(child);
  const overlay = render({ overlay: child });
  const ctxO = ctxOpacity();
  overlay.setAttribute('opacity', 1);
  sceneG.setAttribute('opacity', ctxO);
  const from = restOf(r), to = REST();
  setView(from);
  const ms = clamp(zoomPath(from, to).duration * 0.55, 380, 820) * stepScale;
  await animate(from, to, ms, (e) => {
    sceneG.setAttribute('opacity', (ctxO + (1 - ctxO) * e).toFixed(3));
    overlay.setAttribute('opacity', clamp(1 - e / 0.6, 0, 1).toFixed(3));
  });
  render();
  setView(REST());
}

let stepScale = 1, byKeys = false, pending = null, resized = false;
// Go to a place: up to the place both are in, then down, a room at a time; then pick what was asked for. A move
// asked for while another is under way waits, and only the last one asked for is made.
async function go(target, pick = null, opts = {}) {
  if (busy) { pending = [target, pick, opts]; return; }
  busy = true;
  tip.hidden = true;
  const from = focus;
  try {
    const a = sceneChain(focus), b = sceneChain(target);
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    const steps = a.length - k + b.length - k;
    stepScale = steps > 1 ? 0.62 : 1;
    sel = null;
    if (opts.instant || REDUCED || !steps) { focus = target; sel = pick; render(); setView(REST()); }
    else {
      while (focus !== b[k - 1]) await rise();
      for (let i = k; i < b.length; i++) await dive(b[i]);
      sel = pick;
      if (pick) { render(); setView(REST()); }
    }
  } finally {
    busy = false;
    stepScale = 1;
  }
  if (resized) { resized = false; measureStage(); infoCache.clear(); render(); setView(REST()); }
  afterMove({ ...opts, from });
  if (pending) { const next = pending; pending = null; go(...next); }
}

function afterMove(opts = {}) {
  crumbs();
  panel();
  if (!opts.noHash) writeHash();
  if (byKeys) {
    byKeys = false;
    const back = opts.from && sceneChain(opts.from).find((x) => parentScene(x) === focus);
    const reg = (sel && sel.region && regions.find((r) => r.key === sel.region)) || (back && regions.find((r) => r.scene === back)) || regions[0];
    const el = reg && svg.querySelector(`.scene [data-r="${reg.i}"]`);
    if (el) el.focus({ preventScroll: true });
  }
}
function pickHere(next) {
  sel = next;
  render();
  setView(REST());
  afterMove();
}

// The place around, small in the corner, with where we are marked; pressing it goes back up.
function whereAmI() {
  const box = $('where');
  box.replaceChildren();
  const up = parentScene(focus);
  box.toggleAttribute('hidden', up == null);   // an svg element has no hidden property to set
  if (up == null) return;
  box.setAttribute('viewBox', `0 0 ${W} ${H}`);
  box.style.height = `${Math.round(((box.getBoundingClientRect().width || 84) * H) / W)}px`;
  s('title', {}, box, `${SCENES.get(up).name} の中の ${SCENES.get(focus).name}。押すと戻る`);
  const def = SCENES.get(up);
  miniBudget = 0;
  def.draw(kit(def, box, 'mini'));
  const r = miniOf(focus);
  s('rect', { class: 'here', x: r.x, y: r.y, width: r.w, height: r.h, rx: 10 }, box);
}
$('where').addEventListener('click', () => { const up = parentScene(focus); if (up != null) go(up); });
$('where').addEventListener('keydown', (ev) => { const up = parentScene(focus); if ((ev.key === 'Enter' || ev.key === ' ') && up != null) { ev.preventDefault(); byKeys = true; go(up); } });

// ---- pointing ----
function regionAt(ev) {
  const el = ev.target.closest && ev.target.closest('.scene [data-r]');
  return el ? regions[Number(el.dataset.r)] : null;
}
svg.addEventListener('click', (ev) => {
  if (busy) return;
  if (ev.target.closest('.ctx')) { const up = parentScene(focus); if (up != null) go(up); return; }
  const reg = regionAt(ev);
  if (reg) { if (reg.scene) go(reg.scene); else pickHere({ region: reg.key }); return; }
  if (sel) { pickHere(null); return; }
  if (!ev.target.closest('.scene')) { const up = parentScene(focus); if (up != null) go(up); }   // the margin outside the picture
});
svg.addEventListener('keydown', (ev) => {
  const el = ev.target.closest && ev.target.closest('[data-r]');
  if (!el || busy) return;
  if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); byKeys = true; el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});
svg.addEventListener('pointerover', (ev) => {
  const reg = regionAt(ev);
  if (!reg || busy) return;
  if (ev.pointerType === 'mouse') showTip(reg, ev);   // a finger has no hover to explain
});
svg.addEventListener('pointermove', (ev) => { if (!tip.hidden) placeTip(ev); });
svg.addEventListener('pointerout', (ev) => {
  const to = ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.scene [data-r]');
  if (!to) tip.hidden = true;
});
function showTip(reg, ev) {
  tip.replaceChildren();
  h('b', {}, tip, reg.title);
  if (reg.sub) tip.append(` ${reg.sub}`);
  h('br', {}, tip);
  const bits = MEASURES.map((m, i) => (reg.v[i] ? m.say(reg.v[i]) : null)).filter(Boolean);
  tip.append(bits.join('・') || '—');
  h('br', {}, tip);
  tip.append(reg.scene ? '押すと中へ' : reg.at.length ? '押すと横にファイルの一覧' : '');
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
  const chain = sceneChain(focus);
  chain.forEach((id, i) => {
    if (i) h('span', { class: 'sep', 'aria-hidden': 'true' }, nav, '›');
    const name = SCENES.get(id).name;
    if (id === focus && !sel) h('span', { class: 'here', 'aria-current': 'location' }, nav, name);
    else h('button', { type: 'button' }, nav, name).addEventListener('click', () => (id === focus ? pickHere(null) : go(id)));
  });
  const picked = selTitle();
  if (picked) { h('span', { class: 'sep', 'aria-hidden': 'true' }, nav, '›'); h('span', { class: 'here', 'aria-current': 'location' }, nav, picked); }
}
const selRegion = () => (sel && sel.region ? regions.find((r) => r.key === sel.region) || null : null);
const selNode = () => (sel && sel.node ? byId.get(sel.node) || null : null);
const selTitle = () => (selRegion() ? selRegion().title : selNode() ? selNode().name : '');

function measures() {
  const bar = $('measures');
  bar.replaceChildren();
  MEASURES.forEach((m, i) => {
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(i === M), class: i === M ? 'on' : null }, bar, m.label);
    b.addEventListener('click', () => { if (M === i || busy) return; M = i; measures(); render(); setView(REST()); panel(); writeHash(); legend(); });
  });
}

// Finding by name: the deepest place whose picture holds the box, then the room in it, or the box itself.
const index = [];
for (const n of all) {
  if (n === ROOT) continue;
  index.push({ n, key: n.name.toLowerCase(), shown: n.name });
  for (const [name] of n.m || []) index.push({ n, key: name.toLowerCase(), shown: name });   // the members of a merged piece
}
function placeOf(n) {
  const up = new Set(lineage(n).map((x) => x.id));
  let best = '', bestDepth = 0;
  for (const def of SCENES.values()) {
    if (def.id === '' || !def.covers.some((c) => up.has(c))) continue;
    const depth = sceneChain(def.id).length;
    if (depth > bestDepth) { best = def.id; bestDepth = depth; }
  }
  const room = sceneInfo(best).find((r) => r.at.some((a) => up.has(a)));
  if (room && room.at.length === 1 && room.at[0] === n.id) return [room.scene || best, room.scene ? null : { region: room.key }];
  return [best, { node: n.id }];
}
let found = [], cursor = -1;
function search(q) {
  const list = $('found');
  q = q.trim().toLowerCase();
  if (q.length < 2) { list.hidden = true; found = []; return; }
  const hit = [];
  for (const x of index) {
    const at = x.key.indexOf(q);
    if (at < 0) continue;
    hit.push([(x.key === q ? 0 : at === 0 ? 1 : 2) * 10 + Math.min(9, x.n.depth), -x.n.v[0], x]);
  }
  hit.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  found = hit.slice(0, 12).map((x) => x[2]);
  list.replaceChildren();
  cursor = found.length ? 0 : -1;
  found.forEach((x, i) => {
    const li = h('li', { role: 'option', id: `found-${i}`, 'aria-selected': String(i === cursor) }, list);
    h('b', {}, li, x.shown);
    li.append(` ${KIND_LABEL[x.n.kind]}${x.shown !== x.n.name ? `（${x.n.name}）` : ''}`);
    h('small', {}, li, lineage(x.n).slice(1, -1).map((y) => y.name).join(' › ') || 'MyComputer');
    li.addEventListener('mousedown', (ev) => ev.preventDefault());   // keep the input's focus until the click lands
    li.addEventListener('click', () => pickFound(x.n));
  });
  if (!found.length) h('li', { 'aria-disabled': 'true' }, list, '見つからない');
  list.hidden = false;
}
function pickFound(n, keys = false) {
  $('found').hidden = true;
  $('q').blur();
  byKeys = keys;
  const [place, pick] = placeOf(n);
  go(place, pick);
}
$('q').addEventListener('input', (ev) => search(ev.target.value));
$('q').addEventListener('keydown', (ev) => {
  const open = !$('found').hidden;
  if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && open) {
    ev.preventDefault();
    if (!found.length) return;
    cursor = (cursor + (ev.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
    $('found').querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === cursor)));
  } else if (ev.key === 'Enter' && open && !ev.isComposing && found[cursor]) { ev.preventDefault(); pickFound(found[cursor].n, true); }
  else if (ev.key === 'Escape') { $('found').hidden = true; }
});
$('q').addEventListener('blur', () => setTimeout(() => { $('found').hidden = true; }, 150));
$('up').addEventListener('click', () => { const up = parentScene(focus); if (up != null) go(up); });
document.addEventListener('keydown', (ev) => {
  if (ev.target.closest && ev.target.closest('input, textarea')) return;
  const up = parentScene(focus);
  if ((ev.key === 'Escape' || ev.key === 'Backspace') && (sel || up != null) && !busy) {
    ev.preventDefault();
    byKeys = stage.contains(document.activeElement);
    if (sel) pickHere(null); else go(up);
  }
});

// ---- the panel: what a place or a room is, its numbers, its files and functions, what explains it ----
function panel() {
  const side = $('side');
  side.replaceChildren();
  const reg = selRegion(), node = selNode(), def = SCENES.get(focus);
  const ids = reg ? reg.at : node ? [node.id] : def.covers;
  const head = h('div', { class: `kind ${reg ? reg.layer : node ? colorClass(node) : layerOf(def.covers)}` }, side);
  h('i', {}, head);
  head.append(reg ? (reg.scene ? '場所' : '部屋') : node ? KIND_LABEL[node.kind] : '場所');
  h('h2', {}, side, reg ? reg.title : node ? node.name : def.name);
  const where = node ? pathOf(node) : ids.length === 1 && byId.get(ids[0]) && ids[0] !== '' ? pathOf(byId.get(ids[0])) : '';
  if (where) h('div', { class: 'path' }, side, where);
  const text = reg ? reg.desc || reg.sub : node ? node.desc : def.lead;
  if (text) h('p', {}, side, text);
  if (node && node.m) h('p', {}, side, `${node.m.length} 個：${node.m.map((x) => x[0]).join('、')}`);
  if (node) { const room = regions.find((r) => r.at.some((a) => lineage(node).some((x) => x.id === a))); if (room) h('p', { class: 'path' }, side, `この絵では「${room.title}」の中`); }
  const v = node ? node.v : sumOf(ids);
  const dl = h('dl', { class: 'nums' }, side);
  MEASURES.forEach((m, i) => {
    const on = i === M ? 'on' : null;
    h('dt', { class: on }, dl, m.label);
    h('dd', { class: on }, dl, v[i] ? m.say(v[i]) : '—');
    h('dd', { class: 'share' }, dl, v[i] ? `全体の ${pct(v[i], TOTAL[i])}` : '');
  });
  if (reg && reg.scene) h('button', { type: 'button', class: 'go' }, side, `「${reg.title}」の中へ`).addEventListener('click', () => go(reg.scene));
  if (!reg && !node) {
    const rooms = [...regions].filter((r) => r.at.length).sort((a, b) => b.v[M] - a.v[M]);
    if (rooms.length) {
      h('h3', {}, side, 'この絵の中');
      const ul = h('ul', {}, side);
      for (const r of rooms.slice(0, 14)) {
        const li = h('li', {}, ul);
        h('button', { type: 'button', class: 'link grow' }, li, r.title).addEventListener('click', () => (r.scene ? go(r.scene) : pickHere({ region: r.key })));
        h('span', { class: 'n' }, li, `${sayV(r.v)}${r.scene ? '・中へ' : ''}`);
      }
    }
  }
  if (reg || node) {
    // the files, and the biggest functions, by what is counted
    const nodes = ids.map((id) => byId.get(id)).filter(Boolean);
    const files = nodes.flatMap((n) => (n.kind === 'file' ? [n] : filesUnder(n)));
    if (files.length > 1 || (files.length === 1 && files[0] !== node)) {
      const list = [...files].sort((a, b) => b.v[M] - a.v[M] || b.v[0] - a.v[0]);
      h('h3', {}, side, `ファイル（${files.length}）`);
      const ul = h('ul', {}, side);
      for (const f of list.slice(0, 24)) {
        const li = h('li', {}, ul);
        h('button', { type: 'button', class: 'link grow mono', title: pathOf(f) }, li, f.name).addEventListener('click', () => { sel = { node: f.id }; afterMove(); });
        h('span', { class: 'n' }, li, sayV(f.v));
      }
      if (list.length > 24) h('p', { class: 'path' }, side, `ほか ${list.length - 24} 個`);
    }
    const pieces = nodes.flatMap((n) => (n.parent && n.parent.kind === 'file' ? [] : piecesUnder(n))).filter((p) => p.kind === 'fn' && p.v[M]);
    if (pieces.length) {
      h('h3', {}, side, `大きい関数（${MEASURES[M].label}）`);
      const ul = h('ul', {}, side);
      for (const p of pieces.sort((a, b) => b.v[M] - a.v[M]).slice(0, 8)) {
        const li = h('li', {}, ul);
        h('a', { href: codeLink(p), target: '_blank', rel: 'noopener', class: 'grow mono', title: `${p.parent.name} の ${p.at} 行目から` }, li, p.name);
        h('span', { class: 'n' }, li, MEASURES[M].say(p.v[M]));
      }
    }
  }
  if (node && node.u) {
    h('h3', {}, side, `このファイルを使っている所（${node.u} ファイル）`);
    const chips = h('div', { class: 'chips' }, side);
    for (const [key, count] of Object.entries(node.ub || {})) h('span', {}, chips, `${(ROOT.c.find((p) => p.key === key) || { name: key }).name} ${count}`);
  }
  const nodes = atlasOf(ids);
  if (nodes.length) {
    h('h3', {}, side, `文書マップの節（${nodes.length}）`);
    if (nodes.length > 12) {
      const p = h('p', {}, side, `この中に ${nodes.length} 個。中の場所へ寄ると、そこにある節が出る。`);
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
  const flows = flowsOf(ids).filter((f) => f.film);
  if (flows.length) {
    h('h3', {}, side, 'ここを通る流れ（動画）');
    const chips = h('div', { class: 'chips' }, side);
    for (const f of flows) h('a', { href: f.film, title: f.title }, chips, f.tab || f.title);
  }
  const pg = pagesOf(ids);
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
  const one = node || (ids.length === 1 ? byId.get(ids[0]) : null);
  const link = codeLink(one);
  if (link) {
    h('h3', {}, side, 'コード');
    h('a', { href: link, target: '_blank', rel: 'noopener', class: 'mono' }, side, one.at != null ? `${one.parent.name} の ${one.at} 行目から` : 'GitHub で開く');
  }
}

// ---- the address: where we are, what is picked, what is counted ----
function writeHash() {
  const p = new URLSearchParams();
  if (focus) p.set('at', focus);
  if (sel && sel.region) p.set('sel', `r:${sel.region}`);
  if (sel && sel.node) p.set('sel', `n:${sel.node}`);
  if (M) p.set('m', MEASURES[M].key);
  const want = p.toString();
  if (location.hash.slice(1) === want) return;
  try { history.replaceState(null, '', want ? `#${want}` : location.pathname + location.search); } catch (e) { /* the frame refuses; the page still works */ }
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const m = MEASURES.findIndex((x) => x.key === p.get('m'));
  M = Math.max(0, m);   // an address without m counts lines, as a new visit would
  const named = p.get('at');
  let at = named || '';
  let pick = null;
  const s1 = p.get('sel') || '';
  if (s1.startsWith('n:') && byId.has(s1.slice(2))) {
    const n = byId.get(s1.slice(2));
    if (named == null || !SCENES.has(at)) [at, pick] = placeOf(n); else pick = { node: n.id };   // no place named: the deepest that shows it
  } else if (s1.startsWith('r:')) pick = { region: s1.slice(2) };
  if (!SCENES.has(at)) { at = ''; pick = null; }
  return [at, pick];
}

// ---- around the map ----
function legend() {
  const lg = $('legend');
  lg.replaceChildren();
  for (const [cls, label] of [['l-app', 'アプリ'], ['l-lib', 'ライブラリ'], ['l-os', 'OS'], ['l-kernel', 'カーネル'], ['l-emu', '機械'], ['l-other', '決まり'], ['g-make', '作る道具'], ['g-see', '調べる道具']]) {
    const sp = h('span', { class: cls }, lg);
    h('i', {}, sp);
    sp.append(label);
  }
  h('span', {}, lg, M === 2 ? '数は 1 打鍵で走った命令。走らなかった所は薄い' : M === 1 ? '数は kernel_linked.mbin の中のバイト。入っていない所は薄い' : '数はコードの行（テストと文書を除く）');
}

function points() {
  const box = $('points');
  box.replaceChildren();
  const parts = ROOT.c;
  const add = (title, text, node) => {
    const d = h('div', { class: 'point' }, box);
    h('b', {}, d, title);
    h('p', {}, d, text);
    if (node) h('button', { type: 'button' }, d, '地図で見る').addEventListener('click', () => { stage.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' }); const [place, pick] = placeOf(node); go(place, pick); });
  };
  const biggest = [...parts].sort((a, b) => b.v[0] - a.v[0]);
  const run = parts.filter((p) => p.group === 'run'), runLines = run.reduce((a, p) => a + p.v[0], 0);
  add(`いちばん大きいのは ${biggest[0].name}`, `${man(biggest[0].v[0], '行')}で、全体（${man(ROOT.v[0], '行')}）の ${pct(biggest[0].v[0], ROOT.v[0])}。機械の中で動くものは全部で ${man(runLines, '行')}（${pct(runLines, ROOT.v[0])}）。`, biggest[0]);
  const os = byId.get(PART.os);
  const ui = os && [...os.c].sort((a, b) => b.v[0] - a.v[0])[0];
  if (ui) add(`MyOS の ${pct(ui.v[0], os.v[0])} は ${ui.name}`, `${ui.name} は ${man(ui.v[0], '行')}。画面、DOM、合成、フォントがここにある。`, ui);
  const apps = byId.get(PART.apps);
  if (apps && os) {
    const uses = new Map();
    for (const f of all) if (f.kind === 'file' && f.ub && f.ub.apps && lineage(f)[1] !== apps) { const part = lineage(f)[1]; uses.set(part, (uses.get(part) || 0) + 1); }
    if (!uses.has(os) && uses.size) add('アプリは MyOS を import しない', `アプリが import するのは ${[...uses].sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p.name}（${n} ファイル）`).join('、')} だけ。OS へは SDK が OS_CALL にして渡す。`, apps);
  }
  if (ROOT.v[2]) {
    let hot = null;
    for (const n of all) if (n.parent && n.parent.kind === 'file' && (!hot || n.v[2] > hot.v[2])) hot = n;
    const meas = DATA.measures.instr;
    add(`1 打鍵の命令は ${pct(os ? os.v[2] : 0, meas.total)} が MyOS`, `${man(meas.total, '命令')}のうち。自分の中でいちばん多く使った関数は ${hot ? `${hot.parent.name} の ${hot.name}（${man(hot.v[2], '命令')}）` : '—'}。記録が小さな呼び出しを「ほか」にまとめた ${pct(meas.folded || 0, meas.total)} は、どの関数か分からない。`, hot);
  }
  let used = null;
  for (const n of all) if (n.kind === 'file' && n.u && (!used || n.u > used.u)) used = n;
  if (used) add(`いちばん多く使われるファイルは ${used.name}`, `${used.u} のファイルが import している（${Object.entries(used.ub || {}).sort((a, b) => b[1] - a[1]).map(([k2, c]) => `${(parts.find((p) => p.key === k2) || { name: k2 }).name} ${c}`).join('、')}）。`, used);
}

function sources() {
  const ul = $('sources');
  ul.replaceChildren();
  const item = (bits) => { const li = h('li', {}, ul); li.append(...bits); };
  const code = (t) => h('code', {}, null, t);
  const repos = REPOS.map((r) => `${r.path || 'MyComputer'} ${r.sha.slice(0, 7)}`).join('、');
  item(['絵：場所ごとに、その中身に合う形で手で描いた（page.js の SCENE）。部屋の中の数と、部屋が指すフォルダやファイルは記録から取る。絵の無い所は、横のパネルにファイルと関数の一覧を出す。']);
  item([`構成と行数：${DATA.date.slice(0, 10)} に、ルートの HEAD と、それが指す各リポジトリのコミットから数えた（${repos}）。テスト（tests/ や *.test.mln、Rust の #[cfg(test)]）と文書は数えない。`]);
  item(['つながり：MyLang とアセンブリの ', code('import … from'), '、C の ', code('#include "…"'), '、Rust の ', code('use crate::'), ' と ', code('mod'), '、Python・JavaScript・Java の import を読んだ。「使っている所」はそれを import しているファイルの数。']);
  item(['関数の切り分け：波かっこ、字下げ、ラベルで読んでいる（コンパイラの構文解析ではない）。行数は必ず合うが、変わった書き方では名前がずれることがある。']);
  item(['絵の中の数（トークンの種類、窓口の数、スレッドの席、システムコールの番号、テストの命令の上限など）と、絵に載せたコードの例は、記録係がそのコミットのコードから読んだもの（record.py の FACTS）。読めなかった数は「?」と出る。']);
  const b = DATA.measures.bytes, i = DATA.measures.instr;
  item([`バイト：カーネルの地図の記録（${b.title}、${Object.entries(b.sources).map(([k, v]) => `${k} ${v}`).join('、')}）。${KB(b.total)} のうち ${KB(b.total - b.lost)} が今のコードの名前に合った。「全体の何%」はこの記録の全体に対する割合。`]);
  item([`命令：描く仕事の内訳の記録（${i.title}、${(i.date || '').slice(0, 10)}、${Object.entries(i.sources).map(([k, v]) => `${k} ${v}`).join('、')}）。${man(i.total, '命令')}のうち、記録が「ほか」にまとめた小さな呼び出し ${man(i.folded || 0, '命令')}（${pct(i.folded || 0, i.total)}）は、どの関数か分からないので地図に入れていない。${i.lost ? `名前が今のコードに見つからなかった分が ${man(i.lost, '命令')}（${pct(i.lost, i.total)}）。` : ''}${i.truncated ? '記録は途中で切れている。' : ''}`]);
  if (DATA.desktop) item([`デスクトップの絵：画面と DOM の記録（${DATA.desktop.title}）。`]);
  item(['作り方：', code('python3 docs/atlas/pages/whole/record.py'), ' が data/whole.json を書き、', code('make atlas'), ' がこのページにする。バイトと命令の記録は ', code('make atlas-pages'), ' で取り直す。']);
}

// The recordings were made from the code that runs in the machine at some commit; the map says when that code
// has moved on since (record.py compares them), because then the bytes and instructions may belong to old code.
function stale() {
  const box = $('stale');
  box.replaceChildren();
  const said = [];
  for (const [key, m] of [['バイト', DATA.measures.bytes], ['命令', DATA.measures.instr]]) {
    const moved = (m.stale || []).filter((x) => !x[3]);
    const unsure = (m.stale || []).filter((x) => x[3]);
    if (moved.length) said.push(`${key}の記録は ${moved.map(([r, a, b]) => `${r} ${a}（今は ${b}）`).join('、')} のコードから取ったもので、今のコードとは違うかもしれない。`);
    if (unsure.length) said.push(`${key}の記録を取ったとき ${unsure.map(([r]) => r).join('、')} にコミットしていない変更があり、今のコードと同じかは確かめられない。`);
  }
  if (said.length) h('p', { class: 'warn' }, box, `${said.join(' ')} make atlas-pages で取り直すと確かになる。`);
}

// ======================================================================================================
// ---- the places ----
// Each picture is drawn for its place. k.room / k.hit / k.chip make a part of the picture stand for code
// (at: the boxes' addresses), k.pipe draws what passes between parts, k.text and k.lines write on it.
// ======================================================================================================
const P = (key, rest) => (rest ? `${PART[key]}/${rest}` : PART[key]);
// numbers read from the code by record.py (FACTS); a number it could not read shows as ?
const F = (name) => (DATA.facts && DATA.facts[name] != null ? DATA.facts[name] : null);
const nf = (x) => (x == null ? '?' : fmt.format(x));
const MiB = (x) => (x == null ? '?' : `${fmt.format(Math.round(x / 1048576))} MB`);

SCENE('', {
  name: 'MyComputer',
  covers: [''],
  lead: '作る道具、中で動くもの、調べる道具。ソースは .masm、.mobj、.mbin になり、組み立てが disk.img に詰め、機械がそれを起動する。',
  draw(k) {
    const wide = k.wide;
    const frames = wide
      ? { make: k.at(0.008, 0.015, 0.25, 0.97), run: k.at(0.272, 0.015, 0.47, 0.97), see: k.at(0.756, 0.015, 0.236, 0.97) }
      : { make: k.at(0.015, 0.006, 0.97, 0.29), run: k.at(0.015, 0.306, 0.97, 0.47), see: k.at(0.015, 0.79, 0.97, 0.204) };
    for (const [g, r] of Object.entries(frames)) {
      k.rect(r, 'frame', 14);
      k.text(r.x + 14, r.y + 18, GROUP[g], { cls: 'label' });
    }
    const at = wide
      ? { mlc: [0.018, 0.07, 0.23, 0.25], myas: [0.018, 0.335, 0.23, 0.12], ld: [0.018, 0.47, 0.23, 0.12], build: [0.018, 0.605, 0.23, 0.19], test: [0.018, 0.81, 0.23, 0.165],
        apps: [0.282, 0.07, 0.315, 0.11], sdk: [0.282, 0.195, 0.315, 0.085], os: [0.282, 0.295, 0.315, 0.26], kernel: [0.282, 0.57, 0.315, 0.17], firmware: [0.282, 0.755, 0.315, 0.07], machine: [0.282, 0.84, 0.315, 0.135],
        contracts: [0.607, 0.07, 0.125, 0.3], std: [0.607, 0.385, 0.125, 0.355], atlas: [0.766, 0.07, 0.216, 0.3], lsp: [0.766, 0.385, 0.216, 0.25], profiler: [0.766, 0.65, 0.216, 0.325] }
      : { mlc: [0.03, 0.036, 0.455, 0.078], myas: [0.515, 0.036, 0.455, 0.078], build: [0.03, 0.124, 0.455, 0.078], ld: [0.515, 0.124, 0.455, 0.078], test: [0.03, 0.212, 0.455, 0.078],
        apps: [0.03, 0.338, 0.6, 0.06], sdk: [0.03, 0.404, 0.6, 0.048], os: [0.03, 0.458, 0.6, 0.11], kernel: [0.03, 0.574, 0.6, 0.078], firmware: [0.03, 0.658, 0.6, 0.042], machine: [0.03, 0.706, 0.6, 0.064],
        contracts: [0.645, 0.338, 0.325, 0.16], std: [0.645, 0.504, 0.325, 0.266], atlas: [0.03, 0.82, 0.3, 0.164], lsp: [0.35, 0.82, 0.3, 0.164], profiler: [0.67, 0.82, 0.3, 0.164] };
    const sub = { mlc: '.mln を .masm にする', myas: '.masm を .mobj にする', ld: '.mobj をつないで .mbin に', build: 'make build と mkfs', test: 'mytest と TestKit',
      apps: 'Editor・Files・Tasks・Terminal とコマンド', sdk: 'アプリがリンクする SDK', os: '画面・ファイル・プロセス・シェル', kernel: 'スレッド・メモリ・割り込み', firmware: '電源で最初に動く',
      machine: 'myemu と cpu.v', contracts: '層のあいだの型', std: 'どの層も使う道具', atlas: '文書マップとこの地図', lsp: '言語サーバと構文エンジン', profiler: '命令を数える' };
    const room = {};
    for (const [key, r] of Object.entries(at)) room[key] = k.room(k.at(...r), { at: P(key), sub: sub[key], big: true });
    const made = wide
      ? [['mlc', 'myas', '.masm', 'b', 't'], ['myas', 'ld', '.mobj', 'b', 't'], ['ld', 'build', '.mbin', 'b', 't'], ['build', 'machine', 'disk.img', 'r', 'l'], ['apps', 'mlc', '.mln', 'l', 'r'], ['machine', 'profiler', '記録', 'r', 'l']]
      : [['mlc', 'myas', '.masm', 'r', 'l'], ['myas', 'ld', '.mobj', 'b', 't'], ['ld', 'build', '.mbin', 'l', 'r'], ['machine', 'profiler', '記録', 'b', 't']];
    for (const [a, b, label, from, to] of made) k.pipe(room[a], room[b], { label, from, to, kind: 'made', dx: from === 'b' ? 22 : 0, dy: from === 'b' ? 4 : -6 });
  },
});

// MyOS: a floor plan of an office. The apps' requests come in at the counter as OS_CALLs, wait in a queue and
// are handed to the desk that serves them; the screen desk is by far the largest hall. A key comes up from the
// kernel into the screen desk and goes back out to the app as a CHANGE.
SCENE(P('os'), {
  lead: 'アプリの要求は受付で OS_CALL として受け取られ、列に並び、係ごとに配られる。いちばん広いのは画面係。キーはカーネルから画面係に入り、CHANGE としてアプリへ戻る。',
  draw(k) {
    const os = (x) => P('os', x);
    k.caption('MyOS の見取り図：アプリの要求は受付から係へ。いちばん広いのは画面係');
    const L = k.wide
      ? { door: k.at(0.015, 0.13, 0.07, 0.17), desk: k.at(0.1, 0.1, 0.52, 0.24), ui: k.at(0.03, 0.42, 0.62, 0.54),
          fs: k.at(0.69, 0.1, 0.29, 0.19), proc: k.at(0.69, 0.32, 0.29, 0.19), shell: k.at(0.69, 0.54, 0.29, 0.19),
          boot: k.at(0.69, 0.77, 0.14, 0.19), meta: k.at(0.84, 0.77, 0.14, 0.19) }
      : { door: k.at(0.03, 0.1, 0.94, 0.05), desk: k.at(0.03, 0.18, 0.94, 0.17), ui: k.at(0.03, 0.38, 0.94, 0.33),
          fs: k.at(0.03, 0.74, 0.46, 0.11), proc: k.at(0.51, 0.74, 0.46, 0.11), shell: k.at(0.03, 0.87, 0.46, 0.11),
          boot: k.at(0.51, 0.87, 0.22, 0.11), meta: k.at(0.75, 0.87, 0.22, 0.11) };
    k.rect(L.door, 'ghost', 10);
    k.text(L.door.x + L.door.w / 2, L.door.y + L.door.h / 2 + (k.wide ? -3 : 4), k.wide ? 'アプリ' : 'アプリから', { cls: 'label', anchor: 'middle' });
    if (k.wide) k.text(L.door.x + L.door.w / 2, L.door.y + L.door.h / 2 + 13, 'から', { cls: 'note', anchor: 'middle' });
    const desk = k.room(L.desk, { at: [os('syscall'), os('ipc')], title: '受付', sub: 'OS_CALL を受け、要求を列に並べて係を起こす', scene: 'MyOS/受付', big: true });
    const ui = k.room(L.ui, { at: os('ui'), title: '画面係', sub: 'DOM を書き換え、描いて、画面に合成する', big: true });
    const fs = k.room(L.fs, { at: os('fs'), title: 'ファイル係', sub: 'ディスクのファイルとフォルダ' });
    const proc = k.room(L.proc, { at: os('proc'), title: 'プロセス係', sub: 'コンソールと Task Manager の数' });
    const shell = k.room(L.shell, { at: os('shell'), title: 'シェル', sub: 'アプリの起動とインストール' });
    k.room(L.boot, { at: os('boot'), title: '起動', sub: 'OS の main' });
    k.room(L.meta, { at: os('meta'), title: '自動操作', sub: 'テストからの操作' });
    const side = k.wide ? ['r', 'l'] : ['b', 't'];
    k.pipe(L.door, desk, { label: 'OS_CALL', from: side[0], to: side[1] });
    k.pipe(desk, ui, { label: 'UI の要求', from: 'b', to: 't', dx: k.wide ? 34 : 40 });
    if (k.wide) {
      k.pipe(desk, fs, { label: 'FS_*', from: 'r', to: 'l', kind: 'faint' });
      k.pipe(desk, proc, { label: 'PROC_*', from: 'r', to: 'l', kind: 'faint' });
      k.pipe(desk, shell, { label: 'シェルの要求', from: 'r', to: 'l', kind: 'faint', labelAt: 0.7 });
    }
    // a key: up from the kernel into the screen desk, then back out to the app
    const keyIn = k.wide ? [L.ui.x + L.ui.w * 0.72, H - 2] : [L.ui.x + L.ui.w * 0.86, L.fs.y - 4];
    k.pipe(keyIn, [keyIn[0], L.ui.y + L.ui.h], { kind: 'flow', straight: true, label: 'キー（カーネルから）', anchor: k.wide ? 'start' : 'end', dx: k.wide ? 8 : -8, dy: k.wide ? -2 : 12 });
    if (k.wide) k.pipe([L.ui.x + 24, L.ui.y], [L.door.x + L.door.w / 2, L.door.y + L.door.h], { kind: 'flow', label: 'CHANGE', dx: -4 });
  },
});

// The counter of MyOS: an OS_CALL arrives with a service number; requests for the screen and the shell are
// copied into the caller's own gateway slot and queued as 24-word messages for the service task; answers and
// events wait in the app's mailbox until it polls.
SCENE('MyOS/受付', {
  name: '受付',
  covers: [P('os', 'syscall'), P('os', 'ipc')],
  parent: P('os'),
  lead: 'OS_CALL は service の番号で振り分けられる。UI とシェルの要求は呼んだプロセスの窓口に写され、24 語の 1 通として列に並び、service task が取り出して係に渡す。返事とイベントはアプリの受け口で待つ。',
  draw(k) {
    const f = (x) => P('os', x);
    k.caption('受付：要求は窓口に写され、24 語の 1 通として列に並ぶ');
    const L = k.wide
      ? { app: k.at(0.02, 0.12, 0.14, 0.34), router: k.at(0.2, 0.12, 0.19, 0.34), copy: k.at(0.02, 0.55, 0.2, 0.18),
          gate: k.at(0.43, 0.12, 0.25, 0.5), ring: k.at(0.72, 0.12, 0.26, 0.5), box: k.at(0.43, 0.68, 0.55, 0.27), exits: k.at(0.02, 0.8, 0.36, 0.15) }
      : { app: k.at(0.03, 0.1, 0.94, 0.08), router: k.at(0.03, 0.21, 0.55, 0.13), copy: k.at(0.61, 0.21, 0.36, 0.13),
          gate: k.at(0.03, 0.37, 0.46, 0.25), ring: k.at(0.51, 0.37, 0.46, 0.25), box: k.at(0.03, 0.65, 0.94, 0.16), exits: k.at(0.03, 0.84, 0.94, 0.13) };
    // the app outside, with its request on a sheet
    k.rect(L.app, 'ghost', 10);
    k.text(L.app.x + 10, L.app.y + 18, 'アプリ', { cls: 'label' });
    k.text(L.app.x + 10, L.app.y + 32, 'ユーザ空間', { cls: 'note' });
    if (L.app.h > 90) {
      const sheet = { x: L.app.x + 10, y: L.app.y + 44, w: L.app.w - 20, h: Math.min(L.app.h - 54, 110) };
      k.rect(sheet, 'paper', 3);
      for (let i = 0; i < 15; i++) k.rect({ x: sheet.x + 6 + (i % 5) * ((sheet.w - 12) / 5), y: sheet.y + 8 + Math.floor(i / 5) * 12, w: (sheet.w - 12) / 5 - 3, h: 8 }, 'tint l-app', 1);
      k.text(sheet.x + sheet.w / 2, sheet.y + sheet.h - 8, 'Request 15 語', { cls: 'tiny', anchor: 'middle' });
    }
    const router = k.room(L.router, { at: f('syscall/router.unsafe.mln'), title: '振り分け', sub: 'service の番号で係を選ぶ' });
    const copy = k.room(L.copy, { at: f('syscall/user_memory.unsafe.mln'), title: '写し取り', sub: 'アプリのメモリを確かめて写す' });
    const gate = k.room(L.gate, { at: f('ipc/gateway.unsafe.mln'), title: '窓口', sub: 'pid を付け、文字列を窓口の置き場へ' });
    const ring = k.room(L.ring, { at: f('ipc/channel.unsafe.mln'), title: '要求の列', sub: `1 通 ${nf(F('os.request_words'))} 語。service task が取り出す` });
    const box = k.room(L.box, { at: f('ipc/events.unsafe.mln'), title: '返事とイベントの受け口', sub: `受け口 ${nf(F('os.event_bindings'))}。POLL で取りに来る` });
    // 16 gateway slots, each with four places (s0 1024, s1 128, out 4096, result 64 bytes)
    const gin = { x: gate.rect.x + 12, y: gate.rect.y + 58, w: gate.rect.w - 24, h: gate.rect.h - 82 };
    if (gin.h > 40) {
      const cw = gin.w / 4, ch = gin.h / 4;
      for (let i = 0; i < (F('os.gateway_slots') || 16); i++) {
        const c = { x: gin.x + (i % 4) * cw + 2, y: gin.y + Math.floor(i / 4) * ch + 2, w: cw - 4, h: ch - 4 };
        k.rect(c, 'paper', 3);
        [0.25, 0.04, 1, 0.02].forEach((share, j) => k.rect({ x: c.x + 3, y: c.y + 3 + j * ((c.h - 6) / 4), w: Math.max(2, (c.w - 6) * Math.max(share, 0.06)), h: (c.h - 6) / 4 - 1.5 }, 'tint l-os', 1));
      }
      k.text(gin.x, gin.y + gin.h + 14, `${nf(F('os.gateway_slots'))} の窓口 × 置き場 4（1024・128・4096・64 B）`, { cls: 'tiny', max: gin.w });
    }
    // the queue: a ring of 24-word messages
    const rc = { cx: ring.rect.x + ring.rect.w / 2, cy: ring.rect.y + 58 + (ring.rect.h - 70) / 2, r: Math.min(ring.rect.w, ring.rect.h - 70) / 2 - 8 };
    if (rc.r > 14) {
      k.circle(rc.cx, rc.cy, rc.r, 'wire');
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI / 2, x = rc.cx + Math.cos(a) * rc.r, y = rc.cy + Math.sin(a) * rc.r;
        k.rect({ x: x - 7, y: y - 5, w: 14, h: 10 }, 'paper', 2);
      }
      k.text(rc.cx, rc.cy + 4, `1 通 ${nf(F('os.request_words'))} 語`, { cls: 'tiny', anchor: 'middle' });
    }
    // the apps' mailboxes
    const bin = { x: box.rect.x + 12, y: box.rect.y + 58, w: box.rect.w - 24, h: box.rect.h - 66 };
    const nb = F('os.event_bindings') || 16;
    if (bin.h > 10) for (let i = 0; i < nb; i++) k.rect({ x: bin.x + i * (bin.w / nb) + 1.5, y: bin.y, w: bin.w / nb - 3, h: Math.min(bin.h, 26) }, 'paper', 3);
    const s = k.wide;
    k.pipe(L.app, router, { label: 'OS_CALL', from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    k.pipe(router, copy, { label: '写す', from: s ? 'b' : 'r', to: s ? 'r' : 'l', kind: 'faint' });
    k.pipe(router, gate, { label: 'REQUEST', from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    k.pipe(gate, ring, { label: '並べる', from: 'r', to: 'l' });
    k.pipe(ring, box, { label: '結果と REPLY', from: 'b', to: s ? 't' : 't', labelAt: 0.45 });
    k.pipe(box, L.app, { label: 'POLL', from: 'l', to: s ? 'r' : 'b', kind: 'faint', labelAt: 0.35 });
    // where the counter hands things on
    const ex = L.exits;
    k.text(ex.x, ex.y + 12, 'ここから先', { cls: 'note' });
    const ex1 = { x: ex.x, y: ex.y + 20, w: ex.w * 0.48, h: Math.min(28, ex.h - 24) }, ex2 = { x: ex.x + ex.w * 0.52, y: ex.y + 20, w: ex.w * 0.48, h: Math.min(28, ex.h - 24) };
    k.rect(ex1, 'ghost', 6); k.text(ex1.x + 8, ex1.y + ex1.h / 2 + 4, 'UI → 画面係・シェル', { cls: 'tiny', max: ex1.w - 12 });
    k.rect(ex2, 'ghost', 6); k.text(ex2.x + 8, ex2.y + ex2.h / 2 + 4, 'FS_* / PROC_* → 各係', { cls: 'tiny', max: ex2.w - 12 });
  },
});

// The screen desk as a production line: requests and keys change the DOM, the compositor decides when to draw,
// dom_render turns the tree into shapes, graphics puts the pixels with DMA2D and the fonts supply the glyphs;
// at the end, the real desktop the recording saw.
SCENE(P('os', 'ui'), {
  name: '画面係',
  lead: 'アプリの要求とキーが DOM を変え、合成が描く時を決め、描画が DOM を形にし、graphics が DMA2D で画素を置く。字の形はフォントから。1 打鍵の命令の多くは、画素と字を置く所で使われる。',
  draw(k) {
    const u = (x) => P('os', `ui/${x}`), d = (x) => P('os', `ui/dom/${x}`);
    k.caption('画面ができるまで：要求とキー → DOM → 合成 → 描く → 画素 → 画面');
    const L = k.wide
      ? { req: k.at(0.02, 0.11, 0.17, 0.25), key: k.at(0.02, 0.41, 0.17, 0.2), rules: k.at(0.02, 0.66, 0.17, 0.31), dom: k.at(0.23, 0.1, 0.36, 0.87),
          comp: k.at(0.63, 0.1, 0.16, 0.22), paint: k.at(0.63, 0.37, 0.16, 0.24), type: k.at(0.82, 0.1, 0.16, 0.2), gfx: k.at(0.82, 0.37, 0.16, 0.24), screen: k.at(0.63, 0.67, 0.35, 0.3) }
      : { req: k.at(0.03, 0.1, 0.45, 0.11), key: k.at(0.52, 0.1, 0.45, 0.11), dom: k.at(0.03, 0.24, 0.94, 0.33), comp: k.at(0.03, 0.6, 0.3, 0.1), paint: k.at(0.36, 0.6, 0.3, 0.1),
          gfx: k.at(0.69, 0.6, 0.28, 0.1), type: k.at(0.69, 0.73, 0.28, 0.08), rules: k.at(0.03, 0.73, 0.63, 0.08), screen: k.at(0.03, 0.84, 0.94, 0.14) };
    const req = k.room(L.req, { at: [u('protocol.unsafe.mln'), u('protocol_elements.unsafe.mln')], title: 'アプリの要求', sub: 'ノードを作る・値を変える' });
    const key = k.room(L.key, { at: u('events.mln'), title: 'キーとマウス', sub: 'カーネルからの入力' });
    const domFiles = ['dom.mln', 'dom_model.model.mln', 'dom_elements.mln', 'dom_widgets.mln', 'dom_text_edit.mln', 'dom_terminal.mln', 'dom_list.mln', 'dom_menu.mln', 'dom_scroll.mln',
      'dom_window_chrome.mln', 'dom_focus.mln', 'dom_hit_test.mln', 'dom_graph.mln', 'dom_clipboard.mln', 'dom_automation.mln'];
    const dom = k.room(L.dom, { at: domFiles.map(d), title: 'DOM', sub: '画面の木。ノードは最大 512 個（dom_model）', key: 'dom' });
    // the tree: the DOM itself at the root, the kinds of nodes as branches
    const t = { x: L.dom.x + 12, y: L.dom.y + 62, w: L.dom.w - 24, h: L.dom.h - 74 };
    if (t.h > 80) {
      const rh = Math.min(30, t.h * 0.1);
      const top = k.chip({ x: t.x + t.w * 0.1, y: t.y, w: t.w * 0.46, h: rh }, { at: d('dom.mln'), title: '木（dom.mln）' });
      k.chip({ x: t.x + t.w * 0.58, y: t.y, w: t.w * 0.32, h: rh }, { at: d('dom_model.model.mln'), title: 'ノードの表' });
      const groups = [
        ['部品', ['dom_elements.mln', 'dom_widgets.mln']], ['文字', ['dom_text_edit.mln', 'dom_terminal.mln']],
        ['並び', ['dom_list.mln', 'dom_menu.mln', 'dom_scroll.mln']], ['窓', ['dom_window_chrome.mln', 'dom_focus.mln']],
        ['当たり判定', ['dom_hit_test.mln']], ['ほか', ['dom_graph.mln', 'dom_clipboard.mln', 'dom_automation.mln']],
      ];
      const trunk = t.x + t.w / 2, gw = t.w / 2 - 22, y0 = t.y + rh + 18, rowH = (t.y + t.h - y0) / 3;
      k.line(trunk, top.rect.y + top.rect.h, trunk, y0 + rowH * 2 + 10, 'wire');
      groups.forEach(([name, files], i) => {
        const left = i % 2 === 0, gx = left ? t.x : trunk + 22, gy = y0 + Math.floor(i / 2) * rowH;
        k.line(trunk, gy + 10, left ? gx + gw : gx, gy + 10, 'wire');
        k.text(left ? gx + gw - 4 : gx + 4, gy + 6, name, { cls: 'note', anchor: left ? 'end' : 'start' });
        const ch = Math.min(26, (rowH - 22) / files.length - 4);
        files.forEach((file, j) => k.chip({ x: gx, y: gy + 16 + j * (ch + 4), w: gw, h: ch }, { at: d(file), title: file.replace(/^dom_/, '').replace(/\.(model\.)?mln$/, ''), mono: true }));
      });
    }
    const comp = k.room(L.comp, { at: u('compositor.unsafe.mln'), title: '合成', sub: 'いつ描くかを決める' });
    const paint = k.room(L.paint, { at: d('dom_render.mln'), title: '描く', sub: 'DOM を形にする（dom_render）' });
    const gfx = k.room(L.gfx, { at: u('graphics.unsafe.mln'), title: '画素', sub: 'DMA2D で塗り、字を置く' });
    const type = k.room(L.type, { at: [u('font_sans.mln'), u('font_mono.mln'), u('icons.unsafe.mln')], title: '活字', sub: '字とアイコンの形' });
    // the settings everything reads
    const rules = [['theme.mln', '色'], ['ui_metrics.mln', '寸法'], ['desktop.mln', 'デスクトップ'], ['display_config.unsafe.mln', '画面の設定'], ['config.mln', '設定']];
    k.text(L.rules.x + 2, L.rules.y + 12, '決まりごと', { cls: 'note' });
    if (k.wide) {
      const rh = Math.min(30, (L.rules.h - 20) / rules.length - 4);
      rules.forEach(([file, name], i) => k.chip({ x: L.rules.x, y: L.rules.y + 18 + i * (rh + 4), w: L.rules.w, h: rh }, { at: u(file), title: name }));
    } else {
      const rw = (L.rules.w - 4 * 4) / rules.length;
      rules.forEach(([file, name], i) => k.chip({ x: L.rules.x + i * (rw + 4), y: L.rules.y + 16, w: rw, h: L.rules.h - 18 }, { at: u(file), title: name, number: false }));
    }
    // the screen the recording saw
    const pic = k.picture('desktop.png');
    const sr = L.screen, sc = Math.min(sr.w / 1024, (sr.h - 18) / 768);
    const img = { x: sr.x + (sr.w - 1024 * sc) / 2, y: sr.y + 16, w: 1024 * sc, h: 768 * sc };
    k.text(sr.x + 2, sr.y + 11, '画面（記録した本物）', { cls: 'note' });
    k.rect(img, 'paper', 2);
    k.image(pic, img);
    const s = k.wide;
    k.pipe(req, dom, { label: '書き換える', from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    k.pipe(key, dom, { label: 'キーを入れる', from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    k.pipe(dom, comp, { label: '変わった所', from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    k.pipe(comp, paint, { label: '描く時', from: s ? 'b' : 'r', to: s ? 't' : 'l' });
    k.pipe(paint, gfx, { label: '形と色', from: 'r', to: s ? 'l' : 'l' });
    k.pipe(type, gfx, { label: '字の形', from: s ? 'b' : 't', to: s ? 't' : 'b', dx: 26 });
    k.pipe(gfx, img, { label: '画素', from: 'b', to: 't', dx: 18 });
  },
});

// The apps on the desktop the recording saw (Task Manager opened, x typed into the Editor), and the commands the
// shell starts, each with the small runtime every command is linked with.
SCENE(P('apps'), {
  lead: '記録した本物のデスクトップ（Task Manager を開き、Editor に x を打ったあと）。窓を押すとそのアプリのコード。右はシェルから動かすコマンドと、どのコマンドにも付く土台。',
  draw(k) {
    const a = (x) => P('apps', x);
    const desk = (f) => a(`デスクトップのアプリ/${f}`), cmd = (f) => a(`コマンド/${f}`), base = (f) => a(`コマンドの土台/${f}`);
    k.caption('デスクトップのアプリと、シェルのコマンド');
    const area = k.wide ? k.at(0.02, 0.1, 0.62, 0.87) : k.at(0.03, 0.1, 0.94, 0.47);
    const sc = Math.min(area.w / 1024, area.h / 768);
    const img = { x: area.x, y: area.y, w: 1024 * sc, h: 768 * sc };
    k.rect({ x: img.x - 1, y: img.y - 1, w: img.w + 2, h: img.h + 2 }, 'paper', 3);
    k.image(k.picture('desktop.png'), img);
    const file = { Editor: 'editor.dom.mln', Terminal: 'terminal.dom.mln', 'Task Manager': 'tasks.dom.mln' };
    const wins = ((DATA.desktop && DATA.desktop.windows) || []).filter((w) => file[w[0]]);
    // back to front: the focused Editor last
    wins.sort((x, y) => (x[0] === 'Editor') - (y[0] === 'Editor'));
    const rects = wins.map(([name, , x, y, w, hh]) => ({ name, x: img.x + x * sc, y: img.y + y * sc, w: w * sc, h: hh * sc }));
    const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const tags = [];
    rects.forEach((r, i) => {
      k.hit(r, { at: desk(file[r.name]), title: r.name, sub: file[r.name] });
      // the first place inside the window that no window in front of it and no other tag covers
      const front = rects.slice(i + 1);
      let tag = null;
      for (const tw of [178, 140, 112].map((w) => Math.min(r.w - 12, w))) {
        const th = 34;
        for (let yy = r.y + 4; yy + th <= r.y + r.h - 2 && !tag; yy += 6) {
          for (let xx = r.x + 4; xx + tw <= r.x + r.w - 2; xx += 6) {
            const c = { x: xx, y: yy, w: tw, h: th };
            if (!front.some((f) => over(c, f)) && !tags.some((g) => over(c, g))) { tag = c; break; }
          }
        }
        if (tag) break;
      }
      tag = tag || { x: r.x + 6, y: r.y + 6, w: Math.min(r.w - 12, 140), h: 34 };
      tags.push(tag);
      k.rect(tag, 'paper', 5);
      k.text(tag.x + 8, tag.y + 15, r.name, { cls: 'label', max: tag.w - 14 });
      k.text(tag.x + 8, tag.y + 28, `${file[r.name]}・${k.say(k.v(desk(file[r.name])))}`, { cls: 'tiny', max: tag.w - 14 });
    });
    // Files is not open in this picture
    const files = k.wide ? { x: img.x, y: Math.min(img.y + img.h + 8, H - 40), w: 210, h: 30 } : { x: img.x, y: img.y + img.h + 8, w: Math.min(220, img.w), h: 28 };
    k.chip({ ...files, w: Math.max(files.w, 230) }, { at: desk('files.dom.mln'), title: 'Files（閉じている）' });
    // the shell's commands, as a terminal would list them
    const term = k.wide ? k.at(0.67, 0.1, 0.31, 0.87) : k.at(0.03, 0.66, 0.94, 0.32);
    k.rect(term, 'paper', 10);
    k.text(term.x + 14, term.y + 22, 'シェルから動かすコマンド', { cls: 'label' });
    k.text(term.x + 14, term.y + 38, 'ディスクの /bin にある', { cls: 'note' });
    const cmds = ['sh.mln', 'threads.mln', 'cat.mln', 'echo.mln', 'spawner.mln', 'count.mln', 'hello.mln'];
    const area2 = { x: term.x + 12, y: term.y + 48, w: term.w - 24, h: term.h - 120 };
    const cols = k.wide ? 1 : 2, rowsN = Math.ceil(cmds.length / cols);
    const chH = Math.min(30, area2.h / rowsN - 4), chW = (area2.w - (cols - 1) * 8) / cols;
    cmds.forEach((c, i) => k.chip({ x: area2.x + (i % cols) * (chW + 8), y: area2.y + Math.floor(i / cols) * (chH + 4), w: chW, h: chH }, { at: cmd(c), title: c.replace('.mln', ''), mono: true }));
    // what every command is linked with
    const foot = { x: term.x + 12, y: term.y + term.h - 64, w: term.w - 24, h: 52 };
    k.text(foot.x, foot.y - 4, 'どのコマンドにも付く土台', { cls: 'note' });
    const parts = [['start.masm', '起動'], ['sys.masm', '呼び出し'], ['ulib.unsafe.mln', '道具']];
    const pw = (foot.w - 8) / 3;
    parts.forEach(([f, name], i) => k.chip({ x: foot.x + i * (pw + 4), y: foot.y + 4, w: pw, h: foot.h - 8 }, { at: base(f), title: name, sub: f }));
  },
});

// MyStdLib: a tool shelf. Each tool is as wide as the number of files that import it, carries a dot for each
// layer that uses it, and the ones nothing but tests use stand at the end, drawn as outlines.
const LAYER_OF_PART = { apps: 'app', sdk: 'lib', os: 'os', kernel: 'kernel', std: 'lib', contracts: 'other', test: 'other' };
SCENE(P('std'), {
  lead: 'どの層も使う標準ライブラリを、道具の棚として。道具の幅は import しているファイルの数、点は使っている層。いちばん使われるのは Option と Result。テストのほかどこも使っていない道具は、輪郭だけで描いた。',
  draw(k) {
    const std = P('std');
    k.caption('道具棚：幅は使っているファイルの数、点は使っている層');
    const shelves = [
      [['core', '型の基本', ['option.mln', 'result.mln', 'address.mln', 'iter.mln', 'describe.mln', 'drop.mln', 'convert.mln', 'int32.mln', 'cmp.mln', 'hash.unsafe.mln', 'result_take.unsafe.mln']]],
      [['text', '文字', ['str.unsafe.mln', 'text.unsafe.mln', 'ascii.mln', 'bytes.unsafe.mln', 'string.unsafe.mln']], ['memory', 'メモリ', ['blob.unsafe.mln', 'allocator.mln', 'slice.unsafe.mln', 'section.unsafe.mln', 'arena.unsafe.mln']]],
      [['collections', '入れ物', ['ringbuf.unsafe.mln', 'bitset.unsafe.mln', 'hashmap.unsafe.mln', 'vec.unsafe.mln', 'intrusive_list.unsafe.mln']], ['sync', '待ち合わせ', ['mutex.mln', 'atomic.unsafe.mln', 'condvar.mln', 'futex.unsafe.mln']]],
      [['platform/myos', 'OS への入口', ['syscall.masm', 'service.unsafe.mln', 'atomic.masm']], ['hosted', 'アプリ用', ['process.unsafe.mln', 'fs.unsafe.mln', 'thread.unsafe.mln', 'log.unsafe.mln']],
        ['format', '形式', ['mbin.mln']], ['meta', '注釈', ['annotations.unsafe.mln']], ['debug', '調べる', ['error_trace.unsafe.mln']], ['testing', 'テスト', ['assert.unsafe.mln']]],
    ];
    const top = k.wide ? 0.11 : 0.1, rows = k.wide ? shelves : shelves.flatMap((s) => s.map((g) => [g]));
    const rowH = ((0.97 - top) * H) / rows.length;
    rows.forEach((groups, r) => {
      const y = top * H + r * rowH, board = y + rowH - 10;
      k.rect({ x: 12, y: board, w: W - 24, h: 6 }, 'bus', 3);
      // the groups on this board share its width by how many tools they hold
      const count = groups.reduce((a, g) => a + g[2].length, 0);
      let x = 16;
      groups.forEach(([dir, label, files]) => {
        const gw = ((W - 32) * files.length) / count - 8;
        k.text(x, y + 14, label, { cls: 'label' });
        k.text(x + 2 + k.textWidth(label, 'label') + 6, y + 14, dir, { cls: 'tiny' });
        const items = files.map((f) => ({ f, id: idOf(std, ...dir.split('/').length > 1 ? [dir] : [dir], f), n: null })).map((it) => ({ ...it, n: byId.get(it.id) }));
        const weight = items.map((it) => Math.sqrt((it.n && it.n.u) || 0));
        const sum = weight.reduce((a, b) => a + b, 0) || 1;
        const base = Math.min(64, (gw - (items.length - 1) * 6) / items.length), spare = Math.max(0, gw - (items.length - 1) * 6 - base * items.length);
        let ix = x;
        items.forEach((it, i) => {
          const used = (it.n && it.n.u) || 0;
          const tool = { x: ix, y: y + 22, w: base + (spare * weight[i]) / sum, h: board - y - 26 };
          k.chip(tool, { at: it.id, title: it.f.replace(/(\.unsafe)?\.(mln|masm)$/, ''), mono: true, cls: used ? '' : 'unused',
            sub: used ? `${used} ファイルが使う` : 'テストのほか使われない' });
          // which layers use it
          const by = (it.n && it.n.ub) || {};
          Object.keys(by).filter((p) => LAYER_OF_PART[p] && p !== 'std').forEach((p, j) => k.circle(tool.x + 9 + j * 9, tool.y + tool.h - 8, 3, `solid l-${LAYER_OF_PART[p]}`));
          ix += tool.w + 6;
        });
        x += gw + 8;
      });
    });
  },
});

// The contracts: the types and numbers that cross the borders between the layers. Each contract stands as a
// pillar from the highest layer that imports it to the lowest, with a dot and the count where it is used.
SCENE(P('contracts'), {
  lead: 'アプリ・SDK、OS、カーネルのあいだで渡す型と番号。柱は、その決まりを import している層のいちばん上からいちばん下まで。点の数字はその層で import しているファイルの数。',
  draw(k) {
    const c = P('contracts');
    k.caption('関所：決まりは、使う層どうしをつなぐ柱');
    const bands = [['アプリと SDK', ['apps', 'sdk'], 'app'], ['OS', ['os'], 'os'], ['カーネル', ['kernel'], 'kernel']];
    const groups = [
      ['myapp', ['lifecycle', 'message', 'ui']], ['ui', ['widget', 'icon']], ['input', ['keyboard', 'pointer']], ['io', ['fs']],
      ['myos', ['services', 'syscall', 'process-args', 'fs-args']], ['process', ['control', 'spawn', 'thread', 'loader']], ['sync', ['futex']],
    ];
    const pillars = groups.flatMap(([dir, names]) => names.map((name) => ({ dir, name, id: idOf(c, dir, `${name}.contract.mln`) })));
    // wide: the layers are bands across, each contract a pillar down through them; tall: turned a quarter
    const across = k.wide;
    const bandAt = across ? [0.21, 0.48, 0.75].map((f) => f * H) : [0.36, 0.58, 0.8].map((f) => f * W);
    const bandLen = across ? 0.18 * H : 0.18 * W;
    bands.forEach(([name, , layer], j) => {
      const r = across ? { x: 12, y: bandAt[j], w: W - 24, h: bandLen } : { x: bandAt[j], y: 0.1 * H, w: bandLen, h: 0.88 * H };
      k.rect(r, `tint l-${layer}`, 10);
      if (across) k.text(22, r.y + 22, name, { cls: 'title' });
      else k.text(r.x + r.w / 2, r.y + 16, name, { cls: 'label', anchor: 'middle', max: r.w - 6 });
    });
    const from = across ? 0.14 * W : 0.14 * H, to = across ? W - 20 : 0.97 * H, step = (to - from) / pillars.length;
    const at = (i) => from + step * (i + 0.5);
    const cross = (j) => bandAt[j] + bandLen / 2 + (across ? 8 : 0);
    const pt = (i, j) => (across ? [at(i), cross(j)] : [cross(j), at(i)]);
    let lastDir = null;
    pillars.forEach((p, i) => {
      const n = byId.get(p.id), ub = (n && n.ub) || {};
      const users = bands.map(([, parts]) => parts.reduce((a, q) => a + (ub[q] || 0), 0));
      const on = users.map((u, j) => (u ? j : -1)).filter((j) => j >= 0);
      if (p.dir !== lastDir) {
        if (across) k.text(from + step * i + 2, bandAt[0] - 66, p.dir, { cls: 'tiny' });
        else k.text(12, at(i) - step / 2 + 2, p.dir, { cls: 'tiny' });
        lastDir = p.dir;
      }
      if (on.length) {
        const [a1, b1] = pt(i, on[0]), [a2, b2] = pt(i, on[on.length - 1]);
        k.rect(across ? { x: a1 - 4, y: b1 - 4, w: 8, h: b2 - b1 + 8 } : { x: a1 - 4, y: b1 - 4, w: a2 - a1 + 8, h: 8 }, 'bus l-other', 4);
      }
      users.forEach((u, j) => {
        if (!u) return;
        const [x, y] = pt(i, j);
        k.circle(x, y, 9, `solid l-${bands[j][2]}`);
        k.text(x, y + 4, String(u), { cls: 'tiny', anchor: 'middle' });
      });
      if (ub.std) {
        const [x, y] = across ? [at(i), bandAt[2] + bandLen + 10] : [bandAt[2] + bandLen + 12, at(i) + 4];
        k.text(x, y, `◆${ub.std}`, { cls: 'tiny', anchor: across ? 'middle' : 'start' });
      }
      // the contract's name, where it can be read: staggered over the pillars, or beside the bars
      const tag = across
        ? { x: clamp(at(i) - Math.min(2 * step - 8, 112) / 2, 14, W - 14 - Math.min(2 * step - 8, 112)), y: bandAt[0] - 58 + (i % 2) * 26, w: Math.min(2 * step - 8, 112), h: 22 }
        : { x: 12, y: at(i) - Math.min(step - 4, 24) / 2 + 4, w: bandAt[0] - 20, h: Math.min(step - 4, 24) };
      if (across) k.line(at(i), tag.y + tag.h, at(i), on.length ? cross(on[0]) - 9 : bandAt[0], 'wire');
      k.chip(tag, { at: p.id, title: p.name, number: false, mono: true, cls: on.length || ub.std ? '' : 'unused' });
    });
    if (across) k.text(22, bandAt[2] + bandLen + 24, 'ライブラリ（MyStdLib）が使う決まりは柱の下に ◆ と数', { cls: 'tiny' });
  },
});

// MyFirmware: from power to the kernel, as steps over time above and as places in memory below. The ROM runs
// __START__, which calls main_fw_main; that reads the kernel image block by block from the SSD into RAM at
// KERNEL_BASE and jump.masm sets pc there, where the kernel's own __START__ (MyOS boot/stub.masm) begins.
SCENE(P('firmware'), {
  lead: '電源を入れると、myemu が RAM の 0 番地に置いた firmware の __START__ から動き、SSD のブロック 16000 から kernel_linked.mbin を 64 KB ずつ RAM の 0x00100000 へ読み、そこへ飛ぶ。（README は ROM と書くが、ROM は使われていない）',
  draw(k) {
    const fw = (...x) => idOf(P('firmware'), ...x);
    const image = DATA.measures.bytes.total, blocks = Math.ceil(image / 65536);
    k.caption('電源からカーネルまで：上は起きる順、下はメモリの中の場所（firmware は ROM ではなく RAM の 0 番地）');
    const steps = [
      [null, '電源', '機械が 0 番地から動き出す'],
      [fw('boot', 'stub.masm'), '__START__', 'main_fw_main を呼ぶ'],
      [fw('fw', 'main.unsafe.mln'), 'main_fw_main', `SSD から ${blocks} ブロック読む`],
      [fw('fw', 'jump.masm'), 'jump_to_kernel', 'pc ← 0x00100000'],
      [P('os', 'boot'), 'カーネルの __START__', 'MyOS の boot から'],
    ];
    const row = k.wide ? k.at(0.02, 0.12, 0.96, 0.2) : k.at(0.03, 0.1, 0.94, 0.4);
    const boxes = k.wide ? k.row(row, steps.length, 26) : k.col(row, steps.length, 10);
    const placed = steps.map(([at, title, sub], i) => (at
      ? k.room(boxes[i], { at, title, sub, layer: i === 4 ? 'os' : 'emu' })
      : (k.rect(boxes[i], 'ghost', 10), k.text(boxes[i].x + 12, boxes[i].y + 20, title, { cls: 'label' }), k.text(boxes[i].x + 12, boxes[i].y + 35, sub, { cls: 'note', max: boxes[i].w - 20 }), { rect: boxes[i] })));
    for (let i = 0; i + 1 < placed.length; i++) k.pipe(placed[i], placed[i + 1], { from: k.wide ? 'r' : 'b', to: k.wide ? 'l' : 't' });
    // memory and devices: where each step works
    const map = k.wide ? k.at(0.02, 0.5, 0.96, 0.42) : k.at(0.03, 0.55, 0.94, 0.43);
    const lanes = k.wide ? k.row(map, 4, 14, [1, 1.15, 1.6, 1.4]) : k.col(map, 4, 8);   // ROM, registers, RAM, SSD: the order the steps use them
    const lane = (r, title, rows) => {
      k.rect(r, 'paper', 10);
      k.text(r.x + 10, r.y + 18, title, { cls: 'label' });
      rows.forEach(([text, cls], i) => k.text(r.x + 10, r.y + 36 + i * 15, text, { cls: cls || 'mono', max: r.w - 16 }));
    };
    lane(lanes[0], 'RAM の 0 番地', [['myemu が firmware を置く', 'note'], ['__START__ → main_fw_main'], ['ROM（0x20000000）は空', 'note']]);
    lane(lanes[1], '装置のレジスタ', [['0x24000000 シリアル送信'], ['0x24000010 SSD コマンド'], ['0x24000014 ブロック'], ['0x24000018 RAM の行き先'], ['0x2400001C 状態']]);
    lane(lanes[2], 'RAM', [['0x00100000 KERNEL_BASE'], [`kernel_linked.mbin ${KB(image)}`, 'note'], ['最大 64 ブロック（4 MB）', 'note']]);
    lane(lanes[3], 'SSD（disk.img）', [[`ブロック 16000〜${16000 + blocks - 1}`], ['1 ブロック 64 KB', 'note'], ['mkfs.py がここへ置く', 'note']]);
    // the SSD's blocks, and the kernel's span of them
    const sb = lanes[3], cells = { x: sb.x + 10, y: sb.y + sb.h - 34, w: sb.w - 20, h: 22 };
    if (cells.y > sb.y + 80) for (let i = 0; i < 24; i++) k.rect({ x: cells.x + i * (cells.w / 24) + 1, y: cells.y, w: cells.w / 24 - 2, h: cells.h }, i < blocks ? 'tint l-os' : 'ghost', 2);
    // the RAM: where the kernel lands in the first 4 MB
    const rb = lanes[2], strip = { x: rb.x + 10, y: rb.y + rb.h - 34, w: rb.w - 20, h: 22 };
    if (strip.y > rb.y + 80) {
      const MB4 = 4 * 1024 * 1024, at0 = 0x100000;
      k.rect(strip, 'ghost', 3);
      k.rect({ x: strip.x + (strip.w * at0) / MB4, y: strip.y, w: (strip.w * image) / MB4, h: strip.h }, 'tint l-os', 3);
      k.text(strip.x, strip.y - 4, '0', { cls: 'tiny' });
      k.text(strip.x + strip.w, strip.y - 4, '4 MB', { cls: 'tiny', anchor: 'end' });
    }
    const s = k.wide;
    k.pipe(sb, rb, { label: `64 KB × ${blocks}`, from: s ? 'b' : 'l', to: s ? 'b' : 'l', bend: s ? 46 : 40, kind: 'thick', dy: s ? 18 : -6 });
    k.pipe(placed[1], lanes[0], { label: '0 番地で動く', from: 'b', to: 't', kind: 'faint' });
    k.pipe(placed[2], lanes[1], { label: 'ブロックと行き先を書く', from: 'b', to: 't', kind: 'faint' });
    k.pipe(placed[3], rb, { label: 'pc ← 0x00100000', from: 'b', to: 't', kind: 'faint' });
  },
});

// The build: make build is a conveyor that run_system.py drives, station by station, from the emulator to the
// disk image; build_toolchain.py runs mlc, myas and mllinker for the three images; below, the workshop whose
// generators write some of the sources (the fonts, the icons) before any of it starts.
SCENE(P('build'), {
  lead: 'make build は run_system.py が順に回すベルトコンベア。ファームウェア・カーネル・コマンドの 3 つのイメージは build_toolchain.py が mlc・myas・mllinker で作り、mkfs.py が disk.img に詰め、myemu が起動する。フォントとアイコンは、その前に生成器がソースを書く。',
  draw(k) {
    const b = (dir, f) => idOf(P('build'), dir, f);
    k.caption('組み立て：make build はベルトコンベア。生成器はその前にソースを書く');
    const s = k.wide;
    // who turns the belt
    const drive = s ? k.at(0.02, 0.1, 0.36, 0.09) : k.at(0.03, 0.1, 0.94, 0.07);
    k.room(drive, { at: [b('make', 'Makefile'), b('ビルドと起動', 'run_system.py'), b('ビルドと起動', 'runner_common.py'), b('パス', 'project_paths.py')], title: 'make build → run_system.py', sub: '手順を順に回し、ログを残す', band: true });
    if (s) k.text(drive.x + drive.w + 18, drive.y + 24, '2〜4 は build_toolchain.py：.mln → .masm → .mobj → .mbin', { cls: 'note', max: W - drive.x - drive.w - 30 });
    const belt = s ? k.at(0.02, 0.24, 0.96, 0.33) : k.at(0.03, 0.2, 0.94, 0.47);
    const cells = s ? k.row(belt, 6, 14) : k.col(belt, 6, 6);
    if (s) k.rect({ x: belt.x, y: belt.y + belt.h + 6, w: belt.w, h: 10 }, 'bus', 5);
    const apps = k.kids(P('apps')).flatMap((d) => d.c);
    const userCount = apps.filter((f) => /^(デスクトップのアプリ|コマンド)$/.test(f.parent.name)).length;
    const image = DATA.measures.bytes.total;
    const stations = [
      [b('ビルドと起動', 'run_system.py'), '1 myemu', 'cargo build', (r) => product(r, 'myemu', 'Rust の機械', 'emu')],
      [b('ビルドと起動', 'build_toolchain.py'), '2 ファームウェア', 'MyFirmware から', (r) => product(r, 'firmware_linked.mbin', 'RAM の 0 番地へ', 'emu')],
      [b('ビルドと起動', 'build_toolchain.py'), '3 カーネル', 'MyKernel・MyOS・MyStdLib から', (r) => product(r, 'kernel_linked.mbin', KB(image), 'os')],
      [b('ビルドと起動', 'build_user_apps.py'), '4 コマンドとアプリ', '1 本ずつ .mbin に', (r) => stack(r, userCount)],
      [b('ディスク', 'mkfs.py'), '5 disk.img', 'mkfs.py が詰める', (r) => disk(r)],
      [b('ビルドと起動', 'run_system.py'), '6 起動', 'firmware を 0 番地、disk.img を SSD に', (r) => screen(r)],
    ];
    // what each station turns out, drawn under its name
    function product(r, name, note, layer) {
      const f = { x: r.x + r.w * 0.18, y: r.y + 50, w: r.w * 0.64, h: Math.min(r.h - 62, 74) };
      if (f.h < 24) return;
      k.path(`M${f.x},${f.y} h${f.w - 12} l12,12 v${f.h - 12} h${-f.w} Z`, `tint l-${layer}`);
      k.path(`M${f.x + f.w - 12},${f.y} v12 h12`, 'wire');
      k.text(f.x + 6, f.y + f.h / 2 + 2, name, { cls: 'tiny', max: f.w - 10 });
      k.text(f.x + 6, f.y + f.h / 2 + 15, note, { cls: 'tiny', max: f.w - 10 });
    }
    function stack(r, n) {
      const f = { x: r.x + r.w * 0.16, y: r.y + 50, w: r.w * 0.6, h: Math.min(r.h - 70, 60) };
      if (f.h < 20) return;
      for (let i = Math.min(n, 6) - 1; i >= 0; i--) k.rect({ x: f.x + i * 4, y: f.y + i * 4, w: f.w, h: f.h }, 'tint l-app', 4);
      k.text(f.x + 8, f.y + 16 + 20, `${n} 本の .mbin`, { cls: 'tiny' });
    }
    function disk(r) {
      const f = { x: r.x + r.w * 0.12, y: r.y + 48, w: r.w * 0.76, h: Math.min(r.h - 58, 92) };
      if (f.h < 30) return;
      k.rect(f, 'paper', 6);
      ['/bin（コマンド）', '/apps（アプリ）', 'カーネル 16000〜', 'readme.txt・todo.txt'].forEach((line, i) => {
        if (16 + i * 15 < f.h) k.text(f.x + 6, f.y + 14 + i * 15, line, { cls: 'tiny', max: f.w - 10 });
      });
    }
    function screen(r) {
      const pic = k.picture('desktop.png');
      const sc = Math.min((r.w * 0.8) / 1024, (r.h - 60) / 768);
      if (sc <= 0) return;
      const img = { x: r.x + (r.w - 1024 * sc) / 2, y: r.y + 50, w: 1024 * sc, h: 768 * sc };
      k.rect(img, 'paper', 2);
      k.image(pic, img);
    }
    const rooms = stations.map(([at, title, sub, draw], i) => {
      const reg = k.chip(cells[i], { at, title, sub, key: `step${i + 1}`, number: false });
      if (s || cells[i].h > 70) draw(cells[i]);
      return reg;
    });
    for (let i = 0; i + 1 < rooms.length; i++) k.pipe(rooms[i], rooms[i + 1], { from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    // the workshop: generators that write sources the build then compiles
    const shop = s ? k.at(0.02, 0.64, 0.96, 0.32) : k.at(0.03, 0.7, 0.94, 0.28);
    k.rect(shop, 'paper', 10);
    k.text(shop.x + 12, shop.y + 20, '前もってソースを書く生成器と、ほかの走らせ方', { cls: 'label' });
    const gens = [
      [b('フォント', 'gen_font.py'), 'gen_font.py', 'TrueType の字を描いて', [P('os', 'ui/font_sans.mln'), P('os', 'ui/font_mono.mln')]],
      [b('アイコン', 'gen_icons.py'), 'gen_icons.py', 'icons.txt の 16×16 を', [P('os', 'ui/icons.unsafe.mln')]],
      [b('README', 'readme_media.py'), 'readme_media.py', 'コード片を本物から', []],
    ];
    const area = k.inset({ x: shop.x, y: shop.y + 28, w: shop.w, h: shop.h - 28 }, 10);
    const cols = s ? k.row(area, 4, 12, [1.2, 1.2, 1, 1]) : k.col(area, 4, 6);
    gens.forEach(([at, title, sub, outs], i) => {
      const c = cols[i];
      const half = s ? k.col(c, 2, 8) : k.row(c, 2, 8);
      const g = k.chip(half[0], { at, title, sub, mono: true });
      outs.forEach((o, j) => {
        const n = byId.get(o);
        const r2 = s ? { x: half[1].x + j * (half[1].w / outs.length), y: half[1].y, w: half[1].w / outs.length - 4, h: half[1].h } : { x: half[1].x, y: half[1].y + j * (half[1].h / outs.length), w: half[1].w, h: half[1].h / outs.length - 3 };
        const out = k.chip(r2, { at: o, title: n ? n.name.replace('.unsafe', '').replace('.mln', '') : o, mono: true });
        if (j === 0) k.pipe(g, out, { from: s ? 'b' : 'r', to: s ? 't' : 'l', bend: 6 });
      });
    });
    const runs = cols[3];
    const rr = s ? k.col(runs, 2, 8) : k.row(runs, 2, 8);
    k.chip(rr[0], { at: b('ビルドと起動', 'run_kernel.py'), title: 'run_kernel.py', sub: 'カーネルだけ', mono: true });
    k.chip(rr[1], { at: b('ビルドと起動', 'run_mylang.py'), title: 'run_mylang.py', sub: '1 本を作って走らせる', mono: true });
  },
});



// MyKernel: a control room. Interrupt lamps light, the dispatcher reads the cause and calls the drivers, the
// scheduler turns a pointer round the threads' seats, processes sit in a cabinet, messages travel in tubes, the
// system-call window answers by number and hands OS_CALLs to MyOS; memory is the back room.
SCENE(P('kernel'), {
  lead: `カーネルは管制室。割り込みと SYSCALL のたびに原因を見て振り分け、${nf(F('kernel.max_threads'))} 席のスレッドを順に回し、${nf(F('kernel.max_procs'))} のプロセスとページ表とメモリを持つ。システムコールは ${nf(F('syscalls'))} 番まで、OS_CALL は MyOS へ渡す。`,
  draw(k) {
    const kd = (...x) => idOf(P('kernel'), ...x);
    k.caption('管制室：ランプが灯ると振り分け、席を回し、OS_CALL は MyOS へ渡す');
    const s = k.wide;
    const L = s
      ? { lamps: k.at(0.02, 0.1, 0.46, 0.22), io: k.at(0.02, 0.38, 0.22, 0.22), desk: k.at(0.26, 0.38, 0.22, 0.22), seats: k.at(0.52, 0.1, 0.27, 0.5),
          procs: k.at(0.82, 0.1, 0.16, 0.5), tubes: k.at(0.02, 0.66, 0.26, 0.3), gate: k.at(0.31, 0.66, 0.33, 0.3), mem: k.at(0.67, 0.66, 0.31, 0.3) }
      : { lamps: k.at(0.03, 0.1, 0.94, 0.13), io: k.at(0.03, 0.25, 0.46, 0.1), desk: k.at(0.51, 0.25, 0.46, 0.1), seats: k.at(0.03, 0.37, 0.6, 0.22),
          procs: k.at(0.65, 0.37, 0.32, 0.22), tubes: k.at(0.03, 0.61, 0.46, 0.17), gate: k.at(0.51, 0.61, 0.46, 0.17), mem: k.at(0.03, 0.8, 0.94, 0.18) };
    const lamps = k.room(L.lamps, { at: kd('arch'), title: '割り込みの入口', sub: '原因の語を読み、枠に保存して、終われば戻る' });
    // the ten causes the machine can raise; the kernel never reads the SSD's
    const names = ['タイマー', 'マウス', 'シリアル', 'SSD', 'SYSCALL', 'ページ違反', '権限違反', 'キー', '不正命令', '自動操作'];
    const lr = { x: L.lamps.x + 14, y: L.lamps.y + 62, w: L.lamps.w - 28, h: L.lamps.h - 68 };
    if (lr.h > 14) names.forEach((nm, i) => {
      const cx = lr.x + (i + 0.5) * (lr.w / names.length), cy = lr.y + Math.min(10, lr.h / 2);
      k.circle(cx, cy, 6, i === 3 ? 'ghost' : 'solid l-kernel');
      if (lr.h > 28) k.text(cx, cy + 20, nm, { cls: 'tiny', anchor: 'middle', max: lr.w / names.length - 2 });
    });
    if (s) k.text(L.lamps.x + L.lamps.w - 14, L.lamps.y + 19, 'SSD の割り込みは使わない（点線）', { cls: 'tiny', anchor: 'end' });
    const io = k.room(L.io, { at: kd('io'), title: '装置の列', sub: 'キー・マウス・シリアルの受け口' });
    const desk = k.room(L.desk, { at: kd('kernel', 'irq_dispatch.unsafe.mln'), title: '振り分け', sub: '原因ごとに装置を読み、時を進める' });
    const seats = k.room(L.seats, { at: [kd('kernel', 'scheduler.unsafe.mln'), kd('kernel', 'thread.unsafe.mln')], title: 'スレッドの席', sub: `${nf(F('kernel.max_threads'))} 席・1 プロセス ${nf(F('kernel.threads_per_proc'))} まで。順に回す` });
    const cx = L.seats.x + L.seats.w / 2, cy = L.seats.y + 58 + (L.seats.h - 64) / 2, rad = Math.min(L.seats.w, L.seats.h - 64) / 2 - 10;
    if (rad > 20) {
      const n = F('kernel.max_threads') || 256;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 - Math.PI / 2; k.circle(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, n > 64 ? 1.6 : 3, 'ghost'); }
      k.path(`M${cx},${cy} L${cx + rad * 0.82},${cy - rad * 0.25}`, 'wire');
      k.circle(cx, cy, 4, 'dot');
    }
    const procs = k.room(L.procs, { at: [kd('kernel', 'process.mln'), kd('kernel', 'loader.unsafe.mln')], title: 'プロセスの棚', sub: `${nf(F('kernel.max_procs'))} の引き出し。.mbin を載せる` });
    const dr = { x: L.procs.x + 12, y: L.procs.y + 64, w: L.procs.w - 24, h: L.procs.h - 72 };
    const nd = F('kernel.max_procs') || 16;
    if (dr.h > 40) for (let i = 0; i < nd; i++) k.rect({ x: dr.x + (i % 2) * (dr.w / 2) + 1, y: dr.y + Math.floor(i / 2) * (dr.h / (nd / 2)) + 1, w: dr.w / 2 - 2, h: dr.h / (nd / 2) - 2 }, 'paper', 2);
    const tubes = k.room(L.tubes, { at: kd('kernel', 'ipc.unsafe.mln'), title: '筒（IPC）', sub: `${nf(F('ipc.channels'))} 本 × ${nf((F('ipc.slots') || 1) - 1)} 通 × 24 語` });
    const tr = { x: L.tubes.x + 12, y: L.tubes.y + 64, w: L.tubes.w - 24, h: L.tubes.h - 70 };
    const nt = F('ipc.channels') || 40;
    if (tr.h > 12) for (let i = 0; i < nt; i++) k.rect({ x: tr.x + i * (tr.w / nt) + 0.5, y: tr.y, w: Math.max(1, tr.w / nt - 1.5), h: tr.h }, 'ghost', 2);
    // the system-call window: one lane per number, closed where the kernel answers none
    const gate = k.room(L.gate, { at: [kd('kernel', 'syscall.unsafe.mln'), kd('kernel', 'user_access.unsafe.mln')], title: 'SYSCALL の窓', sub: `${nf(F('syscalls'))} の番号。OS_CALL は MyOS へ` });
    const calls = F('syscall.names') || [], handled = new Set(F('syscall.handled') || []);
    const gr = { x: L.gate.x + 12, y: L.gate.y + 62, w: L.gate.w - 24, h: L.gate.h - 68 };
    if (gr.h > 30 && calls.length) {
      const cols = s ? 3 : 3, rows = Math.ceil(calls.length / cols), cw = gr.w / cols, ch = Math.min(15, gr.h / rows);
      calls.forEach((c, i) => {
        const x = gr.x + Math.floor(i / rows) * cw, y = gr.y + (i % rows) * ch;
        k.rect({ x, y: y + 2, w: 8, h: ch - 4 }, handled.has(c) ? (c === 'OS_CALL' ? 'solid l-os' : 'solid l-kernel') : 'ghost', 2);
        k.text(x + 12, y + ch - 3, `${i + 1} ${c}`, { cls: 'tiny', max: cw - 14 });
      });
    }
    // the back room: an address cut into the two table indexes and the offset
    const mem = k.room(L.mem, { at: kd('mm'), title: '奥の部屋：メモリ', sub: `2 段のページ表・空き枠・ヒープ ${MiB(F('kernel.heap'))}` });
    const mr = { x: L.mem.x + 12, y: L.mem.y + 64, w: L.mem.w - 24, h: Math.min(26, L.mem.h - 74) };
    if (mr.h > 12) {
      [[10, '1 段目の表'], [10, '2 段目の表'], [12, 'ページの中']].reduce((x, [bits, nm]) => {
        const w = (mr.w * bits) / 32;
        k.rect({ x: x + 1, y: mr.y, w: w - 2, h: mr.h }, bits === 12 ? 'paper' : 'tint l-kernel', 3);
        k.text(x + 5, mr.y + mr.h / 2 + 4, `${bits} ${nm}`, { cls: 'tiny', max: w - 8 });
        return x + w;
      }, mr.x);
      k.text(mr.x, mr.y + mr.h + 14, '仮想アドレス 32 ビットを 10・10・12 に分けて引く', { cls: 'tiny', max: mr.w });
    }
    k.pipe(lamps, desk, { label: '原因の語', from: 'b', to: 't' });
    k.pipe(desk, io, { label: 'キーが来た', from: s ? 'l' : 'l', to: s ? 'r' : 'r' });
    k.pipe(desk, seats, { label: '時間切れ', from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    k.pipe(desk, gate, { label: 'SYSCALL', from: 'b', to: 't' });
    k.pipe(seats, procs, { label: '持ち主', from: 'r', to: 'l' });
    k.pipe(procs, mem, { label: 'ページ表', from: 'b', to: 't' });
    if (s) k.pipe(gate, [gate.rect.x + gate.rect.w + 6, H - 4], { kind: 'flow', label: 'OS_CALL → MyOS', anchor: 'start', dx: 8 });
    const cfg = s ? k.at(0.02, 0.62, 0.22, 0.03) : null;
    if (cfg) k.text(cfg.x, cfg.y + 8, '上限は kernel_config.mln、ほかに debug/ と見本の user/', { cls: 'tiny', max: L.desk.x + L.desk.w - cfg.x });
  },
});

// The machine as a circuit board: the CPU and its MMU on a bus with RAM, an empty ROM socket and the screen's
// VRAM; below, the devices' registers on a ruler from 0x24000000, each with the cause bit it raises; around the
// board, myemu's host side; in the corner, cpu.v, the same instructions on a breadboard.
SCENE(P('machine'), {
  lead: `myemu は機械そのもの。CPU は MMU を通してバスにつながり、RAM ${MiB(F('emu.ram'))}（firmware は 0 番地、カーネルは 1 MB から）、使われていない ROM ${MiB(F('emu.rom'))}、画面の VRAM、0x24000000 からの装置のレジスタが並ぶ。装置は ${nf(F('emu.causes'))} 種の原因で割り込む。cpu.v は同じ命令を Verilog で作った別の CPU。`,
  draw(k) {
    const em = (...x) => idOf(P('machine'), 'MyEmulator（Rust）', ...x), mc = (f) => em('machine', f);
    k.caption('配線図：CPU・バス・メモリ・装置。cpu.v は同じ命令の別の CPU');
    const s = k.wide;
    const board = s ? k.at(0.02, 0.1, 0.72, 0.86) : k.at(0.03, 0.1, 0.94, 0.62);
    k.rect(board, 'paper', 14);
    const B = (fx, fy, fw, fh) => ({ x: board.x + fx * board.w, y: board.y + fy * board.h, w: fw * board.w, h: fh * board.h });
    const cpu = k.room(B(0.03, 0.05, 0.25, 0.33), { at: [em('instruction.rs'), mc('cpu.rs'), mc('cpu_exec.rs'), mc('registers.rs'), mc('stack.rs')], title: 'CPU', sub: '13 のレジスタ・39 の命令', layer: 'emu' });
    const regs = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'pc', 'sp', 'bp', 'sr', 'lr'];
    const rg = { x: cpu.rect.x + 12, y: cpu.rect.y + 62, w: cpu.rect.w - 24, h: cpu.rect.h - 70 };
    if (rg.h > 20) regs.forEach((r, i) => { const c = { x: rg.x + (i % 5) * (rg.w / 5) + 1, y: rg.y + Math.floor(i / 5) * Math.min(20, rg.h / 3) + 1, w: rg.w / 5 - 2, h: Math.min(18, rg.h / 3 - 2) }; k.rect(c, 'tint l-emu', 3); k.text(c.x + c.w / 2, c.y + c.h / 2 + 4, r, { cls: 'tiny', anchor: 'middle' }); });
    const mmu = k.room(B(0.31, 0.05, 0.14, 0.33), { at: mc('mmu.rs'), title: 'MMU', sub: 'TLB・ページ表', layer: 'emu' });
    const ram = k.room(B(0.48, 0.05, 0.19, 0.33), { at: [mc('ram.rs'), mc('guest_memory.rs')], title: `RAM ${MiB(F('emu.ram'))}`, sub: 'ゲストのメモリ', layer: 'emu' });
    [['0x00000000', 'firmware'], ['0x00100000', `カーネル ${KB(DATA.measures.bytes.total)}`]].forEach(([a, w], i) => { k.text(ram.rect.x + 12, ram.rect.y + 76 + i * 32, a, { cls: 'mono', max: ram.rect.w - 20 }); k.text(ram.rect.x + 12, ram.rect.y + 76 + i * 32 + 14, w, { cls: 'tiny', max: ram.rect.w - 20 }); });
    const rom = B(0.7, 0.05, 0.1, 0.33);
    k.rect(rom, 'ghost', 8);
    k.text(rom.x + 8, rom.y + 18, 'ROM', { cls: 'label' });
    k.lines(rom.x + 8, rom.y + 34, `${MiB(F('emu.rom'))}・使われない`, rom.w - 12, { cls: 'note', n: 2 });
    const vr = B(0.83, 0.05, 0.15, 0.33);
    const vram = k.room(vr, { at: [mc('display.rs'), mc('host_display.rs'), mc('shm_present.rs'), mc('png.rs')], title: '画面', sub: 'VRAM 0x30000000', layer: 'emu' });
    const sc = Math.min((vr.w - 16) / 1024, (vr.h - 70) / 768);
    if (sc > 0) { const img = { x: vr.x + (vr.w - 1024 * sc) / 2, y: vr.y + 62, w: 1024 * sc, h: 768 * sc }; k.rect(img, 'paper', 2); k.image(k.picture('desktop.png'), img); }
    const bus = B(0.03, 0.44, 0.95, 0.06);
    k.hit(bus, { at: mc('memory_bus.rs'), title: 'バス', sub: '番地で行き先を選ぶ', layer: 'emu' });
    k.rect(bus, 'bus l-emu', 4);
    k.text(bus.x + 8, bus.y + bus.h / 2 + 4, 'バス（memory_bus.rs）：番地で行き先を選ぶ', { cls: 'tiny' });
    [cpu, mmu, ram, vram].forEach((r) => k.line(r.rect.x + r.rect.w / 2, r.rect.y + r.rect.h, r.rect.x + r.rect.w / 2, bus.y, 'wire'));
    k.line(rom.x + rom.w / 2, rom.y + rom.h, rom.x + rom.w / 2, bus.y, 'wire');
    // the devices' registers, each with its offset and the cause bit it raises
    const devs = [
      ['シリアル', mc('serial.rs'), '+0x00', '原因 4'], ['SSD', mc('ssd.rs'), '+0x10', '原因 8（使われない）'], ['DMA2D', mc('dma2d.rs'), '+0x20', '画面を塗る'],
      ['マウス', mc('mouse.rs'), '+0x40', '原因 2'], ['キー', mc('keyboard.rs'), '+0xA0', '原因 128'], ['自動操作', em('control_stdio.rs'), '+0x120', '原因 512'], ['タイマー', mc('timer.rs'), '', `原因 1・${nf(F('emu.tick'))} 命令ごと`],
    ];
    k.text(board.x + board.w * 0.03, B(0, 0.56, 0, 0).y, '装置のレジスタ 0x24000000〜（512 バイト）と、割り込みの原因', { cls: 'tiny' });
    const row = k.row(B(0.03, 0.6, 0.66, 0.16), 4, 8).concat(k.row(B(0.03, 0.79, 0.66, 0.16), 3, 8));
    const chips = devs.map(([name, id, off, cause], i) => k.chip(row[i], { at: id, title: off ? `${name} ${off}` : name, sub: cause, layer: 'emu', number: false }));
    const irq = k.room(B(0.73, 0.6, 0.25, 0.35), { at: [mc('interrupt_controller.rs'), mc('interrupts.rs')], title: '割り込み +0x80', sub: `原因の語に ${nf(F('emu.causes'))} 種`, layer: 'emu' });
    const lastRow = row[3];
    k.pipe([lastRow.x + lastRow.w + 6, lastRow.y + lastRow.h / 2], irq, { to: 'l', label: '原因の線', kind: 'faint' });
    k.pipe(irq, cpu, { from: 't', to: 'b', kind: 'flow', label: '割り込む', labelAt: 0.3 });
    // around the board: the host side of myemu
    const host = s ? k.at(0.77, 0.1, 0.21, 0.56) : k.at(0.03, 0.74, 0.55, 0.24);
    k.rect(host, 'paper', 12);
    k.text(host.x + 10, host.y + 18, 'myemu の外まわり', { cls: 'label' });
    const hs = [
      [[em('main.rs'), em('app.rs'), em('cli.rs'), em('loader.rs'), em('signals.rs'), em('constants.rs'), em('build.rs'), em('Makefile')], '起動と設定', 'firmware を 0 番地に置く'],
      [[mc('mod.rs'), mc('run_loop.rs'), mc('execution_state.rs'), mc('devices.rs'), mc('diagnostics.rs')], '回す輪', '命令を進め、装置を見る'],
      [[mc('profiler.rs'), mc('trace.rs'), mc('timeline.rs')], '記録', 'MyProfiler へ'],
    ];
    const hr = k.col(k.inset({ x: host.x, y: host.y + 26, w: host.w, h: host.h - 26 }, 8), hs.length, 6);
    hs.forEach(([ids, name, sub], i) => k.chip(hr[i], { at: ids, title: name, sub, layer: 'emu' }));
    const bb = s ? k.at(0.77, 0.7, 0.21, 0.26) : k.at(0.6, 0.74, 0.37, 0.24);
    k.room(bb, { at: P('machine', 'cpu.v（Verilog）'), title: 'cpu.v', sub: '同じ命令の CPU（Verilog）', layer: 'emu' });
  },
});

// The SDK as a mailroom: markup becomes element calls, each call is packed into a 15-word request, posted
// through one slot (r1 = 10, syscall) and answered by reply; events come back as postcards into a rack of handler
// slots, and only bound values that changed are mailed again.
SCENE(P('sdk'), {
  lead: `SDK は郵便室。<Label> のような部品は要求 1 通（15 語）に詰められ、r1 = 10 の syscall 1 つの口から出ていく。返事とイベントは戻ってきて、${nf(F('sdk.handlers'))} の受け口の棚に仕分けられる。見張る値（${nf(F('sdk.bindings'))}）は変わった時だけ送り直す。`,
  draw(k) {
    const sd = (...x) => idOf(P('sdk'), ...x);
    k.caption('郵便室：部品は 15 語の封筒に、出口は syscall 1 つ');
    const s = k.wide;
    const L = s
      ? { tag: k.at(0.02, 0.12, 0.2, 0.36), elems: k.at(0.26, 0.12, 0.22, 0.36), env: k.at(0.52, 0.12, 0.22, 0.36), slot: k.at(0.78, 0.12, 0.2, 0.36),
          rack: k.at(0.26, 0.56, 0.36, 0.4), loop: k.at(0.02, 0.56, 0.2, 0.4), side: k.at(0.66, 0.56, 0.32, 0.4) }
      : { tag: k.at(0.03, 0.1, 0.46, 0.17), elems: k.at(0.51, 0.1, 0.46, 0.17), env: k.at(0.03, 0.3, 0.46, 0.17), slot: k.at(0.51, 0.3, 0.46, 0.17),
          rack: k.at(0.03, 0.5, 0.94, 0.22), loop: k.at(0.03, 0.75, 0.46, 0.23), side: k.at(0.51, 0.75, 0.46, 0.23) };
    // what the app writes
    k.rect(L.tag, 'paper', 10);
    k.text(L.tag.x + 10, L.tag.y + 18, 'アプリが書くもの', { cls: 'label' });
    (F('sdk.example') || []).forEach((line, i) => k.text(L.tag.x + 10 + (i ? 10 : 0), L.tag.y + 40 + i * 16, line, { cls: 'mono', max: L.tag.w - 20 - (i ? 10 : 0) }));
    k.text(L.tag.x + 10, L.tag.y + L.tag.h - 10, 'editor.dom.mln の画面（本物）', { cls: 'tiny', max: L.tag.w - 16 });
    const elems = k.room(L.elems, { at: sd('elements.mln'), title: '部品', sub: '1 つ作るごとに要求 1 通' });
    const env = k.room(L.env, { at: sd('runtime', 'runtime.unsafe.mln'), title: '封筒に詰める', sub: '要求 15 語・返事を待つ' });
    const er = { x: L.env.x + 12, y: L.env.y + 64, w: L.env.w - 24, h: Math.min(40, L.env.h - 72) };
    if (er.h > 10) for (let i = 0; i < 15; i++) k.rect({ x: er.x + (i % 5) * (er.w / 5) + 1, y: er.y + Math.floor(i / 5) * (er.h / 3) + 1, w: er.w / 5 - 2, h: er.h / 3 - 2 }, 'tint l-lib', 2);
    const slot = k.room(L.slot, { at: [sd('runtime', 'transport.unsafe.mln')], title: '出口', sub: 'REQUEST。満杯なら待って出し直す' });
    k.text(L.slot.x + 12, L.slot.y + L.slot.h - 14, 'movi r1, 10 ; syscall', { cls: 'mono', max: L.slot.w - 20 });
    const rack = k.room(L.rack, { at: sd('runtime', 'runtime.unsafe.mln'), key: 'rack', title: '受け口の棚', sub: `イベントを ${nf(F('sdk.handlers'))} のハンドラへ仕分ける`, number: false });
    const rr = { x: L.rack.x + 12, y: L.rack.y + 46, w: L.rack.w - 24, h: L.rack.h - 54 };
    const nh = F('sdk.handlers') || 256, cols = 32;
    if (rr.h > 20) for (let i = 0; i < nh; i++) k.rect({ x: rr.x + (i % cols) * (rr.w / cols) + 0.5, y: rr.y + Math.floor(i / cols) * (rr.h / (nh / cols)) + 0.5, w: rr.w / cols - 1, h: rr.h / (nh / cols) - 1 }, 'paper', 1);
    const loop = k.room(L.loop, { at: [sd('app.unsafe.mln'), sd('annotations.unsafe.mln')], title: 'アプリの輪', sub: 'start → 表示 → 次のイベント → 変わった値だけ送る' });
    const sideIds = [[sd('ui.mln'), 'ui', '色・キー・open'], [sd('runtime', 'allocator.unsafe.mln'), 'ヒープ', 'SBRK の上に'], [sd('terminal.unsafe.mln'), 'Terminal', 'sh を起こす']];
    k.text(L.side.x, L.side.y + 12, 'ほかの部品', { cls: 'note' });
    const sc = k.col({ x: L.side.x, y: L.side.y + 18, w: L.side.w, h: L.side.h - 18 }, sideIds.length, 6);
    sideIds.forEach(([id, title, sub], i) => k.chip(sc[i], { at: id, title, sub }));
    k.pipe(L.tag, elems, { from: 'r', to: 'l' });
    if (s) k.text(L.tag.x + L.tag.w + 4, L.tag.y + L.tag.h + 16, 'コンパイラが部品の呼び出しに書き換える', { cls: 'tiny', max: L.elems.x + L.elems.w - L.tag.x - L.tag.w });
    k.pipe(elems, env, { label: '詰める', from: 'r', to: 'l' });
    k.pipe(env, slot, { label: '出す', from: s ? 'r' : 'r', to: 'l' });
    k.pipe(slot, rack, { label: 'POLL：イベントのはがき', from: 'b', to: s ? 'r' : 't', kind: 'faint', labelAt: 0.4 });
    k.pipe(rack, loop, { label: 'ハンドラを呼ぶ', from: 'l', to: s ? 'r' : 't', kind: 'faint' });
    if (s) k.pipe(slot, [W - 6, L.slot.y - 6], { kind: 'flow', straight: true, label: 'OS_CALL → MyOS の受付', anchor: 'end', dx: -6, dy: -4 });
  },
});

// MyLangCompiler: a conveyor. One source goes past the stations in a fixed order: cut into tokens, pressed into
// a tree, flattened by ten rewrites, checked, printed as assembly; imports come off a shelf, read once.
SCENE(P('mlc'), {
  lead: `mlc は流れ作業。ソースは字句（${nf(F('mlc.tokens'))} 種類のトークン）、構文（${nf(F('mlc.ast'))} 種類の節の木）、10 段の書き換え、検査（${nf(F('mlc.diagnostics'))} 種類の誤り）を通り、アセンブリとして打ち出される。import した先は棚から 1 度だけ読む。`,
  draw(k) {
    const m = (...x) => idOf(P('mlc'), ...x), fe = (...x) => m('frontend', ...x), inc = (x) => m('inc/mylang', x);
    k.caption('流れ作業：字句 → 構文 → 書き換え → 検査 → 印字');
    const lowerRe = /^parser_(instantiate|import_generics|lower.*|trait_lower|payload_.*|method_resolve|borrow_.*|rewrite.*|check)\.c$/;
    const parserFiles = k.kids(fe('parser')).map((f) => f.id);
    const lowering = parserFiles.filter((id) => lowerRe.test(byId.get(id).name)), parsing = parserFiles.filter((id) => !lowerRe.test(byId.get(id).name));
    const s = k.wide;
    const belt = s ? k.at(0.02, 0.34, 0.96, 0.32) : k.at(0.03, 0.22, 0.94, 0.5);
    const st = s ? k.row(belt, 6, 22, [0.9, 1, 1.1, 1.6, 1.1, 1.1]) : k.col(belt, 6, 8);
    if (s) k.rect({ x: belt.x, y: belt.y + belt.h + 6, w: belt.w, h: 10 }, 'bus', 5);
    const stations = [
      k.room(st[0], { at: [m('driver'), m('support'), m('type'), inc('driver'), inc('support'), inc('type')], title: '入口', sub: '--check と --serve' }),
      k.room(st[1], { at: [fe('lexer'), fe('model')], title: '字句', sub: `${nf(F('mlc.tokens'))} 種類のトークンに` }),
      k.room(st[2], { at: [...parsing, m('ast'), inc('ast'), inc('frontend')], title: '構文', sub: `${nf(F('mlc.ast'))} 種類の節の木に`, key: 'parse' }),
      k.room(st[3], { at: [fe('pipeline'), ...lowering], title: '書き換え', sub: '10 段で木を平らに', key: 'lower' }),
      k.room(st[4], { at: [m('semantic'), inc('semantic')], title: '検査', sub: `型と借用（${nf(F('mlc.diagnostics'))} 種の誤り）` }),
      k.room(st[5], { at: [m('backend/codegen'), inc('backend')], title: '印字', sub: '.masm を打つ' }),
    ];
    // what each station leaves on the belt: a row of tokens, a tree, a flat tree, a stamp, lines of assembly
    const glyph = (r, i) => {
      const g = { x: r.x + 12, y: r.y + 68, w: r.w - 24, h: r.h - 76 };
      if (g.h < 24 || i === 3) return;
      const cx = g.x + g.w / 2, cy = g.y + g.h / 2;
      if (i === 0) { k.rect({ x: cx - 26, y: cy - 14, w: 52, h: 28 }, 'paper', 4); k.text(cx, cy + 4, 'mlc', { cls: 'mono', anchor: 'middle' }); }
      if (i === 1) for (let j = 0; j < 5; j++) k.rect({ x: g.x + j * (g.w / 5) + 2, y: cy - 8, w: g.w / 5 - 4, h: 16 }, 'tint g-make', 3);
      if (i === 2) { const pts = [[cx, cy - 18], [cx - 22, cy], [cx + 22, cy], [cx - 32, cy + 18], [cx - 12, cy + 18], [cx + 22, cy + 18]]; [[0, 1], [0, 2], [1, 3], [1, 4], [2, 5]].forEach(([a, b]) => k.line(pts[a][0], pts[a][1], pts[b][0], pts[b][1], 'wire')); pts.forEach(([x, y]) => k.circle(x, y, 4, 'solid g-make')); }
      if (i === 4) { k.circle(cx, cy, 16, 'ghost'); k.text(cx, cy + 5, '可', { cls: 'title', anchor: 'middle' }); }
      if (i === 5) ['push lr', 'push bp', 'mov bp, sp'].forEach((l, j) => k.text(g.x + 4, g.y + 14 + j * 15, l, { cls: 'mono', max: g.w - 6 }));
    };
    st.forEach((r, i) => glyph(r, i));
    const rolls = ['借用の位置', '総称', '注釈', 'DOM', 'クロージャ', 'メソッド', '名前', '既定の引数', 'ペイロード', '借用の置き場'];
    const rr = { x: st[3].x + 10, y: st[3].y + 70, w: st[3].w - 20, h: st[3].h - 78 };
    if (rr.h > 30) {
      const cols = s ? 2 : 5, rows = Math.ceil(rolls.length / cols), cw = rr.w / cols, ch = Math.min(18, rr.h / rows - 2);
      rolls.forEach((r, i) => {
        const x = rr.x + (i % cols) * cw, y = rr.y + Math.floor(i / cols) * (ch + 2);
        k.circle(x + 7, y + ch / 2, Math.min(6, ch / 2 - 1), 'solid g-make');
        k.text(x + 16, y + ch / 2 + 4, `${i + 1} ${r}`, { cls: 'tiny', max: cw - 18 });
      });
    }
    for (let i = 0; i + 1 < stations.length; i++) k.pipe(stations[i], stations[i + 1], { from: s ? 'r' : 'b', to: s ? 'l' : 't' });
    // what travels along the belt between the stations
    if (s) ['ソース', 'トークン', '木', '平らな木', '確かな木'].forEach((nm, i) => k.text((st[i].x + st[i].w + st[i + 1].x) / 2, belt.y + belt.h + 30, nm, { cls: 'tiny', anchor: 'middle' }));
    const shelf = s ? k.at(0.24, 0.1, 0.5, 0.17) : k.at(0.03, 0.1, 0.94, 0.09);
    const mod = k.room(shelf, { at: fe('module'), title: 'モジュールの棚', sub: 'import した先は 1 度だけ読み、--serve の間とっておく', band: true });
    k.pipe(mod, stations[2], { from: 'b', to: 't', kind: 'faint', label: 'import' });
    const out = s ? k.at(0.8, 0.1, 0.18, 0.17) : null;
    if (out) { k.rect(out, 'ghost', 10); k.text(out.x + 10, out.y + 20, '出ていくもの', { cls: 'label' }); k.text(out.x + 10, out.y + 38, '.masm → myas', { cls: 'mono' }); k.text(out.x + 10, out.y + 54, '依存の一覧（MYDEPS）', { cls: 'tiny' }); k.pipe(stations[5], out, { from: 't', to: 'b', kind: 'faint' }); }
    const chk = s ? k.at(0.02, 0.78, 0.46, 0.18) : k.at(0.03, 0.76, 0.94, 0.2);
    const sc = k.room(chk, { at: m('tools'), title: '構文の検査道具（syntax_check）', sub: 'この字句と MySyntaxEngine の文法で、エディタに JSON を返す', band: true });
    k.pipe(stations[1], sc, { from: 'b', to: 't', kind: 'faint', label: '同じ字句' });
  },
});

// MyAssembler: a two-stage press. Pass one walks the blocks with a ruler and marks where every label lands;
// pass two presses each line into one of three 32-bit moulds and leaves a hole and a tag for the linker where
// a label lives in another file.
SCENE(P('myas'), {
  lead: `myas は 2 回の通しで .masm を 32 ビットの語にする。1 回目は物差しでラベルの位置を測り、2 回目は 1 行ずつ型に押す（${nf(F('myas.mnemonics'))} の命令）。よそのラベルは穴を空け、リンカへの札を付ける。`,
  draw(k) {
    const a = (...x) => idOf(P('myas'), ...x);
    k.caption('2 段の型押し：1 回目に測り、2 回目に 32 ビットへ押す');
    const s = k.wide;
    const L = s
      ? { lex: k.at(0.02, 0.12, 0.17, 0.24), parse: k.at(0.02, 0.42, 0.17, 0.24), table: k.at(0.02, 0.72, 0.17, 0.24), pass: k.at(0.23, 0.12, 0.52, 0.84), out: k.at(0.79, 0.12, 0.19, 0.84) }
      : { lex: k.at(0.03, 0.1, 0.3, 0.12), parse: k.at(0.35, 0.1, 0.3, 0.12), table: k.at(0.67, 0.1, 0.3, 0.12), pass: k.at(0.03, 0.25, 0.94, 0.5), out: k.at(0.03, 0.78, 0.94, 0.2) };
    const lex = k.room(L.lex, { at: [a('lexer.c'), a('inc', 'lexer.h')], title: '字句', sub: '1 行ずつトークンに' });
    const parse = k.room(L.parse, { at: [a('parser.c'), a('inc', 'parser.h')], title: '構文', sub: 'ラベルごとの塊に' });
    const table = k.room(L.table, { at: [a('instructions.c'), a('inc', 'instructions.h')], title: '命令表', sub: `${nf(F('myas.mnemonics'))} の命令・13 のレジスタ` });
    const press = k.room(L.pass, { at: [a('codeGen.c'), a('inc', 'codeGen.h')], title: '2 回の通し', sub: '測って、押す（codeGen.c）', number: true });
    const inner = { x: L.pass.x + 14, y: L.pass.y + 64, w: L.pass.w - 28, h: L.pass.h - 72 };
    if (inner.h > 120) {
      // pass one: a ruler along the sections, with the labels' places marked
      k.text(inner.x, inner.y + 10, '1 回目：ラベルの位置を測る', { cls: 'label' });
      const ruler = { x: inner.x, y: inner.y + 22, w: inner.w, h: 26 };
      [['TEXT', 0, 0.62], ['DATA', 0.63, 0.25], ['注釈', 0.89, 0.11]].forEach(([nm, x0, w0]) => {
        const r = { x: ruler.x + ruler.w * x0, y: ruler.y, w: ruler.w * w0, h: ruler.h };
        k.rect(r, 'tint g-make', 3);
        k.text(r.x + 4, r.y + 16, nm, { cls: 'tiny' });
      });
      ['main', 'loop', 'done', 'msg'].forEach((lb, i) => { const x = ruler.x + ruler.w * [0.04, 0.2, 0.47, 0.7][i]; k.line(x, ruler.y + ruler.h, x, ruler.y + ruler.h + 10, 'wire'); k.text(x, ruler.y + ruler.h + 21, `${lb}:`, { cls: 'tiny', anchor: 'middle' }); });
      // pass two: three moulds, by the encodings the CPU reads
      const y0 = ruler.y + 64;
      k.text(inner.x, y0, '2 回目：1 行を 32 ビットの型に押す', { cls: 'label' });
      const bin = (v, n) => (v == null ? '?'.repeat(n) : v.toString(2).padStart(n, '0'));
      const moulds = [
        ['add r1, r2', [[6, bin(F('myas.op.add'), 6), true], [5, bin(1, 5)], [5, bin(2, 5)], [16, '使わない']]],
        ['movi r1, 100', [[6, bin(F('myas.op.movi'), 6), true], [5, bin(1, 5)], [21, bin(100, 21)]]],
        ['call print', [[6, bin(F('myas.op.call'), 6), true], [26, '穴：飛び先はリンカが埋める']]],
      ];
      const mh = Math.min(34, (inner.y + inner.h - y0 - 30) / 3 - 10);
      moulds.forEach(([line, fields], i) => {
        const y = y0 + 12 + i * (mh + 14);
        const lw = Math.min(130, inner.w * 0.28);
        k.text(inner.x, y + mh / 2 + 4, line, { cls: 'mono' });
        let x = inner.x + lw;
        const bw = inner.w - lw;
        fields.forEach(([bits, text, op]) => {
          const r = { x, y, w: (bw * bits) / 32 - 2, h: mh };
          k.rect(r, op ? 'tint l-os' : 'tint g-make', 3);
          k.text(r.x + 4, r.y + mh / 2 + 4, text, { cls: /^[01?]+$/.test(text) ? 'mono' : 'tiny', max: r.w - 6 });
          x += (bw * bits) / 32;
        });
      });
      k.text(inner.x, inner.y + inner.h - 4, '色の付いた 6 ビットが命令の番号（instructions.c の表から）。よそのラベルは穴のまま、リンカが埋める', { cls: 'tiny', max: inner.w });
    }
    const out = k.room(L.out, { at: [a('assembler.c'), a('main.c'), a('utils.c'), a('inc', 'assembler.h'), a('inc', 'utils.h'), a('Makefile')], title: '書き出し', sub: '.mobj（LNK3）と依存の一覧' });
    k.pipe(lex, parse, { from: s ? 'b' : 'r', to: s ? 't' : 'l' });
    k.pipe(parse, press, { from: s ? 'r' : 'b', to: s ? 'l' : 't', label: '塊' });
    k.pipe(table, press, { from: s ? 'r' : 'b', to: s ? 'l' : 't', label: '番号', kind: 'faint' });
    k.pipe(press, out, { from: s ? 'r' : 'b', to: s ? 'l' : 't', label: '語と札' });
  },
});

// MyLinker: a rail yard. The objects reachable from __START__ are coupled along a track that starts at the
// image's base, text first and data after, the rest left on a siding; each hole is wired to its symbol. The
// train drawn is kernel_linked.mbin as the kernel page's recording measured it, by the part each byte is from.
SCENE(P('ld'), {
  lead: `mllinker は操車場。__START__ から辿れる .mobj だけを番地の線路に連結し（text の後に data）、残りは側線へ。穴は ${nf(F('ld.relocs'))} 種類の再配置で印へつなぐ。カーネルは 0x00100000 から、アプリは 0x40000000 から。`,
  draw(k) {
    const l = (...x) => idOf(P('ld'), ...x), fn = (name) => l('Linker.cpp', name);
    const bt = DATA.measures.bytes;
    const text = bt.text ? bt.text[1] - bt.text[0] : null, data = bt.data ? bt.data[1] - bt.data[0] : null;
    k.caption('操車場：生きている物だけを番地の線路に連結し、穴を印へつなぐ');
    const s = k.wide;
    const track = s ? k.at(0.02, 0.12, 0.96, 0.24) : k.at(0.03, 0.1, 0.94, 0.18);
    k.text(track.x, track.y + 10, 'kernel_linked.mbin：0x00100000 から', { cls: 'label' });
    const w = track.w;
    if (text && data) {
      const tw = (w * text) / (text + data), y1 = track.y + 18, h1 = 22;
      k.rect({ x: track.x, y: y1, w: tw - 2, h: h1 }, 'tint g-make', 3);
      k.rect({ x: track.x + tw, y: y1, w: w - tw, h: h1 }, 'ghost', 3);
      k.text(track.x + 6, y1 + 15, `text ${KB(text)}`, { cls: 'tiny' });
      k.text(track.x + tw + 6, y1 + 15, `data ${KB(data)}`, { cls: 'tiny' });
    }
    // the train: each part's bytes in the image, in proportion
    const parts = ROOT.c.filter((p2) => p2.v[1]).sort((a, b) => b.v[1] - a.v[1]);
    const total = parts.reduce((a, p2) => a + p2.v[1], 0);
    const y2 = track.y + 48, h2 = track.h - 60;
    let x = track.x;
    parts.forEach((p2) => {
      const cw = (w * p2.v[1]) / total;
      const car = { x: x + 1, y: y2, w: Math.max(1, cw - 2), h: h2 };
      x += cw;
      if (cw < 4) return;   // too thin to press: the panel lists it
      k.hit(car, { at: p2.id, title: p2.name, sub: KB(p2.v[1]), layer: p2.layer || 'other', scene: null });
      k.rect(car, `tint ${colorClass(p2)}`, 4);
      if (cw > 60) k.text(car.x + 6, car.y + h2 / 2 + 4, `${p2.name} ${pct(p2.v[1], total)}`, { cls: 'tiny', max: cw - 10 });
    });
    k.rect({ x: track.x, y: y2 + h2 + 4, w, h: 4 }, 'bus', 2);
    const L = s
      ? { load: k.at(0.02, 0.44, 0.18, 0.22), live: k.at(0.22, 0.44, 0.18, 0.22), lay: k.at(0.42, 0.44, 0.18, 0.22), patch: k.at(0.62, 0.44, 0.18, 0.22), write: k.at(0.82, 0.44, 0.16, 0.22),
          relocs: k.at(0.02, 0.73, 0.56, 0.23), side: k.at(0.62, 0.73, 0.36, 0.23) }
      : { load: k.at(0.03, 0.31, 0.46, 0.12), live: k.at(0.51, 0.31, 0.46, 0.12), lay: k.at(0.03, 0.45, 0.46, 0.12), patch: k.at(0.51, 0.45, 0.46, 0.12), write: k.at(0.03, 0.59, 0.94, 0.11),
          relocs: k.at(0.03, 0.72, 0.94, 0.12), side: k.at(0.03, 0.86, 0.94, 0.12) };
    const load = k.room(L.load, { at: ['ObjectReader.ObjectReader', 'ObjectReader.read', 'ObjectReader.read_records', 'check_object_tables', 'load_object_file', 'known_section', 'name_terminated'].map(fn), title: '0 読み込み', sub: '.mobj を読んで確かめる' });
    const live = k.room(L.live, { at: [fn('keep_live_objects')], title: '生き残り', sub: '__START__ から辿れる物だけ' });
    const lay = k.room(L.lay, { at: ['lay_out_objects', 'lay_out_collected_sections', 'define_symbols', 'layout_and_define_symbols', 'data_base_address', 'symbol_address', 'object_defines_symbol'].map(fn), title: '1 並べる', sub: '番地と印を決める' });
    const patch = k.room(L.patch, { at: ['apply_relocations', 'patch_word', 'redirect_for', 'known_reloc_type', 'private_addresses'].map(fn), title: '2 結ぶ', sub: '穴を印の番地で埋める' });
    const write = k.room(L.write, { at: ['write_output', 'collect_map_symbols', 'write_map', 'write_lines', 'link_objects'].map(fn), title: '3・4 書き出す', sub: '.mbin・.map・.lines' });
    [load, live, lay, patch, write].reduce((a, b) => (k.pipe(a, b, { from: s ? 'r' : 'b', to: s ? 'l' : 't' }), b));
    k.rect(L.relocs, 'paper', 10);
    k.text(L.relocs.x + 12, L.relocs.y + 20, `穴の種類（${nf(F('ld.relocs'))}）`, { cls: 'label' });
    const kinds = [['RELATIVE', '呼ぶ・飛ぶ 26 ビット'], ['ABSOLUTE', 'movi の 21 ビット'], ['HI21', 'lui の上 21 ビット'], ['LO11', 'addis の下 11 ビット'], ['WORD32', 'データの 1 語']];
    const kr = k.row(k.inset({ x: L.relocs.x, y: L.relocs.y + 28, w: L.relocs.w, h: L.relocs.h - 28 }, 10), kinds.length, 6);
    kinds.forEach(([nm, sub], i) => { k.rect(kr[i], 'tint g-make', 6); k.text(kr[i].x + 6, kr[i].y + 16, nm, { cls: 'mono', max: kr[i].w - 10 }); k.text(kr[i].x + 6, kr[i].y + 31, sub, { cls: 'tiny', max: kr[i].w - 10 }); });
    const side = k.col(L.side, 3, 6);
    k.chip(side[0], { at: [l('inc', 'ObjectFormat.h'), l('inc', 'Linker.h')], title: '形式：LNK3・MBIN v2', sub: '' });
    k.chip(side[1], { at: [l('main.cpp'), l('Makefile')], title: '口：--map --lines --base --header', sub: '' });
    k.chip(side[2], { at: l('tools'), title: '道具：.mobj を読む・作る（Python）', sub: '' });
  },
});

// The tests: a bench. Test files wait on a shelf; mytest clamps one into a harness, clips mocks over chosen
// calls, powers it in the emulator for a fixed budget of instructions and reads one line back on the lamp.
SCENE(P('test'), {
  lead: `mytest（Java）は ${nf(F('test.files'))} 本の *.test.mln から /*@Test*/ の関数を集め、TestKit と一緒にビルドし、myemu で ${nf(F('test.budget'))} 命令まで走らせ、シリアルの 1 行（TEST_PASS か TEST_FAIL）で判定する。呼び出しは ${nf(F('test.mocks'))} か所まで差し替えられる。`,
  draw(k) {
    const t = (...x) => idOf(P('test'), ...x), my = (f) => t('mytest', f);
    k.caption('テスト台：棚のテストを台に留め、決まった命令の数だけ動かし、ランプで判定する');
    const s = k.wide;
    const shelf = s ? k.at(0.02, 0.12, 0.2, 0.84) : k.at(0.03, 0.1, 0.94, 0.14);
    k.rect(shelf, 'paper', 10);
    k.text(shelf.x + 10, shelf.y + 20, `${nf(F('test.files'))} 本の .test.mln`, { cls: 'label' });
    const nfiles = F('test.files') || 0, sr = { x: shelf.x + 10, y: shelf.y + 30, w: shelf.w - 20, h: shelf.h - 40 };
    const cols = s ? 4 : 23, rows = Math.max(1, Math.ceil(nfiles / cols));
    for (let i = 0; i < nfiles; i++) k.rect({ x: sr.x + (i % cols) * (sr.w / cols) + 2, y: sr.y + Math.floor(i / cols) * Math.min(26, sr.h / rows) + 2, w: sr.w / cols - 4, h: Math.min(22, sr.h / rows - 4) }, 'paper', 2);
    // the rig
    const rig = s ? k.at(0.26, 0.12, 0.5, 0.84) : k.at(0.03, 0.27, 0.94, 0.48);
    k.rect(rig, 'tint g-make', 14);
    k.text(rig.x + 14, rig.y + 22, 'テスト台', { cls: 'title' });
    const steps = [[my('TestDiscoverer.java'), '探す'], [my('TestParser.java'), '印を読む'], [my('TestRunner.java'), '組んで走らせる']];
    const sc = k.row({ x: rig.x + 14, y: rig.y + 34, w: rig.w - 28, h: 40 }, steps.length, 8);
    const sch = steps.map(([id, title], i) => k.chip(sc[i], { at: id, title }));
    sch.reduce((a, b) => (k.pipe(a, b, { from: 'r', to: 'l' }), b));
    const bench = { x: rig.x + 14, y: rig.y + 92, w: rig.w - 28, h: rig.h - 106 };
    const harness = { x: bench.x, y: bench.y, w: bench.w * 0.6, h: bench.h * 0.55 };
    k.rect(harness, 'paper', 8);
    k.text(harness.x + 10, harness.y + 18, '台に留めたテスト', { cls: 'label' });
    (F('test.example') || []).forEach((line, i) => k.text(harness.x + 10, harness.y + 38 + i * 15, line, { cls: 'mono', max: harness.w - 16 }));
    k.text(harness.x + 10, harness.y + harness.h - 10, 'MyStdLib の annotations_in_image.unsafe.test.mln（本物）。mytest が kernel_main で包む', { cls: 'tiny', max: harness.w - 16 });
    // the mock leads, the power, the lamp
    const leads = { x: harness.x + harness.w + 12, y: harness.y, w: bench.w - harness.w - 12, h: harness.h };
    k.rect(leads, 'paper', 8);
    k.text(leads.x + 8, leads.y + 18, `差し替え ${nf(F('test.mocks'))} まで`, { cls: 'label', max: leads.w - 12 });
    for (let i = 0; i < (F('test.mocks') || 8); i++) k.path(`M${leads.x + 10 + i * ((leads.w - 20) / 8)},${leads.y + 30} q6,${leads.h * 0.4} 0,${leads.h - 40}`, 'wire');
    const power = { x: bench.x, y: harness.y + harness.h + 12, w: bench.w * 0.6, h: bench.h - harness.h - 12 };
    k.room(power, { at: t('MyLangTestKit'), title: `myemu の中で ${nf(F('test.budget'))} 命令まで`, sub: 'TestKit：判定と差し替えの土台（テストにだけ入る）' });
    const lamp = { x: leads.x, y: power.y, w: leads.w, h: power.h };
    k.rect(lamp, 'paper', 8);
    k.circle(lamp.x + 22, lamp.y + lamp.h / 2, 11, 'solid l-emu');
    k.text(lamp.x + 40, lamp.y + lamp.h / 2 - 4, 'TEST_PASS', { cls: 'mono' });
    k.text(lamp.x + 40, lamp.y + lamp.h / 2 + 12, 'TEST_FAIL:<理由>', { cls: 'tiny', max: lamp.w - 46 });
    // the compiler's own fixtures, and the rest of mytest
    const side = s ? k.at(0.8, 0.12, 0.18, 0.84) : k.at(0.03, 0.78, 0.94, 0.2);
    const sp = s ? k.col(side, 3, 8, [2, 1, 1]) : k.row(side, 3, 8);
    k.chip(sp[0], { at: my('CompilerTestRunner.java'), title: 'コンパイラの試験', sub: '通る・落ちる・警告と e2e' });
    k.chip(sp[1], { at: [my('Main.java'), my('SourceScanner.java'), my('TestMeta.java'), my('Toolchain.java'), my('Processes.java')], title: 'mytest の口', sub: '' });
    k.chip(sp[2], { at: my('unit'), title: '自分のテスト', sub: 'JDK だけで' });
    k.pipe(shelf, rig, { from: s ? 'r' : 'b', to: s ? 'l' : 't', label: '1 本ずつ' });
  },
});

// MyAtlas: a cartographer's desk. Hand-written sheets on the left, a light table in the middle where each node
// card lies over the code it names and a recorded run feeds in, and a press on the right that prints the map,
// its films and the pages as one set.
SCENE(P('atlas'), {
  lead: `MyAtlas は地図職人の机。左は手で書いた紙（節 ${nf(Object.keys(DATA.atlas).length)} 枚、流れ ${nf(DATA.flows.filter((f) => !f.paper).length)} 本）、中はそれをコードに重ねて確かめる明かり台と記録のリール、右は文書マップ・動画・ページを束にする印刷機。この地図もここで刷られる。`,
  draw(k) {
    const a = (...x) => idOf(P('atlas'), ...x), my = (f) => a('myatlas', f);
    k.caption('地図職人の机：手書きの紙 → 明かり台で確かめる → 束に刷る');
    const s = k.wide;
    const L = s
      ? { sheets: k.at(0.02, 0.12, 0.24, 0.84), table: k.at(0.3, 0.12, 0.36, 0.52), reel: k.at(0.3, 0.7, 0.36, 0.26), press: k.at(0.7, 0.12, 0.28, 0.6), circuit: k.at(0.7, 0.76, 0.28, 0.2) }
      : { sheets: k.at(0.03, 0.1, 0.94, 0.17), table: k.at(0.03, 0.3, 0.94, 0.24), reel: k.at(0.03, 0.57, 0.46, 0.16), press: k.at(0.51, 0.57, 0.46, 0.26), circuit: k.at(0.03, 0.76, 0.46, 0.1) };
    const nodes = Object.keys(DATA.atlas).length, flows = DATA.flows.filter((f) => !f.paper), papers = DATA.flows.filter((f) => f.paper);
    const steps = flows.reduce((n, f) => n + f.steps.length, 0);
    const placed = all.filter((n) => n.a && n.a.length).reduce((n, x) => n + x.a.length, 0);
    const sheets = k.room(L.sheets, { at: my('read.py'), title: '手で書いた紙', sub: 'docs/atlas の層と流れを読む' });
    const sr = { x: L.sheets.x + 12, y: L.sheets.y + 64, w: L.sheets.w - 24, h: L.sheets.h - 72 };
    if (sr.h > 60) {
      const rows = [[`節 ${nodes} 枚`, nodes], [`流れ ${flows.length} 本・${steps} 手順`, flows.length], [`中の紙 ${papers.length} 枚`, papers.length]];
      rows.forEach(([label, n], i) => {
        const y = sr.y + i * (sr.h / 3);
        k.text(sr.x, y + 12, label, { cls: 'tiny' });
        for (let j = 0; j < Math.min(n, 80); j++) k.rect({ x: sr.x + (j % 10) * (sr.w / 10) + 1, y: y + 18 + Math.floor(j / 10) * 9, w: sr.w / 10 - 2, h: 7 }, 'paper', 1);
      });
    }
    const table = k.room(L.table, { at: [my('check.py'), my('code_mylang.py'), my('code_rust.py'), my('dsa.py'), my('project.py')], title: '明かり台', sub: `節をコードに重ねて確かめる（コードを指す節 ${placed}）` });
    const tr = { x: L.table.x + 14, y: L.table.y + 64, w: L.table.w - 28, h: L.table.h - 72 };
    if (tr.h > 40) for (let i = 0; i < 6; i++) {
      const c = { x: tr.x + (i % 3) * (tr.w / 3) + 4, y: tr.y + Math.floor(i / 3) * (tr.h / 2) + 4, w: tr.w / 3 - 8, h: tr.h / 2 - 8 };
      k.rect(c, 'paper', 3);
      k.rect({ x: c.x + 6, y: c.y + 6, w: c.w * 0.6, h: c.h * 0.5 }, 'tint g-see', 2);
      for (let j = 0; j < 3; j++) k.line(c.x + 6, c.y + c.h * 0.65 + j * 5, c.x + c.w - 8, c.y + c.h * 0.65 + j * 5, 'wire');
    }
    const reel = k.room(L.reel, { at: my('traces.py'), title: '記録のリール', sub: 'MyProfiler の記録を節に当てる' });
    const press = k.room(L.press, { at: [my('build.py'), a('viewer.html'), a('layout.js'), a('film'), my('film.py'), my('pages.py'), my('cli.py'), a('myatlas.py'), my('__init__.py')], title: '印刷機', sub: '文書マップ・動画・ページを 1 つの束に' });
    const pr = { x: L.press.x + 14, y: L.press.y + 64, w: L.press.w - 28, h: L.press.h - 72 };
    if (pr.h > 50) ['文書マップ', `動画 ${flows.length}`, '手描きのページ（この地図も）'].forEach((nm, i) => { const r = { x: pr.x + i * 8, y: pr.y + i * (pr.h / 3.4), w: pr.w - 16, h: pr.h / 3.4 - 6 }; k.rect(r, 'paper', 4); k.text(r.x + 8, r.y + 16, nm, { cls: 'tiny', max: r.w - 12 }); });
    k.room(L.circuit, { at: a('circuit'), title: '回路の図を刷る', sub: 'cpu.v を Verilator で動かして' });
    k.pipe(sheets, table, { from: s ? 'r' : 'b', to: s ? 'l' : 't', label: '節と流れ' });
    k.pipe(reel, table, { from: 't', to: 'b', label: '走った記録' });
    k.pipe(table, press, { from: s ? 'r' : 'r', to: s ? 'l' : 't', label: '確かめた地図' });
  },
});

// MyProfiler: an itemised receipt. One typed key, charged line by line to the functions that spent it, as the
// paint page's recording counted them; around it, the profiler's own parts.
SCENE(P('profiler'), {
  lead: `MyProfiler は明細書を書く。Editor に x を打った 1 打鍵（${man(DATA.measures.instr.total, '命令')}）を、使った関数ごとの行に分ける。番地は MyLinker の .map と .lines で名前にする。`,
  draw(k) {
    const p = (...x) => idOf(P('profiler'), 'myprofiler', ...x);
    k.caption('明細書：1 打鍵の命令を、使った関数ごとに');
    const s = k.wide;
    const paper = s ? k.at(0.33, 0.1, 0.34, 0.87) : k.at(0.03, 0.1, 0.94, 0.56);
    k.path(`M${paper.x},${paper.y} h${paper.w} v${paper.h - 10} l-10,10 l-10,-10 l-10,10 l-10,-10 l-10,10 L${paper.x},${paper.y + paper.h} Z`, 'paper');
    k.text(paper.x + paper.w / 2, paper.y + 24, '1 打鍵の明細', { cls: 'title', anchor: 'middle' });
    k.text(paper.x + paper.w / 2, paper.y + 40, 'Editor に x を打った 1 回（記録）', { cls: 'tiny', anchor: 'middle' });
    // the line items: the functions that ran the most instructions themselves
    const items = all.filter((n) => n.parent && n.parent.kind === 'file' && n.v[2]).sort((a, b) => b.v[2] - a.v[2]);
    const rowsArea = { x: paper.x + 12, y: paper.y + 54, w: paper.w - 24, h: paper.h - 120 };
    const rowH = 22, n = Math.max(0, Math.floor(rowsArea.h / rowH));
    items.slice(0, n).forEach((it, i) => {
      const r = { x: rowsArea.x, y: rowsArea.y + i * rowH, w: rowsArea.w, h: rowH - 3 };
      k.chip(r, { at: it.id, title: `${it.name} · ${it.parent.name.replace(/(\.unsafe|\.model)?\.mln$/, '')}`, mono: true, num: man(it.v[2], '命令'), layer: (it.layer || 'other') });
    });
    const tot = DATA.measures.instr;
    const ty = paper.y + paper.h - 56;
    k.line(paper.x + 12, ty, paper.x + paper.w - 12, ty, 'wire');
    k.text(paper.x + 14, ty + 18, '合計', { cls: 'label' });
    k.text(paper.x + paper.w - 14, ty + 18, man(tot.total, '命令'), { cls: 'label', anchor: 'end' });
    k.text(paper.x + 14, ty + 34, `うち名前の分からない小さな呼び出し ${pct(tot.folded || 0, tot.total)}`, { cls: 'tiny', max: paper.w - 28 });
    // the profiler's own parts, around the receipt
    const left = s ? k.at(0.02, 0.1, 0.28, 0.87) : k.at(0.03, 0.69, 0.46, 0.29);
    const right = s ? k.at(0.7, 0.1, 0.28, 0.87) : k.at(0.51, 0.69, 0.46, 0.29);
    const lp = [[[p('images.py'), p('mylinker.py')], '番地を名前に', '.map と .lines を読む'], [[p('profile.py'), p('report.py'), p('compare.py'), p('runs.py'), p('session.py')], '数える', '関数・行・費目・スレッドごと'], [[p('trace.py')], '1 打鍵を記録する', 'Editor にキーを打たせて']];
    const rp = [[[p('bench.py'), p('uibench.py')], '測る', 'e2e の表・UI の値段'], [[p('frames.py'), p('pictures.py')], '時間の帯と絵', '1 コマずつ'], [[p('cli.py'), p('__init__.py'), idOf(P('profiler'), 'myprofiler.py')], '口', `${nf(F('profiler.commands'))} のコマンド`]];
    const lc = k.col(left, lp.length, 10), rc = k.col(right, rp.length, 10);
    lp.forEach(([ids, title, sub], i) => k.room(lc[i], { at: ids, title, sub }));
    rp.forEach(([ids, title, sub], i) => k.room(rc[i], { at: ids, title, sub }));
  },
});

// The editor's support: a switchboard. VS Code hands each edit to the Python operator, which forwards it down a
// pipe to a C checker (the compiler's own lexer feeding an LR(1) table built by MySyntaxEngine) and paints the
// answer in token colours; on save, a slower line asks mlc itself.
SCENE(P('lsp'), {
  lead: `エディタの支えは交換台。VS Code の拡張が Python の言語サーバを起こし、サーバは C の検査道具（コンパイラの字句 + MySyntaxEngine の LR(1) 表）に文字を渡して、返った JSON を ${nf(F('lsp.token_types'))} 種類の色に塗る。保存したときは mlc --check にも聞く。`,
  draw(k) {
    const l = (...x) => idOf(P('lsp'), ...x);
    k.caption('交換台：VS Code → 言語サーバ → C の検査道具、保存のときは mlc にも');
    const s = k.wide;
    const L = s
      ? { code: k.at(0.02, 0.12, 0.22, 0.84), server: k.at(0.3, 0.12, 0.3, 0.52), check: k.at(0.66, 0.12, 0.32, 0.36), engine: k.at(0.66, 0.56, 0.32, 0.4), mlc: k.at(0.3, 0.74, 0.3, 0.22) }
      : { code: k.at(0.03, 0.1, 0.94, 0.2), server: k.at(0.03, 0.33, 0.94, 0.16), check: k.at(0.03, 0.52, 0.46, 0.16), engine: k.at(0.51, 0.52, 0.46, 0.16), mlc: k.at(0.03, 0.71, 0.94, 0.12) };
    const code = k.room(L.code, { at: l('VS Code 拡張'), title: 'VS Code', sub: `${nf(F('lsp.token_types'))} 種類の色で塗る` });
    const names = F('lsp.token_names') || [];
    const cr = { x: L.code.x + 12, y: L.code.y + 64, w: L.code.w - 24, h: L.code.h - 72 };
    if (cr.h > 40 && names.length) {
      const cols = s ? 1 : 4, rows = Math.ceil(names.length / cols), rh = Math.min(22, cr.h / rows), cw = cr.w / cols;
      names.forEach((nm, i) => { const x = cr.x + Math.floor(i / rows) * cw, y = cr.y + (i % rows) * rh; k.rect({ x, y: y + 3, w: 10, h: rh - 6 }, 'tint g-see', 2); k.text(x + 16, y + rh - 6, nm, { cls: 'mono', max: cw - 18 }); });
      k.text(cr.x, Math.min(cr.y + cr.h - 4, cr.y + rows * rh + 16), '色そのものはエディタのテーマが決める', { cls: 'tiny', max: cr.w });
    }
    const server = k.room(L.server, { at: l('言語サーバ'), title: '言語サーバ（Python）', sub: '診断・意味の色・定義へ飛ぶ・参照' });
    const check = k.room(L.check, { at: idOf(P('mlc'), 'tools'), title: '検査道具（C）', sub: 'コンパイラの字句で読み、JSON 1 行で返す' });
    const engine = k.room(L.engine, { at: l('MySyntaxEngine'), title: 'MySyntaxEngine', sub: '文法から LR(1) の表を作って読む' });
    const mlc = k.room(L.mlc, { at: idOf(P('mlc'), 'driver'), title: 'mlc --check', sub: '保存したとき、本物のコンパイラの誤り' });
    k.pipe(code, server, { from: s ? 'r' : 'b', to: s ? 'l' : 't', label: 'LSP（JSON-RPC）' });
    if (s) {
      const ry = (f) => L.check.y + L.check.h * f;
      k.pipe([L.server.x + L.server.w, ry(0.4)], [L.check.x, ry(0.4)], { straight: true, label: 'content <バイト数> と文字' });
      k.pipe([L.check.x, ry(0.75)], [L.server.x + L.server.w, ry(0.75)], { straight: true, label: 'JSON 1 行', kind: 'faint', dy: 14 });
    } else {
      k.pipe(server, check, { from: 'b', to: 't', label: '文字' });
    }
    k.pipe(check, engine, { from: s ? 'b' : 'r', to: s ? 't' : 'l', label: '記号の番号' });
    k.pipe(server, mlc, { from: 'b', to: 't', label: '保存のとき', kind: 'faint' });
  },
});

// ---- start ----
function start() {
  measureStage();
  const [at, pick] = readHash();
  focus = at;
  sel = pick;
  measures();
  render();
  setView(REST());
  crumbs();
  panel();
  legend();
  points();
  sources();
  stale();
}
let resizeTimer = 0;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (busy) { resized = true; return; }   // a move is under way: lay out again when it ends
    const w = W, hh = H;
    measureStage();
    if (w === W && hh === H) return;
    infoCache.clear();
    render();
    setView(REST());
  }, 120);
}).observe(stage);
addEventListener('hashchange', () => {
  const was = M;
  const [at, pick] = readHash();
  if (M !== was) { measures(); render(); setView(REST()); legend(); panel(); }
  if (at !== focus || JSON.stringify(pick) !== JSON.stringify(sel)) go(at, pick, { noHash: true });
});
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
start();
