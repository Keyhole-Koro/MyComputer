// 起動の録画: the boot of the built system as a video editor shows a recording. The axis is instructions retired
// since reset. Above, the monitor shows the screen at the playhead (the frame the system last presented) with the
// last serial line as its subtitle; beside it, the stage, the thread on the CPU and the watched calls it was in.
// Below, the timeline: a ruler with markers, the screen as a filmstrip, the serial port, and one lane per flow,
// each with when it was on the CPU and the calls it was in. Everything the page says is computed from boot.json.
const D = JSON.parse(document.getElementById('page-data').textContent);
const B = D.data['boot.json'];
const $ = (id) => document.getElementById(id);
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const END = B.end;
const MK = B.marks;
// 26,602,347 -> 「2,660 万」; 124,876 -> 「12.5 万」; 24,865 -> 「24,865」
const M = (n) => (n >= 1e6 ? `${fmt.format(Math.round(n / 1e4))} 万` : n >= 1e5 ? `${(n / 1e4).toFixed(1)} 万` : fmt.format(Math.round(n)));
const X = (n) => fmt.format(Math.round(n));
const I = (n) => (n >= 1e5 ? `${M(n)}命令` : `${X(n)} 命令`);
const share = (n) => (n / END) * 100;
const P = (n) => { const v = share(n); return `${v >= 10 ? Math.round(v) : v >= 1 ? v.toFixed(1) : v >= 0.1 ? v.toFixed(1) : v.toFixed(2)}%`; };
const C = (name) => `\u0001${name}\u0002`;
function rich(el, text) {
  el.replaceChildren();
  text.split(/(\u0001[^\u0002]*\u0002)/).forEach((part) => { if (part.startsWith('\u0001')) h('code', {}, el, part.slice(1, -1)); else if (part) el.append(part); });
  return el;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

// ---- the record ----
const FNS = B.fns.map(([name, program, file, layer]) => ({ name, program, file, layer }));
const CALLS = B.calls.map(([lane, f, a, b, depth, open], i) => ({ i, lane, fn: FNS[f], a, b: Math.min(b, END), depth, open: !!open }));
const DATA_LANE = Object.fromEntries(B.lanes.map((l) => [l.key, l]));
const MAIN = ['firmware', 'boot', 'editor', 'terminal', 'sh'];
const OTHER = B.lanes.map((l) => l.key).filter((k) => !MAIN.includes(k));
const LANE_NAME = { firmware: 'ファームウェア', boot: '起動の流れ', editor: 'Editor', terminal: 'Terminal', sh: 'sh', others: 'ほか' };
const LANE_SUB = { boot: 'のちのコンポジタ', others: OTHER.map((k) => DATA_LANE[k].name.replace(/（.*）/, '')).join('・') };
const MAX_ROWS = { boot: 4, terminal: 4, others: 1 };
const CONTAINERS = new Set(['main_fw_main', 'kernel_main', 'kernel_init']);
const LANES = [...MAIN.filter((k) => DATA_LANE[k]).map((k) => ({ key: k, parts: [k], layer: DATA_LANE[k].layer })),
  ...(OTHER.length ? [{ key: 'others', parts: OTHER, layer: 'other' }] : [])];
for (const l of LANES) {
  l.name = LANE_NAME[l.key] || l.key;
  l.runs = l.parts.flatMap((k) => DATA_LANE[k].runs.map(([a, b]) => [a, Math.min(b, END), k])).filter((r) => r[1] > r[0]).sort((x, y) => x[0] - y[0]);
  l.total = l.runs.reduce((s, r) => s + r[1] - r[0], 0);
  l.calls = CALLS.filter((c) => l.parts.includes(c.lane) && !CONTAINERS.has(c.fn.name));
  l.top = Math.min(...l.calls.map((c) => c.depth), 99);
  l.rows = clamp(Math.max(0, ...l.calls.map((c) => c.depth - l.top + 1)), 1, MAX_ROWS[l.key] || 3);
}
// Who was on the CPU at any instruction: every run of every lane, in order.
const RUNS = B.lanes.flatMap((l) => l.runs.map(([a, b]) => [a, b, l.key])).sort((x, y) => x[0] - y[0]);
function runAt(t) {
  let lo = 0, hi = RUNS.length - 1, found = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (RUNS[mid][0] <= t) { found = RUNS[mid]; lo = mid + 1; } else hi = mid - 1; }
  return found && t < found[1] ? found : found && t === END ? found : null;
}
const lastAt = (list, t) => { let out = null; for (const x of list) { if (x.at <= t) out = x; else break; } return out; };
const callsOf = (fn, lane) => CALLS.filter((c) => c.fn.name === fn && (!lane || c.lane === lane));
const len = (c) => (c ? c.b - c.a : 0);
const onCpu = (keys, a, b) => RUNS.reduce((s, r) => s + (keys.includes(r[2]) ? Math.max(0, Math.min(b, r[1]) - Math.max(a, r[0])) : 0), 0);

// ---- what the functions do, in words ----
const PLAIN = {
  main_fw_main: 'ファームウェア本体', print_str: 'シリアルに書く', load_block: 'SSD から 1 ブロック', jump_to_kernel: 'カーネルへ飛ぶ',
  kernel_main: 'カーネルの入口', kernel_init: '起動の手順', kernel_boot_banner: '起動のあいさつ', kernel_arch_init: 'ヒープを用意', 'heap.init': 'ヒープ',
  enable_kernel_paging: 'ページ表づくり', 'mmu.create_page_directory': 'ページディレクトリ', 'mmu.setup_identity_kernel_mapping': '恒等写像',
  'mmu.build_identity_tables': '表を 1 項目ずつ書く', 'mmu.enable_paging': 'MMU を入れる', 'desktop.init': 'DOM の木', 'graphics.init': '画面の準備',
  'dom.init': 'DOM の準備', 'dom.create_node': 'ノードを作る', 'desktop.create_taskbar': 'タスクバー', 'fs.init': 'ファイルシステム', 'console.init': 'コンソール',
  'app.install': 'アプリを探す', 'app.install_app': 'アプリを登録', 'request_channel.init': '要求の通り道', 'os_call_router.init': 'OS_CALL の窓口',
  'dom_automation.dump': 'DOM をシリアルへ', 'compositor.paint_first_frame': '最初の絵', 'dom_render.render_all': '全部描く', 'graphics.present': '画面に出す',
  'scheduler.init': 'スケジューラ', 'irq.set_handler': '割り込みの入口', 'irq.enable': '割り込みを開く', 'heap.enable_locking': 'ヒープに鍵',
  'scheduler.spawn_kernel_thread': 'スレッドを作る', 'app.launch_named': 'アプリを起動', 'console.spawn_file': '実行ファイルを読む',
  'loader.spawn_from_buffer': 'ローダ', 'compositor.run': 'コンポジタの輪', 'compositor.present_frame': '描いて出す', 'dom_render.render_scene': '変わった所を描く',
  'ui_protocol.handle': 'UI 要求に答える', 'app.window_ready': '窓を置く', 'shell.read_char': 'シリアル入力を待つ', 'automation_transport.has_request': '自動操作の確認',
  'Editor.start': '状態を作る', 'Terminal.start': '状態を作る', 'Editor.view': '窓を組む', 'Terminal.view': '窓を組む', 'runtime.show_main': '窓を見せる',
  'Editor.open': '文書を開く', 'Terminal.open': 'sh を起動', 'app_transport.request': 'UI 要求', 'app_transport.idle': '次の出来事を待つ',
  'app.main': 'sh 本体', 'ulib.print': '表示', 'ulib.read_line': '1 行待つ', sys_read: 'read',
};
const plain = (fn) => PLAIN[fn.name] || fn.name;
const HEADLINE = { enable_kernel_paging: 'ページ表づくり', 'desktop.init': 'DOM の木づくり', 'app.install': 'アプリ探し', 'app.launch_named': 'アプリの読み込み' };

// ---- checks: the page says nothing the record does not hold ----
const problems = [];
for (const k of ['kernel', 'paging_end', 'first_paint', 'first_swap', 'launch_editor', 'terminal_loaded', 'editor_window', 'ready']) if (MK[k] == null) problems.push(`目印 ${k} が記録に無い`);
if (B.truncated) problems.push('記録が上限で切れている');
if (!B.serial_ok) problems.push('シリアルの字数が呼び出しの数と合わない（字幕の時刻がずれているかもしれない）');
if (MK.first_swap != null && B.swaps.filter((s) => s.at > 0)[0]?.at !== MK.first_swap) problems.push('最初の絵の位置が swap と合わない');
if (B.reset_colour !== '000000') problems.push('リセットのときの画面が真っ黒ではない（「画面は真っ黒」は言えない）');

// ---- stages: the boot cut at its milestones ----
const fwBlocks = callsOf('load_block').length;
const build = callsOf('mmu.build_identity_tables', 'boot')[0];
const nodes = callsOf('dom.create_node', 'boot').filter((c) => c.a < (MK.first_paint ?? END));
const otherNode = nodes.slice(1).map(len).sort((a, b) => a - b)[Math.floor((nodes.length - 1) / 2)] || 0;
const loads = callsOf('loader.spawn_from_buffer').filter((c) => c.a < (MK.terminal_loaded ?? END));
const view = callsOf('Editor.view', 'editor')[0];
const PT = B.page_tables && B.page_tables.entries > 0 ? B.page_tables : null;   // the identity tables' entries
// Who had the CPU longest while a call was open: the UI server (the boot flow, by then the compositor) or another.
function viewTop(c) {
  const [k, v] = Object.keys(DATA_LANE).map((key) => [key, onCpu([key], c.a, c.b)]).sort((a, b) => b[1] - a[1])[0];
  return k === 'boot' ? `いちばん長く CPU にいたのは、要求に答えて絵を描く UI サーバ（コンポジタ）で、${I(v)}でした。` : '';
}
const req = (lane, before) => CALLS.filter((c) => c.lane === lane && c.fn.name === 'app_transport.request' && c.a < (before ?? END)).length;
const STAGES = [
  { key: 'firmware', from: 'reset', to: 'kernel', layer: 'other', name: 'ファームウェア',
    text: () => `ROM のファームウェアが、SSD からカーネルのイメージを ${fwBlocks} ブロック RAM に読み込んで、そこへ飛びます。${X(MK.kernel)} 命令で終わります。` },
  { key: 'paging', from: 'kernel', to: 'paging_end', layer: 'kernel', name: 'ページ表づくり',
    text: () => `ヒープを用意したあと、カーネルは番地をそのまま物理メモリに対応させるページ表（恒等写像）を作ります。${C('mmu.build_identity_tables')} だけで ${I(len(build))}、起動全体の ${P(len(build))} です。`
      + (PT ? `RAM と VRAM の分の項目 ${X(PT.entries)} 個を、${C('mem.write_word')} を呼んで 1 つずつ書くので、1 項目に約 ${X(len(build) / PT.entries)} 命令かかります。` : '') },
  { key: 'desktop', from: 'paging_end', to: 'first_paint', layer: 'os', name: 'デスクトップの部品',
    text: () => `DOM の木とタスクバーを作り（${C('desktop.init')}）、ディスクから ${callsOf('app.install_app').length} 個のアプリを見つけて登録します（${C('app.install')}）。最初の ${C('dom.create_node')} 1 回が ${I(len(nodes[0]))}、2 回目からは ${X(otherNode)} 命令ほどです。` },
  { key: 'paint', from: 'first_paint', to: 'first_swap', layer: 'os', name: '最初の絵',
    text: () => `DOM の木を全部描いて（${C('dom_render.render_all')}）画面に出します。${X(len(callsOf('compositor.paint_first_frame')[0]))} 命令で済み、ここで初めて画面に色が付きます。` },
  { key: 'threads', from: 'first_swap', to: 'launch_editor', layer: 'kernel', name: '割り込みとスレッド',
    text: () => `スケジューラを始めて割り込みを開き、${DATA_LANE.shell && DATA_LANE.automation ? 'シリアルのシェルと自動操作の窓口の' : 'カーネルの'}スレッドを ${callsOf('scheduler.spawn_kernel_thread').length} つ作ります。起動の流れはここから task 0 として続きます。` },
  { key: 'load', from: 'launch_editor', to: 'terminal_loaded', layer: 'os', name: 'アプリを読み込む',
    text: () => `Editor と Terminal の実行ファイルをディスクから読み、ローダが新しいアドレス空間に置きます（${C('loader.spawn_from_buffer')}、1 つ約 ${I(loads.reduce((s, c) => s + len(c), 0) / Math.max(1, loads.length))}）。${MK.editor_runs < MK.terminal_loaded ? 'Editor は読み込まれるとすぐ走り始めます。' : ''}` },
  { key: 'windows', from: 'terminal_loaded', to: 'editor_window', layer: 'app', name: '窓ができるまで',
    text: () => {
      const e = req('editor', MK.editor_window), t = req('terminal', MK.terminal_window);
      const first = MK.terminal_window < MK.editor_window && MK.launch_terminal > MK.launch_editor && t < e;
      return `アプリは ${C('view()')} で窓の部品を 1 つずつ UI サーバに頼みます。窓ができるまでに Editor は ${e} 回、Terminal は ${t} 回頼みます。${first ? 'そのため、あとから読み込まれた Terminal の窓が先に置かれます。' : ''}`
        + (view ? `Editor の ${C('view()')} は ${I(len(view))}のあいだ続きますが、Editor 自身が CPU にいたのはそのうち ${I(onCpu(['editor'], view.a, view.b))}です。${viewTop(view)}` : '');
    } },
  { key: 'finish', from: 'editor_window', to: 'ready', layer: 'app', name: '仕上げ',
    text: () => `Editor が新しい文書を開き（${C('Editor.open')}）、2 つのアプリが次の出来事を待ち、sh が 1 行を待つようになったあとの絵で、起動が終わります。` },
].filter((s) => MK[s.from] != null && MK[s.to] != null);
for (const s of STAGES) { s.a = MK[s.from]; s.b = MK[s.to]; }
const stageAt = (t) => STAGES.find((s) => t >= s.a && t < s.b) || STAGES[STAGES.length - 1];

// ---- the words at the top ----
const steps = CALLS.filter((c) => c.lane === 'boot' && c.depth === 2 && !c.open);
const biggest = steps.sort((a, b) => len(b) - len(a))[0];
$('h1').textContent = biggest
  ? `電源からデスクトップまで ${I(END)}。その ${Math.round(share(len(biggest)))}% は${HEADLINE[biggest.fn.name] || biggest.fn.name}`
  : `電源からデスクトップまで ${I(END)}`;
$('lead').textContent = 'リセット直後の最初の命令からデスクトップができるまでを、命令の数を時間にして録画しました。再生ヘッドを動かすと、その瞬間の画面と CPU で走っていたものが出ます。';
if (problems.length) {
  const w = h('p', { class: 'warn', role: 'alert' }, $('warnings'), `記録がこのページの前提と合いません：${problems.join('。')}。`);
  w.style.maxWidth = 'none';
}
const shown = B.swaps.filter((s) => s.at > 0);
const firstSwap = shown[0]?.at ?? END;
$('over-note-1').textContent = `画面が黒いのは最初の ${P(firstSwap)}（${I(firstSwap)}）`;
$('over-note-2').textContent = `絵が出たのは ${shown.length} 回、うち ${shown.filter((s) => s.same).length} 回は前と同じ絵`;

// ---- state ----
let T = END;                 // the playhead
let V = [0, END];            // the visible part of the timeline
let picked = null;           // a selected call
let playing = 0;
const MIN_SPAN = 400;

// ---- the overview: the whole boot ----
const over = $('over');
{
  const scr = $('over-screen');
  B.swaps.forEach((s, i) => {
    const b = B.swaps[i + 1]?.at ?? END;
    if (b <= s.at && i) return;
    const f = h('div', { class: s.at === 0 ? 'f off' : 'f' }, scr, s.at === 0 ? '画面は真っ黒' : null);
    f.style.left = `${share(s.at)}%`; f.style.width = `${share(b - s.at)}%`;
    if (s.at > 0) f.style.backgroundImage = `url(${D.data[s.frame]})`;
  });
  for (const s of STAGES) {
    const b = h('button', { type: 'button', class: `l-${s.layer}`, 'aria-label': `${s.name}：${I(s.b - s.a)}、全体の ${P(s.b - s.a)}。押すとここを広げる` }, $('over-stages'));
    b.style.position = 'absolute'; b.style.top = '0'; b.style.bottom = '0';
    b.style.left = `${share(s.a)}%`; b.style.width = `max(2px, ${share(s.b - s.a)}%)`;
    h('b', {}, b, s.name); h('span', {}, b, `${P(s.b - s.a)}・${M(s.b - s.a)}`);
    b.addEventListener('click', (e) => { if (e.detail === 0) zoomTo(s.a, s.b, s.a); });   // Enter or Space
    b.stage = s;
    s.button = b;
  }
  $('over-stages').style.position = 'relative';
}

// ---- the timeline rows ----
const ROWS = [
  { key: 'ruler', h: 34, name: '命令の数', sub: '目印は ▲' },
  { key: 'film', h: 48, name: '画面', sub: `${shown.length} 回の絵` },
  { key: 'serial', h: 36, name: 'シリアル', sub: `${B.serial.length} 行` },
  ...LANES.map((l) => ({ key: `lane-${l.key}`, lane: l, h: Math.max(LANE_SUB[l.key] ? 54 : 40, 10 + l.rows * 16), name: l.name, sub: `${P(l.total)}・${M(l.total)}`, more: LANE_SUB[l.key] })),
];
const heads = $('heads'), rows = $('rows'), body = $('body');
for (const r of ROWS) {
  const hd = h('div', {}, heads);
  hd.style.height = `${r.h}px`;
  const b = h('b', {}, hd);
  if (r.lane) h('i', { class: `chip l-${r.lane.layer}` }, b);
  b.append(r.name);
  h('span', { title: r.sub }, hd, r.sub);
  if (r.more) h('span', { title: r.more }, hd, r.more);
  r.el = h('div', { class: r.lane ? `lane l-${r.lane.layer}` : r.key }, rows);
  r.el.style.height = `${r.h}px`;
}
const BY = Object.fromEntries(ROWS.map((r) => [r.key, r]));

// The marks the playhead can jump to: the stages, the moments the page names, each frame.
const NAMED = [['first_swap', '画面に最初の絵'], ['irq_on', '割り込みが開く'], ['editor_runs', 'Editor が走り出す'], ['compositor', 'コンポジタの輪へ'],
  ['terminal_window', 'Terminal の窓が置かれる'], ['sh_runs', 'sh が走り出す'], ['editor_window', 'Editor の窓が置かれる'], ['ready', 'デスクトップ完成']];
const MARKS = [
  ...STAGES.map((s) => ({ at: s.a, label: `${s.name}が始まる`, stage: true })),
  ...NAMED.filter(([k]) => MK[k] != null).map(([k, label]) => ({ at: MK[k], label })),
  ...shown.map((s, i) => ({ at: s.at, label: `${i + 1} 枚目の絵が出る${s.same ? '（前と同じ）' : ''}` })),
].sort((a, b) => a.at - b.at);

function niceStep(span, px) {
  const raw = span / Math.max(1, px / 96);
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}
function x(t, W) { return ((t - V[0]) / (V[1] - V[0])) * W; }
function render() {
  const W = rows.clientWidth;
  if (!W) return;
  const span = V[1] - V[0];
  const vis = (a, b) => b >= V[0] && a <= V[1];
  const place = (e, a, b, min = 0) => { const l = x(Math.max(a, V[0]), W), r = x(Math.min(b, V[1]), W); e.style.left = `${l}px`; e.style.width = `${Math.max(min, r - l)}px`; return r - l; };
  // ruler
  {
    const r = BY.ruler.el; r.replaceChildren();
    const step = niceStep(span, W);
    for (let t = Math.ceil(V[0] / step) * step; t <= V[1]; t += step) {
      const tk = h('div', { class: 'tick' }, r); tk.style.left = `${x(t, W)}px`;
      if (x(t, W) < W - 48) h('span', {}, tk, M(t));
    }
    for (const m of MARKS) if (vis(m.at, m.at)) {
      const f = h('div', { class: m.stage ? 'flag stage' : 'flag' }, r);
      f.style.left = `${x(m.at, W)}px`; f.dataset.mark = m.label; f.dataset.at = m.at;
    }
  }
  // the screen
  {
    const r = BY.film.el; r.replaceChildren();
    B.swaps.forEach((s, i) => {
      const b = B.swaps[i + 1]?.at ?? END;
      if (!vis(s.at, b) || b <= s.at) return;
      const f = h('div', { class: `f${s.at === 0 ? ' off' : ''}` }, r, s.at === 0 ? 'まだ何も映っていない' : null);
      if (place(f, s.at, b, 1) > 48 && s.same) f.classList.add('same');
      if (s.at > 0) f.style.backgroundImage = `url(${D.data[s.frame]})`;
      f.dataset.frame = i;
    });
  }
  // the serial port
  {
    const r = BY.serial.el; r.replaceChildren();
    B.serial.forEach((s, i) => {
      const b = B.serial[i + 1]?.at ?? END;
      if (!vis(s.at, b)) return;
      const e = h('div', { class: 's' }, r, s.text || '（空行）');
      const l = x(Math.max(s.at, V[0]), W), rr = x(Math.min(b, V[1]), W);
      e.style.left = `${l}px`; e.style.width = `${Math.max(2, rr - l)}px`;
      if (s.at < V[0]) e.style.borderLeftColor = 'transparent';
      e.dataset.serial = i;
    });
  }
  // lanes
  for (const r of ROWS) if (r.lane) {
    const l = r.lane, el = r.el; el.replaceChildren();
    const px = span / W;
    let cur = null;
    for (const [a, b] of l.runs) {
      if (!vis(a, b)) continue;
      if (cur && a - cur[1] < px) cur[1] = b; else { if (cur) place(h('div', { class: 'run' }, el), cur[0], cur[1], 1); cur = [a, b]; }
    }
    if (cur) place(h('div', { class: 'run' }, el), cur[0], cur[1], 1);
    for (const c of l.calls) {
      const row = c.depth - l.top;
      if (row >= l.rows || !vis(c.a, c.b)) continue;
      const e = h('div', { class: `clip l-${c.fn.layer}${c.open ? ' open' : ''}${picked === c ? ' sel' : ''}` }, el);
      const w = place(e, c.a, c.b, 1);
      e.style.top = `${8 + row * 16}px`;
      if (w > 34) e.textContent = plain(c.fn);
      e.dataset.call = c.i;
    }
  }
  drawHead();
  drawBand();
  drawOverview();
}
function drawHead() {
  const W = rows.clientWidth;
  const ph = $('playhead');
  const inside = T >= V[0] && T <= V[1];
  ph.hidden = !inside;
  if (inside) ph.style.left = `${x(T, W)}px`;
  $('over-now').style.left = `${share(T)}%`;
}
function drawBand() {
  const band = $('band');
  if (!picked || picked.b < V[0] || picked.a > V[1]) { band.hidden = true; return; }
  const W = rows.clientWidth;
  band.hidden = false;
  const l = x(Math.max(picked.a, V[0]), W), r = x(Math.min(picked.b, V[1]), W);
  band.style.left = `${l}px`; band.style.width = `${Math.max(2, r - l)}px`;
}
function drawOverview() {
  const v = $('over-view');
  v.hidden = V[0] === 0 && V[1] === END;
  v.style.left = `${share(V[0])}%`; v.style.width = `max(4px, ${share(V[1] - V[0])}%)`;
  const s = stageAt(T);
  for (const st of STAGES) st.button.classList.toggle('here', st === s);
}

// ---- the monitor and the inspector ----
function show() {
  drawHead();
  const s = stageAt(T);
  const frame = lastAt(B.swaps, T) || B.swaps[0];
  const fi = B.swaps.indexOf(frame);
  const img = $('frame');
  if (img.dataset.frame !== String(fi)) { img.src = D.data[frame.frame]; img.dataset.frame = fi; }
  const black = frame.at === 0;
  img.alt = black ? 'まだ何も映っていない、真っ黒な画面' : `${fi} 枚目の絵`;
  $('screen-msg').hidden = !black;
  $('screen-msg').textContent = black ? `まだ画面に何も出ていません。最初の絵は ${I(firstSwap)}目。` : '';
  $('tc').textContent = `${X(T)} 命令目`;
  $('frame-cap').textContent = black ? '画面：リセットのまま' : `画面：${fi} 枚目の絵（${X(frame.at)} 命令目に出た）${frame.same ? '・前と同じ絵' : ''}`;
  const line = lastAt(B.serial, T);
  $('sub').hidden = !line;
  if (line) $('sub-text').textContent = line.text || '（空行）';
  $('clock').replaceChildren(X(T));
  h('small', {}, $('clock'), `命令目・全体の ${P(T)}`);
  const sn = $('stage-name'); sn.replaceChildren();
  h('i', { class: `l-${s.layer}` }, sn); sn.append(s.name);
  rich($('stage-text'), s.text());
  const run = runAt(T);
  const who = $('who'); who.replaceChildren();
  if (run) {
    const l = DATA_LANE[run[2]];
    const w = h('span', { class: 'who' }, who); h('i', { class: `l-${l.layer}` }, w); w.append(l.name);
  } else who.append('—');
  const st = $('stack'); st.replaceChildren();
  const open = run ? CALLS.filter((c) => c.lane === run[2] && c.a <= T && (T < c.b || (T === END && c.b === END))).sort((a, b) => a.depth - b.depth) : [];
  open.forEach((c, i) => {
    const li = h('li', {}, st); li.style.setProperty('--d', String(Math.min(i, 6)));
    const b = h('button', { type: 'button', title: `${c.fn.file || c.fn.name} を選ぶ` }, li);
    h('b', {}, b, plain(c.fn)); h('span', { class: 'c' }, b, c.fn.name);
    b.addEventListener('click', () => pick(c, true));
  });
  if (!open.length) h('li', {}, st, '（記録した関数の外）');
  body.setAttribute('aria-valuemin', '0'); body.setAttribute('aria-valuemax', String(END)); body.setAttribute('aria-valuenow', String(Math.round(T)));
  body.setAttribute('aria-valuetext', `${X(T)} 命令目、${s.name}`);
  for (const tr of $('stages').children) tr.classList.toggle('here', tr.stage === s);
  drawOverview();
  playButton();
}
function pick(c, zoom) {
  picked = c;
  const box = $('picked');
  box.replaceChildren();
  if (c) {
    box.hidden = false;
    h('b', {}, box, plain(c.fn)); box.append(' ');
    h('code', {}, box, c.fn.name);
    h('div', {}, box, `${X(c.a)}〜${X(c.b)} 命令目、長さ ${X(c.b - c.a)} 命令（起動の ${P(c.b - c.a)}）${c.open ? '。記録の終わりでもまだこの中にいた' : ''}`);
    const own = onCpu([c.lane], c.a, c.b);
    h('div', {}, box, `そのあいだ ${DATA_LANE[c.lane].name} が CPU にいたのは ${X(own)} 命令`);
    if (c.fn.file) { const p = h('div', {}, box); h('code', {}, p, c.fn.file); }
    const row = h('div', { class: 'row' }, box);
    const z = h('button', { type: 'button' }, row, 'ここを広げる'); z.addEventListener('click', () => zoomTo(c.a, c.b, c.a));
    const x0 = h('button', { type: 'button' }, row, '選ぶのをやめる'); x0.addEventListener('click', () => pick(null));
    if (zoom) zoomTo(c.a, c.b, clamp(T, c.a, c.b));
  } else box.hidden = true;
  render();
}

// ---- moving the playhead and the view ----
function seek(t, follow = true) {
  T = clamp(t, 0, END);
  if (follow && (T < V[0] || T > V[1])) { const span = V[1] - V[0]; setView(T - span / 2, T + span / 2); }
  show();
}
function setView(a, b) {
  let span = clamp(b - a, MIN_SPAN, END);
  a = clamp(a, 0, END - span);
  V = [a, a + span];
  render();
}
let tween = 0;
function zoomTo(a, b, t) {
  const pad = (b - a) * 0.04;
  a = Math.max(0, a - pad); b = Math.min(END, b + pad);
  if (b - a < MIN_SPAN) { const m = (a + b) / 2; a = m - MIN_SPAN / 2; b = m + MIN_SPAN / 2; }
  cancelAnimationFrame(tween);
  if (t != null) { T = clamp(t, 0, END); }
  const from = V.slice(), start = performance.now(), ms = reduce.matches ? 0 : 320;
  const step = (now) => {
    const k = ms ? Math.min(1, (now - start) / ms) : 1;
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    // ease the logarithm of the span, so a deep zoom does not rush past what it passes
    const sp = Math.exp(Math.log(from[1] - from[0]) + (Math.log(b - a) - Math.log(from[1] - from[0])) * e);
    const c0 = (from[0] + from[1]) / 2, c1 = (a + b) / 2, c = c0 + (c1 - c0) * e;
    setView(c - sp / 2, c + sp / 2);
    if (k < 1) tween = requestAnimationFrame(step); else show();
  };
  tween = requestAnimationFrame(step);
  show();
}
function zoomBy(f, at) {
  const c = at ?? (T >= V[0] && T <= V[1] ? T : (V[0] + V[1]) / 2);
  const span = clamp((V[1] - V[0]) * f, MIN_SPAN, END);
  const k = (c - V[0]) / (V[1] - V[0]);
  zoomTo(c - span * k, c - span * k + span);
}
const markStep = (dir) => {
  const list = MARKS.map((m) => m.at);
  const next = dir > 0 ? list.find((a) => a > T + 0.5) : [...list].reverse().find((a) => a < T - 0.5);
  if (next != null) seek(next);
};

// ---- play: the visible part of the timeline in twelve seconds ----
function playButton() {
  const icon = $('play-icon'), txt = $('play-text');
  icon.replaceChildren();
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', playing ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M3 2v12l11-6z');
  icon.append(path);
  txt.textContent = playing ? '一時停止' : T >= Math.min(END, V[1]) - 1 ? '最初から再生' : '再生';
  $('play').setAttribute('aria-label', txt.textContent);
}
function play() {
  if (playing) { cancelAnimationFrame(playing); playing = 0; playButton(); return; }
  if (T >= V[1] - 1) T = V[0];
  const rate = (V[1] - V[0]) / 12000;
  let last = performance.now();
  const step = (now) => {
    T = clamp(T + Math.max(0, now - last) * rate, V[0], V[1]); last = now;
    show();
    if (T >= V[1]) { playing = 0; playButton(); return; }
    playing = requestAnimationFrame(step);
  };
  playing = requestAnimationFrame(step);
  playButton();
}
$('play').addEventListener('click', play);
$('to-start').addEventListener('click', () => seek(0));
$('to-end').addEventListener('click', () => seek(END));
$('prev').addEventListener('click', () => markStep(-1));
$('next').addEventListener('click', () => markStep(1));
$('zoom-in').addEventListener('click', () => zoomBy(1 / 3));
$('zoom-out').addEventListener('click', () => zoomBy(3));
$('zoom-all').addEventListener('click', () => zoomTo(0, END * 1.0000001));

// ---- pointing: the timeline ----
const tip = $('tip');
function tell(e, parts) {
  tip.hidden = false; tip.replaceChildren();
  parts.forEach((p, i) => { if (i) tip.append(document.createElement('br')); if (p instanceof Node) tip.append(p); else tip.append(p); });
  tip.style.left = `${Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14)}px`;
  tip.style.top = `${Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 14)}px`;
}
const timeAt = (e) => { const r = rows.getBoundingClientRect(); return V[0] + ((e.clientX - r.left) / r.width) * (V[1] - V[0]); };
function describe(e) {
  const t = clamp(timeAt(e), 0, END);
  const parts = [];
  const b = document.createElement('b'); b.textContent = `${X(t)} 命令目・${stageAt(t).name}`; parts.push(b);
  const el = e.target.closest('[data-call],[data-frame],[data-serial],[data-mark]');
  if (el?.dataset.call) {
    const c = CALLS[+el.dataset.call];
    const code = document.createElement('code'); code.textContent = c.fn.name;
    const line = document.createElement('span'); line.append(`${plain(c.fn)}（`, code, `）${X(c.b - c.a)} 命令`);
    parts.push(line);
  } else if (el?.dataset.frame) {
    const s = B.swaps[+el.dataset.frame];
    parts.push(s.at === 0 ? '画面はまだ真っ黒' : `${+el.dataset.frame} 枚目の絵、${X(s.at)} 命令目に出た${s.same ? '（前と同じ絵）' : ''}`);
  } else if (el?.dataset.serial) {
    parts.push(`シリアル：${B.serial[+el.dataset.serial].text}`);
  } else if (el?.dataset.mark) {
    parts.push(`▲ ${el.dataset.mark}`);
  } else {
    const run = runAt(t);
    if (run) parts.push(`CPU：${DATA_LANE[run[2]].name}`);
  }
  tell(e, parts);
  const g = $('ghost'); g.hidden = false; g.style.left = `${e.clientX - rows.getBoundingClientRect().left}px`;
}
let drag = null;
body.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  body.focus({ preventScroll: true });
  drag = { id: e.pointerId, x: e.clientX, moved: false, target: e.target };
  $('ghost').hidden = true;
  body.setPointerCapture(e.pointerId);
  if (playing) play();
  seek(timeAt(e), false);
});
body.addEventListener('pointermove', (e) => {
  if (drag && e.pointerId === drag.id) {
    if (Math.abs(e.clientX - drag.x) > 3) drag.moved = true;
    if (drag.moved) seek(timeAt(e), false);
    tip.hidden = true;
    return;
  }
  if (e.pointerType === 'mouse') describe(e);
});
body.addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moved) {
    const el = drag.target.closest('[data-call],[data-mark]');
    if (el?.dataset.call) pick(CALLS[+el.dataset.call]);
    else if (el?.dataset.mark) seek(+el.dataset.at);
  }
  drag = null;
});
body.addEventListener('pointercancel', () => { drag = null; });
body.addEventListener('pointerleave', () => { tip.hidden = true; $('ghost').hidden = true; });
body.addEventListener('dblclick', (e) => {
  const el = e.target.closest('[data-call]');
  if (el) { const c = CALLS[+el.dataset.call]; pick(c); zoomTo(c.a, c.b, c.a); }
});
body.addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.01), timeAt(e)); }
  else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
    e.preventDefault();
    const d = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) / rows.clientWidth * (V[1] - V[0]);
    cancelAnimationFrame(tween); setView(V[0] + d, V[1] + d);
  }
}, { passive: false });
body.addEventListener('keydown', (e) => {
  const span = V[1] - V[0];
  const keys = {
    ArrowRight: () => seek(T + span / (e.shiftKey ? 10 : 100)), ArrowLeft: () => seek(T - span / (e.shiftKey ? 10 : 100)),
    Home: () => seek(0), End: () => seek(END), PageDown: () => markStep(1), PageUp: () => markStep(-1),
    '+': () => zoomBy(1 / 3), '=': () => zoomBy(1 / 3), '-': () => zoomBy(3), 0: () => zoomTo(0, END),
    ' ': () => play(), Escape: () => pick(null),
    Enter: () => {
      const run = runAt(T);
      const inner = run && CALLS.filter((c) => c.lane === run[2] && c.a <= T && T < c.b && !CONTAINERS.has(c.fn.name)).sort((a, b) => b.depth - a.depth)[0];
      if (inner) pick(inner, true);
    },
  };
  if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
});

// ---- pointing: the overview scrubs the whole boot ----
let odrag = null;
const overTime = (e) => { const r = over.getBoundingClientRect(); return clamp(((e.clientX - r.left) / r.width) * END, 0, END); };
over.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  odrag = { id: e.pointerId, x: e.clientX, moved: false, stage: e.target.closest('button')?.stage };
  over.setPointerCapture(e.pointerId);
  if (playing) play();
  if (!odrag.stage) seek(overTime(e));
});
over.addEventListener('pointermove', (e) => {
  if (odrag && e.pointerId === odrag.id) {
    if (Math.abs(e.clientX - odrag.x) > 3) odrag.moved = true;
    if (odrag.moved) seek(overTime(e));
    return;
  }
  if (e.pointerType === 'mouse') { const t = overTime(e); const s = stageAt(t); tell(e, [`${X(t)} 命令目`, `${s.name}：${I(s.b - s.a)}（${P(s.b - s.a)}）`]); }
});
over.addEventListener('pointerup', (e) => {
  if (odrag && e.pointerId === odrag.id && !odrag.moved && odrag.stage) zoomTo(odrag.stage.a, odrag.stage.b, odrag.stage.a);
  odrag = null;
});
over.addEventListener('pointercancel', () => { odrag = null; });
over.addEventListener('pointerleave', () => { tip.hidden = true; });

// ---- the table of stages ----
for (const s of STAGES) {
  const tr = h('tr', { tabindex: '0', class: `l-${s.layer}` }, $('stages'));
  tr.stage = s;
  const n = h('td', {}, tr); const w = h('span', { class: 'who' }, n); h('i', { class: `l-${s.layer}` }, w); w.append(s.name);
  h('td', { class: 'n hide-s' }, tr, X(s.a));
  h('td', { class: 'n' }, tr, X(s.b - s.a));
  h('td', { class: 'n' }, tr, P(s.b - s.a));
  const cpu = MAIN.concat(OTHER).map((k) => [k, onCpu([k], s.a, s.b)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).filter(([, v], i, all) => v / all.reduce((t, [, w]) => t + w, 0) >= 0.005);
  const all = cpu.reduce((a, [, v]) => a + v, 0) || 1;
  h('td', { class: 'hide-s' }, tr, cpu.slice(0, 3).map(([k, v]) => `${LANE_NAME[k] || DATA_LANE[k].name} ${Math.round((v / all) * 100)}%`).join('・'));
  const go = () => { zoomTo(s.a, s.b, s.a); $('tl').scrollIntoView({ block: 'nearest', behavior: reduce.matches ? 'auto' : 'smooth' }); };
  tr.addEventListener('click', go);
  tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
}
$('table-h').textContent = '段階ごとの命令数';
document.querySelector('thead th:last-child').textContent = 'CPU にいたもの';

// ---- the legend and the sources ----
{
  const lg = $('legend');
  for (const [k, name] of [['os', 'OS（MyOS）'], ['kernel', 'カーネル（MyKernel）'], ['lib', 'ライブラリ'], ['app', 'アプリ'], ['other', 'ファームウェア']]) {
    const s = h('span', { class: `l-${k}` }, lg); h('i', { class: 'chip' }, s); s.append(name);
  }
  h('span', {}, lg, '細い線：CPU にいた所');
  h('span', {}, lg, '棒：その関数の中にいる間（斜線は記録の終わりでも中）');
}
const repos = Object.entries(B.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、');
const irq = B.counts.interrupts || {};
const idle = OTHER.includes('idle') ? DATA_LANE.idle.total : 0;
for (const t of [
  `録り方：${C('docs/atlas/pages/boot/record.py')} が build/ のイメージとディスクを一時ディレクトリに写し、${C('myemu --control-stdio --profile')} で起動しました。${C('session.hello')} はゲストを走らせないので、最初の命令より前に ${C('trace.start')} を送れます。あとは ${C('screen.next_frame')} で絵 1 枚ずつ進め、絵が出るたびに画面を撮って半分（UI の 1024×768）に縮めました。`,
  `終わり：Editor と Terminal の窓が両方置かれ、2 つのアプリが次の出来事を待ち、sh が 1 行を待ち、最後の UI 要求のあとの絵が出た所（${X(END)} 命令目）です。そのあと DOM を読むと、窓は ${B.ready.windows.join(' と ')}、起動中のアプリは ${B.ready.starting} 個でした。`,
  `見えるもの：${B.watching} 個の関数の出入りと、スレッドの切り替え、割り込み（タイマー ${irq.timer || 0} 回、SSD ${irq.ssd || 0} 回、システムコール ${irq.syscall || 0} 回）、絵の切り替え（swap）です。関数の外の命令は、どのスレッドが CPU にいたかだけが分かります。`,
  `時間：軸は命令の数です。エミュレータのタイマーは実時間で進むので、秒では示しません。CPU が WFI で待つ間は命令が進まず、軸に現れません（この起動で休みにいたのは ${X(idle)} 命令）。`,
  ...(PT ? [`ページ表の項目：記録の終わりに書き出した profile（番地ごとの命令の回数）で、${C(PT.function)} の内側のループが次の項目へ進む行（${C(`${PT.file.split('/').pop()}:${PT.line}`)} ${C(PT.source)}）が走った回数です。1 項目の命令は ${C('mmu.build_identity_tables')} の長さをこの数で割ったもので、表を取る分なども含みます。`] : []),
  `字幕：ゲストがシリアルに書いた行です。ファームウェアの行は ${C('print_str')} の呼び出しに、カーネルの行は 1 文字ずつの ${C('serial.putc')}（${X(B.counts.serial_chars)} 文字）に合わせて位置を決めました。`,
  `レーン：起動の流れは、${C('scheduler.init')} が task 0 に渡したあともそのまま続き、コンポジタの輪（${C('compositor.run')}）になります。色は地図の層の色で、ファームウェア（${C('system/MyFirmware')}）は「ほか」の色です。`,
  `記録：${B.date}。ソースは ${repos}。`,
]) rich(h('li', {}, $('sources')), t);
if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
$('footer').textContent = `${D.title || ''} · 手描きのページ`;

new ResizeObserver(() => render()).observe(rows);
render();
show();
