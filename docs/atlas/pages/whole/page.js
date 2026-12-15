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
// wrap, but a run of Latin letters, digits and code punctuation (pop(), frame_addr(), NET_*) is never broken, and a
// line does not begin with the space it broke at
function wrapWords(text, px, font, maxLines) {
  ctx2d.font = font;
  const units = String(text).match(/[A-Za-z0-9_.()*]+|\s+|\S/gu) || [];
  const out = [];
  let line = '', i = 0;
  for (; i < units.length; i++) {
    const u = units[i];
    if (!line && /^\s+$/.test(u)) continue;
    if (line && ctx2d.measureText(line + u).width > px) {
      out.push(line.trimEnd());
      line = '';
      if (out.length >= maxLines) break;
      if (/^\s+$/.test(u)) continue;
    }
    line += u;
  }
  if (line && out.length < maxLines) { out.push(line); i = units.length; }
  if (i < units.length && out.length) out[out.length - 1] = fit(out[out.length - 1] + '…', px, font);
  return out;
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
    return t ? s('text', { x, y, class: cls, 'text-anchor': o.anchor || null, transform: o.rotate ? `rotate(${o.rotate} ${x} ${y})` : null, ...deco }, o.parent || k.g, t) : null;
  };
  k.textOn = textOn;
  k.live = live;
  k.lines = (x, y, str, max, o = {}) => {
    if (!textOn || !str) return 0;
    const cls = o.cls || 'note';
    const ls = (o.words ? wrapWords : wrap)(String(str), max, FONTS[cls] || FONTS.note, o.n || 2);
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
    const reg = region(r, o, grp);
    if (o.mini && reg.scene) {
      const box = o.mini, kk = Math.min(box.w / W, box.h / H);
      const ax = o.miniAlign === 'left' ? 0 : o.miniAlign === 'right' ? 1 : 0.5, ay = o.miniAlignY === 'top' ? 0 : o.miniAlignY === 'bottom' ? 1 : 0.5;
      reg.mini = { x: box.x + (box.w - W * kk) * ax, y: box.y + (box.h - H * kk) * ay, w: W * kk, h: H * kk };
      if (mode !== 'measure' && mode !== 'ctx' && mode !== 'mini') { const mg = s('g', { class: 'hit-mini', ...deco }); grp.before(mg); drawMini(mg, reg.scene, reg.mini); }
    }
    return reg;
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
  // a place in the picture that is not code but changes what the picture shows (a line to look at, a step)
  k.press = (r, o = {}) => {
    const grp = s('g', { class: `press${o.on ? ' on' : ''}` }, o.parent || k.g);
    s('rect', { x: r.x, y: r.y, width: Math.max(1, r.w), height: Math.max(1, r.h), rx: o.rx ?? 4 }, grp);
    if (live && o.onPress) {
      grp.dataset.ctl = controls.length;
      controls.push(o.onPress);
      grp.setAttribute('tabindex', 0);
      grp.setAttribute('role', 'button');
      grp.setAttribute('aria-label', o.aria || '');
      if (o.on != null) grp.setAttribute('aria-pressed', String(!!o.on));
    }
    return grp;
  };
  // any SVG element the picture needs (gradients, patterns, markers, animateMotion…), drawing only
  k.el = (tag, attrs, parent) => s(tag, { ...deco, ...(attrs || {}) }, parent || k.g);
  k.uid = (prefix = 'u') => `${prefix}-${++uidSeq}`;
  // movement only where it is watched, and never for a reader who asked for less motion
  k.motion = (mode === 'full' || mode === 'overlay') && !REDUCED;
  // what a picture remembers between its drawings (a step it is on, a choice made with a control)
  k.state = STATE[def.id] || (STATE[def.id] = {});
  k.redraw = () => {
    if (!live || busy) return;
    const was = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.ctl : null;
    render();
    setView(REST());
    panel();
    if (was != null) { const el = svg.querySelector(`.scene [data-ctl="${was}"]`); if (el) el.focus({ preventScroll: true }); }
  };
  // a button inside the picture that is not code: it changes what the picture shows
  k.control = (r, o = {}) => {
    const grp = s('g', { class: `control${o.on ? ' on' : ''}` }, o.parent || k.g);
    s('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: o.rx ?? r.h / 2 }, grp);
    if (textOn) s('text', { x: r.x + r.w / 2, y: r.y + r.h / 2 + 4, 'text-anchor': 'middle', class: 'ctl' }, grp, fit(o.label || '', r.w - 10, FONTS.label));
    if (live && o.onPress) {
      grp.dataset.ctl = controls.length;
      controls.push(o.onPress);
      grp.setAttribute('tabindex', 0);
      grp.setAttribute('role', 'button');
      grp.setAttribute('aria-label', o.aria || o.label || '');
      if (o.on != null) grp.setAttribute('aria-pressed', String(!!o.on));
    }
    return grp;
  };
  // style rules a picture brings along (scoped by its own class names; colours from the tokens)
  k.css = (id, text) => {
    if (document.getElementById(`css-${id}`)) return;
    const st = document.createElement('style');
    st.id = `css-${id}`;
    st.textContent = text;
    document.head.append(st);
  };
  // one of the real glyphs the glyph page recorded (font_sans), as its coverage pixels; returns its advance
  k.glyph = (ch, x, y, scale = 1, cls = 'glyph') => {
    const g = glyphOf(ch);
    if (!g) return 0;
    const [adv, bx, top, w, h, cov] = g;
    const grp = s('g', { class: cls, ...deco }, k.g);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = cov[j * w + i];
      if (a) s('rect', { x: x + (bx + i) * scale, y: y + (top + j) * scale, width: scale, height: scale, opacity: (a / 255).toFixed(2) }, grp);
    }
    return adv * scale;
  };
  k.extras = DATA.extras || {};
  // a number in seven-segment digits (an instrument's counter): h is the digit's height
  k.seg7 = (x, y, str, hh, cls = 'seg-on', off = 'seg-off') => {
    const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '' };
    const w = hh * 0.52, t2 = Math.max(1.2, hh * 0.11), gap = hh * 0.2;
    const grp = s('g', { ...deco }, k.g);
    [...String(str)].forEach((ch, i) => {
      const ox = x + i * (w + gap), on = SEG[ch] ?? '';
      const segs = { a: [ox + t2, y, w - 2 * t2, t2], b: [ox + w - t2, y + t2, t2, hh / 2 - 1.5 * t2], c: [ox + w - t2, y + hh / 2 + t2 / 2, t2, hh / 2 - 1.5 * t2],
        d: [ox + t2, y + hh - t2, w - 2 * t2, t2], e: [ox, y + hh / 2 + t2 / 2, t2, hh / 2 - 1.5 * t2], f: [ox, y + t2, t2, hh / 2 - 1.5 * t2], g: [ox + t2, y + hh / 2 - t2 / 2, w - 2 * t2, t2] };
      for (const [nm, [sx, sy, sw, sh]] of Object.entries(segs)) s('rect', { x: sx, y: sy, width: sw, height: sh, rx: t2 / 2, class: on.includes(nm) ? cls : off }, grp);
    });
    return String(str).length * (w + gap) - gap;
  };
  k.flow = (id) => FLOWS.find((f) => f.id === id) || null;
  k.picture = (name) => D.data[name] || null;
  k.atlasNode = (id) => nodeOfAtlas.get(id) || null;
  return k;
}

let uidSeq = 0, controls = [];
const STATE = {};
const glyphCache = new Map();
function glyphOf(ch) {
  const src = DATA.extras && DATA.extras.glyphs && DATA.extras.glyphs.chars[ch];
  if (!src) return null;
  if (!glyphCache.has(ch)) glyphCache.set(ch, [...src.slice(0, 5), Uint8Array.from(atob(src[5]), (c) => c.charCodeAt(0))]);
  return glyphCache.get(ch);
}

// ---- a part's explanation, shown in the drawer when it is pressed ----
// def.parts = { region key: { does, takes, gives, fns: [ids] } }
const stateOf = (def) => STATE[def.id] || (STATE[def.id] = {});

// ---- films: a place's mechanism, drawn for that place, played over time ----
// def.film = { title, marks: [{ title, short, text, dur }], draw(fk, m, u, t), css }: draw paints the moment t, where
// m is the step and u how far its motion has gone (0..1; the rest of the step holds still). The player around it is
// the same for every film (film.js: the vertical rail, the buttons, the speed, the arrow keys); what is drawn is not.
// A step's link ({ href, label }, or a list of them, one a line) goes under its words: another place's film, or the
// chapter of the course that teaches what the film showed (on its last step).
const films = new Map();
let filmOn = null;
const filmMark = () => { const rec = films.get(filmOn); return rec && rec.film ? rec.film.markAt(rec.film.time) : 0; };
// a film's text class as a canvas font, for measuring: FONTS has the classes films use, at the size they are drawn
const fontOf = (cls, size) => {
  const f = FONTS[String(cls).split(' ')[0]] || FONTS.label;
  return size ? f.replace(/[\d.]+px/, `${size.toFixed(1)}px`) : f;
};
function filmKit(svgEl, w, hh) {
  const fk = { w, h: hh, svg: svgEl, wide: w / hh >= 1.15 };
  const put = (tag, attrs, parent, text) => s(tag, attrs, parent || svgEl, text);
  fk.g = (cls, parent, attrs) => put('g', { class: cls, ...(attrs || {}) }, parent);
  fk.rect = (x, y, ww, h2, cls, rx = 4, parent, attrs) => put('rect', { x, y, width: Math.max(0, ww), height: Math.max(0, h2), rx, class: cls, ...(attrs || {}) }, parent);
  fk.line = (x1, y1, x2, y2, cls, parent, attrs) => put('line', { x1, y1, x2, y2, class: cls, ...(attrs || {}) }, parent);
  fk.path = (d, cls, parent, attrs) => put('path', { d, class: cls, ...(attrs || {}) }, parent);
  fk.circle = (cx, cy, r, cls, parent, attrs) => put('circle', { cx, cy, r: Math.max(0, r), class: cls, ...(attrs || {}) }, parent);
  fk.text = (x, y, str, cls, o = {}) => {
    if (str == null || str === '') return null;
    const font = fontOf(cls, o.size);
    const txt = o.max ? fit(String(str), o.max, font) : String(str);
    return txt ? put('text', { x, y, class: cls, 'text-anchor': o.anchor || null, opacity: o.opacity == null ? null : o.opacity, style: o.size ? `font-size:${o.size.toFixed(1)}px` : null, transform: o.rotate ? `rotate(${o.rotate} ${x} ${y})` : null }, o.parent, txt) : null;
  };
  fk.width = (str, cls, size) => { ctx2d.font = fontOf(cls, size); return ctx2d.measureText(String(str)).width; };
  fk.arrow = (x1, y1, x2, y2, cls, parent) => {
    const L = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L, uy = (y2 - y1) / L;
    put('line', { x1, y1, x2: x2 - ux * 6, y2: y2 - uy * 6, class: cls }, parent);
    put('path', { d: `M${x2},${y2} L${x2 - ux * 10 - uy * 5},${y2 - uy * 10 + ux * 5} L${x2 - ux * 10 + uy * 5},${y2 - uy * 10 - ux * 5} Z`, class: `${cls} head` }, parent);
  };
  fk.image = (href, x, y, ww, h2, parent, attrs) => put('image', { href, x, y, width: Math.max(0, ww), height: Math.max(0, h2), preserveAspectRatio: 'none', ...(attrs || {}) }, parent);
  fk.lerp = (a, b, u) => a + (b - a) * u;
  fk.ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  // a part of a step's motion: the span [a, b] of u, eased, 0 before and 1 after
  fk.span = (u, a, b) => fk.ease(clamp((u - a) / (b - a), 0, 1));
  return fk;
}
function filmFor(id) {
  const def = SCENES.get(id);
  if (!def || !def.film) return null;
  if (films.has(id)) return films.get(id);
  const f = def.film;
  if (f.css && !document.getElementById(`css-film-${id}`)) { const st = document.createElement('style'); st.id = `css-film-${id}`; st.textContent = f.css; document.head.append(st); }
  const el = h('div', { class: 'film', hidden: '' }, $('films'));
  const view = s('svg', { class: 'view', role: 'img', 'aria-label': f.title }, el);
  const cap = h('div', { class: 'cap', 'aria-live': 'polite' }, el);
  const bar = h('div', { class: 'fbar' }, el);
  const narrow = matchMedia('(max-width: 760px)').matches;
  const close = h('button', { type: 'button', class: 'close-film', title: '地図に戻る（Esc）', 'aria-label': '地図に戻る' }, bar, narrow ? '✕' : '✕ 地図へ');
  const first = h('button', { type: 'button', 'aria-label': '最初へ' }, bar, narrow ? '⏮' : '最初へ');
  const prev = h('button', { type: 'button', 'aria-label': '戻る' }, bar, narrow ? '◀' : '戻る');
  const play = h('button', { type: 'button', class: 'primary' }, bar, '再生');
  const next = h('button', { type: 'button', 'aria-label': '進む' }, bar, narrow ? '▶' : '進む');
  const speed = h('select', { 'aria-label': '再生の速さ' }, bar);
  [['1.6', 'ゆっくり'], ['0.9', 'ふつう'], ['0.45', 'はやく']].forEach(([v, l], i) => { const op = h('option', { value: v }, speed, l); if (i === 1) op.selected = true; });
  const scrub = h('div', { class: 'scrub' }, bar);
  const rail = h('div', { class: 'rail', 'aria-hidden': 'true' }, scrub);
  const slider = h('input', { type: 'range', class: 'slider', 'aria-label': '再生の位置' }, scrub);
  const count = h('div', { class: 'count' }, bar);
  let at = 0;
  const marks = f.marks.map((m, i) => { const mk = { ...m, start: at, end: at + (m.dur || 4), label: `${i + 1}. ${m.title}`, short: m.short || m.title, major: true }; at = mk.end; return mk; });
  const rec = { id, def, el, view, cap, count, marks, film: null, shownMark: -1 };
  rec.film = createFilm({ marks, render: (time) => renderFilm(rec, time), rail, slider, controls: { first, prev, next, play }, speed, stage: el, onMark: (m) => filmCaption(rec, m) });
  close.addEventListener('click', () => exitFilm());
  // the wheel scrubs the film, as the scroll does in the other films
  view.addEventListener('wheel', (e) => { e.preventDefault(); rec.film.play(false); rec.film.seek(rec.film.time + e.deltaY / 420, true); }, { passive: false });
  films.set(id, rec);
  return rec;
}
const markOf = (rec, time) => { let m = 0; while (m + 1 < rec.marks.length && rec.marks[m + 1].start <= time) m++; return m; };
function renderFilm(rec, time) {
  const v = rec.view, w = v.clientWidth, hh = v.clientHeight;
  if (!w || !hh || rec.el.hidden) return;
  v.setAttribute('viewBox', `0 0 ${w} ${hh}`);
  v.replaceChildren();
  const m = markOf(rec, time), mk = rec.marks[m];
  const u = clamp((time - mk.start) / ((mk.end - mk.start) * 0.62), 0, 1);
  rec.def.film.draw(filmKit(v, w, hh), m, u, time);
  if (m !== rec.shownMark) filmCaption(rec, m);
}
function filmCaption(rec, m) {
  rec.shownMark = m;
  const mk = rec.marks[m], cap = rec.cap;
  cap.replaceChildren();
  h('div', { class: 'step' }, cap, `${rec.def.film.title}　${m + 1} / ${rec.marks.length}`);
  h('h2', {}, cap, mk.title);
  for (const para of [].concat(typeof mk.text === 'function' ? mk.text() : mk.text || [])) h('p', {}, cap, para);
  const vals = typeof mk.vals === 'function' ? mk.vals() : mk.vals;
  if (vals && vals.length) { const dl = h('dl', { class: 'vals' }, cap); for (const [k, v] of vals) { h('dt', {}, dl, k); h('dd', {}, dl, v); } }
  const fns = typeof mk.fns === 'function' ? mk.fns() : mk.fns;
  if (fns && fns.length) codeLinks(cap, fns, 'この手順のコード');
  // a link elsewhere in the map on a line of its own; the chapters of the course that teach this step (learn-*.html)
  // in one line, as the atlas's films say it
  const links = [].concat(mk.link || []), course = links.filter((ln) => /^learn-/.test(ln.href));
  for (const ln of links) if (!course.includes(ln)) h('p', { class: 'film-link' }, cap).append(h('a', { href: ln.href }, null, `→ ${ln.label}`));
  if (course.length) {
    const p = h('p', { class: 'film-link course' }, cap, '→ コードを読みながら学ぶ：');
    course.forEach((ln, j) => { if (j) p.append('・'); h('a', { href: ln.href }, p, ln.label); });
  }
  rec.count.replaceChildren();
  h('b', {}, rec.count, `${m + 1} / ${rec.marks.length}`);
  rec.count.append(mk.short);
  if (filmOn === rec.id) writeHash();
}
function enterFilm(id, mark = null, opts = {}) {
  const rec = filmFor(id);
  if (!rec) return;
  if (filmOn != null && filmOn !== id) exitFilm({ noHash: true });
  filmOn = id;
  rec.el.hidden = false;
  for (const x of ['play-film', 'up', 'hint']) $(x).hidden = true;
  drawer(false);
  tip.hidden = true;
  requestAnimationFrame(() => {
    if (mark == null) { rec.film.seek(0); rec.film.play(true); }   // pressed: play from the start
    else { rec.film.seek(rec.marks[Math.min(mark, rec.marks.length - 1)].end - 0.05); }
    renderFilm(rec, rec.film.time);
    rec.el.querySelector('.primary').focus({ preventScroll: true });
  });
  crumbs();
  if (!opts.noHash) writeHash();
}
function exitFilm(opts = {}) {
  const rec = films.get(filmOn);
  if (rec) { rec.film.play(false); rec.el.hidden = true; }
  filmOn = null;
  $('up').hidden = parentScene(focus) == null;
  filmButton();
  crumbs();
  if (!opts.noHash) writeHash();
  const btn = $('play-film');
  if (!btn.hidden) btn.focus({ preventScroll: true });
}
new ResizeObserver(() => { const rec = films.get(filmOn); if (rec) renderFilm(rec, rec.film.time); }).observe($('stage'));
// the button that plays the place's film, over the map
function filmButton() {
  const def = SCENES.get(focus), btn = $('play-film');
  btn.hidden = !(def && def.film) || filmOn != null;
  if (!btn.hidden) btn.textContent = `▶ 仕組みを再生：${def.film.title}`;
}
$('play-film').addEventListener('click', () => enterFilm(focus));
// the drawer: the panel, over the stage, open while something is explained in it
function drawer(open) {
  $('side').hidden = !open;
  $('info').setAttribute('aria-expanded', String(open));
}
$('info').addEventListener('click', () => { const open = $('side').hidden; drawer(open); if (open) panel(); });
// the stage is the window under the bar, whatever the bar's height
new ResizeObserver(() => document.documentElement.style.setProperty('--top-h', `${$('top').offsetHeight}px`)).observe($('top'));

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
  controls = [];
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
  $('up').hidden = up == null || filmOn != null;
  if (focus !== '') $('hint').hidden = true;
  filmButton();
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
  if (filmOn != null) exitFilm({ noHash: true });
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
  if (opts.film != null && SCENES.get(focus).film) enterFilm(focus, opts.film, { noHash: true });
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
  drawer(!!next);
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
  const ctl = ev.target.closest && ev.target.closest('.scene [data-ctl]');
  if (ctl) { const run = controls[Number(ctl.dataset.ctl)]; if (run) run(); return; }
  const reg = regionAt(ev);
  if (reg) { if (reg.scene) go(reg.scene); else pickHere({ region: reg.key }); return; }
  if (sel) { pickHere(null); return; }
  if (!ev.target.closest('.scene')) { const up = parentScene(focus); if (up != null) go(up); }   // the margin outside the picture
});
svg.addEventListener('keydown', (ev) => {
  const ctl = ev.target.closest && ev.target.closest('[data-ctl]');
  if (ctl && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); const run = controls[Number(ctl.dataset.ctl)]; if (run) run(); return; }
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
  if (filmOn != null && filmOn === focus) { h('span', { class: 'sep', 'aria-hidden': 'true' }, nav, '›'); h('span', { class: 'here', 'aria-current': 'location' }, nav, `▶ ${SCENES.get(focus).film.title}`); }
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
  if (ev.key === 'Escape' && filmOn != null) { ev.preventDefault(); exitFilm(); return; }
  if (ev.key === 'Escape' && !$('side').hidden && !sel) { ev.preventDefault(); drawer(false); return; }
  if (filmOn != null) return;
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
  if (reg && def.parts && def.parts[reg.key]) partSection(side, def, reg);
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

// The event, in words the picture cannot hold: the step, what happens and why, the values, the code.
function codeName(n) { return n.parent && n.parent.kind === 'file' ? `${n.name}（${n.parent.name}）` : n.name; }
function codeLinks(box, ids, label) {
  const p = h('div', { class: 'tour-code' }, box);
  h('span', { class: 'lab' }, p, label);
  for (const id of ids) {
    const n = byId.get(id);
    if (!n) { console.warn(`全体の地図: 説明のコード ${id} が無い`); continue; }
    const a = h('a', { href: codeLink(n) || '#', target: '_blank', rel: 'noopener', class: 'mono' }, p, codeName(n));
    a.title = `${pathOf(n)}${n.at != null ? ` の ${n.at} 行目から` : ''}`;
  }
}
function partSection(side, def, reg) {
  const pt = def.parts[reg.key];
  const box = h('section', { class: 'part', 'aria-label': '部品の説明' }, side);
  const dl = h('dl', { class: 'part-dl' }, box);
  for (const [label, key] of [['何をする', 'does'], ['受け取る', 'takes'], ['渡す', 'gives']]) if (pt[key]) { h('dt', {}, dl, label); h('dd', {}, dl, pt[key]); }
  if (pt.fns && pt.fns.length) codeLinks(box, pt.fns, '大事な関数');
}

// ---- the address: where we are, what is picked, what is counted ----
function writeHash() {
  const p = new URLSearchParams();
  if (focus) p.set('at', focus);
  if (sel && sel.region) p.set('sel', `r:${sel.region}`);
  if (sel && sel.node) p.set('sel', `n:${sel.node}`);
  if (M) p.set('m', MEASURES[M].key);
  if (filmOn != null && filmOn === focus) p.set('film', filmMark());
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
  const fm = p.get('film');
  return [at, pick, fm != null && SCENES.get(at) && SCENES.get(at).film ? Math.max(0, Number(fm) || 0) : null];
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
  if (ui) add(`MyOS の ${pct(ui.v[0], os.v[0])} は ${ui.name}`, `${ui.name} は ${man(ui.v[0], '行')}。画面、DOM、描画、フォントがここにある。`, ui);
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
  item(['絵：場所ごとに、その中身に合う形で手で描いた（page.js の SCENE）。全体は断面図、MyOS は平面図、カーネルは計器盤、機械は基板、MyStdLib は周期表、決まりは国境の地図、ファームウェアは絵コンテ、コンパイラは 1 行の透視図、アセンブラはデータシート、リンカは線路図、SDK は郵便室、MyProfiler はレシート、エディタの支えは交換台。押せる所が指すフォルダやファイルと、絵の中の数は記録から取る。絵の無い所は、横のパネルにファイルと関数の一覧を出す。']);
  item([`構成と行数：${DATA.date.slice(0, 10)} に、ルートの HEAD と、それが指す各リポジトリのコミットから数えた（${repos}）。テスト（tests/ や *.test.mln、Rust の #[cfg(test)]）と文書は数えない。`]);
  item(['つながり：MyLang とアセンブリの ', code('import … from'), '、C の ', code('#include "…"'), '、Rust の ', code('use crate::'), ' と ', code('mod'), '、Python・JavaScript・Java の import を読んだ。「使っている所」はそれを import しているファイルの数。']);
  item(['関数の切り分け：波かっこ、字下げ、ラベルで読んでいる（コンパイラの構文解析ではない）。行数は必ず合うが、変わった書き方では名前がずれることがある。']);
  item(['絵の中の数（トークンの種類、窓口の数、スレッドの席、システムコールの番号、テストの命令の上限など）と、絵に載せたコードの例は、記録係がそのコミットのコードから読んだもの（record.py の FACTS）。読めなかった数は「?」と出る。']);
  const b = DATA.measures.bytes, i = DATA.measures.instr;
  item([`バイト：カーネルの地図の記録（${b.title}、${Object.entries(b.sources).map(([k, v]) => `${k} ${v}`).join('、')}）。${KB(b.total)} のうち ${KB(b.total - b.lost)} が今のコードの名前に合った。「全体の何%」はこの記録の全体に対する割合。`]);
  item([`命令：描く仕事の内訳の記録（${i.title}、${(i.date || '').slice(0, 10)}、${Object.entries(i.sources).map(([k, v]) => `${k} ${v}`).join('、')}）。${man(i.total, '命令')}のうち、記録が「ほか」にまとめた小さな呼び出し ${man(i.folded || 0, '命令')}（${pct(i.folded || 0, i.total)}）は、どの関数か分からないので地図に入れていない。${i.lost ? `名前が今のコードに見つからなかった分が ${man(i.lost, '命令')}（${pct(i.lost, i.total)}）。` : ''}${i.truncated ? '記録は途中で切れている。' : ''}`]);
  if (DATA.desktop) item([`デスクトップの絵：画面と DOM の記録（${DATA.desktop.title}）。`]);
  // what the pictures take from the other hand-drawn pages' recordings
  const ex = DATA.extras || {}, got = [];
  if (ex.dom) got.push(`画面係の分解図の層と木（画面と DOM の記録、${ex.dom.nodes.length} ノード）`);
  if (ex.cpu) got.push(`計器盤の灯りの数と記録紙（CPU 時間の数え方の記録、${man(ex.cpu.instructions, '命令')}）`);
  if (ex.boot) got.push(`絵コンテの時間（起動の録画の記録、firmware ${fmt.format((ex.boot.fw[0] || [])[2] || 0)} 命令）`);
  if (ex.disk) got.push(`/bin と /apps の大きさと disk.img のブロック（ディスクの中身の記録、使っている ${ex.disk.used} ブロック）`);
  if (ex.glyphs) got.push(`拡大鏡の字の画素（1 文字の描き方の記録、${ex.glyphs.face}）`);
  if (ex.compile) got.push(`1 行の透視図・データシート・線路図の語と番地（コンパイラの断面の記録、${ex.compile.source.split('/').pop()} の main）`);
  if (got.length) item([`ほかのページの記録から：${got.join('、')}。どれもそのページの記録をそのまま使い、作り直していない。`]);
  if (FR) item([`仕組みの映画（カーネル・受付・コンパイラ）：${FR.title}。MyProfiler の記録の仕方で Editor に x を打ち、エミュレータがすべての呼び出しと割り込みとスレッドの切り替えを書き出した（${fmt.format(FR.events)} 件、${man(FR.end, '命令')}、${FR.date.slice(0, 10)}、${Object.entries(FR.sources).map(([k, v]) => `${k} ${v}`).join('、')}）。命令の数はそこから数えた。時計の目盛りはホストの実時間で進み、記録中は普段より多い。コンパイラの映画は、コンパイラの断面の記録をそのまま使う。`]);
  item(['作り方：', code('python3 docs/atlas/pages/whole/record.py'), ' が data/whole.json を、', code('python3 docs/atlas/pages/whole/record_films.py'), ' が data/films.json と題の絵を書き、', code('make atlas'), ' がこのページにする。バイトと命令の記録は ', code('make atlas-pages'), ' で取り直す。']);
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

// MyComputer as a cross-section. In the middle, the tower of what runs in the machine, a floor per layer: apps on
// top, then the SDK, MyOS, the kernel, the firmware at the ground floor and the machine in the basement; the
// contracts are the stairs between the floors and MyStdLib the pipes that reach every floor, each with its head
// on the roof. The factory with a sawtooth roof makes the images (compiler, assembler, linker, build, tests) and
// sends disk.img into the basement under the ground; the observatory looks at the tower, and the machine's
// recordings reach it by a cable under the ground.
SCENE('', {
  name: 'MyComputer',
  covers: [''],
  lead: '真ん中は機械の中で動くものの塔（上からアプリ、SDK、MyOS、カーネル、地上階にファームウェア、地下に機械）。工場はそれを作って disk.img を地下へ送り、観測所は動いた記録を受け取って調べる。部屋を押すと中へ入る。',
  draw(k) {
    k.css('root', `
      .rt-earth { fill: color-mix(in srgb, var(--kraft) 30%, var(--surface-2)); }
      .rt-hatch { stroke: color-mix(in srgb, var(--kraft-2) 55%, transparent); stroke-width: 1; }
      .rt-ground { stroke: var(--text-2); stroke-width: 2.2; }
      .rt-wall { fill: none; stroke: var(--text-2); stroke-width: 2; stroke-linejoin: round; }
      .rt-slab { fill: var(--text-2); }
      .rt-room { fill: color-mix(in srgb, var(--k, var(--l-other)) 13%, var(--surface)); stroke: color-mix(in srgb, var(--k, var(--l-other)) 40%, var(--border-strong)); stroke-width: 1; }
      .rt-room.dim { fill: color-mix(in srgb, var(--k, var(--l-other)) 4%, var(--surface)); }
      .rt-shaft { fill: color-mix(in srgb, var(--k, var(--l-other)) 9%, var(--surface)); stroke: var(--border-strong); }
      .rt-stair { fill: none; stroke: color-mix(in srgb, var(--text-3) 85%, transparent); stroke-width: 1.3; }
      .rt-pipe { fill: none; stroke: color-mix(in srgb, var(--l-lib) 70%, var(--text-3)); stroke-width: 3; stroke-linecap: round; }
      .rt-pipe2 { fill: none; stroke: color-mix(in srgb, var(--l-lib) 45%, var(--text-3)); stroke-width: 2; }
      .rt-roof { fill: color-mix(in srgb, var(--k, var(--l-other)) 22%, var(--surface)); stroke: var(--text-2); stroke-width: 2; stroke-linejoin: round; }
      .rt-glass { fill: color-mix(in srgb, var(--accent) 12%, var(--surface)); stroke: var(--text-2); stroke-width: 1.2; }
      .rt-dome { fill: color-mix(in srgb, var(--g-see) 22%, var(--surface)); stroke: var(--text-2); stroke-width: 2; }
      .rt-slit { fill: var(--text-2); opacity: 0.5; }
      .rt-scope { stroke: var(--text-2); stroke-width: 7; stroke-linecap: round; }
      .rt-scope2 { stroke: var(--text-2); stroke-width: 4; stroke-linecap: round; }
      .rt-cable { fill: none; stroke: color-mix(in srgb, var(--g-see) 70%, var(--text-3)); stroke-width: 3; stroke-linecap: round; }
      .rt-tunnel { fill: none; stroke: color-mix(in srgb, var(--kraft-2) 70%, var(--text-3)); stroke-width: 12; stroke-linecap: round; opacity: 0.55; }
      .rt-belt { fill: none; stroke: var(--text-2); stroke-width: 1.6; stroke-dasharray: 7 5; }
      .rt-crate { fill: var(--kraft); stroke: var(--kraft-2); }
      .rt-cratetext { font: 700 10px var(--font-mono); fill: var(--text); }
      .rt-sign { font: 700 12px var(--font-sans); fill: var(--text-2); letter-spacing: 0.12em; }
      .rt-head { font: 650 13px var(--font-sans); fill: var(--text); }
    `);
    Object.assign(FONTS, { 'rt-head': `650 13px ${FONT_SANS}`, 'rt-sign': `700 12px ${FONT_SANS}`, 'rt-cratetext': `700 10px ${FONT_MONO}` });
    const s = k.wide;
    const yy = (f) => f * H, xx = (f) => f * W;
    // where everything stands: wide, the factory | the tower | the observatory side by side; tall, the factory
    // above the tower and the observatory beside it
    const G = s
      ? { ground: 0.705, tower: [0.305, 0.695], shaft: 0.042, roof: 0.15, floors: [0.16, 0.25, 0.32, 0.5, 0.655], base: [0.725, 0.975],
          factory: [0.012, 0.29, 0.25, 0.705], obs: [0.728, 0.33, 0.26, 0.705] }
      : { ground: 0.805, tower: [0.02, 0.655], shaft: 0.065, roof: 0.41, floors: [0.415, 0.485, 0.54, 0.665, 0.77], base: [0.82, 0.985],
          factory: [0.02, 0.095, 0.96, 0.3], obs: [0.685, 0.505, 0.27, 0.805] };
    const gy = yy(G.ground);
    const dim = (id) => (M && !k.v(id)[M] ? ' dim' : '');
    const layerCls = (key) => colorClass(byId.get(P(key)) || ROOT);
    // the earth, hatched, under the ground line
    const hatch = k.uid('hatch');
    const pat = k.el('pattern', { id: hatch, width: 9, height: 9, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(35)' }, k.el('defs', {}));
    k.el('line', { x1: 0, y1: 0, x2: 0, y2: 9, class: 'rt-hatch' }, pat);
    const earth = { x: 6, y: gy, w: W - 12, h: H - gy - 6 };
    k.rect(earth, 'rt-earth', 10);
    k.el('rect', { x: earth.x, y: earth.y, width: earth.w, height: earth.h, rx: 10, fill: `url(#${hatch})` });
    k.line(6, gy, W - 6, gy, 'rt-ground');

    // a room of the cross-section: its tint, its name, its size in the measure, and its inside drawn small
    const place = (r, key, o = {}) => {
      const id = P(key), layer = o.layer ? `l-${o.layer}` : layerCls(key);
      k.rect(r, `rt-room ${layer}${dim(id)}`, 3);
      const head = o.head || (r.w / r.h > 1.6 ? 'left' : 'top');
      const pad = 8, n = byId.get(id);
      let mini, tw;
      if (head === 'left') {
        const hw = Math.min(o.hw ?? r.w * 0.42, r.w - 40);
        tw = hw - pad;
        mini = { x: r.x + hw, y: r.y + 5, w: r.w - hw - 5, h: r.h - 10 };
      } else {
        const hh = o.hh ?? Math.min(50, r.h * 0.42);
        tw = r.w - 2 * pad;
        mini = { x: r.x + 5, y: r.y + hh, w: r.w - 10, h: r.h - hh - 5 };
      }
      const room = head === 'left' ? r.h : mini.y - r.y;
      let y = r.y + 17;
      k.text(r.x + pad, y, o.title || (n && n.name) || key, { cls: o.big ? 'rt-head' : 'label', max: tw });
      if (o.sub && room > 30) { y += 14; k.text(r.x + pad, y, o.sub, { cls: 'note', max: tw }); }
      if (room > (o.sub ? 52 : 36)) {
        y += 15;
        const v = k.v(id)[M];
        k.text(r.x + pad, y, v ? MEASURES[M].say(v) : MEASURES[M].none, { cls: 'num', max: tw });
        k.meter(r.x + pad, y + 5, Math.min(tw, 110), k.frac(id, ''));
      }
      return k.hit(r, { at: id, title: o.title, sub: o.sub, mini: mini.w > 22 && mini.h > 16 ? mini : null, miniAlign: head === 'left' ? 'right' : 'center', rx: 3 });
    };

    // ---- the tower ----
    const T = { x0: xx(G.tower[0]), x1: xx(G.tower[1]) }, sw = xx(G.shaft);
    const fx0 = T.x0 + sw, fx1 = T.x1 - sw;
    const [fa, fb, fc, fd, fe] = G.floors;
    const floors = [['apps', fa, fb, 'Editor・Files・Tasks・Terminal', 'アプリ'], ['sdk', fb, fc, 'アプリがリンクする SDK', 'SDK'],
      ['os', fc, fd, '画面・ファイル・プロセス・シェル'], ['kernel', fd, fe, 'スレッド・メモリ・割り込み'], ['firmware', fe, G.ground, '電源で最初に動く', s ? null : 'ファームウェア']];
    // the roof heads of the two shafts
    const ph = s ? yy(0.105) : yy(0.075), pw = s ? (fx1 - fx0) * 0.42 : (T.x1 - T.x0) * 0.46;
    k.rect({ x: T.x0 - 4, y: yy(G.roof) - 3, w: T.x1 - T.x0 + 8, h: 6 }, 'rt-slab', 1);
    place({ x: T.x0, y: yy(G.roof) - ph - 3, w: pw, h: ph }, 'contracts', { title: '決まり', sub: '階をまたぐ階段', head: 'top', hh: 22, layer: 'other' });
    place({ x: T.x1 - pw, y: yy(G.roof) - ph - 3, w: pw, h: ph }, 'std', { title: 'MyStdLib', sub: 'どの階にも通る配管', head: 'top', hh: 22, layer: 'lib' });
    for (const [key, a, b2, sub, short] of floors) {
      const r = { x: fx0, y: yy(a) + 2, w: fx1 - fx0, h: yy(b2) - yy(a) - 4 };
      place(r, key, { sub, title: short || undefined, big: key === 'os' || key === 'kernel', head: 'left', hw: s ? 150 : Math.min(104, r.w * 0.55) });
      k.rect({ x: T.x0 - 2, y: yy(b2) - 2, w: T.x1 - T.x0 + 4, h: 4 }, 'rt-slab', 1);
    }
    // the shafts: switchback stairs on the left, pipes on the right
    const shaftL = { x: T.x0 + 2, y: yy(fa) + 2, w: sw - 4, h: yy(fe) - yy(fa) - 4 };
    const shaftR = { x: T.x1 - sw + 2, y: yy(fa) + 2, w: sw - 4, h: yy(fe) - yy(fa) - 4 };
    k.rect(shaftL, 'rt-shaft l-other', 2);
    k.rect(shaftR, 'rt-shaft l-lib', 2);
    [fa, fb, fc, fd].forEach((a, i) => {
      const top = yy(a) + 6, bot = yy(G.floors[i + 1]) - 6, l = shaftL.x + 4, r = shaftL.x + shaftL.w - 4, up = i % 2 === 0;
      const n = Math.max(3, Math.floor((bot - top) / 8));
      let d = `M${up ? l : r},${bot}`;
      for (let j = 0; j < n; j++) { const x = (up ? l : r) + (up ? 1 : -1) * ((j + 1) * (r - l)) / n, y = bot - ((j + 1) * (bot - top)) / n; d += ` V${y} H${x}`; }
      k.path(d, 'rt-stair');
    });
    for (let i = 0; i < 3; i++) k.line(shaftR.x + (i + 1) * (shaftR.w / 4), yy(G.roof) - 4, shaftR.x + (i + 1) * (shaftR.w / 4), shaftR.y + shaftR.h, i === 1 ? 'rt-pipe' : 'rt-pipe2');
    k.hit(shaftL, { at: P('contracts'), title: '決まり', sub: '階をまたぐ型と番号', rx: 2 });
    k.hit(shaftR, { at: P('std'), title: 'MyStdLib', sub: 'どの階も使う道具', rx: 2 });
    k.path(`M${T.x0},${yy(G.roof)} V${gy} M${T.x1},${yy(G.roof)} V${gy}`, 'rt-wall');
    // the basement under the ground
    const base = { x: T.x0 + sw * 0.5, y: yy(G.base[0]), w: T.x1 - T.x0 - sw, h: yy(G.base[1]) - yy(G.base[0]) };
    place(base, 'machine', { sub: 'myemu と cpu.v', big: true, head: 'left', hw: s ? 150 : Math.min(104, base.w * 0.48), layer: 'emu' });

    // ---- the factory: a sawtooth roof; the line runs down the left, across, and down the right to the tunnel ----
    const Fa = { x: xx(G.factory[0]), y: yy(G.factory[1]), w: xx(G.factory[2]), h: yy(G.factory[3]) - yy(G.factory[1]) };
    const teeth = s ? 6 : 8, tw = Fa.w / teeth, th = s ? yy(0.045) : yy(0.03);
    let roof = `M${Fa.x},${Fa.y}`;
    for (let i = 0; i < teeth; i++) roof += ` L${Fa.x + i * tw},${Fa.y - th} L${Fa.x + (i + 1) * tw},${Fa.y}`;
    k.path(`${roof} Z`, 'rt-roof g-make');
    for (let i = 0; i < teeth; i++) k.path(`M${Fa.x + i * tw + 3},${Fa.y - th + 5} L${Fa.x + i * tw + 3},${Fa.y - 3} L${Fa.x + (i + 1) * tw - 6},${Fa.y - 3} Z`, 'rt-glass');
    k.rect(Fa, 'rt-wall', 2);
    k.text(Fa.x + 4, Fa.y - th - 8, '作る道具', { cls: 'rt-sign' });
    const fin = k.inset(Fa, 7);
    let mlc, myas, ld, build, test;
    if (s) {
      const rows = k.col(fin, 3, 26, [1.5, 1, 1]);
      const r2 = k.row(rows[1], 2, 24), r3 = k.row(rows[2], 2, 24);
      mlc = place(rows[0], 'mlc', { sub: '.mln → .masm', big: true, head: 'top', hh: 50 });
      myas = place(r2[0], 'myas', { sub: '.masm → .mobj', head: 'top', hh: 34 });
      ld = place(r2[1], 'ld', { sub: '.mobj → .mbin', head: 'top', hh: 34 });
      test = place(r3[0], 'test', { sub: 'mytest と TestKit', head: 'top', hh: 34 });
      build = place(r3[1], 'build', { sub: 'disk.img に詰める', head: 'top', hh: 34 });
    } else {
      const rows = k.col(fin, 2, 22, [1, 1]);
      const r1 = k.row(rows[0], 3, 22, [1.5, 1, 1]), r2 = k.row(rows[1], 2, 22);
      mlc = place(r1[0], 'mlc', { title: 'mlc', sub: 'コンパイラ', head: 'top', hh: 34 });
      myas = place(r1[1], 'myas', { title: 'myas', head: 'top', hh: 20 });
      ld = place(r1[2], 'ld', { title: 'mllinker', head: 'top', hh: 20 });
      test = place(r2[0], 'test', { sub: 'mytest', head: 'left', hw: 70 });
      build = place(r2[1], 'build', { title: '組み立て', sub: 'disk.img', head: 'left', hw: 70 });
    }
    // what passes between the bays, as crates on the belt
    const crate = (x, y, label) => {
      if (!k.textOn) return;
      const w = k.textWidth(label, 'rt-cratetext') + 10;
      k.rect({ x: x - w / 2, y: y - 8, w, h: 16 }, 'rt-crate', 2);
      k.text(x, y + 3.5, label, { cls: 'rt-cratetext', anchor: 'middle' });
    };
    const R = (g) => g.rect, cxOf = (g) => R(g).x + R(g).w / 2, cyOf = (g) => R(g).y + R(g).h / 2;
    if (s) {
      const x1 = R(myas).x + R(myas).w * 0.5;
      k.path(`M${x1},${R(mlc).y + R(mlc).h} V${R(myas).y}`, 'rt-belt');
      crate(x1, (R(mlc).y + R(mlc).h + R(myas).y) / 2, '.masm');
      k.path(`M${R(myas).x + R(myas).w},${cyOf(myas)} H${R(ld).x}`, 'rt-belt');
      crate((R(myas).x + R(myas).w + R(ld).x) / 2, cyOf(myas), '.mobj');
      k.path(`M${cxOf(ld)},${R(ld).y + R(ld).h} V${R(build).y}`, 'rt-belt');
      crate(cxOf(ld), (R(ld).y + R(ld).h + R(build).y) / 2, '.mbin');
    } else {
      k.path(`M${R(mlc).x + R(mlc).w},${cyOf(mlc)} H${R(myas).x}`, 'rt-belt');
      k.path(`M${R(myas).x + R(myas).w},${cyOf(myas)} H${R(ld).x}`, 'rt-belt');
      k.path(`M${cxOf(ld)},${R(ld).y + R(ld).h} V${R(build).y}`, 'rt-belt');
    }
    // disk.img goes under the ground into the basement
    const tunnel = s
      ? `M${cxOf(build)},${R(build).y + R(build).h} V${gy + 26} C${cxOf(build)},${base.y + base.h * 0.5} ${base.x - 70},${base.y + base.h * 0.5} ${base.x - 4},${base.y + base.h * 0.5}`
      : `M${xx(0.975)},${Fa.y + Fa.h} V${gy + 14} C${xx(0.975)},${base.y + 20} ${base.x + base.w + 30},${base.y + 16} ${base.x + base.w + 4},${base.y + base.h * 0.3}`;
    k.path(tunnel, 'rt-tunnel');
    k.path(tunnel, k.motion ? 'rt-belt march' : 'rt-belt');
    if (s) crate(cxOf(build) - 2, gy + 40, 'disk.img');
    else crate(xx(0.975) - 30, gy + 34, 'disk.img');
    // the source the factory reads: the code of the tower
    if (s) {
      k.pipe([T.x0, yy(fc) + 26], [R(mlc).x + R(mlc).w, R(mlc).y + 30], { kind: 'faint', label: '' });
      k.text((Fa.x + Fa.w + T.x0) / 2 + 1, yy(fc) + 16, 'ソース', { cls: 'plabel', anchor: 'middle' });
    } else {
      k.pipe([xx(0.5), yy(G.roof) - ph - 5], [xx(0.5), Fa.y + Fa.h + 2], { kind: 'faint', straight: true, arrow: true });
      k.text(xx(0.5) + 7, (Fa.y + Fa.h + yy(G.roof) - ph) / 2 + 4, 'ソース .mln', { cls: 'plabel' });
    }

    // ---- the observatory: a dome with a telescope on the tower, and its rooms ----
    const Ob = { x: xx(G.obs[0]), y: yy(G.obs[1]), w: xx(G.obs[2]), h: yy(G.obs[3]) - yy(G.obs[1]) };
    const dr = Math.min(Ob.w * 0.36, s ? yy(0.1) : yy(0.045));
    const dc = [Ob.x + Ob.w * 0.58, Ob.y];
    k.path(`M${dc[0] - dr},${dc[1]} A${dr},${dr} 0 0 1 ${dc[0] + dr},${dc[1]} Z`, 'rt-dome');
    k.path(`M${dc[0] - 4},${dc[1] - dr + 2} L${dc[0] + 4},${dc[1] - dr + 2} L${dc[0] + 6},${dc[1] - 2} L${dc[0] - 6},${dc[1] - 2} Z`, 'rt-slit');
    // the telescope looks across at the tower
    const tA = [dc[0] - dr * 0.1, dc[1] - dr * 0.45], tB = [dc[0] - dr * 1.25, dc[1] - dr * 0.62];
    k.line(tA[0], tA[1], tB[0], tB[1], 'rt-scope');
    k.line(tB[0], tB[1], tB[0] - dr * 0.18, tB[1] - dr * 0.03, 'rt-scope2');
    k.rect(Ob, 'rt-wall', 2);
    k.text(s ? Ob.x + 4 : Ob.x + 2, Ob.y - (s ? dr + 10 : dr + 8), '調べる道具', { cls: 'rt-sign' });
    const oin = k.inset(Ob, 7);
    const orr = k.col(oin, 3, 8);
    const hw = (r) => Math.min(96, r.w * 0.5);
    const prof = place(orr[0], 'profiler', { sub: '命令を数える', head: s ? 'top' : 'top', hh: s ? 34 : 18, title: s ? undefined : 'Profiler', hw: hw(orr[0]) });
    place(orr[1], 'atlas', { sub: '文書マップとこの地図', head: 'top', hh: s ? 34 : 18, title: s ? undefined : 'Atlas' });
    place(orr[2], 'lsp', { sub: '言語サーバと構文エンジン', head: 'top', hh: s ? 34 : 18, title: s ? undefined : 'エディタ' });
    // the recordings come up from the machine by a cable under the ground
    const cab = s
      ? `M${base.x + base.w + 4},${base.y + base.h * 0.35} C${base.x + base.w + 60},${base.y + base.h * 0.35} ${Ob.x + Ob.w * 0.3},${gy + 50} ${Ob.x + Ob.w * 0.3},${Ob.y + Ob.h}`
      : `M${base.x + base.w + 4},${base.y + base.h * 0.7} C${Ob.x + Ob.w * 0.5},${base.y + base.h * 0.7} ${Ob.x + Ob.w * 0.5},${gy + 30} ${Ob.x + Ob.w * 0.5},${Ob.y + Ob.h}`;
    k.path(cab, 'rt-cable');
    if (s) k.text(Ob.x + Ob.w * 0.3 + 8, gy + 22, '記録（命令の足跡）', { cls: 'plabel' });
    else k.text(Ob.x + Ob.w * 0.5 + 6, gy + 18, '記録', { cls: 'plabel' });
    void prof;
  },
});

// MyOS as an architect's floor plan. Each room's floor area is its share of MyOS's lines, so the screen desk's hall
// takes most of the floor; walls, doors, a corridor, the stairs down to the kernel, and the routes a request and a
// key take are drawn the way plans draw them; a title block names the drawing and its scale. The network office has
// a plan of its own inside: a desk per file, a lift the frames come up by from the kernel's ring, and their way from
// desk to desk.
SCENE(P('os'), {
  lead: `MyOS の平面図。部屋の広さは行数に比例し、画面係の広間が床の ${byId.get(P('os', 'ui')) && byId.get(P('os')) ? Math.round((10 * byId.get(P('os', 'ui')).v[0]) / byId.get(P('os')).v[0]) : '?'} 割を占める。アプリの要求は玄関から受付に入り、廊下を通って係へ。キーは階段でカーネルから上がってくる。ネット係には、フレームがカーネルの輪からリフトで本体（スレッド）に上がり、Ethernet から ARP か IPv4、IPv4 から ICMP か UDP の机へ回る。プロトコルの机はヘッダを読み書きするだけで、決めるのは本体。`,
  draw(k) {
    const os = (x) => P('os', x);
    k.css('myos', `
      .pl-sheet { fill: var(--surface); stroke: var(--border-strong); }
      .pl-grid { stroke: color-mix(in srgb, var(--text-3) 34%, transparent); stroke-width: 0.6; }
      .pl-floor { fill: color-mix(in srgb, var(--k, var(--l-os)) 7%, var(--surface)); }
      .pl-wall { fill: none; stroke: var(--text); stroke-width: 3; stroke-linejoin: miter; }
      .pl-outer { fill: none; stroke: var(--text); stroke-width: 7; stroke-linejoin: miter; }
      .pl-gap { fill: var(--surface); }
      .pl-door { fill: none; stroke: var(--text-2); stroke-width: 1; }
      .pl-leaf { stroke: var(--text); stroke-width: 1.6; }
      .pl-name { font: 700 13px var(--font-sans); fill: var(--text); }
      .pl-dir { font: 500 12px var(--font-mono); fill: var(--text-2); }
      .pl-area { font: 400 12px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .pl-route { fill: none; stroke: var(--l-os); stroke-width: 2; stroke-dasharray: 1 5; stroke-linecap: round; }
      .pl-key { fill: none; stroke: var(--l-kernel); stroke-width: 2; stroke-dasharray: 1 5; stroke-linecap: round; }
      .pl-head-os { fill: var(--l-os); } .pl-head-k { fill: var(--l-kernel); }
      .pl-stair { fill: none; stroke: var(--text-2); stroke-width: 1; }
      .pl-tb { fill: var(--surface); stroke: var(--text); stroke-width: 1.4; }
      .pl-tbline { stroke: var(--text); stroke-width: 0.8; }
      .pl-tbtitle { font: 700 14px var(--font-sans); fill: var(--text); }
      .pl-tbtext { font: 400 12px var(--font-sans); fill: var(--text-2); }
      .pl-tbmono { font: 500 12px var(--font-mono); fill: var(--text-2); }
      .pl-label { font: 500 12px var(--font-sans); fill: var(--text-2); paint-order: stroke; stroke: var(--surface); stroke-width: 4px; stroke-linejoin: round; }
      .pl-part { fill: none; stroke: var(--text-2); stroke-width: 1.2; }
      .pl-shaft { fill: none; stroke: var(--text); stroke-width: 1.2; }
      .pl-frame { fill: none; stroke: var(--lan); stroke-width: 2; stroke-dasharray: 1 5; stroke-linecap: round; }
      .pl-head-lan { fill: var(--lan); }
      .pl-cub { font: 650 12px var(--font-sans); fill: var(--text); }
      .pl-cubsub { font: 400 12px var(--font-sans); fill: var(--text-2); }
    `);
    Object.assign(FONTS, { 'pl-name': `700 13px ${FONT_SANS}`, 'pl-dir': `500 12px ${FONT_MONO}`, 'pl-area': `400 12px ${FONT_SANS}`, 'pl-tbtext': `400 12px ${FONT_SANS}`, 'pl-tbmono': `500 12px ${FONT_MONO}`, 'pl-label': `500 12px ${FONT_SANS}`,
      'pl-cub': `650 12px ${FONT_SANS}`, 'pl-cubsub': `400 12px ${FONT_SANS}` });
    k.caption('MyOS の平面図：部屋の広さは行数に比例。要求は玄関から受付、廊下を通って係へ');
    const s = k.wide;
    const lines = (ids) => k.v(ids)[0];
    const R = { desk: [os('syscall'), os('ipc')], fs: os('fs'), net: os('net'), shell: os('shell'), proc: os('proc'), boot: os('boot'), meta: os('meta'), ui: os('ui') };
    const L = Object.fromEntries(Object.entries(R).map(([key, ids]) => [key, lines(ids) || 1]));
    // wide, the network office stands beside the hall; tall, among the offices
    const small = L.desk + L.fs + L.shell + L.proc + L.boot + L.meta + (s ? 0 : L.net), big = L.ui + (s ? L.net : 0);
    // the sheet, the plan on it, and the title block
    const sheet = s ? k.at(0.015, 0.085, 0.97, 0.895) : k.at(0.03, 0.085, 0.94, 0.9);
    k.rect(sheet, 'pl-sheet', 4);
    const tbW = s ? Math.min(190, sheet.w * 0.19) : 0, tbH = s ? 0 : 118;
    const plan = s ? { x: sheet.x + 22, y: sheet.y + 22, w: sheet.w - tbW - 44, h: sheet.h - 44 } : { x: sheet.x + 14, y: sheet.y + 16, w: sheet.w - 28, h: sheet.h - tbH - 30 };
    const corridor = s ? 36 : 26, vest = s ? 72 : 0;
    const floorH = plan.h - corridor, topH = (floorH * small) / (small + big), hallH = floorH - topH;
    // rooms: wide, one row of offices along the top and the network office beside the hall; tall, two rows of
    // offices; widths by lines
    const rooms = {};
    const rowOf = (keys, x, y, w, h) => {
      const sum = keys.reduce((a, key) => a + (key === 'bm' ? L.boot + L.meta : L[key]), 0);
      let at = x;
      for (const key of keys) {
        const ww = (w * (key === 'bm' ? L.boot + L.meta : L[key])) / sum;
        if (key === 'bm') { const hb = (h * L.boot) / (L.boot + L.meta); rooms.boot = { x: at, y, w: ww, h: hb }; rooms.meta = { x: at, y: y + hb, w: ww, h: h - hb }; }
        else rooms[key] = { x: at, y, w: ww, h };
        at += ww;
      }
    };
    let entrance;
    if (s) {
      entrance = { x: plan.x, y: plan.y, w: vest, h: topH };
      rowOf(['desk', 'fs', 'shell', 'proc', 'bm'], plan.x + vest, plan.y, plan.w - vest, topH);
    } else {
      // tall: three rows, the network office between the shell's and the counter's, with a door down to the counter
      const h1 = (topH * (L.shell + L.proc + L.boot + L.meta)) / small, h2 = (topH * L.net) / small;
      entrance = { x: plan.x, y: plan.y, w: 0, h: 0 };
      rowOf(['shell', 'proc', 'bm'], plan.x, plan.y, plan.w, h1);
      rowOf(['net'], plan.x, plan.y + h1, plan.w, h2);
      rowOf(['desk', 'fs'], plan.x, plan.y + h1 + h2, plan.w, topH - h1 - h2);
    }
    const hallW = s ? (plan.w * L.ui) / big : plan.w;
    const hall = { x: plan.x, y: plan.y + topH + corridor, w: hallW, h: hallH };
    rooms.ui = hall;
    if (s) rooms.net = { x: plan.x + hallW, y: hall.y, w: plan.w - hallW, h: hallH };
    const corr = { x: plan.x, y: plan.y + topH, w: plan.w, h: corridor };
    // the network office's own plan: a desk per file, each about as large as its lines. The protocol files only take
    // frames apart and build them; the core (net.unsafe.mln, the thread) holds the state and decides. Wide, the office
    // is tall: the tools and the counter where NET_* come in from the corridor at the top; under them ARP, beside a
    // column of IPv4 with ICMP and UDP over it; then Ethernet; and the core at the bottom, where the frames come up
    // from the kernel's ring by a lift. Tall, the office is a low band beside its name: the protocols in a row in the
    // order a frame meets them from the lift (ARP, Ethernet, IPv4, then ICMP over UDP), each at least as wide as its
    // name, and under them the counter, the core and the tools.
    const nid = (f) => idOf(P('os'), 'net', f);
    const netPlan = (() => {
      const nr = rooms.net;
      const D = {
        win: ['窓口', ['syscall.unsafe.mln'], 'NET_* の要求を受け、プロセスのメモリと写し合う'], tools: ['道具', ['checksum.mln', 'endian.unsafe.mln'], '検査和とバイトの順'],
        eth: ['Ethernet', ['ethernet.mln'], 'ヘッダを読み書き'], arp: ['ARP', ['arp.mln'], '問いと答えを読み書き・IP→MAC の表'],
        ip: ['IPv4', ['ipv4.mln'], 'ヘッダを確かめて読み、書く（版・長さ・検査和・断片）'], icmp: ['ICMP', ['icmp.mln'], 'echo を読み書き'], udp: ['UDP', ['udp.mln'], 'データグラムと検査和を読み書き'],
        th: ['本体', ['net.unsafe.mln'], `スレッドと決め事：自分宛てか見る・ARP と echo に答える・ポートの列へ配る・時を見る。ARP 表 ${nf(F('net.arp_entries'))}・ping ${nf(F('net.pings'))}・ポート ${nf(F('net.ports'))}（列 ${nf(F('net.queue_depth'))}）を持ち、輪から ${nf(F('net.frames_per_pass'))} 枚ずつ取り、ARP は ${nf(F('net.arp_retry'))} 刻みごとに ${nf(F('net.arp_tries'))} 回まで問い、ping は ${nf(F('net.ping_timeout'))} 刻みで打ち切る`],
      };
      const lines = (key) => Math.max(1, k.v(D[key][1].map(nid))[0]);
      const desks = {};
      const put = (key, x, y, w, h) => { desks[key] = { key, name: D[key][0], fs: D[key][1], sub: D[key][2], r: { x, y, w, h } }; };
      if (s) {
        const I = { x: nr.x + 4, y: nr.y + 66, w: nr.w - 8, h: nr.h - 70 };
        const total = Object.keys(D).reduce((a, key) => a + lines(key), 0), hOf = (n) => (I.h * n) / total;
        let y = I.y;
        const top = lines('tools') + lines('win'), hTop = hOf(top), wTools = (I.w * lines('tools')) / top;
        put('tools', I.x, y, wTools, hTop);
        put('win', I.x + wTools, y, I.w - wTools, hTop);
        y += hTop;
        const up = lines('icmp') + lines('udp'), mid = lines('arp') + lines('ip') + up, hMid = hOf(mid), wArp = (I.w * lines('arp')) / mid;
        const hUp = (hMid * up) / (up + lines('ip')), wIcmp = ((I.w - wArp) * lines('icmp')) / up;
        put('arp', I.x, y, wArp, hMid);
        put('icmp', I.x + wArp, y, wIcmp, hUp);
        put('udp', I.x + wArp + wIcmp, y, I.w - wArp - wIcmp, hUp);
        put('ip', I.x + wArp, y + hUp, I.w - wArp, hMid - hUp);
        y += hMid;
        put('eth', I.x, y, I.w, hOf(lines('eth')));
        y += hOf(lines('eth'));
        put('th', I.x, y, I.w, I.y + I.h - y);
      } else {
        const I = { x: nr.x + 70, y: nr.y + 4, w: nr.w - 74, h: nr.h - 8 }, rowH = clamp(I.h - 22, I.h * 0.5, 34);
        // the protocols: every desk its name's width, and what is left shared out by lines
        const row = ['arp', 'eth', 'ip', 'iu'], lineOf = (key) => (key === 'iu' ? lines('icmp') + lines('udp') : lines(key));
        const need = (key) => (key === 'iu' ? Math.max(k.textWidth('ICMP', 'pl-cub'), k.textWidth('UDP', 'pl-cub')) + 18 : k.textWidth(D[key][0], 'pl-cub') + 8);
        const sum = row.reduce((a, key) => a + lineOf(key), 0), spare = Math.max(0, I.w - row.reduce((a, key) => a + need(key), 0));
        let x = I.x;
        for (const key of row) {
          const w = need(key) + (spare * lineOf(key)) / sum;
          if (key === 'iu') {
            const hI = (rowH * lines('icmp')) / lineOf('iu');
            put('icmp', x, I.y, w, hI);
            put('udp', x, I.y + hI, w, rowH - hI);
          } else put(key, x, I.y, w, rowH);
          x += w;
        }
        // under them: the counter, the core and the tools, the core taking what the other two leave
        const wWin = Math.max(k.textWidth('窓口', 'pl-cub') + 10, (I.w * lines('win')) / (lines('win') + lines('th') + lines('tools')));
        const wTools = Math.max(k.textWidth('道具', 'pl-cub') + 10, (I.w * lines('tools')) / (lines('win') + lines('th') + lines('tools')));
        put('win', I.x, I.y + rowH, wWin, I.h - rowH);
        put('th', I.x + wWin, I.y + rowH, I.w - wWin - wTools, I.h - rowH);
        put('tools', I.x + I.w - wTools, I.y + rowH, wTools, I.h - rowH);
      }
      return { nr, desks };
    })();
    // the grid: one square is 200 lines of floor
    const per = 200, cell = Math.sqrt((plan.w - vest) * floorH / ((small + big) / per));
    const gid = k.uid('grid');
    const pat = k.el('pattern', { id: gid, width: cell, height: cell, patternUnits: 'userSpaceOnUse', x: plan.x, y: plan.y }, k.el('defs', {}));
    k.el('path', { d: `M${cell},0 H0 V${cell}`, class: 'pl-grid', fill: 'none' }, pat);
    // floors, then walls, then doors, then labels
    const layerOf2 = { desk: 'l-os', fs: 'l-os', net: 'l-os', shell: 'l-os', proc: 'l-os', boot: 'l-os', meta: 'l-os', ui: 'l-os' };
    for (const [key, r] of Object.entries(rooms)) { k.rect(r, `pl-floor ${layerOf2[key]}`, 0); k.el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: `url(#${gid})` }); }
    k.rect(corr, 'pl-floor l-other', 0);
    if (s) k.rect(entrance, 'pl-floor l-app', 0);
    for (const r of Object.values(rooms)) k.rect(r, 'pl-wall', 0);
    if (s) k.rect(entrance, 'pl-wall', 0);
    k.rect(plan, 'pl-outer', 0);
    // a door: an opening in a wall, the leaf and its swing
    const door = (x, y, along, w, swing) => {
      if (along === 'h') {
        k.rect({ x, y: y - 4, w, h: 8 }, 'pl-gap', 0);
        const sy = swing > 0 ? 1 : -1;
        k.line(x, y, x, y + sy * w, 'pl-leaf');
        k.path(`M${x},${y + sy * w} A${w},${w} 0 0 ${sy > 0 ? 0 : 1} ${x + w},${y}`, 'pl-door');
      } else {
        k.rect({ x: x - 4, y, w: 8, h: w }, 'pl-gap', 0);
        const sx = swing > 0 ? 1 : -1;
        k.line(x, y, x + sx * w, y, 'pl-leaf');
        k.path(`M${x + sx * w},${y} A${w},${w} 0 0 ${sx > 0 ? 1 : 0} ${x},${y + w}`, 'pl-door');
      }
    };
    const dw = s ? 22 : 15;
    // the labels: name, folder and floor area, at each room's centre (or at its top, or its top left); where each
    // line goes is known before the doors are hung, so that a door keeps clear of them
    const labelLines = (r, name, dir, ids, o = {}) => {
      const cx = r.x + r.w / 2, cy = o.top ? r.y + 22 : r.y + r.h / 2 - (r.h > 50 ? 8 : 0), x = o.left ? o.x ?? r.x + 10 : cx, anchor = o.left ? null : 'middle';
      const fits = r.w > 46, out = [[cy, name, r.w < 66 ? 'pl-area' : 'pl-name', r.w - 6]];
      if (r.h > 46 && fits) out.push([cy + 15, dir, 'pl-dir', r.w - 8]);
      if (r.h >= 56 && fits) { const v = k.v(ids)[M]; out.push([cy + 30, v ? MEASURES[M].say(v) : MEASURES[M].none, 'pl-area', r.w - 8]); }
      return out.map(([y, t, cls, max]) => {
        const w = Math.min(k.textWidth(t, cls), max);
        return { x, y, t, cls, max, anchor, x0: anchor ? x - w / 2 : x, x1: anchor ? x + w / 2 : x + w, y0: y - 11, y1: y + 4 };
      });
    };
    const drawLabel = (ls) => ls.forEach((l) => k.text(l.x, l.y, l.t, { cls: l.cls, anchor: l.anchor, max: l.max }));
    // the counter, when low (tall), has its words at its top left, right of the door the apps come in by
    const dr0 = rooms.desk, deskLow = dr0.h - 68 < 40;
    const labels = {
      desk: labelLines(dr0, '受付', 'syscall/ ipc/', R.desk, { top: true, left: deskLow, x: deskLow && !s ? dr0.x + dw + 7 : null }),
      ...Object.fromEntries([['fs', 'ファイル係', 'fs/'], ['shell', 'シェル', 'shell/'], ['proc', 'プロセス係', 'proc/'], ['boot', '起動', 'boot/'], ['meta', '自動操作', 'meta/']]
        .map(([key, name, dir]) => [key, labelLines(rooms[key], name, dir, R[key])])),
    };
    // a door on the corridor: in the middle of the room's wall, else further along it, clear of the room's words;
    // else in the middle, and the words it would cut (the floor area first) left out
    const doorAt = {};
    for (const key of ['desk', 'fs', 'shell', 'proc']) {
      const r = rooms[key], ls = labels[key];
      if (r.y + r.h < corr.y - 1) continue;
      const hits = (x) => ls.some((l) => l.x1 > x - 3 && l.x0 < x + dw + 3 && l.y1 > r.y + r.h - dw - 3);
      let x = [0.5, 0.78, 0.22].map((f) => r.x + r.w * f - dw / 2).find((x2) => x2 >= r.x + 6 && x2 + dw <= r.x + r.w - 6 && !hits(x2));
      if (x == null) { x = r.x + r.w * 0.5 - dw / 2; while (ls.length > 1 && hits(x)) ls.pop(); }
      doorAt[key] = x + dw / 2;
      door(x, r.y + r.h, 'h', dw, -1);
    }
    // the network office's door opens on its counter
    const netDoor = netPlan.desks.win.r.x + netPlan.desks.win.r.w / 2;
    if (s) door(netDoor - dw / 2, rooms.net.y, 'h', dw, 1);
    else door(netDoor - dw * 0.4, rooms.net.y + rooms.net.h, 'h', dw * 0.8, 1);
    door(hall.x + hall.w * (s ? 0.18 : 0.3), hall.y, 'h', dw * 1.4, 1);
    if (s) { door(entrance.x, entrance.y + entrance.h * 0.35, 'v', dw * 1.2, 1); door(entrance.x + entrance.w, entrance.y + entrance.h * 0.55, 'v', dw, 1); }
    else door(rooms.desk.x, rooms.desk.y + rooms.desk.h * 0.3, 'v', dw, 1);
    // the stairs down to the kernel, in the hall's corner
    const st = s ? { x: hall.x + hall.w - 112, y: hall.y + hall.h - 88, w: 100, h: 76 } : { x: hall.x + hall.w - 74, y: hall.y + hall.h - 62, w: 64, h: 52 };
    k.rect(st, 'pl-wall', 0);
    const treads = 9;
    for (let i = 1; i < treads; i++) k.line(st.x + (i * st.w) / treads, st.y, st.x + (i * st.w) / treads, st.y + st.h, 'pl-stair');
    k.line(st.x + 4, st.y + st.h / 2, st.x + st.w - 8, st.y + st.h / 2, 'pl-leaf');
    k.path(`M${st.x + st.w - 8},${st.y + st.h / 2 - 4} l7,4 l-7,4 Z`, 'pl-head-k');
    k.text(st.x + st.w / 2, st.y + st.h + (s ? -st.h - 6 : 13), s ? 'カーネルへの階段' : '', { cls: 'pl-label', anchor: 'middle' });
    // the screen desk's hall holds its own picture, small, like a model on a table
    const hallMini = { x: hall.x + hall.w * (s ? 0.3 : 0.08), y: hall.y + (s ? 24 : 52), w: hall.w * (s ? 0.52 : 0.84), h: hall.h - (s ? 48 : 120) };
    const hallReg = k.hit(hall, { at: R.ui, title: '画面係', sub: 'DOM を書き換え、奥から 1 枚に描いて、画面に出す', mini: hallMini, rx: 0 });
    drawLabel(labelLines(hall, '画面係の広間', 'ui/', R.ui, { top: true, left: true }));
    // its own picture, small: under its name where the room is high enough, else beside its words when they leave room
    // for it, else none (pressing the room still goes in)
    const besideAt = Math.max(dr0.x + dr0.w * 0.7, ...labels.desk.map((l) => l.x1 + 8), (doorAt.desk ?? -Infinity) + dw / 2 + 6);
    const deskMini = !deskLow ? { x: dr0.x + 8, y: dr0.y + 62, w: dr0.w - 16, h: dr0.h - 68 }
      : dr0.x + dr0.w - 6 - besideAt >= 26 ? { x: besideAt, y: dr0.y + 6, w: dr0.x + dr0.w - 6 - besideAt, h: dr0.h - 12 } : null;
    k.hit(dr0, { at: R.desk, title: '受付', sub: 'OS_CALL を受け、要求を列に並べて係を起こす', scene: 'MyOS/受付', mini: deskMini, rx: 0 });
    drawLabel(labels.desk);
    const plain = [['fs', 'ファイル係', 'ディスクのファイルとフォルダ'], ['shell', 'シェル', 'アプリの起動とインストール'], ['proc', 'プロセス係', 'コンソールと Task Manager の数'], ['boot', '起動', 'OS の main'], ['meta', '自動操作', 'テストからの操作']];
    for (const [key, name, sub] of plain) { k.hit(rooms[key], { at: R[key], title: name, sub, rx: 0 }); drawLabel(labels[key]); }
    if (s) { k.text(entrance.x + entrance.w / 2, entrance.y + 22, '玄関', { cls: 'pl-name', anchor: 'middle' }); k.text(entrance.x + entrance.w / 2, entrance.y + 37, 'アプリから', { cls: 'pl-dir', anchor: 'middle', max: entrance.w - 6 }); }
    k.text(s ? corr.x + 10 : corr.x + corr.w - 10, corr.y + corr.h / 2 + 4, '廊下', { cls: 'pl-label', anchor: s ? null : 'end' });
    // the routes: a request from the door to the counter, down the corridor to the desks; a key up the stairs
    const arrowAt = (x, y, dx, dy, cls) => { const L2 = Math.hypot(dx, dy) || 1, ux = dx / L2, uy = dy / L2; k.path(`M${x},${y} L${x - ux * 8 - uy * 4},${y - uy * 8 + ux * 4} L${x - ux * 8 + uy * 4},${y - uy * 8 - ux * 4} Z`, cls); };
    const cy = corr.y + corr.h / 2;
    const deskDoor = doorAt.desk ?? rooms.desk.x + rooms.desk.w / 2;
    if (s) {
      const ey = entrance.y + entrance.h * 0.35 + dw * 0.6;
      k.path(`M${entrance.x - 18},${ey} H${entrance.x + entrance.w - 14} V${entrance.y + entrance.h * 0.55 + dw / 2} H${rooms.desk.x + 24}`, 'pl-route');
      arrowAt(rooms.desk.x + 26, entrance.y + entrance.h * 0.55 + dw / 2, 1, 0, 'pl-head-os');
      k.text(entrance.x + 6, entrance.y + entrance.h - 10, 'OS_CALL', { cls: 'pl-label' });
    } else {
      // (it stops at the wall when the counter's name stands at the left)
      const inTo = rooms.desk.x + (rooms.desk.h - 64 < 40 ? 4 : 24);
      k.path(`M${rooms.desk.x - 14},${rooms.desk.y + rooms.desk.h * 0.3 + dw / 2} H${inTo - 2}`, 'pl-route');
      arrowAt(inTo, rooms.desk.y + rooms.desk.h * 0.3 + dw / 2, 1, 0, 'pl-head-os');
      // NET_* go up from the counter through the door into the network office
      k.path(`M${netDoor},${rooms.desk.y + 18} V${rooms.net.y + rooms.net.h + 2}`, 'pl-route');
      arrowAt(netDoor, rooms.net.y + rooms.net.h - 1, 0, -1, 'pl-head-os');
    }
    const uiDoor = hall.x + hall.w * (s ? 0.18 : 0.3) + dw * 0.7;
    k.path(`M${deskDoor},${rooms.desk.y + rooms.desk.h - 6} V${cy} H${uiDoor} V${hall.y + 26}`, 'pl-route');
    arrowAt(uiDoor, hall.y + 28, 0, 1, 'pl-head-os');
    k.text(uiDoor + 8, hall.y + 22, 'UI の要求', { cls: 'pl-label' });
    const lastDoor = rooms.proc.x + rooms.proc.w / 2;
    if (s) {
      k.path(`M${deskDoor},${cy} H${lastDoor} V${rooms.proc.y + rooms.proc.h - 10}`, 'pl-route');
      arrowAt(lastDoor, rooms.proc.y + rooms.proc.h - 12, 0, -1, 'pl-head-os');
      k.text((deskDoor + lastDoor) / 2 + 40, cy - 4, 'FS_*・PROC_*・NET_* は各係へ', { cls: 'pl-label', anchor: 'middle' });
      // NET_* go on, and turn down into the network office to its counter
      k.path(`M${lastDoor},${cy} H${netDoor} V${netPlan.desks.win.r.y - 4}`, 'pl-route');
      arrowAt(netDoor, netPlan.desks.win.r.y - 2, 0, 1, 'pl-head-os');
    }
    const hm = hallReg.mini || hallMini;
    const keyFrom = [st.x + st.w / 2, st.y], keyTo = [hm.x + hm.w * 0.86, hm.y + hm.h + 4];
    k.path(`M${keyFrom[0]},${keyFrom[1]} C${keyFrom[0]},${keyFrom[1] - 40} ${keyTo[0] + 30},${keyTo[1] + 30} ${keyTo[0]},${keyTo[1]}`, 'pl-key');
    arrowAt(keyTo[0], keyTo[1], -0.6, -1, 'pl-head-k');
    k.text((keyFrom[0] + keyTo[0]) / 2 - 14, (keyFrom[1] + keyTo[1]) / 2 + 16, 'キーが上がってくる', { cls: 'pl-label', anchor: 'end' });
    // the network office: the room, its desks, the lift up from the kernel's ring, and a frame's way through it
    {
      const { nr, desks } = netPlan, d = desks;
      k.hit(nr, { at: R.net, title: 'ネット係', sub: `フレームを受けて答える。${(F('net.subnet') || []).join('.')}.N/${nf(F('net.prefix'))}・ARP・IPv4・ICMP・UDP`, rx: 0, key: 'net' });
      // a file in net/ with no desk would be nowhere on the plan: say so
      if (k.live) {
        const placed = new Set(Object.values(d).flatMap((x) => x.fs.map(nid)));
        for (const n of filesUnder(byId.get(R.net) || { c: [] })) if (!placed.has(n.id)) console.warn(`全体の地図: ネット係の平面図に ${n.id} の机が無い`);
      }
      // its name, folder and size, clear of the way NET_* come in (wide) and of the desks (tall); a size that does not
      // fit there is a dash, as in the drawer
      const lx = nr.x + 10, lw = (s ? netDoor - dw / 2 - 6 : nr.x + 66) - lx;
      k.text(lx, nr.y + 22, 'ネット係', { cls: 'pl-name', max: lw });
      k.text(lx, nr.y + 37, 'net/', { cls: 'pl-dir', max: lw });
      // (every file of MyOS's src/ is linked into the kernel's image: with no bytes in a recording older than the
      // code, the office came after it)
      const later = M === 1 && (DATA.measures.bytes.stale || []).some(([repo]) => repo === 'system/MyOS');
      const nv = k.v(R.net)[M], say = nv ? MEASURES[M].say(nv) : later ? '記録の後に足した' : MEASURES[M].none, said = wrap(say, lw, FONTS['pl-area'], s ? 2 : 1);
      if (said.join('') === say) said.forEach((t, i) => k.text(lx, nr.y + 52 + i * 15, t, { cls: 'pl-area' }));
      else k.text(lx, nr.y + 52, '—', { cls: 'pl-area' });
      // the core's room: the lift the frames come up by from the kernel's ring, in its corner (wide) or under
      // Ethernet (tall); the way up from it runs past whatever the room says
      const th = d.th.r, sh = Math.max(10, Math.min(s ? 22 : 14, th.h * 0.6, th.w * 0.2));
      const liftX = s ? th.x + th.w - 6 - sh / 2 : clamp(d.eth.r.x + 14, th.x + 6 + k.textWidth('本体', 'pl-cub') + 8 + sh / 2, th.x + th.w - sh / 2 - 4);
      // the desks. A name goes across its desk when it fits, else down it, as narrow rooms are labelled on plans,
      // else it is only in the drawer; what each name covers is kept, so that the frames' way keeps clear of it.
      // The core is 本体（スレッド） where that leaves room for the lift's way, else 本体; tall, it stands at the left
      const covers = {};
      for (const x of Object.values(d)) {
        const r = x.r;
        k.rect(r, 'pl-part', 0);
        k.hit(r, { at: x.fs.map(nid), title: `${x.name}（${x.fs.join('・')}）`, sub: x.sub, rx: 0, layer: 'os' });
        const long = x.key === 'th' && s && k.textWidth('本体（スレッド）', 'pl-cub') <= 2 * (liftX - 12 - (r.x + r.w / 2));
        const name = long ? '本体（スレッド）' : x.name, tw = k.textWidth(name, 'pl-cub'), by = r.y + (r.h < 26 ? 13 : 15);
        if (x.key === 'th' && !s) {
          k.text(r.x + 6, by, name, { cls: 'pl-cub' });
          covers.th = { x0: r.x, x1: r.x + tw + 10, y1: by + 4 };
        } else if (tw <= r.w - 6 && r.h >= 14) {
          k.text(r.x + r.w / 2, by, name, { cls: 'pl-cub', anchor: 'middle' });
          covers[x.key] = { x0: r.x + r.w / 2 - tw / 2 - 4, x1: r.x + r.w / 2 + tw / 2 + 4, y1: by + 4 };
        } else if (tw + 6 <= r.h && r.w >= 16) {
          const t = k.text(r.x + r.w - 9, r.y + 3 + tw / 2, name, { cls: 'pl-cub', anchor: 'middle' });
          if (t) { t.setAttribute('writing-mode', 'vertical-rl'); t.style.textOrientation = 'mixed'; }
          covers[x.key] = { x0: r.x + r.w - 17, x1: r.x + r.w - 1, y1: r.y + tw + 8 };
        }
      }
      // an x for a way up through a desk: as near to the one wanted as its bounds allow, off the names given
      const clear = (want, lo, hi, ...keys) => {
        const out = (x) => keys.every((key) => !covers[key] || x < covers[key].x0 || x > covers[key].x1);
        let best = null;
        for (let x = lo; x <= hi; x += 1) if (out(x) && (best == null || Math.abs(x - want) < Math.abs(best - want))) best = x;
        return best ?? want;
      };
      const shaft = { x: liftX - sh / 2, y: th.y + th.h - sh - (s ? 6 : 4), w: sh, h: sh };
      k.rect(shaft, 'pl-shaft', 0);
      k.line(shaft.x, shaft.y, shaft.x + sh, shaft.y + sh, 'pl-shaft');
      k.line(shaft.x + sh, shaft.y, shaft.x, shaft.y + sh, 'pl-shaft');
      // words that go in only whole: lines of text from (x, y) down, each within w, all within room
      const whole = (x, y, w, list, room, lh = 15, o = {}) => {
        if (list.length * lh > room || list.some((t) => k.textWidth(t, o.cls || 'pl-cubsub') > w)) return false;
        list.forEach((t, i) => k.text(x, y + i * lh, t, { cls: o.cls || 'pl-cubsub', anchor: o.anchor }));
        return true;
      };
      const fromSays = [['リフト', 'カーネルの輪から'], ['カーネルの輪から'], ['カーネルの', '輪から']];
      if (s) {
        // where the lift comes from, beside it; over it, what the core decides and what it keeps, each list whole or
        // not at all, left of the way up
        const fw = shaft.x - 6 - (th.x + 6), fromLines = fromSays.find((ls) => ls.every((t) => k.textWidth(t, 'pl-cubsub') <= fw));
        if (fromLines) fromLines.forEach((t, i) => k.text(shaft.x - 6, shaft.y + sh - (fromLines.length - 1 - i) * 14, t, { cls: 'pl-cubsub', anchor: 'end' }));
        const top = th.y + 34, room = (fromLines ? shaft.y + sh - (fromLines.length - 1) * 14 - 12 : shaft.y) - 8 - top, tx = th.x + 10, tw2 = liftX - 8 - tx;
        // what it decides first (on four lines, or five where the room is narrow), then what it keeps
        const does = [['自分宛てか見る', 'ARP と echo に答える', 'ポートの列へ配る', '時を見る'], ['自分宛てか見る', 'ARP に答える', 'echo に答える', 'ポートの列へ配る', '時を見る']]
          .find((ls) => ls.every((t) => k.textWidth(t, 'pl-cubsub') <= tw2));
        const keeps = [`ARP 表 ${nf(F('net.arp_entries'))}・ping ${nf(F('net.pings'))}`, `ポート ${nf(F('net.ports'))}・列 ${nf(F('net.queue_depth'))}`, `1 回に ${nf(F('net.frames_per_pass'))} 枚取る`];
        if (does && whole(tx, top, tw2, does, room)) whole(tx, top + does.length * 15 + 8, tw2, keeps, room - does.length * 15 - 8);
        else whole(tx, top, tw2, keeps, room);
        // what the counter and the tools do, under their names
        for (const [key, forms] of [['win', [['NET_* を受ける'], ['NET_* を', '受ける']]], ['tools', [['検査和とバイトの順'], ['検査和と', 'バイトの順'], ['検査和', 'と', 'バイトの順']]]]) {
          const r = d[key].r;
          forms.find((ls) => whole(r.x + r.w / 2, r.y + 36, r.w - 10, ls, r.h - 40, 15, { anchor: 'middle' }));
        }
      } else {
        // tall: where the lift comes from, beside it, when it fits
        const fx = shaft.x + sh + 6, fw = th.x + th.w - fx - 4;
        const fromLine = [fromSays[1][0], fromSays[0][0]].find((t) => k.textWidth(t, 'pl-cubsub') <= fw);
        if (fromLine) k.text(fx, shaft.y + sh - 2, fromLine, { cls: 'pl-cubsub' });
      }
      // a frame's way: up the lift into Ethernet, where it forks to ARP and to IPv4; IPv4 forks to ICMP and UDP. Each
      // way ends in its desk under the desk's name, and goes up through IPv4 off IPv4's name
      const head = (x, y, dx, dy) => arrowAt(x, y, dx, dy, 'pl-head-lan');
      const way = (dd) => k.path(dd, 'pl-frame');
      const e = d.eth.r, a = d.arp.r, ip = d.ip.r, ic = d.icmp.r, u = d.udp.r;
      if (s) {
        const eY = e.y + e.h - Math.min(6, e.h * 0.3), iY = ip.y + ip.h - Math.min(7, ip.h * 0.25);
        const xA = clear(a.x + Math.min(14, a.w / 2), a.x + 6, a.x + a.w - 6);
        const xC = clear(ic.x + ic.w / 2, Math.max(ic.x, ip.x) + 5, Math.min(ic.x + ic.w, ip.x + ip.w) - 5, 'ip', 'icmp');
        const xU = clear(u.x + u.w / 2, Math.max(u.x, ip.x) + 5, Math.min(u.x + u.w, ip.x + ip.w) - 5, 'ip', 'udp');
        const xI = clamp(liftX, ip.x + 6, ip.x + ip.w - 6);
        const tip = (r) => r.y + r.h - Math.min(9, r.h * 0.3);
        way(`M${liftX},${shaft.y} V${eY} H${xI} V${iY}`);
        way(`M${xI},${eY} H${xA} V${tip(a) + 2}`);
        head(xA, tip(a), 0, -1);
        way(`M${Math.min(xC, xI)},${iY} H${Math.max(xU, xI)}`);
        way(`M${xC},${iY} V${tip(ic) + 2}`);
        head(xC, tip(ic), 0, -1);
        way(`M${xU},${iY} V${tip(u) + 2}`);
        head(xU, tip(u), 0, -1);
      } else {
        // tall, along the row: up into Ethernet, left into ARP and right into IPv4, and on into ICMP and into UDP
        const rowY = e.y + e.h - Math.min(7, e.h * 0.25), turn = ip.x + ip.w - 6, icY = ic.y + ic.h / 2;
        way(`M${liftX},${shaft.y} V${rowY} M${a.x + a.w - 4},${rowY} H${turn} V${icY} H${ic.x + 6} M${turn},${rowY} H${u.x + 6}`);
        head(a.x + a.w - 8, rowY, -1, 0);
        head(ic.x + 8, icY, 1, 0);
        head(u.x + 8, rowY, 1, 0);
      }
    }
    // the title block
    const sha = ((DATA.repos || []).find((r) => r.path === 'system/MyOS') || {}).sha || '';
    const tb = s ? { x: sheet.x + sheet.w - tbW - 12, y: sheet.y + 22, w: tbW, h: sheet.h - 44 } : { x: sheet.x + 14, y: sheet.y + sheet.h - tbH - 8, w: sheet.w - 28, h: tbH };
    k.rect(tb, 'pl-tb', 0);
    const rowsTB = s
      ? [['図面', 'MyOS 平面図', 'pl-tbtitle'], ['縮尺', `1 マス = ${per} 行`, 'pl-tbtext'], ['面積', '部屋の行数に比例', 'pl-tbtext'], ['全体', MEASURES[M].say(k.v(P('os'))[M] || 0), 'pl-tbtext'],
         ['凡例', '··· 要求の通り道', 'pl-tbtext'], ['', '··· キーの通り道', 'pl-tbtext'], ['', '··· フレームの通り道', 'pl-tbtext'], ['', '◠ 扉　▥ 階段', 'pl-tbtext'], ['', '☒ リフト', 'pl-tbtext'], ['版', `MyOS ${sha.slice(0, 7)}`, 'pl-tbmono']]
      : [['図面', 'MyOS 平面図', 'pl-tbtitle'], ['縮尺', `1 マス = ${per} 行・面積は行数に比例`, 'pl-tbtext'], ['凡例', 'legend', 'pl-tbtext'], ['版', `MyOS ${sha.slice(0, 7)}`, 'pl-tbmono']];
    const rh = tb.h / rowsTB.length;
    rowsTB.forEach(([key, val, cls], i) => {
      const y = tb.y + i * rh, ly = y + rh / 2, lx = tb.x + 44;
      if (i && key) k.line(tb.x, y, tb.x + tb.w, y, 'pl-tbline');
      k.text(tb.x + 8, ly + 4, key, { cls: 'pl-tbtext' });
      // tall, the legend is one row: each way's sample and its word, and the lift
      if (val === 'legend') {
        let x = lx;
        for (const [smp, word] of [['pl-route', '要求'], ['pl-key', 'キー'], ['pl-frame', 'フレーム'], ['shaft', 'リフト']]) {
          if (smp === 'shaft') { k.rect({ x, y: ly - 6, w: 12, h: 12 }, 'pl-shaft', 0); k.line(x, ly - 6, x + 12, ly + 6, 'pl-shaft'); k.line(x + 12, ly - 6, x, ly + 6, 'pl-shaft'); x += 17; }
          else { k.line(x, ly, x + 18, ly, smp); x += 23; }
          k.text(x, ly + 4, word, { cls: 'pl-tbtext' });
          x += k.textWidth(word, 'pl-tbtext') + 12;
        }
        return;
      }
      // a legend row draws its sample before its words
      const sample = val.startsWith('··· 要求') ? 'pl-route' : val.startsWith('··· キー') ? 'pl-key' : val.startsWith('··· フレーム') ? 'pl-frame' : val.startsWith('◠') ? 'door' : val.startsWith('☒') ? 'shaft' : null;
      if (sample === 'door') {
        k.line(lx, ly + 6, lx, ly - 6, 'pl-leaf'); k.path(`M${lx},${ly - 6} A12,12 0 0 1 ${lx + 12},${ly + 6}`, 'pl-door');
        k.text(lx + 18, ly + 4, '扉', { cls: 'pl-tbtext' });
        const sx = lx + 46; k.rect({ x: sx, y: ly - 7, w: 22, h: 14 }, 'pl-wall', 0); for (let j = 1; j < 4; j++) k.line(sx + j * 5.5, ly - 7, sx + j * 5.5, ly + 7, 'pl-stair');
        k.text(sx + 28, ly + 4, '階段', { cls: 'pl-tbtext' });
      } else if (sample === 'shaft') {
        k.rect({ x: lx, y: ly - 7, w: 14, h: 14 }, 'pl-shaft', 0); k.line(lx, ly - 7, lx + 14, ly + 7, 'pl-shaft'); k.line(lx + 14, ly - 7, lx, ly + 7, 'pl-shaft');
        k.text(lx + 22, ly + 4, val.replace('☒ ', ''), { cls, max: tb.w - 70 });
      } else if (sample) {
        k.line(lx, ly, lx + 26, ly, sample);
        k.text(lx + 32, ly + 4, val.replace('··· ', ''), { cls, max: tb.w - 80 });
      } else k.text(lx, ly + 4, val, { cls, max: tb.w - 50 });
    });
    k.line(tb.x + 38, tb.y, tb.x + 38, tb.y + tb.h, 'pl-tbline');
  },
});

// The counter's event: one OS_CALL REQUEST, the Editor's new title after x is typed, from the SDK to the DOM and the
// reply back. Each step is in the code it links to (the SDK's transport, the kernel's syscall gate, MyOS's router,
// gateway and request channel); the atlas's own steps for the gateway (os.gateway, os.submit) say the same.
const OS = (...x) => `${P('os')}/${x.join('/')}`;
const SDKF = (...x) => `${P('sdk')}/${x.join('/')}`;
const COUNTER_PARTS = {
  door: { does: 'アプリの側の出入り口。SDK の transport が OS_CALL を呼び、REQUEST で並べ、REPLY で返事を待ち、POLL でイベントを受け取る。',
    takes: 'アプリが詰めた要求', gives: 'OS_CALL（r1 = 10、r5 = service、r6 = 番地）',
    fns: [SDKF('runtime', 'transport.unsafe.mln', 'request'), SDKF('runtime', 'transport.unsafe.mln', 'poll'), idOf(P('std'), 'platform/myos', 'syscall.masm', 'os_call')] },
  board: { does: 'OS_CALL の受け口。service の番号で行き先を選ぶ。MyOS が起動の時にカーネルへ登録する。',
    takes: 'pid・service・引数の番地', gives: '窓口・ファイル係・プロセス係・ネット係・デバッグへ',
    fns: [OS('syscall', 'router.unsafe.mln', 'handle'), `${P('kernel')}/kernel/syscall.unsafe.mln/set_os_handler`] },
  gateway: { does: 'プロセスごとの窓口。要求を読み、OWNER を pid に、文字列と書き先を写してから要求の列へ。返事はこの窓口の返事の列で受け、REPLY で写し戻す。',
    takes: 'アプリのメモリの要求', gives: '写した要求（要求の列へ）、写し戻した返事（アプリへ）',
    fns: [OS('ipc', 'gateway.unsafe.mln', 'request'), OS('ipc', 'gateway.unsafe.mln', 'reply'), OS('ipc', 'gateway.unsafe.mln', 'poll')] },
  trays: { does: '窓口 1 つの置き場。S0・S1 の文字列、読む結果、型の結果を、アプリのメモリから写して持つ。',
    takes: 'アプリの文字列', gives: 'service task が読む写し',
    fns: [OS('ipc', 'gateway.unsafe.mln', 'copy_request_strings'), OS('ipc', 'gateway.unsafe.mln', 'stage_request_outputs')] },
  copier: { does: 'アプリの番地が、そのアプリのものか確かめてから写す。違えば写さず、OS_CALL は BadAddress で失敗する。',
    takes: 'アプリの番地と長さ', gives: '写した中身',
    fns: [OS('syscall', 'user_memory.unsafe.mln', 'copy_in'), OS('syscall', 'user_memory.unsafe.mln', 'copy_out')] },
  ring: { does: '全部のアプリの要求が並ぶ 1 本の列（カーネルの IPC の筒）。submit が 24 語にして入れ、service task の serve が取り出して、画面係かシェルに渡す。',
    takes: '24 語の要求', gives: '処理の結果（返事の列へ）',
    fns: [OS('ipc', 'channel.unsafe.mln', 'submit'), OS('ipc', 'channel.unsafe.mln', 'serve')] },
  boxes: { does: 'アプリごとのイベントの列。画面係が、そのアプリのノードで起きたこと（押された・文字が変わった・時間が来た）を入れる。アプリは POLL で受け取る。',
    takes: '画面係からのイベント', gives: 'POLL への 1 通',
    fns: [OS('ipc', 'events.unsafe.mln', 'push'), OS('ipc', 'events.unsafe.mln', 'bind')] },
};

// The counter of MyOS as a service hall. The board by the door is the router: every OS_CALL number MyOS answers,
// and the desk it goes to. The windows are the gateway's slots, one per process, each with its four trays (shown
// in a callout); a request copied in is put on the carousel, the request channel, as a plate of words, and the
// service task takes it off; answers and events wait in the post boxes until the app polls.
SCENE('MyOS/受付', {
  name: '受付',
  covers: [P('os', 'syscall'), P('os', 'ipc')],
  parent: P('os'),
  parts: COUNTER_PARTS,
  lead: 'OS_CALL の番号で行き先が決まる（案内板）。画面とシェルへの要求は呼んだプロセスの窓口に写され、24 語の 1 通として要求の列に並び、service task が取り出す。返事はその窓口の返事の列に入り、アプリは REPLY で受け取る。イベントはアプリごとの受け口に入り、POLL で受け取る。',
  draw(k) {
    const f = (x) => P('os', x);
    k.css('counter', `
      .cn-board { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.5; }
      .cn-boardhead { fill: var(--text); }
      .cn-boardtitle { font: 700 12px var(--font-sans); fill: var(--surface); letter-spacing: 0.06em; }
      .cn-tab { fill: var(--k); }
      .cn-num { fill: var(--surface); stroke: var(--text-2); stroke-width: 1; }
      .cn-numtext { font: 700 12px var(--font-sans); fill: var(--text); font-variant-numeric: tabular-nums; }
      .cn-svc { font: 600 12px var(--font-mono); fill: var(--text); }
      .cn-dest { font: 650 12px var(--font-sans); fill: var(--text); }
      .cn-destsub { font: 400 12px var(--font-sans); fill: var(--text-2); }
      .cn-rule { stroke: var(--border); stroke-width: 1; }
      .cn-counter { fill: color-mix(in srgb, var(--wood) 35%, var(--surface)); stroke: var(--wood-2); stroke-width: 1.2; }
      .cn-booth { fill: color-mix(in srgb, var(--accent) 7%, var(--surface)); stroke: var(--text-3); stroke-width: 1; }
      .cn-plate { fill: var(--text); } .cn-platetext { font: 700 9px var(--font-sans); fill: var(--surface); }
      .cn-glass { fill: none; stroke: color-mix(in srgb, var(--accent) 35%, var(--text-3)); stroke-width: 0.8; }
      .cn-tray { fill: color-mix(in srgb, var(--l-os) 30%, var(--surface)); stroke: color-mix(in srgb, var(--l-os) 60%, var(--text-3)); stroke-width: 0.8; }
      .cn-callout { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.2; }
      .cn-lead { fill: none; stroke: var(--text-2); stroke-width: 1; stroke-dasharray: 3 3; }
      .cn-track { fill: none; stroke: color-mix(in srgb, var(--l-os) 45%, var(--border-strong)); }
      .cn-dish { fill: var(--surface); stroke: color-mix(in srgb, var(--l-os) 55%, var(--text-3)); stroke-width: 1; }
      .cn-hub { fill: color-mix(in srgb, var(--l-os) 12%, var(--surface)); stroke: var(--border-strong); }
      .cn-box { fill: color-mix(in srgb, var(--wood) 22%, var(--surface)); stroke: var(--wood-2); stroke-width: 0.9; }
      .cn-slot { fill: var(--text); opacity: 0.7; }
      .cn-copier { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.2; }
      .cn-copierglass { fill: color-mix(in srgb, var(--accent) 16%, var(--surface)); stroke: var(--text-2); stroke-width: 0.8; }
      .cn-flow { fill: none; stroke: var(--l-os); stroke-width: 2; }
      .cn-flowhead { fill: var(--l-os); }
      .cn-small { font: 400 10px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .cn-name { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .cn-word { font: 500 10px var(--font-mono); fill: var(--text-2); }
    `);
    Object.assign(FONTS, { 'cn-word': `500 10px ${FONT_MONO}`, 'cn-svc': `600 12px ${FONT_MONO}`, 'cn-dest': `650 12px ${FONT_SANS}`, 'cn-destsub': `400 12px ${FONT_SANS}`, 'cn-numtext': `700 12px ${FONT_SANS}`, 'cn-small': `400 10px ${FONT_SANS}`, 'cn-name': `650 12.5px ${FONT_SANS}`, 'cn-boardtitle': `700 12px ${FONT_SANS}` });
    k.caption('受付：番号で行き先を選び、要求は窓口から要求の列へ。返事は窓口へ、イベントは受け口へ');
    const s = k.wide;
    const svc = (F('os.services') || []).filter((x) => x !== 'NONE');
    const boardW = clamp((2 * (Math.max(0, ...svc.map((x) => k.textWidth(x, 'cn-svc'))) + 44) + 16) / W, 0.28, 0.32), right = 0.015 + boardW + 0.03, rightW = 0.98 - right, ringW = (rightW - 0.03) * 0.52;
    const L = s
      ? { door: k.at(0.015, 0.09, boardW, 0.085), board: k.at(0.015, 0.19, boardW, 0.785), counter: k.at(right, 0.12, rightW, 0.32), ring: k.at(right, 0.52, ringW, 0.455), boxes: k.at(right + ringW + 0.03, 0.52, rightW - ringW - 0.03, 0.455) }
      : { door: k.at(0.03, 0.085, 0.94, 0.04), board: k.at(0.03, 0.132, 0.94, 0.43), counter: k.at(0.03, 0.572, 0.94, 0.13), ring: k.at(0.03, 0.775, 0.5, 0.21), boxes: k.at(0.56, 0.775, 0.41, 0.21) };
    // the door the apps come in by: the SDK's transport and its OS_CALL
    {
      const Dr = L.door;
      k.rect(Dr, 'cn-board', 6);
      const dw = Math.min(26, Dr.h * 0.7), dx = Dr.x + 10, dy = Dr.y + (Dr.h - dw * 1.3) / 2;
      k.rect({ x: dx, y: dy, w: dw, h: dw * 1.3 }, 'cn-copierglass', 2);
      k.circle(dx + dw * 0.75, dy + dw * 0.7, 1.8, 'cn-slot');
      k.text(dx + dw + 10, Dr.y + Dr.h / 2 - (Dr.h > 40 ? 3 : -4), 'アプリの入口', { cls: 'cn-name', max: Dr.w - dw - 24 });
      if (Dr.h > 40) k.text(dx + dw + 10, Dr.y + Dr.h / 2 + 12, 'SDK の transport が OS_CALL を呼ぶ', { cls: 'cn-small', max: Dr.w - dw - 24 });
      k.hit(Dr, { at: `${P('sdk')}/runtime/transport.unsafe.mln`, title: 'アプリの入口', sub: 'SDK の transport が OS_CALL を呼ぶ', key: 'door', rx: 6 });
    }
    const arrow = (d, end, dir) => { k.path(d, 'cn-flow'); const [x, y] = end, [dx, dy] = dir; k.path(`M${x},${y} L${x - dx * 8 - dy * 4},${y - dy * 8 + dx * 4} L${x - dx * 8 + dy * 4},${y - dy * 8 - dx * 4} Z`, 'cn-flowhead'); };

    // --- the board: the router's table, every service number and where it goes
    const groups = [
      ['窓口', '要求・返事・イベント', 'l-os', (x) => ['REQUEST', 'REPLY', 'POLL'].includes(x)],
      ['ファイル係', 'fs/', 'l-os', (x) => x.startsWith('FS_')],
      ['プロセス係', 'proc/', 'l-os', (x) => x.startsWith('PROC_')],
      ['記録', 'debug に 1 行', 'l-other', (x) => x === 'LOG'],
      ['ネット係', 'net/', 'l-os', (x) => x.startsWith('NET_')],
    ];
    if (k.live) for (const x of svc) if (!groups.some(([, , , test]) => test(x))) console.warn(`全体の地図: 受付の案内板に ${x} の行き先が無い`);
    const B = L.board;
    k.rect(B, 'cn-board', 6);
    const headH = 26;
    k.rect({ x: B.x, y: B.y, w: B.w, h: headH }, 'cn-boardhead', 6);
    k.rect({ x: B.x, y: B.y + headH - 6, w: B.w, h: 6 }, 'cn-boardhead', 0);
    k.text(B.x + 10, B.y + 17, 'ご案内　OS_CALL の番号と行き先', { cls: 'cn-boardtitle', max: B.w - 16 });
    k.hit(B, { at: f('syscall/router.unsafe.mln'), title: '振り分け', sub: 'service の番号で係を選ぶ', key: 'board', rx: 6 });
    // (wide, the board's foot stays clear of the film's button over the stage's corner)
    const inner = { x: B.x + 8, y: B.y + headH + 6, w: B.w - 16, h: B.h - headH - 12 - (s ? 52 : 0) };
    // two columns in the order of the numbers (the counter and the file desk, then the process desk, the log and the
    // network desk) when every name fits in half the board, else one; a destination's note goes on its own row when
    // it does not fit beside the destination
    const members = groups.map(([, , , test]) => svc.map((x, i) => [x, i + 1]).filter(([x]) => test(x)));
    const layoutOf = (columns) => {
      const cw = inner.w / columns.length;
      const beside = groups.map(([dest, sub]) => k.textWidth(`→ ${dest}`, 'cn-dest') + 24 + k.textWidth(sub, 'cn-destsub') <= cw);
      const rowsOf = (g) => (members[g].length ? members[g].length + (beside[g] ? 1 : 2) : 0);
      const rowH = Math.min(24, inner.h / Math.max(...columns.map((c) => c.reduce((a, g) => a + rowsOf(g), 0)))), rr = Math.min(8.5, rowH * 0.4);
      const fits = members.every((names) => names.every(([name]) => k.textWidth(name, 'cn-svc') <= cw - 24 - plateW(rr)))
        && groups.every(([dest, sub]) => k.textWidth(`→ ${dest}`, 'cn-dest') <= cw - 16 && k.textWidth(sub, 'cn-destsub') <= cw - 30);
      return { columns, cw, beside, rowsOf, rowH, fits };
    };
    // a number's plate: a circle as high as the row allows when the widest number fits in it, else a rounded bar
    const numW = Math.max(0, ...svc.map((x, i) => k.textWidth(String(i + 1), 'cn-numtext')));
    const plateW = (rr) => (numW <= 2 * rr - 3 ? 2 * rr : numW + 7);
    const lay = [layoutOf([[0, 1], [2, 3, 4]]), layoutOf([[0, 1, 2, 3, 4]])].find((x) => x.fits) || layoutOf([[0, 1, 2, 3, 4]]);
    const { columns, cw, rowH } = lay;
    const rowAt = columns.map(() => 0);
    groups.forEach(([dest, sub, cls], g) => {
      const names = members[g];
      if (!names.length) return;
      const col = columns.findIndex((c) => c.includes(g)), row = rowAt[col], n = lay.rowsOf(g), first = n - names.length;
      rowAt[col] += n;
      const x0 = inner.x + col * cw;
      const y0 = inner.y + row * rowH;
      k.rect({ x: x0, y: y0 + 2, w: 4, h: n * rowH - 6 }, `cn-tab ${cls}`, 2);
      k.text(x0 + 10, y0 + rowH * 0.7, `→ ${dest}`, { cls: 'cn-dest' });
      if (lay.beside[g]) k.text(x0 + cw - 6, y0 + rowH * 0.7, sub, { cls: 'cn-destsub', anchor: 'end' });
      else k.text(x0 + 24, y0 + rowH * 1.6, sub, { cls: 'cn-destsub' });
      names.forEach(([name, num], j) => {
        const y = y0 + (j + first) * rowH;
        const rr = Math.min(8.5, rowH * 0.4), pw = plateW(rr);
        k.rect({ x: x0 + 10, y: y + rowH / 2 - rr, w: pw, h: 2 * rr }, 'cn-num', rr);
        k.text(x0 + 10 + pw / 2, y + rowH / 2 + 4.2, String(num), { cls: 'cn-numtext', anchor: 'middle' });
        k.text(x0 + 16 + pw, y + rowH / 2 + 4.3, name, { cls: 'cn-svc', max: cw - 24 - pw });
      });
      if (s) k.line(x0, inner.y + rowAt[col] * rowH - 1, x0 + cw, inner.y + rowAt[col] * rowH - 1, 'cn-rule');
    });

    // --- the counter: one window per process (the gateway's slots), with a copier at the end
    const C = L.counter;
    const n = F('os.gateway_slots') || 16;
    const copierW = s ? 92 : 64;
    const deskY = C.y + C.h * 0.68;
    const wins = { x: C.x, y: C.y + 18, w: C.w - copierW - 14, h: deskY - C.y - 18 };
    k.text(C.x, C.y + 10, s ? `窓口：プロセスごとに 1 つ（${n}）。文字列と結果の置き場を持つ` : `窓口 ${n}（プロセスごと）`, { cls: 'cn-name', max: wins.w });
    const ww = wins.w / n;
    for (let i = 0; i < n; i++) {
      const b = { x: wins.x + i * ww + 1, y: wins.y + 12, w: ww - 2, h: wins.h - 12 };
      k.rect(b, 'cn-booth', 2);
      const ph = Math.min(12, b.h * 0.25);
      k.rect({ x: b.x + b.w * 0.15, y: b.y + 4, w: b.w * 0.7, h: ph }, 'cn-plate', 2);
      if (b.w > 14) k.text(b.x + b.w / 2, b.y + 4 + ph - 3, String(i), { cls: 'cn-platetext', anchor: 'middle' });
      // the glare on the glass, under the plate
      k.line(b.x + b.w * 0.25, b.y + Math.max(b.h * 0.45, ph + 12), b.x + b.w * 0.75, b.y + Math.max(b.h * 0.3, ph + 8), 'cn-glass');
    }
    k.rect({ x: C.x, y: deskY, w: wins.w, h: Math.max(10, C.h * 0.1) }, 'cn-counter', 3);
    const gate = k.hit({ x: wins.x, y: wins.y, w: wins.w, h: deskY - wins.y + C.h * 0.1 }, { at: f('ipc/gateway.unsafe.mln'), title: '窓口', sub: 'pid を付け、文字列を窓口の置き場へ', key: 'gateway', rx: 4 });
    // the callout: window 0's four trays, at their real sizes
    const caps = [['s0 文字列', F('os.s0_cap')], ['s1 文字列', F('os.s1_cap')], ['out 読む結果', F('os.out_cap')], ['result 型の結果', F('os.result_cap')]];
    const co = s ? { x: wins.x + wins.w * 0.37, y: deskY + C.h * 0.16, w: wins.w * 0.63, h: C.h * 0.4 } : { x: C.x + 30, y: deskY + C.h * 0.14, w: C.w - 30, h: H * 0.085 };
    k.path(`M${wins.x + ww * 0.5},${deskY + 4} L${co.x + 10},${co.y + 8}`, 'cn-lead');
    k.rect(co, 'cn-callout', 8);
    k.text(co.x + 10, co.y + 15, '窓口 1 つの置き場（面積はバイト数）', { cls: 'cn-small', max: co.w - 16 });
    k.hit(co, { at: f('ipc/gateway.unsafe.mln'), title: '窓口の置き場', sub: 'S0・S1・結果の写し', key: 'trays', rx: 8 });
    {
      const maxCap = Math.max(...caps.map(([, c]) => c || 0)) || 1;
      const bw = (co.w - 20) / caps.length;
      caps.forEach(([nm, c], i) => {
        const x = co.x + 10 + i * bw, side = Math.max(4, (co.h - 54) * Math.sqrt((c || 0) / maxCap));
        k.rect({ x: x + 4, y: co.y + co.h - 30 - side, w: Math.min(bw - 12, side * 1.6), h: side }, 'cn-tray', 2);
        k.text(x + 4, co.y + co.h - 17, nm, { cls: 'cn-small', max: bw - 6 });
        k.text(x + 4, co.y + co.h - 5, `${nf(c)} B`, { cls: 'cn-small', max: bw - 6 });
      });
    }
    // the copier: copy_in after checking the app's memory
    const cp = { x: C.x + C.w - copierW, y: C.y + 22, w: copierW, h: deskY - C.y - 10 };
    k.rect(cp, 'cn-copier', 6);
    k.rect({ x: cp.x + 8, y: cp.y + 8, w: cp.w - 16, h: Math.min(18, cp.h * 0.2) }, 'cn-copierglass', 2);
    k.text(cp.x + cp.w / 2, cp.y + cp.h * 0.55, '写し取り', { cls: 'cn-name', anchor: 'middle', max: cp.w - 8 });
    if (cp.h > 70) k.lines(cp.x + cp.w / 2, cp.y + cp.h * 0.55 + 15, 'アプリのメモリを確かめて写す', cp.w - 10, { cls: 'cn-small', anchor: 'middle', n: 2, lh: 12 });
    k.hit(cp, { at: f('syscall/user_memory.unsafe.mln'), title: '写し取り', sub: 'アプリのメモリを確かめて写す', key: 'copier', rx: 6 });

    // --- the carousel: the request channel, plates of 24 words going round to the service task
    const Rg = L.ring;
    const slots = Math.max(1, (F('ipc.slots') || 32) - 1);
    const rcx = Rg.x + Rg.w / 2, rcy = Rg.y + Rg.h * 0.56, rr = Math.min(Rg.w * 0.4, Rg.h * 0.36);
    k.text(Rg.x, Rg.y + 10, s ? `要求の列（1 通 ${nf(F('os.request_words'))} 語、${slots} 通まで）` : `要求の列 ${slots} 通`, { cls: 'cn-name', max: Rg.w });
    k.circle(rcx, rcy, rr + 12, 'cn-track');
    k.circle(rcx, rcy, rr - 12, 'cn-track');
    k.circle(rcx, rcy, rr - 18, 'cn-hub');
    for (let i = 0; i < slots; i++) {
      const a = (i / slots) * Math.PI * 2;
      k.circle(rcx + Math.cos(a) * rr, rcy + Math.sin(a) * rr, Math.max(3, Math.min(9, (Math.PI * rr) / slots - 1)), 'cn-dish');
    }
    const names = (F('os.request_names') || []).slice(0, 15);
    if (rr > 70 && names.length) {
      const gw = (rr - 20) * 1.5, colsN = 3, rowsN = Math.ceil(names.length / colsN), lh = 12.5;
      const gx = rcx - gw / 2, gy = rcy - (rowsN * lh) / 2 + 4;
      k.text(rcx, gy - 10, '1 通の語', { cls: 'cn-small', anchor: 'middle' });
      names.forEach((nm, i) => k.text(gx + (i % colsN) * (gw / colsN), gy + 10 + Math.floor(i / colsN) * lh, nm, { cls: 'cn-word', max: gw / colsN - 3 }));
    }
    k.hit({ x: rcx - rr - 14, y: rcy - rr - 14, w: 2 * rr + 28, h: 2 * rr + 28 }, { at: f('ipc/channel.unsafe.mln'), title: '要求の列', sub: `1 通 ${nf(F('os.request_words'))} 語。service task が取り出す`, key: 'ring', rx: rr });
    // in from the windows, out to the desks
    const inAt = [rcx + rr * Math.cos(-1.1), rcy + rr * Math.sin(-1.1)];
    void inAt;
    if (s) {
      const x0 = wins.x + wins.w * 0.12, top = [rcx - 10, rcy - rr - 14];
      arrow(`M${x0},${deskY + C.h * 0.1 + 2} C${x0},${top[1] - 30} ${top[0]},${top[1] - 40} ${top[0]},${top[1] - 2}`, [top[0], top[1]], [0, 1]);
      k.text(x0 - 6, deskY + C.h * 0.1 + 26, '並べる', { cls: 'cn-small', anchor: 'end' });
      // the answer goes back up into the caller's own window
      const x1 = wins.x + wins.w * 0.24, from = [rcx + 14, rcy - rr - 14];
      arrow(`M${from[0]},${from[1]} C${from[0]},${from[1] - 40} ${x1},${deskY + C.h * 0.1 + 40} ${x1},${deskY + C.h * 0.1 + 4}`, [x1, deskY + C.h * 0.1 + 2], [0, -1]);
      k.text(x1 + 6, deskY + C.h * 0.1 + 26, '返事は窓口へ', { cls: 'cn-small' });
    }
    const outAt = [rcx - rr - 16, rcy];
    k.text(Rg.x + 2, rcy + rr + 26 > Rg.y + Rg.h ? Rg.y + Rg.h - 2 : rcy + rr + 26, s ? 'service task が取り出し、画面係・シェルへ' : '→ 画面係・シェル', { cls: 'cn-small', max: Rg.w });
    void outAt;

    // --- the post boxes: one per app's binding, emptied by POLL
    const Bx = L.boxes, nb = F('os.event_bindings') || 16;
    k.text(Bx.x, Bx.y + 10, s ? `イベントの受け口（${nb}）` : `イベント ${nb}`, { cls: 'cn-name', max: Bx.w });
    const gcols = 4, grows = Math.ceil(nb / gcols);
    const grid = { x: Bx.x, y: Bx.y + 22, w: Bx.w, h: Bx.h - 22 - (s ? 22 : 4) };
    const bw = grid.w / gcols, bh = grid.h / grows;
    for (let i = 0; i < nb; i++) {
      const b = { x: grid.x + (i % gcols) * bw + 2, y: grid.y + Math.floor(i / gcols) * bh + 2, w: bw - 4, h: bh - 4 };
      k.rect(b, 'cn-box', 3);
      k.rect({ x: b.x + b.w * 0.25, y: b.y + b.h * 0.28, w: b.w * 0.5, h: Math.max(1.5, b.h * 0.07) }, 'cn-slot', 1);
      if (b.h > 26) k.text(b.x + 6, b.y + b.h - 6, String(i), { cls: 'cn-small' });
    }
    k.hit({ x: grid.x, y: grid.y, w: grid.w, h: grid.h }, { at: f('ipc/events.unsafe.mln'), title: 'イベントの受け口', sub: `${nf(nb)} 個。画面係が入れ、アプリが POLL で取る`, key: 'boxes', rx: 4 });
    if (s) k.text(Bx.x, Bx.y + Bx.h - 4, '画面係が CLICK・CHANGE などを入れ、アプリは POLL で取る', { cls: 'cn-small', max: Bx.w });
    void gate;
  },
});

// The screen desk as an exploded view. On the left, the DOM tree the screen page recorded, node by node; in the
// middle, the layers that tree is painted into, lifted apart above the real composed screen at the bottom, each at
// its real place and size; on the right, a lens on real glyph pixels from font_sans, and the settings everything
// reads. The requests and the keys come in at the top of the tree.
SCENE(P('os', 'ui'), {
  name: '画面係',
  lead: 'アプリの要求とキーが DOM の木を変え、コンポジタが木を奥から順にたどって 1 枚の画面に塗り重ねる（層は持たない）。木と窓の位置と大きさは記録した本物（Task Manager を開き、Editor に x を打ったあと）。',
  draw(k) {
    const u = (x) => P('os', `ui/${x}`), d = (x) => P('os', `ui/dom/${x}`);
    k.css('ui', `
      .ui-plate { fill: color-mix(in srgb, var(--surface) 22%, transparent); stroke: var(--text-3); stroke-width: 1; }
      .ui-win { fill: color-mix(in srgb, var(--k, var(--l-os)) 26%, var(--surface)); stroke: var(--text-2); stroke-width: 1.4; }
      .ui-bar { fill: color-mix(in srgb, var(--k, var(--l-os)) 55%, var(--surface)); }
      .ui-part { fill: color-mix(in srgb, var(--surface) 60%, transparent); stroke: var(--text-2); stroke-width: 0.9; }
      .ui-wtitle { font: 650 26px var(--font-sans); fill: var(--text); }
      .ui-guide { stroke: var(--text-3); stroke-width: 0.8; stroke-dasharray: 2 4; }
      .ui-tree { stroke: var(--border-strong); stroke-width: 1; fill: none; }
      .ui-role { font: 500 10px var(--font-mono); fill: var(--text-2); }
      .ui-nname { font: 600 11px var(--font-sans); fill: var(--text); }
      .ui-dot { fill: var(--text-3); } .ui-dotw { fill: var(--l-os); }
      .ui-leader { fill: none; stroke: var(--l-os); stroke-width: 1; opacity: 0.7; }
      .ui-tag { fill: var(--surface); stroke: var(--border-strong); }
      .ui-tagname { font: 650 12px var(--font-sans); fill: var(--text); }
      .ui-tagsub { font: 400 10px var(--font-sans); fill: var(--text-2); }
      .ui-lens { fill: var(--surface); stroke: var(--text-2); stroke-width: 2; }
      .ui-handle { stroke: var(--text-2); stroke-width: 6; stroke-linecap: round; }
      .ui-px { fill: var(--text); }
      .ui-pxgrid { fill: none; stroke: color-mix(in srgb, var(--text-3) 30%, transparent); stroke-width: 0.5; }
      .ui-in { fill: none; stroke: var(--l-app); stroke-width: 2; }
      .ui-inhead { fill: var(--l-app); }
    `);
    Object.assign(FONTS, { 'ui-role': `500 10px ${FONT_MONO}`, 'ui-nname': `600 11px ${FONT_SANS}`, 'ui-tagname': `650 12px ${FONT_SANS}`, 'ui-tagsub': `400 10px ${FONT_SANS}` });
    k.caption('分解図：DOM の木 → 窓を離した絵 → 1 枚の画面（位置と大きさは記録した本物）');
    const s = k.wide;
    const dom = (k.extras.dom && k.extras.dom.nodes) || [];
    const byNode = new Map(dom.map((n) => [n[0], n]));
    const depth = (n) => { let dd = 0; for (let p = n; p && p[3] && byNode.has(p[3]); p = byNode.get(p[3])) dd++; return dd; };
    const L = s
      ? { tree: k.at(0.015, 0.2, 0.23, 0.78), inlets: k.at(0.015, 0.085, 0.23, 0.1), stack: k.at(0.26, 0.09, 0.52, 0.885), side: k.at(0.8, 0.09, 0.185, 0.885) }
      : { tree: k.at(0.03, 0.155, 0.94, 0.13), inlets: k.at(0.03, 0.085, 0.94, 0.06), stack: k.at(0.03, 0.29, 0.94, 0.47), side: k.at(0.03, 0.775, 0.94, 0.21) };

    // --- the requests and the keys that change the tree
    const inl = k.row(L.inlets, 2, 10);
    const tag = (r, name, sub, at, o = {}) => {
      k.rect(r, 'ui-tag', 6);
      k.text(r.x + 9, r.y + (r.h > 30 ? 16 : r.h / 2 + 4), name, { cls: 'ui-tagname', max: r.w - 14 });
      if (r.h > 30) k.text(r.x + 9, r.y + 30, sub, { cls: 'ui-tagsub', max: r.w - 14 });
      return k.hit(r, { at, title: o.title || name, sub, rx: 6 });
    };
    tag(inl[0], 'アプリの要求', 'ノードを作る・値を変える', [u('protocol.unsafe.mln'), u('protocol_elements.unsafe.mln')]);
    tag(inl[1], 'キーとマウス', 'カーネルからの入力', u('events.mln'));

    // --- the DOM tree, as recorded
    const domFiles = ['dom.mln', 'dom_model.model.mln', 'dom_elements.mln', 'dom_widgets.mln', 'dom_text_edit.mln', 'dom_terminal.mln', 'dom_list.mln', 'dom_menu.mln', 'dom_scroll.mln',
      'dom_window_chrome.mln', 'dom_focus.mln', 'dom_hit_test.mln', 'dom_graph.mln', 'dom_clipboard.mln', 'dom_automation.mln', 'dom_render.mln'].map(d).filter((id) => byId.has(id));
    const T = L.tree;
    const shown = s ? dom : dom.filter((n) => ['desktop', 'toolbar', 'window'].includes(n[1]));
    const rowH = Math.min(s ? 20 : 15, (T.h - 20) / Math.max(1, shown.length));
    const rowY = new Map();
    k.text(T.x, T.y + 10, s ? `DOM の木（${dom.length} ノード）` : `DOM の木：窓 ${shown.length - 2} 枚`, { cls: 'ui-tagname' });
    shown.forEach((n, i) => {
      const dd = s ? depth(n) : n[1] === 'desktop' ? 0 : n[1] === 'window' || n[1] === 'toolbar' ? 1 : 2;
      const x = T.x + 8 + dd * (s ? 12 : 14), y = T.y + 22 + i * rowH + rowH / 2;
      rowY.set(n[0], [x, y]);
      const parentAt = rowY.get(n[3]);
      if (parentAt) k.path(`M${parentAt[0]},${parentAt[1] + 3} V${y} H${x - 4}`, 'ui-tree');
      k.circle(x, y, 2.6, n[1] === 'window' ? 'ui-dotw' : 'ui-dot');
      const label = n[2] ? n[2].split('\t')[0].slice(0, 28) : '';
      const roleW = k.textWidth(n[1], 'ui-role');
      k.text(x + 7, y + 3.5, n[1], { cls: 'ui-role' });
      if (label) k.text(x + 12 + roleW, y + 3.5, label, { cls: 'ui-nname', max: T.x + T.w - x - 16 - roleW });
    });
    k.hit({ x: T.x - 4, y: T.y, w: T.w + 4, h: Math.min(T.h, 26 + shown.length * rowH) }, { at: domFiles.filter((id) => !/dom_render/.test(id)), title: 'DOM', sub: '画面の木。ノードは最大 512 個（dom_model）', key: 'dom', rx: 6 });

    // --- the exploded stack: the composed screen at the bottom, the layers above it
    const desk = dom.find((n) => n[1] === 'desktop');
    const layers = desk ? dom.filter((n) => n[3] === desk[0]) : [];   // the desktop's children, back to front
    const A = L.stack;
    const th = s ? 0.42 : 0.42, kk = s ? 0.52 : 0.5;
    const ca = Math.cos(th), sa = Math.sin(th);
    const spanX = 1024 * ca + 768 * sa, spanY = (1024 * sa + 768 * ca) * kk;
    const nPlates = layers.length + 1;
    const gap = s ? Math.min(58, A.h * 0.075) : Math.min(28, A.h * 0.07);
    const S = Math.min(A.w / spanX, (A.h - gap * (nPlates - 1) - 8) / spanY);
    const ox = A.x + (A.w - spanX * S) / 2 + 768 * sa * S, oyBottom = A.y + A.h - spanY * S - 4;
    const M2 = (z) => `matrix(${ca * S},${sa * kk * S},${-sa * S},${ca * kk * S},${ox},${oyBottom - z * gap})`;
    const at = (z, x, y) => [ox + (x * ca - y * sa) * S, oyBottom - z * gap + (x * sa + y * ca) * kk * S];
    const plate = (z) => k.group('', null);
    // the composed screen, flat on the bottom
    const g0 = k.el('g', { transform: M2(0) });
    k.el('rect', { x: 0, y: 0, width: 1024, height: 768, class: 'ui-plate', 'vector-effect': 'non-scaling-stroke' }, g0);
    const pic = k.picture('desktop.png');
    if (pic) k.el('image', { href: pic, x: 0, y: 0, width: 1024, height: 768, preserveAspectRatio: 'none' }, g0);
    // guides from the top layer's corners down to the screen
    const top = nPlates - 1;
    for (const [x, y] of [[0, 0], [1024, 0], [0, 768], [1024, 768]]) { const [x1, y1] = at(top, x, y), [x2, y2] = at(0, x, y); k.line(x1, y1, x2, y2, 'ui-guide'); }
    const winRole = new Set(['window', 'toolbar']);
    layers.forEach((n, i) => {
      const z = i + 1;
      const g = k.el('g', { transform: M2(z) });
      k.el('rect', { x: 0, y: 0, width: 1024, height: 768, class: 'ui-plate', 'vector-effect': 'non-scaling-stroke' }, g);
      const [, role, name, , x, y, w, hh] = n;
      if (!w || !hh) return;
      k.el('rect', { x, y, width: w, height: hh, rx: 6, class: `ui-win ${role === 'window' ? 'l-os' : 'l-other'}`, 'vector-effect': 'non-scaling-stroke' }, g);
      if (role === 'window') {
        k.el('rect', { x, y, width: w, height: 32, rx: 6, class: 'ui-bar l-os' }, g);
        if (k.textOn && S > 0.18) k.el('text', { x: x + 16, y: y + 24, class: 'ui-wtitle' }, g).textContent = name;
      }
      // the window's parts at their recorded places
      for (const c of dom) if (c[3] === n[0] && c[6] && c[7]) k.el('rect', { x: c[4], y: c[5], width: c[6], height: c[7], rx: 3, class: 'ui-part', 'vector-effect': 'non-scaling-stroke' }, g);
      for (const c of dom) { const p = byNode.get(c[3]); if (p && p[3] === n[0] && c[6] && c[7]) k.el('rect', { x: c[4], y: c[5], width: c[6], height: c[7], rx: 2, class: 'ui-part', 'vector-effect': 'non-scaling-stroke' }, g); }
      // the tree's node to its layer
      const from = rowY.get(n[0]);
      if (s && from && winRole.has(role)) {
        const [px, py] = at(z, x, y + hh / 2);
        const lx = s ? T.x + T.w + 2 : from[0] + 60;
        k.path(`M${s ? lx : from[0] + 4},${from[1]} C${lx + 40},${from[1]} ${px - 60},${py} ${px - 4},${py}`, 'ui-leader');
      }
    });
    // the stack itself stands for drawing (dom_render); its bottom for the pixels
    const [sx0] = at(top, 0, 768), [sx1] = at(top, 1024, 0);
    const stackTop = at(top, 0, 0)[1], stackBottom = at(0, 1024, 768)[1];
    k.hit({ x: sx0, y: stackTop, w: sx1 - sx0, h: at(1, 1024, 768)[1] - stackTop }, { at: d('dom_render.mln'), title: '描く', sub: 'DOM を層に描く（dom_render）', rx: 8 });
    k.hit({ x: sx0, y: at(1, 1024, 768)[1] + 2, w: sx1 - sx0, h: stackBottom - at(1, 1024, 768)[1] - 2 }, { at: u('graphics.unsafe.mln'), title: '画素', sub: 'DMA2D で塗り、字を置く', rx: 8, key: 'pixels' });
    // what each step is called, beside the stack
    const lab = (x, y, name, sub, idsAt, anchor) => {
      const w = Math.max(k.textWidth(name, 'ui-tagname'), k.textWidth(sub, 'ui-tagsub')) + 18, r = { x: anchor === 'end' ? x - w : x, y, w, h: 36 };
      return tag(r, name, sub, idsAt);
    };
    if (s) {
      const [rx, ry] = at(top - 1, 1024, 0);
      lab(Math.min(rx + 10, A.x + A.w - 150), ry - 10, '描く', '木を奥から（dom_render）', d('dom_render.mln'));
      const [qx, qy] = at(0, 1024, 0);
      lab(Math.min(qx + 10, A.x + A.w - 150), qy - 6, 'コンポジタ', '1 枚に塗り重ねて出す', u('compositor.unsafe.mln'));
      const [bx, by] = at(0, 0, 768);
      lab(bx - 12, by - 40, '画素', 'DMA2D で塗る', u('graphics.unsafe.mln'), 'end');
    }

    // --- the side: a lens on real glyph pixels, and the settings
    const Sd = L.side;
    const g = k.extras.glyphs;
    const lens = s ? { cx: Sd.x + Sd.w / 2, cy: Sd.y + Sd.w * 0.42, r: Sd.w * 0.36 } : { cx: Sd.x + Sd.h * 0.4, cy: Sd.y + Sd.h * 0.4, r: Sd.h * 0.34 };
    if (g) {
      k.line(lens.cx + lens.r * 0.7, lens.cy + lens.r * 0.7, lens.cx + lens.r * 1.05, lens.cy + lens.r * 1.05, 'ui-handle');
      k.circle(lens.cx, lens.cy, lens.r, 'ui-lens');
      const ch = 'x', src = g.chars[ch];
      if (src) {
        const [, bx, top2, w, h] = src;
        const scale = Math.floor((lens.r * 1.25) / Math.max(w, h + 2));
        const ox2 = lens.cx - (w * scale) / 2, oy2 = lens.cy - (h * scale) / 2;
        k.glyph(ch, ox2 - bx * scale, oy2 - top2 * scale, scale, 'ui-px');
        for (let j = 0; j <= h; j++) k.line(ox2, oy2 + j * scale, ox2 + w * scale, oy2 + j * scale, 'ui-pxgrid');
        for (let i = 0; i <= w; i++) k.line(ox2 + i * scale, oy2, ox2 + i * scale, oy2 + h * scale, 'ui-pxgrid');
      }
      if (s) {
        const ty = lens.cy + lens.r + 30;
        k.text(Sd.x, ty, `${g.face}・${g.px} px の x（本物の画素）`, { cls: 'ui-tagsub', max: Sd.w });
        let wx = Sd.x;
        for (const c of 'MyComputer') wx += k.glyph(c, wx, ty + 6, 1.5);
      } else k.text(lens.cx - lens.r, Sd.y + Sd.h - 2, `${g.face} の x（本物の画素）`, { cls: 'ui-tagsub', max: Sd.w * 0.5 });
    }
    k.hit({ x: lens.cx - lens.r, y: lens.cy - lens.r, w: lens.r * 2, h: lens.r * 2 }, { at: [u('font_sans.mln'), u('font_mono.mln'), u('icons.unsafe.mln')], title: '活字', sub: '字とアイコンの形', rx: lens.r });
    const rules = [['theme.mln', '色'], ['ui_metrics.mln', '寸法'], ['desktop.mln', 'デスクトップ'], ['display_config.unsafe.mln', '画面の設定'], ['config.mln', '設定']];
    const rr = s ? { x: Sd.x, y: Sd.y + Sd.h * 0.62, w: Sd.w, h: Sd.h * 0.38 } : { x: Sd.x + Sd.w * 0.52, y: Sd.y + 34, w: Sd.w * 0.48, h: Sd.h - 34 };
    k.text(rr.x, rr.y - 6, '決まりごと（どこも読む）', { cls: 'ui-tagsub' });
    const rh = rr.h / rules.length;
    rules.forEach(([file, name], i) => tag({ x: rr.x, y: rr.y + i * rh + 2, w: rr.w, h: rh - 4 }, name, file, u(file)));
    if (!s) tag({ x: Sd.x + Sd.w * 0.52, y: Sd.y, w: Sd.w * 0.48, h: 28 }, 'コンポジタ', '', u('compositor.unsafe.mln'));
    void plate;
  },
});

// The apps on the desk: the recorded desktop on a monitor, each window tied by a leader line to a card with its
// source and its size on the disk; beside it, the disk's /bin and /apps listed as a terminal would, with their real
// sizes; under that, one command opened up: the pieces of the linked count program at their real addresses, and the
// small runtime every command is linked with.
SCENE(P('apps'), {
  lead: '記録した本物のデスクトップ（Task Manager を開き、Editor に x を打ったあと）。窓はそのアプリのコードへ。右はシェルのコマンド（user/apps の全部）とアプリ。大きさはディスクの /bin と /apps の記録から（記録の後に足したコマンドには無い）。下は count コマンド 1 本の中身を番地の順に。',
  draw(k) {
    const a = (x) => P('apps', x);
    const desk = (f) => a(`デスクトップのアプリ/${f}`), cmd = (f) => a(`コマンド/${f}`), base = (f) => a(`コマンドの土台/${f}`);
    k.css('apps', `
      .ap-bezel { fill: var(--chip); }
      .ap-stand { fill: color-mix(in srgb, var(--chip) 80%, var(--surface)); }
      .ap-card { fill: var(--surface); stroke: var(--border-strong); }
      .ap-leader { fill: none; stroke: var(--text-2); stroke-width: 1.2; }
      .ap-pin { fill: var(--surface); stroke: var(--text); stroke-width: 1.6; }
      .ap-term { fill: var(--term); }
      .ap-termbar { fill: color-mix(in srgb, var(--term) 75%, var(--text-3)); }
      .ap-tt { font: 600 12px var(--font-mono); fill: var(--term-ink); }
      .ap-th { font: 700 12px var(--font-mono); fill: var(--term-hi); }
      .ap-tdim { font: 500 12px var(--font-mono); fill: color-mix(in srgb, var(--term-ink) 60%, transparent); }
      .ap-bar { fill: color-mix(in srgb, var(--term-hi) 70%, transparent); }
      .ap-bar.app { fill: color-mix(in srgb, var(--l-app) 80%, transparent); }
      .ap-dot { fill: var(--text-3); }
      .ap-seg { stroke: var(--surface); stroke-width: 1.5; }
      .ap-axis { stroke: var(--text-2); stroke-width: 1; }
      .ap-addr { font: 500 9.5px var(--font-mono); fill: var(--text-2); }
      .ap-name { font: 650 12px var(--font-sans); fill: var(--text); }
      .ap-sub { font: 400 10px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
    `);
    Object.assign(FONTS, { 'ap-tt': `600 12px ${FONT_MONO}`, 'ap-th': `700 12px ${FONT_MONO}`, 'ap-tdim': `500 12px ${FONT_MONO}`, 'ap-addr': `500 9.5px ${FONT_MONO}`, 'ap-name': `650 12px ${FONT_SANS}`, 'ap-sub': `400 10px ${FONT_SANS}` });
    k.caption('机の上：記録した画面と、ディスクにある本物の大きさ');
    const s = k.wide;
    const L = s
      ? { mon: k.at(0.015, 0.085, 0.565, 0.67), cards: k.at(0.015, 0.8, 0.565, 0.175), term: k.at(0.605, 0.09, 0.38, 0.555), mbin: k.at(0.605, 0.68, 0.38, 0.295) }
      : { mon: k.at(0.03, 0.085, 0.94, 0.24), cards: k.at(0.03, 0.335, 0.94, 0.125), term: k.at(0.03, 0.47, 0.94, 0.36), mbin: k.at(0.03, 0.845, 0.94, 0.14) };
    const disk = new Map(((k.extras.disk && k.extras.disk.entries) || []).map((e) => [e[0], e]));

    // --- the monitor and the recorded screen
    const Mo = L.mon, standH = Mo.h * 0.12;
    const sc = Math.min((Mo.w - 24) / 1024, (Mo.h - standH - 24) / 768);
    const scr = { x: Mo.x + (Mo.w - 1024 * sc) / 2, y: Mo.y + 12, w: 1024 * sc, h: 768 * sc };
    k.rect({ x: scr.x - 12, y: scr.y - 12, w: scr.w + 24, h: scr.h + 24 }, 'ap-bezel', 10);
    const neck = { x: scr.x + scr.w / 2, y: scr.y + scr.h + 12 };
    k.path(`M${neck.x - 18},${neck.y} L${neck.x + 18},${neck.y} L${neck.x + 26},${neck.y + standH - 8} L${neck.x - 26},${neck.y + standH - 8} Z`, 'ap-stand');
    k.rect({ x: neck.x - scr.w * 0.18, y: neck.y + standH - 9, w: scr.w * 0.36, h: 7 }, 'ap-stand', 3.5);
    k.image(k.picture('desktop.png'), scr);
    const file = { Editor: 'editor.dom.mln', Terminal: 'terminal.dom.mln', 'Task Manager': 'tasks.dom.mln' };
    const onDisk = { Editor: '/apps/editor', Terminal: '/apps/terminal', 'Task Manager': '/apps/tasks', Files: '/apps/files' };
    const wins = ((DATA.desktop && DATA.desktop.windows) || []).filter((w) => file[w[0]]);
    wins.sort((x, y) => (x[0] === 'Editor') - (y[0] === 'Editor'));
    const rects = wins.map(([name, , x, y, w, hh]) => ({ name, x: scr.x + x * sc, y: scr.y + y * sc, w: w * sc, h: hh * sc }));
    const inside = (p, r) => p[0] > r.x && p[0] < r.x + r.w && p[1] > r.y && p[1] < r.y + r.h;
    // a point of each window that no window in front of it covers, nearest its centre
    const pins = rects.map((r, i) => {
      const front = rects.slice(i + 1);
      let best = null, bd = Infinity;
      for (let gx = 0.08; gx < 0.95; gx += 0.06) for (let gy = 0.1; gy < 0.95; gy += 0.06) {
        const p = [r.x + r.w * gx, r.y + r.h * gy];
        if (front.some((f) => inside(p, f))) continue;
        const dd = Math.hypot(gx - 0.5, gy - 0.45);
        if (dd < bd) { bd = dd; best = p; }
      }
      return best || [r.x + 8, r.y + 8];
    });
    rects.forEach((r) => k.hit(r, { at: desk(file[r.name]), title: r.name, sub: file[r.name], rx: 3 }));
    // the cards under the monitor, in the order the windows stand from left to right
    const names = [...rects.map((r) => r.name), 'Files'];
    const order = names.map((nm, i) => [nm, i < pins.length ? pins[i][0] : Infinity]).sort((x, y) => x[1] - y[1]).map(([nm]) => nm);
    const C = L.cards, cw = (C.w - 3 * 10) / 4;
    order.forEach((nm, j) => {
      const r = { x: C.x + j * (cw + 10), y: C.y + (s ? 18 : 10), w: cw, h: Math.min(C.h - (s ? 18 : 10), 74) };
      k.rect(r, 'ap-card', 6);
      const f = nm === 'Files' ? 'files.dom.mln' : file[nm], e = disk.get(onDisk[nm]);
      k.text(r.x + 9, r.y + 17, nm === 'Files' ? 'Files（閉じている）' : nm, { cls: 'ap-name', max: r.w - 14 });
      if (r.h > 36) k.text(r.x + 9, r.y + 31, f, { cls: 'ap-addr', max: r.w - 14 });
      if (r.h > 50) k.text(r.x + 9, r.y + 45, `${k.say(k.v(desk(f)))}`, { cls: 'ap-sub', max: r.w - 14 });
      if (r.h > 64 && e) k.text(r.x + 9, r.y + 59, `${onDisk[nm]} ${KB(e[3])}`, { cls: 'ap-sub', max: r.w - 14 });
      k.hit(r, { at: desk(f), title: nm, sub: f, rx: 6 });
      const i = rects.findIndex((x) => x.name === nm);
      if (i >= 0) {
        const p = pins[i], top = [r.x + r.w / 2, r.y];
        k.path(`M${top[0]},${top[1]} C${top[0]},${top[1] - 30} ${p[0]},${p[1] + 50} ${p[0]},${p[1]}`, 'ap-leader');
        k.circle(p[0], p[1], 4, 'ap-pin');
      }
    });

    // --- the disk's /bin and /apps, as a terminal lists them
    const Tm = L.term;
    k.rect(Tm, 'ap-term', 8);
    k.rect({ x: Tm.x, y: Tm.y, w: Tm.w, h: 22 }, 'ap-termbar', 8);
    k.rect({ x: Tm.x, y: Tm.y + 14, w: Tm.w, h: 8 }, 'ap-termbar', 0);
    for (let i = 0; i < 3; i++) k.circle(Tm.x + 12 + i * 12, Tm.y + 11, 3.5, 'ap-dot');
    k.text(Tm.x + Tm.w / 2, Tm.y + 15, 'disk.img の /bin と /apps（記録）', { cls: 'ap-tdim', anchor: 'middle', max: Tm.w - 70 });
    // the shell's commands are the programs in user/apps, listed as ls lists them; those the disk recording does not
    // have came after it
    const cmds = k.kids(a('コマンド')).filter((n) => n.kind === 'file' && n.name.endsWith('.mln')).map((n) => n.name.replace(/\.mln$/, '')).sort();
    const late = cmds.filter((c) => disk.size && !disk.has(`/bin/${c}`));
    const appsList = [['editor', 'Editor', 'editor.dom.mln'], ['files', 'Files', 'files.dom.mln'], ['tasks', 'Task Manager', 'tasks.dom.mln'], ['terminal', 'Terminal', 'terminal.dom.mln']];
    const rest = [...disk.values()].filter((e) => !e[1] && e[0].split('/').length === 2);
    const kern = k.extras.disk && k.extras.disk.kernel;
    const rowsT = [['head', '/bin（シェルのコマンド）'], ...cmds.map((c) => ['bin', c]), ...(late.length ? [['note', `# ${late.join('・')} はディスクの記録より後に足した`]] : []),
      ['head', '/apps（デスクトップのアプリ）'], ...appsList.map((x) => ['app', x]),
      ...(s ? [['head', '/（ほか）'], ...rest.map((e) => ['file', e]), ...(kern ? [['note', [`カーネル：ファイルでなく、ブロック ${kern.block}〜 の ${kern.blocks} 個（記録）`, `カーネル：ブロック ${kern.block}〜 の ${kern.blocks} 個（記録）`]]] : [])] : [])];
    const ta = { x: Tm.x + 12, y: Tm.y + 30, w: Tm.w - 24, h: Tm.h - 38 };
    const rh = Math.min(20, ta.h / rowsT.length);
    const maxSize = Math.max(...[...disk.values()].map((e) => e[3]));
    rowsT.forEach(([kind, x], i) => {
      const y = ta.y + i * rh + rh * 0.72;
      if (kind === 'head') { k.text(ta.x, y, x, { cls: 'ap-th', max: ta.w }); return; }
      if (kind === 'note') { k.text(ta.x, y, [].concat(x).find((t) => k.textWidth(t, 'ap-tdim') <= ta.w) || [].concat(x).pop(), { cls: 'ap-tdim', max: ta.w }); return; }
      if (kind === 'file') { k.text(ta.x + 8, y, fmt.format(x[3]).padStart(8, ' '), { cls: 'ap-tdim' }); k.text(ta.x + 8 + k.textWidth('00,000,000', 'ap-tdim') + 4, y, x[0].slice(1), { cls: 'ap-tt' }); return; }
      const name = kind === 'bin' ? x : x[0], e = disk.get(kind === 'bin' ? `/bin/${x}` : `/apps/${x[0]}`);
      const size = e ? e[3] : 0;
      const sizeStr = size ? fmt.format(size).padStart(8, ' ') : '       -';
      k.text(ta.x + 8, y, sizeStr, { cls: 'ap-tdim' });
      const nameX = ta.x + 8 + k.textWidth('00,000,000', 'ap-tdim') + 4;
      k.text(nameX, y, name, { cls: 'ap-tt' });
      const barX = nameX + k.textWidth('terminal_', 'ap-tt') + 6, barW = ta.x + ta.w - barX;
      if (barW > 20 && size) k.rect({ x: barX, y: y - rh * 0.5, w: Math.max(1.5, (barW * size) / maxSize), h: rh * 0.42 }, kind === 'bin' ? 'ap-bar' : 'ap-bar app', 1.5);
      k.hit({ x: ta.x, y: ta.y + i * rh, w: ta.w, h: rh }, { at: kind === 'bin' ? cmd(`${x}.mln`) : desk(x[2]), title: kind === 'bin' ? x : x[1], sub: size ? `${KB(size)}（ディスクの .mbin）` : 'ディスクの記録より後に足したコマンド', rx: 3 });
    });

    // --- one command opened up: count's pieces at their addresses
    const Mb = L.mbin, lay = k.extras.compile && k.extras.compile.layout;
    k.text(Mb.x, Mb.y + 12, s ? 'count を開くと：番地の順に（リンクした本物）' : 'count の中身（本物）', { cls: 'ap-name', max: Mb.w });
    if (lay) {
      const parts = [['入口', lay.base, lay.entry[0], 'start'], ['main', lay.main[0], lay.main[1] - lay.main[0], 'main'],
        ...lay.callees.map(([nm, at, size]) => [nm.replace(/^ulib_/, ''), at, size, 'ulib'])];
      const end = Math.max(...parts.map(([, at, size]) => at + size));
      const span = end - lay.base;
      const bar = { x: Mb.x, y: Mb.y + 30, w: Mb.w, h: Math.min(26, Mb.h * 0.22) };
      const X = (addr) => bar.x + (bar.w * (addr - lay.base)) / span;
      const cls = { start: 'l-other', main: 'l-app', ulib: 'l-lib' };
      k.rect(bar, 'ap-card', 3);
      parts.forEach(([nm, at, size, kind]) => k.rect({ x: X(at), y: bar.y, w: Math.max(2, X(at + size) - X(at)), h: bar.h }, `solid ap-seg ${cls[kind]}`, 2));
      k.text(bar.x, bar.y + bar.h + 12, `0x${lay.base.toString(16)}`, { cls: 'ap-addr' });
      if (s) k.text(bar.x + bar.w / 2, bar.y + bar.h + 12, '白：main から呼ばれない部分', { cls: 'ap-sub', anchor: 'middle' });
      k.text(bar.x + bar.w, bar.y + bar.h + 12, `0x${end.toString(16)}`, { cls: 'ap-addr', anchor: 'end' });
      // the three foundations, as the pieces they make
      const fy = bar.y + bar.h + 22, fh = Mb.y + Mb.h - fy;
      const legend = [['start.masm', '入口：main を呼び、EXIT で終わる', base('start.masm'), 'l-other', lay.entry[0]],
        ['count.mln', `main：${KB(lay.main[1] - lay.main[0])}`, cmd('count.mln'), 'l-app', lay.main[1] - lay.main[0]],
        ['ulib', `道具：${lay.callees.map(([nm]) => nm.replace(/^ulib_/, '')).join('・')}`, base('ulib.unsafe.mln'), 'l-lib', lay.callees.reduce((x, c) => x + c[2], 0)],
        ['sys.masm', 'OS_CALL の口', base('sys.masm'), 'l-other', null]];
      const lw = Mb.w / (s ? 2 : 2), lh2 = fh / 2;
      legend.forEach(([nm, sub, id, c2, bytes], i) => {
        const r = { x: Mb.x + (i % 2) * lw, y: fy + Math.floor(i / 2) * lh2, w: lw - 8, h: lh2 - 4 };
        k.rect({ x: r.x, y: r.y + 4, w: 10, h: 10 }, `solid ${c2}`, 2);
        k.text(r.x + 16, r.y + 13, `${nm}${bytes ? ` ${fmt.format(bytes)} B` : ''}`, { cls: 'ap-addr', max: r.w - 18 });
        if (r.h > 26) k.text(r.x + 16, r.y + 26, sub, { cls: 'ap-sub', max: r.w - 18 });
        k.hit(r, { at: id, title: nm, sub, rx: 4 });
      });
    }
  },
});

// MyStdLib: a tool shelf. Each tool is as wide as the number of files that import it, carries a dot for each
// layer that uses it, and the ones nothing but tests use stand at the end, drawn as outlines.
const LAYER_OF_PART = { apps: 'app', sdk: 'lib', os: 'os', kernel: 'kernel', std: 'lib', contracts: 'other', test: 'other' };
// MyStdLib as a periodic table. A column is a family (a folder), a tile is an element (a file): its symbol, its
// number in the order of use (1 is the most imported), how many files import it, and the layers that do, written
// as letters. Elements nothing but tests use are drawn as outlines; the four single families sit apart below, the
// way the table sets its two rows apart.
SCENE(P('std'), {
  lead: 'どの層も使う標準ライブラリを、元素の周期表として。縦の列がフォルダ、1 マスが 1 ファイル。左上の番号は使われる順位、右上は import しているファイルの数、下の文字は使っている層。いちばん多いのは Option と Result。点線のマスはテストのほか使われていない。',
  draw(k) {
    const std = P('std');
    k.css('std', `
      .pt-tile { fill: color-mix(in srgb, var(--k) 16%, var(--surface)); stroke: color-mix(in srgb, var(--k) 55%, var(--border-strong)); stroke-width: 1; }
      .pt-tile.unused { fill: var(--surface); stroke: var(--text-3); stroke-dasharray: 4 3; }
      .pt-sym { font: 700 22px var(--font-sans); fill: var(--text); }
      .pt-sym.small { font: 700 16px var(--font-sans); }
      .pt-sym.unused { fill: var(--text-3); }
      .pt-z { font: 500 12px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .pt-n { font: 700 12px var(--font-sans); fill: var(--text); font-variant-numeric: tabular-nums; }
      .pt-name { font: 500 12px var(--font-mono); fill: var(--text-2); }
      .pt-shell { font: 700 9px var(--font-mono); fill: var(--text); }
      .pt-shell.off { fill: color-mix(in srgb, var(--text-3) 45%, transparent); }
      .pt-fam { font: 650 11px var(--font-sans); fill: var(--text); }
      .pt-famdir { font: 500 9.5px var(--font-mono); fill: var(--text-2); }
      .pt-band { fill: var(--k); }
      .pt-key { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.2; }
      .pt-note { font: 400 10px var(--font-sans); fill: var(--text-2); }
      .pt-lead { stroke: var(--text-3); stroke-width: 0.8; }
    `);
    Object.assign(FONTS, { 'pt-z': `500 12px ${FONT_SANS}`, 'pt-n': `700 12px ${FONT_SANS}`, 'pt-name': `500 12px ${FONT_MONO}`, 'pt-fam': `650 11px ${FONT_SANS}`, 'pt-famdir': `500 9.5px ${FONT_MONO}`, 'pt-note': `400 10px ${FONT_SANS}` });
    k.caption('周期表：列はフォルダ、マスはファイル。番号は使われる順、右上は import するファイルの数');
    const s = k.wide;
    const fams = [
      ['core', '型の基本', 'l-lib', [['option.mln', 'Op'], ['result.mln', 'Re'], ['address.mln', 'Ad'], ['iter.mln', 'It'], ['describe.mln', 'Ds'], ['drop.mln', 'Dr'], ['convert.mln', 'Cv'], ['int32.mln', 'In'], ['cmp.mln', 'Cm'], ['hash.unsafe.mln', 'Hs'], ['result_take.unsafe.mln', 'Rt']]],
      ['text', '文字', 'g-see', [['str.unsafe.mln', 'St'], ['text.unsafe.mln', 'Tx'], ['ascii.mln', 'As'], ['bytes.unsafe.mln', 'By'], ['string.unsafe.mln', 'Sg']]],
      ['memory', 'メモリ', 'l-kernel', [['blob.unsafe.mln', 'Bl'], ['allocator.mln', 'Al'], ['slice.unsafe.mln', 'Sl'], ['section.unsafe.mln', 'Sc'], ['arena.unsafe.mln', 'Ar']]],
      ['collections', '入れ物', 'l-os', [['ringbuf.unsafe.mln', 'Rb'], ['bitset.unsafe.mln', 'Bs'], ['hashmap.unsafe.mln', 'Hm'], ['vec.unsafe.mln', 'Vc'], ['intrusive_list.unsafe.mln', 'Il']]],
      ['hosted', 'アプリ用', 'l-app', [['process.unsafe.mln', 'Pr'], ['fs.unsafe.mln', 'Fs'], ['net.unsafe.mln', 'Nt'], ['thread.unsafe.mln', 'Th'], ['log.unsafe.mln', 'Lg']]],
      ['sync', '待ち合わせ', 'g-make', [['mutex.mln', 'Mx'], ['atomic.unsafe.mln', 'At'], ['condvar.mln', 'Cd'], ['futex.unsafe.mln', 'Fx']]],
      ['platform/myos', 'OS への入口', 'l-emu', [['syscall.masm', 'Sy'], ['service.unsafe.mln', 'Sv'], ['atomic.masm', 'Am']]],
    ];
    const apart = [['format', '形式', 'l-other', [['mbin.mln', 'Mb']]], ['meta', '注釈', 'l-other', [['annotations.unsafe.mln', 'An']]],
      ['debug', '調べる', 'l-other', [['error_trace.unsafe.mln', 'Et']]], ['testing', 'テスト', 'l-other', [['assert.unsafe.mln', 'Ae']]]];
    if (k.live) {
      const listed = new Set([...fams, ...apart].flatMap(([dir, , , files]) => files.map(([f]) => idOf(std, dir, f))));
      for (const n of filesUnder(byId.get(std) || { c: [] })) if (!listed.has(n.id)) console.warn(`全体の地図: 周期表に ${n.id} のマスが無い`);
    }
    const all2 = [...fams, ...apart].flatMap(([dir, , cls, files]) => files.map(([f, sym]) => {
      const id = idOf(std, dir, f), n = byId.get(id);
      return { dir, f, sym, cls, id, u: (n && n.u) || 0, ub: (n && n.ub) || {} };
    }));
    // the order of use, 1 for the most imported; in each family the most used first
    [...all2].sort((x, y) => y.u - x.u || x.f.localeCompare(y.f)).forEach((e, i) => { e.z = i + 1; });
    const zOf = (dir, f) => (all2.find((e) => e.dir === dir && e.f === f) || {}).z || 99;
    for (const fam of fams) fam[3].sort((x, y) => zOf(fam[0], x[0]) - zOf(fam[0], y[0]));
    const el = new Map(all2.map((e) => [`${e.dir}/${e.f}`, e]));
    // the layers that use it, always in the same places: Apps, Sdk, Os, Kernel, Contracts
    const SHELLS = [['apps', 'A'], ['sdk', 'S'], ['os', 'O'], ['kernel', 'K'], ['contracts', 'C']];
    const tile = (r, e) => {
      const used = e.u > 0;
      k.rect(r, `pt-tile ${e.cls}${used ? '' : ' unused'}`, 4);
      // a tile high enough has its file's name and the layers under its symbol; the symbol is large where there is room
      const big = r.h > 66, large = r.h >= 76, nameY = r.y + r.h - 17;
      k.text(r.x + 5, r.y + 14, String(e.z), { cls: 'pt-z' });
      if (used) k.text(r.x + r.w - 5, r.y + 14, String(e.u), { cls: 'pt-n', anchor: 'end' });
      k.text(r.x + r.w / 2, big ? Math.min(r.y + r.h * 0.5 + 4, nameY - 13) : r.y + r.h * 0.5 + 6, e.sym, { cls: `pt-sym${large ? '' : ' small'}${used ? '' : ' unused'}`, anchor: 'middle' });
      if (big) k.text(r.x + r.w / 2, nameY, e.f.replace(/(\.unsafe)?\.(mln|masm)$/, e.f.endsWith('.masm') ? '.masm' : ''), { cls: 'pt-name', anchor: 'middle', max: r.w - 6 });
      if (big) SHELLS.forEach(([part, letter], j) => k.text(r.x + r.w / 2 + (j - 2) * 10, r.y + r.h - 4, letter, { cls: `pt-shell${e.ub[part] ? '' : ' off'}`, anchor: 'middle' }));
      k.hit(r, { at: e.id, title: e.f.replace(/(\.unsafe)?\.(mln|masm)$/, ''), sub: used ? `${e.u} ファイルが使う` : 'テストのほか使われない', rx: 4 });
    };
    if (s) {
      // the main block: core takes two columns, the others one; tiles hang from the top of each column
      const cols = [];
      fams.forEach(([dir, name, cls, files]) => {
        if (files.length > 6) { cols.push([dir, name, cls, files.slice(0, 6), true]); cols.push([dir, '', cls, files.slice(6), false]); }
        else cols.push([dir, name, cls, files, true]);
      });
      const area = k.at(0.02, 0.145, 0.96, 0.6);
      const gapX = 6, tw = (area.w - gapX * (cols.length - 1)) / cols.length, th = Math.min(84, (area.h - 5 * 5) / 6);
      cols.forEach(([dir, name, cls, files, head], c) => {
        const x = area.x + c * (tw + gapX);
        if (head) {
          k.rect({ x, y: area.y - 24, w: (cols[c + 1] && !cols[c + 1][4] ? tw * 2 + gapX : tw), h: 3 }, `pt-band ${cls}`, 1.5);
          k.text(x, area.y - 30, name, { cls: 'pt-fam' });
          k.text(x + k.textWidth(name, 'pt-fam') + 6, area.y - 30, dir, { cls: 'pt-famdir', max: tw * (dir === 'core' ? 2 : 1) - k.textWidth(name, 'pt-fam') - 6 });
        }
        files.forEach(([f], i) => tile({ x, y: area.y + i * (th + 5), w: tw, h: th }, el.get(`${dir}/${f}`)));
      });
      // the families set apart, and the key
      const low = k.at(0.02, 0.79, 0.96, 0.185);
      const lw = (area.w - gapX * (cols.length - 1)) / cols.length;
      k.text(low.x, low.y - 6, 'ひとつだけの族', { cls: 'pt-fam' });
      apart.forEach(([dir, name, cls, files], i) => {
        const x = low.x + i * (lw + gapX);
        const e = el.get(`${dir}/${files[0][0]}`);
        tile({ x, y: low.y + 14, w: lw, h: Math.min(th, low.h - 16) }, e);
        k.text(x, low.y + 10, `${name} ${dir}`, { cls: 'pt-famdir', max: lw });
      });
      // the key: how to read a tile, on the example of the most used one
      const kx = low.x + 4 * (lw + gapX) + 30, key = { x: kx + 140, y: low.y + 8, w: lw * 1.2, h: low.h - 10 };
      const ex = all2.find((e) => e.z === 1);
      k.rect({ x: key.x - 6, y: key.y - 6, w: key.w + 12, h: key.h + 12 }, 'pt-key', 6);
      tile(key, ex);
      const notes = [[key.y + 12, '使われる順位', key.x + 8], [key.y + 12, 'import するファイルの数', key.x + key.w - 8], [key.y + key.h * 0.5, '記号', key.x + key.w * 0.3],
        [key.y + key.h - 17, 'ファイル', key.x + key.w * 0.3], [key.y + key.h - 4, '使う層 A アプリ・S SDK・O OS・K カーネル・C 決まり', key.x + key.w * 0.15]];
      notes.forEach(([y, text, from], i) => {
        const tx = i === 1 ? key.x + key.w + 18 : kx + 128;
        k.line(from, y - 3, i === 1 ? tx - 4 : tx + 4, y - 3, 'pt-lead');
        k.text(i === 1 ? tx : tx, y, text, { cls: 'pt-note', anchor: i === 1 ? 'start' : 'end', max: i === 1 ? W - tx - 10 : 260 });
      });
    } else {
      // tall: each family a run of tiles, four to a row
      const area = k.at(0.03, 0.1, 0.94, 0.88);
      const perRow = 4, gap = 5, tw = (area.w - gap * (perRow - 1)) / perRow;
      const groups = [...fams, ...apart.length ? [['ほか', 'ひとつだけの族', 'l-other', apart.map(([dir, , , files]) => [`${dir}/${files[0][0]}`, files[0][1]])]] : []];
      const rows = groups.reduce((n, [, , , files]) => n + Math.ceil(files.length / perRow), 0);
      const th = Math.min(58, (area.h - groups.length * 16 - rows * gap) / rows);
      let y = area.y;
      groups.forEach(([dir, name, cls, files]) => {
        k.text(area.x, y + 11, name, { cls: 'pt-fam' });
        k.text(area.x + k.textWidth(name, 'pt-fam') + 6, y + 11, dir === 'ほか' ? '' : dir, { cls: 'pt-famdir' });
        y += 16;
        files.forEach(([f], i) => {
          const key = dir === 'ほか' ? f : `${dir}/${f}`;
          tile({ x: area.x + (i % perRow) * (tw + gap), y: y + Math.floor(i / perRow) * (th + gap), w: tw, h: th }, el.get(key));
        });
        y += Math.ceil(files.length / perRow) * (th + gap);
      });
    }
  },
});

// The contracts as a map of three countries that meet at one point: the apps and the SDK, MyOS, and the kernel.
// Every contract is a checkpoint on the border between the countries that import it: on the tripoint when all three
// do, inside a country when only one does, and on an island off the coast when only MyStdLib does. The numbers by
// each checkpoint are how many files on each side import it.
SCENE(P('contracts'), {
  lead: '決まりは、層と層の国境に立つ関所。3 つの国（アプリと SDK、OS、カーネル）が 1 点で接し、決まりは import している国どうしの境に立つ。3 国が使うものは三国の境、1 国だけのものはその国の中、MyStdLib だけのものは沖の島に。数字はその側で import しているファイルの数。',
  draw(k) {
    const c = P('contracts');
    k.css('contracts', `
      .mp-sea { fill: var(--sea); }
      .mp-wave { fill: none; stroke: var(--sea-line); stroke-width: 1; }
      .mp-land { fill: color-mix(in srgb, var(--k) 20%, var(--surface)); stroke: none; }
      .mp-coast { fill: none; stroke: var(--text-2); stroke-width: 1.6; stroke-linejoin: round; }
      .mp-coast2 { fill: none; stroke: var(--sea-line); stroke-width: 5; stroke-linejoin: round; opacity: 0.8; }
      .mp-border { fill: none; stroke: var(--border-line); stroke-width: 1.8; stroke-dasharray: 9 4 2 4; stroke-linejoin: round; }
      .mp-country { font: 700 15px var(--font-sans); fill: color-mix(in srgb, var(--k) 70%, var(--text)); letter-spacing: 0.35em; }
      .mp-post { fill: var(--surface); stroke: var(--text); stroke-width: 1.4; }
      .mp-bar { stroke: var(--text); stroke-width: 1.4; }
      .mp-name { font: 650 12px var(--font-mono); fill: var(--text); paint-order: stroke; stroke: var(--surface); stroke-width: 3.5px; stroke-linejoin: round; }
      .mp-count { font: 500 12px var(--font-sans); fill: var(--text-2); paint-order: stroke; stroke: var(--surface); stroke-width: 3px; stroke-linejoin: round; font-variant-numeric: tabular-nums; }
      .mp-tri { fill: var(--text); }
      .mp-ring { fill: none; stroke: var(--text-2); stroke-width: 1; stroke-dasharray: 2 3; }
      .mp-island { fill: color-mix(in srgb, var(--l-lib) 22%, var(--surface)); stroke: var(--text-2); stroke-width: 1.3; }
      .mp-note { font: 400 10.5px var(--font-sans); fill: var(--text-2); }
      .mp-compass { fill: none; stroke: var(--text-2); stroke-width: 1; }
      .mp-compassn { font: 700 10px var(--font-sans); fill: var(--text-2); }
    `);
    Object.assign(FONTS, { 'mp-name': `650 12px ${FONT_MONO}`, 'mp-count': `500 12px ${FONT_SANS}`, 'mp-country': `700 15px ${FONT_SANS}`, 'mp-note': `400 10.5px ${FONT_SANS}` });
    k.caption('国境の地図：決まりは、それを使う国どうしの境に立つ関所');
    const s = k.wide;
    const A = s ? k.at(0.015, 0.085, 0.97, 0.895) : k.at(0.03, 0.085, 0.94, 0.9);
    const P2 = ([x, y]) => [A.x + x * A.w, A.y + y * A.h];
    k.rect(A, 'mp-sea', 10);
    // a few waves on the sea
    for (let i = 0; i < 14; i++) {
      const [x, y] = P2([[0.03, 0.95], [0.97, 0.06], [0.97, 0.95], [0.03, 0.05], [0.6, 0.98], [0.3, 0.02], [0.99, 0.45], [0.015, 0.5], [0.8, 0.985], [0.15, 0.97], [0.7, 0.02], [0.985, 0.8], [0.01, 0.85], [0.45, 0.985]][i]);
      k.path(`M${x - 9},${y} q4.5,-4 9,0 t9,0`, 'mp-wave');
    }
    // the continent, with the three borders' ends among its points (3: north, 10: east, 16: west)
    const coast = [[0.08, 0.13], [0.2, 0.07], [0.36, 0.1], [0.5, 0.06], [0.64, 0.09], [0.8, 0.06], [0.93, 0.15], [0.95, 0.31], [0.89, 0.43], [0.94, 0.56], [0.9, 0.7],
      [0.8, 0.8], [0.67, 0.86], [0.52, 0.93], [0.36, 0.9], [0.22, 0.85], [0.1, 0.72], [0.05, 0.57], [0.09, 0.43], [0.04, 0.28]];
    const T0 = [0.5, 0.48];
    const bAO = [T0, [0.46, 0.37], [0.53, 0.26], [0.48, 0.16], [0.5, 0.06]];
    const bOK = [T0, [0.61, 0.54], [0.71, 0.57], [0.81, 0.65], [0.9, 0.7]];
    const bAK = [T0, [0.4, 0.57], [0.29, 0.6], [0.19, 0.67], [0.1, 0.72]];
    // a smooth line through points (Catmull-Rom as cubic Béziers)
    const smooth = (pts, closed) => {
      const q = pts.map(P2), n = q.length;
      let d = `M${q[0][0]},${q[0][1]}`;
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const p0 = q[(i - 1 + n) % n], p1 = q[i], p2 = q[(i + 1) % n], p3 = q[(i + 2) % n];
        const a0 = closed || i > 0 ? p0 : p1, a3 = closed || i + 2 < n ? p3 : p2;
        d += ` C${p1[0] + (p2[0] - a0[0]) / 6},${p1[1] + (p2[1] - a0[1]) / 6} ${p2[0] - (a3[0] - p1[0]) / 6},${p2[1] - (a3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
      }
      return closed ? `${d} Z` : d;
    };
    // a stretch of the coast, pushed out to sea so the clip to the smooth coast leaves no gap
    const ring = (from, to) => { const out = []; for (let i = from; ; i = (i + 1) % coast.length) { const [x, y] = coast[i]; out.push([0.5 + (x - 0.5) * 1.18, 0.5 + (y - 0.5) * 1.18]); if (i === to) break; } return out; };
    const region = (pts) => `M${pts.map((p) => P2(p).join(',')).join(' L')} Z`;
    // the countries: the kernel's land is the whole continent; the other two lie over it
    k.path(smooth(coast, true), 'mp-coast2');
    k.path(smooth(coast, true), 'mp-land l-kernel');
    const regA = [...bAK, ...ring(16, 3), ...[...bAO].reverse().slice(1)];
    const regO = [...bAO, ...ring(3, 10), ...[...bOK].reverse().slice(1)];
    const clip = k.uid('coast');
    k.el('path', { d: smooth(coast, true) }, k.el('clipPath', { id: clip }, k.el('defs', {})));
    k.el('path', { d: region(regA), class: 'mp-land l-app', 'clip-path': `url(#${clip})` });
    k.el('path', { d: region(regO), class: 'mp-land l-os', 'clip-path': `url(#${clip})` });
    k.path(smooth(coast, true), 'mp-coast');
    for (const b of [bAO, bOK, bAK]) k.path(smooth(b, false), 'mp-border');
    const name = (at, text, cls) => { const [x, y] = P2(at); k.text(x, y, text, { cls: `mp-country ${cls}`, anchor: 'middle' }); };
    // (tall, the apps' country is named on two lines in its open west, clear of the border's labels)
    if (s) name([0.27, 0.3], 'アプリと SDK', 'l-app');
    else { name([0.17, 0.29], 'アプリ', 'l-app'); name([0.17, 0.325], 'SDK', 'l-app'); }
    name(s ? [0.74, 0.27] : [0.82, 0.2], 'OS', 'l-os');
    name(s ? [0.5, 0.8] : [0.5, 0.8], 'カーネル', 'l-kernel');
    // where each contract stands, from who imports it
    const groups = [['myapp', ['lifecycle', 'message', 'ui']], ['ui', ['widget', 'icon']], ['input', ['keyboard', 'pointer']], ['io', ['fs']],
      ['myos', ['services', 'syscall', 'process-args', 'fs-args', 'net-args']], ['process', ['control', 'spawn', 'thread', 'loader']], ['sync', ['futex']]];
    // a contract file no group lists would stand nowhere on the map: say so
    if (k.live) {
      const listed = new Set(groups.flatMap(([dir, names]) => names.map((nm) => idOf(c, dir, `${nm}.contract.mln`))));
      for (const n of filesUnder(byId.get(c) || { c: [] })) if (!listed.has(n.id)) console.warn(`全体の地図: 国境の地図に ${n.id} の関所が無い`);
    }
    const oscalls = F('contracts.oscalls') || {};
    const posts = groups.flatMap(([dir, names]) => names.map((nm) => {
      const id = idOf(c, dir, `${nm}.contract.mln`), n = byId.get(id), ub = (n && n.ub) || {};
      const side = { A: (ub.apps || 0) + (ub.sdk || 0), O: ub.os || 0, K: ub.kernel || 0 };
      return { dir, nm, id, ub, side, key: ['A', 'O', 'K'].filter((x) => side[x]).join(''), calls: oscalls[`${dir}/${nm}.contract.mln`] || [] };
    }));
    const along = (b, f) => {   // a point a fraction of the way along a border, and the direction across it
      const q = b.map(P2), lens = q.slice(1).map((p, i) => Math.hypot(p[0] - q[i][0], p[1] - q[i][1])), total = lens.reduce((x, y) => x + y, 0);
      let at = f * total, i = 0;
      while (i < lens.length - 1 && at > lens[i]) { at -= lens[i]; i++; }
      const t = at / lens[i], p = [q[i][0] + (q[i + 1][0] - q[i][0]) * t, q[i][1] + (q[i + 1][1] - q[i][1]) * t];
      const dx = (q[i + 1][0] - q[i][0]) / lens[i], dy = (q[i + 1][1] - q[i][1]) / lens[i];
      return [p, [-dy, dx]];
    };
    const post = (p, e, labelAt, anchor) => {
      k.rect({ x: p[0] - 5, y: p[1] - 5, w: 10, h: 10 }, 'mp-post', 2);
      k.line(p[0] - 4, p[1], p[0] + 4, p[1], 'mp-bar');
      const counts = ['A', 'O', 'K'].filter((x) => e.side[x]).map((x) => `${x}${e.side[x]}`).join(' ') + (e.ub.std ? ` Std${e.ub.std}` : '');
      const lx = labelAt[0], ly = labelAt[1];
      k.text(lx, ly, e.nm, { cls: 'mp-name', anchor });
      k.text(lx, ly + 14, counts, { cls: 'mp-count', anchor });
      const w = Math.max(k.textWidth(e.nm, 'mp-name'), k.textWidth(counts, 'mp-count'));
      const bx = anchor === 'end' ? lx - w : anchor === 'middle' ? lx - w / 2 : lx;
      const x0 = Math.min(bx, p[0] - 7), x1 = Math.max(bx + w, p[0] + 7), y0 = Math.min(ly - 11, p[1] - 7), y1 = Math.max(ly + 17, p[1] + 7);
      const calls = e.calls.length ? `・OS_CALL の書式 ${e.calls.length}（${e.calls[0][1]}〜${e.calls[e.calls.length - 1][1]}）` : '';
      k.hit({ x: x0 - 3, y: y0 - 2, w: x1 - x0 + 6, h: y1 - y0 + 4 }, { at: e.id, title: `${e.dir}/${e.nm}`, sub: `使う側 ${counts}${calls}`, rx: 4 });
    };
    const on = (key) => posts.filter((e) => e.key === key);
    // the A–O border: spread from the tripoint to the north coast, labels on alternate sides (tall, the last one kept
    // further from the coast, where the continent narrows)
    const ao = on('AO'), [aoFrom, aoSpan] = s ? [0.18, 0.78] : [0.15, 0.72];
    ao.forEach((e, i) => {
      const [p, nrm] = along(bAO, aoFrom + (i + 0.5) * (aoSpan / ao.length));
      const sideSign = i % 2 === 0 ? -1 : 1;
      // (a label on the left a little higher, so that its counts clear the next label on the right where the border turns)
      post(p, e, [p[0] + sideSign * 12, p[1] + (sideSign < 0 ? -1 : 4)], sideSign < 0 ? 'end' : 'start');
      void nrm;
    });
    // the other two borders
    for (const [key, b] of [['OK', bOK], ['AK', bAK]]) on(key).forEach((e, i, arr) => { const [p] = along(b, 0.45 + (i * 0.3) / Math.max(1, arr.length)); post(p, e, [p[0], p[1] + 20], 'middle'); });
    // the tripoint, and the contracts all three countries import, round it
    const tp = P2(T0), tri = on('AOK'), rr = s ? 42 : 34;
    k.circle(tp[0], tp[1], rr, 'mp-ring');
    k.path(`M${tp[0]},${tp[1] - 5} L${tp[0] + 5},${tp[1] + 4} L${tp[0] - 5},${tp[1] + 4} Z`, 'mp-tri');
    tri.forEach((e, i) => {
      const a = -Math.PI * 0.75 + (i / tri.length) * Math.PI * 2;
      const p = [tp[0] + Math.cos(a) * rr, tp[1] + Math.sin(a) * rr];
      const right = Math.cos(a) >= 0;
      post(p, e, [p[0] + (right ? 12 : -12), p[1] + (Math.sin(a) > 0 ? 10 : -2)], right ? 'start' : 'end');
    });
    // inside one country
    // (tall, the OS's own ones stand in its open north-east, clear of the coast and of the tripoint's labels)
    on('O').forEach((e, i) => { const p = P2(s ? [0.76, 0.42 + i * 0.1] : [0.72, 0.27 + i * 0.075]); post(p, e, [p[0] + 12, p[1] + 4], 'start'); });
    on('A').forEach((e, i) => { const p = P2([0.24, 0.42 + i * 0.1]); post(p, e, [p[0] + 12, p[1] + 4], 'start'); });
    on('K').forEach((e, i) => { const p = P2([0.5, 0.7 + i * 0.08]); post(p, e, [p[0] + 12, p[1] + 4], 'start'); });
    // the island: the contracts only MyStdLib imports
    const isl = P2(s ? [0.9, 0.9] : [0.82, 0.93]), iw = s ? 70 : 50, ih = s ? 26 : 20;
    k.path(`M${isl[0] - iw},${isl[1]} C${isl[0] - iw},${isl[1] - ih * 1.4} ${isl[0] + iw * 0.6},${isl[1] - ih * 1.6} ${isl[0] + iw},${isl[1] - ih * 0.2} C${isl[0] + iw * 0.9},${isl[1] + ih} ${isl[0] - iw * 0.6},${isl[1] + ih * 0.9} ${isl[0] - iw},${isl[1]} Z`, 'mp-island');
    k.text(isl[0] - iw + 6, isl[1] - ih - 6, 'MyStdLib の島', { cls: 'mp-note' });
    on('').forEach((e) => post([isl[0] - iw * 0.35, isl[1] - 2], e, [isl[0] - iw * 0.35 + 12, isl[1] + 2], 'start'));
    // the compass and the key
    const cp = P2(s ? [0.05, 0.92] : [0.08, 0.95]);
    k.circle(cp[0], cp[1], 12, 'mp-compass');
    k.path(`M${cp[0]},${cp[1] - 12} L${cp[0] + 3},${cp[1]} L${cp[0] - 3},${cp[1]} Z`, 'mp-tri');
    k.text(cp[0], cp[1] - 16, 'N', { cls: 'mp-compassn', anchor: 'middle' });
    if (s) k.text(cp[0] + 22, cp[1] + 4, '数字：その側で import するファイル（A アプリと SDK・O OS・K カーネル・Std MyStdLib）', { cls: 'mp-note' });
  },
});

// MyFirmware as a storyboard: a cut per thing it does, with a picture, what happens, its lines (what it says on the
// serial line, read from the source) and its time (the instructions the boot recording counted). From power-on at
// address 0 to the jump into the kernel at 0x00100000, the whole firmware runs about 25 thousand instructions.
SCENE(P('firmware'), {
  lead: '電源から カーネルまでを絵コンテで。myemu が firmware を RAM の 0 番地に置き、firmware は SSD のブロック 16000 から 64 KB ずつカーネルを 0x00100000 へ読み、そこへ飛ぶ。セリフはシリアルに出す本物の文字列、時間は起動の記録の命令の番号。（README は ROM と書くが、ROM は使われていない）',
  draw(k) {
    const fw = (...x) => idOf(P('firmware'), ...x);
    k.css('firmware', `
      .sb-sheet { fill: var(--paper-warm); stroke: var(--border-strong); }
      .sb-rule { stroke: var(--text-2); stroke-width: 1; }
      .sb-rule2 { stroke: color-mix(in srgb, var(--text-3) 50%, transparent); stroke-width: 0.8; }
      .sb-head { font: 700 11px var(--font-sans); fill: var(--text-2); letter-spacing: 0.15em; }
      .sb-cut { font: 700 18px var(--font-sans); fill: var(--text); font-variant-numeric: tabular-nums; }
      .sb-frame { fill: var(--surface); stroke: var(--text); stroke-width: 1.6; }
      .sb-act { font: 600 12px var(--font-sans); fill: var(--text); }
      .sb-act2 { font: 400 10.5px var(--font-sans); fill: var(--text-2); }
      .sb-line { font: 600 11px var(--font-mono); fill: var(--text); }
      .sb-time { font: 600 11px var(--font-sans); fill: var(--text); font-variant-numeric: tabular-nums; }
      .sb-time2 { font: 400 10px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .sb-ink { fill: none; stroke: var(--text); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
      .sb-thin { fill: none; stroke: var(--text-2); stroke-width: 1; }
      .sb-fill { fill: var(--text); }
      .sb-tint { fill: color-mix(in srgb, var(--k, var(--l-os)) 25%, var(--surface)); stroke: var(--text-2); stroke-width: 0.8; }
      .sb-term { fill: var(--term); }
      .sb-termtext { font: 600 9px var(--font-mono); fill: var(--term-hi); }
      .sb-code { font: 600 9.5px var(--font-mono); fill: var(--text); }
      .sb-small { font: 500 9px var(--font-mono); fill: var(--text-2); }
      .sb-arrow { fill: none; stroke: var(--l-kernel); stroke-width: 2.2; stroke-linecap: round; }
      .sb-arrowhead { fill: var(--l-kernel); }
      .sb-bar { fill: color-mix(in srgb, var(--l-emu) 55%, var(--surface)); }
      .sb-track { fill: color-mix(in srgb, var(--text-3) 18%, transparent); }
    `);
    Object.assign(FONTS, { 'sb-act': `600 12px ${FONT_SANS}`, 'sb-act2': `400 10.5px ${FONT_SANS}`, 'sb-line': `600 11px ${FONT_MONO}`, 'sb-time': `600 11px ${FONT_SANS}`, 'sb-time2': `400 10px ${FONT_SANS}`, 'sb-code': `600 9.5px ${FONT_MONO}`, 'sb-small': `500 9px ${FONT_MONO}`, 'sb-termtext': `600 9px ${FONT_MONO}` });
    k.caption('絵コンテ：電源からカーネルへ。セリフはシリアルの本物の文字列、時間は命令の番号');
    const s = k.wide;
    const calls = (k.extras.boot && k.extras.boot.fw) || [];
    const end = calls.length ? calls[0][2] : null;
    const prints = F('fw.prints') || [];
    const said = [prints[0], prints[1], prints[prints.length - 1]];
    const pr = calls.filter((c) => c[0] === 'print_str'), lb = calls.filter((c) => c[0] === 'load_block'), jp = calls.find((c) => c[0] === 'jump_to_kernel');
    const kb = F('fw.kernel_block') || 16000, base = F('fw.kernel_base') || 0x100000, nblocks = lb.length || null;
    const hex = (x) => `0x${x.toString(16).padStart(8, '0')}`;
    const span = (c) => (c ? [c[1], c[2]] : null);
    const cuts = [
      { at: idOf(P('machine'), 'MyEmulator（Rust）', 'app.rs'), act: '電源', sub: 'myemu が firmware を RAM の 0 番地に置き、pc = 0 から動く', time: [0, 0], pic: 'power' },
      { at: fw('boot', 'stub.masm'), act: '__START__', sub: 'stub.masm が main_fw_main を呼ぶ', time: calls[0] ? [calls[0][1], calls[0][1]] : null, pic: 'stub' },
      { at: fw('fw', 'main.unsafe.mln'), act: 'あいさつ', sub: 'シリアルの送信番地 0x24000000 に 1 字ずつ書く', line: [said[0], said[1]], time: pr[0] && pr[1] ? [pr[0][1], pr[1][2]] : null, pic: 'serial2' },
      { at: fw('fw', 'main.unsafe.mln'), act: '最初の 1 ブロック', sub: `SSD のブロック ${kb} を ${hex(base)} へ。2 語目がイメージの終わりの番地`, time: span(lb[0]), pic: 'first' },
      { at: fw('fw', 'main.unsafe.mln'), act: `残りの ${nblocks ? nblocks - 1 : '?'} ブロック`, sub: '64 KB ずつ。DMA が写し終わるまで状態を見て待つ', time: lb.length > 1 ? [lb[1][1], lb[lb.length - 1][2]] : null, pic: 'blocks' },
      { at: fw('fw', 'main.unsafe.mln'), act: '読み終わり', sub: '', line: [said[2]], time: span(pr[2]), pic: 'serial1' },
      { at: [fw('fw', 'jump.masm'), P('os', 'boot')], act: 'カーネルへ飛ぶ', sub: `pc ← ${hex(base)}。ここから MyOS の boot`, time: span(jp), pic: 'jump' },
    ];
    const sheet = s ? k.at(0.015, 0.085, 0.97, 0.895) : k.at(0.025, 0.085, 0.95, 0.9);
    k.rect(sheet, 'sb-sheet', 4);
    const headH = 22;
    // the columns: cut, picture, action, lines, time
    const colW = s ? [56, 150, 0, 300, 150] : [26, 104, 0, 0, 0];
    colW[2] = sheet.w - 20 - colW.reduce((a, b) => a + b, 0);
    const colX = colW.reduce((acc, w) => [...acc, acc[acc.length - 1] + w], [sheet.x + 10]);
    const heads = s ? ['カット', '画面', '内容', 'セリフ（シリアル）', end ? `時間（全 ${fmt.format(end)} 命令）` : '時間（命令）'] : ['', '画面', '内容・セリフ・時間', '', ''];
    heads.forEach((hd, i) => { if (hd) k.text(colX[i] + 6, sheet.y + 15, hd, { cls: 'sb-head', max: colW[i] - 8 }); });
    const top = sheet.y + headH, rowH = (sheet.h - headH - 8) / cuts.length;
    k.line(sheet.x + 10, top, sheet.x + sheet.w - 10, top, 'sb-rule');
    colX.slice(1, s ? 5 : 3).forEach((x) => k.line(x, sheet.y + 4, x, top + rowH * cuts.length, 'sb-rule2'));
    // a picture for each cut
    const draw = (kind, f) => {
      const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
      if (kind === 'power') {
        const r = Math.min(f.w, f.h) * 0.26;
        k.path(`M${cx - r * 0.7},${cy - r * 0.7 - 4} A${r},${r} 0 1 0 ${cx + r * 0.7},${cy - r * 0.7 - 4}`, 'sb-ink');
        k.line(cx, cy - r - 8, cx, cy - 4, 'sb-ink');
        k.text(cx, f.y + f.h - 6, 'pc = 0x00000000', { cls: 'sb-small', anchor: 'middle', max: f.w - 6 });
      } else if (kind === 'stub') {
        (F('fw.start') || []).forEach((l, i) => k.text(f.x + 8, f.y + 16 + i * 13, l, { cls: 'sb-code', max: f.w - 12 }));
      } else if (kind === 'serial2' || kind === 'serial1') {
        const t = k.inset(f, 5);
        k.rect(t, 'sb-term', 3);
        const lines = kind === 'serial2' ? [said[0], said[1]] : [said[2]];
        lines.forEach((l, i) => k.text(t.x + 5, t.y + 13 + i * 12, l || '', { cls: 'sb-termtext', max: t.w - 8 }));
      } else if (kind === 'first') {
        const ssd = { x: f.x + 8, y: cy - 12, w: f.w * 0.28, h: 24 }, ram = { x: f.x + f.w * 0.55, y: f.y + 8, w: f.w * 0.38, h: f.h - 16 };
        k.rect(ssd, 'sb-tint l-other', 3);
        k.text(ssd.x + ssd.w / 2, ssd.y + ssd.h + 11, 'SSD', { cls: 'sb-small', anchor: 'middle' });
        k.rect(ram, 'sb-tint l-os', 2);
        for (let i = 1; i < 6; i++) k.line(ram.x, ram.y + (i * ram.h) / 6, ram.x + ram.w, ram.y + (i * ram.h) / 6, 'sb-thin');
        k.rect({ x: ram.x, y: ram.y + ram.h / 6, w: ram.w, h: ram.h / 6 }, 'sb-fill', 0);
        k.text(ram.x - 3, ram.y + ram.h / 6 + 8, '+4', { cls: 'sb-small', anchor: 'end' });
        k.path(`M${ssd.x + ssd.w + 3},${cy} C${cx},${cy} ${ram.x - 20},${ram.y + 10} ${ram.x - 3},${ram.y + 10}`, 'sb-ink');
      } else if (kind === 'blocks') {
        const n = nblocks || 21, per = 7, cw = (f.w - 16) / per, ch = Math.min(cw * 0.7, (f.h - 16) / Math.ceil(n / per));
        for (let i = 0; i < n; i++) k.rect({ x: f.x + 8 + (i % per) * cw + 1, y: f.y + 8 + Math.floor(i / per) * (ch + 2), w: cw - 2, h: ch }, i === 0 ? 'sb-fill' : 'sb-tint l-os', 1.5);
      } else if (kind === 'jump') {
        k.path(`M${f.x + 12},${f.y + f.h - 12} C${f.x + 12},${f.y + 6} ${f.x + f.w - 14},${f.y + 6} ${f.x + f.w - 14},${f.y + f.h - 22}`, 'sb-arrow');
        k.path(`M${f.x + f.w - 14},${f.y + f.h - 12} l-6,-11 l12,0 Z`, 'sb-arrowhead');
        k.text(cx, cy + 6, s ? '0x00100000' : '', { cls: 'sb-small', anchor: 'middle' });
      }
    };
    cuts.forEach((c, i) => {
      const y = top + i * rowH;
      if (i) k.line(sheet.x + 10, y, sheet.x + sheet.w - 10, y, 'sb-rule2');
      k.text(colX[0] + colW[0] / 2, y + (s ? 26 : 20), String(i + 1), { cls: 'sb-cut', anchor: 'middle' });
      const f = { x: colX[1] + 8, y: y + 8, w: colW[1] - 16, h: rowH - 16 };
      k.rect(f, 'sb-frame', 2);
      draw(c.pic, f);
      const ax = colX[2] + 8, aw = colW[2] - 14;
      k.text(ax, y + 20, c.act, { cls: 'sb-act', max: s ? aw : aw * 0.55 });
      if (c.sub) k.lines(ax, y + 36, c.sub, aw, { cls: 'sb-act2', n: s ? 2 : 2, lh: 13 });
      const t = c.time ? (c.time[0] === c.time[1] ? `命令 ${fmt.format(c.time[0])}` : `命令 ${fmt.format(c.time[0])}〜${fmt.format(c.time[1])}`) : '';
      if (s) {
        (c.line || []).forEach((l, j) => k.text(colX[3] + 8, y + 22 + j * 15, `「${l}」`, { cls: 'sb-line', max: colW[3] - 14 }));
        k.text(colX[4] + 8, y + 22, t, { cls: 'sb-time', max: colW[4] - 12 });
        if (c.time && end) {
          // where the cut falls in the firmware's run
          const bar = { x: colX[4] + 8, y: y + 32, w: colW[4] - 22, h: 6 };
          k.rect(bar, 'sb-track', 3);
          k.rect({ x: bar.x + (bar.w * c.time[0]) / end, y: bar.y, w: Math.max(2, (bar.w * (c.time[1] - c.time[0])) / end), h: bar.h }, 'sb-bar', 3);
          if (c.time[1] > c.time[0]) k.text(colX[4] + 8, y + 52, `${fmt.format(c.time[1] - c.time[0] + 1)} 命令`, { cls: 'sb-time2' });
        }
      } else {
        // tall: the time beside the action, the lines under what happens
        k.text(ax + aw, y + 20, t.replace('命令 ', ''), { cls: 'sb-time2', anchor: 'end', max: aw * 0.45 });
        const lineY = y + 36 + (c.sub ? 26 : 0);
        (c.line || []).forEach((l, j) => k.text(ax, lineY + j * 13, `「${l}」`, { cls: 'sb-line', max: aw }));
      }
      k.hit({ x: sheet.x + 8, y: y + 2, w: sheet.w - 16, h: rowH - 4 }, { at: c.at, title: `${i + 1} ${c.act}`, sub: c.sub, key: `cut${i + 1}`, rx: 4 });
    });
  },
});

// The build as a checklist on a clipboard and a strip of film: make build is the list run_system.py goes down, step
// by step, each step a script and what it turns out; disk.img is the strip, every block of it that holds something
// drawn in place (the files at the start, the kernel from block 16000, the rest of the gigabyte empty). Under them,
// the generators that write some of the sources before any of it starts.
SCENE(P('build'), {
  lead: 'make build は run_system.py が上から順に進める点検表。3 つのイメージは build_toolchain.py が mlc・myas・mllinker で作り、mkfs.py が disk.img に詰め、myemu が起動する。disk.img は 1 GB のうち、先頭のファイルとブロック 16000 からのカーネルだけを使う。フォントとアイコンのソースは、その前に生成器が書く。',
  draw(k) {
    const b = (dir, f) => idOf(P('build'), dir, f);
    k.css('build', `
      .bd-board { fill: var(--wood); stroke: var(--wood-2); stroke-width: 1.5; }
      .bd-paper { fill: var(--surface); stroke: var(--border-strong); }
      .bd-clip { fill: var(--pin); stroke: color-mix(in srgb, var(--pin) 55%, black); stroke-width: 1; }
      .bd-box { fill: none; stroke: var(--text); stroke-width: 1.5; }
      .bd-rule { stroke: var(--border); stroke-width: 1; }
      .bd-title { font: 700 14px var(--font-sans); fill: var(--text); }
      .bd-step { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .bd-script { font: 500 12px var(--font-mono); fill: var(--text-2); }
      .bd-out { font: 600 12px var(--font-mono); fill: var(--text); }
      .bd-outsub { font: 400 12px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .bd-num { font: 700 11px var(--font-sans); fill: var(--text-2); }
      .bd-film { fill: var(--chip); }
      .bd-hole { fill: var(--surface-2); }
      .bd-cell { fill: color-mix(in srgb, var(--k, var(--l-other)) 55%, var(--surface)); stroke: none; }
      .bd-cell.empty { fill: color-mix(in srgb, var(--chip-ink) 12%, var(--chip)); }
      .bd-cellname { font: 650 10px var(--font-mono); fill: var(--text); }
      .bd-cellnum { font: 500 9px var(--font-mono); fill: var(--chip-ink); opacity: 0.75; }
      .bd-gap { font: 600 11px var(--font-sans); fill: var(--chip-ink); }
      .bd-strip { font: 650 12px var(--font-sans); fill: var(--text); }
      .bd-stripsub { font: 400 12px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .bd-mach { fill: color-mix(in srgb, var(--g-make) 22%, var(--surface)); stroke: var(--text-2); stroke-width: 1.2; }
      .bd-hopper { fill: color-mix(in srgb, var(--g-make) 40%, var(--surface)); stroke: var(--text-2); stroke-width: 1; }
      .bd-sheet { fill: var(--surface); stroke: var(--text-2); stroke-width: 1; }
      .bd-flow { fill: none; stroke: var(--text-2); stroke-width: 1.4; }
    `);
    Object.assign(FONTS, { 'bd-title': `700 14px ${FONT_SANS}`, 'bd-step': `650 12.5px ${FONT_SANS}`, 'bd-script': `500 12px ${FONT_MONO}`, 'bd-out': `600 12px ${FONT_MONO}`, 'bd-outsub': `400 12px ${FONT_SANS}`, 'bd-cellname': `600 9.5px ${FONT_MONO}`, 'bd-stripsub': `400 12px ${FONT_SANS}` });
    k.caption('点検表とフィルム：make build の手順と、disk.img の中で使われているブロック');
    const s = k.wide;
    const disk = k.extras.disk || {}, geo = disk.geometry || {}, kern = disk.kernel || {};
    const files = (disk.entries || []).filter((e) => !e[1]);
    const userBins = files.filter((e) => /^\/(bin|apps)\//.test(e[0]));
    // what build_user_apps.py makes: a .mbin for each console program (user/apps/*.mln) and desktop app
    // (src/apps/*.dom.mln), read from the code; the sizes are the disk recording's
    const made = k.kids(P('apps', 'コマンド')).filter((n) => n.kind === 'file' && n.name.endsWith('.mln')).length
      + k.kids(P('apps', 'デスクトップのアプリ')).filter((n) => n.kind === 'file' && n.name.endsWith('.dom.mln')).length;
    const binBytes = KB(userBins.reduce((a2, e) => a2 + e[3], 0));
    const L = s
      ? { board: k.at(0.015, 0.085, 0.41, 0.66), film: k.at(0.45, 0.1, 0.535, 0.64), shop: k.at(0.015, 0.78, 0.97, 0.2) }
      : { board: k.at(0.03, 0.085, 0.94, 0.36), film: k.at(0.03, 0.465, 0.94, 0.275), shop: k.at(0.03, 0.765, 0.94, 0.22) };

    // --- the clipboard
    const Bd = L.board;
    k.rect(Bd, 'bd-board', 10);
    const paper = { x: Bd.x + 12, y: Bd.y + 22, w: Bd.w - 24, h: Bd.h - 32 };
    k.rect(paper, 'bd-paper', 3);
    k.rect({ x: Bd.x + Bd.w / 2 - 46, y: Bd.y + 6, w: 92, h: 26 }, 'bd-clip', 5);
    k.text(paper.x + 12, paper.y + 34, 'make build', { cls: 'bd-title' });
    k.text(paper.x + 12 + k.textWidth('make build', 'bd-title') + 10, paper.y + 34, 'run_system.py が上から順に', { cls: 'bd-outsub', max: paper.w * 0.5 });
    const steps = [
      [b('ビルドと起動', 'run_system.py'), 'myemu を作る', 'cargo build', 'myemu', 'Rust の機械'],
      [b('ビルドと起動', 'build_toolchain.py'), 'ファームウェア', 'build_toolchain.py', 'firmware_linked.mbin', ['RAM の 0 番地に置かれる', 'RAM の 0 番地へ']],
      [b('ビルドと起動', 'build_toolchain.py'), 'カーネル', 'build_toolchain.py', 'kernel_linked.mbin', kern.bytes ? `${fmt.format(kern.bytes)} バイト（記録）` : ''],
      [b('ビルドと起動', 'build_user_apps.py'), 'コマンドとアプリ', 'build_user_apps.py', `.mbin × ${made || userBins.length}`, !userBins.length ? '' : made === userBins.length ? `合わせて ${binBytes}（記録）` : `記録では ${userBins.length} 本・${binBytes}`],
      [b('ディスク', 'mkfs.py'), 'disk.img に詰める', 'mkfs.py', 'disk.img', disk.image ? [`${MiB(disk.image.bytes)}（ホストでは ${KB(disk.image.host_bytes)}）`, MiB(disk.image.bytes)] : ''],
      [b('ビルドと起動', 'run_system.py'), '起動する', 'run_system.py', 'myemu', ['firmware を 0 番地、disk.img を SSD に', 'disk.img を SSD に']],
    ];
    const list = { x: paper.x + 10, y: paper.y + 46, w: paper.w - 20, h: paper.h - 56 };
    const rh = list.h / steps.length;
    steps.forEach(([at, name, script, out, sub], i) => {
      const y = list.y + i * rh;
      if (i) k.line(list.x, y, list.x + list.w, y, 'bd-rule');
      const box = Math.min(16, rh * 0.32);
      k.rect({ x: list.x + 2, y: y + rh / 2 - box / 2, w: box, h: box }, 'bd-box', 2);
      k.text(list.x + box + 12, y + rh / 2 - (rh > 44 ? 4 : -4), `${i + 1}　${name}`, { cls: 'bd-step', max: list.w * 0.5 - box });
      if (rh > 44) k.text(list.x + box + 12 + k.textWidth(`${i + 1}　`, 'bd-step'), y + rh / 2 + 12, script, { cls: 'bd-script', max: list.w * 0.5 - box });
      const ox = list.x + list.w * 0.55;
      k.text(ox, y + rh / 2 - (rh > 44 && sub ? 4 : -4), out, { cls: 'bd-out', max: list.w * 0.45 });
      if (rh > 44 && sub) k.text(ox, y + rh / 2 + 12, [].concat(sub).find((t) => k.textWidth(t, 'bd-outsub') <= list.w * 0.45) || [].concat(sub).pop(), { cls: 'bd-outsub', max: list.w * 0.45 });
      k.hit({ x: list.x - 4, y: y + 2, w: list.w + 8, h: rh - 4 }, { at, title: `${i + 1} ${name}`, sub: script, key: `step${i + 1}`, rx: 4 });
    });
    k.hit({ x: Bd.x + Bd.w / 2 - 46, y: Bd.y + 6, w: 92, h: 26 }, { at: [b('make', 'Makefile'), b('ビルドと起動', 'runner_common.py'), b('パス', 'project_paths.py')], title: 'Makefile と共通の道具', sub: 'make の口・ログ・パス', rx: 5 });

    // --- the film: disk.img's used blocks, in place
    const Fm = L.film;
    const count = F('disk.blocks') || geo.BLOCK_COUNT || 16384;
    k.text(Fm.x, Fm.y + 4, `disk.img：${fmt.format(count)} ブロック × ${KB(F('disk.block_size') || geo.BLOCK_SIZE || 65536)}`, { cls: 'bd-strip', max: Fm.w });
    k.text(Fm.x, Fm.y + 20, [`記録では ${disk.used || '?'} ブロックを使う。先頭にファイル、${fmt.format(kern.block || 16000)} からカーネル`, `記録では ${disk.used || '?'} ブロックを使う`].find((t) => k.textWidth(t, 'bd-stripsub') <= Fm.w) || '', { cls: 'bd-stripsub', max: Fm.w });
    const owner = new Map();   // block -> [label, layer]
    owner.set(geo.SB_BLOCK ?? 0, ['超', 'l-other']);
    owner.set(geo.ENTRY_BLOCK ?? 1, ['目録', 'l-other']);
    owner.set(geo.BITMAP_BLOCK ?? 2, ['地図', 'l-other']);
    for (const [path, dir, , , chain] of disk.entries || []) (chain || []).forEach((blk, j) => owner.set(blk, [j ? '' : path.split('/').pop(), dir ? 'l-other' : /^\/(bin|apps)\//.test(path) ? 'l-app' : 'l-lib']));
    for (let i = 0; i < (kern.blocks || 0); i++) owner.set((kern.block || 16000) + i, [i ? '' : 'kernel', 'l-os']);
    const firstRun = [...owner.keys()].filter((x) => x < 1000).sort((x, y) => x - y), lastFile = Math.max(...firstRun);
    // two strips: the start of the disk, and the kernel's stretch near its end
    const strips = [[0, lastFile + 3], [(kern.block || 16000) - 2, (kern.block || 16000) + (kern.blocks || 21) + 2]];
    const stripH = s ? Math.min(150, (Fm.h - 84) / 2) : Math.min(90, (Fm.h - 60) / 2);
    strips.forEach(([from, to], j) => {
      const y = Fm.y + 34 + j * (stripH + (s ? 26 : 19));
      const st = { x: Fm.x, y, w: Fm.w, h: stripH };
      k.rect(st, 'bd-film', 3);
      const n = to - from + 1, cw = (st.w - 16) / n;
      for (let i = 0; i < Math.floor(st.w / 12); i++) { k.rect({ x: st.x + 4 + i * 12, y: st.y + 4, w: 6, h: 5 }, 'bd-hole', 1); k.rect({ x: st.x + 4 + i * 12, y: st.y + st.h - 9, w: 6, h: 5 }, 'bd-hole', 1); }
      for (let i = 0; i < n; i++) {
        const blk = from + i, o = owner.get(blk);
        const cell = { x: st.x + 8 + i * cw + 0.8, y: st.y + 14, w: cw - 1.6, h: st.h - 28 };
        k.rect(cell, `bd-cell ${o ? o[1] : 'empty'}`, 1.5);
        if (o && o[0] && cell.w > 6) k.text(cell.x + cell.w / 2 - 3.5, cell.y + 6, o[0], { cls: 'bd-cellname', rotate: 90, max: cell.h - 8 });
      }
      k.text(st.x + 8, st.y + st.h + 12, `ブロック ${fmt.format(from)}`, { cls: 'bd-stripsub' });
      k.text(st.x + st.w - 4, st.y + st.h + 12, fmt.format(to), { cls: 'bd-stripsub', anchor: 'end' });
      if (j === 0) k.text(st.x + st.w / 2, st.y + st.h + 12, `…ここから ${fmt.format(strips[1][0] - to - 1)} ブロック空き…`, { cls: 'bd-stripsub', anchor: 'middle' });
    });
    const used = { x: Fm.x, y: Fm.y + 30, w: Fm.w, h: 2 * stripH + (s ? 30 : 23) };
    k.hit(used, { at: b('ディスク', 'mkfs.py'), title: 'disk.img', sub: '先頭に超ブロック・目録・地図とファイル、16000 からカーネル', key: 'film', rx: 4 });
    if (s) k.text(Fm.x, Fm.y + Fm.h - 2, '超：超ブロック　目録：ファイルの一覧　地図：使っているブロックの表', { cls: 'bd-stripsub', max: Fm.w });

    // --- the workshop: generators that print sources before the build
    const Sh = L.shop;
    k.text(Sh.x, Sh.y + 4, '前もってソースを書く生成器と、ほかの走らせ方', { cls: 'bd-strip', max: Sh.w });
    const gens = [
      [b('フォント', 'gen_font.py'), 'gen_font.py', [P('os', 'ui/font_sans.mln'), P('os', 'ui/font_mono.mln')]],
      [b('アイコン', 'gen_icons.py'), 'gen_icons.py', [P('os', 'ui/icons.unsafe.mln')]],
      [b('README', 'readme_media.py'), 'readme_media.py', []],
    ];
    const area = { x: Sh.x, y: Sh.y + 14, w: Sh.w, h: Sh.h - 14 };
    // (each note also as two lines, broken where Japanese breaks)
    const others = [[b('ビルドと起動', 'run_kernel.py'), 'run_kernel.py', 'カーネルだけ', ['カーネルだけ']], [b('ビルドと起動', 'run_mylang.py'), 'run_mylang.py', '1 本を作って走らせる', ['1 本を作って', '走らせる']],
      [b('ビルドと起動', 'run_net_pair.py'), 'run_net_pair.py', '2 台を MyNet でつなぐ', ['2 台を MyNet', 'でつなぐ']]].filter(([at]) => byId.has(at));
    if (!s) {
      // tall: the generators side by side, each machine over the sheets it prints; under them, the other ways to run in
      // a row, each card's note on as many lines as it needs
      const gc = k.row({ x: area.x, y: area.y + 10, w: area.w, h: 74 }, gens.length, 8);
      gens.forEach(([at, name, outs], i) => {
        const c = gc[i], label = name.replace('.py', ''), m = { x: c.x, y: c.y, w: Math.min(c.w, k.textWidth(label, 'bd-script') + 16), h: 24 };
        k.path(`M${m.x + m.w * 0.2},${m.y} L${m.x + m.w * 0.3},${m.y - 8} H${m.x + m.w * 0.7} L${m.x + m.w * 0.8},${m.y} Z`, 'bd-hopper');
        k.rect(m, 'bd-mach', 4);
        k.text(m.x + m.w / 2, m.y + 16, label, { cls: 'bd-script', anchor: 'middle', max: m.w - 6 });
        k.hit({ x: m.x, y: m.y - 8, w: m.w, h: m.h + 8 }, { at, title: name, sub: outs.length ? 'ソースを書く' : 'README の絵を作る', rx: 4 });
        outs.forEach((o, j) => {
          const n = byId.get(o), r = { x: c.x + 10, y: m.y + m.h + 5 + j * 22, w: c.w - 10, h: 18 };
          k.rect(r, 'bd-sheet', 2);
          k.text(r.x + 5, r.y + 13, n ? n.name.replace('.unsafe', '') : o, { cls: 'bd-out', max: r.w - 8 });
          k.hit(r, { at: o, title: n ? n.name : o, sub: '生成器が書いたソース', rx: 2 });
          k.path(`M${c.x + 4},${m.y + m.h} V${r.y + r.h / 2} H${r.x}`, 'bd-flow');
        });
      });
      const rc = k.row({ x: area.x, y: area.y + 92, w: area.w, h: area.h - 92 }, others.length, 6);
      others.forEach(([at, name, sub, two], i) => {
        const r = rc[i];
        k.rect(r, 'bd-sheet', 4);
        k.text(r.x + 5, r.y + 16, name, { cls: 'bd-out', max: r.w - 8 });
        (k.textWidth(sub, 'bd-outsub') <= r.w - 10 ? [sub] : two).forEach((t, j) => k.text(r.x + 5, r.y + 31 + j * 14, t, { cls: 'bd-outsub', max: r.w - 10 }));
        k.hit(r, { at, title: name, sub, rx: 4 });
      });
      return;
    }
    const cols = k.row(area, 4, 16, [1.3, 1.1, 1, 1]);
    gens.forEach(([at, name, outs], i) => {
      const c = cols[i];
      const m = { x: c.x, y: c.y + c.h * 0.3, w: Math.min(Math.max(c.w * 0.42, k.textWidth(name.replace('.py', ''), 'bd-script') + 14), 120), h: c.h * 0.62 };
      k.path(`M${m.x + m.w * 0.2},${m.y} L${m.x + m.w * 0.3},${m.y - c.h * 0.2} H${m.x + m.w * 0.7} L${m.x + m.w * 0.8},${m.y} Z`, 'bd-hopper');
      k.rect(m, 'bd-mach', 5);
      k.text(m.x + m.w / 2, m.y + m.h / 2 + 4, name.replace('.py', ''), { cls: 'bd-script', anchor: 'middle', max: m.w - 6 });
      k.hit({ x: m.x, y: m.y - c.h * 0.2, w: m.w, h: m.h + c.h * 0.2 }, { at, title: name, sub: outs.length ? 'ソースを書く' : 'README の絵を作る', rx: 5 });
      outs.forEach((o, j) => {
        const n = byId.get(o), sw2 = c.w - m.w - 14, sh = Math.min(26, (m.h - 4) / outs.length - 4);
        const r = { x: m.x + m.w + 12, y: m.y + 2 + j * (sh + 5), w: sw2, h: sh };
        k.rect(r, 'bd-sheet', 2);
        k.text(r.x + 6, r.y + sh / 2 + 4, n ? n.name.replace('.unsafe', '').replace('.mln', '.mln') : o, { cls: 'bd-out', max: r.w - 8 });
        k.hit(r, { at: o, title: n ? n.name : o, sub: '生成器が書いたソース', rx: 2 });
        k.line(m.x + m.w, r.y + sh / 2, r.x, r.y + sh / 2, 'bd-flow');
      });
    });
    const runs = cols[3], rr = k.col({ x: runs.x, y: runs.y + 6, w: runs.w, h: runs.h - 6 }, others.length, 6);
    others.forEach(([at, name, sub], i) => {
      k.rect(rr[i], 'bd-sheet', 4);
      k.text(rr[i].x + 8, rr[i].y + rr[i].h / 2 - (rr[i].h > 34 ? 2 : -4), name, { cls: 'bd-out', max: rr[i].w - 12 });
      if (rr[i].h > 34) k.text(rr[i].x + 8, rr[i].y + rr[i].h / 2 + 13, sub, { cls: 'bd-outsub', max: rr[i].w - 12 });
      k.hit(rr[i], { at, title: name, sub, rx: 4 });
    });
  },
});



// The kernel's event: one timer interrupt, from the tick to another thread running on. Every claim below is in the
// code it links to (myemu's timer and interrupt entry, the kernel's trampoline, dispatcher and scheduler).
const hex8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).padStart(8, '0')}`);
const KF = (...x) => `${P('kernel')}/${x.join('/')}`;
const EMU = (...x) => `${P('machine')}/MyEmulator（Rust）/${x.join('/')}`;
const CAUSES = ['タイマー', 'マウス', 'シリアル', 'SSD', 'SYSCALL', 'ページ違反', '権限違反', 'キー', '不正命令', '自動操作'];
// the panel's lamps: what each cause bit of constants.rs is called here
const CAUSE_NAME = { TIMER: 'タイマー', MOUSE: 'マウス', SERIAL: 'シリアル', SSD: 'SSD', SYSCALL: 'SYSCALL', PAGE_FAULT: 'ページ\n違反', PRIVILEGE_VIOLATION: '権限違反',
  KEYBOARD: 'キー', ILLEGAL_INSTRUCTION: '不正命令', AUTOMATION: '自動操作', NET: 'ネット' };
const KERNEL_PARTS = {
  arch: { does: 'CPU が割り込みで飛んでくる入口。レジスタを 16 語の枠に残し、終わったらその枠から戻る（iret）。',
    takes: 'CPU が積んだ PC と SR', gives: '枠の番地（sp）を振り分けへ',
    fns: [KF('kernel', 'irq_dispatch.unsafe.mln', 'entry'), KF('arch', 'irq_trampoline.masm', 'irq_trampoline'), KF('arch', 'irq_trampoline.masm', 'irq_resume'), KF('arch', 'irq.unsafe.mln', 'set_handler')] },
  dispatch: { does: '原因の語を読んで書き戻し、原因ごとの係を呼ぶ。キー・マウス・シリアルは列へ、ネットはフレームを輪へ、違反はプロセスを終わらせ、SYSCALL はシステムコールへ、タイマーは scheduler.tick へ。',
    takes: '原因の語（割り込みの装置）', gives: '次に戻る枠の番地',
    fns: [KF('kernel', 'irq_dispatch.unsafe.mln', 'dispatch')] },
  seats: { does: 'スレッドの表（席）。切り替えのたびに、離れるスレッドの枠を保存し、次の席から一周して走れるスレッドを選ぶ。',
    takes: '割り込まれたスレッドの枠', gives: '次に走るスレッドの枠',
    fns: [KF('kernel', 'scheduler.unsafe.mln', 'reschedule'), KF('kernel', 'scheduler.unsafe.mln', 'find_next_runnable'), KF('kernel', 'thread.unsafe.mln', 'switch_out'), KF('kernel', 'thread.unsafe.mln', 'make_running')] },
  strip: { does: '切り替えのたびに時計を読み、前回からの時間を、走っていたプロセス・カーネル・idle に足す。記録紙は、その足し先を時間の順に並べたもの。',
    takes: '時計（タイマーの装置）', gives: 'プロセスごとの CPU 時間（Task Manager が読む）',
    fns: [KF('kernel', 'scheduler.unsafe.mln', 'charge_elapsed'), KF('kernel', 'scheduler.unsafe.mln', 'charge'), KF('kernel', 'scheduler.unsafe.mln', 'charge_to')] },
  io: { does: 'キー・マウス・シリアルの出来事を、装置の列からカーネルの列へ移す。OS の service task がそこから 1 つずつ取り出す。ネットのフレームは、別の輪へ（ネットの輪）。',
    takes: '装置のレジスタ', gives: 'カーネルの列と、INPUT・SERIAL の知らせ' },
  net: { does: `ネットの割り込み（原因 ${((F('emu.cause_bits') || []).find(([n]) => n === 'NET') || []).length ? 2 ** (F('emu.cause_bits').find(([n]) => n === 'NET')[1]) : '?'}）で、カードが受けたフレームを ${nf(F('kernel.net_slots'))} 枠の輪の空き枠へ写す（drain_hw）。MyOS のネット係のスレッドが先頭を読み、pop() で放す。輪が満杯の間、フレームはカードの列（${nf(F('emu.net_fifo'))} 枚）で待ち、pop() が空いた枠へ次の 1 枚を引き込む。カードの列も満杯なら、カードが捨てて RX_OVERRUN を立てる。送るときはカードへ直接（send）。`,
    takes: 'カードが受けたフレーム', gives: '先頭のフレームの番地と長さ（frame_addr・frame_len）と、スレッドへの知らせ（KernelSignal::NET）',
    fns: [KF('io', 'net.unsafe.mln', 'drain_hw'), KF('io', 'net.unsafe.mln', 'pop'), KF('io', 'net.unsafe.mln', 'frame_addr'), KF('io', 'net.unsafe.mln', 'send')] },
  procs: { does: 'プロセスの表。.mbin を読み込み、プロセスごとのページ表を持つ。切り替えでは、そのページ表を MMU に入れる。',
    takes: 'ディスクの .mbin', gives: 'ページ表の番地（get_pdbr）',
    fns: [KF('kernel', 'process.mln', 'get_pdbr')] },
  calls: { does: 'システムコールの窓。r1 の番号で振り分け、r5・r6・r7 を引数にし、結果を r1（状態）と r2（値）に書く。OS_CALL は、MyOS が起動時に登録した関数へ渡す。',
    takes: '枠の r1・r5・r6・r7', gives: '枠の r1・r2',
    fns: [KF('kernel', 'syscall.unsafe.mln', 'dispatch'), KF('kernel', 'syscall.unsafe.mln', 'set_os_handler')] },
  ipc: { does: 'プロセスやスレッドのあいだで 24 語の手紙を送る筒。1 本ごとに決まった数の枠のリングを持ち、空きがあれば写し、無ければ断る。',
    takes: '24 語', gives: '24 語（受け取る側へ）',
    fns: [KF('kernel', 'ipc.unsafe.mln', 'send'), KF('kernel', 'ipc.unsafe.mln', 'recv')] },
  mem: { does: '仮想アドレスを 10・10・12 ビットに分けて 2 段のページ表を引く仕組みと、ページ枠とカーネルのヒープ。',
    takes: 'プロセスやカーネルの頼み', gives: 'ページ枠・ページ表・ヒープのメモリ' },
  cfg: { does: '上限の数（kernel_config）、デバッグ出力、見本のユーザプログラム。' },
};

// MyKernel: an instrument panel. The lamps and counters are the interrupts the CPU-time recording counted in its
// 23 seconds; the paper strip is who had the CPU then, replayed by a moving pen; the LED board is the thread table
// with the threads that ran lit; the toggles are the system calls, up where the gate answers; the cabinet, the
// tubes and the address register are the processes, the IPC channels and the memory; the ring of lamps beside the
// strip is the network card's ring, fed from the card's queue and emptied by MyOS's network thread.
SCENE(P('kernel'), {
  parts: KERNEL_PARTS,
  lead: `カーネルの計器盤。灯りと数字は CPU 時間の記録（23 秒）で数えた割り込み、記録紙はそのあいだ CPU を使ったスレッド。スレッドの席は ${nf(F('kernel.max_threads'))}、プロセスの引き出しは ${nf(F('kernel.max_procs'))}、システムコールは ${nf(F('syscalls'))} 番まで（OS_CALL は MyOS へ渡す）。ネットのカードが受けたフレームは ${nf(F('kernel.net_slots'))} 枠の輪に入り、MyOS のスレッドが先頭をその場で読んで pop() で放す（記録にはネットが無いので灯りは消えている）。`,
  draw(k) {
    const kd = (...x) => idOf(P('kernel'), ...x);
    const cpu = k.extras.cpu || null;
    k.css('kernel', `
      .kp-panel { fill: var(--panel); stroke: color-mix(in srgb, var(--panel-ink) 18%, transparent); stroke-width: 1.5; }
      .kp-mod { fill: var(--panel-2); stroke: color-mix(in srgb, var(--panel-ink) 10%, transparent); }
      .kp-title { font: 650 12px var(--font-sans); fill: var(--panel-ink); letter-spacing: 0.06em; }
      .kp-note { font: 400 10px var(--font-sans); fill: var(--panel-dim); font-variant-numeric: tabular-nums; }
      .kp-mono { font: 600 10px var(--font-mono); fill: var(--panel-ink); }
      .kp-screw { fill: var(--panel); stroke: var(--panel-dim); stroke-width: 0.8; }
      .kp-cut { stroke: var(--panel-dim); stroke-width: 0.8; }
      .kp-off { fill: var(--lamp-off); }
      .kp-on { fill: var(--lamp); }
      .kp-halo { fill: var(--lamp); opacity: 0.18; }
      .kp-led { fill: var(--led); }
      .kp-led-os { fill: var(--l-os); }
      .kp-paper { fill: var(--paper-warm); }
      .kp-grid { stroke: color-mix(in srgb, var(--text-3) 32%, transparent); stroke-width: 0.6; }
      .kp-pen-idle { fill: var(--text-3); } .kp-pen-os { fill: var(--l-os); } .kp-pen-app { fill: var(--l-app); }
      .kp-tick { stroke: var(--text-2); stroke-width: 0.7; }
      .kp-head { stroke: var(--lamp); stroke-width: 2; }
      .kp-knob { fill: var(--chip); stroke: var(--panel-dim); stroke-width: 1; }
      .kp-pointer { stroke: var(--lamp); stroke-width: 2.4; stroke-linecap: round; }
      .kp-lever { stroke: var(--panel-ink); stroke-width: 3; stroke-linecap: round; }
      .kp-base { fill: var(--chip); stroke: var(--panel-dim); stroke-width: 0.8; }
      .kp-tube { fill: color-mix(in srgb, var(--panel-ink) 7%, transparent); stroke: var(--panel-dim); stroke-width: 0.7; }
      .kp-drawer { fill: var(--panel); stroke: var(--panel-dim); stroke-width: 0.8; }
      .kp-tag { fill: var(--paper-warm); }
      .kp-tagtext { font: 600 9.5px var(--font-mono); fill: var(--text); }
      .kp-arrow { stroke: var(--l-os); stroke-width: 1.6; fill: none; }
      .kp-arrowhead { fill: var(--l-os); }
      .kp-lamp { font: 400 12px var(--font-sans); fill: var(--panel-dim); }
      .kp-lbl { font: 500 12px var(--font-sans); fill: var(--panel-ink); }
      .kp-lbldim { font: 400 12px var(--font-sans); fill: var(--panel-dim); }
      .kp-lblm { font: 600 12px var(--font-mono); fill: var(--panel-ink); }
      .kp-lan { stroke: var(--lan); stroke-width: 2; }
      .kp-lanhead { fill: var(--lan); }
    `);
    Object.assign(FONTS, { 'kp-title': `650 12px ${FONT_SANS}`, 'kp-note': `400 10px ${FONT_SANS}`, 'kp-mono': `600 10px ${FONT_MONO}`, 'kp-tagtext': `600 9.5px ${FONT_MONO}`,
      'kp-lamp': `400 12px ${FONT_SANS}`, 'kp-lbl': `500 12px ${FONT_SANS}`, 'kp-lbldim': `400 12px ${FONT_SANS}`, 'kp-lblm': `600 12px ${FONT_MONO}` });
    k.caption('計器盤：灯りと数字は記録した 23 秒の割り込み、記録紙は CPU を使ったスレッド');
    const s = k.wide;
    const P0 = s ? k.at(0.012, 0.088, 0.976, 0.9) : k.at(0.02, 0.085, 0.96, 0.905);
    k.rect(P0, 'kp-panel', 16);
    const inner = k.inset(P0, 12);
    const G = (fx, fy, fw, fh) => ({ x: inner.x + fx * inner.w, y: inner.y + fy * inner.h, w: fw * inner.w, h: fh * inner.h });
    const L = s
      ? { lamps: G(0, 0, 0.5, 0.3), knob: G(0.513, 0, 0.13, 0.3), seats: G(0.656, 0, 0.206, 0.3), io: G(0.875, 0, 0.125, 0.3), strip: G(0, 0.32, 0.72, 0.32), ring: G(0.733, 0.32, 0.267, 0.32),
          procs: G(0, 0.66, 0.2, 0.34), calls: G(0.213, 0.66, 0.374, 0.34), ipc: G(0.6, 0.66, 0.152, 0.34), mem: G(0.765, 0.66, 0.235, 0.215), cfg: G(0.765, 0.89, 0.235, 0.11) }
      : { lamps: G(0, 0, 1, 0.14), knob: G(0, 0.1465, 0.36, 0.145), seats: G(0.375, 0.1465, 0.625, 0.145), strip: G(0, 0.298, 1, 0.157), ring: G(0, 0.4615, 1, 0.12),
          calls: G(0, 0.588, 1, 0.204), procs: G(0, 0.7985, 0.36, 0.165), ipc: G(0.375, 0.7985, 0.3, 0.165), mem: G(0.69, 0.7985, 0.31, 0.165),
          io: G(0, 0.97, 0.49, 0.03), cfg: G(0.51, 0.97, 0.49, 0.03) };
    // a module: its plate, its engraved name, four screws, and the code it stands for
    const mod = (r, title, o) => {
      k.rect(r, 'kp-mod', 8);
      if (r.h > 40 && r.w > 60) for (const [x, y] of [[r.x + 7, r.y + 7], [r.x + r.w - 7, r.y + 7], [r.x + 7, r.y + r.h - 7], [r.x + r.w - 7, r.y + r.h - 7]]) {
        k.circle(x, y, 2.6, 'kp-screw');
        k.line(x - 1.6, y + 1.6, x + 1.6, y - 1.6, 'kp-cut');
      }
      const short = r.h < 44;
      k.text(r.x + (short ? 10 : 15), short ? r.y + r.h / 2 + 4 : r.y + 20, title, { cls: 'kp-title', max: short ? r.w * 0.5 : r.w - 24 });
      if (o) k.hit(r, { rx: 8, ...o });
      // a short plate has its name on the left and room for its parts on the right
      return short ? { x: r.x + r.w * 0.52, y: r.y + 4, w: r.w * 0.46, h: r.h - 8, short } : { x: r.x + 12, y: r.y + 28, w: r.w - 24, h: r.h - 36 };
    };

    // --- the interrupt lamps: one for each bit of the cause word (constants.rs), with the recording's counts; a bit
    // the dispatcher never looks at is crossed out
    const irq = (cpu && cpu.counts && cpu.counts.irq) || {}, looked = new Set(F('kernel.irq_handled') || []);
    const causes = (F('emu.cause_bits') || []).map(([nm]) => [CAUSE_NAME[nm] || nm, irq[nm.toLowerCase()], looked.size > 0 && !looked.has(nm)]);
    const lc = mod(L.lamps, `割り込み（原因の語の ${nf(causes.length)} ビット）`, { at: kd('arch'), title: '割り込みの入口', sub: '原因の語を読み、枠に保存して戻る', key: 'arch' });
    // one row when every name fits under its lamp, else two (tall, always two)
    const fitsRow = (n) => causes.every(([name]) => name.split('\n').every((line) => k.textWidth(line, 'kp-lamp') <= lc.w / n - 2));
    const perRow = s && fitsRow(causes.length) ? causes.length : Math.ceil(causes.length / 2), lrows = Math.ceil(causes.length / perRow);
    const cw = lc.w / perRow, rowH = lc.h / lrows;
    let unwiredSaid = true;
    causes.forEach(([name, n, unwired], i) => {
      const cx = lc.x + (i % perRow + 0.5) * cw, top = lc.y + Math.floor(i / perRow) * rowH;
      const rr = Math.max(4, Math.min(10, cw * 0.22, rowH * 0.16)), cy = top + rr + 6;
      if (n) k.circle(cx, cy, rr * 1.9, 'kp-halo');
      k.circle(cx, cy, rr, n ? 'kp-on' : 'kp-off');
      if (unwired) { k.line(cx - rr, cy - rr, cx + rr, cy + rr, 'kp-cut'); k.line(cx - rr, cy + rr, cx + rr, cy - rr, 'kp-cut'); }
      const parts = name.split('\n');
      parts.forEach((line, j) => k.text(cx, cy + rr + 15 + j * 13, line, { cls: 'kp-lamp', anchor: 'middle', max: cw - 2 }));
      const nl = parts.length;
      const dh = Math.min(16, rowH * 0.2), below = cy + rr + 15 + (nl - 1) * 13 + 6;
      if (n && dh >= 8) { const str = String(n).padStart(3, ' '); const dw = str.length * dh * 0.72 - dh * 0.2; k.seg7(cx - dw / 2, below, str, dh); }
      else if (n) k.text(cx + rr + 4, cy + 3, String(n), { cls: 'kp-mono' });
      else if (unwired) {
        // a crossed lamp says why under itself when its row has room for the words
        const said = wrap('カーネルは見ない', cw - 4, FONTS['kp-lamp'], 2);
        if (said.join('') === 'カーネルは見ない' && below + 8 + (said.length - 1) * 13 + 4 <= top + rowH) said.forEach((t, j) => k.text(cx, below + 8 + j * 13, t, { cls: 'kp-lamp', anchor: 'middle' }));
        else unwiredSaid = false;
      }
    });
    // else once, at the end of the plate's name: a crossed lamp and what it means
    if (!unwiredSaid) {
      const r = L.lamps, tx = r.x + r.w - 15, ty = r.y + 20, lw = k.textWidth('カーネルは見ない', 'kp-lamp');
      k.text(tx, ty, 'カーネルは見ない', { cls: 'kp-lamp', anchor: 'end' });
      const ix = tx - lw - 10, iy = ty - 4, ir = 5;
      k.circle(ix, iy, ir, 'kp-off');
      k.line(ix - ir, iy - ir, ix + ir, iy + ir, 'kp-cut'); k.line(ix - ir, iy + ir, ix + ir, iy - ir, 'kp-cut');
    }

    // --- the dispatcher: a selector switch, turned to the cause that came most often
    const kc = mod(L.knob, '振り分け', { at: kd('kernel', 'irq_dispatch.unsafe.mln'), title: '振り分け', sub: '原因ごとに装置を読み、時を進める', key: 'dispatch' });
    {
      const r = Math.min(kc.w, kc.h) * 0.3, cx = kc.x + kc.w / 2, cy = kc.y + kc.h / 2 + 4;
      const stops = ['タイマー', 'マウス', 'SYSCALL', 'キー', 'ほか'];
      stops.forEach((nm, i) => {
        const a = Math.PI * (0.8 + (i / (stops.length - 1)) * 1.4);
        const x1 = cx + Math.cos(a) * (r + 3), y1 = cy + Math.sin(a) * (r + 3), x2 = cx + Math.cos(a) * (r + 7), y2 = cy + Math.sin(a) * (r + 7);
        k.line(x1, y1, x2, y2, 'kp-cut');
        if (r > 16) k.text(cx + Math.cos(a) * (r + 10), cy + Math.sin(a) * (r + 10) + 3, nm, { cls: 'kp-note', anchor: Math.cos(a) < -0.2 ? 'end' : Math.cos(a) > 0.2 ? 'start' : 'middle' });
      });
      k.circle(cx, cy, r, 'kp-knob');
      // it points at the cause that came most often in the recording
      const a = Math.PI * (0.8 + (2 / 4) * 1.4);
      k.line(cx, cy, cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82, 'kp-pointer');
      if (kc.h > 90) k.text(cx, kc.y + kc.h - 2, '最多の SYSCALL に', { cls: 'kp-note', anchor: 'middle', max: kc.w });
    }

    // --- the threads' seats: an LED board, the threads that had the CPU in the recording lit
    const sc = mod(L.seats, `スレッドの席 ${nf(F('kernel.max_threads'))}`, { at: [kd('kernel', 'thread.unsafe.mln'), kd('kernel', 'scheduler.unsafe.mln')], title: 'スレッドの席', sub: `${nf(F('kernel.max_threads'))} 席・1 プロセス ${nf(F('kernel.threads_per_proc'))} まで。順に回す`, key: 'seats' });
    {
      const ran = new Map(((cpu && cpu.lanes) || []).filter(([key]) => /^t\d+$/.test(key)).map(([key, label]) => [Number(key.slice(1)), label]));
      const n = F('kernel.max_threads') || 256, side = Math.round(Math.sqrt(n));
      const cell = Math.max(2, Math.min(sc.h / side, (sc.w * 0.5) / side));
      const bx = sc.x, by = sc.y + (sc.h - cell * side) / 2;
      for (let i = 0; i < n; i++) k.circle(bx + (i % side + 0.5) * cell, by + (Math.floor(i / side) + 0.5) * cell, cell * 0.32, ran.has(i) ? 'kp-led' : 'kp-off');
      const lx = bx + cell * side + 14;
      let y = by + 8;
      for (const [i, label] of ran) {
        if (y > sc.y + sc.h - 34) break;
        k.text(lx, y, `#${i} ${label}`, { cls: 'kp-mono', max: sc.x + sc.w - lx });
        k.line(bx + (i % side + 0.5) * cell, by + (Math.floor(i / side) + 0.5) * cell, lx - 4, y - 3, 'kp-cut');
        y += 13;
      }
      const sw = cpu && cpu.counts && cpu.counts.switch;
      if (sw && sc.y + sc.h - y > 26) { k.text(lx, sc.y + sc.h - 26, '切り替え', { cls: 'kp-note' }); k.seg7(lx, sc.y + sc.h - 20, String(sw), 16); }
    }

    // --- the device queues: three jacks
    const ic = mod(L.io, '装置の受け口', { at: kd('io'), title: '装置の受け口', sub: 'キー・マウス・シリアル', key: 'io' });
    {
      const names = ['キー', 'マウス', 'シリアル'];
      if (!ic.short) names.forEach((nm, i) => {
        const cx = ic.x + ic.w / 2, cy = ic.y + (i + 0.5) * (ic.h / 3);
        k.circle(cx - ic.w * 0.25, cy, Math.min(7, ic.h / 9), 'kp-knob');
        k.circle(cx - ic.w * 0.25, cy, Math.min(2.5, ic.h / 24), 'kp-off');
        k.text(cx - ic.w * 0.25 + 12, cy + 4, nm, { cls: 'kp-note' });
      });
      else names.forEach((nm, i) => { const x = ic.x + (i + 0.5) * (ic.w / 3); k.circle(x, ic.y + ic.h / 2, 4.5, 'kp-knob'); k.circle(x, ic.y + ic.h / 2, 1.6, 'kp-off'); });
    }

    // --- the network card's ring (io/net.unsafe.mln): the interrupt handler copies each frame the card took into the
    // next free slot (drain_hw). MyOS's network thread reads the oldest, at the head, where it lies (frame_addr,
    // frame_len), and frees its slot when it is done with it (pop). While the ring is full the frames wait in the
    // card's own queue, and pop() pulls the next one into the slot it freed. The recording had no network, so every
    // lamp is dark; the needle stands on slot 0, where the head starts.
    const nslots = F('kernel.net_slots') || 0, nfifo = F('emu.net_fifo') || 0;
    const ringTitle = s ? `ネットの輪 ${nf(F('kernel.net_slots'))} 枠 × ${nf(F('kernel.net_max_frame'))} B` : `ネットの輪 ${nf(F('kernel.net_slots'))} 枠`;
    const rgc = mod(L.ring, ringTitle, { at: kd('io', 'net.unsafe.mln'), title: 'ネットの輪', sub: `${nf(F('kernel.net_slots'))} 枠 × ${nf(F('kernel.net_max_frame'))} バイト。割り込みで詰め、MyOS のスレッドが先頭をその場で読んで、pop() で放す`, key: 'net' });
    if (nslots) {
      // words in two faces on one line: [text, class] pieces, from x (a piece's leading space is room before it, as SVG
      // would not draw it)
      const widthOf = (parts) => parts.reduce((a, [t, cls]) => a + k.textWidth(t, cls), 0);
      const run = (x, y, parts) => {
        let at = x;
        for (const [t, cls] of parts) { const lead = t.match(/^\s*/)[0]; k.text(at + (lead ? k.textWidth(lead, cls) : 0), y, t.slice(lead.length), { cls }); at += k.textWidth(t, cls); }
      };
      const lan = (x1, x2, y) => { k.line(x1, y, x2 - 6, y, 'kp-lan'); k.path(`M${x2},${y} l-7,-4 v8 Z`, 'kp-lanhead'); };
      const headSays = [['読み終えて ', 'kp-lbldim'], ['pop()', 'kp-lblm'], [' で放す', 'kp-lbldim']];
      const readSays = [['frame_addr()', 'kp-lblm'], [' で読む', 'kp-lbldim']];
      const rule = [['満杯の間はカードで待ち、', 'kp-lbl'], ['pop()', 'kp-lblm'], [' が空いた枠へ引き込む', 'kp-lbl']], cardSays = `カード ${nf(nfifo)}`;
      // words in two faces over lines of a width: a run of Latin letters and code punctuation is never broken, a line
      // does not begin with the space it broke at, and what does not fit in n lines ends in …
      const runLines = (x, y, parts, w, n, lh) => {
        const units = parts.flatMap(([t, cls]) => (t.match(/[A-Za-z0-9_.()*]+|\s+|\S/gu) || []).map((u) => [u, cls]));
        const out = [[]];
        let at = 0;
        for (const [u, cls] of units) {
          const uw = k.textWidth(u, cls), line = out[out.length - 1];
          if (line.length && at + uw > w) { if (out.length === n) { line.push(['…', cls]); break; } out.push([]); at = 0; if (/^\s+$/.test(u)) continue; }
          if (!out[out.length - 1].length && /^\s+$/.test(u)) continue;
          out[out.length - 1].push([u, cls]);
          at += uw;
        }
        out.forEach((line, i) => run(x, y + i * lh, line.reduce((a, [u, cls]) => (a.length && a[a.length - 1][1] === cls ? (a[a.length - 1][0] += u, a) : [...a, [u, cls]]), [])));
      };
      const barW = s ? 12 : 10, inGap = Math.max(s ? 44 : 22, k.textWidth('入れる', 'kp-lbldim') + 12);
      let cx, cy, rr, readLines;
      if (s) {
        // wide: the card's count over its queue and what happens at the head on the top line, the ring under them,
        // the rule at the bottom; the way out labelled on one line when the ring keeps most of its size, else two
        const rrV = (rgc.h - 66) / 2;
        const rrFor = (w) => (rgc.w - barW - inGap - 9 - w - 4) / 2;
        readLines = rrFor(widthOf(readSays)) >= Math.min(rrV, 60) * 0.8 ? 1 : 2;
        rr = Math.max(14, Math.min(rrV, 60, rrFor(readLines === 1 ? widthOf(readSays) : Math.max(...readSays.map(([t, cls]) => k.textWidth(t.trim(), cls))))));
        cx = rgc.x + barW + inGap + rr;
        cy = rgc.y + 28 + rr;
        k.text(rgc.x, rgc.y + 10, cardSays, { cls: 'kp-lbldim' });
        const hx = Math.min(cx - 14, rgc.x + rgc.w - widthOf(headSays));
        run(Math.max(hx, rgc.x + k.textWidth(cardSays, 'kp-lbldim') + 10), rgc.y + 10, headSays);
      } else {
        // tall: one row under the plate's name (the card's count, its queue, the ring, the way out), the rule under
        // it, and what happens at the head on the name's line, over the ring
        const rowTop = L.ring.y + 26, rowBottom = L.ring.y + L.ring.h - 21;
        rr = clamp((rowBottom - rowTop - 6) / 2, 12, 24);
        cy = (rowTop + rowBottom) / 2;
        const titleEnd = L.ring.x + 15 + k.textWidth(ringTitle, 'kp-title');
        cx = Math.max(rgc.x + k.textWidth(cardSays, 'kp-lbldim') + 6 + barW + inGap + rr, titleEnd + 26);
        k.text(rgc.x, cy + 4, cardSays, { cls: 'kp-lbldim' });
        run(Math.min(cx - 14, rgc.x + rgc.w - widthOf(headSays)), L.ring.y + 20, headSays);
        readLines = 1;
      }
      // the card's queue: a bargraph of its places, beside the ring it feeds
      const bx = s ? rgc.x : rgc.x + k.textWidth(cardSays, 'kp-lbldim') + 6, bh = rr * 2, cell = bh / nfifo;
      for (let i = 0; i < nfifo; i++) k.rect({ x: bx, y: cy - rr + i * cell + 0.4, w: barW, h: Math.max(0.8, cell - 0.8) }, 'kp-off', 0.6);
      lan(bx + barW + 4, cx - rr - 9, cy);
      if (s) k.text((bx + barW + cx - rr) / 2, cy - 8, '入れる', { cls: 'kp-lbldim', anchor: 'middle' });
      // the slots: a ring of lamps, slot 0 at the top
      const segL = Math.max(4, Math.min(16, (2 * Math.PI * rr) / nslots - 4)), segW = s ? 7 : 5;
      for (let i = 0; i < nslots; i++) {
        const a = -Math.PI / 2 + (i / nslots) * Math.PI * 2, x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
        k.el('rect', { x: x - segL / 2, y: y - segW / 2, width: segL, height: segW, rx: 1.5, class: 'kp-off', transform: `rotate(${(a * 180) / Math.PI + 90} ${x} ${y})` });
      }
      k.circle(cx, cy, rr * 0.62, 'kp-knob');
      k.line(cx, cy, cx, cy - rr * 0.62 + 3, 'kp-pointer');
      // the way out of the head, to MyOS: read where it lies
      const ox = cx + rr + 9;
      lan(ox, rgc.x + rgc.w, cy);
      if (readLines === 1) run(ox + 3, cy - 8, readSays);
      else { run(ox + 3, cy - 22, [readSays[0]]); run(ox + 3, cy - 8, [[readSays[1][0].trim(), readSays[1][1]]]); }
      k.text(ox + 3, cy + (s ? 18 : 14), 'MyOS へ', { cls: 'kp-lbldim' });
      // the rule: wide, two lines at the bottom; tall, one under the row
      runLines(rgc.x, s ? rgc.y + rgc.h - 18 : L.ring.y + L.ring.h - 9, rule, rgc.w, s ? 2 : 1, 15);
    }

    // --- the paper strip: who had the CPU, run by run, over the recorded stretch; a pen replays it
    const stc = mod(L.strip, '記録紙：CPU を使ったスレッド（命令の数で）', { at: kd('kernel', 'scheduler.unsafe.mln'), title: '記録紙', sub: 'スケジューラが時間を誰に付けたか', key: 'strip' });
    if (cpu && cpu.runs && stc.h > 40) {
      const lanes = cpu.lanes, nl = lanes.length;
      const labelW = Math.min(110, stc.w * 0.26);
      const paper = { x: stc.x + labelW, y: stc.y, w: stc.w - labelW, h: stc.h - (s ? 16 : 14) };
      k.rect(paper, 'kp-paper', 3);
      const lh = paper.h / nl, total = cpu.instructions;
      const X = (i) => paper.x + (paper.w * i) / total;
      for (let j = 1; j < nl; j++) k.line(paper.x, paper.y + j * lh, paper.x + paper.w, paper.y + j * lh, 'kp-grid');
      for (let j = 1; j < 10; j++) k.line(paper.x + (j * paper.w) / 10, paper.y, paper.x + (j * paper.w) / 10, paper.y + paper.h, 'kp-grid');
      lanes.forEach(([key, label], j) => k.text(stc.x + labelW - 8, paper.y + (j + 0.5) * lh + 4, key === 'idle' ? 'idle（休み）' : label, { cls: 'kp-note', anchor: 'end', max: labelW - 22 }));
      let at = 0;
      const lit = lanes.map(() => [[0, 0]]);   // [time 0..1, on] for each lane's lamp
      for (const [a, n] of cpu.runs) {
        const x0 = X(at), x1 = X(at + n);
        const layer = (lanes[a] || [])[2];
        k.rect({ x: x0, y: paper.y + a * lh + lh * 0.22, w: Math.max(0.7, x1 - x0), h: lh * 0.56 }, layer === 'idle' ? 'kp-pen-idle' : layer === 'os' ? 'kp-pen-os' : 'kp-pen-app', 0);
        lanes.forEach((_, j) => { const on = j === a ? 1 : 0, last = lit[j][lit[j].length - 1]; if (last[1] !== on) lit[j].push([at / total, on]); });
        at += n;
      }
      for (const t2 of cpu.ticks || []) k.line(X(t2), paper.y + paper.h, X(t2), paper.y + paper.h + 4, 'kp-tick');
      k.text(paper.x, paper.y + paper.h + 13, `タイマー ${nf((cpu.ticks || []).length)} 回の刻み`, { cls: 'kp-note' });
      k.text(paper.x + paper.w, paper.y + paper.h + 13, `命令 ${man(total, '')}`, { cls: 'kp-note', anchor: 'end' });
      // the lamps beside the names, and the pen
      lanes.forEach((_, j) => k.circle(stc.x + 6, paper.y + (j + 0.5) * lh, 3.2, 'kp-off'));
      if (k.motion) {
        const dur = `${(cpu.steps || []).reduce((a2, [, sec]) => a2 + sec, 0) || 23}s`;
        const head = k.line(paper.x, paper.y - 3, paper.x, paper.y + paper.h + 3, 'kp-head');
        const move = k.el('animateTransform', { attributeName: 'transform', type: 'translate', from: '0 0', to: `${paper.w} 0`, dur, begin: 'indefinite', repeatCount: 'indefinite' }, head);
        const anims = [move];
        lit.forEach((steps, j) => {
          const on = k.circle(stc.x + 6, paper.y + (j + 0.5) * lh, 3.2, 'kp-on');
          const keyTimes = steps.map(([t2]) => t2.toFixed(5)).join(';'), values = steps.map(([, v]) => v).join(';');
          anims.push(k.el('animate', { attributeName: 'opacity', calcMode: 'discrete', keyTimes, values, dur, begin: 'indefinite', repeatCount: 'indefinite' }, on));
        });
        requestAnimationFrame(() => anims.forEach((a2) => { try { a2.beginElement(); } catch (e) { /* not shown */ } }));
      }
    }

    // --- the processes: a cabinet of drawers, the Task Manager's processes tagged
    const pc = mod(L.procs, s ? `プロセスの引き出し ${nf(F('kernel.max_procs'))}` : `プロセス ${nf(F('kernel.max_procs'))}`, { at: [kd('kernel', 'process.mln'), kd('kernel', 'loader.unsafe.mln')], title: 'プロセスの引き出し', sub: '.mbin を載せ、ページ表を持つ', key: 'procs' });
    {
      const n = F('kernel.max_procs') || 16, cols = 2, rows = Math.ceil(n / cols);
      const dw = pc.w / cols, dh = Math.min(pc.h / rows, 30);
      const shown = (cpu && cpu.tasks) || [];
      for (let i = 0; i < n; i++) {
        const r = { x: pc.x + (i % cols) * dw + 1.5, y: pc.y + Math.floor(i / cols) * dh + 1.5, w: dw - 3, h: dh - 3 };
        k.rect(r, 'kp-drawer', 2);
        const t2 = shown.find((p) => Number(p.pid) === i);
        if (t2 && r.h > 5) {
          const tg = { x: r.x + 4, y: r.y + r.h / 2 - Math.min(6, r.h / 2 - 1), w: r.w - 18, h: Math.min(12, r.h - 2) };
          k.rect(tg, 'kp-tag', 1.5);
          if (tg.h >= 10) k.text(tg.x + 3, tg.y + tg.h - 2.5, `${i} ${t2.name}`, { cls: 'kp-tagtext', max: tg.w - 5 });
        }
        if (r.h > 6) k.line(r.x + r.w - 10, r.y + r.h / 2, r.x + r.w - 5, r.y + r.h / 2, 'kp-lever');
      }
    }

    // --- the system calls: a row of toggles, up where the gate answers the number
    const yc = mod(L.calls, `システムコール ${nf(F('syscalls'))}（上がっているのは答える番号）`, { at: [kd('kernel', 'syscall.unsafe.mln'), kd('kernel', 'user_access.unsafe.mln')], title: 'システムコールの窓', sub: `${nf(F('syscalls'))} の番号。OS_CALL は MyOS へ`, key: 'calls' });
    {
      const names = F('syscall.names') || [], handled = new Set(F('syscall.handled') || []);
      const toggle = (cx, top, bw, bh, on, os) => {
        k.circle(cx, top + 4, 3.2, on ? (os ? 'kp-led-os' : 'kp-led') : 'kp-off');
        const base = { x: cx - bw / 2, y: top + 11, w: bw, h: bh };
        k.rect(base, 'kp-base', 3);
        const mid = base.y + bh / 2;
        k.line(cx, mid, cx, on ? mid - bh * 0.75 : mid + bh * 0.75, 'kp-lever');
        return base;
      };
      if (s) {
        const cw2 = yc.w / names.length;
        names.forEach((nm, i) => {
          const cx = yc.x + (i + 0.5) * cw2, on = handled.has(nm), os = nm === 'OS_CALL';
          const base = toggle(cx, yc.y, Math.min(14, cw2 * 0.64), Math.min(26, yc.h * 0.18), on, os);
          k.text(cx + 3.5, base.y + base.h + 12, `${i + 1} ${nm}${os ? ' → MyOS' : ''}`, { cls: 'kp-mono', rotate: 90, max: yc.y + yc.h - base.y - base.h - 12 });
        });
      } else {
        const cols = 2, rows = Math.ceil(names.length / cols), rh = yc.h / rows, cw2 = yc.w / cols;
        names.forEach((nm, i) => {
          const x = yc.x + Math.floor(i / rows) * cw2, top = yc.y + (i % rows) * rh, on = handled.has(nm), os = nm === 'OS_CALL';
          k.circle(x + 4, top + rh / 2, 3, on ? (os ? 'kp-led-os' : 'kp-led') : 'kp-off');
          k.rect({ x: x + 12, y: top + rh / 2 - 4, w: 16, h: 8 }, 'kp-base', 3);
          k.line(x + 20, top + rh / 2, on ? x + 26 : x + 14, top + rh / 2, 'kp-lever');
          k.text(x + 34, top + rh / 2 + 3.5, `${i + 1} ${nm}${os ? ' → MyOS' : ''}`, { cls: 'kp-mono', max: cw2 - 38 });
        });
      }
    }

    // --- the IPC channels: a rack of glass tubes
    const tc = mod(L.ipc, `IPC の筒 ${nf(F('ipc.channels'))}`, { at: kd('kernel', 'ipc.unsafe.mln'), title: 'IPC の筒', sub: `${nf(F('ipc.channels'))} 本 × ${nf((F('ipc.slots') || 1) - 1)} 通 × 24 語`, key: 'ipc' });
    {
      const n = F('ipc.channels') || 40, rows = 2, per = Math.ceil(n / rows), tw = tc.w / per, th = (tc.h - 18) / rows;
      for (let i = 0; i < n; i++) k.rect({ x: tc.x + (i % per) * tw + tw * 0.2, y: tc.y + Math.floor(i / per) * th + 2, w: tw * 0.6, h: th - 6 }, 'kp-tube', tw * 0.3);
      k.text(tc.x, tc.y + tc.h - 2, `1 本に ${nf((F('ipc.slots') || 1) - 1)} 通・1 通 24 語`, { cls: 'kp-note', max: tc.w });
    }

    // --- memory: the 32 bits of an address cut 10 / 10 / 12
    const mc = mod(L.mem, s ? 'メモリ：アドレスの 32 ビット' : 'メモリ', { at: kd('mm'), title: 'メモリ', sub: `2 段のページ表・空き枠・ヒープ ${MiB(F('kernel.heap'))}`, key: 'mem' });
    {
      const cell = mc.w / 32;
      [[0, 10, '1 段目の表'], [10, 10, '2 段目の表'], [20, 12, 'ページの中']].forEach(([from, n, nm], j) => {
        for (let i = 0; i < n; i++) k.rect({ x: mc.x + (from + i) * cell + 0.6, y: mc.y + 2, w: cell - 1.2, h: Math.min(12, mc.h * 0.3) }, j === 2 ? 'kp-off' : 'kp-on', 1.5);
        k.text(mc.x + (from + n / 2) * cell, mc.y + Math.min(12, mc.h * 0.3) + 15, s ? `${n} ${nm}` : String(n), { cls: 'kp-note', anchor: 'middle', max: n * cell - 2 });
      });
      if (mc.h > 52) k.lines(mc.x, mc.y + mc.h - (s ? 2 : 14), `ヒープ ${MiB(F('kernel.heap'))}・空き枠を数えて配る`, mc.w, { cls: 'kp-note', n: s ? 1 : 2, lh: 12 });
    }

    // --- the rest: the limits, the debug log and the sample program
    const fc = mod(L.cfg, '設定・記録・見本', { at: [kd('kernel', 'kernel_config.mln'), kd('debug'), kd('user')], title: '設定・記録・見本', sub: 'kernel_config.mln・debug/・user/', key: 'cfg' });
    if (!fc.short) k.text(fc.x, fc.y + 10, 'kernel_config・debug/・user/', { cls: 'kp-mono', max: fc.w });
  },
});

// The machine as a circuit board: the CPU and its MMU, RAM, an empty ROM socket and the display controller over a
// bus of parallel traces; below, the devices at their register offsets, each with the line that carries its cause
// bit to the interrupt controller, and the controller's line to the CPU; connectors at the edge; in the corner, the
// MyNet card with its four registers on the bus, its FIFO and its jack. Beside the board: the panel showing the
// recorded desktop on a flex cable, myemu's host side as a laptop, cpu.v as a second board with an FPGA that runs the
// same instructions, and the other machine make run-net starts, at the end of the cable (a UDP tunnel on the host).
SCENE(P('machine'), {
  lead: `myemu は機械そのもの。CPU は MMU を通してバスにつながり、RAM ${MiB(F('emu.ram'))}（firmware は ${nf(F('emu.load_address'))} 番地、カーネルは ${MiB(F('fw.kernel_base'))} から）、使われていない ROM ${MiB(F('emu.rom'))}、画面の VRAM、${hex8(F('emu.io_base'))} からの装置のレジスタが並ぶ。割り込みと例外の原因は ${nf(F('emu.causes'))} 種。MyNet カードはレジスタ ${nf((F('emu.net_regs') || []).length)} つで、受けたフレームを ${nf(F('emu.net_fifo'))} 枚まで持ち、線の先のもう 1 台とはホストの UDP でつながる。cpu.v は同じ命令を Verilog で作った別の CPU。`,
  draw(k) {
    const em = (...x) => idOf(P('machine'), 'MyEmulator（Rust）', ...x), mc = (f) => em('machine', f);
    k.css('machine', `
      .pcb-board { fill: var(--pcb); stroke: color-mix(in srgb, var(--pcb) 70%, black); stroke-width: 1.5; }
      .pcb-pad { fill: var(--copper); } .pcb-hole { fill: var(--surface-2); }
      .pcb-trace { fill: none; stroke: var(--copper); stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; opacity: 0.85; }
      .pcb-trace.thin { stroke-width: 1; }
      .pcb-under { fill: none; stroke: var(--lamp); stroke-width: 2; stroke-dasharray: 6 5; stroke-linejoin: round; }
      .pcb-via { fill: var(--pcb); stroke: var(--copper); stroke-width: 1.4; }
      .pcb-chip { fill: var(--chip); stroke: none; }
      .pcb-pin { fill: var(--pin); }
      .pcb-dot { fill: color-mix(in srgb, var(--chip-ink) 45%, transparent); }
      .pcb-ink { font: 700 11px var(--font-mono); fill: var(--chip-ink); letter-spacing: 0.04em; }
      .pcb-ink2 { font: 500 9.5px var(--font-mono); fill: color-mix(in srgb, var(--chip-ink) 75%, transparent); }
      .pcb-silk { font: 600 12px var(--font-sans); fill: var(--silk); letter-spacing: 0.03em; }
      .pcb-silk2 { font: 400 12px var(--font-sans); fill: color-mix(in srgb, var(--silk) 78%, transparent); }
      .pcb-outline { fill: none; stroke: var(--silk); stroke-width: 1; opacity: 0.75; }
      .pcb-socket { fill: color-mix(in srgb, var(--pcb) 80%, black); stroke: var(--silk); stroke-width: 1; stroke-dasharray: 3 3; }
      .pcb-can { fill: var(--pin); stroke: color-mix(in srgb, var(--pin) 60%, black); }
      .pcb-flex { fill: color-mix(in srgb, var(--l-os) 55%, var(--kraft)); opacity: 0.9; }
      .pcb-bezel { fill: var(--chip); }
      .pcb-case { fill: var(--surface); stroke: var(--border-strong); }
      .pcb-screen { fill: var(--term); }
      .pcb-term { font: 600 10px var(--font-mono); fill: var(--term-ink); }
      .pcb-termhi { font: 600 10px var(--font-mono); fill: var(--term-hi); }
      .pcb-cable { fill: none; stroke: var(--text-3); stroke-width: 2.5; stroke-linecap: round; }
      .pcb-trace.back { stroke-dasharray: 3 3; opacity: 0.6; }
      .pcb-card { fill: var(--pcb-2); stroke: color-mix(in srgb, var(--silk) 50%, transparent); stroke-width: 1; }
      .pcb-jack { fill: var(--pin); stroke: color-mix(in srgb, var(--pin) 55%, black); stroke-width: 1; }
      .pcb-jackhole { fill: var(--chip); }
      .pcb-ledg { fill: var(--led); } .pcb-leda { fill: var(--lamp); }
      .pcb-lan { fill: none; stroke: var(--lan); stroke-width: 5; stroke-linecap: round; }
      .pcb-plug { fill: color-mix(in srgb, var(--lan) 30%, var(--surface)); stroke: var(--lan); stroke-width: 1.2; }
      .pcb-lbl { font: 600 12px var(--font-sans); fill: var(--silk); letter-spacing: 0.02em; }
      .pcb-lbl2 { font: 400 12px var(--font-sans); fill: color-mix(in srgb, var(--silk) 82%, transparent); }
      .pcb-lblm { font: 500 12px var(--font-mono); fill: var(--silk); }
      .pcb-cname { font: 700 12px var(--font-mono); fill: var(--chip-ink); }
      .pcb-lanlbl { font: 600 12px var(--font-sans); fill: color-mix(in srgb, var(--lan) 70%, var(--text)); }
      .pcb-mark { font: 600 12px var(--font-sans); fill: var(--chip-ink); }
      .pcb-canmark { font: 600 12px var(--font-sans); fill: var(--chip); }
      .pcb-lblint { font: 400 12px var(--font-sans); fill: color-mix(in srgb, var(--silk) 82%, transparent); paint-order: stroke; stroke: var(--pcb); stroke-width: 3px; stroke-linejoin: round; }
    `);
    Object.assign(FONTS, { 'pcb-ink': `700 11px ${FONT_MONO}`, 'pcb-ink2': `500 9.5px ${FONT_MONO}`, 'pcb-silk': `600 12px ${FONT_SANS}`, 'pcb-silk2': `400 12px ${FONT_SANS}`, 'pcb-term': `600 10px ${FONT_MONO}`,
      'pcb-lbl': `600 12px ${FONT_SANS}`, 'pcb-lbl2': `400 12px ${FONT_SANS}`, 'pcb-lblm': `500 12px ${FONT_MONO}`, 'pcb-cname': `700 12px ${FONT_MONO}`, 'pcb-lanlbl': `600 12px ${FONT_SANS}`,
      'pcb-mark': `600 12px ${FONT_SANS}`, 'pcb-canmark': `600 12px ${FONT_SANS}`, 'pcb-lblint': `400 12px ${FONT_SANS}` });
    k.caption('基板：CPU・バス・メモリ・装置。装置は原因のビットを線で割り込みへ、割り込みは CPU へ');
    const s = k.wide;
    const B = s ? k.at(0.012, 0.09, 0.715, 0.885) : k.at(0.02, 0.085, 0.96, 0.6);
    const b = (fx, fy, fw, fh) => ({ x: B.x + fx * B.w, y: B.y + fy * B.h, w: fw * B.w, h: fh * B.h });
    k.rect(B, 'pcb-board', 12);
    for (const [x, y] of [[B.x + 13, B.y + 13], [B.x + B.w - 13, B.y + 13], [B.x + 13, B.y + B.h - 13], [B.x + B.w - 13, B.y + B.h - 13]]) { k.circle(x, y, 6.5, 'pcb-pad'); k.circle(x, y, 3.4, 'pcb-hole'); }
    const silk = (x, y, text, o = {}) => k.text(x, y, text, { cls: o.cls || 'pcb-silk', anchor: o.anchor, max: o.max });
    // a package: its pins, its body, pin 1, its markings; and the code it stands for
    const pins = (r, n, side, pl) => {
      const along = side === 't' || side === 'b' ? r.w : r.h, pitch = along / n, pw = Math.max(0.8, pitch * 0.42);
      for (let i = 0; i < n; i++) {
        const c = (i + 0.5) * pitch;
        const rr = side === 't' ? { x: r.x + c - pw / 2, y: r.y - pl, w: pw, h: pl } : side === 'b' ? { x: r.x + c - pw / 2, y: r.y + r.h, w: pw, h: pl }
          : side === 'l' ? { x: r.x - pl, y: r.y + c - pw / 2, w: pl, h: pw } : { x: r.x + r.w, y: r.y + c - pw / 2, w: pl, h: pw };
        k.rect(rr, 'pcb-pin', 0.4);
      }
    };
    const chip = (r, o = {}) => {
      const pl = o.pl ?? Math.max(2.5, Math.min(6, Math.min(r.w, r.h) * 0.06));
      for (const sd of o.sides || 'tblr') pins(r, sd === 't' || sd === 'b' ? o.nx || o.n || 10 : o.ny || o.n || 10, sd, pl);
      k.rect(r, 'pcb-chip', 2.5);
      k.circle(r.x + Math.min(7, r.w * 0.12), r.y + Math.min(7, r.h * 0.12), Math.min(2.2, r.w * 0.04), 'pcb-dot');
      const lines = (o.lines || []).filter(([text]) => text);
      lines.forEach(([text, cls], i) => k.text(r.x + r.w / 2, r.y + r.h / 2 + (i - (lines.length - 1) / 2) * 13 + 4, text, { cls: cls || 'pcb-ink', anchor: 'middle', max: r.w - 8 }));
      if (o.hit) k.hit({ x: r.x - pl - 2, y: r.y - pl - 2, w: r.w + 2 * pl + 4, h: r.h + 2 * pl + 4 }, { rx: 4, layer: 'emu', ...o.hit });
      return r;
    };
    // a trace: down (or up) from a, a 45-degree run across, then on to b
    const trace = (a, bb, cls = 'pcb-trace') => {
      const dx = bb[0] - a[0], dy = bb[1] - a[1], run = Math.min(Math.abs(dx), Math.abs(dy) * 0.8);
      const sx = Math.sign(dx), sy = Math.sign(dy) || 1, my = a[1] + (dy - sy * run) / 2;
      const d = Math.abs(dx) <= Math.abs(dy) * 0.8
        ? `M${a[0]},${a[1]} V${my} L${a[0] + dx},${my + sy * run} V${bb[1]}`
        : `M${a[0]},${a[1]} L${a[0] + sx * Math.abs(dy) * 0.5},${a[1] + dy * 0.5} H${bb[0] - sx * Math.abs(dy) * 0.5} L${bb[0]},${bb[1]}`;
      return k.path(d, cls);
    };
    const via = (x, y) => k.circle(x, y, 2.6, 'pcb-via');

    // the bus: parallel traces across the board
    const bus = b(0.04, 0.475, 0.92, 0.075), nb = 6;
    for (let i = 0; i < nb; i++) { const y = bus.y + (i + 0.5) * (bus.h / nb); k.line(bus.x, y, bus.x + bus.w, y, 'pcb-trace thin'); }
    k.hit({ x: bus.x - 4, y: bus.y - 4, w: bus.w + 8, h: bus.h + 8 }, { at: mc('memory_bus.rs'), title: 'バス', sub: '番地で行き先を選ぶ', layer: 'emu' });
    silk(bus.x + 2, bus.y - 5, ['BUS · memory_bus.rs · 番地で行き先を選ぶ', 'BUS · memory_bus.rs', 'BUS'].find((t) => k.textWidth(t, 'pcb-silk') <= bus.w * 0.7), { max: bus.w * 0.7 });
    const toBus = (r, n, at = 'b') => {
      for (let i = 0; i < n; i++) {
        const x = r.x + r.w * ((i + 1) / (n + 1)), y0 = at === 'b' ? r.y + r.h + 6 : r.y - 6, yb = at === 'b' ? bus.y + (i % nb + 0.5) * (bus.h / nb) : bus.y + bus.h - (i % nb + 0.5) * (bus.h / nb);
        k.line(x, y0, x, yb, 'pcb-trace thin');
        via(x, yb);
      }
    };

    // the top row: CPU, MMU, RAM, the empty ROM socket, the display controller
    const side = Math.min(B.h * 0.27, B.w * 0.25);
    const cpuR = { x: B.x + B.w * 0.06, y: B.y + B.h * 0.08, w: side, h: side };
    const regs = ['r0 r1 r2 r3', 'r4 r5 r6 r7', 'pc sp bp sr lr'];
    chip(cpuR, { n: 12, lines: [['CPU', 'pcb-ink'], [side > 120 ? '13 REG · 39 OPS' : '13 REG', 'pcb-ink2'], ...(side > 120 ? regs.map((x) => [x, 'pcb-ink2']) : [])],
      hit: { at: [em('instruction.rs'), mc('cpu.rs'), mc('cpu_exec.rs'), mc('registers.rs'), mc('stack.rs')], title: 'CPU', sub: '13 のレジスタ・39 の命令' } });
    silk(cpuR.x, cpuR.y - 10, 'U1');
    const ms = side * 0.5;
    const mmuR = { x: cpuR.x + cpuR.w + B.w * 0.06, y: cpuR.y + (cpuR.h - ms) / 2, w: ms, h: ms };
    chip(mmuR, { n: 7, lines: [['MMU', 'pcb-ink'], [ms > 70 ? 'TLB' : '', 'pcb-ink2']], hit: { at: mc('mmu.rs'), title: 'MMU', sub: 'TLB・ページ表' } });
    silk(mmuR.x, mmuR.y - 10, 'U2');
    // CPU to MMU: a fan of short traces
    for (let i = 0; i < 4; i++) { const y = mmuR.y + mmuR.h * (0.2 + i * 0.2); k.line(cpuR.x + cpuR.w + 6, y, mmuR.x - 6, y, 'pcb-trace thin'); }
    const ramR = b(0.505, 0.05, 0.22, 0.33);
    k.rect(ramR, 'pcb-outline', 3);
    silk(ramR.x + 4, ramR.y - 5, `RAM ${MiB(F('emu.ram'))}`);
    const foot = s ? 44 : 0, rq = k.inset({ ...ramR, h: ramR.h - foot }, 10, 12), cw = (rq.w - 10) / 2, ch = (rq.h - 14) / 2;
    for (let i = 0; i < 4; i++) chip({ x: rq.x + (i % 2) * (cw + 10) + 4, y: rq.y + Math.floor(i / 2) * (ch + 14), w: cw - 8, h: ch }, { sides: 'lr', n: 8, pl: 3 });
    const fwAt = hex8(F('emu.load_address')), kAt = hex8(F('fw.kernel_base'));
    k.hit(ramR, { at: [mc('ram.rs'), mc('guest_memory.rs')], title: `RAM ${MiB(F('emu.ram'))}`, sub: `firmware は ${fwAt} 番地、カーネルは ${kAt} から（記録では ${KB(DATA.measures.bytes.total)}）`, layer: 'emu', rx: 4 });
    if (s) {
      // where the two images go; the kernel's size is the bytes recording's, and says so
      [`${fwAt} firmware`, `${kAt} カーネル`, `カーネルは記録で ${KB(DATA.measures.bytes.total)}`].forEach((t, i) => silk(ramR.x + 8, ramR.y + ramR.h - 35 + i * 14, t, { cls: 'pcb-silk2', max: ramR.w - 12 }));
    }
    const romR = b(0.77, 0.09, 0.08, 0.29);
    k.rect(romR, 'pcb-socket', 3);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 9; j++) k.circle(romR.x + romR.w * (i ? 0.78 : 0.22), romR.y + romR.h * ((j + 0.6) / 9.6), Math.min(2.6, romR.w * 0.07), 'pcb-pad');
    silk(romR.x + romR.w / 2, romR.y - 20, 'ROM', { anchor: 'middle' });
    silk(romR.x + romR.w / 2, romR.y - 5, s ? `${MiB(F('emu.rom'))} 未実装` : '未実装', { cls: 'pcb-silk2', anchor: 'middle' });
    const vramR = b(0.885, 0.1, 0.075, 0.2);
    chip(vramR, { sides: 'lr', n: 6, lines: [[vramR.w > 40 ? 'VRAM' : '', 'pcb-ink2']], hit: { at: [mc('display.rs'), mc('host_display.rs'), mc('shm_present.rs'), mc('png.rs')], title: '画面', sub: 'VRAM 0x30000000 を窓に出す' } });
    silk(vramR.x, vramR.y - 5, 'U8');
    toBus(cpuR, 4); toBus(mmuR, 2); toBus(ramR, 3); toBus(romR, 2); toBus(vramR, 2);

    // the devices: each at its offset from 0x24000000, with the cause bit it raises (constants.rs). Wide, each name is
    // printed on its chip and its offset under it. Tall, the chips are too narrow for a name across, so the name runs
    // down the chip, the way Japanese is written in columns, and the chips are a little taller to hold it; nothing is
    // printed between the chips and the line their cause bits take
    const IO = F('emu.io_regs') || {}, BIT = Object.fromEntries(F('emu.cause_bits') || []), SEEN = new Set(F('kernel.irq_handled') || []);
    const off = (reg) => (IO[reg] == null ? '?' : `+0x${IO[reg].toString(16).toUpperCase().padStart(2, '0')}`);
    const mask = (cause) => (cause && BIT[cause] != null ? 2 ** BIT[cause] : null);
    const down = (x, y, text, cls) => {
      const t = k.text(x, y, text, { cls, anchor: 'middle' });
      if (t) { t.setAttribute('writing-mode', 'vertical-rl'); t.style.textOrientation = 'mixed'; }
    };
    const devs = [
      ['シリアル', 'SERIAL_TX', 'SERIAL', mc('serial.rs')], ['SSD', 'SSD_CMD', 'SSD', mc('ssd.rs')], ['DMA2D', 'DMA2D_DEST', null, mc('dma2d.rs')], ['マウス', 'MOUSE_X', 'MOUSE', mc('mouse.rs')],
      ['キー', 'KBD_EVT_STATUS', 'KEYBOARD', mc('keyboard.rs')], ['自動操作', 'AUTOMATION_RX', 'AUTOMATION', em('control_stdio.rs')],
    ];
    const pitch = B.w * 0.1, devY = B.y + B.h * 0.62;
    const devH = s ? B.h * 0.1 : Math.max(B.h * 0.1, Math.max(...[...devs.map(([name]) => name), 'タイマー'].map((t) => k.textWidth(t, 'pcb-mark'))) + 8);
    const irqLine = B.y + B.h * 0.81;
    const ioBytes = F('emu.io_base') != null && F('emu.io_end') != null ? F('emu.io_end') - F('emu.io_base') + 1 : null;
    silk(B.x + B.w * 0.04, devY - 9, s ? `装置のレジスタ ${hex8(F('emu.io_base'))}〜（${nf(ioBytes)} バイト）` : `装置 ${hex8(F('emu.io_base'))}〜`, { cls: 'pcb-lbl', max: B.w * 0.6 });
    // wide, the words under a part start at its left edge, or as far left of its cause line as they need to keep clear
    // of it, but no further than the line or the words of the part before
    let clearOf = B.x + 16;
    const under = (x0, lineX, texts, y0) => {
      const tw = Math.max(...texts.map((t) => k.textWidth(t, 'pcb-lbl2')));
      const x = Math.max(clearOf, lineX == null ? x0 : Math.min(x0, lineX - 5 - tw));
      texts.forEach((t, j) => silk(x, y0 + j * 14, t, { cls: 'pcb-lbl2', max: (lineX == null ? x0 + pitch - 6 : lineX - 5) - x }));
      clearOf = Math.max(x + tw + 8, lineX == null ? 0 : lineX + 5);
    };
    const devRects = devs.map(([name, reg, cause, id], i) => {
      const r = { x: B.x + B.w * 0.05 + i * pitch, y: devY, w: pitch * 0.66, h: devH }, m = mask(cause);
      chip(r, { sides: 'tb', n: 4, pl: 3, lines: [[s ? name : '', 'pcb-ink2']], hit: { at: id, title: `${name} ${off(reg)}`, sub: m ? `原因 ${m}${SEEN.has(cause) ? '' : '（カーネルは見ない）'}` : '画面を塗る' } });
      if (s) under(r.x, m ? r.x + r.w * 0.75 : null, [off(reg)], r.y + r.h + 16);
      else down(r.x + r.w / 2, r.y + r.h / 2, name, 'pcb-mark');
      k.line(r.x + r.w / 2, r.y - 4, r.x + r.w / 2, bus.y + bus.h, 'pcb-trace thin');
      via(r.x + r.w / 2, bus.y + bus.h - 2);
      if (m) {
        const x = r.x + r.w * 0.75;
        k.line(x, r.y + r.h + 4, x, irqLine, 'pcb-trace');
        via(x, irqLine);
        silk(x + 4, irqLine - 4, String(m), { cls: 'pcb-lbl2' });
      }
      return r;
    });
    // the timer: a crystal can; tall, standing up, with its name stamped down it
    const tx = B.x + B.w * 0.05 + devs.length * pitch, tr = s ? { x: tx, y: devY + devH * 0.15, w: pitch * 0.7, h: devH * 0.7 } : { x: tx, y: devY, w: pitch * 0.7, h: devH };
    const tickMs = nf((F('emu.timer_period_us') || 0) / 1000);
    k.rect(tr, 'pcb-can', Math.min(tr.w, tr.h) / 2);
    k.hit({ x: tr.x - 3, y: tr.y - 3, w: tr.w + 6, h: tr.h + 6 }, { at: mc('timer.rs'), title: `タイマー ${off('TIMER')}`, sub: `原因 ${nf(mask('TIMER'))}・実時間 ${tickMs} ms ごと（前から ${nf(F('emu.tick'))} 命令はあける）`, layer: 'emu' });
    if (s) under(tr.x, tr.x + tr.w * 0.75, ['タイマー', `${tickMs} ms ごと`], devY + devH + 16);
    else down(tr.x + tr.w / 2, tr.y + tr.h / 2, 'タイマー', 'pcb-canmark');
    k.line(tr.x + tr.w * 0.75, tr.y + tr.h, tr.x + tr.w * 0.75, irqLine, 'pcb-trace');
    via(tr.x + tr.w * 0.75, irqLine);
    silk(tr.x + tr.w * 0.75 + 4, irqLine - 4, String(mask('TIMER')), { cls: 'pcb-lbl2' });
    // the interrupt controller, and its line to the CPU on the board's other layer: up from the controller, along
    // above the bus, and into the CPU's side
    const icR = b(0.85, 0.6, 0.11, 0.17), icX = icR.x + icR.w * 0.3;
    chip(icR, { n: 6, lines: [['IRQ', 'pcb-ink'], [off('IRQ_VECTOR'), 'pcb-ink2']], hit: { at: [mc('interrupt_controller.rs'), mc('interrupts.rs')], title: `割り込み ${off('IRQ_VECTOR')}`, sub: `原因の語に ${nf(F('emu.causes'))} 種` } });
    const runY = B.y + B.h * 0.425, leftX = B.x + B.w * 0.028;
    k.path(`M${icX},${icR.y - 6} V${runY} H${leftX} V${cpuR.y + cpuR.h / 2} H${cpuR.x - 6}`, k.motion ? 'pcb-under march' : 'pcb-under');
    silk(leftX + 6, runY - 5, 'INT：割り込みの線（裏の層）', { cls: 'pcb-lblint', max: mmuR.x + mmuR.w - leftX });

    // the MyNet card: a small board of its own in the corner. Its four registers go up to the bus on four lines, its
    // cause bit to the others' line; the frames it has taken wait in its FIFO; the cable in its jack goes to the other
    // machine (net.rs; the numbers from constants.rs)
    const netRegs = F('emu.net_regs') || [], netBit = mask('NET'), fifo = F('emu.net_fifo'), pair = F('net.pair') || [], subnet = (F('net.subnet') || []).join('.');
    const ipOf = (mac) => (subnet && mac ? `${subnet}.${parseInt(mac.split(':').pop(), 16)}` : '?');
    const regOff = (nm) => off(`NET_${nm}`), base = netRegs.length ? regOff(netRegs[0][0]) : '?';
    // wide, in the corner right of the timer; tall, under the interrupt controller, short of the board's corner hole
    const card = s ? b(0.715, 0.835, 0.255, 0.15) : { x: B.x + B.w * 0.615, y: B.y + B.h * 0.86, w: B.w * 0.385 - 24, h: B.h * 0.125 };
    const regX = s ? netRegs.map((_, j) => B.x + B.w * (0.778 + j * 0.012)) : [B.x + B.w * 0.77];
    // wide, the cause line comes down left of the register lines, with its number between them
    const causeX = s ? regX[0] - 13 - k.textWidth(String(netBit), 'pcb-lbl2') : regX[0] + 14;
    const netSub = `原因 ${netBit ?? '?'}・受けたフレームは FIFO に ${nf(fifo)} 枚まで・CMD に ${(F('emu.net_cmds') || []).map(([n, v]) => `${v} ${n}`).join('・')} を書くとすぐ済む`;
    // the cause line passes under the register lines: two vias and a stretch on the other layer
    const hop = [regX[0] - 5, regX[regX.length - 1] + 7];
    k.line(devRects[0].x + devRects[0].w * 0.75, irqLine, hop[0], irqLine, 'pcb-trace');
    k.line(hop[0], irqLine, hop[1], irqLine, 'pcb-trace back');
    k.line(hop[1], irqLine, icX, irqLine, 'pcb-trace');
    k.line(icX, irqLine, icX, icR.y + icR.h + 6, 'pcb-trace');
    via(hop[0], irqLine);
    via(hop[1], irqLine);
    if (s) silk(devRects[0].x + devRects[0].w * 0.75 + 8, irqLine + 16, '原因のビット', { cls: 'pcb-lbl2' });
    // the register lines, each to a line of the bus; the cause line, to the others
    regX.forEach((x, j) => {
      const yb = bus.y + bus.h - ((j % nb) + 0.5) * (bus.h / nb);
      k.line(x, card.y - 2, x, yb, 'pcb-trace thin');
      via(x, yb);
      k.rect({ x: x - 3, y: card.y - 1, w: 6, h: 8 }, 'pcb-pad', 1);
    });
    k.line(causeX, card.y - 2, causeX, irqLine, 'pcb-trace');
    via(causeX, irqLine);
    k.rect({ x: causeX - 3, y: card.y - 1, w: 6, h: 8 }, 'pcb-pad', 1);
    // its number: wide, over the line like the others'; tall, under it, clear of the controller's line
    silk(causeX + 5, s ? irqLine - 4 : irqLine + 15, String(netBit), { cls: 'pcb-lbl2' });
    // the card, its controller and its FIFO, each as wide as its markings
    k.rect(card, 'pcb-card', 4);
    for (const [x, y] of [[card.x + 8, card.y + card.h - 8], [card.x + card.w - 8, card.y + 8]]) { k.circle(x, y, 3.6, 'pcb-pad'); k.circle(x, y, 1.8, 'pcb-hole'); }
    // (tall, the card is narrow: the chips keep less room round their markings)
    const marked = (t) => k.textWidth(t, 'pcb-cname') + (s ? 16 : 10);
    const cs = s ? clamp(card.h - 16 - 2 * 15 - 12, 28, 52) : Math.min(card.h * 0.62, 40);
    const ctl = { x: card.x + (s ? 24 : 10), y: card.y + (s ? 16 : (card.h - cs) / 2), w: Math.max(s ? cs : cs * 1.25, marked('MyNet'), marked(base)), h: cs };
    chip(ctl, { n: s ? 7 : 5, pl: 3, lines: [['MyNet', 'pcb-cname'], [base, 'pcb-cname']] });
    const ffLines = [['FIFO', 'pcb-cname'], [`×${nf(fifo)}`, 'pcb-cname']];
    const ff = { x: ctl.x + ctl.w + (s ? 18 : 8), y: ctl.y + ctl.h * 0.08, w: Math.max(s ? cs * 0.78 : cs * 0.92, ...ffLines.map(([t]) => marked(t))), h: ctl.h * 0.84 };
    chip(ff, { sides: 'lr', n: s ? 6 : 4, pl: 3, lines: ffLines });
    // card traces: the controller to its pads, the FIFO beside it
    for (const x of [...regX, causeX]) k.path(`M${x},${card.y + 6} V${card.y + 10} L${clamp(x, ctl.x + 6, ctl.x + ctl.w - 6)},${ctl.y - 5}`, 'pcb-trace thin');
    for (let j = 0; j < 3; j++) { const y = ff.y + ff.h * (0.25 + j * 0.25); k.line(ctl.x + ctl.w + 4, y, ff.x - 4, y, 'pcb-trace thin'); }
    // the jack, over the board's edge: wide, at the right; tall, at the bottom
    const jw = s ? 40 : 30, jh = s ? 46 : 32;
    const jack = s ? { x: B.x + B.w - jw * 0.45, y: card.y + card.h * 0.42 - jh / 2, w: jw, h: jh } : { x: card.x + card.w - jw - 24, y: B.y + B.h - jh * 0.5, w: jw, h: jh };
    k.path(s ? `M${ff.x + ff.w + 4},${ff.y + ff.h / 2} H${jack.x - 2}` : `M${ff.x + ff.w / 2},${ff.y + ff.h + 4} L${jack.x + jw / 2},${jack.y - 2}`, 'pcb-trace');
    const socket = (j, opening) => {
      k.rect(j, 'pcb-jack', 3);
      const hl = opening === 'r' ? { x: j.x + jw * 0.45, y: j.y + jh * 0.22, w: jw * 0.5, h: jh * 0.56 } : opening === 'l' ? { x: j.x + jw * 0.05, y: j.y + jh * 0.22, w: jw * 0.5, h: jh * 0.56 }
        : opening === 'b' ? { x: j.x + jw * 0.2, y: j.y + jh * 0.5, w: jw * 0.6, h: jh * 0.45 } : { x: j.x + jw * 0.2, y: j.y + jh * 0.05, w: jw * 0.6, h: jh * 0.45 };
      k.rect(hl, 'pcb-jackhole', 2);
      return hl;
    };
    const hole = socket(jack, s ? 'r' : 'b');
    k.circle(s ? jack.x + jw * 0.7 : jack.x + jw * 0.12, s ? jack.y + 5 : jack.y + jh * 0.72, 2.6, 'pcb-ledg');
    k.circle(s ? jack.x + jw * 0.7 : jack.x + jw * 0.88, s ? jack.y + jh - 5 : jack.y + jh * 0.72, 2.6, 'pcb-leda');
    // wide, the card's silk under its chips: the four registers and where they are, in two columns when they fit,
    // else their names in a row and the range they take
    if (s && netRegs.length) {
      const y1 = ctl.y + ctl.h + 18, colW = (card.w - 22) / 2, cells = netRegs.map(([nm]) => `${nm} ${regOff(nm)}`);
      if (Math.max(...cells.map((t) => k.textWidth(t, 'pcb-lblm'))) <= colW - 6) cells.forEach((t, j) => silk(card.x + 16 + (j % 2) * colW, y1 + Math.floor(j / 2) * 15, t, { cls: 'pcb-lblm' }));
      else {
        silk(card.x + 16, y1, netRegs.map(([nm]) => nm).join(' '), { cls: 'pcb-lblm', max: card.w - 22 });
        silk(card.x + 16, y1 + 15, `${base}〜${regOff(netRegs[netRegs.length - 1][0])}`, { cls: 'pcb-lblm', max: card.w - 22 });
      }
    }
    k.hit({ x: card.x - 2, y: card.y - 4, w: (s ? jack.x + jack.w : card.x + card.w) - card.x + 4, h: (s ? card.h : jack.y + jack.h - card.y) + 8 },
      { at: [mc('net.rs')], title: `MyNet カード ${base}`, sub: netSub, layer: 'emu', rx: 5, key: 'mynet' });
    // connectors at the edge
    const conY = B.y + B.h * 0.885, conH = B.h * 0.06;
    const con = (i, w, label, kind) => {
      const r = { x: devRects[i].x, y: conY, w, h: conH };
      if (kind === 'din') { k.circle(r.x + conH / 2 + 2, r.y + conH / 2, conH / 2, 'pcb-can'); k.circle(r.x + conH / 2 + 2, r.y + conH / 2, conH / 5, 'pcb-hole'); }
      else { k.rect(r, kind === 'sata' ? 'pcb-chip' : 'pcb-outline', 2); if (kind !== 'sata') for (let j = 0; j < 4; j++) k.circle(r.x + (j + 0.5) * (w / 4), r.y + conH / 2, Math.min(2.4, w / 12), 'pcb-pad'); }
      if (kind === 'sata' && s) k.text(r.x + w / 2, r.y + conH / 2 + 3.5, label, { cls: 'pcb-ink2', anchor: 'middle', max: w - 6 });
      else if (kind === 'sata' && k.textWidth(label, 'pcb-mark') <= w - 6) k.text(r.x + w / 2, r.y + conH / 2 + 4.5, label, { cls: 'pcb-mark', anchor: 'middle' });
      else if (s) silk(r.x + (kind === 'din' ? conH + 8 : w + 5), r.y + conH / 2 + 4, label, { cls: 'pcb-silk2', max: pitch - (kind === 'din' ? conH + 8 : w + 5) });
    };
    con(0, pitch * 0.45, 'J1', 'pins');
    con(1, pitch * (s ? 0.9 : 1.6), 'disk.img', 'sata');
    con(3, 0, 'J3', 'din');
    con(4, 0, 'J4', 'din');
    con(5, pitch * 0.45, 'stdio', 'pins');

    // beside the board: the panel, the host, the FPGA, and the other machine the cable goes to. Tall, the other
    // machine has the row under the board, where its cable comes out, and the other three share the last row
    const R = s ? { lcd: k.at(0.745, 0.09, 0.24, 0.3), host: k.at(0.745, 0.43, 0.24, 0.235), fpga: k.at(0.745, 0.69, 0.24, 0.085), peer: k.at(0.81, 0.79, 0.175, 0.185) }
      : { peer: k.at(0.02, 0.745, 0.96, 0.115), lcd: k.at(0.02, 0.87, 0.3, 0.12), host: k.at(0.34, 0.87, 0.3, 0.12), fpga: k.at(0.66, 0.87, 0.32, 0.12) };
    // the panel on its flex cable
    const L = R.lcd, sc = Math.min((L.w - 16) / 1024, (L.h - 16) / 768);
    const scr = { x: L.x + (L.w - 1024 * sc) / 2, y: L.y + 8, w: 1024 * sc, h: 768 * sc };
    k.rect({ x: scr.x - 7, y: scr.y - 7, w: scr.w + 14, h: scr.h + 14 }, 'pcb-bezel', 6);
    k.image(k.picture('desktop.png'), scr);
    if (s) k.path(`M${vramR.x + vramR.w + 4},${vramR.y + vramR.h * 0.3} C${L.x - 14},${vramR.y + vramR.h * 0.3} ${L.x - 20},${scr.y + scr.h + 30} ${scr.x + 10},${scr.y + scr.h + 7} l14,0 C${L.x - 6},${scr.y + scr.h + 24} ${L.x - 4},${vramR.y + vramR.h * 0.6} ${vramR.x + vramR.w + 4},${vramR.y + vramR.h * 0.6} Z`, 'pcb-flex');
    k.hit({ x: scr.x - 7, y: scr.y - 7, w: scr.w + 14, h: scr.h + 14 }, { at: [mc('display.rs'), mc('host_display.rs'), mc('shm_present.rs'), mc('png.rs')], title: '画面', sub: 'VRAM を窓や PNG に出す', layer: 'emu', key: 'panel' });
    // myemu's host side: a laptop with what it does on its screen
    const Hh = R.host, lid = { x: Hh.x + Hh.w * 0.08, y: Hh.y, w: Hh.w * 0.84, h: Hh.h * 0.78 };
    k.rect(lid, 'pcb-bezel', 6);
    const scr2 = k.inset(lid, 6);
    k.rect(scr2, 'pcb-screen', 3);
    k.path(`M${Hh.x},${lid.y + lid.h + Hh.h * 0.18} L${lid.x},${lid.y + lid.h} H${lid.x + lid.w} L${Hh.x + Hh.w},${lid.y + lid.h + Hh.h * 0.18} Z`, 'pcb-case');
    const host = [
      [[em('main.rs'), em('app.rs'), em('cli.rs'), em('loader.rs'), em('signals.rs'), em('constants.rs'), em('build.rs'), em('Makefile')], '起動と設定', 'firmware を 0 番地に置く'],
      [[mc('mod.rs'), mc('run_loop.rs'), mc('execution_state.rs'), mc('devices.rs'), mc('diagnostics.rs')], '回す輪', '命令を進め、装置を見る'],
      [[mc('profiler.rs'), mc('trace.rs'), mc('timeline.rs')], '記録', 'MyProfiler へ'],
    ];
    k.text(scr2.x + 6, scr2.y + 13, '$ myemu', { cls: 'pcb-termhi' });
    const lh = (scr2.h - 20) / host.length;
    host.forEach(([ids, name, sub], i) => {
      const r = { x: scr2.x + 3, y: scr2.y + 18 + i * lh, w: scr2.w - 6, h: lh - 2 };
      k.text(r.x + 4, r.y + Math.min(lh * 0.5, 13), `▸ ${name}`, { cls: 'pcb-term', max: r.w - 8 });
      if (lh > 26) k.text(r.x + 14, r.y + Math.min(lh * 0.5, 13) + 12, sub, { cls: 'pcb-term', max: r.w - 18 });
      k.hit(r, { at: ids, title: name, sub, layer: 'emu', rx: 3 });
    });
    if (s) k.path(`M${B.x + B.w - 2},${B.y + B.h * 0.45} C${B.x + B.w + 16},${B.y + B.h * 0.45} ${Hh.x - 22},${lid.y + lid.h * 0.85} ${Hh.x + 4},${lid.y + lid.h + 6}`, 'pcb-cable');
    // cpu.v: a second, smaller board with an FPGA; tall, its words under the chip
    const Fp = R.fpga;
    k.rect(Fp, 'pcb-board', 8);
    const fs = s ? Math.min(Fp.h * 0.56, Fp.w * 0.3) : Math.min(Fp.h * 0.42, Fp.w * 0.3), fr = s ? { x: Fp.x + Fp.w * 0.08, y: Fp.y + (Fp.h - fs) / 2, w: fs, h: fs } : { x: Fp.x + 12, y: Fp.y + 10, w: fs, h: fs };
    chip(fr, { n: 9, lines: [['FPGA', 'pcb-ink2']] });
    if (s) {
      k.text(fr.x + fr.w + 14, Fp.y + Fp.h / 2 - 2, 'cpu.v（Verilog）', { cls: 'pcb-silk' });
      k.text(fr.x + fr.w + 14, Fp.y + Fp.h / 2 + 12, '同じ命令の別の CPU', { cls: 'pcb-silk2', max: Fp.x + Fp.w - fr.x - fr.w - 20 });
    } else {
      k.text(Fp.x + 12, Fp.y + Fp.h - 23, ['cpu.v（Verilog）', 'cpu.v'].find((t) => k.textWidth(t, 'pcb-silk') <= Fp.w - 20), { cls: 'pcb-silk', max: Fp.w - 20 });
      k.text(Fp.x + 12, Fp.y + Fp.h - 9, ['同じ命令の別の CPU', '別の CPU'].find((t) => k.textWidth(t, 'pcb-silk2') <= Fp.w - 20), { cls: 'pcb-silk2', max: Fp.w - 20 });
    }
    k.hit(Fp, { at: P('machine', 'cpu.v（Verilog）'), title: 'cpu.v', sub: '同じ命令の CPU（Verilog）', layer: 'emu', rx: 8 });

    // the other machine, B, as make run-net starts it: the same board in small, with its own CPU, RAM and MyNet card,
    // whose jack takes the other end of the cable. The cable is the UDP tunnel the two emulators keep on the host.
    const Pe = R.peer, [me, other] = [pair[0] || [], pair[1] || []];
    k.rect(Pe, 'pcb-board', 8);
    for (const [x, y] of [[Pe.x + 8, Pe.y + 8], [Pe.x + Pe.w - 8, Pe.y + 8], [Pe.x + 8, Pe.y + Pe.h - 8], [Pe.x + Pe.w - 8, Pe.y + Pe.h - 8]]) { k.circle(x, y, 3.4, 'pcb-pad'); k.circle(x, y, 1.7, 'pcb-hole'); }
    // its silk, each line in the longest of its forms that fits
    const ports = `${me[2] ?? '?'} ⇄ ${other[2] ?? '?'}`;
    const peerLines = [[[`もう 1 台：MyComputer ${other[0] || '?'}`, `もう 1 台（${other[0] || '?'}）`], 'pcb-lbl'], [[`MAC ${other[1] || '?'}`, other[1] || '?'], 'pcb-lblm'],
      [[`IP ${ipOf(other[1])}/${nf(F('net.prefix'))}`], 'pcb-lblm'], [[`線：UDP ${ports}`, `UDP ${ports}`], 'pcb-lbl2']];
    const roomT = s ? Pe.w - 34 : Pe.w * 0.5 - 16;
    const said = peerLines.map(([forms, cls]) => [forms.find((t) => k.textWidth(t, cls) <= roomT), cls]).filter(([t]) => t);
    // wide, the words on top and the parts in a row under them, the jack on the left at the card; tall, the words on
    // the left and the parts on the right, the jack on top under the board's own, so the cable drops straight
    const nLines = s ? Math.min(said.length, Math.max(3, Math.floor((Pe.h - 70) / 16))) : Math.min(said.length, Math.floor((Pe.h - 14) / 16));
    said.slice(0, nLines).forEach(([t, cls], i) => silk(Pe.x + 16, Pe.y + 20 + i * 16, t, { cls }));
    const textW = Math.max(...said.slice(0, nLines).map(([t, cls]) => k.textWidth(t, cls)));
    const pr = s ? { x: Pe.x + 10, y: Pe.y + 20 + nLines * 16, w: Pe.w - 20, h: Pe.h - 30 - nLines * 16 } : { x: Pe.x + 16 + textW + 18, y: Pe.y + 10, w: Pe.w - textW - 52, h: Pe.h - 20 };
    // (wide, the jack stays clear of the board's corner hole under it)
    const pj = s ? { x: Pe.x - jw * 0.45, y: Math.min(pr.y + pr.h / 2 - jh / 2, Pe.y + Pe.h - 16 - jh), w: jw, h: jh } : { x: jack.x, y: Pe.y - jh * 0.5, w: jw, h: jh };
    // its MyNet card, at the jack, with its controller
    const pcard = s ? { x: Pe.x + 4, y: pj.y + jh * 0.2, w: Math.min(pr.w * 0.36, 70), h: jh * 0.6 } : { x: pj.x - 12, y: Pe.y + 5, w: jw + 40, h: jh * 0.6 + 8 };
    k.rect(pcard, 'pcb-card', 3);
    const pc = s ? { x: pcard.x + pcard.w - 24, y: pcard.y + (pcard.h - 16) / 2, w: 16, h: 16 } : { x: pj.x + jw + 10, y: pcard.y + (pcard.h - 16) / 2, w: 16, h: 16 };
    chip(pc, { n: 3, pl: 2 });
    // its CPU and RAM on the rest, with the bus between them and a trace to the card
    {
      const room = s ? { x: pcard.x + pcard.w + 14, y: pr.y, w: pr.x + pr.w - pcard.x - pcard.w - 14, h: pr.h } : { x: pr.x, y: pr.y + 4, w: pcard.x - pr.x - 18, h: pr.h - 4 };
      const c = Math.max(10, Math.min(room.h - 6, room.w * 0.34, 46)), cpu = { x: room.x + 3, y: room.y + (room.h - c) / 2, w: c, h: c };
      chip(cpu, { n: 7, pl: 2 });
      const rw = Math.max(5, Math.min(c * 0.28, 13)), rh = c * 0.78, gx = cpu.x + c + 16;
      let last = gx;
      for (let i = 0; i < 4 && gx + i * (rw + 7) + rw + 3 <= room.x + room.w; i++) { chip({ x: gx + i * (rw + 7), y: cpu.y + (c - rh) / 2, w: rw, h: rh }, { sides: 'lr', n: 5, pl: 2 }); last = gx + i * (rw + 7) + rw; }
      for (let j = 0; j < 3; j++) { const y = cpu.y + c * (0.3 + j * 0.2); k.line(cpu.x + c + 3, y, last, y, 'pcb-trace thin'); }
      k.path(s ? `M${pc.x + pc.w + 3},${pc.y + pc.h / 2} H${cpu.x - 3}` : `M${pc.x + pc.w / 2},${pc.y + pc.h + 3} V${cpu.y + c * 0.5} H${last + 3}`, 'pcb-trace thin');
    }
    const phole = socket(pj, s ? 'l' : 't');
    // the cable between the two plugs: wide, sagging between the boards; tall, dropping straight down
    const c0 = s ? [hole.x + hole.w, hole.y + hole.h / 2] : [hole.x + hole.w / 2, hole.y + hole.h];
    const c1 = s ? [phole.x, phole.y + phole.h / 2] : [phole.x + phole.w / 2, phole.y];
    k.path(s ? `M${c0[0]},${c0[1]} C${c0[0] + 22},${c0[1] + 16} ${c1[0] - 22},${c1[1] + 16} ${c1[0]},${c1[1]}` : `M${c0[0]},${c0[1]} L${c1[0]},${c1[1]}`, 'pcb-lan');
    const plug = (p, horizontal) => k.rect(horizontal ? { x: p[0] - 5, y: p[1] - 4, w: 10, h: 8 } : { x: p[0] - 4, y: p[1] - 5, w: 8, h: 10 }, 'pcb-plug', 1.5);
    plug(c0, s);
    plug(c1, s);
    // what the cable is: wide, over it between the boards, on two lines when one does not fit; tall, beside it
    if (s) {
      const gap = Pe.x - (B.x + B.w) - 8, cx0 = (B.x + B.w + Pe.x) / 2, top = Math.min(jack.y, pj.y) - 10;
      if (k.textWidth('UDP のトンネル', 'pcb-lanlbl') <= gap) k.text(cx0, top, 'UDP のトンネル', { cls: 'pcb-lanlbl', anchor: 'middle' });
      else { k.text(cx0, top - 15, 'UDP の', { cls: 'pcb-lanlbl', anchor: 'middle', max: gap }); k.text(cx0, top, 'トンネル', { cls: 'pcb-lanlbl', anchor: 'middle', max: gap }); }
    } else k.text(c0[0] - jw / 2 - 10, (c0[1] + c1[1]) / 2 + 4, 'UDP のトンネル', { cls: 'pcb-lanlbl', anchor: 'end' });
    k.hit(Pe, { at: idOf(P('build'), 'ビルドと起動', 'run_net_pair.py'), title: `もう 1 台（${other[0] || '?'}）`,
      sub: `make run-net（run_net_pair.py）が myemu を 2 つ、それぞれ disk.img の写しで起こし、ホストの UDP の口 ${ports} でつなぐ。こちらは ${me[0] || '?'}（${me[1] || '?'}、${ipOf(me[1])}）`, layer: 'emu', rx: 8, key: 'peer' });
  },
});

// The SDK as a mailroom. The app's markup is a letter (Editor's real one); the compiler turns each tag into a call
// to one of the element stamps on the rack; each stamp fills one envelope, a request of 15 named words, posted
// through the one slot in the wall (OS_CALL, movi r1, 10). Events come back as cards sorted into a rack of handler
// pigeonholes; the watch list sends a bound value again only when it changed; the app goes round its loop.
SCENE(P('sdk'), {
  lead: `SDK は郵便室。アプリの書く部品（Editor の本物の画面）は判子の 1 つになり、判子 1 つで要求 1 通（${nf((F('os.request_names') || []).filter((x) => x !== 'REPLY_CHANNEL').length || 15)} 語）の封筒ができ、OS_CALL の口 1 つから出ていく。返事は同じ口から REPLY で受け取り、イベントは POLL で受け取って ${nf(F('sdk.handlers'))} の受け棚に仕分ける。見張る値（${nf(F('sdk.bindings'))}）は変わった時だけ送り直す。`,
  draw(k) {
    const sd = (...x) => idOf(P('sdk'), ...x);
    k.css('sdk', `
      .ml-letter { fill: var(--surface); stroke: var(--border-strong); }
      .ml-ruled { stroke: color-mix(in srgb, var(--accent) 18%, transparent); stroke-width: 0.8; }
      .ml-hand { font: 600 10.5px var(--font-mono); fill: var(--text); }
      .ml-rack { fill: var(--wood); stroke: var(--wood-2); stroke-width: 1.2; }
      .ml-shelf { fill: var(--wood-2); }
      .ml-handle { fill: var(--wood-2); }
      .ml-rubber { fill: color-mix(in srgb, var(--l-lib) 55%, var(--surface)); stroke: color-mix(in srgb, var(--l-lib) 70%, var(--text-3)); stroke-width: 0.8; }
      .ml-stampname { font: 650 9.5px var(--font-sans); fill: var(--text); }
      .ml-env { fill: var(--kraft); stroke: var(--kraft-2); stroke-width: 1.2; }
      .ml-flap { fill: none; stroke: var(--kraft-2); stroke-width: 1.2; }
      .ml-word { fill: var(--surface); stroke: var(--kraft-2); stroke-width: 0.9; stroke-dasharray: 2 2; }
      .ml-wordname { font: 650 9px var(--font-mono); fill: var(--text); }
      .ml-wordnum { font: 500 8.5px var(--font-sans); fill: var(--text-2); }
      .ml-wall { fill: color-mix(in srgb, var(--text-3) 22%, var(--surface)); stroke: var(--border-strong); }
      .ml-brick { stroke: color-mix(in srgb, var(--text-3) 40%, transparent); stroke-width: 0.7; }
      .ml-slot { fill: var(--chip); }
      .ml-plate { fill: var(--pin); stroke: color-mix(in srgb, var(--pin) 55%, black); }
      .ml-code { font: 700 10.5px var(--font-mono); fill: var(--text); }
      .ml-hole { fill: color-mix(in srgb, var(--wood) 18%, var(--surface)); stroke: var(--wood-2); stroke-width: 0.6; }
      .ml-card { fill: var(--surface); stroke: var(--text-3); stroke-width: 0.6; }
      .ml-clip { fill: var(--pin); stroke: color-mix(in srgb, var(--pin) 55%, black); }
      .ml-note { font: 400 10px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .ml-name { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .ml-loop { fill: none; stroke: var(--l-lib); stroke-width: 2.2; }
      .ml-loophead { fill: var(--l-lib); }
      .ml-node { fill: var(--surface); stroke: var(--l-lib); stroke-width: 1.4; }
      .ml-route { fill: none; stroke: var(--text-2); stroke-width: 1.6; stroke-dasharray: 6 4; }
      .ml-routehead { fill: var(--text-2); }
    `);
    Object.assign(FONTS, { 'ml-hand': `600 10.5px ${FONT_MONO}`, 'ml-stampname': `650 9.5px ${FONT_SANS}`, 'ml-wordname': `650 9px ${FONT_MONO}`, 'ml-code': `700 10.5px ${FONT_MONO}`, 'ml-note': `400 10px ${FONT_SANS}`, 'ml-name': `650 12.5px ${FONT_SANS}` });
    k.caption('郵便室：部品は判子、判子 1 つで封筒 1 通、出口は OS_CALL の口ひとつ');
    const s = k.wide;
    const L = s
      ? { letter: k.at(0.015, 0.1, 0.19, 0.38), rack: k.at(0.225, 0.1, 0.25, 0.38), env: k.at(0.5, 0.1, 0.32, 0.38), wall: k.at(0.845, 0.085, 0.14, 0.41),
          loop: k.at(0.015, 0.56, 0.2, 0.41), holes: k.at(0.24, 0.56, 0.4, 0.41), watch: k.at(0.665, 0.56, 0.15, 0.41), side: k.at(0.835, 0.56, 0.15, 0.41) }
      : { letter: k.at(0.03, 0.09, 0.45, 0.2), rack: k.at(0.52, 0.09, 0.45, 0.2), env: k.at(0.03, 0.315, 0.66, 0.17), wall: k.at(0.72, 0.305, 0.25, 0.18),
          loop: k.at(0.03, 0.51, 0.45, 0.2), holes: k.at(0.52, 0.51, 0.45, 0.2), watch: k.at(0.03, 0.735, 0.45, 0.25), side: k.at(0.52, 0.735, 0.45, 0.25) };
    const arrow = (d, end, dir, label, at) => {
      k.path(d, 'ml-route');
      const [x, y] = end, [dx, dy] = dir;
      k.path(`M${x},${y} L${x - dx * 8 - dy * 4},${y - dy * 8 + dx * 4} L${x - dx * 8 + dy * 4},${y - dy * 8 - dx * 4} Z`, 'ml-routehead');
      if (label && at) k.text(at[0], at[1], label, { cls: 'plabel', anchor: 'middle' });
    };

    // --- the letter: what the app writes (Editor's real view)
    const Lt = L.letter;
    k.path(`M${Lt.x},${Lt.y} H${Lt.x + Lt.w - 16} L${Lt.x + Lt.w},${Lt.y + 16} V${Lt.y + Lt.h} H${Lt.x} Z`, 'ml-letter');
    k.path(`M${Lt.x + Lt.w - 16},${Lt.y} V${Lt.y + 16} H${Lt.x + Lt.w}`, 'ml-letter');
    k.text(Lt.x + 10, Lt.y + 18, 'アプリが書く手紙', { cls: 'ml-name', max: Lt.w - 30 });
    const ex = F('sdk.example') || [];
    const lh = 15;
    for (let y = Lt.y + 36; y < Lt.y + Lt.h - 20; y += lh) k.line(Lt.x + 8, y + 4, Lt.x + Lt.w - 8, y + 4, 'ml-ruled');
    ex.forEach((line, i) => { if (Lt.y + 36 + i * lh * 2 < Lt.y + Lt.h - 26) k.lines(Lt.x + 10 + (i ? 8 : 0), Lt.y + 36 + i * lh * 2, line, Lt.w - 20 - (i ? 8 : 0), { cls: 'ml-hand', n: 2, lh }); });
    k.text(Lt.x + 10, Lt.y + Lt.h - 8, 'editor.dom.mln（本物）', { cls: 'ml-note', max: Lt.w - 16 });

    // --- the rack of element stamps
    const Rk = L.rack;
    const elems = k.kids(sd('elements.mln')).filter((n) => n.kind === 'fn' && /^[A-Z][A-Za-z]*$/.test(n.name)).map((n) => n.name);
    k.rect(Rk, 'ml-rack', 6);
    k.text(Rk.x + 10, Rk.y + 18, `部品の判子 ${elems.length}`, { cls: 'ml-name' });
    const per = s ? 5 : 3, rows = Math.ceil(elems.length / per);
    const area = { x: Rk.x + 8, y: Rk.y + 28, w: Rk.w - 16, h: Rk.h - 34 };
    const cw = area.w / per, ch = area.h / rows;
    for (let r = 0; r < rows; r++) k.rect({ x: area.x - 2, y: area.y + (r + 1) * ch - 4, w: area.w + 4, h: 4 }, 'ml-shelf', 1);
    elems.forEach((nm, i) => {
      const x = area.x + (i % per) * cw, y = area.y + Math.floor(i / per) * ch;
      const hw = cw * 0.3, hh = ch > 34 ? ch * 0.3 : 0;
      if (hh) k.rect({ x: x + cw / 2 - hw / 2, y: y + 2, w: hw, h: hh }, 'ml-handle', hw / 2);
      const body = { x: x + 3, y: y + 2 + hh, w: cw - 6, h: ch - hh - (hh ? 8 : 3) };
      k.rect(body, 'ml-rubber', 2);
      if (body.h > 10) k.text(body.x + body.w / 2, body.y + body.h / 2 + 3.5, nm, { cls: 'ml-stampname', anchor: 'middle', max: body.w - 2 });
    });
    k.hit(Rk, { at: sd('elements.mln'), title: '部品', sub: `${elems.length} の部品。1 つ作るごとに要求 1 通`, rx: 6 });

    // --- the envelope: one request, its words by name
    const Ev = L.env;
    const words = (F('os.request_names') || []).filter((x) => x !== 'REPLY_CHANNEL');
    k.rect(Ev, 'ml-env', 4);
    k.path(`M${Ev.x},${Ev.y} L${Ev.x + Ev.w / 2},${Ev.y + Ev.h * 0.3} L${Ev.x + Ev.w},${Ev.y}`, 'ml-flap');
    k.text(Ev.x + 10, Ev.y + Ev.h * 0.3 + 4, `要求 1 通 = ${words.length} 語`, { cls: 'ml-name', max: Ev.w * 0.45 });
    const wa = { x: Ev.x + 10, y: Ev.y + Ev.h * 0.36, w: Ev.w - 20, h: Ev.h * 0.6 };
    const wper = 5, wrows = Math.ceil(words.length / wper), ww = wa.w / wper, wh = wa.h / wrows;
    words.forEach((nm, i) => {
      const r = { x: wa.x + (i % wper) * ww + 2, y: wa.y + Math.floor(i / wper) * wh + 2, w: ww - 4, h: wh - 4 };
      k.rect(r, 'ml-word', 2);
      if (r.h > 26) k.text(r.x + 4, r.y + 10, String(i), { cls: 'ml-wordnum' });
      k.text(r.x + r.w / 2, r.y + r.h / 2 + (r.h > 26 ? 6 : 4), nm, { cls: 'ml-wordname', anchor: 'middle', max: r.w - 4 });
    });
    k.hit(Ev, { at: sd('runtime', 'runtime.unsafe.mln'), title: '封筒に詰める', sub: `要求 ${words.length} 語・返事を待つ`, key: 'envelope', rx: 4 });

    // --- the slot in the wall: the one way out
    const Wl = L.wall;
    k.rect(Wl, 'ml-wall', 4);
    for (let y = Wl.y + 12; y < Wl.y + Wl.h; y += 12) { k.line(Wl.x, y, Wl.x + Wl.w, y, 'ml-brick'); const off = ((y - Wl.y) / 12) % 2 ? 0 : 14; for (let x = Wl.x + off; x < Wl.x + Wl.w; x += 28) k.line(x, y - 12, x, y, 'ml-brick'); }
    const plate = { x: Wl.x + 10, y: Wl.y + Wl.h * 0.3, w: Wl.w - 20, h: Math.min(64, Wl.h * 0.36) };
    k.rect(plate, 'ml-plate', 5);
    k.rect({ x: plate.x + 10, y: plate.y + plate.h * 0.38, w: plate.w - 20, h: Math.max(4, plate.h * 0.16) }, 'ml-slot', 2);
    k.text(plate.x + plate.w / 2, plate.y + 14, 'OS_CALL', { cls: 'ml-code', anchor: 'middle' });
    k.text(plate.x + plate.w / 2, plate.y + plate.h - 8, 'movi r1, 10', { cls: 'ml-code', anchor: 'middle', max: plate.w - 6 });
    k.lines(Wl.x + Wl.w / 2, plate.y + plate.h + 18, 'REQUEST を出し、REPLY を待つ。満杯なら待って出し直す', Wl.w - 12, { cls: 'ml-note', anchor: 'middle', n: s ? 3 : 2, lh: 12 });
    k.hit(Wl, { at: sd('runtime', 'transport.unsafe.mln'), title: '出口', sub: 'REQUEST。満杯なら待って出し直す', rx: 4 });

    // --- the pigeonholes: one per handler
    const Hl = L.holes, nh = F('sdk.handlers') || 256;
    k.rect(Hl, 'ml-rack', 6);
    k.text(Hl.x + 10, Hl.y + 18, `受け棚：イベントを ${nf(nh)} のハンドラへ`, { cls: 'ml-name', max: Hl.w - 20 });
    const ga = { x: Hl.x + 8, y: Hl.y + 26, w: Hl.w - 16, h: Hl.h - 32 };
    const gcols = 32, grows = Math.ceil(nh / gcols), gw = ga.w / gcols, gh = ga.h / grows;
    for (let i = 0; i < nh; i++) k.rect({ x: ga.x + (i % gcols) * gw + 0.5, y: ga.y + Math.floor(i / gcols) * gh + 0.5, w: gw - 1, h: gh - 1 }, 'ml-hole', 0.8);
    k.hit(Hl, { at: sd('runtime', 'runtime.unsafe.mln'), title: '受け棚', sub: `イベントを ${nf(nh)} のハンドラへ仕分ける`, key: 'rack', rx: 6 });

    // --- the app's loop
    const Lp = L.loop, lc = [Lp.x + Lp.w / 2, Lp.y + Lp.h / 2 + 8], lr = Math.min(Lp.w * 0.62, Lp.h - 40) * 0.38;
    k.text(Lp.x, Lp.y + 12, 'アプリの輪', { cls: 'ml-name' });
    const steps = ['start', '表示', '次のイベント', '変わった値だけ送る'];
    k.circle(lc[0], lc[1], lr, 'ml-loop');
    steps.forEach((st, i) => {
      const a = -Math.PI / 2 + (i / steps.length) * Math.PI * 2, x = lc[0] + Math.cos(a) * lr, y = lc[1] + Math.sin(a) * lr;
      // an arrowhead halfway to the next step, along the circle (clockwise)
      const ah = a + Math.PI / steps.length, P0 = [lc[0] + Math.cos(ah) * lr, lc[1] + Math.sin(ah) * lr], tg = [-Math.sin(ah), Math.cos(ah)], nr = [Math.cos(ah), Math.sin(ah)];
      k.path(`M${P0[0] + tg[0] * 6},${P0[1] + tg[1] * 6} L${P0[0] - tg[0] * 4 + nr[0] * 4.5},${P0[1] - tg[1] * 4 + nr[1] * 4.5} L${P0[0] - tg[0] * 4 - nr[0] * 4.5},${P0[1] - tg[1] * 4 - nr[1] * 4.5} Z`, 'ml-loophead');
      k.circle(x, y, 5, 'ml-node');
      const right = Math.cos(a) > 0.3, left = Math.cos(a) < -0.3;
      const room = right ? Lp.x + Lp.w - x - 10 : left ? x - Lp.x - 10 : Lp.w * 0.8;
      k.lines(x + (right ? 9 : left ? -9 : 0), y + (Math.sin(a) < -0.5 ? -9 : Math.sin(a) > 0.5 ? 17 : -2), st, room, { cls: 'ml-note', anchor: right ? 'start' : left ? 'end' : 'middle', n: 2, lh: 12 });
    });
    k.hit(Lp, { at: [sd('app.unsafe.mln'), sd('annotations.unsafe.mln')], title: 'アプリの輪', sub: 'start → 表示 → 次のイベント → 変わった値だけ送る', rx: 6 });

    // --- the watch list: the bound values
    const Wt = L.watch, nb = F('sdk.bindings') || 32;
    const board = { x: Wt.x, y: Wt.y + 10, w: Wt.w, h: Wt.h - 10 };
    k.rect(board, 'ml-rack', 6);
    const sheet = k.inset(board, 8, 10);
    k.rect(sheet, 'ml-letter', 2);
    k.rect({ x: board.x + board.w / 2 - 22, y: board.y - 4, w: 44, h: 14 }, 'ml-clip', 3);
    k.text(sheet.x + 8, sheet.y + 18, `見張る値 ${nf(nb)}`, { cls: 'ml-name', max: sheet.w - 12 });
    k.lines(sheet.x + 8, sheet.y + 34, '前に送った値と比べ、変わったものだけ送り直す', sheet.w - 14, { cls: 'ml-note', n: 3, lh: 12 });
    const ly0 = sheet.y + 76;
    for (let y = ly0; y < sheet.y + sheet.h - 6; y += 12) { k.rect({ x: sheet.x + 8, y: y - 7, w: 7, h: 7 }, 'ml-word', 1); k.line(sheet.x + 20, y - 3, sheet.x + sheet.w - 10, y - 3, 'ml-ruled'); }
    k.hit(board, { at: sd('runtime', 'runtime.unsafe.mln'), title: '見張る値', sub: `${nf(nb)} まで。変わった時だけ送り直す`, key: 'watch', rx: 6 });

    // --- the other parts
    const Sd = L.side;
    k.text(Sd.x, Sd.y + 12, 'ほかの部品', { cls: 'ml-name' });
    const others = [[sd('ui.mln'), 'ui', '色・キー・open'], [sd('runtime', 'allocator.unsafe.mln'), 'ヒープ', 'SBRK の上に'], [sd('terminal.unsafe.mln'), 'Terminal', 'sh を起こす']];
    const oc = k.col({ x: Sd.x, y: Sd.y + 20, w: Sd.w, h: Sd.h - 20 }, others.length, 6);
    others.forEach(([id, name, sub], i) => {
      const r = oc[i];
      k.path(`M${r.x},${r.y} H${r.x + r.w - 10} L${r.x + r.w},${r.y + 10} V${r.y + r.h} H${r.x} Z`, 'ml-letter');
      k.text(r.x + 8, r.y + Math.min(17, r.h / 2 + 4), name, { cls: 'ml-name', max: r.w - 16 });
      if (r.h > 32) k.text(r.x + 8, r.y + 31, sub, { cls: 'ml-note', max: r.w - 12 });
      k.hit(r, { at: id, title: name, sub, rx: 3 });
    });

    // --- the routes between them
    if (s) {
      arrow(`M${Lt.x + Lt.w + 2},${Lt.y + Lt.h * 0.5} H${Rk.x - 4}`, [Rk.x - 2, Lt.y + Lt.h * 0.5], [1, 0]);
      k.lines((Lt.x + Lt.w + Rk.x) / 2, Lt.y + Lt.h * 0.5 + 16, 'タグは判子に', 30, { cls: 'ml-note', anchor: 'middle', n: 2, lh: 11 });
      arrow(`M${Rk.x + Rk.w + 2},${Rk.y + Rk.h * 0.6} H${Ev.x - 4}`, [Ev.x - 2, Rk.y + Rk.h * 0.6], [1, 0], '1 通', [(Rk.x + Rk.w + Ev.x) / 2, Rk.y + Rk.h * 0.6 - 7]);
      arrow(`M${Ev.x + Ev.w + 2},${Ev.y + Ev.h * 0.6} H${Wl.x - 4}`, [Wl.x - 2, Ev.y + Ev.h * 0.6], [1, 0], '出す', [(Ev.x + Ev.w + Wl.x) / 2, Ev.y + Ev.h * 0.6 - 7]);
      const out = [Wl.x + Wl.w / 2, Wl.y + Wl.h + 2];
      const into = [Hl.x + Hl.w - 40, Hl.y - 3];
      arrow(`M${out[0]},${out[1]} C${out[0]},${into[1] - 34} ${into[0]},${into[1] - 40} ${into[0]},${into[1]}`, into, [0, 1], 'POLL：イベント（返事は REPLY）', [(out[0] + into[0]) / 2, into[1] - 30]);
      arrow(`M${Hl.x - 2},${Hl.y + Hl.h * 0.5} H${Lp.x + Lp.w + 4}`, [Lp.x + Lp.w + 2, Hl.y + Hl.h * 0.5], [-1, 0], 'ハンドラ', [(Hl.x + Lp.x + Lp.w) / 2, Hl.y + Hl.h * 0.5 - 7]);
      k.text(Wl.x + Wl.w / 2, Wl.y - 2, '→ MyOS の受付', { cls: 'ml-note', anchor: 'middle' });
    }
  },
});

// The compiler's event: the line picked on the left, through the stations in the order the driver runs them
// (run_frontend: lex, parse and the ten rewrites, check; then emit_output prints). What each station shows is the
// recorded compile; the words for each instruction follow the CPU as myemu runs it (cpu_exec.rs).
const MLC = (...x) => idOf(P('mlc'), ...x);
const mlcLine = (st) => { const ls = (DATA.extras.compile && DATA.extras.compile.lines) || []; return ls.find((l) => l.line === (st.line == null ? 10 : st.line)) || ls[0] || { line: 0, text: '', tokens: [], tree: [], masm: [], words: [] }; };
// where each local lives: the frame offset the declaration's store uses, from the recorded assembly
function mlcLocals() {
  const out = {};
  for (const l of (DATA.extras.compile && DATA.extras.compile.lines) || []) {
    const name = (l.tree.find(([, t]) => /^Name: /.test(t)) || [])[1];
    const off = l.masm.map((m) => /^addis r3, (-\d+)$/.exec(m)).find(Boolean);
    if (name && off && l.tree[0] && /^VarDecl/.test(l.tree[0][1])) out[off[1]] = name.slice(6);
  }
  return out;
}
// one instruction in words, as the CPU runs it
function mlcGloss(asm, prev, locals) {
  const parts = asm.split(/[\s,]+/).filter(Boolean), op = parts[0], a = parts[1], b = parts[2];
  const jump = { jg: '大きければ（符号付き）', jl: '小さければ（符号付き）', ja: '大きければ（符号なし）', jb: '小さければ（符号なし）', jz: '等しければ', jnz: '等しくなければ' };
  if (op === 'push') return a === 'lr' ? '戻り先（lr）をスタックに積む' : a === 'bp' ? '呼んだ側の bp を積む' : `${a} をスタックに積む`;
  if (op === 'pop') return `スタックの上を ${a} に取る`;
  if (op === 'mov') return a === 'bp' && b === 'sp' ? '今の sp を、この関数の bp にする' : `${a} に ${b} を写す`;
  if (op === 'movi') return `${a} に ${b} を入れる`;
  if (op === 'addis') {
    if (a === 'sp') return `sp を ${-Number(b)} バイト下げて、ローカル変数の場所を取る`;
    if (prev === `mov ${a}, bp` && locals[b]) return `${a} を bp${b} にする（= ${locals[b]} の場所）`;
    return `${a} に ${b} を足す`;
  }
  if (op === 'load') return `${b} の番地から 1 語読んで ${a} に`;
  if (op === 'store') return `${a} の番地に ${b} を書く`;
  if (op === 'cmp') return `${a} と ${b} を比べる（フラグだけ変わる）`;
  if (jump[op]) return `${jump[op]} ${a} へ飛ぶ`;
  if (op === 'jmp') return `${a} へ飛ぶ`;
  if (op === 'call') return `${a} を呼ぶ（戻り先を lr に）`;
  if (op === 'lui') return `${a} に ${b} の番地の上 21 ビットを入れる`;
  if (op === 'add') return `${a} に ${b} を足す`;
  if (op === 'sub') return `${a} から ${b} を引く`;
  if (op === 'syscall') return 'カーネルを呼ぶ';
  return '';
}
// the functions of each station that deal with this kind of line
function mlcKind(cur) {
  const top = (cur.tree[0] || [])[1] || '', inner = cur.tree.map(([, t]) => t).join(' ');
  if (/^VarDecl/.test(top)) return { name: '変数の宣言', parse: MLC('frontend', 'parser', 'parser_stmt.c', 'parse_variable_declaration'), check: MLC('semantic', 'semantic_check.c', 'semantic_check_initializer_type') };
  if (/^While/.test(top)) return { name: 'while 文', parse: MLC('frontend', 'parser', 'parser_stmt.c', 'parse_while_stmt'), check: MLC('semantic', 'semantic_check.c', 'semantic_check_condition_type'), gen: MLC('backend/codegen', 'codegen_loops.c', 'gen_while') };
  if (/^Return/.test(top)) return { name: 'return 文', parse: MLC('frontend', 'parser', 'parser_stmt.c', 'parse_return_stmt'), check: MLC('semantic', 'semantic_check.c', 'semantic_check_return_type') };
  if (/Assign/.test(inner)) return { name: '代入', parse: MLC('frontend', 'parser', 'parser_expr_binop.c', 'parse_assign_expr'), check: MLC('semantic', 'semantic_check.c', 'semantic_check_assignment_type'), gen: MLC('backend/codegen', 'codegen_assign.c', 'gen_assign') };
  if (/Call:/.test(inner)) return { name: '関数の呼び出し', check: MLC('semantic', 'semantic_check.c', 'semantic_check_call_signature'), gen: MLC('backend/codegen', 'codegen_call.c', 'gen_call') };
  if (/^Function/.test(top)) return { name: '関数の始まり' };
  return { name: '閉じかっこ' };
}
const MLC_PARTS = {
  'st-src': { does: 'mlc の入口。ファイルを読み、各工程を順に呼び、.masm と依存の一覧を書き出す。--check（書き出さずに誤りだけ）と --serve（1 行に 1 本、モジュールはとっておく）もここで切り替える。',
    takes: '.mln のファイル', gives: '.masm（myas へ）', fns: [MLC('driver', 'driver_compile.c', 'compile_one'), MLC('driver', 'driver_compile.c', 'run_frontend'), MLC('driver', 'driver_compile.c', 'emit_output')] },
  'st-tok': { does: '文字の並びを、種類の付いたトークンの並びに切る。コメントと空白は捨てる。', takes: '文字', gives: 'トークン（種類・値・行・桁）',
    fns: [MLC('frontend', 'lexer', 'lexer.c', 'lexer_next_token'), MLC('frontend', 'lexer', 'lexer.c', 'isReservedWord'), MLC('frontend', 'lexer', 'lexer.c', 'isIdentifier')] },
  'st-tree': { does: 'トークンの並びを文法に当てはめて、節の木を組む。import した先は、モジュールの棚から 1 度だけ読む。', takes: 'トークン', gives: '節の木',
    fns: [MLC('frontend', 'pipeline', 'frontend_pipeline.c', 'parse_program'), MLC('frontend', 'parser', 'parser_stmt.c', 'parse_block')] },
  'st-pass': { does: '木を 10 段で書き換え、印字が知らない書き方をふつうの関数と呼び出しに直す。', takes: '組んだばかりの木', gives: '平らな木',
    fns: [MLC('frontend', 'pipeline', 'frontend_pipeline.c', 'lower_program')] },
  'st-check': { does: '型・名前・借用を確かめ、誤りを E と W の番号で出す。エディタの誤りの表示も、ここが出したもの。', takes: '平らな木', gives: '確かめた木、または誤り',
    fns: [MLC('semantic', 'semantic_check.c', 'semantic_check_initializer_type'), MLC('semantic', 'semantic_check.c', 'semantic_check_call_signature')] },
  'st-asm': { does: '木を .masm の命令の列にする。ローカル変数を bp からの場所に置き、式をスタックで計算し、行の場所（.loc）を添える。', takes: '確かめた木', gives: '.masm',
    fns: [MLC('backend/codegen', 'codegen_stmt.c', 'gen_stmt'), MLC('backend/codegen', 'codegen_expr.c', 'gen_expr'), MLC('backend/codegen', 'codegen_call.c', 'gen_call')] },
};

// MyLangCompiler as an X-ray of one line. On the left, the real main of count.mln; pick a line and watch it go down
// the line of stations: the characters the driver reads, the tokens the lexer cuts, the tree the parser builds, the
// ten rewrites in the order the front end runs them, the checker, and the assembly the code generator prints, with
// the words myas makes of it. Everything shown for the line is from the compiler page's recorded compile.
SCENE(P('mlc'), {
  parts: MLC_PARTS,
  lead: `mlc は流れ作業。左の count.mln（本物）の行を押すと、その行が字句（${nf(F('mlc.tokens'))} 種類のトークン）・構文（${nf(F('mlc.ast'))} 種類の節）・${nf((F('mlc.passes') || []).length || 10)} 段の書き換え・検査・印字を通って、どう変わるかが見える。どれも記録した本物のコンパイル。`,
  draw(k) {
    const m = (...x) => idOf(P('mlc'), ...x), fe = (...x) => m('frontend', ...x), inc = (x) => m('inc/mylang', x);
    k.css('mlc', `
      .xr-src { fill: var(--term); }
      .xr-srcline { font: 600 11px var(--font-mono); fill: var(--term-ink); }
      .xr-srcno { font: 500 10px var(--font-mono); fill: color-mix(in srgb, var(--term-ink) 45%, transparent); }
      .xr-srcon { fill: color-mix(in srgb, var(--accent) 30%, var(--term)); }
      .xr-title { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .xr-note { font: 400 10.5px var(--font-sans); fill: var(--text-2); }
      .xr-station { fill: color-mix(in srgb, var(--g-make) 20%, var(--surface)); stroke: var(--text-2); stroke-width: 1.2; }
      .xr-plate { fill: var(--text); }
      .xr-platetext { font: 700 12px var(--font-sans); fill: var(--surface); letter-spacing: 0.08em; }
      .xr-window { fill: var(--surface); stroke: var(--border-strong); }
      .xr-belt { fill: color-mix(in srgb, var(--text-3) 25%, var(--surface)); stroke: var(--text-3); }
      .xr-roller { fill: var(--surface); stroke: var(--text-3); stroke-width: 1; }
      .xr-tok { fill: color-mix(in srgb, var(--g-make) 18%, var(--surface)); stroke: color-mix(in srgb, var(--g-make) 60%, var(--text-3)); stroke-width: 0.9; }
      .xr-tokv { font: 700 12px var(--font-mono); fill: var(--text); }
      .xr-tokk { font: 500 8.5px var(--font-mono); fill: var(--text-2); }
      .xr-tree { stroke: var(--text-3); stroke-width: 1; fill: none; }
      .xr-node { font: 600 11px var(--font-mono); fill: var(--text); }
      .xr-dot { fill: var(--g-make); }
      .xr-pass { fill: color-mix(in srgb, var(--g-make) 30%, var(--surface)); stroke: var(--text-3); stroke-width: 0.8; }
      .xr-passtext { font: 600 9.5px var(--font-sans); fill: var(--text); }
      .xr-stamp { fill: none; stroke: var(--l-emu); stroke-width: 2.2; }
      .xr-stamptext { font: 800 14px var(--font-sans); fill: var(--l-emu); }
      .xr-asm { font: 600 11px var(--font-mono); fill: var(--text); }
      .xr-hex { font: 500 10.5px var(--font-mono); fill: var(--text-2); }
      .xr-addr { font: 500 9.5px var(--font-mono); fill: var(--text-3); }
      .xr-arrow { fill: none; stroke: var(--text-2); stroke-width: 1.4; }
      .xr-arrowhead { fill: var(--text-2); }
      .xr-ctl > rect { fill: var(--surface); stroke: var(--border-strong); }
      .xr-ctltext { font: 700 13px var(--font-sans); fill: var(--text); }
      .xr-chars { font: 600 12px var(--font-mono); fill: var(--text); }
      .xr-col { font: 500 8.5px var(--font-mono); fill: var(--text-3); }
    `);
    Object.assign(FONTS, { 'xr-srcline': `600 11px ${FONT_MONO}`, 'xr-title': `650 12.5px ${FONT_SANS}`, 'xr-note': `400 10.5px ${FONT_SANS}`, 'xr-tokv': `700 12px ${FONT_MONO}`, 'xr-tokk': `500 8.5px ${FONT_MONO}`,
      'xr-node': `600 11px ${FONT_MONO}`, 'xr-passtext': `600 9.5px ${FONT_SANS}`, 'xr-asm': `600 11px ${FONT_MONO}`, 'xr-hex': `500 10.5px ${FONT_MONO}`, 'xr-chars': `600 12px ${FONT_MONO}` });
    k.caption('1 行の透視図：行を選ぶと、工程ごとの本物の姿');
    const s = k.wide;
    const comp = k.extras.compile;
    const lines = (comp && comp.lines) || [];
    if (k.state.line == null) k.state.line = 10;
    const cur = lines.find((l) => l.line === k.state.line) || lines[0] || { line: 0, text: '', tokens: [], tree: [], masm: [], words: [] };
    const set = (n) => { k.state.line = n; k.redraw(); };
    const lowerRe = /^parser_(instantiate|import_generics|lower.*|trait_lower|payload_.*|method_resolve|borrow_.*|rewrite.*|check)\.c$/;
    const parserFiles = k.kids(fe('parser')).map((f) => f.id);
    const lowering = parserFiles.filter((id) => lowerRe.test(byId.get(id).name)), parsing = parserFiles.filter((id) => !lowerRe.test(byId.get(id).name));
    const L = s
      ? { src: k.at(0.015, 0.09, 0.27, 0.66), extra: k.at(0.015, 0.775, 0.27, 0.2), pipe: k.at(0.305, 0.085, 0.68, 0.895) }
      : { src: k.at(0.03, 0.085, 0.94, 0.17), extra: null, pipe: k.at(0.03, 0.27, 0.94, 0.715) };

    // --- the source, its lines pressable
    const Sr = L.src;
    k.rect(Sr, 'xr-src', 8);
    k.hit(Sr, { at: P('apps', 'コマンド/count.mln'), title: 'count.mln', sub: 'シェルの count コマンド（本物）', key: 'source', rx: 8 });
    k.text(Sr.x + 10, Sr.y + 16, `${(comp && comp.source || '').split('/').pop()} の main（本物）`, { cls: 'xr-srcno', max: Sr.w - 20 });
    const shown = s ? lines : (() => { const i = Math.max(0, lines.indexOf(cur)); const a = Math.max(0, Math.min(lines.length - 5, i - 2)); return lines.slice(a, a + 5); })();
    const la = { x: Sr.x + 6, y: Sr.y + 24, w: Sr.w - 12 - (s ? 0 : 40), h: Sr.h - 30 - (s ? 30 : 0) };
    const lh = Math.min(s ? 22 : 18, la.h / Math.max(1, shown.length));
    shown.forEach((l, i) => {
      const r = { x: la.x, y: la.y + i * lh, w: la.w, h: lh - 1 };
      const on = l.line === cur.line;
      if (on) k.rect(r, 'xr-srcon', 3);
      k.text(r.x + 6, r.y + lh * 0.68, String(l.line).padStart(2, ' '), { cls: 'xr-srcno' });
      k.text(r.x + 30, r.y + lh * 0.68, l.text.replace(/^ {4}/, '') || ' ', { cls: 'xr-srcline', max: r.w - 34 });
      k.press(r, { on, onPress: () => set(l.line), aria: `${l.line} 行目：${l.text.trim()}` });
    });
    // step buttons
    const idx = lines.indexOf(cur);
    const btn = (r, label, n) => { const g2 = k.press(r, { onPress: () => n != null && set(n), aria: label === '‹' ? '前の行' : '次の行', rx: r.h / 2 }); g2.classList.add('xr-ctl'); k.text(r.x + r.w / 2, r.y + r.h / 2 + 4.5, label, { cls: 'xr-ctltext', anchor: 'middle' }); };
    const bw = 34, bh = 22;
    if (s) { btn({ x: Sr.x + Sr.w - 2 * bw - 14, y: Sr.y + Sr.h - bh - 6, w: bw, h: bh }, '‹', lines[Math.max(0, idx - 1)] && lines[Math.max(0, idx - 1)].line); btn({ x: Sr.x + Sr.w - bw - 8, y: Sr.y + Sr.h - bh - 6, w: bw, h: bh }, '›', lines[Math.min(lines.length - 1, idx + 1)] && lines[Math.min(lines.length - 1, idx + 1)].line); }
    else { btn({ x: Sr.x + Sr.w - bw - 4, y: Sr.y + 22, w: bw, h: bh }, '‹', lines[Math.max(0, idx - 1)] && lines[Math.max(0, idx - 1)].line); btn({ x: Sr.x + Sr.w - bw - 4, y: Sr.y + 22 + bh + 6, w: bw, h: bh }, '›', lines[Math.min(lines.length - 1, idx + 1)] && lines[Math.min(lines.length - 1, idx + 1)].line); }
    if (s) k.text(Sr.x + 10, Sr.y + Sr.h - 12, '行を押すか ‹ › で選ぶ', { cls: 'xr-srcno' });

    // --- the stations, top to bottom, each with what the line looks like there
    const P0 = L.pipe;
    const names = { check_borrow_positions: '借用の位置', instantiate_generics: '総称', lower_annotations: '注釈', lower_dom_block: 'DOM', lower_fun_literals_block: 'クロージャ',
      resolve_method_calls: 'メソッド', rewrite_node: '名前', fill_default_arguments: '既定の引数', lower_payload_call_arguments: 'ペイロード', lower_borrow_places: '借用の置き場' };
    const passes = (F('mlc.passes') || []).map((f) => names[f] || f);
    const stations = [
      ['入口', [m('driver'), m('support'), m('type'), inc('driver'), inc('support'), inc('type')], 'driver が 1 行を読む', 'src'],
      ['字句', [fe('lexer'), fe('model')], `トークン（${nf(F('mlc.tokens'))} 種類）`, 'tok'],
      ['構文', [...parsing, m('ast'), inc('ast'), inc('frontend')], `節の木（${nf(F('mlc.ast'))} 種類）`, 'tree'],
      ['書き換え', [fe('pipeline'), ...lowering], `${passes.length} 段を順に`, 'pass'],
      ['検査', [m('semantic'), inc('semantic')], `型と借用（${nf(F('mlc.diagnostics'))} 種の誤り）`, 'check'],
      ['印字', [m('backend/codegen'), inc('backend')], '.masm を打ち、myas が語に', 'asm'],
    ];
    const weights = s ? [0.8, 1, 1.25, 0.9, 0.75, 1.5] : [0.75, 1, 1.15, 0.95, 0.7, 1.45];
    const rows = k.col(P0, stations.length, s ? 10 : 6, weights);
    const sw = s ? 128 : 84;
    // the belt runs down the left of the stations
    const belt = { x: P0.x + sw / 2 - 9, y: P0.y, w: 18, h: P0.h };
    k.rect(belt, 'xr-belt', 9);
    for (let y = P0.y + 12; y < P0.y + P0.h - 6; y += 22) k.circle(belt.x + 9, y, 5, 'xr-roller');
    stations.forEach(([name, ids, sub, kind], i) => {
      const r = rows[i];
      const st = { x: r.x, y: r.y, w: sw, h: r.h };
      k.rect(st, 'xr-station', 6);
      k.rect({ x: st.x + 8, y: st.y + 8, w: st.w - 16, h: 22 }, 'xr-plate', 3);
      k.text(st.x + st.w / 2, st.y + 23, name, { cls: 'xr-platetext', anchor: 'middle', max: st.w - 20 });
      if (st.h > 52) k.lines(st.x + 8, st.y + 46, sub, st.w - 14, { cls: 'xr-note', n: st.h > 74 ? 2 : 1, lh: 13 });
      const wnd = { x: r.x + sw + 14, y: r.y, w: r.w - sw - 14, h: r.h };
      k.hit({ x: r.x, y: r.y, w: r.w, h: r.h }, { at: ids, title: name, sub, key: `st-${kind}`, rx: 6 });
      k.rect(wnd, 'xr-window', 6);
      k.path(`M${st.x + st.w},${st.y + st.h / 2} H${wnd.x}`, 'xr-arrow');
      const pad = 10, inner = k.inset(wnd, pad, 8);
      if (kind === 'src') {
        // the characters, with their columns
        const text = cur.text, cw = Math.min(11, inner.w / Math.max(1, text.length));
        [...text].forEach((ch, j) => { k.text(inner.x + j * cw + cw / 2, inner.y + inner.h / 2 + 2, ch === ' ' ? '·' : ch, { cls: 'xr-chars', anchor: 'middle' }); if (j % 4 === 0 && inner.h > 34) k.text(inner.x + j * cw + cw / 2, inner.y + inner.h / 2 + 16, String(j), { cls: 'xr-col', anchor: 'middle' }); });
        k.text(inner.x, inner.y + 8, `${cur.line} 行目・${text.length} 文字`, { cls: 'xr-addr' });
      } else if (kind === 'tok') {
        let x = inner.x;
        const th = Math.min(36, inner.h - 4), ty = inner.y + (inner.h - th) / 2;
        for (const [kk, v] of cur.tokens) {
          const w = Math.max(k.textWidth(v, 'xr-tokv') + 14, Math.min(k.textWidth(kk, 'xr-tokk') + 8, 96));
          if (x + w > inner.x + inner.w) { k.text(x, ty + th / 2 + 4, '…', { cls: 'xr-tokv' }); break; }
          k.rect({ x, y: ty, w, h: th }, 'xr-tok', 4);
          k.text(x + w / 2, ty + th * 0.48, v, { cls: 'xr-tokv', anchor: 'middle', max: w - 6 });
          if (th > 26) k.text(x + w / 2, ty + th - 5, kk, { cls: 'xr-tokk', anchor: 'middle', max: w - 4 });
          x += w + 5;
        }
        if (!cur.tokens.length) k.text(inner.x, inner.y + 14, '（トークンなし）', { cls: 'xr-note' });
      } else if (kind === 'tree') {
        const tl = cur.tree, rh = Math.min(15, inner.h / Math.max(1, tl.length));
        const cols = s && tl.length * 15 > inner.h ? 2 : 1, perCol = Math.ceil(tl.length / cols);
        tl.forEach(([dd, text], j) => {
          const col = Math.floor(j / perCol), x = inner.x + col * (inner.w / cols) + dd * 14, y = inner.y + (j % perCol) * rh + rh * 0.75;
          if (y > inner.y + inner.h + 2) return;
          k.circle(x + 3, y - 4, 2.5, 'xr-dot');
          if (dd) k.path(`M${x - 11},${y - 4 - rh * 0.6} V${y - 4} H${x}`, 'xr-tree');
          k.text(x + 10, y, text, { cls: 'xr-node', max: inner.w / cols - dd * 14 - 14 });
        });
      } else if (kind === 'pass') {
        const per = 5, pr = Math.ceil(passes.length / per), pw = inner.w / per, ph = Math.min(28, inner.h / pr - 4);
        passes.forEach((nm, j) => {
          const r2 = { x: inner.x + (j % per) * pw + 1, y: inner.y + Math.floor(j / per) * (ph + 4) + (inner.h - pr * (ph + 4)) / 2, w: pw - 4, h: ph };
          k.rect(r2, 'xr-pass', ph / 2);
          k.text(r2.x + r2.w / 2, r2.y + r2.h / 2 + 3.5, `${j + 1} ${nm}`, { cls: 'xr-passtext', anchor: 'middle', max: r2.w - 4 });
        });
      } else if (kind === 'check') {
        const cx = inner.x + 34, cy = inner.y + inner.h / 2, rr = Math.min(24, inner.h / 2 - 2);
        k.circle(cx, cy, rr, 'xr-stamp');
        k.text(cx, cy + 5, '通過', { cls: 'xr-stamptext', anchor: 'middle' });
        k.lines(cx + rr + 14, cy - 2, '誤り無しでコンパイルできた（記録した本物）', inner.w - rr * 2 - 30, { cls: 'xr-note', n: 2, lh: 13 });
      } else if (kind === 'asm') {
        const ws = cur.words || [];
        if (!ws.length) {
          const prev = [...lines].reverse().find((l) => l.line < cur.line && (l.words || []).length);
          const isCall = cur.tree.some(([, tx]) => /^Call:/.test(tx));
          k.lines(inner.x, inner.y + 14, isCall && prev ? `行の表（count.mbin.lines）にこの行は無い。.loc が無く、呼び出しの命令は表では ${prev.line} 行目の分に入る` : 'この行だけの命令は無い', inner.w, { cls: 'xr-note', n: 3, lh: 14 });
        } else {
          const rh = Math.min(16, (inner.h - 2) / Math.min(ws.length, 12)), fit2 = Math.floor((inner.h - 2) / rh);
          const two = s && ws.length > fit2;
          const colW = two ? inner.w / 2 : inner.w;
          ws.slice(0, two ? fit2 * 2 : fit2).forEach(([asm, , w, a, fix, o], j) => {
            const col = two ? Math.floor(j / fit2) : 0, x = inner.x + col * colW, y = inner.y + (j % fit2) * rh + rh * 0.78;
            k.text(x, y, `0x${(a >>> 0).toString(16)}`, { cls: 'xr-addr' });
            k.text(x + 78, y, (w >>> 0).toString(16).padStart(8, '0'), { cls: 'xr-hex' });
            // a word the linker changed: myas left a hole there for a label in another file
            k.text(x + 148, y, `${asm}${fix && o !== w ? '  ← リンカが埋めた' : ''}`, { cls: 'xr-asm', max: colW - 154 });
          });
          if (ws.length > (two ? fit2 * 2 : fit2)) k.text(inner.x + inner.w, inner.y + inner.h + 4, `ほか ${ws.length - (two ? fit2 * 2 : fit2)} 語`, { cls: 'xr-addr', anchor: 'end' });
        }
      }
    });
    // what the stations use besides: the module shelf and the editor's checker
    if (L.extra) {
      const ex = k.col(L.extra, 2, 8);
      [[fe('module'), 'モジュールの棚', 'import した先を 1 度だけ読む'], [m('tools'), '構文の検査道具', 'syntax_check：エディタに JSON を返す']].forEach(([id, name, sub], i) => {
        k.rect(ex[i], 'xr-station', 6);
        k.text(ex[i].x + 10, ex[i].y + 18, name, { cls: 'xr-title', max: ex[i].w - 16 });
        if (ex[i].h > 34) k.text(ex[i].x + 10, ex[i].y + 33, sub, { cls: 'xr-note', max: ex[i].w - 16 });
        k.hit(ex[i], { at: id, title: name, sub, rx: 6 });
      });
    }
  },
});

// MyAssembler as a datasheet. Figure 1 is pass one: the labels of count.mln's main measured onto an address ruler.
// Figure 2 is pass two: one real word of each of the three encodings the CPU reads, bit by bit. Figure 3 is the hole
// it leaves where a label lives in another file. Table 1 is the opcode table, and Figure 4 the block diagram of the
// files that do it. Every number is from the recorded compile and instructions.c.
SCENE(P('myas'), {
  lead: `myas は 2 回の通しで .masm を 32 ビットの語にする。1 回目はラベルの番地を測り、2 回目は 1 行を 3 つの型のどれかに押す（${nf(F('myas.mnemonics'))} の命令）。よそのラベルは穴を空けて、リンカに任せる。図の語とラベルは count.mln の本物。`,
  draw(k) {
    const a = (...x) => idOf(P('myas'), ...x);
    k.css('myas', `
      .ds-page { fill: var(--surface); stroke: var(--border-strong); }
      .ds-band { fill: var(--text); }
      .ds-bandtext { font: 700 12px var(--font-sans); fill: var(--surface); letter-spacing: 0.08em; }
      .ds-bandsub { font: 500 10px var(--font-mono); fill: color-mix(in srgb, var(--surface) 75%, transparent); }
      .ds-h { font: 700 12px var(--font-sans); fill: var(--text); }
      .ds-cap { font: 400 10px var(--font-sans); fill: var(--text-2); }
      .ds-rule { stroke: var(--text); stroke-width: 1; }
      .ds-hair { stroke: var(--border-strong); stroke-width: 0.8; }
      .ds-cell { fill: var(--surface); stroke: var(--text); stroke-width: 0.8; }
      .ds-cell.op { fill: color-mix(in srgb, var(--l-os) 28%, var(--surface)); }
      .ds-cell.reg { fill: color-mix(in srgb, var(--g-make) 22%, var(--surface)); }
      .ds-cell.hole { fill: color-mix(in srgb, var(--l-kernel) 22%, var(--surface)); }
      .ds-bit { font: 600 10px var(--font-mono); fill: var(--text); }
      .ds-bitno { font: 500 8.5px var(--font-mono); fill: var(--text-2); }
      .ds-field { font: 600 10px var(--font-mono); fill: var(--text); }
      .ds-brace { fill: none; stroke: var(--text-2); stroke-width: 0.9; }
      .ds-asm { font: 700 12px var(--font-mono); fill: var(--text); }
      .ds-hex { font: 500 10.5px var(--font-mono); fill: var(--text-2); }
      .ds-op { font: 500 10px var(--font-mono); fill: var(--text); font-variant-numeric: tabular-nums; }
      .ds-opn { font: 500 10px var(--font-mono); fill: var(--text-3); }
      .ds-tick { stroke: var(--text); stroke-width: 1; }
      .ds-lab { font: 600 9.5px var(--font-mono); fill: var(--text); }
      .ds-box { fill: var(--surface); stroke: var(--text); stroke-width: 1.2; }
      .ds-boxtext { font: 650 11px var(--font-sans); fill: var(--text); }
      .ds-boxsub { font: 500 9.5px var(--font-mono); fill: var(--text-2); }
      .ds-wire { fill: none; stroke: var(--text); stroke-width: 1.1; }
      .ds-wirehead { fill: var(--text); }
    `);
    Object.assign(FONTS, { 'ds-h': `700 12px ${FONT_SANS}`, 'ds-cap': `400 10px ${FONT_SANS}`, 'ds-bit': `600 10px ${FONT_MONO}`, 'ds-field': `600 10px ${FONT_MONO}`, 'ds-asm': `700 12px ${FONT_MONO}`,
      'ds-hex': `500 10.5px ${FONT_MONO}`, 'ds-op': `500 10px ${FONT_MONO}`, 'ds-lab': `600 9.5px ${FONT_MONO}`, 'ds-boxtext': `650 11px ${FONT_SANS}`, 'ds-boxsub': `500 9.5px ${FONT_MONO}`, 'ds-bandtext': `700 12px ${FONT_SANS}` });
    k.caption('データシート：1 回目に測り、2 回目に 32 ビットへ。語とラベルは count.mln の本物');
    const s = k.wide;
    const comp = k.extras.compile || {};
    const page = s ? k.at(0.015, 0.085, 0.97, 0.895) : k.at(0.025, 0.085, 0.95, 0.9);
    k.rect(page, 'ds-page', 4);
    const band = { x: page.x, y: page.y, w: page.w, h: 26 };
    k.rect(band, 'ds-band', 4);
    k.rect({ x: band.x, y: band.y + 18, w: band.w, h: 8 }, 'ds-band', 0);
    k.text(band.x + 12, band.y + 18, 'MyAssembler　命令の形', { cls: 'ds-bandtext' });
    k.text(band.x + band.w - 12, band.y + 17, s ? 'myas · .masm → .mobj（LNK3）' : 'myas', { cls: 'ds-bandsub', anchor: 'end' });
    const body = { x: page.x + 16, y: page.y + 40, w: page.w - 32, h: page.h - 52 };
    const left = s ? { x: body.x, y: body.y, w: body.w * 0.64, h: body.h } : { x: body.x, y: body.y, w: body.w, h: body.h * 0.63 };
    const right = s ? { x: body.x + body.w * 0.68, y: body.y, w: body.w * 0.32, h: body.h * 0.62 } : { x: body.x, y: body.y + body.h * 0.645, w: body.w, h: body.h * 0.225 };
    const blocks = s ? { x: body.x + body.w * 0.68, y: body.y + body.h * 0.66, w: body.w * 0.32, h: body.h * 0.34 } : { x: body.x, y: body.y + body.h * 0.885, w: body.w, h: body.h * 0.115 };
    const fig = (y, no, title, cap) => { k.text(left.x, y, `図 ${no}　${title}`, { cls: 'ds-h', max: left.w }); if (cap) k.text(left.x, y + 14, cap, { cls: 'ds-cap', max: left.w }); };

    // --- figure 1: pass one, the labels measured onto the addresses
    const labels = (comp.labels || []).filter(([, ad]) => ad != null);
    const lay = comp.layout || {};
    const f1 = { x: left.x, y: left.y, w: left.w, h: left.h * (s ? 0.22 : 0.24) };
    fig(f1.y + 10, 1, '1 回目の通し：ラベルの番地', s ? 'count.mln の main を、番地の物差しに測る（記録した本物）' : '');
    if (labels.length && lay.main) {
      const a0 = lay.main[0], a1 = lay.main[1];
      const ru = { x: f1.x + 6, y: f1.y + (s ? 66 : 34), w: f1.w - 12 };
      const X = (ad) => ru.x + (ru.w * (ad - a0)) / (a1 - a0);
      k.line(ru.x, ru.y, ru.x + ru.w, ru.y, 'ds-rule');
      for (let ad = a0; ad <= a1; ad += 16) k.line(X(ad), ru.y, X(ad), ru.y + ((ad - a0) % 64 === 0 ? 6 : 3), 'ds-tick');
      k.text(ru.x, ru.y + 17, `0x${a0.toString(16)}`, { cls: 'ds-bitno' });
      k.text(ru.x + ru.w, ru.y + 17, `0x${a1.toString(16)}`, { cls: 'ds-bitno', anchor: 'end' });
      labels.forEach(([nm, ad], i) => {
        const x = X(ad), up = i % 2 === 0;
        k.line(x, ru.y, x, ru.y - (up ? 10 : 22), 'ds-tick');
        k.text(x + 2, ru.y - (up ? 12 : 24), s ? nm.replace(/^b_L_/, '') : '', { cls: 'ds-lab', max: s ? 120 : 60 });
      });
    }

    // --- figure 2: pass two, one real word of each encoding
    const forms = (comp.forms || []).filter(Boolean);
    const ops = (comp.isa && comp.isa.ops) || {};
    const f2 = { x: left.x, y: f1.y + f1.h + 6, w: left.w, h: left.h * (s ? 0.56 : 0.5) };
    fig(f2.y + 10, 2, '2 回目の通し：1 行を 32 ビットの型に', s ? '色の付いた 6 ビットが命令の番号（表 1）。下は欄の名前と値' : '');
    const diag = (y, h, [asm, fields, w, ad], label) => {
      const cw = (f2.w - (s ? 160 : 0)) / 32, x0 = f2.x + (s ? 160 : 0);
      const ch = Math.min(18, h * 0.36);
      const hex = `0x${(w >>> 0).toString(16).padStart(8, '0')}`;
      if (s) { k.text(f2.x, y + ch * 0.78, asm, { cls: 'ds-asm', max: 154 }); k.text(f2.x, y + ch + 16, `${label} ${hex}`, { cls: 'ds-hex', max: 154 }); }
      else { k.text(f2.x, y - 16, asm, { cls: 'ds-asm', max: f2.w * 0.55 }); k.text(f2.x + f2.w, y - 16, `${label} ${hex}`, { cls: 'ds-hex', anchor: 'end' }); }
      for (let b = 31; b >= 0; b--) {
        const f = fields.find((ff) => b <= ff[1] && b >= ff[2]);
        const kind = f && f[0] === 'op' ? 'op' : f && (f[0] === 'ra' || f[0] === 'rb') ? 'reg' : '';
        const x = x0 + (31 - b) * cw;
        k.rect({ x, y, w: cw, h: ch }, `ds-cell ${kind}`, 0);
        if (cw > 7) k.text(x + cw / 2, y + ch / 2 + 3.5, String((w >>> b) & 1), { cls: 'ds-bit', anchor: 'middle' });
      }
      fields.forEach(([nm, hi, lo, v, name]) => {
        const xa = x0 + (31 - hi) * cw, xb = x0 + (32 - lo) * cw;
        k.text(xa + 1, y - 3, String(hi), { cls: 'ds-bitno' });
        if (hi !== lo) k.text(xb - 1, y - 3, String(lo), { cls: 'ds-bitno', anchor: 'end' });
        const by = y + ch + 4;
        k.path(`M${xa + 1},${by} v3 H${xb - 1} v-3`, 'ds-brace');
        const signed = nm === 'imm' && hi - lo === 20 && v >= 1 << 20 ? v - (1 << 21) : v;
        const say = nm === 'op' ? `op ${v}（${ops[v] || name}）` : nm === 'pad' ? '使わない' : name ? `${nm} ${v}（${name}）` : `${nm} ${signed}`;
        k.text((xa + xb) / 2, by + 15, say, { cls: 'ds-field', anchor: 'middle', max: xb - xa });
      });
    };
    const fh = (f2.h - 30) / Math.max(1, forms.length);
    forms.forEach((form, i) => diag(f2.y + 30 + i * fh + (s ? 14 : 26), fh - (s ? 14 : 26), form, ['R 型', 'I 型', 'J 型'][i]));

    // --- figure 3: the hole a label in another file leaves
    const fx = (comp.fixups || []).find(([, asm]) => /^call /.test(asm));
    const f3 = { x: left.x, y: f2.y + f2.h + 6, w: left.w, h: left.y + left.h - f2.y - f2.h - 6 };
    fig(f3.y + 10, 3, 'よそのラベルは穴のまま', s ? 'myas が .mobj に書く語と、リンカが埋めたあとの語' : '');
    if (fx && f3.h > 40) {
      const [ad, asm, o, w] = fx, row = (y, label, word, hole) => {
        k.text(f3.x, y + 10, label, { cls: 'ds-cap' });
        const x0 = f3.x + (s ? 160 : 90), cw = (f3.w - (s ? 160 : 90)) / 32, ch = 14;
        for (let b = 31; b >= 0; b--) k.rect({ x: x0 + (31 - b) * cw, y, w: cw, h: ch }, `ds-cell ${b >= 26 ? 'op' : hole ? 'hole' : ''}`, 0);
        for (let b = 31; b >= 0; b--) if (cw > 7) k.text(x0 + (31 - b) * cw + cw / 2, y + 10.5, String((word >>> b) & 1), { cls: 'ds-bit', anchor: 'middle' });
      };
      const y0 = f3.y + (s ? 46 : 30);
      k.text(f3.x, y0 - 2, `${asm}（0x${(ad >>> 0).toString(16)}）`, { cls: 'ds-asm', max: f3.w });
      row(y0 + 6, s ? 'myas が書く：穴' : 'myas', o, true);
      row(y0 + 26, s ? 'リンカが埋めた' : 'リンカ', w, false);
    }

    // --- table 1: the opcodes
    const Rt = right;
    k.text(Rt.x, Rt.y + 10, `表 1　命令の番号（instructions.c・${Object.keys(ops).length} 個）`, { cls: 'ds-h', max: Rt.w });
    const ents = Object.entries(ops).map(([n, nm]) => [Number(n), nm]).sort((x, y) => x[0] - y[0]);
    const tcols = s ? 3 : 4, trows = Math.ceil(ents.length / tcols);
    const ta = { x: Rt.x, y: Rt.y + 22, w: Rt.w, h: Rt.h - 26 };
    k.line(ta.x, ta.y, ta.x + ta.w, ta.y, 'ds-rule');
    const tw = ta.w / tcols, trh = Math.min(16, ta.h / trows);
    ents.forEach(([n, nm], i) => {
      const x = ta.x + Math.floor(i / trows) * tw, y = ta.y + (i % trows) * trh + trh * 0.78;
      k.text(x + 4, y, String(n).padStart(2, ' '), { cls: 'ds-opn' });
      k.text(x + 24, y, nm, { cls: 'ds-op', max: tw - 28 });
    });
    k.line(ta.x, ta.y + trows * trh + 2, ta.x + ta.w, ta.y + trows * trh + 2, 'ds-rule');
    k.hit({ x: Rt.x - 4, y: Rt.y - 4, w: Rt.w + 8, h: Rt.h + 8 }, { at: [a('instructions.c'), a('inc', 'instructions.h')], title: '命令表', sub: `${nf(F('myas.mnemonics'))} の命令・13 のレジスタ`, rx: 4 });

    // --- figure 4: the block diagram of the files
    const Bk = blocks;
    k.text(Bk.x, Bk.y + 10, s ? '図 4　ブロック図' : '', { cls: 'ds-h' });
    const bx = { x: Bk.x, y: Bk.y + (s ? 22 : 0), w: Bk.w, h: Bk.h - (s ? 22 : 0) };
    const cells = s
      ? [['字句', 'lexer.c', [a('lexer.c'), a('inc', 'lexer.h')], [0, 0]], ['構文', 'parser.c', [a('parser.c'), a('inc', 'parser.h')], [1, 0]], ['2 回の通し', 'codeGen.c', [a('codeGen.c'), a('inc', 'codeGen.h')], [1, 1]],
         ['書き出し', 'assembler.c ほか', [a('assembler.c'), a('main.c'), a('utils.c'), a('inc', 'assembler.h'), a('inc', 'utils.h'), a('Makefile')], [0, 1]]]
      : [['字句', 'lexer.c', [a('lexer.c'), a('inc', 'lexer.h')], [0, 0]], ['構文', 'parser.c', [a('parser.c'), a('inc', 'parser.h')], [1, 0]], ['2 回の通し', 'codeGen.c', [a('codeGen.c'), a('inc', 'codeGen.h')], [2, 0]],
         ['書き出し', 'assembler.c', [a('assembler.c'), a('main.c'), a('utils.c'), a('inc', 'assembler.h'), a('inc', 'utils.h'), a('Makefile')], [3, 0]]];
    const gcols = s ? 2 : 4, grows = s ? 2 : 1, gw = bx.w / gcols, gh = bx.h / grows;
    const boxes = cells.map(([name, file, ids, [c2, r2]]) => {
      const r = { x: bx.x + c2 * gw + 6, y: bx.y + r2 * gh + 6, w: gw - 12, h: gh - 12 };
      k.rect(r, 'ds-box', 2);
      k.text(r.x + r.w / 2, r.y + r.h / 2 - (r.h > 34 ? 2 : -4), name, { cls: 'ds-boxtext', anchor: 'middle', max: r.w - 6 });
      if (r.h > 34) k.text(r.x + r.w / 2, r.y + r.h / 2 + 12, file, { cls: 'ds-boxsub', anchor: 'middle', max: r.w - 6 });
      k.hit(r, { at: ids, title: name, sub: file, rx: 2 });
      return r;
    });
    const wire = (p, q, dir) => { k.path(`M${p[0]},${p[1]} L${q[0]},${q[1]}`, 'ds-wire'); const [dx, dy] = dir; k.path(`M${q[0]},${q[1]} l${-dx * 6 - dy * 3},${-dy * 6 + dx * 3} l${dy * 6},${-dx * 6} Z`, 'ds-wirehead'); };
    if (s) {
      const [b0, b1, b2, b3] = boxes;
      wire([b0.x + b0.w, b0.y + b0.h / 2], [b1.x, b1.y + b1.h / 2], [1, 0]);
      wire([b1.x + b1.w / 2, b1.y + b1.h], [b2.x + b2.w / 2, b2.y], [0, 1]);
      wire([b2.x, b2.y + b2.h / 2], [b3.x + b3.w, b3.y + b3.h / 2], [-1, 0]);
    } else boxes.slice(1).forEach((b2, i) => wire([boxes[i].x + boxes[i].w, boxes[i].y + boxes[i].h / 2], [b2.x, b2.y + b2.h / 2], [1, 0]));
    // the passes themselves: the figures stand for codeGen.c too
    k.hit({ x: f1.x - 4, y: f1.y - 4, w: f1.w + 8, h: f3.y + f3.h - f1.y + 8 }, { at: [a('codeGen.c'), a('inc', 'codeGen.h')], title: '2 回の通し', sub: '測って、押す（codeGen.c）', key: 'passes', rx: 4 });
  },
});

// MyLinker as a railway. The line is count.mbin's addresses from 0x40000000: a platform for each piece the linker
// laid out (the entry, main, the four library functions main calls, its strings), as long as the piece; above it,
// the connections the linker made, from each hole myas left to the station it now reaches. Below, the kernel
// image as a goods train from 0x00100000, a car per part by its bytes; beside it, the signal box whose levers are
// the linker's five steps.
SCENE(P('ld'), {
  lead: `mllinker は操車場。__START__ から辿れる .mobj を番地の線路に並べ（text の後に data）、myas が空けた穴を ${nf(F('ld.relocs'))} 種類の再配置で駅へつなぐ。上はアプリ count.mbin の本物の配置、下はカーネル（0x00100000 から）の部品ごとの大きさ。`,
  draw(k) {
    const l = (...x) => idOf(P('ld'), ...x), fn = (name) => l('Linker.cpp', name);
    k.css('ld', `
      .rw-rail { stroke: var(--rail); stroke-width: 2; }
      .rw-sleeper { stroke: var(--sleeper); stroke-width: 3; }
      .rw-plat { fill: color-mix(in srgb, var(--k) 30%, var(--surface)); stroke: color-mix(in srgb, var(--k) 70%, var(--text-3)); stroke-width: 1; }
      .rw-board { fill: var(--text); }
      .rw-boardtext { font: 700 10.5px var(--font-mono); fill: var(--surface); }
      .rw-addr { font: 500 9.5px var(--font-mono); fill: var(--text-2); }
      .rw-spur { fill: none; stroke: var(--k); stroke-width: 2.2; }
      .rw-switch { fill: var(--surface); stroke: var(--text); stroke-width: 1.2; }
      .rw-note { font: 400 10.5px var(--font-sans); fill: var(--text-2); }
      .rw-title { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .rw-break { fill: var(--surface-2); }
      .rw-car { fill: color-mix(in srgb, var(--k) 45%, var(--surface)); stroke: var(--text-2); stroke-width: 1; }
      .rw-wheel { fill: var(--text-2); }
      .rw-cartext { font: 650 11px var(--font-sans); fill: var(--text); }
      .rw-carsub { font: 400 9.5px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .rw-cabin { fill: color-mix(in srgb, var(--wood) 30%, var(--surface)); stroke: var(--wood-2); stroke-width: 1.4; }
      .rw-roof { fill: var(--wood-2); }
      .rw-lever { stroke: var(--text); stroke-width: 3; stroke-linecap: round; }
      .rw-knob { fill: var(--l-kernel); }
      .rw-plate { fill: var(--surface); stroke: var(--wood-2); stroke-width: 0.8; }
      .rw-platetext { font: 650 10px var(--font-sans); fill: var(--text); }
      .rw-kind { font: 700 10px var(--font-mono); fill: var(--text); }
      .rw-kindsub { font: 400 9.5px var(--font-sans); fill: var(--text-2); }
    `);
    Object.assign(FONTS, { 'rw-boardtext': `700 10.5px ${FONT_MONO}`, 'rw-addr': `500 9.5px ${FONT_MONO}`, 'rw-note': `400 10.5px ${FONT_SANS}`, 'rw-title': `650 12.5px ${FONT_SANS}`,
      'rw-cartext': `650 11px ${FONT_SANS}`, 'rw-carsub': `400 9.5px ${FONT_SANS}`, 'rw-platetext': `650 10px ${FONT_SANS}`, 'rw-kind': `700 10px ${FONT_MONO}`, 'rw-kindsub': `400 9.5px ${FONT_SANS}` });
    k.caption('線路図：count.mbin の番地に駅を並べ、穴を駅へつなぐ。下はカーネルの貨車');
    const s = k.wide;
    const comp = k.extras.compile || {}, lay = comp.layout;
    const hex = (x) => `0x${(x >>> 0).toString(16)}`;
    const L = s
      ? { line: k.at(0.015, 0.09, 0.97, 0.4), train: k.at(0.015, 0.54, 0.64, 0.2), kinds: k.at(0.015, 0.78, 0.64, 0.19), box: k.at(0.68, 0.53, 0.305, 0.31), side: k.at(0.68, 0.87, 0.305, 0.1) }
      : { line: k.at(0.03, 0.085, 0.94, 0.42), train: k.at(0.03, 0.52, 0.94, 0.14), kinds: k.at(0.03, 0.675, 0.94, 0.12), box: k.at(0.03, 0.805, 0.6, 0.18), side: k.at(0.65, 0.805, 0.32, 0.18) };

    // --- the line: count.mbin's addresses, broken between text and data
    const Ln = L.line;
    k.text(Ln.x, Ln.y + 10, `count.mbin：${lay ? hex(lay.base) : ''} から（リンクした本物）`, { cls: 'rw-title', max: Ln.w });
    if (lay) {
      const stations = [['入口', lay.base, lay.entry[0], 'l-other', l('main.cpp')], ['main', lay.main[0], lay.main[1] - lay.main[0], 'l-app', null],
        ...lay.callees.map(([nm, at, size]) => [nm.replace(/^ulib_/, ''), at, size, 'l-lib', null])];
      const strs = lay.strings.map(([nm, at, len, text]) => [`"${text}"`, at, Math.max(4, len), 'l-os', nm]);
      const textEnd = Math.max(...stations.map(([, at, size]) => at + size)), dataStart = Math.min(...strs.map(([, at]) => at)), dataEnd = Math.max(...strs.map(([, at, size]) => at + size));
      // along the line: the text gets most of it, a break, then the data
      const len = (s ? Ln.w : Ln.h - 40) - 20, gapL = 26, textL = (len - gapL) * 0.84, dataL = len - gapL - textL;
      const U = (ad) => (ad <= textEnd ? (textL * (ad - lay.base)) / (textEnd - lay.base) : textL + gapL + (dataL * (ad - dataStart)) / (dataEnd - dataStart));
      const trackV = s ? Ln.y + Ln.h * 0.62 : Ln.x + Ln.w * 0.36;
      const P2 = (u, v) => (s ? [Ln.x + 10 + u, trackV + v] : [trackV + v, Ln.y + 30 + u]);
      // rails and sleepers
      for (let u = 0; u <= len; u += 9) { if (u > textL + 4 && u < textL + gapL - 4) continue; const [x1, y1] = P2(u, -7), [x2, y2] = P2(u, 7); k.line(x1, y1, x2, y2, 'rw-sleeper'); }
      for (const v of [-4, 4]) {
        const [a1, b1] = P2(0, v), [a2, b2] = P2(textL, v), [a3, b3] = P2(textL + gapL, v), [a4, b4] = P2(len, v);
        k.line(a1, b1, a2, b2, 'rw-rail'); k.line(a3, b3, a4, b4, 'rw-rail');
      }
      const [gx, gy] = P2(textL + gapL / 2, 0);
      k.text(gx, gy + (s ? 26 : 4), s ? '≈' : '', { cls: 'rw-title', anchor: 'middle' });
      // the platforms, as long as the pieces, and their boards
      const all3 = [...stations, ...strs];
      const sites = new Map();
      let nextFree = -Infinity;   // tall: boards go down the line without covering each other
      all3.forEach(([nm, at, size, cls], i) => {
        const u0 = U(at), u1 = Math.max(u0 + 3, U(at + size));
        const side = s ? 1 : 1;
        const [x0, y0] = P2(u0, 10 * side), [x1, y1] = P2(u1, 22 * side);
        const r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
        k.rect(r, `rw-plat ${cls}`, 1);
        sites.set(nm.replace(/"/g, ''), [u0, u1]);
        // the board: staggered so neighbours do not cover each other
        const stag = s ? (i % 3) * 30 : 0;
        const uc = s ? (u0 + u1) / 2 : Math.max((u0 + u1) / 2, nextFree + 18);
        if (!s) nextFree = uc;
        const [bx, by] = P2(uc, s ? 34 + stag : 30);
        const label = nm, bw = k.textWidth(label, 'rw-boardtext') + 10;
        const br = s ? { x: bx - bw / 2, y: by, w: bw, h: 16 } : { x: bx, y: by - 8, w: bw, h: 16 };
        if (s) k.line(bx, r.y + r.h, bx, by, 'rw-addr');
        else { const [px, py] = P2((u0 + u1) / 2, 22); k.path(`M${px},${py} L${bx},${by}`, 'rw-spur l-other'); }
        k.rect(br, 'rw-board', 2);
        k.text(br.x + bw / 2, br.y + 12, label, { cls: 'rw-boardtext', anchor: 'middle' });
        k.text(s ? br.x + bw / 2 : br.x + bw + 6, s ? br.y + 28 : br.y + 12, `${hex(at)}・${fmt.format(size)} B`, { cls: 'rw-addr', anchor: s ? 'middle' : null });
      });
      k.hit({ x: Ln.x, y: Ln.y + 16, w: Ln.w, h: Ln.h - 16 }, { at: ['lay_out_objects', 'lay_out_collected_sections', 'define_symbols', 'layout_and_define_symbols', 'data_base_address', 'symbol_address', 'object_defines_symbol'].map(fn), title: '並べる', sub: '番地と印を決める', key: 'line', rx: 6 });
      // the connections: each hole the linker filled, from its site to the station it reaches
      const fixups = (comp.fixups || []).filter(([, , o, w]) => o !== w);
      const local = (comp.fixups || []).length - fixups.length;
      fixups.forEach(([ad, asm], i) => {
        const target = asm.split(/[ ,]+/).pop(), tgt = target.replace(/^ulib_/, '');
        const key = [...sites.keys()].find((x) => x === tgt) || (lay.strings.find(([nm]) => nm === target) ? `${lay.strings.find(([nm]) => nm === target)[3]}` : null);
        const span = key != null ? sites.get(key) : null;
        if (!span) return;
        const from = U(ad), to = span[0];
        const lift = 30 + (i % 4) * 14 + Math.min(70, Math.abs(to - from) * 0.12);
        const [x1, y1] = P2(from, -6), [x2, y2] = P2(to, -6), [c1x, c1y] = P2(from, -6 - lift), [c2x, c2y] = P2(to, -6 - lift);
        const kind = /^call|^j/.test(asm) ? 'l-lib' : 'l-os';
        k.path(`M${x1},${y1} C${c1x},${c1y} ${c2x},${c2y} ${x2},${y2}`, `rw-spur ${kind}`);
        k.path(`M${x1},${y1 - 5} l4,5 l-4,5 l-4,-5 Z`.replace(`M${x1},${y1 - 5}`, `M${x1},${y1 - 5}`), 'rw-switch');
      });
      const [nx, ny] = P2(4, -Ln.h * 0.42);
      if (s) k.lines(nx, ny, `渡り線：リンカが埋めた穴 ${fixups.length}（呼び出し ${fixups.filter(([, a2]) => /^call/.test(a2)).length}・文字列の番地 ${fixups.filter(([, a2]) => /^lui/.test(a2)).length}）。main の中の飛び先 ${local} は myas が決めた`, Ln.w * 0.5, { cls: 'rw-note', n: 2, lh: 13 });
      const [gx2, gy2] = P2((U(lay.main[1]) + U(lay.callees[0][1])) / 2, -12);
      if (s) k.text(gx2, gy2, '同じ .mobj の呼ばれない関数', { cls: 'rw-addr', anchor: 'middle' });
    }

    // --- the goods train: the kernel image, a car per part by its bytes
    const Tr = L.train;
    const bt = DATA.measures.bytes;
    const text = bt.text ? bt.text[1] - bt.text[0] : null, data = bt.data ? bt.data[1] - bt.data[0] : null;
    k.text(Tr.x, Tr.y + 10, `kernel_linked.mbin：0x00100000 から ${KB(DATA.measures.bytes.total)}${text && data ? `（text ${KB(text)}・data ${KB(data)}）` : ''}`, { cls: 'rw-title', max: Tr.w });
    const parts = ROOT.c.filter((p2) => p2.v[1]).sort((x, y) => y.v[1] - x.v[1]);
    const total = parts.reduce((x, p2) => x + p2.v[1], 0);
    const ty = Tr.y + 24, th = Tr.h - 46;
    k.line(Tr.x, ty + th + 12, Tr.x + Tr.w, ty + th + 12, 'rw-rail');
    let x = Tr.x + 30;
    k.path(`M${Tr.x},${ty + th} V${ty + th * 0.35} H${Tr.x + 18} L${Tr.x + 26},${ty + th * 0.55} V${ty + th} Z`, 'rw-car l-other');
    const room = Tr.w - 34;
    parts.forEach((p2) => {
      const cw = (room * p2.v[1]) / total;
      const car = { x: x + 1.5, y: ty, w: Math.max(2, cw - 3), h: th };
      x += cw;
      k.rect(car, `rw-car ${colorClass(p2)}`, 3);
      for (const wx of [car.x + Math.min(10, car.w * 0.2), car.x + car.w - Math.min(10, car.w * 0.2)]) if (car.w > 8) k.circle(wx, ty + th + 6, Math.min(5, car.w * 0.12), 'rw-wheel');
      if (cw > 58) { k.text(car.x + 6, car.y + 16, p2.name, { cls: 'rw-cartext', max: car.w - 10 }); k.text(car.x + 6, car.y + 30, `${KB(p2.v[1])}・${pct(p2.v[1], total)}`, { cls: 'rw-carsub', max: car.w - 10 }); }
      if (cw >= 4) k.hit(car, { at: p2.id, title: p2.name, sub: KB(p2.v[1]), layer: p2.layer || 'other', scene: null, rx: 3 });
    });

    // --- the relocation kinds, as signal plates
    const Kd = L.kinds;
    k.text(Kd.x, Kd.y + 10, `穴の種類（${nf(F('ld.relocs'))}）`, { cls: 'rw-title' });
    const kinds = [['RELATIVE', '呼ぶ・飛ぶ：26 ビットの差'], ['ABSOLUTE', 'movi：21 ビットの番地'], ['HI21', 'lui：番地の上 21 ビット'], ['LO11', 'addis：番地の下 11 ビット'], ['WORD32', 'データの 1 語に番地']];
    const kr = k.row({ x: Kd.x, y: Kd.y + 18, w: Kd.w, h: Kd.h - 18 }, kinds.length, 6);
    // the kinds count's own holes are: calls and jumps relative, lui the high bits, addis the low
    const usedKinds = new Set((comp.fixups || []).map(([, asm]) => (/^(call|j)/.test(asm) ? 'RELATIVE' : /^lui/.test(asm) ? 'HI21' : /^addis/.test(asm) ? 'LO11' : /^movi/.test(asm) ? 'ABSOLUTE' : null)).filter(Boolean));
    if (s && usedKinds.size) k.text(Kd.x + Kd.w, Kd.y + 10, '● は count が使う種類', { cls: 'rw-kindsub', anchor: 'end' });
    kinds.forEach(([nm, sub], i) => {
      const r = kr[i];
      k.rect(r, 'rw-plate', 4);
      k.circle(r.x + 12, r.y + 13, 5, usedKinds.has(nm) ? 'rw-knob' : 'rw-wheel');
      k.text(r.x + 22, r.y + 17, nm, { cls: 'rw-kind', max: r.w - 26 });
      if (r.h > 34) k.lines(r.x + 8, r.y + 32, sub, r.w - 12, { cls: 'rw-kindsub', n: 2, lh: 12 });
    });
    k.hit({ x: Kd.x, y: Kd.y + 16, w: Kd.w, h: Kd.h - 16 }, { at: ['apply_relocations', 'patch_word', 'redirect_for', 'known_reloc_type', 'private_addresses'].map(fn), title: '2 結ぶ', sub: '穴を印の番地で埋める', key: 'kinds', rx: 4 });

    // --- the signal box: a lever for each step
    const Bx = L.box;
    const roofH = Math.min(18, Bx.h * 0.14);
    k.path(`M${Bx.x - 6},${Bx.y + roofH} L${Bx.x + Bx.w / 2},${Bx.y} L${Bx.x + Bx.w + 6},${Bx.y + roofH} Z`, 'rw-roof');
    const cab = { x: Bx.x, y: Bx.y + roofH, w: Bx.w, h: Bx.h - roofH };
    k.rect(cab, 'rw-cabin', 2);
    k.text(cab.x + 10, cab.y + 16, '信号所：リンカの手順', { cls: 'rw-title', max: cab.w - 16 });
    const steps = [
      ['0 読み込み', ['ObjectReader.ObjectReader', 'ObjectReader.read', 'ObjectReader.read_records', 'check_object_tables', 'load_object_file', 'known_section', 'name_terminated'].map(fn), '.mobj を読んで確かめる'],
      ['生き残り', [fn('keep_live_objects')], '__START__ から辿れる物だけ'],
      ['1 並べる', ['lay_out_objects', 'lay_out_collected_sections', 'define_symbols', 'layout_and_define_symbols', 'data_base_address', 'symbol_address', 'object_defines_symbol'].map(fn), '番地と印を決める'],
      ['2 結ぶ', ['apply_relocations', 'patch_word', 'redirect_for', 'known_reloc_type', 'private_addresses'].map(fn), '穴を印の番地で埋める'],
      ['3・4 書き出す', ['write_output', 'collect_map_symbols', 'write_map', 'write_lines', 'link_objects'].map(fn), '.mbin・.map・.lines'],
    ];
    const la = { x: cab.x + 8, y: cab.y + 24, w: cab.w - 16, h: cab.h - 30 }, lw = la.w / steps.length;
    steps.forEach(([nm, ids, sub], i) => {
      const cx = la.x + (i + 0.5) * lw, base = la.y + la.h * 0.62;
      k.line(cx, base, cx + (i % 2 ? 6 : -6), la.y + 6, 'rw-lever');
      k.circle(cx + (i % 2 ? 6 : -6), la.y + 6, 4.5, 'rw-knob');
      const pl = { x: cx - lw / 2 + 3, y: base + 4, w: lw - 6, h: la.y + la.h - base - 4 };
      k.rect(pl, 'rw-plate', 3);
      k.lines(cx, pl.y + 13, nm, lw - 8, { cls: 'rw-platetext', anchor: 'middle', n: 2, lh: 12 });
      k.hit({ x: cx - lw / 2 + 1, y: la.y, w: lw - 2, h: la.h }, { at: ids, title: nm, sub, key: `lever${i}`, rx: 3 });
    });

    // --- the rest: the formats and the tools
    const Sd = L.side, sc = k.col(Sd, 3, 4);
    [[[l('inc', 'ObjectFormat.h'), l('inc', 'Linker.h')], '形式：LNK3・MBIN v2'], [[l('main.cpp'), l('Makefile')], '口：--map --lines --base'], [l('tools'), '道具：.mobj を読む（Python）']].forEach(([ids, name], i) => {
      k.rect(sc[i], 'rw-plate', 3);
      k.text(sc[i].x + 8, sc[i].y + sc[i].h / 2 + 4, name, { cls: 'rw-platetext', max: sc[i].w - 12 });
      k.hit(sc[i], { at: ids, title: name, sub: '', rx: 3 });
    });
  },
});

// The tests: a bookcase and a bench. The 46 test files stand on the shelves as binders, by the repository they
// live in, their real names on the spines. On the bench, mytest's three steps, the test clamped into the TestKit
// fixture (a real one), the instruction budget on a counter, the leads that swap calls for mocks, and the lamp
// that reads the one serial line back. Beside it, the rest of mytest.
SCENE(P('test'), {
  lead: `mytest（Java）は ${nf(F('test.files'))} 本の *.test.mln から /*@Test*/ の関数を集め、TestKit と一緒にビルドし、myemu で決まった命令の数まで走らせ（既定 ${nf(F('test.budget'))}）、シリアルの 1 行（TEST_PASS か TEST_FAIL）で判定する。呼び出しは ${nf(F('test.mocks'))} か所まで差し替えられる。`,
  draw(k) {
    const t = (...x) => idOf(P('test'), ...x), my = (f) => t('mytest', f);
    k.css('test', `
      .ts-case { fill: var(--wood); stroke: var(--wood-2); stroke-width: 1.5; }
      .ts-back { fill: color-mix(in srgb, var(--wood) 55%, var(--surface)); }
      .ts-shelf { fill: var(--wood-2); }
      .ts-spine { fill: color-mix(in srgb, var(--k) 45%, var(--surface)); stroke: color-mix(in srgb, var(--k) 70%, var(--text-3)); stroke-width: 0.6; }
      .ts-spinetext { font: 600 9px var(--font-mono); fill: var(--text); }
      .ts-tab { fill: var(--surface); stroke: var(--wood-2); stroke-width: 0.8; }
      .ts-tabtext { font: 650 9.5px var(--font-sans); fill: var(--text); }
      .ts-bench { fill: color-mix(in srgb, var(--g-make) 16%, var(--surface)); stroke: var(--text-2); stroke-width: 1.2; }
      .ts-card { fill: var(--surface); stroke: var(--border-strong); }
      .ts-code { font: 600 10.5px var(--font-mono); fill: var(--text); }
      .ts-clamp { fill: var(--pin); stroke: color-mix(in srgb, var(--pin) 55%, black); stroke-width: 1; }
      .ts-fixture { fill: color-mix(in srgb, var(--l-lib) 25%, var(--surface)); stroke: var(--text-2); stroke-width: 1.2; }
      .ts-meter { fill: var(--panel); }
      .ts-lead { fill: none; stroke: var(--l-app); stroke-width: 1.8; }
      .ts-clip { fill: var(--l-app); }
      .ts-lamp { fill: var(--lamp-off); stroke: var(--text-2); stroke-width: 1.2; }
      .ts-lampglass { fill: color-mix(in srgb, var(--l-emu) 35%, var(--surface)); opacity: 0.6; }
      .ts-title { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .ts-note { font: 400 10px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .ts-mono { font: 700 11px var(--font-mono); fill: var(--text); }
      .ts-step { fill: var(--surface); stroke: var(--text-2); stroke-width: 1; }
      .ts-arrow { fill: none; stroke: var(--text-2); stroke-width: 1.4; }
      .ts-folder { fill: color-mix(in srgb, var(--kraft) 70%, var(--surface)); stroke: var(--kraft-2); stroke-width: 1; }
      .ts-pnote { font: 400 10px var(--font-sans); fill: var(--panel-dim); }
    `);
    Object.assign(FONTS, { 'ts-spinetext': `600 9px ${FONT_MONO}`, 'ts-tabtext': `650 9.5px ${FONT_SANS}`, 'ts-code': `600 10.5px ${FONT_MONO}`, 'ts-title': `650 12.5px ${FONT_SANS}`, 'ts-note': `400 10px ${FONT_SANS}`, 'ts-mono': `700 11px ${FONT_MONO}` });
    k.caption('本棚と試験台：テストは棚から 1 本ずつ台に留め、決まった命令の数まで動かして、ランプで判定');
    const s = k.wide;
    const L = s
      ? { case: k.at(0.015, 0.09, 0.4, 0.88), bench: k.at(0.435, 0.09, 0.39, 0.88), side: k.at(0.845, 0.09, 0.14, 0.88) }
      : { case: k.at(0.03, 0.09, 0.94, 0.27), bench: k.at(0.03, 0.38, 0.94, 0.45), side: k.at(0.03, 0.845, 0.94, 0.14) };

    // --- the bookcase: every test file, by repository
    const names = F('test.names') || [];
    const repoOf = (n) => (n.startsWith('qa/') ? 'qa' : n.split('/').slice(0, 2).join('/'));
    const groups = [];
    for (const n of names) { const r = repoOf(n); let g = groups.find((x) => x[0] === r); if (!g) groups.push(g = [r, []]); g[1].push(n); }
    groups.sort((x, y) => y[1].length - x[1].length);
    const layerOfRepo = { 'system/MyOS': 'l-os', 'system/MyKernel': 'l-kernel', 'toolchain/MyStdLib': 'l-lib', 'system/MyAppFramework': 'l-lib' };
    const Cs = L.case;
    k.rect(Cs, 'ts-case', 6);
    const inner = k.inset(Cs, 10, 10);
    k.rect(inner, 'ts-back', 2);
    k.text(inner.x + 6, inner.y + 16, `${names.length} 本の .test.mln`, { cls: 'ts-title' });
    const shelves = s ? 3 : 2, shH = (inner.h - 26) / shelves;
    const perShelf = Math.ceil(names.length / shelves);
    let n0 = 0;
    const flat = groups.flatMap(([repo, files]) => files.map((f, i) => [repo, f, i === 0]));
    for (let sh = 0; sh < shelves; sh++) {
      const y = inner.y + 24 + sh * shH, bookH = shH - 16;
      k.rect({ x: inner.x, y: y + shH - 8, w: inner.w, h: 8 }, 'ts-shelf', 1);
      const items = flat.slice(n0, n0 + perShelf);
      n0 += perShelf;
      const bw = inner.w / perShelf;
      items.forEach(([repo, f, first], i) => {
        const x = inner.x + i * bw;
        const hgt = bookH * (0.82 + ((f.length * 7) % 18) / 100);
        const r = { x: x + 1, y: y + shH - 8 - hgt, w: bw - 2, h: hgt };
        k.rect(r, `ts-spine ${layerOfRepo[repo] || 'g-make'}`, 1.5);
        if (bw > 11) k.text(r.x + r.w / 2 + 3, r.y + 6, f.split('/').pop().replace(/(\.dom)?(\.unsafe)?\.test\.mln$/, ''), { cls: 'ts-spinetext', rotate: 90, max: r.h - 10 });
        if (first) {
          const label = `${repo.split('/').pop()} ${groups.find((g) => g[0] === repo)[1].length}`, tw = k.textWidth(label, 'ts-tabtext') + 8;
          k.rect({ x: r.x, y: y + shH - 7, w: tw, h: 12 }, 'ts-tab', 2);
          k.text(r.x + 4, y + shH + 2, label, { cls: 'ts-tabtext' });
        }
      });
    }
    k.hit(Cs, { at: my('TestDiscoverer.java'), title: '探す', sub: '*.test.mln を集める', key: 'case', rx: 6 });

    // --- the bench
    const Bn = L.bench;
    k.rect(Bn, 'ts-bench', 10);
    k.text(Bn.x + 12, Bn.y + 20, '試験台', { cls: 'ts-title' });
    // mytest's three steps
    const stepsR = k.row({ x: Bn.x + 12, y: Bn.y + 30, w: Bn.w - 24, h: s ? 40 : 34 }, 3, 16);
    [[my('TestDiscoverer.java'), '1 探す'], [my('TestParser.java'), '2 印を読む'], [my('TestRunner.java'), '3 組んで走らせる']].forEach(([id, name], i) => {
      k.rect(stepsR[i], 'ts-step', 6);
      k.text(stepsR[i].x + stepsR[i].w / 2, stepsR[i].y + stepsR[i].h / 2 + 4, name, { cls: 'ts-title', anchor: 'middle', max: stepsR[i].w - 8 });
      k.hit(stepsR[i], { at: id, title: name, sub: '', rx: 6 });
      if (i) k.path(`M${stepsR[i - 1].x + stepsR[i - 1].w + 2},${stepsR[i].y + stepsR[i].h / 2} H${stepsR[i].x - 2}`, 'ts-arrow');
    });
    // the fixture with the test clamped in it
    const area = { x: Bn.x + 12, y: stepsR[0].y + stepsR[0].h + 16, w: Bn.w - 24, h: Bn.y + Bn.h - stepsR[0].y - stepsR[0].h - 28 };
    const fx = { x: area.x, y: area.y + area.h * 0.08, w: area.w * 0.64, h: area.h * 0.6 };
    k.rect(fx, 'ts-fixture', 8);
    k.text(fx.x + 10, fx.y + 16, 'TestKit の台（テストにだけ入る土台）', { cls: 'ts-note', max: fx.w - 20 });
    const card = { x: fx.x + 12, y: fx.y + 24, w: fx.w - 24, h: fx.h - 34 };
    k.rect(card, 'ts-card', 3);
    k.rect({ x: card.x + card.w * 0.2, y: card.y - 8, w: 30, h: 14 }, 'ts-clamp', 3);
    k.rect({ x: card.x + card.w * 0.7, y: card.y - 8, w: 30, h: 14 }, 'ts-clamp', 3);
    (F('test.example') || []).forEach((line, i) => { if (card.y + 22 + i * 15 < card.y + card.h - 16) k.text(card.x + 10, card.y + 20 + i * 15, line, { cls: 'ts-code', max: card.w - 16 }); });
    k.text(card.x + 10, card.y + card.h - 8, 'MyStdLib の annotations_in_image（本物）', { cls: 'ts-note', max: card.w - 16 });
    k.hit(fx, { at: t('MyLangTestKit'), title: 'TestKit', sub: '判定と差し替えの土台（テストにだけ入る）', rx: 8 });
    // the budget counter
    const mt = { x: fx.x + fx.w + 14, y: fx.y, w: area.x + area.w - fx.x - fx.w - 14, h: fx.h * 0.46 };
    k.rect(mt, 'ts-meter', 6);
    k.text(mt.x + 8, mt.y + 15, '命令の上限（既定）', { cls: 'ts-pnote', max: mt.w - 12 });
    const budget = String(F('test.budget') || ''), dh = Math.min(22, (mt.w - 16) / Math.max(1, budget.length) / 0.72);
    k.seg7(mt.x + 8, mt.y + 24, budget, dh);
    if (mt.h > 64) k.text(mt.x + 8, mt.y + mt.h - 6, 'step: で 1 本ずつ変えられる', { cls: 'ts-pnote', max: mt.w - 12 });
    k.hit(mt, { at: my('TestMeta.java'), title: '命令の上限', sub: `既定 ${nf(F('test.budget'))}`, rx: 6 });
    // the lamp: the one serial line read back
    const lp = { x: mt.x, y: mt.y + mt.h + 10, w: mt.w, h: fx.h - mt.h - 10 };
    const lr = Math.min(18, lp.h * 0.25, lp.w * 0.18);
    k.circle(lp.x + lr + 6, lp.y + lr + 6, lr, 'ts-lamp');
    k.circle(lp.x + lr + 6, lp.y + lr + 6, lr * 0.7, 'ts-lampglass');
    k.text(lp.x + 2 * lr + 14, lp.y + lr + 2, 'TEST_PASS', { cls: 'ts-mono', max: lp.w - 2 * lr - 16 });
    k.text(lp.x + 2 * lr + 14, lp.y + lr + 16, 'TEST_FAIL:<理由>', { cls: 'ts-note', max: lp.w - 2 * lr - 16 });
    if (lp.h > 70) k.lines(lp.x, lp.y + 2 * lr + 26, 'シリアルの 1 行を読んで判定する', lp.w, { cls: 'ts-note', n: 2, lh: 12 });
    k.hit(lp, { at: my('TestRunner.java'), title: '判定', sub: 'シリアルの 1 行（TEST_PASS か TEST_FAIL）', key: 'lamp', rx: 6 });
    // the mock leads
    const ml = { x: area.x, y: fx.y + fx.h + 14, w: area.w, h: area.y + area.h - fx.y - fx.h - 14 };
    const nm = F('test.mocks') || 8;
    k.text(ml.x, ml.y + 10, `差し替えのクリップ ${nm}：決めた呼び出しを、テストの用意した関数へ`, { cls: 'ts-note', max: ml.w });
    for (let i = 0; i < nm; i++) {
      const x = ml.x + 16 + i * ((ml.w - 32) / Math.max(1, nm - 1)), y0 = ml.y + 18, y1 = ml.y + ml.h - 8;
      k.path(`M${x},${y0} C${x + 12},${(y0 + y1) / 2} ${x - 12},${(y0 + y1) / 2} ${x},${y1 - 8}`, 'ts-lead');
      k.path(`M${x - 5},${y1 - 8} L${x + 5},${y1 - 8} L${x + 3},${y1} L${x - 3},${y1} Z`, 'ts-clip');
    }
    k.hit(ml, { at: my('TestRunner.java'), title: '差し替え', sub: `${nm} か所まで`, key: 'mocks', rx: 6 });

    // --- the rest of mytest
    const Sd = L.side;
    const rest = [[my('CompilerTestRunner.java'), 'コンパイラの試験', '通る・落ちる・警告と e2e'], [[my('Main.java'), my('SourceScanner.java'), my('Toolchain.java'), my('Processes.java')], 'mytest の口', 'Main・Toolchain ほか'], [my('unit'), '自分のテスト', 'JDK だけで']];
    const rr = s ? k.col(Sd, 3, 12) : k.row(Sd, 3, 8);
    rest.forEach(([ids, name, sub], i) => {
      const r = rr[i], tab = Math.min(40, r.w * 0.4);
      k.path(`M${r.x},${r.y + 8} H${r.x + 6} L${r.x + 12},${r.y} H${r.x + tab} L${r.x + tab + 6},${r.y + 8} H${r.x + r.w} V${r.y + r.h} H${r.x} Z`, 'ts-folder');
      k.lines(r.x + 8, r.y + 26, name, r.w - 14, { cls: 'ts-title', n: 2, lh: 15 });
      if (r.h > 60) k.lines(r.x + 8, r.y + 58, sub, r.w - 14, { cls: 'ts-note', n: 2, lh: 12 });
      k.hit(r, { at: ids, title: name, sub, rx: 4 });
    });
  },
});

// MyAtlas as an investigation wall. Every node of the document map is a card pinned on the cork board, in a column
// for its layer, by its real name; each of the three flows is a thread of its own colour, run from card to card
// in the order of its steps. Beside the board: the light table where cards are laid over the code they name, the
// reel of recorded runs, the circuit, and the press with the pages it prints (this map among them).
SCENE(P('atlas'), {
  lead: `MyAtlas は調べものの壁。手で書いた節 ${nf(Object.keys(DATA.atlas).length)} 枚を層ごとにボードに留め、流れ ${nf(DATA.flows.filter((f) => !f.paper).length)} 本の手順を糸でつなぐ。明かり台でそれをコードに重ねて確かめ、記録のリールを当て、印刷機が文書マップと動画と手描きのページを刷る。この地図もここで刷られる。`,
  draw(k) {
    const a = (...x) => idOf(P('atlas'), ...x), my = (f) => a('myatlas', f);
    k.css('atlas', `
      .at-frame { fill: var(--wood); stroke: var(--wood-2); stroke-width: 1.5; }
      .at-cork { fill: color-mix(in srgb, var(--kraft) 80%, var(--l-app)); }
      .at-fleck { fill: color-mix(in srgb, var(--kraft-2) 70%, transparent); }
      .at-card { fill: var(--surface); stroke: color-mix(in srgb, var(--k) 60%, var(--border-strong)); stroke-width: 0.8; }
      .at-cardband { fill: var(--k); }
      .at-cardtext { font: 600 9.5px var(--font-mono); fill: var(--text); }
      .at-col { font: 700 10.5px var(--font-sans); fill: var(--surface); letter-spacing: 0.06em; }
      .at-colbg { fill: color-mix(in srgb, var(--text) 70%, transparent); }
      .at-thread { fill: none; stroke-width: 1.8; stroke-linecap: round; opacity: 0.9; }
      .at-thread.f0 { stroke: var(--l-kernel); } .at-thread.f1 { stroke: var(--accent); } .at-thread.f2 { stroke: var(--l-emu); }
      .at-pin.f0 { fill: var(--l-kernel); } .at-pin.f1 { fill: var(--accent); } .at-pin.f2 { fill: var(--l-emu); }
      .at-legend { font: 600 10.5px var(--font-sans); fill: var(--text); }
      .at-glow { fill: var(--glow); stroke: var(--border-strong); }
      .at-tablebody { fill: color-mix(in srgb, var(--text-3) 40%, var(--surface)); }
      .at-code { fill: none; stroke: color-mix(in srgb, var(--text-3) 70%, transparent); stroke-width: 2; stroke-linecap: round; }
      .at-over { fill: color-mix(in srgb, var(--l-os) 28%, transparent); stroke: var(--l-os); stroke-width: 1; }
      .at-reel { fill: var(--chip); }
      .at-reelhole { fill: var(--surface-2); }
      .at-film { fill: var(--chip); }
      .at-press { fill: color-mix(in srgb, var(--g-see) 25%, var(--surface)); stroke: var(--text-2); stroke-width: 1.3; }
      .at-roller { fill: var(--text-2); }
      .at-sheet { fill: var(--surface); stroke: var(--border-strong); }
      .at-sheettext { font: 600 10px var(--font-sans); fill: var(--text); }
      .at-blue { fill: color-mix(in srgb, var(--accent) 22%, var(--surface)); stroke: var(--accent); stroke-width: 1; }
      .at-blueline { fill: none; stroke: var(--accent); stroke-width: 1; opacity: 0.7; }
      .at-title { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .at-note { font: 400 10px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
    `);
    Object.assign(FONTS, { 'at-cardtext': `600 9.5px ${FONT_MONO}`, 'at-col': `700 10.5px ${FONT_SANS}`, 'at-legend': `600 10.5px ${FONT_SANS}`, 'at-sheettext': `600 10px ${FONT_SANS}`, 'at-title': `650 12.5px ${FONT_SANS}`, 'at-note': `400 10px ${FONT_SANS}` });
    k.caption('調べものの壁：節のカードを層ごとに留め、流れの手順を糸でつなぐ');
    const s = k.wide;
    const L = s
      ? { board: k.at(0.015, 0.09, 0.575, 0.88), table: k.at(0.615, 0.09, 0.37, 0.27), reel: k.at(0.615, 0.39, 0.17, 0.22), circuit: k.at(0.8, 0.39, 0.185, 0.22), press: k.at(0.615, 0.64, 0.37, 0.33) }
      : { board: k.at(0.03, 0.09, 0.94, 0.48), table: k.at(0.03, 0.59, 0.46, 0.17), reel: k.at(0.51, 0.59, 0.22, 0.17), circuit: k.at(0.75, 0.59, 0.22, 0.17), press: k.at(0.03, 0.78, 0.94, 0.2) };

    // --- the cork board, the cards by layer
    const Bd = L.board;
    k.rect(Bd, 'at-frame', 6);
    const cork = k.inset(Bd, 9);
    k.rect(cork, 'at-cork', 2);
    for (let i = 0; i < 90; i++) k.circle(cork.x + ((i * 97) % 1000) / 1000 * cork.w, cork.y + ((i * 61) % 1000) / 1000 * cork.h, 1.2, 'at-fleck');
    const order = ['app', 'lib', 'contract', 'os', 'kernel', 'emu', 'context', 'policy'];
    const colName = { app: 'アプリ', lib: 'ライブラリ', contract: '決まり', os: 'OS', kernel: 'カーネル', emu: '機械', context: '外', policy: '方針' };
    const nodes = Object.entries(DATA.atlas).map(([id, [name, layer]]) => ({ id, name, layer }));
    const cols = order.filter((ly) => nodes.some((n) => n.layer === ly));
    // the small columns share one column of the board
    const merged = s ? [['app'], ['lib', 'contract'], ['os'], ['kernel'], ['emu', 'context', 'policy']] : [['app', 'lib'], ['contract', 'emu', 'context', 'policy'], ['os'], ['kernel']];
    const colsUsed = merged.map((g) => g.filter((ly) => cols.includes(ly))).filter((g) => g.length);
    const cw = (cork.w - 8) / colsUsed.length;
    const where = new Map();
    const layerCls = { app: 'l-app', lib: 'l-lib', contract: 'l-other', os: 'l-os', kernel: 'l-kernel', emu: 'l-emu', context: 'g-see', policy: 'g-make' };
    // the legend of the threads is pinned at the board's foot: the columns it covers end above it
    const flows = DATA.flows.filter((f) => !f.paper).slice(0, 3);
    const lgW = Math.min(cork.w - 16, s ? cork.w * 0.62 : cork.w - 16), lgH = flows.length * 14 + 10;
    const lg = { x: cork.x + 8, y: cork.y + cork.h - 8 - lgH };
    colsUsed.forEach((group, c) => {
      const items = group.flatMap((ly) => nodes.filter((n) => n.layer === ly).map((n) => ({ ...n, head: false })));
      const x = cork.x + 4 + c * cw, foot = x + 5 < lg.x + lgW ? lgH + 12 : 0;
      const headH = 18, ch = Math.min(26, (cork.h - headH - 12 - foot) / Math.max(1, items.length + group.length - 1) - 3);
      k.rect({ x: x + 3, y: cork.y + 6, w: cw - 6, h: headH - 2 }, 'at-colbg', 3);
      k.text(x + cw / 2, cork.y + 18, group.map((ly) => colName[ly]).join('・'), { cls: 'at-col', anchor: 'middle', max: cw - 10 });
      let y = cork.y + headH + 10, last = null;
      items.forEach((n, i) => {
        if (last && last !== n.layer) y += ch * 0.5;
        last = n.layer;
        const r = { x: x + 5 + (i % 2) * 3, y, w: cw - 13, h: ch };
        k.rect(r, `at-card ${layerCls[n.layer] || 'l-other'}`, 1.5);
        k.rect({ x: r.x, y: r.y, w: 3, h: r.h }, `at-cardband ${layerCls[n.layer] || 'l-other'}`, 1);
        if (ch >= 11) k.text(r.x + 7, r.y + Math.min(ch / 2 + 3.5, 13), n.name, { cls: 'at-cardtext', max: r.w - 10 });
        where.set(n.id, [r.x + r.w * 0.5, r.y + r.h / 2, r]);
        y += ch + 3;
      });
    });
    // the threads: each flow from card to card, in the order of its steps
    flows.forEach((f, fi) => {
      let d = '';
      f.steps.forEach(([from, to], j) => {
        const p = where.get(from), q = where.get(to);
        if (!p || !q) return;
        const sag = 18 + ((j * 13) % 22);
        d += `${d ? '' : `M${p[0]},${p[1]}`} Q${(p[0] + q[0]) / 2 + (fi - 1) * 6},${Math.max(p[1], q[1]) + sag} ${q[0]},${q[1]}`;
        if (!d.startsWith('M')) d = `M${p[0]},${p[1]}${d}`;
      });
      if (d) k.path(d, `at-thread f${fi}`);
      for (const [from, to] of f.steps) for (const id of [from, to]) { const p = where.get(id); if (p) k.circle(p[0] + (fi - 1) * 4, p[1], 2.6, `at-pin f${fi}`); }
    });
    // the legend of the threads
    k.rect({ x: lg.x, y: lg.y, w: lgW, h: lgH }, 'at-sheet', 2);
    flows.forEach((f, fi) => {
      const y = lg.y + 16 + fi * 14;
      k.line(lg.x + 8, y - 3, lg.x + 26, y - 3, `at-thread f${fi}`);
      k.text(lg.x + 32, y, `${f.title || f.name || f.id}（${f.steps.length} 手順）`, { cls: 'at-legend', max: lgW - 40 });
    });
    k.hit(Bd, { at: my('read.py'), title: '手で書いた紙', sub: 'docs/atlas の層と流れを読む', key: 'board', rx: 6 });

    // --- the light table: a card laid over the code it names
    const Tb = L.table;
    k.rect(Tb, 'at-tablebody', 8);
    const gl = k.inset(Tb, 10, 26);
    k.rect(gl, 'at-glow', 4);
    k.text(Tb.x + 10, Tb.y + 18, '明かり台：節をコードに重ねて確かめる', { cls: 'at-title', max: Tb.w - 16 });
    for (let i = 0; i < Math.floor((gl.h - 10) / 9); i++) k.line(gl.x + 10 + (i % 3) * 12, gl.y + 8 + i * 9, gl.x + gl.w * (0.4 + ((i * 37) % 50) / 100), gl.y + 8 + i * 9, 'at-code');
    const placed = all.filter((n) => n.a && n.a.length).reduce((nn, x) => nn + x.a.length, 0);
    const ov = { x: gl.x + gl.w * 0.42, y: gl.y + gl.h * 0.22, w: gl.w * 0.5, h: gl.h * 0.5 };
    k.rect(ov, 'at-over', 3);
    k.text(ov.x + 6, ov.y + 14, `コードを指す節 ${placed}`, { cls: 'at-note', max: ov.w - 8 });
    k.hit(Tb, { at: [my('check.py'), my('code_mylang.py'), my('code_rust.py'), my('dsa.py'), my('project.py')], title: '明かり台', sub: `節をコードに重ねて確かめる（コードを指す節 ${placed}）`, rx: 8 });

    // --- the reel of recorded runs
    const Rl = L.reel, rr = Math.min(Rl.w, Rl.h - 20) * 0.34, rc = [Rl.x + rr + 6, Rl.y + Rl.h / 2 + 6];
    k.text(Rl.x, Rl.y + 10, '記録のリール', { cls: 'at-title', max: Rl.w });
    k.path(`M${rc[0]},${rc[1] + rr - 2} H${Rl.x + Rl.w} V${rc[1] + rr - 14} H${rc[0]}`, 'at-film');
    k.circle(rc[0], rc[1], rr, 'at-reel');
    for (let i = 0; i < 5; i++) { const an = (i / 5) * Math.PI * 2; k.circle(rc[0] + Math.cos(an) * rr * 0.55, rc[1] + Math.sin(an) * rr * 0.55, rr * 0.2, 'at-reelhole'); }
    k.circle(rc[0], rc[1], rr * 0.12, 'at-reelhole');
    k.hit(Rl, { at: my('traces.py'), title: '記録のリール', sub: 'MyProfiler の記録を節に当てる', rx: 6 });

    // --- the circuit
    const Ci = L.circuit;
    k.rect({ x: Ci.x, y: Ci.y + 16, w: Ci.w, h: Ci.h - 16 }, 'at-blue', 4);
    k.text(Ci.x, Ci.y + 10, '回路の図', { cls: 'at-title', max: Ci.w });
    const cb = k.inset({ x: Ci.x, y: Ci.y + 16, w: Ci.w, h: Ci.h - 16 }, 10);
    k.rect({ x: cb.x + cb.w * 0.3, y: cb.y + cb.h * 0.25, w: cb.w * 0.4, h: cb.h * 0.5 }, 'at-blueline', 2);
    for (let i = 0; i < 4; i++) { const y = cb.y + cb.h * (0.32 + i * 0.12); k.line(cb.x, y, cb.x + cb.w * 0.3, y, 'at-blueline'); k.line(cb.x + cb.w * 0.7, y, cb.x + cb.w, y, 'at-blueline'); }
    k.hit(Ci, { at: a('circuit'), title: '回路の図を刷る', sub: 'cpu.v を Verilator で動かして', rx: 4 });

    // --- the press and what it prints
    const Pr = L.press;
    k.text(Pr.x, Pr.y + 10, '印刷機：文書マップ・動画・手描きのページを 1 つの束に', { cls: 'at-title', max: Pr.w });
    const pm = { x: Pr.x, y: Pr.y + 20, w: Pr.w * 0.34, h: Pr.h - 26 };
    k.rect(pm, 'at-press', 6);
    for (let i = 0; i < 2; i++) k.circle(pm.x + pm.w * (0.3 + i * 0.4), pm.y + pm.h * 0.4, Math.min(pm.w, pm.h) * 0.16, 'at-roller');
    k.text(pm.x + pm.w / 2, pm.y + pm.h - 10, 'build.py', { cls: 'at-note', anchor: 'middle' });
    const pages = ['文書マップ', `動画 ${flows.length} 本`, ...PAGES.map((p2) => p2.title), '全体の地図（これ）'];
    const sx = pm.x + pm.w + 16, sw = Pr.x + Pr.w - sx, per = s ? 2 : 3, rows = Math.ceil(pages.length / per), shh = Math.min(20, (pm.h - 2) / rows - 3);
    pages.forEach((nm, i) => {
      const r = { x: sx + (i % per) * (sw / per), y: pm.y + Math.floor(i / per) * (shh + 3), w: sw / per - 6, h: shh };
      k.rect(r, 'at-sheet', 2);
      k.text(r.x + 6, r.y + shh / 2 + 3.5, nm, { cls: 'at-sheettext', max: r.w - 10 });
    });
    k.hit(Pr, { at: [my('build.py'), a('viewer.html'), a('layout.js'), a('film'), my('film.py'), my('pages.py'), my('cli.py'), a('myatlas.py'), my('__init__.py')], title: '印刷機', sub: '文書マップ・動画・ページを 1 つの束に', rx: 6 });
  },
});

// MyProfiler as a cash register and its receipt. The key that was recorded (x, typed into the Editor) goes in; the
// register's keys are the profiler's parts; the display shows the total; the receipt itemises the instructions by
// part, with each part's dearest functions under it, the calls too small to have a name folded into one line, and
// the total, as the paint page's recording counted them.
SCENE(P('profiler'), {
  lead: `MyProfiler はレジ。Editor に x を打った 1 打鍵（${man(DATA.measures.instr.total, '命令')}）を、部品ごとの小計と、命令を多く使った関数の明細に分けてレシートに打つ。番地は MyLinker の .map と .lines で名前にする。`,
  draw(k) {
    const p = (...x) => idOf(P('profiler'), 'myprofiler', ...x);
    k.css('profiler', `
      .rc-paper { fill: var(--receipt); stroke: var(--border-strong); }
      .rc-head { font: 800 15px var(--font-mono); fill: var(--text); letter-spacing: 0.1em; }
      .rc-text { font: 500 10.5px var(--font-mono); fill: var(--text); }
      .rc-dim { font: 500 10px var(--font-mono); fill: var(--text-2); }
      .rc-sec { font: 700 11px var(--font-mono); fill: var(--text); }
      .rc-num { font: 600 10.5px var(--font-mono); fill: var(--text); font-variant-numeric: tabular-nums; }
      .rc-total { font: 800 13px var(--font-mono); fill: var(--text); }
      .rc-dash { stroke: var(--text-2); stroke-width: 1; stroke-dasharray: 3 3; }
      .rc-rule { stroke: var(--text); stroke-width: 1.2; }
      .rc-dots { stroke: var(--text-3); stroke-width: 1; stroke-dasharray: 1 3; }
      .rc-body { fill: color-mix(in srgb, var(--g-see) 30%, var(--surface)); stroke: var(--text-2); stroke-width: 1.5; }
      .rc-body2 { fill: color-mix(in srgb, var(--g-see) 45%, var(--surface)); stroke: var(--text-2); stroke-width: 1.2; }
      .rc-display { fill: var(--panel); }
      .rc-key { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.2; }
      .rc-keyshadow { fill: color-mix(in srgb, var(--text) 25%, transparent); }
      .rc-keytext { font: 650 11px var(--font-sans); fill: var(--text); }
      .rc-keysub { font: 400 9px var(--font-mono); fill: var(--text-2); }
      .rc-slot { fill: var(--chip); }
      .rc-cap { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.5; }
      .rc-capside { fill: color-mix(in srgb, var(--text-3) 30%, var(--surface)); stroke: var(--text-2); stroke-width: 1.2; }
      .rc-capletter { font: 600 30px var(--font-sans); fill: var(--text); }
      .rc-arrow { fill: none; stroke: var(--l-app); stroke-width: 2; stroke-dasharray: 5 4; }
      .rc-arrowhead { fill: var(--l-app); }
      .rc-note { font: 400 10.5px var(--font-sans); fill: var(--text-2); }
      .rc-panel { font: 400 9.5px var(--font-sans); fill: var(--panel-dim); }
    `);
    Object.assign(FONTS, { 'rc-head': `800 15px ${FONT_MONO}`, 'rc-text': `500 10.5px ${FONT_MONO}`, 'rc-dim': `500 10px ${FONT_MONO}`, 'rc-sec': `700 11px ${FONT_MONO}`, 'rc-num': `600 10.5px ${FONT_MONO}`, 'rc-total': `800 13px ${FONT_MONO}`, 'rc-keytext': `650 11px ${FONT_SANS}`, 'rc-keysub': `400 9px ${FONT_MONO}`, 'rc-note': `400 10.5px ${FONT_SANS}` });
    k.caption('レジとレシート：1 打鍵の命令を、部品の小計と関数の明細に');
    const s = k.wide;
    const ins = DATA.measures.instr;
    const L = s
      ? { key: k.at(0.02, 0.12, 0.17, 0.3), reg: k.at(0.03, 0.46, 0.4, 0.51), paper: k.at(0.47, 0.06, 0.33, 0.925), side: k.at(0.82, 0.1, 0.165, 0.87) }
      : { key: null, reg: k.at(0.03, 0.72, 0.94, 0.26), paper: k.at(0.08, 0.085, 0.84, 0.62), side: null };

    // --- the receipt
    const Pp = L.paper;
    const tooth = 8, bottom = Pp.y + Pp.h;
    let d = `M${Pp.x},${Pp.y} H${Pp.x + Pp.w} V${bottom - tooth}`;
    for (let x = Pp.x + Pp.w; x > Pp.x; x -= tooth * 2) d += ` L${Math.max(Pp.x, x - tooth)},${bottom} L${Math.max(Pp.x, x - tooth * 2)},${bottom - tooth}`;
    k.path(`${d} Z`, 'rc-paper');
    const inX = Pp.x + 14, inW = Pp.w - 28;
    let y = Pp.y + 26;
    const center = (text, cls) => { k.text(Pp.x + Pp.w / 2, y, text, { cls, anchor: 'middle', max: inW }); };
    center('MyProfiler', 'rc-head'); y += 17;
    center('1 打鍵の明細', 'rc-text'); y += 14;
    center((ins.title || '').replace(/、すべての呼び出し$/, ''), 'rc-dim'); y += 13;
    if (ins.date) { center(ins.date.replace('T', ' ').slice(0, 16), 'rc-dim'); y += 8; }
    k.line(inX, y, inX + inW, y, 'rc-dash'); y += 16;
    const row = (label, num, cls = 'rc-text', ncls = 'rc-num', indent = 0) => {
      const nw = num ? k.textWidth(num, ncls) : 0;
      const lt = k.text(inX + indent, y, label, { cls, max: inW - indent - nw - 14 });
      const lw = lt ? k.textWidth(lt.textContent, cls) : 0;
      if (num) { k.line(inX + indent + lw + 4, y - 3, inX + inW - nw - 4, y - 3, 'rc-dots'); k.text(inX + inW, y, num, { cls: ncls, anchor: 'end' }); }
    };
    // the parts, dearest first, each with its dearest functions
    const parts = ROOT.c.filter((x) => x.v[2]).sort((a2, b2) => b2.v[2] - a2.v[2]);
    const fns = all.filter((n) => n.parent && n.parent.kind === 'file' && n.v[2]);
    const lineH = 14, room = bottom - tooth - 92 - y;
    const perPart = Math.max(0, Math.min(4, Math.floor((room / lineH - parts.length * 1.4) / parts.length)));
    for (const part of parts) {
      row(part.name, fmt.format(part.v[2]), 'rc-sec', 'rc-sec');
      y += lineH;
      const mine = fns.filter((n) => lineage(n)[1] === part).sort((a2, b2) => b2.v[2] - a2.v[2]).slice(0, perPart);
      // a name that comes twice says its file
      const twice = new Set(mine.map((n) => n.name).filter((nm, i, arr) => arr.indexOf(nm) !== i));
      for (const fn2 of mine) { row(twice.has(fn2.name) ? `${fn2.name} · ${fn2.parent.name.replace(/(\.unsafe|\.model)?\.mln$/, '')}` : fn2.name, fmt.format(fn2.v[2]), 'rc-dim', 'rc-num', 12); y += lineH - 1; }
      y += 4;
    }
    const named = parts.reduce((a2, x) => a2 + x.v[2], 0);
    k.line(inX, y - 6, inX + inW, y - 6, 'rc-dash');
    y += 8;
    row('小計（名前の分かる分）', fmt.format(named)); y += lineH;
    row('名前の無い小さな呼び出し', fmt.format(ins.folded || 0)); y += lineH;
    if (ins.lost) { row('数え落とし', fmt.format(ins.lost)); y += lineH; }
    k.line(inX, y - 6, inX + inW, y - 6, 'rc-rule');
    k.line(inX, y - 3, inX + inW, y - 3, 'rc-rule');
    y += 12;
    row('合計（命令）', fmt.format(ins.total), 'rc-total', 'rc-total');
    y += 20;
    center('番地は .map と .lines で名前に', 'rc-dim');
    k.hit(Pp, { at: [p('profile.py'), p('report.py')], title: '明細', sub: '関数・行・費目ごとに数える', key: 'receipt', rx: 4 });

    // --- the register
    const Rg = L.reg;
    const top = { x: Rg.x + Rg.w * 0.08, y: Rg.y, w: Rg.w * 0.84, h: Rg.h * 0.3 };
    k.path(`M${Rg.x},${Rg.y + Rg.h} L${Rg.x + Rg.w * 0.05},${top.y + top.h} H${Rg.x + Rg.w * 0.95} L${Rg.x + Rg.w},${Rg.y + Rg.h} Z`, 'rc-body');
    k.rect(top, 'rc-body2', 8);
    const disp = { x: top.x + 10, y: top.y + 10, w: top.w * 0.62, h: top.h - 20 };
    k.rect(disp, 'rc-display', 4);
    const digits = String(ins.total || 0);
    const dh = Math.min(disp.h - 16, (disp.w - 16) / digits.length / 0.72);
    k.seg7(disp.x + disp.w - 8 - (digits.length * dh * 0.72 - dh * 0.2), disp.y + disp.h - dh - 6, digits, dh);
    k.text(disp.x + 6, disp.y + 11, '合計（命令）', { cls: 'rc-panel' });
    const slot = { x: top.x + top.w * 0.7, y: top.y + top.h * 0.3, w: top.w * 0.26, h: 6 };
    k.rect(slot, 'rc-slot', 2);
    const keys = [
      [[p('images.py'), p('mylinker.py')], '番地を名前に', '.map .lines'], [[p('profile.py'), p('report.py'), p('compare.py'), p('runs.py'), p('session.py')], '数える', 'profile.py'],
      [[p('trace.py')], '1 打鍵を記録', 'trace.py'], [[p('bench.py'), p('uibench.py')], '測る', 'bench.py'],
      [[p('frames.py'), p('pictures.py')], '時間の帯と絵', 'frames.py'], [[p('cli.py'), p('__init__.py'), idOf(P('profiler'), 'myprofiler.py')], '口', `${nf(F('profiler.commands'))} のコマンド`],
    ];
    const pad = { x: Rg.x + Rg.w * 0.1, y: top.y + top.h + 14, w: Rg.w * 0.8, h: Rg.y + Rg.h - top.y - top.h - 24 };
    const kc = 3, kr = 2, kw = pad.w / kc, kh = pad.h / kr;
    keys.forEach(([ids, name, sub], i) => {
      const r = { x: pad.x + (i % kc) * kw + 5, y: pad.y + Math.floor(i / kc) * kh + 4, w: kw - 10, h: kh - 10 };
      k.rect({ x: r.x + 2, y: r.y + 4, w: r.w, h: r.h }, 'rc-keyshadow', 6);
      k.rect(r, 'rc-key', 6);
      k.text(r.x + r.w / 2, r.y + r.h / 2 - (r.h > 34 ? 2 : -4), name, { cls: 'rc-keytext', anchor: 'middle', max: r.w - 8 });
      if (r.h > 34) k.text(r.x + r.w / 2, r.y + r.h / 2 + 12, sub, { cls: 'rc-keysub', anchor: 'middle', max: r.w - 8 });
      k.hit(r, { at: ids, title: name, sub, rx: 6 });
    });

    // --- the key that was recorded, going in
    if (L.key) {
      const Ky = L.key, cs = Math.min(Ky.w, Ky.h) * 0.62, cap = { x: Ky.x + (Ky.w - cs) / 2, y: Ky.y + 10, w: cs, h: cs };
      k.rect({ x: cap.x - 6, y: cap.y + 6, w: cap.w + 12, h: cap.h + 6 }, 'rc-capside', 10);
      k.rect(cap, 'rc-cap', 9);
      k.text(cap.x + cap.w / 2, cap.y + cap.h / 2 + 10, 'x', { cls: 'rc-capletter', anchor: 'middle' });
      k.text(Ky.x + Ky.w / 2, cap.y + cap.h + 30, '記録した 1 打鍵', { cls: 'rc-note', anchor: 'middle' });
      k.path(`M${Ky.x + Ky.w / 2},${cap.y + cap.h + 40} C${Ky.x + Ky.w / 2},${top.y - 20} ${top.x + 40},${top.y - 30} ${top.x + 40},${top.y - 4}`, 'rc-arrow');
      k.path(`M${top.x + 40},${top.y - 2} l-5,-9 l10,0 Z`, 'rc-arrowhead');
      k.hit({ x: Ky.x, y: Ky.y, w: Ky.w, h: cap.h + 40 }, { at: p('trace.py'), title: '1 打鍵を記録する', sub: 'Editor にキーを打たせて', key: 'key', rx: 8 });
    }
    // --- beside it: what a part of the receipt says
    if (L.side) {
      const Sd = L.side;
      k.lines(Sd.x, Sd.y + 14, `いちばん大きいのは ${parts[0] ? parts[0].name : ''}（${parts[0] ? pct(parts[0].v[2], ins.total) : ''}）。名前の無い小さな呼び出しが ${pct(ins.folded || 0, ins.total)} ある。`, Sd.w, { cls: 'rc-note', n: 6, lh: 15 });
    }
  },
});

// The editor's support as a manual switchboard. VS Code is the caller on the line; the board's jacks are the LSP
// methods the language server answers (read from its dispatch); cords from the three that do the work run out to
// the C checker (the compiler's own lexer and MySyntaxEngine's LR(1) table), to mlc --check on save, and to the
// colour card of the token types the server paints with.
SCENE(P('lsp'), {
  lead: `エディタの支えは電話の交換台。VS Code の拡張が Python の言語サーバを起こし、サーバは受けた ${nf((F('lsp.methods') || []).length)} 種類の要求を盤でつなぐ。文字が変わると C の検査道具（コンパイラの字句 + MySyntaxEngine の LR(1) 表）に聞き、返った JSON を ${nf(F('lsp.token_types'))} 種類の色に塗る。保存したときは mlc --check にも聞く。`,
  draw(k) {
    const l = (...x) => idOf(P('lsp'), ...x);
    k.css('lsp', `
      .sw-cab { fill: var(--wood); stroke: var(--wood-2); stroke-width: 1.6; }
      .sw-panel { fill: color-mix(in srgb, var(--chip) 88%, var(--wood)); }
      .sw-jack { fill: var(--chip); stroke: var(--pin); stroke-width: 1.4; }
      .sw-jackon { fill: var(--chip); stroke: var(--lamp); stroke-width: 2; }
      .sw-lamp { fill: var(--lamp-off); } .sw-lampon { fill: var(--lamp); }
      .sw-label { font: 600 9.5px var(--font-mono); fill: var(--chip-ink); }
      .sw-group { font: 700 10px var(--font-sans); fill: var(--silk); letter-spacing: 0.08em; }
      .sw-shelf { fill: var(--wood-2); }
      .sw-plug { fill: var(--pin); stroke: color-mix(in srgb, var(--pin) 55%, black); stroke-width: 0.8; }
      .sw-cord { fill: none; stroke-width: 3; stroke-linecap: round; }
      .sw-cord.c0 { stroke: var(--l-os); } .sw-cord.c1 { stroke: var(--l-kernel); } .sw-cord.c2 { stroke: var(--l-lib); }
      .sw-trunk { fill: none; stroke: var(--text-2); stroke-width: 3; stroke-linecap: round; }
      .sw-box { fill: var(--surface); stroke: var(--text-2); stroke-width: 1.3; }
      .sw-title { font: 650 12.5px var(--font-sans); fill: var(--text); }
      .sw-note { font: 400 10px var(--font-sans); fill: var(--text-2); }
      .sw-mono { font: 600 10px var(--font-mono); fill: var(--text); }
      .sw-swatch { fill: color-mix(in srgb, var(--text-3) 20%, var(--surface)); stroke: var(--border-strong); }
      .sw-win { fill: var(--term); }
      .sw-winbar { fill: color-mix(in srgb, var(--term) 70%, var(--text-3)); }
      .sw-codeline { fill: none; stroke: var(--k, var(--term-ink)); stroke-width: 3; stroke-linecap: round; opacity: 0.85; }
      .sw-outlet { fill: var(--chip); stroke: var(--pin); stroke-width: 1.2; }
      .sw-grid { fill: none; stroke: var(--border-strong); stroke-width: 0.8; }
      .sw-cell { font: 500 8.5px var(--font-mono); fill: var(--text-2); }
    `);
    Object.assign(FONTS, { 'sw-label': `600 9.5px ${FONT_MONO}`, 'sw-group': `700 10px ${FONT_SANS}`, 'sw-title': `650 12.5px ${FONT_SANS}`, 'sw-note': `400 10px ${FONT_SANS}`, 'sw-mono': `600 10px ${FONT_MONO}` });
    k.caption('交換台：VS Code の要求を、盤でつなぐ。文字は C の検査道具へ、保存は mlc へ');
    const s = k.wide;
    const L = s
      ? { code: k.at(0.015, 0.1, 0.18, 0.3), card: k.at(0.015, 0.44, 0.18, 0.53), board: k.at(0.215, 0.09, 0.46, 0.88), check: k.at(0.7, 0.1, 0.285, 0.25), engine: k.at(0.7, 0.4, 0.285, 0.3), mlc: k.at(0.7, 0.75, 0.285, 0.2) }
      : { code: k.at(0.03, 0.09, 0.44, 0.13), card: k.at(0.5, 0.09, 0.47, 0.13), board: k.at(0.03, 0.235, 0.94, 0.515), check: k.at(0.03, 0.77, 0.46, 0.1), engine: k.at(0.51, 0.77, 0.46, 0.1), mlc: k.at(0.03, 0.885, 0.94, 0.1) };

    // --- VS Code, the caller
    const Cd = L.code;
    k.rect(Cd, 'sw-win', 6);
    k.rect({ x: Cd.x, y: Cd.y, w: Cd.w, h: 16 }, 'sw-winbar', 6);
    k.text(Cd.x + 8, Cd.y + 12, 'VS Code', { cls: 'sw-label' });
    const cls = ['l-os', 'l-kernel', 'l-lib', 'l-app', 'g-see'];
    for (let i = 0; i < Math.floor((Cd.h - 26) / 11); i++) {
      let x = Cd.x + 10 + (i % 3) * 10;
      for (let j = 0; j < 3 && x < Cd.x + Cd.w - 20; j++) { const w = 12 + ((i * 7 + j * 13) % 30); k.line(x, Cd.y + 26 + i * 11, Math.min(x + w, Cd.x + Cd.w - 10), Cd.y + 26 + i * 11, `sw-codeline ${cls[(i + j * 2) % cls.length]}`); x += w + 6; }
    }
    k.hit(Cd, { at: l('VS Code 拡張'), title: 'VS Code', sub: '言語サーバを起こし、色で塗る', rx: 6 });
    void cls;

    // --- the board: a jack for every method the server answers
    const Bd = L.board;
    k.rect(Bd, 'sw-cab', 8);
    const panel = { x: Bd.x + 12, y: Bd.y + 12, w: Bd.w - 24, h: Bd.h * (s ? 0.7 : 0.74) };
    k.rect(panel, 'sw-panel', 4);
    const methods = F('lsp.methods') || [];
    const groupOf = (m) => (/^textDocument\/did|^workspace\//.test(m) ? '文書が変わった' : /^textDocument\//.test(m) ? '聞かれたことに答える' : '始めと終わり');
    const groups = ['文書が変わった', '聞かれたことに答える', '始めと終わり'];
    const live = new Map([['textDocument/didChange', 0], ['textDocument/didSave', 1], ['textDocument/semanticTokens/full', 2]]);
    const jackAt = new Map();
    const perOf = (n) => (s ? Math.max(4, n) : 2);
    const rowsOf = groups.map((g) => Math.ceil(methods.filter((m) => groupOf(m) === g).length / perOf(methods.filter((m) => groupOf(m) === g).length)) || 1);
    const unit = (panel.h - 10 - groups.length * 22) / rowsOf.reduce((x, y) => x + y, 0);
    let gyAt = panel.y + 6;
    groups.forEach((g, gi) => {
      const ms = methods.filter((m) => groupOf(m) === g);
      const gh = 22 + rowsOf[gi] * unit, gy = gyAt;
      gyAt += gh;
      k.text(panel.x + 10, gy + 13, g, { cls: 'sw-group' });
      const per = perOf(ms.length), rows = rowsOf[gi];
      if (!s) {
        // tall: two columns of jacks, each named on its right
        const cw2 = (panel.w - 20) / 2, rh2 = Math.min(20, (gh - 22) / Math.ceil(ms.length / 2));
        ms.forEach((m, i) => {
          const x = panel.x + 10 + (i % 2) * cw2, cy = gy + 24 + Math.floor(i / 2) * rh2 + rh2 / 2, on = live.has(m);
          k.circle(x + 4, cy, 2.2, on ? 'sw-lampon' : 'sw-lamp');
          k.circle(x + 16, cy, 5.5, on ? 'sw-jackon' : 'sw-jack');
          k.circle(x + 16, cy, 2.2, 'sw-panel');
          k.text(x + 27, cy + 3.5, m.replace(/^textDocument\//, '').replace(/^workspace\//, 'ws/'), { cls: 'sw-label', max: cw2 - 30 });
          jackAt.set(m, [x + 16, cy]);
        });
        return;
      }
      const cw = (panel.w - 20) / Math.min(per, Math.max(1, ms.length)), rh = (gh - 22) / Math.max(1, rows);
      ms.forEach((m, i) => {
        const cx = panel.x + 10 + (i % per) * cw + cw / 2, cy = gy + 22 + Math.floor(i / per) * rh + rh * 0.55;
        const on = live.has(m);
        const jr = Math.min(8, rh * 0.17, cw * 0.18);
        k.circle(cx, cy - jr - 4, Math.max(2, jr * 0.4), on ? 'sw-lampon' : 'sw-lamp');
        k.circle(cx, cy + 2, jr, on ? 'sw-jackon' : 'sw-jack');
        k.circle(cx, cy + 2, jr * 0.4, 'sw-panel');
        k.text(cx, cy + jr + 13, m.replace(/^textDocument\//, '').replace(/^workspace\//, 'ws/'), { cls: 'sw-label', anchor: 'middle', max: cw - 4 });
        jackAt.set(m, [cx, cy + 2]);
      });
    });
    k.hit(panel, { at: l('言語サーバ'), title: '言語サーバ（Python）', sub: `${methods.length} 種類の要求を受ける`, key: 'board', rx: 4 });
    // the shelf with the plugs, and the cords that are in
    const shelf = { x: Bd.x + 12, y: panel.y + panel.h + 10, w: Bd.w - 24, h: Bd.y + Bd.h - panel.y - panel.h - 22 };
    k.rect(shelf, 'sw-shelf', 4);
    for (let i = 0; i < 9; i++) { const px = shelf.x + 20 + i * ((shelf.w - 40) / 8); k.rect({ x: px - 4, y: shelf.y + 8, w: 8, h: 14 }, 'sw-plug', 2); }
    k.text(shelf.x + 10, shelf.y + shelf.h - 8, s ? 'つながっている線：文字が変わった・保存した・色を塗る' : '', { cls: 'sw-group', max: shelf.w - 20 });
    // where the cords go out of the board
    const outs = [L.check, L.mlc, L.card];
    [...live.entries()].forEach(([m, ci]) => {
      const j = jackAt.get(m);
      if (!j) return;
      const plugX = j[0], plugY = shelf.y + 8;
      k.path(`M${j[0]},${j[1]} C${j[0] - 18},${(j[1] + plugY) / 2 + 30} ${plugX + 18},${plugY - 30} ${plugX},${plugY}`, `sw-cord c${ci}`);
      // the cable leaves by an outlet in the cabinet's side to what it reaches
      const to = outs[ci];
      const exit = s ? (ci === 2 ? [Bd.x, shelf.y + shelf.h * 0.5] : [Bd.x + Bd.w, shelf.y + shelf.h * (ci === 0 ? 0.3 : 0.7)]) : (ci === 2 ? [Bd.x + Bd.w * 0.8, Bd.y] : [Bd.x + Bd.w * (ci === 0 ? 0.25 : 0.55), Bd.y + Bd.h]);
      const tgt = s ? (ci === 2 ? [to.x + to.w, to.y + to.h * 0.5] : [to.x, to.y + to.h * 0.5]) : (ci === 2 ? [Math.min(to.x + to.w - 10, exit[0]), to.y + to.h] : [Math.max(to.x + 10, Math.min(to.x + to.w - 10, exit[0])), to.y]);
      if (!s && ci === 1) {
        // tall: the save line goes round the right margin into mlc --check's side
        const ex = [Bd.x + Bd.w, shelf.y + shelf.h * 0.5], ty = to.y + to.h * 0.5, mx = W - 5;
        k.circle(ex[0], ex[1], 5, 'sw-outlet');
        k.path(`M${ex[0]},${ex[1]} H${mx - 6} Q${mx},${ex[1]} ${mx},${ex[1] + 6} V${ty - 6} Q${mx},${ty} ${mx - 6},${ty} H${to.x + to.w}`, `sw-cord c${ci}`);
        return;
      }
      k.circle(exit[0], exit[1], 5, 'sw-outlet');
      k.path(`M${exit[0]},${exit[1]} C${s ? (exit[0] + tgt[0]) / 2 : exit[0]},${s ? exit[1] : (exit[1] + tgt[1]) / 2} ${s ? (exit[0] + tgt[0]) / 2 : tgt[0]},${s ? tgt[1] : (exit[1] + tgt[1]) / 2} ${tgt[0]},${tgt[1]}`, `sw-cord c${ci}`);
    });
    k.path(`M${Cd.x + Cd.w},${Cd.y + Cd.h * 0.5} C${Bd.x - 10},${Cd.y + Cd.h * 0.5} ${Bd.x - 20},${panel.y + 30} ${Bd.x},${panel.y + 30}`, 'sw-trunk');
    if (s) k.text(Cd.x + Cd.w + 4, Cd.y + Cd.h * 0.5 - 8, 'LSP', { cls: 'sw-note' });

    // --- the colour card: the token types (the theme decides the colours)
    const Cc = L.card, names = F('lsp.token_names') || [];
    k.rect(Cc, 'sw-box', 6);
    k.text(Cc.x + 10, Cc.y + 18, `色見本 ${names.length} 種類`, { cls: 'sw-title', max: Cc.w - 14 });
    const ccols = s ? 1 : 3, crows = Math.ceil(names.length / ccols), ca = { x: Cc.x + 10, y: Cc.y + 26, w: Cc.w - 20, h: Cc.h - 46 }, crh = Math.min(19, ca.h / crows);
    names.forEach((nm, i) => {
      const x = ca.x + Math.floor(i / crows) * (ca.w / ccols), y = ca.y + (i % crows) * crh;
      k.rect({ x, y: y + 3, w: 11, h: crh - 6 }, 'sw-swatch', 2);
      k.text(x + 16, y + crh - 6, nm, { cls: 'sw-mono', max: ca.w / ccols - 18 });
    });
    if (s) k.text(Cc.x + 10, Cc.y + Cc.h - 8, '色そのものはエディタのテーマが決める', { cls: 'sw-note', max: Cc.w - 16 });
    k.hit(Cc, { at: l('言語サーバ'), title: '意味の色', sub: `${nf(F('lsp.token_types'))} 種類のトークン`, key: 'colors', rx: 6 });

    // --- the C checker, the syntax engine, mlc --check
    const box = (r, title, sub, at, key) => {
      k.rect(r, 'sw-box', 6);
      k.text(r.x + 10, r.y + 18, title, { cls: 'sw-title', max: r.w - 14 });
      if (r.h > 40) k.lines(r.x + 10, r.y + 34, sub, r.w - 18, { cls: 'sw-note', n: 2, lh: 13 });
      k.hit(r, { at, title, sub, key, rx: 6 });
    };
    box(L.check, '検査道具（C）', 'コンパイラの字句で読み、文法の表で確かめ、JSON 1 行で返す', idOf(P('mlc'), 'tools'), 'check');
    box(L.engine, 'MySyntaxEngine', '文法から LR(1) の表を作って読む', l('MySyntaxEngine'), 'engine');
    const Eg = L.engine;
    if (Eg.h > 90) {
      const g = { x: Eg.x + 10, y: Eg.y + 60, w: Eg.w - 20, h: Eg.h - 70 }, cols2 = 6, rows2 = 4;
      for (let i = 0; i <= cols2; i++) k.line(g.x + (i * g.w) / cols2, g.y, g.x + (i * g.w) / cols2, g.y + g.h, 'sw-grid');
      for (let j = 0; j <= rows2; j++) k.line(g.x, g.y + (j * g.h) / rows2, g.x + g.w, g.y + (j * g.h) / rows2, 'sw-grid');
      k.text(g.x + 4, g.y + g.h / rows2 - 4, '状態 × 記号', { cls: 'sw-cell' });
    }
    if (s) k.path(`M${L.check.x + L.check.w * 0.5},${L.check.y + L.check.h} V${Eg.y}`, 'sw-trunk');
    box(L.mlc, 'mlc --check', '保存したとき、本物のコンパイラの誤りを聞く', idOf(P('mlc'), 'driver'), 'mlc');
  },
});

// ---- start ----
function start() {
  measureStage();
  const [at, pick, fm] = readHash();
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
  if (sel) drawer(true);
  if (fm != null && SCENES.get(focus).film) enterFilm(focus, fm, { noHash: true });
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
  const [, , fm] = readHash();
  if (at !== focus || JSON.stringify(pick) !== JSON.stringify(sel)) go(at, pick, { noHash: true, film: fm });
  else if (fm != null && (filmOn !== focus || fm !== filmMark())) enterFilm(focus, fm, { noHash: true });
  else if (fm == null && filmOn != null) exitFilm({ noHash: true });
});
// ======== films: a place's mechanism, followed through one real event and played ========
// Each film is drawn for its place, from the run recorded in data/films.json (record_films.py): x typed into the
// Editor, every call, interrupt and switch logged, instructions counted from the key.
const FR = D.data['films.json'] || null;
const SEAT_NAME = { 'kernel: compositor.run': 'コンポジタ', 'kernel: shell.run': 'カーネルの shell', 'kernel: automation_ui.run': '自動操作の受け口', editor: 'Editor', terminal: 'Terminal', sh: 'sh' };
const seatOf = (t) => (FR && FR.seats && FR.seats[String(t)]) || null;
const seatName = (t) => (t === -1 ? 'idle' : seatOf(t) ? SEAT_NAME[seatOf(t).program] || seatOf(t).program : `席 ${t}`);
const sn = (t) => { const n = seatName(t); return /[A-Za-z0-9]$/.test(n) ? `${n} ` : n; };
// what a seat waits for, read from the function it waits in
const WAITS = [['app_transport.request', '要求の返事を待つ'], ['app_transport.idle', '次のイベントを待つ'], ['ulib.read_line', '1 行の入力を待つ'], ['shell.read_char', 'シリアルの 1 文字を待つ'],
  ['automation_ui.run', '自動操作の依頼を待つ'], ['compositor.run', '仕事の知らせを待つ']];
const waitsFor = (stack) => { for (const [fn, say] of WAITS) if ((stack || []).includes(fn)) return say; return '知らせを待つ'; };
const nfI = (x) => fmt.format(Math.round(x));

// ---- MyKernel: one timer interrupt, the one that gave the CPU back to the Editor while it waited for its reply.
// The bench the kernel's place is drawn as, opened: the run as a strip, the interrupt's instructions as the trace of
// the calls the kernel made (the emulator's log), and under them, step by step, the instrument the step works on.
(() => {
  const T = FR && FR.tick, def = SCENES.get(P('kernel'));
  if (!T || !def) return;
  const calls = T.calls.map(([fn, d, a, b]) => ({ fn, d, a, b }));
  const one = (fn, k = 0) => calls.filter((c) => c.fn === fn)[k];
  const need = ['irq_trampoline', 'irq_frame.complete', 'irq_dispatch.dispatch', 'scheduler.tick', 'scheduler.charge_elapsed', 'thread.current_slot', 'thread.switch_out',
    'thread.wake_due', 'thread.exiting', 'scheduler.find_next_runnable', 'thread.set_current_slot', 'process.get_pdbr', 'thread.saved_user_sp', 'thread.saved_kernel_sp', 'irq.leave_handler', 'irq_resume'];
  if (need.some((fn) => !one(fn))) { console.warn('全体の地図: タイマーの記録に足りない呼び出しがある'); return; }
  const LEN = T.iret + 13;   // irq_resume is 13 instructions: mov sp, 8 pops, bp, lr, addis sp, iret
  const B = {
    frame: [one('irq_trampoline').a, one('irq_frame.complete').b],
    cause: [one('irq_dispatch.dispatch').a, one('scheduler.tick').a],
    time: [one('scheduler.tick').a, one('scheduler.charge_elapsed').b],
    seat: [one('thread.current_slot').a, one('thread.exiting').b],
    find: [one('scheduler.find_next_runnable').a, one('scheduler.find_next_runnable').b],
    sw: [one('thread.set_current_slot').a, one('thread.saved_kernel_sp').b],
    out: [one('irq.leave_handler').a, LEN],
  };
  const PH = [['frame', '枠'], ['cause', '理由'], ['time', '記帳'], ['seat', '片付け'], ['find', '探す'], ['sw', '切替'], ['out', '戻る']];
  const phaseOf = (i) => { for (const [k] of PH) if (i >= B[k][0] && i < B[k][1]) return k; return null; };
  const checks = calls.filter((c) => c.fn === 'thread.runnable');
  const pdbrW = calls.find((c) => c.fn === 'mem.write_word' && c.a > one('process.get_pdbr').b);
  const kspW = calls.find((c) => c.fn === 'mem.write_word' && c.a > one('thread.saved_user_sp').b);
  const timers = FR.irqs.filter((x) => x.cause.includes('timer'));
  const ticksAll = timers.length, switched = timers.filter((x) => x.switch).length;
  const handlersSum = FR.irqs.reduce((a, x) => a + (x.end ? x.end - x.at + 13 : 0), 0);
  const from = T.from, to = T.to;
  const notified = (() => { const r = FR.request; const c = r && r.served.find((x) => x[0] === 'scheduler.notify_pid'); return c ? r.at + c[3] : null; })();
  const reply = FR.irqs.find((x) => x.at > T.at && x.thread === to && x.service === 'REPLY');
  const vec = DATA.kernel_symbols && DATA.kernel_symbols.irq_dispatch_entry;
  const frameRows = F('kernel.frame') || [];
  const clockNow = T.charge.now, clockLast = T.charge.last, units = clockNow - clockLast;
  const K = (...x) => KF(...x);
  const fnId = {
    entry: idOf(P('kernel'), 'kernel', 'irq_dispatch.unsafe.mln', 'entry'), dispatch: idOf(P('kernel'), 'kernel', 'irq_dispatch.unsafe.mln', 'dispatch'),
    tramp: idOf(P('kernel'), 'arch', 'irq_trampoline.masm', 'irq_trampoline'), complete: idOf(P('kernel'), 'arch', 'irq_frame.unsafe.mln', 'complete'),
    resume: idOf(P('kernel'), 'arch', 'irq_trampoline.masm', 'irq_resume'), tick: idOf(P('kernel'), 'kernel', 'scheduler.unsafe.mln', 'tick'),
    resched: idOf(P('kernel'), 'kernel', 'scheduler.unsafe.mln', 'reschedule'), charge: idOf(P('kernel'), 'kernel', 'scheduler.unsafe.mln', 'charge_elapsed'),
    find: idOf(P('kernel'), 'kernel', 'scheduler.unsafe.mln', 'find_next_runnable'), out: idOf(P('kernel'), 'kernel', 'thread.unsafe.mln', 'switch_out'),
    wake: idOf(P('kernel'), 'kernel', 'thread.unsafe.mln', 'wake_due'), wait: idOf(P('kernel'), 'kernel', 'scheduler.unsafe.mln', 'wait_in_wfi'),
  };
  const ids = (...k) => k.map((x) => fnId[x]).filter((x) => byId.has(x));

  const marks = [
    { title: 'x を打った 1 回の中で', short: '全体', dur: 10,
      text: () => [`Editor に x を打ってから画面に出るまでに、CPU は ${nfI(FR.end)} 命令を実行した。帯の色は、そのとき CPU を持っていたスレッド。`,
        `その間に割り込みの入口を通ったのは ${FR.irqs.length} 回（SYSCALL も同じ入口を通る）。そのうちタイマーが ${ticksAll} 回。${nfI(T.at)} 命令目のタイマーを開く。コンポジタから Editor へ CPU を渡した 1 回。`] },
    { title: '鳴る前：6 つの席', short: '席', dur: 11, span: [0, 0],
      text: () => [`スレッドは席に座っている。CPU を持っているのは席 ${from} の${seatName(from)}。題の要求に返事を送ったあと、${nfI(T.charge.last_at)} 命令目に、CPU を持ったまま WFI で眠った。`,
        `席 ${to} の ${seatName(to)} は返事を待っていた。${notified ? `${nfI(notified)} 命令目に返事の知らせが届き、` : ''}もう動ける。ただ、CPU を渡すのはスケジューラで、それが走るのは次の割り込みのときだけ。`],
      fns: () => ids('wait') },
    { title: '時計が鳴る', short: '鳴る', dur: 10, span: [0, B.frame[0]],
      text: () => [`タイマーは ${nf(F('emu.timer_period_us'))} µs ごとに鳴る（命令を実行している間は 20 万命令より短い間隔では鳴らない）。CPU は今の命令を終えると、PC と SR をスタックに積み、SR の IE を 0 にして割り込みを止める。`,
        `そして ${vec ? hex8(vec) + ' の ' : ''}irq_dispatch.entry へ飛ぶ。${sn(from)}はカーネルのスレッドなので、スタックはそのまま。ユーザーのスレッドなら、ここでカーネル用のスタックに替わる。`],
      fns: () => ids('entry') },
    { title: 'レジスタを 16 語の枠に積む', short: '枠', dur: 12, span: B.frame,
      text: () => ['entry は戻り先 lr と bp を積み、irq_trampoline を呼ぶ。trampoline は 4 語をあけてから r0〜r7 を積む。',
        `irq_frame.complete が、あけた 4 語に bp・lr と、CPU が積んだ SR・PC の写しを入れる（読み書き 4 組、命令 ${B.frame[0]}〜${B.frame[1]}）。どのスレッドの枠も、この同じ 16 語の形になる。`],
      fns: () => ids('entry', 'tramp', 'complete') },
    { title: '理由を読み、受け取ったと返す', short: '理由', dur: 10, span: B.cause,
      text: () => [`irq_dispatch.dispatch は ${hex8(F('kernel.irq_cause'))} から理由の語を読む。値は 1、タイマーの印だけ。同じ値を書き戻すと、その印が消える。これが「受け取った」の合図。`,
        'キーや SYSCALL の印なら、ここで先にその仕事をする。タイマーの印があるので、scheduler.tick へ進む。'],
      fns: () => ids('dispatch') },
    { title: '時計を読んで記帳する', short: '記帳', dur: 12, span: B.time,
      text: () => [`tick は時計（${hex8(F('kernel.timer_addr'))}）を読み、鳴った回数を数え直す。reschedule の最初の仕事は記帳で、前の記帳からの時間を、その間 CPU を使っていたものにつける。`,
        `${sn(from)}は眠る前（${nfI(T.charge.last_at)} 命令目）に自分の分をつけ、そこから先を idle につける印にしていた。だから今回の ${units} 目盛り（1 目盛りは 1/256 ms）は idle の分になる。`],
      vals: () => [['前の記帳', `時計 ${nfI(clockLast)}`], ['いま', `時計 ${nfI(clockNow)}`], ['つける', `${units} 目盛り → idle`]],
      fns: () => ids('tick', 'charge') },
    { title: `${sn(from)}の席を片付ける`, short: '片付け', dur: 11, span: B.seat,
      text: () => [`thread.switch_out は、${sn(from)}の枠の場所（sp）を席 ${from} に書き留める。枠はそのままスタックに残り、次に${sn(from)}へ戻るときは、そこから戻る。`,
        `thread.wake_due は、眠りの期限が来た席を起こす（${nfI(one('thread.wake_due').b - one('thread.wake_due').a)} 命令）。`],
      fns: () => ids('resched', 'out', 'wake') },
    { title: '次に動ける席を探す', short: '探す', dur: 11, span: B.find,
      text: () => [`find_next_runnable は、今の席の次（席 ${from + 1}）から順に、動ける席を探す。今回は ${checks.length} 席を見た。`,
        `席 ${checks.length > 2 ? `${from + 1} と ${from + 2}` : from + 1} は通知待ちなので飛ばし、席 ${to} の ${seatName(to)} で止まる。1 席を見るのに ${checks.length ? checks[0].b - checks[0].a : '?'} 命令かかる。`],
      fns: () => ids('find') },
    { title: `${sn(to)}の世界に切り替える`, short: '切替', dur: 12, span: B.sw,
      text: () => [`席 ${to} を今の席にし、${sn(to)}のプロセスのページ表の場所を PDBR（${hex8(F('kernel.pdbr_addr'))}）に書く。ここから先、番地は ${sn(to)}の表で引かれる。`,
        `${hex8(F('kernel.ksp_addr'))} には ${sn(to)}のユーザースタックの場所を置く。iret がユーザーモードへ戻るとき、SP とこの値を入れ替える。記帳先を席 ${to} にして、${sn(to)}が止まったときの枠の場所を返す。`],
      fns: () => ids('resched') },
    { title: `${sn(to)}の枠から戻る`, short: '戻る', dur: 12, span: B.out,
      text: () => [`irq_resume は SP を ${sn(to)}の枠に移し、r7〜r0・bp・lr を戻し、写しの 4 語を飛ばして iret する。iret は SR と PC を戻す。SR にユーザーの印があるので、SP は ${sn(to)}のユーザースタックに入れ替わる。`,
        `${sn(to)}は、眠っていた sys_wait_notification の続きから動き出し、返事を取りに行く${reply ? `（${nfI(reply.at)} 命令目の OS_CALL REPLY）` : ''}。`],
      fns: () => ids('resume') },
    { title: `1 回 ${nfI(LEN)} 命令`, short: 'まとめ', dur: 12, span: [0, LEN],
      link: { href: 'learn-interrupts.html', label: '第 4・5 章「割り込みとスレッド」' },
      text: () => [`この割り込みは iret まで ${nfI(LEN)} 命令。${sn(from)}が CPU を持っていた ${nfI(T.ran)} 命令にくらべれば小さい。`,
        `x の 1 回の間にタイマーは ${ticksAll} 回鳴り、CPU の持ち主を替えたのは ${switched} 回。入口を通った ${FR.irqs.length} 回の処理（iret まで）を足すと ${nfI(handlersSum)} 命令、全体の ${pct(handlersSum, FR.end)}。`] },
  ];

  // ---- the parts of the bench ----
  Object.assign(FONTS, {
    'kf-band': `650 12px ${FONT_SANS}`, 'kf-cname': `600 11px ${FONT_MONO}`, 'kf-seat-name': `700 18px ${FONT_SANS}`, 'kf-seat-fn': `500 12px ${FONT_MONO}`,
    'kf-state-t': `650 12px ${FONT_SANS}`, 'kf-dev-n': `400 12px ${FONT_SANS}`, 'kf-reg-l': `600 12px ${FONT_SANS}`, 'kf-reg-v': `650 15px ${FONT_MONO}`,
    'kf-wnote': `400 13px ${FONT_SANS}`, 'kf-step': `500 15px ${FONT_SANS}`, 'kf-bit-l': `600 13px ${FONT_SANS}`, 'kf-acct-l': `600 14px ${FONT_SANS}`,
    'kf-chain': `500 13px ${FONT_MONO}`, 'kf-small': `500 13px ${FONT_SANS}`, 'kf-mult-v': `700 14px ${FONT_SANS}`, 'kf-mult-s': `500 13px ${FONT_SANS}`,
    'kf-leg': `500 12.5px ${FONT_SANS}`, 'kf-wait': `600 13px ${FONT_SANS}`, 'kf-callout': `700 15px ${FONT_SANS}`, 'kf-if': `500 13px ${FONT_MONO}`, 'kf-note': `400 12.5px ${FONT_SANS}`,
  });
  const thCls = (t) => (t === -1 ? 'kf-th-idle' : t === to ? 'kf-th-app' : t === from ? 'kf-th-os' : 'kf-th-other');
  function strip(fk, g, A, lo, hi, opts = {}) {
    const X = (i) => A.x + ((i - lo) / (hi - lo)) * A.w;
    fk.rect(A.x, A.y, A.w, A.h, 'kf-strip-bg', 3, g);
    for (const [a, b, t] of FR.bands) {
      const x0 = Math.max(A.x, X(a)), x1 = Math.min(A.x + A.w, X(b));
      if (x1 - x0 > 0.3) fk.rect(x0, A.y, x1 - x0, A.h, thCls(t), 0, g);
      if (opts.labels && x1 - x0 > 70 && A.h >= 16) fk.text(x0 + 6, A.y + A.h / 2 + 4, seatName(t), 'kf-band', { parent: g, max: x1 - x0 - 10 });
    }
    for (const x of FR.irqs) {
      if (x.at < lo || x.at > hi) continue;
      const tm = x.cause.includes('timer'), key = x.cause.includes('keyboard');
      const xx = X(x.at), top = A.y - (tm || key ? Math.max(8, A.h * 0.35) : 5);
      fk.line(xx, top, xx, A.y + A.h, tm ? 'kf-irq-t' : key ? 'kf-irq-k' : 'kf-irq-s', g);
    }
    for (const [i] of FR.swaps) if (i >= lo && i <= hi) fk.rect(X(i) - 4, A.y + A.h + 3, 8, 6, 'kf-swap', 1, g);
    return X;
  }
  // the interrupt's calls as the log has them: one row a depth, the playhead at instruction `ins`
  function flame(fk, g, A, ins, opts = {}) {
    const X = (i) => A.x + (i / LEN) * A.w;
    const rows = Math.round(A.h / A.rowH);
    fk.rect(A.x, A.y, A.w, A.h, 'kf-flame-bg', 3, g);
    for (const c0 of calls) {
      const c = c0.fn === 'irq_resume' ? { ...c0, b: LEN } : c0;
      const row = Math.min(c.d, rows - 1), x0 = X(c.a), x1 = Math.max(x0 + 1.2, X(c.b)), y = A.y + row * A.rowH;
      const box = ['irq_dispatch.dispatch', 'scheduler.tick', 'scheduler.reschedule'].includes(c.fn);
      const ph = box ? 'box' : phaseOf(c.a) || 'box';
      const state = c.a > ins ? ' fut' : c.b <= ins ? '' : ' now';
      fk.rect(x0, y + 1, x1 - x0, A.rowH - 2, `kf-c kf-ph-${ph}${state}`, 2, g);
      if (x1 - x0 > 46 && A.rowH >= 13) fk.text(x0 + 4, y + A.rowH / 2 + 4, c.fn.replace(/^(scheduler|thread|irq_dispatch|irq_frame|irq|process|mem)\./, ''), `kf-cname${state}`, { parent: g, max: x1 - x0 - 7 });
    }
    if (opts.axis !== false) for (let i = 0; i <= LEN; i += 1000) { fk.line(X(i), A.y + A.h, X(i), A.y + A.h + 4, 'kf-axis', g); fk.text(X(i), A.y + A.h + 15, i ? nfI(i) : '0', 'kf-axis-t', { parent: g, anchor: 'middle' }); }
    if (opts.head !== false) {
      const px = X(ins);
      fk.line(px, A.y - 8, px, A.y + A.h + 2, 'kf-head', g);
      fk.text(clamp(px, A.x + 50, A.x + A.w - 50), A.y - 12, `命令 ${nfI(ins)} / ${nfI(LEN)}`, 'kf-head-t', { parent: g, anchor: 'middle' });
    }
    return X;
  }
  // a seat's state at instruction ins, as the TCB has it
  const stateAt = (t, ins) => {
    if (t === to) return ins >= one('thread.make_running').a ? ['Running', '実行中', 'cpu'] : ['Runnable', '動ける', 'ok'];
    if (t === from) return ins < T.switch ? ['Blocked', 'WFI で CPU の上', 'cpu'] : ['Blocked', '待ち・枠をしまった', 'wait'];
    return ['Blocked', '通知を待つ', 'wait'];
  };
  // the six seats, as the scheduler sees them at instruction ins
  function seats(fk, g, A, ins, opts = {}) {
    const list = Object.keys(FR.seats).map(Number).sort((a, b) => a - b);
    const n = list.length, cols = A.w / n >= 150 ? n : Math.ceil(n / 2), rowsN = Math.ceil(n / cols);
    const gap = 12, cw = (A.w - gap * (cols - 1)) / cols, ch = Math.min(opts.maxH || 300, (A.h - gap * (rowsN - 1)) / rowsN);
    const z = clamp(Math.min(ch / 190, cw / 175), 0.78, 1.2);
    const cur = ins >= T.switch ? to : from;
    const out = {};
    list.forEach((t, j) => {
      const x = A.x + (j % cols) * (cw + gap), y = A.y + Math.floor(j / cols) * (ch + gap);
      const k = checks.findIndex((c, q) => from + 1 + q === t);
      const looked = k >= 0 && ins >= checks[k].a, scanning = k >= 0 && ins >= checks[k].a && ins < checks[k].b;
      out[t] = { x, y, w: cw, h: ch };
      fk.rect(x, y, cw, ch, `kf-seat${t === cur ? ' cpu' : ''}${scanning ? ' scan' : ''}`, 8, g);
      fk.text(x + 12, y + 22 * z, `席 ${t}`, 'kf-seat-n', { parent: g, size: 13 * z });
      fk.text(x + 12, y + 46 * z, seatName(t), 'kf-seat-name', { parent: g, max: cw - 24, size: 18 * z });
      const st = t === to ? (T.resumes || []) : t === from ? ['compositor.run', ...(T.running || [])] : (FR.seats[String(t)].stack || []);
      const tail = st.filter((x2) => !/^(irq_|__START__|kernel_init|irq_dispatch)/.test(x2)).slice(-(ch > 200 ? 4 : 2));
      tail.forEach((fn, q) => fk.text(x + 12 + q * 6, y + (66 + q * 17) * z, `${q ? '└ ' : ''}${fn.replace(/^__mlg_f_\d+_run_.*_(\w+)$/, '$1.run')}`, 'kf-seat-fn', { parent: g, max: cw - 24 - q * 6, size: 12 * z }));
      const [code, say, cls] = stateAt(t, ins);
      const by = y + ch - 34 * z;
      if (ch > 170) fk.text(x + 12, by - (opts.notes && opts.notes[t] ? 30 : 12) * z, t === to ? (ins >= T.switch ? 'CPU を受け取った' : '返事が来て、動ける') : waitsFor(st), 'kf-wait', { parent: g, max: cw - 24, size: 13 * z });
      fk.rect(x + 10, by, cw - 20, 24 * z, `kf-state ${cls}`, 12 * z, g);
      fk.text(x + cw / 2, by + 16 * z, cw > 200 ? `${code}・${say}` : code, 'kf-state-t', { parent: g, anchor: 'middle', max: cw - 28, size: 12.5 * z });
      if (opts.scan && looked) fk.text(x + cw - 14, y + 30 * z, t === to ? '○' : '×', `kf-mark ${t === to ? 'ok' : 'no'}`, { parent: g, anchor: 'end', size: 26 * z });
      if (opts.notes && opts.notes[t]) fk.text(x + 12, by - 10 * z, opts.notes[t], 'kf-note', { parent: g, max: cw - 24, size: 12.5 * z });
    });
    return out;
  }
  // the stack with the frame: the 16 words by offset, each written when its instruction has run
  const FRAME_AT = (() => {
    // the CPU pushes PC then SR at the ring; entry pushes lr, bp; the trampoline leaves 4 words and pushes r0..r7;
    // complete fills the 4: bp, lr, SR, PC (one read and one write each, in that order)
    const t0 = B.frame[0], wr = calls.filter((c) => c.fn === 'mem.write_word' && c.a < B.frame[1]);
    const at = { 60: 0, 56: 0, 52: 1, 48: 2 };
    for (let k = 0; k < 8; k++) at[28 - 4 * k] = t0 + 1 + k;
    [32, 36, 40, 44].forEach((off, k) => { at[off] = wr[k] ? wr[k].b : B.frame[1]; });
    return at;
  })();
  const NOTE = { 60: 'CPU が積んだ PC', 56: 'CPU が積んだ SR', 52: 'entry が積んだ lr', 48: 'entry が積んだ bp', 44: '+60 の写し', 40: '+56 の写し', 36: '+52 の写し', 32: '+48 の写し' };
  function frameCol(fk, g, A, ins, opts = {}) {
    const rh = Math.min(34, A.h / 16.4), w = A.w, z = clamp(rh / 28, 0.8, 1.2), ys = {};
    frameRows.slice().reverse().forEach(([off, name], j) => {
      const y = A.y + j * rh, done = opts.all || ins >= FRAME_AT[off], popped = opts.popAt != null && ins >= opts.popAt(off);
      ys[off] = y + (rh - 3) / 2;
      fk.rect(A.x, y, w, rh - 3, `kf-word${done && !popped ? ' on' : ''}${popped ? ' gone' : ''}${off >= 48 ? ' cpu' : off >= 32 ? ' tail' : ''}`, 3, g);
      fk.text(A.x + 8, y + rh / 2 + 3, `+${off}`, 'kf-off', { parent: g, size: 12 * z });
      fk.text(A.x + 50 * z, y + rh / 2 + 4, name, 'kf-wname', { parent: g, size: 14 * z });
      const note = opts.note ? opts.note(off) || '' : NOTE[off] || (off <= 28 ? `trampoline が積んだ ${name}` : '');
      if (w > 200) fk.text(A.x + 100 * z, y + rh / 2 + 4, note, 'kf-wnote', { parent: g, max: w - 110 * z, size: 13 * z });
    });
    return { rh, ys };
  }
  function reg(fk, g, x, y, w, label, value, cls = '', z = 1) {
    fk.rect(x, y, w, 52 * z, `kf-reg ${cls}`, 6, g);
    fk.text(x + 12, y + 19 * z, label, 'kf-reg-l', { parent: g, max: w - 24, size: 12 * z });
    fk.text(x + 12, y + 41 * z, value, 'kf-reg-v', { parent: g, max: w - 24, size: 15 * z });
  }
  function title(fk, g, x, y, str, size = 15) { fk.text(x, y, str, 'kf-h', { parent: g, size }); }

  function draw(fk, m, u) {
    const g = fk.g('kf');
    const pad = clamp(fk.w * 0.018, 12, 26), W2 = fk.w - 2 * pad, compact = fk.h < 560 || fk.w < 620;
    fk.rect(0, 0, fk.w, fk.h, 'kf-bg', 0, g);
    const mk = marks[m];
    const ins = mk.span ? Math.round(fk.lerp(mk.span[0], mk.span[1], u)) : 0;
    const at = (i) => ins >= i;
    // the run, then the stretch around the interrupt, then the interrupt itself: the same box, opened twice
    const k0 = m === 0 ? 0 : m === 1 ? fk.span(u, 0, 0.4) : 1;
    const S = { x: pad, y: fk.lerp(fk.h * 0.16, pad + 18, k0), w: W2, h: fk.lerp(compact ? 40 : Math.min(84, fk.h * 0.1), compact ? 14 : 20, k0) };
    fk.text(S.x, S.y - 10, `x の 1 回：${nfI(FR.end)} 命令`, 'kf-cap', { parent: g });
    const X = strip(fk, g, S, 0, FR.end, { labels: k0 < 0.6 });
    const lo = T.at - 9000, hi = T.at + 18000;
    if (m === 0) {
      const ring = fk.span(u, 0.1, 0.4), open = fk.span(u, 0.4, 0.75), open2 = fk.span(u, 0.7, 1);
      const tx = X(T.at);
      fk.circle(tx, S.y + S.h / 2, 12 + 30 * (1 - ring), 'kf-ring', g, { opacity: ring });
      fk.text(tx, S.y - 30, `${nfI(T.at)} 命令目のタイマー`, 'kf-callout', { parent: g, anchor: 'middle', opacity: ring });
      const I = { x: pad, y: fk.h * 0.42, w: W2, h: Math.min(56, fk.h * 0.07) };
      if (open > 0) {
        fk.path(`M${X(lo)},${S.y + S.h} L${X(hi)},${S.y + S.h} L${I.x + I.w},${I.y} L${I.x},${I.y} Z`, 'kf-open', g, { opacity: open });
        const gi = fk.g('kf-inset', g, { opacity: open });
        const XI = strip(fk, gi, I, lo, hi, { labels: true });
        fk.text(I.x, I.y - 10, `その前後 ${nfI(hi - lo)} 命令`, 'kf-cap', { parent: gi });
        fk.rect(XI(T.at), I.y - 5, XI(T.at + LEN) - XI(T.at), I.h + 10, 'kf-handler', 2, gi);
        if (open2 > 0) {
          const Fl = { x: pad, y: fk.h * 0.64, w: W2, h: Math.min(150, fk.h * 0.2), rowH: Math.min(150, fk.h * 0.2) / 6 };
          fk.path(`M${XI(T.at)},${I.y + I.h} L${XI(T.at + LEN)},${I.y + I.h} L${Fl.x + Fl.w},${Fl.y} L${Fl.x},${Fl.y} Z`, 'kf-open', g, { opacity: open2 });
          const gf = fk.g('kf-fl', g, { opacity: open2 });
          flame(fk, gf, Fl, LEN, { head: false });
          fk.text(Fl.x, Fl.y - 12, `割り込みの ${nfI(LEN)} 命令：カーネルが呼んだ関数の列（深さごとに 1 段）`, 'kf-cap', { parent: gf });
        }
      }
      // the key to the colours, at the foot
      let lx = pad, ly = fk.h - pad - 18;
      const items = [['rect', 'kf-th-os', seatName(from)], ['rect', 'kf-th-app', seatName(to)], ['rect', 'kf-th-idle', 'idle'], ['line', 'kf-irq-t', `タイマー ${ticksAll} 回`],
        ['line', 'kf-irq-k', `キー ${FR.irqs.filter((x) => x.cause.includes('keyboard')).length} 回`], ['line', 'kf-irq-s', `SYSCALL ${FR.irqs.filter((x) => x.cause.includes('syscall')).length} 回`], ['swap', 'kf-swap', `画面に出たフレーム ${FR.swaps.length} 枚`]];
      const rowsNeeded = items.reduce((acc, [, , l]) => { const wv = 24 + fk.width(l, 'kf-leg') + 22; if (acc.x + wv > pad + W2) { acc.x = 0; acc.n++; } acc.x += wv; return acc; }, { x: 0, n: 1 }).n;
      ly -= (rowsNeeded - 1) * 22;
      for (const [kind, c, l] of items) {
        const wv = 24 + fk.width(l, 'kf-leg') + 22;
        if (lx + wv > pad + W2) { lx = pad; ly += 22; }
        if (kind === 'rect') fk.rect(lx, ly, 14, 14, c, 3, g); else if (kind === 'line') fk.line(lx + 7, ly, lx + 7, ly + 14, c, g); else fk.rect(lx + 3, ly + 4, 8, 6, c, 1, g);
        fk.text(lx + 20, ly + 12, l, 'kf-leg', { parent: g });
        lx += wv;
      }
      return;
    }
    // the stretch around the interrupt, and the interrupt's calls
    const I = { x: pad, y: S.y + S.h + (compact ? 22 : 30), w: W2, h: compact ? 12 : 18 };
    const fade = { opacity: k0 };
    const gi = fk.g('kf-inset', g, fade);
    fk.path(`M${X(lo)},${S.y + S.h} L${X(hi)},${S.y + S.h} L${I.x + I.w},${I.y} L${I.x},${I.y} Z`, 'kf-open', gi);
    const XI = strip(fk, gi, I, lo, hi, { labels: !compact });
    const rowH = compact ? 11 : clamp(fk.h * 0.026, 14, 20), rowsN = compact ? 4 : 6;
    const Fl = { x: pad, y: I.y + I.h + (compact ? 28 : 40), w: W2, h: rowH * rowsN, rowH };
    fk.path(`M${XI(T.at)},${I.y + I.h} L${XI(T.at + LEN)},${I.y + I.h} L${Fl.x + Fl.w},${Fl.y - 18} L${Fl.x},${Fl.y - 18} Z`, 'kf-open', gi);
    const gf = fk.g('kf-fl', g, fade);
    flame(fk, gf, Fl, ins, { axis: !compact });
    const XF = (i) => Fl.x + (i / LEN) * Fl.w;
    if (!compact) PH.forEach(([k, l]) => { const a = XF(B[k][0]), b = XF(B[k][1]); if (b - a > 26) fk.text((a + b) / 2, Fl.y + Fl.h + 34, l, `kf-phase${phaseOf(ins) === k || (m === 2 && k === 'frame' && false) ? ' now' : ''}`, { parent: gf, anchor: 'middle' }); });
    const top = Fl.y + Fl.h + (compact ? 16 : 52);
    const M = { x: pad, y: top, w: W2, h: fk.h - top - pad };
    const z = clamp(Math.min(M.w / 900, M.h / 400), 0.8, 1.5);
    const gm = fk.g('kf-main', g, fade);
    if (m === 1) {
      const notes = { [from]: `${nfI(T.charge.last_at)} 命令目から WFI`, [to]: notified ? `${nfI(notified)} 命令目に返事の知らせ` : '' };
      title(fk, gm, M.x, M.y + 6, `鳴る直前（${nfI(T.at)} 命令目）の席：スケジューラの表 g_threads`, 15 * z);
      seats(fk, gm, { x: M.x, y: M.y + 20 * z, w: M.w, h: M.h - 20 * z }, 0, { notes, maxH: 320 });
    } else if (m === 2) {
      // the timer, its line to the CPU, and the two words the CPU pushes
      const ring = fk.span(u, 0, 0.3), push = fk.span(u, 0.3, 0.7), jump = fk.span(u, 0.7, 1);
      const cw = Math.min(300, M.w * 0.24), cpuW = Math.min(380, M.w * 0.32), gapX = (M.w - cw - cpuW - Math.min(360, M.w * 0.3)) / 2;
      const hh2 = Math.min(M.h - 10, 300 * z);
      fk.rect(M.x, M.y + 10, cw, 120 * z, `kf-dev${ring > 0 && ring < 1 ? ' ring' : ''}`, 8, gm);
      fk.text(M.x + 16, M.y + 40 * z, 'タイマー', 'kf-dev-t', { parent: gm, size: 17 * z });
      fk.text(M.x + 16, M.y + 68 * z, `${nf(F('emu.timer_period_us'))} µs ごと`, 'kf-dev-v', { parent: gm, size: 15 * z });
      fk.text(M.x + 16, M.y + 98 * z, `理由の語 ${hex8(F('kernel.irq_cause'))} に 1`, 'kf-dev-n', { parent: gm, max: cw - 28, size: 12.5 * z });
      const cx = M.x + cw + gapX;
      fk.arrow(M.x + cw, M.y + 70 * z, cx - 4, M.y + 70 * z, `kf-int${ring > 0 ? ' on' : ''}`, gm);
      fk.text((M.x + cw + cx) / 2, M.y + 60 * z, '割り込み', 'kf-small', { parent: gm, anchor: 'middle', size: 13 * z });
      fk.rect(cx, M.y, cpuW, hh2, 'kf-cpu', 8, gm);
      fk.text(cx + 16, M.y + 28 * z, 'CPU', 'kf-dev-t', { parent: gm, size: 17 * z });
      const rw = cpuW - 28, ry = M.y + 44 * z, step = (hh2 - 54 * z) / 3;
      reg(fk, gm, cx + 14, ry, rw, 'PC', jump > 0.5 ? `${vec ? `${hex8(vec)} ` : ''}irq_dispatch.entry` : `${sn(from)}の続き（wfi_cpu の中）`, jump > 0.5 ? 'hot' : '', z);
      reg(fk, gm, cx + 14, ry + step, rw, 'SR', `ユーザー 0　割り込み ${push > 0.9 ? '0（止めた）' : '1'}`, push > 0.9 ? 'hot' : '', z);
      reg(fk, gm, cx + 14, ry + 2 * step, rw, 'SP', `${sn(from)}のスタック`, '', z);
      const sx = cx + cpuW + gapX, sw = M.x + M.w - sx;
      title(fk, gm, sx, M.y + 14, `${sn(from)}のスタック（下へ伸びる）`, 14 * z);
      [[60, 'PC', 0.2], [56, 'SR', 0.6]].forEach(([off, name, k], j) => {
        const on = push >= k, y = M.y + 28 * z + j * 40 * z;
        fk.rect(sx, y, sw, 34 * z, `kf-word${on ? ' on cpu' : ''}`, 3, gm);
        fk.text(sx + 10, y + 22 * z, `+${off}`, 'kf-off', { parent: gm, size: 12 * z });
        fk.text(sx + 54 * z, y + 23 * z, on ? `${name}（CPU が積んだ）` : '', 'kf-wname', { parent: gm, max: sw - 64 * z, size: 14 * z });
      });
      for (let j = 0; j < 4; j++) fk.rect(sx, M.y + 28 * z + (2 + j) * 40 * z, sw, 34 * z, 'kf-word', 3, gm, { opacity: 0.5 - j * 0.1 });
      if (jump > 0) fk.text(cx + cpuW / 2, M.y + hh2 + 30 * z, `→ ${vec ? hex8(vec) + ' の ' : ''}irq_dispatch.entry へ`, 'kf-callout', { parent: gm, anchor: 'middle', opacity: jump, size: 16 * z });
    } else if (m === 3) {
      const colW = Math.min(560, M.w * 0.5);
      title(fk, gm, M.x, M.y + 6, `${sn(from)}のスタックにできる枠（16 語）`, 15 * z);
      const { rh, ys } = frameCol(fk, gm, { x: M.x, y: M.y + 20, w: colW, h: M.h - 20 }, ins);
      // complete's four copies, as arcs from the word read to the word written
      [[48, 32], [52, 36], [56, 40], [60, 44]].forEach(([src, dst]) => {
        const done = ins >= FRAME_AT[dst], going = !done && ins >= FRAME_AT[dst] - 60;
        if (!done && !going) return;
        const x = M.x + colW + 6, y1 = ys[src], y2 = ys[dst], bend = 26 + (src - 48) * 3;
        fk.path(`M${x},${y1} C${x + bend},${y1} ${x + bend},${y2} ${x + 6},${y2}`, `kf-copy${going ? ' on' : ''}`, gm);
      });
      const nx = M.x + colW + 70, nw = M.x + M.w - nx;
      if (nw > 220) {
        const steps = [[0, 'CPU：PC と SR を積む'], [1, 'entry の入口：lr と bp を積む'], [B.frame[0] + 1, 'trampoline：4 語あけて r0〜r7 を積む'], [FRAME_AT[32], 'complete：あけた 4 語に写す（曲線）']];
        steps.forEach(([i, l], j) => fk.text(nx, M.y + 40 * z + j * 34 * z, `${at(i) ? '●' : '○'} ${l}`, `kf-step${at(i) ? ' on' : ''}`, { parent: gm, max: nw, size: 15 * z }));
        fk.text(nx, M.y + 40 * z + 4 * 34 * z + 16, `命令 ${nfI(ins)}`, 'kf-big', { parent: gm, size: 22 * z });
        fk.text(nx, M.y + 40 * z + 4 * 34 * z + 46 * z, 'スタックは番地の小さい方へ伸びる。枠の先頭（+0）が、この割り込みの sp。', 'kf-note', { parent: gm, max: nw, size: 13 * z });
        void rh;
      }
    } else if (m === 9) {
      const colW = Math.min(560, M.w * 0.5);
      title(fk, gm, M.x, M.y + 6, `${sn(to)}のスタックの枠（${sn(to)}が眠ったときに積んだもの）`, 15 * z);
      // irq_resume: mov sp, r5; pop r7 … pop r0; pop bp; pop lr; addis sp, 16; iret
      const base = one('irq_resume').a;
      const popAt = (off) => (off <= 28 ? base + 1 + off / 4 : off === 32 ? base + 9 : off === 36 ? base + 10 : off <= 52 ? base + 11 : base + 12);
      frameCol(fk, gm, { x: M.x, y: M.y + 20, w: colW, h: M.h - 20 }, ins, { all: true, popAt, note: (off) => (off >= 56 ? 'iret が戻す' : off >= 40 ? '飛ばす（addis sp, 16）' : off >= 32 ? `pop ${off === 32 ? 'bp' : 'lr'}` : `pop で ${frameRows.find((r) => r[0] === off)[1]} に戻す`) });
      const nx = M.x + colW + 40, nw = M.x + M.w - nx;
      if (nw > 220) {
        const done = ins >= LEN - 1, rw = Math.min(420, nw);
        reg(fk, gm, nx, M.y + 24, rw, 'SR', done ? 'ユーザー 1　割り込み 1' : 'ユーザー 0　割り込み 0', done ? 'hot' : '', z);
        reg(fk, gm, nx, M.y + 24 + 62 * z, rw, 'SP', done ? `${sn(to)}のユーザースタック（KERNEL_SP と入れ替え）` : `${sn(to)}の枠`, done ? 'hot' : '', z);
        reg(fk, gm, nx, M.y + 24 + 124 * z, rw, 'PC', done ? `sys_wait_notification の続き（${seatName(to)}）` : 'irq_resume', done ? 'hot' : '', z);
        const chain = (T.resumes || []).slice(-6), cy = M.y + 24 + 196 * z;
        fk.text(nx, cy, `${sn(to)}が戻る先：呼び出しの列`, 'kf-small', { parent: gm, size: 13 * z });
        chain.forEach((fn, j) => fk.text(nx + j * 10, cy + 24 * z + j * 21 * z, `${j ? '└ ' : ''}${fn}`, `kf-chain${j === chain.length - 1 && done ? ' on' : ''}`, { parent: gm, max: nw - j * 10, size: 13 * z }));
      }
    } else if (m === 4) {
      // the cause word, and the dispatcher's checks in the order the code makes them
      title(fk, gm, M.x, M.y + 6, `理由の語 ${hex8(F('kernel.irq_cause'))}：1 ビットに 1 つの理由`, 15 * z);
      const rd = calls.find((c) => c.fn === 'mem.read_word' && c.a >= B.cause[0]), wr = calls.find((c) => c.fn === 'mem.write_word' && c.a >= B.cause[0]);
      const read = at(rd.b), back = at(wr.b);
      const n = CAUSES.length, bw = (M.w - (n - 1) * 8) / n, bh = Math.min(96, M.h * 0.24);
      CAUSES.forEach((l, j) => {
        const x = M.x + j * (bw + 8), y = M.y + 22 * z, on = j === 0 && !back;
        fk.rect(x, y, bw, bh, `kf-bit${on ? ' on' : ''}`, 6, gm);
        fk.text(x + bw / 2, y + bh * 0.4, String(1 << j), 'kf-bit-v', { parent: gm, anchor: 'middle', size: 17 * z });
        fk.text(x + bw / 2, y + bh * 0.75, l, 'kf-bit-l', { parent: gm, anchor: 'middle', max: bw - 6, size: 13 * z });
      });
      const y2 = M.y + 22 * z + bh + 36 * z;
      fk.text(M.x, y2, read ? (back ? '読んだ値 1 を書き戻した → 印が消えた' : '読んだ値：1（タイマーだけ）') : '読む前', `kf-big${read ? ' on' : ''}`, { parent: gm, size: 20 * z });
      // dispatch's checks, in order
      const ifs = [['SERIAL', '受信を入力の列へ'], ['MOUSE', 'mouse.drain_hw'], ['KEYBOARD', 'keyboard.drain_hw'], ['MOUSE | KEYBOARD', 'INPUT を待つ席に知らせる'], ['AUTOMATION', '自動操作に知らせる'],
        ['PRIVILEGE_VIOLATION', 'プロセスを終わらせる'], ['PAGE_FAULT', 'プロセスを終わらせる'], ['ILLEGAL_INSTRUCTION', 'プロセスを終わらせる'], ['SYSCALL', 'syscall.dispatch'], ['TIMER', 'scheduler.tick（なければ resume_after_interrupt）']];
      const lh = Math.min(26 * z, (M.y + M.h - y2 - 30) / ifs.length);
      ifs.forEach(([c, what], j) => {
        const y = y2 + 28 * z + j * lh, hit = c === 'TIMER', seen = at(B.cause[1] - 1) || (read && j < Math.floor(fk.span(u, 0.5, 1) * ifs.length));
        fk.text(M.x, y, `if (cause & IRQ_CAUSE_${c})`, `kf-if${hit && seen ? ' hit' : ''}`, { parent: gm, size: 13 * z, opacity: seen ? 1 : 0.35 });
        fk.text(M.x + Math.min(460 * z, M.w * 0.48), y, `${hit && seen ? '○ ' : seen ? '× ' : ''}${what}`, `kf-if${hit && seen ? ' hit' : ''}`, { parent: gm, size: 13 * z, opacity: seen ? 1 : 0.35, max: M.w * 0.5 });
      });
    } else if (m === 5) {
      // the clock and the ledger
      title(fk, gm, M.x, M.y + 6, `時計 ${hex8(F('kernel.timer_addr'))}：tick << 8 ＋ 1/256 の端数`, 15 * z);
      const ck = at(one('scheduler.charge_elapsed').a + 10);
      fk.text(M.x, M.y + 64 * z, ck ? nfI(clockNow) : nfI(clockLast), 'kf-clock', { parent: gm, size: 40 * z });
      fk.text(M.x, M.y + 94 * z, ck ? `= ${nfI(clockNow >> 8)} 回目の tick の ${clockNow & 255}/256` : `前の記帳（${nfI(T.charge.last_at)} 命令目）`, 'kf-small', { parent: gm, size: 14 * z });
      const lw = (M.w - 40) / 3, ly = M.y + 130 * z, lh = Math.min(140 * z, M.h - 130 * z - 60), moved = fk.span(u, 0.55, 0.85);
      [['プロセス', 'ユーザーのスレッドの時間（pid ごと）'], ['カーネル', 'カーネルのスレッドの時間（g_kernel_time）'], ['idle', '誰も走っていない時間（g_idle_time）']].forEach(([l, d], j) => {
        const x = M.x + j * (lw + 20), on = j === 2 && moved >= 1;
        fk.rect(x, ly, lw, lh, `kf-acct${on ? ' on' : ''}`, 8, gm);
        fk.text(x + 14, ly + 28 * z, l, 'kf-acct-l', { parent: gm, size: 17 * z });
        fk.text(x + 14, ly + 52 * z, d, 'kf-note', { parent: gm, max: lw - 28, size: 12.5 * z });
        if (on) fk.text(x + 14, ly + lh - 22 * z, `＋${units} 目盛り`, 'kf-big on', { parent: gm, size: 24 * z });
      });
      if (moved > 0 && moved < 1) { const x = fk.lerp(M.x + 20, M.x + 2 * (lw + 20) + 20, moved), y = fk.lerp(M.y + 80 * z, ly + lh - 40 * z, moved); fk.rect(x, y - 14, 110, 28, 'kf-chip', 14, gm); fk.text(x + 55, y + 5, `${units} 目盛り`, 'kf-chip-t', { parent: gm, anchor: 'middle' }); }
      fk.text(M.x, ly + lh + 26 * z, '時計はホストの実時間で進む。この記録は呼び出しを 1 つずつ書き出しながら走らせたので、命令あたりの目盛りは普段より多い。', 'kf-note', { parent: gm, max: M.w, size: 12.5 * z });
    } else if (m === 6) {
      // seat `from`: the frame's place written into its TCB; its state stays Blocked
      const so = one('thread.switch_out'), wd = one('thread.wake_due'), ex = one('thread.exiting');
      const colW = Math.min(300, M.w * 0.3);
      title(fk, gm, M.x, M.y + 6, `${sn(from)}の枠`, 14 * z);
      const { ys } = frameCol(fk, gm, { x: M.x, y: M.y + 20, w: colW, h: M.h - 20 }, ins, { all: true, note: () => '' });
      const cx = M.x + colW + 80 * z, cw2 = Math.min(380, M.x + M.w - cx);
      fk.rect(cx, M.y + 20, cw2, 210 * z, 'kf-seat cpu', 8, gm);
      fk.text(cx + 14, M.y + 46 * z, `席 ${from} の記録（TCB）`, 'kf-seat-n', { parent: gm, size: 13 * z });
      fk.text(cx + 14, M.y + 72 * z, seatName(from), 'kf-seat-name', { parent: gm, size: 19 * z });
      const saved = at(so.a + (so.b - so.a) * 0.6);
      fk.text(cx + 14, M.y + 104 * z, `saved_kernel_sp：${saved ? '枠の先頭（+0）' : '—'}`, `kf-reg-v${saved ? ' on' : ''}`, { parent: gm, size: 14 * z, max: cw2 - 28 });
      fk.text(cx + 14, M.y + 132 * z, 'state：Blocked（待ち）のまま', 'kf-reg-v', { parent: gm, size: 14 * z, max: cw2 - 28 });
      fk.text(cx + 14, M.y + 160 * z, 'カーネルのスレッドなので user sp は無い', 'kf-note', { parent: gm, size: 12.5 * z, max: cw2 - 28 });
      if (at(so.a)) fk.arrow(M.x + colW + 4, ys[0], cx - 4, M.y + 100 * z, `kf-int${saved ? ' on' : ''}`, gm);
      const y3 = M.y + 20 + 210 * z + 40 * z;
      [[so, `switch_out：枠の場所を書き留める（${so.b - so.a} 命令）`], [wd, `wake_due：眠りの期限が来た席を起こす（${nfI(wd.b - wd.a)} 命令）`], [ex, `exiting：終わりかけの席でないか（${ex.b - ex.a} 命令）`]].forEach(([c, l], j) =>
        fk.text(cx, y3 + j * 30 * z, `${at(c.b) ? '●' : '○'} ${l}`, `kf-step${at(c.a) ? ' on' : ''}`, { parent: gm, max: M.x + M.w - cx, size: 15 * z }));
    } else if (m === 7) {
      title(fk, gm, M.x, M.y + 6, `席 ${from + 1} から順に、thread.runnable で見る`, 15 * z);
      seats(fk, gm, { x: M.x, y: M.y + 20 * z, w: M.w, h: M.h - 20 * z }, ins, { scan: true, maxH: 320 });
    } else if (m === 8) {
      // the current seat, the page-table register and the other stack's place
      const topH = Math.min(220, M.h * 0.46);
      seats(fk, gm, { x: M.x, y: M.y, w: M.w, h: topH }, ins, { maxH: 220 });
      const y2 = M.y + topH + 30, pd = at(pdbrW ? pdbrW.b : B.sw[1]), ks = at(kspW ? kspW.b : B.sw[1]);
      const rH = M.y + M.h - y2, regW = Math.min(320, M.w * 0.3), tw = Math.min(190, (M.w - regW - 100) / 2), th = Math.min(110, (rH - 80 * z) * 0.6);
      reg(fk, gm, M.x, y2, regW, `PDBR ${hex8(F('kernel.pdbr_addr'))}：ページ表の場所`, pd ? `${sn(to)}の表` : 'カーネルの表', pd ? 'hot' : '', z);
      const tk = { x: M.x + regW + 60, y: y2 }, te = { x: M.x + regW + 60 + tw + 24, y: y2 };
      [[tk, 'カーネルの表', !pd], [te, `${sn(to)}の表`, pd]].forEach(([p0, l, on]) => {
        fk.rect(p0.x, p0.y, tw, th, `kf-pt${on ? ' on' : ''}`, 6, gm);
        const rows = 5, rh2 = (th - 40) / rows;
        for (let r = 0; r < rows; r++) fk.rect(p0.x + 10, p0.y + 32 + r * rh2, tw - 20, rh2 - 3, 'kf-pt-row', 2, gm);
        fk.text(p0.x + 10, p0.y + 22, l, 'kf-small', { parent: gm, max: tw - 20, size: 13 * z });
      });
      const target = pd ? te : tk;
      fk.arrow(M.x + regW + 4, y2 + 26 * z, target.x - 4, target.y + th / 2, 'kf-int on', gm);
      // the other register on the row below: what iret will swap into SP
      const y3 = y2 + Math.max(th, 52 * z) + 22, kw = Math.min(520, M.w * 0.5);
      reg(fk, gm, M.x, y3, kw, `KERNEL_SP ${hex8(F('kernel.ksp_addr'))}`, ks ? `${sn(to)}のユーザースタックの場所` : '0（カーネルのスレッドだった）', ks ? 'hot' : '', z);
      const ct = one('scheduler.charge_to'), sk = one('thread.saved_kernel_sp'), sx2 = M.x + kw + 30, sw2 = M.x + M.w - sx2;
      fk.text(sx2, y3 + 20 * z, `${at(ct.b) ? '●' : '○'} charge_to：ここからの時間は席 ${to} の分`, `kf-step${at(ct.a) ? ' on' : ''}`, { parent: gm, max: sw2, size: 14 * z });
      fk.text(sx2, y3 + 48 * z, `${at(sk.b) ? '●' : '○'} saved_kernel_sp：${sn(to)}の枠の場所を返す`, `kf-step${at(sk.a) ? ' on' : ''}`, { parent: gm, max: sw2, size: 14 * z });
    } else if (m === 10) {
      // every timer interrupt of the run, side by side
      title(fk, gm, M.x, M.y + 6, `x の 1 回で鳴ったタイマー ${ticksAll} 回：iret までの命令の数`, 15 * z);
      const n = timers.length, gap = 12, cw = (M.w - (n - 1) * gap) / n, maxLen = Math.max(...timers.map((x) => x.end - x.at)) + 13;
      const shown = Math.min(n, Math.floor(fk.span(u, 0, 0.9) * n + 0.999));
      timers.forEach((x, j) => {
        const cx = M.x + j * (cw + gap), len = x.end - x.at + 13, barH = Math.max(20, (M.h - 140 * z) * (len / maxLen));
        const on = j < shown, me = x.at === T.at;
        fk.rect(cx, M.y + 24 * z, cw, M.h - 30 * z, `kf-mult${me ? ' me' : ''}`, 8, gm, { opacity: on ? 1 : 0.25 });
        fk.text(cx + 12, M.y + 50 * z, `${nfI(x.at)} 命令目`, 'kf-small', { parent: gm, max: cw - 20, size: 13 * z });
        fk.text(cx + 12, M.y + 74 * z, x.switch ? `${seatName(x.switch[1])} → ${seatName(x.switch[2])}` : '替えない', `kf-mult-s${x.switch ? ' sw' : ''}`, { parent: gm, max: cw - 20, size: 13 * z });
        const bw = Math.min(46, cw * 0.32);
        fk.rect(cx + 12, M.y + M.h - 20 * z - barH, bw, barH, `kf-lenbar${me ? ' me' : ''}`, 3, gm, { opacity: on ? 1 : 0.25 });
        fk.text(cx + 12 + bw + 10, M.y + M.h - 26 * z, `${nfI(len)}`, 'kf-mult-v', { parent: gm, max: cw - bw - 30, size: 15 * z });
      });
    }
  }

  def.film = {
    title: 'タイマー割り込み 1 回',
    marks,
    draw,
    css: `
      .kf-bg { fill: var(--panel); }
      .kf-cap, .kf-h { font: 650 13px var(--font-sans); fill: var(--panel-ink); letter-spacing: 0.02em; }
      .kf-h { font-size: 14px; }
      .kf-strip-bg { fill: var(--panel-2); }
      .kf-th-os { fill: var(--l-os); } .kf-th-app { fill: var(--l-app); } .kf-th-idle { fill: var(--lamp-off); } .kf-th-other { fill: var(--l-other); }
      .kf-band { font: 650 12px var(--font-sans); fill: var(--panel); }
      .kf-irq-t { stroke: var(--lamp); stroke-width: 2.5; } .kf-irq-k { stroke: var(--panel-ink); stroke-width: 2.5; } .kf-irq-s { stroke: var(--panel-dim); stroke-width: 1.2; }
      .kf-swap { fill: var(--led); }
      .kf-ring { fill: none; stroke: var(--lamp); stroke-width: 3; }
      .kf-callout { font: 700 14px var(--font-sans); fill: var(--lamp); }
      .kf-leg { font: 500 12px var(--font-sans); fill: var(--panel-dim); }
      .kf-open { fill: color-mix(in srgb, var(--lamp) 12%, transparent); stroke: color-mix(in srgb, var(--lamp) 40%, transparent); stroke-width: 1; }
      .kf-handler { fill: none; stroke: var(--lamp); stroke-width: 2; }
      .kf-flame-bg { fill: color-mix(in srgb, var(--panel-2) 70%, var(--panel)); }
      .kf-c { stroke: var(--panel); stroke-width: 1; }
      .kf-c.fut { opacity: 0.18; }
      .kf-c.now { stroke: var(--panel-ink); stroke-width: 1.5; }
      .kf-ph-box { fill: #59606b; } .kf-ph-frame { fill: #6f9fe8; } .kf-ph-cause { fill: var(--lamp); } .kf-ph-time { fill: #a98bf0; }
      .kf-ph-seat { fill: var(--led); } .kf-ph-find { fill: #45c4b8; } .kf-ph-sw { fill: #ef8a62; } .kf-ph-out { fill: var(--panel-ink); }
      .kf-cname { font: 600 11px var(--font-mono); fill: #15181c; pointer-events: none; }
      .kf-cname.fut { fill: var(--panel-dim); opacity: 0.5; }
      .kf-axis { stroke: var(--panel-dim); } .kf-axis-t { font: 400 11px var(--font-sans); fill: var(--panel-dim); font-variant-numeric: tabular-nums; }
      .kf-head { stroke: var(--lamp); stroke-width: 2; }
      .kf-head-t { font: 700 12px var(--font-sans); fill: var(--lamp); font-variant-numeric: tabular-nums; }
      .kf-phase { font: 600 12px var(--font-sans); fill: var(--panel-dim); } .kf-phase.now { fill: var(--lamp); }
      .kf-seat { fill: var(--panel-2); stroke: color-mix(in srgb, var(--panel-ink) 14%, transparent); }
      .kf-seat.cpu { stroke: var(--lamp); stroke-width: 2; } .kf-seat.scan { stroke: #45c4b8; stroke-width: 3; }
      .kf-seat-n { font: 600 12px var(--font-sans); fill: var(--panel-dim); }
      .kf-seat-name { font: 700 16px var(--font-sans); fill: var(--panel-ink); }
      .kf-seat-fn { font: 500 11px var(--font-mono); fill: var(--panel-dim); }
      .kf-state { fill: var(--lamp-off); } .kf-state.cpu { fill: var(--lamp); } .kf-state.ok { fill: var(--led); }
      .kf-state-t { font: 650 11.5px var(--font-sans); fill: var(--panel-ink); } .kf-state.cpu + .kf-state-t, .kf-state.ok + .kf-state-t { fill: #15181c; }
      .kf-mark { font: 800 22px var(--font-sans); } .kf-mark.ok { fill: var(--led); } .kf-mark.no { fill: #ef8a62; }
      .kf-dev, .kf-cpu { fill: var(--panel-2); stroke: color-mix(in srgb, var(--panel-ink) 16%, transparent); }
      .kf-dev.ring { stroke: var(--lamp); stroke-width: 3; }
      .kf-dev-t { font: 700 15px var(--font-sans); fill: var(--panel-ink); } .kf-dev-v { font: 600 13px var(--font-sans); fill: var(--lamp); } .kf-dev-n { font: 400 11.5px var(--font-sans); fill: var(--panel-dim); }
      .kf-int { stroke: var(--lamp-off); stroke-width: 3; } .kf-int.head { fill: var(--lamp-off); stroke: none; }
      .kf-int.on { stroke: var(--lamp); } .kf-int.on.head { fill: var(--lamp); stroke: none; }
      .kf-small { font: 500 12.5px var(--font-sans); fill: var(--panel-dim); }
      .kf-reg { fill: color-mix(in srgb, var(--panel) 60%, var(--panel-2)); stroke: color-mix(in srgb, var(--panel-ink) 12%, transparent); }
      .kf-reg.hot { stroke: var(--lamp); stroke-width: 2; }
      .kf-reg-l { font: 600 11px var(--font-sans); fill: var(--panel-dim); } .kf-reg-v { font: 650 13.5px var(--font-mono); fill: var(--panel-ink); }
      .kf-word { fill: color-mix(in srgb, var(--panel-2) 50%, transparent); stroke: color-mix(in srgb, var(--panel-ink) 10%, transparent); }
      .kf-word.on { fill: color-mix(in srgb, #6f9fe8 40%, var(--panel-2)); } .kf-word.on.cpu { fill: color-mix(in srgb, var(--lamp) 34%, var(--panel-2)); } .kf-word.on.tail { fill: color-mix(in srgb, #a98bf0 36%, var(--panel-2)); }
      .kf-word.gone { fill: none; stroke-dasharray: 3 3; }
      .kf-off { font: 600 11.5px var(--font-mono); fill: var(--panel-dim); } .kf-wname { font: 700 13px var(--font-mono); fill: var(--panel-ink); } .kf-wnote { font: 400 12px var(--font-sans); fill: var(--panel-dim); }
      .kf-step { font: 500 14px var(--font-sans); fill: var(--panel-dim); } .kf-step.on { fill: var(--panel-ink); }
      .kf-big { font: 700 20px var(--font-sans); fill: var(--panel-ink); font-variant-numeric: tabular-nums; } .kf-big.on { fill: var(--lamp); }
      .kf-bit { fill: var(--panel-2); stroke: color-mix(in srgb, var(--panel-ink) 12%, transparent); } .kf-bit.on { fill: var(--lamp); }
      .kf-bit-v { font: 700 16px var(--font-mono); fill: var(--panel-ink); } .kf-bit.on + .kf-bit-v { fill: #15181c; }
      .kf-bit-l { font: 600 12px var(--font-sans); fill: var(--panel-dim); }
      .kf-clock { font: 700 34px var(--font-mono); fill: var(--lamp); font-variant-numeric: tabular-nums; }
      .kf-acct { fill: var(--panel-2); stroke: color-mix(in srgb, var(--panel-ink) 12%, transparent); } .kf-acct.on { stroke: var(--lamp); stroke-width: 2; }
      .kf-acct-l { font: 600 12.5px var(--font-sans); fill: var(--panel-ink); }
      .kf-chip { fill: var(--lamp); } .kf-chip-t { font: 700 12px var(--font-sans); fill: #15181c; }
      .kf-chain { font: 500 12.5px var(--font-mono); fill: var(--panel-dim); } .kf-chain.on { fill: var(--lamp); }
      .kf-mult { fill: var(--panel-2); stroke: color-mix(in srgb, var(--panel-ink) 10%, transparent); } .kf-mult.me { stroke: var(--lamp); stroke-width: 2; }
      .kf-lenbar { fill: #6f9fe8; } .kf-lenbar.me { fill: var(--lamp); }
      .kf-mult-v { font: 700 13px var(--font-sans); fill: var(--panel-ink); font-variant-numeric: tabular-nums; }
      .kf-mult-s { font: 500 12px var(--font-sans); fill: var(--panel-dim); } .kf-mult-s.sw { fill: var(--led); }
      .kf-note { font: 400 12.5px var(--font-sans); fill: var(--panel-dim); }
      .kf-wait { font: 600 13px var(--font-sans); fill: var(--panel-ink); }
      .kf-if { font: 500 13px var(--font-mono); fill: var(--panel-dim); } .kf-if.hit { fill: var(--lamp); font-weight: 700; }
      .kf-copy { fill: none; stroke: #a98bf0; stroke-width: 2; } .kf-copy.on { stroke: var(--lamp); stroke-width: 3; }
      .kf-pt { fill: var(--panel-2); stroke: color-mix(in srgb, var(--panel-ink) 12%, transparent); } .kf-pt.on { stroke: var(--lamp); stroke-width: 2.5; }
      .kf-pt-row { fill: color-mix(in srgb, var(--panel-ink) 10%, transparent); }
      .kf-reg-v.on { fill: var(--lamp); }
    `,
  };
})();

// ---- MyOS/受付: one request, the Editor's new title, from the call that makes it to the frame that shows it. The hall
// the place is drawn as, seen from the front: the Editor's desk, the door OS_CALL opens, the counter that copies the
// form, the queue, the server's desk, the DOM and the screen. The form travels along the hall; under it, each step's
// own picture: the form being filled, words and letters copied across, the envelope, the ring, the node changed.
(() => {
  const R = FR && FR.request, def = SCENES.get('MyOS/受付');
  if (!R || !def) return;
  const app = R.app.map(([fn, d, a, b]) => ({ fn, d, a, b }));
  const ints = R.interrupts;
  const req = ints.find((x) => x.service === 'REQUEST'), reps = ints.filter((x) => x.service === 'REPLY');
  const rep1 = reps[0], rep2 = reps[reps.length - 1], wait = ints.find((x) => x.syscall === 'WAIT_NOTIFICATION');
  const tick = ints.find((x) => x.cause.includes('timer') && x.switch && x.switch[2] === R.thread);
  if (!req || !rep1 || !rep2 || !wait || !tick || rep1 === rep2) { console.warn('全体の地図: 要求の記録に足りない割り込みがある'); return; }
  const kc = (x, fn, k = 0) => { const c = x.calls.filter((c2) => c2[0] === fn)[k]; return c ? { a: x.at + c[2], b: x.at + c[3], n: c[3] - c[2] } : null; };
  const sc = (fn, k = 0) => { const c = R.served.filter((c2) => c2[0] === fn)[k]; return c ? { a: c[2], b: c[3], n: c[3] - c[2] } : null; };
  const ap = (fn, k = 0) => app.filter((c) => c.fn === fn)[k];
  const G = { request: kc(req, 'request_gateway.request'), read: kc(req, 'request_gateway.read_user_request'), copyIn: kc(req, 'user_memory.copy_in'),
    strings: kc(req, 'request_gateway.copy_request_strings'), s0: kc(req, 'user_memory.copy_in_view', 0), s1: kc(req, 'user_memory.copy_in_view', 1),
    stage: kc(req, 'request_gateway.stage_request_outputs'), submit: kc(req, 'request_channel.submit'), encode: kc(req, 'request_channel.encode_request_words'),
    send: kc(req, 'ipc.send'), notify: kc(req, 'scheduler.notify_armed'), router: kc(req, 'os_call_router.handle'), sysd: kc(req, 'syscall.dispatch') };
  const S = { serve: sc('request_channel.serve'), recv: sc('ipc.recv'), space: sc('scheduler.notify_armed'), decode: sc('request_channel.decode_request_words'),
    handle: sc('ui_protocol.handle'), setText: sc('ui_protocol.set_text'), send: sc('ipc.send'), notify: sc('scheduler.notify_pid') };
  const P2 = { reply: kc(rep2, 'request_gateway.reply'), recv: kc(rep2, 'ipc.recv'), out: kc(rep2, 'user_memory.copy_out'), notify: kc(rep2, 'scheduler.notify_pid') };
  if (Object.values(G).some((x) => !x) || Object.values(S).some((x) => !x) || Object.values(P2).some((x) => !x)) { console.warn('全体の地図: 要求の記録に足りない呼び出しがある'); return; }
  const WT = ap('elements.Window_title'), OSC = ap('os_call');
  const title0 = FR.title_text.before, title1 = FR.title_text.after, parts = F('editor.retitle') || [];
  const nodeId = FR.window.id, swapAt = R.swap ? R.swap[0] : null;
  const MSGW = F('ipc.msg_words') || 24, SLOTS = F('ipc.slots') || 32;
  const names = F('os.request_names') || [];
  const run = R.server_run || { calls: [], swaps: [], from: wait.switch[0], to: tick.switch[0] };
  const pic = (k) => D.data[k] || null;
  const sumK = req.end - req.at + (rep1.end - rep1.at) + (wait.end - wait.at) + (rep2.end - rep2.at) + 4 * 13;
  const id = (...x) => x.filter((y) => byId.has(y));
  const CODE = {
    title: SDKF('elements.mln', 'Window_title'), send: SDKF('elements.mln', 'send_text'), treq: SDKF('runtime', 'transport.unsafe.mln', 'request'),
    oscall: idOf(P('std'), 'platform/myos', 'syscall.masm', 'os_call'), router: OS('syscall', 'router.unsafe.mln', 'handle'),
    greq: OS('ipc', 'gateway.unsafe.mln', 'request'), read: OS('ipc', 'gateway.unsafe.mln', 'read_user_request'), copyIn: OS('syscall', 'user_memory.unsafe.mln', 'copy_in'),
    strings: OS('ipc', 'gateway.unsafe.mln', 'copy_request_strings'), stage: OS('ipc', 'gateway.unsafe.mln', 'stage_request_outputs'),
    submit: OS('ipc', 'channel.unsafe.mln', 'submit'), serve: OS('ipc', 'channel.unsafe.mln', 'serve'), reply: OS('ipc', 'gateway.unsafe.mln', 'reply'),
    handle: OS('ui', 'protocol.unsafe.mln', 'handle'), setText: OS('ui', 'protocol.unsafe.mln', 'set_text'), retitle: idOf(P('apps'), 'editor.dom.mln', 'retitle'),
  };
  const fnsOf = (...k) => () => id(...k.map((x) => CODE[x]));
  // the instruction axis: the first 172,000 from the call in full, then the long wait for the frame squeezed
  const A0 = WT.a - 600, A1 = WT.b + 2000, A2 = (swapAt || A1) + 4000;

  const marks = [
    { title: 'x を打つと、題に * が付く', short: '題', dur: 10,
      text: () => [`Editor は変更があると題の頭に * を付ける。x を打つと Editor.retitle が「${parts.join('」「')}」をつないで「${title1}」（${title1.length} 文字）を作る。`,
        `窓の題を書き換えるのは OS の画面係。Editor はそれを 1 通の要求にして頼む。その 1 通を、呼び出しから画面に出るまで追う。`],
      fns: fnsOf('retitle') },
    { title: 'Editor が書類を書く', short: '書く', dur: 11, span: [WT.a, OSC.a],
      text: () => [`elements.Window_title は、前に送った題と比べ（${nfI(ap('runtime.text_changed').b - ap('runtime.text_changed').a)} 命令）、違うので send_text を呼ぶ。runtime.ui_request が 15 語の書類を 0 で作り、DOMAIN に UI、OP に SET_TEXT を入れる。`,
        `A0 に窓の DOM の番号 ${nodeId}、put_s0 が S0 に題の文字の場所と、S0_LEN に長さ ${title1.length} を入れる。文字そのものは Editor のメモリに置いたまま。`],
      fns: fnsOf('title', 'send', 'treq') },
    { title: 'OS_CALL で窓口へ', short: '扉', dur: 10, span: [OSC.a, G.request.a],
      text: () => [`os_call は r1 に 10（OS_CALL）、r5 に REQUEST、r6 に書類の番地を入れて syscall を実行する。CPU はタイマーのときと同じ入口に飛び、Editor のレジスタを枠に積む。理由の語は SYSCALL。`,
        `syscall.dispatch が枠から r1・r5・r6 を読み、os_call_router.handle が service の番号で行き先を選ぶ。REQUEST は request_gateway.request へ。ここまで ${nfI(G.request.a - req.at)} 命令。`],
      fns: fnsOf('oscall', 'router') },
    { title: '書類を写す', short: '写す', dur: 12, span: [G.read.a, G.read.b],
      text: () => [`窓口は Editor のページ表で番地を引き、15 語（60 バイト）をカーネルの側へ写す（user_memory.copy_in、${nfI(G.copyIn.n)} 命令）。Editor の番地はほかのプロセスでは意味がないので、中身を写して持つ。`,
        'decode_request_words が語を名前の付いた欄に分け、OWNER に Editor の pid を入れる。'],
      fns: fnsOf('greq', 'read', 'copyIn') },
    { title: '文字を写す', short: '文字', dur: 11, span: [G.strings.a, G.strings.b],
      text: () => [`S0 の ${title1.length} バイト「${title1}」を、Editor の窓口の S0 の箱（${nf(F('os.s0_cap'))} バイト）へ写す（${nfI(G.s0.n)} 命令）。S1 は長さ 0（${nfI(G.s1.n)} 命令）。`,
        '書類の S0 と S1 は、Editor の番地から、窓口の箱の番地に書き換わる。サーバが読むのはこの箱。'],
      fns: fnsOf('strings') },
    { title: '答えの置き場', short: '置き場', dur: 8, span: [G.stage.a, G.stage.b],
      text: () => [`stage_request_outputs は、答えを書く場所を窓口の箱に差し替える。SET_TEXT は値を返さないので、RESULT_OUT と RESULT_SIZE は 0 のまま（${nfI(G.stage.n)} 命令）。`,
        `TEXT_COPY のように答えのある要求なら、窓口の ${nf(F('os.result_cap'))} バイトの箱を渡し、返事のときに Editor へ写し戻す。サーバに Editor の番地は渡らない。`],
      fns: fnsOf('stage') },
    { title: '包んで列に並べる', short: '並べる', dur: 11, span: [G.submit.a, req.end],
      text: () => [`submit が書類を ${MSGW} 語の包みにする（15 語と、返事を入れる Editor の返事の列の番号）。ipc.send が全アプリ共通の要求の列（${SLOTS} 枠）の空きに入れる（${nfI(G.send.n)} 命令）。`,
        `notify_armed が SERVICE を待っていたコンポジタに知らせる（${nfI(G.notify.n)} 命令）。窓口は「返事待ち」の印を立て、Editor に 1（受け付けた）を返す。REQUEST 全体で ${nfI(req.end - req.at)} 命令。`],
      fns: fnsOf('submit') },
    { title: '返事はまだ。Editor は眠る', short: '眠る', dur: 11, span: [rep1.at, wait.end],
      text: () => [`Editor はすぐ REPLY を呼ぶ。返事の列は空なので、窓口は REPLY を待つ印を付けて 0 を返す（${nfI(rep1.end - rep1.at)} 命令）。`,
        `app_transport.wait_for が WAIT_NOTIFICATION を呼び、Editor は Blocked になる。スケジューラは動けるコンポジタに CPU を渡す（${nfI(FR.request.at + wait.switch[0])} 命令目）。`],
      fns: fnsOf('reply', 'treq') },
    { title: 'コンポジタは先に x を描く', short: '描く', dur: 10, span: [run.from, S.serve.a],
      text: () => [`コンポジタは、キーで先に変えた文字を描いて画面に出す（dom_render.render など、${nfI((run.swaps[0] ? run.swaps[0][0] : S.serve.a) - run.from)} 命令、フレーム 0）。題の要求はまだ列の中。`,
        `それからタイマーの仕事を見て、request_channel.serve に入る。CPU を受け取ってから ${nfI(S.serve.a - run.from)} 命令あと。`],
      fns: fnsOf('serve') },
    { title: '要求を運ぶ', short: '運ぶ', dur: 12, span: [S.serve.a, S.notify.b],
      text: () => [`serve が列から包みを 1 つ取り（${nfI(S.recv.n)} 命令）、空いたことを知らせ、欄に戻す。ui_protocol.handle は、Editor が窓 ${nodeId} の持ち主か確かめてから set_text を呼び、DOM の窓の題を「${title1}」にする（${nfI(S.setText.n)} 命令）。`,
        `答え 0（OK）を ${MSGW} 語の返事にして Editor の返事の列へ送り、notify_pid が Editor に REPLY を知らせる。Editor は Blocked から動けるに戻る。`],
      fns: fnsOf('serve', 'handle', 'setText') },
    { title: 'タイマーが CPU を Editor に返す', short: '戻る', dur: 10, span: [S.notify.b, tick.end],
      text: () => [`コンポジタは片付けをして、次の仕事の知らせを待って WFI で眠る。Editor は動けるが、CPU を渡すのは次のタイマー割り込み（${nfI(R.at + tick.at)} 命令目）。`,
        'この割り込みは、カーネルの映画「タイマー割り込み 1 回」で開いたもの。'],
      link: { href: `#at=${encodeURIComponent(P('kernel'))}&film=1`, label: 'カーネルの映画でこの割り込みを見る' } },
    { title: '返事を受け取る', short: '受け取る', dur: 11, span: [rep2.at, WT.b],
      text: () => [`起きた Editor が REPLY を呼ぶ。窓口は返事の列から ${MSGW} 語を取り（${nfI(P2.recv.n)} 命令）、返事待ちの印を下ろし、答えの 1 語を Editor のメモリへ写す（${nfI(P2.out.n)} 命令）。`,
        `app_transport.request が答え 0 を返し、Window_title が終わる。呼び出しから ${nfI(WT.b - WT.a)} 命令。そのうちカーネルの中は ${nfI(sumK)} 命令。`],
      fns: fnsOf('reply') },
    { title: '画面に出る', short: '画面', dur: 10, span: [WT.b, swapAt || WT.b],
      link: [{ href: 'learn-requests.html', label: '第 8 章「要求と返事」' }, { href: 'learn-screen.html', label: '第 9 章「画面」' }],
      text: () => [`DOM の題は変わったが、画面に出るのは次のフレーム。コンポジタが ${swapAt ? nfI(R.at + swapAt) + ' 命令目に' : ''}描いて出したフレーム 1 で、題が「${title1}」になった。`,
        `呼び出しから画面まで ${swapAt ? nfI(swapAt - WT.a) : '?'} 命令。下の行の場所（行と桁）の表示も、同じ道を 1 通の SET_TEXT で通った。`] },
  ];

  Object.assign(FONTS, {
    'rf-st': `650 13px ${FONT_SANS}`, 'rf-sub': `400 11.5px ${FONT_SANS}`, 'rf-k': `500 12.5px ${FONT_SANS}`, 'rf-v': `600 13px ${FONT_MONO}`,
    'rf-h': `650 15px ${FONT_SANS}`, 'rf-note': `400 13px ${FONT_SANS}`, 'rf-call': `500 13px ${FONT_MONO}`, 'rf-big': `700 20px ${FONT_SANS}`,
    'rf-ch': `600 15px ${FONT_MONO}`, 'rf-svc': `600 12px ${FONT_MONO}`, 'rf-bar': `600 11.5px ${FONT_MONO}`,
  });
  // the route through the hall, left to right, and the way back
  const STATIONS = [
    ['desk', 'Editor の机', 'アプリのメモリ'], ['door', 'OS_CALL の扉', 'syscall'], ['counter', '窓口', 'request_gateway'], ['queue', '要求の列', `${SLOTS} 枠`],
    ['server', 'サーバの机', 'コンポジタ'], ['dom', 'DOM', `窓 ${nodeId}`], ['screen', '画面', 'フレーム'],
  ];
  const SHORT = ['Editor', '扉', '窓口', '列', 'サーバ', 'DOM', '画面'];
  // where the form is in each step: [station from, station to]
  const ROUTE = [[0, 0], [0, 0], [0, 2], [2, 2], [2, 2], [2, 2], [2, 3], [3, 3], [3, 3], [3, 5], [5, 5], [5, 0], [5, 6]];
  const cpuAt = (i) => { const abs = R.at + i; const b = FR.bands.find(([a, c]) => abs >= a && abs < c); return b ? b[2] : null; };
  function hall(fk, g, A, m, u, ins) {
    const n = STATIONS.length, gap = Math.max(8, A.w * 0.012), bw = (A.w - gap * (n - 1)) / n, bh = A.h - 26;
    const xs = STATIONS.map((_, j) => A.x + j * (bw + gap));
    fk.rect(A.x - 6, A.y + bh - 4, A.w + 12, 12, 'rf-floor', 2, g);
    const who = cpuAt(ins);
    STATIONS.forEach(([key, label, sub], j) => {
      const x = xs[j], [s0, s1] = ROUTE[m], active = j === s0 || j === s1 || (j > Math.min(s0, s1) && j < Math.max(s0, s1));
      const kind = j === 0 ? 'app' : j <= 2 ? 'kern' : j <= 3 ? 'ring' : 'os';
      fk.rect(x, A.y, bw, bh, `rf-booth ${kind}${active ? ' on' : ''}`, 8, g);
      fk.rect(x, A.y, bw, 6, `rf-roof ${kind}`, 3, g);
      const tight = bw < 96;
      fk.text(x + (tight ? 6 : 10), A.y + 26, tight ? SHORT[j] : label, 'rf-st', { parent: g, max: bw - (tight ? 10 : 20) });
      if (!tight) fk.text(x + 10, A.y + 44, sub, 'rf-sub', { parent: g, max: bw - 20 });
      // the lamp: lit while the thread this station runs on has the CPU (the kernel's work here runs on the Editor's)
      const thread = j <= 2 ? R.thread : j <= 3 ? null : R.server;
      if (thread != null) { fk.circle(x + bw - (bw < 96 ? 9 : 14), A.y + (bw < 96 ? 44 : 22), bw < 96 ? 5 : 6, `rf-lamp${who === thread ? ' on' : ''}`, g); }
    });
    // the form: from one station to the next as the step plays
    const [s0, s1] = ROUTE[m], k = fk.span(u, 0.1, 0.8);
    const fx = fk.lerp(xs[s0] + bw / 2, xs[s1] + bw / 2, k), fy = A.y + bh - 30;
    if (!(m === 0)) {
      const env = m >= 6 && m <= 9, back = m === 11;
      fk.path(`M${fx - 18},${fy - 12} h30 l6,6 v18 h-36 Z`, `rf-paper${env ? ' env' : ''}${back ? ' back' : ''}`, g);
      fk.text(fx, fy + 4, env ? `${MSGW}語` : back ? '答え' : '書類', 'rf-tag', { parent: g, anchor: 'middle' });
    }
    fk.text(A.x, A.y + A.h - 2, `CPU を持っているのは：${who == null ? '—' : seatName(who)}`, 'rf-who', { parent: g });
    return { xs, bw };
  }
  // the two threads the request goes between, lane by lane: when each had the CPU, and what the kernel did for the
  // Editor (its four syscalls) and the server (the timer that interrupted it). The first 172,000 instructions in
  // full, then the long wait for the frame squeezed in at the end.
  function lanes(fk, g, A, ins) {
    const lab = clamp(A.w * 0.1, 62, 96), x0 = A.x + lab, cut = x0 + (A.w - lab) * 0.86, narrow = A.w < 600;
    const X = (i) => (i <= A1 ? x0 + ((i - A0) / (A1 - A0)) * (cut - x0) : cut + 10 + ((i - A1) / (A2 - A1)) * (A.x + A.w - cut - 10));
    const lh = (A.h - 44) / 2, ys = [A.y + 30, A.y + 30 + lh + 10];
    if (!narrow) fk.text(A.x, A.y + 4, '誰が CPU を持っていたか（呼び出しからの命令）', 'rf-h', { parent: g, size: 13 });
    fk.text(A.x + A.w, A.y + 4, `いま：呼び出しから ${nfI(ins - WT.a)} 命令`, 'rf-headt', { parent: g, anchor: 'end' });
    [[R.thread, 'Editor', 'app'], [R.server, 'コンポジタ', 'os']].forEach(([th, l, cls], j) => {
      const y = ys[j];
      fk.text(A.x, y + lh / 2 + 5, l, 'rf-k', { parent: g, max: lab - 8 });
      fk.rect(x0, y, A.x + A.w - x0, lh, 'rf-lane', 3, g);
      for (const [a2, b2, t2] of FR.bands) {
        if (t2 !== th) continue;
        const xa = X(clamp(a2 - R.at, A0, A2)), xb = X(clamp(b2 - R.at, A0, A2));
        if (xb - xa > 0.5) fk.rect(xa, y + 3, xb - xa, lh - 6, `rf-band ${cls}`, 2, g);
      }
    });
    // the kernel's turns: the Editor's syscalls, the timer on the server's lane
    const chip = (x, lane, l, k) => {
      const xa = X(x.at), xb = Math.max(xa + 3, X(x.end + 13)), y = ys[lane];
      fk.rect(xa, y + 1, xb - xa, lh - 2, `rf-kchip${ins >= x.at ? ' on' : ''}`, 2, g);
      if (k) fk.text(xa + (xb - xa) / 2, y - 3, l, 'rf-chipt', { parent: g, anchor: 'middle' });
    };
    chip(req, 0, '', false); chip(rep1, 0, '', false); chip(wait, 0, '', false); chip(rep2, 0, 'REPLY', true); chip(tick, 1, 'タイマー', true);
    fk.text(X(req.at), ys[0] - 3, 'REQUEST・REPLY・WAIT', 'rf-chipt', { parent: g });
    // the server's own: the frame with x, and the request carried out
    const sx = X(S.serve.a), sxb = X(S.notify.b);
    fk.rect(sx, ys[1] + 1, Math.max(3, sxb - sx), lh - 2, `rf-schip${ins >= S.serve.a ? ' on' : ''}`, 2, g);
    if (sxb - sx > 50) fk.text(sx + (sxb - sx) / 2, ys[1] + lh / 2 + 4, '運ぶ', `rf-chipin${ins >= S.serve.a ? ' on' : ''}`, { parent: g, anchor: 'middle' });
    for (const [i, f] of [...run.swaps, ...(swapAt ? [[swapAt, 1]] : [])]) {
      const xx = X(i);
      fk.line(xx, ys[1] - 2, xx, ys[1] + lh + 2, 'rf-swapline', g);
      fk.text(xx, ys[1] + lh + 13, `フレーム ${f}`, 'rf-chipt', { parent: g, anchor: xx > A.x + A.w - 40 ? 'end' : 'middle' });
    }
    fk.line(cut + 5, A.y + 18, cut + 5, A.y + A.h, 'rf-cut', g);
    fk.line(X(ins), A.y + 14, X(ins), ys[1] + lh + 2, 'rf-head', g);
  }
  // the 15-word form: each field's value as it stands at instruction ins (who wrote it is in the code: ui_request,
  // send_text, put_s0, then the counter's copy)
  function form(fk, g, A, ins, side) {
    const short = (A.h - 34) / 15 < 19;
    const rows = short ? ['DOMAIN', 'OP', 'OWNER', 'A0', 'S0', 'S0_LEN'] : names.slice(0, 15);
    const rh = Math.min(30, (A.h - 34 - (short ? 22 : 0)) / rows.length), z = clamp(rh / 26, 0.8, 1.15);
    if (short) fk.text(A.x + 12, A.y + 34 + rh * rows.length + 18, `ほかの ${15 - rows.length} 欄は 0 か空の文字`, 'rf-note', { parent: g, max: A.w - 24, size: 12 });
    fk.rect(A.x, A.y, A.w, 34 + rh * rows.length + (short ? 26 : 8), `rf-form${side === 'k' ? ' k' : ''}`, 4, g);
    fk.text(A.x + 12, A.y + 22, side === 'k' ? '窓口の写し（カーネル）' : 'Editor の書類（Editor のメモリ）', 'rf-h', { parent: g, max: A.w - 24, size: 14 * z });
    const made = ins >= ap('runtime.ui_request').b, a0 = ins >= ap('runtime.put_s0').a - 4, s0 = ins >= ap('runtime.put_s0').b;
    const copied = side !== 'k' ? 15 : Math.floor(clamp((ins - G.copyIn.a) / (G.copyIn.n || 1), 0, 1) * 15 + 1e-9);
    const owner = side === 'k' && ins >= G.read.b, strs = side === 'k' && ins >= G.strings.b;
    rows.forEach((nm, j) => {
      const y = A.y + 34 + j * rh, shown = side !== 'k' ? made : j < copied;
      let v = '';
      if (shown) {
        v = { DOMAIN: '1（UI）', OP: '1（SET_TEXT）', OWNER: owner ? 'Editor の pid' : '0', A0: a0 ? String(nodeId) : '0', S0: strs ? '窓口の S0 の箱' : s0 ? '題の文字の番地 →' : '"" の番地', S1: strs ? '窓口の S1 の箱' : '"" の番地', S0_LEN: s0 ? String(title1.length) : '0' }[nm] || '0';
      }
      const hot = (nm === 'A0' && a0 && !s0 && side !== 'k') || ((nm === 'S0' || nm === 'S0_LEN') && s0 && side !== 'k' && ins < OSC.a) || (nm === 'OWNER' && owner && ins < G.strings.a) || ((nm === 'S0' || nm === 'S1') && strs && ins < G.stage.a);
      fk.rect(A.x + 8, y, A.w - 16, rh - 3, `rf-cell${shown ? ' on' : ''}${hot ? ' hot' : ''}`, 2, g);
      fk.text(A.x + 16, y + rh / 2 + 4, nm, 'rf-k', { parent: g, size: 12 * z });
      fk.text(A.x + Math.min(150, A.w * 0.42), y + rh / 2 + 4, v, 'rf-v', { parent: g, max: A.w - Math.min(150, A.w * 0.42) - 20, size: 13 * z });
    });
    return { rh };
  }
  // characters as cells
  function chars(fk, g, x, y, w, str, upto, cls = 'rf-chcell') {
    const cw = Math.min(30, w / str.length);
    [...str].forEach((ch, j) => {
      const on = j < upto;
      fk.rect(x + j * cw, y, cw - 2, cw * 1.25, `${cls}${on ? ' on' : ''}`, 2, g);
      if (on) fk.text(x + j * cw + (cw - 2) / 2, y + cw * 0.85, ch === ' ' ? '␣' : ch, 'rf-ch', { parent: g, anchor: 'middle', size: Math.min(15, cw * 0.62) });
    });
    return cw;
  }
  function calls(fk, g, A, list, ins, base) {
    const lh = Math.min(24, A.h / Math.max(1, list.length));
    list.forEach((c, j) => {
      const y = A.y + j * lh + lh * 0.7, on = ins >= c.a, now = ins >= c.a && ins < c.b;
      fk.text(A.x + c.d * 12, y, `${c.d ? '└ ' : ''}${c.fn}`, `rf-call${now ? ' now' : on ? ' on' : ''}`, { parent: g, max: A.w * 0.7 - c.d * 12, size: Math.min(13, lh * 0.6) });
      fk.text(A.x + A.w, y, on ? `${nfI(c.b - c.a)} 命令` : '', 'rf-sub', { parent: g, anchor: 'end', size: Math.min(12, lh * 0.55) });
    });
    void base;
  }
  function steps(fk, g, x, y, w, list, ins, z = 1) {
    list.forEach(([c, l], j) => fk.text(x, y + j * 30 * z, `${ins >= c.b ? '●' : '○'} ${l}`, `rf-step${ins >= c.a ? ' on' : ''}`, { parent: g, max: w, size: 14.5 * z }));
  }

  function draw(fk, m, u) {
    const g = fk.g('rf');
    const pad = clamp(fk.w * 0.018, 12, 26), W2 = fk.w - 2 * pad;
    fk.rect(0, 0, fk.w, fk.h, 'rf-bg', 0, g);
    const mk = marks[m];
    const ins = mk.span ? Math.round(fk.lerp(mk.span[0], mk.span[1], u)) : WT.a;
    const hallH = clamp(fk.h * 0.17, 96, 150);
    const H = hall(fk, g, { x: pad, y: pad, w: W2, h: hallH }, m, u, ins);
    const tlH = clamp(fk.h * 0.17, 92, 140);
    const TL = { x: pad, y: fk.h - pad - tlH - 6, w: W2, h: tlH };
    lanes(fk, g, TL, ins);
    const M = { x: pad, y: pad + hallH + 26, w: W2, h: TL.y - 30 - (pad + hallH + 26) };
    const z = clamp(Math.min(M.w / 900, M.h / 420), 0.8, 1.4);
    const gm = fk.g('rf-main', g);
    void H;
    if (m === 0) {
      // the title bar before and after, as the screen showed them, and the three pieces retitle joins
      const before = pic('title-before.png'), after = pic('title-after.png');
      const iw = Math.min(M.w * 0.62, 960), ih = iw * (36 / 640);
      fk.text(M.x, M.y + 14, '前（x を打つ前の画面）', 'rf-h', { parent: gm, size: 14 * z });
      if (before) fk.image(before, M.x, M.y + 24, iw, ih, gm);
      fk.text(M.x, M.y + 24 + ih + 34, `後（フレーム 1）`, 'rf-h', { parent: gm, size: 14 * z });
      if (after) fk.image(after, M.x, M.y + 24 + ih + 44, iw, ih, gm, { opacity: fk.span(u, 0.3, 0.7) });
      const cx = M.x + iw + 40, cw2 = M.x + M.w - cx, cy = M.y + 10;
      if (cw2 > 240) {
        fk.text(cx, cy + 14, 'Editor.retitle（editor.dom.mln）', 'rf-h', { parent: gm, size: 14 * z });
        ['e.title.clear();', 'if (e.dirty) { e.title.append("*"); }', 'if (e.path.length == 0) { e.title.append("Untitled"); }', 'e.title.append(" - Editor");'].forEach((l, j) =>
          fk.text(cx, cy + 44 + j * 24 * z, l, 'rf-call on', { parent: gm, max: cw2, size: 12.5 * z }));
        const k2 = fk.span(u, 0.4, 0.9), joined = Math.round(k2 * title1.length);
        chars(fk, gm, cx, cy + 44 + 4 * 24 * z + 16, cw2, title1, joined);
      }
    } else if (m === 1 && M.w < 600) {
      form(fk, gm, { x: M.x, y: M.y, w: M.w, h: M.h }, ins, 'u');
    } else if (m === 3 && M.w < 600) {
      const k2 = clamp((ins - G.copyIn.a) / (G.copyIn.n || 1), 0, 1);
      fk.text(M.x, M.y + 14, `${Math.floor(k2 * 15 + 1e-9)} / 15 語を写した（copy_in ${nfI(Math.round(k2 * G.copyIn.n))} 命令）`, 'rf-h', { parent: gm, max: M.w, size: 13 });
      form(fk, gm, { x: M.x, y: M.y + 24, w: M.w, h: M.h - 24 }, ins, 'k');
    } else if (m === 1) {
      const fw = Math.min(460, M.w * 0.42);
      form(fk, gm, { x: M.x, y: M.y, w: fw, h: M.h }, ins, 'u');
      const cx = M.x + fw + 40, cw2 = M.x + M.w - cx;
      fk.text(cx, M.y + 14, 'Editor の中の呼び出し', 'rf-h', { parent: gm, size: 14 * z });
      const list = app.filter((c) => c.a <= OSC.a && c.fn !== 'app_transport.wait_for').map((c) => ({ ...c, b: Math.min(c.b, OSC.a + 2) }));
      calls(fk, gm, { x: cx, y: M.y + 26, w: cw2, h: Math.min(M.h * 0.6, list.length * 26) }, list, ins);
      const sy = M.y + 26 + Math.min(M.h * 0.6, list.length * 26) + 30;
      fk.text(cx, sy, 'Editor のメモリにある題の文字', 'rf-h', { parent: gm, size: 14 * z });
      chars(fk, gm, cx, sy + 12, cw2, title1, title1.length);
    } else if (m === 2) {
      // the slip handed through the door: four registers; then the router's board
      const rw = Math.min(330, M.w * 0.3), x0 = M.x;
      fk.text(x0, M.y + 14, 'syscall の時のレジスタ', 'rf-h', { parent: gm, size: 14 * z });
      [['r1', '10（OS_CALL）'], ['r5', '1（REQUEST）'], ['r6', '書類の番地（Editor の）'], ['r7', '答えの 1 語を書く番地']].forEach(([r, v], j) => {
        const y = M.y + 26 + j * 48 * z;
        fk.rect(x0, y, rw, 40 * z, `rf-reg${ins >= OSC.a + 1 ? ' on' : ''}`, 6, gm);
        fk.text(x0 + 12, y + 26 * z, r, 'rf-v', { parent: gm, size: 14 * z });
        fk.text(x0 + 52 * z, y + 26 * z, v, 'rf-k', { parent: gm, max: rw - 64 * z, size: 13 * z });
      });
      const sx = x0 + rw + 40, sw = M.x + M.w - sx;
      fk.text(sx, M.y + 14, '案内板（os_call_router.handle）：service の番号で行き先を選ぶ', 'rf-h', { parent: gm, max: sw, size: 14 * z });
      // the board as the recorded run had it (the services contract at the films' commit), else today's
      const svc = (F('films.os_services') || F('os.services') || []).slice(1), cols = sw > 560 ? 3 : 2, per = Math.ceil(svc.length / cols), lh = Math.min(26 * z, (M.h - 40) / per);
      const lit = ins >= G.router.a;
      svc.forEach((s2, j) => {
        const x = sx + Math.floor(j / per) * (sw / cols), y = M.y + 30 + (j % per) * lh, on = lit && s2 === 'REQUEST';
        fk.rect(x, y, sw / cols - 10, lh - 4, `rf-svcrow${on ? ' on' : ''}`, 3, gm);
        fk.text(x + 8, y + lh * 0.62, `${j + 1} ${s2}`, `rf-svc${on ? ' on' : ''}`, { parent: gm, max: sw / cols - 24, size: Math.min(12.5, lh * 0.55) });
      });
      steps(fk, gm, x0, M.y + 26 + 4 * 48 * z + 30, rw + 20, [[{ a: req.at, b: req.at + 352 }, 'Editor のレジスタを枠に積む'], [G.sysd, 'syscall.dispatch：r1・r5・r6 を読む'], [G.router, 'router：REQUEST → 窓口']], ins, z);
    } else if (m === 3) {
      const fw = Math.min(420, (M.w - 120) / 2);
      form(fk, gm, { x: M.x, y: M.y, w: fw, h: M.h }, ins, 'u');
      form(fk, gm, { x: M.x + fw + 120, y: M.y, w: fw, h: M.h }, ins, 'k');
      const k2 = clamp((ins - G.copyIn.a) / (G.copyIn.n || 1), 0, 1), n2 = Math.floor(k2 * 15 + 1e-9);
      const ax2 = M.x + fw + 10, ay = M.y + 60 + Math.min(n2, 14) * Math.min(30, (M.h - 34) / 15);
      if (k2 > 0 && k2 < 1) fk.arrow(ax2, ay, ax2 + 100, ay, 'rf-copy on', gm);
      fk.text(ax2 + 50, M.y + 40, `${n2} / 15 語`, 'rf-big', { parent: gm, anchor: 'middle', size: 18 * z });
      fk.text(ax2 + 50, M.y + 64, 'copy_in', 'rf-sub', { parent: gm, anchor: 'middle' });
      const nx = M.x + 2 * fw + 140, nw = M.x + M.w - nx;
      if (nw > 200) steps(fk, gm, nx, M.y + 30, nw, [[G.copyIn, `copy_in：Editor の表で引いて写す（${nfI(G.copyIn.n)} 命令）`], [kc(req, 'request_channel.decode_request_words'), '欄に分ける'], [{ a: G.read.b, b: G.read.b + 1 }, 'OWNER に Editor の pid']], ins, z);
    } else if (m === 4) {
      const k2 = clamp((ins - G.s0.a) / (G.s0.n || 1), 0, 1), n2 = Math.floor(k2 * title1.length + 1e-9);
      fk.text(M.x, M.y + 14, 'Editor のメモリ', 'rf-h', { parent: gm, size: 14 * z });
      const cw = chars(fk, gm, M.x, M.y + 26, Math.min(M.w * 0.7, 640), title1, title1.length);
      fk.text(M.x, M.y + 26 + cw * 1.25 + 46, `窓口の S0 の箱（${nf(F('os.s0_cap'))} バイトのうち、頭の 32）`, 'rf-h', { parent: gm, size: 14 * z });
      const tray = title1 + ' '.repeat(Math.max(0, 32 - title1.length));
      chars(fk, gm, M.x, M.y + 26 + cw * 1.25 + 58, Math.min(M.w * 0.9, 32 * 30), tray.slice(0, 32), n2, 'rf-chcell tray');
      fk.text(M.x, M.y + 26 + cw * 1.25 + 58 + 50 * z, `${n2} / ${title1.length} バイト　copy_in_view ${nfI(Math.round(k2 * G.s0.n))} 命令`, 'rf-big', { parent: gm, size: 18 * z });
      steps(fk, gm, M.x, M.y + 26 + cw * 1.25 + 58 + 96 * z, M.w, [[G.s0, `S0：${title1.length} バイトを写す（${nfI(G.s0.n)} 命令）`], [G.s1, `S1：長さ 0（${nfI(G.s1.n)} 命令）`], [{ a: G.strings.b - 1, b: G.strings.b }, '書類の S0・S1 を箱の番地に書き換える']], ins, z);
    } else if (m === 5) {
      fk.text(M.x, M.y + 14, '窓口の箱（Editor の窓口ひとつ分）', 'rf-h', { parent: gm, size: 14 * z });
      const boxes = [['S0', F('os.s0_cap'), '題の文字 18 バイト', true], ['S1', F('os.s1_cap'), '空', false], ['結果', F('os.result_cap'), 'SET_TEXT では使わない', false], ['書き出し', F('os.out_cap'), 'TEXT_COPY だけが使う', false]];
      const bw = (M.w - 3 * 20) / 4;
      boxes.forEach(([nm, cap, say, used], j) => {
        const x = M.x + j * (bw + 20), hh2 = Math.min(160 * z, 40 + Math.sqrt(cap) * 3 * z);
        fk.rect(x, M.y + 30, bw, hh2, `rf-tray${used ? ' on' : ''}`, 6, gm);
        fk.text(x + 12, M.y + 54, `${nm}（${nf(cap)} バイト）`, 'rf-k', { parent: gm, max: bw - 24, size: 13.5 * z });
        fk.text(x + 12, M.y + 78, say, 'rf-note', { parent: gm, max: bw - 24, size: 12.5 * z });
      });
      fk.text(M.x, M.y + 30 + 180 * z + 30, 'RESULT_OUT = 0　RESULT_SIZE = 0：サーバは Editor の番地に書けない', 'rf-big', { parent: gm, max: M.w, size: 17 * z, opacity: fk.span(u, 0.3, 0.8) });
    } else if (m === 6) {
      // the envelope of MSGW words, then the queue's ring of SLOTS
      const ew = Math.min(M.w * 0.48, 560), cell = ew / 6, enc = clamp((ins - G.encode.a) / (G.encode.n || 1), 0, 1);
      fk.text(M.x, M.y + 14, `包み（${MSGW} 語）`, 'rf-h', { parent: gm, size: 14 * z });
      const labels = [...names.slice(0, 15), 'REPLY_CHANNEL', ...Array(Math.max(0, MSGW - 16)).fill('0')];
      labels.forEach((l, j) => {
        const x = M.x + (j % 6) * cell, y = M.y + 26 + Math.floor(j / 6) * 40 * z, on = j < Math.floor(enc * MSGW + 1e-9) || ins >= G.encode.b;
        fk.rect(x, y, cell - 4, 34 * z, `rf-cell${on ? ' on' : ''}${l === 'REPLY_CHANNEL' && on ? ' hot' : ''}`, 2, gm);
        fk.text(x + 6, y + 21 * z, l === '0' ? '' : l, 'rf-k', { parent: gm, max: cell - 12, size: 11 * z });
      });
      const rx = M.x + ew + 70, rcx = rx + Math.min(150, (M.x + M.w - rx) / 2) , rcy = M.y + 30 + Math.min(150, M.h / 2), rr = Math.min(130, (M.x + M.w - rx) / 2 - 10, M.h / 2 - 20);
      fk.text(rx, M.y + 14, `要求の列（全アプリで 1 本、${SLOTS} 枠）`, 'rf-h', { parent: gm, size: 14 * z });
      for (let j = 0; j < SLOTS; j++) {
        const a = (j / SLOTS) * Math.PI * 2 - Math.PI / 2, on = j === 0 && ins >= G.send.b;
        fk.circle(rcx + Math.cos(a) * rr, rcy + Math.sin(a) * rr, Math.max(4, rr * 0.09), `rf-slot${on ? ' on' : ''}`, gm);
      }
      fk.text(rcx, rcy + 6, ins >= G.send.b ? '1 通並んだ' : '', 'rf-big', { parent: gm, anchor: 'middle', size: 16 * z });
      steps(fk, gm, M.x, M.y + 26 + 4 * 40 * z + 30, ew, [[G.encode, `encode：${MSGW} 語に包む（${nfI(G.encode.n)} 命令）`], [G.send, `ipc.send：列に入れる（${nfI(G.send.n)} 命令）`], [G.notify, `notify_armed：コンポジタに SERVICE（${nfI(G.notify.n)} 命令）`], [{ a: req.end - 300, b: req.end }, 'Editor に 1（受け付けた）を返す']], ins, z);
    } else if (m === 7) {
      fk.text(M.x, M.y + 14, 'Editor の返事の列', 'rf-h', { parent: gm, size: 14 * z });
      const qw = Math.min(M.w * 0.45, 520);
      for (let j = 0; j < 8; j++) fk.rect(M.x + j * (qw / 8), M.y + 26, qw / 8 - 4, 40 * z, 'rf-slot2', 3, gm);
      fk.text(M.x, M.y + 26 + 40 * z + 26, '空：REPLY は 0 を返す', 'rf-big', { parent: gm, size: 17 * z, opacity: ins >= rep1.at + 2895 ? 1 : 0.3 });
      const sx = M.x + qw + 60, sw = M.x + M.w - sx;
      steps(fk, gm, sx, M.y + 30, sw, [[{ a: rep1.at, b: rep1.end }, `REPLY：返事の列は空（${nfI(rep1.end - rep1.at)} 命令）`], [ap('app_transport.wait_for'), 'wait_for：WAIT_NOTIFICATION を呼ぶ'], [{ a: wait.at, b: wait.switch[0] }, 'Editor は Blocked（REPLY を待つ）'], [{ a: wait.switch[0], b: wait.end }, 'CPU はコンポジタへ']], ins, z);
      const sleeping = ins >= wait.switch[0];
      fk.text(sx, M.y + 30 + 4 * 30 * z + 40, sleeping ? 'Editor：Blocked　コンポジタ：実行中' : 'Editor：実行中', 'rf-big', { parent: gm, max: sw, size: 17 * z });
    } else if (m === 8) {
      // what the server did first: the frame with x
      fk.text(M.x, M.y + 14, `コンポジタが CPU を持っていた間（${nfI(run.from)} 〜 ${nfI(S.serve.a)}）の、長い呼び出し`, 'rf-h', { parent: gm, max: M.w, size: 14 * z });
      const X = (i) => M.x + ((i - run.from) / (S.serve.a + 200 - run.from)) * M.w;
      const top = run.calls.filter((c) => c[1] === 0 && c[2] < S.serve.a);
      const bh = Math.min(48 * z, M.h * 0.2), by = M.y + 40;
      top.forEach(([fn, , a, b]) => {
        const x0 = X(a), x1 = Math.max(x0 + 2, X(b)), on = ins >= a;
        fk.rect(x0, by, x1 - x0, bh, `rf-runbar${on ? ' on' : ''}`, 3, gm);
        if (x1 - x0 > 70) fk.text(x0 + 6, by + bh / 2 + 4, fn.replace(/^dom_render\./, ''), 'rf-bar', { parent: gm, max: x1 - x0 - 10 });
      });
      for (const [i] of run.swaps) { fk.line(X(i), by - 8, X(i), by + bh + 30, 'rf-swapline', gm); fk.text(X(i), by + bh + 46, 'フレーム 0：x が画面に出る', 'rf-k', { parent: gm, anchor: X(i) > M.x + M.w - 200 ? 'end' : 'middle' }); }
      fk.line(X(ins), by - 12, X(ins), by + bh + 8, 'rf-head', gm);
      const big = top.reduce((a, c) => (c[3] - c[2] > a[3] - a[2] ? c : a), top[0] || ['', 0, 0, 0]);
      fk.text(M.x, by + bh + 90, `いちばん長いのは ${big[0]}（${nfI(big[3] - big[2])} 命令）：変わった所を描き直す`, 'rf-note', { parent: gm, max: M.w, size: 14 * z });
      fk.text(M.x, by + bh + 118, '題の要求は、そのあいだ要求の列で待っている', 'rf-note', { parent: gm, max: M.w, size: 14 * z });
    } else if (m === 9) {
      // the request carried out: off the ring, onto the node, the answer back
      const cw = (M.w - 60) / 3;
      const col = (j) => M.x + j * (cw + 30);
      fk.text(col(0), M.y + 14, '列から取る', 'rf-h', { parent: gm, size: 14 * z });
      steps(fk, gm, col(0), M.y + 44, cw, [[S.recv, `ipc.recv：包みを取る（${nfI(S.recv.n)}）`], [S.space, `空いたと知らせる（${nfI(S.space.n)}）`], [S.decode, '欄に戻す']], ins, z);
      fk.text(col(1), M.y + 14, `DOM の窓 ${nodeId}`, 'rf-h', { parent: gm, size: 14 * z });
      const set = ins >= S.setText.b - 100;
      fk.rect(col(1), M.y + 30, cw, 120 * z, `rf-node${set ? ' on' : ''}`, 8, gm);
      fk.text(col(1) + 14, M.y + 58 * z, `<Window id=${nodeId}>`, 'rf-v', { parent: gm, size: 13 * z });
      fk.text(col(1) + 14, M.y + 88 * z, 'title =', 'rf-k', { parent: gm, size: 13 * z });
      fk.text(col(1) + 14, M.y + 116 * z, `"${set ? title1 : title0}"`, `rf-v${set ? ' hot' : ''}`, { parent: gm, max: cw - 28, size: 15 * z });
      steps(fk, gm, col(1), M.y + 30 + 120 * z + 34, cw, [[S.handle, 'handle：窓の持ち主を確かめる'], [S.setText, `set_text（${nfI(S.setText.n)} 命令）`]], ins, z);
      fk.text(col(2), M.y + 14, '答えを返す', 'rf-h', { parent: gm, size: 14 * z });
      steps(fk, gm, col(2), M.y + 44, cw, [[S.send, `答え 0（OK）を返事の列へ（${nfI(S.send.n)}）`], [S.notify, `notify_pid：Editor に REPLY（${nfI(S.notify.n)}）`]], ins, z);
      fk.text(col(2), M.y + 44 + 2 * 30 * z + 30, ins >= S.notify.b ? 'Editor：Blocked → 動ける' : '', 'rf-big', { parent: gm, max: cw, size: 16 * z });
    } else if (m === 10) {
      const X = (i) => M.x + ((i - S.notify.b) / (tick.end - S.notify.b)) * M.w;
      fk.text(M.x, M.y + 14, 'コンポジタが片付けて眠り、タイマーが鳴る', 'rf-h', { parent: gm, size: 14 * z });
      const by = M.y + 40, bh = 46 * z;
      run.calls.filter((c) => c[1] === 0 && c[2] >= S.notify.b - 200).forEach(([fn, , a, b]) => {
        const x0 = X(Math.max(a, S.notify.b)), x1 = Math.max(x0 + 2, X(Math.min(b, tick.at)));
        fk.rect(x0, by, x1 - x0, bh, `rf-runbar${ins >= a ? ' on' : ''}`, 3, gm);
        if (x1 - x0 > 70) fk.text(x0 + 6, by + bh / 2 + 4, fn, 'rf-bar', { parent: gm, max: x1 - x0 - 10 });
      });
      fk.rect(X(tick.at), by - 6, X(tick.end) - X(tick.at), bh + 12, `rf-tickbox${ins >= tick.at ? ' on' : ''}`, 3, gm);
      fk.text(X(tick.at) + 4, by + bh + 30, `タイマー（${nfI(tick.end - tick.at + 13)} 命令）→ Editor へ`, 'rf-k', { parent: gm, max: M.x + M.w - X(tick.at) });
      fk.line(X(ins), by - 12, X(ins), by + bh + 8, 'rf-head', gm);
    } else if (m === 11) {
      const qw = Math.min(M.w * 0.42, 500);
      fk.text(M.x, M.y + 14, 'Editor の返事の列', 'rf-h', { parent: gm, size: 14 * z });
      for (let j = 0; j < 8; j++) fk.rect(M.x + j * (qw / 8), M.y + 26, qw / 8 - 4, 40 * z, `rf-slot2${j === 0 && ins < P2.recv.b ? ' on' : ''}`, 3, gm);
      fk.text(M.x, M.y + 26 + 40 * z + 30, ins >= P2.out.b ? 'Editor の r[0] = 0（OK）' : '', 'rf-big', { parent: gm, size: 18 * z });
      const sx = M.x + qw + 60, sw = M.x + M.w - sx;
      steps(fk, gm, sx, M.y + 30, sw, [[P2.recv, `ipc.recv：返事を取る（${nfI(P2.recv.n)}）`], [P2.notify, `返事待ちを下ろし、次の要求を許す（${nfI(P2.notify.n)}）`], [P2.out, `copy_out：答えの 1 語を Editor へ（${nfI(P2.out.n)}）`], [{ a: WT.b - 20, b: WT.b }, 'Window_title が終わる']], ins, z);
    } else if (m === 12) {
      const after = pic('title-after.png');
      const iw = Math.min(M.w, 1100), ih = iw * (36 / 640);
      fk.text(M.x, M.y + 14, `フレーム 1（${swapAt ? nfI(R.at + swapAt) : '?'} 命令目）の題`, 'rf-h', { parent: gm, size: 14 * z });
      if (after) fk.image(after, M.x, M.y + 26, iw, ih, gm);
      const y2 = M.y + 26 + ih + 50, cols = [['呼び出しから画面まで', swapAt ? `${nfI(swapAt - WT.a)} 命令` : '?'], ['返事まで', `${nfI(WT.b - WT.a)} 命令`], ['カーネルの中（4 回）', `${nfI(sumK)} 命令`], ['サーバの仕事', `${nfI(S.notify.b - S.recv.a)} 命令`]];
      const cw = (M.w - 3 * 20) / 4;
      cols.forEach(([l, v], j) => {
        fk.rect(M.x + j * (cw + 20), y2, cw, 90 * z, 'rf-tile', 8, gm);
        fk.text(M.x + j * (cw + 20) + 14, y2 + 30 * z, l, 'rf-k', { parent: gm, max: cw - 28, size: 13 * z });
        fk.text(M.x + j * (cw + 20) + 14, y2 + 66 * z, v, 'rf-big', { parent: gm, max: cw - 28, size: 22 * z });
      });
    }
  }

  def.film = {
    title: '要求 1 通',
    marks,
    draw,
    css: `
      .rf-bg { fill: var(--paper-warm); }
      .rf-floor { fill: color-mix(in srgb, var(--wood) 55%, var(--paper-warm)); }
      .rf-booth { fill: var(--surface); stroke: color-mix(in srgb, var(--wood-2) 45%, var(--border)); stroke-width: 1.2; }
      .rf-booth.on { stroke: var(--accent); stroke-width: 2.2; }
      .rf-roof.app { fill: var(--l-app); } .rf-roof.kern { fill: var(--l-kernel); } .rf-roof.ring { fill: var(--l-kernel); } .rf-roof.os { fill: var(--l-os); }
      .rf-st { font: 650 13px var(--font-sans); fill: var(--text); } .rf-sub { font: 400 11.5px var(--font-sans); fill: var(--text-2); font-variant-numeric: tabular-nums; }
      .rf-lamp { fill: var(--border-strong); } .rf-lamp.on { fill: var(--lamp); stroke: color-mix(in srgb, var(--lamp) 50%, transparent); stroke-width: 4; }
      .rf-paper { fill: var(--receipt); stroke: var(--text-2); stroke-width: 1.2; } .rf-paper.env { fill: var(--kraft); } .rf-paper.back { fill: color-mix(in srgb, var(--led) 30%, var(--receipt)); }
      .rf-tag { font: 700 10.5px var(--font-sans); fill: var(--text); }
      .rf-who { font: 600 12px var(--font-sans); fill: var(--text-2); }
      .rf-band.app { fill: var(--l-app); } .rf-band.os { fill: var(--l-os); } .rf-band.idle { fill: var(--border-strong); }
      .rf-cut { stroke: var(--text-3); stroke-width: 2; stroke-dasharray: 3 3; }
      .rf-tick { stroke: var(--text-2); stroke-width: 1.2; } .rf-tick.t { stroke: var(--lamp); stroke-width: 2.5; }
      .rf-swap { fill: var(--led); }
      .rf-head { stroke: var(--accent); stroke-width: 2; } .rf-headt { font: 700 12px var(--font-sans); fill: var(--accent); font-variant-numeric: tabular-nums; }
      .rf-h { font: 650 15px var(--font-sans); fill: var(--text); }
      .rf-form { fill: var(--receipt); stroke: color-mix(in srgb, var(--text-2) 50%, transparent); } .rf-form.k { fill: color-mix(in srgb, var(--l-kernel) 7%, var(--receipt)); }
      .rf-cell { fill: color-mix(in srgb, var(--text) 4%, transparent); stroke: color-mix(in srgb, var(--text) 10%, transparent); }
      .rf-cell.on { fill: var(--surface); } .rf-cell.hot { fill: color-mix(in srgb, var(--lamp) 28%, var(--surface)); stroke: var(--lamp); }
      .rf-k { font: 500 12.5px var(--font-sans); fill: var(--text-2); } .rf-v { font: 600 13px var(--font-mono); fill: var(--text); } .rf-v.hot { fill: var(--accent); }
      .rf-call { font: 500 13px var(--font-mono); fill: var(--text-3); } .rf-call.on { fill: var(--text-2); } .rf-call.now { fill: var(--accent); font-weight: 700; }
      .rf-chcell { fill: color-mix(in srgb, var(--text) 5%, transparent); stroke: color-mix(in srgb, var(--text) 12%, transparent); }
      .rf-chcell.on { fill: var(--surface); stroke: var(--text-2); } .rf-chcell.tray { fill: color-mix(in srgb, var(--l-kernel) 6%, transparent); } .rf-chcell.tray.on { fill: color-mix(in srgb, var(--l-kernel) 18%, var(--surface)); }
      .rf-ch { font: 600 15px var(--font-mono); fill: var(--text); }
      .rf-big { font: 700 20px var(--font-sans); fill: var(--text); font-variant-numeric: tabular-nums; }
      .rf-note { font: 400 13px var(--font-sans); fill: var(--text-2); }
      .rf-step { font: 500 14.5px var(--font-sans); fill: var(--text-3); } .rf-step.on { fill: var(--text); }
      .rf-reg { fill: var(--surface); stroke: var(--border-strong); } .rf-reg.on { stroke: var(--accent); stroke-width: 2; }
      .rf-svcrow { fill: var(--surface); stroke: var(--border); } .rf-svcrow.on { fill: color-mix(in srgb, var(--accent) 14%, var(--surface)); stroke: var(--accent); stroke-width: 2; }
      .rf-svc { font: 600 12px var(--font-mono); fill: var(--text-2); } .rf-svc.on { fill: var(--accent); }
      .rf-copy { stroke: var(--accent); stroke-width: 3; } .rf-copy.head { fill: var(--accent); stroke: none; }
      .rf-tray { fill: var(--surface); stroke: var(--border-strong); } .rf-tray.on { stroke: var(--accent); stroke-width: 2; }
      .rf-slot { fill: var(--surface); stroke: var(--text-3); } .rf-slot.on { fill: var(--kraft); stroke: var(--wood-2); stroke-width: 2; }
      .rf-slot2 { fill: var(--surface); stroke: var(--border-strong); } .rf-slot2.on { fill: color-mix(in srgb, var(--led) 35%, var(--surface)); stroke: var(--led); }
      .rf-runbar { fill: color-mix(in srgb, var(--l-os) 30%, var(--surface)); stroke: var(--l-os); } .rf-runbar.on { fill: color-mix(in srgb, var(--l-os) 60%, var(--surface)); }
      .rf-bar { font: 600 11.5px var(--font-mono); fill: var(--text); }
      .rf-swapline { stroke: var(--led); stroke-width: 2.5; }
      .rf-node { fill: var(--surface); stroke: var(--border-strong); } .rf-node.on { stroke: var(--accent); stroke-width: 2; }
      .rf-tickbox { fill: color-mix(in srgb, var(--lamp) 20%, transparent); stroke: var(--lamp); } .rf-tickbox.on { fill: color-mix(in srgb, var(--lamp) 45%, transparent); }
      .rf-tile { fill: var(--surface); stroke: var(--border); }
      .rf-lane { fill: color-mix(in srgb, var(--text) 4%, transparent); }
      .rf-kchip { fill: color-mix(in srgb, var(--l-kernel) 45%, var(--surface)); stroke: var(--l-kernel); } .rf-kchip.on { fill: var(--l-kernel); }
      .rf-schip { fill: color-mix(in srgb, var(--accent) 25%, var(--surface)); stroke: var(--accent); } .rf-schip.on { fill: var(--accent); }
      .rf-chipt { font: 600 11px var(--font-sans); fill: var(--text-2); }
      .rf-chipin { font: 700 11px var(--font-sans); fill: var(--accent); } .rf-chipin.on { fill: var(--accent-text); }
    `,
  };
})();

// ---- MyLangCompiler: one line of count.mln, down through every form the tools give it. The place is drawn as an
// X-ray of the line; its film is the lightbox: the line's characters, cut into tokens, hung on the tree, put
// through the rewrites, printed as instructions, and set as bits in words at their addresses. The line is the one
// picked on the map (line 10 when none is).
(() => {
  const def = SCENES.get(P('mlc')), C = DATA.extras.compile;
  if (!def || !C || !C.lines || !C.lines.length) return;
  const lineOf = () => mlcLine(STATE[P('mlc')] || {});
  const passes = F('mlc.passes') || [];
  const fileLines = (() => { const out = []; for (const l of C.lines) out.push([l.line, l.text]); return out; })();
  const main = C.layout && C.layout.main, base = C.layout && C.layout.base;
  const allWords = C.lines.flatMap((l) => l.words.map((w) => ({ line: l.line, asm: w[0], a: w[3], w: w[2], o: w[5], fix: w[4] })));
  const kindOf = (k, txt) => (k === 'IDENTIFIER' ? 'id' : k === 'NUMBER' || k === 'STRING' || k === 'STRING_LITERAL' ? 'lit' : /^[A-Za-z_]\w*$/.test(txt) ? 'kw' : 'pun');
  const KIND_SAY = { id: '名前', lit: '値', kw: '予約語', pun: '記号' };
  // where each token sits in the line: found left to right
  const spans = (L) => { let at = 0; return L.tokens.map(([k, txt]) => { const i = L.text.indexOf(txt, at); const s = i < 0 ? at : i; at = s + txt.length; return { k, txt, s, e: at, cls: kindOf(k, txt) }; }); };
  // a tree line and the token it names, by what both say
  const tokFor = (label, toks) => {
    const v = label.includes(': ') ? label.split(': ').slice(1).join(': ') : null;
    const OPS = { ADD: '+', SUB: '-', MUL: '*', DIV: '/', LTE: '<=', LT: '<', GT: '>', GTE: '>=', EQ: '==', NE: '!=' };
    if (v != null) { const want = OPS[v] || v; return toks.findIndex((t) => t.txt === want); }
    const kw = { While: 'while', Return: 'return', Assign: '=' }[label];
    return kw ? toks.findIndex((t) => t.txt === kw) : -1;
  };
  const marks = [
    { title: 'count.mln の 1 行', short: '1 行', dur: 9,
      text: () => { const L = lineOf(); return [`count.mln の main（${C.lines.length} 行）を、mlc がアセンブリ（.masm）に訳し、myas が機械語の語にする。その中の ${L.line} 行目「${L.text.trim()}」を追う。`,
        '行は地図の X 線で選べる。選んでから再生すると、その行で動く。']; } },
    { title: '文字を読む', short: '文字', dur: 9,
      text: () => { const L = lineOf(); return [`mlc が読むのは文字の並び。${L.line} 行目は ${L.text.length} 文字で、頭の ${L.text.length - L.text.trimStart().length} 文字は字下げの空白。`, '字句解析（lexer）が左から 1 文字ずつ見ていく。']; },
      fns: () => [MLC('frontend', 'lexer', 'lexer.c', 'lexer_next_token')].filter((x) => byId.has(x)) },
    { title: 'トークンに切る', short: 'トークン', dur: 11,
      text: () => { const L = lineOf(), t = spans(L); return [`lexer は文字をトークンに切り、種類を付ける。この行は ${t.length} 個：${t.map((x) => `「${x.txt}」${KIND_SAY[x.cls]}`).join('、')}。空白は捨てる。`,
        `種類は ${nf(F('mlc.tokens'))} 通りある。色は種類（名前・値・予約語・記号）。`]; },
      fns: () => [MLC('frontend', 'lexer', 'lexer.c', 'lexer_next_token'), MLC('frontend', 'lexer', 'lexer.c', 'isReservedWord')].filter((x) => byId.has(x)) },
    { title: '木を組む', short: '木', dur: 11,
      text: () => { const L = lineOf(); return [`構文解析（parser）がトークンを文法に当てはめ、節の木にする。${mlcKind(L).name}なので、根は ${(L.tree[0] || [])[1] || '?'}。`,
        `段の深さは mlc の木の書き出し（count_ast.txt）のまま。トークンを持つ節だけを出している。節の種類は ${nf(F('mlc.ast'))} 通り。`]; },
      fns: () => { const k = mlcKind(lineOf()); return [MLC('frontend', 'pipeline', 'frontend_pipeline.c', 'parse_program'), k.parse].filter((x) => x && byId.has(x)); } },
    { title: '書き換えて、確かめる', short: '検査', dur: 10,
      text: () => [`lower_program が木を ${passes.length} 段で書き換える（印字が知らない書き方を、ふつうの関数と呼び出しに直す）：${passes.join('、')}。`,
        'そのあと semantic が型と名前と借用を確かめる。誤りがあれば、ここで E と W の番号付きで止まる。この行は通る。'],
      fns: () => { const k = mlcKind(lineOf()); return [MLC('frontend', 'pipeline', 'frontend_pipeline.c', 'lower_program'), k.check].filter((x) => x && byId.has(x)); } },
    { title: '命令にする', short: '命令', dur: 12,
      text: () => { const L = lineOf(); return L.masm.length ? [`code generator が木をたどり、.masm の命令を ${L.masm.length} 個書く。ローカル変数は bp からの場所に置き、式はレジスタとスタックで計算する。`, '右の文は、その命令を CPU が実行したときに起きること。']
        : [`この行には .masm の命令が付いていない。${L.line} 行目の分は、.loc が前の行に付いたまま書かれている（count.mln の呼び出しの行に .loc が無い）。`]; },
      fns: () => { const k = mlcKind(lineOf()); return [MLC('backend/codegen', 'codegen_stmt.c', 'gen_stmt'), k.gen].filter((x) => x && byId.has(x)); } },
    { title: '語にする', short: '語', dur: 12,
      text: () => { const L = lineOf(); return L.words.length ? [`myas が命令を 1 つずつ 32 ビットの語にする。上 6 ビットが命令の種類、続く 5 ビットずつがレジスタ、残りが即値。`,
        `${L.words.length} 語が count.mbin の ${hex8(L.words[0][3])} から並ぶ。`] : ['この行には語が無い。']; } },
    { title: '穴を埋め、全部を並べる', short: '全体', dur: 12,
      link: [{ href: 'learn-compiler.html', label: '第 11 章「コンパイラ」' }, { href: 'learn-build.html', label: '第 12 章「組み立てと読み込み」' }],
      text: () => { const L = lineOf(), fx = L.words.filter((w) => w[4] && w[2] !== w[5]); return [fx.length ? `この行の ${fx.length} 語には、ほかのファイルの番地が入る穴があり、mllinker が埋めた（${fx.map((w) => w[0]).join('、')}）。` : 'この行の語には、mllinker が埋める穴は無い（飛び先は myas が決めた）。',
        `ほかの行も同じ道を通り、main は ${main ? nfI((main[1] - main[0]) / 4) : '?'} 語（${main ? hex8(main[0]) : ''} から）になる。`]; } },
  ];
  Object.assign(FONTS, { 'mf-ch': `600 18px ${FONT_MONO}`, 'mf-tok': `700 14px ${FONT_MONO}`, 'mf-node': `600 14px ${FONT_MONO}`, 'mf-asm': `600 14px ${FONT_MONO}`,
    'mf-gloss': `400 13px ${FONT_SANS}`, 'mf-h': `650 14px ${FONT_SANS}`, 'mf-src': `500 13px ${FONT_MONO}`, 'mf-k': `500 12px ${FONT_SANS}`, 'mf-bit': `600 10px ${FONT_MONO}` });
  // the layers, top to bottom, each one appearing when its step comes
  function draw(fk, m, u) {
    const g = fk.g('mf'), L = lineOf(), toks = spans(L), locals = mlcLocals();
    const pad = clamp(fk.w * 0.02, 12, 28), W2 = fk.w - 2 * pad;
    fk.rect(0, 0, fk.w, fk.h, 'mf-bg', 0, g);
    // the rows of the lightbox, sized to the stage
    const rows = { src: 0.0, ch: 0.2, tok: 0.31, tree: 0.43, pass: 0.6, asm: 0.0, word: 0.0 };
    void rows;
    if (m === 0) {
      // the function's source, the line lit
      const lh = Math.min(30, (fk.h - 2 * pad - 30) / fileLines.length), z = clamp(lh / 24, 0.8, 1.3);
      fk.text(pad, pad + 14, `${C.source}（main）`, 'mf-h', { parent: g, size: 14 * z });
      fileLines.forEach(([n, text], j) => {
        const y = pad + 30 + j * lh, on = n === L.line;
        if (on) fk.rect(pad, y, W2, lh, 'mf-srcon', 3, g, { opacity: fk.span(u, 0.1, 0.5) });
        fk.text(pad + 8, y + lh * 0.68, String(n), 'mf-no', { parent: g, size: 12 * z });
        fk.text(pad + 50 * z, y + lh * 0.68, text, `mf-src${on ? ' on' : ''}`, { parent: g, size: 14 * z });
      });
      return;
    }
    // the rows share the height: characters, tokens, then the tree beside the instructions, then the words
    const cw = Math.min(64, W2 / Math.max(14, L.text.length)), chY = pad + 30, chH = cw * 1.25;
    const zc = clamp(cw / 40, 0.85, 1.5);
    // 1. the characters, the lexer's eye moving over them
    fk.text(pad, pad + 16, `${L.line} 行目の文字（${L.text.length} 文字）`, 'mf-h', { parent: g, size: 14 * zc });
    const look = m === 1 ? Math.floor(fk.span(u, 0, 0.9) * L.text.length) : L.text.length;
    [...L.text].forEach((ch, j) => {
      const x = pad + j * cw, tk = toks.find((t2) => j >= t2.s && j < t2.e), cut = m >= 2 && tk;
      fk.rect(x, chY, cw - 3, chH, `mf-chcell${j < look ? ' on' : ''}${cut ? ` k-${tk.cls}` : ''}${m >= 2 && !tk ? ' gone' : ''}`, 4, g);
      fk.text(x + (cw - 3) / 2, chY + chH * 0.68, ch === ' ' ? '·' : ch, `mf-ch${ch === ' ' ? ' sp' : ''}`, { parent: g, anchor: 'middle', size: Math.min(30, cw * 0.58) });
    });
    if (m === 1) fk.rect(pad + look * cw - 2, chY - 8, 4, chH + 16, 'mf-eye', 1, g);
    if (m < 2) return;
    // 2. the tokens, under the characters they were cut from
    const tkY = chY + chH + 44 * zc, tkH = 40 * zc;
    fk.text(pad, tkY - 14, `トークン ${toks.length} 個（空白は捨てる）`, 'mf-h', { parent: g, size: 14 * zc });
    const shownT = m === 2 ? Math.ceil(fk.span(u, 0, 0.85) * toks.length) : toks.length;
    toks.forEach((t2, j) => {
      if (j >= shownT) return;
      const x = pad + t2.s * cw, w = Math.max(cw * (t2.e - t2.s) - 3, fk.width(t2.txt, 'mf-tok', 16 * zc) + 16);
      fk.path(`M${pad + t2.s * cw + 3},${chY + chH + 2} L${x + 6},${tkY} M${pad + t2.e * cw - 6},${chY + chH + 2} L${x + w - 6},${tkY}`, 'mf-cutline', g);
      fk.rect(x, tkY, w, tkH, `mf-tok k-${t2.cls}`, 6, g);
      fk.text(x + 8, tkY + tkH * 0.64, t2.txt, 'mf-tok', { parent: g, size: 16 * zc });
      if (fk.width(t2.k, 'mf-kind', 11 * zc) < w + 4) fk.text(x + 2, tkY + tkH + 15 * zc, t2.k, 'mf-kind', { parent: g, size: 11 * zc });
    });
    if (m < 3) return;
    if (m === 7) return whole(fk, g, L, tkY + tkH + 60 * zc, pad, W2, zc, u);
    // a narrow stage has no room for the tree and the instructions above the words: the words come up under the tokens
    if (m === 6 && W2 < 620) return whole(fk, g, L, tkY + tkH + 60 * zc, pad, W2, zc, u, { grid: false });
    // 3. the tree, as mlc writes it: one node a row, indented by its depth
    const trY = tkY + tkH + 56 * zc, rh = Math.min(38 * zc, (fk.h * 0.3) / Math.max(4, L.tree.length));
    fk.text(pad, trY - 14, '節の木', 'mf-h', { parent: g, size: 14 * zc });
    const shownN = m === 3 ? Math.ceil(fk.span(u, 0, 0.85) * L.tree.length) : L.tree.length;
    const nodeX = (d) => pad + 20 + d * 30 * zc;
    L.tree.forEach(([d, label], j) => {
      if (j >= shownN) return;
      const y = trY + j * rh, x = nodeX(d), w = fk.width(label, 'mf-node', 15 * zc) + 20;
      fk.rect(x, y, w, rh - 6, 'mf-node', 5, g);
      fk.text(x + 10, y + rh * 0.6, label, 'mf-node', { parent: g, size: 15 * zc });
      if (d > 0) fk.path(`M${x - 16},${y - rh * 0.45} V${y + (rh - 6) / 2} H${x}`, 'mf-branch', g);
      const ti = tokFor(label, toks);
      if (ti >= 0 && m === 3) { const t2 = toks[ti], tx = pad + t2.s * cw + 12; fk.path(`M${tx},${tkY + tkH} C${tx},${tkY + tkH + 40} ${x + w},${y - 26} ${x + w - 10},${y + 2}`, 'mf-link', g); }
    });
    const treeBottom = trY + L.tree.length * rh;
    // 4. the passes and the check, as a row of stations the tree goes through
    // beside the tree on a wide stage; under it on a narrow one
    const stacked = W2 < 620;
    const right = stacked ? { x: pad, w: W2 } : { x: pad + W2 * 0.42, w: W2 * 0.58 };
    const top2 = stacked ? treeBottom + 40 * zc : trY;
    if (m === 4) {
      const n = passes.length + 1, sw = (right.w - (n - 1) * 8) / n, y = top2, ph = Math.min(260, fk.h - top2 - pad - 60);
      const at = fk.span(u, 0, 0.9) * n;
      [...passes, 'semantic'].forEach((p0, j) => {
        const x = right.x + j * (sw + 8), done = j < at;
        fk.rect(x, y, sw, ph, `mf-pass${done ? ' on' : ''}${j === n - 1 ? ' check' : ''}`, 5, g);
        fk.text(x + sw / 2, y + ph - 10, String(j + 1), 'mf-k', { parent: g, anchor: 'middle', size: 13 * zc });
        fk.text(x + sw / 2 + 5, y + 10, p0, 'mf-passname', { parent: g, rotate: 90, size: Math.min(14, sw * 0.42) });
      });
      fk.text(right.x, y + ph + 34, at >= n ? '型・名前・借用：問題なし' : '', 'mf-ok', { parent: g, size: 18 * zc });
      return;
    }
    if (m < 5) return;
    // 5. the instructions, each with what it does when it runs
    fk.text(right.x, top2 - 14, `.masm ${L.masm.length} 命令`, 'mf-h', { parent: g, size: 14 * zc });
    const ah = Math.min(36 * zc, (fk.h * 0.34) / Math.max(4, L.masm.length));
    const shownA = m === 5 ? Math.ceil(fk.span(u, 0, 0.9) * L.masm.length) : L.masm.length;
    L.masm.forEach((asm, j) => {
      if (j >= shownA) return;
      const y = top2 + j * ah;
      fk.rect(right.x, y, right.w, ah - 4, 'mf-asmrow', 4, g);
      fk.text(right.x + 12, y + ah * 0.62, asm, 'mf-asm', { parent: g, max: right.w * 0.4, size: 15 * zc });
      fk.text(right.x + right.w * 0.42, y + ah * 0.62, mlcGloss(asm, L.masm[j - 1], locals), 'mf-gloss', { parent: g, max: right.w * 0.56, size: 13.5 * zc });
    });
    if (m === 5 || !L.words.length) return;
    // 6. the words: each instruction's 32 bits, field by field, at its address
    const wy = Math.max(treeBottom, top2 + L.masm.length * ah) + 50 * zc;
    const room = fk.h - wy - pad - (m === 7 ? 120 * zc : 10);
    const wh = Math.min(44 * zc, room / Math.max(1, L.words.length));
    fk.text(pad, wy - 30, '語（32 ビット）と、その番地', 'mf-h', { parent: g, size: 14 * zc });
    const bx = pad + 110 * zc, asmW = Math.min(260, W2 * 0.24), bw = (W2 - (bx - pad) - asmW - 20) / 32;
    const shownW = m === 6 ? Math.ceil(fk.span(u, 0, 0.9) * L.words.length) : L.words.length;
    if (L.words[0]) {
      // the fields' names over the first word
      for (const f of L.words[0][1]) {
        const x0 = bx + (31 - f[1]) * bw, x1 = bx + (32 - f[2]) * bw;
        fk.text((x0 + x1) / 2, wy - 2, f[0], `mf-field f-${f[0]}`, { parent: g, anchor: 'middle', size: 11.5 * zc });
      }
    }
    L.words.forEach(([asm, fields, w, a, fix, o], j) => {
      if (j >= shownW) return;
      const y = wy + 6 + j * wh, word = m === 7 ? w : (fix && o !== w ? o : w);
      fk.text(pad, y + wh * 0.58, hex8(a), 'mf-addr', { parent: g, size: 12.5 * zc });
      for (let bit = 31; bit >= 0; bit--) {
        const f = fields.find((ff) => bit <= ff[1] && bit >= ff[2]), on = (word >>> bit) & 1, x = bx + (31 - bit) * bw;
        fk.rect(x, y, bw - 1.5, wh - 8, `mf-bit f-${f ? f[0] : 'pad'}${on ? ' one' : ''}${m === 7 && fix && o !== w && f && f[0] === 'imm' ? ' patched' : ''}`, 2, g);
      }
      fk.text(bx + 32 * bw + 14, y + wh * 0.58, asm, 'mf-asm', { parent: g, max: asmW, size: 13 * zc });
    });
    if (m === 7 && main) {
      // the whole main as words, by address: this line's lit, the holes the linker filled ringed
      const gy = wy + 6 + L.words.length * wh + 44 * zc, n = Math.round((main[1] - main[0]) / 4), per = Math.min(43, n), cell = Math.min(26 * zc, W2 / per);
      fk.text(pad, gy - 14, `main の ${n} 語（count.mbin、${hex8(main[0])} から）　緑：この行の語　橙の枠：mllinker が埋めた語`, 'mf-h', { parent: g, max: W2, size: 13.5 * zc });
      const fill = Math.ceil(fk.span(u, 0.2, 0.95) * n);
      allWords.forEach((wd) => {
        const k2 = (wd.a - main[0]) / 4; if (k2 < 0 || k2 >= n) return;
        const x = pad + (k2 % per) * cell, y = gy + Math.floor(k2 / per) * cell, mine = wd.line === L.line;
        fk.rect(x, y, cell - 3, cell - 3, `mf-wcell${mine ? ' mine' : ''}${wd.fix && wd.o !== wd.w ? ' fix' : ''}`, 3, g, { opacity: mine || k2 < fill ? 1 : 0.15 });
      });
      fk.text(pad + per * cell + 16, gy + cell * 0.8, `${Math.min(fill, n)} / ${n} 語`, 'mf-ok', { parent: g, size: 18 * zc });
    }
  }
  // the line's words as the linker left them (a hole it filled ringed), then the whole main by address
  function whole(fk, g, L, top, pad, W2, zc, u, opts = {}) {
    const wh = Math.min(40 * zc, 150 / Math.max(1, L.words.length)), bx = pad + 110 * zc, asmW = Math.min(260, W2 * 0.24), bw = (W2 - (bx - pad) - asmW - 20) / 32;
    fk.text(pad, top - 14, opts.grid === false ? '語（32 ビット）と、その番地' : 'この行の語（count.mbin の中のまま）', 'mf-h', { parent: g, size: 14 * zc });
    L.words.forEach(([asm, fields, w, a, fix, o], j) => {
      const y = top + j * wh, patched = fix && o !== w;
      fk.text(pad, y + wh * 0.6, hex8(a), 'mf-addr', { parent: g, size: 12.5 * zc });
      for (let bit = 31; bit >= 0; bit--) {
        const f = fields.find((ff) => bit <= ff[1] && bit >= ff[2]), x = bx + (31 - bit) * bw;
        fk.rect(x, y, bw - 1.5, wh - 8, `mf-bit f-${f ? f[0] : 'pad'}${(w >>> bit) & 1 ? ' one' : ''}${patched && f && f[0] === 'imm' ? ' patched' : ''}`, 2, g);
      }
      fk.text(bx + 32 * bw + 14, y + wh * 0.6, `${asm}${patched ? '（mllinker が埋めた）' : ''}`, 'mf-asm', { parent: g, max: asmW, size: 13 * zc });
    });
    if (!main || opts.grid === false) return;
    const gy = top + L.words.length * wh + 50 * zc, n = Math.round((main[1] - main[0]) / 4);
    const per = Math.min(n, Math.max(16, Math.floor((W2 - 140) / (24 * zc)))), cell = Math.min(30 * zc, (W2 - 140) / per);
    fk.text(pad, gy - 16, `main の ${n} 語（count.mbin、${hex8(main[0])} から）`, 'mf-h', { parent: g, size: 14 * zc });
    const fill = Math.ceil(fk.span(u, 0.15, 0.95) * n);
    allWords.forEach((wd) => {
      const k2 = (wd.a - main[0]) / 4; if (k2 < 0 || k2 >= n) return;
      const x = pad + (k2 % per) * cell, y = gy + Math.floor(k2 / per) * cell, mine = wd.line === L.line;
      fk.rect(x, y, cell - 3, cell - 3, `mf-wcell${mine ? ' mine' : ''}${wd.fix && wd.o !== wd.w ? ' fix' : ''}`, 3, g, { opacity: mine || k2 < fill ? 1 : 0.15 });
    });
    const rowsN = Math.ceil(n / per), ly = gy + rowsN * cell + 26 * zc;
    fk.text(pad, ly, `${Math.min(fill, n)} / ${n} 語`, 'mf-ok', { parent: g, size: 18 * zc });
    fk.rect(pad + 130 * zc, ly - 13, 14, 14, 'mf-wcell mine', 3, g); fk.text(pad + 150 * zc, ly, 'この行の語', 'mf-k', { parent: g, size: 12.5 * zc });
    fk.rect(pad + 250 * zc, ly - 13, 14, 14, 'mf-wcell fix', 3, g); fk.text(pad + 270 * zc, ly, 'mllinker が埋めた語（ulib の関数と文字列の番地）', 'mf-k', { parent: g, size: 12.5 * zc });
  }
  def.film = {
    title: '1 行の翻訳',
    marks,
    draw,
    css: `
      .mf-bg { fill: color-mix(in srgb, var(--accent) 16%, var(--term)); }
      .mf-h { font: 650 14px var(--font-sans); fill: var(--term-ink); }
      .mf-no { font: 500 12px var(--font-mono); fill: color-mix(in srgb, var(--term-ink) 45%, transparent); }
      .mf-src { font: 500 14px var(--font-mono); fill: color-mix(in srgb, var(--term-ink) 70%, transparent); white-space: pre; } .mf-src.on { fill: var(--term-hi); font-weight: 700; }
      .mf-srcon { fill: color-mix(in srgb, var(--term-hi) 16%, transparent); }
      .mf-chcell { fill: color-mix(in srgb, var(--term-ink) 6%, transparent); stroke: color-mix(in srgb, var(--term-ink) 14%, transparent); }
      .mf-chcell.on { fill: color-mix(in srgb, var(--term-ink) 14%, transparent); } .mf-chcell.gone { opacity: 0.35; }
      .mf-ch { font: 600 18px var(--font-mono); fill: var(--term-ink); white-space: pre; } .mf-ch.sp { fill: color-mix(in srgb, var(--term-ink) 35%, transparent); }
      .mf-eye { fill: var(--term-hi); }
      .k-id { --kc: #5ec8f2; } .k-lit { --kc: #ffb84d; } .k-kw { --kc: #c49bff; } .k-pun { --kc: #a9b3c2; }
      .mf-chcell.k-id, .mf-chcell.k-lit, .mf-chcell.k-kw, .mf-chcell.k-pun { stroke: var(--kc); }
      .mf-tok { fill: color-mix(in srgb, var(--kc) 22%, var(--term)); stroke: var(--kc); stroke-width: 1.5; }
      text.mf-tok { font: 700 14px var(--font-mono); fill: var(--term-ink); stroke: none; }
      .mf-kind { font: 500 10.5px var(--font-mono); fill: color-mix(in srgb, var(--term-ink) 55%, transparent); }
      .mf-cutline { fill: none; stroke: color-mix(in srgb, var(--term-ink) 30%, transparent); stroke-width: 1; }
      .mf-node { fill: color-mix(in srgb, var(--term-ink) 8%, var(--term)); stroke: color-mix(in srgb, var(--term-ink) 40%, transparent); }
      text.mf-node { font: 600 14px var(--font-mono); fill: var(--term-ink); stroke: none; }
      .mf-branch { fill: none; stroke: color-mix(in srgb, var(--term-ink) 40%, transparent); stroke-width: 1.2; }
      .mf-link { fill: none; stroke: color-mix(in srgb, var(--term-hi) 55%, transparent); stroke-width: 1.2; stroke-dasharray: 4 3; }
      .mf-pass { fill: color-mix(in srgb, var(--term-ink) 6%, transparent); stroke: color-mix(in srgb, var(--term-ink) 18%, transparent); }
      .mf-pass.on { fill: color-mix(in srgb, var(--term-hi) 20%, transparent); stroke: var(--term-hi); } .mf-pass.check.on { fill: color-mix(in srgb, var(--term-hi) 35%, transparent); }
      .mf-passname { font: 600 11px var(--font-mono); fill: var(--term-ink); }
      .mf-k { font: 500 12px var(--font-sans); fill: color-mix(in srgb, var(--term-ink) 60%, transparent); }
      .mf-ok { font: 700 16px var(--font-sans); fill: var(--term-hi); }
      .mf-asmrow { fill: color-mix(in srgb, var(--term-ink) 6%, transparent); }
      .mf-asm { font: 600 14px var(--font-mono); fill: var(--term-ink); }
      .mf-gloss { font: 400 13px var(--font-sans); fill: color-mix(in srgb, var(--term-ink) 75%, transparent); }
      .mf-addr { font: 500 12px var(--font-mono); fill: color-mix(in srgb, var(--term-ink) 60%, transparent); }
      .mf-bit { fill: color-mix(in srgb, var(--term-ink) 6%, transparent); }
      .mf-bit.f-op { --bc: #c49bff; } .mf-bit.f-ra { --bc: #5ec8f2; } .mf-bit.f-rb { --bc: #7fe0a8; } .mf-bit.f-imm { --bc: #ffb84d; } .mf-bit.f-pad { --bc: #6b7380; }
      .mf-bit { stroke: color-mix(in srgb, var(--bc) 50%, transparent); } .mf-bit.one { fill: var(--bc); } .mf-bit.patched { stroke: var(--term-hi); stroke-width: 2; }
      .mf-wcell { fill: color-mix(in srgb, var(--term-ink) 25%, transparent); } .mf-wcell.mine { fill: var(--term-hi); } .mf-wcell.fix { stroke: #ffb84d; stroke-width: 2; }
      .mf-field { font: 700 11.5px var(--font-mono); fill: var(--bc); }
    `,
  };
})();

if (D.map) { $('back').hidden = false; $('back').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
start();
