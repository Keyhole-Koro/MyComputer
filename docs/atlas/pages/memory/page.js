// アドレスの変換: one 32-bit address, walked through every address space's page tables at once, the way the
// MMU walks them (runtime/MyEmulator/src/machine/mmu.rs, translate): PDBR -> directory entry -> table entry ->
// frame -> byte. One column per address space (each process, and the kernel's own directory), one row per
// step. The directories, the tables, the process table and the processes' pages were read from the RAM of a
// running system (record.py beside this file); every number the page states is computed here from them.
const D = JSON.parse(document.getElementById('page-data').textContent);
const S = D.data['spaces.json'];
const PACK = (D.data['pages.txt'] || '').trim();
const C = S.constants;
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const PAGE = 4096, MASK = 0xFFFFF000;
const V = 1, W = 2, X = 4, U = 8, A = 16, DIRTY = 32;
const FLAGS = [['V', V, '有効'], ['W', W, '書ける'], ['X', X, '実行できる'], ['U', U, 'プロセスから使える'], ['A', A, '使われた'], ['D', DIRTY, '書かれた']];
const hex = (n, w = 8) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
const fmt = new Intl.NumberFormat('ja-JP');
const size = (n) => (n >= 1 << 20 ? `${(Math.round(n / 104857.6) / 10).toString()} MB` : n >= 1024 ? `${fmt.format(Math.round(n / 1024))} KB` : `${n} バイト`);
const up = (n) => Math.ceil(n / PAGE) * PAGE;
const of = (name) => (/[A-Za-z0-9.]$/.test(name) ? `${name} の` : `${name}の`);
const warnings = [];
const warn = (t) => warnings.push(t);

// ---- the tables, as the MMU sees them ----
const fill = (entries) => { const a = new Uint32Array(1024); for (const [i, e] of entries) a[i] = e >>> 0; return a; };
const DIRS = new Map(Object.entries(S.directories).map(([k, v]) => [Number(k), fill(v)]));
const TABS = new Map(Object.entries(S.tables).map(([k, runs]) => {
  const a = new Uint32Array(1024);
  for (const [i, n, f, fl] of runs) for (let j = 0; j < n; j++) a[i + j] = (f + j * PAGE + fl) >>> 0;
  return [Number(k), a];
}));
const KDIR = DIRS.get(S.kernel.shared_pd);
const NAMES = { editor: 'Editor', terminal: 'Terminal', tasks: 'Task Manager', sh: 'sh', files: 'Files' };
const SPACES = S.processes.filter((p) => DIRS.has(p.pdbr)).sort((a, b) => a.pid - b.pid).map((p) => ({
  key: `p${p.pid}`, p, kernel: false, name: NAMES[p.program] || p.program || `pid ${p.pid}`,
  sub: `pid ${p.pid}${p.parent ? `・親は pid ${p.parent}` : ''}`, file: p.program ? `${p.program}.mbin` : '', pd: p.pdbr,
}));
const PROCS = SPACES.slice();
SPACES.push({ key: 'k', kernel: true, name: 'カーネル', sub: 'OS のスレッドも使う', file: 'mmu.g_shared_pd', pd: S.kernel.shared_pd });
for (const sp of PROCS) if (!sp.p.program) warn(`pid ${sp.p.pid} が何のプログラムか分かりませんでした。`);

function walk(sp, va) {
  va >>>= 0;
  const r = { va, pdi: va >>> 22, pti: (va >>> 12) & 1023, off: va & 4095 };
  r.pde = DIRS.get(sp.pd)[r.pdi];
  r.shared = (r.pde & V) !== 0 && r.pde === KDIR[r.pdi];
  if (!(r.pde & V)) { r.fault = 'pde'; return r; }
  r.table = (r.pde & MASK) >>> 0;
  const t = TABS.get(r.table);
  r.pte = t ? t[r.pti] : 0;
  if (!(r.pte & V)) { r.fault = 'pte'; return r; }
  r.frame = (r.pte & MASK) >>> 0;
  r.phys = (r.frame + r.off) >>> 0;
  r.user = (r.pde & r.pte & U) !== 0;
  return r;
}
const ownEntries = (sp) => { const d = DIRS.get(sp.pd), out = []; for (let i = 0; i < 1024; i++) if (d[i] & V && d[i] !== KDIR[i]) out.push(i); return out; };
const kernelEntries = []; for (let i = 0; i < 1024; i++) if (KDIR[i] & V) kernelEntries.push(i);

// ---- who owns each frame the pool handed out ----
const OWN = new Map();
const kernel = SPACES[SPACES.length - 1];
OWN.set(S.kernel.shared_pd, { kind: 'dir', sp: kernel, label: 'カーネルのページディレクトリ（mmu.g_shared_pd）' });
if (S.kernel.boot_pd) OWN.set(S.kernel.boot_pd, { kind: 'boot', label: '起動のときのページディレクトリ（main.enable_kernel_paging）。スケジューラが切り替えてからは使われない' });
for (const i of kernelEntries) OWN.set((KDIR[i] & MASK) >>> 0, { kind: 'tab', sp: kernel, pdi: i, label: `カーネルのページ表（${hex(i << 22)} からの 4 MB）` });
for (const sp of PROCS) {
  OWN.set(sp.pd, { kind: 'dir', sp, label: `${of(sp.name)}ページディレクトリ` });
  for (const i of ownEntries(sp)) {
    const t = (DIRS.get(sp.pd)[i] & MASK) >>> 0;
    OWN.set(t, { kind: 'tab', sp, pdi: i, label: `${of(sp.name)}ページ表（${hex(i << 22)} からの 4 MB）` });
    const words = TABS.get(t);
    for (let j = 0; j < 1024; j++) if (words[j] & V) {
      const va = ((i << 22) | (j << 12)) >>> 0;
      OWN.set((words[j] & MASK) >>> 0, { kind: 'page', sp, va, pte: words[j], label: `${of(sp.name)}${uregion(sp.p, va) || 'ページ'} ${hex(va)}` });
    }
  }
}
for (const f of S.pool.free) OWN.set(f, { kind: 'free', label: '空き（返されたページ）' });

// ---- names for what is at an address ----
function uregion(p, va) {
  const s = p.segments;
  if (s) {
    if (va >= s.text[0] && va < up(s.text[1])) return 'コード';
    if (va >= s.data[0] && va < up(s.data[1])) return 'データ';
    if (va >= s.bss[0] && va < up(s.bss[1])) return 'bss';
    if (va >= s.heap_base && va < C.USER_STACK_REGION_BASE) return 'ヒープ';
  }
  if (va >= C.USER_STACK_REGION_BASE && va < C.USER_STACK_TOP) return 'スタック';
  return '';
}
function kregion(a) {
  if (a < S.kernel.text[0]) return 'ファームウェアと低い番地の領域';
  if (a < S.kernel.text[1]) return 'カーネルのコード';
  if (a < S.kernel.data[1]) return 'カーネルのデータ';
  if (a < S.kernel.heap[1]) return 'カーネルのヒープ';
  if (a < S.pool.first) return 'ヒープの後のすき間';
  if (a < S.pool.next) return 'フレーム置き場（配ったところ）';
  if (a < S.pool.end) return 'フレーム置き場（まだ配っていない）';
  if (a >= C.KERNEL_STACK_BASE && a < C.KERNEL_STACK_BASE + C.KERNEL_STACK_SIZE) return '起動時のスタックの領域';
  if (a >= C.MMIO_BASE && a < C.MMIO_BASE + C.MMIO_SIZE) return '装置のレジスタ（MMIO）';
  if (a >= C.VRAM_BASE && a < C.VRAM_BASE + C.VRAM_SIZE) return '画面のメモリ（VRAM）';
  return '';
}
function symbolAt(list, a, lo, hi) {
  if (!list) return null;
  let l = 0, r = list.length - 1, at = -1;
  while (l <= r) { const m = (l + r) >> 1; if (list[m][0] <= a) { at = m; l = m + 1; } else r = m - 1; }
  if (at < 0 || list[at][0] < lo || a >= hi) return null;
  const off = a - list[at][0];
  return list[at][1] + (off ? ` +${hex(off, 1)}` : '');
}
function what(sp, r) {
  if (r.fault) return '';
  if (!r.shared && sp.p) {
    const reg = uregion(sp.p, r.va), s = sp.p.segments, syms = S.symbols[sp.p.program];
    const name = reg === 'コード' ? symbolAt(syms, r.va, s.text[0], s.text[1]) : reg === 'データ' ? symbolAt(syms, r.va, s.data[0], s.data[1]) : null;
    return `${of(sp.name)}${reg || 'ページ'}${name ? `：${name}` : ''}`;
  }
  const own = OWN.get(r.frame);
  if (own) return own.label;
  const reg = kregion(r.phys);
  const name = r.phys < S.kernel.data[1] ? symbolAt(S.symbols.kernel, r.phys, 0, S.kernel.data[1]) : null;
  return `${reg}${name ? `：${name}` : ''}`;
}

// ---- the bytes ----
let BLOB = null, blobState = PACK ? 'loading' : 'none';
const built = new Map();
function bytesOf(frame) {
  const i = S.pages[frame];
  if (i != null) return BLOB ? BLOB.subarray(i * PAGE, (i + 1) * PAGE) : blobState === 'loading' ? undefined : null;
  const w = DIRS.get(frame) || TABS.get(frame);
  if (!w) return null;
  if (!built.has(frame)) {
    const b = new Uint8Array(PAGE), dv = new DataView(b.buffer);
    w.forEach((x, k) => dv.setUint32(k * 4, x));
    built.set(frame, b);
  }
  return built.get(frame);
}
async function unpack() {
  if (!PACK) return;
  try {
    const raw = Uint8Array.from(atob(PACK), (c) => c.charCodeAt(0));
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
    BLOB = new Uint8Array(await new Response(stream).arrayBuffer());
    blobState = 'ready';
  } catch (e) {
    blobState = 'none';
  }
  render();
}

// ---- colours, from the page's tokens ----
const K = {};
function readColours() {
  const cs = getComputedStyle(document.documentElement);
  for (const n of ['surface', 'surface-2', 'border-strong', 'text-3', 'accent', 'l-app', 'l-kernel', 'f-dir', 'f-tab', 'f-off']) K[n] = cs.getPropertyValue(`--${n}`).trim();
}
readColours();

// ---- state ----
const firstText = PROCS.length && PROCS[0].p.segments ? PROCS[0].p.segments.text[0] : 0x40000000;
let addr = firstText >>> 0, peek = null, chosen = PROCS[0] ? PROCS[0].key : 'k', stopOn = 0;
const cur = () => (peek ?? addr) >>> 0;
const chosenSpace = () => SPACES.find((s) => s.key === chosen) || SPACES[0];

// ---- the register: 32 bits in three fields ----
const FIELDS = [
  { cls: 'f-dir', name: 'ディレクトリの番号', hi: 31, lo: 22, show: (v) => `${v >>> 22}（行 ${v >>> 27}・列 ${(v >>> 22) & 31}）` },
  { cls: 'f-tab', name: '表の番号', hi: 21, lo: 12, show: (v) => `${(v >>> 12) & 1023}（行 ${(v >>> 17) & 31}・列 ${(v >>> 12) & 31}）` },
  { cls: 'f-off', name: 'ページの中の位置', hi: 11, lo: 0, show: (v) => `${hex(v & 4095, 3)}` },
];
const bitEls = [];
let bitFocus = 31;
for (const f of FIELDS) {
  const box = h('div', { class: `field ${f.cls}` }, $('reg'));
  const bits = h('div', { class: 'bits' }, box);
  for (let b = f.hi; b >= f.lo; b--) {
    const el = h('button', { type: 'button', class: 'bit', tabindex: b === bitFocus ? '0' : '-1', 'aria-label': `ビット ${b}` }, bits, '0');
    el.addEventListener('click', () => { bitFocus = b; commit((addr ^ (1 << b)) >>> 0); });
    el.addEventListener('keydown', (e) => {
      const to = { ArrowLeft: b + 1, ArrowRight: b - 1, Home: 31, End: 0 }[e.key];
      if (to == null || to < 0 || to > 31) return;
      e.preventDefault(); bitFocus = to; renderBits(); bitEls[to].focus();
    });
    bitEls[b] = el;
    if ((b === 27 || b === 17 || b === 6) && b !== f.lo) h('span', { class: 'half', 'aria-hidden': 'true' }, bits);
  }
  h('div', { class: 'field-rule' }, box);
  const nm = h('div', { class: 'field-name' }, box);
  f.el = nm;
}
function renderBits() {
  const v = cur();
  for (let b = 0; b < 32; b++) {
    const one = (v >>> b) & 1;
    bitEls[b].textContent = String(one);
    bitEls[b].classList.toggle('one', !!one);
    bitEls[b].setAttribute('aria-pressed', one ? 'true' : 'false');
    bitEls[b].tabIndex = b === bitFocus ? 0 : -1;
  }
  for (const f of FIELDS) { f.el.replaceChildren(`${f.name} `); h('b', {}, f.el, f.show(v)); }
  const box = $('hex');
  if (document.activeElement !== box) { box.value = hex(v); box.removeAttribute('aria-invalid'); }
}
$('hex').addEventListener('keydown', (e) => { if (e.key === 'Enter') readHex(); });
$('hex').addEventListener('change', readHex);
function readHex() {
  const t = $('hex').value.trim().replace(/[\s_]/g, '').replace(/^0x/i, '');
  if (!/^[0-9a-f]{1,8}$/i.test(t)) { $('hex').setAttribute('aria-invalid', 'true'); return; }
  $('hex').removeAttribute('aria-invalid');
  commit(parseInt(t, 16) >>> 0);
  $('hex').value = hex(addr);
}
$('prev').addEventListener('click', () => commit((addr - PAGE) >>> 0));
$('next').addEventListener('click', () => commit((addr + PAGE) >>> 0));

// ---- the walk: heads, then the three steps ----
const walkEl = $('walk');
walkEl.style.setProperty('--cols', String(SPACES.length));
const cols = SPACES.map((sp) => {
  const col = { sp };
  col.head = h('button', { type: 'button', class: `head ${sp.kernel ? 'l-kernel' : 'l-app'}`, 'aria-pressed': 'false' }, walkEl);
  const nm = h('span', { class: 'nm' }, col.head); h('i', {}, nm); nm.append(sp.name);
  h('span', { class: 'sub' }, col.head, `${sp.sub}`);
  h('span', { class: 'sub mono' }, col.head, `PDBR ${hex(sp.pd)}`);
  col.to = h('span', { class: 'to' }, col.head);
  col.head.addEventListener('click', () => { chosen = sp.key; render(); });
  return col;
});
const LV = [
  { cls: 'f-dir', n: 32, key: '① ページディレクトリ' },
  { cls: 'f-tab', n: 32, key: '② ページ表' },
  { cls: 'f-off', n: 64, key: '③ ページ' },
];
for (const [li, lv] of LV.entries()) {
  lv.head = h('div', { class: `lvl ${lv.cls}` }, walkEl);
  for (const col of cols) {
    const cell = h('div', { class: `cell s${li + 1} ${lv.cls} ${col.sp.kernel ? 'l-kernel' : 'l-app'}` }, walkEl);
    const cv = h('canvas', { tabindex: '0', role: 'img' }, cell);
    const word = h('div', { class: 'word' }, cell);
    const extra = h('div', { class: li === 2 ? 'what' : 'flags' }, cell);
    const next = h('div', { class: li === 2 ? 'bytes' : 'to-next' }, cell);
    col[li] = { cell, cv, word, extra, next };
    hookGrid(cv, li, col);
  }
}

function withIndex(va, level, i) {
  if (level === 0) return ((i << 22) | (va & 0x003FFFFF)) >>> 0;
  if (level === 1) return ((va & 0xFFC00FFF) | (i << 12)) >>> 0;
  return ((va & ~0xFFF) | i) >>> 0;
}
function cellAt(cv, e, n) {
  const r = cv.getBoundingClientRect();
  const c = Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)));
  const row = Math.max(0, Math.min(n - 1, Math.floor(((e.clientY - r.top) / r.height) * n)));
  return row * n + c;
}
function hookGrid(cv, level, col) {
  const n = LV[level].n;
  cv.addEventListener('pointermove', (e) => {
    if (cv.classList.contains('off')) return;
    const i = cellAt(cv, e, n);
    let va = withIndex(addr, level, i);
    // a directory entry previews what a click on it shows: its table's first page when the current index has none
    if (level === 0) va = landOnPage(va, col.sp);
    if (e.pointerType === 'mouse' && va !== peek) { peek = va; render(); }
    tipFor(col.sp, level, va, e);
  });
  cv.addEventListener('pointerleave', () => { hideTip(); if (peek != null) { peek = null; render(); } });
  cv.addEventListener('click', (e) => {
    if (cv.classList.contains('off')) return;
    chosen = col.sp.key;
    let va = withIndex(addr, level, cellAt(cv, e, n));
    if (level === 0) va = landOnPage(va, col.sp);
    commit(va);
  });
  cv.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -n, ArrowDown: n }[e.key];
    if (step == null) return;
    e.preventDefault();
    const now = level === 0 ? addr >>> 22 : level === 1 ? (addr >>> 12) & 1023 : addr & 4095;
    const i = Math.max(0, Math.min(n * n - 1, now + step));
    chosen = col.sp.key;
    commit(withIndex(addr, level, i), false);
  });
}
// A directory entry picked by hand: when its table has nothing at the current index, go to its first page.
function landOnPage(va, sp) {
  const r = walk(sp, va);
  if (r.fault !== 'pte') return va;
  const t = TABS.get(r.table);
  for (let j = 0; j < 1024; j++) if (t[j] & V) return withIndex(va, 1, j);
  return va;
}

// ---- drawing the grids ----
function setup(cv, px) {
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(px * dpr)) { cv.width = Math.round(px * dpr); cv.height = Math.round(px * dpr); }
  cv.style.width = `${px}px`; cv.style.height = `${px}px`;
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalAlpha = 1;
  g.fillStyle = K.surface; g.fillRect(0, 0, px, px);
  return g;
}
const shade = (e) => (e & DIRTY ? 1 : e & A ? 0.62 : 0.3);
function cross(g, px, n, i, colour) {
  const c = px / n, x = (i % n) * c, y = Math.floor(i / n) * c;
  g.globalAlpha = 0.16; g.fillStyle = colour;
  g.fillRect(0, y, px, c); g.fillRect(x, 0, c, px);
  g.globalAlpha = 1; g.strokeStyle = K.accent; g.lineWidth = 2;
  g.strokeRect(x - 1.5, y - 1.5, c + 3, c + 3);
}
function grid(g, px, n, colourOf) {
  const c = px / n, gap = c >= 4 ? 1 : 0;
  for (let i = 0; i < n * n; i++) {
    const [colour, alpha] = colourOf(i);
    g.globalAlpha = alpha; g.fillStyle = colour;
    g.fillRect((i % n) * c, Math.floor(i / n) * c, c - gap, c - gap);
  }
  g.globalAlpha = 1;
}
function hatch(g, px) {
  g.strokeStyle = K['text-3']; g.globalAlpha = 0.35; g.lineWidth = 1;
  for (let d = -px; d < px; d += 8) { g.beginPath(); g.moveTo(d, px); g.lineTo(d + px, 0); g.stroke(); }
  g.globalAlpha = 1;
}
function drawDir(cv, px, sp, r) {
  const g = setup(cv, px), d = DIRS.get(sp.pd);
  grid(g, px, 32, (i) => (!(d[i] & V) ? [K['surface-2'], 1] : d[i] === KDIR[i] ? [K['l-kernel'], 0.7] : [K['l-app'], 1]));
  cross(g, px, 32, r.pdi, K['f-dir']);
}
function drawTab(cv, px, sp, r) {
  const g = setup(cv, px);
  if (r.fault === 'pde') { grid(g, px, 32, () => [K['surface-2'], 1]); hatch(g, px); return; }
  const t = TABS.get(r.table), colour = r.shared ? K['l-kernel'] : K['l-app'];
  grid(g, px, 32, (i) => (t[i] & V ? [colour, shade(t[i])] : [K['surface-2'], 1]));
  cross(g, px, 32, r.pti, K['f-tab']);
}
function drawFrame(cv, px, sp, r) {
  const g = setup(cv, px);
  if (r.fault) { grid(g, px, 32, () => [K['surface-2'], 1]); hatch(g, px); return; }
  const b = bytesOf(r.frame), colour = r.shared ? K['l-kernel'] : K['l-app'];
  if (!b) { grid(g, px, 32, () => [K['surface-2'], 1]); hatch(g, px); cross(g, px, 64, r.off, K['f-off']); return; }
  const c = px / 64;
  g.fillStyle = K['surface-2']; g.fillRect(0, 0, px, px);
  g.fillStyle = colour;
  for (let k = 0; k < 4096; k++) {
    if (!b[k]) continue;
    g.globalAlpha = 0.22 + 0.78 * (b[k] / 255);
    g.fillRect((k & 63) * c, (k >> 6) * c, c, c);
  }
  g.globalAlpha = 1;
  cross(g, px, 64, r.off, K['f-off']);
}

// ---- the words beside the grids ----
function entryWord(el, e, valid) {
  el.replaceChildren();
  el.className = 'word';
  el.append(`${hex(e).slice(0, 7)}`);
  h('span', { class: 'fl' }, el, hex(e & 0xFFF, 3).slice(2));
  if (!valid) el.title = '';
}
function flagChips(el, e) {
  el.replaceChildren();
  el.className = 'flags';
  for (const [n, bit, meaning] of FLAGS) h('span', { class: e & bit ? 'y' : null, title: `${n}：${meaning}` }, el, n);
}
function bytesLine(el, b, off) {
  el.replaceChildren();
  if (b === undefined) { el.textContent = '中身を開いています…'; return; }
  if (!b) { el.textContent = ''; return; }
  const at = off & ~7;
  for (let k = at; k < at + 8; k++) {
    const s = b[k].toString(16).padStart(2, '0');
    if (k === off) h('span', { class: 'at' }, el, s); else el.append(s);
    if (k < at + 7) el.append(' ');
  }
  el.append('  ');
  el.append([...b.subarray(at, at + 8)].map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : '·')).join(''));
}
function noBytes(r) {
  const a = r.phys;
  if (S.pages[r.frame] != null) return 'このブラウザでは中身を開けない（gzip）';
  if (a >= C.VRAM_BASE && a < C.VRAM_BASE + C.VRAM_SIZE) return '画面のメモリは RAM ではないので、読んでいない';
  if (a >= C.MMIO_BASE && a < C.MMIO_BASE + C.MMIO_SIZE) return '装置のレジスタは読むと動くので、読んでいない';
  return '中身は記録していない';
}

function renderCol(col, px) {
  const sp = col.sp, r = walk(sp, cur());
  // ①
  const [c1, c2, c3] = [col[0], col[1], col[2]];
  drawDir(c1.cv, px, sp, r);
  entryWord(c1.word, r.pde, !r.fault || r.fault === 'pte');
  if (r.pde & V) {
    flagChips(c1.extra, r.pde);
    c1.next.replaceChildren('→ 表 ');
    h('span', { class: 'mono' }, c1.next, hex(r.table));
    h('div', { class: `same ${r.shared ? 'l-kernel' : 'l-app'}` }, c1.next, r.shared ? (sp.kernel ? 'カーネルの表' : 'カーネルと同じ表') : 'このプロセスだけの表');
  } else {
    c1.extra.replaceChildren(); c1.extra.className = 'flags';
    c1.next.replaceChildren(); h('div', { class: 'same' }, c1.next, '項目が空 → ページフォールト');
  }
  c1.cv.setAttribute('aria-label', `${of(sp.name)}ページディレクトリ。項目 ${r.pdi} は ${r.pde & V ? `表 ${hex(r.table)}` : '空'}`);
  // ②
  drawTab(c2.cv, px, sp, r);
  c2.cv.classList.toggle('off', r.fault === 'pde');
  c2.cv.tabIndex = r.fault === 'pde' ? -1 : 0;
  if (r.fault === 'pde') {
    c2.word.replaceChildren(); c2.word.className = 'word none'; c2.word.textContent = '表が無い';
    c2.extra.replaceChildren(); c2.next.replaceChildren();
  } else {
    entryWord(c2.word, r.pte, true);
    flagChips(c2.extra, r.pte);
    c2.next.replaceChildren();
    if (r.pte & V) { c2.next.append('→ ページ '); h('span', { class: 'mono' }, c2.next, hex(r.frame)); }
    else h('div', { class: 'same' }, c2.next, '項目が空 → ページフォールト');
  }
  c2.cv.setAttribute('aria-label', r.fault === 'pde' ? '表が無い' : `ページ表 ${hex(r.table)}。項目 ${r.pti} は ${r.pte & V ? `ページ ${hex(r.frame)}` : '空'}`);
  // ③
  drawFrame(c3.cv, px, sp, r);
  c3.cv.classList.toggle('off', !!r.fault);
  c3.cv.tabIndex = r.fault ? -1 : 0;
  c3.word.replaceChildren();
  if (r.fault) {
    c3.word.className = 'word none'; c3.word.textContent = 'ページフォールト';
    c3.extra.replaceChildren(); c3.next.replaceChildren();
  } else {
    c3.word.className = 'word';
    c3.word.append(hex(r.phys));
    c3.extra.replaceChildren();
    c3.extra.append(what(sp, r));
    if (!r.user && !sp.kernel) h('div', { class: 'same l-kernel' }, c3.extra, 'U が 0：プロセスのままでは使えない');
    const b = bytesOf(r.frame);
    if (b === null) { c3.next.replaceChildren(); c3.next.textContent = noBytes(r); } else bytesLine(c3.next, b, r.off);
  }
  c3.cv.setAttribute('aria-label', r.fault ? 'ページフォールト' : `物理アドレス ${hex(r.phys)}。${what(sp, r)}`);
  // head
  col.to.className = r.fault ? 'to none' : 'to';
  col.to.textContent = r.fault ? 'ページフォールト' : `→ ${hex(r.phys)}`;
  col.head.classList.toggle('on', sp.key === chosen);
  col.head.setAttribute('aria-pressed', sp.key === chosen ? 'true' : 'false');
  return r;
}

function headers(rs) {
  const v = cur();
  const valid = rs.filter((r) => r.pde & V), shared = valid.filter((r) => r.shared), own = valid.length - shared.length;
  const t1 = LV[0].head; t1.replaceChildren();
  h('span', { class: 'k' }, t1, LV[0].key);
  t1.append(`上の 10 ビットで、1024 項目から ${v >>> 22} 番。1 マスが 4 MB、1 行が 128 MB、全部で 4 GB。`);
  h('span', { class: 'diff' }, t1, [own && `${own} つは自分だけの表`, shared.length && (shared.length === rs.length ? 'どの列も同じ表' : `${shared.length} つはカーネルと同じ表`), rs.length - valid.length && `${rs.length - valid.length} つは空`].filter(Boolean).join('、'));
  const t2 = LV[1].head; t2.replaceChildren();
  h('span', { class: 'k' }, t2, LV[1].key);
  t2.append(`次の 10 ビットで ${(v >>> 12) & 1023} 番。1 マスが 4 KB のページ。`);
  const pages = rs.filter((r) => !r.fault), frames = new Set(pages.map((r) => r.frame));
  h('span', { class: 'diff' }, t2, pages.length ? (frames.size === 1 && pages.length > 1 ? `${pages.length} つとも同じページ` : `${frames.size} つの違うページ`) : 'どの列にもページが無い');
  const t3 = LV[2].head; t3.replaceChildren();
  h('span', { class: 'k' }, t3, LV[2].key);
  t3.append(`下の 12 ビットで、4096 バイトの ${hex(v & 4095, 3)} 番目。濃いマスほど大きい値。`);
}

// ---- what the address shows ----
function verdict(va) {
  const rs = SPACES.map((sp) => walk(sp, va));
  const ok = rs.filter((r) => !r.fault), frames = new Set(ok.map((r) => r.frame));
  const lost = SPACES.filter((sp, i) => rs[i].fault).map((sp) => sp.name);
  if (!ok.length) return `${hex(va)} は、どの列のページ表にもありません。ここを使えばページフォールトです。`;
  if (ok.length === rs.length && frames.size === 1 && ok.every((r) => r.shared)) {
    return `どの列も同じ表 ${hex(ok[0].table)} を通り、同じ物理ページ ${hex(ok[0].frame)} に着きます。` +
      (ok[0].user ? '' : 'U が 0 なので、使えるのはカーネルのコードだけです。');
  }
  return `${ok.length} つの列が、${frames.size} つの別々の物理ページに着きます。` + (lost.length ? `${of(lost.join('、'))}表には無く、使えばページフォールトです。` : '');
}

// ---- the stops: addresses worth a look, each with what it shows ----
const STOPS = [];
{
  const firsts = PROCS.map((sp) => walk(sp, firstText)).filter((r) => !r.fault);
  const frames = [...new Set(firsts.map((r) => r.frame))];
  const flags = firsts.every((r) => r.pte & X && !(r.pte & W));
  STOPS.push({ label: 'プログラムの始まり', va: firstText, say: () =>
    `${firsts.length} つのプロセスで同じ ${hex(firstText)} を引くと、${frames.length} つの別々の物理ページ（${frames.map((f) => hex(f)).join('、')}）に着きます。` +
    (flags ? '表の項目は X があって W が無い：実行できて、書けません。' : '') +
    (walk(kernel, firstText).fault ? 'カーネルの表にはこの項目が無く、使えばページフォールトです。' : '') });
  const L = S.kernel.layout;
  const target = PROCS[0];
  if (L && target) {
    const va = (S.variables.procs + (target.p.slot * L.words + L.fields.pdbr) * 4) >>> 0;
    STOPS.push({ label: 'プロセス表の中の PDBR', va, say: () => {
      const r = walk(kernel, va), b = !r.fault && bytesOf(r.frame);
      const word = b ? new DataView(b.buffer, b.byteOffset).getUint32(r.off & ~3) : null;
      return `カーネルの変数 g_procs の中の、pid ${target.p.pid} の pdbr です。` +
        (word != null ? `読むと ${hex(word)}。${word === target.pd ? `${of(target.name)}ページディレクトリの物理アドレスそのものです。` : ''}` : '') + verdict(va);
    } });
  }
  const stackTop = (C.USER_STACK_TOP - PAGE) >>> 0;
  const used = PROCS.map((sp) => {
    let n = 0, all = 0;
    for (let a = C.USER_STACK_BASE; a < C.USER_STACK_TOP; a += PAGE) { const r = walk(sp, a); if (!r.fault) { all++; if (r.pte & A) n++; } }
    return [sp.name, n, all];
  });
  STOPS.push({ label: 'スタックのいちばん上', va: stackTop, say: () =>
    `スタックはどのプロセスも ${C.USER_STACK_PAGES} ページ（${hex(C.USER_STACK_BASE)} から）。A ビットで見ると、使ったのは ${used.map(([n, k]) => `${n} ${k}`).join('、')} ページです。` });
  const own = target && ownEntries(target)[0];
  if (own != null) {
    const t = (DIRS.get(target.pd)[own] & MASK) >>> 0;
    STOPS.push({ label: 'ページ表そのもの', va: t, say: () =>
      `${of(target.name)}ページ表 ${hex(t)} も、フレーム置き場の 1 ページです。カーネルは同じ番地でこのページを読み書きします（恒等マップ）。4 バイトずつの項目の並びが模様に見えます。` });
  }
  let upper = 0;
  for (const d of DIRS.values()) for (let i = 512; i < 1024; i++) if (d[i] & V) upper++;
  STOPS.push({ label: '上の 2 GB', va: 0x80000000, say: () =>
    `${hex(0x80000000)} から上の 2 GB（項目 512〜1023）は、${upper ? `${upper} 項目だけ使われています` : 'どのディレクトリでも全部空です'}。ここを使えばページフォールトです。` });
}
const stopEls = STOPS.map((s, i) => {
  const b = h('button', { type: 'button' }, $('stops'));
  h('span', { class: 'n' }, b, String(i + 1)); b.append(s.label);
  b.addEventListener('click', () => { stopOn = i; commit(s.va); });
  return b;
});

// ---- physical memory: RAM, and the frames handed out ----
const RAM_END = C.KERNEL_STACK_BASE + C.KERNEL_STACK_SIZE;
const SEGS = [
  ['ファームウェア', 0, S.kernel.text[0], 'l-kernel dim'],
  ['カーネル', S.kernel.text[0], S.kernel.data[1], 'l-kernel'],
  ['ヒープ', S.kernel.heap[0], S.kernel.heap[1], 'l-kernel dim'],
  ['配ったページ', S.pool.first, S.pool.next, 'used'],
  ['まだ配っていない置き場', S.pool.next, S.pool.end, ''],
  ['起動時のスタック', C.KERNEL_STACK_BASE, RAM_END, 'l-kernel dim'],
];
for (const [name, a, b, cls] of SEGS) {
  const s = h('span', { class: cls, title: `${name} ${size(b - a)}` }, $('ram'));
  s.style.flex = `${b - a} 0 0`;
  if (cls === 'used') s.id = 'ram-used';
}
for (const [name, a, b] of SEGS) { const t = h('span', {}, $('ram-names')); h('b', {}, t, name); t.append(` ${size(b - a)}`); }
const poolEl = $('pool');
const frameEls = new Map();
const poolFrames = [];
for (let f = S.pool.first; f < S.pool.next; f += PAGE) poolFrames.push(f);
let unknown = 0;
for (const f of poolFrames) {
  const o = OWN.get(f);
  if (!o) unknown++;
  const cls = ['fr', o ? (o.kind === 'free' ? '' : o.sp ? (o.sp.kernel ? 'l-kernel' : 'l-app') : 'l-kernel') : '', o && o.kind === 'tab' ? 'tab' : '', o && o.kind === 'dir' ? 'dir' : '', o && o.kind === 'boot' ? 'dir boot' : ''].filter(Boolean).join(' ');
  const el = h('span', { class: cls }, poolEl);
  frameEls.set(f, el);
  el.addEventListener('pointermove', (e) => showTip(e, [hex(f), o ? o.label : '持ち主が分からない']));
  el.addEventListener('pointerleave', hideTip);
  el.addEventListener('click', () => pickFrame(f));
}
if (unknown) warn(`配ったページのうち ${unknown} 枚は、どの表からも指されていません。`);
let poolCursor = 0, poolKeys = false;
poolEl.tabIndex = 0;
poolEl.addEventListener('keydown', (e) => {
  const perRow = Math.max(1, Math.round(poolEl.clientWidth / 16));
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow }[e.key];
  if (step != null) {
    e.preventDefault();
    poolKeys = true;
    poolCursor = Math.max(0, Math.min(poolFrames.length - 1, poolCursor + step));
    const f = poolFrames[poolCursor], o = OWN.get(f);
    for (const el of frameEls.values()) el.style.outline = '';
    frameEls.get(f).style.outline = `2px solid var(--text)`;
    $('readout').textContent = `${hex(f)}：${o ? o.label : '持ち主が分からない'}（Enter で上の図をこのページに）`;
  } else if (e.key === 'Enter') { e.preventDefault(); poolKeys = false; pickFrame(poolFrames[poolCursor]); }
});
poolEl.addEventListener('blur', () => { poolKeys = false; for (const el of frameEls.values()) el.style.outline = ''; render(); });
function pickFrame(f) {
  const o = OWN.get(f);
  if (!o || !o.sp) return;
  chosen = o.sp.key;
  if (o.kind === 'page') commit(o.va);
  else if (o.kind === 'tab') commit(landOnPage((o.pdi << 22) >>> 0, o.sp));
  else render();
}
function renderPool(sp) {
  const r = walk(sp, cur());
  const path = [[sp.pd, 1], [r.table, 2], [r.frame, 3]];
  for (const [f, el] of frameEls) {
    const o = OWN.get(f);
    el.classList.toggle('faint', !!(o && o.sp && !o.sp.kernel && !sp.kernel && o.sp !== sp));
    el.classList.remove('path'); el.textContent = '';
  }
  for (const [f, n] of path) { const el = f != null && frameEls.get(f); if (el) { el.classList.add('path'); el.textContent = String(n); } }
  const out = $('readout'); out.replaceChildren();
  out.append(`${sp.name} で ${hex(cur())}：`);
  const steps = [['① ディレクトリ', sp.pd], ['② 表', r.table], ['③ ページ', r.frame]];
  steps.forEach(([name, f], i) => {
    if (f == null) return;
    if (i) out.append(' → ');
    out.append(`${name} `); h('span', { class: 'mono' }, out, hex(f));
    if (!frameEls.has(f)) out.append('（置き場の外）');
  });
  if (r.fault) out.append(' → ページフォールト');
  // map_segment takes a page, then map_page makes the table for it: the first page of a table lies before the table
  else if (!r.shared && r.frame < r.table) out.append('。③ が ② より前にあるのは、ローダーがこのページを取ってから、表を作ったからです（loader の map_segment → mmu の map_page）。');
}
function placeZoom() {
  const used = $('ram-used'), svg = $('zoom');
  if (!used) return;
  const box = svg.getBoundingClientRect(), u = used.getBoundingClientRect(), p = poolEl.getBoundingClientRect();
  const x0 = u.left - box.left, x1 = Math.max(x0 + 2, u.right - box.left), w = box.width;
  svg.setAttribute('viewBox', `0 0 ${w} 36`);
  $('zoom-poly').setAttribute('points', `${x0},0 ${x1},0 ${Math.min(w, p.right - box.left)},36 0,36`);
}

// ---- per process ----
function census(sp) {
  const p = sp.p, out = { own: ownEntries(sp).length, pages: 0, code: 0, ran: 0, data: 0, wrote: 0, heap: 0, stack: 0, touched: 0, wx: 0, odd: 0 };
  for (const i of ownEntries(sp)) {
    const t = TABS.get((DIRS.get(sp.pd)[i] & MASK) >>> 0);
    for (let j = 0; j < 1024; j++) {
      const e = t[j];
      if (!(e & V)) continue;
      out.pages++;
      if (e & W && e & X) out.wx++;
      const reg = uregion(p, ((i << 22) | (j << 12)) >>> 0);
      // the note under the table: code is X and not W, everything else W and not X
      if (reg === 'コード' ? !(e & X) || e & W : !(e & W) || e & X) out.odd++;
      if (reg === 'コード') { out.code++; if (e & A) out.ran++; }
      else if (reg === 'データ' || reg === 'bss') { out.data++; if (e & DIRTY) out.wrote++; }
      else if (reg === 'ヒープ') out.heap++;
      else if (reg === 'スタック') { out.stack++; if (e & A) out.touched++; }
    }
  }
  return out;
}
const CENSUS = PROCS.map((sp) => [sp, census(sp)]);
const meter = (td, a, b) => { const m = h('span', { class: 'meter', 'aria-hidden': 'true' }, td); h('i', {}, m).style.width = `${b ? (a / b) * 100 : 0}%`; };
{
  const tb = $('procs');
  const head = h('tr', {}, h('thead', {}, tb));
  for (const t of ['プロセス', 'ディレクトリの自分の項目', '表とディレクトリ', 'ページ', 'コード（実行した）', 'データ（書いた）', 'ヒープ', 'スタック（使った）', 'W と X の両方']) h('th', { scope: 'col' }, head, t);
  const body = h('tbody', {}, tb);
  for (const [sp, c] of CENSUS) {
    const tr = h('tr', {}, body);
    const name = h('td', {}, tr);
    const b = h('button', { type: 'button' }, name, sp.name);
    b.addEventListener('click', () => { chosen = sp.key; commit(sp.p.segments ? sp.p.segments.text[0] : addr); $('walk').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    h('td', {}, tr, `${c.own} 個`);
    h('td', {}, tr, `${c.own + 1} 枚`);
    h('td', {}, tr, `${c.pages} 枚`);
    const code = h('td', {}, tr, `${c.ran} / ${c.code}`); meter(code, c.ran, c.code);
    h('td', {}, tr, `${c.wrote} / ${c.data}`);
    h('td', {}, tr, `${c.heap} 枚`);
    const st = h('td', {}, tr, `${c.touched} / ${c.stack}`); meter(st, c.touched, c.stack);
    h('td', {}, tr, `${c.wx} 枚`);
  }
}

// ---- the words ----
const kTables = kernelEntries.length;
{
  const r0 = PROCS.map((sp) => walk(sp, firstText)).filter((r) => !r.fault);
  const distinct = new Set(r0.map((r) => r.frame)).size;
  $('h1').textContent = distinct === r0.length && r0.length > 1
    ? `同じ ${hex(firstText)} が、${r0.length} つのプロセスでは ${distinct} つの別々の物理ページになる`
    : `同じ ${hex(firstText)} が、${r0.length} つのプロセスで ${distinct} つの物理ページになる`;
  const top = Math.max(...kernelEntries) + 1;
  if (top * (1 << 22) > 0x40000000) warn('カーネルの項目が 1 GB より上にもあります。説明の「1 GB より下」は古くなっています。');
  $('lead').textContent = `1 GB より下のカーネルの部分は、どのプロセスでも同じ ${kTables} 枚のページ表を通るので、同じ場所に着きます。ビットを押すか、マス目をなぞって、${SPACES.length} つの変換を見比べてください。`;

  const poolN = poolFrames.length;
  let kt = 0, pt = 0, pages = 0;
  for (const f of poolFrames) { const o = OWN.get(f); if (!o) continue; if (o.kind === 'page') pages++; else if (o.kind === 'tab' || o.kind === 'dir' || o.kind === 'boot') { if (o.sp && !o.sp.kernel) pt++; else kt++; } }
  const tables = kt + pt;
  $('pool-h').textContent = tables > pages
    ? `配った物理ページ ${poolN} 枚のうち ${tables} 枚はページ表とディレクトリで、プロセスの中身（${pages} 枚）より多い`
    : `配った物理ページ ${poolN} 枚のうち、ページ表とディレクトリは ${tables} 枚`;
  const per = PROCS.map((sp) => ownEntries(sp).length + 1);
  $('pool-p').textContent = `カーネルは RAM ${size(RAM_END)} と装置と画面を、${kTables} 枚の表で引けるようにしています。プロセスはその表をそのまま使うので、1 つ増えても、増える表とディレクトリは ${Math.min(...per)}〜${Math.max(...per)} 枚だけです。下の帯が RAM 全体、マス目は配ったページを番地の順に並べたもの。押すと、そのページに着く変換を上の図に出します。`;
  const sums = $('sums');
  const sum = (k, label, n, note) => { const d = h('div', { class: k }, sums); h('dt', {}, d, label); const dd = h('dd', {}, d, `${fmt.format(n)} 枚`); h('small', {}, dd, note); };
  sum('l-kernel', 'カーネルの表とディレクトリ', kt, `${size(kt * PAGE)}・全員で 1 組`);
  sum('l-app', 'プロセスの表とディレクトリ', pt, `${size(pt * PAGE)}・${PROCS.length} プロセス`);
  sum('l-app', 'プロセスのページ', pages, size(pages * PAGE));
  sum('', 'まだ配っていない', (S.pool.end - S.pool.next) / PAGE + S.pool.free.length, `${size(S.pool.end - S.pool.next)}・置き場の ${Math.round(((S.pool.end - S.pool.next) / (S.pool.end - S.pool.first)) * 1000) / 10}%`);

  const total = CENSUS.reduce((a, [, c]) => a + c.pages, 0), wx = CENSUS.reduce((a, [, c]) => a + c.wx, 0);
  $('procs-h').textContent = `プロセスのページ ${total} 枚に、書けて実行もできるものは ${wx} 枚`;
  const note = h('p', { class: 'after-table' }, $('procs').parentElement.parentElement);
  const odd = CENSUS.reduce((a, [, c]) => a + c.odd, 0);
  if (odd) warn(`「コードは X だけ、ほかは W だけ」に合わないページが ${odd} 枚あります。`);
  note.textContent = 'コードは X だけ、データとヒープとスタックは W だけを持ちます。A と D は、プロセスがそのページを使った・書いたときに MMU が立てる印で、カーネルは消さないので、読み込まれてからの記録です。';
}

const keyEl = $('key');
for (const [cls, label, mod] of [['l-kernel', 'カーネルの表・ページ', ''], ['l-app', 'プロセスだけの表・ページ', ''], ['l-app', 'まだ使っていない（A が 0）', 'v'], ['l-app', '使った（A）', 'a'], ['l-app', '書いた（D）', ''], ['', '空（項目が無効）', 'hole']]) {
  const s = h('span', { class: cls }, keyEl); h('i', { class: mod || null }, s); s.append(label);
}

// ---- the tip ----
function showTip(e, lines) {
  const t = $('tip');
  t.hidden = false; t.replaceChildren();
  lines.forEach((l, i) => { if (i) t.append(document.createElement('br')); if (i === 0) h('b', {}, t, l); else t.append(l); });
  t.style.left = `${Math.min(innerWidth - t.offsetWidth - 8, e.clientX + 14)}px`;
  t.style.top = `${Math.min(innerHeight - t.offsetHeight - 8, e.clientY + 14)}px`;
}
function hideTip() { $('tip').hidden = true; }
function tipFor(sp, level, va, e) {
  const r = walk(sp, va);
  if (level === 0) {
    const lo = (r.pdi << 22) >>> 0;
    const where = !(r.pde & V) ? '空' : r.shared ? `カーネルと同じ表 ${hex(r.table)}` : `${sp.name} だけの表 ${hex(r.table)}`;
    const reg = sp.kernel || r.shared ? kregion(lo) : uregion(sp.p, lo);
    showTip(e, [`項目 ${r.pdi}：${hex(lo)}〜`, where, reg]);
  } else if (level === 1) {
    if (r.fault === 'pde') return;
    showTip(e, [hex((va & ~0xFFF) >>> 0), r.pte & V ? `→ ${hex(r.frame)}　${FLAGS.filter(([, b]) => r.pte & b).map(([n]) => n).join(' ')}` : '空', r.fault ? '' : what(sp, r)]);
  } else if (!r.fault) {
    const b = bytesOf(r.frame);
    showTip(e, [hex(r.phys), b ? `${hex(b[r.off], 2)}${b[r.off] >= 32 && b[r.off] < 127 ? `（${String.fromCharCode(b[r.off])}）` : ''}` : noBytes(r)]);
  }
}

// ---- render ----
let px = 128;
function layout() {
  const n = SPACES.length, box = walkEl.parentElement.clientWidth;
  const w = Math.max(140, (box - (n - 1) * 12) / n);
  px = Math.max(96, Math.min(192, Math.floor(w / 32) * 32));
  render();
  placeZoom();
}
function render() {
  renderBits();
  const rs = cols.map((col) => renderCol(col, px));
  headers(rs);
  stopEls.forEach((b, i) => b.classList.toggle('on', STOPS[i].va === addr && i === stopOn));
  const stop = STOPS[stopOn];
  const said = stop && stop.va === addr ? stop.say() : verdict(addr);
  if ($('say').textContent !== said) $('say').textContent = said;
  if (!poolKeys) renderPool(chosenSpace());
}
function commit(va, animate = true) {
  addr = va >>> 0; peek = null;
  if (!STOPS[stopOn] || STOPS[stopOn].va !== addr) stopOn = STOPS.findIndex((s) => s.va === addr);
  render();
  if (animate) { walkEl.classList.remove('go'); void walkEl.offsetWidth; walkEl.classList.add('go'); }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColours(); render(); });
addEventListener('resize', layout);

const repos = Object.entries(S.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
for (const t of [
  `${S.date.slice(0, 10)} に記録。docs/atlas/pages/memory/record.py が build の system を動かし、デスクトップに Task Manager を開いて（窓は ${S.recorded.windows.join('、')}）、動かし始めてから ${S.recorded.seconds} 秒（ホストの時計）のところで、myemu の memory.read（物理 RAM を読むだけの要求）で ${S.recorded.reads} 回読みました。読むあいだゲストは止まっているので、すべて同じ瞬間の値です。`,
  `読んだもの：process.g_procs（各プロセスの PDBR）、frames の g_first・g_next・g_free、mmu.g_shared_pd、各ディレクトリと、それが指すページ表すべて（${TABS.size} 枚）、プロセスのページの中身。変数の番地は build/kernel_linked.mbin.map から。`,
  'どのプログラムか：0x40000000 のページの中身を build/user/*.mbin のテキストと比べました。領域の名前は mmu.unsafe.mln、frames.unsafe.mln、loader.unsafe.mln、thread.unsafe.mln、kernel_config.mln の定数と、各プログラムの .map と .mbin の頭から。',
  'A と D はエミュレータの MMU（runtime/MyEmulator/src/machine/mmu.rs の translate）が、そのページを通して読み書きしたときに立てます。TLB（64 項目）に入っているときも立てます。カーネルの表の A は、ページングを始めてからの記録です。',
  `中身を見せているのは、プロセスのページ、ページ表とディレクトリ、g_procs などの変数のある ${Object.keys(S.pages).filter((f) => !OWN.has(Number(f))).length} ページだけです。カーネルのコードやヒープは記録していません。`,
  `ソース：${repos}。`,
]) h('li', {}, $('sources'), t);
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;
if (warnings.length) { $('warn').hidden = false; $('warn').textContent = `記録と説明が合っていません：${warnings.join(' ')}`; }
layout();
unpack();
