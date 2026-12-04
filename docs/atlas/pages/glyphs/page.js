// 1 文字の描き方: how MyOS puts a letter on the screen. The reader types a line; the page lays it out with
// font_sans's real advances and draws it from its real coverage bytes with the DMA2D's blend, then follows one
// glyph from its bytes in g_data, through the eight registers the CPU writes, to the pixels on the screen. Below:
// what the CPU spent on one glyph, line by line; the same drawing laid over the real screen; and the type case.
const D = JSON.parse(document.getElementById('page-data').textContent);
const F = D.data['font.json'], C = D.data['cost.json'], S = D.data['screen.json'], SHOT = D.data['screen.png'];
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const n0 = (v) => fmt.format(Math.round(v));
const hx = (v, w = 2) => (v >>> 0).toString(16).toUpperCase().padStart(w, '0');
const pct = (a, b) => Math.round((a / b) * 100);
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function rgbOf(color) {
  const c = document.createElement('canvas').getContext('2d');
  c.fillStyle = color; c.fillRect(0, 0, 1, 1);
  const d = c.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}
const rgbHex = (s) => [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
const hexRgb = (c) => '#' + c.map((v) => hx(v)).join('');
const DPR = Math.min(3, window.devicePixelRatio || 1);
// A cell picked out on any colour: dark outside, light inside.
function ring(ctx, x, y, size) {
  ctx.save();
  ctx.lineWidth = 3; ctx.strokeStyle = css('--ink-on-light'); ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
  ctx.lineWidth = 1; ctx.strokeStyle = css('--ink-on-dark'); ctx.strokeRect(x + 3.5, y + 3.5, size - 7, size - 7);
  ctx.restore();
}
function sized(canvas, w, hh) {
  canvas.width = Math.round(w * DPR); canvas.height = Math.round(hh * DPR);
  canvas.style.width = `${w}px`; canvas.style.height = `${hh}px`;
  const g = canvas.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.imageSmoothingEnabled = false;
  return g;
}

// ---- the font, as font_sans.mln holds it ----
const COV = Uint8Array.from(atob(F.coverage), (c) => c.charCodeAt(0));
const FACES = F.faces;
const FONT_NAME = F.source_font.replace(/\[.*\]/, '').replace(/\.(ttf|otf)$/, '').replace(/^NotoSans$/, 'Noto Sans');
const FACE_JA = { regular_1x: '普通 1x', regular_2x: '普通 2x', bold_1x: '太字 1x', bold_2x: '太字 2x' };
const faceFor = (bold, scale) => (scale >= 2 ? 1 : 0) + (bold ? 2 : 0);   // font_sans.face_for
const ENC = new TextEncoder();
// draw_label walks the bytes; glyph_index draws any byte outside 0x20..0x7E as '?'.
function layout(text, face) {
  const f = FACES[face];
  let pen = 0;
  const glyphs = [];
  for (const b of ENC.encode(text)) {
    const c = b < 0x20 || b > 0x7e ? 0x3f : b;
    const [adv, bx, by, w, hh, off] = f.glyphs[c - F.first];
    glyphs.push({ c, byte: b, pen, adv, bx, by, w, h: hh, off });
    pen += adv;
  }
  return { glyphs, width: pen, face };
}
const chOf = (g) => String.fromCharCode(g.c);
const quote = (g) => (g.c === 0x20 ? '空白' : `「${chOf(g)}」`);

// dma2d.rs blend_pixel, one channel: dst + (src - dst) * a / 255, rounded.
const mix = (d, s, a) => (a === 0 ? d : a >= 255 ? s : Math.floor((d * (255 - a) + s * a + 127) / 255));
// One DMA2D_CMD_MASK_A8 for each glyph with a box, in order, over a background. `stride` changes one glyph's SRC_STRIDE.
function draw(lay, color, bgRows, pad, bend) {
  const f = FACES[lay.face];
  const W = lay.width + pad * 2, H = f.line_h;
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const bg = bgRows[Math.min(y, bgRows.length - 1)];
    for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; px[i] = bg[0]; px[i + 1] = bg[1]; px[i + 2] = bg[2]; px[i + 3] = 255; }
  }
  lay.glyphs.forEach((g, n) => {
    if (!g.w || !g.h) return;
    const stride = bend && bend.index === n ? bend.stride : g.w;
    for (let j = 0; j < g.h; j++) {
      const y = g.by + j;
      if (y < 0 || y >= H) continue;
      for (let i = 0; i < g.w; i++) {
        const x = pad + g.pen + g.bx + i;
        if (x < 0 || x >= W) continue;
        const a = COV[g.off + j * stride + i] || 0;
        const k = (y * W + x) * 4;
        px[k] = mix(px[k], color[0], a); px[k + 1] = mix(px[k + 1], color[1], a); px[k + 2] = mix(px[k + 2], color[2], a);
      }
    }
  });
  return { W, H, px, pad };
}

// ---- the recorded run ----
const TYPED = S.runs.find((r) => r.what === 'typed') || S.runs[0];
const INK = rgbHex(TYPED.color);
const PAPER = rgbHex(TYPED.background[0]);
const X0 = S.origin[0] + TYPED.x, Y0 = S.origin[1] + TYPED.y;   // the Editor's first line, on the display
const DISPLAY_W = S.display[0];
const REG = F.dma.regs, VRAM = F.dma.vram_base, MASK = F.dma.mask_a8;
const GDATA = F.footprint.addresses.g_data;
const drawn = C.kinds.drawn, blank = C.kinds.blank || { count: 0, instructions: [0], own: {}, calls: {} };
const avg = (k) => k.instructions.reduce((a, b) => a + b, 0) / Math.max(1, k.count);
const AVG = avg(drawn), AVG_BLANK = avg(blank);
const perGlyph = (name) => (drawn.own[name] || 0) / drawn.count;
const callsPerGlyph = (name) => (drawn.calls[name] || 0) / drawn.count;
const INDEX_CALLS = Math.round(callsPerGlyph('font_sans.glyph_index'));
const INDEX_SHARE = perGlyph('font_sans.glyph_index') / AVG;

// ---- the bench ----
const state = { text: TYPED.text, bold: false, scale: 2, sel: 0, stride: null, hover: -1, cell: null, link: null };
const input = $('line');
input.value = state.text;
let LAY, IMG;
const PAD = 4;
function rebuild() {
  LAY = layout(state.text, faceFor(state.bold, state.scale));
  if (state.sel >= LAY.glyphs.length) state.sel = Math.max(0, LAY.glyphs.length - 1);
  const g = LAY.glyphs[state.sel];
  IMG = draw(LAY, INK, [PAPER], PAD, g && state.stride != null && state.stride !== g.w ? { index: state.sel, stride: state.stride } : null);
}
function select(n) {
  if (!LAY.glyphs.length) return;
  state.sel = Math.max(0, Math.min(LAY.glyphs.length - 1, n));
  state.stride = null; state.cell = null; state.link = null;
  update();
}
function update() {
  rebuild();
  drawStrip(); drawMemory(); drawRegs(); drawLoupe(); tally();
  for (const b of document.querySelectorAll('[data-bold]')) b.setAttribute('aria-pressed', String(b.dataset.bold === (state.bold ? '1' : '0')));
  for (const b of document.querySelectorAll('[data-scale]')) b.setAttribute('aria-pressed', String(+b.dataset.scale === state.scale));
}

// The line, at the display's own pixels.
const strip = $('strip'), stripC = $('strip-c');
let ZS = 1;
function drawStrip() {
  const off = document.createElement('canvas');
  off.width = IMG.W; off.height = IMG.H;
  off.getContext('2d').putImageData(new ImageData(IMG.px, IMG.W, IMG.H), 0, 0);
  ZS = Math.max(1, Math.min(3, Math.floor((strip.clientWidth - 2) / IMG.W)));
  const g = sized(stripC, IMG.W * ZS, IMG.H * ZS);
  g.drawImage(off, 0, 0, IMG.W * ZS, IMG.H * ZS);
  const box = (gl, color, dash) => {
    g.save(); g.strokeStyle = color; g.lineWidth = 1.5; g.setLineDash(dash || []);
    const x = (PAD + gl.pen + (gl.w ? gl.bx : 0)) * ZS, y = (gl.w ? gl.by : 2) * ZS;
    const w = (gl.w || gl.adv) * ZS, hh = (gl.w ? gl.h : IMG.H - 4) * ZS;
    g.strokeRect(x + 0.75, y + 0.75, Math.max(2, w - 1.5), Math.max(2, hh - 1.5));
    g.restore();
  };
  const sel = LAY.glyphs[state.sel];
  if (state.hover >= 0 && state.hover !== state.sel && LAY.glyphs[state.hover]) box(LAY.glyphs[state.hover], css('--text-3'), [3, 2]);
  if (sel) box(sel, css('--accent'));
  stripC.setAttribute('aria-label', `描いた行。選んでいるのは ${state.sel + 1} 字目の${sel ? quote(sel) : ''}`);
}
function glyphAt(clientX) {
  const r = stripC.getBoundingClientRect();
  const x = (clientX - r.left) / ZS - PAD;
  let best = -1;
  LAY.glyphs.forEach((g, n) => { if (x >= g.pen && x < g.pen + g.adv) best = n; });
  if (best < 0 && LAY.glyphs.length) best = x < 0 ? 0 : LAY.glyphs.length - 1;
  return best;
}
let scrubbing = false;
stripC.addEventListener('pointerdown', (e) => { scrubbing = true; stripC.setPointerCapture(e.pointerId); select(glyphAt(e.clientX)); });
stripC.addEventListener('pointermove', (e) => {
  const n = glyphAt(e.clientX);
  if (scrubbing) { if (n !== state.sel) select(n); return; }
  if (n !== state.hover) { state.hover = n; drawStrip(); }
});
stripC.addEventListener('pointerup', () => { scrubbing = false; });
stripC.addEventListener('pointerleave', () => { if (!scrubbing) { state.hover = -1; drawStrip(); } });
strip.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (step) { e.preventDefault(); select(state.sel + step); }
  else if (e.key === 'Home') { e.preventDefault(); select(0); }
  else if (e.key === 'End') { e.preventDefault(); select(LAY.glyphs.length - 1); }
});

function tally() {
  const gs = LAY.glyphs, sent = gs.filter((g) => g.w && g.h), spaces = gs.length - sent.length;
  const pixels = sent.reduce((a, g) => a + g.w * g.h, 0);
  const t = $('tally'); t.replaceChildren();
  const item = (b, rest) => { const s = h('span', {}, t); h('b', {}, s, b); s.append(rest); };
  t.append('この行を 1 回描くと：');
  item(n0(gs.length), ' 字');
  item(n0(sent.length), ` 回 DMA2D へ送る${spaces ? `（空白など ${spaces} 字は送らない）` : ''}`);
  item(n0(pixels), ' 画素を DMA2D が混ぜる');
  item(`約 ${n0(sent.length * AVG + spaces * AVG_BLANK)}`, ' 命令を CPU が使う');
}

// 1. The glyph's bytes in g_data, laid out SRC_STRIDE bytes a row.
const memC = $('mem-c'), strideIn = $('stride');
let MEM = null;
function drawMemory() {
  const g = LAY.glyphs[state.sel];
  const note = $('mem-note'); note.replaceChildren();
  const wrapW = memC.parentElement.clientWidth || 280;
  if (!g || !g.w) {
    sized(memC, wrapW, 8);
    strideIn.disabled = true; $('stride-reset').disabled = true; $('stride-out').textContent = '—';
    note.append(g ? `${quote(g)}には濃さの枠がありません。draw_glyph は mask_blit を呼ばずに、送り幅 ${g.adv} だけ返します。` : '上に字を打つと、ここにその濃さが出ます。');
    MEM = null;
    return;
  }
  const stride = state.stride ?? g.w;
  strideIn.disabled = false; $('stride-reset').disabled = stride === g.w;
  strideIn.max = String(Math.max(48, g.w * 2)); strideIn.value = String(stride);
  $('stride-out').textContent = String(stride);
  const first = Math.max(0, g.off - stride);
  const last = Math.min(COV.length - 1, g.off + (g.h - 1) * stride + g.w - 1 + stride);
  const rows = Math.ceil((last - first + 1) / stride);
  const cs = Math.max(3, Math.min(12, Math.floor(wrapW / stride)));
  const ctx = sized(memC, stride * cs, rows * cs);
  const ink = rgbOf(css('--text')), paper = rgbOf(css('--surface'));
  const read = new Set();
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) read.add(g.off + j * stride + i);
  for (let idx = first; idx <= last; idx++) {
    const k = idx - first, r = Math.floor(k / stride), c = k % stride;
    const own = idx >= g.off && idx < g.off + g.w * g.h;
    const v = COV[idx] / 255 * (own ? 1 : 0.35);
    ctx.fillStyle = hexRgb(paper.map((p, n) => Math.round(p + (ink[n] - p) * v)));
    ctx.fillRect(c * cs, r * cs, cs - (cs > 4 ? 1 : 0), cs - (cs > 4 ? 1 : 0));
  }
  ctx.save(); ctx.fillStyle = css('--accent'); ctx.globalAlpha = 0.22;
  for (const idx of read) { const k = idx - first; if (k >= 0 && idx <= last) ctx.fillRect((k % stride) * cs, Math.floor(k / stride) * cs, cs, cs); }
  ctx.restore();
  if (stride >= g.w) {
    const k = g.off - first;
    ctx.save(); ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2;
    ctx.strokeRect((k % stride) * cs + 1, Math.floor(k / stride) * cs + 1, g.w * cs - 2, g.h * cs - 2); ctx.restore();
  }
  if (state.link && state.link.mem != null) {
    const k = state.link.mem - first;
    if (k >= 0 && state.link.mem <= last) ring(ctx, (k % stride) * cs, Math.floor(k / stride) * cs, cs);
  }
  MEM = { first, last, stride, cs, g };
  const b = (t) => h('b', {}, note, t);
  note.append(`${quote(g)}の濃さは 0x${hx(GDATA + g.off, 6)} 番地から `); b(`${g.w}×${g.h} = ${n0(g.w * g.h)} バイト`);
  note.append('。1 バイトが 1 画素の濃さ（0〜255）です。青い所を DMA2D が読みます。');
  if (stride !== g.w) { note.append(' '); h('span', { class: 'warn' }, note, `1 行を ${stride} バイトにすると、行がずれて字になりません。正しいのは字の幅と同じ ${g.w} です。`); }
}
function memIndexAt(e) {
  if (!MEM) return null;
  const r = memC.getBoundingClientRect();
  const c = Math.floor((e.clientX - r.left) / MEM.cs), row = Math.floor((e.clientY - r.top) / MEM.cs);
  if (c < 0 || c >= MEM.stride || row < 0) return null;
  const idx = MEM.first + row * MEM.stride + c;
  return idx <= MEM.last ? idx : null;
}
function ownerOf(idx) {
  for (let f = 0; f < FACES.length; f++) {
    const gl = FACES[f].glyphs;
    for (let n = 0; n < gl.length; n++) { const [, , , w, hh, off] = gl[n]; if (idx >= off && idx < off + w * hh) return [f, n, idx - off, w]; }
  }
  return null;
}
function memPoint(e) {
  const idx = memIndexAt(e);
  if (idx == null) { hideTip(); return; }
  const o = ownerOf(idx);
  const g = MEM.g, stride = MEM.stride;
  let at = null;
  const rel = idx - g.off;
  if (rel >= 0) { const j = Math.floor(rel / stride), i = rel % stride; if (j < g.h && i < g.w) at = { i, j }; }
  state.link = at ? { mem: idx, i: at.i, j: at.j } : { mem: idx };
  drawMemory(); drawLoupe();
  showTip(e, [['b', `g_data[${n0(idx)}] = 0x${hx(COV[idx])}`], `番地 0x${hx(GDATA + idx, 6)}`,
    o ? `${FACE_JA[FACES[o[0]].name]} の「${String.fromCharCode(F.first + o[1])}」の濃さ` : '',
    at ? `DMA2D はこれを枠の (${at.i}, ${at.j}) に塗る` : 'このバイトを DMA2D は読まない']);
}
memC.addEventListener('pointermove', memPoint);
memC.addEventListener('pointerdown', memPoint);
memC.addEventListener('pointerleave', () => { hideTip(); state.link = null; drawMemory(); drawLoupe(); });
strideIn.addEventListener('input', () => { state.stride = +strideIn.value; update(); });
$('stride-reset').addEventListener('click', () => { state.stride = null; update(); });

// 2. The registers graphics.unsafe.mln writes, in the order it writes them.
function drawRegs() {
  const t = $('regs'); t.replaceChildren();
  const g = LAY.glyphs[state.sel];
  const note = $('reg-note'); note.replaceChildren();
  const head = h('tr', {}, h('thead', {}, t));
  h('th', {}, head, 'レジスタと番地'); h('th', { style: 'text-align:right' }, head, '書く値');
  const body = h('tbody', {}, t);
  if (!g || !g.w) {
    const tr = h('tr', {}, body); h('td', { colspan: '2', class: 'w' }, tr, g ? '空白は DMA2D に何も書きません。' : '字がないので、何も書きません。');
    return;
  }
  const big = state.scale >= 2;
  const stride = state.stride ?? g.w;
  const x = X0 + g.pen + g.bx, y = Y0 + g.by;
  const rows = [
    ['dma_dest', 'DEST', 'DMA2D_DEST_ADDR', '描く先の左上（VRAM）', big ? `0x${hx(VRAM + (y * DISPLAY_W + x) * 4, 8)}` : '—'],
    [null, 'WIDTH', 'DMA2D_WIDTH_ADDR', '枠の幅', String(g.w)],
    [null, 'HEIGHT', 'DMA2D_HEIGHT_ADDR', '枠の高さ', String(g.h)],
    [null, 'STRIDE', 'DMA2D_STRIDE_ADDR', '画面の 1 行の画素', big ? String(DISPLAY_W) : '—'],
    ['dma_src', 'SRC', 'DMA2D_SRC_ADDR', '濃さの番地', `0x${hx(GDATA + g.off, 8)}`],
    [null, 'SRC_STRIDE', 'DMA2D_SRC_STRIDE_ADDR', '濃さの 1 行のバイト', String(stride), stride !== g.w],
    ['dma_color', 'COLOR', 'DMA2D_COLOR_ADDR', '字の色', `0x00${TYPED.color.toUpperCase()}`],
    ['dma_run', 'CMD', 'DMA2D_CMD_ADDR', `${MASK} = MASK_A8。書くと動く`, String(MASK)],
  ];
  for (const [by, name, addr, what, value, changed] of rows) {
    if (by) { const s = h('tr', { class: 'by' }, body); const c = h('td', { colspan: '2' }, s); h('code', {}, c, `${by}()`); c.append(' が書く'); }
    const tr = h('tr', { class: `${name === 'CMD' ? 'go' : ''}${changed ? ' changed' : ''}` }, body);
    const r = h('td', { class: 'r' }, tr, name);
    h('span', { class: 'a' }, r, ` 0x${hx(REG[addr], 8)}`);
    h('span', { class: 'w' }, r, what);
    h('td', { class: 'v' }, tr, value);
  }
  if (big) {
    note.append(`値は、この行を Editor の 1 行目（画面の (${X0}, ${Y0})）に描くときのものです。CMD に ${MASK} を書いた瞬間に DMA2D が `);
    h('b', {}, note, `${n0(g.w * g.h)} 画素`);
    note.append('を混ぜます。この仕事は CPU の命令に数えられません。');
  } else {
    note.append(`1x の字は ${DISPLAY_W / 2}×${S.display[1] / 2} の画面のためのもので、この ${DISPLAY_W}×${S.display[1]} の画面では使いません。描く先は出していません。`);
  }
}

// 3. The pixels around the glyph, magnified, with the coverage byte of each.
const loupeC = $('loupe-c');
let LOUPE = null;
function faceRows(face) {
  let top = Infinity, bottom = 0;
  for (const [, , by, w, hh] of FACES[face].glyphs) if (w && hh) { top = Math.min(top, by); bottom = Math.max(bottom, by + hh); }
  return [Math.max(0, top - 1), Math.min(FACES[face].line_h, bottom + 1)];
}
function lum(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function drawLoupe() {
  const g = LAY.glyphs[state.sel];
  const face = LAY.face, f = FACES[face];
  const Z = state.scale >= 2 ? 14 : 22;
  const [r0, r1] = faceRows(face);
  const width = Math.max(160, loupeC.parentElement.clientWidth || 400);
  const cols = Math.floor(width / Z);
  const centre = g ? g.pen + (g.w ? g.bx + g.w / 2 : g.adv / 2) : 0;
  const c0 = Math.round(centre - cols / 2);
  const ctx = sized(loupeC, cols * Z, (r1 - r0) * Z);
  const at = (lx, y) => {   // line x (pen 0 = 0), row y
    const x = lx + PAD;
    if (x < 0 || x >= IMG.W || y < 0 || y >= IMG.H) return PAPER;
    const k = (y * IMG.W + x) * 4;
    return [IMG.px[k], IMG.px[k + 1], IMG.px[k + 2]];
  };
  const stride = g && g.w ? (state.stride ?? g.w) : 0;
  const cov = (lx, y) => {
    if (!g || !g.w) return null;
    const i = lx - g.pen - g.bx, j = y - g.by;
    if (i < 0 || j < 0 || i >= g.w || j >= g.h) return null;
    return COV[g.off + j * stride + i] || 0;
  };
  ctx.font = `600 ${Z >= 20 ? 11 : 9}px ${css('--font-mono')}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const onLight = css('--ink-on-light'), onDark = css('--ink-on-dark');
  for (let y = r0; y < r1; y++) for (let c = 0; c < cols; c++) {
    const lx = c0 + c, color = at(lx, y);
    ctx.fillStyle = hexRgb(color);
    ctx.fillRect(c * Z, (y - r0) * Z, Z, Z);
    const a = cov(lx, y);
    if (a) { ctx.fillStyle = lum(color) < 120 ? onDark : onLight; ctx.fillText(hx(a), c * Z + Z / 2, (y - r0) * Z + Z / 2 + 0.5); }
  }
  ctx.save(); ctx.strokeStyle = css('--text-3'); ctx.globalAlpha = 0.25; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 1; c < cols; c++) { ctx.moveTo(c * Z + 0.5, 0); ctx.lineTo(c * Z + 0.5, (r1 - r0) * Z); }
  for (let y = 1; y < r1 - r0; y++) { ctx.moveTo(0, y * Z + 0.5); ctx.lineTo(cols * Z, y * Z + 0.5); }
  ctx.stroke(); ctx.restore();
  const X = (lx) => (lx - c0) * Z, Y = (y) => (y - r0) * Z;
  ctx.save(); ctx.lineWidth = 2;
  // baseline
  ctx.strokeStyle = css('--guide'); ctx.beginPath(); ctx.moveTo(0, Y(f.ascent)); ctx.lineTo(cols * Z, Y(f.ascent)); ctx.stroke();
  if (g) {
    // the pen before and after
    ctx.strokeStyle = css('--guide'); ctx.setLineDash([2, 3]);
    for (const px of [g.pen, g.pen + g.adv]) { ctx.beginPath(); ctx.moveTo(X(px), 0); ctx.lineTo(X(px), (r1 - r0) * Z); ctx.stroke(); }
    ctx.setLineDash([6, 4]); ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2.5;
    if (g.w) ctx.strokeRect(X(g.pen + g.bx), Y(g.by), g.w * Z, g.h * Z);
  }
  ctx.restore();
  const mark = state.cell || (state.link && state.link.i != null && g ? { lx: g.pen + g.bx + state.link.i, y: g.by + state.link.j } : null);
  if (mark && mark.lx >= c0 && mark.lx < c0 + cols && mark.y >= r0 && mark.y < r1) ring(ctx, X(mark.lx), Y(mark.y), Z);
  LOUPE = { Z, r0, r1, c0, cols, at, cov };
  $('st3-sub').textContent = `${FACE_JA[f.name]}、1 マスが 1 画素`;
  readout();
}
function readout() {
  const r = $('readout'); r.replaceChildren();
  const g = LAY.glyphs[state.sel];
  if (!g) return;
  const b = (t) => h('b', {}, r, t);
  const cell = state.cell;
  if (!cell) {
    if (!g.w) { r.append(`${quote(g)}は枠がなく、ペンを ${g.adv} 画素進めるだけです。`); return; }
    r.append(`${quote(g)}の枠は `); b(`${g.w}×${g.h}`);
    r.append(`。ペンから右へ ${g.bx}、行の上から ${g.by} 下に置き、ペンを ${g.adv} 進めます。マスを指すと、その画素の色の決まり方を出します。`);
    return;
  }
  const color = LOUPE.at(cell.lx, cell.y), a = LOUPE.cov(cell.lx, cell.y);
  if (state.scale >= 2) r.append(`画面の (${X0 + cell.lx}, ${Y0 + cell.y}) `);
  if (a == null) {
    r.append('は選んだ字の枠の外です。色は ');
    h('code', {}, r, hexRgb(color)); r.append('。');
    return;
  }
  r.append(`枠の (${cell.lx - g.pen - g.bx}, ${cell.y - g.by})：濃さ `); b(`0x${hx(a)} = ${a}`); r.append('。');
  if (a === 0) { r.append(' 0 なので DMA2D はこの画素を変えません。'); return; }
  if (a >= 255) { r.append(' 255 なので字の色 '); h('code', {}, r, hexRgb(INK)); r.append(' そのままです。'); return; }
  r.append(' (下の色 × ' + (255 - a) + ' ＋ 字の色 × ' + a + ' ＋ 127) ÷ 255 を R、G、B ごとに求めて ');
  h('code', {}, r, hexRgb(color)); r.append('。');
}
function loupeCell(e) {
  const rect = loupeC.getBoundingClientRect();
  const c = Math.floor((e.clientX - rect.left) / LOUPE.Z), y = Math.floor((e.clientY - rect.top) / LOUPE.Z) + LOUPE.r0;
  if (c < 0 || c >= LOUPE.cols || y < LOUPE.r0 || y >= LOUPE.r1) return null;
  return { lx: LOUPE.c0 + c, y };
}
function linkFromCell() {
  const g = LAY.glyphs[state.sel];
  const cell = state.cell;
  state.link = null;
  if (cell && g && g.w) {
    const i = cell.lx - g.pen - g.bx, j = cell.y - g.by;
    if (i >= 0 && j >= 0 && i < g.w && j < g.h) state.link = { mem: g.off + j * (state.stride ?? g.w) + i };
  }
}
loupeC.addEventListener('pointermove', (e) => { const c = loupeCell(e); state.cell = c; linkFromCell(); drawLoupe(); drawMemory(); });
loupeC.addEventListener('pointerdown', (e) => { state.cell = loupeCell(e); linkFromCell(); drawLoupe(); drawMemory(); });
loupeC.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { state.cell = null; state.link = null; drawLoupe(); drawMemory(); } });
loupeC.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (e.key === 'Escape') { state.cell = null; state.link = null; drawLoupe(); drawMemory(); return; }
  if (!d) return;
  e.preventDefault();
  const g = LAY.glyphs[state.sel];
  const c = state.cell || { lx: g ? g.pen + g.bx : LOUPE.c0, y: g && g.w ? g.by : LOUPE.r0 };
  state.cell = { lx: Math.max(LOUPE.c0, Math.min(LOUPE.c0 + LOUPE.cols - 1, c.lx + (state.cell ? d[0] : 0))), y: Math.max(LOUPE.r0, Math.min(LOUPE.r1 - 1, c.y + (state.cell ? d[1] : 0))) };
  linkFromCell(); drawLoupe(); drawMemory();
});
{
  const k = $('keys');
  for (const [cls, color, t] of [['dash', '--accent', '字の枠'], ['', '--guide', 'ベースライン'], ['dot', '--guide', 'ペンの位置と、送ったあと']]) {
    const s = h('span', {}, k); const i = h('i', { class: cls }, s); i.style.setProperty('--k', `var(${color})`); s.append(t);
  }
}

// controls
input.addEventListener('input', () => { state.text = input.value; state.stride = null; state.cell = null; update(); });
for (const b of document.querySelectorAll('[data-bold]')) b.addEventListener('click', () => { state.bold = b.dataset.bold === '1'; state.stride = null; state.cell = null; update(); drawCase(); });
for (const b of document.querySelectorAll('[data-scale]')) b.addEventListener('click', () => { state.scale = +b.dataset.scale; state.stride = null; state.cell = null; update(); drawCase(); });

// tooltip
function showTip(e, lines) {
  const t = $('tip'); t.hidden = false; t.replaceChildren();
  lines.filter(Boolean).forEach((l, n) => { if (n) t.append(h('br')); if (Array.isArray(l)) h(l[0], {}, t, l[1]); else t.append(l); });
  t.style.left = `${Math.min(innerWidth - t.offsetWidth - 8, e.clientX + 14)}px`;
  t.style.top = `${Math.min(innerHeight - t.offsetHeight - 8, e.clientY + 14)}px`;
}
function hideTip() { $('tip').hidden = true; }

// ---- what the CPU spends on one glyph ----
const SRC = Object.fromEntries(C.source.map((f) => [f.name, f]));
const short = (name) => name.split('.').pop();
const ns = (name) => name.split('.')[0];
// Per glyph: the trace's instructions for each function; mem.read_word is inside display_config.width there.
const perLine = (line) => { const [, , hits, began] = line; if (!began) return null; const o = {}; for (const [k, v] of Object.entries(hits)) o[k] = v / began; return o; };
const lineSum = (name) => (SRC[name] ? SRC[name].lines.reduce((a, l) => { const p = perLine(l); return a + (p ? Object.values(p).reduce((x, y) => x + y, 0) : 0); }, 0) : 0);
const OWN = {};
for (const name of Object.keys(SRC)) OWN[name] = perGlyph(name);
if (SRC['mem.read_word']) { OWN['mem.read_word'] = lineSum('mem.read_word') * callsPerGlyph('display_config.width'); OWN['display_config.width'] -= OWN['mem.read_word']; }
OWN['graphics.draw_glyph'] = perGlyph('graphics.draw_glyph');
const CALLS = { 'graphics.draw_glyph': 1, 'mem.read_word': callsPerGlyph('display_config.width') };
for (const name of Object.keys(SRC)) if (!(name in CALLS)) CALLS[name] = callsPerGlyph(name);
function callees(name) {
  const f = SRC[name], out = [];
  for (const line of f.lines) {
    let hit = null;
    for (const other of Object.keys(SRC)) {
      if (other === name) continue;
      const q = new RegExp(`(^|[^\\w.])${ns(other).replace('.', '\\.')}\\.${short(other)}\\(`);
      const u = new RegExp(`(^|[^\\w.])${short(other)}\\(`);
      if (q.test(line[1]) || (SRC[other].file === f.file && u.test(line[1]))) { hit = other; break; }
    }
    out.push(hit);
  }
  return out;
}
const INCL = {};
function inclusive(name) {   // per call, with what it calls
  if (name in INCL) return INCL[name];
  let v = OWN[name] / Math.max(1e-9, CALLS[name]);
  for (const c of callees(name)) if (c) v += inclusive(c);
  return (INCL[name] = v);
}
const KIND = { '-': ['k-body', 'そのほか'], frame: ['k-frame', '関数の出入り'], arith: ['k-arith', '掛け算のループ'], check: ['k-check', '配列の範囲の確認'], copy: ['k-check', '値のコピー'], drop: ['k-check', '後始末'] };
const OPEN = new Set(['graphics.mask_blit', 'graphics.dma_dest', 'font_sans.width', 'font_sans.glyph_index']);
const CALL_ROWS = {};
function block(name, parent, depth, opened) {
  const f = SRC[name];
  const box = h('div', { class: 'fn', id: depth ? null : 'fn-root' }, parent);
  const head = h('div', { class: 'fn-h' }, box);
  h('b', {}, head, name);
  head.append(`${f.file.split('/').pop()}:${f.first}`);
  const tot = h('span', { class: 'tot' }, head);
  const calls = CALLS[name];
  if (depth === 0) { tot.append('1 字で '); h('b', {}, tot, n0(inclusive(name))); tot.append(' 命令'); }
  else { tot.append(`1 回 ${n0(OWN[name] / calls)} 命令`); if (calls > 1.01) { tot.append('・1 字で '); h('b', {}, tot, `${n0(calls)} 回`); } }
  const cs = callees(name);
  f.lines.forEach((line, n) => {
    const [no, text] = line;
    const p = perLine(line);
    const row = (into) => {
      const r = h('div', { class: `ln${p ? '' : ' dead'}` }, into);
      h('span', { class: 'no' }, r, String(no));
      const s = h('span', { class: 'src' }, r, text.replace(/^ {0,4}/, ''));
      const cost = h('span', { class: 'cost' }, r);
      if (p) {
        const total = Object.values(p).reduce((a, b) => a + b, 0);
        const m = h('span', { class: 'm' }, cost);
        for (const k of ['frame', 'check', 'copy', 'drop', '-', 'arith']) if (p[k]) { const i = h('i', { class: KIND[k][0], title: KIND[k][1] }, m); i.style.width = `${Math.max(1, p[k] * 0.55)}px`; }
        cost.append(n0(total));
        const tag = p.arith ? '掛け算' : p.frame && total > 0 ? (no === f.first ? '出入り' : '') : '';
        if (tag) h('em', {}, cost, tag);
      }
      return { r, s, cost };
    };
    if (cs[n]) {
      const d = h('details', { class: 'call' }, box);
      (CALL_ROWS[cs[n]] ||= []).push(d);
      if (opened && OPEN.has(cs[n])) d.open = true;
      const sum = h('summary', {}, d);
      const { cost } = row(sum);
      h('em', { class: 'callee' }, cost, `＋${n0(inclusive(cs[n]))}`);
      const nest = h('div', { class: 'nest' }, d);
      d.addEventListener('toggle', () => { if (d.open && !nest.firstChild) block(cs[n], nest, depth + 1, false); }, { once: false });
      if (d.open) block(cs[n], nest, depth + 1, opened && cs[n] !== 'font_sans.glyph_index');
    } else row(box);
  });
}
// the words over it
const GROUPS = [
  ['g-font', '字の表を引く', (n) => n.startsWith('font_sans.'), 'font_sans.width'],
  ['g-glyph', 'draw_glyph', (n) => n === 'graphics.draw_glyph', null],
  ['g-blit', 'mask_blit', (n) => n === 'graphics.mask_blit', 'graphics.mask_blit'],
  ['g-clip', 'はみ出しを切る', (n) => n === 'graphics.clip_rect', 'graphics.clip_rect'],
  ['g-dma', 'レジスタに書く', (n) => /^graphics\.dma_|^display_config\.|^mem\./.test(n), 'graphics.dma_dest'],
];
function costSection() {
  $('cost-h').textContent = `CPU の ${n0(AVG)} 命令のうち ${pct(INDEX_SHARE, 1)}% は、同じ字の番号を ${INDEX_CALLS} 回求めること`;
  const lead = $('cost-lead');
  lead.append(`Editor に「${C.typed}」を 1 字ずつ打ったあいだの `); h('code', {}, lead, 'draw_glyph'); lead.append(` ${n0(C.glyph_calls)} 回のうち、DMA2D へ送った ${n0(drawn.count)} 回の平均です。`);
  lead.append(`字の幅、高さ、番地、置く位置、送り幅を 1 つずつ別の関数で引き、そのたびに `); h('code', {}, lead, 'glyph_index'); lead.append(' が同じ番号を計算します。');
  const bar = $('bar'), key = $('bar-key');
  for (const [cls, label, test, open] of GROUPS) {
    const v = Object.entries(OWN).filter(([n]) => test(n)).reduce((a, [, x]) => a + x, 0);
    if (!v) continue;
    const b = h('button', { type: 'button', class: cls, title: `${label} ${n0(v)} 命令（${pct(v, AVG)}%）`, 'aria-label': `${label} ${n0(v)} 命令。ソースで見る`, 'data-label': `${label} ${n0(v)}` }, bar);
    b.style.flex = String(v);
    b.addEventListener('click', () => {
      const d = open && CALL_ROWS[open] && CALL_ROWS[open][0];
      if (!d) { $('fn-root').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
      for (let p = d; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
      const row = d.querySelector('summary');
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      row.animate([{ background: css('--accent-soft') }, { background: 'transparent' }], { duration: 1800 });
    });
    const s = h('span', {}, key); h('b', {}, s, label); s.append(` ${n0(v)}（${pct(v, AVG)}%）`);
  }
  block('graphics.draw_glyph', $('listing'), 0, true);
  const kk = $('kind-key');
  kk.append('行の右：その行が 1 回に使う命令。');
  for (const k of ['-', 'frame', 'arith', 'check']) { const s = h('span', {}, kk); const i = h('i', { class: KIND[k][0] }, s); i.style.cssText = 'display:inline-block;width:12px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px'; s.append(KIND[k][1]); }
  kk.append('　＋ は呼んだ先の命令');
  // totals by kind, for one glyph
  const kinds = {};
  for (const name of Object.keys(SRC)) for (const line of SRC[name].lines) { const p = perLine(line); if (p) for (const [k, v] of Object.entries(p)) kinds[k] = (kinds[k] || 0) + v * CALLS[name]; }
  const fns = Object.values(CALLS).reduce((a, b) => a + b, 0);
  const notes = $('cost-notes');
  const note = (big, text) => { const p = h('p', {}, notes); h('b', {}, p, big); p.append(text); };
  note(`${n0(kinds.frame || 0)} 命令`, `関数に入って出るための命令。1 字で ${n0(fns)} 回、関数に入って出ます。`);
  note(`${n0(kinds.arith || 0)} 命令`, `掛け算のループ。この CPU には掛け算の命令がなく、y × ${DISPLAY_W} などを、ビットごとに足していくループで求めます。`);
  note(`${n0(AVG_BLANK)} 命令`, `空白 1 字の分。枠がないので DMA2D には何も送りませんが、表は ${n0((blank.calls['font_sans.glyph_index'] || 0) / Math.max(1, blank.count))} 回引きます。`);
}

// ---- the same drawing over the real screen ----
const cmpC = $('cmp-c');
const cmp = { view: 'diff', dx: 0, real: null, W: 0, H: 0 };
function runPixels(run, dx) {   // the page's drawing of one run, at its place in the picture, moved dx
  const lay = layout(run.text, run.face);
  const img = draw(lay, rgbHex(run.color), run.background.map(rgbHex), 0, null);
  const out = [];
  for (const g of lay.glyphs) {
    if (!g.w) continue;
    for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
      const lx = g.pen + g.bx + i, y = g.by + j;
      const k = (y * img.W + lx) * 4;
      out.push([run.x + lx + dx, run.y + y, img.px[k], img.px[k + 1], img.px[k + 2]]);
    }
  }
  return out;
}
function compareAll(dx) {
  const seen = new Map();
  for (const run of S.runs) for (const p of runPixels(run, dx)) seen.set(`${p[0]},${p[1]}`, p);
  let differ = 0;
  const bad = [];
  for (const p of seen.values()) {
    const k = (p[1] * cmp.W + p[0]) * 4;
    const r = cmp.real;
    if (p[0] < 0 || p[0] >= cmp.W || r[k] !== p[2] || r[k + 1] !== p[3] || r[k + 2] !== p[4]) { differ++; bad.push(p); }
  }
  return { pixels: seen.size, differ, bad, all: [...seen.values()] };
}
function drawCmp() {
  if (!cmp.real) return;
  const z = Math.max(1, Math.min(3, Math.floor(($('cmp-view').clientWidth - 2) / cmp.W)));
  const g = sized(cmpC, cmp.W * z, cmp.H * z);
  const base = new Uint8ClampedArray(cmp.real);
  const res = compareAll(cmp.dx);
  if (cmp.view === 'page') for (const p of res.all) { if (p[0] < 0 || p[0] >= cmp.W) continue; const k = (p[1] * cmp.W + p[0]) * 4; base[k] = p[2]; base[k + 1] = p[3]; base[k + 2] = p[4]; }
  if (cmp.view === 'diff') {
    const paper = PAPER;   // fade toward the screen's own paper, not the page's
    const kept = new Set(res.all.map((p) => p[1] * cmp.W + p[0]));
    for (let k = 0; k < base.length; k += 4) if (!kept.has(k / 4)) for (let c = 0; c < 3; c++) base[k + c] = Math.round(base[k + c] * 0.2 + paper[c] * 0.8);
    const bad = rgbOf(css('--bad'));
    for (const p of res.bad) { if (p[0] < 0 || p[0] >= cmp.W) continue; const k = (p[1] * cmp.W + p[0]) * 4; base[k] = bad[0]; base[k + 1] = bad[1]; base[k + 2] = bad[2]; }
  }
  const off = document.createElement('canvas'); off.width = cmp.W; off.height = cmp.H;
  off.getContext('2d').putImageData(new ImageData(base, cmp.W, cmp.H), 0, 0);
  g.drawImage(off, 0, 0, cmp.W * z, cmp.H * z);
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === cmp.view));
  $('sh-out').textContent = cmp.dx ? `${cmp.dx > 0 ? '右' : '左'}へ ${Math.abs(cmp.dx)}` : 'ずらさない';
  const v = $('verdict'); v.replaceChildren();
  v.append(`字の枠の中の ${n0(res.pixels)} 画素のうち、違うのは `);
  h('b', { style: res.differ ? 'color:var(--bad)' : null }, v, `${n0(res.differ)} 画素`);
  v.append(cmp.dx ? `。${Math.abs(cmp.dx)} 画素ずらすだけで、これだけ違います。` : '。');
  return res;
}
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => { cmp.view = b.dataset.view; drawCmp(); });
$('sh-l').addEventListener('click', () => { cmp.dx = Math.max(-3, cmp.dx - 1); drawCmp(); });
$('sh-r').addEventListener('click', () => { cmp.dx = Math.min(3, cmp.dx + 1); drawCmp(); });
function realSection() {
  const recorded = S.runs.reduce((a, r) => a + r.differ, 0), px = S.runs.reduce((a, r) => a + r.pixels, 0);
  $('real-h').textContent = recorded ? `本物の画面と ${n0(recorded)} 画素違う` : '本物の画面と 1 画素も違わない';
  const lead = $('real-lead');
  const what = { typed: '打った行', title: '題名（太字）', menu: 'メニュー' };
  const names = [...new Set(S.runs.map((r) => what[r.what] || r.what))].join('、');
  lead.append(`エミュレータが出した Editor の上のほうです（${names}）。同じ濃さの表から、DMA2D と同じ混ぜ方（`);
  h('code', {}, lead, 'blend_pixel'); lead.append(`）でこのページが描き直し、字の枠の中の ${n0(px)} 画素を比べます。`);
  const img = new Image();
  img.onload = () => {
    cmp.W = img.naturalWidth; cmp.H = img.naturalHeight;
    const c = document.createElement('canvas'); c.width = cmp.W; c.height = cmp.H;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    try { cmp.real = g.getImageData(0, 0, cmp.W, cmp.H).data; } catch (e) { cmp.real = null; }
    if (!cmp.real) { $('verdict').textContent = `記録したときに比べた結果：${n0(px)} 画素のうち、違うのは ${n0(recorded)} 画素。`; return; }
    const live = drawCmp();
    if (live.differ !== recorded && cmp.dx === 0) stale(`このページで比べると ${live.differ} 画素違い、記録の ${recorded} 画素と合いません。`);
  };
  img.src = SHOT;
}

// ---- the type case, and what the font takes in the kernel ----
function drawCase() {
  const box = $('case'); box.replaceChildren();
  const face = faceFor(state.bold, state.scale), f = FACES[face];
  const ink = rgbOf(css('--text'));
  const z = state.scale >= 2 ? 1 : 2;
  const box_ = css('--border');
  f.glyphs.forEach(([adv, bx, by, w, hh, off], n) => {
    const ch = String.fromCharCode(F.first + n);
    const b = h('button', { type: 'button', 'aria-label': `${ch === ' ' ? '空白' : ch} を足す（${w}×${hh} = ${w * hh} バイト）`, title: `「${ch}」 ${w}×${hh} = ${w * hh} バイト` }, box);
    const c = h('canvas', {}, b);
    const H = f.line_h;
    const left = Math.min(0, bx), right = Math.max(adv, bx + w, 1);   // a box may stick out of its advance
    const g = sized(c, (right - left) * z, H * z);
    if (w && hh) {
      const id = new ImageData(w, hh);
      for (let k = 0; k < w * hh; k++) { id.data[k * 4] = ink[0]; id.data[k * 4 + 1] = ink[1]; id.data[k * 4 + 2] = ink[2]; id.data[k * 4 + 3] = COV[off + k]; }
      const o = document.createElement('canvas'); o.width = w; o.height = hh; o.getContext('2d').putImageData(id, 0, 0);
      g.fillStyle = box_; g.fillRect((bx - left) * z, by * z, w * z, hh * z);   // the box, under the ink
      g.drawImage(o, (bx - left) * z, by * z, w * z, hh * z);
    }
    h('span', {}, b, ch === ' ' ? '空白' : ch);
    b.addEventListener('click', () => {
      if (ENC.encode(state.text).length >= 60) return;
      state.text += ch; input.value = state.text; state.stride = null; state.cell = null;
      rebuild(); select(LAY.glyphs.length - 1);
    });
  });
  // anti-aliasing in this face, and the rows and columns of 0 left at the edges of its boxes
  let all = 0, ink0 = 0, part = 0, loose = 0, edge = 0, boxes = 0;
  for (const [, , , w, hh, off] of f.glyphs) {
    for (let k = 0; k < w * hh; k++) { const a = COV[off + k]; all++; if (a) { ink0++; if (a < 255) part++; } }
    if (!w || !hh) continue;
    boxes++;
    const rowInk = (j) => { for (let i = 0; i < w; i++) if (COV[off + j * w + i]) return true; return false; };
    const colInk = (i) => { for (let j = 0; j < hh; j++) if (COV[off + j * w + i]) return true; return false; };
    let t = 0, bt = hh - 1, l = 0, r = w - 1;
    while (t < hh && !rowInk(t)) t++;
    if (t === hh) continue;
    while (!rowInk(bt)) bt--;
    while (!colInk(l)) l++;
    while (!colInk(r)) r--;
    const tight = (bt - t + 1) * (r - l + 1);
    if (tight < w * hh) { loose++; edge += w * hh - tight; }
  }
  const faceAll = all;
  const note = $('case-note'); note.replaceChildren();
  note.append(`押すと、その字を行の最後に足します。${FACE_JA[f.name]}では、インクのある画素の `);
  h('b', {}, note, `${pct(part, ink0)}%`);
  note.append(' が 0 と 255 の間の濃さで、字の縁をなめらかに見せています。枠の中でも、バイトの ');
  h('b', {}, note, `${pct(all - ink0, all)}%`);
  note.append(' は 0（何も塗らない）です。灰色の地が字の枠で、');
  if (loose) {
    note.append(`${boxes} 字のうち ${loose} 字は、枠の端に 0 だけの行や列が残っています。その分だけで `);
    h('b', {}, note, `${n0(edge)} バイト`);
    note.append(`（この書体の ${pct(edge, faceAll)}%）です。`);
  } else note.append('どの字も枠の端までインクがあります。');
}
function caseSection() {
  const fp = F.footprint;
  const total = fp.tables.reduce((a, [, v]) => a + v, 0) + fp.code.reduce((a, [, v]) => a + v, 0);
  $('case-h').textContent = `フォントはカーネルの ${n0(total / 1024)} KB（${(total / fp.image_bytes * 100).toFixed(1)}%）`;
  const lead = $('case-lead');
  lead.append(`${FONT_NAME} から `);
  h('code', {}, lead, 'tools/gen_font.py'); lead.append(' が作った 4 つの書体を、');
  h('code', {}, lead, 'font_sans.mln'); lead.append(` の配列としてカーネル ${fp.image} に入れています。1 字が持つのは字の枠の中の濃さだけで、行の高さや送り幅の分の余白は持ちません。この ${S.display[0]}×${S.display[1]} の画面は UI の倍率が 2 なので、出るのは 2x の 2 書体です。`);
  if (S.runs.some((r) => !FACES[r.face].name.endsWith('2x'))) stale('画面で見つけた字に 2x でない書体があります。この説明は古くなっています。');
  const faceBytes = FACES.map((f) => f.glyphs.reduce((a, g) => a + g[3] * g[4], 0));
  const code = fp.code.reduce((a, [, v]) => a + v, 0);
  const parts = [
    ...FACES.map((f, i) => [f.name.endsWith('2x') ? 'used' : 'unused', `${FACE_JA[f.name]} の濃さ`, faceBytes[i]]),
    ['tables', '字ごとの表など', total - code - faceBytes.reduce((a, b) => a + b, 0)],
    ['code', 'コード', code],
  ].sort((a, b) => (a[0] === 'used' ? 0 : a[0] === 'unused' ? 1 : 2) - (b[0] === 'used' ? 0 : b[0] === 'unused' ? 1 : 2));
  const bar = $('bytes'), key = $('bytes-key');
  for (const [cls, label, v] of parts) {
    const s = h('span', { class: cls, title: `${label} ${n0(v)} バイト`, 'data-label': label }, bar);
    s.style.flex = String(v);
    const k = h('span', {}, key); h('b', {}, k, label); k.append(` ${n0(v)} バイト`);
  }
  drawCase();
}

// ---- the words ----
function stale(text) { const s = $('stale'); s.hidden = false; s.textContent = (s.textContent ? s.textContent + ' ' : '') + text; }
$('h1').textContent = `1 文字は DMA2D へのコマンド 1 つ。CPU はその用意に ${n0(AVG)} 命令`;
{
  const lead = $('lead');
  lead.append(`MyOS は ${FONT_NAME} を前もって濃さの表（${n0(COV.length)} バイト）にして、カーネルに入れています。字を描くときは表の 1 枠と色を DMA2D に渡すだけで、画素を混ぜるのは DMA2D です。`);
}
$('hint').textContent = '字を押すか、← → で選ぶと、その字の道を下にたどります。ASCII の外の文字は、MyOS と同じく 1 バイトずつ「?」になります。';
if (C.typed !== TYPED.text) stale(`仕事を数えた文（${C.typed}）と画面の文（${TYPED.text}）が違います。記録し直してください。`);
if (C.truncated) stale('トレースが途中で切れています。命令の数は一部だけです。');
if (!F.in_kernel_image) stale('font_sans.mln の濃さが kernel_linked.mbin の中に見つかりません。ビルドが古いかもしれません。');
const repos = Object.entries(C.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
for (const t of [
  `記録：docs/atlas/pages/glyphs/record.py が、ビルド（build/）とその実行から ${C.date.slice(0, 16).replace('T', ' ')} に取りました。ソースは ${repos}。`,
  `フォント：system/MyOS/src/ui/font_sans.mln をそのまま読んだものです。同じ ${n0(COV.length)} バイトが kernel_linked.mbin の中にあることも確かめています。大きさは kernel_linked.mbin.map から。`,
  `実行：エミュレータで MyOS を起動し、Editor に「${C.typed}」を 1 字ずつ打ちました。そのあいだ、文字を描く関数への呼び出しを trace に、CPU が終えた命令の数を番地ごとに profile に取っています。`,
  `命令の数：draw_glyph 1 回の数は、その呼び出しの中で終えた命令です。割り込みの分（${C.interrupts.glyph_calls} 回の呼び出しで ${n0(C.interrupts.instructions)} 命令）は除きました。行ごとの数は、profile の番地ごとの回数を kernel_linked.mbin.lines で行に分け、その行が始まった回数で割ったものです。`,
  `レジスタ：番地は graphics.unsafe.mln と kernel_linked.mbin.map から。DEST は、打った行を Editor の 1 行目（画面の (${X0}, ${Y0})）に描くとして計算しています。`,
  '本物の画面：screen.screenshot の 2048×1536 から Editor の上のほうを、縮めずに切り抜いたものです。DMA2D の仕事（画素を混ぜる）は、エミュレータが CMD を書いた瞬間に runtime/MyEmulator の src/machine/dma2d.rs で行うので、CPU の命令には入りません。',
]) h('li', {}, $('sources'), t);
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;

const firstG = ENC.encode(state.text).indexOf('g'.charCodeAt(0));
state.sel = firstG >= 0 ? firstG : 0;
update();
costSection();
realSection();
caseSection();
// A segment of a bar says what it is only where its words fit.
function labelBars() {
  for (const e of document.querySelectorAll('[data-label]')) {
    e.textContent = e.dataset.label;
    if (e.scrollWidth > e.clientWidth + 1) e.textContent = '';
  }
}
labelBars();
let resizeTimer = 0;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { update(); drawCmp(); labelBars(); }, 120); });
