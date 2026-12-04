// ディスクの中身: build/disk.img block by block. The allocation bitmap (block 2) is drawn as the whole disk, one
// dot a block; the blocks in use are drawn byte by byte, 16 bytes a dot; choosing a file shows the way the OS goes
// from its name to its blocks (the entry table, the record's first_block, each block's link), its 32-byte record
// and the bytes of each block, each field decoded.
const D = JSON.parse(document.getElementById('page-data').textContent);
const K = D.data['disk.json'];
const G = K.geometry;
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const num = (x) => fmt.format(x);
const size = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(2)} MiB` : b >= 1024 ? `${num(Math.round(b / 102.4) / 10)} KiB` : `${num(b)} バイト`);
const short = (b) => (b >= 1024 ? `${num(Math.round(b / 102.4) / 10)} KiB` : `${num(b)} B`);
const pct1 = (a, b) => { const v = (a / b) * 100; return `${v > 0 && v < 1 ? v.toFixed(2) : Math.round(v * 10) / 10}%`; };
const hexOf = (s) => { const out = new Uint8Array(s.length / 2); for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16); return out; };
const word = (bytes, at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
const hx = (v, w = 8) => `0x${v.toString(16).toUpperCase().padStart(w, '0')}`;

// ---- the disk as the recorder read it ----
const BS = G.BLOCK_SIZE, COUNT = G.BLOCK_COUNT, COLS = 128, TEX = 64;
const E = new Map(K.entries.map((e) => [e.i, e]));
const B = new Map(K.blocks.map((b) => [b.n, b]));
const files = K.entries.filter((e) => !e.dir);
const dirs = K.entries.filter((e) => e.dir);
const used = new Uint8Array(COUNT);
for (const [a, z] of K.bitmap.set) for (let n = a; n <= z; n++) used[n] = 1;
const usedCount = K.bitmap.count;
const kernelBlocks = K.blocks.filter((b) => b.owner === 'kernel').map((b) => b.n);
const SYS = { super: 'スーパーブロック', table: '記録の表', bitmap: 'ビットマップ', kernel: 'カーネル' };
const layerOf = (owner) => {
  if (owner === 'kernel') return 'kernel';
  if (typeof owner === 'string') return 'os';
  const e = E.get(owner);
  if (!e) return 'other';
  return e.dir ? 'os' : e.mbin ? 'app' : 'other';
};
const ownerName = (b) => {
  if (!b) return '空き';
  if (typeof b.owner === 'number') return E.get(b.owner).path;
  return SYS[b.owner] || '持ち主なし';
};
const fileBlocks = files.reduce((a, e) => a + e.chain.length, 0);
const fileBytes = files.reduce((a, e) => a + e.size, 0);
const slack = fileBlocks * (BS - 4) - fileBytes;   // the room no file byte and no link uses
const contiguous = K.entries.every((e) => e.chain.every((b, k) => !k || b === e.chain[k - 1] + 1));
const nextFree = (() => { for (let n = G.DATA_START; n < COUNT; n++) if (!used[n]) return n; return null; })();
const smallest = [...files].sort((a, b) => a.size - b.size)[0];
const biggest = [...files].sort((a, b) => b.size - a.size)[0];
const matched = files.filter((e) => e.same_as && e.same_as.equal).length;
const compared = files.filter((e) => e.same_as).length;

// ---- colours: the tokens, mixed the way CSS color-mix(in srgb) mixes them ----
let C = {};
function tokens() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['surface', 'surface-2', 'border', 'border-strong', 'text-3', 'accent', 'accent-soft', 'l-app', 'l-lib', 'l-os', 'l-kernel', 'l-other']) C[k] = cs.getPropertyValue(`--${k}`).trim();
}
const rgb = (hex) => { const v = hex.replace('#', ''); return [0, 2, 4].map((i) => parseInt(v.substr(i, 2), 16)); };
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return `rgb(${x.map((v, i) => Math.round(v * t + y[i] * (1 - t))).join(',')})`; };
// What each dot of a block is (the recorder's letters); upper case when any of its 16 bytes is not zero.
const SHARE = { H: 1, C: 0.85, D: 0.4, F: 0.5, T: 0.8, M: 0.85, R: 0.85, B: 0.85, E: 0.1, K: 0.72, L: 1 };
function dotColour(letter, layer) {
  const up = letter.toUpperCase();
  if (up === 'S') return letter === 'S' ? C['text-3'] : null;
  const base = up === 'K' ? C['l-kernel'] : 'MRBE'.includes(up) ? C['l-os'] : C[`l-${layer}`];
  if (up === 'L') return C.accent;
  if (letter !== up) return up === 'E' ? mix(base, C['surface-2'], 0.1) : mix(base, C['surface-2'], 0.14);
  return mix(base, C['surface-2'], SHARE[up] ?? 0.6);
}

// ---- selection ----
let sel = { what: 'entry', entry: null, block: null };
const chainOf = () => (sel.what === 'entry' ? E.get(sel.entry).chain : sel.what === 'kernel' ? kernelBlocks : sel.block != null ? [sel.block] : []);
// Writing more to the chosen file, as fs.write would: the last block's room first, then blocks alloc_block takes.
let grow = 0;
function growth(e) {
  const room = e.chain.length * G.PAYLOAD - e.size;
  const need = Math.max(1, Math.ceil((e.size + grow) / G.PAYLOAD));
  const taken = [];
  for (let n = G.DATA_START; n < COUNT && taken.length < need - e.chain.length; n++) if (!used[n]) taken.push(n);
  return { room, taken, last: e.chain[e.chain.length - 1] };
}
const growing = () => (sel.what === 'entry' && !E.get(sel.entry).dir ? growth(E.get(sel.entry)) : null);
function select(target) {
  const was = sel.entry;
  if (target.entry != null) {
    const e = E.get(target.entry);
    sel = { what: 'entry', entry: e.i, block: target.block ?? e.first };
  } else {
    const n = target.block;
    const b = B.get(n);
    const owner = b ? b.owner : null;
    if (typeof owner === 'number') sel = { what: 'entry', entry: owner, block: n };
    else sel = { what: owner || 'free', entry: null, block: n };
  }
  cursor = sel.block;
  if (sel.entry !== was) grow = 0;
  render();
}

// ---- the drive: the files as directories list them ----
const drive = $('drive');
const chips = [];
function chip(parent, label, small, layer, target, isOn) {
  const b = h('button', { type: 'button', class: `chip l-${layer}` }, parent, label);
  if (small != null) h('small', {}, b, small);
  b.addEventListener('click', () => select(target));
  chips.push([b, isOn]);
  return b;
}
const childrenOf = (code) => K.entries.filter((e) => e.parent === code);
function driveRow(label, code) {
  const row = h('div', { class: 'row' });
  for (const e of childrenOf(code)) {
    if (e.dir) continue;
    chip(row, e.name, short(e.size), layerOf(e.i), { entry: e.i }, () => sel.what === 'entry' && sel.entry === e.i);
  }
  return row;
}
{
  const top = h('span', { class: 'dir' }, drive, '/');
  top.title = 'ルートには記録がありません。親の番号 0 がルートです';
  drive.append(driveRow('/', 0));
  for (const d of dirs) {
    const lab = h('span', { class: 'dir' }, drive);
    chip(lab, `${d.path}/`, null, 'os', { entry: d.i }, () => sel.what === 'entry' && sel.entry === d.i);
    drive.append(driveRow(d.path, d.i + 1));
  }
  h('span', { class: 'dir' }, drive, 'ほか');
  const row = h('div', { class: 'row' }, drive);
  chip(row, SYS.super, `ブロック ${G.SB_BLOCK}`, 'os', { block: G.SB_BLOCK }, () => sel.what === 'super');
  chip(row, SYS.table, `ブロック ${G.ENTRY_BLOCK}`, 'os', { block: G.ENTRY_BLOCK }, () => sel.what === 'table');
  chip(row, SYS.bitmap, `ブロック ${G.BITMAP_BLOCK}`, 'os', { block: G.BITMAP_BLOCK }, () => sel.what === 'bitmap');
  if (kernelBlocks.length) chip(row, SYS.kernel, `ブロック ${K.kernel.block}〜`, 'kernel', { block: K.kernel.block }, () => sel.what === 'kernel');
}

// ---- the walk: from a name to the blocks, as fs.unsafe.mln goes ----
function walk() {
  const hops = $('hops'); hops.replaceChildren();
  const head = $('walk-h'); head.replaceChildren();
  const note = $('walk-note');
  const hop = (title, sub, target, opts = {}) => {
    const li = h('li', {}, hops);
    const b = h('button', { type: 'button', class: `hop${opts.on ? ' on' : ''}${opts.end ? ' end' : ''}${opts.ghost ? ' ghost' : ''}` }, li);
    h('b', {}, b, title); h('span', {}, b, sub);
    if (target) b.addEventListener('click', () => select(target)); else b.disabled = true;
  };
  if (sel.what === 'entry') {
    const e = E.get(sel.entry);
    h('b', {}, head, e.path);
    head.append(e.dir ? `ディレクトリ・ブロック ${e.chain.length} 個` : `${num(e.size)} バイト・ブロック ${e.chain.length} 個`);
    hop(`ブロック ${G.ENTRY_BLOCK}`, '記録の表を読む', { block: G.ENTRY_BLOCK });
    const line = [];
    for (let at = e; at; at = at.parent ? E.get(at.parent - 1) : null) line.unshift(at);
    for (const r of line) hop(`記録 ${r.i}`, r.parent ? `記録 ${r.parent - 1} の中（親 ${r.parent}）の「${r.name}」` : `ルート（親 0）の「${r.name}」`, { entry: r.i }, { on: r === e && sel.block == null });
    e.chain.forEach((n, k) => hop(`ブロック ${n}`, k ? `${e.chain[k - 1]} のリンク` : '記録の first_block', { entry: e.i, block: n }, { on: sel.block === n }));
    const g = e.dir ? null : growth(e);
    let last = e.chain[e.chain.length - 1];
    for (const n of g ? g.taken : []) { hop(`ブロック ${n}`, `${last} のリンクを書き換え`, null, { ghost: true }); last = n; }
    hop('終わり', `${last} のリンクが 0`, null, { end: true });
    note.textContent = e.dir
      ? 'ディレクトリも 1 ブロックを持ちますが、中は使いません。何が入っているかは、記録の「親」の番号で決まります（fs.unsafe.mln の dir_next_in）。'
      : '名前を探すたびに、OS はブロック 1 を 64 KiB 丸ごと読み、記録 0 から順に名前と親を比べます（find_entry_in）。途中から読むときも、最初のブロックからリンクを辿り直します（read）。';
  } else if (sel.what === 'kernel') {
    h('b', {}, head, `ブロック ${K.kernel.block}〜${K.kernel.block + K.kernel.blocks - 1}`);
    head.append(`カーネル ${num(K.kernel.bytes)} バイト`);
    hop(`ブロック ${K.kernel.block}`, 'tools/mkfs.py の KERNEL_BLOCK', { block: K.kernel.block }, { on: sel.block === K.kernel.block });
    hop(`${K.kernel.blocks} 個続けて`, 'リンクは無い', null);
    note.textContent = `どの記録からも指されていません。ファームウェア（system/MyFirmware の fw_main）がブロック ${K.kernel.firmware?.KERNEL_BLOCK ?? K.kernel.block} から直接読みます。ビットマップで使用中にしてあるので、ファイルが上書きすることはありません。`;
  } else if (sel.what === 'free') {
    h('b', {}, head, `ブロック ${sel.block}`);
    head.append('空き');
    hop(`ブロック ${G.BITMAP_BLOCK}`, `${sel.block >> 3} バイト目の ${sel.block & 7} ビットが 0`, { block: G.BITMAP_BLOCK });
    note.textContent = nextFree != null ? `ファイルが伸びるとき、alloc_block はブロック ${G.DATA_START} から順に最初の 0 のビットを探します。今なら ${nextFree} が取られます。` : '';
  } else {
    const n = sel.block;
    h('b', {}, head, `ブロック ${n}`);
    head.append(SYS[sel.what]);
    hop(`ブロック ${n}`, '決まった場所（fs_config.mln）', { block: n }, { on: true });
    note.textContent = {
      super: '起動のとき fs.init がここを読み、MFS1 でなければディスクを作り直します（format）。',
      table: '2,048 個の記録が並ぶ 1 ブロックです。名前を探すたびにここを読みます。',
      bitmap: '1 ビットが 1 ブロック。ブロックを取るときと返すときに、このブロックを読んで書き戻します（alloc_block、free_block）。',
    }[sel.what] || '';
  }
}

// ---- the whole disk: the bitmap, one dot a block ----
const canvas = $('bits');
let cursor = null, hover = null;
function drawBits() {
  const dpr = window.devicePixelRatio || 1;
  const px = Math.max(1, Math.floor(($('bits-box').clientWidth || 384) * dpr / COLS));
  canvas.width = canvas.height = px * COLS;
  canvas.style.width = `${(px * COLS) / dpr}px`;
  $('axis').style.width = canvas.style.width;
  placeMarks(px / dpr);
  const g = canvas.getContext('2d');
  g.fillStyle = C.surface; g.fillRect(0, 0, canvas.width, canvas.height);
  const gap = px >= 3 ? 1 : 0;
  const plan = growing();
  const on = new Set([...chainOf(), ...(plan ? plan.taken : [])]);
  const fresh = new Set(plan ? plan.taken : []);
  for (let n = 0; n < COUNT; n++) {
    const x = (n % COLS) * px, y = Math.floor(n / COLS) * px;
    if (fresh.has(n)) { g.fillStyle = C.accent; g.fillRect(x, y, px - gap, px - gap); continue; }
    if (!used[n]) { g.fillStyle = gap ? C.border : C['surface-2']; g.fillRect(x, y, px - gap, px - gap); continue; }
    const b = B.get(n);
    g.fillStyle = on.has(n) ? C.accent : C[`l-${layerOf(b ? b.owner : null)}`];
    g.fillRect(x, y, px - gap, px - gap);
  }
  // a ring around each run of chosen blocks, so a dot of a few pixels can be found
  g.strokeStyle = C.accent; g.lineWidth = Math.max(1, Math.round(dpr * 1.5));
  const list = [...on].sort((a, b) => a - b);
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1 && Math.floor(list[j + 1] / COLS) === Math.floor(list[i] / COLS)) j++;
    const x = (list[i] % COLS) * px, y = Math.floor(list[i] / COLS) * px, w = (j - i + 1) * px;
    const pad = 2 * px;
    g.strokeRect(x - pad + 0.5, y - pad + 0.5, w + 2 * pad - gap - 1, px + 2 * pad - gap - 1);
    i = j + 1;
  }
  for (const [n, colour] of [[hover, C['text-3']], [cursor, C.accent]]) {
    if (n == null) continue;
    g.strokeStyle = colour;
    g.strokeRect((n % COLS) * px - px + 0.5, Math.floor(n / COLS) * px - px + 0.5, 3 * px - 1, 3 * px - 1);
  }
}
// Labels beside the runs of used blocks, so the few dots in use can be found on the whole disk.
const runs = K.bitmap.set.map(([a, z]) => [a, z]);
const marks = runs.map(([a, z]) => {
  const b = B.get(a);
  const what = b && b.owner === 'kernel' ? 'カーネル' : b && b.owner === 'super' ? 'ファイルと表' : ownerName(b);
  return h('span', { class: 'mark' }, $('bits-box'), `${a}〜${z}：${what}`);
});
function placeMarks(cell) {
  runs.forEach(([a, z], i) => {
    const row = Math.floor(a / COLS), end = Math.floor(z / COLS) === row ? (z % COLS) + 1 : COLS;
    const m = marks[i];
    m.style.left = `${Math.min(end * cell + 14, COLS * cell - m.offsetWidth)}px`;
    m.style.top = `${(row + 0.5) * cell + (row < 4 ? 8 : 0)}px`;
  });
}
const blockAt = (e) => {
  const r = canvas.getBoundingClientRect();
  const col = Math.floor(((e.clientX - r.left) / r.width) * COLS), row = Math.floor(((e.clientY - r.top) / r.height) * COLS);
  if (col < 0 || row < 0 || col >= COLS || row >= COLS) return null;
  return row * COLS + col;
};
function tipFor(n, x, y) {
  const t = $('tip');
  const b = B.get(n);
  t.hidden = false; t.replaceChildren();
  h('b', {}, t, `ブロック ${n}`);
  t.append(`　${ownerName(b)}`);
  if (b && typeof b.owner === 'number') t.append(`（${b.k + 1} 個目）`);
  t.append(document.createElement('br'));
  t.append(`ビットマップの ${num(n >> 3)} バイト目、${n & 7} ビット ＝ ${used[n]}`);
  t.append(document.createElement('br'));
  t.append(`ディスクの ${num(n * BS)} バイト目から`);
  if (b) { t.append(document.createElement('br')); t.append(`64 KiB のうち ${num(b.used)} バイトを使う`); }
  t.style.left = `${Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, x + 14))}px`;
  t.style.top = `${Math.max(8, Math.min(innerHeight - t.offsetHeight - 8, y + 14))}px`;
}
const hideTip = () => { $('tip').hidden = true; };
let dragging = false;
canvas.addEventListener('pointermove', (e) => {
  const n = blockAt(e);
  if (n == null) return;
  if (dragging) { if (n !== sel.block) select({ block: n }); } else if (n !== hover) { hover = n; drawBits(); }
  tipFor(n, e.clientX, e.clientY);
});
canvas.addEventListener('pointerleave', () => { hover = null; hideTip(); drawBits(); });
canvas.addEventListener('pointerdown', (e) => {
  const n = blockAt(e);
  if (n == null) return;
  dragging = true; canvas.setPointerCapture(e.pointerId);
  select({ block: n });
  tipFor(n, e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointercancel', () => { dragging = false; hideTip(); });
canvas.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS, PageUp: -COLS * 8, PageDown: COLS * 8 }[e.key];
  let n = cursor ?? 0;
  if (step) n = Math.max(0, Math.min(COUNT - 1, n + step));
  else if (e.key === 'Home') n = 0;
  else if (e.key === 'End') n = COUNT - 1;
  else if (e.key === 'Enter' || e.key === ' ') n = cursor ?? 0;
  else return;
  e.preventDefault();
  select({ block: n });
  const r = canvas.getBoundingClientRect();
  tipFor(n, r.left + ((n % COLS) + 1) * (r.width / COLS), r.top + (Math.floor(n / COLS) + 1) * (r.height / COLS));
});
canvas.addEventListener('blur', hideTip);

// ---- the blocks in use, 16 bytes a dot, with the runs of empty blocks folded ----
const tilesBox = $('tiles');
const tiles = new Map();
const folds = [];
function paintTile(cv, b) {
  const g = cv.getContext('2d');
  g.clearRect(0, 0, TEX, TEX);
  const layer = layerOf(b.owner);
  let t = 0;
  for (const [, letter, count] of b.tex.matchAll(/([A-Za-z])(\d+)/g)) {
    const colour = dotColour(letter, layer);
    for (let i = 0; i < +count; i++, t++) {
      const x = t % TEX, y = Math.floor(t / TEX);
      // the room a block has but nothing uses: hatched, so it reads as left over rather than as zeros
      if (!colour) { if ((x + y) % 6 === 0) { g.fillStyle = C['border-strong']; g.fillRect(x, y, 1, 1); } continue; }
      g.fillStyle = colour;
      g.fillRect(x, y, 1, 1);
    }
  }
}
{
  const list = K.blocks.map((b) => b.n);
  const fold = (a, z) => {
    if (z < a) return;
    const f = h('button', { type: 'button', class: 'fold', 'aria-label': `ブロック ${a} から ${z} は空き` }, tilesBox);
    h('span', { class: 'no' }, f, `${a}〜${z}`);
    const box = h('span', { class: 'box' }, f);
    h('b', {}, box, `空き ${num(z - a + 1)} 個`);
    h('span', {}, box, size((z - a + 1) * BS));
    f.addEventListener('click', () => select({ block: a }));
    f.addEventListener('pointerenter', () => { hover = a; drawBits(); });
    f.addEventListener('pointerleave', () => { hover = null; drawBits(); });
    folds.push([f, a, z, f.querySelector('.no'), box.querySelector('b'), box.querySelector('span')]);
  };
  let last = -1;
  for (const n of list) {
    fold(last + 1, n - 1);
    const b = B.get(n);
    const t = h('button', { type: 'button', class: 'tile', 'aria-label': `ブロック ${n}、${ownerName(b)}` }, tilesBox);
    const no = h('span', { class: 'no' }, t);
    h('span', {}, no, String(n));
    const lk = h('em', {}, no);
    if (b.link != null) lk.textContent = `→${b.link}`;
    const cv = h('canvas', { width: TEX, height: TEX }, t);
    const badge = h('span', { class: 'k', hidden: '' }, t);
    t.addEventListener('click', () => select({ block: n }));
    t.addEventListener('pointerenter', (e) => { hover = n; drawBits(); tipFor(n, e.clientX, e.clientY); });
    t.addEventListener('pointermove', (e) => tipFor(n, e.clientX, e.clientY));
    t.addEventListener('pointerleave', () => { hover = null; hideTip(); drawBits(); });
    tiles.set(n, { t, cv, badge, b, lk });
    last = n;
  }
  fold(last + 1, COUNT - 1);
}
const ghostTiles = new Map();
function ghosts() {
  for (const { t } of ghostTiles.values()) t.remove();
  ghostTiles.clear();
  for (const { t, lk, b } of tiles.values()) {
    t.querySelector('.grew')?.remove();
    if (b.link != null) { lk.textContent = `→${b.link}`; lk.classList.remove('new'); }
  }
  const plan = growing();
  const taken = plan ? plan.taken : [];
  for (const [f, a, z, label, count, bytes] of folds) {
    const mine = taken.filter((n) => n >= a && n <= z);
    let from = a; while (mine.includes(from)) from++;
    label.textContent = from > z ? '' : `${from}〜${z}`;
    count.textContent = `空き ${num(z - a + 1 - mine.length)} 個`;
    bytes.textContent = size((z - a + 1 - mine.length) * BS);
    f.hidden = from > z;
  }
  if (!plan || !grow) return;
  // the room left in the last block fills first
  const last = tiles.get(plan.last);
  const lastBlock = B.get(plan.last);
  const into = Math.min(plan.room, grow);
  if (last && into > 0) {
    const band = h('span', { class: 'grew' }, last.t);
    band.style.top = `${last.cv.offsetTop + (lastBlock.used / BS) * last.cv.offsetHeight}px`;
    band.style.height = `${Math.max(2, (into / BS) * last.cv.offsetHeight)}px`;
  }
  if (last && taken.length) { last.lk.textContent = `→${taken[0]}`; last.lk.classList.add('new'); }
  let left = grow - into;
  for (const n of taken) {
    const bytes = Math.min(G.PAYLOAD, left); left -= bytes;
    const fold = folds.find(([, a, z]) => n >= a && n <= z);
    const t = h('div', { class: 'tile ghost', 'aria-label': `書き足すと取られるブロック ${n}` });
    const no = h('span', { class: 'no' }, t);
    h('span', {}, no, String(n));
    h('em', {}, no, n === taken[taken.length - 1] ? '→0' : `→${taken[taken.indexOf(n) + 1]}`);
    const cv = h('div', { class: 'gbox' }, t);
    h('i', {}, cv).style.height = `${((4 + bytes) / BS) * 100}%`;
    h('b', {}, cv, short(bytes));
    h('span', { class: 'k' }, t, String(E.get(sel.entry).chain.length + taken.indexOf(n) + 1));
    tilesBox.insertBefore(t, fold ? fold[0] : null);
    ghostTiles.set(n, { t, cv });
  }
}
function paintTiles() { for (const { cv, b } of tiles.values()) paintTile(cv, b); }
function markTiles() {
  const chain = chainOf();
  const order = new Map(chain.map((n, k) => [n, k]));
  for (const [n, { t, badge }] of tiles) {
    const k = order.get(n);
    t.classList.toggle('sel', k != null);
    t.classList.toggle('here', n === sel.block);
    t.classList.toggle('dim', chain.length > 0 && k == null);
    badge.hidden = k == null || chain.length < 2;
    badge.textContent = k != null ? String(k + 1) : '';
  }
  for (const [f, a, z] of folds) f.classList.toggle('sel', sel.block != null && sel.block >= a && sel.block <= z);
  ghosts();
  drawLinks();
}
// The links of the chosen file, drawn from each block to the one its first 4 bytes name.
function drawLinks() {
  const svg = $('links');
  svg.replaceChildren();
  if (sel.what !== 'entry') return;
  const plan = growing();
  const chain = [...E.get(sel.entry).chain, ...(plan ? plan.taken : [])];
  const box = tilesBox.getBoundingClientRect();
  svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  svg.setAttribute('width', box.width); svg.setAttribute('height', box.height);
  const NS = 'http://www.w3.org/2000/svg';
  const arrow = (d, x, y, ghost) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    if (ghost) p.setAttribute('class', 'ghost');
    svg.append(p);
    const head = document.createElementNS(NS, 'path');
    head.setAttribute('class', 'head');
    head.setAttribute('d', `M${x},${y} l-7,-4.5 l0,9 z`);
    svg.append(head);
  };
  for (let k = 0; k + 1 < chain.length; k++) {
    const a = tiles.get(chain[k]) || ghostTiles.get(chain[k]), b = tiles.get(chain[k + 1]) || ghostTiles.get(chain[k + 1]);
    if (!a || !b) continue;
    const ghost = !tiles.has(chain[k + 1]);
    const ra = a.cv.getBoundingClientRect(), rb = b.cv.getBoundingClientRect();
    const ax = ra.right - box.left, ay = ra.top - box.top + ra.height / 2;
    const bx = rb.left - box.left, by = rb.top - box.top + rb.height / 2;
    if (Math.abs(ay - by) < 4 && bx > ax) {
      // side by side: across the gap
      arrow(`M${ax - 8},${ay} L${bx + 4},${by}`, bx + 10, by, ghost);
    } else {
      // the next row: out to the right, back along the gap under the row, in from the left
      const r = 6, gy = ra.bottom - box.top + 6, ox = ax + 4, ix = bx - 4;
      arrow(`M${ax - 8},${ay} H${ox - r} Q${ox},${ay} ${ox},${ay + r} V${gy - r} Q${ox},${gy} ${ox - r},${gy} H${ix + r} Q${ix},${gy} ${ix},${gy + r} V${by - r} Q${ix},${by} ${ix + r},${by} H${bx + 4}`, bx + 10, by, ghost);
    }
  }
}

// ---- bytes, each field named ----
function hexGrid(parent, bytes, base, fields, opts = {}) {
  const cells = [];
  const fieldAt = (i) => fields.find((f) => i >= f.from && i < f.to);
  let hint = null;
  for (let r = 0; r < bytes.length; r += 16) {
    const row = h('div', { class: 'hex' }, parent);
    for (let i = r; i < Math.min(bytes.length, r + 16); i++) {
      const f = fieldAt(base + i);
      const c = h('span', { class: `b${f ? ` ${f.cls}` : ''}${bytes[i] ? '' : ' z'}${f && f.go ? ' go' : ''}` }, row, bytes[i].toString(16).padStart(2, '0'));
      const ch = bytes[i] >= 0x20 && bytes[i] < 0x7f ? String.fromCharCode(bytes[i]) : '';
      h('small', {}, c, opts.ascii || (f && f.ascii) ? ch : '');
      c.title = `${num(base + i)} バイト目`;
      if (f) {
        const w = f.words && f.words[Math.floor((base + i - f.from) / 4)];
        c.addEventListener('pointerenter', () => { lit(f, true); if (w) hint.textContent = `${f.from + Math.floor((base + i - f.from) / 4) * 4}–${f.from + Math.floor((base + i - f.from) / 4) * 4 + 3} バイト：${w[0]} ＝ ${w[1]}`; });
        c.addEventListener('pointerleave', () => { lit(f, false); hint.textContent = ''; });
        if (f.go) c.addEventListener('click', f.go);
      }
      cells.push([c, f]);
    }
  }
  if (fields.some((f) => f.words)) hint = h('p', { class: 'hint' }, parent, '');
  const list = h('ul', { class: 'fields' }, parent);
  const lit = (f, on) => {
    for (const [c, g] of cells) c.classList.toggle('lit', on && g === f);
    if (f.li) f.li.classList.toggle('lit', on);
  };
  for (const f of fields) {
    if (!f.label) continue;
    const li = h('li', { class: f.cls, tabindex: '0' }, list);
    h('span', { class: 'at' }, li, f.to - f.from > 1 ? `${f.from}–${f.to - 1}` : `${f.from}`);
    const s = h('span', {}, li);
    h('b', {}, s, f.label);
    s.append(`　${f.text}`);
    if (f.go) {
      s.append('　');
      const a = h('a', {}, s, f.goText || '見る');
      a.addEventListener('click', f.go);
    }
    li.addEventListener('pointerenter', () => lit(f, true));
    li.addEventListener('pointerleave', () => lit(f, false));
    li.addEventListener('focus', () => lit(f, true));
    li.addEventListener('blur', () => lit(f, false));
    if (f.go) li.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.go(); });
    f.li = li;
  }
  return list;
}

function recordPanel() {
  const box = $('record'); box.replaceChildren();
  if (sel.what === 'entry') {
    const e = E.get(sel.entry);
    const fig = h('div', { class: 'fig-h' }, box);
    h('b', {}, fig, `記録 ${e.i} の 32 バイト`);
    h('span', {}, fig, `ブロック ${G.ENTRY_BLOCK} の ${num(e.i * G.ENTRY_SIZE)} バイト目から`);
    const parent = e.parent ? E.get(e.parent - 1) : null;
    const N = G.NAME_MAX;
    hexGrid(box, hexOf(e.raw), 0, [
      { from: 0, to: N, cls: 'f-name', ascii: true, label: '名前', text: `「${e.name}」。残りは 0 で埋める（${N - 1} 文字まで）` },
      { from: N, to: N + 4, cls: 'f-first', label: '最初のブロック', text: `${e.first}。0 なら空いた記録`, go: () => select({ entry: e.i, block: e.first }), goText: `ブロック ${e.first} へ` },
      { from: N + 4, to: N + 8, cls: 'f-size', label: '大きさ', text: `${num(e.size)} バイト` },
      { from: N + 8, to: N + 12, cls: 'f-flags', label: '種類', text: `${e.flags}（${e.flags & G.FLAG_DIR ? 'ディレクトリ' : 'ファイル'}）` },
      { from: N + 12, to: N + 16, cls: 'f-parent', label: '親', text: parent ? `${e.parent} ＝ 記録 ${parent.i}（${parent.path}）の番号＋1` : '0 ＝ いちばん上（ルート）', go: parent ? () => select({ entry: parent.i }) : null, goText: parent ? `記録 ${parent.i} へ` : null },
    ]);
    h('p', { class: 'cap' }, box, '4 バイトの数は大きい桁が先（ビッグエンディアン）。');
  } else if (sel.what === 'super') {
    const fig = h('div', { class: 'fig-h' }, box);
    h('b', {}, fig, 'スーパーブロックの 12 バイト');
    h('span', {}, fig, `残りの ${num(BS - 12)} バイトは 0`);
    const sb = K.superblock;
    hexGrid(box, hexOf(sb.hex), 0, [
      { from: 0, to: 4, cls: 'f-first', ascii: true, label: '目印', text: `${hx(sb.magic)}（文字で「MFS1」）` },
      { from: 4, to: 8, cls: 'f-size', label: '版', text: String(sb.version) },
      { from: 8, to: 12, cls: 'f-flags', label: '記録の数', text: `${num(sb.max_files)} 個まで` },
    ]);
  } else if (sel.what === 'table' || sel.what === 'bitmap' || sel.what === 'kernel' || sel.what === 'free') {
    const fig = h('div', { class: 'fig-h' }, box);
    h('b', {}, fig, '記録の表');
    h('span', {}, fig, `${num(G.MAX_FILES)} 枠のうち ${K.entries.length} 個を使用`);
    const ol = h('ul', { class: 'recs' }, box);
    for (const e of K.entries) {
      const li = h('li', { tabindex: '0' }, ol);
      h('span', { class: 'ix' }, li, String(e.i));
      h('span', { class: 'nm' }, li, e.path + (e.dir ? '/' : ''));
      h('span', { class: 'sz' }, li, e.dir ? `→${e.first}` : `→${e.first}・${short(e.size)}`);
      const go = () => select({ entry: e.i });
      li.addEventListener('click', go);
      li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
    }
    h('p', { class: 'cap' }, box, sel.what === 'kernel'
      ? 'カーネルには記録がありません。'
      : `使っている ${K.entries.length} 個で ${num(K.entries.length * G.ENTRY_SIZE)} バイト。残りの枠は 0 のままです。`);
  }
}

function blockPanel() {
  const box = $('block'); box.replaceChildren();
  const n = sel.block;
  if (n == null) return;
  const b = B.get(n);
  const fig = h('div', { class: 'fig-h' }, box);
  h('b', {}, fig, `ブロック ${n} の中`);
  h('span', {}, fig, `ディスクの ${num(n * BS)} バイト目から ${num(BS)} バイト`);
  if (!b) {
    h('p', { class: 'sub' }, box, `空き。ビットマップの ${num(n >> 3)} バイト目の ${n & 7} ビットが 0 です。中身は記録していません。`);
    return;
  }
  const isFile = typeof b.owner === 'number';
  const e = isFile ? E.get(b.owner) : null;
  const body = b.used - (isFile ? 4 : 0);
  const fill = h('div', { class: `fill l-${layerOf(b.owner)}`, 'aria-hidden': 'true' }, box);
  if (isFile) h('span', { class: 'lk' }, fill).style.flex = '4';
  if (body > 0) h('span', {}, fill).style.flex = String(body);
  h('span', {}, fill).style.cssText = `flex:${BS - b.used};background:none`;
  h('p', { class: 'sub' }, box, isFile
    ? `${e.path} の ${b.k + 1} 個目。リンク 4 バイト、中身 ${num(Math.max(0, body))} バイト、空き ${num(BS - b.used)} バイト（${pct1(BS - b.used, BS)}）`
    : `${ownerName(b)}。使うのは ${num(b.used)} バイト、空き ${num(BS - b.used)} バイト（${pct1(BS - b.used, BS)}）`);

  const head = hexOf(b.head);
  const fields = [];
  if (isFile) {
    fields.push({ from: 0, to: 4, cls: 'f-link', label: 'リンク', text: b.link ? `次はブロック ${b.link}` : '0 ＝ これが最後', go: b.link ? () => select({ entry: e.i, block: b.link }) : null, goText: b.link ? `ブロック ${b.link} へ` : null });
    if (e.mbin && b.k === 0) {
      const m = e.mbin;
      fields.push({ from: 4, to: 40, cls: 'f-head', label: '.mbin のヘッダ', text: `MBIN 版 ${m.version}、入口 ${hx(m.entry)}、コード ${num(m.text_size)} バイト（${m.text_offset} バイト目から）、データ ${num(m.data_size)} バイト、BSS ${num(m.bss_size)} バイト`,
        words: [['印', `${hx(m.magic)}（「MBIN」）`], ['版', m.version], ['入口', `${hx(m.entry)}（最初に走る命令の番地）`], ['コードの位置', `ファイルの ${m.text_offset} バイト目`], ['コードの大きさ', `${num(m.text_size)} バイト`],
          ['データの位置', `ファイルの ${num(m.data_offset)} バイト目`], ['データの大きさ', `${num(m.data_size)} バイト`], ['BSS', `${num(m.bss_size)} バイト（0 で始まる変数）`], ['セクション表', m.sections_offset ? `ファイルの ${num(m.sections_offset)} バイト目` : '無し']] });
      fields.push({ from: 40, to: head.length, cls: 'f-body', label: 'コード', text: '命令が始まる' });
    } else if (e.dir) {
      fields.push({ from: 4, to: head.length, cls: 'f-pad', label: '中身', text: 'ディレクトリなので使わない' });
    } else {
      fields.push({ from: 4, to: Math.min(head.length, b.used), cls: 'f-body', ascii: e.text != null, label: '中身', text: e.text != null ? '文字（下に全文）' : `ファイルの ${num(b.k * G.PAYLOAD)} バイト目から` });
      if (b.used < head.length) fields.push({ from: b.used, to: head.length, cls: 'f-pad', label: '余り', text: '0' });
    }
  } else if (b.owner === 'kernel') {
    const fw = K.kernel.firmware || {};
    if (b.k === 0 && fw.KERNEL_BASE != null) {
      fields.push({ from: 0, to: 4, cls: 'f-body', label: '命令', text: 'boot/stub.masm の jmp kernel_boot。次の 4 バイトを飛び越す' });
      fields.push({ from: 4, to: 8, cls: 'f-link', label: '終わりの番地', text: `${hx(K.kernel.end)}。ファームウェアは ${hx(fw.KERNEL_BASE)} からここまでを 64 KiB ずつ、${K.kernel.firmware_blocks} 個読む` });
      fields.push({ from: 8, to: head.length, cls: 'f-kern', label: 'カーネル', text: `${K.kernel.file} のまま` });
    } else fields.push({ from: 0, to: head.length, cls: 'f-kern', label: 'カーネル', text: `${K.kernel.file} の ${num(b.k * BS)} バイト目から。リンクは無い` });
  } else if (b.owner === 'table') {
    for (let r = 0; r * G.ENTRY_SIZE < head.length; r++) {
      const e2 = E.get(r);
      fields.push({ from: r * G.ENTRY_SIZE, to: Math.min(head.length, (r + 1) * G.ENTRY_SIZE), cls: r % 2 ? 'f-flags' : 'f-first', label: `記録 ${r}`, text: e2 ? `${e2.path}${e2.dir ? '/' : ''}` : '空き', go: e2 ? () => select({ entry: e2.i }) : null, goText: e2 ? '見る' : null });
    }
  } else if (b.owner === 'super') {
    fields.push({ from: 0, to: 12, cls: 'f-first', label: '印・版・数', text: '左の 12 バイト' }, { from: 12, to: head.length, cls: 'f-pad', label: '残り', text: '0' });
  } else if (b.owner === 'bitmap') {
    fields.push({ from: 0, to: head.length, cls: 'f-flags', label: 'ビット', text: '1 バイトに 8 ブロック（下の桁から）' });
  }
  if (b.owner === 'bitmap') bitsView(box);
  else hexGrid(box, head, 0, fields);

  if (e && e.text != null) {
    h('p', { class: 'end-h' }, box, `${e.path} の全文（${num(e.size)} バイト）`);
    h('pre', { class: 'text' }, box, e.text);
  }
  if (b.used < BS && b.used > (isFile ? 4 : 0) && b.owner !== 'bitmap') {
    const at = b.end.at;
    h('p', { class: 'end-h' }, box, b.end.stray
      ? `${num(at)} バイト目で中身が終わる。その先に 0 でないバイトが ${num(b.end.stray)} 個ある`
      : `${num(at)} バイト目で中身が終わり、残りの ${num(BS - at)} バイトはすべて 0`);
    const before = hexOf(b.end.before), after = hexOf(b.end.after);
    const all = new Uint8Array(before.length + after.length);
    all.set(before); all.set(after, before.length);
    const from = at - before.length;
    hexGrid(box, all, from, [
      { from, to: at, cls: isFile ? 'f-body' : 'f-first', label: '中身の最後', text: `${num(from)}–${num(at - 1)} バイト目` },
      { from: at, to: at + after.length, cls: 'f-pad', label: '余り', text: `${num(at)} バイト目から先` },
    ]);
  }
}

function bitsView(box) {
  const nz = Object.entries(K.bitmap.nonzero).map(([k, v]) => [+k, v]);
  h('p', { class: 'end-h' }, box, `0 でないのは ${num(G.BLOCK_COUNT / 8)} バイトのうち ${nz.length} バイトだけ。1 のビットが使用中のブロックです`);
  for (const [at, v] of nz) {
    const row = h('div', { class: 'bitrow' }, box);
    h('span', { class: 'lab' }, row, `${at}：${v.toString(16).padStart(2, '0')}`);
    for (let bit = 0; bit < 8; bit++) {
      const n = at * 8 + bit;
      const one = (v >> bit) & 1;
      const bb = B.get(n);
      const c = h('span', { class: `bit${one ? ' one' : ''} l-${layerOf(bb ? bb.owner : null)}${n === sel.block ? ' lit' : ''}`, tabindex: '0', title: `ビット ${bit} ＝ ブロック ${n}` }, row, String(one));
      h('small', {}, c, String(n));
      c.addEventListener('click', () => select({ block: n }));
      c.addEventListener('keydown', (e) => { if (e.key === 'Enter') select({ block: n }); });
      c.addEventListener('pointerenter', () => { hover = n; drawBits(); });
      c.addEventListener('pointerleave', () => { hover = null; drawBits(); });
    }
  }
  h('p', { class: 'cap' }, box, `${num(G.BLOCK_COUNT / 8)} バイト目から先の ${num(BS - G.BLOCK_COUNT / 8)} バイトは使いません。`);
}

const growBox = $('grow'), growRange = $('grow-r');
function growText() {
  const plan = growing();
  growBox.hidden = !plan;
  if (!plan) return;
  growRange.max = String(3 * G.PAYLOAD);
  growRange.value = String(grow);
  $('grow-v').textContent = `${num(grow)} バイト`;
  const out = $('grow-out');
  if (!grow) out.textContent = `余り ${num(plan.room)} バイトまでは、今のブロック ${plan.last} に入ります。`;
  else if (!plan.taken.length) out.textContent = `ブロック ${plan.last} の余りに入ります（あと ${num(plan.room - grow)} バイト）。新しいブロックは要りません。`;
  else {
    const jump = plan.taken[0] !== plan.last + 1;
    out.textContent = `余りを ${num(grow - plan.room)} バイト超えるので、alloc_block が空きブロックを ${plan.taken.length} 個取ります（${plan.taken.join('、')}）。${jump ? `鎖は ${plan.last} → ${plan.taken[0]} と飛びます。` : ''}`;
  }
}
function regrow() { growText(); walk(); markTiles(); drawBits(); }
growRange.addEventListener('input', () => { grow = +growRange.value; regrow(); });
$('grow-fit').addEventListener('click', () => { const p = growing(); if (p) { grow = p.room; regrow(); } });
$('grow-one').addEventListener('click', () => { const p = growing(); if (p) { grow = p.room + 1; regrow(); } });
$('grow-0').addEventListener('click', () => { grow = 0; regrow(); });
function render() {
  growText();
  for (const [b, isOn] of chips) b.classList.toggle('on', isOn());
  walk();
  markTiles();
  drawBits();
  recordPanel();
  blockPanel();
}

// ---- the words, from the data ----
const kernelUsed = kernelBlocks.length;
$('h1').textContent = `ファイル ${files.length} 個に ${size(BS)} のブロック ${fileBlocks} 個。その ${Math.round((slack / (fileBlocks * BS)) * 100)}% は空いたまま`;
$('lead').textContent = `MyOS のディスク（build/disk.img）は ${size(BS)} のブロック ${num(COUNT)} 個で、ファイルはブロックの先頭 4 バイトに次のブロックの番号を書いてつなぎます。小さなファイルも 1 ブロックを丸ごと使うので、${files.length} 個の中身 ${size(fileBytes)} に ${size(fileBlocks * BS)} を取っています。`;
$('bits-sub').textContent = `1 点が 1 ブロック（64 KiB）、${num(COLS)} 点で 8 MiB`;
$('axis-end').textContent = String(COUNT - 1);
{
  const cap = $('bits-cap');
  cap.append(`ブロック ${G.BITMAP_BLOCK} のビットマップ ${num(COUNT / 8)} バイトを、1 ビット 1 点で並べた絵です。使用中は `);
  h('b', {}, cap, `${num(usedCount)} 個（${pct1(usedCount, COUNT)}）`);
  if (kernelUsed) {
    cap.append('。うち ');
    h('b', {}, cap, `${kernelUsed} 個`);
    cap.append(`（${K.kernel.block}〜${K.kernel.block + kernelUsed - 1}）は、どの記録からも指されていないカーネルです`);
  }
  cap.append('。');
  if (K.image.host_bytes === usedCount * BS) cap.append(`disk.img もホストでは ${size(K.image.host_bytes)} しか場所を取っていません（使用中の分ちょうど）。`);
}
$('tiles-sub').textContent = '1 枚が 64 KiB、1 点が 16 バイト';
{
  const cap = $('tiles-cap');
  cap.append(`点は左上から右へ、上から下へ並ぶバイトです。斜線はブロックの余り。${smallest.size} バイトの ${smallest.name} も 1 枚を丸ごと使い、${files.length} 個のファイルの余りを足すと `);
  h('b', {}, cap, size(slack));
  cap.append(`。ディレクトリ ${dirs.length} 個も 1 枚ずつ使います。`);
  cap.append(contiguous ? 'どのファイルのブロックも番号が続いています（mkfs.py が前から順に取るため）。' : '番号が飛んでいるファイルがあります。');
}
{
  const lg = $('legend');
  const sw = (label, colour) => { const s = h('span', {}, lg); h('i', { class: 'sw' }, s).style.background = colour; s.append(label); };
  sw('コード', 'color-mix(in srgb, var(--l-app) 85%, var(--surface-2))');
  sw('データ', 'color-mix(in srgb, var(--l-app) 40%, var(--surface-2))');
  sw('文字', 'color-mix(in srgb, var(--l-other) 80%, var(--surface-2))');
  sw('記録・ビットマップ', 'color-mix(in srgb, var(--l-os) 85%, var(--surface-2))');
  sw('カーネル', 'color-mix(in srgb, var(--l-kernel) 72%, var(--surface-2))');
  sw('16 バイトとも 0', 'color-mix(in srgb, var(--l-app) 14%, var(--surface-2))');
  sw('余り', 'repeating-linear-gradient(135deg, var(--border-strong) 0 1px, var(--surface-2) 1px 4px)');
}
if (K.problems.length || (compared && matched !== compared)) {
  const w = h('div', { class: 'warn' }, $('warn'));
  w.append('記録したディスクに、ページの前提と合わないところがあります：');
  const ul = h('ul', {}, w);
  for (const p of K.problems) h('li', {}, ul, p);
  if (matched !== compared) h('li', {}, ul, `build/user の .mbin と同じファイルは ${compared} 個中 ${matched} 個`);
}
const repos = Object.entries(K.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
for (const t of [
  `元：${K.image.path}（${K.image.built.slice(0, 16).replace('T', ' ')} に作られたもの）を docs/atlas/pages/disk/record.py が ${K.date.slice(0, 16).replace('T', ' ')} に読みました。エミュレータは動かしていません。ソースは ${repos}。`,
  `ブロックの大きさと表の形は system/MyOS/src/fs/fs_config.mln の定数、カーネルの場所は tools/mkfs.py の KERNEL_BLOCK と system/MyFirmware/src/fw/main.unsafe.mln から読んでいます。数はすべて大きい桁が先（ビッグエンディアン）です。`,
  `タイルの 1 点は 16 バイト、64 × 64 点で 1 ブロックです。色は、その 16 バイトの多くがどこに属するか（.mbin のヘッダが言うコードとデータの範囲、文字、記録の表、ビットマップ、カーネル）。16 バイトがすべて 0 なら薄くしています。`,
  `${matched === compared ? `ディスクのプログラム ${compared} 個はどれも` : `ディスクのプログラム ${compared} 個のうち ${matched} 個は`} build/user の .mbin とバイト単位で同じで、カーネルのブロックは ${K.kernel.file} と${K.kernel.equal ? '同じ' : '違う'}でした。`,
  'OS の辿り方は fs.unsafe.mln の split_path、find_entry_in、read の手順を、記録の値で辿ったものです。「書き足してみる」は write と alloc_block の手順を今のビットマップに当てはめた計算で、ディスクには何も書いていません。動いている OS の読み出しを記録したものではありません。',
]) h('li', {}, $('sources'), t);
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;

tokens();
paintTiles();
const start = files.find((e) => e.path === '/apps/editor') || biggest;
select({ entry: start.i });
let sized = 0;
new ResizeObserver(() => { const w = tilesBox.clientWidth; if (w !== sized) { sized = w; drawBits(); markTiles(); } }).observe(tilesBox);
addEventListener('resize', () => { drawBits(); markTiles(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { tokens(); paintTiles(); render(); });
