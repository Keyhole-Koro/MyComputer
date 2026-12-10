// 第 9 章「画面」. The text scrolls on the left; the figure on the right follows the step being read. Every figure is
// drawn from data/chapter.json: x typed into the Editor once, followed from the DOM's row to the screen's pixels. The
// calls of the two frames, the damage list read from RAM, the profile and the pictures come from the key recorded again
// (run.json, record.py --run), which is films.json's run event for event; the font's tables, the theme, the registers
// and the display's size from the code at the pinned commits.
// include: _course/course.js

// ---- the run, in the numbers the text quotes ----
const F = C.facts, R = C.run, FL = C.films;
const [F0, F1] = R.frames;
const NODE = Object.fromEntries(R.nodes.map((n) => [n.id, n]));
const one = (pred) => R.nodes.find(pred) || { box: [0, 0, 0, 0] };
const DESK = one((n) => n.role === 'desktop'), BAR = one((n) => n.role === 'toolbar');
const WIN = one((n) => n.role === 'window' && n.name === 'Editor'), TERM = one((n) => n.role === 'window' && n.name === 'Terminal');
const TEXT = one((n) => n.test === 'editor-text'), POS = one((n) => n.test === 'editor-position');
const G = F.font.x, CHK = R.checks, TA = R.text_area, SC = F.scale;
const SH = F.shadow_size * SC, OFF = F.shadow_offset * SC;
const kids = (id) => R.nodes.filter((n) => n.parent === id);
const box4 = (n) => [n.box[0], n.box[1], n.box[0] + n.box[2], n.box[1] + n.box[3]];
const extent = (n, sh = SH) => (n.role === 'window' ? [n.box[0] - sh, n.box[1] - sh, n.box[0] + n.box[2] + sh, n.box[1] + n.box[3] + sh + OFF] : box4(n));
const clipTo = (r) => [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(F.display_w, r[2]), Math.min(F.display_h, r[3])];
const meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const rectStr = (r) => (r ? `(${r[0]}, ${r[1]})–(${r[2]}, ${r[3]})` : '?');
const at2 = (x, y) => `(${x}, ${y})`;
const hexc = (c) => (c == null ? '?' : `0x${(c >>> 0).toString(16).toUpperCase().padStart(6, '0')}`);
const words = (hexed) => { const out = []; for (let i = 0; i + 8 <= (hexed || '').length; i += 8) out.push(parseInt(hexed.slice(i, i + 8), 16) | 0); return out; };
const callOf = (list, name) => (list || []).find((p) => p[0] === name) || [name, null, 0];
const topOf = (fr, j, id) => fr.parts[j].tops.find((t) => t.id === id) || { ins: null, cmds: [], glyphs: null };
const visit = (fr, j, id) => fr.parts[j].walk.find((w) => w.id === id) || {};
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const arith = (fn) => sum(Object.entries((R.profile[fn] || {}).lines || {}).filter(([key]) => key.endsWith(':arith')).map(([, n]) => n));
const threadOf = (label) => Number(Object.keys(FL.threads).find((t) => FL.threads[t] === label));
const ED = threadOf('editor');
// every call that added to the damage list, in order (record.py keeps the callers of each)
const DMG = R.damage.filter((d) => d.via);
const dEdited = DMG.find((d) => d.via.includes('dom_widgets.edited')) || {};
const dSet = DMG.filter((d) => d.via[1] === 'dom.set_text' && !d.via.includes('dom.damage_taskbar'));
const dBar = DMG.find((d) => d.via.includes('dom.damage_taskbar')) || {};
const TAKES = R.damage.filter((d) => d.take);
// the clip the caret and x were drawn under: the damage, the Editor's box (a window clips its children), the
// TextArea's box inset by the UI scale (draw_text_area's push_clip)
const AREA_CLIP = meet(meet(F0.rects[0], box4(WIN)), [TEXT.box[0] + SC, TEXT.box[1] + SC, TEXT.box[0] + TEXT.box[2] - SC, TEXT.box[1] + TEXT.box[3] - SC]);
const CARET = CHK.caret, GLYPH_AT = CHK.glyph_at;
const destOf = (x, y) => F.vram_base + (y * F.display_w + x) * 4;
const mulPer = arith('graphics.dma_dest') / (R.profile['graphics.dma_dest'] || {}).calls;
// the line of dma_dest that computes the address: the one whose instructions include the multiply ('arith')
const addrLine = (() => {
  const lines = (R.profile['graphics.dma_dest'] || {}).lines || {}, at = (Object.keys(lines).find((key) => key.endsWith(':arith')) || '').split(':')[0];
  return { no: Number(at), ins: sum(Object.entries(lines).filter(([key]) => key.split(':')[0] === at).map(([, n]) => n)) };
})();
const pxStored = arith('graphics.put_pixel') / mulPer;
const terms = [[F0, 0], [F1, 0], [F1, 1]].filter(([fr, j]) => visit(fr, j, TERM.id).drew).map(([fr, j]) => topOf(fr, j, TERM.id).ins);
const tick0 = FL.irqs.find((x) => x.cause.includes('timer') && x.at > F0.at && x.at < F0.swap) || {};
const edBand0 = FL.bands.find((b) => b[2] === ED && b[0] > F0.at && b[1] < F0.swap) || [0, 0];
const hotOwn = (name) => (R.hot.find((h) => h[0] === name) || [name, null])[1];
const textR = (F.colours.TEXT_PRIMARY >> 16) & 255, sample = CHK.sample[0];
const blendR = (a) => Math.floor((255 * (255 - a) + textR * a + 127) / 255);
const skipped0 = F0.parts[0].walk.filter((w) => !w.drew).map((w) => w.ins);
const shadowEx = (R.exercises || {}).shadow || {};
const SHADOW_N = shadowEx.size || null;
if (rectStr(clipTo(extent(WIN))) !== rectStr(F1.rects[0])) console.warn('章: 窓の範囲の計算が、RAM で読んだ 2 枚目の傷と合わない');
if (rectStr(box4(TEXT)) !== rectStr(F0.rects[0])) console.warn('章: 本文の四角が、RAM で読んだ 1 枚目の傷と合わない');
if (!Number.isInteger(mulPer) || !Number.isInteger(pxStored)) console.warn('章: 掛け算の命令の数が割り切れない');
if (blendR(sample[2]) !== ((sample[3] >> 16) & 255)) console.warn('章: 混ぜる式の答えが、記録した画素と合わない');
if (SHADOW_N && shadowEx.rects && rectStr(clipTo(extent(WIN, SHADOW_N * SC))) !== rectStr(shadowEx.rects[0])) console.warn('章: 影を変えた窓の範囲が、やってみるの出力と合わない');
const V = {
  end: FL.end, swap0: F0.swap, swap1: F1.swap, pf0At: F0.at, paint0: F0.ins, paint1: F1.ins, paint: R.paint_total, paintPct: pct(R.paint_total, FL.end),
  dispW: F.display_w, dispH: F.display_h, baseW: F.base_w, baseH: F.base_h, scale: SC, nodeMax: F.node_max, damageMax: F.damage_max,
  deskId: DESK.id, barId: BAR.id, termId: TERM.id, edId: WIN.id, textId: TEXT.id,
  dmgEdited: dEdited.at, dmgTitle: (dSet[0] || {}).at, dmgBar: dBar.at, dmgLabel: (dSet[2] || {}).at,
  shadowSize: F.shadow_size, shadowOff: F.shadow_offset, shadowPx: SH, shadowBelow: SH + OFF,
  bgIns: F0.parts[0].background, renders0: F0.parts[0].walk.length, drawn0: F0.parts[0].walk.filter((w) => w.drew).length,
  skipMin: Math.min(...skipped0), skipMax: Math.max(...skipped0),
  term0: topOf(F0, 0, TERM.id).ins, termCmds0: topOf(F0, 0, TERM.id).cmds.length, termGlyphs0: topOf(F0, 0, TERM.id).glyphs,
  cmds0: F0.cmds.length, edCmds0: topOf(F0, 0, WIN.id).cmds.length, areaCmds: TA.cmds.length,
  px0: F0.changed.pixels, px1: F1.changed.pixels, pxBoxW: F0.changed.box[2] - F0.changed.box[0] + 1, pxBoxH: F0.changed.box[3] - F0.changed.box[1] + 1,
  term0Pct: pct(topOf(F0, 0, TERM.id).ins, F0.ins),
  glyphAdv: G.adv, caretX: CARET[0], caretY: CARET[1], caretW: CARET[2], caretH: CARET[3], caretPx: CARET[2] * CARET[3],
  mulBits: F.display_w.toString(2).length, mulPer, destIns: callOf(TA.caret.parts, 'graphics.dma_dest')[1], cmdFill: F.cmds.FILL, cmdMask: F.cmds.MASK_A8,
  caretIns: TA.caret.ins,
  faces: F.font.faces.length, glyphCount: F.font.count, face: G.face, faceBase: G.face_base, charOff: G.char.charCodeAt(0) - 0x20, glyphIndex: G.index,
  glyphW: G.w, glyphH: G.h, glyphBy: G.by, glyphOff: G.off, glyphPx: G.w * G.h,
  sampleA: sample[2], sampleInv: 255 - sample[2], textR, sampleR: blendR(sample[2]), covered: CHK.glyph_covered,
  glyphIns: TA.glyph.ins, indexCalls: TA.glyph.index_calls, indexIns: TA.glyph.index_ins, maskIns: callOf(TA.glyph.parts, 'graphics.mask_blit')[1],
  refresh: F.refresh_hz, tickAt: tick0.at, edRun: edBand0[1] - edBand0[0], edAt: (FL.bands.find((b) => b[2] === ED) || [])[0],
  vramPx: F.display_w * F.display_h, vramMiB: (F.display_w * F.display_h * 4) / 2 ** 20,
  termBoth: sum(terms), termPct: pct(sum(terms), R.paint_total),
  addrLineNo: addrLine.no, addrLineIns: addrLine.ins, addrLinePct: pct(addrLine.ins, (R.profile['graphics.dma_dest'] || {}).self),
  destSelf: (R.profile['graphics.dma_dest'] || {}).self, destCalls: (R.profile['graphics.dma_dest'] || {}).calls, mulAll: arith('graphics.dma_dest'),
  sansIndex: hotOwn('font_sans.glyph_index'), monoIndex: hotOwn('font_mono.glyph_index'),
  lineIns: (R.profile['graphics.draw_line'] || {}).self + (R.profile['graphics.put_pixel'] || {}).self, pxStored, pxSkipped: (R.profile['graphics.put_pixel'] || {}).calls - pxStored,
  rect1aW: F1.rects[0][2] - F1.rects[0][0], rect1aH: F1.rects[0][3] - F1.rects[0][1], kernelBlock: F.kernel_block,
  shadowRight: SHADOW_N ? clipTo(extent(WIN, SHADOW_N * SC))[2] : null, shadowBottom: SHADOW_N ? clipTo(extent(WIN, SHADOW_N * SC))[3] : null,
  shadowGrow: SHADOW_N ? clipTo(extent(WIN, SHADOW_N * SC))[2] - F1.rects[0][2] : null,
};
const ram0 = words(F0.ram_frame).slice(0, 4);
const X = {
  textBox: `${at2(TEXT.box[0], TEXT.box[1])} から ${TEXT.box[2]}×${TEXT.box[3]}`, rect0: rectStr(F0.rects[0]), ram0: `(${ram0.join(', ')})`,
  rect1a: rectStr(F1.rects[0]), rect1b: rectStr(F1.rects[1]), termExt: rectStr(extent(TERM)),
  caretAt: at2(CARET[0], CARET[1]), caretColour: hexc(F.colours.CARET), areaClip: rectStr(AREA_CLIP), vramBase: hex8(F.vram_base),
  caretDest: hex8(destOf(CARET[0], CARET[1])), pen: at2(...CHK.pen), faceName: G.face_name, glyphAt: at2(...GLYPH_AT),
  glyphSrc: hex8(CHK.glyph_address), textColour: hexc(F.colours.TEXT_PRIMARY), swapAddr: hex8(F.regs.DISPLAY_SWAP_ADDR),
};

// ---- the parts the figures share ----
const img = (k, g, name, x, y, w, h, attrs = {}) => {
  if (!D.data[name]) { console.warn(`章: 絵 ${name} が無い`); return null; }
  return k.put('image', { href: D.data[name], x, y, width: w, height: h, preserveAspectRatio: 'none', ...attrs }, g);
};
// the screen picture fitted into A, 4:3; M maps a display rectangle [x0, y0, x1, y1] onto it
function screen(k, g, A, name, o = {}) {
  const sc = Math.min(A.w / F.display_w, A.h / F.display_h), w = F.display_w * sc, h = F.display_h * sc;
  const x = A.x + (o.left ? 0 : (A.w - w) / 2), y = A.y;
  k.rect(x - 1, y - 1, w + 2, h + 2, 'ls-frame', 3, g);
  if (name) img(k, g, name, x, y, w, h, { opacity: o.opacity });
  const M = (r) => ({ x: x + r[0] * sc, y: y + r[1] * sc, w: (r[2] - r[0]) * sc, h: (r[3] - r[1]) * sc });
  return { x, y, w, h, sc, M };
}
const outline = (k, g, S, r, cls, attrs) => { const b = S.M(r); return k.rect(b.x, b.y, Math.max(1.5, b.w), Math.max(1.5, b.h), cls, 2, g, attrs); };
// real pixels, magnified: the corner picture (display pixels from R.corner) seen through [x, y, w, h] of its own pixels
function pixels(k, g, name, view, x, y, w, h) {
  const sv = k.put('svg', { x, y, width: w, height: h, viewBox: view.join(' '), preserveAspectRatio: 'none' }, g);
  img(k, sv, name, 0, 0, R.corner[2], R.corner[3], { 'image-rendering': 'optimizeSpeed', style: 'image-rendering: pixelated' });
  return sv;
}
const LABEL = (n) => {
  if (!n) return '?';
  if (n.role === 'window') return `${n.name} の窓`;
  if (n.role === 'terminal') return '端末';
  if (n.role === 'textarea') return '本文（TextArea）';
  if (n.role === 'toolbar') return 'タスクバー';
  if (n.role === 'desktop') return 'デスクトップ';
  if (n.role === 'menubutton') return `メニュー ${n.name}`;
  if (n.test === 'editor-position') return `「${n.before}」`;
  if (n.test === 'editor-status') return '状態の欄（空）';
  if (n.role === 'none') return 'メニューの帯';
  return n.role;
};
const SHORT = (n) => ({ window: n && n.name, terminal: '端末', textarea: '本文', toolbar: 'タスクバー', menubutton: n && n.name, desktop: 'デスクトップ' }[n && n.role] || (n && n.test === 'editor-position' ? '下の行' : n && n.test === 'editor-status' ? '状態' : '帯'));
const PAINT_ORDER = [...kids(DESK.id).filter((n) => n.id !== BAR.id), BAR];
function regRow(k, g, x, y, w, h, name, addr, value, cls = '', z = 1) {
  k.rect(x, y, w, h, `ls-reg ${cls}`, 5, g);
  k.text(x + 8, y + h * 0.66, name, 'ls-t', { parent: g, size: 12 * z, max: w * 0.34 });
  if (addr) k.text(x + w * 0.36, y + h * 0.66, addr, 'ls-addr small', { parent: g, size: 11, max: w * 0.3 });
  if (value != null && value !== '') k.text(x + w - 8, y + h * 0.66, value, `ls-v${cls.includes('hot') ? ' on' : ''}`, { parent: g, anchor: 'end', size: 12.5 * z, max: w * 0.4 });
}
function chip(k, g, x, y, w, h, label, cls, z = 1) {
  k.rect(x, y, w, h, cls, h / 2, g);
  k.text(x + w / 2, y + h * 0.68, label, 'ls-t', { parent: g, anchor: 'middle', size: 12 * z, max: w - 10 });
}
// the hatching the hidden window's paint is shown with
function hatch(k, g) {
  const defs = k.put('defs', {}, g);
  const pat = k.put('pattern', { id: 'ls-hatch', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  k.put('line', { x1: 0, y1: 0, x2: 0, y2: 7, class: 'ls-hatch-line' }, pat);
}

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // 1. the tree the screen is drawn from: the desktop's subtree beside the screen, in the order it is painted; the
  // scale; the TextArea's row
  tree(k, g, s, u) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    const rows = [];
    const add = (n, d) => { rows.push([n, d]); for (const c of kids(n.id)) add(c, d + 1); };
    add(DESK, 0);
    if (!compact) k.text(pad, pad + 12, s === 2 ? `ノード ${TEXT.id} の行（表の 1 行）` : 'OS の DOM：デスクトップの木と、画面の上の四角', 'h', { parent: g, size: 13.5 * z, max: W });
    const top = compact ? pad : pad + 28;
    const seen = PAINT_ORDER.map((n, j) => (s === 0 ? (REDUCED ? 1 : k.span(u, 0.08 + j * 0.28, 0.3 + j * 0.28)) : 1));
    if (s < 2) {
      // the tree (wide) and the screen
      const TW = compact ? 0 : Math.min(W * 0.42, 300 * z), rh = Math.min(30 * z, (k.h * 0.62) / rows.length);
      if (!compact) {
        rows.forEach(([n, d], j) => {
          const x = pad + d * 16, y = top + j * (rh + 3), w = TW - d * 16;
          if (d) k.path(`M${pad + (d - 1) * 16 + 8},${y - 3} V${y + rh / 2} H${x}`, 'ls-edge', g);
          const order = PAINT_ORDER.indexOf(n), on = s === 1 ? n.id === TEXT.id : order >= 0 && seen[order] > 0.5;
          k.rect(x, y, w, rh, `ls-node${on ? ' on' : ''}`, 5, g);
          k.text(x + 7, y + rh * 0.68, String(n.id), 'ls-id', { parent: g, size: 11 });
          k.text(x + 34, y + rh * 0.68, LABEL(n), 'small', { parent: g, size: 12 * z, max: w - 40 - (order >= 0 ? 24 : 0) });
          if (order >= 0 && s === 0 && seen[order] > 0) {
            k.circle(x + w - 13, y + rh / 2, 9, 'ls-badge', g, { opacity: seen[order] });
            k.text(x + w - 13, y + rh / 2 + 4, String(order + 1), 'ls-badge-t', { parent: g, anchor: 'middle', size: 11, opacity: seen[order] });
          }
        });
      }
      const A = compact ? { x: pad, y: top, w: s === 1 ? W * 0.56 : W, h: k.h - top - (s === 0 ? 44 : 20) } : { x: pad + TW + 18, y: top, w: W - TW - 18, h: Math.min(k.h * 0.5, (W - TW - 18) * 0.75) };
      const S = screen(k, g, A, 'screen-before.png', { left: compact });
      if (s === 0) {
        PAINT_ORDER.forEach((n, j) => {
          if (seen[j] <= 0) return;
          const b = S.M(box4(n));
          k.rect(b.x, b.y, b.w, b.h, `ls-box${seen[j] >= 1 && (j === PAINT_ORDER.length - 1 || seen[j + 1] <= 0) ? ' on' : ''}`, 3, g, { opacity: seen[j] });
          k.circle(b.x + 12, b.y + 12, 9, 'ls-badge', g, { opacity: seen[j] });
          k.text(b.x + 12, b.y + 16, String(j + 1), 'ls-badge-t', { parent: g, anchor: 'middle', size: 11, opacity: seen[j] });
        });
        const say = `描く順：${PAINT_ORDER.map((n, j) => `${j + 1} ${SHORT(n)}`).join(' → ')}`;
        k.text(compact ? pad : A.x, S.y + S.h + (compact ? 22 : 28), say, 'callout', { parent: g, size: 12.5 * z, max: compact ? W : A.w });
        if (!compact) {
          k.text(A.x, S.y + S.h + 50, 'タスクバーは子の頭にあるが、窓のあとで描く', 'small', { parent: g, size: 12 * z, max: A.w });
          // the same three as one pile: each painted over what came before it, on the one picture
          const dy = S.y + S.h + 80, cw = A.w * 0.62, chh = Math.min(70 * z, (k.h - dy - 40) / 2.2), step = Math.min(34 * z, (A.w - cw) / 2);
          if (chh > 30) {
            k.text(A.x, dy, '1 枚の絵に、後のものほど上に塗る', 'small', { parent: g, size: 12 * z, max: A.w });
            PAINT_ORDER.forEach((n, j) => {
              if (seen[j] <= 0) return;
              const x = A.x + j * step, y = dy + 14 + j * chh * 0.45;
              k.rect(x, y, cw, chh, `ls-tile ${n.role === 'toolbar' ? 'o-bar' : n.id === WIN.id ? 'o-ed' : 'o-term'}`, 6, g, { opacity: seen[j] });
              k.text(x + 10, y + 20, `${j + 1}  ${LABEL(n)}`, 'ls-t', { parent: g, size: 12.5 * z, max: cw - 20, opacity: seen[j] });
            });
          }
        }
        return;
      }
      // s1: the TextArea's box, and the scale that put it there
      const a = REDUCED ? 1 : k.span(u, 0.05, 0.5);
      outline(k, g, S, box4(TEXT), 'ls-box on', { opacity: a });
      const lg = TEXT.box.map((v) => v / SC);
      const lines = compact
        ? [[`${F.display_w}÷${F.base_w}、${F.display_h}÷${F.base_h}`, 'small'], [`小さい方 = ${SC}`, 'callout'], [`論理 (${lg[0]}, ${lg[1]})`, 'small'], [`${lg[2]}×${lg[3]}  × ${SC}`, 'small'],
          [`画面 (${TEXT.box[0]}, ${TEXT.box[1]})`, 'callout'], [`${TEXT.box[2]}×${TEXT.box[3]}`, 'callout']]
        : [[`倍率 = min(${F.display_w} ÷ ${F.base_w}, ${F.display_h} ÷ ${F.base_h})`, 'small'], [`= ${SC}`, 'callout'],
          [`論理の (${lg[0]}, ${lg[1]}) ${lg[2]}×${lg[3]}`, 'small'], [`× ${SC} →`, 'small'], [`画面の (${TEXT.box[0]}, ${TEXT.box[1]}) ${TEXT.box[2]}×${TEXT.box[3]}`, 'callout']];
      const lx = compact ? A.x + S.w + 12 : A.x, ly = compact ? top + 14 : S.y + S.h + 30, lw = compact ? W - S.w - 12 : A.w;
      lines.forEach(([t, cls], j) => k.text(lx, ly + j * (compact ? 21 : 24 * z), t, cls, { parent: g, size: (compact ? 11.5 : 13) * z, max: lw, opacity: j < 2 ? 1 : a }));
      return;
    }
    // s2: the row itself: what painting reads from it, and what x changed
    const t = REDUCED ? 1 : k.span(u, 0.25, 0.7);
    const kind = F.kinds.indexOf('TEXT_AREA');
    const fields = [['id', String(TEXT.id), null], ['kind', `TEXT_AREA（${kind}）`, null], ['x', String(TEXT.box[0]), null], ['y', String(TEXT.box[1]), null],
      ['w', String(TEXT.box[2]), null], ['h', String(TEXT.box[3]), null], ['len', String(TEXT.before.length), String(TEXT.after.length)],
      ['cursor', String(TEXT.before.length), String(TEXT.after.length)], ['text', `"${TEXT.before}"`, `"${TEXT.after}"`]];
    const cw = compact ? W : Math.min(W * 0.58, 360 * z), rh = compact ? Math.min(24, (k.h - top - 30) / fields.length) : Math.min(36 * z, (k.h - top - 120) / fields.length);
    k.rect(pad, top - 4, cw, fields.length * rh + 8, 'ls-node', 8, g);
    fields.forEach(([name, before, after], j) => {
      const y = top + j * rh, changes = after != null && after !== before;
      if (changes) k.rect(pad + 4, y + 1, cw - 8, rh - 2, 'ls-node on', 4, g, { opacity: t });
      k.text(pad + 12, y + rh * 0.66, name, 'ls-k mono', { parent: g, size: 12 * z });
      const vx = pad + cw * 0.36;
      k.text(vx, y + rh * 0.66, before, 'ls-v', { parent: g, size: 12.5 * z, opacity: changes ? 1 - 0.35 * t : 1, max: cw * 0.3 });
      if (changes) {
        k.text(vx + cw * 0.28, y + rh * 0.66, '→', 'small', { parent: g, size: 12.5 * z, opacity: t });
        k.text(vx + cw * 0.36, y + rh * 0.66, after, 'ls-v on', { parent: g, size: 13.5 * z, opacity: t, max: cw * 0.26 });
      }
    });
    if (!compact) {
      const nx = pad + cw + 18, nw = W - cw - 18;
      const S = screen(k, g, { x: nx, y: top, w: nw, h: nw * 0.75 }, 'screen-before.png');
      outline(k, g, S, box4(TEXT), 'ls-box on');
      k.text(nx, S.y + S.h + 26, '画面はまだ前のまま', 'callout', { parent: g, size: 12.5 * z, max: nw, opacity: t });
      k.text(nx, S.y + S.h + 48, '変わったのは表の 1 行だけ', 'small', { parent: g, size: 12 * z, max: nw, opacity: t });
      k.text(pad, top + fields.length * rh + 34, `cursor は下の行が「${POS.before}」→「${POS.after}」になったことからも分かる`, 'small', { parent: g, size: 11.5 * z, max: W, opacity: t });
    }
  },

  // 2. the damage list: the screen with what each change marks, the 8 slots of g_damage and of g_frame
  damage(k, g, s, u) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    const top = compact ? pad : pad + 28;
    const titles = ['ノード 16 が変わった：範囲を傷に', 'damage_rect：重なれば広げ、離れていれば空き枠へ', 'take_damage：表を g_frame に写して空にする', '2 枚目：題の * のための傷'];
    if (!compact) k.text(pad, pad + 12, titles[s], 'h', { parent: g, size: 13.5 * z, max: W });
    // the slots' contents at this moment of the step
    const empty = Array(F.damage_max).fill(null);
    let dmg = empty.slice(), frame = empty.slice(), fresh = -1, events = [];
    const win = clipTo(extent(WIN)), bar = clipTo(box4(BAR)), label = box4(POS);
    if (s === 0) { const t = REDUCED ? 1 : k.span(u, 0.45, 0.8); if (t > 0) { dmg[0] = F0.rects[0]; fresh = 0; } }
    if (s === 1) { dmg[0] = F0.rects[0]; fresh = 0; }
    if (s === 2) { const t = REDUCED ? 1 : k.span(u, 0.2, 0.7); if (t < 1) dmg[0] = F0.rects[0]; frame[0] = t > 0.5 ? ram0 : null; if (t > 0.5) fresh = -2; }
    if (s === 3) {
      frame[0] = ram0;
      events = [[dSet[0], win, 'set_text（窓 10）', 'new', 0], [dBar, bar, 'damage_taskbar', 'new', 1], [dSet[1], win, 'set_text（窓 10）', 'merge', 0],
        [dSet[2], label, `set_text（${SHORT(POS)}）`, 'merge', 0], [dSet[3], label, `set_text（${SHORT(POS)}）`, 'merge', 0]];
      const n = REDUCED ? events.length : Math.min(events.length, Math.floor(k.span(u, 0, 0.8) * (events.length + 0.999)));
      events.slice(0, n).forEach(([, r, , how, slot]) => { if (how === 'new') dmg[slot] = r; fresh = slot; });
      events = events.map((e, j) => [...e, j < n]);
      const taken = REDUCED || u > 0.9;
      if (taken) { frame = empty.slice(); F1.rects.forEach((r, j) => { frame[j] = words(F1.ram_frame).slice(4 * j, 4 * j + 4); }); dmg = empty.slice(); fresh = -2; }
    }
    // the screen
    const sw = compact ? W * 0.52 : W, sh = compact ? k.h - top - 22 : Math.min(k.h * 0.42, W * 0.75);
    const S = screen(k, g, { x: pad, y: top, w: sw, h: sh }, s === 3 ? 'screen-0.png' : 'screen-before.png', { left: true });
    if (s <= 1) {
      const t = s === 0 && !REDUCED ? k.span(u, 0, 0.4) : 1;
      outline(k, g, S, F0.rects[0], 'ls-dmg', { opacity: t });
    }
    if (s === 2) outline(k, g, S, F0.rects[0], 'ls-dmg', { opacity: 0.35 });
    if (s === 3) events.forEach(([, r, , how, , shown]) => { if (shown) outline(k, g, S, r, how === 'merge' && r === label ? 'ls-box hit' : 'ls-dmg'); });
    // the tables
    const tx = compact ? pad + S.w + 12 : pad, ty = compact ? top : S.y + S.h + 30;
    const tw = compact ? W - S.w - 12 : (W - 16) / 2, rh = compact ? Math.min(17, (k.h - ty - 30) / (F.damage_max + 1)) : Math.min(26 * z, (k.h - ty - 70) / (F.damage_max + 1));
    const table = (x, title, list, mark) => {
      k.text(x, ty + rh * 0.7, title, 'small', { parent: g, size: 11.5 * z, max: tw });
      list.forEach((r, j) => {
        const y = ty + rh * (j + 1);
        k.rect(x, y, tw, rh - 2, `ls-slot${r ? ' full' : ''}${j === mark ? ' new' : ''}`, 3, g);
        k.text(x + 6, y + rh * 0.68, String(j), 'ls-id', { parent: g, size: 11 });
        if (r) k.text(x + 24, y + rh * 0.68, r.join(', '), 'ls-v', { parent: g, size: Math.min(12 * z, rh * 0.72), max: tw - 30 });
      });
    };
    table(tx, `g_damage（${F.damage_max} 枠）`, dmg, fresh);
    if (!compact) table(tx + tw + 16, 'g_frame（この 1 枚）', frame, fresh === -2 ? 0 : -1);
    else if (frame.some(Boolean)) frame.filter(Boolean).forEach((r, j) => k.text(pad, S.y + S.h + 16 + j * 15, `g_frame[${j}] = ${r.join(', ')}`, 'ls-v on', { parent: g, size: 11, max: S.w }));
    // what happened, with its instruction
    const say = (text, cls = 'callout', dy = 0) => k.text(compact ? pad : pad, k.h - (compact ? 6 : 14) - dy, text, cls, { parent: g, size: (compact ? 11.5 : 12.5) * z, max: W });
    if (s === 0) {
      const b = S.M(F0.rects[0]), t = REDUCED ? 1 : k.span(u, 0.3, 0.6), sy = ty + rh * 1.5;
      if (t > 0 && t < 1) k.path(`M${b.x + b.w / 2},${b.y + b.h / 2} Q${tx - 30},${(b.y + sy) / 2} ${k.lerp(b.x + b.w / 2, tx + 20, t)},${k.lerp(b.y + b.h / 2, sy, t)}`, 'ls-fly', g);
      say(`${nf(V.dmgEdited)} 命令目：edited → damage_row(${TEXT.id})`);
    }
    if (s === 1 && !compact) {
      // the rule, with the path this rectangle took
      const cy = k.h - 84, cw = (W - 40) / 4, items = [['画面の中に切る', 'ls-slot full'], ['重なる枠は？', 'ls-slot full'], ['無い → 空き枠へ', 'ls-slot new'], ['ある → 広げる', 'ls-slot']];
      items.forEach(([t, cls], j) => { chip(k, g, pad + j * (cw + 13), cy, cw, 30, t, cls, z); if (j < 2) k.arrow(pad + j * (cw + 13) + cw + 1, cy + 15, pad + (j + 1) * (cw + 13) - 2, cy + 15, 'ls-flow', g); });
      say('この四角は表が空なので、枠 0 に入った');
    } else if (s === 1) say('表が空なので、枠 0 に入った');
    if (s === 2) say(`${nf(TAKES[0] && TAKES[0].at)} 命令目：take_damage（RAM の g_frame）`);
    if (s === 3) {
      const last = events.filter((e) => e[5]).pop();
      if (last && !(REDUCED || u > 0.9)) say(`${nf(last[0] && last[0].at)} 命令目：${last[2]}${last[3] === 'merge' ? ' → 枠 0 にまとめる' : ` → 枠 ${last[4]}`}`);
      else say(`${nf(TAKES[1] && TAKES[1].at)} 命令目：take_damage。傷は ${F1.rects.length} つ`);
    }
  },

  // 3. the walk: the clip, the background, then each render in the order the trace saw it, drawn or skipped
  walk(k, g, s, u) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    const top = compact ? pad : pad + 28, P = F0.parts[0], list = P.walk, clip = P.rect;
    if (!compact) k.text(pad, pad + 12, ['傷の四角を切り抜きにする', '背景を頼む（はさみが切る）', `1 枚目のたどり方：render ${list.length} 回`][s], 'h', { parent: g, size: 13.5 * z, max: W });
    const LW = compact ? W * 0.56 : W * 0.5, A = { x: pad + LW + 16, y: top, w: W - LW - 16, h: compact ? (W - LW - 16) * 0.75 : Math.min(k.h * 0.45, (W - LW - 16) * 0.75) };
    const S = screen(k, g, A, 'screen-before.png');
    const cl = REDUCED || s > 0 ? 1 : k.span(u, 0, 0.5);
    if (s === 1) { const b = S.M(clip), t = REDUCED ? 1 : k.span(u, 0.1, 0.8); k.rect(b.x, b.y, b.w, b.h * t, 'o-bg', 0, g); }
    outline(k, g, S, clip, 'ls-clip', { opacity: cl });
    // the visits
    const cur = s < 2 ? -1 : REDUCED ? list.length - 1 : Math.min(list.length - 1, Math.floor(k.span(u, 0, 0.92) * list.length));
    const rh = Math.min((compact ? 34 : 50) * z, (k.h - top - (compact ? 16 : 60)) / list.length);
    list.forEach((w, j) => {
      const n = NODE[w.id], y = top + j * rh, x = pad + w.depth * 14, ww = LW - w.depth * 14, done = j <= cur;
      k.rect(x, y, ww, rh - 3, `ls-node${j === cur ? ' on' : done && w.drew ? ' drew' : ''}${done && !w.drew ? ' skip' : ''}`, 4, g, { opacity: s < 2 ? 0.45 : 1 });
      k.text(x + 6, y + rh * 0.62, String(j + 1), 'ls-id', { parent: g, size: 11 });
      k.text(x + 24, y + rh * 0.62, compact ? SHORT(n) : LABEL(n), 'small', { parent: g, size: 12 * z, max: ww - (compact ? 74 : 140) });
      if (done) {
        k.text(x + ww - (compact ? 8 : 70), y + rh * 0.62, w.drew ? '描く' : 'とばす', w.drew ? 'callout' : 'small', { parent: g, size: 11.5 * z, anchor: 'end' });
        if (!compact) k.text(x + ww - 6, y + rh * 0.62, nf(w.ins), 'ls-num small', { parent: g, size: 11, anchor: 'end' });
      }
    });
    if (s === 2 && cur >= 0) {
      const w = list[cur], n = NODE[w.id];
      outline(k, g, S, clipTo(extent(n)), w.drew ? 'ls-box hit' : 'ls-box miss');
      if (!compact) {
        k.text(A.x, S.y + S.h + 26, `${LABEL(n)} の範囲 ${rectStr(clipTo(extent(n)))}`, 'small', { parent: g, size: 12 * z, max: A.w });
        k.text(A.x, S.y + S.h + 48, w.drew ? '四角にかかる → 描く' : '四角にかからない → とばす', w.drew ? 'callout' : 'small', { parent: g, size: 12.5 * z, max: A.w });
      }
      if (cur === list.length - 1 && !compact) k.text(pad, k.h - 16, `render ${list.length} 回、描いたのは ${list.filter((x) => x.drew).length} つ`, 'callout', { parent: g, size: 13 * z, max: W });
    }
    if (s === 0 && compact) k.text(A.x, S.y + S.h + 18, `はさみ ${clip.join(', ')}`, 'ls-v on', { parent: g, size: 11, max: A.w });
    if (s === 0 && !compact) {
      const y = S.y + S.h + 20, h = Math.min(32 * z, 34);
      [['CLIP_X0', clip[0], 'DMA2D_CLIP_X0_ADDR'], ['CLIP_Y0', clip[1], 'DMA2D_CLIP_Y0_ADDR'], ['CLIP_X1', clip[2], 'DMA2D_CLIP_X1_ADDR'], ['CLIP_Y1', clip[3], 'DMA2D_CLIP_Y1_ADDR']]
        .forEach(([name, v, reg], j) => regRow(k, g, A.x, y + j * (h + 6), A.w, h, name, hex8(F.regs[reg]), nf(v), REDUCED || k.span(u, 0.3 + j * 0.12, 0.5 + j * 0.12) > 0.5 ? 'hot' : '', z));
    }
    if (s === 1 && !compact) {
      k.text(A.x, S.y + S.h + 26, `fill_gradient_v(0, 0, ${F.display_w}, ${F.display_h})`, 'mono small', { parent: g, size: 12 * z, max: A.w });
      k.text(A.x, S.y + S.h + 48, `塗られるのは四角の中だけ（${nf(V.bgIns)} 命令）`, 'callout', { parent: g, size: 12.5 * z, max: A.w });
    }
  },

  // 4. the window behind: where the Terminal was painted and then covered, the 73 commands in order, and the pixels
  // that changed
  hidden(k, g, s, u) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    hatch(k, g);
    const top = compact ? pad : pad + 28;
    if (!compact) k.text(pad, pad + 12, s === 0 ? '1 枚目：Terminal を描いてから、Editor で塗りつぶす' : `1 枚目の 2D の命令 ${F0.cmds.length} 個と、変わった画素`, 'h', { parent: g, size: 13.5 * z, max: W });
    // who gave each command
    const owners = [['o-bg', 1], ['o-term', topOf(F0, 0, TERM.id).cmds.length], ['o-ed', topOf(F0, 0, WIN.id).cmds.length - TA.cmds.length], ['o-area', TA.cmds.length]];
    const cells = owners.flatMap(([cls, n]) => Array(n).fill(cls));
    if (cells.length !== F0.cmds.length) console.warn('章: 命令の持ち主の数が合わない');
    const p = s === 0 ? (REDUCED ? 1 : k.span(u, 0.05, 0.95)) : 1, shown = Math.round(p * cells.length);
    if (s === 0) {
      const sh = compact ? k.h * 0.5 : Math.min(k.h * 0.5, W * 0.75);
      const S = screen(k, g, { x: pad, y: top, w: W, h: sh }, 'screen-0.png');
      const termIn = shown > 1 ? Math.min(1, (shown - 1) / owners[1][1]) : 0, covered = shown > 1 + owners[1][1];
      const inter = meet(box4(TERM), F0.rects[0]);
      const b = S.M(inter);
      if (termIn > 0) k.rect(b.x, b.y, b.w, b.h * termIn, covered ? 'ls-hatch' : 'o-term', 0, g, { opacity: covered ? 0.9 : 0.85 });
      outline(k, g, S, box4(TERM), 'ls-box miss');
      outline(k, g, S, F0.rects[0], 'ls-clip');
      if (!compact) {
        const tb = S.M(box4(TERM));
        k.text(Math.min(tb.x + 6, S.x + S.w - 160), tb.y + tb.h + 18, 'Terminal の窓（後ろ）', 'small', { parent: g, size: 12 * z });
        k.text(b.x + 8, b.y + 22, covered ? '描いてから塗りつぶした所' : 'Terminal を描いている', 'ls-t', { parent: g, size: 12.5 * z, max: b.w - 12, opacity: termIn > 0 ? 1 : 0 });
      }
    }
    // the strip of commands
    const sy = s === 0 ? (compact ? top + k.h * 0.5 + 12 : top + Math.min(k.h * 0.5, W * 0.75) + 26) : top + 6;
    const perRow = compact ? 19 : 25, cw = Math.min(22 * z, (W - (perRow - 1) * 3) / perRow), ch = compact ? 14 : 18 * z;
    cells.forEach((cls, j) => {
      const x = pad + (j % perRow) * (cw + 3), y = sy + Math.floor(j / perRow) * (ch + 4);
      const lit = s === 1 && j >= cells.length - TA.cmds.length;
      k.rect(x, y, cw, ch, `ls-strip ${cls}${lit && j >= cells.length - 2 ? ' vis' : ''}`, 2, g, { opacity: j < shown ? 1 : 0.12 });
    });
    const rows = Math.ceil(cells.length / perRow), ly = sy + rows * (ch + 4) + (compact ? 12 : 18);
    const legend = [['o-bg', '背景', 1], ['o-term', 'Terminal', owners[1][1]], ['o-ed', 'Editor の窓', owners[2][1]], ['o-area', '本文', owners[3][1]]];
    const lw = W / legend.length;
    legend.forEach(([cls, name, n], j) => { const x = pad + j * lw; k.rect(x, ly - 10, 12, 12, cls, 2, g); k.text(x + 17, ly, `${name} ${n}`, 'small', { parent: g, size: 11.5 * z, max: lw - 20 }); });
    if (s === 0) {
      if (!compact) k.text(pad, ly + 30, `Terminal：${nf(V.term0)} 命令（1 枚目の ${V.term0Pct}）`, 'callout', { parent: g, size: 12.5 * z, max: W, opacity: p });
      return;
    }
    // s1: the TextArea's commands, then the pixels that changed: the corner before and after, at the display's pixels
    const names = { fill_round_rect: '地', draw_round_rect: '枠', mask_blit: 'x', fill_rect: 'カーソル' };
    if (!compact) k.text(pad, ly + 26, `最後の ${TA.cmds.length} つが本文：${TA.cmds.map((c) => names[c] || c).join('、')}（太い枠の 2 つが x とカーソル）`, 'small', { parent: g, size: 12 * z, max: W });
    const py = ly + (compact ? 14 : 48), ratio = R.corner[2] / R.corner[3];
    const pw = Math.min((k.h - py - (compact ? 46 : 40)) * ratio, compact ? (W - 18) / 2 : (W - 36) / 3), ph = pw / ratio;
    const show = REDUCED ? 1 : k.span(u, 0.15, 0.6);
    [['corner-before.png', '前'], ['corner-0.png', '1 枚目']].forEach(([name, label], j) => {
      const x = pad + j * (pw + 18);
      pixels(k, g, name, [0, 0, R.corner[2], R.corner[3]], x, py, pw, ph);
      k.rect(x - 1, py - 1, pw + 2, ph + 2, 'ls-box', 2, g);
      const bx = F0.changed.box, sc = pw / R.corner[2];
      k.rect(x + (bx[0] - R.corner[0]) * sc, py + (bx[1] - R.corner[1]) * sc, (bx[2] - bx[0] + 1) * sc, (bx[3] - bx[1] + 1) * sc, 'ls-ring', 2, g, { opacity: show });
      k.text(x, py + ph + 16, label, 'small', { parent: g, size: 11.5 * z });
    });
    const tx = pad + 2 * (pw + 18) + 6, tw = W - 2 * (pw + 18) - 6;
    if (tw <= 120) k.text(pad + 2 * (pw + 18) > pad + W - 100 ? pad : pad + 2 * (pw + 18), py + ph + 32, `変わった画素 ${nf(V.px0)}、Terminal の画素 0`, 'callout', { parent: g, size: 12, max: W, opacity: show });
    if (tw > 120) {
      k.text(tx, py + 18, `変わった画素 ${nf(V.px0)}`, 'callout', { parent: g, size: 13 * z, max: tw, opacity: show });
      k.text(tx, py + 42, `${V.pxBoxW}×${V.pxBoxH} の中だけ`, 'small', { parent: g, size: 12 * z, max: tw, opacity: show });
      k.text(tx, py + 72, `Terminal の ${nf(V.term0)} 命令`, 'small', { parent: g, size: 12 * z, max: tw, opacity: show });
      k.text(tx, py + 94, '→ 残った画素 0', 'callout', { parent: g, size: 13 * z, max: tw, opacity: show });
    }
  },

  // 5. the caret: the 2D engine's registers as fill_rect writes them, the address computed bit by bit, and the 2×35
  // pixels the device fills
  dma(k, g, s, u) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    const top = compact ? pad : pad + 28;
    if (!compact) k.text(pad, pad + 12, ['clip_rect：切り抜きの中に縮める', `dma_dest：番地を計算する（y × ${F.display_w}）`, 'レジスタを書いて、CMD で頼む'][s], 'h', { parent: g, size: 13.5 * z, max: W });
    const dest = destOf(CARET[0], CARET[1]);
    const fill = s === 2 ? (REDUCED ? 1 : k.span(u, 0, 0.45)) : 0;
    const regs = [['DEST', 'DMA2D_DEST_ADDR', s >= 1 && (s === 2 || REDUCED || u > 0.92) ? hex8(dest) : ''], ['WIDTH', 'DMA2D_WIDTH_ADDR', fill > 0.1 ? String(CARET[2]) : ''],
      ['HEIGHT', 'DMA2D_HEIGHT_ADDR', fill > 0.25 ? String(CARET[3]) : ''], ['STRIDE', 'DMA2D_STRIDE_ADDR', fill > 0.4 ? String(F.display_w) : ''],
      ['COLOR', 'DMA2D_COLOR_ADDR', fill > 0.6 ? hexc(F.colours.CARET) : ''], ['CMD', 'DMA2D_CMD_ADDR', fill > 0.85 ? `${F.cmds.FILL}（FILL）` : '']];
    const RW = compact ? W : Math.min(W * 0.5, 330 * z), rh = compact ? 22 : Math.min(36 * z, 38);
    const cols = compact ? 2 : 1, cwid = compact ? (W - 8) / 2 : RW;
    regs.forEach(([name, reg, v], j) => {
      const x = pad + (j % cols) * (cwid + 8), y = top + Math.floor(j / cols) * (rh + (compact ? 4 : 7));
      regRow(k, g, x, y, cwid, rh, name, compact ? null : hex8(F.regs[reg]), v, v ? 'hot' : '', compact ? 0.92 : z);
    });
    const regsH = Math.ceil(regs.length / cols) * (rh + (compact ? 4 : 7));
    if (!compact) {
      k.text(pad, top + regsH + 22, `はさみ（scissor）：${rectStr(AREA_CLIP)}`, 'small', { parent: g, size: 12 * z, max: RW });
    }
    // the right side (below on a phone)
    const R0 = compact ? { x: pad, y: top + regsH + 6, w: W, h: k.h - top - regsH - 12 } : { x: pad + RW + 22, y: top, w: W - RW - 22, h: k.h - top - 24 };
    if (s === 0) {
      // the caret's rectangle and the clip's corner, magnified around it
      const view = [CARET[0] - 14, CARET[1] - 18, 24, CARET[3] + 26], cell = Math.min((R0.w - (compact ? 0 : 150)) / view[2], R0.h / view[3]);
      const gx = R0.x, gy = R0.y;
      for (let i = 0; i < view[2]; i++) for (let j = 0; j < view[3]; j++) {
        const x = view[0] + i, y = view[1] + j, inClip = x >= AREA_CLIP[0] && x < AREA_CLIP[2] && y >= AREA_CLIP[1] && y < AREA_CLIP[3];
        k.rect(gx + i * cell, gy + j * cell, cell, cell, 'ls-px', 0, g, { opacity: inClip ? 1 : 0.35 });
      }
      const t = REDUCED ? 1 : k.span(u, 0.1, 0.6);
      k.rect(gx + (CARET[0] - view[0]) * cell, gy + (CARET[1] - view[1]) * cell, CARET[2] * cell, CARET[3] * cell, 'ls-ring', 1, g, { opacity: t });
      const cy = gy + (AREA_CLIP[1] - view[1]) * cell;
      k.line(gx, cy, gx + view[2] * cell, cy, 'ls-clip', g);
      const lx = gx + view[2] * cell + 10;
      if (lx + 120 < R0.x + R0.w) {
        k.text(lx, cy + 4, `切り抜きの上の辺 y = ${AREA_CLIP[1]}`, 'small', { parent: g, size: 11.5 * z, max: R0.x + R0.w - lx });
        k.text(lx, gy + (CARET[1] - view[1]) * cell + 14, `(${CARET[0]}, ${CARET[1]}) ${CARET[2]}×${CARET[3]}`, 'callout', { parent: g, size: 12.5 * z, max: R0.x + R0.w - lx, opacity: t });
        k.text(lx, gy + (CARET[1] - view[1]) * cell + 36, '全部が中 → そのまま', 'small', { parent: g, size: 12 * z, max: R0.x + R0.w - lx, opacity: t });
      }
      return;
    }
    if (s === 1) {
      // y × 2048 as the compiler's loop does it: each bit of 2048, lowest first; add when it is 1, then double
      const bits = F.display_w.toString(2).length, p = REDUCED ? 1 : k.span(u, 0, 0.8), round = Math.min(bits - 1, Math.floor(p * bits));
      const bw = Math.min(30 * z, (R0.w - 8) / bits), by = R0.y + 18;
      k.text(R0.x, R0.y + 8, `${F.display_w} のビット（下から 1 周に 1 つ）`, 'small', { parent: g, size: 11.5 * z, max: R0.w });
      for (let i = 0; i < bits; i++) {
        const bit = (F.display_w >> i) & 1, x = R0.x + (bits - 1 - i) * bw;
        k.rect(x, by, bw - 3, bw - 3, `ls-bit${bit ? ' one' : ''}${i === round ? ' now' : ''}`, 3, g, { opacity: i <= round ? 1 : 0.35 });
        k.text(x + (bw - 3) / 2, by + (bw - 3) * 0.68, String(bit), `ls-bit-t${bit ? ' one' : ''}`, { parent: g, anchor: 'middle', size: 11.5 });
      }
      let acc = 0;
      for (let i = 0; i <= round; i++) if ((F.display_w >> i) & 1) acc += CARET[1] * 2 ** i;
      const ly = by + bw + 30 * z, lh = compact ? 20 : 26 * z;
      const lines = [[`周 ${round + 1}／${bits}：足す数 = ${CARET[1]} × 2^${round} = ${nf(CARET[1] * 2 ** round)}`, 'small'], [`結果 = ${nf(acc)}`, 'ls-v'],
        [`+ x ${CARET[0]} = ${nf(acc + CARET[0])}`, 'ls-v'], [`× 4（2 回ずらす）= ${nf((acc + CARET[0]) * 4)}`, 'ls-v'], [`+ ${hex8(F.vram_base)} = ${hex8(F.vram_base + (acc + CARET[0]) * 4)}`, 'ls-v on']];
      const fin = REDUCED || u > 0.85;
      lines.forEach(([t, cls], j) => { if (j < 2 || fin) k.text(R0.x, ly + j * lh, t, cls, { parent: g, size: 12.5 * z, max: R0.w }); });
      if (!compact) k.text(R0.x, ly + lines.length * lh + 18, `${bits} 周、${V.mulPer} 命令（掛け算の命令が無いから）`, 'callout', { parent: g, size: 12.5 * z, max: R0.w, opacity: fin ? 1 : 0 });
      return;
    }
    // s2: the device fills the caret's 2×35 pixels, row by row
    const view = [CARET[0] - 5, CARET[1] - 3, CARET[2] + 10, CARET[3] + 6], cell = Math.min((R0.w - (compact ? 0 : 90)) / view[2], R0.h / view[3]);
    const rows = REDUCED ? CARET[3] : Math.floor(k.span(u, 0.5, 0.95) * CARET[3]);
    for (let i = 0; i < view[2]; i++) for (let j = 0; j < view[3]; j++) {
      const x = view[0] + i, y = view[1] + j, on = x >= CARET[0] && x < CARET[0] + CARET[2] && y >= CARET[1] && y < CARET[1] + rows;
      k.rect(R0.x + i * cell, R0.y + j * cell, cell, cell, `ls-px${on ? ' ink' : ''}`, 0, g);
    }
    if (!compact) {
      const lx = R0.x + view[2] * cell + 12, lw = R0.x + R0.w - lx;
      k.text(lx, R0.y + 16, 'service_dma2d', 'mono small', { parent: g, size: 11.5, max: lw });
      k.text(lx, R0.y + 38, `${rows} / ${CARET[3]} 行`, 'callout', { parent: g, size: 12.5 * z, max: lw });
      k.text(lx, R0.y + 60, `CPU の命令 0`, 'small', { parent: g, size: 12 * z, max: lw });
      // the caret as the screen showed it
      const vy = R0.y + 96, vw = Math.min(lw, 80);
      if (rows >= CARET[3] && lw > 60) {
        k.text(lx, vy - 8, '記録した画面', 'small', { parent: g, size: 11 });
        pixels(k, g, 'corner-0.png', [CARET[0] - R.corner[0] - 8, CARET[1] - R.corner[1] - 2, 18, 29], lx, vy, vw, vw * (29 / 18));
        k.rect(lx - 1, vy - 1, vw + 2, vw * (29 / 18) + 2, 'ls-box', 2, g);
      }
      k.text(pad, k.h - 14, `fill_rect：${nf(V.caretIns)} 命令（dma_dest ${nf(V.destIns)}）`, 'callout', { parent: g, size: 12.5 * z, max: RW });
    }
  },

  // 6. the glyph: the font's tables, its coverage bytes, the blend that makes them pixels, and what it cost
  glyph(k, g, s, u) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    const top = compact ? pad : pad + 28;
    if (!compact) k.text(pad, pad + 12, [`font_sans の表：${G.index} 番の行`, `x の被覆 ${G.w}×${G.h}（g_data の ${nf(G.off)} バイト目から）`, '装置が混ぜる：被覆 → 画素', `x の 1 文字：${nf(V.glyphIns)} 命令の内訳`][s], 'h', { parent: g, size: 13.5 * z, max: W });
    if (s === 0) {
      // face_base, then the rows of the tables around x
      const fb = F.font.face_base, cw = Math.min(64 * z, (W - 110) / fb.length), y0 = top + 4;
      k.text(pad, y0 + 18, 'face_base', 'mono small', { parent: g, size: 12 * z });
      fb.forEach((v, j) => { const x = pad + 96 * z + j * (cw + 6); k.rect(x, y0, cw, 28, `ls-reg${j === G.face ? ' hot' : ''}`, 4, g); k.text(x + cw / 2, y0 + 19, String(v), `ls-v${j === G.face ? ' on' : ''}`, { parent: g, anchor: 'middle', size: 12.5 }); k.text(x + cw / 2, y0 + 42, `[${j}]`, 'ls-id', { parent: g, anchor: 'middle', size: 11 }); });
      const t = REDUCED ? 1 : k.span(u, 0.15, 0.55);
      k.text(pad, y0 + 74, `${G.face_base} + (0x78 − 0x20) = ${G.face_base} + ${V.charOff} = ${G.index}`, 'callout', { parent: g, size: 13 * z, max: W, opacity: t });
      const heads = ['番号', '字', 'g_adv', 'g_bx', 'g_by', 'g_w', 'g_h', 'g_off'], ty = y0 + 100, rh = compact ? 21 : Math.min(32 * z, 34);
      const colW = W / heads.length;
      heads.forEach((h, j) => k.text(pad + j * colW + colW / 2, ty, compact && j > 1 ? h.replace('g_', '') : h, 'small', { parent: g, anchor: 'middle', size: 11.5 * z }));
      G.rows.forEach((row, j) => {
        const y = ty + 8 + j * rh, on = row[0] === G.index, a = REDUCED ? 1 : k.span(u, 0.5, 0.9);
        k.rect(pad, y, W, rh - 3, `ls-node${on && a > 0.5 ? ' on' : ''}`, 4, g);
        row.forEach((v, c) => k.text(pad + c * colW + colW / 2, y + rh * 0.62, String(v), c === 1 ? 'ls-t' : `ls-v${on && a > 0.5 ? ' on' : ''}`, { parent: g, anchor: 'middle', size: 12 * z, max: colW - 4 }));
      });
      if (!compact) k.text(pad, ty + 8 + G.rows.length * rh + 26, `幅 ${G.w}・高さ ${G.h}・上から ${G.by} 下・送り幅 ${G.adv}（${G.face_name}）`, 'small', { parent: g, size: 12 * z, max: W });
      return;
    }
    if (s === 3) {
      // the instructions of draw_glyph, by what they did
      const gp = TA.glyph.parts, mk = TA.glyph.mask, own = (list, name) => callOf(list, name)[1] || 0;
      const accessors = ['font_sans.width', 'font_sans.height', 'font_sans.data', 'font_sans.bearing_x', 'font_sans.bearing_y', 'font_sans.advance'];
      const acc = sum(accessors.map((n) => own(gp, n)));
      const mask = own(gp, 'graphics.mask_blit'), dest = own(mk, 'graphics.dma_dest');
      const segs = [[`glyph_index ×${TA.glyph.index_calls}`, TA.glyph.index_ins, 'ls-bar'], ['表を引く関数の残り', acc - TA.glyph.index_ins, 'ls-bar soft'], ['face_for', own(gp, 'font_sans.face_for'), 'ls-bar soft'],
        ['dma_dest', dest, 'ls-bar teal'], ['clip_rect', own(mk, 'graphics.clip_rect'), 'ls-bar lilac'], ['mask_blit の残り', mask - dest - own(mk, 'graphics.clip_rect'), 'ls-bar lilac'],
        ['draw_glyph 自身', TA.glyph.ins - acc - mask - own(gp, 'font_sans.face_for'), 'ls-bar soft']];
      const total = TA.glyph.ins, by = top + 30, bh = compact ? 26 : 44 * z, grow = REDUCED ? 1 : k.span(u, 0, 0.7);
      k.rect(pad, by, W, bh, 'ls-barbg', 4, g);
      let x = pad;
      const lh = compact ? 19 : 30 * z;
      segs.forEach(([label, n, cls], j) => {
        const w = (n / total) * W * grow;
        k.rect(x, by, Math.max(0, w - 1), bh, cls, 2, g);
        x += w;
        const ly = by + bh + (compact ? 14 : 26) + j * lh, show = grow >= 1 ? 1 : 0;
        k.rect(pad, ly - 10, 12, 12, cls, 2, g, { opacity: show });
        k.text(pad + 18, ly, label, 'small', { parent: g, size: 12 * z, max: W * 0.62, opacity: show });
        k.text(pad + W, ly, nf(n), 'ls-v', { parent: g, anchor: 'end', size: 12 * z, opacity: show });
      });
      k.text(pad, k.h - 16, `${G.w * G.h} 画素を混ぜるのは装置：CPU の命令 0`, 'callout', { parent: g, size: 12.5 * z, max: W });
      return;
    }
    // s1 and s2: the coverage grid (and, in s2, the pixels it became)
    const gridW = s === 2 ? (compact ? W / 2 - 8 : W / 2 - 14) : compact ? Math.min(W, k.h - top - 40) : Math.min(W * 0.62, k.h - top - 120);
    const cell = gridW / G.w, gx = pad, gy = top + 4, numbers = cell >= 22;
    G.coverage.forEach((a, i) => {
      const cx = i % G.w, cy = Math.floor(i / G.w), x = gx + cx * cell, y = gy + cy * cell;
      k.rect(x, y, cell, cell, 'ls-px', 0, g);
      if (a) k.rect(x, y, cell, cell, 'ls-cov', 0, g, { style: `fill: var(--fig-ink); fill-opacity: ${(a / 255).toFixed(3)}` });
      if (numbers && s === 1 && a) k.text(x + cell / 2, y + cell * 0.64, String(a), `ls-cov-t${a > 140 ? ' dark' : ''}`, { parent: g, anchor: 'middle', size: 11 });
    });
    const sx = sample[0], sy = sample[1];
    if (s === 1) {
      if (!compact) {
        const rx = gx + gridW + 18, rw = W - gridW - 18, h = 30;
        const regs = [['DEST', hex8(destOf(...GLYPH_AT))], ['SRC', X.glyphSrc], ['SRC_STRIDE', String(G.w)], ['WIDTH', String(G.w)], ['HEIGHT', String(G.h)], ['COLOR', X.textColour], ['CMD', `${F.cmds.MASK_A8}（MASK_A8）`]];
        regs.forEach(([name, v], j) => regRow(k, g, rx, gy + j * (h + 6), rw, h, name, null, v, REDUCED || k.span(u, 0.1 + j * 0.1, 0.25 + j * 0.1) > 0.5 ? 'hot' : '', 0.95));
        k.text(gx, gy + gridW + 26, `0 でない画素 ${V.covered} / ${G.w * G.h}`, 'small', { parent: g, size: 12 * z, max: gridW });
      } else k.text(gx + gridW + 8, gy + 20, `${V.covered} / ${G.w * G.h}`, 'small', { parent: g, size: 11.5 });
      return;
    }
    // s2: the same 15×15 as the screen showed them, and one pixel's sum
    const px0 = gx + gridW + (compact ? 16 : 28), t = REDUCED ? 1 : k.span(u, 0.1, 0.6);
    const view = [GLYPH_AT[0] - R.corner[0], GLYPH_AT[1] - R.corner[1], G.w, G.h];
    const pic = k.g('', g, { opacity: t });
    pixels(k, pic, 'corner-0.png', view, px0, gy, gridW, gridW);
    k.rect(px0 - 1, gy - 1, gridW + 2, gridW + 2, 'ls-box', 2, g);
    k.arrow(gx + gridW + 2, gy + gridW / 2, px0 - 4, gy + gridW / 2, 'ls-flow', g);
    const ring = REDUCED ? 1 : k.span(u, 0.55, 0.85);
    [gx, px0].forEach((x0) => k.rect(x0 + sx * cell - 1, gy + sy * cell - 1, cell + 2, cell + 2, 'ls-ring', 2, g, { opacity: ring }));
    const ty = gy + gridW + (compact ? 18 : 30), lh = compact ? 18 : 24 * z;
    const lines = [[`a = ${sample[2]}（${sx}, ${sy} の画素）`, 'small'], [`赤 = (255 × ${255 - sample[2]} + ${textR} × ${sample[2]} + 127) ÷ 255 = ${V.sampleR}`, 'ls-v'],
      [`記録した画素 = ${hexc(sample[3])}`, 'ls-v on'], [`${G.w * G.h} 画素とも式どおり（違い ${CHK.glyph_differ}）`, 'callout']];
    lines.forEach(([text, cls], j) => { if (!compact || j < 3) k.text(pad, ty + j * lh, text, cls, { parent: g, size: 12.5 * z, max: W, opacity: ring }); });
  },

  // 7. back and front: who had the CPU while frame 0 was painted, what the window showed meanwhile, and the swap
  swap(k, g, s, u) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    const top = compact ? pad : pad + 28;
    if (!compact) k.text(pad, pad + 12, s === 0 ? '1 枚目を描くあいだ：裏は描きかけ、表は前のまま' : `${nf(F0.swap)} 命令目：DISPLAY_SWAP ← 1`, 'h', { parent: g, size: 13.5 * z, max: W });
    // the time line: who had the CPU, the paint, the timer, the swap
    const lo = 0, hi = F0.swap + Math.round((F0.swap - F0.at) * 0.12), Xt = (i) => pad + ((i - lo) / (hi - lo)) * W;
    const ty = top + (compact ? 14 : 22), th = compact ? 10 : 14;
    k.rect(pad, ty, W, th, 'ls-lane', 3, g);
    for (const [a, b, t] of FL.bands) {
      const x0 = Math.max(pad, Xt(a)), x1 = Math.min(pad + W, Xt(b));
      if (x1 > x0) k.rect(x0, ty, x1 - x0, th, `ls-run${t === ED ? ' app' : t < 0 ? ' idle' : ''}`, 0, g);
    }
    k.path(`M${Xt(F0.at)},${ty - 4} V${ty - 9} H${Xt(F0.end)} V${ty - 4}`, 'ls-edge', g);
    if (!compact) k.text(Xt(F0.at), ty - 13, `present_frame ${nf(F0.at)}〜`, 'small', { parent: g, size: 11.5 });
    k.line(Xt(V.tickAt), ty - 4, Xt(V.tickAt), ty + th + 4, 'ls-tick', g);
    const head = s === 0 ? (REDUCED ? F0.swap - 1 : k.lerp(F0.at, F0.swap - 1, k.span(u, 0.02, 0.95))) : F0.swap;
    k.line(Xt(head), ty - 6, Xt(head), ty + th + 6, 'ls-head', g);
    const ly = ty + th + 16;
    k.text(pad, ly, compact ? `${nf(Math.round(head))} 命令目` : `${nf(Math.round(head))} 命令目`, 'ls-v', { parent: g, size: 12 });
    if (!compact) {
      [['ls-run', 'コンポジタ'], ['ls-run app', 'Editor']].forEach(([cls, name], j) => { const x = pad + 150 + j * 110; k.rect(x, ly - 10, 12, 12, cls, 2, g); k.text(x + 16, ly, name, 'small', { parent: g, size: 11.5 }); });
      k.text(Xt(V.tickAt), ly + 18, `タイマー ${nf(V.tickAt)}`, 'small', { parent: g, anchor: 'middle', size: 11.5 });
    }
    // what the compositor was painting at the head, from the walk
    const inEd = head >= edBand0[0] && head < edBand0[1];
    const walk = F0.parts[0].walk;
    let now = head < F0.parts[0].at ? '傷を写して、切り抜きを決める' : head < (walk[0] || {}).at ? '背景を頼む' : '描き終えた';
    for (let j = 0; j < walk.length; j++) if (head >= walk[j].at && head < (j + 1 < walk.length ? walk[j + 1].at : F0.parts[0].end)) now = `${LABEL(NODE[walk[j].id])}を${walk[j].drew ? '描いている' : 'たどっている'}`;
    if (inEd) now = 'コンポジタは止まっている（Editor が走る）';
    // the two screens
    const sy = ly + (compact ? 12 : 34), sw = (W - 16) / 2, sh = Math.min(sw * 0.75, k.h - sy - (compact ? 30 : 70));
    const painted = s === 1 || head >= F0.parts[0].end;
    hatch(k, g);
    const back = screen(k, g, { x: pad, y: sy + 16, w: sw, h: sh }, painted ? 'screen-0.png' : 'screen-before.png', { left: true });
    k.text(pad, sy + 8, `裏：VRAM（${hex8(F.vram_base)}）`, 'small', { parent: g, size: 11.5 * z, max: sw });
    if (!painted) { const b = back.M(F0.rects[0]); k.rect(b.x, b.y, b.w, b.h, 'ls-frame', 0, g); k.rect(b.x, b.y, b.w, b.h, 'ls-hatch', 0, g); outline(k, g, back, F0.rects[0], 'ls-dmg'); }
    // the copy is one write's work (display.swap copies the whole buffer at once): the front changes in one go
    const fx = pad + sw + 16, shownNew = s === 1 && (REDUCED || u > 0.45);
    screen(k, g, { x: fx, y: sy + 16, w: sw, h: sh }, shownNew ? 'screen-0.png' : 'screen-before.png', { left: true });
    k.text(fx, sy + 8, `表：front（窓に 1 秒 ${F.refresh_hz} 回）`, 'small', { parent: g, size: 11.5 * z, max: sw });
    const by = sy + 16 + sh + (compact ? 14 : 24);
    if (s === 0) {
      k.text(pad, by, now, inEd ? 'small' : 'callout', { parent: g, size: 12.5 * z, max: sw });
      if (!compact && !painted) k.text(pad, by + 22, '斜線：描き直している四角（途中の画素は記録に無い）', 'small', { parent: g, size: 11.5 * z, max: sw });
      k.text(fx, by, '前の絵のまま', 'small', { parent: g, size: 12.5 * z, max: sw });
      return;
    }
    const go = REDUCED ? 1 : k.span(u, 0.05, 0.45);
    if (go > 0) k.arrow(pad + sw - 6, sy + 16 + sh / 2, k.lerp(pad + sw, fx + 6, go), sy + 16 + sh / 2, 'ls-flow', g);
    k.text(pad, by, `${nf(V.vramPx)} 画素をまるごと写す`, 'callout', { parent: g, size: 12.5 * z, max: W });
    if (!compact) {
      regRow(k, g, pad, by + 16, Math.min(W, 380), 32, 'DISPLAY_SWAP', X.swapAddr, '1', 'hot', z);
      k.text(pad, by + 76, '矢印はエミュレータが写しの上に描く（VRAM には無い）', 'small', { parent: g, size: 12 * z, max: W });
    }
  },

  // 8. what it cost: a map of the two frames' instructions, the functions that spent them, and (9) what was painted
  // against what changed
  cost(k, g, s, u, sec) {
    const pad = 16, W = k.w - 2 * pad, compact = k.h < 520 || k.w < 560, z = clamp(Math.min(k.w / 680, k.h / 720), 0.75, 1.1);
    const top = compact ? pad : pad + 28;
    if (sec === 's9') {
      // painted (the damage), copied (the whole screen), changed (the pixels), each frame
      if (!compact) k.text(pad, pad + 12, '描き直した所と、変わった画素', 'h', { parent: g, size: 13.5 * z, max: W });
      const sw = (W - 16) / 2, sh = Math.min(sw * 0.75, k.h - top - (compact ? 70 : 150));
      [[F0, 'screen-0.png', '1 枚目'], [F1, 'screen-1.png', '2 枚目']].forEach(([fr, pic, name], j) => {
        const x = pad + j * (sw + 16);
        k.text(x, top + 10, name, 'ls-t', { parent: g, size: 12.5 * z });
        const S = screen(k, g, { x, y: top + 18, w: sw, h: sh }, pic, { left: true, opacity: 0.35 });
        fr.rects.forEach((r) => { const b = S.M(r); k.rect(b.x, b.y, b.w, b.h, 'ls-dmg', 0, g); });
        fr.changed.boxes.forEach((b) => { const m = S.M([b[0], b[1], b[0] + b[2], b[1] + b[3]]), pd = 3; k.rect(m.x - pd, m.y - pd, Math.max(4, m.w) + 2 * pd, Math.max(4, m.h) + 2 * pd, 'ls-ring', 2, g); });
        const area = sum(fr.rects.map((r) => (r[2] - r[0]) * (r[3] - r[1])));
        const ly = top + 18 + sh + 20, lh = compact ? 17 : 22 * z;
        [[`写した ${nf(V.vramPx)}`, 'small'], [`描き直した ${nf(area)}`, 'small'], [`変わった ${nf(fr.changed.pixels)}`, 'callout']]
          .forEach(([t, cls], q) => k.text(x, ly + q * lh, t, cls, { parent: g, size: 12 * z, max: sw }));
      });
      if (!compact) k.text(pad, k.h - 16, `Terminal を描いた命令：2 枚で ${nf(V.termBoth)}（${V.termPct}）`, 'callout', { parent: g, size: 12.5 * z, max: W });
      return;
    }
    if (s === 0) {
      if (!compact) k.text(pad, pad + 12, `2 枚の ${nf(R.paint_total)} 命令の地図（面積が命令の数）`, 'h', { parent: g, size: 13.5 * z, max: W });
      // each frame a column as wide as its share; in it, a block per thing drawn, as tall as its share
      const blocksOf = (fr) => {
        const out = [];
        fr.parts.forEach((pt, j) => {
          const w = (id) => pt.walk.find((x) => x.id === id);
          const term = topOf(fr, j, TERM.id), ed = topOf(fr, j, WIN.id), bar = topOf(fr, j, BAR.id);
          if (visit(fr, j, TERM.id).drew) out.push(['Terminal（後ろ）', term.ins, 'o-term']);
          if (visit(fr, j, WIN.id).drew) {
            const area = (w(TEXT.id) || {}).ins || 0;
            out.push(['Editor の窓と部品', ed.ins - area, 'o-ed']);
            out.push(['本文', area, 'o-area', fr === F0]);
          }
          if (visit(fr, j, BAR.id).drew) out.push(['タスクバー', bar.ins, 'o-bar']);
          const tests = pt.walk.filter((x) => !x.drew && x.depth === 0).map((x) => x.ins);
          out.push(['背景', pt.background, 'o-bg']);
          if (tests.length) out.push(['とばした判定', sum(tests), 'o-walk']);
        });
        const rest = fr.ins - sum(out.map((b) => b[1]));
        out.push(['そのほか', rest, 'o-walk']);
        return out;
      };
      const H = k.h - top - (compact ? 48 : 100), gap = 12, Wc = W - gap;
      const grow = REDUCED ? 1 : k.span(u, 0, 0.75);
      [[F0, '1 枚目'], [F1, '2 枚目']].forEach(([fr, name], j) => {
        const cw = (fr.ins / R.paint_total) * Wc, x = pad + (j ? (F0.ins / R.paint_total) * Wc + gap : 0);
        k.text(x, top + 10, `${name} ${nf(fr.ins)}`, 'ls-t', { parent: g, size: 12.5 * z, max: cw });
        let y = top + 18;
        for (const [label, n, cls, mark] of blocksOf(fr)) {
          const h = (n / fr.ins) * H * grow;
          k.rect(x, y, cw, Math.max(0.5, h - 1), `ls-tile ${cls}`, 2, g);
          if (h > (compact ? 15 : 19) && cw > 70) k.text(x + 6, y + Math.min(h - 4, 16), `${label} ${nf(n)}`, 'ls-t', { parent: g, size: (compact ? 11 : 11.5) * z, max: cw - 10 });
          if (mark && grow >= 1) {
            // the part that reached the screen: x and the caret
            const vis = TA.glyph.ins + TA.caret.ins, vh = Math.max(3, (vis / fr.ins) * H);
            k.rect(x + 2, y + h - vh - 2, cw - 4, vh, 'o-vis', 1, g);
          }
          y += h;
        }
      });
      const vis = TA.glyph.ins + TA.caret.ins, ly = k.h - (compact ? 20 : 52);
      k.rect(pad, ly - 10, 12, 12, 'o-vis', 2, g, { opacity: grow >= 1 ? 1 : 0 });
      k.text(pad + 18, ly, compact ? `画面に出た x とカーソル ${nf(vis)}` : `画面に出た x とカーソルを描いた命令 ${nf(vis)}（1 枚目の本文の中の青）`, 'callout', { parent: g, size: 12 * z, max: W - 18, opacity: grow >= 1 ? 1 : 0 });
      if (!compact) k.text(pad, k.h - 26, `Terminal：2 枚で ${nf(V.termBoth)} 命令（${V.termPct}）`, 'callout', { parent: g, size: 12.5 * z, max: W, opacity: grow });
      return;
    }
    // s1: the functions that spent the most, on their own (without their callees)
    if (!compact) k.text(pad, pad + 12, '自分で使った命令の多い関数（2 枚、割り込みを除く）', 'h', { parent: g, size: 13.5 * z, max: W });
    const list = R.hot.slice(0, compact ? 7 : 10), big = list[0][1], rh = Math.min(compact ? 34 : 50 * z, (k.h - top - 30) / list.length);
    const grow = REDUCED ? 1 : k.span(u, 0, 0.7);
    const note = { 'graphics.dma_dest': `うち掛け算 ${nf(V.mulAll)}`, 'graphics.draw_line': '線：CPU が書く', 'graphics.put_pixel': `書いた画素 ${V.pxStored}`, 'font_sans.glyph_index': '字の表', 'font_mono.glyph_index': '端末の字の表' };
    list.forEach(([name, n, calls], j) => {
      const y = top + j * rh, bw = (n / big) * W * grow;
      const head = `${name}（${nf(calls)} 回）`;
      k.text(pad, y + 13, head, 'mono small', { parent: g, size: 11.5 * z, max: W * 0.62 });
      if (note[name] && grow >= 1 && !compact) k.text(pad + Math.min(W * 0.62, k.width(head, 11.5 * z, true)) + 12, y + 13, note[name], name === 'graphics.dma_dest' || name === 'graphics.put_pixel' ? 'callout' : 'small', { parent: g, size: 11.5 * z, max: W * 0.3 });
      k.text(pad + W, y + 13, nf(n), 'ls-v', { parent: g, anchor: 'end', size: 12 * z });
      k.rect(pad, y + 18, Math.max(2, bw), rh * 0.34, 'ls-bar soft', 2, g);
      if (name === 'graphics.dma_dest') k.rect(pad, y + 18, (V.mulAll / big) * W * grow, rh * 0.34, 'ls-bar', 2, g);
    });
  },
};

// ---- 「やってみる」: the commands and what they printed when this chapter was recorded (record.py --exercises) ----
function exercisesInto() {
  const ex = R.exercises || {};
  for (const [key, id] of [['shot', 'shot'], ['annotate', 'annotate'], ['shadow', 'shadow']]) {
    const cmd = document.getElementById(`cmd-${id}`), out = document.getElementById(`out-${id}`), e = ex[key];
    if (!e) { console.warn(`章: やってみるの出力 ${key} が無い`); continue; }
    if (cmd) cmd.textContent = e.cmd;
    if (out) out.textContent = e.out.replace(/\s+$/, '');
  }
  // the pixels the bigger shadow changed (white in the mask), over the screen as it was
  const svg = document.getElementById('shadow-diff');
  if (!svg) return;
  if (!D.data['shadow-diff.png']) { console.warn('章: 絵 shadow-diff.png が無い'); return; }
  const w = 1024, h = 768, put = (tag, attrs, parent) => { const e = document.createElementNS(SVGNS, tag); for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v); parent.append(e); return e; };
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  put('image', { href: D.data['screen-before.png'], x: 0, y: 0, width: w, height: h, class: 'ls-under', preserveAspectRatio: 'none' }, svg);
  const mask = put('mask', { id: 'ls-shadow-mask', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: w, height: h }, put('defs', {}, svg));
  put('image', { href: D.data['shadow-diff.png'], x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none' }, mask);
  put('rect', { x: 0, y: 0, width: w, height: h, class: 'ls-mask-fill', mask: 'url(#ls-shadow-mask)' }, svg);
}

// ---- the chapter: the course follows the step being read with these figures ----
exercisesInto();
course({
  V, X, FIGS, map: 'MyOS/ui', minText: 11,
  sources: [
    `数：Editor の題が「${FL.title_text.before}」から「${FL.title_text.after}」に変わった x の 1 回（films.json と同じ 1 回を ${(R.date || '').slice(0, 10)} に打ち直したもの、${Object.entries(R.sources || {}).map(([a, b]) => `${a} ${b}`).join('、')}）。エミュレータがすべての呼び出しと割り込みを書き出した記録から、2 枚の絵を描いた呼び出しを数えた。傷の四角は、各 1 枚が画面に出たあとに機械の RAM（dom.g_frame）を memory.read で読んだ値。画素は、記録が 1 枚ごとに残した画面の絵。`,
    'DMA2D のレジスタに書いた値そのものは記録に残らないので、コードと DOM の四角から計算し、記録した画面の画素と 1 つずつ照らし合わせた（x の 225 画素とカーソルの 70 画素）。',
    '作り方：python3 docs/atlas/pages/learn-screen/record.py --run DIR が x を打ち直して記録を取り、--exercises が「やってみる」のコマンドを走らせて出力を残し、record.py がコードと数をこの章の data/chapter.json に書く。make atlas がページにする。',
  ],
});
