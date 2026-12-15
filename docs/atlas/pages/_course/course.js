// 「MyComputer で学ぶ コンピュータのしくみ」: what every chapter's page.js shares. A chapter starts its page.js with
// `// include: _course/course.js`, defines its numbers (V, X) and its figures (FIGS), and ends with course({...}).
// The text scrolls on the left; the figure on the right stays and follows the step being read: the active step is
// the last .step whose top is above the reading line (42% of the window; on phones, just under the figure).
// Everything a chapter shows comes from its data/chapter.json, which its record.py writes from the pinned commits
// and from a recorded run. Nothing here is about one chapter.
const D = JSON.parse(document.getElementById('page-data').textContent);
const C = D.data['chapter.json'] || {};
const SVGNS = 'http://www.w3.org/2000/svg';
const fmt = new Intl.NumberFormat('ja-JP');
const nf = (x) => (x == null ? '?' : fmt.format(Math.round(x)));
const hex8 = (x) => (x == null ? '?' : `0x${(x >>> 0).toString(16).padStart(8, '0')}`);
const hex = (x, w = 0) => (x == null ? '?' : `0x${(x >>> 0).toString(16).padStart(w, '0')}`);
const bin = (x, w = 32) => (x == null ? '?' : (x >>> 0).toString(2).padStart(w, '0'));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toFixed(1)}%` : '?');
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
function el(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}

// ---- the code, as the pinned commits have it: figure.code[data-code="id"] shows C.code[id] ----
const LANGS = { rust: 'Rust', mln: 'MyLang', masm: 'アセンブリ', c: 'C', h: 'C', py: 'Python', v: 'Verilog', sh: 'シェル', make: 'Makefile', md: '文書', toml: 'TOML', json: 'JSON' };
const PARTS = { '': 'MyComputer', 'runtime/MyEmulator': 'エミュレータ', 'system/MyKernel': 'カーネル', 'system/MyOS': 'OS', 'system/MyAppFramework': 'アプリの SDK',
  'system/MyFirmware': 'ファームウェア', 'toolchain/MyLangCompiler': 'コンパイラ', 'toolchain/MyAssembler': 'アセンブラ', 'toolchain/MyLinker': 'リンカ',
  'toolchain/MyStdLib': '標準ライブラリ', 'toolchain/MyLangTester': 'テスト', 'toolchain/MySyntaxEngine': 'エディタの支え', 'hardware/verilator': 'cpu.v', 'tools/MyProfiler': 'プロファイラ' };
function renderCode() {
  for (const fig of document.querySelectorAll('figure.code')) {
    const x = (C.code || {})[fig.dataset.code];
    if (!x) { console.warn(`章: コード ${fig.dataset.code} が無い`); continue; }
    const cap = fig.querySelector(':scope > figcaption');
    const head = el('div', { class: 'code-head' });
    el('span', { class: 'path' }, head, x.repo ? `${x.repo.split('/').pop()}/${x.path}` : x.path);
    el('span', {}, head, x.label || `${LANGS[x.lang] || x.lang}（${PARTS[x.repo] ?? x.repo}）`);
    if (x.url) el('a', { href: x.url, target: '_blank', rel: 'noopener' }, head, `GitHub（${x.sha}）`);
    const pre = el('pre');
    x.pieces.forEach((pc, j) => {
      if (j) el('span', { class: 'gap' }, pre, '…');
      pc.lines.forEach((line, k) => {
        const ln = el('span', { class: 'ln', 'data-t': line }, pre);
        el('span', { class: 'no' }, ln, String(pc.start + k));
        ln.append(document.createTextNode(line || ' '));
      });
    });
    fig.prepend(head, pre);
    if (cap) fig.append(cap);
  }
}
// data-hl="id::marker||marker;;id2::marker": light the lines of code id that contain a marker. Split at the first ::
// only, since Rust and MyLang paths have their own.
function highlight(spec) {
  for (const ln of document.querySelectorAll('.code .ln.hl')) ln.classList.remove('hl');
  if (!spec) return;
  // a marker may itself end in ; (a line of code does): ;;; is that ; and then the separator
  for (const part of spec.split(/;;(?!;)/)) {
    const at = part.indexOf('::'), id = part.slice(0, at), marks = part.slice(at + 2);
    const figs = [...document.querySelectorAll(`figure.code[data-code="${id}"]`)];
    if (!figs.length) console.warn(`章: data-hl のコード ${id} がこのページに無い`);
    for (const m of (marks || '').split('||').filter(Boolean)) {
      let hit = false;
      for (const f of figs) for (const ln of f.querySelectorAll('.ln')) if (ln.dataset.t.includes(m)) { ln.classList.add('hl'); hit = true; }
      if (!hit) console.warn(`章: ${id} に「${m}」の行が無い`);
    }
  }
}

// ---- drawing: a small kit over the one SVG; a figure gets k (sized to the panel) and draws into g ----
const view = document.getElementById('fig-view');
const ctx2d = document.createElement('canvas').getContext('2d');
const SANS = getComputedStyle(document.body).fontFamily, MONO = getComputedStyle(document.documentElement).getPropertyValue('--font-mono') || 'monospace';
function kit(w, h) {
  const k = { w, h };
  const put = (tag, attrs, parent, text) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [a, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(a, v);
    if (text != null) e.textContent = text;
    (parent || view).append(e);
    return e;
  };
  k.put = put;
  k.g = (cls, parent, attrs) => put('g', { class: cls, ...(attrs || {}) }, parent);
  k.rect = (x, y, ww, hh, cls, rx = 4, parent, attrs) => put('rect', { x, y, width: Math.max(0, ww), height: Math.max(0, hh), rx, class: cls, ...(attrs || {}) }, parent);
  k.line = (x1, y1, x2, y2, cls, parent, attrs) => put('line', { x1, y1, x2, y2, class: cls, ...(attrs || {}) }, parent);
  k.path = (d, cls, parent, attrs) => put('path', { d, class: cls, ...(attrs || {}) }, parent);
  k.circle = (cx, cy, r, cls, parent, attrs) => put('circle', { cx, cy, r: Math.max(0, r), class: cls, ...(attrs || {}) }, parent);
  k.width = (s, size = 13, mono = false, weight = 600) => { ctx2d.font = `${weight} ${size}px ${mono ? MONO : SANS}`; return ctx2d.measureText(String(s)).width; };
  // o: size, anchor (start | middle | end), max (cut with … to this width), opacity, parent, weight (for measuring)
  k.text = (x, y, s, cls, o = {}) => {
    if (s == null || s === '') return null;
    let str = String(s);
    const size = Math.max(o.size || 13, k.minText || 0);   // course({ minText }) floors every figure's text
    if (o.max) { const mono = /mono|code|reg-v|off|wname/.test(cls || ''); while (str.length > 1 && k.width(str, size, mono, o.weight) > o.max) str = `${str.slice(0, -2)}…`; }
    return put('text', { x, y, class: cls, 'text-anchor': o.anchor || null, opacity: o.opacity, style: `font-size:${size.toFixed(1)}px` }, o.parent, str);
  };
  k.arrow = (x1, y1, x2, y2, cls, parent) => {
    const L = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L, uy = (y2 - y1) / L;
    put('line', { x1, y1, x2: x2 - ux * 7, y2: y2 - uy * 7, class: cls }, parent);
    put('path', { d: `M${x2},${y2} L${x2 - ux * 11 - uy * 5},${y2 - uy * 11 + ux * 5} L${x2 - ux * 11 + uy * 5},${y2 - uy * 11 - ux * 5} Z`, class: `${cls} head` }, parent);
  };
  k.ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  k.span = (u, a, b) => k.ease(clamp((u - a) / (b - a), 0, 1));   // 0 → 1 while u goes from a to b
  k.lerp = (a, b, u) => a + (b - a) * u;
  return k;
}

// ---- the chapters published so far: a link to any other learn-*.html stays text until that chapter is out ----
const READY = new Set(['learn-overview', 'learn-cpu', 'learn-boot', 'learn-interrupts', 'learn-memory', 'learn-syscalls', 'learn-requests', 'learn-screen', 'learn-files', 'learn-compiler', 'learn-build', 'learn-network']);
function holdUnready() {
  for (const a of document.querySelectorAll('a[href^="learn-"]')) {
    const name = a.getAttribute('href').replace(/[.]html.*$/, '');
    if (READY.has(name)) continue;
    a.removeAttribute('href');
    a.setAttribute('aria-disabled', 'true');
    a.title = 'この章はまだ準備中';
  }
}

// ---- the chapter: numbers into the text, code into its figures, and the figure following the step being read ----
// opts: V (data-n numbers), X (data-x strings), FIGS ({ name: (k, g, step, u, secId) => … }; a figure may carry
// .dur, the ms its motion takes, default 1100), map (the whole map's place for the bar's link), sources (lines for the
// footer, after the line about the code), minText (the smallest text size in px the figures may use, e.g. 11).
function course(opts) {
  const { V = {}, X = {}, FIGS = {}, map, sources = [], minText = 0 } = opts;
  for (const e of document.querySelectorAll('[data-n]')) {
    const v = V[e.dataset.n];
    // data-raw: the number as it is (an index such as 1023), without the thousands separator
    e.textContent = typeof v === 'string' ? v : e.hasAttribute('data-raw') && v != null ? String(v) : nf(v);
    if (v == null) console.warn(`章: 数 ${e.dataset.n} が無い`);
  }
  for (const e of document.querySelectorAll('[data-x]')) {
    const v = X[e.dataset.x];
    e.textContent = v == null ? '?' : v;
    if (v == null) console.warn(`章: 文字 ${e.dataset.x} が無い`);
  }
  renderCode();
  holdUnready();
  const ch = document.body.dataset.ch;
  for (const li of document.querySelectorAll('.top li[data-ch]')) if (li.dataset.ch === ch) li.firstElementChild?.setAttribute('aria-current', 'page');
  { // where the list scrolls sideways, bring this chapter into view, moving only the list
    const list = document.querySelector('.top ol'), here = list && list.querySelector('li > [aria-current]');
    if (here && list.scrollWidth > list.clientWidth) {
      const strip = list.getBoundingClientRect(), item = here.getBoundingClientRect();
      if (item.left < strip.left) list.scrollLeft += Math.floor(item.left - strip.left);
      else if (item.right > strip.right) list.scrollLeft += Math.ceil(item.right - strip.right);
    } }
  const mapLink = document.getElementById('course-map');
  if (mapLink && map) mapLink.setAttribute('href', `whole.html#at=${map}`);

  const steps = [];
  for (const sec of document.querySelectorAll('.sec[data-fig]')) {
    const own = [...sec.querySelectorAll(':scope > .step')];
    if (!FIGS[sec.dataset.fig]) console.warn(`章: 図 ${sec.dataset.fig} が無い`);
    own.forEach((e, k) => steps.push({ e, sec, fig: sec.dataset.fig, k, n: own.length, title: sec.dataset.title, no: sec.querySelector('.no')?.textContent || '' }));
  }
  let cur = -1, t0 = 0, raf = 0, playing = 0;
  const figTitle = document.getElementById('fig-title'), figStep = document.getElementById('fig-step');
  const durOf = (st) => +(st.e.dataset.dur || FIGS[st.fig]?.dur || 1100);
  function draw() {
    raf = 0;
    const st = steps[cur];
    if (!st || !FIGS[st.fig]) return;
    const w = view.clientWidth, h = view.clientHeight;
    if (!w || !h) return;
    view.setAttribute('viewBox', `0 0 ${w} ${h}`);
    view.replaceChildren();
    const u = REDUCED ? 1 : clamp((performance.now() - t0) / durOf(st), 0, 1);
    const k = kit(w, h);
    k.minText = minText;
    FIGS[st.fig](k, k.g('fig'), st.k, u, st.sec.id);
    if (u < 1) raf = requestAnimationFrame(draw);
  }
  function activate(i) {
    i = clamp(i, 0, steps.length - 1);
    if (i === cur) return;
    cur = i;
    const st = steps[i];
    steps.forEach((s, j) => s.e.classList.toggle('on', j === i));
    highlight(st.e.dataset.hl);
    figTitle.textContent = `${st.no}　${st.title}`;
    figStep.textContent = `${st.k + 1} / ${st.n}`;
    view.setAttribute('aria-label', `${st.title}、${st.k + 1} / ${st.n}`);
    view.dataset.dur = durOf(st);   // how long this step's motion takes (shot.js waits for it)
    t0 = performance.now();
    if (!raf) raf = requestAnimationFrame(draw);
  }
  const narrow = () => matchMedia('(max-width: 980px)').matches;
  const readingLine = () => (narrow() ? document.getElementById('fig').getBoundingClientRect().bottom + 40 : innerHeight * 0.42);
  function pick() {
    const line = readingLine();
    let best = 0;
    steps.forEach((s, j) => { if (s.e.getBoundingClientRect().top <= line) best = j; });
    activate(best);
  }
  function goStep(i) {
    i = clamp(i, 0, steps.length - 1);
    const r = steps[i].e.getBoundingClientRect();
    scrollTo({ top: scrollY + r.top - readingLine() + 8, behavior: REDUCED ? 'auto' : 'smooth' });
    activate(i);
  }
  addEventListener('scroll', () => requestAnimationFrame(pick), { passive: true });
  new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(draw); }).observe(view);
  document.getElementById('fig-prev').addEventListener('click', () => { stopPlay(); goStep(cur - 1); });
  document.getElementById('fig-next').addEventListener('click', () => { stopPlay(); goStep(cur + 1); });
  const playBtn = document.getElementById('fig-play'), say = document.getElementById('fig-say');
  function stopPlay() { clearTimeout(playing); playing = 0; playBtn.textContent = '▶ 再生'; say.textContent = ''; }
  // play: one step, then the next once its motion is over and there was time to read (at least 6 s a step)
  function later() { playing = setTimeout(() => { if (cur >= steps.length - 1) stopPlay(); else { goStep(cur + 1); later(); } }, Math.max(6000, durOf(steps[cur]) + 2500)); }
  playBtn.addEventListener('click', () => {
    if (playing) { stopPlay(); return; }
    playBtn.textContent = '■ 止める';
    say.textContent = '段落を 1 つずつ進める';
    if (cur >= steps.length - 1) goStep(0); else goStep(cur + 1);
    later();
  });
  addEventListener('wheel', () => { if (playing) stopPlay(); }, { passive: true });
  addEventListener('touchstart', () => { if (playing) stopPlay(); }, { passive: true });

  const ul = document.getElementById('sources');
  if (ul) {
    const repos = Object.entries(C.sources || {}).map(([k, v]) => `${k} ${v}`).join('、');
    el('li', {}, ul, `コード：${repos} のものを、関数の名前や行の中身で切り出した（この章の record.py）。行番号とリンクはそのコミットのもの。`);
    for (const s of sources) if (s) el('li', {}, ul, s);
  }
  pick();
  // redraw(): draw the step being read again, at the end of its motion (for figures that react to a press)
  return { goStep, redraw: () => { t0 = -1e9; if (!raf) raf = requestAnimationFrame(draw); }, current: () => steps[cur] };
}
